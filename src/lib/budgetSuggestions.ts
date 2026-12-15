import { round2, toISODateString } from '@/lib/utils'
import type { BudgetLimit, Category, Transaction } from '@/types/expense.types'

export interface BudgetSuggestionOptions {
  months?: number
  cushionPct?: number
  excludeEvents?: boolean
  referenceMonth?: string
  includeExisting?: boolean
  categories?: Category[]
}

export interface BudgetSuggestion {
  category_id: string
  category_name: string
  main_group: string
  color_hex: string | null
  averageMonthly: number
  suggestedLimit: number
  monthsConsidered: number
  monthsWithSpend: number
  totalSpent: number
  existingLimit: number | null
}

/**
 * Rounds a raw budget value up to a clean, human-friendly limit step
 * based on its order of magnitude.
 */
export function roundCleanLimit(value: number): number {
  const clean = round2(value)
  if (!Number.isFinite(clean) || clean <= 0) return 0
  if (clean < 100) return Math.ceil(clean / 10) * 10
  if (clean < 1000) return Math.ceil(clean / 50) * 50
  if (clean < 10000) return Math.ceil(clean / 100) * 100
  return Math.ceil(clean / 500) * 500
}

function shiftYearMonth(year: number, month1Based: number, deltaMonths: number): string {
  const total = year * 12 + (month1Based - 1) + deltaMonths
  const y = Math.floor(total / 12)
  const m = ((total % 12) + 12) % 12
  return `${y}-${String(m + 1).padStart(2, '0')}`
}

function getCompletedMonths(referenceMonth: string, count: number): string[] {
  const [yStr, mStr] = referenceMonth.split('-')
  const y = Number(yStr)
  const m = Number(mStr)
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) {
    return []
  }
  const result: string[] = []
  for (let i = count; i >= 1; i--) {
    result.push(shiftYearMonth(y, m, -i))
  }
  return result
}

/**
 * Computes monthly budget limit suggestions from completed-month expense history,
 * adjusting for partial history (< N months) and adding an optional cushion %.
 */
export function suggestBudgetsFromHistory(
  transactions: Transaction[],
  existingBudgets: BudgetLimit[],
  options: BudgetSuggestionOptions = {},
): BudgetSuggestion[] {
  const months = Math.max(1, Math.floor(options.months ?? 3))
  const cushionPct = Math.max(0, options.cushionPct ?? 10)
  const excludeEvents = options.excludeEvents ?? true
  const includeExisting = options.includeExisting ?? false
  const referenceMonth = options.referenceMonth ?? toISODateString(new Date()).slice(0, 7)

  const completedMonths = getCompletedMonths(referenceMonth, months)
  if (completedMonths.length === 0) return []

  const completedSet = new Set(completedMonths)
  const lastCompletedMonth = completedMonths[completedMonths.length - 1]

  const catById = new Map<string, Category>()
  for (const cat of options.categories ?? []) {
    catById.set(cat.id, cat)
  }

  const eligible: { txn: Transaction; month: string; cat: Category | null }[] = []
  for (const t of transactions) {
    if (t.type !== 'Expense' || !t.category_id) continue
    const amt = Number(t.amount)
    if (!Number.isFinite(amt) || amt <= 0) continue
    const cat = catById.get(t.category_id) ?? t.category ?? null
    if (cat?.event_id) continue
    if (excludeEvents && t.event_id) continue
    const month = t.txn_date.slice(0, 7)
    if (month > lastCompletedMonth) continue
    eligible.push({ txn: t, month, cat })
  }

  const windowTxns = eligible.filter((e) => completedSet.has(e.month))
  if (windowTxns.length === 0) return []

  let earliestMonth = lastCompletedMonth
  for (const e of eligible) {
    if (e.month < earliestMonth) earliestMonth = e.month
  }
  const monthsConsidered = Math.max(
    1,
    completedMonths.filter((m) => m >= earliestMonth).length,
  )

  const existingMap = new Map<string, number>()
  for (const b of existingBudgets) {
    existingMap.set(b.category_id, Number(b.monthly_limit))
  }

  const byCategory = new Map<
    string,
    {
      name: string
      main_group: string
      color_hex: string | null
      total: number
      months: Set<string>
    }
  >()

  for (const { txn, month, cat } of windowTxns) {
    const cid = txn.category_id!
    const existing = byCategory.get(cid)
    if (existing) {
      existing.total += Number(txn.amount)
      existing.months.add(month)
    } else {
      byCategory.set(cid, {
        name: cat?.name ?? 'Unknown',
        main_group: cat?.main_group ?? 'Other',
        color_hex: cat?.color_hex ?? null,
        total: Number(txn.amount),
        months: new Set([month]),
      })
    }
  }

  const suggestions: BudgetSuggestion[] = []
  for (const [category_id, agg] of byCategory) {
    const hasExisting = existingMap.has(category_id)
    if (!includeExisting && hasExisting) continue

    const totalSpent = round2(agg.total)
    const averageMonthly = round2(totalSpent / monthsConsidered)
    const suggestedLimit = roundCleanLimit(averageMonthly * (1 + cushionPct / 100))
    if (suggestedLimit <= 0) continue

    suggestions.push({
      category_id,
      category_name: agg.name,
      main_group: agg.main_group,
      color_hex: agg.color_hex,
      averageMonthly,
      suggestedLimit,
      monthsConsidered,
      monthsWithSpend: agg.months.size,
      totalSpent,
      existingLimit: hasExisting ? existingMap.get(category_id)! : null,
    })
  }

  suggestions.sort((a, b) => {
    if (b.suggestedLimit !== a.suggestedLimit) return b.suggestedLimit - a.suggestedLimit
    return a.category_name.localeCompare(b.category_name)
  })

  return suggestions
}
