// Savings goals (036)
export interface SavingsGoal {
  id: string
  user_id: string
  name: string
  target_amount: number
  deadline: string | null
  completed_at: string | null   // set = done, so its money is no longer set aside
  created_at: string
}

export type SavingsGoalInput = Pick<SavingsGoal, 'name' | 'target_amount' | 'deadline'>

// Money set aside (above zero) or taken out again (below zero). It stays part
// of the total balance and is never an expense.
export interface SavingsGoalEntry {
  id: string
  user_id: string
  goal_id: string
  amount: number
  entry_date: string
  created_at: string
}
