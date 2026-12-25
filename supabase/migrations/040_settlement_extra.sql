-- ============================================================
-- 040_settlement_extra.sql
-- Idempotent: safe to re-run. Changes no existing amounts or balances.
--
-- People often settle with a round figure: 2,300 for a debt of 2,276.68. The
-- 23.32 used to become a new debt the other way. Now the payer can let the
-- receiver keep it, and the receiver agrees when verifying.
--
-- 1. household_settlements.extra_kept: the part of the payment that settles
--    nothing. While pending it is what the payer offers, once verified it is
--    what was agreed. Balances count amount - extra_kept. The cash that moved
--    is still the full amount, so get_my_household_cash() stays as it is.
-- 2. submit_settlement and verify_settlement take the two consents. Both cap
--    the extra at what is above the real debt.
-- 3. keep_settlement_extra: the payer can still give up the extra later.
-- ============================================================

ALTER TABLE public.household_settlements
  ADD COLUMN IF NOT EXISTS extra_kept numeric(12,2) NOT NULL DEFAULT 0;

ALTER TABLE public.household_settlements DROP CONSTRAINT IF EXISTS household_settlements_extra_kept_check;
ALTER TABLE public.household_settlements
  ADD CONSTRAINT household_settlements_extra_kept_check
  CHECK (extra_kept >= 0 AND extra_kept <= amount);

-- ── 1. Balances leave the kept extra out ─────────────────────

CREATE OR REPLACE FUNCTION private.member_net_balance_cents(p_household_id uuid, p_member_id uuid)
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH paid_expenses AS (
    SELECT coalesce(sum(round(e.amount * 100)::bigint), 0) AS cents
      FROM public.shared_expenses e
     WHERE e.household_id = p_household_id
       AND e.paid_by = p_member_id
  ),
  owed_splits AS (
    SELECT coalesce(sum(round(sp.share * 100)::bigint), 0) AS cents
      FROM public.shared_expense_splits sp
     WHERE sp.household_id = p_household_id
       AND sp.member_id = p_member_id
  ),
  paid_settlements AS (
    SELECT coalesce(sum(round((st.amount - st.extra_kept) * 100)::bigint), 0) AS cents
      FROM public.household_settlements st
     WHERE st.household_id = p_household_id
       AND st.status = 'verified'
       AND st.from_member = p_member_id
  ),
  received_settlements AS (
    SELECT coalesce(sum(round((st.amount - st.extra_kept) * 100)::bigint), 0) AS cents
      FROM public.household_settlements st
     WHERE st.household_id = p_household_id
       AND st.status = 'verified'
       AND st.to_member = p_member_id
  )
  SELECT (SELECT cents FROM paid_expenses)
       - (SELECT cents FROM owed_splits)
       + (SELECT cents FROM paid_settlements)
       - (SELECT cents FROM received_settlements);
