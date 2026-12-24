-- ============================================================
-- 030_invite_code_protection.sql
-- Idempotent: safe to re-run.
--
-- 1) Ten wrong invite codes in an hour block an account from looking up or
--    joining households for the rest of that hour.
-- 2) New custom codes need at least 8 characters (was 6). Existing shorter
--    codes keep working, so the table's own check is unchanged.
--
-- A wrong code is now returned as { "error": … } instead of raised: an
-- exception rolls the transaction back, and the recorded attempt with it.
-- join_household returns { "household_id": … } instead of a bare id.
--
-- DEPLOY THE APP FIRST (v2.1.0 or later), then run this. That version
-- understands both the old and new answers; older ones do not.
-- ============================================================

-- ── 1. Attempts ──────────────────────────────────────────────
-- In the private schema: only the functions below can reach it.
CREATE TABLE IF NOT EXISTS private.invite_attempts (
  user_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_invite_attempts_user ON private.invite_attempts (user_id, attempted_at);
ALTER TABLE private.invite_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.invite_attempts FROM PUBLIC, anon, authenticated;

-- The lock makes one account's lookups run one at a time, so a burst of
-- parallel requests can't slip past the count.
CREATE OR REPLACE FUNCTION private.invite_attempts_exceeded(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('invite:' || p_user_id::text, 0));
  RETURN (
    SELECT count(*) >= 10
      FROM private.invite_attempts
     WHERE user_id = p_user_id
       AND attempted_at > now() - interval '1 hour'
  );
END;
$$;

CREATE OR REPLACE FUNCTION private.record_wrong_invite(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM private.invite_attempts
   WHERE user_id = p_user_id AND attempted_at < now() - interval '1 day';
  INSERT INTO private.invite_attempts (user_id) VALUES (p_user_id);
END;
$$;

REVOKE ALL ON FUNCTION private.invite_attempts_exceeded(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.record_wrong_invite(uuid)      FROM PUBLIC;

-- ── 2. Looking up and joining ────────────────────────────────
-- As in 028, plus the attempt limit.
CREATE OR REPLACE FUNCTION public.household_claimables(p_invite_code text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  h RECORD;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF private.invite_attempts_exceeded(uid) THEN
    RETURN jsonb_build_object('error', 'Too many wrong invite codes. Try again in an hour');
  END IF;
  SELECT id, name, color_hex, currency, status, invite_enabled
    INTO h
    FROM public.households
   WHERE invite_code = lower(btrim(p_invite_code));

  IF h.id IS NULL THEN
    PERFORM private.record_wrong_invite(uid);
    RETURN jsonb_build_object('error', 'That invite code is not valid');
  END IF;
  IF h.status <> 'active' THEN RAISE EXCEPTION 'This household is currently closed'; END IF;
  IF NOT h.invite_enabled THEN RAISE EXCEPTION 'Invites are currently paused for this household'; END IF;
  IF private.is_removed_from_household(h.id) THEN
    RAISE EXCEPTION 'You were removed from this household. Ask an admin for a new invite code';
  END IF;

  RETURN jsonb_build_object(
    'name', h.name,
    'color_hex', h.color_hex,
    'currency', h.currency,
    'members', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'color_hex', m.color_hex) ORDER BY m.created_at)
        FROM public.household_members m
       WHERE m.household_id = h.id
         AND m.user_id IS NULL
         AND m.status = 'active'
         AND m.role = 'member'
    ), '[]'::jsonb)
  );
END;
$$;

-- The return type changes, which CREATE OR REPLACE can't do.
DROP FUNCTION IF EXISTS public.join_household(text, uuid);
CREATE OR REPLACE FUNCTION public.join_household(p_invite_code text, p_member_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  h RECORD;
  who text;
  mid uuid;
  mname text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF private.invite_attempts_exceeded(uid) THEN
    RETURN jsonb_build_object('error', 'Too many wrong invite codes. Try again in an hour');
  END IF;

  SELECT id, name, status, invite_enabled
    INTO h
    FROM public.households
   WHERE invite_code = lower(btrim(p_invite_code));

  IF h.id IS NULL THEN
    PERFORM private.record_wrong_invite(uid);
    RETURN jsonb_build_object('error', 'That invite code is not valid');
  END IF;
  IF h.status <> 'active' THEN RAISE EXCEPTION 'This household is currently closed'; END IF;
  IF NOT h.invite_enabled THEN RAISE EXCEPTION 'Invites are currently paused for this household'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.household_members
     WHERE household_id = h.id AND user_id = uid AND status = 'active'
  ) THEN
    RETURN jsonb_build_object('household_id', h.id);
  END IF;

  IF private.is_removed_from_household(h.id) THEN
    RAISE EXCEPTION 'You were removed from this household. Ask an admin for a new invite code';
  END IF;

  SELECT coalesce(nullif(btrim(full_name), ''), split_part(email, '@', 1), 'Me')
    INTO who
    FROM public.profiles
   WHERE id = uid;

  IF p_member_id IS NOT NULL THEN
    UPDATE public.household_members
       SET user_id = uid
     WHERE id = p_member_id
       AND household_id = h.id
       AND user_id IS NULL
       AND status = 'active'
       AND role = 'member'
     RETURNING id, name INTO mid, mname;
    IF mid IS NULL THEN
      RAISE EXCEPTION 'That member is not available to claim';
    END IF;
  ELSE
    -- Re-activate if user previously left/was removed; otherwise insert new active member
    UPDATE public.household_members
       SET status = 'active',
           left_at = NULL,
           role = 'member'
     WHERE id = (
       SELECT m.id
         FROM public.household_members m
        WHERE m.household_id = h.id
          AND m.user_id = uid
          AND m.status IN ('left', 'removed')
        ORDER BY m.left_at DESC NULLS LAST, m.created_at DESC
        LIMIT 1
     )
     RETURNING id, name INTO mid, mname;

    IF mid IS NULL THEN
      INSERT INTO public.household_members (household_id, user_id, name, role, status)
      VALUES (h.id, uid, coalesce(who, 'Me'), 'member', 'active')
      RETURNING id, name INTO mid, mname;
    END IF;
  END IF;

  PERFORM private.log_household_activity(
    h.id, mid, coalesce(mname, who, 'Member'), 'member_joined', 'member', mid,
    format('%s joined the household', coalesce(mname, who, 'A new member'))
  );

  PERFORM private.notify_household_admins(
    h.id, uid, 'member_joined',
    format('New member in %s', h.name),
    format('%s joined %s.', coalesce(mname, who, 'Someone'), h.name),
    'member', mid, '/household/' || h.id::text, false
  );

  RETURN jsonb_build_object('household_id', h.id);
