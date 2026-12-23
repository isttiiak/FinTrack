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
  const budgetUsedPct = hasBudget ? (totalSpent / budgetNum) * 100 : null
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

export interface EventBurnMetrics {
  dailyPoints: EventDailyPoint[]
  methodBreakdown: EventMethodSlice[]
  elapsedDays: number
  avgPerDay: number
  remainingDays: number | null
  projectedTotal: number | null
  safeDailyBudget: number | null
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

  let elapsedDays: number
  if (event.status === 'completed' && event.end_date && event.end_date >= event.start_date) {
    elapsedDays = utcDayNumber(event.end_date) - utcDayNumber(event.start_date) + 1
  } else if (todayIso < event.start_date) {
    elapsedDays = Math.max(1, dailyPoints.length)
  } else {
    const capDate = event.end_date && todayIso > event.end_date ? event.end_date : todayIso
    elapsedDays = Math.max(1, utcDayNumber(capDate) - utcDayNumber(event.start_date) + 1)
  }

  const avgPerDay = totalSpent > 0 ? round2(totalSpent / elapsedDays) : 0

  const remainingDays =
    event.status === 'active' && event.end_date && event.end_date >= todayIso
      ? Math.max(0, utcDayNumber(event.end_date) - utcDayNumber(todayIso))
      : null

  const projectedTotal =
    event.status === 'active' &&
    event.end_date &&
    event.end_date >= event.start_date &&
    totalSpent > 0
      ? round2(avgPerDay * (utcDayNumber(event.end_date) - utcDayNumber(event.start_date) + 1))
      : null

  const budgetNum = event.budget != null ? Number(event.budget) : null
  const hasBudget = budgetNum != null && Number.isFinite(budgetNum) && budgetNum > 0
  const budgetRemaining = hasBudget ? round2(budgetNum - totalSpent) : null
  const safeDailyBudget =
    event.status === 'active' &&
    hasBudget &&
    budgetRemaining != null &&
    budgetRemaining > 0 &&
    remainingDays != null &&
    remainingDays > 0
      ? round2(budgetRemaining / remainingDays)
      : null

  return {
    dailyPoints,
    methodBreakdown,
    elapsedDays,
    avgPerDay,
    remainingDays,
    projectedTotal,
    safeDailyBudget,
  }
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
