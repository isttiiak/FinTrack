import type { FinEvent } from '@/types/event.types'
import type { Transaction } from '@/types/expense.types'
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
  const eventTxns = transactions.filter((t) => t.event_id === event.id)
  let totalSpent = 0
  let totalIncome = 0
  let expenseCount = 0
  let incomeCount = 0

  const catMap = new Map<string, { color: string; amount: number }>()
  const months = new Set<string>()

  for (const t of eventTxns) {
    months.add(t.txn_date.slice(0, 7))
    if (t.type === 'Expense') {
      totalSpent = round2(totalSpent + t.amount)
      expenseCount += 1
      const name = t.category?.name ?? 'General'
      const color = t.category?.color_hex ?? event.color_hex
      const cur = catMap.get(name)
      if (cur) {
        cur.amount = round2(cur.amount + t.amount)
      } else {
        catMap.set(name, { color, amount: round2(t.amount) })
      }
    } else {
      totalIncome = round2(totalIncome + t.amount)
      incomeCount += 1
    }
  }

  const categoryBreakdown: EventCategorySlice[] = Array.from(catMap.entries())
    .map(([name, { color, amount }]) => ({
      name,
      color,
      amount,
      pct: totalSpent > 0 ? Math.round((amount / totalSpent) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.amount - a.amount)

  const hasBudget = event.budget != null && event.budget > 0
  const budgetUsedPct = hasBudget ? (totalSpent / event.budget!) * 100 : null
  const budgetRemaining = hasBudget ? round2(event.budget! - totalSpent) : null
  const isOverBudget = hasBudget && totalSpent > event.budget!

  let durationDays: number | null = null
  if (event.end_date && event.end_date >= event.start_date) {
    durationDays = utcDayNumber(event.end_date) - utcDayNumber(event.start_date) + 1
  }

  const netSpent = round2(totalSpent - totalIncome)

  return {
    totalSpent,
    totalIncome,
    netSpent,
    transactionCount: eventTxns.length,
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
    totalExpense = round2(totalExpense + t.amount)
    if (t.event_id) {
      eventExpense = round2(eventExpense + t.amount)
      eventTxnCount += 1
    } else {
      regularExpense = round2(regularExpense + t.amount)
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