$$;
REVOKE ALL ON FUNCTION private.member_net_balance_cents(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- The most one member can owe another: the payer's debt, but no more than the
-- receiver is due. Balances are kept per person, not per pair.
CREATE OR REPLACE FUNCTION private.settlement_owed(p_household_id uuid, p_from_member uuid, p_to_member uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT least(
    greatest(-private.member_net_balance_cents(p_household_id, p_from_member), 0),
    greatest(private.member_net_balance_cents(p_household_id, p_to_member), 0)
  )::numeric / 100;
$$;
REVOKE ALL ON FUNCTION private.settlement_owed(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- ── 2. The payer offers the extra, the receiver agrees ───────

-- Dropped first: a new parameter would otherwise leave two versions behind
DROP FUNCTION IF EXISTS public.submit_settlement(uuid, uuid, uuid, numeric, date, text, text, text, text, uuid);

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
    'pending', v_proxy, p_request_id, uid, v_extra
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

DROP FUNCTION IF EXISTS public.verify_settlement(uuid);

CREATE OR REPLACE FUNCTION public.verify_settlement(
  p_settlement_id uuid,
  p_keep_extra    boolean DEFAULT true
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_st RECORD;
  v_me RECORD;
  v_from RECORD;
  v_to RECORD;
  v_hname text;
  v_proxy boolean;
  v_extra numeric := 0;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT * INTO v_st FROM public.household_settlements WHERE id = p_settlement_id FOR UPDATE;
  IF v_st IS NULL THEN RAISE EXCEPTION 'Payment not found'; END IF;
  IF v_st.status <> 'pending' THEN RAISE EXCEPTION 'Only pending payments can be verified'; END IF;
  IF NOT private.is_household_active(v_st.household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  SELECT name INTO v_hname FROM public.households WHERE id = v_st.household_id;
  SELECT id, name, role INTO v_me
    FROM public.household_members
   WHERE household_id = v_st.household_id AND user_id = uid AND status = 'active';
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not a member of this household'; END IF;

  SELECT id, name, user_id INTO v_from FROM public.household_members WHERE id = v_st.from_member;
  SELECT id, name, user_id INTO v_to   FROM public.household_members WHERE id = v_st.to_member;

  IF v_to.user_id IS NOT NULL THEN
    IF v_to.user_id <> uid THEN
      RAISE EXCEPTION 'Only % can verify receipt of this payment', v_to.name;
    END IF;
    v_proxy := v_st.verified_by_proxy;
  ELSE
    IF v_me.role NOT IN ('owner', 'admin') THEN
      RAISE EXCEPTION 'Only household admins can verify payments for an offline recipient';
    END IF;
    v_proxy := true;
  END IF;

  -- Never more than the payer agreed to, and never money that now clears a debt
  IF coalesce(p_keep_extra, true) THEN
    v_extra := least(
      v_st.extra_kept,
      greatest(v_st.amount - private.settlement_owed(v_st.household_id, v_st.from_member, v_st.to_member), 0)
    );
  END IF;

  UPDATE public.household_settlements
     SET status            = 'verified',
         verified_by       = uid,
         verified_at       = now(),
         verified_by_proxy = v_proxy,
         extra_kept        = v_extra
   WHERE id = p_settlement_id;

  IF v_st.request_id IS NOT NULL THEN
    UPDATE public.household_payment_requests
       SET status = 'fulfilled', resolved_at = now()
     WHERE id = v_st.request_id AND status = 'open';

    UPDATE public.notifications
       SET resolved_at = now()
     WHERE entity_type = 'payment_request' AND entity_id = v_st.request_id AND resolved_at IS NULL;
  END IF;

  UPDATE public.notifications
     SET resolved_at = now()
   WHERE entity_type = 'settlement' AND entity_id = p_settlement_id AND resolved_at IS NULL;

  PERFORM private.log_household_activity(
    v_st.household_id, v_me.id, v_me.name, 'settlement_verified', 'settlement', p_settlement_id,
    format('%s verified %s''s payment of %s to %s', v_me.name, v_from.name, v_st.amount, v_to.name)
      || CASE WHEN v_extra > 0 THEN format(', keeping %s extra', v_extra) ELSE '' END,
    jsonb_build_object('amount', v_st.amount, 'proxy', v_proxy, 'extra', v_extra)
  );

  IF v_from.user_id IS NOT NULL AND v_from.user_id <> uid THEN
    PERFORM private.notify_user(
      v_from.user_id, v_st.household_id, 'settlement_verified',
      format('Payment verified in %s', v_hname),
      format('%s verified your payment of %s.', v_to.name, v_st.amount)
        || CASE
             WHEN v_extra > 0 THEN format(' %s was extra, kept with your consent.', v_extra)
             WHEN v_st.extra_kept > 0 THEN ' The extra was not kept, so it still counts in your balance.'
             ELSE ''
           END,
      'settlement', p_settlement_id, '/household/' || v_st.household_id::text, false
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_settlement(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_settlement(uuid, boolean) TO authenticated;

-- ── 3. The payer gives up the extra after verification ───────
-- Only the payer (or an admin for an offline payer) can do this, because only
-- the payer loses by it. The amount paid never changes.

CREATE OR REPLACE FUNCTION public.keep_settlement_extra(p_settlement_id uuid, p_extra numeric)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_st RECORD;
  v_me RECORD;
  v_from RECORD;
  v_to RECORD;
  v_hname text;
  v_extra numeric;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT * INTO v_st FROM public.household_settlements WHERE id = p_settlement_id FOR UPDATE;
  IF v_st IS NULL OR NOT private.is_household_member(v_st.household_id) THEN
    RAISE EXCEPTION 'Payment not found';
  END IF;
  IF v_st.status <> 'verified' THEN RAISE EXCEPTION 'Only verified payments can have an extra'; END IF;
  IF NOT private.is_household_active(v_st.household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  SELECT name INTO v_hname FROM public.households WHERE id = v_st.household_id;
  SELECT id, name, role INTO v_me
    FROM public.household_members
   WHERE household_id = v_st.household_id AND user_id = uid AND status = 'active';
  SELECT id, name, user_id INTO v_from FROM public.household_members WHERE id = v_st.from_member;
  SELECT id, name, user_id INTO v_to   FROM public.household_members WHERE id = v_st.to_member;

  IF v_from.user_id IS NOT NULL THEN
    IF v_from.user_id <> uid THEN
      RAISE EXCEPTION 'Only % can give up this extra', v_from.name;
    END IF;
  ELSIF v_me.role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Only household admins can do this for an offline member';
  END IF;

  -- No more than is left of the payment, the payer's credit or the receiver's debt
  v_extra := least(
    round(coalesce(p_extra, 0), 2),
    v_st.amount - v_st.extra_kept,
    greatest(
      private.member_net_balance_cents(v_st.household_id, v_st.from_member),
      -private.member_net_balance_cents(v_st.household_id, v_st.to_member),
      0
    )::numeric / 100
  );
  IF v_extra <= 0 THEN RAISE EXCEPTION 'There is no extra left to give up'; END IF;

  UPDATE public.household_settlements
     SET extra_kept = extra_kept + v_extra
   WHERE id = p_settlement_id;

  PERFORM private.log_household_activity(
    v_st.household_id, v_me.id, v_me.name, 'settlement_extra_kept', 'settlement', p_settlement_id,
    format('%s let %s keep the extra %s from a payment of %s', v_from.name, v_to.name, v_extra, v_st.amount),
    jsonb_build_object('amount', v_st.amount, 'extra', v_extra)
  );

  IF v_to.user_id IS NOT NULL AND v_to.user_id <> uid THEN
    PERFORM private.notify_user(
      v_to.user_id, v_st.household_id, 'settlement_extra_kept',
      format('Extra settled in %s', v_hname),
      format('%s let you keep the extra %s. You no longer owe it back.', v_from.name, v_extra),
      'settlement', p_settlement_id, '/household/' || v_st.household_id::text, false
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.keep_settlement_extra(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.keep_settlement_extra(uuid, numeric) TO authenticated;

NOTIFY pgrst, 'reload schema';
