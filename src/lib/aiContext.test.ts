import { beforeEach, describe, expect, it } from 'vitest'
import {
  buildMonthlyContext,
  buildInvestmentsContext,
  buildInvestmentDeepContext,
  buildEventsContext,
  buildEventDeepContext,
  buildRecurringContext,
  buildRecurringAuditContext,
  buildHouseholdAnalyticsContext,
  buildAnomalySummary,
  buildBudgetRecommendationsSummary,
  buildGoalBaseline,
  buildDynamicChatHints,
  catBreakdown,
} from '@/lib/aiContext'
import type { HouseholdAnalyticsReport } from '@/lib/householdAnalytics'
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
    expect(ctx).not.toContain('Event spending (included in total):')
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

    expect(ctx).toContain('Event spending (included in total):')
    const section = ctx.split('Event spending (included in total):\n')[1]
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
    expect(ctx).toContain('- Expense: Weekly groceries (Food) - ৳600/weekly')
    expect(ctx).toContain('- Expense: Domain renewal (Utility) - ৳1,200/yearly')
    expect(ctx).toContain('- Income: Salary - ৳50,000/monthly')
  })

  it('omits recurring income rules when expensesOnly is true', () => {
    const rules: RecurringRule[] = [
      {
        id: 'r1',
        user_id: 'u1',
        category_id: 'c1',
        type: 'Expense',
        amount: 1000,
        description: 'Internet',
        cadence: 'Monthly',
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
        category: { ...makeCat('c2', 'Salary'), type: 'Income' },
      },
    ]

    const ctx = buildRecurringContext(rules, { expensesOnly: true })
    expect(ctx).toContain('Estimated monthly recurring expenses: ৳1,000')
    expect(ctx).not.toContain('recurring income')
    expect(ctx).not.toContain('Salary')
  })
})

describe('catBreakdown & expensesOnly monthly context', () => {
  beforeEach(() => {
    setActiveCurrency('BDT')
  })

  it('labels uncategorized event expenses with the event name', () => {
    const ev = makeEvent('ev1', 'Sylhet Trip')
    const txns = [
      makeTxn({ id: 't1', category: null, category_id: null, event_id: 'ev1', event: ev, amount: 1500 }),
      makeTxn({ id: 't2', category: null, category_id: null, event_id: null, event: null, amount: 300 }),
    ]
    expect(catBreakdown(txns)).toEqual({
      'Sylhet Trip (Event)': 1500,
      Uncategorized: 300,
    })
  })

  it('omits income and net lines when expensesOnly is true', () => {
    const txns = [
      makeTxn({ id: 't1', amount: 2000 }),
      makeTxn({ id: 't2', type: 'Income', amount: 40000, category: makeCat('c2', 'Salary') }),
    ]
    const ctx = buildMonthlyContext(txns, txns, [], '2026-11', { expensesOnly: true })
    expect(ctx).toContain('Tracking mode: Expenses only')
    expect(ctx).toContain('Total spent: ৳2,000')
    expect(ctx).not.toContain('Total income:')
    expect(ctx).not.toContain('Net:')
    expect(ctx).not.toContain(', income ')
  })
})

