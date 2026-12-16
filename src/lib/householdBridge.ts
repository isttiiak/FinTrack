import { round2 } from '@/lib/utils'
import type { Category, Transaction } from '@/types/expense.types'
import type { ExpenseSplit, HouseholdSettlement } from '@/types/household.types'

export type SettlementDirection = 'paid' | 'received'
export type PersonalTxnPayload = Omit<Transaction, 'id' | 'user_id' | 'created_at' | 'category' | 'event'>

const CATEGORY_ALIASES: Record<string, string[]> = {
  dining: ['restaurants', 'food'],
  groceries: ['food', 'dry food'],
  utilities: ['utility'],
  other: ['others'],
}

/**
 * Returns true only when both currency codes are non-empty and match
 * case-insensitively, preventing mismatched amounts from syncing to personal
 * transactions.
 */
export function isCurrencyCompatible(householdCurrency: string, activeCurrency: string): boolean {
  const hh = householdCurrency.trim().toUpperCase()
  const active = activeCurrency.trim().toUpperCase()
  return hh.length > 0 && active.length > 0 && hh === active
}

/**
 * Extracts the signed-in member's positive share from a shared expense's splits.
 */
export function getMyShare(
  splits: Pick<ExpenseSplit, 'member_id' | 'share'>[],
  meId: string | null,
): number {
  if (!meId) return 0
  const mine = splits.find((s) => s.member_id === meId)
  if (!mine || mine.share <= 0) return 0
  return round2(mine.share)
}

/**
 * Matches a household category label against the user's non-event Expense
 * categories (exact name -> main_group -> known aliases), falling back to the
 * provided fallbackCategoryId or an "Others"/"Other" category.
 */
export function matchPersonalCategoryId(
  householdCategory: string | null | undefined,
  categories: Pick<Category, 'id' | 'name' | 'main_group' | 'type' | 'event_id'>[],
  fallbackCategoryId?: string | null,
): string | null {
  const expenseCats = categories.filter((c) => c.type === 'Expense' && !c.event_id)
  const raw = householdCategory?.trim().toLowerCase()

  if (raw) {
    const byName = expenseCats.find((c) => c.name.trim().toLowerCase() === raw)
    if (byName) return byName.id

    const byGroup = expenseCats.find((c) => c.main_group.trim().toLowerCase() === raw)
    if (byGroup) return byGroup.id

    const aliases = CATEGORY_ALIASES[raw] ?? []
    for (const alias of aliases) {
      const aliasByName = expenseCats.find((c) => c.name.trim().toLowerCase() === alias)
      if (aliasByName) return aliasByName.id
      const aliasByGroup = expenseCats.find((c) => c.main_group.trim().toLowerCase() === alias)
      if (aliasByGroup) return aliasByGroup.id
    }
  }

  if (fallbackCategoryId) return fallbackCategoryId

  const others = expenseCats.find((c) => {
    const lower = c.name.trim().toLowerCase()
    return lower === 'others' || lower === 'other'
  })
  return others?.id ?? null
}

/**
 * Builds the personal Expense transaction payload linked to a shared household
 * expense via `shared_expense_id`.
 */
export function buildPersonalTxnFromSharedExpense(params: {
  sharedExpenseId: string
  householdName: string
  description: string
  category?: string | null
  date: string
  myShare: number
  categories: Pick<Category, 'id' | 'name' | 'main_group' | 'type' | 'event_id'>[]
  fallbackCategoryId?: string | null
  overrideCategoryId?: string | null
}): PersonalTxnPayload {
  const categoryId =
    params.overrideCategoryId !== undefined
      ? params.overrideCategoryId
      : matchPersonalCategoryId(params.category, params.categories, params.fallbackCategoryId)

  return {
    type: 'Expense',
    amount: round2(params.myShare),
    category_id: categoryId,
    description: `${params.description.trim()} (Household: ${params.householdName.trim()})`,
    txn_date: params.date,
    payment_method: null,
    account: null,
    event_id: null,
    shared_expense_id: params.sharedExpenseId,
    settlement_id: null,
  }
}

/**
 * Determines whether the current member paid ('paid'), received ('received'),
 * or was not involved (null) in a household settlement.
 */
export function getSettlementDirection(
  fromMemberId: string,
  toMemberId: string,
  meId: string | null,
): SettlementDirection | null {
  if (!meId || !fromMemberId || !toMemberId || fromMemberId === toMemberId) return null
  if (fromMemberId === meId) return 'paid'
  if (toMemberId === meId) return 'received'
  return null
}

/**
 * Security Invariant 10: Personal Expenses bridge sync is permitted ONLY for
 * verified settlements involving the signed-in member with matching currencies.
 */
export function canSyncSettlementToPersonal(params: {
  settlement: Pick<HouseholdSettlement, 'status' | 'from_member' | 'to_member'>
  meId: string | null
  householdCurrency: string
  activeCurrency: string
  isExpensesOnly?: boolean
}): boolean {
  if (params.settlement.status !== 'verified') return false
  if (!isCurrencyCompatible(params.householdCurrency, params.activeCurrency)) return false
  const dir = getSettlementDirection(params.settlement.from_member, params.settlement.to_member, params.meId)
  if (!dir) return false
  if (dir === 'received' && params.isExpensesOnly) return false
  return true
}

/**
 * Builds the personal Expense/Income transaction payload linked to a household
 * settlement via `settlement_id`.
 */
export function buildPersonalTxnFromSettlement(params: {
  settlementId: string
  householdName: string
  counterpartyName: string
  direction: SettlementDirection
  amount: number
  date: string
  categoryId?: string | null
  note?: string | null
}): PersonalTxnPayload {
  const counterparty = params.counterpartyName.trim()
  const household = params.householdName.trim()
  const base =
    params.direction === 'paid'
      ? `Settled with ${counterparty}`
      : `Settlement from ${counterparty}`
  const trimmedNote = params.note?.trim()
  const description = trimmedNote
    ? `${base} — ${trimmedNote} (Household: ${household})`
    : `${base} (Household: ${household})`

  return {
    type: params.direction === 'paid' ? 'Expense' : 'Income',
    amount: round2(params.amount),
    category_id: params.categoryId ?? null,
    description,
    txn_date: params.date,
    payment_method: null,
    account: null,
    event_id: null,
    shared_expense_id: null,
    settlement_id: params.settlementId,
  }
}
