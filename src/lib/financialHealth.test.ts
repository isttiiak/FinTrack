import { beforeEach, describe, expect, it } from 'vitest'
import { computeFinancialHealth } from '@/lib/financialHealth'
import { setActiveCurrency } from '@/lib/utils'
import type { Category, Transaction } from '@/types/expense.types'
import type { PersonWithLedgers } from '@/types/ledger.types'
import type { Investment } from '@/types/investment.types'
import type { RecurringRule } from '@/types/recurring.types'

const catFood: Category = {
  id: 'c1',
  user_id: 'u1',
  name: 'Food',
  main_group: 'Food',
  type: 'Expense',
  color_hex: '#4FA981',
  is_default: true,
  created_at: '',
}

const makeTxn = (over: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  user_id: 'u1',
  category_id: 'c1',
  txn_date: '2026-11-10',
  type: 'Expense',
  amount: 500,
  description: null,
  payment_method: 'Cash',
  account: 'Cash',
  event_id: null,
  created_at: '',
  category: catFood,
  event: null,
  ...over,
})

const makePerson = (over: Partial<PersonWithLedgers> = {}): PersonWithLedgers => ({
  id: 'p1',
  user_id: 'u1',
  name: 'Karim',
  relationship: 'Friend',
  phone: null,
  notes: null,
  created_at: '',
  ledgers: [],
  payments: [],
  total_lent: 0,
  total_debt: 0,
  total_outstanding_lent: 0,
  total_outstanding_debt: 0,
  lent_count: 0,
  debt_count: 0,
  lent_status: null,
  debt_status: null,
  overpaid_lent: 0,
  overpaid_debt: 0,
  ...over,
})

const makeRule = (over: Partial<RecurringRule> = {}): RecurringRule => ({
  id: 'r1',
  user_id: 'u1',
  category_id: 'c1',
  type: 'Expense',
  amount: 1000,
  description: 'Internet',
  cadence: 'Monthly',
  start_date: '2026-01-01',
  end_date: null,
  payment_method: null,
  account: null,
  is_active: true,
  last_materialized_date: null,
  created_at: '',
  category: catFood,
  ...over,
})

describe('computeFinancialHealth', () => {
  beforeEach(() => {
    setActiveCurrency('BDT')
  })

  it('weights sum to 100 in both standard and expenses-only modes', () => {
    const base = computeFinancialHealth({
      thisTxns: [],
      allTxns: [],
      budgets: [],
      persons: [],
      investments: [],
      recurringRules: [],
      selectedMonth: '2026-11',
      expensesOnly: false,
      today: new Date(2026, 10, 15),
    })
    expect(base.hasEnoughData).toBe(false)
    expect(base.metrics.reduce((s, m) => s + m.weight, 0)).toBe(100)
    expect(base.metrics.some((m) => m.id === 'savings')).toBe(true)

    const expOnly = computeFinancialHealth({
      thisTxns: [],
      allTxns: [],
      budgets: [],
      persons: [],
      investments: [],
      recurringRules: [],
      selectedMonth: '2026-11',
      expensesOnly: true,
      today: new Date(2026, 10, 15),
    })
    expect(expOnly.metrics.reduce((s, m) => s + m.weight, 0)).toBe(100)
    expect(expOnly.metrics.some((m) => m.id === 'savings')).toBe(false)
  })

  it('scores strong savings, within-budget spend, debt-free & investments as Excellent', () => {
    const inv: Investment = {
      id: 'inv1',
      user_id: 'u1',
      name: 'FD',
      category: 'Fixed Deposit',
      company_name: null,
      committed_amount: 50000,
      start_date: '2026-01-01',
      end_date: null,
      market_value: 52000,
      doc_link: null,
      notes: null,
      created_at: '',
      payments: [],
      returns: [],
    }
    const thisTxns = [
      makeTxn({ id: 't1', txn_date: '2026-11-01', type: 'Income', amount: 50000 }),
      makeTxn({ id: 't2', txn_date: '2026-11-03', type: 'Expense', amount: 8000 }),
    ]
    const allTxns = [
      ...thisTxns,
      makeTxn({ id: 'p1', txn_date: '2026-10-05', type: 'Expense', amount: 10000 }),
    ]

    const report = computeFinancialHealth({
      thisTxns,
      allTxns,
      budgets: [{ category_id: 'c1', monthly_limit: 12000, category: { name: 'Food' } }],
      persons: [],
      investments: [inv],
      recurringRules: [makeRule({ amount: 2000 })],
      selectedMonth: '2026-11',
      expensesOnly: false,
      today: new Date(2026, 10, 15),
    })

    expect(report.hasEnoughData).toBe(true)
    expect(report.score).toBeGreaterThanOrEqual(80)
    expect(report.grade).toBe('Excellent')
    expect(report.tone).toBe('teal')
    expect(report.summaryForAI).toContain('Financial Health Score:')
  })

  it('penalizes overspending, negative savings, and heavy debt', () => {
    const thisTxns = [
      makeTxn({ id: 't1', txn_date: '2026-11-01', type: 'Income', amount: 10000 }),
      makeTxn({ id: 't2', txn_date: '2026-11-01', type: 'Expense', amount: 15000 }),
      makeTxn({ id: 't3', txn_date: '2026-11-02', type: 'Expense', amount: 1000 }),
      makeTxn({ id: 't4', txn_date: '2026-11-03', type: 'Expense', amount: 1000 }),
      makeTxn({ id: 't5', txn_date: '2026-11-04', type: 'Expense', amount: 1000 }),
    ]
    const allTxns = [
      ...thisTxns,
      makeTxn({ id: 'p1', txn_date: '2026-10-05', type: 'Expense', amount: 8000 }),
    ]

    const report = computeFinancialHealth({
      thisTxns,
      allTxns,
      budgets: [{ category_id: 'c1', monthly_limit: 10000, category: { name: 'Food' } }],
      persons: [makePerson({ total_debt: 60000, total_outstanding_debt: 60000 })],
      investments: [],
      recurringRules: [makeRule({ amount: 12000 })],
      selectedMonth: '2026-11',
      expensesOnly: false,
      today: new Date(2026, 10, 4),
    })

    expect(report.score).toBeLessThan(45)
    expect(report.grade).toBe('Needs Attention')
    expect(report.tone).toBe('coral')
  })
})
