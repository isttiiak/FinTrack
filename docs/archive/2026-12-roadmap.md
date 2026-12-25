# Pencekeep — Product Roadmap & Execution Plan

> **Purpose:** Phased implementation backlog for Pencekeep (`v1.10.0+`), picking up where `AUDIT_TODO.md` ended. Phase 1 (`3B`) is completed on `feat/events-integration-v1.10.0`; Phases 2–7 cover the Section 4 product & quality enhancements, scoped for a solo developer.  
> **Deferred Heavy Items:** Accounts/Running Balances, Savings Goals, Account-to-Account Transfers, Investment Valuation History, Debt ↔ Investment Links, Bulk Expense Actions, Web Push, and Resend Domain Verification remain deferred in `FUTURE_UPDATES.md`.  
> **How to use this file in a new session:** Reference a specific phase (e.g. _"Execute Phase 2 of `@[ROADMAP_TODO.md]`"_) and check off `- [x]` items as they are completed and verified.

## Phase Overview

| Phase | Scope | DB Migration | Complexity | Status |
| --- | --- | --- | --- | --- |
| **Phase 1** | Events integration gaps (Cmd+K, Export, Analytics toggle, Dashboard card), Vitest config & README (`3B`) | No | Medium | **Done** (`12b9880`) |
| **Phase 2** | Events Enhancements (Single-event CSV/Excel export & Event contributions / Net cost) | No | Low | **Done** (`af1f24a`) |
| **Phase 3** | Household ↔ Personal Expenses Bridge (opt-in share/settlement sync without duplicates) | `022` | Medium | **Done** |
| **Phase 4** | Richer AI Assistant (full portfolio context, SSE streaming, session chat, NL Quick-Add) | No | Medium | **Done** |
| **Phase 5** | Smart Budgets, Recurring Auto-Detection & Supabase Storage Receipt Uploads | `023` | Medium–High | **Done** |
| **Phase 6** | Multi-Currency Transactions & Offline-First PWA Mutation Queue | `024` | High | **Skipped / Deferred** |
| **Phase 7** | React Component Tests (`@testing-library/react`) & Playwright Demo-Mode E2E Suite | No | Medium | **Done** |

---

## Phase 1: Events Integration Gaps, Docs & Repo Housekeeping (3B — Ready for Next Session)

**Goal:** Close every integration gap left after shipping Events (`#49`–`#50`), surface ongoing events on the Dashboard, allow excluding one-off events from Analytics/Forecast/AI, clean up repo/config warnings, and bring `README.md` up to date.  
**Testing scope:** Vitest unit tests only (no new test frameworks).

- [x] **1.1 Wire Events into Command Palette (`Ctrl/Cmd+K`)**
  - **Files:** `src/lib/commandSearch.ts`, `src/lib/commandSearch.test.ts`, `src/components/common/CommandPalette.tsx`
  - **Tasks:**
    - In `src/lib/commandSearch.ts`:
      - Add optional `events?: FinEvent[]` to `SearchSources` and `events: FinEvent[]` to `SearchResults` (keeping `EMPTY` updated).
      - In `searchEntities()`, filter `sources.events ?? []` against `name`, `description`, and `status`, sort with `primaryRank(e.name, tokens)` then `b.start_date.localeCompare(a.start_date)`, and slice to `limit`.
    - In `src/components/common/CommandPalette.tsx`:
      - Add `'/events'` to `StaticRoute` and add `{ id: 'g-events', group: 'Actions', label: 'Go to Events', icon: <CalendarDays size={15} />, run: go('/events') }` to `actions`.
      - Fetch `const { data: events = [] } = useEvents()` inside `PaletteDialog` and pass `events` to `searchEntities()`.
      - Add `'Events'` to `PaletteItem['group']` and push matching event items navigating to `/events/$eventId` with `formatEventDateRange(e.start_date, e.end_date)` as `hint`.
    - Add unit tests in `src/lib/commandSearch.test.ts` covering event matching (name, description, status), prefix-match ranking, `limit` capping, and omitted/empty `events`.

