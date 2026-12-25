import { sanitizeSpreadsheetCell, slugifyFilename } from '@/lib/export'
import { buildHouseholdAnalytics } from '@/lib/householdAnalytics'
import type { HouseholdDetail, HouseholdMember } from '@/types/household.types'

type CsvCell = string | number | boolean | null | undefined

function escapeCsvCell(value: CsvCell): string {
  if (value === null || value === undefined) return '""'
  const raw = String(value)
  const safe = sanitizeSpreadsheetCell(raw)
  return `"${safe.replace(/"/g, '""')}"`
}

function csvRow(cells: CsvCell[]): string {
  return cells.map(escapeCsvCell).join(',')
}

function resolveLoggerName(
  createdBy: string | null,
  paidByMember: HouseholdMember | undefined,
  members: HouseholdMember[],
): string {
  if (!createdBy) return ''
  const logger = members.find((m) => m.user_id === createdBy)
  if (!logger) return ''
  if (paidByMember && paidByMember.user_id === createdBy) return ''
  return logger.name
}

/**
 * Generates a lightweight, zero-dependency UTF-8 BOM CSV with 5 structured
 * sections: Summary, Member Balances, Shared Expenses, Payments (Verified &
 * Voided), and Activity Log. All cells are formula-injection sanitized.
 */
export function buildHouseholdCsvText(
  detail: HouseholdDetail,
  options?: { generatedAt?: string },
): string {
  const analytics = buildHouseholdAnalytics(detail, { from: null, to: null, label: 'All Time' })
  const generatedAt = options?.generatedAt ?? new Date().toISOString()
  const memberById = new Map(detail.members.map((m) => [m.id, m]))
  const memberName = (id: string) => memberById.get(id)?.name ?? 'Unknown'
  const activeCount = detail.members.filter((m) => m.status === 'active').length

  const lines: string[] = []

  // Section 1: Summary
  lines.push(csvRow(['Summary']))
  lines.push(csvRow(['Field', 'Value']))
  lines.push(csvRow(['Household Name', detail.household.name]))
  lines.push(csvRow(['Status', detail.household.status === 'disabled' ? 'Closed' : 'Active']))
  lines.push(csvRow(['Currency', detail.household.currency]))
  lines.push(csvRow(['Description', detail.household.description ?? '']))
  lines.push(csvRow(['Monthly Budget', detail.household.monthly_budget ?? '']))
  lines.push(csvRow(['Active Members', activeCount]))
  lines.push(csvRow(['Expense Count', analytics.kpis.expenseCount]))
  lines.push(csvRow(['Total Spend', analytics.kpis.totalSpend]))
  lines.push(csvRow(['Verified Settled Volume', analytics.kpis.verifiedSettledVolume]))
  lines.push(csvRow(['Outstanding Debt', analytics.kpis.outstandingDebt]))
  lines.push(csvRow(['Exported At', generatedAt]))
  lines.push('')

  // Section 2: Member Balances
  lines.push(csvRow(['Member Balances']))
  lines.push(csvRow(['Member', 'Role', 'Status', 'Total Paid', 'Total Fair Share', 'Net Balance', 'Payout Info']))
  for (const m of analytics.members) {
    const full = memberById.get(m.memberId)
    lines.push(csvRow([
      m.name,
      m.role,
      m.status,
      m.paid,
      m.fairShare,
      m.verifiedBalanceAllTime,
      full?.payout_info ?? '',
    ]))
  }
  lines.push('')

  // Section 3: Shared Expenses
  lines.push(csvRow(['Shared Expenses']))
  lines.push(csvRow(['Date', 'Description', 'Category', 'Amount', 'Paid By', 'Logged By', 'Payment Method', 'Splits', 'Notes']))
  for (const e of analytics.filteredExpenses) {
    const payer = memberById.get(e.paid_by)
    const loggedBy = resolveLoggerName(e.created_by, payer, detail.members)
    const splitSummary = e.splits
      .map((sp) => `${memberName(sp.member_id)}: ${sp.share}`)
      .join('; ')
    lines.push(csvRow([
      e.expense_date,
      e.description,
      e.category ?? '',
      e.amount,
      payer?.name ?? 'Unknown',
      loggedBy,
      e.payment_method ?? '',
      splitSummary,
      e.notes ?? '',
    ]))
  }
  lines.push('')

  // Section 4: Payments (Verified & Voided only)
  lines.push(csvRow(['Payments (Verified & Voided)']))
  lines.push(csvRow([
    'Date',
    'From',
    'To',
    'Amount',
    'Extra Kept',
    'Status',
    'Payment Method',
    'Reference',
    'Verified At',
    'Proxy',
    'Void Reason',
    'Note',
  ]))
  const ledgerPayments = analytics.filteredSettlements.filter(
    (s) => s.status === 'verified' || s.status === 'voided',
  )
  for (const s of ledgerPayments) {
    lines.push(csvRow([
      s.settled_on,
      memberName(s.from_member),
      memberName(s.to_member),
      s.amount,
      s.extra_kept || '',
      s.status,
      s.payment_method ?? '',
      s.reference_code ?? '',
      s.verified_at ?? '',
      s.verified_by_proxy ? 'Yes' : 'No',
      s.void_reason ?? '',
      s.note ?? '',
    ]))
  }
  lines.push('')

  // Section 5: Activity Log
  lines.push(csvRow(['Activity Log']))
  lines.push(csvRow(['Timestamp', 'Actor', 'Action', 'Summary']))
  const sortedActivity = [...detail.activity].sort((a, b) => b.created_at.localeCompare(a.created_at))
  for (const act of sortedActivity) {
    lines.push(csvRow([
      act.created_at,
      act.actor_name,
      act.action,
      act.summary,
    ]))
  }

  // UTF-8 BOM guarantees clean Excel rendering of ৳ Taka and Bangla Unicode
  return `\uFEFF${lines.join('\n')}`
}

export function exportHouseholdCsv(detail: HouseholdDetail): void {
  const csv = buildHouseholdCsvText(detail)
  const slug = slugifyFilename(detail.household.name, 'household')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `pencekeep-household-${slug}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
