-- ============================================================
-- 042_change_and_remind.sql
-- Idempotent: safe to re-run. Changes no payments and no balances.
--
-- 1. change_settlement: the payer can correct a payment that waits to be
--    confirmed. It cancels the old one and sends the new one in one step, so a
--    failure leaves the old one waiting and the receiver never confirms an
--    amount that is changing under them.
-- 2. remind_payment_request: asks again without a second request. The same
--    notification comes back to the top as unread, at most once an hour.
-- 3. An open request closes by itself when its debt is settled another way.
--    Open requests with nothing left to pay are closed here too.
-- 4. A payment can't be cancelled or rejected in the moment it is confirmed.
-- ============================================================

ALTER TABLE public.household_payment_requests
  ADD COLUMN IF NOT EXISTS reminded_at timestamptz,
  -- Asking for money that isn't owed is allowed. Such a request must not close by itself.
  ADD COLUMN IF NOT EXISTS was_owed boolean;

-- Requests from before this migration: all but a rare few were for a real debt
UPDATE public.household_payment_requests SET was_owed = true WHERE was_owed IS NULL;

CREATE OR REPLACE FUNCTION private.set_request_was_owed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.was_owed := private.settlement_owed(NEW.household_id, NEW.from_member, NEW.to_member) > 0;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.set_request_was_owed() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS household_payment_requests_was_owed ON public.household_payment_requests;
CREATE TRIGGER household_payment_requests_was_owed
  BEFORE INSERT ON public.household_payment_requests
  FOR EACH ROW EXECUTE FUNCTION private.set_request_was_owed();

-- ── 1. Only a waiting payment can be cancelled or rejected ───
-- The functions check this too, but a confirmation can land between their check
-- and their update.

CREATE OR REPLACE FUNCTION private.guard_settlement_close()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'This payment was already confirmed or closed';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.guard_settlement_close() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS household_settlements_guard_close ON public.household_settlements;
CREATE TRIGGER household_settlements_guard_close
  BEFORE UPDATE OF status ON public.household_settlements
  FOR EACH ROW WHEN (NEW.status IN ('cancelled', 'rejected'))
  EXECUTE FUNCTION private.guard_settlement_close();

-- ── 2. Changing a waiting payment ────────────────────────────

