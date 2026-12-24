import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdvisorDataInput } from '@/lib/aiAdvisorContext'
import { lookUpRecords, parseLookupQueries, runLookup, type LookupQuery } from '@/lib/aiLookup'
import { groqToolCall } from '@/lib/groq'
import { setActiveCurrency } from '@/lib/utils'
import type { Transaction } from '@/types/expense.types'
import type { PersonWithLedgers } from '@/types/ledger.types'

vi.mock('@/lib/groq', () => ({ groqToolCall: vi.fn() }))

const cat = (name: string, main_group = name) => ({ name, main_group }) as Transaction['category']
const txn = (over: Partial<Transaction>): Transaction => ({
  id: 't', user_id: 'u', category_id: 'c', txn_date: '2026-12-10', type: 'Expense', amount: 100,
  description: null, payment_method: 'Cash', account: 'Cash', event_id: null, receipt_path: null,
  created_at: '', category: cat('Food'), event: null, ...over,
})

function makeInput(over: Partial<AdvisorDataInput> = {}): AdvisorDataInput {
  return {
    allTransactions: [
      txn({ id: 'a', txn_date: '2026-11-05', amount: 300.1, description: 'Lunch' }),
      txn({ id: 'b', txn_date: '2026-12-02', amount: 200.2, description: 'KFC dinner', payment_method: 'MFS - bKash' }),
      txn({ id: 'c', txn_date: '2026-12-03', amount: 50, category: cat('Dry Food', 'Groceries') }),
      txn({ id: 'd', txn_date: '2026-12-20', amount: 4000, category: cat('Hotel', 'Travel'), event_id: 'e1', event: { id: 'e1', name: 'Sylhet Trip', color_hex: '#fff' } as Transaction['event'] }),
      txn({ id: 'i', txn_date: '2026-12-01', amount: 9000, type: 'Income', category: cat('Salary', 'Income') }),
    ],
    budgets: [], investments: [], events: [], recurringRules: [], households: [],
    householdShares: {
      households: [{ id: 'h1', name: 'Banani Flat', currency: 'BDT' }],
      shares: [{ expenseId: 'x1', householdId: 'h1', date: '2026-12-15', description: 'Rent', category: 'Rent', share: 6000 }],
      linkedExpenseIds: [], settlementIds: [],
    },
    persons: [
      {
        id: 'p1', name: 'Karim', total_outstanding_lent: 1500, total_outstanding_debt: 0,
        ledgers: [{ ledger_type: 'Lent', total_amount: 2000, start_date: '2026-10-01' }],
        payments: [{ ledger_type: 'Lent', amount: 500, payment_date: '2026-11-01' }],
      } as unknown as PersonWithLedgers,
    ],
    scope: 'all_time', selectedMonth: '2026-12', excludeEvents: false, expensesOnly: false,
    today: new Date(2026, 11, 25), ...over,
  }
}
const run = (q: LookupQuery, over?: Partial<AdvisorDataInput>) => runLookup([q], makeInput(over))

beforeEach(() => {
  setActiveCurrency('BDT')
  vi.mocked(groqToolCall).mockReset()
})

describe('parseLookupQueries', () => {
  it('drops invalid searches, treats null as unset and orders dates', () => {
    expect(parseLookupQueries({
      queries: [
        { records: 'passwords' },
        { records: 'spending', from: 'last month' },
        { records: 'spending', from: '2026-12-31', to: '2026-12-01', category: null, keyword: '' },
      ],
    })).toEqual([{ records: 'spending', from: '2026-12-01', to: '2026-12-31' }])
    expect(parseLookupQueries(null)).toEqual([])
  })

  it('ignores a bad display option but drops a search with a bad filter', () => {
    expect(parseLookupQueries({ queries: [{ records: 'spending', group_by: 'none', order: 'x', rows: 'few' }] }))
      .toEqual([{ records: 'spending' }])
    expect(parseLookupQueries({ queries: [{ records: 'spending', source: 'elsewhere' }] })).toEqual([])
  })

  it('caps the number of searches', () => {
    expect(parseLookupQueries({ queries: Array(9).fill({ records: 'spending' }) })).toHaveLength(4)
  })
})

