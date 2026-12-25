import { formatCurrency, parseDate, round2 } from './utils'
import {
  allocationByCategory,
  investmentPosition,
  maturitySchedule,
  returnSummary,
} from './investmentAnalytics'
import { computeEventBurnMetrics, computeEventSummary, formatBudgetPct, formatEventDateRange } from './events'
import { detectRecurringCandidates } from './recurring'
import { formatMoney } from './household'
import { maskEntityName } from './aiPrivacy'
import { isUnloggedShare, spendingSources, type AITransaction } from './aiHouseholdShare'
import type { Transaction } from '@/types/expense.types'
import type { PersonWithLedgers } from '@/types/ledger.types'
import type { Investment } from '@/types/investment.types'
import type { FinEvent } from '@/types/event.types'
import type { RecurringRule } from '@/types/recurring.types'
import type { HouseholdAnalyticsReport } from './householdAnalytics'

interface Budget {
  category_id: string
  monthly_limit: number
  carryover?: number
  category?: { name: string } | null
}

// ── Category breakdown ────────────────────────────────────────────────────────
export function catBreakdown(txns: Transaction[]): Record<string, number> {
  const map: Record<string, number> = {}
  for (const t of txns.filter((t) => t.type === 'Expense')) {
    const k = t.category?.name ?? (t.event ? `${t.event.name} (Event)` : 'Uncategorized')
    map[k] = (map[k] ?? 0) + t.amount
  }
  return map
}

// ── Monthly aggregates from a flat list ──────────────────────────────────────
export function monthlyAgg(txns: Transaction[]): Record<string, { expense: number; income: number }> {
  const map: Record<string, { expense: number; income: number }> = {}
  for (const t of txns) {
    const m = t.txn_date.slice(0, 7)
    if (!map[m]) map[m] = { expense: 0, income: 0 }
    if (t.type === 'Expense') map[m].expense += t.amount
    else map[m].income += t.amount
  }
  return map
}

// ── Primary context block used by most features ───────────────────────────────
export function buildMonthlyContext(
  thisTxns: AITransaction[],
  allTxns: AITransaction[],
  budgets: Budget[],
  selectedMonth: string,
  opts?: { expensesOnly?: boolean },
): string {
  const expensesOnly = opts?.expensesOnly === true
  const catMap = catBreakdown(thisTxns)
  const topCats = Object.entries(catMap)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 10)
    .map(([n, v]) => `  ${n}: ${formatCurrency(v)}`)
    .join('\n')

  const totalExpense = Object.values(catMap).reduce((s, v) => s + v, 0)
  const totalIncome = thisTxns.filter((t) => t.type === 'Income').reduce((s, t) => s + t.amount, 0)

  // Last 4 month trend
  const monthly = monthlyAgg(allTxns)
  const sortedMonths = Object.keys(monthly).sort().slice(-4)
  const trend = sortedMonths
    .map((m) =>
      expensesOnly
        ? `  ${m}: spent ${formatCurrency(monthly[m].expense)}`
        : `  ${m}: spent ${formatCurrency(monthly[m].expense)}, income ${formatCurrency(monthly[m].income)}`,
    )
    .join('\n')

  // Budget performance
  const budgetLines = budgets
    .filter((b) => b.category)
    .map((b) => {
      const spent = catMap[b.category!.name ?? ''] ?? 0
      const pct = b.monthly_limit > 0 ? Math.round((spent / b.monthly_limit) * 100) : 0
      const rolloverNote =
        b.carryover && b.carryover > 0 ? ` (incl. ${formatCurrency(b.carryover)} rollover)` : ''
      return `  ${b.category!.name}: budget ${formatCurrency(b.monthly_limit)}${rolloverNote}, spent ${formatCurrency(spent)} (${pct}%)`
    })
    .join('\n')

  // Event and household spending are part of the totals above; these lines say
  // which part, so the model neither misses them nor adds them twice
  const sources = spendingSources(thisTxns)
  const sourceLines = (items: Array<{ name: string; amount: number }>) =>
    items.map(({ name, amount }) => `  ${name}: ${formatCurrency(amount)}`).join('\n')
  const eventLines = sourceLines(sources.events)
  const householdLines = sourceLines(sources.households)

  const headerLines = [
    `Month: ${selectedMonth}`,
    ...(expensesOnly ? ['Tracking mode: Expenses only (income is not tracked)'] : []),
    `Total spent: ${formatCurrency(totalExpense)}`,
    ...(expensesOnly
      ? []
      : [
          `Total income: ${formatCurrency(totalIncome)}`,
          `Net: ${formatCurrency(totalIncome - totalExpense)}`,
        ]),
  ]

  return `${headerLines.join('\n')}

Top spending categories:
${topCats || '  No data'}

Monthly trend (last 4 months):
${trend || '  No data'}

Budget performance:
${budgetLines || '  No budgets set'}${eventLines ? `\n\nEvent spending (included in total):\n${eventLines}` : ''}${householdLines ? `\n\nHousehold spending, the user's own share only (included in total):\n${householdLines}` : ''}`
}

