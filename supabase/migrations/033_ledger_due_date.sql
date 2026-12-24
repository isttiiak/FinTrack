-- ============================================================
-- 033_ledger_due_date.sql
-- Idempotent: safe to re-run.
--
-- An optional "pay back by" date on a lent or debt entry, used for overdue
-- labels and reminders. Existing rows are untouched (NULL = no due date),
-- and the existing row policies already cover the new column.
--
-- Run this before deploying the app version that needs it. The previous app
-- version keeps working after it.
-- Undo: ALTER TABLE public.person_ledger DROP COLUMN due_date;
-- ============================================================

ALTER TABLE public.person_ledger ADD COLUMN IF NOT EXISTS due_date date;

-- The API caches the schema; without this the column can be unknown for a while
NOTIFY pgrst, 'reload schema';
