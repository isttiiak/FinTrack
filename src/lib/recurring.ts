import { parseDate, round2, toISODateString } from '@/lib/utils'
import type { Account, PaymentMethod, RecurringCadence, TxnType } from '@/lib/constants'
import type { Transaction } from '@/types/expense.types'
import type { RecurringRule } from '@/types/recurring.types'

export interface RecurringOccurrenceInput {
  cadence: RecurringCadence
  start_date: string
  end_date: string | null
}

function daysInMonth(year: number, monthIndex0: number): number {
  return new Date(year, monthIndex0 + 1, 0).getDate()
}

// The k-th occurrence after start_date (k=0 is start_date itself). Monthly
// and Yearly clamp to the last day of the target month when the anchor day
// doesn't exist there (e.g. a Jan 31 rule's Feb occurrence lands on Feb 28)
// instead of letting `Date` roll over into the following month.
function addCadence(start: Date, cadence: RecurringCadence, k: number): Date {
  if (cadence === 'Weekly') {
    const d = new Date(start)
    d.setDate(d.getDate() + 7 * k)
    return d
  }
  if (cadence === 'Monthly') {
    const totalMonths = start.getMonth() + k
    const year = start.getFullYear() + Math.floor(totalMonths / 12)
    const month = ((totalMonths % 12) + 12) % 12
    return new Date(year, month, Math.min(start.getDate(), daysInMonth(year, month)))
  }
  // Yearly
  const year = start.getFullYear() + k
  const month = start.getMonth()
  return new Date(year, month, Math.min(start.getDate(), daysInMonth(year, month)))
}

// Safety bound on the occurrence walk below — comfortably covers decades of
// weekly billing (the shortest cadence) without risking a runaway loop.
const MAX_OCCURRENCES = 2000

// Every calendar occurrence of `rule` that falls within [rangeStart, rangeEnd]
// (inclusive), also clamped to the rule's own start_date/end_date.
export function generateOccurrences(
  rule: RecurringOccurrenceInput,
  rangeStart: Date,
  rangeEnd: Date,
): string[] {
  const start = parseDate(rule.start_date)
  const end = rule.end_date ? parseDate(rule.end_date) : null
  const occurrences: string[] = []

  for (let k = 0; k < MAX_OCCURRENCES; k++) {
    const date = addCadence(start, rule.cadence, k)
    if (date > rangeEnd) break
    if (end && date > end) break
    if (date >= rangeStart && date >= start) occurrences.push(toISODateString(date))
  }
  return occurrences
}

// Occurrences due for materialization: everything after the last
// materialized date (or from start_date, if never materialized) up through
// `today`. This is what "3 recurring transactions added" is built from.
export function getDueOccurrences(
  rule: RecurringOccurrenceInput & { last_materialized_date: string | null },
  today: Date,
): string[] {
  const start = parseDate(rule.start_date)
  const from = rule.last_materialized_date
    ? addDays(parseDate(rule.last_materialized_date), 1)
    : start
  return generateOccurrences(rule, from, today)
}

// First occurrence strictly after `after` — used for "Next: Oct 1" display
// and doesn't need last_materialized_date, just the rule's own schedule.
export function getNextOccurrence(rule: RecurringOccurrenceInput, after: Date): string | null {
  const start = parseDate(rule.start_date)
  const end = rule.end_date ? parseDate(rule.end_date) : null
  for (let k = 0; k < MAX_OCCURRENCES; k++) {
    const date = addCadence(start, rule.cadence, k)
    if (end && date > end) return null
    if (date > after) return toISODateString(date)
  }
  return null
}

function addDays(d: Date, n: number): Date {
  const copy = new Date(d)
  copy.setDate(copy.getDate() + n)
  return copy
}

export interface DetectedRecurringCandidate {
  id: string
  type: TxnType
  category_id: string
  category_name: string | null
  description: string | null
  amount: number
  cadence: 'Weekly' | 'Monthly'
  next_start_date: string
  payment_method: PaymentMethod | null
  account: Account | null
  occurrences: number
  last_date: string
  sample_dates: string[]
}

const MS_PER_DAY = 86_400_000

