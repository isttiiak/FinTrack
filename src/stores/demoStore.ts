import { create } from 'zustand'
import type { Transaction, Category, BudgetLimit } from '@/types/expense.types'
import type { FinEvent } from '@/types/event.types'
import type { Person, PersonLedger, LedgerPayment } from '@/types/ledger.types'
import type { Investment, InvestmentReturn, InvestmentPayment } from '@/types/investment.types'
import type { RecurringRule } from '@/types/recurring.types'
import type {
  EditRequestStatus, HouseholdActivity, HouseholdCategory, HouseholdDetail,
  HouseholdMember, HouseholdPaymentMethod, HouseholdRecurringBill,
  HouseholdRecurringBillInput, HouseholdRole, HouseholdSettlement,
  HouseholdStatus, PaymentRequest, SharedExpense, SharedExpenseInput,
  WhoCanLogForOthers,
} from '@/types/household.types'
import type { AppNotification } from '@/types/notification.types'
import type { BalanceEntry, BalanceMethodEntry, BalanceSettings } from '@/types/balance.types'
import type { SavingsGoal, SavingsGoalEntry } from '@/types/goal.types'
import {
  DEMO_ARCHIVED_HOUSEHOLD, DEMO_HOUSEHOLD, DEMO_MEMBER_ID, DEMO_NOTIFICATIONS,
  makeDefaultCategories, makeDefaultPaymentMethods,
} from '@/lib/demoHousehold'
import { currentRequests, isCoveredByWaiting, isRequestAnswered, minutesUntilReminder, settledRequests, waitingPayments } from '@/lib/householdPending'
import { computeBalances, computeExtra, computePairwiseOwed } from '@/lib/household'
import { DEFAULT_HOUSEHOLD_COLOR, pickNextMemberColor } from '@/lib/householdColors'
import { generateRandomInviteCode, isValidInviteCode, normalizeInviteCode } from '@/lib/householdInvite'
import { computeRecurringBillSplits, getDueHouseholdBills } from '@/lib/householdRecurring'
import { round2, toISODateString } from '@/lib/utils'

interface DemoState {
  isDemo: boolean
  transactions: Transaction[]
  categories: Category[]
  events: FinEvent[]
  budgets: BudgetLimit[]
  persons: Person[]
  ledgers: PersonLedger[]
  payments: LedgerPayment[]
  investments: Investment[]
  investmentReturns: InvestmentReturn[]
  investmentPayments: InvestmentPayment[]
  recurringRules: RecurringRule[]
  households: Record<string, HouseholdDetail>
  notifications: AppNotification[]
  balanceEntries: BalanceEntry[]
  balanceMethodEntries: BalanceMethodEntry[]
  balanceSettings: BalanceSettings
  savingsGoals: SavingsGoal[]
  savingsGoalEntries: SavingsGoalEntry[]
  setSavings: (next: Partial<Pick<DemoState, 'savingsGoals' | 'savingsGoalEntries'>>) => void
  addBalanceMethodEntries: (entries: BalanceMethodEntry[]) => void
  removeBalanceMethodEntries: (ids: string[]) => void
  addBalanceEntries: (entries: BalanceEntry[]) => void
  removeBalanceEntries: (ids: string[]) => void
  setBalanceSettings: (settings: BalanceSettings) => void
  markNotificationsRead: (ids?: string[] | null) => void
  enterDemo: () => void
  exitDemo: () => void
  addTransaction: (txn: Transaction) => void
  updateTransaction: (id: string, fields: Partial<Transaction>) => Transaction | undefined
  removeTransaction: (id: string) => void
  addCategory: (cat: Category) => void
  updateCategory: (id: string, fields: Partial<Category>) => void
  removeCategory: (id: string) => void
  addEvent: (event: FinEvent) => void
  updateEvent: (id: string, fields: Partial<FinEvent>) => FinEvent | undefined
  removeEvent: (id: string) => void
  renameMainGroup: (oldName: string, newName: string) => void
  deleteMainGroup: (groupName: string) => void
  upsertBudget: (data: { category_id: string; monthly_limit: number; rollover?: boolean }) => BudgetLimit
  removeBudget: (id: string) => void
  addRecurringRule: (rule: RecurringRule) => void
  updateRecurringRule: (id: string, fields: Partial<RecurringRule>) => RecurringRule | undefined
  removeRecurringRule: (id: string) => void
  addPerson: (person: Person) => void
  updatePerson: (id: string, fields: Partial<Person>) => Person | undefined
  removePerson: (id: string) => void
  addLedger: (entry: PersonLedger) => void
  updateLedger: (id: string, fields: Partial<PersonLedger>) => PersonLedger | undefined
  removeLedger: (id: string) => void
  addPayment: (payment: LedgerPayment) => void
  updatePayment: (id: string, fields: Partial<LedgerPayment>) => LedgerPayment | undefined
  removePayment: (id: string) => void
  addInvestment: (inv: Investment) => void
  updateInvestment: (id: string, fields: Partial<Investment>) => Investment | undefined
  removeInvestment: (id: string) => void
  addInvestmentPayment: (payment: InvestmentPayment) => void
  updateInvestmentPayment: (id: string, fields: Partial<InvestmentPayment>) => InvestmentPayment | undefined
  removeInvestmentPayment: (id: string) => void
  addInvestmentReturn: (ret: InvestmentReturn) => void
  updateInvestmentReturn: (id: string, fields: Partial<InvestmentReturn>) => InvestmentReturn | undefined
  removeInvestmentReturn: (id: string) => void
  createHousehold: (v: {
    name: string
    currency: string
    description?: string | null
    color_hex?: string
    invite_code?: string | null
    myName?: string
  }) => string
  updateHouseholdSettings: (v: {
    householdId: string
    name?: string
    description?: string | null
    color_hex?: string
    monthly_budget?: number | null
    clear_monthly_budget?: boolean
    invite_enabled?: boolean
    members_can_invite?: boolean
    who_can_log_for_others?: WhoCanLogForOthers
  }) => void
  setHouseholdStatus: (v: { householdId: string; status: HouseholdStatus }) => void
  setHouseholdInviteCode: (v: { householdId: string; inviteCode?: string | null }) => string
  transferHouseholdOwnership: (v: { householdId: string; newOwnerMemberId: string }) => void
  setHouseholdMemberRole: (v: { householdId: string; memberId: string; role: 'admin' | 'member' }) => void
  updateMyHouseholdProfile: (v: { householdId: string; name?: string; color_hex?: string; payout_info?: string | null }) => void
  leaveHousehold: (householdId: string) => void
  unlinkPlaceholderMember: (v: { householdId: string; memberId: string }) => void
  addHouseholdCategory: (v: { householdId: string; name: string }) => HouseholdCategory
  deleteHouseholdCategory: (v: { householdId: string; id: string }) => void
  addHouseholdPaymentMethod: (v: { householdId: string; name: string }) => HouseholdPaymentMethod
  deleteHouseholdPaymentMethod: (v: { householdId: string; id: string }) => void
  saveSharedExpense: (v: SharedExpenseInput) => string
  deleteSharedExpense: (v: { id: string; householdId: string }) => void
  requestExpenseEdit: (v: { householdId: string; expenseId: string; reason: string }) => string
  respondExpenseEditRequest: (v: { householdId: string; requestId: string; decision: Extract<EditRequestStatus, 'approved' | 'declined'>; note?: string | null }) => void
  saveSettlement: (v: {
    id?: string
    household_id: string
    from_member: string
    to_member: string
    amount: number
    settled_on: string
    note: string | null
    payment_method?: string | null
    reference_code?: string | null
    receipt_path?: string | null
    request_id?: string | null
    status?: HouseholdSettlement['status']
  }) => string
  submitSettlement: (v: {
    household_id: string
    from_member: string
    to_member: string
    amount: number
    settled_on: string
    payment_method?: string | null
    reference_code?: string | null
    note?: string | null
    receipt_path?: string | null
    request_id?: string | null
    extra_kept?: number
  }) => string
  changeSettlement: (v: {
    id: string
    household_id: string
    to_member: string
    amount: number
    settled_on: string
    payment_method: string | null
    reference_code: string | null
    note: string | null
    receipt_path: string | null
    extra_kept: number
  }) => string
  cancelSettlement: (v: { id: string; householdId: string }) => void
  verifySettlement: (v: { id: string; householdId: string; keepExtra?: boolean }) => void
  keepSettlementExtra: (v: { id: string; householdId: string; extra: number }) => void
  rejectSettlement: (v: { id: string; householdId: string; reason: string }) => void
  voidSettlement: (v: { id: string; householdId: string; reason: string }) => void
  createPaymentRequest: (v: { householdId: string; fromMember: string; amount: number; note?: string | null }) => string
  cancelPaymentRequest: (v: { id: string; householdId: string }) => void
  remindPaymentRequest: (v: { id: string; householdId: string }) => void
  declinePaymentRequest: (v: { id: string; householdId: string; note?: string | null }) => void
  deleteSettlement: (v: { id: string; householdId: string }) => void
  addHouseholdMember: (v: { householdId: string; name: string }) => void
  removeHouseholdMember: (v: { id: string; householdId: string }) => void
  setHouseholdMemberWeight: (v: { householdId: string; memberId: string; weight: number }) => void
  saveHouseholdRecurringBill: (v: HouseholdRecurringBillInput) => string
  deleteHouseholdRecurringBill: (v: { id: string; householdId: string }) => void
  materializeHouseholdRecurringBills: (v: { householdId: string; today?: Date }) => number
  rotateHouseholdInviteCode: (householdId: string) => string
  deleteHousehold: (householdId: string) => void
}

function demoActivity(
  householdId: string,
  action: string,
  entityType: 'settlement' | 'payment_request',
  entityId: string,
  summary: string,
  metadata: Record<string, unknown> = {},
): HouseholdActivity {
  return {
    id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
    household_id: householdId,
    actor_member_id: DEMO_MEMBER_ID,
    actor_name: 'You',
    action,
    entity_type: entityType,
    entity_id: entityId,
    summary,
    metadata,
    created_at: new Date().toISOString(),
  }
}

/** Same as close_settled_requests() in the database (042). */
function closeSettledRequests(detail: HouseholdDetail): HouseholdDetail {
  const balances = computeBalances(detail.members.map((m) => m.id), detail.expenses, detail.settlements)
  const settled = settledRequests(detail.paymentRequests, detail.settlements, balances)
  if (settled.length === 0) return detail
  const now = new Date().toISOString()
  return {
    ...detail,
    paymentRequests: detail.paymentRequests.map((r) =>
      settled.includes(r) ? { ...r, status: 'cancelled', resolved_at: now } : r,
    ),
    activity: [
      ...settled.map((r) => demoActivity(
        detail.household.id, 'payment_request_closed', 'payment_request', r.id,
        `The request for ${r.amount} from ${detail.members.find((m) => m.id === r.from_member)?.name ?? 'Member'} was closed: nothing is owed any more`,
      )),
      ...detail.activity,
    ],
  }
}

