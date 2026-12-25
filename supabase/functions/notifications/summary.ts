// What the weekly, monthly and year-end emails say and when they are due.
// Pure code with no Deno or network calls, so tests/summary-email.test.ts can
// cover it. Dates are 'YYYY-MM-DD' strings and all day maths is in UTC.
import { formatMoney } from './format.ts'

export type SummaryKind = 'weekly' | 'monthly' | 'yearly'
export interface Period { from: string; to: string }

/** From email_summary_stats(). "regular" leaves out event spending. */
export interface Stats {
  entries: number
  expense_entries: number
  spend_days: number
  income: number
  spent: number
  regular: number
  first_entry: string | null
  categories: { id: string | null; name: string; spent: number; regular: number }[]
  top_day: { date: string; amount: number } | null
  largest: { category: string; amount: number } | null
  months: { month: string; spent: number }[]
}
/** From email_summary_money() */
export interface MoneyStats {
  lent: number; owed: number; returns: number
  collect: number; collect_count: number; pay: number; pay_count: number
}
export interface Budget { category_id: string; monthly_limit: number; rollover: boolean; created_at: string; name: string }
export interface Bill { cadence: string; start_date: string; end_date: string | null; amount: number }
export interface Profile { currency: string | null; transaction_mode: string | null; email_hide_amounts: boolean }

