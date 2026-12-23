import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

function clearMatchingStorageKeys(storage: Storage | undefined, prefix: string): void {
  if (!storage) return
  const keysToRemove: string[] = []
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (key && key.startsWith(prefix)) keysToRemove.push(key)
  }
  for (const key of keysToRemove) {
    storage.removeItem(key)
  }
}

// Clears device-local data that could otherwise leak between accounts on a
// shared browser — the billable Groq key, every fintrack_-prefixed
// preference (last-used payment method/account, custom account lists, etc),
// and session-persisted AI chat transcripts.
export function clearLocalUserData(): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem('groq_api_key')
    localStorage.removeItem('groq_model')
    clearMatchingStorageKeys(localStorage, 'fintrack_')
  }
  if (typeof sessionStorage !== 'undefined') {
    clearMatchingStorageKeys(sessionStorage, 'fintrack_ai_chat_')
    sessionStorage.removeItem('fintrack_ai_advisor_chat')
  }
}

// The signed-in user's profile.currency, mirrored here so the ~90 call sites
// across the app that call formatCurrency(amount) with no currency argument
// pick up the real setting instead of silently defaulting to BDT. Set once
// from App.tsx's Root() whenever the loaded profile's currency changes —
// a plain module variable rather than threading a currency prop through
// every page/component that formats money.
let activeCurrency = 'BDT'

export function setActiveCurrency(currency: string): void {
  activeCurrency = currency
}

export function getActiveCurrency(): string {
  return activeCurrency
}

export function formatCurrency(amount: number, currency = activeCurrency): string {
  if (currency === 'BDT') {
    const sign = amount < 0 ? '-' : ''
    return `${sign}৳${Math.abs(amount).toLocaleString('en-BD', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount)
}

// Just the symbol/code half of the active currency — for spots that build
// their own compact string (chart axis ticks, "Amount (…)" field labels)
// instead of calling formatCurrency for a full formatted value.
export function getActiveCurrencySymbol(currency = activeCurrency): string {
  if (currency === 'BDT') return '৳'
  const part = new Intl.NumberFormat('en-US', { style: 'currency', currency })
    .formatToParts(0)
    .find((p) => p.type === 'currency')
  return part?.value ?? currency
}

// Date-only strings (e.g. "2026-07-01") must be parsed as local-time y/m/d
// components — passing them straight to `new Date(...)` parses as UTC
// midnight, which then renders as the previous day for any UTC+ timezone
// (including Asia/Dhaka, this app's default).
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/

export function parseDate(date: string | Date): Date {
  if (date instanceof Date) return date
  if (DATE_ONLY_RE.test(date)) {
    const [y, m, d] = date.split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  return new Date(date)
}

export function formatDate(date: string | Date): string {
  const d = parseDate(date)
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function formatDateShort(date: string | Date): string {
  const d = parseDate(date)
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
}

export function formatDateLabel(date: string | Date): string {
  const d = parseDate(date)
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)

  if (isSameDay(d, today)) return 'Today'
  if (isSameDay(d, yesterday)) return 'Yesterday'
  return formatDate(d)
}

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate()
}

export function relativeTime(date: string | Date): string {
  const d = typeof date === 'string' ? new Date(date) : date
  const diff = Date.now() - d.getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  if (days < 7) return `${days}d ago`
  return formatDate(d)
}

export function toISODateString(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function getCurrentMonthRange(): { from: string; to: string } {
  const now = new Date()
  const from = new Date(now.getFullYear(), now.getMonth(), 1)
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 0)
  return { from: toISODateString(from), to: toISODateString(to) }
}

function isValidIsoDateBound(v: string): boolean {
  if (!DATE_ONLY_RE.test(v)) return false
  const [y, m, d] = v.split('-').map(Number)
  const parsed = new Date(y, m - 1, d)
  return parsed.getFullYear() === y && parsed.getMonth() === m - 1 && parsed.getDate() === d
}

// Resolves a filter's date bounds. A bound that is omitted (undefined) or
// malformed falls back to the current month; an explicit null means "no bound
// on this side" (e.g. a blank Start/End field in the Expenses page's Range
// mode). Keeping the two apart is what stops a filter with only `type`/`search`
// set from silently turning into an all-time query, while ensuring invalid
// strings like "NaN-NaN-NaN" never reach Supabase.
export function resolveDateRange(
  filters?: { from?: string | null; to?: string | null },
): { from: string | null; to: string | null } {
  const month = getCurrentMonthRange()
  const from =
    filters?.from === null
      ? null
      : typeof filters?.from === 'string' && isValidIsoDateBound(filters.from)
        ? filters.from
        : month.from
  const to =
    filters?.to === null
      ? null
      : typeof filters?.to === 'string' && isValidIsoDateBound(filters.to)
        ? filters.to
        : month.to
  return { from, to }
}

// Rounds to 2 decimals, guarding against float drift when summing many
// money values (e.g. across a person's lend/debt entries and payments).
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

export function isSafeHttpUrl(raw: string | null | undefined): boolean {
  if (!raw) return false
  try {
    const parsed = new URL(raw.trim())
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}
