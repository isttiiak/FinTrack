# Roadmap

The one list of open work. Finished audits and plans are in [`archive/`](archive/). Security issues are never
listed here: see [SECURITY.md](../SECURITY.md).

Code comments that cite `TODO.md §x` refer to the older backlogs, now in `archive/2026-09-audit.md` and
`archive/2026-10-todo.md`.

## 1. Fix now

- [ ] **1.1 Undo on recurring entries doesn't last.** `useMaterializeRecurring` undo rolls `last_materialized_date`
      back, so the same entries are created again the next time the Dashboard opens.
- [ ] **1.2 Recurring entries can be duplicated.** The insert and the `last_materialized_date` update are separate, and
      the update's error is ignored. Two devices, or a failed update, add the same bill twice. Do both in one RPC, or
      add a unique key on rule and date. `materialize_household_recurring_bills` needs a row lock for the same reason.
- [ ] **1.3 Self-hosted email jobs call the hosted project.** `005_schedule_notification_crons.sql` hardcodes its URL.
      Read the URL from Vault, as the cron secret already is.
- [ ] **1.4 Slow test.** `EventForm.test.tsx` types 501 characters one at a time and times out on slower machines.
- [ ] **1.5 Household cosmetics.** "Mark all read" and the empty-state "Create household" button wrap their icon onto a
      second line.

## 2. Release

- [ ] Version bump, tag and GitHub release for everything since v1.10.0. That tag never got a release either.
      Self-hosters must run migrations 022–027, so this is a major version.
- [ ] Update the household section and project structure in `README.md` for household v2.

## 3. Build next

In suggested order.

- [ ] **3.1 Bengali language** ([issue 6](https://github.com/isttiiak/pencekeep/issues/6)): the full interface and the
      default categories.
- [ ] **3.2 Account balances and savings goals.** Accounts with opening and running balances, a net-worth card, goals
      with a target and deadline, and reconciliation.
- [ ] **3.3 Rule-based auto-categories.** "If the description contains X, use category Y". Works without an AI key.
- [ ] **3.4 Expenses in another currency.** Keep `amount` in the user's currency; store the original currency, amount and
      rate beside it. Design in `archive/2026-12-roadmap.md`, Phase 6.
- [ ] **3.5 Money sent home.** Remittance and family support across currencies. Needs 3.4.
- [ ] **3.6 Offline entry.** Queue expense changes while offline and sync later. Design in the same Phase 6.

## 4. Ideas, not scoped

- Receipt scanning, and a second AI provider. Both were built and reverted on 2026-09-04 because the models weren't
  free; confirm "free, no card" first
- Web push notifications
- Bulk edit, delete and recategorise on Expenses
- Link a debt to the investment it funds
- Envelope budgeting as an optional mode
- Shareable monthly PDF statement for personal finances
- In-app backup reminder
- Light theme
- Compress receipts in the browser, custom SMTP for sign-up emails, staggered digests (see [SCALING.md](SCALING.md))
- Full-text search, only once histories get very large