function normalizeDescription(desc: string | null | undefined): string {
  return (desc ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

function medianSorted(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[mid]
  return (sorted[mid - 1] + sorted[mid]) / 2
}

function withinTenPercent(a: number, b: number): boolean {
  if (b <= 0) return false
  return Math.abs(a - b) <= b * 0.1 + 1e-9
}

function clusterByAmount(txns: Transaction[]): Transaction[][] {
  const sorted = [...txns].sort((a, b) => Number(a.amount) - Number(b.amount))
  const clusters: Transaction[][] = []

  let current: Transaction[] = []
  for (const txn of sorted) {
    if (current.length === 0) {
      current = [txn]
      continue
    }
    const nextGroup = [...current, txn]
    const amounts = nextGroup.map((t) => Number(t.amount))
    const med = medianSorted(amounts)
    if (amounts.every((amt) => withinTenPercent(amt, med))) {
      current = nextGroup
    } else {
      clusters.push(current)
      current = [txn]
    }
  }
  if (current.length > 0) clusters.push(current)
  return clusters
}

function classifyCadence(
  dates: string[],
  today: Date,
): 'Weekly' | 'Monthly' | null {
  if (dates.length < 3) return null

  const gaps: number[] = []
  for (let i = 1; i < dates.length; i++) {
    const prev = parseDate(dates[i - 1])
    const curr = parseDate(dates[i])
    gaps.push(Math.round((curr.getTime() - prev.getTime()) / MS_PER_DAY))
  }

  const sortedGaps = [...gaps].sort((a, b) => a - b)
  const medGap = medianSorted(sortedGaps)
  const lastDate = parseDate(dates[dates.length - 1])
  const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const daysSinceLast = Math.round((todayMidnight.getTime() - lastDate.getTime()) / MS_PER_DAY)
  const requiredMatches = Math.max(2, Math.ceil(gaps.length * 0.75))

  if (medGap >= 5 && medGap <= 9) {
    const weeklyHits = gaps.filter((g) => g >= 5 && g <= 9).length
    if (weeklyHits >= requiredMatches && daysSinceLast <= 21) {
      return 'Weekly'
    }
  }

  if (medGap >= 25 && medGap <= 35) {
    const monthlyHits = gaps.filter((g) => g >= 25 && g <= 35).length
    if (monthlyHits >= requiredMatches && daysSinceLast <= 65) {
      return 'Monthly'
    }
  }

  return null
}

function matchesActiveRule(
  candidate: {
    type: TxnType
    category_id: string
    normDesc: string
    amount: number
    cadence: 'Weekly' | 'Monthly'
  },
  activeRules: RecurringRule[],
): boolean {
  return activeRules.some((rule) => {
    if (rule.type !== candidate.type) return false
    if (rule.category_id !== candidate.category_id) return false
    if (rule.cadence !== candidate.cadence) return false
    if (!withinTenPercent(candidate.amount, Number(rule.amount))) return false
    const ruleDesc = normalizeDescription(rule.description)
    if (candidate.normDesc && ruleDesc) {
      return candidate.normDesc === ruleDesc
    }
    return true
  })
}

/**
 * Scans the last 6 months of transactions for repeated Expense/Income entries
 * with matching category, normalized description, and amount within ±10%
 * spaced ~weekly or ~monthly (minimum 3 unique dates), excluding active rules.
 */
export function detectRecurringCandidates(
  transactions: Transaction[],
  existingRules: RecurringRule[],
  today: Date = new Date(),
): DetectedRecurringCandidate[] {
  const cutoffDate = new Date(today.getFullYear(), today.getMonth() - 6, today.getDate())
  const cutoffIso = toISODateString(cutoffDate)
  const todayIso = toISODateString(today)

  const buckets = new Map<string, Transaction[]>()
  for (const t of transactions) {
    if (!t.category_id || t.event_id) continue
    if (t.txn_date < cutoffIso || t.txn_date > todayIso) continue
    const amt = Number(t.amount)
    if (!Number.isFinite(amt) || amt <= 0) continue

    const normDesc = normalizeDescription(t.description)
    const key = `${t.type}|${t.category_id}|${normDesc}`
    const list = buckets.get(key)
    if (list) list.push(t)
    else buckets.set(key, [t])
  }

  const activeRules = existingRules.filter((r) => r.is_active)
  const candidates: DetectedRecurringCandidate[] = []

  for (const [bucketKey, bucketTxns] of buckets) {
    if (bucketTxns.length < 3) continue
    const normDesc = bucketKey.split('|').slice(2).join('|')

    for (const cluster of clusterByAmount(bucketTxns)) {
      if (cluster.length < 3) continue

      // Deduplicate same-day entries (keep latest created_at/order for that day)
      const byDate = new Map<string, Transaction>()
      const chronological = [...cluster].sort((a, b) => a.txn_date.localeCompare(b.txn_date))
      for (const txn of chronological) {
        byDate.set(txn.txn_date, txn)
      }

      const uniqueDates = [...byDate.keys()].sort()
      if (uniqueDates.length < 3) continue

      const cadence = classifyCadence(uniqueDates, today)
      if (!cadence) continue

      const clusterAmounts = cluster.map((t) => Number(t.amount)).sort((a, b) => a - b)
      const amount = round2(medianSorted(clusterAmounts))
      const latestTxn = byDate.get(uniqueDates[uniqueDates.length - 1])!

      if (
        matchesActiveRule(
          {
            type: latestTxn.type,
            category_id: latestTxn.category_id!,
            normDesc,
            amount,
            cadence,
          },
          activeRules,
        )
      ) {
        continue
      }

      const lastDate = uniqueDates[uniqueDates.length - 1]
      const nextStart =
        getNextOccurrence({ cadence, start_date: lastDate, end_date: null }, today) ?? lastDate

      candidates.push({
        id: `${latestTxn.type}|${latestTxn.category_id}|${normDesc}|${cadence}`,
        type: latestTxn.type,
        category_id: latestTxn.category_id!,
        category_name: latestTxn.category?.name ?? null,
        description: latestTxn.description,
        amount,
        cadence,
        next_start_date: nextStart,
        payment_method: latestTxn.payment_method,
        account: latestTxn.account,
        occurrences: uniqueDates.length,
        last_date: lastDate,
        sample_dates: uniqueDates,
      })
    }
  }

  candidates.sort((a, b) => {
    if (b.occurrences !== a.occurrences) return b.occurrences - a.occurrences
    return b.amount - a.amount
  })

  return candidates
}
