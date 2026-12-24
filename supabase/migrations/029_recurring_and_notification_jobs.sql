-- ============================================================
-- 029_recurring_and_notification_jobs.sql
-- Idempotent: safe to re-run.
--
-- 1) materialize_recurring_rules(): creates due recurring transactions and
--    advances each rule in one step. A rule advances only if it still has
--    the date the caller saw, so two devices can't add the same bill twice.
-- 2) materialize_household_recurring_bills(): locks each bill while logging
--    it, for the same reason. Otherwise unchanged from 026.
-- 3) The notification jobs read the project URL from Vault. 005 hardcoded
--    the hosted project's URL, so a self-hosted copy called that instead.
--
-- EMAIL NOTIFICATIONS (optional): store both values once, in the SQL Editor.
--   select vault.create_secret('https://<your-ref>.supabase.co', 'project_url');
--   select vault.create_secret('<your CRON_SECRET>', 'cron_secret');
-- If you had put your own URL in 005, it is copied to Vault for you. Until
-- both values exist the jobs do nothing.
--
-- Run this before deploying the app version that needs it. The previous app
-- version keeps working after it.
-- ============================================================

-- ── 1. Personal recurring transactions ───────────────────────
-- p_items: [{ "rule_id": uuid, "last_date": date | null, "dates": [date, …] }]
-- last_date is the rule's last_materialized_date as the caller read it.
-- Returns the ids of the transactions created. SECURITY INVOKER: RLS applies.
CREATE OR REPLACE FUNCTION public.materialize_recurring_rules(p_items jsonb)
RETURNS uuid[]
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_item jsonb;
  v_dates date[];
  v_expected date;
  v_rule public.recurring_rules%ROWTYPE;
  v_new uuid[];
  v_ids uuid[] := '{}';
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;

  FOR v_item IN
    SELECT i FROM jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) i ORDER BY i->>'rule_id'
  LOOP
    SELECT array_agg(DISTINCT d::date ORDER BY d::date)
      INTO v_dates
      FROM jsonb_array_elements_text(v_item->'dates') d;
    CONTINUE WHEN v_dates IS NULL;
    v_expected := (v_item->>'last_date')::date;

    -- The claim: a second caller waits here, then finds the date has moved on.
    UPDATE public.recurring_rules
       SET last_materialized_date = v_dates[array_upper(v_dates, 1)]
     WHERE id = (v_item->>'rule_id')::uuid
       AND user_id = uid
       AND is_active
       AND last_materialized_date IS NOT DISTINCT FROM v_expected
       AND v_dates[1] >= start_date
       AND (v_expected IS NULL OR v_dates[1] > v_expected)
       AND (end_date IS NULL OR v_dates[array_upper(v_dates, 1)] <= end_date)
    RETURNING * INTO v_rule;
    CONTINUE WHEN NOT FOUND;

    WITH created AS (
      INSERT INTO public.transactions (
        user_id, category_id, txn_date, type, amount, description, payment_method, account
      )
      SELECT uid, v_rule.category_id, d, v_rule.type, v_rule.amount, v_rule.description,
             v_rule.payment_method, v_rule.account
        FROM unnest(v_dates) d
      RETURNING id
    )
    SELECT array_agg(id) INTO v_new FROM created;
    v_ids := v_ids || v_new;
  END LOOP;

  RETURN v_ids;
END;
$$;

