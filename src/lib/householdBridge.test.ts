import { describe, expect, it } from 'vitest'
import {
  buildPersonalTxnFromSettlement,
  buildPersonalTxnFromSharedExpense,
  canSyncSettlementToPersonal,
  getMyShare,
  getSettlementDirection,
  isCurrencyCompatible,
  matchPersonalCategoryId,
} from './householdBridge'
import { useDemoStore } from '@/stores/demoStore'
import { DEMO_HOUSEHOLD, DEMO_MEMBER_ID } from '@/lib/demoHousehold'
import type { Category } from '@/types/expense.types'

const CATEGORIES: Pick<Category, 'id' | 'name' | 'main_group' | 'type' | 'event_id'>[] = [
  { id: 'c-food', name: 'Food', main_group: 'Food', type: 'Expense', event_id: null },
  { id: 'c-rest', name: 'Restaurants', main_group: 'Food', type: 'Expense', event_id: null },
  { id: 'c-trans', name: 'Uber/Pathao', main_group: 'Transport', type: 'Expense', event_id: null },
  { id: 'c-util', name: 'Phone Bill', main_group: 'Utility', type: 'Expense', event_id: null },
  { id: 'c-others', name: 'Others', main_group: 'Others', type: 'Expense', event_id: null },
  { id: 'c-income', name: 'Salary', main_group: 'Income', type: 'Income', event_id: null },
  { id: 'c-ev', name: 'Rent', main_group: 'Event', type: 'Expense', event_id: 'ev1' },
]

describe('isCurrencyCompatible', () => {
  it('matches equal currencies case-insensitively with whitespace trimmed', () => {
    expect(isCurrencyCompatible('BDT', 'BDT')).toBe(true)
    expect(isCurrencyCompatible(' bdt ', 'BDT')).toBe(true)
    expect(isCurrencyCompatible('GBP', 'gbp')).toBe(true)
  })

  it('returns false for mismatched or empty currencies', () => {
    expect(isCurrencyCompatible('GBP', 'BDT')).toBe(false)
    expect(isCurrencyCompatible('', 'BDT')).toBe(false)
    expect(isCurrencyCompatible('BDT', '  ')).toBe(false)
  })
})

describe('getMyShare', () => {
  it('returns the rounded share for meId when positive', () => {
    const splits = [
      { member_id: 'm1', share: 33.335 },
      { member_id: 'm2', share: 66.66 },
    ]
    expect(getMyShare(splits, 'm1')).toBe(33.34)
    expect(getMyShare(splits, 'm2')).toBe(66.66)
  })

  it('returns 0 when meId is null, absent, or has non-positive share', () => {
    const splits = [
      { member_id: 'm1', share: 0 },
      { member_id: 'm2', share: -10 },
    ]
    expect(getMyShare(splits, null)).toBe(0)
    expect(getMyShare(splits, 'm3')).toBe(0)
    expect(getMyShare(splits, 'm1')).toBe(0)
    expect(getMyShare(splits, 'm2')).toBe(0)
  })
})

describe('matchPersonalCategoryId', () => {
  it('matches exact name case-insensitively and ignores income/event categories', () => {
    expect(matchPersonalCategoryId('food', CATEGORIES)).toBe('c-food')
    // 'Rent' only exists as an event-scoped category, so it must not match
    expect(matchPersonalCategoryId('Rent', CATEGORIES)).toBe('c-others')
    // 'Salary' is an Income category, so it must not match an Expense lookup
    expect(matchPersonalCategoryId('Salary', CATEGORIES)).toBe('c-others')
  })

  it('matches main_group when no category name matches', () => {
    expect(matchPersonalCategoryId('Transport', CATEGORIES)).toBe('c-trans')
  })

  it('resolves common household aliases', () => {
    expect(matchPersonalCategoryId('Dining', CATEGORIES)).toBe('c-rest')
    expect(matchPersonalCategoryId('Groceries', CATEGORIES)).toBe('c-food')
    expect(matchPersonalCategoryId('Utilities', CATEGORIES)).toBe('c-util')
    expect(matchPersonalCategoryId('Other', CATEGORIES)).toBe('c-others')
  })

  it('uses fallbackCategoryId, then Others, then null', () => {
    expect(matchPersonalCategoryId('Unknown', CATEGORIES, 'c-custom-fallback')).toBe('c-custom-fallback')
    expect(matchPersonalCategoryId(null, CATEGORIES)).toBe('c-others')
    expect(matchPersonalCategoryId('Unknown', [])).toBeNull()
  })
})

