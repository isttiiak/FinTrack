import { beforeEach, describe, expect, it } from 'vitest'
import {
  buildAdvisorDossier,
  DOSSIER_WITH_RECORDS_CHAR_CAP,
  buildAdvisorStarterPrompts,
  buildAdvisorSystemPrompt,
  retrieveQuestionEvidence,
  type AdvisorDataInput,
} from '@/lib/aiAdvisorContext'
import { setActiveCurrency } from '@/lib/utils'
import type { Category, Transaction } from '@/types/expense.types'
import type { FinEvent } from '@/types/event.types'
import type { Investment } from '@/types/investment.types'
import type { PersonWithLedgers } from '@/types/ledger.types'
import type { RecurringRule } from '@/types/recurring.types'
import type { HouseholdHubSummary } from '@/types/household.types'

const catFood: Category = {
  id: 'c-food',
  user_id: 'secret-user-id-999',
  name: 'Food',
  main_group: 'Food',
  type: 'Expense',
  color_hex: '#4FA981',
  is_default: true,
  created_at: '',
}

const catUber: Category = {
  id: 'c-uber',
  user_id: 'secret-user-id-999',
  name: 'Uber/Pathao',
  main_group: 'Transport',
  type: 'Expense',
  color_hex: '#C2A24E',
  is_default: true,
  created_at: '',
}

const catSal: Category = {
  id: 'c-sal',
  user_id: 'secret-user-id-999',
  name: 'Salary',
  main_group: 'Income',
  type: 'Income',
  color_hex: '#3E9B72',
  is_default: true,
  created_at: '',
}

const makeTxn = (over: Partial<Transaction>): Transaction => ({
  id: 't1',
  user_id: 'secret-user-id-999',
  category_id: 'c-food',
  txn_date: '2026-12-10',
  type: 'Expense',
  amount: 500,
  description: null,
  payment_method: 'Cash',
  account: 'Cash',
  event_id: null,
  receipt_path: 'secret-user-id-999/transactions/secret-receipt-file.png',
  created_at: '',
  category: catFood,
  event: null,
  ...over,
})

describe('buildAdvisorDossier with looked-up records', () => {
  it('fits the smaller size and still covers every area', () => {
    const { dossier } = buildAdvisorDossier(makeFullInput(), DOSSIER_WITH_RECORDS_CHAR_CAP)
    expect(dossier.length).toBeLessThanOrEqual(DOSSIER_WITH_RECORDS_CHAR_CAP)
    for (const part of ['OVERVIEW', 'SPENDING SOURCES', 'EVENTS']) expect(dossier).toContain(part)
  })
})

