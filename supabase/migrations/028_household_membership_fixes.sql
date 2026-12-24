-- ============================================================
-- 028_household_membership_fixes.sql
-- Idempotent: safe to re-run.
--
-- Deleting an account sets household_members.user_id to NULL but used to
-- leave the row active with its role. A row with no account counts as an
-- unclaimed placeholder, so an owner or admin slot could be claimed by
-- anyone holding the invite code.
--
-- 1) When a member's account goes away, their role drops to 'member'. If
--    they were the owner, ownership passes to the longest-standing admin,
--    else the longest-standing member with an account, else the household
--    is closed. A trigger does this, so it covers every way an account can
--    be deleted, not only the monthly purge.
-- 2) Only 'member' placeholders can be listed or claimed.
-- 3) A removed member can't come back with the code they already had. An
--    admin lets them back in by changing the invite code and sharing it.
-- 4) Repairs rows already left in the state described above.
--
-- No client change is needed: function signatures are unchanged.
-- ============================================================

-- ── 1. When the invite code last changed ─────────────────────
-- NULL = not since this migration, so earlier removals stay in force.
ALTER TABLE public.households
  ADD COLUMN IF NOT EXISTS invite_code_changed_at timestamptz;

CREATE OR REPLACE FUNCTION private.stamp_invite_code_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.invite_code IS DISTINCT FROM OLD.invite_code THEN
    NEW.invite_code_changed_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_households_stamp_invite_code ON public.households;
CREATE TRIGGER trg_households_stamp_invite_code
  BEFORE UPDATE OF invite_code ON public.households
  FOR EACH ROW EXECUTE FUNCTION private.stamp_invite_code_change();

