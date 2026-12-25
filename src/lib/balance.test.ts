import { describe, expect, it } from 'vitest'
import { balanceStart, buildMovements, computeBalance, computeMethodSplit, methodSets } from './balance'
import type { MovementSources } from './balance'
import type { BalanceEntry, BalanceMethodEntry, HouseholdCash } from '@/types/balance.types'
import type { Transaction } from '@/types/expense.types'
import type { Investment } from '@/types/investment.types'
import type { PersonWithLedgers } from '@/types/ledger.types'

const TODAY = '2026-12-25'
const ON = { includeLedger: true, includeInvestments: true }
const DEFAULTS = { includeLedger: true, includeInvestments: false }

let n = 0
const entry = (kind: 'set' | 'add', amount: number, entry_date: string, time = '08:00'): BalanceEntry => ({
  id: `b${++n}`, user_id: 'u', kind, amount, entry_date, note: null, created_at: `${entry_date}T${time}:00.123456+00:00`,
})
const txn = (amount: number, date: string, over: Partial<Transaction> = {}) => ({
  id: `t${++n}`, type: 'Expense', amount, txn_date: date, created_at: `${date}T12:00:00Z`, description: 'x', ...over,
}) as Transaction
const cash = (amount: number, over: Partial<HouseholdCash> = {}): HouseholdCash => ({
  id: `h${++n}`, kind: 'expense', household_name: 'Flat', currency: 'BDT', amount, moved_on: '2026-12-20', label: 'Rent', created_at: '2026-12-20T12:00:00Z', ...over,
})
const run = (entries: BalanceEntry[], sources: Partial<MovementSources> = {}, settings = DEFAULTS) =>
  computeBalance(entries, buildMovements({ currency: 'BDT', ...sources }, settings), TODAY)

describe('computeBalance', () => {
  it('is null until the user says what they have', () => {
    expect(run([], { transactions: [txn(50, '2026-12-20')] })).toBeNull()
    expect(run([entry('add', 500, '2026-12-20')])).toBeNull()
  })

  it('lowers with expenses, rises with income and added money, and keeps a history', () => {
    const r = run(
      [entry('set', 1000, '2026-12-10'), entry('add', 300, '2026-12-12')],
      { transactions: [txn(200, '2026-12-11'), txn(5000, '2026-12-13', { type: 'Income' })] },
    )!
    expect(r).toMatchObject({ balance: 6100, startedOn: '2026-12-10', moneyIn: 5300, moneyOut: 200 })
    expect(r.history.map((h) => [h.kind, h.change, h.after])).toEqual([
      ['income', 5000, 6100], ['add', 300, 1100], ['expense', -200, 800], ['start', 1000, 1000],
    ])
  })

  it('ignores entries from before the start and in the future', () => {
    expect(run([entry('set', 1000, '2026-12-10')], {
      transactions: [txn(200, '2026-12-09', { created_at: '2026-12-20T00:00:00Z' }), txn(200, '2026-12-26')],
    })!.balance).toBe(1000)
  })

  it('on the day it is set, counts only what was entered afterwards', () => {
    expect(run([entry('set', 1000, '2026-12-10', '09:00')], {
      transactions: [
        txn(100, '2026-12-10', { created_at: '2026-12-10T08:59:00+00:00' }),
        txn(30, '2026-12-10', { created_at: '2026-12-10T09:01:00.5+00:00' }),
      ],
    })!.balance).toBe(970)
  })

  it('an update replaces the total and records the difference, not as money out', () => {
    const r = run(
      [entry('set', 1000, '2026-12-10'), entry('set', 750, '2026-12-15')],
      { transactions: [txn(200, '2026-12-11'), txn(50, '2026-12-16')] },
    )!
    expect(r).toMatchObject({ balance: 700, setOn: '2026-12-15', moneyOut: 50 })
    expect(r.history[1]).toMatchObject({ kind: 'set', change: -50, after: 750 })
  })

  it('a forgotten expense from before an update does not lower the checked total again', () => {
    const sets = [entry('set', 1000, '2026-12-10'), entry('set', 800, '2026-12-15')]
    const late = txn(200, '2026-12-12', { created_at: '2026-12-20T00:00:00Z' })
    expect(run(sets)!.balance).toBe(800)
    const r = run(sets, { transactions: [late] })!
    expect(r.balance).toBe(800)
    expect(r.history.find((h) => h.kind === 'set')!.change).toBe(0)
  })

  it('adds cents without drifting', () => {
    expect(run([entry('set', 1, '2026-12-10')], {
      transactions: Array.from({ length: 10 }, () => txn(0.1, '2026-12-11')),
    })!.balance).toBe(0)
  })
})

