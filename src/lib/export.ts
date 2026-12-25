import type { Transaction, BudgetLimit } from '@/types/expense.types'
import type { PersonLedger, LedgerPayment, Person } from '@/types/ledger.types'
import type { Investment } from '@/types/investment.types'
import type { FinEvent } from '@/types/event.types'
import type { RecurringRule } from '@/types/recurring.types'
import { toPaymentOption } from '@/lib/paymentSource'
import { round2 } from '@/lib/utils'
import type { BalanceEntry, BalanceMethodEntry } from '@/types/balance.types'
import type { SavingsGoal, SavingsGoalEntry } from '@/types/goal.types'
import { formatEventDateRange, type EventSummary } from '@/lib/events'

// xlsx (~400 KB) is dynamically imported inside each function that needs it,
// not at module scope — this file is imported from SettingsPage, so a
// top-level `import * as XLSX` would pull the whole library into the
// initial bundle even for users who never click an Excel export button.
// See TODO.md §4.1.
// Excel/Sheets treats a cell starting with =, +, -, @, tab, or CR as a
// formula regardless of CSV quoting — a description like
// =HYPERLINK("http://evil","click") executes on open. Prefixing with a
// single quote forces it to render as text instead.
const CSV_FORMULA_PREFIX_RE = /^[=+\-@\t\r]/
export function sanitizeSpreadsheetCell(value: string): string {
  return CSV_FORMULA_PREFIX_RE.test(value) ? `'${value}` : value
}

function sanitizeRow<T extends Record<string, string | number>>(row: T): T {
  const out = { ...row } as Record<string, string | number>
  for (const key of Object.keys(out)) {
    const val = out[key]
    if (typeof val === 'string') out[key] = sanitizeSpreadsheetCell(val)
  }
  return out as T
}

export function buildTransactionExportRows(transactions: Transaction[]) {
  return transactions.map((t) => sanitizeRow({
    Date:             t.txn_date,
    Type:             t.type,
    Category:         t.category?.name ?? '',
    'Main Group':     t.category?.main_group ?? '',
    Amount:           t.amount,
    Description:      t.description ?? '',
    'Payment Method': t.payment_method ?? '',
    Account:          t.account ?? '',
    Event:            t.event?.name ?? '',
  }))
}

export function buildTransactionCsvText(transactions: Transaction[]): string {
  const headers = ['Date', 'Type', 'Category', 'Main Group', 'Amount', 'Description', 'Payment Method', 'Account', 'Event']
  const rows = transactions.map((t) => [
    t.txn_date, t.type,
    t.category?.name ?? '', t.category?.main_group ?? '',
    t.amount, t.description ?? '',
    t.payment_method ?? '', t.account ?? '',
    t.event?.name ?? '',
  ])

  return [headers, ...rows]
    .map((row) => row.map((cell) => `"${sanitizeSpreadsheetCell(String(cell)).replace(/"/g, '""')}"`).join(','))
    .join('\n')
}

export function buildEventExportRows(events: FinEvent[]) {
  return events.map((e) => sanitizeRow({
    Name:         e.name,
    Status:       e.status,
    'Start Date': e.start_date,
    'End Date':   e.end_date ?? '',
    Budget:       e.budget ?? '',
    Description:  e.description ?? '',
  }))
}

export function buildBudgetExportRows(budgets: BudgetLimit[]) {
  return budgets.map((b) => sanitizeRow({
    Category:          b.category?.name ?? '',
    'Main Group':      b.category?.main_group ?? '',
    'Monthly Limit':   b.monthly_limit,
    Rollover:          b.rollover ? 'Yes' : 'No',
    Carryover:         b.carryover ?? 0,
    'Effective Limit': b.effective_limit ?? b.monthly_limit,
  }))
}

