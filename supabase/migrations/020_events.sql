-- ============================================================
-- 020_events.sql
-- Idempotent — safe to re-run.
--
-- Events (trips, hangouts, weddings, ceremonies, etc.):
-- groups occasional transactions without creating throwaway
-- categories or double-counting monthly totals.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (char_length(trim(name)) > 0),
  description text,
  color_hex   text NOT NULL DEFAULT '#4FA981',
  start_date  date NOT NULL,
  end_date    date,
  budget      numeric(12,2) CHECK (budget IS NULL OR budget > 0),
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "events_own_data" ON public.events;
CREATE POLICY "events_own_data" ON public.events
  FOR ALL USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_events_user_status
  ON public.events(user_id, status, start_date DESC);

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS event_id uuid REFERENCES public.events(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_event
  ON public.transactions(event_id) WHERE event_id IS NOT NULL;
