import { isCurrencyCompatible } from './householdBridge'
import { round2 } from './utils'
import type { Transaction } from '@/types/expense.types'

export interface HouseholdShare {
  expenseId: string
  householdId: string
  date: string
  description: string
  category: string | null
  share: number
}

export interface HouseholdShareData {
  // Ordered by creation, so "Household 1" means the same one everywhere
  households: Array<{ id: string; name: string; currency: string }>
  shares: HouseholdShare[]
  // Shared expenses already copied to personal expenses by the household bridge
  linkedExpenseIds: string[]
  // Settlements in these households, which only move money already counted as a share
  settlementIds: string[]
}

export type AITransaction = Transaction & { householdName?: string }

const INCLUDE_KEY = 'pencekeep_ai_include_household'

export function getIncludeHousehold(): boolean {
  if (typeof localStorage === 'undefined') return true
  return localStorage.getItem(INCLUDE_KEY) !== 'false'
}

export function setIncludeHousehold(include: boolean): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(INCLUDE_KEY, String(include))
}

const SHARE_ID_PREFIX = 'household-share:'

// True for rows made from a household share, not stored in personal expenses.
export function isUnloggedShare(t: Pick<Transaction, 'id'>): boolean {
  return t.id.startsWith(SHARE_ID_PREFIX)
}

export function householdLabel(data: HouseholdShareData, id: string, mask: boolean): string {
  const index = data.households.findIndex((h) => h.id === id)
  if (mask || index < 0) return `Household ${index + 1}`
  return data.households[index].name
}

// Personal transactions plus the user's share of household expenses, each
// counted once:
// - a share already copied to personal expenses is not added again
// - settlements are left out, because the share they pay for is counted
// - shares in another currency are left out, since amounts can't be added up
export function mergeHouseholdShares(
  txns: Transaction[],
  data: HouseholdShareData | undefined,
  opts: { currency: string; from?: string; to?: string; maskContacts?: boolean },
): AITransaction[] {
  if (!data) return txns
  const mask = opts.maskContacts === true
  const currencyOf = new Map(data.households.map((h) => [h.id, h.currency]))
  const shareById = new Map(data.shares.map((s) => [s.expenseId, s]))
  const settlements = new Set(data.settlementIds)
  const linked = new Set(data.linkedExpenseIds)
  for (const t of txns) if (t.shared_expense_id) linked.add(t.shared_expense_id)

  const personal: AITransaction[] = txns
    .filter((t) => !(t.settlement_id && settlements.has(t.settlement_id)))
    .map((t) => {
      const share = t.shared_expense_id ? shareById.get(t.shared_expense_id) : undefined
      if (!share) return t
      return {
        ...t,
        householdName: householdLabel(data, share.householdId, mask),
        description: mask
          ? (t.description?.replace(/\(Household: .*\)\s*$/, '(Household)') ?? null)
          : t.description,
      }
    })

  const added = data.shares
    .filter(
      (s) =>
        s.share > 0 &&
        !linked.has(s.expenseId) &&
        isCurrencyCompatible(currencyOf.get(s.householdId) ?? '', opts.currency) &&
        (!opts.from || s.date >= opts.from) &&
        (!opts.to || s.date <= opts.to),
    )
    .map((s): AITransaction => ({
      id: `${SHARE_ID_PREFIX}${s.expenseId}`,
      user_id: '',
      category_id: null,
      txn_date: s.date,
      type: 'Expense',
      amount: round2(s.share),
      description: s.description,
      payment_method: null,
      account: null,
      event_id: null,
      shared_expense_id: s.expenseId,
      created_at: '',
      // Labelled apart from personal categories: the app's budgets don't count it
      category: {
        id: '',
        user_id: '',
        name: `${s.category?.trim() || 'Shared expense'} (Household)`,
        main_group: 'Household',
        type: 'Expense',
        color_hex: null,
        is_default: false,
        created_at: '',
      },
      event: null,
      householdName: householdLabel(data, s.householdId, mask),
    }))

  return [...personal, ...added].sort((a, b) => b.txn_date.localeCompare(a.txn_date))
}

export interface SpendingSources {
  personal: number
  events: Array<{ name: string; amount: number }>
  households: Array<{ name: string; amount: number }>
  unlogged: number
  total: number
}

export function spendingSources(txns: AITransaction[]): SpendingSources {
  const events = new Map<string, number>()
  const households = new Map<string, number>()
  let personal = 0
  let unlogged = 0
  let total = 0
  for (const t of txns) {
    if (t.type !== 'Expense') continue
    total += t.amount
    if (isUnloggedShare(t)) unlogged += t.amount
    if (t.shared_expense_id) {
      const name = t.householdName ?? 'Household'
      households.set(name, (households.get(name) ?? 0) + t.amount)
    } else if (t.event_id) {
      const name = t.event?.name ?? 'Event'
      events.set(name, (events.get(name) ?? 0) + t.amount)
    } else {
      personal += t.amount
    }
  }
  const list = (m: Map<string, number>) =>
    [...m.entries()]
      .map(([name, amount]) => ({ name, amount: round2(amount) }))
      .sort((a, b) => b.amount - a.amount)
  return {
    personal: round2(personal),
    events: list(events),
    households: list(households),
    unlogged: round2(unlogged),
    total: round2(total),
  }
}