describe('buildMovements', () => {
  const start = [entry('set', 20000, '2026-12-01')]

  it('counts what was really paid in a household, not the logged share', () => {
    // Rent 10,000 for four: paid in full, one share logged, three paid back
    const share = txn(2500, '2026-12-20', { shared_expense_id: 'e1' })
    const settledCopy = txn(7500, '2026-12-22', { type: 'Income', settlement_id: 's1' })
    expect(run(start, {
      transactions: [share, settledCopy],
      household: [cash(-10000), cash(7500, { kind: 'settlement', label: null })],
    })!.balance).toBe(17500)
  })

  it('does not move when someone else paid, until it is settled', () => {
    const share = txn(2500, '2026-12-20', { shared_expense_id: 'e1' })
    expect(run(start, { transactions: [share] })!.balance).toBe(20000)
    expect(run(start, { transactions: [share], household: [cash(-2500, { kind: 'settlement' })] })!.balance).toBe(17500)
  })

  it('skips households in another currency', () => {
    expect(run(start, { household: [cash(-900, { currency: 'GBP' })] })!.balance).toBe(20000)
  })

  it('names a household entry even after the user has left', () => {
    const [m] = buildMovements({ currency: 'BDT', household: [cash(-5, { label: null })] }, DEFAULTS)
    expect(m.label).toBe('Shared expense (Flat)')
  })

  it('moves with lending, borrowing and paying back, only while switched on', () => {
    const base = { start_date: '2026-12-05', created_at: '' }
    const persons = [{
      name: 'Rafiq',
      ledgers: [
        { ...base, id: 'l1', ledger_type: 'Lent', total_amount: 5000 },
        { ...base, id: 'l2', ledger_type: 'Debt', total_amount: 3000 },
      ],
      payments: [
        { id: 'p1', ledger_type: 'Lent', amount: 1000, payment_date: '2026-12-06', created_at: '' },
        { id: 'p2', ledger_type: 'Debt', amount: 400, payment_date: '2026-12-06', created_at: '' },
      ],
    }] as unknown as PersonWithLedgers[]
    expect(run(start, { persons })!.balance).toBe(20000 - 5000 + 3000 + 1000 - 400)
    expect(run(start, { persons }, { includeLedger: false, includeInvestments: true })!.balance).toBe(20000)
  })

  it('counts investments only when switched on, using the committed amount if no payments are logged', () => {
    const investments = [
      { id: 'i1', name: 'Shop', committed_amount: 9000, start_date: '2026-12-03', created_at: '',
        payments: [{ id: 'x', amount: 4000, payment_date: '2026-12-04', created_at: '' }],
        returns: [{ id: 'r', amount: 500, return_date: '2026-12-10', return_type: 'Profit', created_at: '' }] },
      { id: 'i2', name: 'FD', committed_amount: 1000, start_date: '2026-12-03', created_at: '' },
    ] as unknown as Investment[]
    expect(run(start, { investments }, ON)!.balance).toBe(20000 - 4000 + 500 - 1000)
    expect(run(start, { investments })!.balance).toBe(20000)
  })
})

it('balanceStart is the earliest set date', () => {
  expect(balanceStart([entry('set', 1, '2026-12-10'), entry('set', 1, '2026-11-10'), entry('add', 1, '2026-10-01')])).toBe('2026-11-10')
  expect(balanceStart([entry('add', 1, '2026-10-01')])).toBeNull()
})

