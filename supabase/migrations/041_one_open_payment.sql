-- ============================================================
-- 041_one_open_payment.sql
-- Idempotent: safe to re-run. Changes no amounts and no balances.
--
-- Pay and Request payment could be pressed again and again for the same debt,
-- and every request stayed payable, however old. Now, between two members:
--
-- 1. Only one request is open. A new one replaces it, and the same one can't
--    be sent twice. Older duplicates that are still open are closed here.
-- 2. A payment that waits for confirmation counts. Nothing more can be paid or
--    requested once it covers the debt. A part payment leaves the rest payable.
-- 3. A payment always answers the open request, wherever it was started. The
--    request's notification is done while the payment waits, and comes back if
--    the payment is rejected or withdrawn.
-- ============================================================

-- ── 1. Payment and request notifications stay in step ────────

CREATE OR REPLACE FUNCTION private.sync_payment_request_notice()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'pending' THEN
    UPDATE public.notifications
       SET resolved_at = now()
     WHERE entity_type = 'payment_request' AND entity_id = NEW.request_id
       AND type = 'payment_requested' AND resolved_at IS NULL;
  ELSIF NEW.status IN ('rejected', 'cancelled') THEN
    UPDATE public.notifications
       SET resolved_at = NULL
     WHERE entity_type = 'payment_request' AND entity_id = NEW.request_id
       AND type = 'payment_requested'
       AND EXISTS (SELECT 1 FROM public.household_payment_requests r WHERE r.id = NEW.request_id AND r.status = 'open');
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.sync_payment_request_notice() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS household_settlements_request_notice ON public.household_settlements;
CREATE TRIGGER household_settlements_request_notice
  AFTER INSERT OR UPDATE OF status, request_id ON public.household_settlements
  FOR EACH ROW WHEN (NEW.request_id IS NOT NULL)
  EXECUTE FUNCTION private.sync_payment_request_notice();

-- ── 2. Close older duplicates, keep the newest request ───────

WITH ranked AS (
  SELECT id, row_number() OVER (
           PARTITION BY household_id, from_member, to_member ORDER BY created_at DESC, id DESC
         ) AS n
    FROM public.household_payment_requests
   WHERE status = 'open'
), closed AS (
  UPDATE public.household_payment_requests r
     SET status = 'cancelled', resolved_at = now()
    FROM ranked
   WHERE ranked.id = r.id AND ranked.n > 1
  RETURNING r.id
)
UPDATE public.notifications n
   SET resolved_at = now()
  FROM closed
 WHERE n.entity_type = 'payment_request' AND n.entity_id = closed.id AND n.resolved_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS household_payment_requests_one_open_idx
  ON public.household_payment_requests (household_id, from_member, to_member)
  WHERE status = 'open';

-- A payment already waiting, sent after the open request, answers that request
UPDATE public.household_settlements s
   SET request_id = r.id
  FROM public.household_payment_requests r
 WHERE r.status = 'open'
   AND s.id = (
     SELECT x.id FROM public.household_settlements x
      WHERE x.household_id = r.household_id AND x.from_member = r.from_member AND x.to_member = r.to_member
        AND x.status = 'pending' AND x.request_id IS NULL AND x.created_at >= r.created_at
      ORDER BY x.created_at, x.id LIMIT 1
   )
   AND NOT EXISTS (
     SELECT 1 FROM public.household_settlements y WHERE y.request_id = r.id AND y.status = 'pending'
   );

-- ── 3. What is already on its way ────────────────────────────
-- Takes a lock first, so two taps or two devices can't both pass the check.

CREATE OR REPLACE FUNCTION private.lock_waiting_payments(p_household_id uuid, p_from_member uuid, p_to_member uuid)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(
    hashtextextended(p_household_id::text || p_from_member::text || p_to_member::text, 0)
  );
  RETURN (
    SELECT coalesce(sum(amount), 0)
      FROM public.household_settlements
     WHERE household_id = p_household_id AND from_member = p_from_member AND to_member = p_to_member
       AND status = 'pending'
  );
