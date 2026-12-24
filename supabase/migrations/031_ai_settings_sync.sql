-- ============================================================
-- 031_ai_settings_sync.sql
-- Idempotent: safe to re-run.
--
-- Lets a user keep their own Groq API key with their account, so a new
-- device doesn't ask for it again. Optional: nothing is stored until the
-- user saves a key with "Keep this key in my account" on.
--
-- The key is encrypted in Supabase Vault. private.ai_settings only points
-- at it, and is not reachable through the API. The three functions below act
-- on auth.uid() only and take no user id, so nobody can ask for someone
-- else's key. Whoever runs the database can still decrypt Vault, which the
-- Privacy page says.
--
-- Deleting the row (turning sync off, or the account purge) deletes the
-- secret too.
--
-- Touches no existing rows. Run it before deploying the app version that
-- needs it; the previous version keeps working after it.
--
-- Undo:
--   delete from private.ai_settings;  -- also removes the secrets
--   drop table private.ai_settings;
--   drop function public.get_my_ai_settings(), public.delete_my_ai_settings(),
--     public.save_my_ai_settings(text, text, boolean, timestamptz, boolean),
--     private.delete_ai_key_secret();
-- ============================================================

CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS private.ai_settings (
  user_id       uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  key_secret_id uuid NOT NULL,                -- vault.secrets.id
  model         text,
  enabled       boolean NOT NULL DEFAULT true,
  consent_at    timestamptz,                  -- NULL = AI data sharing not agreed
  mask_contacts boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Only the functions below use this table. A user who could write
-- key_secret_id could point it at another secret.
ALTER TABLE private.ai_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.ai_settings FROM PUBLIC, anon, authenticated;

-- ── The secret goes when the row goes ────────────────────────
CREATE OR REPLACE FUNCTION private.delete_ai_key_secret()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  BEGIN
    DELETE FROM vault.secrets WHERE id = OLD.key_secret_id;
  EXCEPTION WHEN insufficient_privilege THEN
    -- Older Vault versions don't allow the delete. Overwrite the key instead,
    -- so this can never block an account deletion.
    PERFORM vault.update_secret(OLD.key_secret_id, 'deleted');
  END;
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION private.delete_ai_key_secret() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS ai_settings_delete_secret ON private.ai_settings;
CREATE TRIGGER ai_settings_delete_secret
  AFTER DELETE ON private.ai_settings
  FOR EACH ROW EXECUTE FUNCTION private.delete_ai_key_secret();

-- ── Read ─────────────────────────────────────────────────────
-- NULL when the user keeps no key with the account.
CREATE OR REPLACE FUNCTION public.get_my_ai_settings()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  uid uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;

  SELECT jsonb_build_object(
           'api_key', s.decrypted_secret,
           'model', a.model,
           'enabled', a.enabled,
           'consent_at', a.consent_at,
           'mask_contacts', a.mask_contacts)
    INTO v_result
    FROM private.ai_settings a
    JOIN vault.decrypted_secrets s ON s.id = a.key_secret_id
   WHERE a.user_id = uid;

  RETURN v_result;
END;
$$;

-- ── Save ─────────────────────────────────────────────────────
-- p_api_key NULL updates the preferences only, and does nothing if no key is
-- stored, so a device that is out of date can't turn sync back on.
CREATE OR REPLACE FUNCTION public.save_my_ai_settings(
  p_api_key text,
  p_model text,
  p_enabled boolean,
  p_consent_at timestamptz,
  p_mask_contacts boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  uid uuid := auth.uid();
  v_key text := btrim(p_api_key);
  v_secret uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF v_key IS NOT NULL AND v_key !~ '^gsk_[A-Za-z0-9_-]{16,200}$' THEN
    RAISE EXCEPTION 'That does not look like a Groq API key';
  END IF;
  IF length(p_model) > 100 THEN RAISE EXCEPTION 'Unknown model'; END IF;

  -- One save at a time per user, so two devices can't leave a stray secret
  PERFORM pg_advisory_xact_lock(hashtextextended('ai_settings:' || uid::text, 0));

  SELECT key_secret_id INTO v_secret FROM private.ai_settings WHERE user_id = uid;

  IF v_secret IS NULL THEN
    IF v_key IS NULL THEN RETURN; END IF;
    v_secret := vault.create_secret(v_key, 'ai_key_' || uid::text, 'Groq API key saved by this user');
    INSERT INTO private.ai_settings (user_id, key_secret_id, model, enabled, consent_at, mask_contacts)
    VALUES (uid, v_secret, p_model, coalesce(p_enabled, true), p_consent_at, coalesce(p_mask_contacts, false));
    RETURN;
  END IF;

  IF v_key IS NOT NULL THEN PERFORM vault.update_secret(v_secret, v_key); END IF;
  UPDATE private.ai_settings
     SET model = p_model,
         enabled = coalesce(p_enabled, enabled),
         consent_at = p_consent_at,
         mask_contacts = coalesce(p_mask_contacts, mask_contacts),
         updated_at = now()
   WHERE user_id = uid;
END;
$$;

-- ── Remove ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.delete_my_ai_settings()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  DELETE FROM private.ai_settings WHERE user_id = uid;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_ai_settings() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_my_ai_settings(text, text, boolean, timestamptz, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_my_ai_settings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_ai_settings() TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_my_ai_settings(text, text, boolean, timestamptz, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_my_ai_settings() TO authenticated;
