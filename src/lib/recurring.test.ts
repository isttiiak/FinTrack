import { describe, it, expect } from 'vitest'
import {
  generateOccurrences,
  getDueOccurrences,
  getNextOccurrence,
  detectRecurringCandidates,
} from '@/lib/recurring'
import type { Transaction } from '@/types/expense.types'
import type { RecurringRule } from '@/types/recurring.types'

describe('generateOccurrences', () => {
  it('includes the anchor date itself when it falls in range', () => {
    const rule = { cadence: 'Monthly' as const, start_date: '2026-01-05', end_date: null }
    const occ = generateOccurrences(rule, new Date(2026, 0, 1), new Date(2026, 0, 31))
    expect(occ).toEqual(['2026-01-05'])
  })

  it('steps weekly by exactly 7 days, no month-boundary drift', () => {
    const rule = { cadence: 'Weekly' as const, start_date: '2026-01-01', end_date: null }
    const occ = generateOccurrences(rule, new Date(2026, 0, 1), new Date(2026, 1, 1))
    expect(occ).toEqual(['2026-01-01', '2026-01-08', '2026-01-15', '2026-01-22', '2026-01-29'])
  })

  it('clamps a Jan-31 monthly anchor to the last day of shorter months', () => {
    const rule = { cadence: 'Monthly' as const, start_date: '2026-01-31', end_date: null }
    const occ = generateOccurrences(rule, new Date(2026, 0, 1), new Date(2026, 3, 30))
    // Feb 2026 has 28 days, Mar has 31 (back to the 31st), Apr has 30
    expect(occ).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'])
  })

  it('clamps a Feb-29 yearly anchor to Feb 28 on non-leap years', () => {
    // 2024 was a leap year; 2025-2027 are not
    const rule = { cadence: 'Yearly' as const, start_date: '2024-02-29', end_date: null }
    const occ = generateOccurrences(rule, new Date(2024, 0, 1), new Date(2027, 11, 31))
    expect(occ).toEqual(['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28'])
  })

  it('stops at end_date even if the range extends further', () => {
    const rule = { cadence: 'Monthly' as const, start_date: '2026-01-01', end_date: '2026-03-01' }
    const occ = generateOccurrences(rule, new Date(2026, 0, 1), new Date(2026, 11, 31))
    expect(occ).toEqual(['2026-01-01', '2026-02-01', '2026-03-01'])
  })

  it('returns nothing for a range entirely before start_date', () => {
    const rule = { cadence: 'Monthly' as const, start_date: '2026-06-01', end_date: null }
    const occ = generateOccurrences(rule, new Date(2026, 0, 1), new Date(2026, 2, 31))
    expect(occ).toEqual([])
  })
})

describe('getDueOccurrences', () => {
  it('with no history yet, everything from start_date through today is due', () => {
    const rule = { cadence: 'Monthly' as const, start_date: '2026-01-01', end_date: null, last_materialized_date: null }
    const due = getDueOccurrences(rule, new Date(2026, 2, 15)) // Mar 15
    expect(due).toEqual(['2026-01-01', '2026-02-01', '2026-03-01'])
  })

  it('resumes the day after last_materialized_date, not from start_date', () => {
    const rule = { cadence: 'Monthly' as const, start_date: '2026-01-01', end_date: null, last_materialized_date: '2026-02-01' }
    const due = getDueOccurrences(rule, new Date(2026, 3, 1)) // Apr 1
    expect(due).toEqual(['2026-03-01', '2026-04-01'])
  })

  it('is empty once fully caught up', () => {
    const rule = { cadence: 'Monthly' as const, start_date: '2026-01-01', end_date: null, last_materialized_date: '2026-03-01' }
    const due = getDueOccurrences(rule, new Date(2026, 2, 15)) // Mar 15, nothing new due until Apr 1
    expect(due).toEqual([])
  })
})

