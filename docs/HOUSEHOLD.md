# Household v2: design and invariants

Shared households with roles, verified payments and approvals. Built in migrations `012`, `024` to
`026` and `028`; the table overview is in `AGENTS.md`. Any SQL or UI change to the module must keep everything below true.

## Invariants

Every phase and every SQL/UI change must strictly enforce all invariants below:

1. **Single Active Owner + 3-Tier Roles (`owner`, `admin`, `member`)**
   - Partial unique index on `household_members`: `UNIQUE (household_id) WHERE role = 'owner' AND status = 'active'` guarantees **exactly 1 active `owner`** per household at all times.
   - Secondary `admin`s share all day-to-day management powers EXCEPT: deleting the household, disabling/re-opening the household, transferring ownership, promoting/demoting `admin`s, or removing the `owner` or another `admin`.
2. **Disabled / Closed Household Enforcement (`status = 'disabled'`)**
   - Only the `owner` can disable or re-open a household.
   - Enforced at the database layer via `private.is_household_active(hid)` on **all** mutating RPCs and RLS write policies—when disabled, no member (not even `owner` or `admin`) can mutate expenses, payments, requests, settings, or invites until re-opened.
   - Read-only viewing (Expenses, Payments, Activity Log, Analytics) plus **PDF Report Preview/Print** and **CSV Full Export** remain accessible to all active members.
3. **Immutable Household Currency**
   - Chosen by the creator at creation and permanently locked via a `BEFORE UPDATE` trigger on `households` so mixed-currency balance corruption is impossible.
4. **Immutable Verified Settlements + Void with Reason**
   - Verified settlements cannot be silently edited or deleted by anyone (including `owner` and `admin`).
   - Only `owner` or `admin` can **void** a verified settlement via RPC with a mandatory reason—reverting its balance effect while keeping a visibly struck-through audit row and writing to `household_activity_log` + `notifications`.
5. **Strict 2-Party Settlement & Payment Request Flow**
   - Only `from_member` can submit an outgoing settlement (exception: `owner`/`admin` proxy strictly for offline `user_id IS NULL` members, stamped `verified_by_proxy = true`).
   - Only `to_member` (or `owner`/`admin` proxy when `to_member.user_id IS NULL`) can verify or reject a `pending` settlement.
   - `pending` settlements **never** alter balances; only `status = 'verified'` settlements count toward balances.
   - Creditors can only send **Payment Requests** (cannot log payments directly on someone else's behalf).
   - One open request per payer and receiver. A new one replaces the old one, and an identical one is refused.
   - A pending payment counts as on its way. Once it covers the debt, `submit_settlement()` and
     `create_payment_request()` refuse more; a part payment leaves the rest payable. It answers the open request wherever it
     was started, and rejecting or withdrawing it makes the request payable again (`041`).
   - The payer can cancel or change a pending payment. `change_settlement()` cancels the old one and sends the new one in one
     transaction, so the receiver never confirms an amount that is changing. Once confirmed, only an admin's void is left (`042`).
   - `remind_payment_request()` puts the same notification back on top as unread, at most once an hour. It never makes a
     second request (`042`).
   - An open request closes by itself when its debt is gone, through another payment or an expense. Requests made when
     nothing was owed (`was_owed = false`) and requests with a pending payment are left alone (`042`).
   - **Overpayments (`040`).** The payer offers the extra (on by default) and the receiver accepts it when verifying.
     `extra_kept` holds the agreed part and is left out of balances. The database caps it at what is above the real debt
     (`private.settlement_owed()`), both when offered and when verified. If either says no, the extra is owed back.
   - After verification only the payer (or an admin for an offline payer) can still give it up, through
     `keep_settlement_extra()`. It is logged, and the receiver is told.
   - "To settle up" returns an open extra to the person who overpaid (`findUnkeptExtras()`), never to a third member.
     This only decides who pays whom; balances don't depend on it.
6. **Shared Expense Governance, 7-Minute Grace & Edit Approvals**
   - `who_can_log_for_others IN ('admins_only', 'everyone')` (default `'admins_only'`). Whenever `created_by` differs from `paid_by.user_id`, the UI always renders `"Logged by <Name>"`.
   - On expense creation, `grace_until = created_at + interval '7 minutes'`. Self-edits by the creator during the grace window **do not** extend `grace_until` (preventing infinite-extension abuse).
   - Once `grace_until` expires, regular `member`s submit an **Edit Request** (with reason) → any `owner`/`admin` approves or declines → an approved edit consumes the approval and grants a fresh `grace_until = now() + interval '7 minutes'` upon submission.
   - `owner` and `admin`s can edit or delete any expense at any time, automatically recording an immutable before/after diff in `household_activity_log` and notifying affected members.
7. **Tamper-Proof Notifications & Activity Log**
   - Direct client `INSERT`, `UPDATE`, and `DELETE` on `household_activity_log`, and direct client `INSERT`/`DELETE` on `public.notifications`, are revoked. Both tables are populated exclusively inside `SECURITY DEFINER` RPCs/triggers.
8. **Soft Membership & Safe Departures**
   - `household_members.status IN ('active', 'left', 'removed')` + `left_at`.
   - `private.is_household_member(hid)` requires `status = 'active'`, immediately revoking access on leave/removal while preserving historical splits and settlements.
   - Self-leave is blocked when the member has a non-zero balance or pending settlements.
9. **Invite Code Security & Safe Placeholder Claiming**
   - Invite codes are validated lowercase (`^[a-z0-9][a-z0-9-]{6,22}[a-z0-9]$`, 8–24 chars since `030`; older 6–7 char codes keep working), limited to 10 wrong tries per account per hour, gated to `owner`/`admin` (or members only when `members_can_invite = true`), support `invite_enabled` pause/resume, and allow `owner`/`admin` to unlink misclaimed placeholders.
   - Only active `member` rows with no account can be listed or claimed, never an `owner` or `admin` row.
   - Since `038`, a signed-in user with a working code also sees who already joined: names and colours only, never emails, photos, amounts or member ids. A removed member sees nothing.
   - A `removed` member can rejoin only after an admin changes the invite code (`households.invite_code_changed_at`). A member who `left` can rejoin with the current code.
   - Deleting an account sets `user_id` to NULL. Triggers then drop the row to `member` and pass ownership to the longest-standing admin, else the longest-standing member with an account, else close the household.
10. **Personal Finance Isolation**
    - Existing personal tables (`transactions`, `categories`, `person_ledger`, etc.) keep their `auth.uid() = user_id` RLS untouched.
    - The Personal Expenses bridge only triggers or offers sync for **verified** settlements (never `pending` or `rejected` ones).