// ── Dates ───────────────────────────────────────────────────────────────────
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`)
const iso = (d: Date) => d.toISOString().slice(0, 10)
export function addDays(date: string, n: number): string {
  const d = utc(date)
  d.setUTCDate(d.getUTCDate() + n)
  return iso(d)
}
const daysIn = (p: Period) => Math.round((utc(p.to).getTime() - utc(p.from).getTime()) / 86_400_000) + 1
const monthName = (date: string) => MONTHS[Number(date.slice(5, 7)) - 1]
const dayLabel = (date: string) => `${Number(date.slice(8, 10))} ${monthName(date)}`

export function monthPeriod(month: string): Period {
  const [y, m] = month.split('-').map(Number)
  return { from: `${month}-01`, to: iso(new Date(Date.UTC(y, m, 0))) }
}
export function yearPeriod(year: number): Period {
  return { from: `${year}-01-01`, to: `${year}-12-31` }
}
export function previousPeriod(kind: SummaryKind, p: Period): Period {
  if (kind === 'weekly') return { from: addDays(p.from, -7), to: addDays(p.from, -1) }
  if (kind === 'monthly') return monthPeriod(addDays(p.from, -1).slice(0, 7))
  return yearPeriod(Number(p.from.slice(0, 4)) - 1)
}

// ── When each one is due ────────────────────────────────────────────────────
export const MONTHLY_DAY = 2   // on the 1st it is still last month in the Americas
export const YEARLY_DAY = 3    // time to add late December entries

/** Everything that may be sent today, most important first. */
export function duePeriods(today: string): { kind: SummaryKind; period: Period }[] {
  const due: { kind: SummaryKind; period: Period }[] = []
  const day = Number(today.slice(8, 10))
  // The extra days are for what didn't fit under the daily limit, or failed
  if (today.slice(5, 7) === '01' && day >= YEARLY_DAY && day < YEARLY_DAY + 10) {
    due.push({ kind: 'yearly', period: yearPeriod(Number(today.slice(0, 4)) - 1) })
  }
  if (day >= MONTHLY_DAY && day < MONTHLY_DAY + 7) {
    due.push({ kind: 'monthly', period: monthPeriod(addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7)) })
  }
  const sinceMonday = (utc(today).getUTCDay() + 6) % 7
  if (sinceMonday <= 2) {
    const monday = addDays(today, -sinceMonday)
    due.push({ kind: 'weekly', period: { from: addDays(monday, -7), to: addDays(monday, -1) } })
  }
  return due
}

/** The last full week, month or year before a date. */
export function lastPeriod(kind: SummaryKind, date: string): Period {
  if (kind === 'yearly') return yearPeriod(Number(date.slice(0, 4)) - 1)
  if (kind === 'monthly') return previousPeriod('monthly', monthPeriod(date.slice(0, 7)))
  const monday = addDays(date, -((utc(date).getUTCDay() + 6) % 7))
  return { from: addDays(monday, -7), to: addDays(monday, -1) }
}

/** Bigger summaries due close to a week's Monday. Whoever gets one of them
 *  does not get that week's email: 3 days before, or the 2 days after. */
export function biggerSummariesNear(week: Period): { kind: 'monthly' | 'yearly'; period: Period }[] {
  const monday = addDays(week.to, 1)
  const near: { kind: 'monthly' | 'yearly'; period: Period }[] = []
  for (let i = -3; i <= 2; i++) {
    const date = addDays(monday, i)
    const day = Number(date.slice(8, 10))
    const january = date.slice(5, 7) === '01'
    if (january && day === YEARLY_DAY) near.push({ kind: 'yearly', period: yearPeriod(Number(date.slice(0, 4)) - 1) })
    if (day === MONTHLY_DAY) near.push({ kind: 'monthly', period: monthPeriod(addDays(`${date.slice(0, 7)}-01`, -1).slice(0, 7)) })
  }
  return near
}

const tracksIncome = (p: Pick<Profile, 'transaction_mode'>) => p.transaction_mode !== 'expenses_only'

/** Too few entries makes a summary useless, so it isn't sent. */
export function hasEnough(kind: SummaryKind, stats: Stats, profile: Pick<Profile, 'transaction_mode'>): boolean {
  if (kind === 'weekly') return stats.expense_entries >= 5 && stats.spend_days >= 3
  const entries = tracksIncome(profile) ? stats.entries : stats.expense_entries
  return entries >= (kind === 'monthly' ? 3 : 10)
}

// ── Budgets and bills: the same rules as the app ────────────────────────────
export interface BudgetUse { name: string; spent: number; limit: number; pct: number }
export function budgetUse(budgets: Budget[], month: Stats, previousMonth: Stats, monthStart: string): BudgetUse[] {
  const spentOn = (s: Stats, id: string) => s.categories.find((c) => c.id === id)?.spent ?? 0
  return budgets
    .filter((b) => b.created_at.slice(0, 10) <= monthPeriod(monthStart.slice(0, 7)).to)
    .map((b) => {
      const base = Number(b.monthly_limit)
      const carry = b.rollover && b.created_at.slice(0, 10) < monthStart
        ? Math.max(0, base - spentOn(previousMonth, b.category_id)) : 0
      const spent = spentOn(month, b.category_id)
      const limit = base + carry
      return { name: b.name, spent, limit, pct: limit > 0 ? Math.round((spent / limit) * 100) : 0 }
    })
    .filter((b) => b.limit > 0)
    .sort((a, b) => b.pct - a.pct)
}

/** Dates a bill falls on inside the period; see generateOccurrences() in src/lib/recurring.ts */
export function billDates(bill: Bill, period: Period): string[] {
  const [y, m, d] = bill.start_date.split('-').map(Number)
  const dates: string[] = []
  for (let k = 0; k < 2000; k++) {
    let date: string
    if (bill.cadence === 'Weekly') date = addDays(bill.start_date, 7 * k)
    else {
      const first = new Date(Date.UTC(y, m - 1 + (bill.cadence === 'Monthly' ? k : 12 * k), 1))
      const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
      date = iso(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last))))
    }
    if (date > period.to || (bill.end_date && date > bill.end_date)) break
    if (date >= period.from) dates.push(date)
  }
  return dates
}

// ── Content ─────────────────────────────────────────────────────────────────
export interface Row { label: string; value?: string; note?: string; tone?: 'good' | 'bad' }
export interface Bar { label: string; pct: number; value?: string }
export interface Section { title: string; rows?: Row[]; bars?: Bar[]; notes?: string[] }
export interface Summary { subject: string; title: string; subtitle: string; preview: string; sections: Section[] }

export interface SummaryInput {
  kind: SummaryKind
  period: Period
  profile: Profile
  stats: Stats
  previous: Stats
  /** Budgets of the month the period ends in */
  budgets: BudgetUse[]
  /** Weekly: the 7 days ahead. Yearly: the year. */
  money?: MoneyStats
  bills?: { count: number; total: number }
  /** Yearly: December, which has no email of its own then */
  december?: { stats: Stats; previous: Stats }
}

const list = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function buildSummary(input: SummaryInput): Summary {
  const { kind, period, profile, stats, previous } = input
  const hide = profile.email_hide_amounts
  const money = (n: number) => formatMoney(n, profile.currency)
  /** The amount, or nothing when the user hides amounts */
  const amount = (n: number) => (hide ? undefined : money(n))
  const inBrackets = (n: number) => (hide ? '' : ` (${money(n)})`)
  const before = { weekly: 'the week before', monthly: 'the month before', yearly: 'the year before' }[kind]

  // Everyday spending against the period before
  function change(now: Stats, then: Stats, thenPeriod: Period, name: string): string | null {
    const grace = Math.floor(daysIn(thenPeriod) / 4)
    if (!now.first_entry || now.first_entry > addDays(thenPeriod.from, grace) || then.regular <= 0) return null
    const diff = now.regular - then.regular
    const pct = Math.round((diff / then.regular) * 100)
    const what = now.spent > now.regular || then.spent > then.regular ? 'Everyday spending was' : 'That is'
    if (pct === 0) return `${what} about the same as ${name}.`
    // "900% more" says little when the earlier amount was tiny
    if (pct > 200) return hide ? `${what} much more than ${name}.` : `${what} ${money(diff)} more than ${name}.`
    return `${what} ${Math.abs(pct)}% ${pct > 0 ? 'more' : 'less'} than ${name}.`
  }

  function totals(s: Stats, comparison: string | null, title: string, none: string): Section {
    const rows: Row[] = []
    const notes: string[] = []
    const income = tracksIncome(profile) && kind !== 'weekly'
    if (!hide) {
      if (income && s.income > 0) rows.push({ label: 'Income', value: money(s.income), tone: 'good' })
      if (s.spent > 0 || !income) rows.push({ label: 'Spent', value: money(s.spent) })
      if (income && s.income > 0 && s.spent > 0) {
        const left = s.income - s.spent
        rows.push(left >= 0
          ? { label: 'Left over', value: money(left), tone: 'good' }
          : { label: 'Spent more than earned', value: money(-left), tone: 'bad' })
      }
    }
    if (s.spent > 0 && comparison) notes.push(comparison)
    if (income && s.income > 0 && s.spent > 0 && s.spent <= s.income) {
      notes.push(`You kept ${Math.round(((s.income - s.spent) / s.income) * 100)}% of your income.`)
    } else if (hide && income && s.income > 0 && s.spent > s.income) notes.push('You spent more than you earned.')
    if (income && s.income <= 0) notes.push(none)
    if (hide) notes.push(`You added ${plural(tracksIncome(profile) ? s.entries : s.expense_entries, 'entry', 'entries')}.`)
    const events = s.spent - s.regular
    if (events > 0.004) {
      notes.push(`Trips and events: ${hide ? '' : `${money(events)}, `}${Math.round((events / s.spent) * 100)}% of your spending. They are left out of the comparison${s === stats ? ' and the categories below' : ''}.`)
    }
    return { title, rows, notes }
  }

  function categories(s: Stats, count: number): Section | null {
    const top = s.categories.filter((c) => c.regular > 0).slice(0, count)
    if (top.length === 0) return null
    return {
      title: 'Where it went',
      bars: top.map((c) => {
        const pct = Math.round((c.regular / s.regular) * 100)
        return { label: c.name, pct, value: hide ? `${pct}%` : `${money(c.regular)} · ${pct}%` }
      }),
    }
  }

  const comparison = change(stats, previous, previousPeriod(kind, period), before)

  function movers(both: boolean): string[] {
    if (!comparison) return []
    const names = new Map([...previous.categories, ...stats.categories].map((c) => [c.id ?? c.name, c.name]))
    const of = (s: Stats, key: string) => s.categories.find((c) => (c.id ?? c.name) === key)?.regular ?? 0
    const diffs = [...names].map(([key, name]) => ({ name, diff: of(stats, key) - of(previous, key) }))
      .filter((d) => Math.abs(d.diff) >= previous.regular * 0.05)
      .sort((a, b) => b.diff - a.diff)
    const up = diffs[0]
    const down = diffs[diffs.length - 1]
    const notes: string[] = []
    if (up && up.diff > 0) notes.push(`${up.name} rose the most${inBrackets(up.diff)}.`)
    if (both && down && down.diff < 0) notes.push(`${down.name} fell the most${inBrackets(-down.diff)}.`)
    return notes
  }

  // Days the person was actually using the app
  const start = stats.first_entry && stats.first_entry > period.from ? stats.first_entry : period.from
  const days = daysIn({ from: start, to: period.to })
  const habits: string[] = []
  const big = stats.largest
  const bigPct = big && stats.regular > 0 ? Math.round((big.amount / stats.regular) * 100) : 0
  const oneBig = big !== null && stats.expense_entries >= 5 && bigPct >= 40
  if (stats.regular > 0) {
    if (kind !== 'weekly' && !hide) habits.push(`Everyday spending averaged ${money(Math.round(stats.regular / days))} a day.`)
    if (oneBig && big) {
      // The share leaves out events, so say so when there were some
      const whole = `the ${{ weekly: 'week', monthly: 'month', yearly: 'year' }[kind]}'s ${stats.spent > stats.regular ? 'everyday ' : ''}spending`
      habits.push(`One purchase in ${big.category}${inBrackets(big.amount)} was ${bigPct}% of ${whole}${
        kind !== 'weekly' && !hide ? `. Without it, the average is ${money(Math.round((stats.regular - big.amount) / days))} a day` : ''}.`)
    }
    if (kind !== 'yearly' && stats.top_day && stats.spend_days > 1) {
      const date = stats.top_day.date
      const label = kind === 'weekly' ? WEEKDAYS[utc(date).getUTCDay()] : dayLabel(date)
      habits.push(`${label} was your biggest spending day${inBrackets(stats.top_day.amount)}.`)
    }
    const quiet = days - stats.spend_days
    if (kind !== 'weekly' && quiet > 0) habits.push(`${plural(quiet, 'day')} with no spending.`)
  }

  function budgetSection(uses: BudgetUse[], monthLabel: string): Section | null {
    if (uses.length === 0) return null
    const row = (b: BudgetUse): Row => ({
      label: b.name,
      value: hide ? `${b.pct}% used` : `${money(b.spent)} of ${money(b.limit)}`,
      note: hide ? undefined : `${b.pct}% used`,
      tone: b.pct >= 100 ? 'bad' : undefined,
    })
    if (kind === 'weekly') {
      const close = uses.filter((b) => b.pct >= 80)
      return close.length ? { title: `Budgets near or over the limit in ${monthLabel}`, rows: close.slice(0, 5).map(row) } : null
    }
    const over = uses.filter((b) => b.spent > b.limit)
    return {
      title: `Budgets in ${monthLabel}`,
      notes: [over.length === 0 ? `You kept ${uses.length === 1 ? 'your budget' : `all ${uses.length} budgets`}.`
        : `You kept ${uses.length - over.length} of ${plural(uses.length, 'budget')}. Over the limit:`],
      rows: over.slice(0, 5).map(row),
    }
  }

  const sections: (Section | null)[] = []
  const endMonth = monthName(period.to)

  if (kind === 'weekly') {
    const range = period.from.slice(0, 7) === period.to.slice(0, 7)
      ? `${Number(period.from.slice(8))} to ${dayLabel(period.to)}` : `${dayLabel(period.from)} to ${dayLabel(period.to)}`
    sections.push(totals(stats, comparison, 'The week in short', ''), categories(stats, 3),
      { title: 'Worth knowing', notes: [...movers(false), ...habits] }, budgetSection(input.budgets, endMonth), dueSection())
    return finish(`Your week: ${range}`, 'Your week', `${range} ${period.to.slice(0, 4)}`)
  }

  if (kind === 'monthly') {
    const label = `${endMonth} ${period.to.slice(0, 4)}`
    sections.push(totals(stats, comparison, 'The month in short', 'No income was added this month.'), categories(stats, 5),
      { title: 'Worth knowing', notes: [...movers(true), ...habits] }, budgetSection(input.budgets, endMonth))
    return finish(`Your ${label} summary`, label, 'Your monthly summary')
  }

  const year = period.from.slice(0, 4)
  sections.push(totals(stats, comparison, 'The year in short', 'No income was added this year.'))
  const months = stats.months.filter((m) => m.spent > 0)
  if (months.length >= 2) {
    const sorted = [...months].sort((a, b) => b.spent - a.spent)
    const top = sorted[0]
    const low = sorted[sorted.length - 1]
    sections.push({
      title: 'Month by month',
      bars: months.map((m) => ({ label: monthName(`${m.month}-01`), pct: Math.round((m.spent / top.spent) * 100), value: amount(m.spent) ?? '' })),
      notes: months.length >= 3
        ? [`Highest: ${monthName(`${top.month}-01`)}. Lowest: ${monthName(`${low.month}-01`)}. All spending, trips and events included.`] : [],
    })
  }
  sections.push(categories(stats, 8), { title: 'Worth knowing', notes: [...movers(true), ...habits] })
  const m = input.money
  if (m && !hide) {
    const rows: Row[] = []
    if (m.lent > 0) rows.push({ label: 'Still owed to you', value: money(m.lent), tone: 'good' })
    if (m.owed > 0) rows.push({ label: 'You still owe', value: money(m.owed), tone: 'bad' })
    if (m.returns > 0) rows.push({ label: `Investment returns in ${year}`, value: money(m.returns), tone: 'good' })
    if (rows.length) sections.push({ title: 'Beyond everyday money', rows })
  }
  const dec = input.december
  if (dec && dec.stats.entries > 0 && (dec.stats.spent > 0 || (tracksIncome(profile) && dec.stats.income > 0))) {
    sections.push(totals(dec.stats, change(dec.stats, dec.previous, monthPeriod(`${year}-11`), 'November'), 'December', 'No income was added in December.'),
      budgetSection(input.budgets, 'December'))
  }
  const since = stats.first_entry && stats.first_entry > `${year}-01-31`
    ? `Since your first entry in ${monthName(stats.first_entry)}` : 'Your year-end summary'
  return finish(`Your ${year} summary`, `Your ${year}`, since)

  function dueSection(): Section | null {
    const rows: Row[] = []
    const due = input.money
    if (input.bills?.count) rows.push({ label: plural(input.bills.count, 'bill'), value: amount(input.bills.total) })
    if (due?.pay_count) rows.push({ label: `${plural(due.pay_count, 'payment')} to make`, value: amount(due.pay) })
    if (due?.collect_count) rows.push({ label: `${plural(due.collect_count, 'payment')} to collect`, value: amount(due.collect) })
    return rows.length ? { title: 'Due in the next 7 days', rows } : null
  }

  function finish(subject: string, title: string, subtitle: string): Summary {
    const kept = sections.filter((s): s is Section => !!s && !!(s.rows?.length || s.bars?.length || s.notes?.length))
    // Shown beside the subject in the inbox, also on a locked phone: no amounts
    const names = stats.categories.filter((c) => c.regular > 0).slice(0, 3).map((c) => c.name)
    return { subject, title, subtitle, preview: names.length ? `Most went to ${list(names)}.` : 'Your summary is ready.', sections: kept }
  }
}