// ── Anomaly summary (strictly prior 3-month baseline) ────────────────────────
export interface AnomalySummary {
  hasExpenses: boolean
  hasBaseline: boolean
  baselineMonths: string[]
  lines: string
}

export function buildAnomalySummary(
  thisTxns: Transaction[],
  allTxns: Transaction[],
  selectedMonth: string,
): AnomalySummary {
  const currentCats = catBreakdown(thisTxns)
  const hasExpenses = Object.keys(currentCats).length > 0

  const monthly = monthlyAgg(allTxns)
  const prevMonths = Object.keys(monthly)
    .filter((m) => m < selectedMonth)
    .sort()
    .slice(-3)
  const hasBaseline = prevMonths.length > 0

  const avgMap: Record<string, number> = {}
  if (hasBaseline) {
    for (const m of prevMonths) {
      const cats = catBreakdown(allTxns.filter((t) => t.txn_date.startsWith(m)))
      for (const [k, v] of Object.entries(cats)) {
        avgMap[k] = (avgMap[k] ?? 0) + v / prevMonths.length
      }
    }
  }

  const lines = Object.entries(currentCats)
    .sort(([, a], [, b]) => b - a)
    .map(([cat, val]) => {
      if (!hasBaseline) {
        return `  ${cat}: ${formatCurrency(val)}`
      }
      const avg = avgMap[cat] ?? 0
      if (avg === 0) {
        return `  ${cat}: ${formatCurrency(val)} (NEW: no spending in this category in the prior ${prevMonths.length} month${prevMonths.length === 1 ? '' : 's'})`
      }
      const pct = Math.round(((val - avg) / avg) * 100)
      return `  ${cat}: ${formatCurrency(val)} (avg: ${formatCurrency(Math.round(avg))}, ${pct >= 0 ? '+' : ''}${pct}%)`
    })
    .join('\n')

  return { hasExpenses, hasBaseline, baselineMonths: prevMonths, lines }
}

// ── Budget recommendations summary (consistent month denominator) ────────────
export interface BudgetRecommendationsSummary {
  hasData: boolean
  monthsUsed: string[]
  lines: string
}

export function buildBudgetRecommendationsSummary(
  allTxns: Transaction[],
  selectedMonth: string,
): BudgetRecommendationsSummary {
  const monthly = monthlyAgg(allTxns)
  const allMonthKeys = Object.keys(monthly).sort()
  const priorMonths = allMonthKeys.filter((m) => m < selectedMonth).slice(-3)
  const monthsUsed = priorMonths.length > 0
    ? priorMonths
    : allMonthKeys.includes(selectedMonth)
      ? [selectedMonth]
      : allMonthKeys.slice(-1)

  if (monthsUsed.length === 0) {
    return { hasData: false, monthsUsed: [], lines: '' }
  }

  const catTotals: Record<string, number> = {}
  for (const m of monthsUsed) {
    const cats = catBreakdown(allTxns.filter((t) => t.txn_date.startsWith(m)))
    for (const [k, v] of Object.entries(cats)) {
      catTotals[k] = (catTotals[k] ?? 0) + v
    }
  }

  const entries = Object.entries(catTotals)
    .map(([cat, total]) => [cat, total / monthsUsed.length] as const)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 8)

  if (entries.length === 0) {
    return { hasData: false, monthsUsed, lines: '' }
  }

  const lines = entries
    .map(([cat, avg]) => `  ${cat}: avg ${formatCurrency(Math.round(avg))}/month`)
    .join('\n')

  return { hasData: true, monthsUsed, lines }
}

// ── Goal baseline (null-safe when history is empty) ──────────────────────────
export interface GoalBaseline {
  baselineMonths: string[]
  avgIncome: number
  avgExpense: number
  monthLabel: string
}

