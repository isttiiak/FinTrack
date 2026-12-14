-- ============================================================
-- 021_event_categories.sql
-- Idempotent — safe to re-run.
--
-- Event-scoped categories:
-- allows an event to have its own custom categories (event_id = <event>)
-- without polluting the user's global category list (event_id IS NULL),
-- while still letting the user promote an event category to main later.
-- ============================================================

ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS event_id uuid REFERENCES public.events(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_categories_event
  ON public.categories(event_id) WHERE event_id IS NOT NULL;
