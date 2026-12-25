-- ============================================================
-- 035_balance_methods.sql
-- Idempotent: safe to re-run.
--
-- Optional amounts per payment method inside the total balance
-- (roadmap 3.8c).
--
-- 1) balance_method_entries: 'set' = "bKash has this much now", 'move' =
--    money moved between two methods. Neither changes the total. This is a
--    separate table because app versions from before it treat every row in
--    balance_entries as part of the total.
-- 2) balance_entries gets an optional method, for where added money went.
-- 3) get_my_household_cash() also returns the payment method.
--
-- Existing rows are untouched, and the previous app version keeps working.
-- Undo: DROP TABLE public.balance_method_entries;
--       ALTER TABLE public.balance_entries DROP COLUMN payment_method,
--         DROP COLUMN account;
--       DROP FUNCTION public.get_my_household_cash(date);
--       then run section 3 of 034 again.
-- ============================================================

-- ── 1. Amounts per method, and moves between them ────────────
CREATE TABLE IF NOT EXISTS public.balance_method_entries (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind               text NOT NULL CHECK (kind IN ('set', 'move')),
  -- The method for 'set', the one the money left for 'move'
  payment_method     text NOT NULL CHECK (char_length(payment_method) <= 100),
  account            text CHECK (char_length(account) <= 100),
  to_payment_method  text CHECK (char_length(to_payment_method) <= 100),
  to_account         text CHECK (char_length(to_account) <= 100),
  amount             numeric(12,2) NOT NULL,
  entry_date         date NOT NULL,
  note               text CHECK (note IS NULL OR char_length(note) <= 200),
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT balance_method_entries_amount_check CHECK (amount > 0 OR (kind = 'set' AND amount = 0)),
  CONSTRAINT balance_method_entries_to_check CHECK (
    (kind = 'move' AND to_payment_method IS NOT NULL)
    OR (kind = 'set' AND to_payment_method IS NULL AND to_account IS NULL)
  )
);

ALTER TABLE public.balance_method_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "balance_method_entries_own_data" ON public.balance_method_entries;
CREATE POLICY "balance_method_entries_own_data" ON public.balance_method_entries
  FOR ALL
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

REVOKE ALL ON public.balance_method_entries FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.balance_method_entries TO authenticated;

CREATE INDEX IF NOT EXISTS idx_balance_method_entries_user
  ON public.balance_method_entries (user_id, entry_date);

-- ── 2. Where added money went ────────────────────────────────
ALTER TABLE public.balance_entries
  ADD COLUMN IF NOT EXISTS payment_method text CHECK (char_length(payment_method) <= 100),
  ADD COLUMN IF NOT EXISTS account text CHECK (char_length(account) <= 100);

-- ── 3. Household money, now with its payment method ──────────
-- Same rules as in 034. Adding a result column needs a drop first.
DROP FUNCTION IF EXISTS public.get_my_household_cash(date);
CREATE FUNCTION public.get_my_household_cash(p_from date)
RETURNS TABLE (
  id             uuid,
  kind           text,
  household_name text,
  currency       text,
  amount         numeric,
  moved_on       date,
  label          text,
  created_at     timestamptz,
  payment_method text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH mine AS (
    SELECT m.id AS member_id, m.status, h.name AS hh_name, h.currency AS hh_currency
      FROM public.household_members m
      JOIN public.households h ON h.id = m.household_id
     WHERE auth.uid() IS NOT NULL
       AND m.user_id = auth.uid()
  )
  SELECT e.id, 'expense'::text, mine.hh_name, mine.hh_currency, -e.amount, e.expense_date,
         CASE WHEN mine.status = 'active' THEN e.description END, e.created_at, e.payment_method
    FROM public.shared_expenses e
    JOIN mine ON mine.member_id = e.paid_by
   WHERE e.expense_date >= p_from
  UNION ALL
  SELECT s.id, 'settlement'::text, mine.hh_name, mine.hh_currency,
         CASE WHEN mine.member_id = s.from_member THEN -s.amount ELSE s.amount END,
         s.settled_on, NULL::text, s.created_at, s.payment_method
    FROM public.household_settlements s
    JOIN mine ON mine.member_id IN (s.from_member, s.to_member)
   WHERE s.status = 'verified'
     AND s.settled_on >= p_from;
$$;

REVOKE ALL ON FUNCTION public.get_my_household_cash(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_household_cash(date) TO authenticated;

-- The API caches the schema; without this the table can be unknown for a while
NOTIFY pgrst, 'reload schema';