REVOKE ALL ON FUNCTION public.materialize_recurring_rules(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.materialize_recurring_rules(jsonb) TO authenticated;

-- ── 2. Household recurring bills ─────────────────────────────
-- As in 026, plus FOR UPDATE on the loop query.
CREATE OR REPLACE FUNCTION public.materialize_household_recurring_bills(
  p_household_id uuid,
  p_today        date DEFAULT CURRENT_DATE
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_me RECORD;
  v_bill RECORD;
  v_member_ids uuid[];
  v_member_weights numeric[];
  v_count integer;
  v_total_cents bigint;
  v_base bigint;
  v_rem bigint;
  v_total_weight numeric;
  v_shares bigint[];
  v_fracs numeric[];
  v_sum_shares bigint;
  v_leftover bigint;
  v_best_idx integer;
  v_best_frac numeric;
  v_custom_sum numeric;
  v_occ date;
  v_last_occ date;
  v_eid uuid;
  v_created integer := 0;
  k integer;
  i integer;
  j integer;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT private.is_household_admin(p_household_id) THEN
    RAISE EXCEPTION 'Only household admins can log recurring bills';
  END IF;
  IF NOT private.is_household_active(p_household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  SELECT id, name INTO v_me
    FROM public.household_members
   WHERE household_id = p_household_id AND user_id = uid AND status = 'active';

  SELECT array_agg(m.id ORDER BY m.created_at ASC, m.id ASC),
         array_agg(greatest(coalesce(m.default_split_weight, 1), 0) ORDER BY m.created_at ASC, m.id ASC)
    INTO v_member_ids, v_member_weights
    FROM public.household_members m
   WHERE m.household_id = p_household_id
     AND m.status = 'active';

  v_count := coalesce(array_length(v_member_ids, 1), 0);
  IF v_count = 0 THEN
    RETURN 0;
  END IF;

  FOR v_bill IN
    SELECT b.*
      FROM public.household_recurring_bills b
      JOIN public.household_members payer
        ON payer.id = b.paid_by
       AND payer.household_id = p_household_id
       AND payer.status = 'active'
     WHERE b.household_id = p_household_id
       AND b.is_active = true
     ORDER BY b.created_at ASC
       FOR UPDATE OF b
  LOOP
    v_total_cents := round(v_bill.amount * 100)::bigint;
    v_last_occ := NULL;

    -- Precompute shares array for equal or weights modes
    v_shares := array_fill(0::bigint, ARRAY[v_count]);
    IF v_bill.split_mode = 'weights' THEN
      v_total_weight := 0;
      FOR i IN 1..v_count LOOP
        v_total_weight := v_total_weight + v_member_weights[i];
      END LOOP;

      IF v_total_weight > 0 THEN
        v_fracs := array_fill(0::numeric, ARRAY[v_count]);
        v_sum_shares := 0;
        FOR i IN 1..v_count LOOP
          IF v_member_weights[i] > 0 THEN
            DECLARE
              v_exact numeric := (v_total_cents::numeric * v_member_weights[i]) / v_total_weight;
              v_fl bigint := floor(v_exact)::bigint;
            BEGIN
              v_shares[i] := v_fl;
              v_fracs[i] := v_exact - v_fl;
              v_sum_shares := v_sum_shares + v_fl;
            END;
          END IF;
        END LOOP;
        v_leftover := v_total_cents - v_sum_shares;
        FOR j IN 1..v_leftover LOOP
          v_best_idx := 1;
          v_best_frac := -1;
          FOR i IN 1..v_count LOOP
            IF v_member_weights[i] > 0 AND v_fracs[i] > v_best_frac THEN
              v_best_frac := v_fracs[i];
              v_best_idx := i;
            END IF;
          END LOOP;
          v_shares[v_best_idx] := v_shares[v_best_idx] + 1;
          v_fracs[v_best_idx] := -1;
        END LOOP;
      ELSE
        -- Fallback to equal when every active member has weight 0
        v_base := v_total_cents / v_count;
        v_rem := v_total_cents - (v_base * v_count);
        FOR i IN 1..v_count LOOP
          v_shares[i] := v_base + CASE WHEN i <= v_rem THEN 1 ELSE 0 END;
        END LOOP;
      END IF;
    ELSIF v_bill.split_mode = 'equal' THEN
      v_base := v_total_cents / v_count;
      v_rem := v_total_cents - (v_base * v_count);
      FOR i IN 1..v_count LOOP
        v_shares[i] := v_base + CASE WHEN i <= v_rem THEN 1 ELSE 0 END;
      END LOOP;
    END IF;

    -- Check custom splits sum validity once
    v_custom_sum := -1;
    IF v_bill.split_mode = 'custom' AND v_bill.custom_splits IS NOT NULL AND jsonb_typeof(v_bill.custom_splits) = 'array' AND jsonb_array_length(v_bill.custom_splits) > 0 THEN
      SELECT coalesce(sum(round((s->>'share')::numeric, 2)), 0)
        INTO v_custom_sum
        FROM jsonb_array_elements(v_bill.custom_splits) s;
    END IF;

    FOR k IN 0..2000 LOOP
      IF v_bill.cadence = 'Weekly' THEN
        v_occ := v_bill.start_date + (k * 7);
      ELSIF v_bill.cadence = 'Monthly' THEN
        v_occ := (v_bill.start_date + make_interval(months => k))::date;
      ELSE
        v_occ := (v_bill.start_date + make_interval(years => k))::date;
      END IF;

      EXIT WHEN v_occ > p_today;
      EXIT WHEN v_bill.end_date IS NOT NULL AND v_occ > v_bill.end_date;

      IF v_bill.last_materialized_date IS NOT NULL AND v_occ <= v_bill.last_materialized_date THEN
        CONTINUE;
      END IF;

      INSERT INTO public.shared_expenses (
        household_id, paid_by, amount, description, category, expense_date, notes,
        payment_method, grace_until, created_by
      )
      VALUES (
        p_household_id, v_bill.paid_by, v_bill.amount, v_bill.description, v_bill.category,
        v_occ, v_bill.notes, v_bill.payment_method, now() + interval '7 minutes', uid
      )
      RETURNING id INTO v_eid;

      IF v_bill.split_mode = 'custom' AND v_custom_sum = v_bill.amount THEN
        INSERT INTO public.shared_expense_splits (expense_id, member_id, household_id, share)
        SELECT v_eid, (s->>'member_id')::uuid, p_household_id, round((s->>'share')::numeric, 2)
          FROM jsonb_array_elements(v_bill.custom_splits) s
         WHERE round((s->>'share')::numeric, 2) > 0;
      ELSE
        FOR i IN 1..v_count LOOP
          IF v_shares[i] > 0 THEN
            INSERT INTO public.shared_expense_splits (expense_id, member_id, household_id, share)
            VALUES (v_eid, v_member_ids[i], p_household_id, round(v_shares[i]::numeric / 100, 2));
          END IF;
        END LOOP;
      END IF;

      v_last_occ := v_occ;
      v_created := v_created + 1;
    END LOOP;

    IF v_last_occ IS NOT NULL THEN
      UPDATE public.household_recurring_bills
         SET last_materialized_date = v_last_occ,
             updated_at = now()
       WHERE id = v_bill.id;
    END IF;
  END LOOP;

  IF v_created > 0 THEN
    PERFORM private.log_household_activity(
      p_household_id, v_me.id, v_me.name, 'recurring_bills_materialized', 'recurring_bill', p_household_id,
      format('Logged %s due recurring bill(s)', v_created),
      jsonb_build_object('count', v_created, 'as_of', p_today)
    );
  END IF;

  RETURN v_created;
END;
$$;

REVOKE ALL ON FUNCTION public.materialize_household_recurring_bills(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.materialize_household_recurring_bills(uuid, date) TO authenticated;

-- ── 3. Notification jobs ─────────────────────────────────────
CREATE OR REPLACE FUNCTION private.send_notification_job(p_type text)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_secret text;
BEGIN
  SELECT rtrim(btrim(decrypted_secret), '/') INTO v_url
    FROM vault.decrypted_secrets WHERE name = 'project_url';
  SELECT decrypted_secret INTO v_secret
    FROM vault.decrypted_secrets WHERE name = 'cron_secret';

  IF coalesce(v_url, '') = '' OR coalesce(v_secret, '') = '' THEN
    RAISE NOTICE 'Notification job skipped: store project_url and cron_secret in Vault';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := v_url || '/functions/v1/notifications?type=' || p_type,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret)
  );
END;
$$;

REVOKE ALL ON FUNCTION private.send_notification_job(text) FROM PUBLIC;

-- Only touches jobs that exist, so skipping 005 still means no email jobs.
DO $$
DECLARE
  v_url text;
  v_job RECORD;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN RETURN; END IF;

  -- Keep a self-hoster's own URL from an edited 005, never the hosted one.
  IF to_regclass('vault.secrets') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'project_url')
  THEN
    SELECT substring(command FROM '(https?://[^''/]+)/functions/v1/notifications')
      INTO v_url
      FROM cron.job
     WHERE jobname IN ('budget-alerts-daily', 'weekly-digest', 'monthly-digest')
       AND command LIKE '%/functions/v1/notifications%'
     LIMIT 1;
    IF v_url IS NOT NULL AND v_url NOT LIKE '%pqaehnscdhmgnwiqapiy%' THEN
      PERFORM vault.create_secret(v_url, 'project_url');
    END IF;
  END IF;

  FOR v_job IN
    SELECT j.jobname, j.schedule, t.type
      FROM cron.job j
      JOIN (VALUES ('budget-alerts-daily', 'budget'), ('weekly-digest', 'weekly'), ('monthly-digest', 'monthly'))
           AS t(jobname, type) ON t.jobname = j.jobname
  LOOP
    PERFORM cron.schedule(
      v_job.jobname, v_job.schedule,
      format('select private.send_notification_job(%L)', v_job.type)
    );
  END LOOP;
END;
$$;