END;
$$;

-- ── 3. Longer custom codes ───────────────────────────────────
-- As in 024, with a minimum of 8 characters.
CREATE OR REPLACE FUNCTION public.create_household(
  p_name        text,
  p_currency    text DEFAULT 'BDT',
  p_description text DEFAULT NULL,
  p_color_hex   text DEFAULT '#4FA981',
  p_invite_code text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  hid uuid;
  mid uuid;
  who text;
  v_code text;
  v_color text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF nullif(btrim(p_name), '') IS NULL THEN RAISE EXCEPTION 'Household name is required'; END IF;

  v_color := coalesce(nullif(btrim(p_color_hex), ''), '#4FA981');
  IF p_invite_code IS NOT NULL AND btrim(p_invite_code) <> '' THEN
    v_code := lower(btrim(p_invite_code));
    IF v_code !~ '^[a-z0-9][a-z0-9-]{6,22}[a-z0-9]$' THEN
      RAISE EXCEPTION 'Invite code must be 8-24 lowercase letters, numbers, or hyphens';
    END IF;
    IF EXISTS (SELECT 1 FROM public.households WHERE invite_code = v_code) THEN
      RAISE EXCEPTION 'That invite code is already taken';
    END IF;
  ELSE
    v_code := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  END IF;

  SELECT coalesce(nullif(btrim(full_name), ''), split_part(email, '@', 1), 'Me')
    INTO who
    FROM public.profiles
   WHERE id = uid;

  INSERT INTO public.households (name, currency, description, color_hex, invite_code, created_by)
  VALUES (btrim(p_name), upper(btrim(coalesce(nullif(p_currency, ''), 'BDT'))), nullif(btrim(p_description), ''), v_color, v_code, uid)
  RETURNING id INTO hid;

  INSERT INTO public.household_members (household_id, user_id, name, role, color_hex)
  VALUES (hid, uid, coalesce(who, 'Me'), 'owner', '#4FA981')
  RETURNING id INTO mid;

  INSERT INTO public.household_categories (household_id, name, is_default, created_by)
  VALUES
    (hid, 'Rent', true, uid),
    (hid, 'Groceries', true, uid),
    (hid, 'Utilities', true, uid),
    (hid, 'Dining', true, uid),
    (hid, 'Transport', true, uid),
    (hid, 'Household', true, uid),
    (hid, 'Travel', true, uid),
    (hid, 'Other', true, uid);

  INSERT INTO public.household_payment_methods (household_id, name, is_default, created_by)
  VALUES
    (hid, 'Cash', true, uid),
    (hid, 'bKash', true, uid),
    (hid, 'MFS', true, uid),
    (hid, 'Bank Transfer', true, uid);

  PERFORM private.log_household_activity(
    hid, mid, coalesce(who, 'Me'), 'household_created', 'household', hid,
    format('Created household "%s"', btrim(p_name))
  );

  RETURN hid;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_household_invite_code(
  p_household_id uuid,
  p_invite_code  text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_me RECORD;
  v_code text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT private.is_household_admin(p_household_id) THEN
    RAISE EXCEPTION 'Only household admins can change the invite code';
  END IF;
  IF NOT private.is_household_active(p_household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  IF p_invite_code IS NULL OR btrim(p_invite_code) = '' THEN
    v_code := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  ELSE
    v_code := lower(btrim(p_invite_code));
    IF v_code !~ '^[a-z0-9][a-z0-9-]{6,22}[a-z0-9]$' THEN
      RAISE EXCEPTION 'Invite code must be 8-24 lowercase letters, numbers, or hyphens';
    END IF;
    IF EXISTS (SELECT 1 FROM public.households WHERE invite_code = v_code AND id <> p_household_id) THEN
      RAISE EXCEPTION 'That invite code is already taken';
    END IF;
  END IF;

  UPDATE public.households
     SET invite_code = v_code
   WHERE id = p_household_id;

  SELECT id, name INTO v_me
    FROM public.household_members
   WHERE household_id = p_household_id AND user_id = uid AND status = 'active';

  PERFORM private.log_household_activity(
    p_household_id, v_me.id, v_me.name, 'invite_code_updated', 'household', p_household_id,
    'Updated household invite code'
  );

  RETURN v_code;
END;
$$;

-- ── 4. Grants ────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.household_claimables(text)                          FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.join_household(text, uuid)                          FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_household(text, text, text, text, text)      FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_household_invite_code(uuid, text)               FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.household_claimables(text)                       TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_household(text, uuid)                       TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_household(text, text, text, text, text)   TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_household_invite_code(uuid, text)            TO authenticated;
