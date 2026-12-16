-- ============================================================
-- 024_household_v2.sql
-- Idempotent — safe to re-run.
--
-- Household v2 Foundation:
--   1. Multi-admin governance (owner, admin, member) + single active owner invariant
--   2. Disabled / closed household enforcement (private.is_household_active)
--   3. Immutable household currency (BEFORE UPDATE trigger)
--   4. Soft membership (active, left, removed) + member colors & payout info
--   5. Household-scoped categories & payment methods
--   6. 2-party settlement verification, payment requests, and voiding with reason
--   7. 7-minute expense grace window + admin edit-request approvals
--   8. Tamper-proof household_activity_log & public.notifications + Realtime
-- ============================================================

-- ── 1. Schema Updates: households ───────────────────────────

ALTER TABLE public.households
  ADD COLUMN IF NOT EXISTS color_hex text NOT NULL DEFAULT '#4FA981',
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS monthly_budget numeric(12,2),
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS disabled_at timestamptz,
  ADD COLUMN IF NOT EXISTS disabled_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS invite_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS members_can_invite boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS who_can_log_for_others text NOT NULL DEFAULT 'admins_only';

-- Normalize existing invite codes before applying format check
UPDATE public.households
   SET invite_code = CASE
     WHEN lower(btrim(invite_code)) ~ '^[a-z0-9][a-z0-9-]{4,22}[a-z0-9]$'
       THEN lower(btrim(invite_code))
     ELSE substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)
   END
 WHERE invite_code IS DISTINCT FROM lower(btrim(invite_code))
    OR invite_code !~ '^[a-z0-9][a-z0-9-]{4,22}[a-z0-9]$';

ALTER TABLE public.households DROP CONSTRAINT IF EXISTS households_monthly_budget_check;
ALTER TABLE public.households
  ADD CONSTRAINT households_monthly_budget_check
  CHECK (monthly_budget IS NULL OR monthly_budget > 0);

ALTER TABLE public.households DROP CONSTRAINT IF EXISTS households_status_check;
ALTER TABLE public.households
  ADD CONSTRAINT households_status_check
  CHECK (status IN ('active', 'disabled'));

ALTER TABLE public.households DROP CONSTRAINT IF EXISTS households_who_can_log_check;
ALTER TABLE public.households
  ADD CONSTRAINT households_who_can_log_check
  CHECK (who_can_log_for_others IN ('admins_only', 'everyone'));

ALTER TABLE public.households DROP CONSTRAINT IF EXISTS households_invite_code_format_check;
ALTER TABLE public.households
  ADD CONSTRAINT households_invite_code_format_check
  CHECK (invite_code ~ '^[a-z0-9][a-z0-9-]{4,22}[a-z0-9]$');

-- Immutable household currency after creation
CREATE OR REPLACE FUNCTION public.prevent_household_currency_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION 'Household currency cannot be changed after creation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_households_lock_currency ON public.households;
CREATE TRIGGER trg_households_lock_currency
  BEFORE UPDATE ON public.households
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_household_currency_change();

-- ── 2. Schema Updates: household_members ────────────────────

ALTER TABLE public.household_members
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS left_at timestamptz,
  ADD COLUMN IF NOT EXISTS color_hex text,
  ADD COLUMN IF NOT EXISTS payout_info text,
  ADD COLUMN IF NOT EXISTS default_split_weight numeric(6,2) NOT NULL DEFAULT 1;

ALTER TABLE public.household_members DROP CONSTRAINT IF EXISTS household_members_role_check;
ALTER TABLE public.household_members
  ADD CONSTRAINT household_members_role_check
  CHECK (role IN ('owner', 'admin', 'member'));

ALTER TABLE public.household_members DROP CONSTRAINT IF EXISTS household_members_status_check;
ALTER TABLE public.household_members
  ADD CONSTRAINT household_members_status_check
  CHECK (status IN ('active', 'left', 'removed'));

ALTER TABLE public.household_members DROP CONSTRAINT IF EXISTS household_members_weight_check;
ALTER TABLE public.household_members
  ADD CONSTRAINT household_members_weight_check
  CHECK (default_split_weight >= 0);

-- Replace unconditional unique (household_id, user_id) with partial active unique indexes
ALTER TABLE public.household_members DROP CONSTRAINT IF EXISTS household_members_household_id_user_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS household_members_active_user_uidx
  ON public.household_members (household_id, user_id)
  WHERE status = 'active' AND user_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS household_members_active_owner_uidx
  ON public.household_members (household_id)
  WHERE role = 'owner' AND status = 'active';

-- Deterministic member color backfill for existing rows lacking color_hex
WITH palette AS (
  SELECT ARRAY['#4FA981', '#3B82F6', '#F59E0B', '#EC4899', '#8B5CF6', '#06B6D4', '#F97316', '#10B981', '#6366F1', '#EF4444'] AS colors
),
numbered AS (
  SELECT m.id,
         p.colors[((row_number() OVER (PARTITION BY m.household_id ORDER BY m.created_at, m.id) - 1) % array_length(p.colors, 1)) + 1] AS assigned_color
    FROM public.household_members m
    CROSS JOIN palette p
   WHERE m.color_hex IS NULL
)
UPDATE public.household_members m
   SET color_hex = n.assigned_color
  FROM numbered n
 WHERE m.id = n.id
   AND m.color_hex IS NULL;

-- ── 3. New & Extended Household Tables ──────────────────────

CREATE TABLE IF NOT EXISTS public.household_categories (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name         text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 50),
  is_default   boolean NOT NULL DEFAULT false,
  created_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS household_categories_name_uidx
  ON public.household_categories (household_id, lower(btrim(name)));

CREATE TABLE IF NOT EXISTS public.household_payment_methods (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name         text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 50),
  is_default   boolean NOT NULL DEFAULT false,
  created_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS household_payment_methods_name_uidx
  ON public.household_payment_methods (household_id, lower(btrim(name)));

-- Seed defaults for existing households
INSERT INTO public.household_categories (household_id, name, is_default)
SELECT h.id, c.name, true
  FROM public.households h
  CROSS JOIN (
    VALUES ('Rent'), ('Groceries'), ('Utilities'), ('Dining'),
           ('Transport'), ('Household'), ('Travel'), ('Other')
  ) AS c(name)
ON CONFLICT (household_id, lower(btrim(name))) DO NOTHING;

INSERT INTO public.household_payment_methods (household_id, name, is_default)
SELECT h.id, pm.name, true
  FROM public.households h
  CROSS JOIN (
    VALUES ('Cash'), ('bKash'), ('MFS'), ('Bank Transfer')
  ) AS pm(name)
ON CONFLICT (household_id, lower(btrim(name))) DO NOTHING;

