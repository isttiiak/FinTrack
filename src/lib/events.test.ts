import { describe, expect, it } from 'vitest'
import type { FinEvent } from '@/types/event.types'
import type { Category, Transaction } from '@/types/expense.types'
import {
  computeEventBurnMetrics,
  computeEventSummary,
  defaultEventTxnDate,
  EVENT_COLORS,
  formatEventDateRange,
  getEventBudgetAlertLevel,
  pickNextEventCategoryColor,
  safeEventColor,
  sortEventList,
  splitMonthlySpend,
  suggestedEventEndDate,
} from './events'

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
  it('assigns distinct fallback colors for null-color categories while keeping General on event color', () => {
    const nullCatA = { ...makeCat('c-a', 'Food', '#F97316'), color_hex: null }
    const nullCatB = { ...makeCat('c-b', 'Transport', '#6C63FF'), color_hex: null }
    const txns: Transaction[] = [
      makeTxn({ id: 't1', event_id: 'ev-1', amount: 3000, category: nullCatA }),
      makeTxn({ id: 't2', event_id: 'ev-1', amount: 2000, category: nullCatB }),
      makeTxn({ id: 't3', event_id: 'ev-1', amount: 1000, category_id: null, category: null }),
    ]
    const summary = computeEventSummary(baseEvent, txns)
    const [food, transport, general] = summary.categoryBreakdown
    expect(general.name).toBe('General')
    expect(general.color).toBe(baseEvent.color_hex)
    expect(food.color).toMatch(/^#[0-9A-Fa-f]{6}$/)
    expect(transport.color).toMatch(/^#[0-9A-Fa-f]{6}$/)
    expect(food.color).not.toBe(transport.color)
    expect(food.color).not.toBe(baseEvent.color_hex)
    expect(transport.color).not.toBe(baseEvent.color_hex)
  })

  it('coerces numeric-string amounts and budgets safely and ignores invalid amounts', () => {
    const txns = [
      makeTxn({ id: 't1', event_id: 'ev-1', amount: '1250.50' as unknown as number }),
      makeTxn({ id: 't2', event_id: 'ev-1', type: 'Income', amount: '250.50' as unknown as number }),
      makeTxn({ id: 't3', event_id: 'ev-1', amount: Number.NaN }),
      makeTxn({ id: 't4', event_id: 'ev-1', amount: 0 }),
    ]
    const summary = computeEventSummary({ ...baseEvent, budget: '1000' as unknown as number }, txns)
    expect(summary.totalSpent).toBe(1250.5)
    expect(summary.totalIncome).toBe(250.5)
    expect(summary.netSpent).toBe(1000)
    expect(summary.transactionCount).toBe(2)
    expect(summary.expenseCount).toBe(1)
    expect(summary.incomeCount).toBe(1)
    expect(summary.isOverBudget).toBe(true)
    expect(summary.budgetRemaining).toBe(-250.5)
    expect(summary.budgetUsedPct).toBeCloseTo(125.05, 2)
  })
})

describe('safeEventColor / pickNextEventCategoryColor', () => {
  it('validates 6-digit hex colors and falls back safely', () => {
    expect(safeEventColor('#0EA5E9')).toBe('#0EA5E9')
    expect(safeEventColor('#abc')).toBe(EVENT_COLORS[0])
    expect(safeEventColor('red; background:url(x)')).toBe(EVENT_COLORS[0])
    expect(safeEventColor(null)).toBe(EVENT_COLORS[0])
  })

  it('picks distinct chart colors avoiding the event color and already-used category colors', () => {
    const first = pickNextEventCategoryColor([], '#4FA981')
    expect(first).not.toBe('#4FA981')
    const second = pickNextEventCategoryColor([{ color_hex: first }], '#4FA981')
    expect(second).not.toBe(first)
    expect(second).not.toBe('#4FA981')
  })
})

