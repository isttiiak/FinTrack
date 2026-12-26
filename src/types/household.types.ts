import type { RecurringCadence } from '@/lib/constants'

export type HouseholdRole = 'owner' | 'admin' | 'member'
export type HouseholdStatus = 'active' | 'disabled'
export type MemberStatus = 'active' | 'left' | 'removed'
export type SettlementStatus = 'pending' | 'verified' | 'rejected' | 'cancelled' | 'voided'
export type PaymentRequestStatus = 'open' | 'fulfilled' | 'declined' | 'cancelled'
export type EditRequestStatus = 'pending' | 'approved' | 'declined' | 'consumed'
export type WhoCanLogForOthers = 'admins_only' | 'everyone'
export type RecurringBillSplitMode = 'equal' | 'weights' | 'custom'

export interface Household {
  id: string
  name: string
  currency: string
  invite_code: string
  color_hex: string
  description: string | null
  monthly_budget: number | null
  status: HouseholdStatus
  disabled_at: string | null
  disabled_by: string | null
  invite_enabled: boolean
  members_can_invite: boolean
  who_can_log_for_others: WhoCanLogForOthers
  created_by: string | null
  created_at: string
}

export interface HouseholdMember {
  id: string
  household_id: string
  // null = a named placeholder with no account (yet)
  user_id: string | null
  name: string
  role: HouseholdRole
  status: MemberStatus
  left_at: string | null
  color_hex: string
  payout_info: string | null
  default_split_weight: number
  created_at: string
}

export interface ExpenseSplit {
  member_id: string
  share: number
}

export interface SharedExpense {
  id: string
  household_id: string
  paid_by: string           // household_members.id
  amount: number
  description: string
  category: string | null
  expense_date: string
  notes: string | null
  payment_method: string | null
  receipt_path: string | null
  grace_until: string | null
  updated_at: string | null
  updated_by: string | null
  created_by: string | null
  created_at: string
  splits: ExpenseSplit[]
}

export interface HouseholdSettlement {
  id: string
  household_id: string
  from_member: string       // paid
  to_member: string         // received
  amount: number
  extra_kept: number        // part of amount above the debt: offered while pending, agreed once verified (040)
  settled_on: string
  note: string | null
  status: SettlementStatus
  payment_method: string | null
  reference_code: string | null
  receipt_path: string | null
  verified_by: string | null
  verified_at: string | null
  rejection_reason: string | null
  voided_by: string | null
  voided_at: string | null
  void_reason: string | null
  verified_by_proxy: boolean
  request_id: string | null
  created_by: string | null
  created_at: string
}

export interface HouseholdCategory {
  id: string
  household_id: string
  name: string
  is_default: boolean
  created_by: string | null
  created_at: string
}

export interface HouseholdPaymentMethod {
  id: string
  household_id: string
  name: string
  is_default: boolean
  created_by: string | null
  created_at: string
}

export interface PaymentRequest {
  id: string
  household_id: string
  from_member: string
  to_member: string
  amount: number
  note: string | null
  status: PaymentRequestStatus
  created_by: string | null
  created_at: string
  resolved_at: string | null
  reminded_at?: string | null   // 042
  was_owed?: boolean            // 042: false when nothing was owed, so it doesn't close by itself
}

export interface ExpenseEditRequest {
  id: string
  household_id: string
  expense_id: string
  requested_by_member: string
  reason: string
  status: EditRequestStatus
  reviewed_by_member: string | null
  review_note: string | null
  created_at: string
  reviewed_at: string | null
}

export interface HouseholdActivity {
  id: string
  household_id: string
  actor_member_id: string | null
  actor_name: string
  action: string
  entity_type: string
  entity_id: string | null
  summary: string
  metadata: Record<string, unknown>
  created_at: string
}

export interface HouseholdRecurringBill {
  id: string
  household_id: string
  paid_by: string
  amount: number
  description: string
  category: string | null
  payment_method: string | null
  notes: string | null
  cadence: RecurringCadence
  start_date: string
  end_date: string | null
  split_mode: RecurringBillSplitMode
  custom_splits: ExpenseSplit[] | null
  is_active: boolean
  last_materialized_date: string | null
  created_by: string | null
  created_at: string
  updated_at: string | null
}

export interface HouseholdRecurringBillInput {
  id?: string
  household_id: string
  paid_by: string
  amount: number
  description: string
  category: string | null
  payment_method: string | null
  notes: string | null
  cadence: RecurringCadence
  start_date: string
  end_date: string | null
  split_mode: RecurringBillSplitMode
  custom_splits: ExpenseSplit[] | null
  is_active: boolean
}

export interface HouseholdDetail {
  household: Household
  members: HouseholdMember[]
  expenses: SharedExpense[]
  settlements: HouseholdSettlement[]
  categories: HouseholdCategory[]
  paymentMethods: HouseholdPaymentMethod[]
  paymentRequests: PaymentRequest[]
  editRequests: ExpenseEditRequest[]
  activity: HouseholdActivity[]
  recurringBills: HouseholdRecurringBill[]
}

export interface HouseholdHubSummary {
  household: Household
  myMemberId: string | null
  myRole: HouseholdRole
  myBalance: number
  activeMembers: HouseholdMember[]
  expenseCount: number
  pendingActionCount: number
}

export interface SharedExpenseInput {
  id?: string               // present = edit
  household_id: string
  paid_by: string
  amount: number
  description: string
  category: string | null
  expense_date: string
  notes: string | null
  payment_method?: string | null
  receipt_path?: string | null
  clear_receipt?: boolean
  splits: ExpenseSplit[]
}