describe('buildPersonalTxnFromSharedExpense', () => {
  it('builds a linked Expense payload with household label and matched category', () => {
    const payload = buildPersonalTxnFromSharedExpense({
      sharedExpenseId: 'se-1',
      householdName: ' Flat 4B ',
      description: ' Weekly groceries ',
      category: 'Groceries',
      date: '2026-10-05',
      myShare: 500.126,
      categories: CATEGORIES,
    })

    expect(payload).toEqual({
      type: 'Expense',
      amount: 500.13,
      category_id: 'c-food',
      description: 'Weekly groceries (Household: Flat 4B)',
      txn_date: '2026-10-05',
      payment_method: null,
      account: null,
      event_id: null,
      shared_expense_id: 'se-1',
      settlement_id: null,
    })
  })

  it('respects explicit overrideCategoryId including null', () => {
    const withNull = buildPersonalTxnFromSharedExpense({
      sharedExpenseId: 'se-2',
      householdName: 'Flat 4B',
      description: 'Dinner',
      category: 'Dining',
      date: '2026-10-05',
      myShare: 250,
      categories: CATEGORIES,
      overrideCategoryId: null,
    })
    expect(withNull.category_id).toBeNull()

    const withCustom = buildPersonalTxnFromSharedExpense({
      sharedExpenseId: 'se-3',
      householdName: 'Flat 4B',
      description: 'Dinner',
      category: 'Dining',
      date: '2026-10-05',
      myShare: 250,
      categories: CATEGORIES,
      overrideCategoryId: 'c-trans',
    })
    expect(withCustom.category_id).toBe('c-trans')
  })
})

describe('getSettlementDirection', () => {
  it('maps from/to member IDs relative to meId', () => {
    expect(getSettlementDirection('m1', 'm2', 'm1')).toBe('paid')
    expect(getSettlementDirection('m2', 'm1', 'm1')).toBe('received')
    expect(getSettlementDirection('m2', 'm3', 'm1')).toBeNull()
    expect(getSettlementDirection('m1', 'm1', 'm1')).toBeNull()
    expect(getSettlementDirection('m1', 'm2', null)).toBeNull()
  })
})

describe('buildPersonalTxnFromSettlement', () => {
  it('builds an Expense when paid and Income when received', () => {
    const paid = buildPersonalTxnFromSettlement({
      settlementId: 'st-1',
      householdName: 'Flat 4B',
      counterpartyName: 'Sara',
      direction: 'paid',
      amount: 320.5,
      date: '2026-10-06',
      categoryId: 'c-others',
      note: 'Bank transfer',
    })
    expect(paid).toEqual({
      type: 'Expense',
      amount: 320.5,
      category_id: 'c-others',
      description: 'Settled with Sara — Bank transfer (Household: Flat 4B)',
      txn_date: '2026-10-06',
      payment_method: null,
      account: null,
      event_id: null,
      shared_expense_id: null,
      settlement_id: 'st-1',
    })

    const received = buildPersonalTxnFromSettlement({
      settlementId: 'st-2',
      householdName: 'Flat 4B',
      counterpartyName: 'Tom',
      direction: 'received',
      amount: 150,
      date: '2026-10-07',
    })
    expect(received).toEqual({
      type: 'Income',
      amount: 150,
      category_id: null,
      description: 'Settlement from Tom (Household: Flat 4B)',
      txn_date: '2026-10-07',
      payment_method: null,
      account: null,
      event_id: null,
      shared_expense_id: null,
      settlement_id: 'st-2',
    })
  })
})