export function buildRecurringExportRows(recurringRules: RecurringRule[]) {
  return recurringRules.map((r) => sanitizeRow({
    Type:                r.type,
    Category:            r.category?.name ?? '',
    Amount:              r.amount,
    Cadence:             r.cadence,
    'Start Date':        r.start_date,
    'End Date':          r.end_date ?? '',
    'Last Materialized': r.last_materialized_date ?? '',
    Active:              r.is_active ? 'Yes' : 'No',
    'Payment Method':    r.payment_method ?? '',
    Account:             r.account ?? '',
    Description:         r.description ?? '',
  }))
}

export function slugifyFilename(name: string, fallback = 'event'): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || fallback
}

export function buildEventSummarySheetRows(event: FinEvent, summary: EventSummary) {
  return [
    sanitizeRow({ Field: 'Event Name', Value: event.name }),
    sanitizeRow({ Field: 'Status', Value: event.status === 'active' ? 'Ongoing' : 'Past' }),
    sanitizeRow({ Field: 'Date Range', Value: formatEventDateRange(event.start_date, event.end_date) }),
    sanitizeRow({ Field: 'Description', Value: event.description ?? '' }),
    sanitizeRow({ Field: 'Budget', Value: event.budget ?? '' }),
    sanitizeRow({ Field: 'Total Spent', Value: summary.totalSpent }),
    sanitizeRow({ Field: 'Contributions/Income', Value: summary.totalIncome }),
    sanitizeRow({ Field: 'Net Cost', Value: summary.netSpent }),
    sanitizeRow({ Field: 'Transaction Count', Value: summary.transactionCount }),
  ]
}

export function buildEventCategorySheetRows(summary: EventSummary) {
  return summary.categoryBreakdown.map((slice) => sanitizeRow({
    Category: slice.name,
    Amount: slice.amount,
    'Share %': slice.pct,
  }))
}

export async function exportEventExcel(
  event: FinEvent,
  summary: EventSummary,
  transactions: Transaction[],
) {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  const hydratedTxns = transactions.map((t) => (t.event ? t : { ...t, event }))

  // Sheet 1: Summary
  const summaryRows = buildEventSummarySheetRows(event, summary)
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Summary')

  // Sheet 2: Category Breakdown
  const catRows = buildEventCategorySheetRows(summary)
  const catSheet = catRows.length > 0
    ? XLSX.utils.json_to_sheet(catRows)
    : XLSX.utils.json_to_sheet([], { header: ['Category', 'Amount', 'Share %'] })
  XLSX.utils.book_append_sheet(wb, catSheet, 'Category Breakdown')

  // Sheet 3: Transactions
  const txnRows = buildTransactionExportRows(hydratedTxns)
  const txnSheet = txnRows.length > 0
    ? XLSX.utils.json_to_sheet(txnRows)
    : XLSX.utils.json_to_sheet([], {
        header: ['Date', 'Type', 'Category', 'Main Group', 'Amount', 'Description', 'Payment Method', 'Account', 'Event'],
      })
  XLSX.utils.book_append_sheet(wb, txnSheet, 'Transactions')

  XLSX.writeFile(wb, `pencekeep-event-${slugifyFilename(event.name)}.xlsx`)
}

export function exportEventCsv(event: FinEvent, transactions: Transaction[]) {
  const hydratedTxns = transactions.map((t) => (t.event ? t : { ...t, event }))
  const csv = buildTransactionCsvText(hydratedTxns)
  downloadText(csv, `pencekeep-event-${slugifyFilename(event.name)}.csv`, 'text/csv')
}

export async function exportTransactionsExcel(transactions: Transaction[], filename = 'pencekeep-expenses') {
  const XLSX = await import('xlsx')
  const rows = buildTransactionExportRows(transactions)

  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.json_to_sheet(rows)
  XLSX.utils.book_append_sheet(wb, ws, 'Transactions')
  XLSX.writeFile(wb, `${filename}.xlsx`)
}