ALTER TABLE public.shared_expenses
  ADD COLUMN IF NOT EXISTS payment_method text,
  ADD COLUMN IF NOT EXISTS receipt_path text,
  ADD COLUMN IF NOT EXISTS grace_until timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.household_payment_requests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  from_member  uuid NOT NULL,
  to_member    uuid NOT NULL,
  amount       numeric(12,2) NOT NULL CHECK (amount > 0),
  note         text,
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fulfilled', 'declined', 'cancelled')),
  created_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  resolved_at  timestamptz,
  CHECK (from_member <> to_member),
  FOREIGN KEY (from_member, household_id) REFERENCES public.household_members (id, household_id) ON DELETE RESTRICT,
  FOREIGN KEY (to_member, household_id)   REFERENCES public.household_members (id, household_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS household_payment_requests_household_idx
  ON public.household_payment_requests (household_id, status, created_at DESC);

ALTER TABLE public.household_settlements
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'verified',
  ADD COLUMN IF NOT EXISTS payment_method text,
  ADD COLUMN IF NOT EXISTS reference_code text,
  ADD COLUMN IF NOT EXISTS receipt_path text,
  ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejection_reason text,
  ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS void_reason text,
  ADD COLUMN IF NOT EXISTS verified_by_proxy boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS request_id uuid REFERENCES public.household_payment_requests(id) ON DELETE SET NULL;

ALTER TABLE public.household_settlements DROP CONSTRAINT IF EXISTS household_settlements_status_check;
ALTER TABLE public.household_settlements
  ADD CONSTRAINT household_settlements_status_check
  CHECK (status IN ('pending', 'verified', 'rejected', 'cancelled', 'voided'));

UPDATE public.household_settlements
   SET verified_at = created_at
 WHERE status = 'verified'
   AND verified_at IS NULL;

CREATE TABLE IF NOT EXISTS public.household_expense_edit_requests (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id        uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  expense_id          uuid NOT NULL,
  requested_by_member uuid NOT NULL,
  reason              text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 300),
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined', 'consumed')),
  reviewed_by_member  uuid,
  review_note         text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  reviewed_at         timestamptz,
  FOREIGN KEY (expense_id, household_id)          REFERENCES public.shared_expenses (id, household_id) ON DELETE CASCADE,
  FOREIGN KEY (requested_by_member, household_id) REFERENCES public.household_members (id, household_id) ON DELETE RESTRICT,
  FOREIGN KEY (reviewed_by_member, household_id)  REFERENCES public.household_members (id, household_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS household_expense_edit_requests_idx
  ON public.household_expense_edit_requests (household_id, expense_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.household_activity_log (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id    uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  actor_member_id uuid,
  actor_name      text NOT NULL,
  action          text NOT NULL,
  entity_type     text NOT NULL,
  entity_id       uuid,
  summary         text NOT NULL,
  metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS household_activity_log_idx
  ON public.household_activity_log (household_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.notifications (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  household_id  uuid REFERENCES public.households(id) ON DELETE CASCADE,
  type          text NOT NULL,
  title         text NOT NULL,
  body          text NOT NULL,
  entity_type   text,
  entity_id     uuid,
  action_url    text,
  is_actionable boolean NOT NULL DEFAULT false,
  read_at       timestamptz,
  resolved_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_unread_idx
  ON public.notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;

-- ── 4. Private Security & Internal Helpers ──────────────────

CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION private.is_household_member(hid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.household_members m
     WHERE m.household_id = hid
       AND m.user_id = auth.uid()
       AND m.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION private.is_household_owner(hid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.household_members m
     WHERE m.household_id = hid
       AND m.user_id = auth.uid()
       AND m.role = 'owner'
       AND m.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION private.is_household_admin(hid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.household_members m
     WHERE m.household_id = hid
       AND m.user_id = auth.uid()
       AND m.role IN ('owner', 'admin')
       AND m.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION private.is_household_active(hid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.households h
     WHERE h.id = hid
       AND h.status = 'active'
  );
$$;

REVOKE ALL ON FUNCTION private.is_household_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_household_owner(uuid)  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_household_admin(uuid)  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_household_active(uuid) FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_household_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_household_owner(uuid)  TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_household_admin(uuid)  TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_household_active(uuid) TO authenticated;

-- Internal helpers (NOT granted to authenticated or anon)
CREATE OR REPLACE FUNCTION private.pick_next_member_color(p_household_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  palette text[] := ARRAY['#4FA981', '#3B82F6', '#F59E0B', '#EC4899', '#8B5CF6', '#06B6D4', '#F97316', '#10B981', '#6366F1', '#EF4444'];
  used text[];
  c text;
  cnt integer;
BEGIN
  SELECT coalesce(array_agg(color_hex), ARRAY[]::text[])
    INTO used
    FROM public.household_members
   WHERE household_id = p_household_id
     AND status = 'active'
     AND color_hex IS NOT NULL;

  FOREACH c IN ARRAY palette LOOP
    IF NOT (c = ANY(used)) THEN
      RETURN c;
    END IF;
  END LOOP;

  SELECT count(*) INTO cnt FROM public.household_members WHERE household_id = p_household_id;
  RETURN palette[(cnt % array_length(palette, 1)) + 1];
END;
$$;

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
    SELECT coalesce(sum(round(st.amount * 100)::bigint), 0) AS cents
      FROM public.household_settlements st
     WHERE st.household_id = p_household_id
       AND st.status = 'verified'
       AND st.from_member = p_member_id
  ),
  received_settlements AS (
    SELECT coalesce(sum(round(st.amount * 100)::bigint), 0) AS cents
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

CREATE OR REPLACE FUNCTION private.log_household_activity(
  p_household_id    uuid,
  p_actor_member_id uuid,
  p_actor_name      text,
  p_action          text,
  p_entity_type     text,
  p_entity_id       uuid,
  p_summary         text,
  p_metadata        jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  aid uuid;
BEGIN
  INSERT INTO public.household_activity_log (
    household_id, actor_member_id, actor_name, action, entity_type, entity_id, summary, metadata
  )
  VALUES (
    p_household_id, p_actor_member_id, coalesce(nullif(btrim(p_actor_name), ''), 'System'),
    p_action, p_entity_type, p_entity_id, p_summary, coalesce(p_metadata, '{}'::jsonb)
  )
  RETURNING id INTO aid;
  RETURN aid;
END;
$$;

CREATE OR REPLACE FUNCTION private.notify_user(
  p_user_id       uuid,
  p_household_id  uuid,
  p_type          text,
  p_title         text,
  p_body          text,
  p_entity_type   text DEFAULT NULL,
  p_entity_id     uuid DEFAULT NULL,
  p_action_url    text DEFAULT NULL,
  p_is_actionable boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  nid uuid;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.notifications (
    user_id, household_id, type, title, body, entity_type, entity_id, action_url, is_actionable
  )
  VALUES (
    p_user_id, p_household_id, p_type, p_title, p_body, p_entity_type, p_entity_id, p_action_url, p_is_actionable
  )
  RETURNING id INTO nid;
  RETURN nid;
END;
$$;

CREATE OR REPLACE FUNCTION private.notify_household_admins(
  p_household_id    uuid,
  p_exclude_user_id uuid,
  p_type            text,
  p_title           text,
  p_body            text,
  p_entity_type     text DEFAULT NULL,
  p_entity_id       uuid DEFAULT NULL,
  p_action_url      text DEFAULT NULL,
  p_is_actionable   boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  adm RECORD;
BEGIN
  FOR adm IN
    SELECT DISTINCT m.user_id
      FROM public.household_members m
     WHERE m.household_id = p_household_id
       AND m.status = 'active'
       AND m.role IN ('owner', 'admin')
       AND m.user_id IS NOT NULL
       AND (p_exclude_user_id IS NULL OR m.user_id <> p_exclude_user_id)
  LOOP
    PERFORM private.notify_user(
      adm.user_id, p_household_id, p_type, p_title, p_body,
      p_entity_type, p_entity_id, p_action_url, p_is_actionable
    );
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION private.pick_next_member_color(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.member_net_balance_cents(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.log_household_activity(uuid, uuid, text, text, text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.notify_user(uuid, uuid, text, text, text, text, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.notify_household_admins(uuid, uuid, text, text, text, text, uuid, text, boolean) FROM PUBLIC, anon, authenticated;

-- Auto-assign member color on insert when omitted
CREATE OR REPLACE FUNCTION public.assign_household_member_default_color()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.color_hex IS NULL THEN
    NEW.color_hex := private.pick_next_member_color(NEW.household_id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_household_members_default_color ON public.household_members;
CREATE TRIGGER trg_household_members_default_color
  BEFORE INSERT ON public.household_members
  FOR EACH ROW
  EXECUTE FUNCTION public.assign_household_member_default_color();

-- ── 5. Row Level Security Lockdown ──────────────────────────

ALTER TABLE public.households                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_members             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_categories          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_payment_methods     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_expenses               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_expense_splits         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_settlements         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_payment_requests    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_expense_edit_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_activity_log        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications                 ENABLE ROW LEVEL SECURITY;

-- households: SELECT for active members, DELETE for owner only; mutations via RPC
DROP POLICY IF EXISTS households_select ON public.households;
DROP POLICY IF EXISTS households_update ON public.households;
DROP POLICY IF EXISTS households_delete ON public.households;
CREATE POLICY households_select ON public.households
  FOR SELECT USING (private.is_household_member(id));
CREATE POLICY households_delete ON public.households
  FOR DELETE USING (private.is_household_owner(id));

-- household_members: SELECT for active members, INSERT placeholders for active admins while household is active
DROP POLICY IF EXISTS members_select ON public.household_members;
DROP POLICY IF EXISTS members_insert ON public.household_members;
DROP POLICY IF EXISTS members_delete ON public.household_members;
CREATE POLICY members_select ON public.household_members
  FOR SELECT USING (private.is_household_member(household_id));
CREATE POLICY members_insert ON public.household_members
  FOR INSERT WITH CHECK (
    private.is_household_admin(household_id)
    AND private.is_household_active(household_id)
    AND user_id IS NULL
    AND role = 'member'
    AND status = 'active'
  );

-- household_categories: active members can read & add custom; admins can delete custom while active
DROP POLICY IF EXISTS hh_categories_select ON public.household_categories;
DROP POLICY IF EXISTS hh_categories_insert ON public.household_categories;
DROP POLICY IF EXISTS hh_categories_delete ON public.household_categories;
CREATE POLICY hh_categories_select ON public.household_categories
  FOR SELECT USING (private.is_household_member(household_id));
CREATE POLICY hh_categories_insert ON public.household_categories
  FOR INSERT WITH CHECK (
    private.is_household_member(household_id)
    AND private.is_household_active(household_id)
    AND is_default = false
  );
CREATE POLICY hh_categories_delete ON public.household_categories
  FOR DELETE USING (
    private.is_household_admin(household_id)
    AND private.is_household_active(household_id)
    AND is_default = false
  );

-- household_payment_methods: active members can read & add custom; admins can delete custom while active
DROP POLICY IF EXISTS hh_payment_methods_select ON public.household_payment_methods;
DROP POLICY IF EXISTS hh_payment_methods_insert ON public.household_payment_methods;
DROP POLICY IF EXISTS hh_payment_methods_delete ON public.household_payment_methods;
CREATE POLICY hh_payment_methods_select ON public.household_payment_methods
  FOR SELECT USING (private.is_household_member(household_id));
CREATE POLICY hh_payment_methods_insert ON public.household_payment_methods
  FOR INSERT WITH CHECK (
    private.is_household_member(household_id)
    AND private.is_household_active(household_id)
    AND is_default = false
  );
CREATE POLICY hh_payment_methods_delete ON public.household_payment_methods
  FOR DELETE USING (
    private.is_household_admin(household_id)
    AND private.is_household_active(household_id)
    AND is_default = false
  );

-- shared_expenses & splits: SELECT only; all writes go through RPCs
DROP POLICY IF EXISTS expenses_select ON public.shared_expenses;
DROP POLICY IF EXISTS expenses_delete ON public.shared_expenses;
CREATE POLICY expenses_select ON public.shared_expenses
  FOR SELECT USING (private.is_household_member(household_id));

DROP POLICY IF EXISTS splits_select ON public.shared_expense_splits;
CREATE POLICY splits_select ON public.shared_expense_splits
  FOR SELECT USING (private.is_household_member(household_id));

-- household_settlements: SELECT only; all writes go through 2-party RPCs
DROP POLICY IF EXISTS settlements_select ON public.household_settlements;
DROP POLICY IF EXISTS settlements_insert ON public.household_settlements;
DROP POLICY IF EXISTS settlements_update ON public.household_settlements;
DROP POLICY IF EXISTS settlements_delete ON public.household_settlements;
CREATE POLICY settlements_select ON public.household_settlements
  FOR SELECT USING (private.is_household_member(household_id));

-- payment_requests & expense_edit_requests: SELECT only; writes go through RPCs
DROP POLICY IF EXISTS hh_payment_requests_select ON public.household_payment_requests;
CREATE POLICY hh_payment_requests_select ON public.household_payment_requests
  FOR SELECT USING (private.is_household_member(household_id));

DROP POLICY IF EXISTS hh_edit_requests_select ON public.household_expense_edit_requests;
CREATE POLICY hh_edit_requests_select ON public.household_expense_edit_requests
  FOR SELECT USING (private.is_household_member(household_id));

-- household_activity_log: append-only via SECURITY DEFINER helpers
DROP POLICY IF EXISTS hh_activity_select ON public.household_activity_log;
CREATE POLICY hh_activity_select ON public.household_activity_log
  FOR SELECT USING (private.is_household_member(household_id));
REVOKE INSERT, UPDATE, DELETE ON public.household_activity_log FROM anon, authenticated;

-- notifications: own SELECT + read_at update via RPC; insert/delete revoked
DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
DROP POLICY IF EXISTS notifications_update_own ON public.notifications;
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT USING ((select auth.uid()) = user_id);
CREATE POLICY notifications_update_own ON public.notifications
  FOR UPDATE
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
REVOKE INSERT, DELETE ON public.notifications FROM anon, authenticated;

-- ── 6. SECURITY DEFINER RPCs ────────────────────────────────

-- Drop old overloads so legacy signatures cannot bypass v2 invariants
DROP FUNCTION IF EXISTS public.create_household(text, text);
DROP FUNCTION IF EXISTS public.save_shared_expense(uuid, uuid, uuid, numeric, text, text, date, text, jsonb);

-- 6.1 create_household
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
    IF v_code !~ '^[a-z0-9][a-z0-9-]{4,22}[a-z0-9]$' THEN
      RAISE EXCEPTION 'Invite code must be 6-24 lowercase letters, numbers, or hyphens';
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

-- 6.2 household_claimables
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
    ), '[]'::jsonb)
  );
END;
$$;

-- 6.3 join_household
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
     WHERE household_id = h.id
       AND user_id = uid
       AND status IN ('left', 'removed')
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

-- 6.4 get_household_invite
CREATE OR REPLACE FUNCTION public.get_household_invite(p_household_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  h RECORD;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT private.is_household_member(p_household_id) THEN
    RAISE EXCEPTION 'Not a member of this household';
  END IF;

  SELECT invite_code, invite_enabled, members_can_invite
    INTO h
    FROM public.households
   WHERE id = p_household_id;

  IF h IS NULL THEN RAISE EXCEPTION 'Household not found'; END IF;

  IF NOT private.is_household_admin(p_household_id) AND NOT h.members_can_invite THEN
    RAISE EXCEPTION 'Only household admins can view or share invite codes';
  END IF;

  RETURN jsonb_build_object(
    'invite_code', h.invite_code,
    'invite_enabled', h.invite_enabled,
    'members_can_invite', h.members_can_invite
  );
END;
$$;

-- 6.5 set_household_invite_code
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
    IF v_code !~ '^[a-z0-9][a-z0-9-]{4,22}[a-z0-9]$' THEN
      RAISE EXCEPTION 'Invite code must be 6-24 lowercase letters, numbers, or hyphens';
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

-- 6.6 update_household_settings
CREATE OR REPLACE FUNCTION public.update_household_settings(
  p_household_id          uuid,
  p_name                  text DEFAULT NULL,
  p_description           text DEFAULT NULL,
  p_color_hex             text DEFAULT NULL,
  p_monthly_budget        numeric DEFAULT NULL,
  p_clear_monthly_budget  boolean DEFAULT false,
  p_invite_enabled        boolean DEFAULT NULL,
  p_members_can_invite    boolean DEFAULT NULL,
  p_who_can_log_for_others text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_me RECORD;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT private.is_household_admin(p_household_id) THEN
    RAISE EXCEPTION 'Only household admins can update settings';
  END IF;
  IF NOT private.is_household_active(p_household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  IF p_name IS NOT NULL AND nullif(btrim(p_name), '') IS NULL THEN
    RAISE EXCEPTION 'Household name cannot be empty';
  END IF;
  IF p_monthly_budget IS NOT NULL AND p_monthly_budget <= 0 THEN
    RAISE EXCEPTION 'Monthly budget must be greater than 0';
  END IF;
  IF p_who_can_log_for_others IS NOT NULL AND p_who_can_log_for_others NOT IN ('admins_only', 'everyone') THEN
    RAISE EXCEPTION 'Invalid expense permission setting';
  END IF;

  UPDATE public.households
     SET name                   = coalesce(nullif(btrim(p_name), ''), name),
         description            = CASE WHEN p_description IS NULL THEN description ELSE nullif(btrim(p_description), '') END,
         color_hex              = coalesce(nullif(btrim(p_color_hex), ''), color_hex),
         monthly_budget         = CASE
                                    WHEN p_clear_monthly_budget THEN NULL
                                    WHEN p_monthly_budget IS NOT NULL THEN round(p_monthly_budget, 2)
                                    ELSE monthly_budget
                                  END,
         invite_enabled         = coalesce(p_invite_enabled, invite_enabled),
         members_can_invite     = coalesce(p_members_can_invite, members_can_invite),
         who_can_log_for_others = coalesce(p_who_can_log_for_others, who_can_log_for_others)
   WHERE id = p_household_id;

  SELECT id, name INTO v_me
    FROM public.household_members
   WHERE household_id = p_household_id AND user_id = uid AND status = 'active';

  PERFORM private.log_household_activity(
    p_household_id, v_me.id, v_me.name, 'settings_updated', 'household', p_household_id,
    'Updated household settings'
  );
END;
$$;

-- 6.7 set_household_status (Owner only)
CREATE OR REPLACE FUNCTION public.set_household_status(
  p_household_id uuid,
  p_status       text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_me RECORD;
  v_h RECORD;
  v_m RECORD;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT private.is_household_owner(p_household_id) THEN
    RAISE EXCEPTION 'Only the household owner can close or re-open this household';
  END IF;
  IF p_status NOT IN ('active', 'disabled') THEN
    RAISE EXCEPTION 'Invalid household status';
  END IF;

  SELECT id, name, status INTO v_h FROM public.households WHERE id = p_household_id;
  IF v_h IS NULL THEN RAISE EXCEPTION 'Household not found'; END IF;
  IF v_h.status = p_status THEN RETURN; END IF;

  UPDATE public.households
     SET status      = p_status,
         disabled_at = CASE WHEN p_status = 'disabled' THEN now() ELSE NULL END,
         disabled_by = CASE WHEN p_status = 'disabled' THEN uid ELSE NULL END
   WHERE id = p_household_id;

  SELECT id, name INTO v_me
    FROM public.household_members
   WHERE household_id = p_household_id AND user_id = uid AND status = 'active';

  PERFORM private.log_household_activity(
    p_household_id, v_me.id, v_me.name,
    CASE WHEN p_status = 'disabled' THEN 'household_disabled' ELSE 'household_reopened' END,
    'household', p_household_id,
    CASE WHEN p_status = 'disabled'
      THEN format('Closed household "%s" (read-only)', v_h.name)
      ELSE format('Re-opened household "%s"', v_h.name)
    END
  );

  FOR v_m IN
    SELECT user_id FROM public.household_members
     WHERE household_id = p_household_id AND status = 'active' AND user_id IS NOT NULL AND user_id <> uid
  LOOP
    PERFORM private.notify_user(
      v_m.user_id, p_household_id,
      CASE WHEN p_status = 'disabled' THEN 'household_disabled' ELSE 'household_reopened' END,
      CASE WHEN p_status = 'disabled' THEN format('%s closed', v_h.name) ELSE format('%s re-opened', v_h.name) END,
      CASE WHEN p_status = 'disabled'
        THEN format('%s closed %s. History and reports remain read-only.', coalesce(v_me.name, 'Owner'), v_h.name)
        ELSE format('%s re-opened %s for new expenses and payments.', coalesce(v_me.name, 'Owner'), v_h.name)
      END,
      'household', p_household_id, '/household/' || p_household_id::text, false
    );
  END LOOP;
END;
$$;

-- 6.8 transfer_household_ownership (Owner only)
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
    RAISE EXCEPTION 'Ownership can only be transferred to a member with a FinTrack account';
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

-- 6.9 set_member_role (Owner only)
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
    RAISE EXCEPTION 'Only members with a FinTrack account can be promoted to admin';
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

-- 6.10 update_my_member_profile
CREATE OR REPLACE FUNCTION public.update_my_member_profile(
  p_household_id uuid,
  p_name         text DEFAULT NULL,
  p_color_hex    text DEFAULT NULL,
  p_payout_info  text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_me RECORD;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT private.is_household_member(p_household_id) THEN
    RAISE EXCEPTION 'Not a member of this household';
  END IF;
  IF NOT private.is_household_active(p_household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;
  IF p_name IS NOT NULL AND nullif(btrim(p_name), '') IS NULL THEN
    RAISE EXCEPTION 'Display name cannot be empty';
  END IF;

  SELECT id INTO v_me
    FROM public.household_members
   WHERE household_id = p_household_id AND user_id = uid AND status = 'active';

  UPDATE public.household_members
     SET name        = coalesce(nullif(btrim(p_name), ''), name),
         color_hex   = coalesce(nullif(btrim(p_color_hex), ''), color_hex),
         payout_info = CASE WHEN p_payout_info IS NULL THEN payout_info ELSE nullif(btrim(p_payout_info), '') END
   WHERE id = v_me.id;
END;
$$;

-- 6.11 leave_household
CREATE OR REPLACE FUNCTION public.leave_household(p_household_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_me RECORD;
  v_hname text;
  v_bal bigint;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT private.is_household_active(p_household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  SELECT name INTO v_hname FROM public.households WHERE id = p_household_id;
  SELECT id, name, role
    INTO v_me
    FROM public.household_members
   WHERE household_id = p_household_id AND user_id = uid AND status = 'active';

  IF v_me IS NULL THEN RAISE EXCEPTION 'Not an active member of this household'; END IF;
  IF v_me.role = 'owner' THEN
    RAISE EXCEPTION 'Transfer household ownership before leaving';
  END IF;

  v_bal := private.member_net_balance_cents(p_household_id, v_me.id);
  IF v_bal <> 0 THEN
    RAISE EXCEPTION 'You must settle your balance before leaving this household';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.household_settlements
     WHERE household_id = p_household_id
       AND status = 'pending'
       AND (from_member = v_me.id OR to_member = v_me.id)
  ) THEN
    RAISE EXCEPTION 'Resolve pending settlements before leaving this household';
  END IF;

  UPDATE public.household_payment_requests
     SET status = 'cancelled', resolved_at = now()
   WHERE household_id = p_household_id
     AND status = 'open'
     AND (from_member = v_me.id OR to_member = v_me.id);

  UPDATE public.household_members
     SET status = 'left', left_at = now(), role = 'member'
   WHERE id = v_me.id;

  PERFORM private.log_household_activity(
    p_household_id, v_me.id, v_me.name, 'member_left', 'member', v_me.id,
    format('%s left the household', v_me.name)
  );

  PERFORM private.notify_household_admins(
    p_household_id, uid, 'member_left',
    format('%s left %s', v_me.name, v_hname),
    format('%s left %s.', v_me.name, v_hname),
    'member', v_me.id, '/household/' || p_household_id::text, false
  );
END;
$$;

-- 6.12 remove_household_member
CREATE OR REPLACE FUNCTION public.remove_household_member(
  p_household_id uuid,
  p_member_id    uuid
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
  IF NOT private.is_household_admin(p_household_id) THEN
    RAISE EXCEPTION 'Only household admins can remove members';
  END IF;
  IF NOT private.is_household_active(p_household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  SELECT name INTO v_hname FROM public.households WHERE id = p_household_id;
  SELECT id, name, role
    INTO v_me
    FROM public.household_members
   WHERE household_id = p_household_id AND user_id = uid AND status = 'active';

  SELECT id, name, user_id, role, status
    INTO v_target
    FROM public.household_members
   WHERE id = p_member_id AND household_id = p_household_id;

  IF v_target IS NULL OR v_target.status <> 'active' THEN
    RAISE EXCEPTION 'Member not found or already inactive';
  END IF;
  IF v_target.id = v_me.id THEN
    RAISE EXCEPTION 'Use Leave Household to remove yourself';
  END IF;
  IF v_target.role = 'owner' THEN
    RAISE EXCEPTION 'The household owner cannot be removed';
  END IF;
  IF v_target.role = 'admin' AND v_me.role <> 'owner' THEN
    RAISE EXCEPTION 'Only the owner can remove another admin';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.household_settlements
     WHERE household_id = p_household_id
       AND status = 'pending'
       AND (from_member = v_target.id OR to_member = v_target.id)
  ) THEN
    RAISE EXCEPTION 'Verify or cancel pending settlements for this member before removing them';
  END IF;

  UPDATE public.household_payment_requests
     SET status = 'cancelled', resolved_at = now()
   WHERE household_id = p_household_id
     AND status = 'open'
     AND (from_member = v_target.id OR to_member = v_target.id);

  UPDATE public.household_members
     SET status = 'removed', left_at = now(), role = 'member'
   WHERE id = v_target.id;

  PERFORM private.log_household_activity(
    p_household_id, v_me.id, v_me.name, 'member_removed', 'member', v_target.id,
    format('Removed %s from the household', v_target.name)
  );

  PERFORM private.notify_user(
    v_target.user_id, p_household_id, 'member_removed',
    format('Removed from %s', v_hname),
    format('%s removed you from %s.', v_me.name, v_hname),
    'household', p_household_id, '/household', false
  );
END;
$$;

-- 6.13 unlink_placeholder_member
CREATE OR REPLACE FUNCTION public.unlink_placeholder_member(
  p_household_id uuid,
  p_member_id    uuid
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
  v_old_uid uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT private.is_household_admin(p_household_id) THEN
    RAISE EXCEPTION 'Only household admins can unlink a member account';
  END IF;
  IF NOT private.is_household_active(p_household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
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
  IF v_target.role <> 'member' THEN
    RAISE EXCEPTION 'Demote this member from admin before unlinking their account';
  END IF;
  IF v_target.user_id IS NULL THEN
    RAISE EXCEPTION 'This member is already unlinked';
  END IF;

  v_old_uid := v_target.user_id;
  UPDATE public.household_members SET user_id = NULL WHERE id = v_target.id;

  PERFORM private.log_household_activity(
    p_household_id, v_me.id, v_me.name, 'member_unlinked', 'member', v_target.id,
    format('Unlinked account from placeholder "%s"', v_target.name)
  );

  PERFORM private.notify_user(
    v_old_uid, p_household_id, 'member_unlinked',
    format('Unlinked from %s', v_hname),
    format('An admin unlinked your account from "%s" in %s.', v_target.name, v_hname),
    'household', p_household_id, '/household', false
  );
END;
$$;

-- 6.14 save_shared_expense (with who_can_log_for_others, 7-min grace, edit approvals, and diff log)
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
  p_receipt_path   text DEFAULT NULL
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
      v_pm, nullif(btrim(p_receipt_path), ''), v_grace, uid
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
           receipt_path   = coalesce(nullif(btrim(p_receipt_path), ''), receipt_path),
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

-- 6.15 delete_shared_expense
CREATE OR REPLACE FUNCTION public.delete_shared_expense(p_expense_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_exp RECORD;
  v_me RECORD;
  v_hname text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;

  SELECT * INTO v_exp FROM public.shared_expenses WHERE id = p_expense_id;
  IF v_exp IS NULL THEN RAISE EXCEPTION 'Expense not found'; END IF;

  IF NOT private.is_household_active(v_exp.household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  SELECT name INTO v_hname FROM public.households WHERE id = v_exp.household_id;
  SELECT id, name, role INTO v_me
    FROM public.household_members
   WHERE household_id = v_exp.household_id AND user_id = uid AND status = 'active';

  IF v_me IS NULL THEN RAISE EXCEPTION 'Not a member of this household'; END IF;

  IF v_me.role NOT IN ('owner', 'admin') THEN
    IF NOT (v_exp.created_by = uid AND v_exp.grace_until IS NOT NULL AND now() <= v_exp.grace_until) THEN
      RAISE EXCEPTION 'Only admins (or the creator within 7 minutes) can delete an expense';
    END IF;
  END IF;

  DELETE FROM public.shared_expenses WHERE id = p_expense_id;

  PERFORM private.log_household_activity(
    v_exp.household_id, v_me.id, v_me.name, 'expense_deleted', 'expense', p_expense_id,
    format('Deleted "%s" (%s)', v_exp.description, v_exp.amount),
    jsonb_build_object('description', v_exp.description, 'amount', v_exp.amount, 'date', v_exp.expense_date)
  );

  IF v_exp.created_by IS NOT NULL AND v_exp.created_by <> uid THEN
    PERFORM private.notify_user(
      v_exp.created_by, v_exp.household_id, 'expense_deleted',
      format('Expense deleted in %s', v_hname),
      format('%s deleted "%s".', v_me.name, v_exp.description),
      'household', v_exp.household_id, '/household/' || v_exp.household_id::text, false
    );
  END IF;
END;
$$;

-- 6.16 request_expense_edit
CREATE OR REPLACE FUNCTION public.request_expense_edit(
  p_expense_id uuid,
  p_reason     text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_exp RECORD;
  v_me RECORD;
  v_hname text;
  rid uuid;
  v_reason text := nullif(btrim(p_reason), '');
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF v_reason IS NULL THEN RAISE EXCEPTION 'Please provide a reason for the edit request'; END IF;

  SELECT * INTO v_exp FROM public.shared_expenses WHERE id = p_expense_id;
  IF v_exp IS NULL THEN RAISE EXCEPTION 'Expense not found'; END IF;
  IF NOT private.is_household_active(v_exp.household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  SELECT name INTO v_hname FROM public.households WHERE id = v_exp.household_id;
  SELECT id, name INTO v_me
    FROM public.household_members
   WHERE household_id = v_exp.household_id AND user_id = uid AND status = 'active';
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not a member of this household'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.household_expense_edit_requests
     WHERE expense_id = p_expense_id AND requested_by_member = v_me.id AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'You already have a pending edit request for this expense';
  END IF;

  INSERT INTO public.household_expense_edit_requests (
    household_id, expense_id, requested_by_member, reason
  )
  VALUES (v_exp.household_id, p_expense_id, v_me.id, v_reason)
  RETURNING id INTO rid;

  PERFORM private.log_household_activity(
    v_exp.household_id, v_me.id, v_me.name, 'expense_edit_requested', 'edit_request', rid,
    format('Requested edit on "%s": %s', v_exp.description, v_reason)
  );

  PERFORM private.notify_household_admins(
    v_exp.household_id, uid, 'expense_edit_requested',
    format('Edit request in %s', v_hname),
    format('%s requested to edit "%s": %s', v_me.name, v_exp.description, v_reason),
    'edit_request', rid, '/household/' || v_exp.household_id::text, true
  );

  RETURN rid;
END;
$$;

-- 6.17 respond_expense_edit_request
CREATE OR REPLACE FUNCTION public.respond_expense_edit_request(
  p_request_id uuid,
  p_decision   text,
  p_note       text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_req RECORD;
  v_exp RECORD;
  v_me RECORD;
  v_requester RECORD;
  v_hname text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF p_decision NOT IN ('approved', 'declined') THEN
    RAISE EXCEPTION 'Decision must be approved or declined';
  END IF;

  SELECT * INTO v_req FROM public.household_expense_edit_requests WHERE id = p_request_id;
  IF v_req IS NULL THEN RAISE EXCEPTION 'Edit request not found'; END IF;
  IF v_req.status <> 'pending' THEN RAISE EXCEPTION 'This edit request has already been reviewed'; END IF;
  IF NOT private.is_household_admin(v_req.household_id) THEN
    RAISE EXCEPTION 'Only household admins can review edit requests';
  END IF;
  IF NOT private.is_household_active(v_req.household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  SELECT name INTO v_hname FROM public.households WHERE id = v_req.household_id;
  SELECT description INTO v_exp FROM public.shared_expenses WHERE id = v_req.expense_id;
  SELECT id, name INTO v_me
    FROM public.household_members
   WHERE household_id = v_req.household_id AND user_id = uid AND status = 'active';
  SELECT id, name, user_id INTO v_requester
    FROM public.household_members
   WHERE id = v_req.requested_by_member;

  UPDATE public.household_expense_edit_requests
     SET status             = p_decision,
         reviewed_by_member = v_me.id,
         review_note        = nullif(btrim(p_note), ''),
         reviewed_at        = now()
   WHERE id = p_request_id;

  UPDATE public.notifications
     SET resolved_at = now()
   WHERE entity_type = 'edit_request'
     AND entity_id = p_request_id
     AND resolved_at IS NULL;

  PERFORM private.log_household_activity(
    v_req.household_id, v_me.id, v_me.name,
    CASE WHEN p_decision = 'approved' THEN 'expense_edit_approved' ELSE 'expense_edit_declined' END,
    'edit_request', p_request_id,
    format('%s %s''s edit request on "%s"', CASE WHEN p_decision = 'approved' THEN 'Approved' ELSE 'Declined' END, v_requester.name, v_exp.description)
  );

  PERFORM private.notify_user(
    v_requester.user_id, v_req.household_id,
    CASE WHEN p_decision = 'approved' THEN 'expense_edit_approved' ELSE 'expense_edit_declined' END,
    format('Edit request %s in %s', p_decision, v_hname),
    format('%s %s your edit request for "%s".', v_me.name, p_decision, v_exp.description),
    'expense', v_req.expense_id, '/household/' || v_req.household_id::text, false
  );
END;
$$;

-- 6.18 submit_settlement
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
    nullif(btrim(p_payment_method), ''), nullif(btrim(p_reference_code), ''), nullif(btrim(p_note), ''), nullif(btrim(p_receipt_path), ''),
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

-- 6.19 cancel_settlement
CREATE OR REPLACE FUNCTION public.cancel_settlement(p_settlement_id uuid)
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
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT * INTO v_st FROM public.household_settlements WHERE id = p_settlement_id;
  IF v_st IS NULL THEN RAISE EXCEPTION 'Payment not found'; END IF;
  IF v_st.status <> 'pending' THEN RAISE EXCEPTION 'Only pending payments can be cancelled'; END IF;
  IF NOT private.is_household_active(v_st.household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  SELECT id, name, role INTO v_me
    FROM public.household_members
   WHERE household_id = v_st.household_id AND user_id = uid AND status = 'active';
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not a member of this household'; END IF;

  SELECT id, name, user_id INTO v_from FROM public.household_members WHERE id = v_st.from_member;

  IF NOT (
    v_from.user_id = uid
    OR (v_from.user_id IS NULL AND v_me.role IN ('owner', 'admin'))
  ) THEN
    RAISE EXCEPTION 'Only the payer (or an admin proxy for an offline payer) can cancel this payment';
  END IF;

  UPDATE public.household_settlements SET status = 'cancelled' WHERE id = p_settlement_id;

  UPDATE public.notifications
     SET resolved_at = now()
   WHERE entity_type = 'settlement' AND entity_id = p_settlement_id AND resolved_at IS NULL;

  PERFORM private.log_household_activity(
    v_st.household_id, v_me.id, v_me.name, 'settlement_cancelled', 'settlement', p_settlement_id,
    format('%s cancelled pending payment of %s', v_from.name, v_st.amount)
  );
END;
$$;

-- 6.20 verify_settlement
CREATE OR REPLACE FUNCTION public.verify_settlement(p_settlement_id uuid)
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
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT * INTO v_st FROM public.household_settlements WHERE id = p_settlement_id;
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

  UPDATE public.household_settlements
     SET status            = 'verified',
         verified_by       = uid,
         verified_at       = now(),
         verified_by_proxy = v_proxy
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
    format('%s verified %s''s payment of %s to %s', v_me.name, v_from.name, v_st.amount, v_to.name),
    jsonb_build_object('amount', v_st.amount, 'proxy', v_proxy)
  );

  IF v_from.user_id IS NOT NULL AND v_from.user_id <> uid THEN
    PERFORM private.notify_user(
      v_from.user_id, v_st.household_id, 'settlement_verified',
      format('Payment verified in %s', v_hname),
      format('%s verified your payment of %s.', v_to.name, v_st.amount),
      'settlement', p_settlement_id, '/household/' || v_st.household_id::text, false
    );
  END IF;
END;
$$;

-- 6.21 reject_settlement
CREATE OR REPLACE FUNCTION public.reject_settlement(
  p_settlement_id uuid,
  p_reason        text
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
  v_reason text := nullif(btrim(p_reason), '');
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF v_reason IS NULL THEN RAISE EXCEPTION 'Please provide a reason for rejecting this payment'; END IF;

  SELECT * INTO v_st FROM public.household_settlements WHERE id = p_settlement_id;
  IF v_st IS NULL THEN RAISE EXCEPTION 'Payment not found'; END IF;
  IF v_st.status <> 'pending' THEN RAISE EXCEPTION 'Only pending payments can be rejected'; END IF;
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
      RAISE EXCEPTION 'Only % can reject this payment', v_to.name;
    END IF;
  ELSE
    IF v_me.role NOT IN ('owner', 'admin') THEN
      RAISE EXCEPTION 'Only household admins can reject payments for an offline recipient';
    END IF;
  END IF;

  UPDATE public.household_settlements
     SET status           = 'rejected',
         rejection_reason = v_reason
   WHERE id = p_settlement_id;

  UPDATE public.notifications
     SET resolved_at = now()
   WHERE entity_type = 'settlement' AND entity_id = p_settlement_id AND resolved_at IS NULL;

  PERFORM private.log_household_activity(
    v_st.household_id, v_me.id, v_me.name, 'settlement_rejected', 'settlement', p_settlement_id,
    format('%s rejected %s''s payment of %s: %s', v_me.name, v_from.name, v_st.amount, v_reason),
    jsonb_build_object('reason', v_reason)
  );

  IF v_from.user_id IS NOT NULL AND v_from.user_id <> uid THEN
    PERFORM private.notify_user(
      v_from.user_id, v_st.household_id, 'settlement_rejected',
      format('Payment rejected in %s', v_hname),
      format('%s rejected your payment of %s: %s', v_to.name, v_st.amount, v_reason),
      'settlement', p_settlement_id, '/household/' || v_st.household_id::text, false
    );
  END IF;
END;
$$;

-- 6.22 void_settlement (Admin/Owner only, verified only, mandatory reason)
CREATE OR REPLACE FUNCTION public.void_settlement(
  p_settlement_id uuid,
  p_reason        text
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
  v_reason text := nullif(btrim(p_reason), '');
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF v_reason IS NULL THEN RAISE EXCEPTION 'A reason is required to void a verified payment'; END IF;

  SELECT * INTO v_st FROM public.household_settlements WHERE id = p_settlement_id;
  IF v_st IS NULL THEN RAISE EXCEPTION 'Payment not found'; END IF;
  IF v_st.status <> 'verified' THEN RAISE EXCEPTION 'Only verified payments can be voided'; END IF;
  IF NOT private.is_household_admin(v_st.household_id) THEN
    RAISE EXCEPTION 'Only household admins can void a verified payment';
  END IF;
  IF NOT private.is_household_active(v_st.household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  SELECT name INTO v_hname FROM public.households WHERE id = v_st.household_id;
  SELECT id, name INTO v_me
    FROM public.household_members
   WHERE household_id = v_st.household_id AND user_id = uid AND status = 'active';
  SELECT id, name, user_id INTO v_from FROM public.household_members WHERE id = v_st.from_member;
  SELECT id, name, user_id INTO v_to   FROM public.household_members WHERE id = v_st.to_member;

  UPDATE public.household_settlements
     SET status      = 'voided',
         voided_by   = uid,
         voided_at   = now(),
         void_reason = v_reason
   WHERE id = p_settlement_id;

  PERFORM private.log_household_activity(
    v_st.household_id, v_me.id, v_me.name, 'settlement_voided', 'settlement', p_settlement_id,
    format('Voided verified payment (%s → %s, %s): %s', v_from.name, v_to.name, v_st.amount, v_reason),
    jsonb_build_object('reason', v_reason, 'amount', v_st.amount)
  );

  IF v_from.user_id IS NOT NULL AND v_from.user_id <> uid THEN
    PERFORM private.notify_user(
      v_from.user_id, v_st.household_id, 'settlement_voided',
      format('Payment voided in %s', v_hname),
      format('%s voided the verified payment of %s to %s: %s', v_me.name, v_st.amount, v_to.name, v_reason),
      'settlement', p_settlement_id, '/household/' || v_st.household_id::text, false
    );
  END IF;
  IF v_to.user_id IS NOT NULL AND v_to.user_id <> uid AND v_to.user_id IS DISTINCT FROM v_from.user_id THEN
    PERFORM private.notify_user(
      v_to.user_id, v_st.household_id, 'settlement_voided',
      format('Payment voided in %s', v_hname),
      format('%s voided the verified payment of %s from %s: %s', v_me.name, v_st.amount, v_from.name, v_reason),
      'settlement', p_settlement_id, '/household/' || v_st.household_id::text, false
    );
  END IF;
END;
$$;

-- 6.23 create_payment_request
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

  INSERT INTO public.household_payment_requests (
    household_id, from_member, to_member, amount, note, created_by
  )
  VALUES (
    p_household_id, p_from_member, v_me.id, v_amt, nullif(btrim(p_note), ''), uid
  )
  RETURNING id INTO rid;

  PERFORM private.log_household_activity(
    p_household_id, v_me.id, v_me.name, 'payment_requested', 'payment_request', rid,
    format('%s requested %s from %s', v_me.name, v_amt, v_from.name),
    jsonb_build_object('amount', v_amt, 'from_member', p_from_member)
  );

  PERFORM private.notify_user(
    v_from.user_id, p_household_id, 'payment_requested',
    format('Payment requested in %s', v_hname),
    format('%s requested %s from you.', v_me.name, v_amt),
    'payment_request', rid, '/household/' || p_household_id::text, true
  );

  RETURN rid;
END;
$$;

-- 6.24 cancel_payment_request
CREATE OR REPLACE FUNCTION public.cancel_payment_request(p_request_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_req RECORD;
  v_me RECORD;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT * INTO v_req FROM public.household_payment_requests WHERE id = p_request_id;
  IF v_req IS NULL THEN RAISE EXCEPTION 'Payment request not found'; END IF;
  IF v_req.status <> 'open' THEN RAISE EXCEPTION 'Only open requests can be cancelled'; END IF;
  IF NOT private.is_household_active(v_req.household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  SELECT id, name, role INTO v_me
    FROM public.household_members
   WHERE household_id = v_req.household_id AND user_id = uid AND status = 'active';
  IF v_me IS NULL THEN RAISE EXCEPTION 'Not a member of this household'; END IF;

  IF v_me.id <> v_req.to_member AND v_me.role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Only the requester or an admin can cancel this request';
  END IF;

  UPDATE public.household_payment_requests
     SET status = 'cancelled', resolved_at = now()
   WHERE id = p_request_id;

  UPDATE public.notifications
     SET resolved_at = now()
   WHERE entity_type = 'payment_request' AND entity_id = p_request_id AND resolved_at IS NULL;

  PERFORM private.log_household_activity(
    v_req.household_id, v_me.id, v_me.name, 'payment_request_cancelled', 'payment_request', p_request_id,
    format('Cancelled payment request of %s', v_req.amount)
  );
END;
$$;

-- 6.25 decline_payment_request
CREATE OR REPLACE FUNCTION public.decline_payment_request(
  p_request_id uuid,
  p_note       text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_req RECORD;
  v_me RECORD;
  v_to RECORD;
  v_hname text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT * INTO v_req FROM public.household_payment_requests WHERE id = p_request_id;
  IF v_req IS NULL THEN RAISE EXCEPTION 'Payment request not found'; END IF;
  IF v_req.status <> 'open' THEN RAISE EXCEPTION 'Only open requests can be declined'; END IF;
  IF NOT private.is_household_active(v_req.household_id) THEN
    RAISE EXCEPTION 'This household is closed and read-only';
  END IF;

  SELECT name INTO v_hname FROM public.households WHERE id = v_req.household_id;
  SELECT id, name INTO v_me
    FROM public.household_members
   WHERE household_id = v_req.household_id AND user_id = uid AND status = 'active';
  IF v_me IS NULL OR v_me.id <> v_req.from_member THEN
    RAISE EXCEPTION 'Only the requested payer can decline this request';
  END IF;

  SELECT id, name, user_id INTO v_to FROM public.household_members WHERE id = v_req.to_member;

  UPDATE public.household_payment_requests
     SET status = 'declined', resolved_at = now()
   WHERE id = p_request_id;

  UPDATE public.notifications
     SET resolved_at = now()
   WHERE entity_type = 'payment_request' AND entity_id = p_request_id AND resolved_at IS NULL;

  PERFORM private.log_household_activity(
    v_req.household_id, v_me.id, v_me.name, 'payment_request_declined', 'payment_request', p_request_id,
    format('%s declined payment request of %s', v_me.name, v_req.amount),
    jsonb_build_object('note', nullif(btrim(p_note), ''))
  );

  PERFORM private.notify_user(
    v_to.user_id, v_req.household_id, 'payment_request_declined',
    format('Request declined in %s', v_hname),
    format('%s declined your payment request of %s.', v_me.name, v_req.amount),
    'payment_request', p_request_id, '/household/' || v_req.household_id::text, false
  );
END;
$$;

-- 6.26 mark_notifications_read
CREATE OR REPLACE FUNCTION public.mark_notifications_read(p_ids uuid[] DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  UPDATE public.notifications
     SET read_at = coalesce(read_at, now())
   WHERE user_id = uid
     AND (p_ids IS NULL OR id = ANY(p_ids));
END;
$$;

-- ── 7. RPC Grants (authenticated ONLY, never anon) ──────────

REVOKE ALL ON FUNCTION public.create_household(text, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.household_claimables(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.join_household(text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_household_invite(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_household_invite_code(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_household_settings(uuid, text, text, text, numeric, boolean, boolean, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_household_status(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.transfer_household_ownership(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_member_role(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_my_member_profile(uuid, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.leave_household(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.remove_household_member(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.unlink_placeholder_member(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_shared_expense(uuid, uuid, uuid, numeric, text, text, date, text, jsonb, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_shared_expense(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_expense_edit(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.respond_expense_edit_request(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_settlement(uuid, uuid, uuid, numeric, date, text, text, text, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_settlement(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.verify_settlement(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_settlement(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_settlement(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_payment_request(uuid, uuid, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_payment_request(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decline_payment_request(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_notifications_read(uuid[]) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_household(text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.household_claimables(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_household(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_household_invite(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_household_invite_code(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_household_settings(uuid, text, text, text, numeric, boolean, boolean, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_household_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_household_ownership(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_member_role(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_my_member_profile(uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_household(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_household_member(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unlink_placeholder_member(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_shared_expense(uuid, uuid, uuid, numeric, text, text, date, text, jsonb, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_shared_expense(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_expense_edit(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_expense_edit_request(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_settlement(uuid, uuid, uuid, numeric, date, text, text, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_settlement(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_settlement(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_settlement(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_settlement(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_payment_request(uuid, uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_payment_request(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decline_payment_request(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_notifications_read(uuid[]) TO authenticated;

-- ── 8. Supabase Realtime Publication ────────────────────────

DO $$
DECLARE
  t text;
  targets text[] := ARRAY[
    'notifications',
    'household_settlements',
    'household_payment_requests',
    'shared_expenses',
    'household_expense_edit_requests'
  ];
BEGIN
  FOREACH t IN ARRAY targets LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END
$$;
