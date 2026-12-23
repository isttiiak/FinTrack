import { describe, it, expect } from 'vitest'
import { computeRecurringBillSplits, getDueHouseholdBills } from '@/lib/householdRecurring'
import { DEMO_HOUSEHOLD } from '@/lib/demoHousehold'
import type { HouseholdMember, HouseholdRecurringBill } from '@/types/household.types'

function makeBill(overrides: Partial<HouseholdRecurringBill> = {}): HouseholdRecurringBill {
  return {
    id: 'b-1',
    household_id: 'h-1',
    paid_by: 'm-1',
    amount: 100,
    description: 'WiFi',
    category: 'Utilities',
    payment_method: 'Bank Transfer',
    notes: null,
    cadence: 'Monthly',
    start_date: '2026-08-15',
    end_date: null,
    split_mode: 'equal',
    custom_splits: null,
    is_active: true,
    last_materialized_date: null,
    created_by: 'u-1',
    created_at: '2026-08-01T00:00:00Z',
    updated_at: null,
    ...overrides,
  }
}

describe('getDueHouseholdBills', () => {
  it('returns due occurrences for active bills with active payers', () => {
    const bills = [
      makeBill({ id: 'b-due', start_date: '2026-08-15', last_materialized_date: '2026-09-15' }),
      makeBill({ id: 'b-paused', is_active: false, start_date: '2026-08-01' }),
      makeBill({ id: 'b-left-payer', paid_by: 'm-left', start_date: '2026-08-01' }),
      makeBill({ id: 'b-current', start_date: '2026-08-15', last_materialized_date: '2026-11-15' }),
    ]
    const activeIds = new Set(['m-1', 'm-2'])
    const summary = getDueHouseholdBills(bills, activeIds, new Date(2026, 10, 20)) // Nov 20, 2026
    expect(summary.totalDueCount).toBe(2) // Oct 15 and Nov 15
    expect(summary.items).toHaveLength(1)
    expect(summary.items[0].bill.id).toBe('b-due')
    expect(summary.items[0].dueDates).toEqual(['2026-10-15', '2026-11-15'])
  })

  it('clamps month-end recurring dates cleanly', () => {
    const bills = [
      makeBill({ id: 'b-end', start_date: '2026-01-31', last_materialized_date: '2026-01-31' }),
    ]
    const summary = getDueHouseholdBills(bills, new Set(['m-1']), new Date(2026, 2, 1)) // Mar 1, 2026
    expect(summary.items[0].dueDates).toEqual(['2026-02-28'])
  })
})

describe('computeRecurringBillSplits', () => {
  const members: HouseholdMember[] = DEMO_HOUSEHOLD.members.map((m, i) => ({
    ...m,
    id: `m-${i + 1}`,
    default_split_weight: i === 0 ? 2 : 1,
  }))

  it('splits equally with exact cent distribution', () => {
    const splits = computeRecurringBillSplits(
      { amount: 100, split_mode: 'equal', custom_splits: null },
      members,
    )
    expect(splits).toEqual([
      { member_id: 'm-1', share: 33.34 },
      { member_id: 'm-2', share: 33.33 },
      { member_id: 'm-3', share: 33.33 },
    ])
  })

  it('splits by default_split_weight in weights mode', () => {
    const splits = computeRecurringBillSplits(
      { amount: 100, split_mode: 'weights', custom_splits: null },
      members,
    )
    expect(splits).toEqual([
      { member_id: 'm-1', share: 50 },
      { member_id: 'm-2', share: 25 },
      { member_id: 'm-3', share: 25 },
    ])
  })

  it('falls back to equal when all weights are zero', () => {
    const zeroMembers = members.map((m) => ({ ...m, default_split_weight: 0 }))
    const splits = computeRecurringBillSplits(
      { amount: 90, split_mode: 'weights', custom_splits: null },
      zeroMembers,
    )
    expect(splits.map((s) => s.share)).toEqual([30, 30, 30])
  })

  it('uses custom_splits when valid and falls back to equal if sum diverges', () => {
    const valid = computeRecurringBillSplits(
      {
        amount: 100,
        split_mode: 'custom',
        custom_splits: [
          { member_id: 'm-1', share: 70 },
          { member_id: 'm-2', share: 30 },
        ],
      },
      members,
    )
    expect(valid).toEqual([
      { member_id: 'm-1', share: 70 },
      { member_id: 'm-2', share: 30 },
    ])

    const invalid = computeRecurringBillSplits(
      {
        amount: 100,
        split_mode: 'custom',
        custom_splits: [{ member_id: 'm-1', share: 50 }],
      },
      members,
    )
    expect(invalid.reduce((s, r) => s + r.share, 0)).toBe(100)
    expect(invalid).toHaveLength(3)
  })
})
