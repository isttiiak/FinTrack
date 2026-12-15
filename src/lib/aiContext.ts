import { formatCurrency, round2 } from './utils'
import { investmentPosition } from './investmentAnalytics'
import { computeEventSummary } from './events'
import type { Transaction } from '@/types/expense.types'
import type { PersonWithLedgers } from '@/types/ledger.types'
import type { Investment } from '@/types/investment.types'
import type { FinEvent } from '@/types/event.types'
import type { RecurringRule } from '@/types/recurring.types'

interface Budget { category_id: string; monthly_limit: number; carryover?: number; category?: { name: string } | null }

// ── Category breakdown ────────────────────────────────────────────────────────
export function catBreakdown(txns: Transaction[]): Record<string, number> {
  const map: Record<string, number> = {}
  for (const t of txns.filter((t) => t.type === 'Expense')) {
    const k = t.category?.name ?? 'Uncategorized'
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
  thisTxns: Transaction[],
  allTxns: Transaction[],
  budgets: Budget[],
  selectedMonth: string,
): string {
  const catMap = catBreakdown(thisTxns)
  const topCats = Object.entries(catMap)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 10)
    .map(([n, v]) => `  ${n}: ${formatCurrency(v)}`)
    .join('\n')

  const totalExpense = Object.values(catMap).reduce((s, v) => s + v, 0)
  const totalIncome  = thisTxns.filter((t) => t.type === 'Income').reduce((s, t) => s + t.amount, 0)

  // Last 3 month trend
  const monthly = monthlyAgg(allTxns)
  const sortedMonths = Object.keys(monthly).sort().slice(-4)
  const trend = sortedMonths
    .map((m) => `  ${m}: spent ${formatCurrency(monthly[m].expense)}, income ${formatCurrency(monthly[m].income)}`)
    .join('\n')

  // Budget performance
  const budgetLines = budgets
    .filter((b) => b.category)
    .map((b) => {
      const spent = catMap[b.category!.name ?? ''] ?? 0
      const pct = b.monthly_limit > 0 ? Math.round((spent / b.monthly_limit) * 100) : 0
      const rolloverNote = b.carryover && b.carryover > 0
        ? ` (incl. ${formatCurrency(b.carryover)} rollover)`
        : ''
      return `  ${b.category!.name}: budget ${formatCurrency(b.monthly_limit)}${rolloverNote}, spent ${formatCurrency(spent)} (${pct}%)`
    })
    .join('\n')

  // Event spending breakdown (only when event-tagged expenses exist in thisTxns)
  const eventMap: Record<string, number> = {}
  for (const t of thisTxns) {
    if (t.type === 'Expense' && t.event_id) {
      const name = t.event?.name ?? 'Event'
      eventMap[name] = (eventMap[name] ?? 0) + t.amount
    }
  }
  const eventLines = Object.entries(eventMap)
    .sort(([, a], [, b]) => b - a)
    .map(([name, total]) => `  ${name}: ${formatCurrency(total)}`)
    .join('\n')

  return `Month: ${selectedMonth}
Total spent: ${formatCurrency(totalExpense)}
Total income: ${formatCurrency(totalIncome)}
Net: ${formatCurrency(totalIncome - totalExpense)}

Top spending categories:
${topCats || '  No data'}

Monthly trend (last 4 months):
${trend || '  No data'}

Budget performance:
${budgetLines || '  No budgets set'}${eventLines ? `\n\nEvent spending:\n${eventLines}` : ''}`
}

// ── Debt context for Feature 15 ──────────────────────────────────────────────
export function buildDebtContext(persons: PersonWithLedgers[]): string {
  const lines: string[] = []
  for (const p of persons) {
    if (p.total_outstanding_lent > 0) {
      lines.push(`  ${p.name} (Lent): total ${formatCurrency(p.total_lent)}, remaining ${formatCurrency(p.total_outstanding_lent)}`)
    }
    if (p.total_outstanding_debt > 0) {
      lines.push(`  ${p.name} (Debt): total ${formatCurrency(p.total_debt)}, remaining ${formatCurrency(p.total_outstanding_debt)}`)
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

  const activeLine = activeCount === investments.length
    ? `  Active investments: ${activeCount}`
    : `  Active investments: ${activeCount} of ${investments.length}`
  const totalsLine = `  Total invested: ${formatCurrency(totalInvested)}, Current value: ${formatCurrency(totalValue)}, Realized returns: ${formatCurrency(totalReturned)}`
  const plSign = totalProfit >= 0 ? '+' : ''
  const roiPart = overallRoi !== null ? ` (${overallRoi >= 0 ? '+' : ''}${overallRoi.toFixed(1)}% ROI)` : ''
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

export function buildEventsContext(events: FinEvent[], allTxns: Transaction[]): string {
  const active = events.filter((e) => e.status === 'active')
  if (active.length === 0) return ''

  return active
    .map((ev) => {
      const s = computeEventSummary(ev, allTxns)
      const budgetPart = ev.budget != null && ev.budget > 0
        ? `of ${formatCurrency(ev.budget)} budget (${Math.round(s.budgetUsedPct ?? 0)}%)`
        : '(no budget set)'
      const contribPart = s.totalIncome > 0
        ? `, net ${formatCurrency(s.netSpent)} after ${formatCurrency(s.totalIncome)} contributions`
        : ''
      return `  ${ev.name}: spent ${formatCurrency(s.totalSpent)} ${budgetPart}${contribPart}`
    })
    .join('\n')
}

function monthlyEquivalent(amount: number, cadence: RecurringRule['cadence']): number {
  if (cadence === 'Weekly') return amount * (52 / 12)
  if (cadence === 'Yearly') return amount / 12
  return amount
}

export function buildRecurringContext(rules: RecurringRule[]): string {
  const active = rules.filter((r) => r.is_active)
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
  if (estMonthlyIncome > 0) {
    lines.push(`  Estimated monthly recurring income: ${formatCurrency(estMonthlyIncome)}`)
  }

  const sorted = [...active].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'Expense' ? -1 : 1
    return monthlyEquivalent(b.amount, b.cadence) - monthlyEquivalent(a.amount, a.cadence)
  })

  for (const r of sorted) {
    const catName = r.category?.name
    const desc = r.description?.trim()
    const label = desc && catName && desc.toLowerCase() !== catName.toLowerCase()
      ? `${desc} (${catName})`
      : desc || catName || 'Recurring'
    lines.push(`  - ${r.type}: ${label} — ${formatCurrency(r.amount)}/${r.cadence.toLowerCase()}`)
  }

  return lines.join('\n')
}