describe('buildAnomalySummary, buildBudgetRecommendationsSummary & buildGoalBaseline', () => {
  beforeEach(() => {
    setActiveCurrency('BDT')
  })

  it('builds anomaly summary strictly from months before selectedMonth', () => {
    const thisTxns = [
      makeTxn({ id: 't1', txn_date: '2026-11-10', amount: 3000, category: makeCat('c1', 'Food') }),
      makeTxn({ id: 't2', txn_date: '2026-11-12', amount: 900, category: makeCat('c2', 'Coffee') }),
    ]
    const allTxns = [
      makeTxn({ id: 'a1', txn_date: '2026-09-05', amount: 1000, category: makeCat('c1', 'Food') }),
      makeTxn({ id: 'a2', txn_date: '2026-10-05', amount: 2000, category: makeCat('c1', 'Food') }),
      // Future month should never leak into the baseline
      makeTxn({ id: 'f1', txn_date: '2026-12-05', amount: 99999, category: makeCat('c1', 'Food') }),
      ...thisTxns,
    ]
    const res = buildAnomalySummary(thisTxns, allTxns, '2026-11')
    expect(res.hasExpenses).toBe(true)
    expect(res.hasBaseline).toBe(true)
    expect(res.baselineMonths).toEqual(['2026-09', '2026-10'])
    expect(res.lines).toContain('Food: ৳3,000 (avg: ৳1,500, +100%)')
    expect(res.lines).toContain('Coffee: ৳900 (NEW')
  })

  it('computes budget recommendations using the full number of prior months as denominator', () => {
    const allTxns = [
      makeTxn({ id: 'm1', txn_date: '2026-08-10', amount: 3000, category: makeCat('c1', 'Food') }),
      makeTxn({ id: 'm2', txn_date: '2026-09-10', amount: 0, category: makeCat('c1', 'Food') }),
      makeTxn({ id: 'm2b', txn_date: '2026-09-12', amount: 500, category: makeCat('c2', 'Coffee') }),
      makeTxn({ id: 'm3', txn_date: '2026-10-10', amount: 0, category: makeCat('c2', 'Coffee') }),
    ]
    const res = buildBudgetRecommendationsSummary(allTxns, '2026-11')
    expect(res.hasData).toBe(true)
    expect(res.monthsUsed).toEqual(['2026-08', '2026-09', '2026-10'])
    // 3000 / 3 = 1000 (not 3000 / 1)
    expect(res.lines).toContain('Food: avg ৳1,000/month')
    expect(res.lines).toContain('Coffee: avg ৳167/month')
  })

  it('returns null from buildGoalBaseline when history is empty and excludes selectedMonth', () => {
    expect(buildGoalBaseline([], '2026-11')).toBeNull()

    const txns = [
      makeTxn({ id: 'p1', txn_date: '2026-09-01', type: 'Income', amount: 40000 }),
      makeTxn({ id: 'p2', txn_date: '2026-09-05', type: 'Expense', amount: 20000 }),
      makeTxn({ id: 'p3', txn_date: '2026-10-01', type: 'Income', amount: 50000 }),
      makeTxn({ id: 'p4', txn_date: '2026-10-05', type: 'Expense', amount: 24000 }),
      makeTxn({ id: 'c1', txn_date: '2026-11-02', type: 'Expense', amount: 1000 }),
    ]
    const baseline = buildGoalBaseline(txns, '2026-11')
    expect(baseline).not.toBeNull()
    expect(baseline!.baselineMonths).toEqual(['2026-09', '2026-10'])
    expect(baseline!.avgIncome).toBe(45000)
    expect(baseline!.avgExpense).toBe(22000)
  })
})

