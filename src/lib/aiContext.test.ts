import { beforeEach, describe, expect, it } from 'vitest'
import { buildMonthlyContext } from '@/lib/aiContext'
import { setActiveCurrency } from '@/lib/utils'
import type { Category, Transaction } from '@/types/expense.types'
import type { FinEvent } from '@/types/event.types'

const makeCat = (id: string, name: string): Category => ({
  id,
  user_id: 'u1',
  name,
  main_group: name,
  type: 'Expense',
  color_hex: '#4FA981',
  is_default: true,
  created_at: '',
})

const makeEvent = (id: string, name: string): FinEvent => ({
  id,
  user_id: 'u1',
  name,
  description: null,
  color_hex: '#0EA5E9',
  start_date: '2026-11-01',
  end_date: null,
  budget: null,
  status: 'active',
  created_at: '',
})

const makeTxn = (over: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  user_id: 'u1',
  category_id: 'c1',
  txn_date: '2026-11-10',
  type: 'Expense',
  amount: 500,
  description: null,
  payment_method: 'Cash',
  account: 'Cash',
  event_id: null,
  created_at: '',
  category: makeCat('c1', 'Food'),
  event: null,
  ...over,
})

describe('buildMonthlyContext', () => {
  beforeEach(() => {
    setActiveCurrency('BDT')
  })

  it('omits the Event spending section when no event-tagged expenses are present', () => {
    const thisTxns = [
      makeTxn({ id: 't1', amount: 1200 }),
      makeTxn({ id: 't2', type: 'Income', amount: 40000, category: makeCat('c2', 'Salary') }),
    ]
    const ctx = buildMonthlyContext(
      thisTxns,
      thisTxns,
      [{ category_id: 'c1', monthly_limit: 3000, category: { name: 'Food' } }],
      '2026-11',
    )

    expect(ctx).toContain('Month: 2026-11')
    expect(ctx).toContain('Total spent: ৳1,200')
    expect(ctx).toContain('Total income: ৳40,000')
    expect(ctx).toContain('Food: budget ৳3,000, spent ৳1,200 (40%)')
    expect(ctx).not.toContain('Event spending:')
  })

  it('appends Event spending sorted by total when event-tagged expenses exist', () => {
    const cox = makeEvent('ev1', "Cox's Bazar Trip")
    const wedding = makeEvent('ev2', "Cousin's Wedding")
    const thisTxns = [
      makeTxn({ id: 't1', amount: 1000 }),
      makeTxn({ id: 't2', amount: 2450, event_id: 'ev1', event: cox }),
      makeTxn({ id: 't3', amount: 4200, event_id: 'ev1', event: cox }),
      makeTxn({ id: 't4', amount: 3500, event_id: 'ev2', event: wedding }),
      makeTxn({ id: 't5', amount: 800, event_id: 'ev3', event: null }),
      makeTxn({ id: 't6', type: 'Income', amount: 5000, event_id: 'ev2', event: wedding }),
    ]

    const ctx = buildMonthlyContext(thisTxns, thisTxns, [], '2026-11')

    expect(ctx).toContain('Event spending:')
    const section = ctx.split('Event spending:\n')[1]
    expect(section).toBe(
      "  Cox's Bazar Trip: ৳6,650\n  Cousin's Wedding: ৳3,500\n  Event: ৳800",
    )
  })
})