function makeFullInput(over: Partial<AdvisorDataInput> = {}): AdvisorDataInput {
  const allTransactions: Transaction[] = [
    makeTxn({ id: 't24-1', txn_date: '2024-03-10', type: 'Income', amount: 40000, category: catSal, category_id: 'c-sal', description: 'Salary' }),
    makeTxn({ id: 't24-2', txn_date: '2024-03-15', type: 'Expense', amount: 18000, description: 'Groceries' }),
    makeTxn({ id: 't25-1', txn_date: '2025-10-05', type: 'Expense', amount: 1200, category: catUber, category_id: 'c-uber', description: 'Pathao airport ride' }),
    makeTxn({ id: 't25-2', txn_date: '2025-10-18', type: 'Expense', amount: 800, category: catUber, category_id: 'c-uber', description: 'Uber office' }),
    makeTxn({ id: 't25-3', txn_date: '2025-07-01', type: 'Income', amount: 55000, category: catSal, category_id: 'c-sal', description: 'Bonus' }),
    makeTxn({ id: 't26-1', txn_date: '2026-12-01', type: 'Income', amount: 60000, category: catSal, category_id: 'c-sal', description: 'Salary' }),
    makeTxn({ id: 't26-2', txn_date: '2026-12-08', type: 'Expense', amount: 15000, description: 'Big dinner with Istiak SecretName istiak@secretmail.com' }),
    makeTxn({ id: 't26-3', txn_date: '2026-12-12', type: 'Expense', amount: 25000, description: 'Laptop repair', category: catFood, category_id: 'c-food' }),
  ]

  const events: FinEvent[] = [
    {
      id: 'ev-active',
      user_id: 'secret-user-id-999',
      name: "Cox's Bazar Trip",
      description: 'Trip note',
      color_hex: '#0EA5E9',
      start_date: '2026-12-01',
      end_date: '2026-12-30',
      budget: 20000,
      status: 'active',
      created_at: '',
    },
    {
      id: 'ev-past',
      user_id: 'secret-user-id-999',
      name: 'Sylhet 2024',
      description: null,
      color_hex: '#4FA981',
      start_date: '2024-05-01',
      end_date: '2024-05-04',
      budget: 12000,
      status: 'completed',
      created_at: '',
    },
  ]

  const investments: Investment[] = [
    {
      id: 'inv-1',
      user_id: 'secret-user-id-999',
      name: 'City Bank FD',
      category: 'Fixed Deposit',
      company_name: 'City Bank',
      committed_amount: 100000,
      start_date: '2024-01-01',
      end_date: '2027-01-15',
      market_value: 112000,
      doc_link: 'https://secret-drive.example.com/private-fd-cert',
      receipt_path: 'secret-user-id-999/investments/private.pdf',
      notes: 'SECRET_INVESTMENT_NOTE_DO_NOT_LEAK',
      created_at: '',
      payments: [],
      returns: [],
    },
  ]

  const persons: PersonWithLedgers[] = [
    {
      id: 'p-1',
      user_id: 'secret-user-id-999',
      name: 'Karim Rahman',
      relationship: 'Friend',
      phone: '+8801712345678',
      notes: 'SECRET_PERSON_NOTE_DO_NOT_LEAK',
      created_at: '',
      ledgers: [
        {
          id: 'l-1',
          person_id: 'p-1',
          user_id: 'secret-user-id-999',
          ledger_type: 'Lent',
          total_amount: 5000,
          start_date: '2026-10-01',
          reason: null,
          payment_method: null,
          account: null,
          settled_date: null,
          doc_link: null,
          notes: 'SECRET_LEDGER_NOTE_DO_NOT_LEAK',
          created_at: '',
        },
      ],
      payments: [],
      total_lent: 5000,
      total_debt: 0,
      total_outstanding_lent: 5000,
      total_outstanding_debt: 0,
      lent_count: 1,
      debt_count: 0,
      lent_status: 'Pending',
      debt_status: null,
      overpaid_lent: 0,
      overpaid_debt: 0,
    },
  ]

  const recurringRules: RecurringRule[] = [
    {
      id: 'r-1',
      user_id: 'secret-user-id-999',
      category_id: 'c-food',
      type: 'Expense',
      amount: 10000,
      description: 'Rent',
      cadence: 'Monthly',
      start_date: '2024-01-01',
      end_date: null,
      payment_method: 'Bank Transfer',
      account: 'BRAC Bank Savings',
      is_active: true,
      last_materialized_date: '2026-12-01',
      created_at: '',
      category: catFood,
    },
  ]

  const households: HouseholdHubSummary[] = [
    {
      household: {
        id: 'hh-1',
        name: 'Flat 4B',
        description: null,
        currency: 'BDT',
        color_hex: '#4FA981',
        status: 'active',
        disabled_at: null,
        disabled_by: null,
        monthly_budget: 25000,
        invite_code: 'SECRET_INVITE_CODE_777',
        invite_enabled: true,
        members_can_invite: false,
        who_can_log_for_others: 'admins_only',
        created_by: 'secret-user-id-999',
        created_at: '',
      },
      myMemberId: 'm-1',
      myRole: 'owner',
      myBalance: 1500,
      activeMembers: [],
      expenseCount: 12,
      pendingActionCount: 0,
    },
  ]

  return {
    allTransactions,
    budgets: [{ category_id: 'c-food', monthly_limit: 20000, category: { name: 'Food' } }],
    persons,
    investments,
    events,
    recurringRules,
    households,
    scope: 'all_time',
    selectedMonth: '2026-12',
    excludeEvents: false,
    expensesOnly: false,
    today: new Date(2026, 11, 23),
    maskContacts: false,
    redact: {
      fullName: 'Istiak SecretName',
      email: 'istiak@secretmail.com',
      userId: 'secret-user-id-999',
    },
    ...over,
  }
}

