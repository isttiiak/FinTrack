import { generateOccurrences } from '@/lib/recurring'
import { formatCurrency, formatDate, parseDate, round2, toISODateString } from '@/lib/utils'
import type { PersonLedger, PersonWithLedgers } from '@/types/ledger.types'
import type { RecurringRule } from '@/types/recurring.types'
import type { LedgerType } from '@/lib/constants'

export type DueState = 'overdue' | 'today' | 'soon' | 'later'

const LEDGER_SOON_DAYS = 7
const BILL_SOON_DAYS = 3

function daysBetween(fromISO: string, toISO: string): number {
  // Rounded, because a daylight-saving change makes one day 23 or 25 hours
  return Math.round((parseDate(toISO).getTime() - parseDate(fromISO).getTime()) / 86_400_000)
}

export function dueState(dueISO: string, todayISO: string): DueState {
  const days = daysBetween(todayISO, dueISO)
  if (days < 0) return 'overdue'
  if (days === 0) return 'today'
  return days <= LEDGER_SOON_DAYS ? 'soon' : 'later'
}

export function dueLabel(dueISO: string, todayISO: string): string {
  const days = daysBetween(todayISO, dueISO)
  if (days < 0) return `Overdue by ${-days} day${days === -1 ? '' : 's'}`
  if (days === 0) return 'Due today'
  if (days === 1) return 'Due tomorrow'
  return days <= LEDGER_SOON_DAYS ? `Due in ${days} days` : `Due ${formatDate(dueISO)}`
}

// Payments belong to the person, not to one entry, so they are taken to clear
// the oldest due date first. Entries without a due date are cleared last.
export function unpaidByEntry(
  person: Pick<PersonWithLedgers, 'ledgers' | 'payments'>,
  type: LedgerType,
): { entry: PersonLedger; unpaid: number }[] {
  let paid = person.payments.filter((p) => p.ledger_type === type).reduce((s, p) => s + p.amount, 0)
  return person.ledgers
    .filter((l) => l.ledger_type === type)
    .sort((a, b) =>
      (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || a.start_date.localeCompare(b.start_date))
    .map((entry) => {
      const covered = Math.min(paid, entry.total_amount)
      paid = round2(paid - covered)
      return { entry, unpaid: round2(entry.total_amount - covered) }
    })
}

export interface Reminder {
  id: string
  kind: 'bill' | 'lent' | 'debt'
  title: string
  detail: string
  date: string
  overdue: boolean
  personId?: string
}

// What needs attention now: bills due in the next few days, and lent or debt
// amounts that are overdue or due within a week. Soonest first.
export function buildReminders(input: {
  today: Date
  rules: RecurringRule[]
  persons: PersonWithLedgers[]
}): Reminder[] {
  const todayISO = toISODateString(input.today)
  const start = parseDate(todayISO)
  const billsUntil = new Date(start.getFullYear(), start.getMonth(), start.getDate() + BILL_SOON_DAYS)
  const reminders: Reminder[] = []

  for (const rule of input.rules) {
    if (!rule.is_active || rule.type !== 'Expense') continue
    const next = generateOccurrences(rule, start, billsUntil)[0]
    if (!next) continue
    reminders.push({
      id: `bill-${rule.id}-${next}`,
      kind: 'bill',
      title: rule.description || rule.category?.name || 'Recurring bill',
      detail: `${dueLabel(next, todayISO)} · ${formatCurrency(rule.amount)}`,
      date: next,
      overdue: false,
    })
  }

  for (const person of input.persons) {
    for (const type of ['Lent', 'Debt'] as const) {
      for (const { entry, unpaid } of unpaidByEntry(person, type)) {
        if (!entry.due_date || unpaid <= 0) continue
        const state = dueState(entry.due_date, todayISO)
        if (state === 'later') continue
        reminders.push({
          id: `ledger-${entry.id}-${entry.due_date}`,
          kind: type === 'Lent' ? 'lent' : 'debt',
          title: type === 'Lent' ? `${person.name} owes you` : `You owe ${person.name}`,
          detail: `${dueLabel(entry.due_date, todayISO)} · ${formatCurrency(unpaid)}`,
          date: entry.due_date,
          overdue: state === 'overdue',
          personId: person.id,
        })
      }
    }
  }

  return reminders.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title))
}

// A friendly message for someone who owes the user money
export function buildLedgerNudgeText(name: string, amount: number, dueISO: string | null, todayISO: string): string {
  const due = !dueISO ? '' : dueISO < todayISO ? ` It was due on ${formatDate(dueISO)}.` : ` It is due on ${formatDate(dueISO)}.`
  return `Hi ${name}, a quick reminder about the ${formatCurrency(amount)} I lent you.${due} Let me know when you can. Thank you!`
}

// wa.me needs the number with its country code. A local Bangladeshi number gets
// 880; any other number without a code is left out, so WhatsApp asks who to send to.
export function whatsAppNumber(phone: string | null | undefined): string {
  const raw = (phone ?? '').trim()
  const digits = raw.replace(/\D/g, '')
  if (/^01\d{9}$/.test(digits)) return `88${digits}`
  if (/^8801\d{9}$/.test(digits)) return digits
  if (raw.startsWith('+')) return digits
  return raw.startsWith('00') ? digits.slice(2) : ''
}