- [x] **1.2 Include Events, Budgets & Recurring Rules in Exports**
  - **Files:** `src/lib/export.ts`, `src/pages/SettingsPage.tsx`, `src/lib/export.test.ts` *(new)*
  - **Tasks:**
    - In `src/lib/export.ts`:
      - Add `Event: t.event?.name ?? ''` to row mapping in `exportTransactionsExcel()`, `exportTransactionsCSV()` (append `'Event'` header & `t.event?.name ?? ''` column), and Sheet 1 (`Transactions`) of `exportFullExcel()`.
      - Extend `exportFullExcel()` with optional trailing parameters `(..., events: FinEvent[] = [], budgets: BudgetLimit[] = [], recurringRules: RecurringRule[] = [])` so existing callers remain backward-compatible while full exports append:
        - `Events` sheet (Name, Status, Start Date, End Date, Budget, Description).
        - `Budgets` sheet (Category, Main Group, Monthly Limit, Rollover, Month/Rollover info).
        - `Recurring Rules` sheet (Type, Category, Amount, Cadence, Start Date, End Date, Last Materialized, Active, Payment Method, Account, Description).
      - Ensure every string cell goes through `sanitizeSpreadsheetCell()`.
      - Extract a small pure row-mapper helper (e.g., `buildTransactionExportRows` / `buildTransactionCsvText`) if helpful for clean unit testing without DOM/file download side effects.
    - In `src/pages/SettingsPage.tsx`:
      - In `ExportSection` and `DangerSection`, also query `useEvents()`, `useBudgets()`, and `useRecurringRules()`, pass them to `exportFullExcel(...)`, and update the Full export card subtitle to mention Events, Budgets & Recurring Rules.
    - Create `src/lib/export.test.ts` testing `sanitizeSpreadsheetCell()` (leading `=`, `+`, `-`, `@`, `\t`, `\r`) and verifying that exported transaction rows include the `Event` column safely.

- [x] **1.3 Exclude One-Off Events Toggle in Analytics, Forecast & AI Context**
  - **Files:** `src/pages/AnalyticsPage.tsx`, `src/pages/AnalyticsPage.css`, `src/lib/aiContext.ts`, `src/components/ai/AIHub.tsx`, `src/lib/aiContext.test.ts` *(new)*
  - **Tasks:**
    - In `src/pages/AnalyticsPage.tsx` & `AnalyticsPage.css`:
      - Add an `"Exclude event expenses"` toggle control in the Analytics header next to the month picker (default `false`, accessible `<button aria-pressed={excludeEvents}>` or switch).
      - When `excludeEvents` is `true`, derive filtered `scopedAllTxns` / `scopedThisTxns` excluding entries with `Boolean(t.event_id)` and feed them to `trendData`, `categoryData`, `dailyData`, `methodData`, `budgetData`, `calendarData`, KPI cards, `useNoSpendStreak`, and `<SpendingForecast />`.
      - Pass `excludeEvents` into `<AIHub selectedMonth={selectedMonth} excludeEvents={excludeEvents} />` so AI Insights respects the toggle consistently.
    - In `src/lib/aiContext.ts`:
      - Update `buildMonthlyContext()` so when `thisTxns` contains event-tagged expenses (`t.type === 'Expense' && t.event_id`), it appends an `Event spending:` section summarizing each event's name and total for that month (so AI distinguishes one-off trips/occasions from regular baseline spending).
    - Create `src/lib/aiContext.test.ts` covering `buildMonthlyContext()` with and without event-tagged transactions.

- [x] **1.4 Ongoing Events Snapshot Card on Dashboard**
  - **Files:** `src/pages/DashboardPage.tsx`, `src/pages/DashboardPage.css`
  - **Tasks:**
    - Query `useEvents()` in `DashboardPage.tsx` and include it in `queries` / `hasError` / `retryAll`.
    - Compute `ongoingEvents` (`events.filter((e) => e.status === 'active')`) with `computeEventSummary(ev, allTxns)` and `formatEventDateRange(ev.start_date, ev.end_date)`.
    - When `ongoingEvents.length > 0`, render an `"Ongoing events"` card in `.dash-bottom-grid` (matching the `"Upcoming this month"` card style) showing up to 4 active events (color dot, name, date range, total spent, optional budget % indicator) linking to `/events/$eventId`, plus a `"Manage"` / `"View all"` link to `/events`.

