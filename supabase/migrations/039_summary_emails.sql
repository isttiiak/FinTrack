-- ============================================================
-- 039_summary_emails.sql
-- Idempotent: safe to re-run. Changes no entries.
--
-- For the weekly, monthly and year-end summary emails:
--   1. Two profile settings: year-end email, and hide amounts in emails.
--   2. A log, so nobody gets the same summary twice and failures are retried.
--   3. Read-only totals for the notifications Edge Function. Adding up in the
--      database matters: the API returns at most 1,000 rows, too few for a year.
--   4. One daily job in place of the weekly and monthly ones. The function
--      works out what is due, and what does not fit in a day waits for the next.
-- Deploy the updated notifications function right after running this.
-- ============================================================

-- ── 1. Settings ──────────────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'notify_year_end'
  ) THEN
    ALTER TABLE public.profiles ADD COLUMN notify_year_end boolean NOT NULL DEFAULT true;
    -- Someone who turned both summaries off does not want a third kind
    UPDATE public.profiles SET notify_year_end = false
     WHERE NOT notify_weekly_digest AND NOT notify_monthly_digest;
  END IF;
END;
$$;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email_hide_amounts boolean NOT NULL DEFAULT false;

-- ── 2. Log ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.summary_email_log (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('weekly', 'monthly', 'yearly')),
  period_start date NOT NULL,
  status       text NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'failed')),
  attempts     integer NOT NULL DEFAULT 1,
  claimed_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, kind, period_start)
);
ALTER TABLE public.summary_email_log ENABLE ROW LEVEL SECURITY;
-- Only the Edge Function (service role) uses it, so there is no policy
REVOKE ALL ON public.summary_email_log FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.summary_email_log TO service_role;

-- 'claimed' = send it now, 'done' = already sent or given up, 'full' = today's
-- limit is reached. A row left on 'sending' is never sent again: the email may
-- have gone out before the function stopped.
CREATE OR REPLACE FUNCTION public.claim_summary_email(
  p_user_id uuid, p_kind text, p_period_start date, p_daily_limit integer
)
RETURNS text
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- One at a time, so two runs cannot both pass the limit check
  PERFORM pg_advisory_xact_lock(hashtext('summary_email_log'));

  IF EXISTS (
    SELECT 1 FROM public.summary_email_log
     WHERE user_id = p_user_id AND kind = p_kind AND period_start = p_period_start
       AND (status <> 'failed' OR attempts >= 3)
  ) THEN
    RETURN 'done';
  END IF;

  IF (SELECT count(*) FROM public.summary_email_log
       WHERE claimed_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') >= p_daily_limit THEN
    RETURN 'full';
  END IF;

  INSERT INTO public.summary_email_log AS l (user_id, kind, period_start)
  VALUES (p_user_id, p_kind, p_period_start)
  ON CONFLICT (user_id, kind, period_start) DO UPDATE
    SET status = 'sending', attempts = l.attempts + 1, claimed_at = now();
  RETURN 'claimed';
END;
$$;

-- ── 3. Totals ────────────────────────────────────────────────
-- "regular" leaves out spending that belongs to an event
CREATE OR REPLACE FUNCTION public.email_summary_stats(p_user_id uuid, p_from date, p_to date)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH t AS (
    SELECT x.txn_date, x.type, x.amount, x.event_id, x.category_id, coalesce(c.name, 'Uncategorized') AS category
      FROM public.transactions x
      LEFT JOIN public.categories c ON c.id = x.category_id
     WHERE x.user_id = p_user_id AND x.txn_date BETWEEN p_from AND p_to
  )
  SELECT jsonb_build_object(
    'entries',         (SELECT count(*) FROM t),
    'expense_entries', (SELECT count(*) FROM t WHERE type = 'Expense'),
    'spend_days',      (SELECT count(DISTINCT txn_date) FROM t WHERE type = 'Expense'),
    'income',          (SELECT coalesce(sum(amount), 0) FROM t WHERE type = 'Income'),
    'spent',           (SELECT coalesce(sum(amount), 0) FROM t WHERE type = 'Expense'),
    'regular',         (SELECT coalesce(sum(amount), 0) FROM t WHERE type = 'Expense' AND event_id IS NULL),
    'first_entry',     (SELECT min(txn_date) FROM public.transactions WHERE user_id = p_user_id),
    'categories', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', g.category_id, 'name', g.category, 'spent', g.spent, 'regular', g.regular)
                       ORDER BY g.regular DESC, g.category)
        FROM (SELECT category_id, category, sum(amount) AS spent,
                     coalesce(sum(amount) FILTER (WHERE event_id IS NULL), 0) AS regular
                FROM t WHERE type = 'Expense' GROUP BY 1, 2) g
    ), '[]'::jsonb),
    'top_day', (
      SELECT jsonb_build_object('date', txn_date, 'amount', sum(amount)) FROM t
       WHERE type = 'Expense' AND event_id IS NULL
       GROUP BY txn_date ORDER BY sum(amount) DESC, txn_date LIMIT 1
    ),
    'largest', (
      SELECT jsonb_build_object('category', category, 'amount', amount) FROM t
       WHERE type = 'Expense' AND event_id IS NULL
       ORDER BY amount DESC, txn_date LIMIT 1
    ),
    'months', coalesce((
      SELECT jsonb_agg(jsonb_build_object('month', g.m, 'spent', g.spent) ORDER BY g.m)
        FROM (SELECT to_char(txn_date, 'YYYY-MM') AS m,
                     coalesce(sum(amount) FILTER (WHERE type = 'Expense'), 0) AS spent
                FROM t GROUP BY 1) g
    ), '[]'::jsonb)
  );
