-- ============================================================
-- 026_household_automations.sql
-- Household v2 — Phase 4 Automations
-- Idempotent — safe to re-run.
--
-- 1. Ensures private 'receipts' Storage bucket exists and adds
--    household-scoped RLS policies under households/<hid>/...
--    (leaving personal <user_id>/... policies untouched).
-- 2. Upgrades save_shared_expense (+ p_clear_receipt) and
--    submit_settlement to validate household receipt paths.
-- 3. Adds set_member_split_weight RPC for default_split_weight
--    (future expenses only).
-- 4. Adds household_recurring_bills table + RLS + Realtime +
--    save_household_recurring_bill, delete_household_recurring_bill,
--    and materialize_household_recurring_bills RPCs.
-- ============================================================

-- ── 1. Receipts Bucket & Safe UUID Helper ────────────────────

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'receipts',
  'receipts',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION private.try_uuid(val text)
RETURNS uuid
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF val IS NULL OR btrim(val) = '' THEN
    RETURN NULL;
  END IF;
  RETURN btrim(val)::uuid;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.try_uuid(text) FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.try_uuid(text) TO authenticated;

-- Household-scoped storage.objects RLS (personal receipts_*_own policies untouched)
DROP POLICY IF EXISTS "receipts_household_select" ON storage.objects;
CREATE POLICY "receipts_household_select"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'receipts'
    AND (storage.foldername(name))[1] = 'households'
    AND private.try_uuid((storage.foldername(name))[2]) IS NOT NULL
    AND private.is_household_member(private.try_uuid((storage.foldername(name))[2]))
  );

DROP POLICY IF EXISTS "receipts_household_insert" ON storage.objects;
CREATE POLICY "receipts_household_insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'receipts'
    AND (storage.foldername(name))[1] = 'households'
    AND private.try_uuid((storage.foldername(name))[2]) IS NOT NULL
    AND private.is_household_member(private.try_uuid((storage.foldername(name))[2]))
    AND private.is_household_active(private.try_uuid((storage.foldername(name))[2]))
  );

DROP POLICY IF EXISTS "receipts_household_update" ON storage.objects;
CREATE POLICY "receipts_household_update"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'receipts'
    AND (storage.foldername(name))[1] = 'households'
    AND private.try_uuid((storage.foldername(name))[2]) IS NOT NULL
    AND private.is_household_member(private.try_uuid((storage.foldername(name))[2]))
    AND private.is_household_active(private.try_uuid((storage.foldername(name))[2]))
  )
  WITH CHECK (
    bucket_id = 'receipts'
    AND (storage.foldername(name))[1] = 'households'
    AND private.try_uuid((storage.foldername(name))[2]) IS NOT NULL
    AND private.is_household_member(private.try_uuid((storage.foldername(name))[2]))
    AND private.is_household_active(private.try_uuid((storage.foldername(name))[2]))
  );

DROP POLICY IF EXISTS "receipts_household_delete" ON storage.objects;
CREATE POLICY "receipts_household_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'receipts'
    AND (storage.foldername(name))[1] = 'households'
    AND private.try_uuid((storage.foldername(name))[2]) IS NOT NULL
    AND private.is_household_member(private.try_uuid((storage.foldername(name))[2]))
    AND private.is_household_active(private.try_uuid((storage.foldername(name))[2]))
  );

-- ── 2. Upgrade save_shared_expense (+ p_clear_receipt & path validation) ──

DROP FUNCTION IF EXISTS public.save_shared_expense(uuid, uuid, uuid, numeric, text, text, date, text, jsonb, text, text);