// Demo seed data — realistic BDT transactions over ~3 months
function buildDemoData() {
  const now = new Date()
  const daysAgo = (n: number) => {
    const d = new Date(now)
    d.setDate(d.getDate() - n)
    return toISODateString(d)
  }
  const monthsAgoDay = (monthsBack: number, day: number) => {
    const targetMonth = now.getMonth() - monthsBack
    const y = now.getFullYear() + Math.floor(targetMonth / 12)
    const m = ((targetMonth % 12) + 12) % 12
    const maxDay = new Date(y, m + 1, 0).getDate()
    return toISODateString(new Date(y, m, Math.min(day, maxDay)))
  }

  const categories: Category[] = [
    { id: 'c1', user_id: 'demo', name: 'Food',             main_group: 'Food',      type: 'Expense', color_hex: '#F97316', is_default: true,  event_id: null, created_at: '' },
    { id: 'c2', user_id: 'demo', name: 'Coffee',           main_group: 'Coffee',    type: 'Expense', color_hex: '#F59E0B', is_default: true,  event_id: null, created_at: '' },
    { id: 'c3', user_id: 'demo', name: 'Rickshaw Fare',    main_group: 'Transport', type: 'Expense', color_hex: '#6C63FF', is_default: true,  event_id: null, created_at: '' },
    { id: 'c4', user_id: 'demo', name: 'Salary',           main_group: 'Income',    type: 'Income',  color_hex: '#10B981', is_default: true,  event_id: null, created_at: '' },
    { id: 'c5', user_id: 'demo', name: 'Shopping',         main_group: 'Shopping',  type: 'Expense', color_hex: '#A855F7', is_default: true,  event_id: null, created_at: '' },
    { id: 'c6', user_id: 'demo', name: 'Medical',          main_group: 'Medical',   type: 'Expense', color_hex: '#EF4444', is_default: true,  event_id: null, created_at: '' },
    { id: 'c7', user_id: 'demo', name: 'Uber/Pathao',      main_group: 'Transport', type: 'Expense', color_hex: '#06B6D4', is_default: true,  event_id: null, created_at: '' },
    { id: 'c8', user_id: 'demo', name: 'Phone Bill',       main_group: 'Utility',   type: 'Expense', color_hex: '#0EA5E9', is_default: true,  event_id: null, created_at: '' },
    { id: 'evc1', user_id: 'demo', name: 'Hotel',            main_group: 'Event',     type: 'Expense', color_hex: '#0EA5E9', is_default: false, event_id: 'ev1', created_at: '' },
    { id: 'evc2', user_id: 'demo', name: 'Boat & Sightseeing', main_group: 'Event',   type: 'Expense', color_hex: '#0EA5E9', is_default: false, event_id: 'ev1', created_at: '' },
    { id: 'evc3', user_id: 'demo', name: 'Stage & Decor',    main_group: 'Event',     type: 'Expense', color_hex: '#A855F7', is_default: false, event_id: 'ev2', created_at: '' },
  ]

  const events: FinEvent[] = [
    {
      id: 'ev1',
      user_id: 'demo',
      name: "Cox's Bazar Trip",
      description: 'Weekend trip with friends',
      color_hex: '#0EA5E9',
      start_date: daysAgo(3),
      end_date: null,
      budget: 15000,
      status: 'active',
      created_at: daysAgo(3),
    },
    {
      id: 'ev2',
      user_id: 'demo',
      name: "Cousin's Wedding",
      description: 'Gift, clothes & transport',
      color_hex: '#A855F7',
      start_date: daysAgo(12),
      end_date: daysAgo(10),
      budget: null,
      status: 'completed',
      created_at: daysAgo(12),
    },
  ]

  const rawTransactions = [
    { id: 't1',  user_id: 'demo', category_id: 'c4', event_id: null,  txn_date: daysAgo(1),  type: 'Income'  as const, amount: 45000, description: 'Monthly salary',         payment_method: 'Bank Transfer' as const, account: 'BRAC Bank Savings' as const, created_at: '' },
    { id: 't2',  user_id: 'demo', category_id: 'c1', event_id: null,  txn_date: daysAgo(1),  type: 'Expense' as const, amount: 280,   description: 'Lunch at office',        payment_method: 'Cash'          as const, account: 'Cash'               as const, created_at: '' },
    { id: 't3',  user_id: 'demo', category_id: 'c2', event_id: null,  txn_date: daysAgo(1),  type: 'Expense' as const, amount: 120,   description: 'Morning coffee',         payment_method: 'MFS - bKash'   as const, account: 'bKash'              as const, created_at: '' },
    { id: 't4',  user_id: 'demo', category_id: 'c3', event_id: null,  txn_date: daysAgo(2),  type: 'Expense' as const, amount: 40,    description: 'To office',              payment_method: 'Cash'          as const, account: 'Cash'               as const, created_at: '' },
    { id: 't5',  user_id: 'demo', category_id: 'c5', event_id: null,  txn_date: daysAgo(3),  type: 'Expense' as const, amount: 1800,  description: 'New shirt',              payment_method: 'Card'          as const, account: 'BRAC Bank Savings' as const, created_at: '' },
    { id: 't11', user_id: 'demo', category_id: 'evc1', event_id: 'ev1', txn_date: daysAgo(3),  type: 'Expense' as const, amount: 4200,  description: 'Sea view hotel room',    payment_method: 'MFS - bKash'   as const, account: 'bKash'              as const, created_at: '' },
    { id: 't12', user_id: 'demo', category_id: 'c1',   event_id: 'ev1', txn_date: daysAgo(2),  type: 'Expense' as const, amount: 2450,  description: 'Seafood dinner by beach', payment_method: 'Cash'          as const, account: 'Cash'               as const, created_at: '' },
    { id: 't15', user_id: 'demo', category_id: null,   event_id: 'ev1', txn_date: daysAgo(1),  type: 'Expense' as const, amount: 850,   description: 'Beach snacks & water',   payment_method: 'Cash'          as const, account: 'Cash'               as const, created_at: '' },
    { id: 't6',  user_id: 'demo', category_id: 'c1', event_id: null,  txn_date: daysAgo(4),  type: 'Expense' as const, amount: 350,   description: 'Dinner',                 payment_method: 'Cash'          as const, account: 'Cash'               as const, created_at: '' },
    { id: 't7',  user_id: 'demo', category_id: 'c7', event_id: null,  txn_date: daysAgo(5),  type: 'Expense' as const, amount: 180,   description: 'Pathao to Dhanmondi',    payment_method: 'MFS - bKash'   as const, account: 'bKash'              as const, created_at: '' },
    { id: 't8',  user_id: 'demo', category_id: 'c6', event_id: null,  txn_date: daysAgo(7),  type: 'Expense' as const, amount: 600,   description: 'Pharmacy',               payment_method: 'Cash'          as const, account: 'Cash'               as const, created_at: '' },
    { id: 't9',  user_id: 'demo', category_id: 'c2', event_id: null,  txn_date: daysAgo(8),  type: 'Expense' as const, amount: 250,   description: 'Starbucks',              payment_method: 'Card'          as const, account: 'BRAC Bank Savings' as const, created_at: '' },
    { id: 't10', user_id: 'demo', category_id: 'c1', event_id: null,  txn_date: daysAgo(10), type: 'Expense' as const, amount: 480,   description: 'Dinner with friend',     payment_method: 'Cash'          as const, account: 'Cash'               as const, created_at: '' },
    { id: 't13', user_id: 'demo', category_id: 'c5', event_id: 'ev2', txn_date: daysAgo(12), type: 'Expense' as const, amount: 3500,  description: 'Wedding gift & Panjabi', payment_method: 'Card'          as const, account: 'BRAC Bank Savings' as const, created_at: '' },
    { id: 't14', user_id: 'demo', category_id: 'c7', event_id: 'ev2', txn_date: daysAgo(10), type: 'Expense' as const, amount: 650,   description: 'Ride to convention hall', payment_method: 'MFS - bKash'   as const, account: 'bKash'              as const, created_at: '' },
    // Prior-month history for Smart Budget Suggestions & Recurring Auto-Detection
    { id: 't16', user_id: 'demo', category_id: 'c8', event_id: null, txn_date: monthsAgoDay(3, 10), type: 'Expense' as const, amount: 1200, description: 'Home Fiber Internet', payment_method: 'MFS - bKash' as const, account: 'bKash' as const, created_at: '' },
    { id: 't17', user_id: 'demo', category_id: 'c8', event_id: null, txn_date: monthsAgoDay(2, 10), type: 'Expense' as const, amount: 1200, description: 'Home Fiber Internet', payment_method: 'MFS - bKash' as const, account: 'bKash' as const, created_at: '' },
    { id: 't18', user_id: 'demo', category_id: 'c8', event_id: null, txn_date: monthsAgoDay(1, 10), type: 'Expense' as const, amount: 1200, description: 'Home Fiber Internet', payment_method: 'MFS - bKash' as const, account: 'bKash' as const, created_at: '' },
    { id: 't19', user_id: 'demo', category_id: 'c1', event_id: null, txn_date: daysAgo(28), type: 'Expense' as const, amount: 450, description: 'Fresh fruit box', payment_method: 'Cash' as const, account: 'Cash' as const, created_at: '' },
    { id: 't20', user_id: 'demo', category_id: 'c1', event_id: null, txn_date: daysAgo(21), type: 'Expense' as const, amount: 450, description: 'Fresh fruit box', payment_method: 'Cash' as const, account: 'Cash' as const, created_at: '' },
    { id: 't21', user_id: 'demo', category_id: 'c1', event_id: null, txn_date: daysAgo(14), type: 'Expense' as const, amount: 450, description: 'Fresh fruit box', payment_method: 'Cash' as const, account: 'Cash' as const, created_at: '' },
    { id: 't22', user_id: 'demo', category_id: 'c1', event_id: null, txn_date: daysAgo(7),  type: 'Expense' as const, amount: 450, description: 'Fresh fruit box', payment_method: 'Cash' as const, account: 'Cash' as const, created_at: '' },
    { id: 't23', user_id: 'demo', category_id: 'c7', event_id: null, txn_date: monthsAgoDay(3, 18), type: 'Expense' as const, amount: 950,  description: 'Uber & Pathao rides', payment_method: 'MFS - bKash' as const, account: 'bKash' as const, created_at: '' },
    { id: 't24', user_id: 'demo', category_id: 'c7', event_id: null, txn_date: monthsAgoDay(2, 16), type: 'Expense' as const, amount: 1100, description: 'Uber & Pathao rides', payment_method: 'MFS - bKash' as const, account: 'bKash' as const, created_at: '' },
    { id: 't25', user_id: 'demo', category_id: 'c7', event_id: null, txn_date: monthsAgoDay(1, 14), type: 'Expense' as const, amount: 1050, description: 'Uber & Pathao rides', payment_method: 'MFS - bKash' as const, account: 'bKash' as const, created_at: '' },
    { id: 't26', user_id: 'demo', category_id: 'c6', event_id: null, txn_date: monthsAgoDay(2, 22), type: 'Expense' as const, amount: 800,  description: 'Clinic checkup',      payment_method: 'Cash'        as const, account: 'Cash'  as const, created_at: '' },
    { id: 't27', user_id: 'demo', category_id: 'c6', event_id: null, txn_date: monthsAgoDay(1, 20), type: 'Expense' as const, amount: 700,  description: 'Vitamins & pharmacy', payment_method: 'Cash'        as const, account: 'Cash'  as const, created_at: '' },
    { id: 't28', user_id: 'demo', category_id: 'c3', event_id: null, txn_date: monthsAgoDay(3, 6),  type: 'Expense' as const, amount: 320,  description: 'Commute rickshaw',    payment_method: 'Cash'        as const, account: 'Cash'  as const, created_at: '' },
    { id: 't29', user_id: 'demo', category_id: 'c3', event_id: null, txn_date: monthsAgoDay(2, 8),  type: 'Expense' as const, amount: 360,  description: 'Commute rickshaw',    payment_method: 'Cash'        as const, account: 'Cash'  as const, created_at: '' },
    { id: 't30', user_id: 'demo', category_id: 'c3', event_id: null, txn_date: monthsAgoDay(1, 7),  type: 'Expense' as const, amount: 340,  description: 'Commute rickshaw',    payment_method: 'Cash'        as const, account: 'Cash'  as const, created_at: '' },
    { id: 't31', user_id: 'demo', category_id: 'c1', event_id: null, txn_date: monthsAgoDay(3, 12), type: 'Expense' as const, amount: 4200, description: 'Monthly groceries',   payment_method: 'Card'        as const, account: 'BRAC Bank Savings' as const, created_at: '' },
    { id: 't32', user_id: 'demo', category_id: 'c1', event_id: null, txn_date: monthsAgoDay(2, 12), type: 'Expense' as const, amount: 4600, description: 'Monthly groceries',   payment_method: 'Card'        as const, account: 'BRAC Bank Savings' as const, created_at: '' },
    { id: 't33', user_id: 'demo', category_id: 'c1', event_id: null, txn_date: monthsAgoDay(1, 12), type: 'Expense' as const, amount: 4400, description: 'Monthly groceries',   payment_method: 'Card'        as const, account: 'BRAC Bank Savings' as const, created_at: '' },
  ]
  const transactions: Transaction[] = rawTransactions.map((t) => ({
    ...t,
    category: categories.find((c) => c.id === t.category_id) ?? null,
    event: t.event_id ? (events.find((e) => e.id === t.event_id) ?? null) : null,
  }))

  const persons: Person[] = [
    { id: 'p1', user_id: 'demo', name: 'Rafiq Bhai',  relationship: 'Friend',           phone: null, notes: null, created_at: '' },
    { id: 'p2', user_id: 'demo', name: 'Mama',        relationship: 'Family',           phone: null, notes: null, created_at: '' },
    { id: 'p3', user_id: 'demo', name: 'Tariq',       relationship: 'Business Partner', phone: null, notes: null, created_at: '' },
    { id: 'p4', user_id: 'demo', name: 'Sadia',       relationship: 'Friend',           phone: null, notes: null, created_at: '' },
    { id: 'p5', user_id: 'demo', name: 'Office Petty', relationship: 'Colleague',       phone: null, notes: null, created_at: '' },
  ]

  // Rafiq Bhai has TWO separate Lent entries — demonstrates the aggregate
  // balance model: the person's true remaining is the sum across both
  // entries minus all their payments, not any single entry's amount.
  const rawLedgers = [
    { id: 'l1',  user_id: 'demo', person_id: 'p1', ledger_type: 'Lent' as const, total_amount: 5000,  start_date: daysAgo(30), reason: 'Borrowed for medical', payment_method: 'MFS - bKash'   as const, account: 'bKash'              as const, settled_date: null, doc_link: null, notes: null, created_at: '' },
    { id: 'l1b', user_id: 'demo', person_id: 'p1', ledger_type: 'Lent' as const, total_amount: 1000,  start_date: daysAgo(10), reason: 'Emergency top-up',     payment_method: 'MFS - bKash'   as const, account: 'bKash'              as const, settled_date: null, doc_link: null, notes: null, created_at: '' },
    { id: 'l2',  user_id: 'demo', person_id: 'p2', ledger_type: 'Lent' as const, total_amount: 10000, start_date: daysAgo(60), due_date: daysAgo(4), reason: 'House expense',        payment_method: 'Bank Transfer' as const, account: 'BRAC Bank Savings' as const, settled_date: null, doc_link: null, notes: null, created_at: '' },
    { id: 'l3',  user_id: 'demo', person_id: 'p3', ledger_type: 'Debt' as const, total_amount: 15000, start_date: daysAgo(45), due_date: daysAgo(-5), reason: 'Business capital',     payment_method: 'Bank Transfer' as const, account: 'BRAC Bank Savings' as const, settled_date: null, doc_link: null, notes: null, created_at: '' },
    { id: 'l4',  user_id: 'demo', person_id: 'p4', ledger_type: 'Lent' as const, total_amount: 800,   start_date: daysAgo(10), reason: 'Lunch split',          payment_method: 'Cash'          as const, account: 'Cash'               as const, settled_date: daysAgo(3), doc_link: null, notes: null, created_at: '' },
    { id: 'l5',  user_id: 'demo', person_id: 'p5', ledger_type: 'Debt' as const, total_amount: 2000,  start_date: daysAgo(20), reason: 'Petty cash advance',   payment_method: 'Cash'          as const, account: 'Cash'               as const, settled_date: null, doc_link: null, notes: null, created_at: '' },
  ]
  const ledgers: PersonLedger[] = rawLedgers.map((l) => ({ ...l, person: persons.find((p) => p.id === l.person_id) }))

  const payments: LedgerPayment[] = [
    { id: 'pay1', person_id: 'p1', ledger_type: 'Lent' as const, user_id: 'demo', amount: 2000, payment_date: daysAgo(15), payment_method: 'MFS - bKash', account: 'bKash', notes: null, created_at: '' },
    { id: 'pay2', person_id: 'p3', ledger_type: 'Debt' as const, user_id: 'demo', amount: 5000, payment_date: daysAgo(20), payment_method: 'Bank Transfer', account: 'BRAC Bank Savings', notes: null, created_at: '' },
    { id: 'pay3', person_id: 'p4', ledger_type: 'Lent' as const, user_id: 'demo', amount: 800,  payment_date: daysAgo(3),  payment_method: 'Cash', account: 'Cash', notes: 'Settled in full', created_at: '' },
  ]

  const investments: Investment[] = [
    { id: 'inv1', user_id: 'demo', name: 'Bashundhara Land Plot', category: 'Real Estate', company_name: null, committed_amount: 800000, start_date: daysAgo(300), end_date: null, market_value: 950000, doc_link: null, notes: null, created_at: '' },
    { id: 'inv2', user_id: 'demo', name: 'DSE Stock Portfolio',   category: 'Stocks',      company_name: 'Grameenphone, BRAC Bank', committed_amount: 150000, start_date: daysAgo(200), end_date: null, market_value: 172000, doc_link: null, notes: null, created_at: '' },
    { id: 'inv3', user_id: 'demo', name: 'Islami Bank FDR',       category: 'Fixed Deposit', company_name: 'Islami Bank Bangladesh', committed_amount: 300000, start_date: daysAgo(180), end_date: daysAgo(-185), market_value: null, doc_link: null, notes: null, created_at: '' },
  ]

  const investmentPayments: InvestmentPayment[] = [
    { id: 'ip1', investment_id: 'inv1', user_id: 'demo', amount: 500000, payment_date: daysAgo(300), payment_method: 'Bank Transfer', account: 'BRAC Bank Savings', notes: 'Booking amount', created_at: '' },
    { id: 'ip2', investment_id: 'inv1', user_id: 'demo', amount: 300000, payment_date: daysAgo(200), payment_method: 'Bank Transfer', account: 'BRAC Bank Savings', notes: 'Final installment', created_at: '' },
    { id: 'ip3', investment_id: 'inv2', user_id: 'demo', amount: 150000, payment_date: daysAgo(200), payment_method: 'Bank Transfer', account: 'Prime Bank', notes: null, created_at: '' },
    { id: 'ip4', investment_id: 'inv3', user_id: 'demo', amount: 300000, payment_date: daysAgo(180), payment_method: 'Bank Transfer', account: 'Islami Bank', notes: null, created_at: '' },
  ]

  const investmentReturns: InvestmentReturn[] = [
    { id: 'ir1', investment_id: 'inv1', user_id: 'demo', amount: 15000, return_date: daysAgo(240), return_type: 'Rent', payment_method: 'MFS - bKash', account: 'bKash', notes: 'Q1 rent', created_at: '' },
    { id: 'ir2', investment_id: 'inv1', user_id: 'demo', amount: 15000, return_date: daysAgo(150), return_type: 'Rent', payment_method: 'MFS - bKash', account: 'bKash', notes: 'Q2 rent', created_at: '' },
    { id: 'ir3', investment_id: 'inv1', user_id: 'demo', amount: 15000, return_date: daysAgo(60),  return_type: 'Rent', payment_method: 'MFS - bKash', account: 'bKash', notes: 'Q3 rent', created_at: '' },
    { id: 'ir4', investment_id: 'inv2', user_id: 'demo', amount: 3200,  return_date: daysAgo(90),  return_type: 'Dividend', payment_method: 'Bank Transfer', account: 'Prime Bank', notes: null, created_at: '' },
    { id: 'ir5', investment_id: 'inv2', user_id: 'demo', amount: 8000,  return_date: daysAgo(30),  return_type: 'Profit', payment_method: 'Bank Transfer', account: 'Prime Bank', notes: 'Partial share sale', created_at: '' },
  ]

  const recurringRules: RecurringRule[] = [
    {
      id: 'r1', user_id: 'demo', category_id: 'c4', type: 'Income', amount: 45000,
      description: 'Monthly salary', cadence: 'Monthly',
      start_date: daysAgo(95), end_date: null,
      payment_method: 'Bank Transfer', account: 'BRAC Bank Savings',
      is_active: true, last_materialized_date: daysAgo(35), created_at: '',
      category: categories.find((c) => c.id === 'c4') ?? null,
    },
    {
      id: 'r2', user_id: 'demo', category_id: 'c8', type: 'Expense', amount: 599,
      description: 'Phone bill', cadence: 'Monthly',
      start_date: daysAgo(65), end_date: null,
      payment_method: 'MFS - bKash', account: 'bKash',
      is_active: true, last_materialized_date: daysAgo(35), created_at: '',
      category: categories.find((c) => c.id === 'c8') ?? null,
    },
    {
      id: 'r3', user_id: 'demo', category_id: 'c1', type: 'Expense', amount: 800,
      description: 'Weekly groceries', cadence: 'Weekly',
      start_date: daysAgo(30), end_date: null,
      payment_method: 'Cash', account: 'Cash',
      is_active: true, last_materialized_date: daysAgo(2), created_at: '',
      category: categories.find((c) => c.id === 'c1') ?? null,
    },
  ]

  const budgets: BudgetLimit[] = [
    {
      id: 'b1', user_id: 'demo', category_id: 'c1', monthly_limit: 5000,
      rollover: false, created_at: daysAgo(60), category: categories.find((c) => c.id === 'c1') ?? null,
    },
    {
      id: 'b2', user_id: 'demo', category_id: 'c2', monthly_limit: 1500,
      rollover: false, created_at: daysAgo(60), category: categories.find((c) => c.id === 'c2') ?? null,
    },
    {
      id: 'b3', user_id: 'demo', category_id: 'c5', monthly_limit: 4000,
      rollover: false, created_at: daysAgo(60), category: categories.find((c) => c.id === 'c5') ?? null,
    },
  ]

  const households: Record<string, HouseholdDetail> = {
    [DEMO_HOUSEHOLD.household.id]: structuredClone(DEMO_HOUSEHOLD),
    [DEMO_ARCHIVED_HOUSEHOLD.household.id]: structuredClone(DEMO_ARCHIVED_HOUSEHOLD),
  }

  const notifications: AppNotification[] = structuredClone(DEMO_NOTIFICATIONS)

  const balanceEntries: BalanceEntry[] = [
    { id: 'bal1', user_id: 'demo', kind: 'set', amount: 52000, entry_date: daysAgo(20), note: null, created_at: '' },
    { id: 'bal2', user_id: 'demo', kind: 'add', amount: 3000, entry_date: daysAgo(6), note: 'Eid savings from the drawer', payment_method: 'Cash', account: 'Cash', created_at: '' },
  ]
  const methodBase = { user_id: 'demo', to_payment_method: null, to_account: null, note: null, created_at: '' }
  const balanceMethodEntries: BalanceMethodEntry[] = [
    { ...methodBase, id: 'balm1', kind: 'set', payment_method: 'Cash', account: 'Cash', amount: 6000, entry_date: daysAgo(20) },
    { ...methodBase, id: 'balm2', kind: 'set', payment_method: 'MFS - bKash', account: 'bKash', amount: 10000, entry_date: daysAgo(20) },
    { ...methodBase, id: 'balm3', kind: 'set', payment_method: 'Bank Transfer', account: 'BRAC Bank Savings', amount: 30000, entry_date: daysAgo(20) },
    { ...methodBase, id: 'balm4', kind: 'move', payment_method: 'MFS - bKash', account: 'bKash', to_payment_method: 'Cash', to_account: 'Cash', amount: 2000, entry_date: daysAgo(9) },
  ]
  const balanceSettings: BalanceSettings = { includeLedger: true, includeInvestments: false }

  const inMonths = (n: number) => {
    const d = new Date()
    return toISODateString(new Date(d.getFullYear(), d.getMonth() + n, 28))
  }
  const savingsGoals: SavingsGoal[] = [
    { id: 'goal1', user_id: 'demo', name: 'New laptop', target_amount: 60000, deadline: inMonths(6), completed_at: null, created_at: '' },
    { id: 'goal2', user_id: 'demo', name: 'Emergency fund', target_amount: 100000, deadline: null, completed_at: null, created_at: '' },
  ]
  const savingsGoalEntries: SavingsGoalEntry[] = [
    { id: 'goale1', user_id: 'demo', goal_id: 'goal1', amount: 10000, entry_date: daysAgo(18), created_at: '' },
    { id: 'goale2', user_id: 'demo', goal_id: 'goal1', amount: 8000, entry_date: daysAgo(5), created_at: '' },
    { id: 'goale3', user_id: 'demo', goal_id: 'goal2', amount: 25000, entry_date: daysAgo(18), created_at: '' },
    { id: 'goale4', user_id: 'demo', goal_id: 'goal2', amount: -5000, entry_date: daysAgo(3), created_at: '' },
  ]

  return { transactions, categories, events, budgets, persons, ledgers, payments, investments, investmentReturns, investmentPayments, recurringRules, households, notifications, balanceEntries, balanceMethodEntries, balanceSettings, savingsGoals, savingsGoalEntries }
}