describe('getNextOccurrence', () => {
  it('finds the first occurrence strictly after the given date', () => {
    const rule = { cadence: 'Monthly' as const, start_date: '2026-01-01', end_date: null }
    expect(getNextOccurrence(rule, new Date(2026, 2, 15))).toBe('2026-04-01')
  })

  it('returns null once past end_date', () => {
    const rule = { cadence: 'Monthly' as const, start_date: '2026-01-01', end_date: '2026-02-01' }
    expect(getNextOccurrence(rule, new Date(2026, 2, 1))).toBeNull()
  })
})

function makeTxn(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 't-' + Math.random().toString(36).slice(2, 7),
    user_id: 'u1',
    category_id: 'c8',
    txn_date: '2026-09-10',
    type: 'Expense',
    amount: 1200,
    description: 'Home Fiber Internet',
    payment_method: 'MFS - bKash',
    account: 'bKash',
    event_id: null,
    created_at: '2026-09-10T00:00:00Z',
    ...overrides,
  }
}

function makeRule(overrides: Partial<RecurringRule> = {}): RecurringRule {
  return {
    id: 'r1',
    user_id: 'u1',
    category_id: 'c8',
    type: 'Expense',
    amount: 1200,
    description: 'Home Fiber Internet',
    cadence: 'Monthly',
    start_date: '2026-07-10',
    end_date: null,
    payment_method: 'MFS - bKash',
    account: 'bKash',
    is_active: true,
    last_materialized_date: '2026-09-10',
    created_at: '2026-07-10T00:00:00Z',
    ...overrides,
  }
}