CREATE OR REPLACE FUNCTION public.save_shared_expense(
  p_expense_id     uuid,
  p_household_id   uuid,
  p_paid_by        uuid,
  p_amount         numeric,
  p_description    text,
  p_category       text,
  p_date           date,
  p_notes          text,
  p_splits         jsonb,
  p_payment_method text DEFAULT NULL,
  p_receipt_path   text DEFAULT NULL,
  p_clear_receipt  boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_h RECORD;
  v_me RECORD;
  v_is_admin boolean;
  v_old RECORD;
  v_edit_req_id uuid;
  v_grace timestamptz;
  eid uuid;
  total numeric;
  v_amt numeric := round(p_amount, 2);
  v_desc text := btrim(p_description);
  v_cat text := nullif(btrim(p_category), '');
  v_notes text := nullif(btrim(p_notes), '');
  v_pm text := nullif(btrim(p_payment_method), '');
  v_receipt text := nullif(btrim(p_receipt_path), '');
  v_paid_user uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;

  SELECT id, name, status, who_can_log_for_others
    INTO v_h
    FROM public.households
   WHERE id = p_household_id;

  IF v_h IS NULL THEN RAISE EXCEPTION 'Household not found'; END IF;
  IF v_h.status <> 'active' THEN RAISE EXCEPTION 'This household is closed and read-only'; END IF;

  SELECT id, name, role
    INTO v_me
    FROM public.household_members
   WHERE household_id = p_household_id AND user_id = uid AND status = 'active';

  IF v_me IS NULL THEN RAISE EXCEPTION 'Not a member of this household'; END IF;
  v_is_admin := v_me.role IN ('owner', 'admin');

  IF v_amt IS NULL OR v_amt <= 0 THEN RAISE EXCEPTION 'Amount must be greater than 0'; END IF;
  IF nullif(v_desc, '') IS NULL THEN RAISE EXCEPTION 'Description is required'; END IF;
  IF p_splits IS NULL OR jsonb_typeof(p_splits) <> 'array' OR jsonb_array_length(p_splits) = 0 THEN
    RAISE EXCEPTION 'Pick at least one person to split with';
  END IF;

  IF v_receipt IS NOT NULL AND position('households/' || p_household_id::text || '/' in v_receipt) <> 1 THEN
    RAISE EXCEPTION 'Invalid household receipt path';
  END IF;

  SELECT coalesce(sum(round((s->>'share')::numeric, 2)), 0) INTO total FROM jsonb_array_elements(p_splits) s;
  IF total <> v_amt THEN
    RAISE EXCEPTION 'Split shares (%) must add up to the amount (%)', total, v_amt;
  END IF;

  SELECT user_id INTO v_paid_user
    FROM public.household_members
   WHERE id = p_paid_by AND household_id = p_household_id AND status = 'active';
  IF NOT FOUND AND p_expense_id IS NULL THEN
    RAISE EXCEPTION 'Payer must be an active member of this household';
  END IF;

  IF p_expense_id IS NULL THEN
    IF NOT v_is_admin AND v_h.who_can_log_for_others = 'admins_only' AND p_paid_by <> v_me.id THEN
      RAISE EXCEPTION 'Only household admins can log expenses paid by someone else';
    END IF;

    v_grace := now() + interval '7 minutes';
    INSERT INTO public.shared_expenses (
      household_id, paid_by, amount, description, category, expense_date, notes,
      payment_method, receipt_path, grace_until, created_by
    )
    VALUES (
      p_household_id, p_paid_by, v_amt, v_desc, v_cat, p_date, v_notes,
      v_pm, v_receipt, v_grace, uid
    )
    RETURNING id INTO eid;

    INSERT INTO public.shared_expense_splits (expense_id, member_id, household_id, share)
    SELECT eid, (s->>'member_id')::uuid, p_household_id, round((s->>'share')::numeric, 2)
      FROM jsonb_array_elements(p_splits) s;

    PERFORM private.log_household_activity(
      p_household_id, v_me.id, v_me.name, 'expense_created', 'expense', eid,
      format('Added "%s" (%s)', v_desc, v_amt),
      jsonb_build_object('amount', v_amt, 'paid_by', p_paid_by)
    );
  ELSE
    SELECT * INTO v_old
      FROM public.shared_expenses
     WHERE id = p_expense_id AND household_id = p_household_id;
    IF v_old IS NULL THEN RAISE EXCEPTION 'Expense not found'; END IF;

    IF v_is_admin THEN
      v_grace := v_old.grace_until;
    ELSE
      IF v_h.who_can_log_for_others = 'admins_only' AND p_paid_by IS DISTINCT FROM v_old.paid_by AND p_paid_by <> v_me.id THEN
        RAISE EXCEPTION 'Only household admins can reassign who paid';
      END IF;

      IF v_old.created_by = uid AND v_old.grace_until IS NOT NULL AND now() <= v_old.grace_until THEN
        -- Self-edit during grace window does NOT extend grace_until
        v_grace := v_old.grace_until;
      ELSE
        SELECT id INTO v_edit_req_id
          FROM public.household_expense_edit_requests
         WHERE household_id = p_household_id
           AND expense_id = p_expense_id
           AND requested_by_member = v_me.id
           AND status = 'approved'
         ORDER BY reviewed_at DESC NULLS LAST, created_at DESC
         LIMIT 1;

        IF v_edit_req_id IS NULL THEN
          RAISE EXCEPTION '7-minute edit window expired — request admin approval to edit';
        END IF;

        UPDATE public.household_expense_edit_requests
           SET status = 'consumed'
         WHERE id = v_edit_req_id;

        v_grace := now() + interval '7 minutes';
      END IF;
    END IF;

    UPDATE public.shared_expenses
       SET paid_by        = p_paid_by,
           amount         = v_amt,
           description    = v_desc,
           category       = v_cat,
           expense_date   = p_date,
           notes          = v_notes,
           payment_method = v_pm,
           receipt_path   = CASE WHEN p_clear_receipt THEN NULL ELSE coalesce(v_receipt, receipt_path) END,
           grace_until    = v_grace,
           updated_at     = now(),
           updated_by     = uid
     WHERE id = p_expense_id AND household_id = p_household_id
     RETURNING id INTO eid;

    DELETE FROM public.shared_expense_splits WHERE expense_id = eid;
    INSERT INTO public.shared_expense_splits (expense_id, member_id, household_id, share)
    SELECT eid, (s->>'member_id')::uuid, p_household_id, round((s->>'share')::numeric, 2)
      FROM jsonb_array_elements(p_splits) s;

    PERFORM private.log_household_activity(
      p_household_id, v_me.id, v_me.name, 'expense_updated', 'expense', eid,
      format('Edited "%s"', v_desc),
      jsonb_build_object(
        'before', jsonb_build_object('description', v_old.description, 'amount', v_old.amount, 'paid_by', v_old.paid_by, 'date', v_old.expense_date),
        'after',  jsonb_build_object('description', v_desc, 'amount', v_amt, 'paid_by', p_paid_by, 'date', p_date)
      )
    );

    IF v_old.created_by IS NOT NULL AND v_old.created_by <> uid THEN
      PERFORM private.notify_user(
        v_old.created_by, p_household_id, 'expense_edited',
        format('Expense updated in %s', v_h.name),
        format('%s edited "%s" (%s).', v_me.name, v_desc, v_amt),
        'expense', eid, '/household/' || p_household_id::text, false
      );
    END IF;
  END IF;

  RETURN eid;
END;
$$;

REVOKE ALL ON FUNCTION public.save_shared_expense(uuid, uuid, uuid, numeric, text, text, date, text, jsonb, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_shared_expense(uuid, uuid, uuid, numeric, text, text, date, text, jsonb, text, text, boolean) TO authenticated;

-- ── 3. Upgrade submit_settlement (household receipt path validation) ──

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
  p_request_id     uuid DEFAULT NULL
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

  INSERT INTO public.household_settlements (
    household_id, from_member, to_member, amount, settled_on,
    payment_method, reference_code, note, receipt_path,
    status, verified_by_proxy, request_id, created_by
  )
  VALUES (
    p_household_id, p_from_member, p_to_member, v_amt, p_settled_on,
    nullif(btrim(p_payment_method), ''), nullif(btrim(p_reference_code), ''), nullif(btrim(p_note), ''), v_receipt,
    'pending', v_proxy, p_request_id, uid
  )
  RETURNING id INTO sid;

  PERFORM private.log_household_activity(
    p_household_id, v_me.id, v_me.name, 'settlement_submitted', 'settlement', sid,
    format('%s submitted a %s payment to %s (pending verification)', v_from.name, v_amt, v_to.name),
    jsonb_build_object('amount', v_amt, 'from_member', p_from_member, 'to_member', p_to_member, 'proxy', v_proxy)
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

REVOKE ALL ON FUNCTION public.submit_settlement(uuid, uuid, uuid, numeric, date, text, text, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_settlement(uuid, uuid, uuid, numeric, date, text, text, text, text, uuid) TO authenticated;

-- ── 4. Member Default Split Weight RPC ───────────────────────

CREATE OR REPLACE FUNCTION public.set_member_split_weight(
  p_household_id uuid,
  p_member_id    uuid,
  p_weight       numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_me RECORD;
  v_weight numeric;
  v_target_name text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT private.is_household_admin(p_household_id) THEN
    RAISE EXCEPTION 'Only household admins can update split weights';
  END IF;
  IF NOT private.is_household_active(p_household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;
  IF p_weight IS NULL OR p_weight < 0 OR p_weight > 100 THEN
    RAISE EXCEPTION 'Split weight must be between 0 and 100';
  END IF;

  v_weight := round(p_weight, 2);

  SELECT id, name INTO v_me
    FROM public.household_members
   WHERE household_id = p_household_id AND user_id = uid AND status = 'active';

  UPDATE public.household_members
     SET default_split_weight = v_weight
   WHERE id = p_member_id
     AND household_id = p_household_id
     AND status = 'active'
   RETURNING name INTO v_target_name;

  IF v_target_name IS NULL THEN
    RAISE EXCEPTION 'Active member not found';
  END IF;

  PERFORM private.log_household_activity(
    p_household_id, v_me.id, v_me.name, 'member_weight_updated', 'member', p_member_id,
    format('Set %s''s default split weight to %sx', v_target_name, v_weight),
    jsonb_build_object('weight', v_weight)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_member_split_weight(uuid, uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_member_split_weight(uuid, uuid, numeric) TO authenticated;

-- ── 5. Recurring Shared Household Bills ──────────────────────

CREATE TABLE IF NOT EXISTS public.household_recurring_bills (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id            uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  paid_by                 uuid NOT NULL REFERENCES public.household_members(id) ON DELETE CASCADE,
  amount                  numeric(12,2) NOT NULL CHECK (amount > 0),
  description             text NOT NULL,
  category                text,
  payment_method          text,
  notes                   text,
  cadence                 text NOT NULL CHECK (cadence IN ('Weekly', 'Monthly', 'Yearly')),
  start_date              date NOT NULL,
  end_date                date,
  split_mode              text NOT NULL DEFAULT 'equal' CHECK (split_mode IN ('equal', 'weights', 'custom')),
  custom_splits           jsonb,
  is_active               boolean NOT NULL DEFAULT true,
  last_materialized_date  date,
  created_by              uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz,
  CHECK (end_date IS NULL OR end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_hh_recurring_household
  ON public.household_recurring_bills(household_id);

ALTER TABLE public.household_recurring_bills ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hh_recurring_select ON public.household_recurring_bills;
CREATE POLICY hh_recurring_select
  ON public.household_recurring_bills
  FOR SELECT
  USING (private.is_household_member(household_id));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime'
       AND schemaname = 'public'
       AND tablename = 'household_recurring_bills'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.household_recurring_bills;
  END IF;
END $$;

-- ── 6. Recurring Bill RPCs ───────────────────────────────────

CREATE OR REPLACE FUNCTION public.save_household_recurring_bill(
  p_bill_id        uuid DEFAULT NULL,
  p_household_id   uuid DEFAULT NULL,
  p_paid_by        uuid DEFAULT NULL,
  p_amount         numeric DEFAULT NULL,
  p_description    text DEFAULT NULL,
  p_category       text DEFAULT NULL,
  p_payment_method text DEFAULT NULL,
  p_notes          text DEFAULT NULL,
  p_cadence        text DEFAULT 'Monthly',
  p_start_date     date DEFAULT CURRENT_DATE,
  p_end_date       date DEFAULT NULL,
  p_split_mode     text DEFAULT 'equal',
  p_custom_splits  jsonb DEFAULT NULL,
  p_is_active      boolean DEFAULT true
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_me RECORD;
  v_amt numeric := round(p_amount, 2);
  v_desc text := btrim(p_description);
  v_cat text := nullif(btrim(p_category), '');
  v_pm text := nullif(btrim(p_payment_method), '');
  v_notes text := nullif(btrim(p_notes), '');
  v_splits_sum numeric;
  v_bid uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT private.is_household_admin(p_household_id) THEN
    RAISE EXCEPTION 'Only household admins can manage recurring bills';
  END IF;
  IF NOT private.is_household_active(p_household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  IF v_amt IS NULL OR v_amt <= 0 THEN RAISE EXCEPTION 'Amount must be greater than 0'; END IF;
  IF nullif(v_desc, '') IS NULL THEN RAISE EXCEPTION 'Description is required'; END IF;
  IF p_cadence NOT IN ('Weekly', 'Monthly', 'Yearly') THEN
    RAISE EXCEPTION 'Invalid cadence';
  END IF;
  IF p_split_mode NOT IN ('equal', 'weights', 'custom') THEN
    RAISE EXCEPTION 'Invalid split mode';
  END IF;
  IF p_start_date IS NULL THEN RAISE EXCEPTION 'Start date is required'; END IF;
  IF p_end_date IS NOT NULL AND p_end_date < p_start_date THEN
    RAISE EXCEPTION 'End date cannot be before start date';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.household_members
     WHERE id = p_paid_by
       AND household_id = p_household_id
       AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Payer must be an active member of this household';
  END IF;

  IF p_split_mode = 'custom' THEN
    IF p_custom_splits IS NULL OR jsonb_typeof(p_custom_splits) <> 'array' OR jsonb_array_length(p_custom_splits) = 0 THEN
      RAISE EXCEPTION 'Provide custom splits totaling the bill amount';
    END IF;
    SELECT coalesce(sum(round((s->>'share')::numeric, 2)), 0)
      INTO v_splits_sum
      FROM jsonb_array_elements(p_custom_splits) s;
    IF v_splits_sum <> v_amt THEN
      RAISE EXCEPTION 'Custom split shares (%) must equal bill amount (%)', v_splits_sum, v_amt;
    END IF;
  END IF;

  SELECT id, name INTO v_me
    FROM public.household_members
   WHERE household_id = p_household_id AND user_id = uid AND status = 'active';

  IF p_bill_id IS NULL THEN
    INSERT INTO public.household_recurring_bills (
      household_id, paid_by, amount, description, category, payment_method, notes,
      cadence, start_date, end_date, split_mode, custom_splits, is_active, created_by
    )
    VALUES (
      p_household_id, p_paid_by, v_amt, v_desc, v_cat, v_pm, v_notes,
      p_cadence, p_start_date, p_end_date, p_split_mode,
      CASE WHEN p_split_mode = 'custom' THEN p_custom_splits ELSE NULL END,
      coalesce(p_is_active, true), uid
    )
    RETURNING id INTO v_bid;

    PERFORM private.log_household_activity(
      p_household_id, v_me.id, v_me.name, 'recurring_bill_created', 'recurring_bill', v_bid,
      format('Added recurring bill "%s" (%s · %s)', v_desc, v_amt, p_cadence),
      jsonb_build_object('amount', v_amt, 'cadence', p_cadence, 'split_mode', p_split_mode)
    );
  ELSE
    UPDATE public.household_recurring_bills
       SET paid_by        = p_paid_by,
           amount         = v_amt,
           description    = v_desc,
           category       = v_cat,
           payment_method = v_pm,
           notes          = v_notes,
           cadence        = p_cadence,
           start_date     = p_start_date,
           end_date       = p_end_date,
           split_mode     = p_split_mode,
           custom_splits  = CASE WHEN p_split_mode = 'custom' THEN p_custom_splits ELSE NULL END,
           is_active      = coalesce(p_is_active, true),
           updated_at     = now()
     WHERE id = p_bill_id
       AND household_id = p_household_id
     RETURNING id INTO v_bid;

    IF v_bid IS NULL THEN
      RAISE EXCEPTION 'Recurring bill not found';
    END IF;

    PERFORM private.log_household_activity(
      p_household_id, v_me.id, v_me.name, 'recurring_bill_updated', 'recurring_bill', v_bid,
      format('Updated recurring bill "%s" (%s · %s)', v_desc, v_amt, p_cadence),
      jsonb_build_object('amount', v_amt, 'cadence', p_cadence, 'split_mode', p_split_mode, 'is_active', coalesce(p_is_active, true))
    );
  END IF;

  RETURN v_bid;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_household_recurring_bill(p_bill_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_bill RECORD;
  v_me RECORD;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;

  SELECT * INTO v_bill FROM public.household_recurring_bills WHERE id = p_bill_id;
  IF v_bill IS NULL THEN RAISE EXCEPTION 'Recurring bill not found'; END IF;

  IF NOT private.is_household_admin(v_bill.household_id) THEN
    RAISE EXCEPTION 'Only household admins can delete recurring bills';
  END IF;
  IF NOT private.is_household_active(v_bill.household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  SELECT id, name INTO v_me
    FROM public.household_members
   WHERE household_id = v_bill.household_id AND user_id = uid AND status = 'active';

  DELETE FROM public.household_recurring_bills WHERE id = p_bill_id;

  PERFORM private.log_household_activity(
    v_bill.household_id, v_me.id, v_me.name, 'recurring_bill_deleted', 'recurring_bill', p_bill_id,
    format('Deleted recurring bill "%s"', v_bill.description),
    jsonb_build_object('amount', v_bill.amount, 'cadence', v_bill.cadence)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.materialize_household_recurring_bills(
  p_household_id uuid,
  p_today        date DEFAULT CURRENT_DATE
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_me RECORD;
  v_bill RECORD;
  v_member_ids uuid[];
  v_member_weights numeric[];
  v_count integer;
  v_total_cents bigint;
  v_base bigint;
  v_rem bigint;
  v_total_weight numeric;
  v_shares bigint[];
  v_fracs numeric[];
  v_sum_shares bigint;
  v_leftover bigint;
  v_best_idx integer;
  v_best_frac numeric;
  v_custom_sum numeric;
  v_occ date;
  v_last_occ date;
  v_eid uuid;
  v_created integer := 0;
  k integer;
  i integer;
  j integer;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT private.is_household_admin(p_household_id) THEN
    RAISE EXCEPTION 'Only household admins can log recurring bills';
  END IF;
  IF NOT private.is_household_active(p_household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  SELECT id, name INTO v_me
    FROM public.household_members
   WHERE household_id = p_household_id AND user_id = uid AND status = 'active';

  SELECT array_agg(m.id ORDER BY m.created_at ASC, m.id ASC),
         array_agg(greatest(coalesce(m.default_split_weight, 1), 0) ORDER BY m.created_at ASC, m.id ASC)
    INTO v_member_ids, v_member_weights
    FROM public.household_members m
   WHERE m.household_id = p_household_id
     AND m.status = 'active';

  v_count := coalesce(array_length(v_member_ids, 1), 0);
  IF v_count = 0 THEN
    RETURN 0;
  END IF;

  FOR v_bill IN
    SELECT b.*
      FROM public.household_recurring_bills b
      JOIN public.household_members payer
        ON payer.id = b.paid_by
       AND payer.household_id = p_household_id
       AND payer.status = 'active'
     WHERE b.household_id = p_household_id
       AND b.is_active = true
     ORDER BY b.created_at ASC
  LOOP
    v_total_cents := round(v_bill.amount * 100)::bigint;
    v_last_occ := NULL;

    -- Precompute shares array for equal or weights modes
    v_shares := array_fill(0::bigint, ARRAY[v_count]);
    IF v_bill.split_mode = 'weights' THEN
      v_total_weight := 0;
      FOR i IN 1..v_count LOOP
        v_total_weight := v_total_weight + v_member_weights[i];
      END LOOP;

      IF v_total_weight > 0 THEN
        v_fracs := array_fill(0::numeric, ARRAY[v_count]);
        v_sum_shares := 0;
        FOR i IN 1..v_count LOOP
          IF v_member_weights[i] > 0 THEN
            DECLARE
              v_exact numeric := (v_total_cents::numeric * v_member_weights[i]) / v_total_weight;
              v_fl bigint := floor(v_exact)::bigint;
            BEGIN
              v_shares[i] := v_fl;
              v_fracs[i] := v_exact - v_fl;
              v_sum_shares := v_sum_shares + v_fl;
            END;
          END IF;
        END LOOP;
        v_leftover := v_total_cents - v_sum_shares;
        FOR j IN 1..v_leftover LOOP
          v_best_idx := 1;
          v_best_frac := -1;
          FOR i IN 1..v_count LOOP
            IF v_member_weights[i] > 0 AND v_fracs[i] > v_best_frac THEN
              v_best_frac := v_fracs[i];
              v_best_idx := i;
            END IF;
          END LOOP;
          v_shares[v_best_idx] := v_shares[v_best_idx] + 1;
          v_fracs[v_best_idx] := -1;
        END LOOP;
      ELSE
        -- Fallback to equal when every active member has weight 0
        v_base := v_total_cents / v_count;
        v_rem := v_total_cents - (v_base * v_count);
        FOR i IN 1..v_count LOOP
          v_shares[i] := v_base + CASE WHEN i <= v_rem THEN 1 ELSE 0 END;
        END LOOP;
      END IF;
    ELSIF v_bill.split_mode = 'equal' THEN
      v_base := v_total_cents / v_count;
      v_rem := v_total_cents - (v_base * v_count);
      FOR i IN 1..v_count LOOP
        v_shares[i] := v_base + CASE WHEN i <= v_rem THEN 1 ELSE 0 END;
      END LOOP;
    END IF;

    -- Check custom splits sum validity once
    v_custom_sum := -1;
    IF v_bill.split_mode = 'custom' AND v_bill.custom_splits IS NOT NULL AND jsonb_typeof(v_bill.custom_splits) = 'array' AND jsonb_array_length(v_bill.custom_splits) > 0 THEN
      SELECT coalesce(sum(round((s->>'share')::numeric, 2)), 0)
        INTO v_custom_sum
        FROM jsonb_array_elements(v_bill.custom_splits) s;
    END IF;

    FOR k IN 0..2000 LOOP
      IF v_bill.cadence = 'Weekly' THEN
        v_occ := v_bill.start_date + (k * 7);
      ELSIF v_bill.cadence = 'Monthly' THEN
        v_occ := (v_bill.start_date + make_interval(months => k))::date;
      ELSE
        v_occ := (v_bill.start_date + make_interval(years => k))::date;
      END IF;

      EXIT WHEN v_occ > p_today;
      EXIT WHEN v_bill.end_date IS NOT NULL AND v_occ > v_bill.end_date;

      IF v_bill.last_materialized_date IS NOT NULL AND v_occ <= v_bill.last_materialized_date THEN
        CONTINUE;
      END IF;

      INSERT INTO public.shared_expenses (
        household_id, paid_by, amount, description, category, expense_date, notes,
        payment_method, grace_until, created_by
      )
      VALUES (
        p_household_id, v_bill.paid_by, v_bill.amount, v_bill.description, v_bill.category,
        v_occ, v_bill.notes, v_bill.payment_method, now() + interval '7 minutes', uid
      )
      RETURNING id INTO v_eid;

      IF v_bill.split_mode = 'custom' AND v_custom_sum = v_bill.amount THEN
        INSERT INTO public.shared_expense_splits (expense_id, member_id, household_id, share)
        SELECT v_eid, (s->>'member_id')::uuid, p_household_id, round((s->>'share')::numeric, 2)
          FROM jsonb_array_elements(v_bill.custom_splits) s
         WHERE round((s->>'share')::numeric, 2) > 0;
      ELSE
        FOR i IN 1..v_count LOOP
          IF v_shares[i] > 0 THEN
            INSERT INTO public.shared_expense_splits (expense_id, member_id, household_id, share)
            VALUES (v_eid, v_member_ids[i], p_household_id, round(v_shares[i]::numeric / 100, 2));
          END IF;
        END LOOP;
      END IF;

      v_last_occ := v_occ;
      v_created := v_created + 1;
    END LOOP;

    IF v_last_occ IS NOT NULL THEN
      UPDATE public.household_recurring_bills
         SET last_materialized_date = v_last_occ,
             updated_at = now()
       WHERE id = v_bill.id;
    END IF;
  END LOOP;

  IF v_created > 0 THEN
    PERFORM private.log_household_activity(
      p_household_id, v_me.id, v_me.name, 'recurring_bills_materialized', 'recurring_bill', p_household_id,
      format('Logged %s due recurring bill(s)', v_created),
      jsonb_build_object('count', v_created, 'as_of', p_today)
    );
  END IF;

  RETURN v_created;
END;
$$;

REVOKE ALL ON FUNCTION public.save_household_recurring_bill(uuid, uuid, uuid, numeric, text, text, text, text, text, date, date, text, jsonb, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_household_recurring_bill(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.materialize_household_recurring_bills(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_household_recurring_bill(uuid, uuid, uuid, numeric, text, text, text, text, text, date, date, text, jsonb, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_household_recurring_bill(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.materialize_household_recurring_bills(uuid, date) TO authenticated;
