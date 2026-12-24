-- ============================================================
-- 032_account_deletion.sql
-- Idempotent: safe to re-run. Touches no existing rows.
--
-- 1) delete_my_account_now(): lets someone who has already scheduled their
--    account for deletion skip the rest of the 30-day window.
-- 2) The clean-up of accounts past 30 days runs daily. It ran once a month
--    (011), so an account could stay for up to about 60 days.
-- ============================================================

-- Only ever deletes the caller, and only after the separate "Delete my
-- account" step in Settings, so one stray call can't remove a live account.
-- Household hand-over is done by the trigger from 028.
CREATE OR REPLACE FUNCTION public.delete_my_account_now()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = uid AND deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'This account is not scheduled for deletion';
  END IF;
  DELETE FROM auth.users WHERE id = uid;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_my_account_now() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account_now() TO authenticated;

-- Only if 011 was run here. Scheduling an existing name replaces it.
DO $$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'purge-deleted-users') THEN
      PERFORM cron.schedule('purge-deleted-users', '30 3 * * *', 'select private.purge_deleted_users()');
    END IF;
  END IF;
END;
$$;
