import { describe, expect, it } from 'vitest'
import type { FinEvent } from '@/types/event.types'
import type { Category, Transaction } from '@/types/expense.types'
import { computeEventSummary, formatEventDateRange, splitMonthlySpend } from './events'

const baseEvent: FinEvent = {
  id: 'ev-1',
  user_id: 'u1',
  name: "Cox's Bazar Trip",
  description: null,
  color_hex: '#0EA5E9',
  start_date: '2026-11-28',
  end_date: '2026-12-02',
  budget: 10000,
  status: 'active',
  created_at: '2026-11-28T00:00:00Z',
}

function makeCat(id: string, name: string, color_hex: string): Category {
  return {
    id,
    user_id: 'u1',
    name,
    main_group: name,
    type: 'Expense',
    color_hex,
    is_default: true,
    created_at: '',
  }
}

function makeTxn(overrides: Partial<Transaction>): Transaction {
  return {
    id: 't1',
    user_id: 'u1',
    category_id: 'c1',
    txn_date: '2026-11-29',
    type: 'Expense',
    amount: 100,
    description: null,
    payment_method: 'Cash',
    account: 'Cash',
    event_id: null,
    created_at: '',
    category: makeCat('c1', 'Food', '#F97316'),
    ...overrides,
  }
}

describe('computeEventSummary', () => {
  it('handles an event with no matching transactions', () => {
    const otherTxn = makeTxn({ id: 't-other', event_id: 'ev-2', amount: 500 })
    const summary = computeEventSummary(baseEvent, [otherTxn])
    expect(summary).toEqual({
      totalSpent: 0,
      totalIncome: 0,
      netSpent: 0,
      transactionCount: 0,
      expenseCount: 0,
      incomeCount: 0,
      avgExpense: 0,
      categoryBreakdown: [],
      budgetUsedPct: 0,
      budgetRemaining: 10000,
      isOverBudget: false,
      durationDays: 5,
      monthsSpanned: [],
    })
  })

  it('aggregates expenses, income, categories, and multi-month spans', () => {
    const foodCat = makeCat('c1', 'Food', '#F97316')
    const travelCat = makeCat('c2', 'Transport', '#6C63FF')
    const txns: Transaction[] = [
      makeTxn({ id: 't1', event_id: 'ev-1', amount: 3000, txn_date: '2026-11-29', category: travelCat }),
      makeTxn({ id: 't2', event_id: 'ev-1', amount: 1500, txn_date: '2026-12-01', category: foodCat }),
      makeTxn({ id: 't3', event_id: 'ev-1', amount: 500, txn_date: '2026-12-01', category: foodCat }),
      makeTxn({ id: 't4', event_id: 'ev-1', type: 'Income', amount: 1000, txn_date: '2026-12-02', category: null }),
    ]

    const summary = computeEventSummary(baseEvent, txns)
    expect(summary.totalSpent).toBe(5000)
    expect(summary.totalIncome).toBe(1000)
    expect(summary.netSpent).toBe(4000)
    expect(summary.transactionCount).toBe(4)
    expect(summary.expenseCount).toBe(3)
    expect(summary.incomeCount).toBe(1)
    expect(summary.avgExpense).toBe(1666.67)
    expect(summary.budgetUsedPct).toBe(50)
    expect(summary.budgetRemaining).toBe(5000)
    expect(summary.isOverBudget).toBe(false)
    expect(summary.monthsSpanned).toEqual(['2026-11', '2026-12'])
    expect(summary.categoryBreakdown).toEqual([
      { name: 'Transport', color: '#6C63FF', amount: 3000, pct: 60 },
      { name: 'Food', color: '#F97316', amount: 2000, pct: 40 },
    ])
  })

  it('handles over-budget and null-budget events', () => {
    const txns = [makeTxn({ event_id: 'ev-1', amount: 12500 })]
    const over = computeEventSummary(baseEvent, txns)
    expect(over.isOverBudget).toBe(true)
    expect(over.budgetRemaining).toBe(-2500)
    expect(over.budgetUsedPct).toBe(125)

    const noBudget = computeEventSummary({ ...baseEvent, budget: null, end_date: null }, txns)
    expect(noBudget.budgetUsedPct).toBeNull()
    expect(noBudget.budgetRemaining).toBeNull()
    expect(noBudget.isOverBudget).toBe(false)
    expect(noBudget.durationDays).toBeNull()
  })

  it('groups quick-tracked uncategorised event expenses under General with event color', () => {
    const txns: Transaction[] = [
      makeTxn({ id: 't1', event_id: 'ev-1', amount: 600, category_id: null, category: null }),
      makeTxn({ id: 't2', event_id: 'ev-1', amount: 400, category: makeCat('c1', 'Food', '#F97316') }),
    ]
    const summary = computeEventSummary(baseEvent, txns)
    expect(summary.categoryBreakdown).toEqual([
      { name: 'General', color: baseEvent.color_hex, amount: 600, pct: 60 },
      { name: 'Food', color: '#F97316', amount: 400, pct: 40 },
    ])
  })

  it('tracks multiple contributions, round2 precision, surplus netSpent, and gross-spend budget metrics', () => {
    const txns: Transaction[] = [
      makeTxn({ id: 'e1', event_id: 'ev-1', type: 'Expense', amount: 1200.1 }),
      makeTxn({ id: 'e2', event_id: 'ev-1', type: 'Expense', amount: 799.9 }),
      makeTxn({ id: 'i1', event_id: 'ev-1', type: 'Income', amount: 1500.25, category: null }),
      makeTxn({ id: 'i2', event_id: 'ev-1', type: 'Income', amount: 999.75, category: null }),
    ]
    const summary = computeEventSummary({ ...baseEvent, budget: 1500 }, txns)
    expect(summary.totalSpent).toBe(2000)
    expect(summary.totalIncome).toBe(2500)
    expect(summary.netSpent).toBe(-500)
    expect(summary.expenseCount).toBe(2)
    expect(summary.incomeCount).toBe(2)
    expect(summary.transactionCount).toBe(4)
    // Budget comparison stays based on gross spend
    expect(summary.isOverBudget).toBe(true)
    expect(summary.budgetRemaining).toBe(-500)
    expect(summary.budgetUsedPct).toBeCloseTo(133.3333, 3)
  })
})

describe('splitMonthlySpend', () => {
  it('separates regular expenses from event expenses and ignores income', () => {
    const txns: Transaction[] = [
      makeTxn({ id: 't1', amount: 400, event_id: null }),
      makeTxn({ id: 't2', amount: 600, event_id: 'ev-1' }),
      makeTxn({ id: 't3', amount: 250, event_id: 'ev-2' }),
      makeTxn({ id: 't4', type: 'Income', amount: 5000, event_id: 'ev-1' }),
    ]

    expect(splitMonthlySpend(txns)).toEqual({
      totalExpense: 1250,
      regularExpense: 400,
      eventExpense: 850,
      eventTxnCount: 2,
    })
  })
})

describe('formatEventDateRange', () => {
  it('formats ongoing, single-day, same-year, and cross-year ranges', () => {
    expect(formatEventDateRange('2026-12-01', null)).toBe('Since 01 Dec 2026')
    expect(formatEventDateRange('2026-12-01', '2026-12-01')).toBe('01 Dec 2026')
    expect(formatEventDateRange('2026-11-28', '2026-12-02')).toBe('28 Nov – 02 Dec 2026')
    expect(formatEventDateRange('2026-12-30', '2027-01-02')).toBe('30 Dec 2026 – 02 Jan 2027')
  })
})
