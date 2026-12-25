-- ============================================================
-- 036_savings_goals.sql
-- Idempotent: safe to re-run.
--
-- Savings goals (roadmap 3.8d).
--
-- 1) savings_goals: a name, a target and an optional deadline.
-- 2) savings_goal_entries: money set aside for a goal (above zero) or
--    taken out again (below zero). It stays part of the total balance and is
--    never an expense, so nothing else reads these rows.
--
-- Existing tables and rows are untouched, and the previous app version keeps
-- working.
-- Undo: DROP TABLE public.savings_goal_entries;
--       DROP TABLE public.savings_goals;
-- ============================================================

-- ── 1. Goals ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.savings_goals (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name           text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  target_amount  numeric(12,2) NOT NULL CHECK (target_amount > 0),
  deadline       date,
  -- Set = done: its money is no longer set aside
  completed_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.savings_goals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "savings_goals_own_data" ON public.savings_goals;
CREATE POLICY "savings_goals_own_data" ON public.savings_goals
  FOR ALL
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

REVOKE ALL ON public.savings_goals FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.savings_goals TO authenticated;

CREATE INDEX IF NOT EXISTS idx_savings_goals_user
  ON public.savings_goals (user_id);

-- ── 2. Money set aside or taken out ──────────────────────────
CREATE TABLE IF NOT EXISTS public.savings_goal_entries (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  goal_id     uuid NOT NULL REFERENCES public.savings_goals(id) ON DELETE CASCADE,
  amount      numeric(12,2) NOT NULL CHECK (amount <> 0),
  entry_date  date NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.savings_goal_entries ENABLE ROW LEVEL SECURITY;

-- The goal must belong to the same user as well
DROP POLICY IF EXISTS "savings_goal_entries_own_data" ON public.savings_goal_entries;
CREATE POLICY "savings_goal_entries_own_data" ON public.savings_goal_entries
  FOR ALL
  USING ((select auth.uid()) = user_id)
  WITH CHECK (
    (select auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM public.savings_goals g
      WHERE g.id = goal_id AND g.user_id = (select auth.uid())
    )
  );

REVOKE ALL ON public.savings_goal_entries FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.savings_goal_entries TO authenticated;

CREATE INDEX IF NOT EXISTS idx_savings_goal_entries_goal
  ON public.savings_goal_entries (goal_id);
CREATE INDEX IF NOT EXISTS idx_savings_goal_entries_user
  ON public.savings_goal_entries (user_id);

NOTIFY pgrst, 'reload schema';