-- ── 2. Ownership handover ────────────────────────────────────
-- Expects the departed owner's row to be demoted already: a household can
-- only have one active owner (household_members_active_owner_uidx).
CREATE OR REPLACE FUNCTION private.hand_over_household(
  p_household_id  uuid,
  p_departed_id   uuid,
  p_departed_name text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hname text;
  v_next RECORD;
BEGIN
  SELECT name INTO v_hname FROM public.households WHERE id = p_household_id;
  IF v_hname IS NULL THEN RETURN; END IF;

  -- Accounts scheduled for deletion come last. If one is all that's left it
  -- still gets the household, and the trigger passes it on when it goes.
  SELECT m.id, m.name, m.user_id
    INTO v_next
    FROM public.household_members m
    JOIN public.profiles p ON p.id = m.user_id
   WHERE m.household_id = p_household_id
     AND m.status = 'active'
     AND m.id <> p_departed_id
   ORDER BY (p.deleted_at IS NOT NULL), (m.role <> 'admin'), m.created_at, m.id
   LIMIT 1;

  IF v_next.id IS NULL THEN
    UPDATE public.households
       SET status = 'disabled', disabled_at = now(), disabled_by = NULL
     WHERE id = p_household_id AND status = 'active';

    PERFORM private.log_household_activity(
      p_household_id, NULL, 'System', 'household_disabled', 'household', p_household_id,
      format('Closed "%s": the owner''s account was deleted and no other member has an account', v_hname),
      jsonb_build_object('reason', 'owner_account_deleted')
    );
    RETURN;
  END IF;

  UPDATE public.household_members SET role = 'owner' WHERE id = v_next.id;

  PERFORM private.log_household_activity(
    p_household_id, NULL, 'System', 'ownership_transferred', 'member', v_next.id,
    format('Ownership passed from %s to %s because the owner''s account was deleted', p_departed_name, v_next.name),
    jsonb_build_object('from_member', p_departed_id, 'to_member', v_next.id, 'reason', 'owner_account_deleted')
  );

  PERFORM private.notify_user(
    v_next.user_id, p_household_id, 'ownership_transferred',
    format('You are now owner of %s', v_hname),
    format('%s''s account was deleted, so ownership of %s passed to you.', p_departed_name, v_hname),
    'member', v_next.id, '/household/' || p_household_id::text || '/settings', false
  );
END;
$$;

-- BEFORE: a row without an account never keeps a privileged role.
CREATE OR REPLACE FUNCTION private.demote_member_without_account()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.role := 'member';
  RETURN NEW;
END;
$$;

-- AFTER: the old owner is demoted by now, so a new one can be set.
CREATE OR REPLACE FUNCTION private.hand_over_after_account_removed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM private.hand_over_household(OLD.household_id, OLD.id, OLD.name);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_household_members_demote_without_account ON public.household_members;
CREATE TRIGGER trg_household_members_demote_without_account
  BEFORE UPDATE OF user_id ON public.household_members
  FOR EACH ROW
  WHEN (OLD.user_id IS NOT NULL AND NEW.user_id IS NULL AND NEW.role <> 'member')
  EXECUTE FUNCTION private.demote_member_without_account();

DROP TRIGGER IF EXISTS trg_household_members_hand_over ON public.household_members;
CREATE TRIGGER trg_household_members_hand_over
  AFTER UPDATE OF user_id ON public.household_members
  FOR EACH ROW
  WHEN (OLD.user_id IS NOT NULL AND NEW.user_id IS NULL AND OLD.role = 'owner' AND OLD.status = 'active')
  EXECUTE FUNCTION private.hand_over_after_account_removed();

-- ── 3. Joining ───────────────────────────────────────────────
-- True while the caller was removed and the code hasn't changed since.
CREATE OR REPLACE FUNCTION private.is_removed_from_household(hid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.household_members m
      JOIN public.households h ON h.id = m.household_id
     WHERE m.household_id = hid
       AND m.user_id = auth.uid()
       AND m.status = 'removed'
       AND (h.invite_code_changed_at IS NULL
            OR m.left_at IS NULL
            OR m.left_at >= h.invite_code_changed_at)
  );
$$;

-- As in 024, plus: refuses removed members, lists only 'member' placeholders.
CREATE OR REPLACE FUNCTION public.household_claimables(p_invite_code text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  h RECORD;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT id, name, color_hex, currency, status, invite_enabled
    INTO h
    FROM public.households
   WHERE invite_code = lower(btrim(p_invite_code));

  IF h.id IS NULL THEN RAISE EXCEPTION 'That invite code is not valid'; END IF;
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

-- As in 024, plus: refuses removed members, claims only 'member'
-- placeholders, and re-activates only the most recent old row (someone who
-- had left twice used to hit the one-active-row-per-account index).
CREATE OR REPLACE FUNCTION public.join_household(p_invite_code text, p_member_id uuid DEFAULT NULL)
RETURNS uuid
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

  SELECT id, name, status, invite_enabled
    INTO h
    FROM public.households
   WHERE invite_code = lower(btrim(p_invite_code));

  IF h.id IS NULL THEN RAISE EXCEPTION 'That invite code is not valid'; END IF;
  IF h.status <> 'active' THEN RAISE EXCEPTION 'This household is currently closed'; END IF;
  IF NOT h.invite_enabled THEN RAISE EXCEPTION 'Invites are currently paused for this household'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.household_members
     WHERE household_id = h.id AND user_id = uid AND status = 'active'
  ) THEN
    RETURN h.id;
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

  RETURN h.id;
END;
$$;

-- ── 4. Grants ────────────────────────────────────────────────
REVOKE ALL ON FUNCTION private.stamp_invite_code_change()               FROM PUBLIC;
REVOKE ALL ON FUNCTION private.hand_over_household(uuid, uuid, text)    FROM PUBLIC;
REVOKE ALL ON FUNCTION private.demote_member_without_account()          FROM PUBLIC;
REVOKE ALL ON FUNCTION private.hand_over_after_account_removed()        FROM PUBLIC;
REVOKE ALL ON FUNCTION private.is_removed_from_household(uuid)          FROM PUBLIC;

REVOKE ALL ON FUNCTION public.household_claimables(text)   FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.join_household(text, uuid)   FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.household_claimables(text)  TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_household(text, uuid)  TO authenticated;

-- ── 5. Repair rows left by accounts deleted before this ran ──
DO $$
DECLARE
  r RECORD;
BEGIN
  UPDATE public.household_members
     SET role = 'member'
   WHERE user_id IS NULL AND role = 'admin';

  FOR r IN
    SELECT id, household_id, name, status
      FROM public.household_members
     WHERE user_id IS NULL AND role = 'owner'
  LOOP
    UPDATE public.household_members SET role = 'member' WHERE id = r.id;
    IF r.status = 'active' THEN
      PERFORM private.hand_over_household(r.household_id, r.id, r.name);
    END IF;
  END LOOP;
END;
$$;