describe('demoStore household personal link lifecycle', () => {
  it('returns IDs, preserves link columns on transactions, and clears links on delete', () => {
    const store = useDemoStore.getState()
    store.enterDemo()
    const hhId = store.createHousehold({ name: 'Dhaka Flat', currency: 'BDT' })
    const expenseId = store.saveSharedExpense({
      household_id: hhId,
      paid_by: DEMO_MEMBER_ID,
      amount: 1000,
      description: 'Internet bill',
      category: 'Utilities',
      expense_date: '2026-10-10',
      notes: null,
      splits: [{ member_id: DEMO_MEMBER_ID, share: 1000 }],
    })
    expect(expenseId).toBeTruthy()

    const settlementId = store.saveSettlement({
      household_id: hhId,
      from_member: DEMO_MEMBER_ID,
      to_member: 'demo-m2',
      amount: 500,
      settled_on: '2026-10-11',
      note: null,
    })
    expect(settlementId).toBeTruthy()

    store.addTransaction({
      id: 'txn-se',
      user_id: 'demo',
      type: 'Expense',
      amount: 1000,
      category_id: 'c8',
      description: 'Internet bill (Household: Dhaka Flat)',
      txn_date: '2026-10-10',
      payment_method: null,
      account: null,
      event_id: null,
      shared_expense_id: expenseId,
      settlement_id: null,
      created_at: '',
    })
    store.addTransaction({
      id: 'txn-st',
      user_id: 'demo',
      type: 'Expense',
      amount: 500,
      category_id: 'c8',
      description: 'Settled with Sara (Household: Dhaka Flat)',
      txn_date: '2026-10-11',
      payment_method: null,
      account: null,
      event_id: null,
      shared_expense_id: null,
      settlement_id: settlementId,
      created_at: '',
    })

    store.updateTransaction('txn-se', { amount: 1200 })
    const updatedSe = useDemoStore.getState().transactions.find((t) => t.id === 'txn-se')
    expect(updatedSe?.amount).toBe(1200)
    expect(updatedSe?.shared_expense_id).toBe(expenseId)

    store.deleteSharedExpense({ id: expenseId, householdId: hhId })
    const afterDeleteExpense = useDemoStore.getState().transactions.find((t) => t.id === 'txn-se')
    expect(afterDeleteExpense).toBeDefined()
    expect(afterDeleteExpense?.shared_expense_id).toBeNull()

    store.deleteSettlement({ id: settlementId, householdId: hhId })
    const afterDeleteSettlement = useDemoStore.getState().transactions.find((t) => t.id === 'txn-st')
    expect(afterDeleteSettlement).toBeDefined()
    expect(afterDeleteSettlement?.settlement_id).toBeNull()

    // Ensure seed household wasn't touched
    expect(useDemoStore.getState().households[DEMO_HOUSEHOLD.household.id]).toBeDefined()

    store.exitDemo()
  })
})

describe('canSyncSettlementToPersonal (verified-only invariant)', () => {
  it('blocks pending, rejected, cancelled, and voided settlements from syncing to Personal Expenses', () => {
    for (const status of ['pending', 'rejected', 'cancelled', 'voided'] as const) {
      expect(
        canSyncSettlementToPersonal({
          settlement: { status, from_member: 'me', to_member: 'other' },
          meId: 'me',
          householdCurrency: 'BDT',
          activeCurrency: 'BDT',
        }),
      ).toBe(false)
    }
  })

  it('allows verified settlements when currency matches and tracking mode permits', () => {
    expect(
      canSyncSettlementToPersonal({
        settlement: { status: 'verified', from_member: 'me', to_member: 'other' },
        meId: 'me',
        householdCurrency: 'BDT',
        activeCurrency: 'BDT',
      }),
    ).toBe(true)

    // Receiver cannot sync Income when user is in Expenses-only mode
    expect(
      canSyncSettlementToPersonal({
        settlement: { status: 'verified', from_member: 'other', to_member: 'me' },
        meId: 'me',
        householdCurrency: 'BDT',
        activeCurrency: 'BDT',
        isExpensesOnly: true,
      }),
    ).toBe(false)

    // Currency mismatch blocks sync
    expect(
      canSyncSettlementToPersonal({
        settlement: { status: 'verified', from_member: 'me', to_member: 'other' },
        meId: 'me',
        householdCurrency: 'GBP',
        activeCurrency: 'BDT',
      }),
    ).toBe(false)
  })
})