- [x] **1.5 Repo Housekeeping, Vite 8 Warning & README Refresh**
  - **Files:** `vitest.config.ts`, `README.md`, empty directories `src/pages/{auth}`, `src/components/ui`, `src/components/charts`
  - **Tasks:**
    - Update `vitest.config.ts` line 7 from `path.resolve(__dirname, './src')` to `path.resolve(import.meta.dirname, './src')` to clear the Vite 8 `configLoader: 'native'` deprecation warning on `pnpm test`.
    - Verify `src/pages/{auth}`, `src/components/ui`, and `src/components/charts` are empty and remove them.
    - Update `README.md`:
      - Bump version badge from `1.2.0` to `1.9.0` (matching `package.json`) and update Tech Stack versions (Vite 8, TypeScript 6/7, TanStack Router, Framer Motion, Vitest).
      - Document all shipped modules and workflows: **Events** (budgets + event-scoped categories + quick-track), **Household** (shared expenses, invite links, minimal settlements), **Recurring Rules**, **Budget Rollover**, **Spending Forecast**, **Tracking Mode** (Expenses-only vs Income+Expenses), **Command Palette** (`Ctrl/Cmd+K`), **Interactive Demo Mode**, and **Vercel `/api/keep-alive`** cron endpoint.
      - Update Self-Hosting §2 so users run all migrations in `supabase/migrations/` (`001`–`021`) in order instead of only `001_initial_schema.sql`.

- [x] **1.6 Phase 1 Verification**
  - Run `pnpm test` — all existing 130 tests + new `commandSearch`, `export`, and `aiContext` tests pass with **zero** Vite config deprecation warnings.
  - Run `pnpm lint` — 0 errors, 0 warnings.
  - Run `pnpm build` — clean TypeScript + Vite production build.
  - Smoke-check Demo Mode (`isDemo`): `Ctrl+K` finds demo events (`ev1` / `ev2`), Dashboard displays Ongoing Events card, Analytics `"Exclude event expenses"` toggle updates KPIs/charts/forecast/AI, and Settings Full Export downloads `.xlsx` with `Event` column + `Events`/`Budgets`/`Recurring Rules` sheets.

---

## Phase 2: Events Enhancements (Single-Event Export & Contributions / Net Cost)

**Goal:** Make the Events module self-contained for group trips, weddings, and shared occasions by allowing single-event exports and tracking incoming contributions/reimbursements against gross event spend.  
**DB migration:** None.

- [x] **2.1 Single-Event CSV & Excel Export**
  - **Files:** `src/lib/export.ts`, `src/lib/export.test.ts`, `src/pages/EventDetailPage.tsx`, `src/pages/EventDetailPage.css`
  - **Tasks:**
    - In `src/lib/export.ts`:
      - Add pure row-builder helpers `buildEventSummarySheetRows(event: FinEvent, summary: EventSummary)` (Event Name, Status, Date Range, Budget, Total Spent, Contributions/Income, Net Cost, Transaction Count) and `buildEventCategorySheetRows(summary: EventSummary)` (Category, Amount, Share %).
      - Add `exportEventExcel(event, summary, transactions)` (3 sheets: `Summary`, `Category Breakdown`, `Transactions`, reusing `buildTransactionExportRows`, with all string cells sanitized via `sanitizeSpreadsheetCell`) and `exportEventCsv(event, transactions)` (reusing `buildTransactionCsvText` + slugified filename).
    - In `src/pages/EventDetailPage.tsx` & `EventDetailPage.css`:
      - Add an Export control (Excel + CSV buttons or compact dropdown) in the event detail header alongside Edit/Delete.
    - Add unit tests in `src/lib/export.test.ts` verifying `buildEventSummarySheetRows()`, `buildEventCategorySheetRows()`, and formula-injection sanitization on event names/descriptions.