export const useDemoStore = create<DemoState>((set, get) => ({
  isDemo: false,
  transactions: [],
  categories: [],
  events: [],
  budgets: [],
  persons: [],
  ledgers: [],
  payments: [],
  investments: [],
  investmentReturns: [],
  investmentPayments: [],
  recurringRules: [],
  households: {},
  notifications: [],
  balanceEntries: [],
  balanceMethodEntries: [],
  balanceSettings: { includeLedger: true, includeInvestments: false },
  savingsGoals: [],
  savingsGoalEntries: [],

  addBalanceMethodEntries: (entries) => set((s) => ({ balanceMethodEntries: [...s.balanceMethodEntries, ...entries] })),
  removeBalanceMethodEntries: (ids) => set((s) => ({ balanceMethodEntries: s.balanceMethodEntries.filter((e) => !ids.includes(e.id)) })),
  addBalanceEntries: (entries) => set((s) => ({ balanceEntries: [...s.balanceEntries, ...entries] })),
  removeBalanceEntries: (ids) => set((s) => ({ balanceEntries: s.balanceEntries.filter((e) => !ids.includes(e.id)) })),
  setBalanceSettings: (balanceSettings) => set({ balanceSettings }),
  setSavings: (next) => set(next),

  markNotificationsRead: (ids) => set((s) => {
    const now = new Date().toISOString()
    return {
      notifications: s.notifications.map((n) => {
        if (n.read_at) return n
        if (ids && ids.length > 0 && !ids.includes(n.id)) return n
        return { ...n, read_at: now }
      }),
    }
  }),

  enterDemo: () => {
    const data = buildDemoData()
    set({ isDemo: true, ...data })
  },

  exitDemo: () => set({
    isDemo: false,
    transactions: [],
    categories: [],
    events: [],
    budgets: [],
    persons: [],
    ledgers: [],
    payments: [],
    investments: [],
    investmentReturns: [],
    investmentPayments: [],
    recurringRules: [],
    households: {},
    notifications: [],
    balanceEntries: [],
    balanceMethodEntries: [],
    savingsGoals: [],
    savingsGoalEntries: [],
  }),

  // Demo mode mutations operate strictly in memory — session changes remain
  // interactive and reset on exitDemo() or page reload.
  addTransaction: (txn) => set((s) => ({
    transactions: [
      {
        ...txn,
        shared_expense_id: txn.shared_expense_id ?? null,
        settlement_id: txn.settlement_id ?? null,
        event: txn.event_id ? (s.events.find((e) => e.id === txn.event_id) ?? txn.event ?? null) : null,
      },
      ...s.transactions,
    ],
  })),
  updateTransaction: (id, fields) => {
    let updated: Transaction | undefined
    set((s) => ({
      transactions: s.transactions.map((t) => {
        if (t.id !== id) return t
        const nextCategory = fields.category_id !== undefined
          ? (s.categories.find((c) => c.id === fields.category_id) ?? null)
          : t.category
        const nextEvent = fields.event_id !== undefined
          ? (fields.event_id ? (s.events.find((e) => e.id === fields.event_id) ?? null) : null)
          : t.event
        updated = { ...t, ...fields, category: nextCategory, event: nextEvent }
        return updated
      }),
    }))
    return updated ?? get().transactions.find((t) => t.id === id)
  },
  removeTransaction: (id) => set((s) => ({ transactions: s.transactions.filter((t) => t.id !== id) })),

  addCategory: (cat) => set((s) => ({ categories: [...s.categories, cat] })),
  updateCategory: (id, fields) => set((s) => {
    const categories = s.categories.map((c) => (c.id === id ? { ...c, ...fields } : c))
    const transactions = s.transactions.map((t) => (
      t.category_id === id && t.category
        ? { ...t, category: { ...t.category, ...fields } }
        : t
    ))
    return { categories, transactions }
  }),
  removeCategory: (id) => set((s) => ({
    categories: s.categories.filter((c) => c.id !== id),
    budgets: s.budgets.filter((b) => b.category_id !== id),
    transactions: s.transactions.map((t) => (
      t.category_id === id ? { ...t, category_id: null, category: null } : t
    )),
  })),
  addEvent: (event) => set((s) => ({ events: [event, ...s.events] })),
  updateEvent: (id, fields) => {
    let updated: FinEvent | undefined
    set((s) => {
      const events = s.events.map((e) => {
        if (e.id !== id) return e
        updated = { ...e, ...fields }
        return updated
      })
      const transactions = s.transactions.map((t) => (
        t.event_id === id && updated
          ? { ...t, event: updated }
          : t
      ))
      return { events, transactions }
    })
    return updated ?? get().events.find((e) => e.id === id)
  },
  removeEvent: (id) => set((s) => {
    const deletedCatIds = new Set(s.categories.filter((c) => c.event_id === id).map((c) => c.id))
    return {
      events: s.events.filter((e) => e.id !== id),
      categories: s.categories.filter((c) => c.event_id !== id),
      transactions: s.transactions.map((t) => {
        const nextCat = t.category_id && deletedCatIds.has(t.category_id)
          ? { category_id: null, category: null }
          : {}
        const nextEvent = t.event_id === id ? { event_id: null, event: null } : {}
        return Object.keys(nextCat).length || Object.keys(nextEvent).length
          ? { ...t, ...nextCat, ...nextEvent }
          : t
      }),
    }
  }),
  renameMainGroup: (oldName, newName) => set((s) => ({
    categories: s.categories.map((c) => (!c.event_id && c.main_group === oldName ? { ...c, main_group: newName } : c)),
    transactions: s.transactions.map((t) => (
      t.category && !t.category.event_id && t.category.main_group === oldName
        ? { ...t, category: { ...t.category, main_group: newName } }
        : t
    )),
  })),
  deleteMainGroup: (groupName) => set((s) => {
    const removedIds = new Set(s.categories.filter((c) => !c.event_id && c.main_group === groupName).map((c) => c.id))
    return {
      categories: s.categories.filter((c) => !(!c.event_id && c.main_group === groupName)),
      budgets: s.budgets.filter((b) => !removedIds.has(b.category_id)),
      transactions: s.transactions.map((t) => (
        t.category_id && removedIds.has(t.category_id) ? { ...t, category_id: null, category: null } : t
      )),
    }
  }),

  upsertBudget: (data) => {
    let result: BudgetLimit | undefined
    set((s) => {
      const cat = s.categories.find((c) => c.id === data.category_id) ?? null
      const existing = s.budgets.find((b) => b.category_id === data.category_id)
      if (existing) {
        result = {
          ...existing,
          monthly_limit: data.monthly_limit,
          ...(data.rollover !== undefined && { rollover: data.rollover }),
          category: cat,
        }
        return { budgets: s.budgets.map((b) => (b.id === existing.id ? result! : b)) }
      }
      result = {
        id: `demo-budget-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        user_id: 'demo',
        category_id: data.category_id,
        monthly_limit: data.monthly_limit,
        rollover: data.rollover ?? false,
        created_at: new Date().toISOString(),
        category: cat,
      }
      return { budgets: [...s.budgets, result] }
    })
    return result!
  },
  removeBudget: (id) => set((s) => ({ budgets: s.budgets.filter((b) => b.id !== id) })),

  addRecurringRule: (rule) => set((s) => ({ recurringRules: [rule, ...s.recurringRules] })),
  updateRecurringRule: (id, fields) => {
    let updated: RecurringRule | undefined
    set((s) => ({
      recurringRules: s.recurringRules.map((r) => {
        if (r.id !== id) return r
        const nextCategory = fields.category_id !== undefined
          ? (s.categories.find((c) => c.id === fields.category_id) ?? null)
          : r.category
        updated = { ...r, ...fields, category: nextCategory }
        return updated
      }),
    }))
    return updated ?? get().recurringRules.find((r) => r.id === id)
  },
  removeRecurringRule: (id) => set((s) => ({ recurringRules: s.recurringRules.filter((r) => r.id !== id) })),

  addPerson: (person) => set((s) => ({ persons: [...s.persons, person] })),
  updatePerson: (id, fields) => {
    let updated: Person | undefined
    set((s) => ({
      persons: s.persons.map((p) => {
        if (p.id !== id) return p
        updated = { ...p, ...fields }
        return updated
      }),
    }))
    return updated ?? get().persons.find((p) => p.id === id)
  },
  removePerson: (id) => set((s) => ({
    persons: s.persons.filter((p) => p.id !== id),
    ledgers: s.ledgers.filter((l) => l.person_id !== id),
    payments: s.payments.filter((pay) => pay.person_id !== id),
  })),

  addLedger: (entry) => set((s) => ({ ledgers: [entry, ...s.ledgers] })),
  updateLedger: (id, fields) => {
    let updated: PersonLedger | undefined
    set((s) => ({
      ledgers: s.ledgers.map((l) => {
        if (l.id !== id) return l
        updated = { ...l, ...fields }
        return updated
      }),
    }))
    return updated ?? get().ledgers.find((l) => l.id === id)
  },
  removeLedger: (id) => set((s) => {
    const target = s.ledgers.find((l) => l.id === id)
    const ledgers = s.ledgers.filter((l) => l.id !== id)
    if (!target) return { ledgers }
    const hasRemaining = ledgers.some(
      (l) => l.person_id === target.person_id && l.ledger_type === target.ledger_type,
    )
    const payments = hasRemaining
      ? s.payments
      : s.payments.filter((p) => !(p.person_id === target.person_id && p.ledger_type === target.ledger_type))
    return { ledgers, payments }
  }),

  addPayment: (payment) => set((s) => ({ payments: [...s.payments, payment] })),
  updatePayment: (id, fields) => {
    let updated: LedgerPayment | undefined
    set((s) => ({
      payments: s.payments.map((p) => {
        if (p.id !== id) return p
        updated = { ...p, ...fields }
        return updated
      }),
    }))
    return updated ?? get().payments.find((p) => p.id === id)
  },
  removePayment: (id) => set((s) => ({ payments: s.payments.filter((p) => p.id !== id) })),

  addInvestment: (inv) => set((s) => ({ investments: [inv, ...s.investments] })),
  updateInvestment: (id, fields) => {
    let updated: Investment | undefined
    set((s) => ({
      investments: s.investments.map((i) => {
        if (i.id !== id) return i
        updated = { ...i, ...fields }
        return updated
      }),
    }))
    return updated ?? get().investments.find((i) => i.id === id)
  },
  removeInvestment: (id) => set((s) => ({
    investments: s.investments.filter((i) => i.id !== id),
    investmentPayments: s.investmentPayments.filter((p) => p.investment_id !== id),
    investmentReturns: s.investmentReturns.filter((r) => r.investment_id !== id),
  })),

  addInvestmentPayment: (payment) => set((s) => ({
    investmentPayments: [...s.investmentPayments, payment],
  })),
  updateInvestmentPayment: (id, fields) => {
    let updated: InvestmentPayment | undefined
    set((s) => ({
      investmentPayments: s.investmentPayments.map((p) => {
        if (p.id !== id) return p
        updated = { ...p, ...fields }
        return updated
      }),
    }))
    return updated ?? get().investmentPayments.find((p) => p.id === id)
  },
  removeInvestmentPayment: (id) => set((s) => ({
    investmentPayments: s.investmentPayments.filter((p) => p.id !== id),
  })),

  addInvestmentReturn: (ret) => set((s) => ({
    investmentReturns: [...s.investmentReturns, ret],
  })),
  updateInvestmentReturn: (id, fields) => {
    let updated: InvestmentReturn | undefined
    set((s) => ({
      investmentReturns: s.investmentReturns.map((r) => {
        if (r.id !== id) return r
        updated = { ...r, ...fields }
        return updated
      }),
    }))
    return updated ?? get().investmentReturns.find((r) => r.id === id)
  },
  removeInvestmentReturn: (id) => set((s) => ({
    investmentReturns: s.investmentReturns.filter((r) => r.id !== id),
  })),

  createHousehold: (v) => {
    const id = `demo-h-${crypto.randomUUID().slice(0, 8)}`
    const now = new Date().toISOString()
    const rawCode = v.invite_code ? normalizeInviteCode(v.invite_code) : ''
    const inviteCode = rawCode && isValidInviteCode(rawCode) ? rawCode : generateRandomInviteCode()
    const ownerName = v.myName?.trim() || 'You'
    const owner: HouseholdMember = {
      id: DEMO_MEMBER_ID,
      household_id: id,
      user_id: 'demo',
      name: ownerName,
      role: 'owner',
      status: 'active',
      left_at: null,
      color_hex: '#4FA981',
      payout_info: null,
      default_split_weight: 1,
      created_at: now,
    }
    const activity: HouseholdActivity = {
      id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
      household_id: id,
      actor_member_id: DEMO_MEMBER_ID,
      actor_name: ownerName,
      action: 'household_created',
      entity_type: 'household',
      entity_id: id,
      summary: `Created household "${v.name.trim()}"`,
      metadata: {},
      created_at: now,
    }
    const detail: HouseholdDetail = {
      household: {
        id,
        name: v.name.trim(),
        currency: v.currency.trim().toUpperCase(),
        invite_code: inviteCode,
        color_hex: v.color_hex || DEFAULT_HOUSEHOLD_COLOR,
        description: v.description?.trim() || null,
        monthly_budget: null,
        status: 'active',
        disabled_at: null,
        disabled_by: null,
        invite_enabled: true,
        members_can_invite: false,
        who_can_log_for_others: 'admins_only',
        created_by: 'demo',
        created_at: now,
      },
      members: [owner],
      expenses: [],
      settlements: [],
      categories: makeDefaultCategories(id),
      paymentMethods: makeDefaultPaymentMethods(id),
      paymentRequests: [],
      editRequests: [],
      recurringBills: [],
      activity: [activity],
    }
    set((s) => ({ households: { ...s.households, [id]: detail } }))
    return id
  },

  updateHouseholdSettings: (v) => set((s) => {
    const target = s.households[v.householdId]
    if (!target || target.household.status !== 'active') return s
    const now = new Date().toISOString()
    const act: HouseholdActivity = {
      id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
      household_id: v.householdId,
      actor_member_id: DEMO_MEMBER_ID,
      actor_name: 'You',
      action: 'settings_updated',
      entity_type: 'household',
      entity_id: v.householdId,
      summary: 'Updated household settings',
      metadata: {},
      created_at: now,
    }
    return {
      households: {
        ...s.households,
        [v.householdId]: {
          ...target,
          household: {
            ...target.household,
            name: v.name?.trim() || target.household.name,
            description: v.description === undefined ? target.household.description : (v.description?.trim() || null),
            color_hex: v.color_hex || target.household.color_hex,
            monthly_budget: v.clear_monthly_budget
              ? null
              : (v.monthly_budget !== undefined ? v.monthly_budget : target.household.monthly_budget),
            invite_enabled: v.invite_enabled ?? target.household.invite_enabled,
            members_can_invite: v.members_can_invite ?? target.household.members_can_invite,
            who_can_log_for_others: v.who_can_log_for_others ?? target.household.who_can_log_for_others,
          },
          activity: [act, ...target.activity],
        },
      },
    }
  }),

  setHouseholdStatus: ({ householdId, status }) => set((s) => {
    const target = s.households[householdId]
    if (!target) return s
    const now = new Date().toISOString()
    const act: HouseholdActivity = {
      id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
      household_id: householdId,
      actor_member_id: DEMO_MEMBER_ID,
      actor_name: 'You',
      action: status === 'disabled' ? 'household_disabled' : 'household_reopened',
      entity_type: 'household',
      entity_id: householdId,
      summary: status === 'disabled'
        ? `Closed household "${target.household.name}" (read-only)`
        : `Re-opened household "${target.household.name}"`,
      metadata: {},
      created_at: now,
    }
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          household: {
            ...target.household,
            status,
            disabled_at: status === 'disabled' ? now : null,
            disabled_by: status === 'disabled' ? 'demo' : null,
          },
          activity: [act, ...target.activity],
        },
      },
    }
  }),

  setHouseholdInviteCode: ({ householdId, inviteCode }) => {
    const code = inviteCode && inviteCode.trim()
      ? normalizeInviteCode(inviteCode)
      : generateRandomInviteCode()
    if (!isValidInviteCode(code)) {
      throw new Error('Invite code must be 8-24 lowercase letters, numbers, or hyphens')
    }
    set((s) => {
      const target = s.households[householdId]
      if (!target || target.household.status !== 'active') return s
      return {
        households: {
          ...s.households,
          [householdId]: {
            ...target,
            household: { ...target.household, invite_code: code },
          },
        },
      }
    })
    return code
  },

  transferHouseholdOwnership: ({ householdId, newOwnerMemberId }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    const nextOwner = target.members.find((m) => m.id === newOwnerMemberId && m.status === 'active' && m.user_id)
    if (!nextOwner) return s
    const now = new Date().toISOString()
    const act: HouseholdActivity = {
      id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
      household_id: householdId,
      actor_member_id: DEMO_MEMBER_ID,
      actor_name: 'You',
      action: 'ownership_transferred',
      entity_type: 'member',
      entity_id: nextOwner.id,
      summary: `Transferred ownership to ${nextOwner.name}`,
      metadata: {},
      created_at: now,
    }
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          members: target.members.map((m) => {
            if (m.role === 'owner' && m.status === 'active') return { ...m, role: 'admin' as HouseholdRole }
            if (m.id === newOwnerMemberId) return { ...m, role: 'owner' as HouseholdRole }
            return m
          }),
          activity: [act, ...target.activity],
        },
      },
    }
  }),

  setHouseholdMemberRole: ({ householdId, memberId, role }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    const member = target.members.find((m) => m.id === memberId && m.status === 'active')
    if (!member || member.role === 'owner') return s
    const now = new Date().toISOString()
    const act: HouseholdActivity = {
      id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
      household_id: householdId,
      actor_member_id: DEMO_MEMBER_ID,
      actor_name: 'You',
      action: 'member_role_changed',
      entity_type: 'member',
      entity_id: memberId,
      summary: `Changed ${member.name}'s role to ${role}`,
      metadata: {},
      created_at: now,
    }
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          members: target.members.map((m) => (m.id === memberId ? { ...m, role } : m)),
          activity: [act, ...target.activity],
        },
      },
    }
  }),

  updateMyHouseholdProfile: ({ householdId, name, color_hex, payout_info }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          members: target.members.map((m) => {
            if (m.user_id !== 'demo' || m.status !== 'active') return m
            return {
              ...m,
              name: name?.trim() || m.name,
              color_hex: color_hex || m.color_hex,
              payout_info: payout_info === undefined ? m.payout_info : (payout_info?.trim() || null),
            }
          }),
        },
      },
    }
  }),

  leaveHousehold: (householdId) => set((s) => {
    const target = s.households[householdId]
    if (!target) return s
    const me = target.members.find((m) => m.user_id === 'demo' && m.status === 'active')
    if (!me || me.role === 'owner') return s
    const next = { ...s.households }
    delete next[householdId]
    return { households: next }
  }),

  unlinkPlaceholderMember: ({ householdId, memberId }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          members: target.members.map((m) => (m.id === memberId && m.role === 'member' ? { ...m, user_id: null } : m)),
        },
      },
    }
  }),

  addHouseholdCategory: ({ householdId, name }) => {
    const clean = name.trim()
    const created: HouseholdCategory = {
      id: `demo-cat-${crypto.randomUUID().slice(0, 8)}`,
      household_id: householdId,
      name: clean,
      is_default: false,
      created_by: 'demo',
      created_at: new Date().toISOString(),
    }
    set((s) => {
      const target = s.households[householdId]
      if (!target || target.household.status !== 'active') return s
      if (target.categories.some((c) => c.name.toLowerCase() === clean.toLowerCase())) return s
      return {
        households: {
          ...s.households,
          [householdId]: { ...target, categories: [...target.categories, created] },
        },
      }
    })
    return created
  },

  deleteHouseholdCategory: ({ householdId, id }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          categories: target.categories.filter((c) => c.id !== id || c.is_default),
        },
      },
    }
  }),

  addHouseholdPaymentMethod: ({ householdId, name }) => {
    const clean = name.trim()
    const created: HouseholdPaymentMethod = {
      id: `demo-pm-${crypto.randomUUID().slice(0, 8)}`,
      household_id: householdId,
      name: clean,
      is_default: false,
      created_by: 'demo',
      created_at: new Date().toISOString(),
    }
    set((s) => {
      const target = s.households[householdId]
      if (!target || target.household.status !== 'active') return s
      if (target.paymentMethods.some((pm) => pm.name.toLowerCase() === clean.toLowerCase())) return s
      return {
        households: {
          ...s.households,
          [householdId]: { ...target, paymentMethods: [...target.paymentMethods, created] },
        },
      }
    })
    return created
  },

  deleteHouseholdPaymentMethod: ({ householdId, id }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          paymentMethods: target.paymentMethods.filter((pm) => pm.id !== id || pm.is_default),
        },
      },
    }
  }),

  saveSharedExpense: (v) => {
    const id = v.id ?? `demo-e-${crypto.randomUUID().slice(0, 8)}`
    const now = new Date().toISOString()
    const freshGrace = new Date(Date.now() + 7 * 60 * 1000).toISOString()
    set((s) => {
      const target = s.households[v.household_id]
      if (!target || target.household.status !== 'active') return s
      const existing = v.id ? target.expenses.find((e) => e.id === v.id) : undefined
      const me = target.members.find((m) => m.user_id === 'demo' && m.status === 'active')
      const approvedReq = existing && me
        ? target.editRequests.find(
            (er) => er.expense_id === existing.id && er.requested_by_member === me.id && er.status === 'approved',
          )
        : undefined
      const nextGrace = existing
        ? (approvedReq ? freshGrace : existing.grace_until)
        : freshGrace
      const saved: SharedExpense = {
        id,
        household_id: v.household_id,
        paid_by: v.paid_by,
        amount: v.amount,
        description: v.description,
        category: v.category,
        expense_date: v.expense_date,
        notes: v.notes,
        payment_method: v.payment_method ?? existing?.payment_method ?? null,
        receipt_path: v.clear_receipt ? null : (v.receipt_path ?? existing?.receipt_path ?? null),
        grace_until: nextGrace,
        updated_at: existing ? now : null,
        updated_by: existing ? 'demo' : null,
        created_by: existing?.created_by ?? 'demo',
        created_at: existing?.created_at ?? now,
        splits: v.splits.map((sp) => ({ ...sp })),
      }
      const nextExpenses = existing
        ? target.expenses.map((e) => (e.id === v.id ? saved : e))
        : [saved, ...target.expenses]
      nextExpenses.sort((a, b) => b.expense_date.localeCompare(a.expense_date))
      const act: HouseholdActivity = {
        id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
        household_id: v.household_id,
        actor_member_id: me?.id ?? DEMO_MEMBER_ID,
        actor_name: me?.name ?? 'You',
        action: existing ? 'expense_updated' : 'expense_created',
        entity_type: 'expense',
        entity_id: id,
        summary: existing ? `Edited "${v.description}"` : `Added "${v.description}" (${v.amount})`,
        metadata: existing
          ? {
              before: {
                description: existing.description,
                amount: existing.amount,
                paid_by: existing.paid_by,
                date: existing.expense_date,
              },
              after: {
                description: v.description,
                amount: v.amount,
                paid_by: v.paid_by,
                date: v.expense_date,
              },
            }
          : { amount: v.amount, paid_by: v.paid_by },
        created_at: now,
      }
      return {
        households: {
          ...s.households,
          [v.household_id]: closeSettledRequests({
            ...target,
            expenses: nextExpenses,
            editRequests: approvedReq
              ? target.editRequests.map((er) => (er.id === approvedReq.id ? { ...er, status: 'consumed' } : er))
              : target.editRequests,
            activity: [act, ...target.activity],
          }),
        },
      }
    })
    return id
  },

  deleteSharedExpense: ({ id, householdId }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    const exp = target.expenses.find((e) => e.id === id)
    const now = new Date().toISOString()
    const act: HouseholdActivity[] = exp
      ? [{
          id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
          household_id: householdId,
          actor_member_id: DEMO_MEMBER_ID,
          actor_name: 'You',
          action: 'expense_deleted',
          entity_type: 'expense',
          entity_id: id,
          summary: `Deleted "${exp.description}" (${exp.amount})`,
          metadata: {},
          created_at: now,
        }]
      : []
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          expenses: target.expenses.filter((e) => e.id !== id),
          activity: [...act, ...target.activity],
        },
      },
      transactions: s.transactions.map((t) => (
        t.shared_expense_id === id ? { ...t, shared_expense_id: null } : t
      )),
    }
  }),

  requestExpenseEdit: ({ householdId, expenseId, reason }) => {
    const id = `demo-er-${crypto.randomUUID().slice(0, 8)}`
    const now = new Date().toISOString()
    set((s) => {
      const target = s.households[householdId]
      if (!target || target.household.status !== 'active') return s
      return {
        households: {
          ...s.households,
          [householdId]: {
            ...target,
            editRequests: [
              {
                id,
                household_id: householdId,
                expense_id: expenseId,
                requested_by_member: DEMO_MEMBER_ID,
                reason: reason.trim(),
                status: 'pending',
                reviewed_by_member: null,
                review_note: null,
                created_at: now,
                reviewed_at: null,
              },
              ...target.editRequests,
            ],
          },
        },
      }
    })
    return id
  },

  respondExpenseEditRequest: ({ householdId, requestId, decision, note }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    const now = new Date().toISOString()
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          editRequests: target.editRequests.map((er) =>
            er.id === requestId
              ? { ...er, status: decision, reviewed_by_member: DEMO_MEMBER_ID, review_note: note ?? null, reviewed_at: now }
              : er,
          ),
        },
      },
    }
  }),

  saveSettlement: (v) => {
    const id = v.id ?? `demo-s-${crypto.randomUUID().slice(0, 8)}`
    set((s) => {
      const target = s.households[v.household_id]
      if (!target || target.household.status !== 'active') return s
      const now = new Date().toISOString()
      const existing = v.id ? target.settlements.find((st) => st.id === v.id) : undefined
      const saved: HouseholdSettlement = {
        id,
        household_id: v.household_id,
        from_member: v.from_member,
        to_member: v.to_member,
        amount: v.amount,
        extra_kept: existing?.extra_kept ?? 0,
        settled_on: v.settled_on,
        note: v.note,
        status: v.status ?? existing?.status ?? 'verified',
        payment_method: v.payment_method ?? existing?.payment_method ?? null,
        reference_code: v.reference_code ?? existing?.reference_code ?? null,
        receipt_path: v.receipt_path ?? existing?.receipt_path ?? null,
        verified_by: existing?.verified_by ?? ((v.status ?? 'verified') === 'verified' ? 'demo' : null),
        verified_at: existing?.verified_at ?? ((v.status ?? 'verified') === 'verified' ? now : null),
        rejection_reason: existing?.rejection_reason ?? null,
        voided_by: existing?.voided_by ?? null,
        voided_at: existing?.voided_at ?? null,
        void_reason: existing?.void_reason ?? null,
        verified_by_proxy: existing?.verified_by_proxy ?? false,
        request_id: v.request_id ?? existing?.request_id ?? null,
        created_by: existing?.created_by ?? 'demo',
        created_at: existing?.created_at ?? now,
      }
      const nextSettlements = existing
        ? target.settlements.map((st) => (st.id === v.id ? saved : st))
        : [saved, ...target.settlements]
      nextSettlements.sort((a, b) => b.settled_on.localeCompare(a.settled_on))
      return {
        households: {
          ...s.households,
          [v.household_id]: { ...target, settlements: nextSettlements },
        },
      }
    })
    return id
  },

  submitSettlement: (v) => {
    const id = `demo-s-${crypto.randomUUID().slice(0, 8)}`
    set((s) => {
      const target = s.households[v.household_id]
      if (!target || target.household.status !== 'active') return s
      const waiting = waitingPayments(target.settlements, v.from_member, v.to_member).total
      const balances = computeBalances(target.members.map((m) => m.id), target.expenses, target.settlements)
      if (isCoveredByWaiting(waiting, v.from_member, v.to_member, balances)) {
        throw new Error('A payment is already waiting to be confirmed. Change or cancel that one.')
      }
      const request = currentRequests(target.paymentRequests).find(
        (r) => r.from_member === v.from_member && r.to_member === v.to_member && !isRequestAnswered(r, target.settlements),
      )
      const now = new Date().toISOString()
      const fromMember = target.members.find((m) => m.id === v.from_member)
      const toMember = target.members.find((m) => m.id === v.to_member)
      const saved: HouseholdSettlement = {
        id,
        household_id: v.household_id,
        from_member: v.from_member,
        to_member: v.to_member,
        amount: v.amount,
        extra_kept: v.extra_kept ?? 0,
        settled_on: v.settled_on,
        note: v.note ?? null,
        status: 'pending',
        payment_method: v.payment_method ?? null,
        reference_code: v.reference_code ?? null,
        receipt_path: v.receipt_path ?? null,
        verified_by: null,
        verified_at: null,
        rejection_reason: null,
        voided_by: null,
        voided_at: null,
        void_reason: null,
        verified_by_proxy: fromMember?.user_id === null,
        request_id: request?.id ?? null,
        created_by: 'demo',
        created_at: now,
      }
      const act: HouseholdActivity = {
        id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
        household_id: v.household_id,
        actor_member_id: DEMO_MEMBER_ID,
        actor_name: 'You',
        action: 'settlement_submitted',
        entity_type: 'settlement',
        entity_id: id,
        summary: `${fromMember?.name ?? 'Member'} submitted a ${v.amount} payment to ${toMember?.name ?? 'Member'} (pending verification)`,
        metadata: { amount: v.amount },
        created_at: now,
      }
      return {
        households: {
          ...s.households,
          [v.household_id]: {
            ...target,
            settlements: [saved, ...target.settlements],
            activity: [act, ...target.activity],
          },
        },
      }
    })
    return id
  },

  changeSettlement: ({ id, ...v }) => {
    const target = get().households[v.household_id]
    const old = target?.settlements.find((st) => st.id === id)
    if (!target || old?.status !== 'pending') throw new Error('This payment was already confirmed or closed, so it can’t be changed')
    const nameOf = (memberId: string) => target.members.find((m) => m.id === memberId)?.name ?? 'Member'
    set((s) => ({
      households: {
        ...s.households,
        [v.household_id]: {
          ...target,
          settlements: target.settlements.map((st) => (st.id === id ? { ...st, status: 'cancelled' } : st)),
          activity: [
            demoActivity(
              v.household_id, 'settlement_changed', 'settlement', id,
              `${nameOf(old.from_member)} changed the ${old.amount} payment to ${nameOf(old.to_member)}`,
              { amount: old.amount, new_amount: v.amount },
            ),
            ...target.activity,
          ],
        },
      },
    }))
    try {
      return get().submitSettlement({ ...v, from_member: old.from_member })
    } catch (err) {
      set((s) => ({ households: { ...s.households, [v.household_id]: target } }))
      throw err
    }
  },

  cancelSettlement: ({ id, householdId }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    const old = target.settlements.find((st) => st.id === id)
    if (old?.status !== 'pending') return s
    const payer = target.members.find((m) => m.id === old.from_member)?.name ?? 'Member'
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          settlements: target.settlements.map((st) =>
            st.id === id && st.status === 'pending' ? { ...st, status: 'cancelled' } : st,
          ),
          activity: [
            demoActivity(householdId, 'settlement_cancelled', 'settlement', id, `${payer} cancelled pending payment of ${old.amount}`),
            ...target.activity,
          ],
        },
      },
    }
  }),

  verifySettlement: ({ id, householdId, keepExtra = true }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    const now = new Date().toISOString()
    const st = target.settlements.find((x) => x.id === id)
    if (!st || st.status !== 'pending') return s
    // Same cap as verify_settlement(): money that now clears a debt is not extra
    const balances = computeBalances(target.members.map((m) => m.id), target.expenses, target.settlements)
    const extra = keepExtra ? Math.min(st.extra_kept, computeExtra(st.amount, st.from_member, st.to_member, balances, [])) : 0
    const toMember = target.members.find((m) => m.id === st.to_member)
    const fromMember = target.members.find((m) => m.id === st.from_member)
    const act: HouseholdActivity = {
      id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
      household_id: householdId,
      actor_member_id: DEMO_MEMBER_ID,
      actor_name: 'You',
      action: 'settlement_verified',
      entity_type: 'settlement',
      entity_id: id,
      summary: `Verified ${fromMember?.name ?? 'Member'}'s payment of ${st.amount} to ${toMember?.name ?? 'Member'}${extra > 0 ? `, keeping ${extra} extra` : ''}`,
      metadata: { amount: st.amount, extra },
      created_at: now,
    }
    return {
      households: {
        ...s.households,
        [householdId]: closeSettledRequests({
          ...target,
          settlements: target.settlements.map((x) =>
            x.id === id
              ? {
                  ...x,
                  status: 'verified',
                  verified_by: 'demo',
                  verified_at: now,
                  extra_kept: extra,
                  verified_by_proxy: x.verified_by_proxy || toMember?.user_id === null,
                }
              : x,
          ),
          paymentRequests: st.request_id
            ? target.paymentRequests.map((r) =>
                r.id === st.request_id && r.status === 'open' ? { ...r, status: 'fulfilled', resolved_at: now } : r,
              )
            : target.paymentRequests,
          activity: [act, ...target.activity],
        }),
      },
      notifications: s.notifications.map((n) =>
        n.entity_id === id || (st.request_id && n.entity_id === st.request_id)
          ? { ...n, resolved_at: now, read_at: n.read_at ?? now }
          : n,
      ),
    }
  }),

  keepSettlementExtra: ({ id, householdId, extra }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    const st = target.settlements.find((x) => x.id === id)
    if (!st || st.status !== 'verified') return s
    const kept = Math.min(round2(st.extra_kept + extra), st.amount)
    const nameOf = (memberId: string) => target.members.find((m) => m.id === memberId)?.name ?? 'Member'
    const act: HouseholdActivity = {
      id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
      household_id: householdId,
      actor_member_id: DEMO_MEMBER_ID,
      actor_name: 'You',
      action: 'settlement_extra_kept',
      entity_type: 'settlement',
      entity_id: id,
      summary: `${nameOf(st.from_member)} let ${nameOf(st.to_member)} keep the extra ${extra} from a payment of ${st.amount}`,
      metadata: { amount: st.amount, extra },
      created_at: new Date().toISOString(),
    }
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          settlements: target.settlements.map((x) => (x.id === id ? { ...x, extra_kept: kept } : x)),
          activity: [act, ...target.activity],
        },
      },
    }
  }),

  rejectSettlement: ({ id, householdId, reason }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    const now = new Date().toISOString()
    const st = target.settlements.find((x) => x.id === id)
    if (!st || st.status !== 'pending') return s
    const fromMember = target.members.find((m) => m.id === st.from_member)
    const act: HouseholdActivity = {
      id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
      household_id: householdId,
      actor_member_id: DEMO_MEMBER_ID,
      actor_name: 'You',
      action: 'settlement_rejected',
      entity_type: 'settlement',
      entity_id: id,
      summary: `Rejected ${fromMember?.name ?? 'Member'}'s payment of ${st.amount}: ${reason.trim()}`,
      metadata: { reason: reason.trim(), amount: st.amount },
      created_at: now,
    }
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          settlements: target.settlements.map((x) =>
            x.id === id && x.status === 'pending'
              ? { ...x, status: 'rejected', rejection_reason: reason.trim() }
              : x,
          ),
          activity: [act, ...target.activity],
        },
      },
      notifications: s.notifications.map((n) =>
        n.entity_id === id ? { ...n, resolved_at: now, read_at: n.read_at ?? now } : n,
      ),
    }
  }),

  voidSettlement: ({ id, householdId, reason }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    const now = new Date().toISOString()
    const st = target.settlements.find((x) => x.id === id)
    if (!st || st.status !== 'verified') return s
    const fromMember = target.members.find((m) => m.id === st.from_member)
    const toMember = target.members.find((m) => m.id === st.to_member)
    const act: HouseholdActivity = {
      id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
      household_id: householdId,
      actor_member_id: DEMO_MEMBER_ID,
      actor_name: 'You',
      action: 'settlement_voided',
      entity_type: 'settlement',
      entity_id: id,
      summary: `Voided verified payment (${fromMember?.name ?? 'Member'} → ${toMember?.name ?? 'Member'}, ${st.amount}): ${reason.trim()}`,
      metadata: { reason: reason.trim(), amount: st.amount },
      created_at: now,
    }
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          settlements: target.settlements.map((x) =>
            x.id === id && x.status === 'verified'
              ? { ...x, status: 'voided', voided_by: 'demo', voided_at: now, void_reason: reason.trim() }
              : x,
          ),
          activity: [act, ...target.activity],
        },
      },
    }
  }),

  createPaymentRequest: ({ householdId, fromMember, amount, note }) => {
    const id = `demo-pr-${crypto.randomUUID().slice(0, 8)}`
    const now = new Date().toISOString()
    set((s) => {
      const target = s.households[householdId]
      if (!target || target.household.status !== 'active') return s
      const me = target.members.find((m) => m.user_id === 'demo' && m.status === 'active')
      if (!me) return s
      const waiting = waitingPayments(target.settlements, fromMember, me.id).total
      const balances = computeBalances(target.members.map((m) => m.id), target.expenses, target.settlements)
      if (isCoveredByWaiting(waiting, fromMember, me.id, balances)) {
        throw new Error('A payment was already sent. Confirm or reject it first.')
      }
      const older = target.paymentRequests.map((r) =>
        r.status === 'open' && r.from_member === fromMember && r.to_member === me.id
          ? { ...r, status: 'cancelled' as const, resolved_at: now }
          : r,
      )
      const req: PaymentRequest = {
        id,
        household_id: householdId,
        from_member: fromMember,
        to_member: me.id,
        amount,
        note: note?.trim() || null,
        status: 'open',
        created_by: 'demo',
        created_at: now,
        resolved_at: null,
        was_owed: computePairwiseOwed(fromMember, me.id, balances, []) > 0,
      }
      const payer = target.members.find((m) => m.id === fromMember)?.name ?? 'Member'
      const act = demoActivity(householdId, 'payment_requested', 'payment_request', id, `You requested ${amount} from ${payer}`, { amount })
      return {
        households: {
          ...s.households,
          [householdId]: { ...target, paymentRequests: [req, ...older], activity: [act, ...target.activity] },
        },
      }
    })
    return id
  },

  remindPaymentRequest: ({ id, householdId }) => {
    const target = get().households[householdId]
    const request = target?.paymentRequests.find((r) => r.id === id && r.status === 'open')
    if (!target || !request) throw new Error('This request was replaced or closed. Check the latest one.')
    const wait = minutesUntilReminder(request)
    if (wait > 0) throw new Error(`You can send a reminder again in ${wait} min`)
    set((s) => ({
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          paymentRequests: target.paymentRequests.map((r) => (r.id === id ? { ...r, reminded_at: new Date().toISOString() } : r)),
        },
      },
    }))
  },

  cancelPaymentRequest: ({ id, householdId }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    const old = target.paymentRequests.find((r) => r.id === id)
    if (old?.status !== 'open') return s
    const now = new Date().toISOString()
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          paymentRequests: target.paymentRequests.map((r) =>
            r.id === id && r.status === 'open' ? { ...r, status: 'cancelled', resolved_at: now } : r,
          ),
          activity: [
            demoActivity(householdId, 'payment_request_cancelled', 'payment_request', id, `Cancelled payment request of ${old.amount}`),
            ...target.activity,
          ],
        },
      },
    }
  }),

  declinePaymentRequest: ({ id, householdId }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    const now = new Date().toISOString()
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          paymentRequests: target.paymentRequests.map((r) =>
            r.id === id && r.status === 'open' ? { ...r, status: 'declined', resolved_at: now } : r,
          ),
        },
      },
    }
  }),

  deleteSettlement: ({ id, householdId }) => set((s) => {
    const target = s.households[householdId]
    if (!target) return s
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          settlements: target.settlements.filter((st) => st.id !== id),
        },
      },
      transactions: s.transactions.map((t) => (
        t.settlement_id === id ? { ...t, settlement_id: null } : t
      )),
    }
  }),

  addHouseholdMember: ({ householdId, name }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    const used = target.members.filter((m) => m.status === 'active').map((m) => m.color_hex)
    const member: HouseholdMember = {
      id: `demo-m-${crypto.randomUUID().slice(0, 8)}`,
      household_id: householdId,
      user_id: null,
      name: name.trim(),
      role: 'member',
      status: 'active',
      left_at: null,
      color_hex: pickNextMemberColor(used),
      payout_info: null,
      default_split_weight: 1,
      created_at: new Date().toISOString(),
    }
    return {
      households: {
        ...s.households,
        [householdId]: { ...target, members: [...target.members, member] },
      },
    }
  }),

  removeHouseholdMember: ({ id, householdId }) => {
    const target = get().households[householdId]
    if (!target || target.household.status !== 'active') return
    const member = target.members.find((m) => m.id === id && m.status === 'active')
    if (!member || member.role === 'owner') return
    if (target.settlements.some((st) => st.status === 'pending' && (st.from_member === id || st.to_member === id))) {
      throw new Error('Verify or cancel pending settlements for this member before removing them')
    }
    const now = new Date().toISOString()
    set((s) => {
      const current = s.households[householdId]
      if (!current) return s
      const act: HouseholdActivity = {
        id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
        household_id: householdId,
        actor_member_id: DEMO_MEMBER_ID,
        actor_name: 'You',
        action: 'member_removed',
        entity_type: 'member',
        entity_id: id,
        summary: `Removed ${member.name} from the household`,
        metadata: {},
        created_at: now,
      }
      return {
        households: {
          ...s.households,
          [householdId]: {
            ...current,
            members: current.members.map((m) =>
              m.id === id ? { ...m, status: 'removed', left_at: now, role: 'member' } : m,
            ),
            activity: [act, ...current.activity],
          },
        },
      }
    })
  },

  rotateHouseholdInviteCode: (householdId) => {
    const code = generateRandomInviteCode()
    set((s) => {
      const target = s.households[householdId]
      if (!target || target.household.status !== 'active') return s
      return {
        households: {
          ...s.households,
          [householdId]: {
            ...target,
            household: { ...target.household, invite_code: code },
          },
        },
      }
    })
    return code
  },

  setHouseholdMemberWeight: ({ householdId, memberId, weight }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    const clamped = Math.max(0, Math.min(100, round2(weight)))
    const member = target.members.find((m) => m.id === memberId && m.status === 'active')
    if (!member) return s
    const now = new Date().toISOString()
    const act: HouseholdActivity = {
      id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
      household_id: householdId,
      actor_member_id: DEMO_MEMBER_ID,
      actor_name: 'You',
      action: 'member_weight_updated',
      entity_type: 'member',
      entity_id: memberId,
      summary: `Set ${member.name}'s default split weight to ${clamped}x`,
      metadata: { weight: clamped },
      created_at: now,
    }
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          members: target.members.map((m) =>
            m.id === memberId ? { ...m, default_split_weight: clamped } : m,
          ),
          activity: [act, ...target.activity],
        },
      },
    }
  }),

  saveHouseholdRecurringBill: (v) => {
    const id = v.id ?? `demo-rb-${crypto.randomUUID().slice(0, 8)}`
    const now = new Date().toISOString()
    set((s) => {
      const target = s.households[v.household_id]
      if (!target || target.household.status !== 'active') return s
      const existing = v.id ? target.recurringBills.find((b) => b.id === v.id) : undefined
      const saved: HouseholdRecurringBill = {
        id,
        household_id: v.household_id,
        paid_by: v.paid_by,
        amount: round2(v.amount),
        description: v.description.trim(),
        category: v.category || null,
        payment_method: v.payment_method || null,
        notes: v.notes?.trim() || null,
        cadence: v.cadence,
        start_date: v.start_date,
        end_date: v.end_date || null,
        split_mode: v.split_mode,
        custom_splits: v.split_mode === 'custom' ? v.custom_splits : null,
        is_active: v.is_active,
        last_materialized_date: existing?.last_materialized_date ?? null,
        created_by: existing?.created_by ?? 'demo',
        created_at: existing?.created_at ?? now,
        updated_at: existing ? now : null,
      }
      const nextBills = existing
        ? target.recurringBills.map((b) => (b.id === v.id ? saved : b))
        : [...target.recurringBills, saved]
      const act: HouseholdActivity = {
        id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
        household_id: v.household_id,
        actor_member_id: DEMO_MEMBER_ID,
        actor_name: 'You',
        action: existing ? 'recurring_bill_updated' : 'recurring_bill_created',
        entity_type: 'recurring_bill',
        entity_id: id,
        summary: existing
          ? `Updated recurring bill "${saved.description}" (${saved.amount} · ${saved.cadence})`
          : `Added recurring bill "${saved.description}" (${saved.amount} · ${saved.cadence})`,
        metadata: { amount: saved.amount, cadence: saved.cadence, split_mode: saved.split_mode },
        created_at: now,
      }
      return {
        households: {
          ...s.households,
          [v.household_id]: {
            ...target,
            recurringBills: nextBills,
            activity: [act, ...target.activity],
          },
        },
      }
    })
    return id
  },

  deleteHouseholdRecurringBill: ({ id, householdId }) => set((s) => {
    const target = s.households[householdId]
    if (!target || target.household.status !== 'active') return s
    const bill = target.recurringBills.find((b) => b.id === id)
    if (!bill) return s
    const now = new Date().toISOString()
    const act: HouseholdActivity = {
      id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
      household_id: householdId,
      actor_member_id: DEMO_MEMBER_ID,
      actor_name: 'You',
      action: 'recurring_bill_deleted',
      entity_type: 'recurring_bill',
      entity_id: id,
      summary: `Deleted recurring bill "${bill.description}"`,
      metadata: { amount: bill.amount, cadence: bill.cadence },
      created_at: now,
    }
    return {
      households: {
        ...s.households,
        [householdId]: {
          ...target,
          recurringBills: target.recurringBills.filter((b) => b.id !== id),
          activity: [act, ...target.activity],
        },
      },
    }
  }),

  materializeHouseholdRecurringBills: ({ householdId, today = new Date() }) => {
    const target = get().households[householdId]
    if (!target || target.household.status !== 'active') return 0
    const activeMembers = target.members.filter((m) => m.status === 'active')
    const activeIds = new Set(activeMembers.map((m) => m.id))
    const due = getDueHouseholdBills(target.recurringBills, activeIds, today)
    if (due.totalDueCount === 0) return 0

    const now = new Date().toISOString()
    const freshGrace = new Date(Date.now() + 7 * 60 * 1000).toISOString()
    const newExpenses: SharedExpense[] = []
    const lastDates = new Map<string, string>()

    for (const item of due.items) {
      const splits = computeRecurringBillSplits(item.bill, activeMembers)
      for (const date of item.dueDates) {
        newExpenses.push({
          id: `demo-e-${crypto.randomUUID().slice(0, 8)}`,
          household_id: householdId,
          paid_by: item.bill.paid_by,
          amount: item.bill.amount,
          description: item.bill.description,
          category: item.bill.category,
          expense_date: date,
          notes: item.bill.notes,
          payment_method: item.bill.payment_method,
          receipt_path: null,
          grace_until: freshGrace,
          updated_at: null,
          updated_by: null,
          created_by: 'demo',
          created_at: now,
          splits,
        })
      }
      lastDates.set(item.bill.id, item.dueDates[item.dueDates.length - 1])
    }

    set((s) => {
      const current = s.households[householdId]
      if (!current) return s
      const nextExpenses = [...newExpenses, ...current.expenses].sort((a, b) =>
        b.expense_date.localeCompare(a.expense_date),
      )
      const act: HouseholdActivity = {
        id: `demo-a-${crypto.randomUUID().slice(0, 8)}`,
        household_id: householdId,
        actor_member_id: DEMO_MEMBER_ID,
        actor_name: 'You',
        action: 'recurring_bills_materialized',
        entity_type: 'recurring_bill',
        entity_id: householdId,
        summary: `Logged ${due.totalDueCount} due recurring bill(s)`,
        metadata: { count: due.totalDueCount },
        created_at: now,
      }
      return {
        households: {
          ...s.households,
          [householdId]: {
            ...current,
            expenses: nextExpenses,
            recurringBills: current.recurringBills.map((b) =>
              lastDates.has(b.id)
                ? { ...b, last_materialized_date: lastDates.get(b.id)!, updated_at: now }
                : b,
            ),
            activity: [act, ...current.activity],
          },
        },
      }
    })
    return due.totalDueCount
  },

  deleteHousehold: (householdId) => set((s) => {
    const target = s.households[householdId]
    const next = { ...s.households }
    delete next[householdId]
    if (!target) return { households: next }
    const expenseIds = new Set(target.expenses.map((e) => e.id))
    const settlementIds = new Set(target.settlements.map((st) => st.id))
    return {
      households: next,
      transactions: s.transactions.map((t) => {
        const clearExpense = t.shared_expense_id && expenseIds.has(t.shared_expense_id)
        const clearSettlement = t.settlement_id && settlementIds.has(t.settlement_id)
        if (!clearExpense && !clearSettlement) return t
        return {
          ...t,
          ...(clearExpense ? { shared_expense_id: null } : {}),
          ...(clearSettlement ? { settlement_id: null } : {}),
        }
      }),
    }
  }),
}))
