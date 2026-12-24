import { describe, expect, it } from 'vitest'
import { isUnloggedShare, mergeHouseholdShares, spendingSources, type HouseholdShareData } from './aiHouseholdShare'
import type { Transaction } from '@/types/expense.types'

const txn = (over: Partial<Transaction>): Transaction => ({
  id: 't', user_id: 'u', category_id: null, txn_date: '2026-12-05', type: 'Expense', amount: 100,
  description: null, payment_method: null, account: null, created_at: '', ...over,
})

const data: HouseholdShareData = {
  households: [
    { id: 'h1', name: 'Flat 4B', currency: 'BDT' },
    { id: 'h2', name: 'London', currency: 'GBP' },
  ],
  shares: [
    { expenseId: 'rent', householdId: 'h1', date: '2026-12-01', description: 'Rent', category: 'Rent', share: 5000 },
    { expenseId: 'gas', householdId: 'h1', date: '2026-12-03', description: 'Gas', category: null, share: 300 },
    { expenseId: 'tea', householdId: 'h2', date: '2026-12-04', description: 'Tea', category: 'Food', share: 4 },
    { expenseId: 'zero', householdId: 'h1', date: '2026-12-04', description: 'Not mine', category: null, share: 0 },
  ],
  linkedExpenseIds: ['rent'],
  settlementIds: ['s1'],
}
const total = (txns: Transaction[]) => txns.reduce((s, t) => s + t.amount, 0)

describe('mergeHouseholdShares', () => {
  it('adds unlogged shares once, skipping logged ones, other currencies and zero shares', () => {
    const merged = mergeHouseholdShares([txn({ id: 'a', amount: 5000, shared_expense_id: 'rent' })], data, { currency: 'BDT' })
    expect(total(merged)).toBe(5300)
    expect(merged.filter(isUnloggedShare).map((t) => t.shared_expense_id)).toEqual(['gas'])
  })

  it('does not add a share logged outside the loaded date range', () => {
    expect(total(mergeHouseholdShares([], data, { currency: 'BDT' }))).toBe(300)
  })

  it('leaves out settlements of these households, but keeps ones from a household the user left', () => {
    const txns = [txn({ id: 'a', settlement_id: 's1' }), txn({ id: 'b', amount: 70, settlement_id: 'old' })]
    expect(total(mergeHouseholdShares(txns, data, { currency: 'BDT' }))).toBe(370)
  })

  it('respects the date range, and returns the input untouched without household data', () => {
    expect(mergeHouseholdShares([], data, { currency: 'BDT', from: '2026-12-04', to: '2026-12-31' })).toEqual([])
    const txns = [txn({})]
    expect(mergeHouseholdShares(txns, undefined, { currency: 'BDT' })).toBe(txns)
  })

  it('masks household names, including in descriptions the bridge wrote', () => {
    const merged = mergeHouseholdShares(
      [txn({ shared_expense_id: 'rent', description: 'Rent (Household: Flat 4B)' })],
      data,
      { currency: 'BDT', maskContacts: true },
    )
    expect(JSON.stringify(merged)).not.toContain('Flat 4B')
    expect(merged.every((t) => t.householdName === 'Household 1')).toBe(true)
  })
})

describe('spendingSources', () => {
  it('splits every expense into exactly one source', () => {
    const merged = mergeHouseholdShares(
      [txn({ id: 'p', amount: 50 }), txn({ id: 'e', amount: 20, event_id: 'ev', event: { name: 'Trip' } as never })],
      data,
      { currency: 'BDT' },
    )
    expect(spendingSources(merged)).toEqual({
      personal: 50,
      events: [{ name: 'Trip', amount: 20 }],
      households: [{ name: 'Flat 4B', amount: 300 }],
      unlogged: 300,
      total: 370,
    })
  })
})