- [x] **2.2 Event Income / Contributions & Net Cost**
  - **Files:** `src/lib/events.ts`, `src/lib/events.test.ts`, `src/pages/EventDetailPage.tsx`, `src/pages/EventsPage.tsx`, `src/components/expenses/ExpenseForm.tsx`
  - **Tasks:**
    - In `src/lib/events.ts`:
      - Extend `EventSummary` with `incomeCount: number` and `netSpent: number` (`round2(totalSpent - totalIncome)` — `totalIncome` is already computed inside `computeEventSummary`).
    - In `src/pages/EventDetailPage.tsx`:
      - Respect `useIsExpensesOnly()`: when Income tracking is enabled, offer an `"Add contribution"` / Income option linked to the event (`ExpenseForm` already supports `defaultType` and `defaultEventId`).
      - Whenever `summary.totalIncome > 0`, show **Contributions / Income** and **Net Cost** in the Event KPI grid alongside **Total Spent** (keep the event budget bar clearly labeled as comparing against gross spend).
    - In `src/pages/EventsPage.tsx`:
      - Show a compact `Net: <amount>` hint on event cards when `summary.totalIncome > 0`.
    - Extend `src/lib/events.test.ts` covering mixed Expense + Income event transactions, `incomeCount`, and `netSpent` (including when contributions exceed gross spend).

- [x] **2.3 Phase 2 Verification**
  - Run `pnpm test`, `pnpm lint`, and `pnpm build` — all pass cleanly with zero warnings.
  - Smoke-check Demo Mode on `/events/$eventId`: export `.xlsx` and `.csv`, add a contribution (Income) transaction to an event, and verify **Contributions** and **Net Cost** update live.

---

## Phase 3: Household ↔ Personal Expenses Bridge

**Goal:** Eliminate double-entry when users pay or settle shared household bills, while preventing duplicates on edits and guarding against currency mismatches.  
**DB migration:** `022_household_personal_link.sql` (idempotent).

- [x] **3.1 Schema & Type Support for Deduplicated Linking**
  - **Files:** `supabase/migrations/022_household_personal_link.sql` *(new)*, `src/types/expense.types.ts`, `src/stores/demoStore.ts`
  - **Tasks:**
    - Author `supabase/migrations/022_household_personal_link.sql`:
      - `ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS shared_expense_id uuid REFERENCES public.shared_expenses(id) ON DELETE SET NULL;`
      - `ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS settlement_id uuid REFERENCES public.household_settlements(id) ON DELETE SET NULL;`
      - Create partial unique indexes `(user_id, shared_expense_id) WHERE shared_expense_id IS NOT NULL` and `(user_id, settlement_id) WHERE settlement_id IS NOT NULL` so one user never creates duplicate personal transactions for the same shared bill or settlement.
    - Add optional `shared_expense_id?: string | null` and `settlement_id?: string | null` to `Transaction` and `TransactionFormData` in `src/types/expense.types.ts`, and preserve those fields in `demoStore.ts` (`addTransaction` / `updateTransaction`).

