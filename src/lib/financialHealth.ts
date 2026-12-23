import { catBreakdown, monthlyAgg } from './aiContext'
import { formatCurrency, round2 } from './utils'
import type { Transaction } from '@/types/expense.types'
import type { PersonWithLedgers } from '@/types/ledger.types'
import type { Investment } from '@/types/investment.types'
import type { RecurringRule } from '@/types/recurring.types'

export type HealthGrade = 'Excellent' | 'Good' | 'Fair' | 'Needs Attention'
export type HealthTone = 'teal' | 'gold' | 'coral'

export interface HealthMetric {
  id: 'budget' | 'savings' | 'pace' | 'nospend' | 'commitments'
  label: string
  score: number // 0–100
  weight: number // sums to 100
  detail: string
  tone: HealthTone
}

export interface FinancialHealthReport {
  score: number
  grade: HealthGrade
  tone: HealthTone
  hasEnoughData: boolean
  metrics: HealthMetric[]
  summaryForAI: string
}

interface HealthBudget {
  category_id: string
  monthly_limit: number
  category?: { name: string } | null
}

function toneForScore(score: number): HealthTone {
  if (score >= 75) return 'teal'
  if (score >= 50) return 'gold'
  return 'coral'
}

function gradeForScore(score: number): HealthGrade {
  if (score >= 80) return 'Excellent'
  if (score >= 65) return 'Good'
  if (score >= 45) return 'Fair'
  return 'Needs Attention'
}

function clamp100(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)))
}

function monthlyEquivalent(amount: number, cadence: RecurringRule['cadence']): number {
  if (cadence === 'Weekly') return amount * (52 / 12)
  if (cadence === 'Yearly') return amount / 12
  return amount
}

