-- ============================================================
-- 038_invite_shows_joined.sql
-- Idempotent: safe to re-run. Touches no existing rows.
--
-- household_claimables(): the same as in 030, plus two answers for the join
-- screen. 'joined' has the names and colours of members who already use their
-- own account, and nothing else about them. 'my_household_id' is set when the
-- caller is one of them. Still only for a signed-in user with a working code.
-- ============================================================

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
    ), '[]'::jsonb),
    'joined', coalesce((
      SELECT jsonb_agg(jsonb_build_object('name', m.name, 'color_hex', m.color_hex) ORDER BY m.created_at)
        FROM public.household_members m
       WHERE m.household_id = h.id
         AND m.user_id IS NOT NULL
         AND m.status = 'active'
    ), '[]'::jsonb),
    'my_household_id', (
      SELECT m.household_id
        FROM public.household_members m
       WHERE m.household_id = h.id
         AND m.user_id = uid
         AND m.status = 'active'
       LIMIT 1
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.household_claimables(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.household_claimables(text) TO authenticated;

NOTIFY pgrst, 'reload schema';