- [x] **3.2 Opt-In "Log My Share to Personal Expenses" in Household Forms**
  - **Files:** `src/lib/householdBridge.ts` *(new)*, `src/lib/householdBridge.test.ts` *(new)*, `src/components/household/SharedExpenseForm.tsx`, `src/components/household/SettleForm.tsx`, `src/hooks/useExpenses.ts`
  - **Tasks:**
    - Create `src/lib/householdBridge.ts` with pure helpers:
      - `buildPersonalTxnFromSharedExpense({ sharedExpenseId, householdName, description, category, date, myShare, categories, fallbackCategoryId })` — matches a personal Expense category by name (case-insensitive, falling back to `fallbackCategoryId` / `'Others'`) and formats `"<description> (Household: <householdName>)"`.
      - `buildPersonalTxnFromSettlement({ settlementId, householdName, counterpartyName, direction, amount, date, categoryId })`.
      - `isCurrencyCompatible(householdCurrency, activeCurrency)` — returns `true` only when they match.
    - In `SharedExpenseForm.tsx`:
      - When `meId` has a split `> 0`, check `isCurrencyCompatible(household.currency, getActiveCurrency())`. If currencies differ, show an explanatory note instead of silently logging a mismatched amount.
      - Otherwise render an opt-in checkbox `"Also log my share (<amt>) to Personal Expenses"` with an optional category picker (pre-checked only if a linked transaction already exists when editing).
      - On save, use the returned `sharedExpenseId` from `useSaveSharedExpense()` to insert or update the linked `transactions` row (matching `shared_expense_id` in Supabase or `demoStore`), ensuring edits update rather than duplicate.
    - In `SettleForm.tsx`:
      - Add a matching opt-in `"Also record in Personal Expenses"` checkbox when `from_member === meId` (Expense) or `to_member === meId` (Income, hidden when `useIsExpensesOnly()` is true) and currencies match, deduplicated via `settlement_id`.
    - Create `src/lib/householdBridge.test.ts` testing split extraction, category matching/fallback, currency-mismatch guard, and settlement direction mapping.

- [x] **3.3 Phase 3 Verification**
  - Run `pnpm test`, `pnpm lint`, and `pnpm build` — all pass cleanly.
  - Smoke-check Demo Mode: create a shared expense with the toggle checked → verify the personal share appears once in `/expenses`; edit the shared expense amount → verify the linked personal transaction updates in place without duplicating; verify currency-mismatch guard when household currency ≠ profile currency.

---

## Phase 4: Richer AI Assistant (BYOK Groq)

**Goal:** Give the AI Hub full visibility across Investments, Events, Recurring commitments, and Budget Rollovers, stream answers progressively, and add optional Natural-Language Quick-Add to `ExpenseForm`.  
**DB migration:** None.

- [x] **4.1 Full Portfolio & Commitments Context in `aiContext.ts`**
  - **Files:** `src/lib/aiContext.ts`, `src/lib/aiContext.test.ts`, `src/components/ai/AIHub.tsx`
  - **Tasks:**
    - In `src/lib/aiContext.ts`:
      - Add pure builders:
        - `buildInvestmentsContext(investments: Investment[])`: active count, total invested, current value, realized returns, overall ROI/P&L.
        - `buildEventsContext(events: FinEvent[], allTxns: Transaction[])`: active events with spend vs budget.
        - `buildRecurringContext(rules: RecurringRule[])`: active expense & income rules with cadence and estimated monthly total.
      - In `buildMonthlyContext()`, surface rollover carryover on budget lines when `carryover > 0` (e.g., `incl. <amt> rollover`).
    - In `src/components/ai/AIHub.tsx`:
      - Query `useInvestments()`, `useEvents()`, and `useRecurringRules()`, and include their context blocks in Natural Language Chat, Goal Planner, Weekly Digest, and Spending Patterns prompts.
    - Extend `src/lib/aiContext.test.ts` to cover investments, events, recurring, and rollover context formatting.

- [x] **4.2 Streaming Responses & Session-Persisted Chat History**
  - **Files:** `src/lib/groq.ts`, `src/components/ai/AIHub.tsx`, `src/lib/utils.ts`
  - **Tasks:**
    - In `src/lib/groq.ts`:
      - Add `groqChatStream(system, user, onDelta, opts)` sending `stream: true` and parsing SSE lines (`data: {...}` / `data: [DONE]`), preserving the 30s timeout, 429/503 retry, and retired-model fallback logic.
    - In `src/components/ai/AIHub.tsx`:
      - Stream Natural Language Chat replies token-by-token so answers appear immediately.
      - Persist `msgs` in `sessionStorage` keyed by `pencekeep_ai_chat_${selectedMonth}` so navigating tabs/pages preserves the conversation, and add a `"Clear chat"` button.
    - In `src/lib/utils.ts`:
      - Clear `pencekeep_ai_chat_*` keys inside `clearLocalUserData()` on sign-out / account deletion.