$$;

-- Lent and owed money, and investment returns. Payments clear the earliest due
-- date first, as in the app (lib/reminders.ts, unpaidByEntry).
CREATE OR REPLACE FUNCTION public.email_summary_money(p_user_id uuid, p_from date, p_to date)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH paid AS (
    SELECT person_id, ledger_type, sum(amount) AS total
      FROM public.ledger_payments WHERE user_id = p_user_id GROUP BY 1, 2
  ), entries AS (
    SELECT l.ledger_type, l.due_date, l.total_amount, coalesce(p.total, 0) AS paid,
           sum(l.total_amount) OVER (
             PARTITION BY l.person_id, l.ledger_type
             ORDER BY l.due_date NULLS LAST, l.start_date, l.created_at, l.id
             ROWS UNBOUNDED PRECEDING
           ) AS running
      FROM public.person_ledger l
      LEFT JOIN paid p ON p.person_id = l.person_id AND p.ledger_type = l.ledger_type
     WHERE l.user_id = p_user_id
  ), unpaid AS (
    SELECT ledger_type, due_date, least(total_amount, greatest(0, running - paid)) AS amount FROM entries
  )
  SELECT jsonb_build_object(
    'lent',          (SELECT coalesce(sum(amount), 0) FROM unpaid WHERE ledger_type = 'Lent'),
    'owed',          (SELECT coalesce(sum(amount), 0) FROM unpaid WHERE ledger_type = 'Debt'),
    'collect_count', (SELECT count(*) FROM unpaid WHERE ledger_type = 'Lent' AND amount > 0 AND due_date BETWEEN p_from AND p_to),
    'collect',       (SELECT coalesce(sum(amount), 0) FROM unpaid WHERE ledger_type = 'Lent' AND due_date BETWEEN p_from AND p_to),
    'pay_count',     (SELECT count(*) FROM unpaid WHERE ledger_type = 'Debt' AND amount > 0 AND due_date BETWEEN p_from AND p_to),
    'pay',           (SELECT coalesce(sum(amount), 0) FROM unpaid WHERE ledger_type = 'Debt' AND due_date BETWEEN p_from AND p_to),
    'returns',       (SELECT coalesce(sum(amount), 0) FROM public.investment_returns
                       WHERE user_id = p_user_id AND return_date BETWEEN p_from AND p_to)
  );
$$;

-- These take a user id, so no signed-in user may ever call them
REVOKE ALL ON FUNCTION public.claim_summary_email(uuid, text, date, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.email_summary_stats(uuid, date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.email_summary_money(uuid, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_summary_email(uuid, text, date, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.email_summary_stats(uuid, date, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.email_summary_money(uuid, date, date) TO service_role;

-- ── 4. Job ───────────────────────────────────────────────────
-- Only replaces jobs that exist, so skipping 005 still means no email jobs.
DO $$
DECLARE
  v_job text;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN RETURN; END IF;
  FOR v_job IN
    SELECT jobname FROM cron.job WHERE jobname IN ('weekly-digest', 'monthly-digest')
  LOOP
    PERFORM cron.unschedule(v_job);
    PERFORM cron.schedule('summary-emails', '10 3 * * *', 'select private.send_notification_job(''summaries'')');
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';