export function buildGoalBaseline(
  allTxns: Transaction[],
  selectedMonth: string,
): GoalBaseline | null {
  const monthly = monthlyAgg(allTxns)
  const monthKeys = Object.keys(monthly).sort()
  if (monthKeys.length === 0) return null

  const priorMonths = monthKeys.filter((m) => m < selectedMonth).slice(-3)
  const baselineMonths = priorMonths.length > 0 ? priorMonths : monthKeys.slice(-1)
  if (baselineMonths.length === 0) return null

  const avgIncome =
    baselineMonths.reduce((s, m) => s + monthly[m].income, 0) / baselineMonths.length
  const avgExpense =
    baselineMonths.reduce((s, m) => s + monthly[m].expense, 0) / baselineMonths.length
  const monthLabel = `${baselineMonths.length}-month avg: ${baselineMonths.join(', ')}`

  return { baselineMonths, avgIncome, avgExpense, monthLabel }
}

// ── Debt context for Feature 15 ──────────────────────────────────────────────
export function buildDebtContext(persons: PersonWithLedgers[], maskContacts = false): string {
  const lines: string[] = []
  const open = persons.filter((p) => p.total_outstanding_lent > 0 || p.total_outstanding_debt > 0)
  for (const [i, p] of open.entries()) {
    const name = maskEntityName(p.name, i, 'Person', maskContacts)
    if (p.total_outstanding_lent > 0) {
      lines.push(
        `  ${name} (Lent): total ${formatCurrency(p.total_lent)}, remaining ${formatCurrency(p.total_outstanding_lent)}`,
      )
    }
    if (p.total_outstanding_debt > 0) {
      lines.push(
        `  ${name} (Debt): total ${formatCurrency(p.total_debt)}, remaining ${formatCurrency(p.total_outstanding_debt)}`,
      )
    }
  }
  return lines.length ? lines.join('\n') : '  No outstanding debts or lent amounts.'
}

// ── Portfolio & commitments context builders ─────────────────────────────────
export function buildInvestmentsContext(investments: Investment[]): string {
  if (investments.length === 0) return ''

  const positions = investments.map((inv) => ({ inv, pos: investmentPosition(inv) }))
  const activeCount = positions.filter(({ pos }) => pos.currentValue > 0).length
  const totalInvested = round2(positions.reduce((s, { pos }) => s + pos.invested, 0))
  const totalValue = round2(positions.reduce((s, { pos }) => s + pos.currentValue, 0))
  const totalReturned = round2(positions.reduce((s, { pos }) => s + pos.returned, 0))
  const totalProfit = round2(positions.reduce((s, { pos }) => s + pos.profit, 0))
  const overallRoi = totalInvested > 0 ? (totalProfit / totalInvested) * 100 : null

  const activeLine =
    activeCount === investments.length
      ? `  Active investments: ${activeCount}`
      : `  Active investments: ${activeCount} of ${investments.length}`
  const totalsLine = `  Total invested: ${formatCurrency(totalInvested)}, Current value: ${formatCurrency(totalValue)}, Realized returns: ${formatCurrency(totalReturned)}`
  const plSign = totalProfit >= 0 ? '+' : ''
  const roiPart =
    overallRoi !== null ? ` (${overallRoi >= 0 ? '+' : ''}${overallRoi.toFixed(1)}% ROI)` : ''
  const plLine = `  Overall P&L: ${plSign}${formatCurrency(totalProfit)}${roiPart}`

  const topHoldings = [...positions]
    .sort((a, b) => b.pos.currentValue - a.pos.currentValue || b.pos.invested - a.pos.invested)
    .slice(0, 6)
    .map(({ inv, pos }) => {
      const cat = inv.category ? ` (${inv.category})` : ''
      const sign = pos.profit >= 0 ? '+' : ''
      return `  - ${inv.name}${cat}: invested ${formatCurrency(pos.invested)}, current ${formatCurrency(pos.currentValue)}, returned ${formatCurrency(pos.returned)}, P&L ${sign}${formatCurrency(pos.profit)}`
    })

  return [activeLine, totalsLine, plLine, ...topHoldings].join('\n')
}

