-- ============================================================
-- 022_household_personal_link.sql
-- Idempotent — safe to re-run.
--
-- Links optional personal transactions back to the household
-- shared expense or settlement they came from, with partial
-- unique indexes so edits update in place instead of duplicating.
-- ============================================================

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS shared_expense_id uuid REFERENCES public.shared_expenses(id) ON DELETE SET NULL;

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS settlement_id uuid REFERENCES public.household_settlements(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_user_shared_expense
  ON public.transactions(user_id, shared_expense_id)
  WHERE shared_expense_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_user_settlement
  ON public.transactions(user_id, settlement_id)
  WHERE settlement_id IS NOT NULL;
