# Pencekeep: rules for AI coding agents

> Read by any AI coding tool that supports `AGENTS.md` (Claude Code loads it through `CLAUDE.md`).
> It says what the project is, how it is built, and the rules that govern changes. It is loaded on
> every turn, so keep it short. This file is public: no secrets, account details or unpatched
> security issues.
>
> **Read on demand, not by default:**
> | File | Contains | Read when |
> |---|---|---|
> | `docs/ROADMAP.md` | The one list of open work | Starting any work |
> | `docs/HISTORY.md` | Build history to v1.8, feature spec, Decisions Log | You need to know *why* something is the way it is |
> | `docs/HOUSEHOLD.md` | Household v2 design and the invariants it must keep | Touching anything under Household |
> | `docs/SCALING.md` | Free-tier limits and what breaks first | Anything about cost, quotas or scale |
> | `docs/archive/` | Finished audits and plans | You need the detail behind an old change |
>
> **Workflows** live in `.claude/skills/<name>/SKILL.md` as plain Markdown any tool can follow:
> `verify` (the build gate), `phase` (take one roadmap item end to end), `migrate` (database
> changes), `wrap` (release).
>
> **`private/`** is gitignored and holds the maintainer's own notes. It won't exist in your clone.

---

## Project Overview

**Pencekeep** is an open-source personal finance management web app built for public use on GitHub,
part of the **Bustandeen** suite (https://bustandeen.com, alongside Foldline). Anyone can fork it,
self-host it on their own Supabase + Vercel instance, or use the live hosted version.

**Live URL:** https://pencekeep.bustandeen.com (the old Vercel address 308-redirects here)
**GitHub Repo:** https://github.com/isttiiak/pencekeep
**Owner:** [isttiiak](https://github.com/isttiiak)

**The app was renamed in v2.0.0.** `lib/legacyStorage.ts` moves settings saved on a device under the old
name's prefix to `pencekeep_`. Keep it, or people who haven't opened the app since lose those settings.
A module that reads storage while loading must import it first. Released migrations keep the old name in
their comments, because they are never edited.

### Core philosophy
- Mobile-first, responsive on all devices
- **Bangladesh *and* global** — Bangladesh stays a first-class audience (bKash/Nagad, BDT,
  Asia/Dhaka must keep working perfectly), and the app is equally for everyone else,
  especially international students and families supporting each other across borders.
  Never hard-code one region: BD options are a regional preset next to a global one
  (`lib/region.ts`), not something removed
- Dark gradient UI (premium "wealth/private-banking" feel — muted Emerald & Gold, NOT pure black terminal; see Phase 6, retired the earlier navy/purple theme)
- Every interaction has a micro-animation
- User owns their data 100% — full export, full delete
- Self-hostable in under 10 minutes

---

## Build Status

Phases 1–7 shipped, then feature releases up to **v2.15.0**. Detail up to v1.8.x is in `docs/HISTORY.md`; after that, use `git log` and `docs/archive/`.

| Phase | Shipped | What |
|---|---|---|
| 1 | ✅ | Scaffold, Supabase schema + RLS, auth, expenses, lent & debt, profile/settings, export/import, analytics, landing page, Vercel deploy |
| 2 | ✅ | Investment tracker (CRUD, returns, installment payments, ROI/P&L), Data Preferences, two-step delete |
| 3 | ✅ | 10 AI features via Groq (categorization, anomalies, digests, chat, budgets, goals, benchmarks, debt strategy) |
| 3.5 | ✅ | Post-audit bug-fix pass — missing `investment_payments` table, missing return columns, reset-password route, ROI formula unification |
| 3.6 | ✅ | Ledger payments redesigned: attach to `(person_id, ledger_type)` aggregate, not one entry |
| 4 | ✅ | Month picker, People + Data Prefs as full pages, AI Hub declutter, email notifications (Resend + `pg_cron`). Multi-currency built then reverted same day |
| 5 | ✅ | `SmartAmountInput` inline expressions (`60*4`), floating draggable calculator |
| 5.5 | ✅ | Responsiveness + data-integrity audit — `ErrorBanner` everywhere, analytics date-range fix, dependency CVEs |
| 6 | ✅ | Emerald & Gold retheme, shield logo, demo-mode reliability (toasts had no renderer at all) |
| 7 | ✅ | Installable PWA, dependency hardening |

| Release | What |
|---|---|
| 1.3–1.8 | Tracking mode, command palette, forecast, first household mode, accessibility pass, Bangladesh + global presets and onboarding, investment analytics, budget rollover, undo everywhere |
| 1.9.0 | Audit remediation: URL/XSS guards, auth recovery, RLS `WITH CHECK`, editable demo mode, modal a11y |
| 1.10.0 | Events (trips/occasions with budgets, own categories, exports), `/api/keep-alive` |
| 2.0.0 | Household ↔ personal bridge · SSE chat and natural-language quick fill · budget suggestions, recurring detection, receipt uploads · component tests + Playwright · **Household v2** · all-time AI Advisor (`/advisor`) with consent gate · **Pencekeep rebrand** · Privacy/Terms pages · Google Identity Services sign-in · iOS PWA safe-area fixes · recurring entries through one RPC, notification URL from Vault |

---

## Tech Stack

### Frontend
| Tool | Version | Purpose |
|------|---------|---------|
| React | 19 | UI framework |
| TypeScript | 6 (`typescript` aliased to `@typescript/typescript6`), with 7 as `@typescript/native` | Language — ALL files use `.tsx` or `.ts`, never `.jsx` or `.js` |
| Vite | 8 | Build tool + dev server |
| Tailwind CSS | v4 | Styling (CSS-first config, no tailwind.config.js needed) |
| Radix UI | latest | Headless primitives, used directly — there is no shadcn `components/ui/` |
| TanStack Router | v1 | Type-safe routing |
| TanStack Query | v5 | Server state, caching, loading states |
| Zustand | latest | Client-side global state (modals, UI state, demo mode) |
| Framer Motion | v15 | All animations |
| React Hook Form | v7 | Form handling |
| Zod | v4 | Schema validation (used for forms AND Supabase type safety) |
| Recharts | v3 | Charts and data visualization |
| Lucide React | latest | Icons |
| xlsx (SheetJS) | latest | Excel export |
| Papa Parse | latest | CSV export/import |
| Groq SDK (fetch) | — | AI features (BYOK — key in browser localStorage, optionally kept with the account in Supabase Vault (`lib/aiKeySync.ts`, 031); calls go straight from the client to Groq's API; deliberately no server-side proxy, see Decisions Log). Models are listed in `GROQ_MODELS` (`lib/constants.ts`); default `openai/gpt-oss-20b`. `GROQ_VISION_MODEL` only reads receipt photos |

### Backend / Infrastructure
| Tool | Purpose |
|------|---------|
| Supabase | PostgreSQL database + Auth + Row Level Security + Storage (`receipts` bucket) + Realtime (household, notifications) + Edge Functions |
| Supabase Auth | Email+password + Google. With `VITE_GOOGLE_CLIENT_ID` set, `GoogleSignInButton` uses Google Identity Services + `signInWithIdToken`; otherwise it falls back to `signInWithOAuth` |
| Supabase Edge Functions | `private.purge_deleted_users()` (30-day account purge, daily since `032`) + `notifications` (Phase 4 — budget/weekly/monthly emails, triggered by `pg_cron`). NOT used for AI calls; Groq calls are BYOK/client-side by design |
| Resend | Outbound email for the `notifications` Edge Function, from the verified domain `mail.bustandeen.com` — server-side only, key never in the client bundle |
| Vercel | Frontend hosting + auto-deploy from GitHub, plus one function: `api/keep-alive.ts`, pinged by cron-job.org every 2 days so the free Supabase project is not paused. CSP lives in `vercel.json`: a new external host must be added there |
| pnpm | Package manager (NOT npm or yarn) |

### Dev tooling
| Tool | Purpose |
|------|---------|
| ESLint v10 | Linting |
| Vitest 5 + Testing Library | Unit and component tests, co-located `*.test.ts(x)`, plus `tests/` |
| Playwright | Demo-mode E2E in `e2e/` (`pnpm test:e2e`, port 4173, needs no real Supabase) |
| Prettier | Formatting |
| Husky + lint-staged | Pre-commit hooks |

---

## Project Layout

Treat the actual `src/` directory as the source of truth — run `ls`, don't trust a diagram.
The shape:

```
api/keep-alive.ts        ← Vercel function (see Tech Stack)
e2e/ · tests/            ← Playwright · non-src unit tests
src/
├── App.tsx              ← TanStack Router setup, auth wiring, ToastContainer mount
├── types/               ← database.types + one file per domain
├── lib/                 ← pure logic, most with a .test.ts beside it: utils, constants, region,
│                          export, csvImport, events, forecast, recurring, receipts, authRouting,
│                          iosPwa; household*.ts; groq + ai*.ts + advisorSessions; *Prefs
├── stores/              ← Zustand: auth, ui (toasts/sidebar), demo, confirm, advisor
├── hooks/               ← one file per domain (useExpenses, useEvents, useHousehold,
│                          useNotifications, useRecurring, …) + useDemoGuard, useModalA11y
├── components/
│   ├── common/ layout/ auth/ analytics/
│   └── expenses/ events/ ledger/ investments/ household/ ai/
├── pages/               ← one per route, incl. auth/, Privacy and Terms
├── test/setup.ts
└── styles/globals.css   ← CSS variables (design tokens), Tailwind v4 import

supabase/
├── migrations/          ← 001–042; the next free number is 043
├── templates/           ← auth emails, pasted into the Supabase dashboard; links go to /reset-password and /confirm
└── functions/notifications/   ← Deno Edge Function, driven by pg_cron. summary.ts, run.ts and render.ts are plain code,
                               tested in tests/summary-email.test.ts; index.ts holds the database and email calls
```

Migrations run in numeric order and are never edited once released. See the `migrate` skill.

Notes that are easy to get wrong:
- There is **no** `components/ui/` (shadcn) and **no** `components/charts/` directory,
  despite older docs claiming otherwise. Charts live inline in `AnalyticsPage.tsx` and
  `HouseholdAnalyticsTab.tsx`; shared colours are in `lib/chartTheme.ts`.
- A new signed-in route must also be added to `PROTECTED_PREFIXES` in `lib/authRouting.ts`.
- Component styles live in a co-located `Foo.css` imported by `Foo.tsx` (moved out of inline
  `<style>` blocks 2026-09-19, TODO §4.1). Class names are global — prefix new ones with the
  component name so they can't collide.

---

## Database Schema

### Tables

#### `profiles` (managed by Supabase Auth, extended via profile trigger)
> Note: this table is named `profiles`, not `users` — earlier revisions of this file
> incorrectly documented it as `users` (all `REFERENCES` below now say `profiles(id)`
> to match `001_initial_schema.sql`, the source of truth).
```sql
id                     uuid PRIMARY KEY  -- from auth.users
email                  text UNIQUE NOT NULL
full_name              text
avatar_url             text
currency               text DEFAULT 'BDT'
timezone               text DEFAULT 'Asia/Dhaka'
created_at             timestamptz DEFAULT now()
deleted_at             timestamptz              -- soft delete, NULL = active
notify_budget_alerts   boolean NOT NULL DEFAULT true   -- added in 004_currency_and_notifications.sql (Phase 4)
notify_weekly_digest   boolean NOT NULL DEFAULT true   -- added in 004_currency_and_notifications.sql (Phase 4)
notify_monthly_digest  boolean NOT NULL DEFAULT true   -- added in 004_currency_and_notifications.sql (Phase 4)
transaction_mode       text NOT NULL DEFAULT 'both'    -- 'expenses_only' | 'both' — added in 010_add_transaction_mode.sql (applied live)
notify_year_end        boolean NOT NULL DEFAULT true   -- 039
email_hide_amounts     boolean NOT NULL DEFAULT false  -- 039; applies to every email with amounts
onboarded_at           timestamptz                     -- 016; set by the complete_onboarding() RPC
balance_include_ledger       boolean NOT NULL DEFAULT true    -- 034; what the total balance counts
balance_include_investments  boolean NOT NULL DEFAULT false   -- 034
```

#### `categories`
```sql
id            uuid PRIMARY KEY DEFAULT gen_random_uuid()
user_id       uuid REFERENCES profiles(id) ON DELETE CASCADE
name          text NOT NULL             -- sub-category: "Rickshaw Fare"
main_group    text NOT NULL             -- main: "Transport"
type          text NOT NULL             -- 'Expense' | 'Income'
color_hex     text                      -- e.g. "#4FA981" (user-set category color, independent of app theme)
is_default    boolean DEFAULT false     -- true = shipped with app, user can add more
event_id      uuid REFERENCES events(id) ON DELETE CASCADE  -- 021; set = category belongs to one event only
created_at    timestamptz DEFAULT now()
```

#### `budget_limits`
```sql
id            uuid PRIMARY KEY DEFAULT gen_random_uuid()
user_id       uuid REFERENCES profiles(id) ON DELETE CASCADE
category_id   uuid REFERENCES categories(id) ON DELETE CASCADE
monthly_limit decimal(12,2) NOT NULL
rollover      boolean NOT NULL DEFAULT false   -- 017; carries last month's unspent amount forward one month
created_at    timestamptz DEFAULT now()
UNIQUE(user_id, category_id)
```

#### `transactions`
```sql
id             uuid PRIMARY KEY DEFAULT gen_random_uuid()
user_id        uuid REFERENCES profiles(id) ON DELETE CASCADE
category_id    uuid REFERENCES categories(id)
txn_date       date NOT NULL
type           text NOT NULL              -- 'Expense' | 'Income'
amount         decimal(12,2) NOT NULL     -- always in the user's default (profile.currency) currency
description    text
payment_method text                       -- 'Cash' | 'MFS - bKash' | 'MFS - Nagad' | 'Bank Transfer' | 'Card'
account        text                       -- 'Cash' | 'bKash' | 'BRAC Bank Savings' | 'Prime Bank' etc.
event_id          uuid REFERENCES events(id) ON DELETE SET NULL                 -- 020
shared_expense_id uuid REFERENCES shared_expenses(id) ON DELETE SET NULL        -- 022, unique per user
settlement_id     uuid REFERENCES household_settlements(id) ON DELETE SET NULL  -- 022, unique per user
receipt_path      text                    -- 023, path in the private 'receipts' bucket
created_at     timestamptz DEFAULT now()
```
> No `no_spend_flag` column — a "no-spend day" is computed dynamically in `useNoSpendStreak.ts` from `txn_date`s with `type = 'Expense'`, not stored. (A stored flag existed in Phase 1 but was always written `false` and never read; removed in the Phase 3.5 bug-fix pass.)
>
> No `original_amount`/`original_currency` either — these briefly existed (Phase 4, added in `004_currency_and_notifications.sql`) to back a lightweight multi-currency feature, then were dropped again the same day in `006_remove_currency_conversion.sql` once a live test showed the free daily-rate API's small drift wasn't worth the added complexity for this app. See Decisions Log (2026-07-02).

#### `persons`
```sql
id            uuid PRIMARY KEY DEFAULT gen_random_uuid()
user_id       uuid REFERENCES profiles(id) ON DELETE CASCADE
name          text NOT NULL
relationship  text                        -- 'Friend' | 'Family' | 'Business Partner' | 'Self'
phone         text
notes         text
created_at    timestamptz DEFAULT now()
```

#### `person_ledger`
One row per individual lend/debt EVENT (e.g. "gave ৳2,000 on March 3rd"). A person can have many
rows of the same `ledger_type` over time — these are purely a historical record; the amount
currently owed is NOT tracked per row (see `ledger_payments` below and the Phase 3.6 note).
```sql
id             uuid PRIMARY KEY DEFAULT gen_random_uuid()
user_id        uuid REFERENCES profiles(id) ON DELETE CASCADE
person_id      uuid REFERENCES persons(id) ON DELETE CASCADE
ledger_type    text NOT NULL              -- 'Lent' | 'Debt'
total_amount   decimal(12,2) NOT NULL
start_date     date NOT NULL
due_date       date                        -- 033, optional "pay back by"
reason         text
payment_method text
account        text
settled_date   date                        -- optional, user-set only — NOT used in any computed status
doc_link       text                        -- any http(s) URL; validate and render via isSafeHttpUrl()
receipt_path   text                        -- 023
notes          text
created_at     timestamptz DEFAULT now()
```

#### `ledger_payments`
Payments attach to `(person_id, ledger_type)` — the person's aggregate running balance for that
direction — NOT to one specific `person_ledger` row. See the Phase 3.6 note below for why.
```sql
id             uuid PRIMARY KEY DEFAULT gen_random_uuid()
person_id      uuid REFERENCES persons(id) ON DELETE CASCADE
ledger_type    text NOT NULL              -- 'Lent' | 'Debt' — must match the entries it pays down
user_id        uuid REFERENCES profiles(id) ON DELETE CASCADE
amount         decimal(12,2) NOT NULL
payment_date   date NOT NULL
payment_method text
account        text
notes          text
created_at     timestamptz DEFAULT now()
```

#### `investments`
```sql
id               uuid PRIMARY KEY DEFAULT gen_random_uuid()
user_id          uuid REFERENCES profiles(id) ON DELETE CASCADE
name             text NOT NULL
category         text                     -- 'Real Estate' | 'Shared Business' | 'Garments' | 'Farming' |
                                           -- 'Stocks' | 'Crypto' | 'Fixed Deposit' | 'Savings Bond' | 'Other'
company_name     text
committed_amount decimal(12,2)
start_date       date
end_date         date
market_value     decimal(12,2)
doc_link         text
receipt_path     text                     -- 023
notes            text
created_at       timestamptz DEFAULT now()
-- NOTE: a debt ↔ investment link (person_ledger.investment_id FK) was considered and dropped (Decisions Log, 2026-12-25)
```

#### `investment_returns`
```sql
id             uuid PRIMARY KEY DEFAULT gen_random_uuid()
investment_id  uuid REFERENCES investments(id) ON DELETE CASCADE
user_id        uuid REFERENCES profiles(id) ON DELETE CASCADE
amount         decimal(12,2) NOT NULL
return_date    date NOT NULL
return_type    text                       -- 'Profit' | 'Capital Return' | 'Dividend' | 'Rent' | 'Other'
payment_method text                       -- added in the 002_investment_fixes.sql migration (Phase 3.5)
account        text                       -- added in the 002_investment_fixes.sql migration (Phase 3.5)
notes          text
created_at     timestamptz DEFAULT now()
```

#### `investment_payments`
Installment payments toward an investment's `committed_amount`. Added in `002_investment_fixes.sql` —
this table was referenced by the app since Phase 2 shipped but never existed in the schema until the
Phase 3.5 bug-fix pass, so payment logging on any investment was broken until then.
```sql
id             uuid PRIMARY KEY DEFAULT gen_random_uuid()
investment_id  uuid REFERENCES investments(id) ON DELETE CASCADE
user_id        uuid REFERENCES profiles(id) ON DELETE CASCADE
amount         decimal(12,2) NOT NULL
payment_date   date NOT NULL
payment_method text
account        text
notes          text
created_at     timestamptz DEFAULT now()
```

#### `budget_alert_log`
Added in `004_currency_and_notifications.sql` (Phase 4). Dedup log so the `notifications` Edge
Function sends at most one "budget exceeded" email per (user, category) per month, even though its
cron runs daily. Written only by the Edge Function's service-role client — no public RLS policy,
users never read it directly.
```sql
id           uuid PRIMARY KEY DEFAULT gen_random_uuid()
user_id      uuid REFERENCES profiles(id) ON DELETE CASCADE
category_id  uuid REFERENCES categories(id) ON DELETE CASCADE
alert_month  text NOT NULL              -- 'YYYY-MM'
sent_at      timestamptz NOT NULL DEFAULT now()
UNIQUE(user_id, category_id, alert_month)
```

#### `summary_email_log` (039)
One row per user, `kind` (weekly/monthly/yearly) and `period_start`, so a summary goes out once. Written only by the Edge
Function, through `claim_summary_email()`, which also holds the limit of 70 a day. Never grant that function or the
`email_summary_*` ones to `authenticated`: they take a user id. Weekly needs 5 expenses on 3 days and is skipped near a
bigger summary; the year-end email replaces December's monthly one.

#### `events` (020, constraints tightened in 027)
```sql
id, user_id, name, description, color_hex DEFAULT '#4FA981'
start_date   date NOT NULL
end_date     date
budget       numeric(12,2)               -- NULL or > 0
status       text DEFAULT 'active'       -- 'active' | 'completed'
```
`event_budget_alert_log` (027) is the event version of `budget_alert_log`.

#### `recurring_rules` (008)
```sql
id, user_id, category_id, type, amount, description, payment_method, account
cadence                 text             -- 'Weekly' | 'Monthly' | 'Yearly' (no Daily)
start_date, end_date    date
is_active               boolean DEFAULT true
last_materialized_date  date             -- due occurrences are created when the app is opened, only via the
                                         -- materialize_recurring_rules() RPC (029), which advances this date in the same step
```

#### `balance_entries` (034)
```sql
id, user_id, note, created_at
kind         text             -- 'set' = what the user has now | 'add' = money put in that isn't income
amount       numeric(12,2)    -- 'set' >= 0, 'add' > 0
entry_date   date
```
The total is never stored: `lib/balance.ts` starts at the latest 'set' and applies every later entry. On the same day
`created_at` decides, so an undo must restore it. Household money comes from `get_my_household_cash()`, not from the
personal copies (`shared_expense_id`, `settlement_id`). `payment_method` and `account` (035) say where added money went.

#### `balance_method_entries` (035)
```sql
id, user_id, amount, entry_date, note, created_at
kind                            text   -- 'set' = what one method has now | 'move' = moved to another method
payment_method, account         text   -- the method, or where the money left
to_payment_method, to_account   text   -- 'move' only
```
These never change the total; a method nobody has 'set' is part of "Not assigned". Kept out of `balance_entries` because
app versions from before 035 count every row there. A move's fee is a normal expense.

#### `savings_goals`, `savings_goal_entries` (036)
```sql
savings_goals:         id, user_id, name, target_amount, deadline, completed_at, created_at
savings_goal_entries:  id, user_id, goal_id, entry_date, created_at
amount                 numeric(12,2)   -- above zero = set aside, below zero = taken out
```
Money set aside stays in the total and is never an expense. "Free to spend" is the total minus the goals whose
`completed_at` is null (`lib/goals.ts`). Net worth (`lib/netWorth.ts`) is not stored either; it counts lending and
investments whatever the two balance switches say.

#### `notifications` (024)
In-app notifications (bell menu). Users can read their own and mark them read; rows are inserted
only by `SECURITY DEFINER` functions, never directly by the client.

#### `private.ai_settings` (031)
Optional account copy of the AI setup: `key_secret_id` (the Groq key, encrypted in Vault), model, on/off, consent, masking.
Not reachable through the API; only `get_my_ai_settings`, `save_my_ai_settings` and `delete_my_ai_settings` touch it, for
`auth.uid()` only. Never add a function that takes a user id. Deleting the row deletes the secret.

#### Receipts storage (023, 026)
Private bucket `receipts`, 5 MB, JPEG/PNG/WebP/PDF. Personal files live under `<user_id>/…`, household
files under `households/<household_id>/…`, each with its own storage policies. Use `lib/receipts.ts`.

Household tables are described at the end of this file.

### Row Level Security (RLS) — CRITICAL
Every table must have RLS enabled. Template policy:
```sql
-- Enable RLS
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;

-- Users can only see/edit their own rows
CREATE POLICY "users_own_data" ON transactions
  FOR ALL USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
```
Apply this pattern to ALL tables. Without this, any authenticated user can read any other user's data.
If a row references another user-owned table (`event_id`, `category_id`), `WITH CHECK` must also verify
that the referenced row belongs to the same user — see `027_event_audit_fixes.sql`.

---

## UI Design System

### Color palette — Emerald & Gold (muted, dark-first; replaced navy/purple in Phase 6)
```css
/* globals.css */
:root {
  --bg-page:        #0C0F0D;   /* deepest background — soft near-black green, never pure #000 */
  --bg-card:        #121712;   /* card surfaces */
  --bg-elevated:    #18201A;   /* elevated cards, modals */
  --bg-hover:       #1F291F;   /* hover states */
  --border:         #212A24;   /* borders and dividers */
  --border-focus:   #4FA981;   /* focused inputs */

  --accent-primary:   #4FA981; /* emerald — main brand */
  --accent-secondary: #3E9B72; /* deep emerald — gradient partner */
  --accent-gold:      #C2A24E; /* investments, premium highlight */
  --accent-gold-2:    #B4923F; /* darker gold — gradient end */
  --accent-teal:      #4FA981; /* = accent-primary now — income, lent (you gave money) */
  --accent-teal-2:    #3E9B72; /* = accent-secondary — no independent hue in the new palette */
  --accent-coral:     #C9736E; /* debt, high expense (muted terracotta) */
  --accent-red:       #C25B55; /* danger, alerts (muted) */
  --accent-amber:     #C2A24E; /* = accent-gold — warnings/budget alerts folded into gold */

  --text-primary:    #E8EDE9;  /* soft off-white, never pure #FFF */
  --text-secondary:  #8A968C;
  --text-muted:       #7E8A81;   /* was #5F6B62 (3.3:1) — raised to pass WCAG AA 4.5:1 on card surfaces */

  --grad-brand: linear-gradient(135deg, #3E9B72, #4FA981 60%, #C2A24E);
}

/* Gradient shortcuts */
.grad-brand   { background: var(--grad-brand); }
.grad-emerald { background: linear-gradient(135deg, #3E9B72, #4FA981); }
.grad-gold    { background: linear-gradient(135deg, #C2A24E, #B4923F); }
.grad-coral   { background: linear-gradient(135deg, #C9736E, #C25B55); }
.text-grad    { /* gradient text clip, emerald → gold */ }
```

**Important gotcha (bit the retheme once, worth remembering):** `accent-teal === accent-primary` and
`accent-amber === accent-gold` are *intentional* single-value collapses — fine for CSS var usage
anywhere a color stands alone, but any spot that needs 6–7 *mutually distinct* hues for a categorical
legend (a donut chart, a relationship-badge palette) must use curated literal hex instead of chaining
those vars, or two different categories silently render as the same color. See `lib/chartTheme.ts`'s
`CHART_COLORS`, `PersonCard.tsx`/`PeoplePage.tsx`'s `RELATIONSHIP_COLORS`, and `AIHub.tsx`'s
`FeatureCard` accents for the pattern.

### Semantic color usage
| Color | Use for |
|-------|---------|
| Emerald (`--accent-primary`) | Primary actions, brand, income, "Lent" (you gave money), positive balances |
| Gold (`--accent-gold`) | Investments, premium highlights, return/profit values |
| Coral (`--accent-coral`) | Debt (you owe), expenses, negative values |
| Red (`--accent-red`) | Delete, danger, over-budget |
| Brand gradient (`--grad-brand`) | Logo, the one main action on a screen (`.btn-primary`), one featured/active card border, hero, landing accents — sparingly, never a data value |

### States
One look per state, set by tokens in `globals.css`. Use them instead of a new tint:
- Selected (chip, tab, row): `--selected-bg` + `--selected-border` + `--selected-text`, weight 600, `aria-pressed` or the
  matching role, and a tick in lists. The Expense/Income and Lent/Debt switches keep their own colours
- Can be pressed or typed in: `--border-control`, with `--text-control` on chips. Plain cards keep `--border`
- Focused field: `--border-focus` + `box-shadow: var(--focus-ring)`

### Logo
`src/components/common/Logo.tsx` — inline SVG shield + rising-trendline mark, gradient stroke
(emerald → gold), optional `withWordmark` prop for "Pence**keep**" next to it (mark + wordmark only —
**no tagline**, that's a separate concern, see below). Hand-coded rather than an `<img>` reference to
the shipped `public/brand/logo-mark.svg`/`logo-lockup.svg` files, so it's crisp at any size and
inherits the current theme — those raw SVG files still exist in `public/brand/` for reference/direct
linking (`readme-header.svg`, a copy of the lockup with a dark background baked in, is what's
embedded in `README.md`'s header — GitHub can't render a React component, and the raw lockup's
near-white text has no background of its own to stay legible against). `<Logo withWordmark>`'s text
is notably larger than a plain label — check any new narrow-viewport placement doesn't need the same
`.logo-wordmark` hide-on-mobile treatment `LandingPage.tsx` uses.

**Tagline:** `logo-lockup.svg` bakes in "EVERY PENCE, KEPT" as a small uppercase tagline under the
wordmark — this is *not* part of `Logo.tsx` (which is mark+wordmark only), so anywhere that wants the
tagline (currently just `Sidebar.tsx`, as `.sidebar-brand-tagline` + `text-transform:uppercase`) has
to add it separately, matching that exact string. Easy to miss since the tagline lives only in the
static SVG, not in the component — if `Logo.tsx` ever grows a tagline option, this should fold in.

### Typography
- Fonts, self-hosted via `@fontsource-variable`: Inter for text (`--font-sans`), Plus Jakarta Sans for
  display (`--font-display`)
- **No em-dashes in user-facing copy** (removed app-wide in #78); docs and comments are fine
- iOS PWA: position fixed bars, drawers and modals with `--safe-*`, `--topbar-height` and
  `--mobilenav-height`, never a raw `env(safe-area-inset-*)`
- Scale: 10 / 12 / 14 / 16 / 20 / 28 / 36px
- Weights: 400 regular, 500 medium, 600 semibold only

### Animation rules (Framer Motion)
Every interaction MUST have animation. Use the presets in `lib/animations.ts` (the file is the source
of truth for timings): `fadeUp`, `scaleIn`, `slideFromBottom`, `slideOutLeft`, `staggerContainer` +
`staggerItem`, `pageTransition`, `rubberStamp`, `shake`, `modalIn`. `hoverScale` and `revealOnScroll` are
spread directly as props, not variants: `<motion.section {...revealOnScroll}>`.

Required animations per interaction:
- **Hover** → scale(1.02) + subtle emerald glow shadow (`.glow-hover` in `globals.css`, renamed from
  the old `.glow-purple` in Phase 6 — was unused dead CSS then too, so the rename was zero-risk)
- **Save/Submit** → button loading spinner → success checkmark burst
- **Delete** → slide-out left + fade (300ms) → undo toast (3s) — see `ExpenseCard.tsx`'s
  `handleDelete` for the reference implementation, and Phase 6's note on why the deferred
  `mutate()` call there must always pass an `onError` that resets local `deleting` state
- **New entry added** → slide in from bottom
- **Settled** → green flash + confetti (canvas-confetti library)
- **Budget exceeded** → card shake + red border pulse
- **Page transition** → fade + 8px Y slide (`fadeUp`, used at the root of every main page)
- **Numbers updating** → AnimatedNumber count-up (e.g. balance changes)
- **Loading states** → skeleton shimmer (not spinners, except buttons)
- **Modal open** → scaleIn from 0.95 (or `modalIn` for a spring feel)
- **No-spend day stamp** → rubber-stamp bounce animation
- **Toast notifications** → `ToastContainer` (Phase 6), mounted once at `App.tsx`'s root so it
  survives route navigation — spring-in from the bottom, auto-dismiss (default 4s) or manual close

---


## Constants & Reference Data

The values live in `lib/constants.ts` and `lib/region.ts`; read them there. What is easy to get wrong:

- **Default categories** are seeded by the database (`private.seed_default_categories` for Bangladesh,
  `private.seed_global_categories` elsewhere), not from `DEFAULT_CATEGORIES`. Change both together.
- **Payment methods, accounts and relationships are free text** since migration 013: users add their
  own. Never assume a value is in `PAYMENT_METHODS`/`ACCOUNTS`/`RELATIONSHIPS`.
- Mobile wallets are stored as `MFS - <name>` in every region. Display them with
  `formatPaymentMethod()`, and group them with `getMethodGroup()`.
- Card and Bank Transfer share one bank-account list (`BANK_ACCOUNTS`, customised in `paymentMethodPrefs`).

---

## Environment Variables

```bash
# .env.local (never commit — add to .gitignore)
VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...
VITE_GOOGLE_CLIENT_ID=...          # optional, public; enables Google Identity Services sign-in
CRON_SECRET=...                    # server-only, for /api/keep-alive; never prefix with VITE_

# .env.example (commit this — no real values)
VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
VITE_GOOGLE_CLIENT_ID=your_google_oauth_client_id
CRON_SECRET=your_random_cron_secret
```

### Edge Function secrets (Phase 4 — separate from `.env.local`)
The `notifications` Edge Function runs on Supabase's servers, not in the Vite client bundle, so its
secrets are set via `supabase secrets set` (or the Dashboard), never added to `.env.local`:
```
SUPABASE_URL               — auto-available in Edge Functions, no need to set manually
SUPABASE_SERVICE_ROLE_KEY  — bypasses RLS; used to query across all users for the daily/weekly/monthly jobs
RESEND_API_KEY             — Resend account API key
RESEND_FROM_EMAIL          — verified sender, e.g. "Pencekeep <notifications@yourdomain.com>"
CRON_SECRET                — random string; the function checks this as a bearer token before running
APP_URL                    — optional, where links in emails go; self-hosters set their own address
```
The `pg_cron` jobs read `project_url` and `cron_secret` from Supabase Vault (`029`) and do nothing if either is missing.

---

## Working Rules

**Conventions that are load-bearing.** This codebase is internally consistent; breaking the
pattern in one file is worse than the pattern being imperfect everywhere.

- TypeScript only — `.ts`/`.tsx`, never `.js`/`.jsx`
- pnpm, never npm or yarn
- Colors come from CSS tokens, never hardcoded hex — **except** the curated categorical
  palettes (`lib/chartTheme.ts` `CHART_COLORS`, `PersonCard`/`PeoplePage` `RELATIONSHIP_COLORS`,
  `AIHub` accents, `EVENT_COLORS`, household `MEMBER_COLORS`), which are deliberate because the token palette collapses
  `accent-teal`→`accent-primary` and `accent-amber`→`accent-gold`
- **Demo mode is editable in memory.** Every mutation checks `useDemoStore.getState().isDemo` at the top
  of its `mutationFn` and writes to `demoStore` instead of Supabase. Where no in-memory version exists,
  call `useDemoGuard()` so the write is blocked with a toast. A demo session must never reach Supabase
- A new service worker takes over an open page by itself, but the page runs old code until it reloads. `lib/appUpdate.ts`
  shows the message for that. Never reload automatically: it would lose what someone is typing
- User-supplied URLs (`doc_link`, `avatar_url`) go through `isSafeHttpUrl()` in the schema and at render
- Exported string cells go through `sanitizeSpreadsheetCell()` (formula injection)
- Gate every AI feature on `isAIReady()` (enabled + key set + user consent). The AI Advisor also redacts
  its context with `sanitizeTextForAI()`
- AI prompts that can mention money go through `askFinanceAI()` (or `currencyRule()` + `normalizeCurrencySymbols()` when
  streaming), and count spending with `mergeHouseholdShares()`, so event and household spending are included once
- Advisor record lookups live in `lib/aiLookup.ts`: read-only, sums done in code, names through `personLabels()` and
  `sanitizeTextForAI()`. Keep optional tool fields free of `enum`: Groq rejects the whole call on a stray value
- Receipt photos (`lib/aiReceipt.ts`, `ReceiptCard`) need their own permission, `hasPhotoConsent()`, and go through
  `photoForAI()`, which drops location data. The picture model only copies; the text model sorts
  items into `receiptCategories()` (`new:` ids are suggestions, created on Add); sums and trust are decided in code. Demo mode uses `sampleReceipt()`
- Every `mutateAsync(...)` call site is wrapped in `try/catch` — a rejected mutation otherwise
  leaves the modal stuck open
- Every page running a query destructures `isError`/`refetch` and renders `ErrorBanner`
- Money maths goes through `round2()`. Date-only strings (`YYYY-MM-DD`) never go through a bare
  `new Date()` — that parses as UTC and shifts the day for Asia/Dhaka. Use the helpers in
  `lib/utils.ts`
- Every table has RLS enabled with `auth.uid() = user_id`. Never add a table without it

**Git.** Commit each meaningful, self-contained change as it completes — not one commit per
session. Push only at the end of a session, via `wrap`, after the maintainer has seen the list.
`main` is the deploy branch on a public repo: a push ships to production.

**Release rule (2026-10-08).** Never push unless GitHub CI on `main` is green (or the push
fixes the red) **and** the full local gate passes — every step `ci.yml` runs: frozen-lockfile
install, `tsc -b`, `build`, `lint`, `test`, `pnpm audit --ignore-unfixable`, and the separate Playwright
job, `test:e2e`. `ci.yml` is the source of truth; the `verify` skill mirrors it. Every push that ships
fixes, features or dependency changes gets a semver bump, an annotated `vX.Y.Z` tag, a green
CI run on the pushed commit, and a GitHub release. `wrap` carries the full procedure.

No AI attribution: never add a `Co-Authored-By` (or any other AI) trailer to commits — plain messages only.

**Never commit:** `.env.local`, `private/`, `dist/`, `node_modules/`, `supabase/.temp/`. Everything else is
public, so an unpatched security issue never goes in a tracked file, commit message or pull request:
report it as `SECURITY.md` describes.

**Maintaining this file.** Add a row to the Decisions Log in `docs/HISTORY.md` when an
architectural decision is made — date, what, why. Update the Build Status table when a phase
ships. Keep this file short; narrative belongs in the history file.

---

### Household v2 (`012`, rebuilt in `024`–`026`, membership rules in `028`)
Separate module with membership-based policies: `private.is_household_member()`, `is_household_admin()`,
`is_household_owner()`, `is_household_active()` (SECURITY DEFINER, so policies don't recurse).

| Table | Notes |
|---|---|
| `households` | `currency` (locked after creation), `invite_code` + `invite_enabled` + `invite_code_changed_at`, `status` active/disabled, `members_can_invite`, `who_can_log_for_others`, `monthly_budget` |
| `household_members` | `user_id` nullable = name-only placeholder; `role` owner/admin/member; `status` active/left/removed; `default_split_weight` |
| `shared_expenses`, `shared_expense_splits` | `paid_by` → member; shares must sum to the amount; `grace_until` |
| `household_settlements` | `status` pending/verified/rejected/cancelled/voided; `extra_kept` (040) = the part above the debt that the receiver keeps |
| `household_payment_requests`, `household_expense_edit_requests` | Request → approve flows |
| `household_categories`, `household_payment_methods` | Per-household lists |
| `household_recurring_bills` | 026; same cadences as `recurring_rules` |
| `household_activity_log` | Append-only audit trail, written only by RPCs |

Rules that must hold (full list in `docs/HOUSEHOLD.md`):
- **Expenses, settlements, requests and settings are written through RPCs only**, granted to
  `authenticated`, never `anon`. Do not add direct client writes to these tables.
- Exactly one active owner. When an account is deleted, a trigger demotes its member row and passes ownership
  on, or closes the household. Only `member` placeholders can be claimed. A disabled household is read-only for everyone.
- Only **verified** settlements change balances; they are never edited, only voided with a reason. One exception: the payer
  can give up an overpayment later (`keep_settlement_extra`), which raises `extra_kept` and never touches `amount`.
- Balances count `amount - extra_kept`; cash (`get_my_household_cash()`) counts `amount`. An extra is measured with
  `computeExtra()`, never against the suggested transfer, which can be less than what is really owed.
- Between two members only one payment request is open; a new one replaces it. A pending payment counts as on its way: once it
  covers the debt, nothing more can be paid or requested (041, `lib/householdPending.ts`).
- A waiting payment is corrected with `change_settlement()`, which replaces it in one step; never edit one in place. Asking
  again is `remind_payment_request()` (hourly, same request). Requests close by themselves once nothing is owed (042).
- Activity lines never change. Their badge shows the state now, worked out in `lib/householdActivity.ts`: a payment or
  request that was closed with no line saying so reads "Replaced", so log every other way of closing one.
- Members can edit their own expense for 7 minutes, then need an admin-approved edit request.
- Leaving or removal keeps the member row, so history stays correct.
- Personal tables stay private. The personal-expense bridge (`lib/householdBridge.ts`) is opt-in.

UI: `HouseholdPage` (hub), `HouseholdDetailPage`, `HouseholdSettingsPage` + `components/household/`. Maths
is in `lib/household.ts` (integer cents).

---

*Last updated: 2026-12-24.*