export function buildInvestmentDeepContext(investments: Investment[], today: string): string {
  if (investments.length === 0) return ''

  const positions = investments.map((inv) => ({
    inv,
    pos: investmentPosition(inv),
    ret: returnSummary(inv, today),
  }))

  const activeCount = positions.filter(({ pos }) => pos.currentValue > 0).length
  const estimatedCount = positions.filter(
    ({ pos }) => pos.valueIsEstimate && pos.currentValue > 0,
  ).length
  const totalInvested = round2(positions.reduce((s, { pos }) => s + pos.invested, 0))
  const totalValue = round2(positions.reduce((s, { pos }) => s + pos.currentValue, 0))
  const totalReturned = round2(positions.reduce((s, { pos }) => s + pos.returned, 0))
  const totalProfit = round2(positions.reduce((s, { pos }) => s + pos.profit, 0))
  const overallRoi = totalInvested > 0 ? (totalProfit / totalInvested) * 100 : null

  const lines: string[] = [
    'Portfolio summary:',
    `  Holdings: ${investments.length} total (${activeCount} active)`,
    `  Total invested: ${formatCurrency(totalInvested)}`,
    `  Current value: ${formatCurrency(totalValue)}${estimatedCount > 0 ? ` (${estimatedCount} valued at cost, no market value entered)` : ''}`,
    `  Realized returns: ${formatCurrency(totalReturned)}`,
    `  Overall P&L: ${totalProfit >= 0 ? '+' : ''}${formatCurrency(totalProfit)}${overallRoi !== null ? ` (${overallRoi >= 0 ? '+' : ''}${overallRoi.toFixed(1)}% ROI)` : ''}`,
  ]

  const alloc = allocationByCategory(investments)
  const allocTotal = alloc.reduce((s, a) => s + a.value, 0)
  if (alloc.length > 0 && allocTotal > 0) {
    lines.push('', 'Allocation by category:')
    for (const a of alloc) {
      const share = Math.round((a.value / allocTotal) * 100)
      lines.push(`  - ${a.name}: ${formatCurrency(a.value)} (${share}%)`)
    }
  }

  lines.push('', 'Holdings performance:')
  const sortedHoldings = [...positions].sort(
    (a, b) => b.pos.currentValue - a.pos.currentValue || b.pos.invested - a.pos.invested,
  )
  for (const { inv, pos, ret } of sortedHoldings.slice(0, 12)) {
    const cat = inv.category ? ` (${inv.category})` : ''
    const totalPct = ret.total !== null ? `${ret.total >= 0 ? '+' : ''}${(ret.total * 100).toFixed(1)}%` : 'N/A'
    const annualPart =
      ret.annual !== null
        ? `, XIRR ${ret.annual >= 0 ? '+' : ''}${(ret.annual * 100).toFixed(1)}%/yr`
        : ret.note
          ? `, annualised N/A (${ret.note})`
          : ''
    const costNote = pos.valueIsEstimate ? ' [at cost]' : ''
    lines.push(
      `  - ${inv.name}${cat}: invested ${formatCurrency(pos.invested)}, value ${formatCurrency(pos.currentValue)}${costNote}, returned ${formatCurrency(pos.returned)}, P&L ${pos.profit >= 0 ? '+' : ''}${formatCurrency(pos.profit)} (${totalPct}${annualPart})`,
    )
  }

  const maturities = maturitySchedule(investments, today)
  if (maturities.length > 0) {
    lines.push('', 'Upcoming & recent maturities:')
    for (const m of maturities.slice(0, 8)) {
      const statusText =
        m.daysLeft < 0
          ? `matured ${-m.daysLeft}d ago`
          : m.daysLeft === 0
            ? 'matures today'
            : `in ${m.daysLeft}d`
      lines.push(`  - ${m.investment.name}: ${m.endDate} (${statusText})`)
    }
  }

  return lines.join('\n')
}

export function buildEventsContext(events: FinEvent[], allTxns: Transaction[]): string {
  const active = events.filter((e) => e.status === 'active')
  if (active.length === 0) return ''

  return active
    .map((ev) => {
      const s = computeEventSummary(ev, allTxns)
      const budgetPart =
        ev.budget != null && ev.budget > 0
          ? `of ${formatCurrency(ev.budget)} budget (${formatBudgetPct(s)})`
          : '(no budget set)'
      const contribPart =
        s.totalIncome > 0
          ? `, net ${formatCurrency(s.netSpent)} after ${formatCurrency(s.totalIncome)} contributions`
          : ''
      return `  ${ev.name}: spent ${formatCurrency(s.totalSpent)} ${budgetPart}${contribPart}`
    })
    .join('\n')
}

