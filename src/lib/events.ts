import type { FinEvent } from '@/types/event.types'
import type { Transaction } from '@/types/expense.types'
import { CHART_COLORS } from '@/lib/chartTheme'
import { formatPaymentMethod } from '@/lib/region'
import { formatDate, formatDateShort, round2 } from '@/lib/utils'

export const EVENT_COLORS = [
  '#4FA981',
  '#C2A24E',
  '#C9736E',
  '#6C63FF',
  '#0EA5E9',
  '#A855F7',
  '#F97316',
  '#EC4899',
] as const

export const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/

export function safeEventColor(hex: string | null | undefined): string {
  return hex && HEX_COLOR_RE.test(hex) ? hex : EVENT_COLORS[0]
}

export function pickNextEventCategoryColor(
  existing: Array<{ color_hex?: string | null }>,
  eventColor?: string | null,
): string {
  const used = new Set<string>()
  if (eventColor) {
    used.add(safeEventColor(eventColor).toLowerCase())
  }
  for (const item of existing) {
    if (item.color_hex && HEX_COLOR_RE.test(item.color_hex)) {
      used.add(item.color_hex.toLowerCase())
    }
  }
  const available = CHART_COLORS.find((hex) => !used.has(hex.toLowerCase()))
  return available ?? CHART_COLORS[existing.length % CHART_COLORS.length]
}

export interface EventCategorySlice {
  name: string
  color: string
  amount: number
  pct: number
}

export interface EventSummary {
  totalSpent: number
  totalIncome: number
  netSpent: number
  transactionCount: number
  expenseCount: number
  incomeCount: number
  avgExpense: number
  categoryBreakdown: EventCategorySlice[]
  budgetUsedPct: number | null
  budgetRemaining: number | null
  isOverBudget: boolean
  durationDays: number | null
  monthsSpanned: string[]
}

export interface MonthlySpendSplit {
  totalExpense: number
  regularExpense: number
  eventExpense: number
  eventTxnCount: number
}

function utcDayNumber(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number)
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000)
}

