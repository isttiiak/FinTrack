<p align="center">
  <img src="public/brand/readme-header.svg" alt="Pencekeep" width="380" />
</p>

> **Personal finance management: track expenses, events, household splits, lent & debt, and investments with AI-powered insights.**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-pencekeep.bustandeen.com-4FA981?style=flat-square)](https://pencekeep.bustandeen.com/)
[![Version](https://img.shields.io/badge/version-2.14.1-4FA981?style=flat-square)](https://github.com/isttiiak/pencekeep/releases)
[![Built with React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat-square&logo=typescript)](https://typescriptlang.org)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E?style=flat-square&logo=supabase)](https://supabase.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](LICENSE)

---

## What is Pencekeep?

Pencekeep is an open-source personal finance app (part of the [Bustandeen](https://bustandeen.com) open-source suite) built for Bangladesh and for everyone else, especially international students and families supporting each other across borders. bKash/Nagad and ৳ work out of the box, and new accounts outside Bangladesh start with their own currency, timezone, and a neutral category set. It combines expense tracking, occasion/trip budgets, shared household expense splitting, a lent & debt ledger, an investment portfolio tracker, and a full AI assistant, all in a dark UI (muted Emerald & Gold) with smooth animations.

**Everything is yours.** Your data lives in your own Supabase project. You can export it anytime, delete it anytime, and self-host the app in under 10 minutes.

**Installable as an app.** Pencekeep is a PWA. On mobile, open the site and choose "Add to Home Screen" (Android Chrome / iOS Safari) to install it like a native app, complete with its own icon and no browser address bar.

**Try without signing up.** Pencekeep includes an **Interactive Demo Mode** accessible right from the landing/login flow with seeded transactions, events, budgets, recurring rules, household splits, ledger entries, and investments. Everything is editable in-memory for the session with zero writes to Supabase.

---

## Features

### 💸 Expenses & Tracking Mode

- Add, edit, and delete transactions (`Expense` / `Income`) with quick-add FAB and undo toasts
- **Tracking Mode:** switch between **Both income & expenses** and **Expenses only** in Settings (hides income entry, summaries, and charts app-wide for students or expense-only budgets)
- Smart category system with main groups and sub-categories
- **Category suggestions:** learned from your own past entries, on your device and without AI; Groq fills in when they don't help
- **Paste a payment SMS:** a bKash, Nagad or bank message fills the form, read entirely on your device
- **Repeat and bulk edit:** add an entry again in one tap, or select several to recategorise or delete (with Undo)
- Search, filter by category, type, payment method, event tag, and month
- **Budget limits & Budget Rollover:** per-category monthly spending caps (amber at 80%, red at 100%) with optional rollover carrying last month's unspent amount forward one month
- **Recurring Rules:** schedule Weekly / Monthly / Yearly bills and income, due entries are added when you open the app (with Undo), and bills due in the next 3 days show under the bell
- No-spend streak tracker with calendar heatmap
- CSV import for bank files: column matching, day-first or month-first dates, separate debit and credit columns, category suggestions, duplicate detection
- Export to Excel (multi-sheet full backup including Transactions with `Event`, Events, Budgets, Recurring Rules, Ledger, Persons, and Investments) or CSV
- **Total balance (optional):** enter what you have once and it follows your expenses, income, household payments, and (if you want) lent, debt and investments, with a full history. Split it over cash, wallets and banks, and move money between them. No bank connection
- **Savings goals (optional):** set money aside for something, see what is still free to spend and how much to save each month
- **Net worth:** your balance, what people owe you and your investments, minus what you owe
- **Inline expression amount field:** type `60*4` directly into the Amount field and it evaluates live as you type
- **Floating calculator:** a global, draggable calculator reachable from every page, with copy-to-clipboard

### 🎉 Events (Trips, Weddings & Occasions)

- Group one-off spending (trips, weddings, festivals, projects) under dedicated events with custom color, date range, and optional budget
- **Event-scoped categories:** create categories specific to an event without cluttering your regular category list
- **Quick-track:** log event expenses directly from `/events` or `/events/$eventId`, or tag any transaction from `ExpenseForm`
- **Ongoing events snapshot** on the Dashboard and filterable event tags in Expenses, Analytics (`"Exclude event expenses"` toggle), AI context, Command Palette, and Excel/CSV exports

### 🏠 Household (Shared Expenses & Settlements)

- Create or join shared households via **invite links** or case-insensitive **invite codes**
- Log shared expenses with equal, weighted or custom splits, receipts and recurring household bills
- **Owner, admin and member roles**, with payments that count only once the receiver verifies them
- Payment requests, in-app notifications, an activity log, analytics, and PDF or CSV reports
- Optional link between shared bills and your personal expenses
- Compute **minimal settlement transfers** automatically to square up balances and record settlements

### 🏦 Lent & Debt

- Track money you've lent and owe across people
- Full payment history per entry with running remaining balance
- Optional "pay back by" dates with overdue labels, reminders under the bell and a ready-to-send WhatsApp message
- Tabs: All · Lent · Debt · Summary · Payment Logs
- Summary view: Total / Paid back / Remaining per person per type
- Two-step delete confirmation on all entries

### 📈 Investments

- Track committed capital, installment payments, and returns
- ROI %, P&L, and portfolio total computed live
- Return types: Profit / Capital Return / Dividend / Rent
- One-tap payment picker on every payment and return form
- Detail page per investment with payments and returns tabs

### 🤖 AI Insights (Powered by Groq, free BYOK)

- **Receipt photos (beta):** choose a photo in the AI Advisor and check the expenses it reads, split by category, before saving

All features use your own free Groq API key (no credit card; Groq sets the daily limits):

| Feature                       | What it does                                                  |
| ----------------------------- | ------------------------------------------------------------- |
| **Smart Categorization**      | Auto-suggests category while you type the description         |
| **Anomaly Detection**         | Flags spending spikes vs your 3-month average                 |
| **Weekly Digest**             | Friendly 7-day summary with highlights and tips               |
| **Budget vs Actual Analysis** | Explains WHY you're over/under budget                         |
| **Spending Patterns**         | Identifies expensive habits over 6 months                     |
| **Natural Language Chat**     | Ask "How much did I spend on food?" in plain English          |
| **Budget Recommendations**    | Suggests realistic budgets from your actual spending          |
| **Goal-Based Plan**           | Enter a savings goal → get a month-by-month spending plan     |
| **Benchmarking**              | Compares your spending with typical households where you live |
| **Debt Payoff Strategy**      | Snowball vs Avalanche analysis from your ledger data          |

### 📊 Analytics & Spending Forecast

- **Spending Forecast:** end-of-month projection combining daily run-rate, remaining days, and upcoming recurring bills, plus per-category budget burn-down bars
- **"Exclude event expenses" toggle:** strip out one-off event expenses across KPIs, charts, forecast, and AI Insights to inspect baseline spending
- Monthly trend (12 months, expense + income lines)
- Category donut for selected month, daily spending bars, payment method split, and budget vs actual horizontal bars
- No-spend calendar heatmap with streak counter
- 6 KPI cards: Spent · Income · Net · Daily avg · Yearly total · No-spend streak

### ⌨️ Command Palette (`Ctrl/Cmd+K`)

- Global quick-switcher searching **transactions**, **events**, **people**, **investments**, and **navigation/quick actions** (`Add expense`, `Open calculator`, route jumps)

### ⚙️ Settings & Preferences

- **Data Preferences:** full CRUD for categories (tree view), payment methods, and accounts
- One-step payment picker: one "Paid from" list with Cash, wallets (bKash/Nagad/Rocket in Bangladesh, PayPal/Wise/Revolut elsewhere) and your banks, all editable. Banks also have a Card/Transfer switch
- Budget limits & rollover management, Recurring rules management, Tracking mode toggle, CSV import, Full Excel/CSV export, and account deletion (30-day soft-delete recovery)

---

## Tech Stack

| Layer           | Tech                                                     |
| --------------- | -------------------------------------------------------- |
| Framework       | React 19 + Vite 8                                        |
| Language        | TypeScript 6 / 7 (`@typescript/native`)                  |
| Styling         | Tailwind CSS v4 + per-component CSS files                |
| Routing         | TanStack Router v1 (type-safe code-split routes)         |
| Data fetching   | TanStack Query v5                                        |
| State           | Zustand                                                  |
| Animations      | Framer Motion v15                                        |
| Forms           | React Hook Form v7 + Zod v4                              |
| Charts          | Recharts v3                                              |
| Icons           | Lucide React                                             |
| Backend         | Supabase (PostgreSQL + Auth + RLS)                       |
| AI              | Groq API (selectable models, browser-direct BYOK)        |
| Export          | SheetJS (Excel) + Papa Parse (CSV)                       |
| PWA             | vite-plugin-pwa (installable, offline app-shell caching) |
| Testing         | Vitest 5 + Playwright (E2E)                              |
| Hosting         | Vercel (+ `/api/keep-alive` cron endpoint)               |
| Package manager | pnpm                                                     |

---

## Self-Hosting in 10 Minutes

### Prerequisites

- Node.js 20+, pnpm
- A [Supabase](https://supabase.com) account (free tier works)
- A [Vercel](https://vercel.com) account (free tier works)

### 1. Clone and install

```bash
git clone https://github.com/isttiiak/pencekeep.git
cd pencekeep
pnpm install
```

### 2. Set up Supabase

1. Create a new Supabase project
2. Go to **SQL Editor** and run **all** migrations in `supabase/migrations/` in numeric order (`001_initial_schema.sql` through `042_change_and_remind.sql`)
3. Copy your project URL and anon key from **Settings → API**
4. Optional, for email notifications: deploy the `notifications` Edge Function with its secrets, then **after** running every migration, store your project URL and cron secret as shown at the top of `029_recurring_and_notification_jobs.sql`

### 3. Configure environment

```bash
cp .env.example .env.local
```

Edit `.env.local`:

```
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
```

Optional environment variables:

- `VITE_GOOGLE_CLIENT_ID`: public Google Identity Services Web Client ID. When set, Google Sign-In uses `signInWithIdToken` so Google's sign-in prompt shows your own domain instead of `*.supabase.co` (falls back to standard Supabase OAuth when omitted).
- `CRON_SECRET`: Vercel server-only secret if you schedule an external cron (such as cron-job.org) to hit `GET /api/keep-alive` with `Authorization: Bearer <CRON_SECRET>` to keep a free-tier Supabase database from pausing after 7 days of inactivity.

See [docs/SCALING.md](docs/SCALING.md) for current free-tier limits and recommended upgrade paths as usage grows.

### 4. Run locally

```bash
pnpm dev
```

Visit `http://localhost:5173`

### 5. Deploy to Vercel

```bash
pnpm test    # run unit tests
pnpm lint    # verify lint passes with 0 warnings
pnpm build   # verify it builds cleanly
```

Then import the GitHub repo in Vercel and add the environment variables.

---

## Setting up AI Features

1. Go to [console.groq.com](https://console.groq.com) → sign up free → **API Keys → Create API key**
2. In Pencekeep: **Settings → AI Insights → paste your key → Save**
3. Navigate to **Analytics → ✨ AI Insights**

Your key is kept in your browser's `localStorage` and AI requests go straight from your browser to Groq. With **Keep this key in my account** on, an encrypted copy is also stored in Supabase Vault so AI works on your other devices (needs migration 031).

---

## Project Structure

```
api/
└── keep-alive.ts       ← Vercel serverless cron endpoint to keep Supabase awake
src/
├── components/
│   ├── ai/             ← AIHub (14+ AI features), AIConsentCard, FinancialAdvisorChat, GlobalAdvisorDrawer
│   ├── analytics/      ← SpendingForecast (projection & budget burn-down)
│   ├── auth/           ← GoogleSignInButton (GIS signInWithIdToken + OAuth fallback)
│   ├── common/         ← CommandPalette, DeleteButton, ConfirmDialog, PaymentMethodPicker, SmartAmountInput, FloatingCalculatorPanel, ToastContainer
│   ├── events/         ← EventForm
│   ├── expenses/       ← ExpenseForm, ExpenseCard, QuickAddFAB, CategoryCombobox, CategoryManagerModal
│   ├── household/      ← BalanceSummary, MembersPanel, PaymentsPanel, SharedExpenseForm, HouseholdAnalyticsTab, ActivityLogPanel, …
│   ├── investments/    ← InvestmentForm, ReturnForm, InvestmentPaymentForm
│   ├── layout/         ← AppShell, Sidebar, MobileNav
│   └── ledger/         ← PersonCard, LedgerSummaryTab, LedgerPaymentLogs
├── hooks/
│   ├── useAICategorySuggest.ts
│   ├── useBudgets.ts
│   ├── useCategories.ts
│   ├── useDemoGuard.ts
│   ├── useEvents.ts
│   ├── useExpenses.ts
│   ├── useHousehold.ts
│   ├── useInvestments.ts
│   ├── useLedger.ts
│   ├── useNoSpendStreak.ts
│   ├── useRecurring.ts
│   └── useTrackingMode.ts
├── lib/
│   ├── aiContext.ts    ← AI prompt data builders
│   ├── budgetRollover.ts
│   ├── commandSearch.ts
│   ├── constants.ts    ← Payment methods, accounts, categories
│   ├── events.ts       ← Event summaries & date-range formatting
│   ├── export.ts       ← Excel + CSV export
│   ├── forecast.ts     ← End-of-month projection engine
│   ├── groq.ts         ← Groq API client
│   ├── household.ts    ← Split & minimal settlement math
│   ├── recurring.ts    ← Occurrence generator
│   └── utils.ts
├── pages/
│   ├── auth/           ← Login, Signup, ForgotPassword, ResetPassword
│   ├── AdvisorPage.tsx
│   ├── AnalyticsPage.tsx
│   ├── DashboardPage.tsx
│   ├── DataSettingsPage.tsx
│   ├── EventDetailPage.tsx
│   ├── EventsPage.tsx
│   ├── ExpensesPage.tsx
│   ├── HouseholdPage.tsx
│   ├── HouseholdDetailPage.tsx
│   ├── HouseholdSettingsPage.tsx
│   ├── InvestmentDetailPage.tsx
│   ├── InvestmentsPage.tsx
│   ├── LandingPage.tsx
│   ├── LedgerPage.tsx
│   ├── PeoplePage.tsx
│   ├── PersonDetailPage.tsx
│   ├── PrivacyPage.tsx
│   ├── ProfilePage.tsx
│   ├── RecurringPage.tsx
│   ├── SettingsPage.tsx
│   └── TermsPage.tsx
├── stores/
│   ├── authStore.ts
│   ├── confirmStore.ts
│   ├── demoStore.ts
│   └── uiStore.ts
└── types/
    ├── database.types.ts
    ├── event.types.ts
    ├── expense.types.ts
    ├── household.types.ts
    ├── investment.types.ts
    ├── ledger.types.ts
    └── recurring.types.ts
```

---

## Database Schema (key tables)

| Table                    | Purpose                                                        |
| ------------------------ | -------------------------------------------------------------- |
| `profiles`               | User profile (name, currency, timezone, tracking mode)         |
| `categories`             | Expense/income/event categories with main groups               |
| `budget_limits`          | Monthly spend cap per category (with rollover flag)            |
| `events`                 | One-off occasions/trips with optional budget & status          |
| `transactions`           | All expense and income entries (optionally linked to an event) |
| `recurring_rules`        | Scheduled recurring transaction templates                      |
| `households`             | Shared household groups and invite codes                       |
| `household_members`      | Members belonging to a household                               |
| `shared_expenses`        | Shared household bills and split allocations                   |
| `household_settlements`  | Recorded payments settling household balances                  |
| `persons`                | People in the lent/debt ledger                                 |
| `person_ledger`          | Individual lent/debt entries                                   |
| `ledger_payments`        | Payments against ledger entries                                |
| `investments`            | Investment portfolio entries                                   |
| `investment_payments`    | Installment payments into investments                          |
| `investment_returns`     | Returns received from investments                              |
| `balance_entries`        | Optional total balance: starting point, updates, money added   |
| `balance_method_entries` | Optional amounts per payment method, and moves between them    |
| `savings_goals`          | Savings goals with a target and optional deadline              |
| `savings_goal_entries`   | Money set aside for a goal, or taken out again                 |

All tables have **Row Level Security**, so users can only access their own or shared household data.

---

## Contributing

1. Fork the repo
2. Create a branch: `git checkout -b feature/your-feature`
3. Make your changes (TypeScript strict, `.tsx`/`.ts` only)
4. Run `pnpm test && pnpm lint && pnpm build` to verify tests, linting, and build pass cleanly
5. Open a PR

Open work is listed in [docs/ROADMAP.md](docs/ROADMAP.md).

### Working with AI coding tools

The project's AI setup is part of the repo, so your assistant starts with the same rules the maintainer's does:

- [`AGENTS.md`](AGENTS.md): architecture, database schema, design system and working rules. Tools that support `AGENTS.md`, such as Antigravity, read it automatically; Claude Code loads it through `CLAUDE.md`.
- [`.claude/skills/`](.claude/skills): step-by-step workflows (`verify`, `phase`, `migrate`, `wrap`). Claude Code runs them as commands; with any other tool, point it at the file.
- [`docs/`](docs): roadmap, household design, scaling limits, and the history behind past decisions.

### Code conventions

- No comments unless the WHY is non-obvious
- No unused variables (TypeScript strict + ESLint enforce this)
- Co-located component/page CSS files (matching the component/page basename)
- All animations via Framer Motion
- All forms via React Hook Form + Zod

---

## License

MIT. Fork it, self-host it, and build on it.

---

Part of [Bustandeen](https://bustandeen.com) · [Foldline](https://foldline.bustandeen.com) · [Pencekeep](https://pencekeep.bustandeen.com)

_Built by [Istiak Islam](https://github.com/isttiiak)_