export function buildEventDeepContext(
  events: FinEvent[],
  txns: Transaction[],
  today: string,
  focusEventId?: string,
): string {
  const targets = focusEventId
    ? events.filter((e) => e.id === focusEventId)
    : (() => {
        const active = events.filter((e) => e.status === 'active')
        const recentCompleted = events
          .filter((e) => e.status !== 'active')
          .sort((a, b) => b.start_date.localeCompare(a.start_date))
          .slice(0, 3)
        return [...active, ...recentCompleted]
      })()

  if (targets.length === 0) return ''

  const blocks = targets.map((ev) => {
    const s = computeEventSummary(ev, txns)
    const burn = computeEventBurnMetrics(ev, txns, today)
    const lines: string[] = [
      `${ev.name} [${ev.status}] (${formatEventDateRange(ev.start_date, ev.end_date)})`,
      `  Gross spent: ${formatCurrency(s.totalSpent)} across ${s.expenseCount} expense${s.expenseCount === 1 ? '' : 's'} (avg ${formatCurrency(s.avgExpense)})`,
    ]
    if (s.totalIncome > 0) {
      lines.push(
        `  Contributions/income: ${formatCurrency(s.totalIncome)} (${s.incomeCount} entr${s.incomeCount === 1 ? 'y' : 'ies'}) → Net cost: ${formatCurrency(s.netSpent)}`,
      )
    }
    if (ev.budget != null && ev.budget > 0 && s.budgetUsedPct !== null && s.budgetRemaining !== null) {
      lines.push(
        `  Budget (gross): ${formatCurrency(ev.budget)} (${formatBudgetPct(s)} used, ${s.budgetRemaining >= 0 ? `${formatCurrency(s.budgetRemaining)} remaining` : `${formatCurrency(Math.abs(s.budgetRemaining))} over`})`,
      )
    } else {
      lines.push('  Budget: none set')
    }
    if (burn.phase === 'upcoming') lines.push('  Not started yet: everything spent so far was paid in advance')
    else if (burn.spentBefore > 0) lines.push(`  Paid before the event started (not in the daily pace): ${formatCurrency(burn.spentBefore)}`)
    if (burn.avgPerDay > 0) {
      const paceParts = [`${formatCurrency(burn.avgPerDay)}/day over ${burn.elapsedDays}d`]
      if (burn.remainingDays !== null) paceParts.push(`${burn.remainingDays}d left`)
      if (burn.projectedTotal !== null) paceParts.push(`projected total ${formatCurrency(burn.projectedTotal)}`)
      if (burn.safeDailyBudget !== null) paceParts.push(`safe daily pace ${formatCurrency(burn.safeDailyBudget)}/day`)
      lines.push(`  Burn rate: ${paceParts.join(', ')}`)
    }
    if (s.categoryBreakdown.length > 0) {
      const topCats = s.categoryBreakdown
        .slice(0, 6)
        .map((c) => `${c.name}: ${formatCurrency(c.amount)} (${c.pct}%)`)
        .join(', ')
      lines.push(`  Top categories: ${topCats}`)
    }
    return lines.join('\n')
  })

  return blocks.join('\n\n')
}

function monthlyEquivalent(amount: number, cadence: RecurringRule['cadence']): number {
  if (cadence === 'Weekly') return amount * (52 / 12)
  if (cadence === 'Yearly') return amount / 12
  return amount
}

export function buildRecurringContext(
  rules: RecurringRule[],
  opts?: { expensesOnly?: boolean },
): string {
  const expensesOnly = opts?.expensesOnly === true
  const active = rules.filter((r) => r.is_active && (!expensesOnly || r.type === 'Expense'))
  if (active.length === 0) return ''

  let estMonthlyExpense = 0
  let estMonthlyIncome = 0
  for (const r of active) {
    const eq = monthlyEquivalent(r.amount, r.cadence)
    if (r.type === 'Expense') estMonthlyExpense += eq
    else estMonthlyIncome += eq
  }
  estMonthlyExpense = round2(estMonthlyExpense)
  estMonthlyIncome = round2(estMonthlyIncome)

  const lines: string[] = []
  if (estMonthlyExpense > 0) {
    lines.push(`  Estimated monthly recurring expenses: ${formatCurrency(estMonthlyExpense)}`)
  }
  if (!expensesOnly && estMonthlyIncome > 0) {
    lines.push(`  Estimated monthly recurring income: ${formatCurrency(estMonthlyIncome)}`)
  }

  const sorted = [...active].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'Expense' ? -1 : 1
    return monthlyEquivalent(b.amount, b.cadence) - monthlyEquivalent(a.amount, a.cadence)
  })

  for (const r of sorted) {
    const catName = r.category?.name
    const desc = r.description?.trim()
    const label =
      desc && catName && desc.toLowerCase() !== catName.toLowerCase()
        ? `${desc} (${catName})`
        : desc || catName || 'Recurring'
    lines.push(`  - ${r.type}: ${label} - ${formatCurrency(r.amount)}/${r.cadence.toLowerCase()}`)
  }

  return lines.join('\n')
}