END;
$$;
REVOKE ALL ON FUNCTION private.lock_waiting_payments(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- ── 4. Paying ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.submit_settlement(
  p_household_id   uuid,
  p_from_member    uuid,
  p_to_member      uuid,
  p_amount         numeric,
  p_settled_on     date,
  p_payment_method text DEFAULT NULL,
  p_reference_code text DEFAULT NULL,
  p_note           text DEFAULT NULL,
  p_receipt_path   text DEFAULT NULL,
  p_request_id     uuid DEFAULT NULL,
  p_extra_kept     numeric DEFAULT 0
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_me RECORD;
  v_from RECORD;
  v_to RECORD;
  v_hname text;
  v_proxy boolean := false;
  v_amt numeric := round(p_amount, 2);
  v_receipt text := nullif(btrim(p_receipt_path), '');
  v_extra numeric := round(greatest(coalesce(p_extra_kept, 0), 0), 2);
  v_waiting numeric;
  v_request_id uuid;
  sid uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT private.is_household_member(p_household_id) THEN
    RAISE EXCEPTION 'Not a member of this household';
  END IF;
  IF NOT private.is_household_active(p_household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;
  IF p_from_member = p_to_member THEN
    RAISE EXCEPTION 'Payer and recipient must be different members';
  END IF;
  IF v_amt IS NULL OR v_amt <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than 0';
  END IF;
  IF v_receipt IS NOT NULL AND position('households/' || p_household_id::text || '/' in v_receipt) <> 1 THEN
    RAISE EXCEPTION 'Invalid household receipt path';
  END IF;

  SELECT name INTO v_hname FROM public.households WHERE id = p_household_id;
  SELECT id, name, role INTO v_me
    FROM public.household_members
   WHERE household_id = p_household_id AND user_id = uid AND status = 'active';

  SELECT id, name, user_id, status INTO v_from
    FROM public.household_members
   WHERE id = p_from_member AND household_id = p_household_id;
  SELECT id, name, user_id, status INTO v_to
    FROM public.household_members
   WHERE id = p_to_member AND household_id = p_household_id;

  IF v_from IS NULL OR v_from.status <> 'active' OR v_to IS NULL OR v_to.status <> 'active' THEN
    RAISE EXCEPTION 'Both payer and recipient must be active household members';
  END IF;

  IF v_from.user_id IS NOT NULL THEN
    IF v_from.user_id <> uid THEN
      RAISE EXCEPTION 'Only % can submit a payment on their own behalf', v_from.name;
    END IF;
  ELSE
    IF v_me.role NOT IN ('owner', 'admin') THEN
      RAISE EXCEPTION 'Only household admins can submit proxy payments for offline members';
    END IF;
    v_proxy := true;
  END IF;

  v_waiting := private.lock_waiting_payments(p_household_id, p_from_member, p_to_member);
  IF v_waiting > 0 AND v_waiting >= private.settlement_owed(p_household_id, p_from_member, p_to_member) THEN
    RAISE EXCEPTION 'A payment of % to % is already waiting to be confirmed. Withdraw it first to change it.', v_waiting, v_to.name;
  END IF;

  -- An old request can't be paid. One for other people is ignored: the payer changed who is paid in the form.
  IF EXISTS (
    SELECT 1 FROM public.household_payment_requests
     WHERE id = p_request_id AND household_id = p_household_id
       AND from_member = p_from_member AND to_member = p_to_member AND status <> 'open'
  ) THEN
    RAISE EXCEPTION 'This request was replaced or closed. Check the latest one.';
  END IF;

  SELECT r.id INTO v_request_id
    FROM public.household_payment_requests r
   WHERE r.household_id = p_household_id AND r.from_member = p_from_member AND r.to_member = p_to_member
     AND r.status = 'open'
     AND NOT EXISTS (
       SELECT 1 FROM public.household_settlements s WHERE s.request_id = r.id AND s.status = 'pending'
     );

  -- Only money above what is really owed can be given away
  v_extra := least(v_extra, greatest(v_amt - private.settlement_owed(p_household_id, p_from_member, p_to_member), 0));

  INSERT INTO public.household_settlements (
    household_id, from_member, to_member, amount, settled_on,
    payment_method, reference_code, note, receipt_path,
    status, verified_by_proxy, request_id, created_by, extra_kept
  )
  VALUES (
    p_household_id, p_from_member, p_to_member, v_amt, p_settled_on,
    nullif(btrim(p_payment_method), ''), nullif(btrim(p_reference_code), ''), nullif(btrim(p_note), ''), v_receipt,
    'pending', v_proxy, v_request_id, uid, v_extra
  )
  RETURNING id INTO sid;

  PERFORM private.log_household_activity(
    p_household_id, v_me.id, v_me.name, 'settlement_submitted', 'settlement', sid,
    format('%s submitted a %s payment to %s (pending verification)', v_from.name, v_amt, v_to.name)
      || CASE WHEN v_extra > 0 THEN format(', %s of it extra to keep', v_extra) ELSE '' END,
    jsonb_build_object('amount', v_amt, 'from_member', p_from_member, 'to_member', p_to_member, 'proxy', v_proxy, 'extra', v_extra)
  );

  IF v_to.user_id IS NOT NULL THEN
    PERFORM private.notify_user(
      v_to.user_id, p_household_id, 'settlement_pending',
      format('Payment to verify in %s', v_hname),
      format('%s recorded a payment of %s to you. Please verify once received.', v_from.name, v_amt),
      'settlement', sid, '/household/' || p_household_id::text, true
    );
  ELSE
    PERFORM private.notify_household_admins(
      p_household_id, uid, 'settlement_pending',
      format('Offline payment to verify in %s', v_hname),
      format('%s recorded a payment of %s to %s (offline member).', v_from.name, v_amt, v_to.name),
      'settlement', sid, '/household/' || p_household_id::text, true
    );
  END IF;

  RETURN sid;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_settlement(uuid, uuid, uuid, numeric, date, text, text, text, text, uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_settlement(uuid, uuid, uuid, numeric, date, text, text, text, text, uuid, numeric) TO authenticated;

-- ── 5. Requesting ────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.create_payment_request(
  p_household_id uuid,
  p_from_member  uuid,
  p_amount       numeric,
  p_note         text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_me RECORD;
  v_from RECORD;
  v_hname text;
  v_amt numeric := round(p_amount, 2);
  v_note text := nullif(btrim(p_note), '');
  v_waiting numeric;
  v_old RECORD;
  rid uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT private.is_household_active(p_household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;
  IF v_amt IS NULL OR v_amt <= 0 THEN RAISE EXCEPTION 'Amount must be greater than 0'; END IF;

  SELECT name INTO v_hname FROM public.households WHERE id = p_household_id;
  SELECT id, name INTO v_me
    FROM public.household_members
   WHERE household_id = p_household_id AND user_id = uid AND status = 'active';
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not an active member of this household'; END IF;

  SELECT id, name, user_id, status INTO v_from
    FROM public.household_members
   WHERE id = p_from_member AND household_id = p_household_id;
  IF v_from IS NULL OR v_from.status <> 'active' THEN
    RAISE EXCEPTION 'Target member must be active';
  END IF;
  IF v_from.id = v_me.id THEN
    RAISE EXCEPTION 'You cannot request payment from yourself';
  END IF;

  v_waiting := private.lock_waiting_payments(p_household_id, p_from_member, v_me.id);
  IF v_waiting > 0 AND v_waiting >= private.settlement_owed(p_household_id, p_from_member, v_me.id) THEN
    RAISE EXCEPTION '% already sent %. Confirm or reject that payment first.', v_from.name, v_waiting;
  END IF;

  -- One open request per pair: a new one takes the place of the old one
  SELECT id, amount, note INTO v_old
    FROM public.household_payment_requests
   WHERE household_id = p_household_id AND from_member = p_from_member AND to_member = v_me.id AND status = 'open';
  IF FOUND THEN
    IF v_old.amount = v_amt AND v_old.note IS NOT DISTINCT FROM v_note THEN
      RAISE EXCEPTION 'You already requested this from %. Change the amount or the note to send a new one.', v_from.name;
    END IF;
    UPDATE public.household_payment_requests
       SET status = 'cancelled', resolved_at = now()
     WHERE id = v_old.id;
    UPDATE public.notifications
       SET resolved_at = now()
     WHERE entity_type = 'payment_request' AND entity_id = v_old.id AND resolved_at IS NULL;
  END IF;

  INSERT INTO public.household_payment_requests (
    household_id, from_member, to_member, amount, note, created_by
  )
  VALUES (
    p_household_id, p_from_member, v_me.id, v_amt, v_note, uid
  )
  RETURNING id INTO rid;

  PERFORM private.log_household_activity(
    p_household_id, v_me.id, v_me.name, 'payment_requested', 'payment_request', rid,
    format('%s requested %s from %s', v_me.name, v_amt, v_from.name)
      || CASE WHEN v_old.id IS NOT NULL THEN format(', replacing the request for %s', v_old.amount) ELSE '' END,
    jsonb_build_object('amount', v_amt, 'from_member', p_from_member)
  );

  PERFORM private.notify_user(
    v_from.user_id, p_household_id, 'payment_requested',
    format('Payment requested in %s', v_hname),
    format('%s requested %s from you.', v_me.name, v_amt)
      || CASE WHEN v_old.id IS NOT NULL THEN format(' This replaces the request for %s.', v_old.amount) ELSE '' END,
    'payment_request', rid, '/household/' || p_household_id::text, true
  );

  RETURN rid;
END;
$$;

REVOKE ALL ON FUNCTION public.create_payment_request(uuid, uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_payment_request(uuid, uuid, numeric, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
