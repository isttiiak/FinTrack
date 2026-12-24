import { detectDateOrder, parseFlexibleDate, type DateOrder } from '@/lib/flexibleDate'
import { round2 } from '@/lib/utils'

export const CSV_HEADERS = ['Date', 'Type', 'Amount', 'Category', 'Description', 'Payment Method', 'Account'] as const

export type CsvRow = Record<string, string>

export const CSV_FIELDS = [
  'date', 'description', 'amount', 'moneyOut', 'moneyIn', 'type', 'category', 'method', 'account',
] as const
export type CsvField = (typeof CSV_FIELDS)[number]

export interface CsvMapping {
  /** Field → header in the file. A missing field isn't in the file. */
  columns: Partial<Record<CsvField, string>>
  dateOrder: DateOrder
  /** For one signed amount column: what a negative number means */
  negativeIs: 'Expense' | 'Income'
}

// Ordered from specific to loose: the first header that matches wins
const HEADER_HINTS: Record<CsvField, RegExp[]> = {
  date: [/^date$/, /^(transaction|txn|trans|posting|posted|value|completed) date/, /date/],
  description: [/^description$/, /^(narration|particulars|details|memo|payee|merchant)/, /descri|narrat|particular|detail|memo|payee|merchant|reference/],
  amount: [/^amount$/, /^(transaction |txn )?amount\b/],
  moneyOut: [/^(debit|withdrawal|money out|paid out)/, /debit|withdraw|money out|paid out/],
  moneyIn: [/^(credit|deposit|money in|paid in)/, /credit|deposit|money in|paid in/],
  type: [/^type$/, /^(transaction|txn) type$/, /^(dr\/cr|cr\/dr)$/],
  category: [/^category$/],
  method: [/^payment method$/],
  account: [/^account$/],
}

// Banks often put the account name and address above the real header row
export function tableFromCells(cells: string[][]): { headers: string[]; rows: CsvRow[] } {
  const isHeader = (row: string[]) => {
    const names = row.map((c) => c.trim().toLowerCase())
    return names.some((n) => /date/.test(n) && n.length < 30)
      && names.some((n) => /amount|debit|credit|withdraw|deposit|money (in|out)|paid (in|out)/.test(n))
  }
  const found = cells.slice(0, 40).findIndex(isHeader)
  const at = found === -1 ? 0 : found
  const seen = new Map<string, number>()
  const headers = (cells[at] ?? []).map((raw, i) => {
    const name = raw.trim() || `Column ${i + 1}`
    const n = (seen.get(name) ?? 0) + 1
    seen.set(name, n)
    return n === 1 ? name : `${name} (${n})`
  })
  const rows = cells.slice(at + 1)
    .filter((r) => r.some((c) => c.trim()))
    .map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''])))
  return { headers, rows }
}

export function isTemplateFile(headers: string[]): boolean {
  return CSV_HEADERS.every((h) => headers.includes(h))
}

// "1,234.50", "-৳50", "(75.00)", "75.00 DR" → a signed number, or null
export function parseSignedAmount(raw: string | undefined): number | null {
  const s = (raw ?? '').trim()
  const digits = /\d[\d,]*(?:\.\d+)?|\.\d+/.exec(s)
  if (!digits) return null
  const value = Number(digits[0].replace(/,/g, ''))
  if (!Number.isFinite(value)) return null
  const negative = /^\(.*\)$/.test(s) || /[-−]/.test(s.slice(0, digits.index)) || /-$/.test(s) || /\bdr\.?$/i.test(s)
  return negative ? -value : value
}

export function guessMapping(headers: string[], rows: CsvRow[], fallbackOrder: DateOrder): CsvMapping {
  const columns: CsvMapping['columns'] = {}
  const used = new Set<string>()
  for (const field of CSV_FIELDS) {
    for (const hint of HEADER_HINTS[field]) {
      const header = headers.find((h) => !used.has(h) && hint.test(h.trim().toLowerCase()))
      if (header) { columns[field] = header; used.add(header); break }
    }
  }
  const dates = columns.date ? rows.map((r) => r[columns.date!]) : []
  return { columns, dateOrder: detectDateOrder(dates, fallbackOrder), negativeIs: 'Expense' }
}

export function mappingProblem({ columns }: CsvMapping): string | null {
  if (!columns.date) return 'Choose the column with the date.'
  if (!columns.amount && !columns.moneyOut && !columns.moneyIn) return 'Choose the column with the amount.'
  return null
}

// Rewrites a bank's rows in the app's own import format, so everything after
// this (validation, duplicates, categories) is the same for both kinds of file.
// Unreadable dates and amounts are left as they are, to be counted as skipped.
export function normalizeCsvRows(
  rows: CsvRow[],
  mapping: CsvMapping,
  categoryFor: (description: string, type: 'Expense' | 'Income') => string | null = () => null,
): CsvRow[] {
  const { columns } = mapping
  const cell = (row: CsvRow, field: CsvField) => (columns[field] ? (row[columns[field]] ?? '').trim() : '')

  const amounts = columns.amount ? rows.map((r) => parseSignedAmount(r[columns.amount!])) : []
  const signed = amounts.some((a) => a !== null && a < 0)

  return rows.map((row, i) => {
    let value: number | null = null
    let type: 'Expense' | 'Income' = 'Expense'
    const out = parseSignedAmount(cell(row, 'moneyOut'))
    const income = parseSignedAmount(cell(row, 'moneyIn'))
    if (out) value = out
    else if (income) { value = income; type = 'Income' }
    else if (columns.amount) {
      value = amounts[i]
      const kind = cell(row, 'type').toLowerCase()
      if (/^(income|credit|cr|deposit|in|received)\b/.test(kind)) type = 'Income'
      else if (/^(expense|debit|dr|withdrawal|out|payment)\b/.test(kind)) type = 'Expense'
      else if (/\bcr\.?$/i.test(cell(row, 'amount'))) type = 'Income'
      else if (signed && value !== null) {
        const opposite = mapping.negativeIs === 'Expense' ? 'Income' : 'Expense'
        type = value < 0 ? mapping.negativeIs : opposite
      }
    }
    const description = cell(row, 'description').replace(/\s+/g, ' ')
    return {
      Date: parseFlexibleDate(cell(row, 'date'), mapping.dateOrder) ?? cell(row, 'date'),
      Type: type,
      Amount: value === null ? '' : String(round2(Math.abs(value))),
      Category: cell(row, 'category') || (description && categoryFor(description, type)) || '',
      Description: description,
      'Payment Method': cell(row, 'method'),
      Account: cell(row, 'account'),
    }
  })
}

export function hasSignedAmounts(rows: CsvRow[], { columns }: CsvMapping): boolean {
  if (!columns.amount || columns.moneyOut || columns.moneyIn || columns.type) return false
  return rows.some((r) => (parseSignedAmount(r[columns.amount!]) ?? 0) < 0)
}