- [x] **4.3 Natural-Language Quick-Add in `ExpenseForm`**
  - **Files:** `src/lib/aiParseTransaction.ts` *(new)*, `src/lib/aiParseTransaction.test.ts` *(new)*, `src/components/expenses/ExpenseForm.tsx`, `src/components/expenses/ExpenseForm.css`
  - **Tasks:**
    - Create `src/lib/aiParseTransaction.ts` with a Zod-validated JSON parser `parseNaturalLanguageTxn(text, { categories, events, today })` that calls `groqChat()` with strict JSON output instructions and `<user_input>...</user_input>` delimiters, validates returned `category_id` / `event_id` against the provided lists (discarding hallucinated IDs), and falls back safely on malformed JSON.
    - In `ExpenseForm.tsx` (when `!editing && isGroqConfigured()`):
      - Add a compact `"✨ Quick fill"` input bar (e.g., `"Spent 450 on Uber via bKash for Cox's Bazar trip"`) that populates `amount`, `type`, `txn_date`, `description`, `category_id`, `payment_method`, `account`, and `event_id` via `setValue` for user review — never auto-submitting.
    - Create `src/lib/aiParseTransaction.test.ts` covering JSON extraction, markdown code-fence stripping, unknown category/event ID rejection, and date defaults.

- [x] **4.4 Phase 4 Verification**
  - Run `pnpm test`, `pnpm lint`, and `pnpm build` — all pass cleanly.
  - Verify graceful hiding of `"Quick fill"` when no Groq key is configured, and verify session chat persistence across route changes when configured.

---

## Phase 5: Smart Budgets, Recurring Auto-Detection & Receipt Attachments

**Goal:** Cut manual setup via history-driven budget suggestions and recurring-bill detection, and add private Supabase Storage receipt attachments alongside `doc_link`.  
**DB migration:** `023_receipt_storage.sql` (for 5.3; 5.1 and 5.2 need no migration).

- [x] **5.1 Smart Budget Suggestions from Spending History (Zero AI Required)**
  - **Files:** `src/lib/budgetSuggestions.ts` *(new)*, `src/lib/budgetSuggestions.test.ts` *(new)*, `src/pages/SettingsPage.tsx`
  - **Tasks:**
    - Note that `budget_limits` stores one recurring monthly limit per category (not per-month rows). Build `suggestBudgetsFromHistory(transactions, existingBudgets, { months?: number; cushionPct?: number; excludeEvents?: boolean; referenceMonth?: string })` in `src/lib/budgetSuggestions.ts` computing each category's average monthly spend over the last `N` completed months + cushion %, rounded cleanly.
    - Add a `"Suggest limits from history"` panel in `BudgetSection` (`SettingsPage.tsx`) letting users toggle `"Exclude event expenses"`, preview suggested limits for unbudgeted (or all) categories, and click **Apply** individually or **Apply all missing** (respecting `useBudgets` / Demo Mode).
    - Create `src/lib/budgetSuggestions.test.ts` testing partial history (< 3 months), event exclusion, and existing-budget filtering.

- [x] **5.2 Auto-Detect Recurring Bills from History**
  - **Files:** `src/lib/recurring.ts`, `src/lib/recurring.test.ts`, `src/pages/RecurringPage.tsx`
  - **Tasks:**
    - Add `detectRecurringCandidates(transactions, existingRules, today)` in `src/lib/recurring.ts` scanning the last 6 months for repeated `(category_id, normalized description, amount within ±10%)` Expense/Income occurrences spaced ~weekly or ~monthly (minimum 3 occurrences) not already matched by an active `RecurringRule`.
    - Render a dismissible `"Detected recurring patterns"` card on `RecurringPage.tsx` where clicking `"Create rule"` opens `RecurringRuleForm` pre-filled with the detected type, amount, category, cadence, payment method, account, and next expected `start_date`.
    - Extend `src/lib/recurring.test.ts` with tests for monthly/weekly detection, amount variance tolerance, and deduplication against active rules.

