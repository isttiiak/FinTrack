import { CHART_COLORS } from '@/lib/chartTheme'
import { computeBalances, findUnkeptExtras, suggestSettlements } from '@/lib/household'
import { formatDate, parseDate, toISODateString } from '@/lib/utils'
import type {
  HouseholdDetail,
  HouseholdRole,
  HouseholdSettlement,
  HouseholdStatus,
  MemberStatus,
  SharedExpense,
} from '@/types/household.types'

export type HouseholdPeriodPreset =
  | 'this_month'
  | 'last_month'
  | 'last_3_months'
  | 'all_time'
  | 'custom'

export interface HouseholdDateRange {
  from: string | null
  to: string | null
}

export interface ResolvedHouseholdPeriod extends HouseholdDateRange {
  label: string
}

export interface HouseholdAnalyticsKPIs {
  totalSpend: number
  expenseCount: number
  avgMonthlySpend: number
  activeMonths: number
  verifiedSettledVolume: number
  verifiedSettlementCount: number
  outstandingDebt: number
  monthlyBudget: number | null
  budgetUtilizationPct: number | null
}

export interface MonthlySpendPoint {
  month: string
  label: string
  totalSpend: number
  verifiedSettled: number
  expenseCount: number
}

export interface BreakdownSlice {
  name: string
  amount: number
  count: number
  pct: number
  color: string
}

export interface MemberContributionRow {
  memberId: string
  name: string
  role: HouseholdRole
  status: MemberStatus
  colorHex: string
  paid: number
  fairShare: number
  netInPeriod: number
  verifiedBalanceAllTime: number
}

export interface SettlementInstruction {
  fromId: string
  fromName: string
  fromColor: string
  toId: string
  toName: string
  toColor: string
  amount: number
}

/**
 * Fully JSON-serializable household analytics snapshot designed for both UI
 * charts/reports and future AI assistant context consumption.
 */
export interface HouseholdAnalyticsReport {
  household: {
    id: string
    name: string
    currency: string
    colorHex: string
    status: HouseholdStatus
    description: string | null
    monthlyBudget: number | null
  }
  period: ResolvedHouseholdPeriod
  kpis: HouseholdAnalyticsKPIs
  monthlyTrend: MonthlySpendPoint[]
  categories: BreakdownSlice[]
  paymentMethods: BreakdownSlice[]
  members: MemberContributionRow[]
  settlementInstructions: SettlementInstruction[]
  filteredExpenses: SharedExpense[]
  filteredSettlements: HouseholdSettlement[]
}

const toCents = (n: number) => Math.round(n * 100)
const fromCents = (c: number) => c / 100
const round1 = (n: number) => Math.round(n * 10) / 10

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', {
    month: 'short',
    year: '2-digit',
  })
}

function formatFullMonthLabel(date: Date): string {
  return date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
}

export function resolveHouseholdPeriod(
  preset: HouseholdPeriodPreset,
  customRange?: HouseholdDateRange,
  now: Date = new Date(),
): ResolvedHouseholdPeriod {
  if (preset === 'this_month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1)
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0)
    return {
      from: toISODateString(start),
      to: toISODateString(end),
      label: formatFullMonthLabel(start),
    }
  }

  if (preset === 'last_month') {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1)
    const end = new Date(now.getFullYear(), now.getMonth(), 0)
    return {
      from: toISODateString(start),
      to: toISODateString(end),
      label: formatFullMonthLabel(start),
    }
  }

  if (preset === 'last_3_months') {
    const start = new Date(now.getFullYear(), now.getMonth() - 2, 1)
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0)
    const startLabel = start.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
    const endLabel = end.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
    return {
      from: toISODateString(start),
      to: toISODateString(end),
      label: `${startLabel} – ${endLabel}`,
    }
  }

  if (preset === 'custom') {
    const from = customRange?.from?.trim() || null
    const to = customRange?.to?.trim() || null
    let label = 'All Time'
    if (from && to) label = `${formatDate(parseDate(from))} – ${formatDate(parseDate(to))}`
    else if (from) label = `From ${formatDate(parseDate(from))}`
    else if (to) label = `Until ${formatDate(parseDate(to))}`
    return { from, to, label }
  }

  return { from: null, to: null, label: 'All Time' }
}