describe('detectRecurringCandidates', () => {
  const today = new Date(2026, 9, 15) // 2026-10-15

  it('detects a monthly expense pattern and computes next expected start date', () => {
    const txns = [
      makeTxn({ txn_date: '2026-07-10', amount: 1200 }),
      makeTxn({ txn_date: '2026-08-10', amount: 1200 }),
      makeTxn({ txn_date: '2026-09-11', amount: 1200 }),
      makeTxn({ txn_date: '2026-10-10', amount: 1200 }),
    ]

    const candidates = detectRecurringCandidates(txns, [], today)
    expect(candidates).toHaveLength(1)
    expect(candidates[0]).toMatchObject({
      type: 'Expense',
      category_id: 'c8',
      description: 'Home Fiber Internet',
      amount: 1200,
      cadence: 'Monthly',
      occurrences: 4,
      last_date: '2026-10-10',
      next_start_date: '2026-11-10',
    })
  })

  it('detects weekly patterns with minor jitter and supports Income rules', () => {
    const txns = [
      makeTxn({ category_id: 'c1', description: 'Fruit box', amount: 450, txn_date: '2026-09-20' }),
      makeTxn({ category_id: 'c1', description: 'Fruit box', amount: 450, txn_date: '2026-09-27' }),
      makeTxn({ category_id: 'c1', description: 'Fruit box', amount: 450, txn_date: '2026-10-05' }),
      makeTxn({ category_id: 'c1', description: 'Fruit box', amount: 450, txn_date: '2026-10-12' }),
      makeTxn({ type: 'Income', category_id: 'c4', description: 'Freelance retainer', amount: 15000, txn_date: '2026-08-01' }),
      makeTxn({ type: 'Income', category_id: 'c4', description: 'Freelance retainer', amount: 15000, txn_date: '2026-09-01' }),
      makeTxn({ type: 'Income', category_id: 'c4', description: 'Freelance retainer', amount: 15000, txn_date: '2026-10-01' }),
    ]

    const candidates = detectRecurringCandidates(txns, [], today)
    expect(candidates).toHaveLength(2)
    expect(candidates[0]).toMatchObject({
      description: 'Fruit box',
      cadence: 'Weekly',
      occurrences: 4,
      next_start_date: '2026-10-19',
    })
    expect(candidates[1]).toMatchObject({
      type: 'Income',
      description: 'Freelance retainer',
      cadence: 'Monthly',
      occurrences: 3,
      next_start_date: '2026-11-01',
    })
  })

  it('clusters amounts within ±10% and separates larger amount differences', () => {
    const txns = [
      // Within ±10% of 1000
      makeTxn({ description: 'Electric bill', txn_date: '2026-07-05', amount: 950 }),
      makeTxn({ description: 'Electric bill', txn_date: '2026-08-05', amount: 1000 }),
      makeTxn({ description: 'Electric bill', txn_date: '2026-09-05', amount: 1080 }),
      // Wildly varying amounts (>10%) that should NOT cluster into one candidate
      makeTxn({ category_id: 'c1', description: 'Dining out', txn_date: '2026-07-05', amount: 200 }),
      makeTxn({ category_id: 'c1', description: 'Dining out', txn_date: '2026-08-05', amount: 600 }),
      makeTxn({ category_id: 'c1', description: 'Dining out', txn_date: '2026-09-05', amount: 1500 }),
    ]

    const candidates = detectRecurringCandidates(txns, [], today)
    expect(candidates).toHaveLength(1)
    expect(candidates[0].description).toBe('Electric bill')
    expect(candidates[0].amount).toBe(1000)
  })

  it('ignores < 3 occurrences, event-tagged transactions, and stale patterns', () => {
    const txns = [
      // Only 2 occurrences
      makeTxn({ description: 'Gym', txn_date: '2026-09-01', amount: 2000 }),
      makeTxn({ description: 'Gym', txn_date: '2026-10-01', amount: 2000 }),
      // Event-tagged
      makeTxn({ description: 'Hotel', event_id: 'ev1', txn_date: '2026-08-01', amount: 4000 }),
      makeTxn({ description: 'Hotel', event_id: 'ev1', txn_date: '2026-09-01', amount: 4000 }),
      makeTxn({ description: 'Hotel', event_id: 'ev1', txn_date: '2026-10-01', amount: 4000 }),
      // Stale (last occurrence > 65 days before 2026-10-15)
      makeTxn({ description: 'Old sub', txn_date: '2026-05-01', amount: 500 }),
      makeTxn({ description: 'Old sub', txn_date: '2026-06-01', amount: 500 }),
      makeTxn({ description: 'Old sub', txn_date: '2026-07-01', amount: 500 }),
    ]

    expect(detectRecurringCandidates(txns, [], today)).toEqual([])
  })

  it('deduplicates against active recurring rules without suppressing paused rules or distinct descriptions', () => {
    const txns = [
      makeTxn({ description: '  home fiber   internet ', txn_date: '2026-07-10', amount: 1200 }),
      makeTxn({ description: 'Home Fiber Internet', txn_date: '2026-08-10', amount: 1220 }),
      makeTxn({ description: 'Home Fiber Internet', txn_date: '2026-09-10', amount: 1180 }),
      makeTxn({ category_id: 'c5', description: 'Netflix', txn_date: '2026-07-15', amount: 800 }),
      makeTxn({ category_id: 'c5', description: 'Netflix', txn_date: '2026-08-15', amount: 800 }),
      makeTxn({ category_id: 'c5', description: 'Netflix', txn_date: '2026-09-15', amount: 800 }),
    ]

    const rules = [
      makeRule({ is_active: true, category_id: 'c8', description: 'Home Fiber Internet', amount: 1200 }),
      // Paused rule should NOT suppress Netflix
      makeRule({ id: 'r2', is_active: false, category_id: 'c5', description: 'Netflix', amount: 800 }),
      // Active rule with different non-empty description should NOT suppress Netflix
      makeRule({ id: 'r3', is_active: true, category_id: 'c5', description: 'Spotify', amount: 800 }),
    ]

    const candidates = detectRecurringCandidates(txns, rules, today)
    expect(candidates.map((c) => c.description)).toEqual(['Netflix'])
  })
})