- [x] **5.3 Supabase Storage Receipt Uploads**
  - **Files:** `supabase/migrations/023_receipt_storage.sql` *(new)*, `src/lib/receipts.ts` *(new)*, `src/components/common/ReceiptUploader.tsx` *(new)*, `src/types/expense.types.ts`, `src/types/ledger.types.ts`, `src/types/investment.types.ts`, `src/components/expenses/ExpenseForm.tsx`, `src/components/ledger/LedgerEntryForm.tsx`, `src/components/investments/InvestmentForm.tsx`
  - **Tasks:**
    - Author `supabase/migrations/023_receipt_storage.sql`:
      - Create private `receipts` Storage bucket (`public = false`, `file_size_limit = 5242880`, `allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']`).
      - Add `storage.objects` RLS policies restricting `SELECT`, `INSERT`, `UPDATE`, `DELETE` to `auth.uid()::text = (storage.foldername(name))[1]`.
      - Add nullable `receipt_path text` to `public.transactions`, `public.person_ledger`, and `public.investments`.
    - Create `src/lib/receipts.ts` (file size/MIME validation, path builder `<userId>/<entity>/<uuid>.<ext>`, upload, signed URL fetch, delete helper) and `src/components/common/ReceiptUploader.tsx` (preview image/PDF link, replace/remove actions, friendly Demo Mode guard).
    - Wire `ReceiptUploader` into `ExpenseForm.tsx`, `LedgerEntryForm.tsx`, and `InvestmentForm.tsx` (keeping existing `doc_link` intact).

- [x] **5.4 Phase 5 Verification**
  - Run `pnpm test`, `pnpm lint`, and `pnpm build` — all pass cleanly.
  - Smoke-check Demo Mode: test budget suggestions in Settings, detected recurring rules on `/settings/recurring`, and verify `ReceiptUploader` blocks uploads gracefully in Demo Mode.

---

## Phase 6: Multi-Currency Transactions & Offline PWA Queue (Skipped / Deferred)

> **Status:** Skipped / Deferred.

**Goal:** Support logging foreign-currency transactions into the user's primary currency without breaking existing analytics, and allow offline expense mutations to queue and sync on reconnect.  
**DB migration:** `024_multi_currency_transactions.sql` (for 6.1; 6.2 needs no migration).

- [ ] **6.1 Per-Transaction Foreign Currency + Snapshot Exchange Rate**
  - **Files:** `supabase/migrations/024_multi_currency_transactions.sql` *(new)*, `src/types/expense.types.ts`, `src/lib/currencyConvert.ts` *(new)*, `src/lib/currencyConvert.test.ts` *(new)*, `src/components/expenses/ExpenseForm.tsx`, `src/components/expenses/ExpenseCard.tsx`, `src/lib/export.ts`
  - **Tasks:**
    - Author `supabase/migrations/024_multi_currency_transactions.sql`:
      - Add nullable `original_currency text`, `original_amount numeric(12,2)`, and `exchange_rate numeric(12,6)` to `public.transactions` with positive-check constraints when present.
      - Keep `transactions.amount` always in the user's primary `profile.currency` so all existing totals, budgets, forecasts, and charts stay 100% consistent.
    - Create `src/lib/currencyConvert.ts` with pure conversion/rounding helpers and `localStorage` memory for the last exchange rate used per `(fromCurrency, toCurrency)` pair.
    - In `ExpenseForm.tsx`: add a collapsible `"Paid in another currency?"` toggle (select currency + original amount + exchange rate → live-computes base `amount`).
    - In `ExpenseCard.tsx` and `export.ts`: show a compact original-currency pill (e.g., `€12.50`) when `original_currency` is set, and include `Original Currency`, `Original Amount`, and `Exchange Rate` columns in exports.
    - Add unit tests in `src/lib/currencyConvert.test.ts`.

