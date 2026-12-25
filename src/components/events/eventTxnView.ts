import type { ExpenseSort } from '@/components/expenses/ExpenseList'
import type { TxnType } from '@/lib/constants'

/** Kept by the page, so it survives switching tabs and other tabs can open a filtered list */
export interface EventTxnView {
  search: string
  type: TxnType | 'All'
  category: string
  sort: ExpenseSort
}

export const DEFAULT_TXN_VIEW: EventTxnView = { search: '', type: 'All', category: 'All', sort: 'newest' }
