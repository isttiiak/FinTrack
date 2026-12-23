-- ============================================================
-- 027_event_audit_fixes.sql
-- Idempotent — safe to re-run.
--
-- Security & integrity fixes for the Events feature:
-- 1) Explicit USING + WITH CHECK RLS policy on public.events
--    using (select auth.uid()) to match 018_audit_fixes.sql.
-- 2) Cross-user & cross-scope ownership checks in WITH CHECK on
--    public.categories, public.transactions, and public.budget_limits
--    to block IDOR / UUID existence oracle attacks and stop
--    event-only categories from attaching to regular transactions,
--    other events, or monthly budget limits.
-- 3) CHECK constraints on public.events for date range ordering,
--    strict 6-digit hex color format, and name/description lengths.
-- ============================================================

-- ── 1. Strengthen events RLS policy ──────────────────────────────
DROP POLICY IF EXISTS "events_own_data" ON public.events;
CREATE POLICY "events_own_data" ON public.events
  FOR ALL
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

-- ── 2. Prevent cross-user event_id references on categories ──────
DROP POLICY IF EXISTS "categories_own_data" ON public.categories;
CREATE POLICY "categories_own_data" ON public.categories
  FOR ALL
  USING ((select auth.uid()) = user_id)
  WITH CHECK (
    (select auth.uid()) = user_id
    AND (
      categories.event_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.id = categories.event_id
          AND e.user_id = (select auth.uid())
      )
    )
  );

-- ── 3. Prevent cross-user event_id/category_id & scope mismatches ─
DROP POLICY IF EXISTS "transactions_own_data" ON public.transactions;
CREATE POLICY "transactions_own_data" ON public.transactions
  FOR ALL
  USING ((select auth.uid()) = user_id)
  WITH CHECK (
    (select auth.uid()) = user_id
    AND (
      transactions.event_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.id = transactions.event_id
          AND e.user_id = (select auth.uid())
      )
    )
    AND (
      transactions.category_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.categories c
        WHERE c.id = transactions.category_id
          AND c.user_id = (select auth.uid())
          AND (c.event_id IS NULL OR c.event_id = transactions.event_id)
      )
    )
  );

-- ── 4. Prevent event-only or cross-user categories in budgets ────
DROP POLICY IF EXISTS "budget_limits_own_data" ON public.budget_limits;
CREATE POLICY "budget_limits_own_data" ON public.budget_limits
  FOR ALL
  USING ((select auth.uid()) = user_id)
  WITH CHECK (
    (select auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM public.categories c
      WHERE c.id = budget_limits.category_id
        AND c.user_id = (select auth.uid())
        AND c.event_id IS NULL
    )
  );

-- ── 5. Integrity CHECK constraints on public.events ──────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'events_date_range_check'
      AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_date_range_check
      CHECK (end_date IS NULL OR end_date >= start_date) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'events_color_hex_check'
      AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_color_hex_check
      CHECK (color_hex ~ '^#[0-9A-Fa-f]{6}$') NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'events_name_length_check'
      AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_name_length_check
      CHECK (char_length(name) <= 100) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'events_description_length_check'
      AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_description_length_check
      CHECK (description IS NULL OR char_length(description) <= 500) NOT VALID;
  END IF;
END;
$$;

-- ── 6. Event budget alert dedup log (service role only) ──────────
CREATE TABLE IF NOT EXISTS public.event_budget_alert_log (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  event_id   uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  threshold  integer NOT NULL CHECK (threshold IN (80, 100)),
  sent_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, event_id, threshold)
);

ALTER TABLE public.event_budget_alert_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_budget_alert_log FROM anon, authenticated;
