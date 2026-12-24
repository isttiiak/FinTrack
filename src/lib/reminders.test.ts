import { beforeEach, describe, expect, it } from 'vitest'
import { buildLedgerNudgeText, buildReminders, dueLabel, unpaidByEntry, whatsAppNumber } from '@/lib/reminders'
import { setActiveCurrency } from '@/lib/utils'
import type { LedgerPayment, PersonLedger, PersonWithLedgers } from '@/types/ledger.types'
import type { RecurringRule } from '@/types/recurring.types'

const today = new Date(2026, 11, 25)
const entry = (id: string, total_amount: number, due_date: string | null, ledger_type: 'Lent' | 'Debt' = 'Lent') =>
  ({ id, total_amount, due_date, ledger_type, start_date: '2026-11-01' }) as PersonLedger
const pay = (amount: number, ledger_type: 'Lent' | 'Debt' = 'Lent') => ({ amount, ledger_type }) as LedgerPayment
const person = (ledgers: PersonLedger[], payments: LedgerPayment[] = []) =>
  ({ id: 'p1', name: 'Rahim', ledgers, payments }) as unknown as PersonWithLedgers
const rule = (over: Partial<RecurringRule>) =>
  ({ id: 'r1', type: 'Expense', amount: 1200, description: 'Internet', cadence: 'Monthly', start_date: '2026-01-27', end_date: null, is_active: true, ...over }) as RecurringRule

describe('reminders', () => {
  beforeEach(() => setActiveCurrency('BDT'))

  it('labels due dates', () => {
    expect(['2026-12-24', '2026-12-20', '2026-12-25', '2026-12-26', '2026-12-30', '2027-02-01'].map((d) => dueLabel(d, '2026-12-25')))
      .toEqual(['Overdue by 1 day', 'Overdue by 5 days', 'Due today', 'Due tomorrow', 'Due in 5 days', 'Due 01 Feb 2027'])
  })

  it('uses payments on the earliest due date first', () => {
    const rows = unpaidByEntry(person([entry('none', 100, null), entry('late', 100, '2027-01-10'), entry('early', 100, '2026-12-01')], [pay(150), pay(999, 'Debt')]), 'Lent')
    expect(rows.map((r) => [r.entry.id, r.unpaid])).toEqual([['early', 0], ['late', 50], ['none', 100]])
  })

  it('lists what is overdue or coming up, soonest first', () => {
    const list = buildReminders({
      today,
      rules: [rule({}), rule({ id: 'far', start_date: '2026-01-10' }), rule({ id: 'off', is_active: false }), rule({ id: 'pay', type: 'Income' })],
      persons: [person([entry('a', 500, '2026-12-20'), entry('b', 700, '2026-12-28', 'Debt'), entry('c', 900, '2027-03-01'), entry('d', 50, null)])],
    })
    expect(list.map((r) => [r.kind, r.title, r.detail, r.overdue])).toEqual([
      ['lent', 'Rahim owes you', 'Overdue by 5 days · ৳500', true],
      ['bill', 'Internet', 'Due in 2 days · ৳1,200', false],
      ['debt', 'You owe Rahim', 'Due in 3 days · ৳700', false],
    ])
  })

  it('drops an entry once it is paid', () => {
    expect(buildReminders({ today, rules: [], persons: [person([entry('a', 500, '2026-12-20')], [pay(500)])] })).toEqual([])
  })

  it('writes a reminder and prepares the phone number', () => {
    expect(buildLedgerNudgeText('Rahim', 500, '2026-12-20', '2026-12-25')).toBe(
      'Hi Rahim, a quick reminder about the ৳500 I lent you. It was due on 20 Dec 2026. Let me know when you can. Thank you!')
    expect(['01712-345678', '+880 1712 345678', '+44 7700 900123', '0044 7700 900123', '07700 900123', null].map(whatsAppNumber))
      .toEqual(['8801712345678', '8801712345678', '447700900123', '447700900123', '', ''])
  })
})