CREATE OR REPLACE FUNCTION public.change_settlement(
  p_settlement_id  uuid,
  p_to_member      uuid,
  p_amount         numeric,
  p_settled_on     date,
  p_payment_method text DEFAULT NULL,
  p_reference_code text DEFAULT NULL,
  p_note           text DEFAULT NULL,
  p_receipt_path   text DEFAULT NULL,
  p_extra_kept     numeric DEFAULT 0
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_st RECORD;
  v_me RECORD;
  v_from RECORD;
  v_to_name text;
  sid uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT * INTO v_st FROM public.household_settlements WHERE id = p_settlement_id FOR UPDATE;
  IF v_st.id IS NULL OR NOT private.is_household_member(v_st.household_id) THEN
    RAISE EXCEPTION 'Payment not found';
  END IF;

  SELECT id, name, role INTO v_me
    FROM public.household_members
   WHERE household_id = v_st.household_id AND user_id = uid AND status = 'active';
  SELECT name, user_id INTO v_from FROM public.household_members WHERE id = v_st.from_member;
  SELECT name INTO v_to_name FROM public.household_members WHERE id = v_st.to_member;

  IF v_from.user_id IS NOT NULL THEN
    IF v_from.user_id <> uid THEN
      RAISE EXCEPTION 'Only % can change this payment', v_from.name;
    END IF;
  ELSIF v_me.role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Only household admins can change a payment for an offline member';
  END IF;
  IF v_st.status <> 'pending' THEN
    RAISE EXCEPTION 'This payment was already confirmed or closed, so it can''t be changed';
  END IF;

  UPDATE public.household_settlements SET status = 'cancelled' WHERE id = v_st.id;
  UPDATE public.notifications
     SET resolved_at = now()
   WHERE entity_type = 'settlement' AND entity_id = v_st.id AND resolved_at IS NULL;

  PERFORM private.log_household_activity(
    v_st.household_id, v_me.id, v_me.name, 'settlement_changed', 'settlement', v_st.id,
    format('%s changed the %s payment to %s', v_from.name, v_st.amount, v_to_name),
    jsonb_build_object('amount', v_st.amount, 'new_amount', round(p_amount, 2))
  );

  -- Checks everything else, and answers the open request if there is one
  sid := public.submit_settlement(
    v_st.household_id, v_st.from_member, p_to_member, p_amount, p_settled_on,
    p_payment_method, p_reference_code, p_note, p_receipt_path, NULL, p_extra_kept
  );

  IF p_to_member = v_st.to_member THEN
    UPDATE public.notifications
       SET body = body || format(' This replaces the payment of %s.', v_st.amount)
     WHERE entity_type = 'settlement' AND entity_id = sid AND type = 'settlement_pending';
  END IF;

  RETURN sid;
END;
$$;

REVOKE ALL ON FUNCTION public.change_settlement(uuid, uuid, numeric, date, text, text, text, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_settlement(uuid, uuid, numeric, date, text, text, text, text, numeric) TO authenticated;

-- ── 3. Reminding ─────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.remind_payment_request(p_request_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_req RECORD;
  v_me RECORD;
  v_from RECORD;
  v_hname text;
  v_next timestamptz;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  -- Locked, so two taps can't both pass the hourly limit
  SELECT * INTO v_req FROM public.household_payment_requests WHERE id = p_request_id FOR UPDATE;
  IF v_req.id IS NULL OR NOT private.is_household_member(v_req.household_id) THEN
    RAISE EXCEPTION 'Payment request not found';
  END IF;
  IF NOT private.is_household_active(v_req.household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  SELECT id, name INTO v_me
    FROM public.household_members
   WHERE household_id = v_req.household_id AND user_id = uid AND status = 'active';
  IF v_me.id IS DISTINCT FROM v_req.to_member THEN
    RAISE EXCEPTION 'Only the person who asked can send a reminder';
  END IF;
  IF v_req.status <> 'open' THEN RAISE EXCEPTION 'This request was replaced or closed. Check the latest one.'; END IF;

  SELECT name, user_id, status INTO v_from FROM public.household_members WHERE id = v_req.from_member;
  IF v_from.user_id IS NULL OR v_from.status <> 'active' THEN
    RAISE EXCEPTION '% can''t get reminders in the app', v_from.name;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.household_settlements WHERE request_id = v_req.id AND status = 'pending'
  ) THEN
    RAISE EXCEPTION '% already sent a payment. Confirm or reject it first.', v_from.name;
  END IF;

  v_next := coalesce(v_req.reminded_at, v_req.created_at) + interval '1 hour';
  IF v_next > now() THEN
    RAISE EXCEPTION 'You can remind % again in % min', v_from.name, ceil(extract(epoch FROM v_next - now()) / 60)::int;
  END IF;

  UPDATE public.household_payment_requests SET reminded_at = now() WHERE id = v_req.id;

  -- Taken out and put back, so it is on top, unread, and announced like a new one
  SELECT name INTO v_hname FROM public.households WHERE id = v_req.household_id;
  DELETE FROM public.notifications
   WHERE entity_type = 'payment_request' AND entity_id = v_req.id AND type = 'payment_requested';
  PERFORM private.notify_user(
    v_from.user_id, v_req.household_id, 'payment_requested',
    format('Reminder: payment requested in %s', v_hname),
    format('%s is still waiting for %s from you.', v_me.name, v_req.amount),
    'payment_request', v_req.id, '/household/' || v_req.household_id::text, true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.remind_payment_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remind_payment_request(uuid) TO authenticated;

-- ── 4. Requests close when nothing is owed any more ──────────
-- A request whose payment still waits is left alone: confirming it closes it.

CREATE OR REPLACE FUNCTION private.close_settled_requests(p_household_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req RECORD;
  v_me RECORD;
BEGIN
  FOR v_req IN
    UPDATE public.household_payment_requests r
       SET status = 'cancelled', resolved_at = now()
     WHERE r.household_id = p_household_id AND r.status = 'open' AND r.was_owed
       AND NOT EXISTS (
         SELECT 1 FROM public.household_settlements s WHERE s.request_id = r.id AND s.status = 'pending'
       )
       AND private.settlement_owed(r.household_id, r.from_member, r.to_member) = 0
    RETURNING r.id, r.amount, r.from_member
  LOOP
    UPDATE public.notifications
       SET resolved_at = now()
     WHERE entity_type = 'payment_request' AND entity_id = v_req.id AND resolved_at IS NULL;

    SELECT id, name INTO v_me
      FROM public.household_members
     WHERE household_id = p_household_id AND user_id = auth.uid() AND status = 'active';
    PERFORM private.log_household_activity(
      p_household_id, v_me.id, v_me.name, 'payment_request_closed', 'payment_request', v_req.id,
      format('The request for %s from %s was closed: nothing is owed any more', v_req.amount,
        (SELECT name FROM public.household_members WHERE id = v_req.from_member)),
      jsonb_build_object('amount', v_req.amount)
    );
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION private.close_settled_requests(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.close_settled_requests_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM private.close_settled_requests(CASE WHEN TG_OP = 'DELETE' THEN OLD.household_id ELSE NEW.household_id END);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.close_settled_requests_trigger() FROM PUBLIC, anon, authenticated;

-- Deferred to the end of the transaction: saving an expense writes its shares
-- one by one, and the balance is only right once all of them are there.
DROP TRIGGER IF EXISTS household_settlements_close_requests ON public.household_settlements;
CREATE CONSTRAINT TRIGGER household_settlements_close_requests
  AFTER UPDATE OF status, extra_kept ON public.household_settlements
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION private.close_settled_requests_trigger();

DROP TRIGGER IF EXISTS shared_expense_splits_close_requests ON public.shared_expense_splits;
CREATE CONSTRAINT TRIGGER shared_expense_splits_close_requests
  AFTER INSERT OR UPDATE OR DELETE ON public.shared_expense_splits
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION private.close_settled_requests_trigger();

-- Requests that are already settled
SELECT private.close_settled_requests(household_id)
  FROM (SELECT DISTINCT household_id FROM public.household_payment_requests WHERE status = 'open') h;

NOTIFY pgrst, 'reload schema';
