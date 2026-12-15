import { beforeEach, describe, expect, it } from 'vitest'
import {
  buildMonthlyContext,
  buildInvestmentsContext,
  buildEventsContext,
  buildRecurringContext,
} from '@/lib/aiContext'
import { setActiveCurrency } from '@/lib/utils'
import type { Category, Transaction } from '@/types/expense.types'
import type { FinEvent } from '@/types/event.types'
import type { Investment } from '@/types/investment.types'
import type { RecurringRule } from '@/types/recurring.types'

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

  it('surfaces rollover carryover on budget lines only when positive', () => {
    const thisTxns = [makeTxn({ id: 't1', amount: 1500 })]
    const ctx = buildMonthlyContext(
      thisTxns,
      thisTxns,
      [
        { category_id: 'c1', monthly_limit: 4000, carryover: 1000, category: { name: 'Food' } },
        { category_id: 'c2', monthly_limit: 2000, carryover: 0, category: { name: 'Coffee' } },
      ],
      '2026-11',
    )

    expect(ctx).toContain('Food: budget ৳4,000 (incl. ৳1,000 rollover), spent ৳1,500 (38%)')
    expect(ctx).toContain('Coffee: budget ৳2,000, spent ৳0 (0%)')
  })
})

const makeInvestment = (over: Partial<Investment> = {}): Investment => ({
  id: 'inv1',
  user_id: 'u1',
  name: 'City Bank FD',
  category: 'Fixed Deposit',
  company_name: null,
  committed_amount: 100000,
  start_date: '2026-01-01',
  end_date: null,
  market_value: null,
  doc_link: null,
  notes: null,
  created_at: '',
  payments: [],
  returns: [],
  ...over,
})

describe('buildInvestmentsContext', () => {
  beforeEach(() => {
    setActiveCurrency('BDT')
  })

  it('returns empty string when there are no investments', () => {
    expect(buildInvestmentsContext([])).toBe('')
  })

  it('summarizes active count, invested, current value, returns, and overall ROI', () => {
    const investments: Investment[] = [
      makeInvestment({
        id: 'inv1',
        name: 'Index Fund',
        category: 'Stocks',
        committed_amount: 50000,
        market_value: 62000,
        payments: [
          {
            id: 'p1',
            investment_id: 'inv1',
            user_id: 'u1',
            amount: 50000,
            payment_date: '2026-02-01',
            payment_method: null,
            account: null,
            notes: null,
            created_at: '',
          },
        ],
        returns: [
          {
            id: 'r1',
            investment_id: 'inv1',
            user_id: 'u1',
            amount: 3000,
            return_date: '2026-08-01',
            return_type: 'Dividend',
            payment_method: null,
            account: null,
            notes: null,
            created_at: '',
          },
        ],
      }),
      makeInvestment({
        id: 'inv2',
        name: 'Closed Venture',
        category: 'Shared Business',
        committed_amount: 20000,
        market_value: 0,
        returns: [
          {
            id: 'r2',
            investment_id: 'inv2',
            user_id: 'u1',
            amount: 25000,
            return_date: '2026-06-01',
            return_type: 'Capital Return',
            payment_method: null,
            account: null,
            notes: null,
            created_at: '',
          },
        ],
      }),
    ]

    const ctx = buildInvestmentsContext(investments)
    expect(ctx).toContain('Active investments: 1 of 2')
    expect(ctx).toContain('Total invested: ৳70,000, Current value: ৳62,000, Realized returns: ৳28,000')
    expect(ctx).toContain('Overall P&L: +৳20,000 (+28.6% ROI)')
    expect(ctx).toContain('Index Fund (Stocks): invested ৳50,000, current ৳62,000, returned ৳3,000, P&L +৳15,000')
    expect(ctx).toContain('Closed Venture (Shared Business): invested ৳20,000, current ৳0, returned ৳25,000, P&L +৳5,000')
  })
})