- [ ] **6.2 Offline-First PWA Mutation Queue (Expenses)**
  - **Files:** `src/lib/offlineQueue.ts` *(new)*, `src/lib/offlineQueue.test.ts` *(new)*, `src/hooks/useExpenses.ts`, `src/components/layout/AppShell.tsx`
  - **Tasks:**
    - Create `src/lib/offlineQueue.ts` implementing a small IndexedDB-backed FIFO queue (with an in-memory storage adapter for Vitest) for offline `create` / `update` / `delete` expense mutations (authenticated accounts only; no-op in Demo Mode).
    - In `src/hooks/useExpenses.ts`: when `!navigator.onLine`, enqueue the mutation, apply an optimistic update to the `['expenses']` React Query cache using a temporary ID (`offline-<uuid>`), and reconcile temp IDs if a queued item is edited/deleted before sync.
    - In `src/components/layout/AppShell.tsx`: listen to `online` / `offline` events, display a non-intrusive `"Offline — X changes pending sync"` status pill with a `"Sync now"` action when back online, and flush the queue sequentially on reconnect with clear error toasts on conflict/failure.
    - Create `src/lib/offlineQueue.test.ts` testing FIFO ordering, temp-ID update/delete coalescing, and retry safety.

- [ ] **6.3 Phase 6 Verification**
  - Run `pnpm test`, `pnpm lint`, and `pnpm build` — all pass cleanly.
  - Smoke-check foreign-currency entry + export columns in Demo Mode, and verify offline queueing/replay behavior using browser DevTools Offline throttling.

---

## Phase 7: Component & E2E Test Suite (Quality Milestone)

**Goal:** Add UI component and end-to-end regression coverage on top of the existing 130+ pure-utility unit tests without slowing down local development.  
**DB migration:** None.

- [x] **7.1 React Component Tests (`@testing-library/react` + `jsdom`)**
  - **Files:** `package.json`, `vitest.config.ts`, `src/components/common/SmartAmountInput.test.tsx`, `src/components/common/PaymentMethodPicker.test.tsx`, `src/components/common/CommandPalette.test.tsx`, `src/components/expenses/ExpenseForm.test.tsx`, `src/components/expenses/ExpenseCard.test.tsx` *(all test files new)*
  - **Tasks:**
    - Add `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, and `jsdom` to `devDependencies`.
    - Keep `environment: 'node'` as default in `vitest.config.ts` (so pure `.test.ts` files remain instant), update `include` to `['src/**/*.test.{ts,tsx}', 'tests/**/*.test.ts']`, and annotate `.test.tsx` files with `// @vitest-environment jsdom` (plus a tiny shared `setupFiles` or per-test cleanup).
    - Cover:
      - `SmartAmountInput`: live expression evaluation (`60*4`), `NaN` emission on invalid expressions (`100+`, `500/0`), and clearing vs default restoration.
      - `PaymentMethodPicker`: Cash / MFS / Card / Bank Transfer / None switching and custom MFS/bank creation.
      - `ExpenseForm`: category vs event-scoped category validation and submit payload.
      - `ExpenseCard`: delete action + undo toast trigger.
      - `CommandPalette`: `Ctrl+K` open, filtering, and event navigation.

- [x] **7.2 Playwright Demo-Mode E2E Smoke Suite**
  - **Files:** `package.json`, `playwright.config.ts` *(new)*, `e2e/smoke.spec.ts` *(new)*, `.github/workflows/ci.yml`
  - **Tasks:**
    - Add `@playwright/test` and `"test:e2e": "playwright test"` script targeting `pnpm preview` in Demo Mode (zero Supabase secrets required in CI).
    - Write `e2e/smoke.spec.ts` exercising: Landing → Enter Demo Mode → Dashboard (KPIs & Ongoing Events card) → Add & delete Expense → Events detail + quick-add → Household shared expense → Analytics `"Exclude event expenses"` toggle → `Ctrl+K` jump.
    - Add an `e2e` job to `.github/workflows/ci.yml` with Chromium browser caching.

- [x] **7.3 Phase 7 Verification**
  - Run `pnpm test`, `pnpm test:e2e`, `pnpm lint`, and `pnpm build` — all pass cleanly.
  - Confirm `.github/workflows/ci.yml` is valid and runs both unit/component tests and the Demo-Mode E2E smoke suite.
