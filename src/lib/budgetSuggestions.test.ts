import { describe, it, expect } from 'vitest'
import { roundCleanLimit, suggestBudgetsFromHistory } from '@/lib/budgetSuggestions'
import type { BudgetLimit, Category, Transaction } from '@/types/expense.types'

function makeCategory(id: string, name: string, main_group = 'Food', event_id: string | null = null): Category {
  return {
    id,
    user_id: 'u1',
    name,
    main_group,
    type: 'Expense',
    color_hex: '#10B981',
    is_default: true,
    event_id,
    created_at: '2026-01-01T00:00:00Z',
  }
}

function makeTxn(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 't-' + Math.random().toString(36).slice(2, 7),
    user_id: 'u1',
    category_id: 'c1',
    txn_date: '2026-09-10',
    type: 'Expense',
    amount: 1000,
    description: 'Sample',
    payment_method: 'Cash',
    account: 'Cash',
    event_id: null,
    created_at: '2026-09-10T00:00:00Z',
    category: makeCategory('c1', 'Food'),
    ...overrides,
  }
}

function makeBudget(category_id: string, monthly_limit: number): BudgetLimit {
  return {
    id: `b-${category_id}`,
    user_id: 'u1',
    category_id,
    monthly_limit,
    rollover: false,
    created_at: '2026-08-01T00:00:00Z',
  }
}

describe('roundCleanLimit', () => {
  it('rounds up cleanly according to magnitude tier', () => {
    expect(roundCleanLimit(0)).toBe(0)
    expect(roundCleanLimit(-50)).toBe(0)
    expect(roundCleanLimit(43)).toBe(50)
    expect(roundCleanLimit(91)).toBe(100)
    expect(roundCleanLimit(410)).toBe(450)
    expect(roundCleanLimit(2310)).toBe(2400)
    expect(roundCleanLimit(12100)).toBe(12500)
  })
})

