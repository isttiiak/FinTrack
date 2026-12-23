import { formatMoney } from '@/lib/household'
import type { HouseholdAnalyticsReport } from '@/lib/householdAnalytics'

export function getHouseholdShareUrl(householdId: string, origin?: string): string {
  const base =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : 'https://pencekeep.bustandeen.com')
  return `${base.replace(/\/+$/, '')}/household/${householdId}`
}

export function buildWhatsAppUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`
}

export interface PaymentNudgeParams {
  householdName: string
  currency: string
  fromName: string
  toName: string
  amount: number
  note?: string | null
  payoutInfo?: string | null
  householdUrl: string
}

export function buildPaymentNudgeText(params: PaymentNudgeParams): string {
  const formatted = formatMoney(params.amount, params.currency)
  const lines: string[] = [
    `Hi ${params.fromName}, quick reminder for ${params.householdName} 👋`,
    `${params.toName} requested ${formatted}.`,
  ]
  if (params.note?.trim()) {
    lines.push(`Note: ${params.note.trim()}`)
  }
  if (params.payoutInfo?.trim()) {
    lines.push(`Pay to: ${params.payoutInfo.trim()}`)
  }
  lines.push(`Record it here once sent: ${params.householdUrl}`)
  return lines.join('\n')
}

export function buildHouseholdSummaryText(
  report: HouseholdAnalyticsReport,
  householdUrl: string,
): string {
  const fmt = (n: number) => formatMoney(n, report.household.currency)
  const statusTag = report.household.status === 'disabled' ? ' [Closed]' : ''
  const lines: string[] = [
    `${report.household.name}${statusTag} (${report.period.label})`,
    `Total spend: ${fmt(report.kpis.totalSpend)} (${report.kpis.expenseCount} expense${report.kpis.expenseCount === 1 ? '' : 's'})`,
    `Verified settled: ${fmt(report.kpis.verifiedSettledVolume)}`,
  ]

  if (report.kpis.monthlyBudget !== null && report.kpis.budgetUtilizationPct !== null) {
    lines.push(`Budget: ${report.kpis.budgetUtilizationPct}% of ${fmt(report.kpis.monthlyBudget)}`)
  }

  if (report.settlementInstructions.length === 0) {
    lines.push('', 'Balances: Everyone is settled up 🎉')
  } else {
    lines.push('', 'To settle up:')
    for (const t of report.settlementInstructions) {
      lines.push(`• ${t.fromName} → ${t.toName}: ${fmt(t.amount)}`)
    }
  }

  lines.push('', `View details: ${householdUrl}`)
  return lines.join('\n')
}