describe('splitMonthlySpend', () => {
  it('separates regular expenses from event expenses and ignores income', () => {
    const txns: Transaction[] = [
      makeTxn({ id: 't1', amount: 400, event_id: null }),
      makeTxn({ id: 't2', amount: 600, event_id: 'ev-1' }),
      makeTxn({ id: 't3', amount: '250.25' as unknown as number, event_id: 'ev-2' }),
      makeTxn({ id: 't4', type: 'Income', amount: 5000, event_id: 'ev-1' }),
      makeTxn({ id: 't5', amount: -50, event_id: 'ev-1' }),
    ]

    expect(splitMonthlySpend(txns)).toEqual({
      totalExpense: 1250.25,
      regularExpense: 400,
      eventExpense: 850.25,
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

describe('defaultEventTxnDate / suggestedEventEndDate', () => {
  it('clamps default txn date to event end_date when today is after a past event window', () => {
    expect(defaultEventTxnDate(null, '2026-12-20')).toBe('2026-12-20')
    expect(defaultEventTxnDate({ start_date: '2026-11-28', end_date: '2026-12-02', status: 'completed' }, '2026-12-20')).toBe('2026-12-02')
    expect(defaultEventTxnDate({ start_date: '2026-12-10', end_date: null, status: 'active' }, '2026-12-20')).toBe('2026-12-20')
    expect(defaultEventTxnDate({ start_date: '2026-12-25', end_date: '2026-12-30', status: 'active' }, '2026-12-20')).toBe('2026-12-20')
  })

  it('suggests the latest transaction date within event bounds, otherwise today or start_date', () => {
    expect(suggestedEventEndDate({ start_date: '2026-12-01' }, [{ txn_date: '2026-12-05' }, { txn_date: '2026-12-08' }], '2026-12-20')).toBe('2026-12-08')
    expect(suggestedEventEndDate({ start_date: '2026-12-10' }, [{ txn_date: '2026-12-02' }], '2026-12-20')).toBe('2026-12-20')
    expect(suggestedEventEndDate({ start_date: '2026-12-25' }, [], '2026-12-20')).toBe('2026-12-25')
  })
})

describe('computeEventBurnMetrics', () => {
  it('computes daily series, payment method split, elapsed days, projection, and safe daily budget', () => {
    const ev: FinEvent = {
      ...baseEvent,
      start_date: '2026-12-01',
      end_date: '2026-12-10',
      budget: 10000,
      status: 'active',
    }
    const txns: Transaction[] = [
      makeTxn({ id: 't1', event_id: ev.id, txn_date: '2026-12-01', amount: 1500, payment_method: 'Cash' }),
      makeTxn({ id: 't2', event_id: ev.id, txn_date: '2026-12-02', amount: 1000, payment_method: 'MFS - bKash' }),
      makeTxn({ id: 't3', event_id: ev.id, txn_date: '2026-12-02', amount: 500, payment_method: null }),
      makeTxn({ id: 't4', event_id: ev.id, txn_date: '2026-12-02', type: 'Income', amount: 2000 }),
    ]

    const burn = computeEventBurnMetrics(ev, txns, '2026-12-05')
    expect(burn.elapsedDays).toBe(5)
    expect(burn.avgPerDay).toBe(600)
    expect(burn.remainingDays).toBe(5)
    expect(burn.projectedTotal).toBe(6000)
    expect(burn.safeDailyBudget).toBe(1400)
    expect(burn.dailyPoints).toEqual([
      { date: '2026-12-01', label: '01 Dec', amount: 1500 },
      { date: '2026-12-02', label: '02 Dec', amount: 1500 },
    ])
    expect(burn.methodBreakdown.map((m) => m.method)).toEqual(['Cash', 'bKash', 'Unspecified'])
  })
})

describe('sortEventList / getEventBudgetAlertLevel', () => {
  it('sorts by newest, highest spend, and budget percent used', () => {
    const evA: FinEvent = { ...baseEvent, id: 'a', start_date: '2026-12-01', budget: 1000 }
    const evB: FinEvent = { ...baseEvent, id: 'b', start_date: '2026-12-10', budget: 5000 }
    const evC: FinEvent = { ...baseEvent, id: 'c', start_date: '2026-11-15', budget: null }
    const summaries = new Map([
      ['a', computeEventSummary(evA, [makeTxn({ event_id: 'a', amount: 900 })])],
      ['b', computeEventSummary(evB, [makeTxn({ event_id: 'b', amount: 2000 })])],
      ['c', computeEventSummary(evC, [makeTxn({ event_id: 'c', amount: 4000 })])],
    ])

    expect(sortEventList([evA, evB, evC], summaries, 'newest').map((e) => e.id)).toEqual(['b', 'a', 'c'])
    expect(sortEventList([evA, evB, evC], summaries, 'highest_spend').map((e) => e.id)).toEqual(['c', 'b', 'a'])
    expect(sortEventList([evA, evB, evC], summaries, 'budget_pct').map((e) => e.id)).toEqual(['a', 'b', 'c'])
  })

  it('classifies budget threshold levels accurately', () => {
    expect(getEventBudgetAlertLevel({ budgetUsedPct: null, isOverBudget: false })).toBe('ok')
    expect(getEventBudgetAlertLevel({ budgetUsedPct: 79.9, isOverBudget: false })).toBe('ok')
    expect(getEventBudgetAlertLevel({ budgetUsedPct: 80, isOverBudget: false })).toBe('warning')
    expect(getEventBudgetAlertLevel({ budgetUsedPct: 100, isOverBudget: false })).toBe('exceeded')
    expect(getEventBudgetAlertLevel({ budgetUsedPct: 120, isOverBudget: true })).toBe('exceeded')
  })
})