export function buildRecurringAuditContext(
  rules: RecurringRule[],
  allTxns: Transaction[],
  today: string,
  opts?: { expensesOnly?: boolean },
): string {
  const expensesOnly = opts?.expensesOnly === true
  const active = rules.filter((r) => r.is_active && (!expensesOnly || r.type === 'Expense'))
  const candidates = detectRecurringCandidates(
    // Household bills have their own schedule; suggesting a personal one would log them twice
    allTxns.filter((t) => !isUnloggedShare(t)),
    rules,
    parseDate(today),
  ).filter(
    (c) => !expensesOnly || c.type === 'Expense',
  )

  if (active.length === 0 && candidates.length === 0) return ''

  const monthlyFixedExpense = round2(
    active
      .filter((r) => r.type === 'Expense')
      .reduce((s, r) => s + monthlyEquivalent(r.amount, r.cadence), 0),
  )
  const monthlyFixedIncome = expensesOnly
    ? 0
    : round2(
        active
          .filter((r) => r.type === 'Income')
          .reduce((s, r) => s + monthlyEquivalent(r.amount, r.cadence), 0),
      )

  const monthly = monthlyAgg(allTxns)
  const monthKeys = Object.keys(monthly).sort().slice(-3)
  const avgMonthlySpend =
    monthKeys.length > 0
      ? monthKeys.reduce((s, m) => s + monthly[m].expense, 0) / monthKeys.length
      : 0

  const lines: string[] = ['Scheduled recurring rules:']
  if (active.length === 0) {
    lines.push('  None scheduled yet.')
  } else {
    lines.push(
      `  Monthly fixed expenses: ${formatCurrency(monthlyFixedExpense)} (${formatCurrency(round2(monthlyFixedExpense * 12))}/yr)`,
    )
    if (avgMonthlySpend > 0) {
      const share = Math.round((monthlyFixedExpense / avgMonthlySpend) * 100)
      lines.push(`  Share of recent avg monthly spend (${formatCurrency(Math.round(avgMonthlySpend))}): ${share}%`)
    }
    if (!expensesOnly && monthlyFixedIncome > 0) {
      lines.push(`  Monthly recurring income: ${formatCurrency(monthlyFixedIncome)}`)
    }
    const rulesList = buildRecurringContext(active, { expensesOnly })
    if (rulesList) lines.push(rulesList)
  }

  lines.push('', 'Unscheduled repeated patterns detected in history:')
  if (candidates.length === 0) {
    lines.push('  No unscheduled recurring patterns detected.')
  } else {
    for (const c of candidates.slice(0, 8)) {
      const label = c.description?.trim() || c.category_name || 'Repeated entry'
      const catPart =
        c.category_name && c.category_name.toLowerCase() !== label.toLowerCase()
          ? ` (${c.category_name})`
          : ''
      const monthlyEst = round2(monthlyEquivalent(c.amount, c.cadence))
      lines.push(
        `  - ${c.type}: ${label}${catPart} - ~${formatCurrency(c.amount)}/${c.cadence.toLowerCase()} (~${formatCurrency(monthlyEst)}/mo), seen ${c.occurrences}x`,
      )
    }
  }

  return lines.join('\n')
}