function inDateRange(dateStr: string, range: HouseholdDateRange): boolean {
  if (range.from && dateStr < range.from) return false
  if (range.to && dateStr > range.to) return false
  return true
}

function buildBreakdown(
  buckets: Map<string, { cents: number; count: number }>,
  totalCents: number,
): BreakdownSlice[] {
  return [...buckets.entries()]
    .map(([name, val]) => ({
      name,
      cents: val.cents,
      count: val.count,
    }))
    .sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name))
    .map((item, idx) => ({
      name: item.name,
      amount: fromCents(item.cents),
      count: item.count,
      pct: totalCents > 0 ? round1((item.cents / totalCents) * 100) : 0,
      color: CHART_COLORS[idx % CHART_COLORS.length],
    }))
}

export function buildHouseholdAnalytics(
  detail: HouseholdDetail,
  dateRange?: Partial<ResolvedHouseholdPeriod>,
): HouseholdAnalyticsReport {
  const period: ResolvedHouseholdPeriod = {
    from: dateRange?.from ?? null,
    to: dateRange?.to ?? null,
    label: dateRange?.label ?? (dateRange?.from || dateRange?.to
      ? resolveHouseholdPeriod('custom', { from: dateRange.from ?? null, to: dateRange.to ?? null }).label
      : 'All Time'),
  }

  const filteredExpenses = detail.expenses
    .filter((e) => inDateRange(e.expense_date, period))
    .sort((a, b) => b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at))

  const filteredSettlements = detail.settlements
    .filter((s) => inDateRange(s.settled_on, period))
    .sort((a, b) => b.settled_on.localeCompare(a.settled_on) || b.created_at.localeCompare(a.created_at))

  // All-time verified balances determine true debt & settlement instructions
  const allTimeBalances = computeBalances(
    detail.members.map((m) => m.id),
    detail.expenses,
    detail.settlements,
  )
  const suggestions = suggestSettlements(allTimeBalances, findUnkeptExtras(detail.expenses, detail.settlements))

  let outstandingDebtCents = 0
  for (const bal of allTimeBalances.values()) {
    const c = toCents(bal)
    if (c > 0) outstandingDebtCents += c
  }

  let totalSpendCents = 0
  let verifiedSettledCents = 0
  let verifiedSettlementCount = 0

  const monthMap = new Map<string, { spendCents: number; settledCents: number; expenseCount: number }>()
  const expenseMonths = new Set<string>()
  const categoryBuckets = new Map<string, { cents: number; count: number }>()
  const methodBuckets = new Map<string, { cents: number; count: number }>()
  const paidCentsByMember = new Map<string, number>()
  const shareCentsByMember = new Map<string, number>()

  for (const exp of filteredExpenses) {
    const amtCents = toCents(exp.amount)
    totalSpendCents += amtCents

    const ym = exp.expense_date.slice(0, 7)
    expenseMonths.add(ym)
    const mEntry = monthMap.get(ym) ?? { spendCents: 0, settledCents: 0, expenseCount: 0 }
    mEntry.spendCents += amtCents
    mEntry.expenseCount += 1
    monthMap.set(ym, mEntry)

    const catName = exp.category?.trim() || 'Uncategorized'
    const cEntry = categoryBuckets.get(catName) ?? { cents: 0, count: 0 }
    cEntry.cents += amtCents
    cEntry.count += 1
    categoryBuckets.set(catName, cEntry)

    const methodName = exp.payment_method?.trim() || 'Unspecified'
    const pmEntry = methodBuckets.get(methodName) ?? { cents: 0, count: 0 }
    pmEntry.cents += amtCents
    pmEntry.count += 1
    methodBuckets.set(methodName, pmEntry)

    paidCentsByMember.set(exp.paid_by, (paidCentsByMember.get(exp.paid_by) ?? 0) + amtCents)
    for (const sp of exp.splits) {
      shareCentsByMember.set(sp.member_id, (shareCentsByMember.get(sp.member_id) ?? 0) + toCents(sp.share))
    }
  }

  for (const st of filteredSettlements) {
    if (st.status !== 'verified') continue
    const amtCents = toCents(st.amount)
    verifiedSettledCents += amtCents
    verifiedSettlementCount += 1

    const ym = st.settled_on.slice(0, 7)
    const mEntry = monthMap.get(ym) ?? { spendCents: 0, settledCents: 0, expenseCount: 0 }
    mEntry.settledCents += amtCents
    monthMap.set(ym, mEntry)
  }

  const activeMonths = expenseMonths.size
  const avgMonthlySpendCents = activeMonths > 0 ? Math.round(totalSpendCents / activeMonths) : 0
  const monthlyBudget = detail.household.monthly_budget
  const budgetUtilizationPct =
    monthlyBudget && monthlyBudget > 0 && activeMonths > 0
      ? round1((fromCents(avgMonthlySpendCents) / monthlyBudget) * 100)
      : monthlyBudget && monthlyBudget > 0
        ? 0
        : null

  const monthlyTrend: MonthlySpendPoint[] = [...monthMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({
      month,
      label: formatMonthLabel(month),
      totalSpend: fromCents(v.spendCents),
      verifiedSettled: fromCents(v.settledCents),
      expenseCount: v.expenseCount,
    }))

  const memberById = new Map(detail.members.map((m) => [m.id, m]))
  const members: MemberContributionRow[] = detail.members
    .filter((m) => {
      if (m.status === 'active') return true
      const paid = paidCentsByMember.get(m.id) ?? 0
      const share = shareCentsByMember.get(m.id) ?? 0
      const bal = toCents(allTimeBalances.get(m.id) ?? 0)
      return paid !== 0 || share !== 0 || bal !== 0
    })
    .map((m) => {
      const paidCents = paidCentsByMember.get(m.id) ?? 0
      const shareCents = shareCentsByMember.get(m.id) ?? 0
      return {
        memberId: m.id,
        name: m.name,
        role: m.role,
        status: m.status,
        colorHex: m.color_hex,
        paid: fromCents(paidCents),
        fairShare: fromCents(shareCents),
        netInPeriod: fromCents(paidCents - shareCents),
        verifiedBalanceAllTime: fromCents(toCents(allTimeBalances.get(m.id) ?? 0)),
      }
    })

  const settlementInstructions: SettlementInstruction[] = suggestions.map((t) => {
    const fromM = memberById.get(t.from)
    const toM = memberById.get(t.to)
    return {
      fromId: t.from,
      fromName: fromM?.name ?? 'Unknown',
      fromColor: fromM?.color_hex ?? '#64748B',
      toId: t.to,
      toName: toM?.name ?? 'Unknown',
      toColor: toM?.color_hex ?? '#64748B',
      amount: t.amount,
    }
  })

  return {
    household: {
      id: detail.household.id,
      name: detail.household.name,
      currency: detail.household.currency,
      colorHex: detail.household.color_hex,
      status: detail.household.status,
      description: detail.household.description,
      monthlyBudget: detail.household.monthly_budget,
    },
    period,
    kpis: {
      totalSpend: fromCents(totalSpendCents),
      expenseCount: filteredExpenses.length,
      avgMonthlySpend: fromCents(avgMonthlySpendCents),
      activeMonths,
      verifiedSettledVolume: fromCents(verifiedSettledCents),
      verifiedSettlementCount,
      outstandingDebt: fromCents(outstandingDebtCents),
      monthlyBudget,
      budgetUtilizationPct,
    },
    monthlyTrend,
    categories: buildBreakdown(categoryBuckets, totalSpendCents),
    paymentMethods: buildBreakdown(methodBuckets, totalSpendCents),
    members,
    settlementInstructions,
    filteredExpenses,
    filteredSettlements,
  }
}