export function computeEventSummary(event: FinEvent, transactions: Transaction[]): EventSummary {
  const eventColor = safeEventColor(event.color_hex)
  const eventTxns = transactions.filter((t) => t.event_id === event.id)
  let totalSpent = 0
  let totalIncome = 0
  let expenseCount = 0
  let incomeCount = 0

  const catMap = new Map<string, { color: string | null; isUncategorised: boolean; amount: number }>()
  const months = new Set<string>()

  for (const t of eventTxns) {
    const amt = Number(t.amount)
    if (!Number.isFinite(amt) || amt <= 0) continue

    months.add(t.txn_date.slice(0, 7))
    if (t.type === 'Expense') {
      totalSpent = round2(totalSpent + amt)
      expenseCount += 1
      const isUncategorised = !t.category
      const name = t.category?.name ?? 'General'
      const rawColor = isUncategorised
        ? eventColor
        : (t.category?.color_hex && HEX_COLOR_RE.test(t.category.color_hex) ? t.category.color_hex : null)
      const cur = catMap.get(name)
      if (cur) {
        cur.amount = round2(cur.amount + amt)
        if (!cur.color && rawColor) cur.color = rawColor
      } else {
        catMap.set(name, { color: rawColor, isUncategorised, amount: round2(amt) })
      }
    } else {
      totalIncome = round2(totalIncome + amt)
      incomeCount += 1
    }
  }

  const usedColors = new Set<string>([eventColor.toLowerCase()])
  for (const entry of catMap.values()) {
    if (entry.color) usedColors.add(entry.color.toLowerCase())
  }

  const fallbackPool = CHART_COLORS.filter((c) => !usedColors.has(c.toLowerCase()))
  const palette = fallbackPool.length > 0 ? fallbackPool : CHART_COLORS
  let fallbackIdx = 0

  const categoryBreakdown: EventCategorySlice[] = Array.from(catMap.entries())
    .map(([name, { color, isUncategorised, amount }]) => ({
      name,
      color: color ?? (isUncategorised ? eventColor : ''),
      amount,
      pct: totalSpent > 0 ? Math.round((amount / totalSpent) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.amount - a.amount)
    .map((slice) => {
      if (slice.color) return slice
      const assigned = palette[fallbackIdx % palette.length]
      fallbackIdx += 1
      return { ...slice, color: assigned }
    })

  const budgetNum = event.budget != null ? Number(event.budget) : null
  const hasBudget = budgetNum != null && Number.isFinite(budgetNum) && budgetNum > 0
  // Rounded so 80% and 100% are met exactly, not missed by a float error
  const budgetUsedPct = hasBudget ? Math.round((totalSpent / budgetNum) * 1e6) / 1e4 : null
  const budgetRemaining = hasBudget ? round2(budgetNum - totalSpent) : null
  const isOverBudget = hasBudget && totalSpent > budgetNum

  let durationDays: number | null = null
  if (event.end_date && event.end_date >= event.start_date) {
    durationDays = utcDayNumber(event.end_date) - utcDayNumber(event.start_date) + 1
  }

  const netSpent = round2(totalSpent - totalIncome)

  return {
    totalSpent,
    totalIncome,
    netSpent,
    transactionCount: expenseCount + incomeCount,
    expenseCount,
    incomeCount,
    avgExpense: expenseCount > 0 ? round2(totalSpent / expenseCount) : 0,
    categoryBreakdown,
    budgetUsedPct,
    budgetRemaining,
    isOverBudget,
    durationDays,
    monthsSpanned: Array.from(months).sort(),
  }
}

export function splitMonthlySpend(transactions: Transaction[]): MonthlySpendSplit {
  let totalExpense = 0
  let regularExpense = 0
  let eventExpense = 0
  let eventTxnCount = 0

  for (const t of transactions) {
    if (t.type !== 'Expense') continue
    const amt = Number(t.amount)
    if (!Number.isFinite(amt) || amt <= 0) continue
    totalExpense = round2(totalExpense + amt)
    if (t.event_id) {
      eventExpense = round2(eventExpense + amt)
      eventTxnCount += 1
    } else {
      regularExpense = round2(regularExpense + amt)
    }
  }

  return { totalExpense, regularExpense, eventExpense, eventTxnCount }
}

export function formatEventDateRange(startDate: string, endDate: string | null): string {
  if (!endDate) return `Since ${formatDate(startDate)}`
  if (endDate === startDate) return formatDate(startDate)
  if (startDate.slice(0, 4) === endDate.slice(0, 4)) {
    return `${formatDateShort(startDate)} – ${formatDate(endDate)}`
  }
  return `${formatDate(startDate)} – ${formatDate(endDate)}`
}

export function defaultEventTxnDate(
  event: Pick<FinEvent, 'start_date' | 'end_date' | 'status'> | null | undefined,
  todayIso: string,
): string {
  if (!event) return todayIso
  if (event.end_date && todayIso > event.end_date) return event.end_date
  return todayIso
}

export function suggestedEventEndDate(
  event: Pick<FinEvent, 'start_date'>,
  eventTxns: Array<Pick<Transaction, 'txn_date'>>,
  todayIso: string,
): string {
  let latestTxnDate: string | null = null
  for (const t of eventTxns) {
    if (!t.txn_date) continue
    if (!latestTxnDate || t.txn_date > latestTxnDate) latestTxnDate = t.txn_date
  }
  const candidate = latestTxnDate && latestTxnDate >= event.start_date ? latestTxnDate : todayIso
  return candidate >= event.start_date ? candidate : event.start_date
}

export interface EventDailyPoint {
  date: string
  label: string
  amount: number
}

export interface EventMethodSlice {
  method: string
  amount: number
  pct: number
}

/** upcoming = not started, overdue = the end date has passed but it is still marked ongoing */
export type EventPhase = 'upcoming' | 'running' | 'overdue' | 'finished'

export interface EventBurnMetrics {
  phase: EventPhase
  dailyPoints: EventDailyPoint[]
  methodBreakdown: EventMethodSlice[]
  /** Days of the event so far; 0 before it starts */
  elapsedDays: number
  /** Paid before the start date, such as tickets and hotel bookings */
  spentBefore: number
  spentDuring: number
  /** Dated after the event ended, or later than today while it is running */
  spentAfter: number
  /** Spending on event days only, so an early booking doesn't inflate it */
  avgPerDay: number
  /** Event days left after today, or the whole event if it hasn't started */
  remainingDays: number | null
  projectedTotal: number | null
  safeDailyBudget: number | null
}

export function getEventPhase(
  event: Pick<FinEvent, 'start_date' | 'end_date' | 'status'>,
  todayIso: string,
): EventPhase {
  if (event.status === 'completed') return 'finished'
  if (todayIso < event.start_date) return 'upcoming'
  if (event.end_date && todayIso > event.end_date) return 'overdue'
  return 'running'
}

export function computeEventBurnMetrics(
  event: FinEvent,
  transactions: Transaction[],
  todayIso: string,
): EventBurnMetrics {
  const dailyMap = new Map<string, number>()
  const methodMap = new Map<string, number>()
  let totalSpent = 0

  for (const t of transactions) {
    if (t.event_id !== event.id || t.type !== 'Expense') continue
    const amt = Number(t.amount)
    if (!Number.isFinite(amt) || amt <= 0) continue

    totalSpent = round2(totalSpent + amt)
    dailyMap.set(t.txn_date, round2((dailyMap.get(t.txn_date) ?? 0) + amt))

    const method = t.payment_method ? formatPaymentMethod(t.payment_method) : 'Unspecified'
    methodMap.set(method, round2((methodMap.get(method) ?? 0) + amt))
  }

  const dailyPoints: EventDailyPoint[] = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, amount]) => ({
      date,
      label: formatDateShort(date),
      amount,
    }))

  const methodBreakdown: EventMethodSlice[] = Array.from(methodMap.entries())
    .map(([method, amount]) => ({
      method,
      amount,
      pct: totalSpent > 0 ? Math.round((amount / totalSpent) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.amount - a.amount)

  const phase = getEventPhase(event, todayIso)
  const start = event.start_date
  const end = event.end_date && event.end_date >= start ? event.end_date : null
  const lastSpendDate = dailyPoints.at(-1)?.date ?? null

  // The last event day that counts so far
  let windowEnd: string | null
  if (phase === 'upcoming') {
    windowEnd = null
  } else if (phase === 'running') {
    windowEnd = todayIso
  } else if (end) {
    // An event closed early stops at today, not at its planned end
    windowEnd = todayIso >= start && todayIso < end ? todayIso : end
  } else {
    // Closed without an end date: stop at the last expense, or the average would keep falling every day
    windowEnd = lastSpendDate && lastSpendDate > start ? lastSpendDate : start
  }

  let spentBefore = 0
  let spentDuring = 0
  let spentAfter = 0
  for (const p of dailyPoints) {
    if (p.date < start) spentBefore = round2(spentBefore + p.amount)
    else if (windowEnd && p.date <= windowEnd) spentDuring = round2(spentDuring + p.amount)
    else spentAfter = round2(spentAfter + p.amount)
  }

  const elapsedDays = windowEnd ? utcDayNumber(windowEnd) - utcDayNumber(start) + 1 : 0
  const avgPerDay = elapsedDays > 0 ? round2(spentDuring / elapsedDays) : 0

  let remainingDays: number | null = null
  if (end && phase === 'upcoming') remainingDays = utcDayNumber(end) - utcDayNumber(start) + 1
  else if (end && phase === 'running') remainingDays = utcDayNumber(end) - utcDayNumber(todayIso)

  // What is already spent, plus today's pace for the days left. Expenses already
  // entered for those days are part of that pace, not on top of it.
  const projectedTotal =
    phase === 'running' && remainingDays != null && remainingDays > 0 && spentDuring > 0
      ? round2(spentBefore + spentDuring + Math.max(spentAfter, (spentDuring / elapsedDays) * remainingDays))
      : null

  const budgetNum = event.budget != null ? Number(event.budget) : null
  const hasBudget = budgetNum != null && Number.isFinite(budgetNum) && budgetNum > 0
  const budgetRemaining = hasBudget ? round2(budgetNum - totalSpent) : null
  const safeDailyBudget =
    budgetRemaining != null && budgetRemaining > 0 && remainingDays != null && remainingDays > 0
      ? round2(budgetRemaining / remainingDays)
      : null

  return {
    phase,
    dailyPoints,
    methodBreakdown,
    elapsedDays,
    spentBefore,
    spentDuring,
    spentAfter,
    avgPerDay,
    remainingDays,
    projectedTotal,
    safeDailyBudget,
  }
}

export interface EventTimelineText {
  value: string
  detail: string
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Where the event is in time, in words: "Day 3 of 5", "In 4 days", "Completed" */
export function describeEventTimeline(
  event: Pick<FinEvent, 'start_date' | 'end_date' | 'status'>,
  todayIso: string,
): EventTimelineText {
  const start = utcDayNumber(event.start_date)
  const end = event.end_date && event.end_date >= event.start_date ? utcDayNumber(event.end_date) : null
  const today = utcDayNumber(todayIso)
  const length = end != null ? end - start + 1 : null

  switch (getEventPhase(event, todayIso)) {
    case 'upcoming':
      return {
        value: start - today === 1 ? 'Tomorrow' : `In ${start - today} days`,
        detail: length != null ? `Lasts ${plural(length, 'day')}` : 'No end date set',
      }
    case 'running': {
      const day = today - start + 1
      if (end == null || length == null) return { value: `Day ${day}`, detail: 'No end date set' }
      return {
        value: `Day ${day} of ${length}`,
        detail: end === today ? 'Last day' : `${plural(end - today, 'day')} left after today`,
      }
    }
    case 'overdue':
      return { value: plural(length ?? 1, 'day'), detail: `Ended ${plural(today - (end ?? today), 'day')} ago` }
    case 'finished':
      return length != null
        ? { value: plural(length, 'day'), detail: 'Finished' }
        : { value: 'Completed', detail: 'No end date set' }
  }
}

export interface EventSpendSeries {
  unit: 'day' | 'week' | 'month'
  points: EventDailyPoint[]
}

/**
 * Spending over time with the empty days, weeks or months kept in, so a gap
 * looks like a gap. Longer events are grouped so the bars stay readable.
 */
export function buildEventSpendSeries(dailyPoints: EventDailyPoint[]): EventSpendSeries {
  if (dailyPoints.length === 0) return { unit: 'day', points: [] }
  const first = utcDayNumber(dailyPoints[0].date)
  const last = utcDayNumber(dailyPoints[dailyPoints.length - 1].date)
  const span = last - first + 1

  if (span > 182) {
    const totals = new Map<string, number>()
    for (const p of dailyPoints) {
      const key = p.date.slice(0, 7)
      totals.set(key, round2((totals.get(key) ?? 0) + p.amount))
    }
    const points: EventDailyPoint[] = []
    let [y, m] = dailyPoints[0].date.split('-').map(Number)
    const lastKey = dailyPoints[dailyPoints.length - 1].date.slice(0, 7)
    for (;;) {
      const key = `${y}-${String(m).padStart(2, '0')}`
      points.push({
        date: `${key}-01`,
        label: `${formatDateShort(`${key}-01`).slice(3)} ${String(y).slice(2)}`,
        amount: totals.get(key) ?? 0,
      })
      if (key >= lastKey) break
      m += 1
      if (m > 12) { m = 1; y += 1 }
    }
    return { unit: 'month', points }
  }

  const step = span > 31 ? 7 : 1
  const totals = new Map<number, number>()
  for (const p of dailyPoints) {
    const slot = Math.floor((utcDayNumber(p.date) - first) / step)
    totals.set(slot, round2((totals.get(slot) ?? 0) + p.amount))
  }
  const points = Array.from({ length: Math.ceil(span / step) }, (_, slot) => {
    const date = new Date((first + slot * step) * 86400000).toISOString().slice(0, 10)
    return { date, label: formatDateShort(date), amount: totals.get(slot) ?? 0 }
  })
  return { unit: step === 7 ? 'week' : 'day', points }
}

export type EventSort = 'newest' | 'highest_spend' | 'budget_pct'

export function sortEventList(
  events: FinEvent[],
  summariesById: Map<string, EventSummary>,
  sort: EventSort,
): FinEvent[] {
  const copy = [...events]
  if (sort === 'highest_spend') {
    return copy.sort((a, b) => {
      const diff = (summariesById.get(b.id)?.totalSpent ?? 0) - (summariesById.get(a.id)?.totalSpent ?? 0)
      return diff !== 0 ? diff : b.start_date.localeCompare(a.start_date)
    })
  }
  if (sort === 'budget_pct') {
    return copy.sort((a, b) => {
      const pctA = summariesById.get(a.id)?.budgetUsedPct ?? null
      const pctB = summariesById.get(b.id)?.budgetUsedPct ?? null
      if (pctA !== null && pctB !== null) {
        return pctB !== pctA ? pctB - pctA : b.start_date.localeCompare(a.start_date)
      }
      if (pctA !== null) return -1
      if (pctB !== null) return 1
      const spendDiff = (summariesById.get(b.id)?.totalSpent ?? 0) - (summariesById.get(a.id)?.totalSpent ?? 0)
      return spendDiff !== 0 ? spendDiff : b.start_date.localeCompare(a.start_date)
    })
  }
  return copy.sort(
    (a, b) => b.start_date.localeCompare(a.start_date) || b.created_at.localeCompare(a.created_at),
  )
}

export type BudgetAlertLevel = 'ok' | 'warning' | 'exceeded'

export function getEventBudgetAlertLevel(
  summary: Pick<EventSummary, 'budgetUsedPct' | 'isOverBudget'>,
): BudgetAlertLevel {
  if (summary.budgetUsedPct == null) return 'ok'
  if (summary.isOverBudget || summary.budgetUsedPct >= 100) return 'exceeded'
  if (summary.budgetUsedPct >= 80) return 'warning'
  return 'ok'
}

/** Never shows 100% before the budget is used up, or while it is overspent */
export function formatBudgetPct(summary: Pick<EventSummary, 'budgetUsedPct' | 'isOverBudget'>): string {
  const pct = summary.budgetUsedPct ?? 0
  return `${summary.isOverBudget ? Math.ceil(pct) : Math.floor(pct)}%`
}