export function buildHouseholdAnalyticsContext(
  report: HouseholdAnalyticsReport,
  currency: string,
  maskNames = false,
): string {
  const fmt = (n: number) => formatMoney(n, currency)
  const lines: string[] = [
    `Household: ${maskEntityName(report.household.name, 0, 'Household', maskNames)} (${report.period.label}, currency: ${currency})`,
    `Total spend: ${fmt(report.kpis.totalSpend)} across ${report.kpis.expenseCount} shared expense${report.kpis.expenseCount === 1 ? '' : 's'}`,
    `Average monthly spend: ${fmt(report.kpis.avgMonthlySpend)} (${report.kpis.activeMonths} active month${report.kpis.activeMonths === 1 ? '' : 's'})`,
    `Verified settled: ${fmt(report.kpis.verifiedSettledVolume)} (${report.kpis.verifiedSettlementCount} payment${report.kpis.verifiedSettlementCount === 1 ? '' : 's'})`,
    `Outstanding debt (all-time verified): ${fmt(report.kpis.outstandingDebt)}`,
  ]

  if (report.kpis.monthlyBudget !== null && report.kpis.budgetUtilizationPct !== null) {
    lines.push(`Monthly budget: ${fmt(report.kpis.monthlyBudget)} (${report.kpis.budgetUtilizationPct}% used)`)
  }

  if (report.categories.length > 0) {
    lines.push('', 'Top categories:')
    for (const c of report.categories.slice(0, 8)) {
      lines.push(`  - ${c.name}: ${fmt(c.amount)} (${c.pct}%, ${c.count} item${c.count === 1 ? '' : 's'})`)
    }
  }

  if (report.members.length > 0) {
    lines.push('', 'Member fairness (paid vs fair share in period):')
    for (const [i, m] of report.members.entries()) {
      const net = m.netInPeriod > 0 ? `+${fmt(m.netInPeriod)}` : m.netInPeriod < 0 ? `-${fmt(-m.netInPeriod)}` : 'even'
      lines.push(`  - ${maskEntityName(m.name, i, 'Member', maskNames)}: paid ${fmt(m.paid)}, fair share ${fmt(m.fairShare)}, net ${net}`)
    }
  }

  if (report.monthlyTrend.length > 0) {
    lines.push('', 'Monthly trend:')
    for (const pt of report.monthlyTrend.slice(-6)) {
      lines.push(`  - ${pt.label}: spend ${fmt(pt.totalSpend)}, settled ${fmt(pt.verifiedSettled)}`)
    }
  }

  return lines.join('\n')
}

export function buildDynamicChatHints(input: {
  thisTxns: Transaction[]
  budgets: Budget[]
  investments: Investment[]
  events: FinEvent[]
  persons: PersonWithLedgers[]
  recurringRules: RecurringRule[]
  excludeEvents: boolean
  expensesOnly: boolean
}): string[] {
  const hints: string[] = []
  const catMap = catBreakdown(input.thisTxns)
  const add = (q: string) => {
    if (hints.length < 4 && !hints.includes(q)) hints.push(q)
  }

  // 1. Over-budget category if present
  const overBudget = input.budgets
    .filter((b) => b.category && b.monthly_limit > 0)
    .map((b) => ({
      name: b.category!.name,
      ratio: (catMap[b.category!.name] ?? 0) / b.monthly_limit,
    }))
    .filter((b) => b.ratio > 1)
    .sort((a, b) => b.ratio - a.ratio)[0]
  if (overBudget) {
    add(`Why am I over budget on ${overBudget.name}?`)
  }

  // 2. Top spending category this month
  const topCat = Object.entries(catMap).sort(([, a], [, b]) => b - a)[0]
  if (topCat) {
    add(`How can I trim my ${topCat[0]} spending?`)
  }

  // 3. Active event (unless events excluded)
  if (!input.excludeEvents) {
    const activeEvent = input.events.find((e) => e.status === 'active')
    if (activeEvent) {
      add(`How is my ${activeEvent.name} budget tracking?`)
    }
  }

  // 4. Investments
  if (input.investments.length > 0) {
    add('How is my investment portfolio performing?')
  }

  // 5. Outstanding debt/lent
  const hasDebt = input.persons.some((p) => p.total_outstanding_debt > 0 || p.total_outstanding_lent > 0)
  if (hasDebt) {
    add('Summarize what I owe and what others owe me')
  }

  // 6. Recurring rules
  if (input.recurringRules.some((r) => r.is_active && (!input.expensesOnly || r.type === 'Expense'))) {
    add('What are my biggest monthly recurring costs?')
  }

  // Fallbacks
  add('Compare this month vs last month')
  add('What was my biggest expense this month?')
  add('Which category am I overspending on?')
  add('How much did I spend on food this month?')

  return hints.slice(0, 4)
}
