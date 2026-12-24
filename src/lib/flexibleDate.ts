import { toISODateString } from '@/lib/utils'

// Which part comes first when a date is all numbers, as in 03/04/2026
export type DateOrder = 'DMY' | 'MDY'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function build(y: number, m: number, d: number): string | null {
  const year = y < 100 ? 2000 + y : y
  const date = new Date(year, m - 1, d)
  if (date.getFullYear() !== year || date.getMonth() !== m - 1 || date.getDate() !== d) return null
  return toISODateString(date)
}

function monthNumber(name: string): number {
  return MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1
}

// Reads the date at the start of `text` (a time after it is ignored) and
// returns YYYY-MM-DD, or null if it isn't a real date in that order.
export function parseFlexibleDate(text: string, order: DateOrder): string | null {
  const s = text.trim()
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(s)
  if (m) return build(+m[1], +m[2], +m[3])

  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/.exec(s)
  if (m) return order === 'DMY' ? build(+m[3], +m[2], +m[1]) : build(+m[3], +m[1], +m[2])

  m = /^(\d{1,2})[-\s/]?([a-z]{3,9})\.?,?[-\s/]?(\d{4}|\d{2})(?!\d)/i.exec(s)
  if (m && monthNumber(m[2])) return build(+m[3], monthNumber(m[2]), +m[1])

  m = /^([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})(?!\d)/i.exec(s)
  if (m && monthNumber(m[1])) return build(+m[3], monthNumber(m[1]), +m[2])

  return null
}

// A value above 12 settles the order for the whole column; otherwise `fallback`
export function detectDateOrder(values: string[], fallback: DateOrder): DateOrder {
  for (const v of values) {
    const m = /^\s*(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec(v)
    if (!m) continue
    if (+m[1] > 12) return 'DMY'
    if (+m[2] > 12) return 'MDY'
  }
  return fallback
}

// Only the US writes the month first
export function defaultDateOrder(currency: string): DateOrder {
  return currency === 'USD' ? 'MDY' : 'DMY'
}