export function computeFinancialHealth(input: {
  thisTxns: Transaction[]
  allTxns: Transaction[]
  budgets: HealthBudget[]
  persons: PersonWithLedgers[]
  investments: Investment[]
  recurringRules: RecurringRule[]
  selectedMonth: string
  expensesOnly: boolean
  today?: Date
}): FinancialHealthReport {
  const {
    thisTxns,
    allTxns,
    budgets,
    persons,
    investments,
    recurringRules,
    selectedMonth,
    expensesOnly,
    today = new Date(),
  } = input

  const hasEnoughData = thisTxns.length > 0 || allTxns.length > 0
  const catMap = catBreakdown(thisTxns)
  const thisExpense = thisTxns
    .filter((t) => t.type === 'Expense')
    .reduce((s, t) => s + t.amount, 0)
  const thisIncome = thisTxns
    .filter((t) => t.type === 'Income')
    .reduce((s, t) => s + t.amount, 0)

  const monthly = monthlyAgg(allTxns)
  const priorMonths = Object.keys(monthly)
    .filter((m) => m < selectedMonth)
    .sort()
    .slice(-3)
  const avgPriorExpense =
    priorMonths.length > 0
      ? priorMonths.reduce((s, m) => s + monthly[m].expense, 0) / priorMonths.length
      : 0

  // 1. Budget adherence
  const activeBudgets = budgets.filter((b) => b.category && b.monthly_limit > 0)
  let budgetScore = 60
  let budgetDetail = 'No budgets set yet'
  if (activeBudgets.length > 0) {
    let within = 0
    for (const b of activeBudgets) {
      const spent = catMap[b.category!.name] ?? 0
      if (spent <= b.monthly_limit) within++
    }
    const adherencePct = (within / activeBudgets.length) * 100
    budgetScore = clamp100(adherencePct)
    budgetDetail = `${within}/${activeBudgets.length} within limit`
  }

  // 2. Savings rate (only when income is tracked)
  let savingsScore = 50
  let savingsDetail = 'No income logged'
  if (!expensesOnly && thisIncome > 0) {
    const rate = ((thisIncome - thisExpense) / thisIncome) * 100
    // Map: <= -10% -> 0, 0% -> 40, 20%+ -> 100
    if (rate >= 20) savingsScore = 100
    else if (rate >= 0) savingsScore = clamp100(40 + rate * 3)
    else savingsScore = clamp100(40 + rate * 4)
    savingsDetail = `${Math.round(rate)}% saved`
  }

  // 3. Spending pace vs prior 3-month average
  let paceScore = 65
  let paceDetail = 'No prior baseline'
  if (avgPriorExpense > 0) {
    const ratio = thisExpense / avgPriorExpense
    if (ratio <= 0.85) paceScore = 100
    else if (ratio <= 1.0) paceScore = clamp100(100 - (ratio - 0.85) * 100)
    else if (ratio <= 1.5) paceScore = clamp100(85 - (ratio - 1.0) * 120)
    else paceScore = 15
    const diffPct = Math.round((ratio - 1) * 100)
    paceDetail = `${diffPct >= 0 ? '+' : ''}${diffPct}% vs 3m avg`
  } else if (thisExpense > 0) {
    paceDetail = 'Building baseline'
  }

  // 4. No-spend discipline
  const [selY, selM] = selectedMonth.split('-').map(Number)
  const isValidYm = Number.isFinite(selY) && Number.isFinite(selM) && selM >= 1 && selM <= 12
  const daysInMonth = isValidYm ? new Date(selY, selM, 0).getDate() : 30
  const currentYm = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
  const elapsedDays = selectedMonth === currentYm ? Math.max(1, Math.min(daysInMonth, today.getDate())) : daysInMonth
  const spendDays = new Set(
    thisTxns.filter((t) => t.type === 'Expense').map((t) => t.txn_date),
  ).size
  const noSpendDays = Math.max(0, elapsedDays - spendDays)
  const noSpendRatio = noSpendDays / elapsedDays
  // Reward >= 40% no-spend days as 100
  const noSpendScore = clamp100((noSpendRatio / 0.4) * 100)
  const noSpendDetail = `${noSpendDays}/${elapsedDays} zero-spend days`

  // 5. Debt & recurring commitments
  const outstandingDebt = round2(
    persons.reduce((s, p) => s + Math.max(0, p.total_outstanding_debt), 0),
  )
  const monthlyRecurringExp = round2(
    recurringRules
      .filter((r) => r.is_active && r.type === 'Expense')
      .reduce((s, r) => s + monthlyEquivalent(r.amount, r.cadence), 0),
  )
  const refMonthly = Math.max(avgPriorExpense, thisExpense, thisIncome, 1)
  const recurringRatio = monthlyRecurringExp > 0 ? monthlyRecurringExp / refMonthly : 0

  let commitScore = 75
  if (outstandingDebt > 0) {
    const debtMonths = outstandingDebt / refMonthly
    commitScore -= Math.min(40, Math.round(debtMonths * 15))
  } else {
    commitScore += 10
  }
  if (recurringRatio > 0.5) {
    commitScore -= Math.min(30, Math.round((recurringRatio - 0.5) * 60))
  }
  if (investments.length > 0) {
    commitScore += 15
  }
  commitScore = clamp100(commitScore)

  const commitParts: string[] = []
  if (outstandingDebt > 0) commitParts.push(`debt ${formatCurrency(outstandingDebt)}`)
  else commitParts.push('debt-free')
  if (monthlyRecurringExp > 0) commitParts.push(`${Math.round(recurringRatio * 100)}% fixed`)
  if (investments.length > 0) commitParts.push(`${investments.length} inv`)
  const commitDetail = commitParts.join(' · ')

  // Assemble weighted metrics so weights always sum to 100
  const metrics: HealthMetric[] = expensesOnly
    ? [
        { id: 'budget', label: 'Budget adherence', score: budgetScore, weight: 35, detail: budgetDetail, tone: toneForScore(budgetScore) },
        { id: 'pace', label: 'Spending pace', score: paceScore, weight: 30, detail: paceDetail, tone: toneForScore(paceScore) },
        { id: 'nospend', label: 'No-spend discipline', score: noSpendScore, weight: 20, detail: noSpendDetail, tone: toneForScore(noSpendScore) },
        { id: 'commitments', label: 'Debt & commitments', score: commitScore, weight: 15, detail: commitDetail, tone: toneForScore(commitScore) },
      ]
    : [
        { id: 'budget', label: 'Budget adherence', score: budgetScore, weight: 25, detail: budgetDetail, tone: toneForScore(budgetScore) },
        { id: 'savings', label: 'Savings rate', score: savingsScore, weight: 25, detail: savingsDetail, tone: toneForScore(savingsScore) },
        { id: 'pace', label: 'Spending pace', score: paceScore, weight: 20, detail: paceDetail, tone: toneForScore(paceScore) },
        { id: 'nospend', label: 'No-spend discipline', score: noSpendScore, weight: 15, detail: noSpendDetail, tone: toneForScore(noSpendScore) },
        { id: 'commitments', label: 'Debt & commitments', score: commitScore, weight: 15, detail: commitDetail, tone: toneForScore(commitScore) },
      ]

  const score = clamp100(
    metrics.reduce((sum, m) => sum + (m.score * m.weight) / 100, 0),
  )
  const grade = gradeForScore(score)
  const tone = toneForScore(score)

  const summaryForAI = [
    `Financial Health Score: ${score}/100 (${grade})`,
    ...metrics.map((m) => `  - ${m.label}: ${m.score}/100 (weight ${m.weight}%) — ${m.detail}`),
  ].join('\n')

  return {
    score,
    grade,
    tone,
    hasEnoughData,
    metrics,
    summaryForAI,
  }
}