describe('suggestBudgetsFromHistory', () => {
  it('computes 3-month completed average with 10% cushion and clean rounding', () => {
    const food = makeCategory('c1', 'Food', 'Food')
    const transport = makeCategory('c2', 'Transport', 'Transport')
    const txns: Transaction[] = [
      // Completed months relative to 2026-10 are 2026-07, 2026-08, 2026-09
      makeTxn({ category_id: 'c1', category: food, txn_date: '2026-07-05', amount: 3000 }),
      makeTxn({ category_id: 'c1', category: food, txn_date: '2026-08-12', amount: 3000 }),
      makeTxn({ category_id: 'c1', category: food, txn_date: '2026-09-20', amount: 3000 }),
      makeTxn({ category_id: 'c2', category: transport, txn_date: '2026-07-10', amount: 600 }),
      makeTxn({ category_id: 'c2', category: transport, txn_date: '2026-09-10', amount: 600 }),
    ]

    const suggestions = suggestBudgetsFromHistory(txns, [], { referenceMonth: '2026-10' })
    expect(suggestions).toHaveLength(2)

    expect(suggestions[0]).toMatchObject({
      category_id: 'c1',
      category_name: 'Food',
      totalSpent: 9000,
      averageMonthly: 3000,
      // 3000 * 1.10 = 3300 -> rounded to nearest 100 = 3300
      suggestedLimit: 3300,
      monthsConsidered: 3,
      monthsWithSpend: 3,
      existingLimit: null,
    })

    expect(suggestions[1]).toMatchObject({
      category_id: 'c2',
      category_name: 'Transport',
      totalSpent: 1200,
      averageMonthly: 400,
      // 400 * 1.10 = 440 -> rounded up to nearest 50 = 450
      suggestedLimit: 450,
      monthsConsidered: 3,
      monthsWithSpend: 2,
      existingLimit: null,
    })
  })

  it('adjusts monthsConsidered when user has partial history (< 3 completed months)', () => {
    const coffee = makeCategory('c2', 'Coffee', 'Coffee')
    const txns: Transaction[] = [
      makeTxn({ category_id: 'c2', category: coffee, txn_date: '2026-08-14', amount: 500 }),
      makeTxn({ category_id: 'c2', category: coffee, txn_date: '2026-09-09', amount: 700 }),
    ]

    const suggestions = suggestBudgetsFromHistory(txns, [], {
      referenceMonth: '2026-10',
      months: 3,
      cushionPct: 0,
    })

    expect(suggestions).toHaveLength(1)
    expect(suggestions[0].monthsConsidered).toBe(2)
    expect(suggestions[0].averageMonthly).toBe(600)
    expect(suggestions[0].suggestedLimit).toBe(600)
  })

  it('ignores current incomplete month, future months, income, and event-scoped categories', () => {
    const food = makeCategory('c1', 'Food', 'Food')
    const salary = { ...makeCategory('c4', 'Salary', 'Income'), type: 'Income' as const }
    const hotel = makeCategory('evc1', 'Hotel', 'Event', 'ev1')

    const txns: Transaction[] = [
      makeTxn({ category_id: 'c1', category: food, txn_date: '2026-09-15', amount: 1000 }),
      // Current month (should be ignored)
      makeTxn({ category_id: 'c1', category: food, txn_date: '2026-10-02', amount: 9000 }),
      // Future month (should be ignored)
      makeTxn({ category_id: 'c1', category: food, txn_date: '2026-11-01', amount: 9000 }),
      // Income (should be ignored)
      makeTxn({ category_id: 'c4', category: salary, type: 'Income', txn_date: '2026-09-01', amount: 50000 }),
      // Event-scoped category (should be ignored even with excludeEvents: false)
      makeTxn({ category_id: 'evc1', category: hotel, event_id: 'ev1', txn_date: '2026-09-10', amount: 5000 }),
    ]

    const suggestions = suggestBudgetsFromHistory(txns, [], {
      referenceMonth: '2026-10',
      excludeEvents: false,
      cushionPct: 0,
    })

    expect(suggestions.map((s) => s.category_id)).toEqual(['c1'])
    expect(suggestions[0].totalSpent).toBe(1000)
  })

  it('excludes event-tagged regular expenses by default and includes them when excludeEvents is false', () => {
    const food = makeCategory('c1', 'Food', 'Food')
    const txns: Transaction[] = [
      makeTxn({ category_id: 'c1', category: food, txn_date: '2026-09-05', amount: 1000, event_id: null }),
      makeTxn({ category_id: 'c1', category: food, txn_date: '2026-09-18', amount: 2500, event_id: 'ev1' }),
    ]

    const withoutEvents = suggestBudgetsFromHistory(txns, [], {
      referenceMonth: '2026-10',
      excludeEvents: true,
      cushionPct: 0,
    })
    expect(withoutEvents[0].totalSpent).toBe(1000)

    const withEvents = suggestBudgetsFromHistory(txns, [], {
      referenceMonth: '2026-10',
      excludeEvents: false,
      cushionPct: 0,
    })
    expect(withEvents[0].totalSpent).toBe(3500)
  })

  it('filters out categories that already have budgets unless includeExisting is true', () => {
    const food = makeCategory('c1', 'Food')
    const medical = makeCategory('c6', 'Medical', 'Medical')
    const txns: Transaction[] = [
      makeTxn({ category_id: 'c1', category: food, txn_date: '2026-09-10', amount: 4000 }),
      makeTxn({ category_id: 'c6', category: medical, txn_date: '2026-09-12', amount: 1500 }),
    ]
    const budgets = [makeBudget('c1', 5000)]

    const missingOnly = suggestBudgetsFromHistory(txns, budgets, { referenceMonth: '2026-10' })
    expect(missingOnly.map((s) => s.category_id)).toEqual(['c6'])

    const all = suggestBudgetsFromHistory(txns, budgets, {
      referenceMonth: '2026-10',
      includeExisting: true,
    })
    expect(all).toHaveLength(2)
    expect(all.find((s) => s.category_id === 'c1')?.existingLimit).toBe(5000)
    expect(all.find((s) => s.category_id === 'c6')?.existingLimit).toBeNull()
  })

  it('returns empty array when no completed-month expense history exists', () => {
    const txns = [makeTxn({ txn_date: '2026-10-05', amount: 500 })]
    expect(suggestBudgetsFromHistory(txns, [], { referenceMonth: '2026-10' })).toEqual([])
    expect(suggestBudgetsFromHistory([], [], { referenceMonth: '2026-10' })).toEqual([])
  })
})
