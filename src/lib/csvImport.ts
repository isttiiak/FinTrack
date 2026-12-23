import { EVENT_COLORS } from '@/lib/events'
import type { FinEvent } from '@/types/event.types'
import type { Category, Transaction } from '@/types/expense.types'

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_RE.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
}

// Likely-duplicate key: same date + amount + description as an already-
// imported row. Not a guarantee (two genuinely separate ৳280 lunches on the
// same day collide), just a heuristic to flag before the user commits.
export function txnKey(date: string, amount: number, description: string | null): string {
  return `${date}|${amount}|${(description ?? '').trim().toLowerCase()}`
}

export interface CsvEventToCreate {
  name: string
  start_date: string
  color_hex: string
}

export interface PreparedCsvTxn {
  user_id: string
  txn_date: string
  type: 'Expense' | 'Income'
  amount: number
  category_id: string | null
  description: string | null
  payment_method: string | null
  account: string | null
  event_id: string | null
  /** Populated only when the event did not already exist and must be created first. */
  pending_event_name?: string
}

export interface PrepareCsvImportResult {
  validRows: PreparedCsvTxn[]
  eventsToCreate: CsvEventToCreate[]
  skippedDates: number
  skippedAmounts: number
  skippedDuplicates: number
}

export function prepareCsvImport(params: {
  rows: Record<string, string>[]
  categories: Category[]
  events: FinEvent[]
  existingTxns: Array<Pick<Transaction, 'txn_date' | 'amount' | 'description'>>
  skipDuplicates: boolean
  userId: string
}): PrepareCsvImportResult {
  const { rows, categories, events, existingTxns, skipDuplicates, userId } = params

  const globalCategories = categories.filter((c) => !c.event_id)
  const eventCategoriesByEvent = new Map<string, Category[]>()
  for (const cat of categories) {
    if (!cat.event_id) continue
    const list = eventCategoriesByEvent.get(cat.event_id)
    if (list) list.push(cat)
    else eventCategoriesByEvent.set(cat.event_id, [cat])
  }

  const othersId = globalCategories.find((c) => c.name.trim().toLowerCase() === 'others')?.id ?? null
  const existingEventsByName = new Map<string, FinEvent>()
  for (const ev of events) {
    const key = ev.name.trim().toLowerCase()
    if (!existingEventsByName.has(key)) existingEventsByName.set(key, ev)
  }

  const existingKeys = new Set(existingTxns.map((t) => txnKey(t.txn_date, Number(t.amount), t.description)))

  const pendingEventsMap = new Map<string, { name: string; start_date: string }>()
  const validRows: PreparedCsvTxn[] = []
  let skippedDates = 0
  let skippedAmounts = 0
  let skippedDuplicates = 0

  for (const r of rows) {
    const txn_date = r['Date']?.trim() ?? ''
    if (!isValidIsoDate(txn_date)) {
      skippedDates += 1
      continue
    }

    const rawAmount = parseFloat(r['Amount']?.replace(/,/g, '') ?? '0')
    const amount = Number.isFinite(rawAmount) ? rawAmount : 0
    if (amount <= 0) {
      skippedAmounts += 1
      continue
    }

    const description = r['Description']?.trim() || null
    if (skipDuplicates && existingKeys.has(txnKey(txn_date, amount, description))) {
      skippedDuplicates += 1
      continue
    }

    const type: 'Expense' | 'Income' = r['Type']?.trim().toLowerCase() === 'income' ? 'Income' : 'Expense'
    const rawEventName = (r['Event'] ?? '').trim().slice(0, 100)
    const eventKey = rawEventName.toLowerCase()
    const matchedEvent = rawEventName ? (existingEventsByName.get(eventKey) ?? null) : null

    let event_id: string | null = null
    let pending_event_name: string | undefined

    if (rawEventName) {
      if (matchedEvent) {
        event_id = matchedEvent.id
      } else {
        pending_event_name = rawEventName
        const cur = pendingEventsMap.get(eventKey)
        if (!cur) {
          pendingEventsMap.set(eventKey, { name: rawEventName, start_date: txn_date })
        } else if (txn_date < cur.start_date) {
          cur.start_date = txn_date
        }
      }
    }

    const rawCatName = (r['Category'] ?? '').trim()
    const catNeedle = rawCatName.toLowerCase()
    let category_id: string | null = null

    if (rawEventName && !catNeedle) {
      // Preserve quick-tracked uncategorised event transactions
      category_id = null
    } else if (catNeedle) {
      if (matchedEvent) {
        const scoped = eventCategoriesByEvent.get(matchedEvent.id) ?? []
        const scopedMatch =
          scoped.find((c) => c.type === type && c.name.trim().toLowerCase() === catNeedle) ??
          scoped.find((c) => c.name.trim().toLowerCase() === catNeedle)
        if (scopedMatch) category_id = scopedMatch.id
      }

      if (!category_id) {
        const globalMatch =
          globalCategories.find((c) => c.type === type && c.name.trim().toLowerCase() === catNeedle) ??
          globalCategories.find((c) => c.name.trim().toLowerCase() === catNeedle)
        if (globalMatch) {
          category_id = globalMatch.id
        } else if (!rawEventName) {
          category_id = othersId
        }
      }
    } else {
      category_id = othersId
    }

    validRows.push({
      user_id: userId,
      txn_date,
      type,
      amount,
      category_id,
      description,
      payment_method: r['Payment Method']?.trim() || null,
      account: r['Account']?.trim() || null,
      event_id,
      ...(pending_event_name ? { pending_event_name } : {}),
    })
  }

  const eventsToCreate: CsvEventToCreate[] = Array.from(pendingEventsMap.values()).map((ev, idx) => ({
    name: ev.name,
    start_date: ev.start_date,
    color_hex: EVENT_COLORS[(events.length + idx) % EVENT_COLORS.length],
  }))

  return { validRows, eventsToCreate, skippedDates, skippedAmounts, skippedDuplicates }
}