describe('buildEventsContext', () => {
  beforeEach(() => {
    setActiveCurrency('BDT')
  })

  it('returns empty string when no active events exist', () => {
    const completed = { ...makeEvent('ev1', 'Past Trip'), status: 'completed' as const }
    expect(buildEventsContext([completed], [])).toBe('')
    expect(buildEventsContext([], [])).toBe('')
  })

  it('formats active events with budgets, no-budget fallback, and net contributions', () => {
    const trip: FinEvent = { ...makeEvent('ev1', "Cox's Bazar"), budget: 20000 }
    const wedding: FinEvent = { ...makeEvent('ev2', 'Wedding'), budget: null }
    const txns = [
      makeTxn({ id: 't1', amount: 12000, event_id: 'ev1', event: trip }),
      makeTxn({ id: 't2', type: 'Income', amount: 4000, event_id: 'ev1', event: trip }),
      makeTxn({ id: 't3', amount: 5000, event_id: 'ev2', event: wedding }),
    ]

    const ctx = buildEventsContext([trip, wedding], txns)
    expect(ctx).toContain("Cox's Bazar: spent ৳12,000 of ৳20,000 budget (60%), net ৳8,000 after ৳4,000 contributions")
    expect(ctx).toContain('Wedding: spent ৳5,000 (no budget set)')
  })
})

describe('buildRecurringContext', () => {
  beforeEach(() => {
    setActiveCurrency('BDT')
  })

  it('returns empty string when no active rules exist', () => {
    const inactive: RecurringRule = {
      id: 'r1',
      user_id: 'u1',
      category_id: 'c1',
      type: 'Expense',
      amount: 1000,
      description: 'Gym',
      cadence: 'Monthly',
      start_date: '2026-01-01',
      end_date: null,
      payment_method: null,
      account: null,
      is_active: false,
      last_materialized_date: null,
      created_at: '',
      category: makeCat('c1', 'Health'),
    }
    expect(buildRecurringContext([])).toBe('')
    expect(buildRecurringContext([inactive])).toBe('')
  })

  it('computes monthly equivalents across Weekly, Monthly, and Yearly rules', () => {
    const rules: RecurringRule[] = [
      {
        id: 'r1',
        user_id: 'u1',
        category_id: 'c1',
        type: 'Expense',
        amount: 1200,
        description: 'Domain renewal',
        cadence: 'Yearly',
        start_date: '2026-01-01',
        end_date: null,
        payment_method: null,
        account: null,
        is_active: true,
        last_materialized_date: null,
        created_at: '',
        category: makeCat('c1', 'Utility'),
      },
      {
        id: 'r2',
        user_id: 'u1',
        category_id: 'c2',
        type: 'Expense',
        amount: 600,
        description: 'Weekly groceries',
        cadence: 'Weekly',
        start_date: '2026-01-01',
        end_date: null,
        payment_method: null,
        account: null,
        is_active: true,
        last_materialized_date: null,
        created_at: '',
        category: makeCat('c2', 'Food'),
      },
      {
        id: 'r3',
        user_id: 'u1',
        category_id: 'c3',
        type: 'Income',
        amount: 50000,
        description: 'Salary',
        cadence: 'Monthly',
        start_date: '2026-01-01',
        end_date: null,
        payment_method: null,
        account: null,
        is_active: true,
        last_materialized_date: null,
        created_at: '',
        category: { ...makeCat('c3', 'Salary'), type: 'Income' },
      },
    ]

    const ctx = buildRecurringContext(rules)
    // Weekly 600 * (52/12) = 2600 + Yearly 1200/12 = 100 => 2700
    expect(ctx).toContain('Estimated monthly recurring expenses: ৳2,700')
    expect(ctx).toContain('Estimated monthly recurring income: ৳50,000')
    expect(ctx).toContain('- Expense: Weekly groceries (Food) — ৳600/weekly')
    expect(ctx).toContain('- Expense: Domain renewal (Utility) — ৳1,200/yearly')
    expect(ctx).toContain('- Income: Salary — ৳50,000/monthly')
  })
})
