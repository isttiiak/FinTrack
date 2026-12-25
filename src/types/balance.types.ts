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
  // Where added money went (035); absent on databases that haven't run it
  payment_method?: string | null
  account?: string | null
}

export type BalanceEntryInput = Pick<BalanceEntry, 'kind' | 'amount' | 'entry_date' | 'note' | 'payment_method' | 'account'>

// 'set' = "this method has this much now", 'move' = money moved between two
// methods. Neither changes the total. (035)
export interface BalanceMethodEntry {
  id: string
  user_id: string
  kind: 'set' | 'move'
  payment_method: string
  account: string | null
  to_payment_method: string | null
  to_account: string | null
  amount: number
  entry_date: string
  note: string | null
  created_at: string
}

export type BalanceMethodInput = Omit<BalanceMethodEntry, 'id' | 'user_id' | 'created_at'>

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
  payment_method?: string | null   // 035; free text from the household's own list
}

export interface BalanceSettings {
  includeLedger: boolean
  includeInvestments: boolean
}
