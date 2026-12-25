-- ============================================================
-- 037_household_message_wording.sql
-- Idempotent: safe to re-run. Touches no existing rows.
--
-- Two household error messages still named the app by its old name. Both
-- functions are the same as in 024 apart from that word.
-- ============================================================

CREATE OR REPLACE FUNCTION public.transfer_household_ownership(
  p_household_id       uuid,
  p_new_owner_member_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_me RECORD;
  v_target RECORD;
  v_hname text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT private.is_household_owner(p_household_id) THEN
    RAISE EXCEPTION 'Only the current owner can transfer ownership';
  END IF;
  IF NOT private.is_household_active(p_household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  SELECT name INTO v_hname FROM public.households WHERE id = p_household_id;
  SELECT id, name INTO v_me
    FROM public.household_members
   WHERE household_id = p_household_id AND user_id = uid AND status = 'active';

  SELECT id, name, user_id, status
    INTO v_target
    FROM public.household_members
   WHERE id = p_new_owner_member_id AND household_id = p_household_id;

  IF v_target IS NULL OR v_target.status <> 'active' THEN
    RAISE EXCEPTION 'Target member must be active';
  END IF;
  IF v_target.user_id IS NULL THEN
    RAISE EXCEPTION 'Ownership can only be transferred to a member with a Pencekeep account';
  END IF;
  IF v_target.id = v_me.id THEN
    RAISE EXCEPTION 'You are already the owner';
  END IF;

  -- Demote old owner first to satisfy partial unique active-owner index
  UPDATE public.household_members
     SET role = 'admin'
   WHERE id = v_me.id;

  UPDATE public.household_members
     SET role = 'owner'
   WHERE id = v_target.id;

  PERFORM private.log_household_activity(
    p_household_id, v_me.id, v_me.name, 'ownership_transferred', 'member', v_target.id,
    format('Transferred ownership from %s to %s', v_me.name, v_target.name),
    jsonb_build_object('from_member', v_me.id, 'to_member', v_target.id)
  );

  PERFORM private.notify_user(
    v_target.user_id, p_household_id, 'ownership_transferred',
    format('You are now owner of %s', v_hname),
    format('%s transferred household ownership of %s to you.', v_me.name, v_hname),
    'member', v_target.id, '/household/' || p_household_id::text || '/settings', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.set_member_role(
  p_household_id uuid,
  p_member_id    uuid,
  p_role         text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_me RECORD;
  v_target RECORD;
  v_hname text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT private.is_household_owner(p_household_id) THEN
    RAISE EXCEPTION 'Only the household owner can promote or demote admins';
  END IF;
  IF NOT private.is_household_active(p_household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;
  IF p_role NOT IN ('admin', 'member') THEN
    RAISE EXCEPTION 'Role must be admin or member';
  END IF;

  SELECT name INTO v_hname FROM public.households WHERE id = p_household_id;
  SELECT id, name INTO v_me
    FROM public.household_members
   WHERE household_id = p_household_id AND user_id = uid AND status = 'active';

  SELECT id, name, user_id, role, status
    INTO v_target
    FROM public.household_members
   WHERE id = p_member_id AND household_id = p_household_id;

  IF v_target IS NULL OR v_target.status <> 'active' THEN
    RAISE EXCEPTION 'Member not found or inactive';
  END IF;
  IF v_target.role = 'owner' THEN
    RAISE EXCEPTION 'Cannot change the owner role here — transfer ownership instead';
  END IF;
  IF p_role = 'admin' AND v_target.user_id IS NULL THEN
    RAISE EXCEPTION 'Only members with a Pencekeep account can be promoted to admin';
  END IF;

  IF v_target.role = p_role THEN RETURN; END IF;

  UPDATE public.household_members SET role = p_role WHERE id = v_target.id;

  PERFORM private.log_household_activity(
    p_household_id, v_me.id, v_me.name, 'member_role_changed', 'member', v_target.id,
    format('Changed %s''s role to %s', v_target.name, p_role),
    jsonb_build_object('member_id', v_target.id, 'old_role', v_target.role, 'new_role', p_role)
  );

  PERFORM private.notify_user(
    v_target.user_id, p_household_id, 'member_role_changed',
    format('Role updated in %s', v_hname),
    format('You are now %s in %s.', CASE WHEN p_role = 'admin' THEN 'an Admin' ELSE 'a Member' END, v_hname),
    'member', v_target.id, '/household/' || p_household_id::text, false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.transfer_household_ownership(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_member_role(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_household_ownership(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_member_role(uuid, uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