describe('runLookup', () => {
  it('totals everyday, event and household spending exactly', () => {
    const r = run({ records: 'spending', from: '2026-12-01', to: '2026-12-31', group_by: 'source' })
    expect(r.matched).toBe(4)
    expect(r.text).toContain('Total ৳10,250.2 in 4 records')
    expect(r.text).toMatch(/household: ৳6,000 \(59% of the money\)/)
    expect(r.text).toMatch(/event: ৳4,000 \(39% of the money\)/)
    // Each group has its own average, or the model borrows the overall one
    expect(r.text).toContain('everyday: ৳250.2 (2% of the money), 2 records, average ৳125.1 each')
  })

  it('gives the share of all spending in the same period', () => {
    const t = run({ records: 'spending', from: '2026-12-01', to: '2026-12-31', source: 'event' }).text
    expect(t).toContain('That is 39% of all spending in this period (৳10,250.2)')
    expect(run({ records: 'spending', source: 'event' }).text).toContain('ever recorded (৳10,550.3)')
    expect(run({ records: 'spending' }).text).not.toContain('That is')
  })

  it('includes both ends of the date range', () => {
    expect(run({ records: 'spending', from: '2026-12-02', to: '2026-12-03' }).matched).toBe(2)
  })

  it('prefers an exact category name over a partial one', () => {
    expect(run({ records: 'spending', category: 'food' }).matched).toBe(2)
    expect(run({ records: 'spending', category: 'Travel' }).matched).toBe(1)
  })

  it('filters by keyword, method, event and amount', () => {
    expect(run({ records: 'spending', keyword: 'kfc' }).matched).toBe(1)
    expect(run({ records: 'spending', payment_method: 'bKash' }).matched).toBe(1)
    expect(run({ records: 'spending', name: 'sylhet' }).matched).toBe(1)
    expect(run({ records: 'spending', min_amount: 4000 }).matched).toBe(2)
  })

  it('lists records in the order asked for', () => {
    const t = run({ records: 'spending', order: 'largest', rows: 2 }).text
    expect(t).toContain('2 of 5 records (largest first), together ৳10,000 = 95% of this lookup')
    expect(t.indexOf('2026-12-15')).toBeLessThan(t.indexOf('2026-12-20'))
  })

  it('respects the event and household switches', () => {
    expect(run({ records: 'spending' }, { excludeEvents: true }).matched).toBe(4)
    expect(run({ records: 'spending' }, { householdShares: undefined }).matched).toBe(4)
  })

  it('does not report income in expenses-only mode', () => {
    const r = run({ records: 'income' }, { expensesOnly: true })
    expect(r.text).toContain('does not track income')
    expect(r.text).not.toContain('9,000')
  })

  it('finds masked names by their real name without sending it on', () => {
    const h = run({ records: 'spending', name: 'Banani Flat' }, { maskContacts: true })
    expect(h.matched).toBe(1)
    expect(h.text).toContain('Household 1')
    const p = run({ records: 'lent_and_debt', name: 'karim' }, { maskContacts: true })
    expect(p.text).toContain('Person 1: still owes the user ৳1,500')
    expect(p.text).toContain('paid back to user ৳500')
    expect(p.text).not.toContain('Karim')
  })

  it('keeps every total when long lists are cut to fit', () => {
    const many = Array.from({ length: 80 }, (_, i) => txn({ id: `m${i}`, description: 'x'.repeat(90) }))
    const q: LookupQuery = { records: 'spending', rows: 20 }
    const r = runLookup([q, q, q, q], makeInput({ allTransactions: many, householdShares: undefined }))
    expect(r.text.match(/Total ৳8,000 in 80 records/g)).toHaveLength(4)
    expect(r.text.length).toBeLessThan(3_100)
  })
})

describe('lookUpRecords', () => {
  it('returns null when no search was chosen or the call failed', async () => {
    vi.mocked(groqToolCall).mockResolvedValueOnce(null)
    expect(await lookUpRecords('hi', [], makeInput())).toBeNull()
    vi.mocked(groqToolCall).mockRejectedValueOnce(new Error('rate limit'))
    expect(await lookUpRecords('food?', [], makeInput())).toBeNull()
  })

  it('tries once more when a search finds nothing', async () => {
    vi.mocked(groqToolCall)
      .mockResolvedValueOnce({ queries: [{ records: 'spending', keyword: 'pizza' }] })
      .mockResolvedValueOnce({ queries: [{ records: 'spending', category: 'Food' }] })
    const r = await lookUpRecords('pizza?', [], makeInput())
    expect(groqToolCall).toHaveBeenCalledTimes(2)
    expect(r?.matchedTxnsCount).toBe(2)
  })

  it('does not search again when only the dates were set', async () => {
    vi.mocked(groqToolCall).mockResolvedValue({ queries: [{ records: 'spending', from: '2025-01-01', to: '2025-01-31' }] })
    const r = await lookUpRecords('last January?', [], makeInput())
    expect(groqToolCall).toHaveBeenCalledTimes(1)
    expect(r?.text).toContain('the answer for this search is ৳0')
  })

  it('says nothing was found instead of failing when the retry also finds nothing', async () => {
    vi.mocked(groqToolCall).mockResolvedValue({ queries: [{ records: 'spending', keyword: 'pizza' }] })
    expect((await lookUpRecords('pizza?', [], makeInput()))?.text).toContain('No matching records')
  })

  it('offers names to choose from, masked when masking is on', async () => {
    vi.mocked(groqToolCall).mockResolvedValue(null)
    await lookUpRecords('q', ['earlier one'], makeInput({ maskContacts: true }))
    const [system, user] = vi.mocked(groqToolCall).mock.calls[0]
    expect(system).toContain('Today is 2026-12-25')
    expect(system).toContain('last month = 2026-11-01 to 2026-11-30')
    expect(system).toContain('People: Person 1')
    expect(system).not.toMatch(/Karim|Banani/)
    expect(user).toContain('earlier one')
  })
})