describe('buildAdvisorDossier', () => {
  beforeEach(() => {
    setActiveCurrency('BDT')
  })

  it('spans multiple years (not capped to 12 months) and includes every module', () => {
    const bundle = buildAdvisorDossier(makeFullInput())

    expect(bundle.stats.yearsCovered).toBe(3)
    expect(bundle.stats.earliestDate).toBe('2024-03-10')
    expect(bundle.stats.latestDate).toBe('2026-12-12')
    expect(bundle.dossier).toContain('LIFETIME & YEAR-BY-YEAR SUMMARY')
    expect(bundle.dossier).toContain('2024:')
    expect(bundle.dossier).toContain('2025:')
    expect(bundle.dossier).toContain('2026:')
    expect(bundle.dossier).toContain('LIVE FORECAST')
    expect(bundle.dossier).toContain('FINANCIAL HEALTH & BUDGETS')
    expect(bundle.dossier).toContain('RECURRING COMMITMENTS')
    expect(bundle.dossier).toContain('INVESTMENTS PORTFOLIO')
    expect(bundle.dossier).toContain('EVENTS (ACTIVE & PAST)')
    expect(bundle.dossier).toContain('Sylhet 2024')
    expect(bundle.dossier).toContain('LENT & DEBT LEDGER')
    expect(bundle.dossier).toContain('SHARED HOUSEHOLDS')
    expect(bundle.dossier).toContain('Flat 4B')
    expect(bundle.estimatedTokens).toBeGreaterThan(50)
  })

  it('NEVER leaks profile data, phones, notes, doc links, receipt paths, or invite codes', () => {
    const input = makeFullInput()
    const bundle = buildAdvisorDossier(input)
    const ev = retrieveQuestionEvidence('How much did I spend on dinner and lend to Karim?', input)
    const combined = `${bundle.dossier}\n${ev.text}`

    for (const secret of [
      'Istiak SecretName',
      'istiak@secretmail.com',
      'secret-user-id-999',
      '+8801712345678',
      'SECRET_PERSON_NOTE_DO_NOT_LEAK',
      'SECRET_LEDGER_NOTE_DO_NOT_LEAK',
      'SECRET_INVESTMENT_NOTE_DO_NOT_LEAK',
      'secret-drive.example.com',
      'secret-receipt-file.png',
      'SECRET_INVITE_CODE_777',
    ]) {
      expect(combined).not.toContain(secret)
    }
  })

  it('masks contact and household names when maskContacts is enabled', () => {
    const bundle = buildAdvisorDossier(makeFullInput({ maskContacts: true }))
    expect(bundle.dossier).not.toContain('Karim Rahman')
    expect(bundle.dossier).not.toContain('Flat 4B')
    expect(bundle.dossier).toContain('Person 1')
    expect(bundle.dossier).toContain('Household 1')
  })

  it('omits income lines when expensesOnly is true', () => {
    const bundle = buildAdvisorDossier(makeFullInput({ expensesOnly: true }))
    expect(bundle.dossier).toContain('Expenses only')
    expect(bundle.dossier).not.toContain('Total income:')
    expect(bundle.dossier).not.toContain('savings rate')
  })
})

describe('retrieveQuestionEvidence', () => {
  beforeEach(() => {
    setActiveCurrency('BDT')
  })

  it('retrieves matching transactions for month + keyword queries with exact pre-calculated totals', () => {
    const ev = retrieveQuestionEvidence(
      'How much did I spend on Uber and Pathao in October 2025?',
      makeFullInput(),
    )
    expect(ev.matchedTxnsCount).toBe(2)
    expect(ev.text).toContain('Total spent: ৳2,000')
    expect(ev.text).toContain('Pathao airport ride')
    expect(ev.text).toContain('Uber office')
  })

  it('sorts superlative queries by highest amount first and includes ledger records on debt queries', () => {
    const biggest = retrieveQuestionEvidence('What were my biggest expenses ever?', makeFullInput())
    expect(biggest.matchedTxnsCount).toBeGreaterThan(0)
    const laptopIdx = biggest.text.indexOf('Laptop repair')
    const uberIdx = biggest.text.indexOf('Uber office')
    expect(laptopIdx).toBeGreaterThan(-1)
    expect(uberIdx).toBeGreaterThan(laptopIdx)

    const debt = retrieveQuestionEvidence('Who owes me money and what did I lend Karim?', makeFullInput())
    expect(debt.text).toContain('Ledger records')
    expect(debt.text).toContain('Lent ৳5,000')
    expect(debt.text).not.toContain('SECRET_LEDGER_NOTE_DO_NOT_LEAK')
  })
})

