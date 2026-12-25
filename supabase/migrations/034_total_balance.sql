-- ============================================================
-- 034_total_balance.sql
-- Idempotent: safe to re-run.
--
-- An optional total balance the user enters by hand (roadmap 3.8).
--
-- 1) balance_entries: 'set' = "this is what I have now", 'add' = money put
--    in that is not new income. The balance itself is never stored: the app
--    takes the latest 'set' and applies every entry after it.
-- 2) Two profile switches: count lent and debt (on), investments (off).
-- 3) get_my_household_cash(): what the signed-in user themself paid or
--    received in their households. The row policies hide a household once
--    someone leaves it, which would make money they really spent there
--    reappear in their balance.
--
-- Existing rows are untouched. The previous app version keeps working after
-- this, and the new one hides the balance until this has run.
-- Undo: DROP FUNCTION public.get_my_household_cash(date);
--       DROP TABLE public.balance_entries;
--       ALTER TABLE public.profiles DROP COLUMN balance_include_ledger,
--         DROP COLUMN balance_include_investments;
-- ============================================================

-- ── 1. What the user enters ──────────────────────────────────
CREATE TABLE IF NOT EXISTS public.balance_entries (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('set', 'add')),
  amount      numeric(12,2) NOT NULL,
  entry_date  date NOT NULL,
  note        text CHECK (note IS NULL OR char_length(note) <= 200),
  created_at  timestamptz NOT NULL DEFAULT now(),
  -- A balance can be zero; adding nothing makes no sense
  CONSTRAINT balance_entries_amount_check CHECK (amount > 0 OR (kind = 'set' AND amount = 0))
);

ALTER TABLE public.balance_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "balance_entries_own_data" ON public.balance_entries;
CREATE POLICY "balance_entries_own_data" ON public.balance_entries
  FOR ALL
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

REVOKE ALL ON public.balance_entries FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.balance_entries TO authenticated;

CREATE INDEX IF NOT EXISTS idx_balance_entries_user
  ON public.balance_entries (user_id, entry_date);

-- ── 2. What counts, besides everyday and household money ─────
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS balance_include_ledger boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS balance_include_investments boolean NOT NULL DEFAULT false;

-- ── 3. The user's own money in and out of households ─────────
-- Only rows where the caller is the payer or the receiver, whatever their
-- membership status. No other member is named, and the description is left
-- out once the caller is no longer in the household.
CREATE OR REPLACE FUNCTION public.get_my_household_cash(p_from date)
RETURNS TABLE (
  id             uuid,
  kind           text,
  household_name text,
  currency       text,
  amount         numeric,
  moved_on       date,
  label          text,
  created_at     timestamptz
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
         CASE WHEN mine.status = 'active' THEN e.description END, e.created_at
    FROM public.shared_expenses e
    JOIN mine ON mine.member_id = e.paid_by
   WHERE e.expense_date >= p_from
  UNION ALL
  SELECT s.id, 'settlement'::text, mine.hh_name, mine.hh_currency,
         CASE WHEN mine.member_id = s.from_member THEN -s.amount ELSE s.amount END,
         s.settled_on, NULL::text, s.created_at
    FROM public.household_settlements s
    JOIN mine ON mine.member_id IN (s.from_member, s.to_member)
   WHERE s.status = 'verified'
     AND s.settled_on >= p_from;
$$;

REVOKE ALL ON FUNCTION public.get_my_household_cash(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_household_cash(date) TO authenticated;

-- The API caches the schema; without this the table can be unknown for a while
NOTIFY pgrst, 'reload schema';
