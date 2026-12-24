# Bug audit — 2026-10-08

Triggered by three user reports (payment method submit error, household invites not working,
Category field needing two clicks). Each report's root cause turned out to be a *class* of bug,
so the codebase was swept for siblings. Worked top to bottom; each item is one commit.

## 1. Payment method — "select a method, hit submit, error"

- [x] **1.1 DB rejects custom payment methods / accounts.** `PaymentMethodPicker` lets users add
      their own MFS providers and bank accounts (stored in localStorage), but every table's
      `payment_method` / `account` column has a hardcoded `CHECK (... IN (...))` list from
      001/002/008/009. Any custom value fails the INSERT with a check-constraint error toast.
      Same for `persons.relationship` — PersonForm/QuickLedgerEntry offer "Add custom…".
      Fix: migration `013_relax_free_text_checks.sql` — replace the lists with a length bound.
- [x] **1.2 Silent no-op submit.** All 7 picker forms' schemas require `payment_method` and
      `account` (`min(1, 'Required')`) but the picker offers **None**, MFS-with-no-provider-yet
      and Card/Bank-with-no-bank-yet, all of which leave a field empty — and no form renders
      those two errors, so Submit just does nothing. Fix: both optional (DB columns are nullable).
- [x] **1.3 Wrong data from fallbacks.** PaymentForm, LedgerEntryForm, QuickLedgerEntry,
      InvestmentPaymentForm and ReturnForm map an empty picker value to `'Cash'` / last-used, so
      choosing **None** saves "Cash", and choosing **Card** saves account "Cash".
- [x] **1.4 Custom MFS provider not recognised on edit.** `getMethodGroup()` only checks the
      built-in list, so editing a row paid via a custom provider opens with no group selected.

## 2. Same class: optional `<select>` that can never be left empty

- [x] **2.1 ReturnForm** `return_type: z.enum(...).optional()` but the "— None —" option's value
      is `""`, which fails the enum → logging a return without a type silently does nothing.
- [x] **2.2 InvestmentForm** `category` — identical bug with "— Select —".
- [x] **2.3 PersonForm / QuickLedgerEntry relationship** — the `<select>` spreads
      `register('relationship')` and then overrides `onChange`, so react-hook-form never sees
      the selection; a picked relationship is never saved.

## 3. Category field needs two clicks

- [x] **3.1** The 2026-09-18 fix deferred SmartAmountInput's chip-row collapse by
      `setTimeout(0)`, but the timer still fires between `mousedown` and `mouseup` while the
      button is held, so the layout still shifts under the pointer and the click is lost.
      Fix: while a pointer is down, wait for `pointerup` before collapsing.

## 4. Household invites

- [x] **4.1** Invite codes are lowercase hex matched case-sensitively; phone keyboards
      auto-capitalise the first letter, so a correctly typed code is "not valid". Normalise
      (lower + trim) in the RPCs and the client; turn off autocapitalise on the input.
- [x] **4.2** No shareable link — a friend had to find the small "New / join" button and type a
      code. Add an invite link (`/household?join=CODE`, Web Share on mobile) that opens the
      join step pre-filled.
- [x] **4.3** The link must survive login/signup: stash the code when redirecting to /login and
      return to it after SIGNED_IN.
- [x] **4.4** `/household` is missing from App.tsx's `PROTECTED` list, so a signed-out hard
      refresh there renders the "create a household" form instead of redirecting to /login.

## 5. Small rule violations found in passing

- [x] **5.1** `useUpsertBudget` / `useDeleteBudget` have no `useDemoGuard()` and no error toast
      (a failed save does nothing visible).
- [x] **5.2** QuickLedgerEntry's `onSubmit` has no try/catch around its two `mutateAsync` calls,
      and returns silently when neither a person nor a new name is given.

## 6. Editing existing data (owner request, 2026-10-08)

- [x] **6.1** Payment/return edits were three separate inline editors, each covering a different
      subset of fields — InvestmentDetailPage (amount/date/notes, + type for returns),
      InvestmentTransactionLogs (amount/notes), LedgerPaymentLogs (amount only). None could
      change payment method or account; InvestmentDetailPage had no validation (a cleared amount
      sent `NaN`) and closed the row before the save finished, losing the draft on failure;
      ledger payment edits skipped the "can't exceed the remaining balance" check. Fix: the
      full PaymentForm / InvestmentPaymentForm / ReturnForm gain an edit mode and every log
      opens them.
- [x] **6.2** People page's inline editor could only change relationship and phone — not
      the name or notes, and no custom relationship. Open PersonForm instead.
- [x] **6.3** Editing a person refreshed the People list but not the person's own detail page.
- [x] **6.4** Renaming / recolouring / deleting a category didn't refresh Expenses, Budgets or
      Recurring, which embed the category — they kept the old name until a reload.
- [x] **6.5** ExpenseForm in edit mode: switching Expense↔Income kept the old category, which
      the picker then hid — saving stored an Income with an Expense category.

## Also fixed in passing

- Household "Add" button text wrapped onto two lines ("Ad / d") at desktop widths.
- Demo users trying to join a household now get "needs an account" instead of a raw
  `permission denied` error.

## Needs a user action after merge

- ✅ Done 2026-10-08 — owner ran 013 and 014 in the SQL Editor. (Original note:) Run `013_relax_free_text_checks.sql` and
  `014_case_insensitive_invite_codes.sql` in the Supabase SQL Editor — the CLI isn't linked to
  the live project. Until 013 runs, custom MFS providers / bank accounts / relationships still
  fail on the live site. (012 is already live — confirmed 2026-10-08: the live API knows
  `household_claimables`.)