export function exportTransactionsCSV(transactions: Transaction[], filename = 'pencekeep-expenses') {
  const csv = buildTransactionCsvText(transactions)
  downloadText(csv, `${filename}.csv`, 'text/csv')
}

const placeLabel = (method?: string | null, account?: string | null) =>
  toPaymentOption({ method: method ?? undefined, account: account ?? undefined })?.label ?? ''

export function buildBalanceExportRows(entries: BalanceEntry[], methodEntries: BalanceMethodEntry[] = []) {
  const rows = [
    ...entries.map((e) => ({ ...e, type: e.kind === 'set' ? 'Balance set' : 'Money added', to: '' })),
    ...methodEntries.map((e) => ({
      ...e, type: e.kind === 'set' ? 'Method set' : 'Money moved', to: placeLabel(e.to_payment_method, e.to_account),
    })),
  ].sort((a, b) => a.entry_date.localeCompare(b.entry_date))
  return rows.map((e) => sanitizeRow({
    Date:        e.entry_date,
    Type:        e.type,
    Amount:      e.amount,
    Method:      placeLabel(e.payment_method, e.account),
    'To Method': e.to,
    Note:        e.note ?? '',
  }))
}

export function buildGoalExportRows(goals: SavingsGoal[], entries: SavingsGoalEntry[]) {
  return goals.map((g) => sanitizeRow({
    Goal:     g.name,
    Target:   g.target_amount,
    Saved:    round2(entries.filter((e) => e.goal_id === g.id).reduce((s, e) => s + e.amount, 0)),
    Deadline: g.deadline ?? '',
    Status:   g.completed_at ? 'Finished' : 'Active',
  }))
}

export function buildGoalEntryExportRows(goals: SavingsGoal[], entries: SavingsGoalEntry[]) {
  const names = new Map(goals.map((g) => [g.id, g.name]))
  return [...entries]
    .sort((a, b) => a.entry_date.localeCompare(b.entry_date))
    .map((e) => sanitizeRow({ Date: e.entry_date, Goal: names.get(e.goal_id) ?? '', Amount: e.amount }))
}

