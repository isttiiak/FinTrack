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
- [x] **1.10 Settings styles depend on visit order.** `.demo-notice` and `.pf-input` were defined in more than one page's
      CSS, so their margin and background shifted slightly after visiting other pages.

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
- [x] **3.8 Total balance.** Scope agreed on 2026-12-25. One total the user enters by hand, optional amounts per payment
      method, and a history. The rule: the balance moves when real money enters or leaves the user's pocket. No
      connection to a bank or wallet, and no reading messages by itself. Build in this order:
  - [x] **a. One-step payment picker.** One "Paid from" list (Cash, bKash, each bank) instead of method, then account.
        Choosing a bank shows a small Card/Transfer switch that remembers the last choice. Keep saving both
        `payment_method` and `account`, so old entries, filters and exports still work.
  - [x] **b. Total balance and history.**
    - Optional. It starts from what the user has today; entries dated before the start don't count.
    - Work it out from entries, never store a running number, so edits, deletes and undo correct it.
    - Expenses lower it and income raises it. "Add money" asks "Is this new income?" and saves a normal income entry
      if so, so a salary is never counted twice. In expenses-only mode it just adds money.
    - "Update balance" records the difference in the history and never counts as income or spending.
    - Events need nothing extra: their expenses and contributions are normal entries. An event budget moves no money.
    - Household: count the full amount the user paid, and verified settlements paid or received. Personal copies
      (`shared_expense_id`, `settlement_id`) must not count again. Skip households in another currency. Ship this
      together with the total.
    - Two switches: **lent and debt, on by default; investments, off by default.** Some people lend or invest from
      savings they don't track here. Each covers the entries and their payments or returns. Changing one recalculates
      from the last "Update balance" (or the start), so show the old and new total before saving.
  - [x] **c. Amounts per payment method.** Optional, and always part of the total; the rest shows as "Not assigned". An
        entry lowers the total and its method once each. Moving money between methods (such as a cash out) leaves the
        total alone, except for the fee, which is an expense.
  - [x] **d. Savings goals and net worth.** Scope agreed on 2026-12-25. Neither one changes the total.
    - Goals: a name, a target and an optional deadline. Adding to a goal sets money aside inside the total; it is never
      an expense. The page shows "Free to spend" (the total minus what is set aside) and, with a deadline, how much to
      save each month. Setting aside more than there is gives a notice, never a block.
    - A finished goal stops setting money aside and offers to save the purchase as an expense, so it isn't taken off
      twice. Goals also work without a balance, just without "Free to spend".
    - Net worth: the total, plus what people owe you, minus what you owe, plus or minus household balances, plus
      investments at today's value. It counts lending and investments even when their switch is off: off means that money
      comes from savings outside the total, so it was never in it. Loans and investments dated in the
      future don't count yet.
    - Left out for now: automatic saving, shared household goals, and net worth over time (past investment values aren't
      kept).

### 2.8: clearer screens

- [x] **3.17 Join screen.** Pick a free name, then confirm; members who already joined are listed but can't be picked.
      Needs migration `038`; without it the screen works but doesn't list them.
- [x] **3.18 One set of highlights.** The same look everywhere for selected, pressable and focused, and the phone's bottom
      bar lights up "More" on pages inside the menu.

### 2.9: summary emails

- [x] **3.15 Weekly, monthly and year-end emails.** Comparisons, top categories, budgets and what is due, worked out without
      AI. Quiet weeks get none, nobody gets two summaries close together, and amounts can be hidden. Needs migration `039`
      and the updated `notifications` function.

### 2.10: receipt photos

- [x] **3.16 Read a receipt photo in the AI Advisor (beta).** Uses Groq's picture model with the same free key, so no second
      provider. The card splits by category, can be changed by chat or by hand, and adds everything with one Undo. Items that
      don't add up to the total are left out. Not covered: PDFs, household expenses, Bangla and handwritten receipts (untested).

### Later

- [ ] **3.12 Offline entry.** Queue expense changes while offline and sync later. Design in `archive/2026-12-roadmap.md`,
      Phase 6.
- [ ] **3.13 Zakat calculator.** Uses the balances from 3.8.
- [ ] **3.9 Bengali language** ([issue 6](https://github.com/isttiiak/pencekeep/issues/6)): the full interface and the
      default categories. Postponed by the owner.

Dropped on 2026-12-25 (see the Decisions Log): 3.10 other currencies, 3.11 money sent home, 3.14 bill reminders by email.

## 4. Ideas, not scoped

- User-written category rules ("if the description contains X, use Y"), if 3.1 turns out not to be enough
- Browser notifications
- Envelope budgeting as an optional mode
- Shareable monthly PDF statement for personal finances
- In-app backup reminder
- Light theme
- Full-text search, only once histories get very large
