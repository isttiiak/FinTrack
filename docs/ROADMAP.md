# Roadmap

The one list of open work. Finished audits and plans are in [`archive/`](archive/). Security issues are never
listed here: see [SECURITY.md](../SECURITY.md).

Code comments that cite `TODO.md §x` refer to the older backlogs, now in `archive/2026-09-audit.md` and
`archive/2026-10-todo.md`.

## 1. Fix now

The seven issues found in the 2026-12-24 review:

- [x] **1.1 Household ownership after an account is deleted.** Fixed in `028`.
- [x] **1.2 Undo on recurring entries doesn't last.** Undo rolls `last_materialized_date` back, so the same entries are
      created again the next time the Dashboard opens.
- [x] **1.3 Recurring entries can be duplicated.** The insert and the `last_materialized_date` update are separate, and
      the update's error is ignored. Two devices, or a failed update, add the same bill twice. Household recurring bills
      need a row lock for the same reason.
- [x] **1.4 Self-hosted email jobs call the hosted project.** `005_schedule_notification_crons.sql` hardcodes its URL.
- [x] **1.5 Removed household members and old invite codes.** Fixed in `028`.
- [x] **1.6 Slow test.** `EventForm.test.tsx` typed 501 characters one at a time and timed out on slower machines.
- [x] **1.7 Outdated docs.** The README promised "Daily" recurring rules, and `SECURITY.md` listed 1.8.x as supported.

Also open:

- [x] **1.8 Icons on their own line.** "Create household" and the closed-households heading. Fixed in the shared styles,
      so every main button is covered.
- [x] **1.9 Unstyled page titles.** Events and Household lost their title styles when opened first, for example from an
      invite link.
- [ ] **1.10 Settings styles depend on visit order.** `.demo-notice` and `.pf-input` are defined in more than one page's
      CSS, so their margin and background shift slightly after visiting other pages.

## 2. Release

- [x] v2.0.0: everything since v1.10.0. Self-hosters run migrations 022–029.
- [x] Update the household section and project structure in `README.md` for household v2.

## 3. Build next

Planned on 2026-12-25 from a review of the app and its competitors, grouped into releases and in build order.

### 2.4: easier entry

- [x] **3.1 Category suggestions without AI.** Learn from past entries on the device; ask Groq only when they don't help.
- [x] **3.2 Repeat and bulk edit.** Repeat an expense in one tap; select several to recategorise or delete.
- [x] **3.3 Paste a payment message.** Fill the form from a bKash, Nagad or bank SMS without AI.
- [x] **3.4 CSV import for bank files.** Column mapping, other date formats, debit and credit columns, signed amounts.
- [x] **3.5 Compress receipts** in the browser before upload.

### 2.5: what you have and what is due

- [x] **3.6 Due dates on lent and debt**, with overdue labels and a WhatsApp reminder. Needs migration `033`.
- [x] **3.7 Reminders for bills and due dates** in the notification bell; add due recurring entries on any page.
- [ ] **3.8 Account balances and savings goals.** Accounts with opening and running balances, a net-worth card, goals
      with a target and deadline, and reconciliation.

### 2.6: reach

- [ ] **3.9 Bengali language** ([issue 6](https://github.com/isttiiak/pencekeep/issues/6)): the full interface and the
      default categories.

### Later

- [ ] **3.10 Expenses in another currency.** Keep `amount` in the user's currency; store the original currency, amount and
      rate beside it. Design in `archive/2026-12-roadmap.md`, Phase 6.
- [ ] **3.11 Money sent home.** Remittance and family support across currencies. Needs 3.10.
- [ ] **3.12 Offline entry.** Queue expense changes while offline and sync later. Design in the same Phase 6.
- [ ] **3.13 Zakat calculator.** Needs the balances from 3.8.
- [ ] **3.14 Bill reminders by email.** Extends 3.7 to when the app is closed. Mind the 100 emails a day limit.

## 4. Ideas, not scoped

- User-written category rules ("if the description contains X, use Y"), if 3.1 turns out not to be enough
- Receipt scanning, and a second AI provider. Both were built and reverted on 2026-09-04 because the models weren't
  free; confirm "free, no card" first
- Web push notifications
- Link a debt to the investment it funds
- Envelope budgeting as an optional mode
- Shareable monthly PDF statement for personal finances
- In-app backup reminder
- Light theme
- Staggered digests (see [SCALING.md](SCALING.md))
- Full-text search, only once histories get very large