describe('computeMethodSplit', () => {
  const bkash = { payment_method: 'MFS - bKash', account: 'bKash' }
  const brac = { payment_method: 'Card', account: 'BRAC Bank' }
  const set = (amount: number, date: string, from: { payment_method: string; account: string }, time = '09:00'): BalanceMethodEntry => ({
    id: `m${++n}`, user_id: 'u', kind: 'set', ...from, to_payment_method: null, to_account: null, amount, entry_date: date, note: null, created_at: `${date}T${time}:00Z`,
  })
  const move = (amount: number, date: string, from: typeof bkash, to: typeof bkash): BalanceMethodEntry => ({
    ...set(amount, date, from, '10:00'), kind: 'move', to_payment_method: to.payment_method, to_account: to.account,
  })
  const cashPlace = { payment_method: 'Cash', account: 'Cash' }
  const split = (methodEntries: BalanceMethodEntry[], entries: BalanceEntry[], sources: Partial<MovementSources> = {}) => {
    const movements = buildMovements({ currency: 'BDT', ...sources }, DEFAULTS)
    const summary = computeBalance(entries, movements, TODAY, methodEntries)!
    const r = computeMethodSplit(summary.balance, methodEntries, entries, movements, TODAY)
    return { total: summary.balance, unassigned: r.unassigned, ...Object.fromEntries(r.methods.map((m) => [m.option.label, m.amount])) }
  }
  const start = [entry('set', 10000, '2026-12-10')]

  it('is all unassigned until a method is set', () => {
    expect(split([], start, { transactions: [txn(100, '2026-12-11', bkash as Partial<Transaction>)] })).toEqual({ total: 9900, unassigned: 9900 })
  })

  it('an entry lowers the total and its method once each', () => {
    expect(split([set(3000, '2026-12-10', bkash)], start, {
      transactions: [txn(200, '2026-12-11', bkash as Partial<Transaction>), txn(50, '2026-12-11', cashPlace as Partial<Transaction>)],
    })).toEqual({ total: 9750, unassigned: 6950, bKash: 2800 })
  })

  it('card and transfer are the same bank', () => {
    expect(split([set(5000, '2026-12-10', brac)], start, {
      transactions: [txn(200, '2026-12-11', { ...brac, payment_method: 'Bank Transfer' } as Partial<Transaction>)],
    })).toEqual({ total: 9800, unassigned: 5000, 'BRAC Bank': 4800 })
  })

  it('ignores what was entered before the method was set', () => {
    expect(split([set(3000, '2026-12-12', bkash)], start, {
      transactions: [txn(200, '2026-12-11', bkash as Partial<Transaction>), txn(70, '2026-12-12', { ...bkash, created_at: '2026-12-12T08:00:00Z' } as Partial<Transaction>)],
    })).toEqual({ total: 9730, unassigned: 6730, bKash: 3000 })
  })

  it('moving money leaves the total alone', () => {
    const rows = [set(3000, '2026-12-10', bkash), set(500, '2026-12-10', cashPlace), move(1000, '2026-12-11', bkash, cashPlace)]
    expect(split(rows, start)).toEqual({ total: 10000, unassigned: 6500, Cash: 1500, bKash: 2000 })
    const { history } = computeBalance(start, [], TODAY, rows)!
    expect(history[0]).toMatchObject({ kind: 'move', label: 'bKash to Cash', change: 0, after: 10000 })
    expect(history).toHaveLength(2)
  })

  it('moving to a method that is not followed leaves it unassigned', () => {
    expect(split([set(3000, '2026-12-10', bkash), move(1000, '2026-12-11', bkash, cashPlace)], start)).toEqual({ total: 10000, unassigned: 8000, bKash: 2000 })
  })

  it('added money goes to its method, and updating the total only changes the unassigned part', () => {
    expect(split([set(3000, '2026-12-10', bkash)], [...start, { ...entry('add', 400, '2026-12-11'), ...bkash }])).toEqual({ total: 10400, unassigned: 7000, bKash: 3400 })
    expect(split([set(3000, '2026-12-10', bkash)], [...start, entry('set', 2500, '2026-12-11')])).toEqual({ total: 2500, unassigned: -500, bKash: 3000 })
  })

  it('matches household names to wallets and banks, and leaves a vague "Bank Transfer" unassigned', () => {
    const rows = [set(3000, '2026-12-10', bkash), set(4000, '2026-12-10', brac), set(1000, '2026-12-10', cashPlace)]
    expect(split(rows, start, {
      household: ['bKash', 'brac bank', 'Cash', 'Bank Transfer', null].map((payment_method, i) => cash(-(i + 1) * 10, { payment_method })),
    })).toEqual({ total: 9850, unassigned: 1910, Cash: 970, bKash: 2990, 'BRAC Bank': 3980 })
  })

  it('methodSets finds every update of one method, not its moves', () => {
    const rows = [set(1, '2026-12-10', bkash), set(2, '2026-12-11', bkash), set(3, '2026-12-11', brac), move(1, '2026-12-11', bkash, cashPlace)]
    expect(methodSets(rows, 'wallet:mfs - bkash')).toEqual(rows.slice(0, 2))
  })
})