export async function exportFullExcel(
  transactions: Transaction[],
  persons: Person[],
  ledgers: PersonLedger[],
  payments: LedgerPayment[],
  investments: Investment[],
  filename = 'pencekeep-full-export',
  events: FinEvent[] = [],
  budgets: BudgetLimit[] = [],
  recurringRules: RecurringRule[] = [],
  balanceEntries: BalanceEntry[] = [],
  balanceMethodEntries: BalanceMethodEntry[] = [],
  savings: { goals: SavingsGoal[]; entries: SavingsGoalEntry[] } | null = null,
) {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()

  // Sheet 1: Transactions
  const txnRows = buildTransactionExportRows(transactions)
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(txnRows), 'Transactions')

  // Sheet 2: Monthly Summary
  const byMonth: Record<string, { income: number; expense: number }> = {}
  for (const t of transactions) {
    const m = t.txn_date.slice(0, 7)
    if (!byMonth[m]) byMonth[m] = { income: 0, expense: 0 }
    if (t.type === 'Income') byMonth[m].income += t.amount
    else byMonth[m].expense += t.amount
  }
  const monthRows = Object.entries(byMonth)
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([month, v]) => sanitizeRow({ Month: month, Income: v.income, Expense: v.expense, Net: v.income - v.expense }))
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(monthRows), 'Monthly Summary')

  // Sheet 3: Persons
  const personRows = persons.map((p) => sanitizeRow({ Name: p.name, Relationship: p.relationship ?? '', Phone: p.phone ?? '' }))
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(personRows), 'Persons')

  // Sheet 4: Ledger Entries
  const ledgerRows = ledgers.map((l) => sanitizeRow({
    Person:           l.person?.name ?? '',
    Type:             l.ledger_type,
    Amount:           l.total_amount,
    'Start Date':     l.start_date,
    'Due Date':       l.due_date ?? '',
    Reason:           l.reason ?? '',
    'Payment Method': l.payment_method ?? '',
    Account:          l.account ?? '',
    'Settled Date':   l.settled_date ?? '',
    Notes:            l.notes ?? '',
    'Doc Link':       l.doc_link ?? '',
  }))
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ledgerRows), 'Ledger Entries')

  // Sheet 5: Payments — payments attach to (person, type), not one entry
  const personById = new Map(persons.map((p) => [p.id, p.name]))
  const paymentRows = payments.map((p) => sanitizeRow({
    Person:           personById.get(p.person_id) ?? '',
    Type:             p.ledger_type,
    Amount:           p.amount,
    Date:             p.payment_date,
    'Payment Method': p.payment_method ?? '',
    Account:          p.account ?? '',
    Notes:            p.notes ?? '',
  }))
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(paymentRows), 'Ledger Payments')

  // Sheet 6: Investments
  const investmentRows = investments.map((inv) => sanitizeRow({
    Name:               inv.name,
    Category:           inv.category ?? '',
    Company:            inv.company_name ?? '',
    'Committed Amount': inv.committed_amount ?? '',
    'Start Date':       inv.start_date ?? '',
    'End Date':         inv.end_date ?? '',
    'Market Value':     inv.market_value ?? '',
    'Total Returned':   inv.total_returned ?? 0,
    'Total Paid':       inv.total_paid ?? 0,
    Invested:           inv.invested ?? 0,
    'Current Value':    inv.current_value ?? 0,
    'Value Basis':      inv.value_is_estimate ? 'At cost' : 'Market value',
    'ROI %':            inv.roi_percent != null ? Math.round(inv.roi_percent * 100) / 100 : '',
    'Profit/Loss':      inv.profit_loss ?? '',
    'Doc Link':         inv.doc_link ?? '',
    Notes:              inv.notes ?? '',
  }))
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(investmentRows), 'Investments')

  // Sheet 7: Investment Returns
  const investmentById = new Map(investments.map((inv) => [inv.id, inv.name]))
  const returnRows = investments.flatMap((inv) => inv.returns ?? []).map((r) => sanitizeRow({
    Investment:       investmentById.get(r.investment_id) ?? '',
    Amount:           r.amount,
    Date:             r.return_date,
    Type:             r.return_type ?? '',
    'Payment Method': r.payment_method ?? '',
    Account:          r.account ?? '',
    Notes:            r.notes ?? '',
  }))
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(returnRows), 'Investment Returns')

  // Sheet 8: Investment Payments (installments toward committed_amount)
  const investmentPaymentRows = investments.flatMap((inv) => inv.payments ?? []).map((p) => sanitizeRow({
    Investment:       investmentById.get(p.investment_id) ?? '',
    Amount:           p.amount,
    Date:             p.payment_date,
    'Payment Method': p.payment_method ?? '',
    Account:          p.account ?? '',
    Notes:            p.notes ?? '',
  }))
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(investmentPaymentRows), 'Investment Payments')

  // Sheet 9: Events
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(buildEventExportRows(events)), 'Events')

  // Sheet 10: Budgets
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(buildBudgetExportRows(budgets)), 'Budgets')

  // Sheet 11: Recurring Rules
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(buildRecurringExportRows(recurringRules)), 'Recurring Rules')

  // Sheet 12: Balance, only for people who use it
  if (balanceEntries.length > 0) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(buildBalanceExportRows(balanceEntries, balanceMethodEntries)), 'Balance')
  }

  // Sheets 13 and 14: Savings goals, only for people who have any
  if (savings && savings.goals.length > 0) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(buildGoalExportRows(savings.goals, savings.entries)), 'Savings Goals')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(buildGoalEntryExportRows(savings.goals, savings.entries)), 'Goal Entries')
  }

  XLSX.writeFile(wb, `${filename}.xlsx`)
}

function downloadText(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