describe('buildAdvisorSystemPrompt & starter prompts', () => {
  it('enables general financial coaching and generates 6 contextual starters', () => {
    const prompt = buildAdvisorSystemPrompt({
      currency: 'BDT',
      expensesOnly: false,
      scope: 'all_time',
    })
    expect(prompt).toContain('Personal Financial Advisor')
    expect(prompt).toContain('general personal finance questions')

    const starters = buildAdvisorStarterPrompts(makeFullInput())
    expect(starters).toHaveLength(6)
    expect(starters.some((s) => s.label.includes('Fix Food budget'))).toBe(true)
    expect(starters.some((s) => s.label.includes('Portfolio'))).toBe(true)
    expect(starters.some((s) => s.label.includes('Lent & debt'))).toBe(true)
  })
})

describe('events and household share', () => {
  beforeEach(() => setActiveCurrency('BDT'))

  const withHousehold = (over: Partial<AdvisorDataInput> = {}) => {
    const base = makeFullInput()
    const hh = base.households[0].household
    return makeFullInput({
      householdShares: {
        households: [{ id: hh.id, name: hh.name, currency: 'BDT' }],
        shares: [{ expenseId: 'x1', householdId: hh.id, date: '2026-12-11', description: 'Electricity bill', category: 'Utilities', share: 1750 }],
        linkedExpenseIds: [],
        settlementIds: [],
      },
      ...over,
    })
  }

  it('counts the household share in totals and says where it came from', () => {
    const { dossier } = buildAdvisorDossier(withHousehold())
    expect(dossier).toContain('SPENDING SOURCES')
    expect(dossier).toMatch(/your household share \(Flat 4B ৳1,750\)/)
    expect(dossier).toContain('Your share of its expenses: ৳1,750 all time')
    expect(dossier).toContain('Utilities (Household)')
    expect(buildAdvisorDossier(makeFullInput()).dossier).not.toContain('Utilities (Household)')
  })

  it('finds household and event records by those words', () => {
    const household = retrieveQuestionEvidence('How much went to household bills?', withHousehold())
    expect(household.text).toContain('Electricity bill')
    expect(household.text).toContain('your share, Flat 4B')

    const input = withHousehold()
    const trip = input.events[0]
    input.allTransactions = [...input.allTransactions, makeTxn({ id: 'ev1', amount: 4200, description: 'Hotel', event_id: trip.id, event: trip })]
    const events = retrieveQuestionEvidence('Show my event spending', input)
    expect(events.matchedTxnsCount).toBe(1)
    expect(events.text).toContain("event: Cox's Bazar Trip")
  })

  it('keeps events, debts and households when a long history has to be shortened', () => {
    const input = withHousehold()
    const many: Transaction[] = []
    for (let y = 2015; y <= 2026; y++) {
      for (let m = 1; m <= 12; m++) {
        const date = `${y}-${String(m).padStart(2, '0')}-05`
        const cat = { ...catFood, id: `c${m}`, name: `A fairly long category name number ${m}` }
        many.push(makeTxn({ id: `${y}-${m}`, txn_date: date, amount: 123456.78, category: cat, category_id: cat.id }))
      }
    }
    input.allTransactions = many
    input.budgets = many.slice(0, 12).map((t) => ({ category_id: t.category_id!, monthly_limit: 99999, category: t.category }))
    input.investments = Array.from({ length: 12 }, (_, i) => ({ ...input.investments[0], id: `i${i}`, name: `A long investment holding name ${i}` }))
    const { dossier } = buildAdvisorDossier(input)
    expect(dossier.length).toBeLessThanOrEqual(7200)
    for (const part of ['EVENTS (ACTIVE & PAST)', 'LENT & DEBT LEDGER', 'SHARED HOUSEHOLDS', 'SPENDING SOURCES', 'more not shown', '  2026-12: spent']) {
      expect(dossier).toContain(part)
    }
  })
})
