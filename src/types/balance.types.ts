// 'set' = "this is what I have now", 'add' = money put in that isn't new income
export type BalanceEntryKind = 'set' | 'add'

export interface BalanceEntry {
  id: string
  user_id: string
  kind: BalanceEntryKind
  amount: number
  entry_date: string
  note: string | null
  created_at: string
}

export type BalanceEntryInput = Pick<BalanceEntry, 'kind' | 'amount' | 'entry_date' | 'note'>

// Money the user themself paid or received in a household, from the
// get_my_household_cash() RPC (034). `amount` is signed.
export interface HouseholdCash {
  id: string
  kind: 'expense' | 'settlement'
  household_name: string
  currency: string
  amount: number
  moved_on: string
  label: string | null   // null once the user has left the household
  created_at: string
}

export interface BalanceSettings {
  includeLedger: boolean
  includeInvestments: boolean
}