describe('deep context builders & dynamic chat hints', () => {
  beforeEach(() => {
    setActiveCurrency('BDT')
  })

  it('builds investment, event, recurring audit, and household analytics contexts', () => {
    const inv: Investment = makeInvestment({
      id: 'inv1',
      name: 'Savings Bond',
      category: 'Savings Bond',
      committed_amount: 50000,
      end_date: '2026-12-30',
      market_value: null,
    })
    const invCtx = buildInvestmentDeepContext([inv], '2026-12-15')
    expect(invCtx).toContain('Portfolio summary:')
    expect(invCtx).toContain('Allocation by category:')
    expect(invCtx).toContain('Savings Bond')
    expect(invCtx).toContain('in 15d')

    const ev: FinEvent = { ...makeEvent('ev1', "Cox's Bazar"), budget: 15000, end_date: '2026-12-20' }
    const evTxns = [
      makeTxn({ id: 'et1', txn_date: '2026-11-02', amount: 9000, event_id: 'ev1', event: ev }),
      makeTxn({ id: 'et2', txn_date: '2026-11-03', type: 'Income', amount: 2000, event_id: 'ev1', event: ev }),
    ]
    const evCtx = buildEventDeepContext([ev], evTxns, '2026-11-10', 'ev1')
    expect(evCtx).toContain("Cox's Bazar [active]")
    expect(evCtx).toContain('Gross spent: ৳9,000')
    expect(evCtx).toContain('Net cost: ৳7,000')
    expect(evCtx).toContain('Burn rate:')

    const rules: RecurringRule[] = [
      {
        id: 'r1',
        user_id: 'u1',
        category_id: 'c1',
        type: 'Expense',
        amount: 2000,
        description: 'Gym',
        cadence: 'Monthly',
        start_date: '2026-01-01',
        end_date: null,
        payment_method: null,
        account: null,
        is_active: true,
        last_materialized_date: null,
        created_at: '',
        category: makeCat('c1', 'Health'),
      },
    ]
    const repeatedTxns = [
      makeTxn({ id: 'd1', txn_date: '2026-09-01', amount: 800, description: 'Netflix', category: makeCat('c9', 'Entertainment'), category_id: 'c9' }),
      makeTxn({ id: 'd2', txn_date: '2026-10-01', amount: 800, description: 'Netflix', category: makeCat('c9', 'Entertainment'), category_id: 'c9' }),
      makeTxn({ id: 'd3', txn_date: '2026-11-01', amount: 800, description: 'Netflix', category: makeCat('c9', 'Entertainment'), category_id: 'c9' }),
    ]
    const recCtx = buildRecurringAuditContext(rules, repeatedTxns, '2026-11-15')
    expect(recCtx).toContain('Scheduled recurring rules:')
    expect(recCtx).toContain('Monthly fixed expenses: ৳2,000')
    expect(recCtx).toContain('Netflix')

    const hhReport: HouseholdAnalyticsReport = {
      household: {
        id: 'h1',
        name: 'Flat 4B',
        currency: 'BDT',
        colorHex: '#4FA981',
        status: 'active',
        description: null,
        monthlyBudget: 20000,
      },
      period: { from: '2026-11-01', to: '2026-11-30', label: 'November 2026' },
      kpis: {
        totalSpend: 12000,
        expenseCount: 4,
        avgMonthlySpend: 12000,
        activeMonths: 1,
        verifiedSettledVolume: 4000,
        verifiedSettlementCount: 1,
        outstandingDebt: 2000,
        monthlyBudget: 20000,
        budgetUtilizationPct: 60,
      },
      monthlyTrend: [{ month: '2026-11', label: 'Nov 26', totalSpend: 12000, verifiedSettled: 4000, expenseCount: 4 }],
      categories: [{ name: 'Groceries', amount: 8000, count: 2, pct: 66.7, color: '#4FA981' }],
      paymentMethods: [],
      members: [
        { memberId: 'm1', name: 'Istiak', role: 'owner', status: 'active', colorHex: '#4FA981', paid: 8000, fairShare: 6000, netInPeriod: 2000, verifiedBalanceAllTime: 2000 },
      ],
      settlementInstructions: [],
      filteredExpenses: [],
      filteredSettlements: [],
    }
    const hhCtx = buildHouseholdAnalyticsContext(hhReport, 'BDT')
    expect(hhCtx).toContain('Household: Flat 4B (November 2026, currency: BDT)')
    expect(hhCtx).toContain('Groceries: ৳8,000 (66.7%')
    expect(hhCtx).toContain('Istiak: paid ৳8,000, fair share ৳6,000, net +৳2,000')
  })

  it('generates data-aware chat starter hints', () => {
    const hints = buildDynamicChatHints({
      thisTxns: [makeTxn({ id: 't1', amount: 5000, category: makeCat('c1', 'Food') })],
      budgets: [{ category_id: 'c1', monthly_limit: 3000, category: { name: 'Food' } }],
      investments: [makeInvestment()],
      events: [makeEvent('ev1', 'Wedding')],
      persons: [],
      recurringRules: [],
      excludeEvents: false,
      expensesOnly: false,
    })
    expect(hints).toHaveLength(4)
    expect(hints[0]).toBe('Why am I over budget on Food?')
    expect(hints).toContain('How is my Wedding budget tracking?')
    expect(hints).toContain('How is my investment portfolio performing?')
  })
})
