import { describe, it, expect } from 'vitest'
import { searchEntities, type SearchSources } from '@/lib/commandSearch'
import type { Transaction } from '@/types/expense.types'
import type { Person } from '@/types/ledger.types'
import type { Investment } from '@/types/investment.types'
import type { FinEvent } from '@/types/event.types'

const txn = (over: Partial<Transaction>): Transaction => ({
  id: 'x', user_id: 'u', category_id: null, txn_date: '2026-09-01', type: 'Expense', amount: 100,
  description: null, payment_method: null, account: null, created_at: '', category: null,
  ...over,
}) as Transaction

const person = (over: Partial<Person>): Person => ({
  id: 'p', user_id: 'u', name: 'Someone', relationship: null, phone: null, notes: null, created_at: '',
  ...over,
})

const inv = (over: Partial<Investment>): Investment => ({
  id: 'i', user_id: 'u', name: 'Fund', category: null, company_name: null, committed_amount: null,
  start_date: null, end_date: null, market_value: null, doc_link: null, notes: null, created_at: '',
  ...over,
})

const ev = (over: Partial<FinEvent>): FinEvent => ({
  id: 'e', user_id: 'u', name: 'Trip', description: null, color_hex: '#0EA5E9',
  start_date: '2026-09-01', end_date: null, budget: null, status: 'active', created_at: '',
  ...over,
})

const sources: SearchSources = {
  transactions: [
    txn({ id: 't1', description: 'Uber to office', amount: 350, txn_date: '2026-09-02' }),
    txn({ id: 't2', description: 'Lunch at Uber Eats', amount: 500, txn_date: '2026-09-10' }),
    txn({ id: 't3', description: 'Groceries', amount: 1200, txn_date: '2026-08-01' }),
  ],
  persons: [person({ id: 'p1', name: 'Rafiq Bhai', relationship: 'Friend' }), person({ id: 'p2', name: 'Mama', phone: '01711' })],
  investments: [inv({ id: 'i1', name: 'DSE Stock Portfolio', category: 'Stocks' }), inv({ id: 'i2', name: 'Land Plot', company_name: 'Bashundhara' })],
  events: [
    ev({ id: 'ev1', name: "Cox's Bazar Trip", description: 'Weekend trip with friends', status: 'active', start_date: '2026-09-12' }),
    ev({ id: 'ev2', name: "Cousin's Wedding", description: 'Gift, clothes & transport', status: 'completed', start_date: '2026-09-01' }),
    ev({ id: 'ev3', name: 'Trip to Sylhet', description: 'Tea garden retreat', status: 'completed', start_date: '2026-08-15' }),
    ev({ id: 'ev4', name: 'Office Retreat Trip', description: 'Annual offsite', status: 'active', start_date: '2026-09-20' }),
  ],
}

describe('searchEntities', () => {
  it('returns nothing for a blank query', () => {
    const r = searchEntities('   ', sources)
    expect(r.transactions).toHaveLength(0)
    expect(r.persons).toHaveLength(0)
    expect(r.investments).toHaveLength(0)
    expect(r.events).toHaveLength(0)
  })

  it('is case-insensitive and ranks label-prefix matches first, then by recency', () => {
    const r = searchEntities('UBER', sources)
    expect(r.transactions.map((t) => t.id)).toEqual(['t1', 't2'])
  })

  it('requires every token to match, in any order', () => {
    expect(searchEntities('uber 350', sources).transactions.map((t) => t.id)).toEqual(['t1'])
    expect(searchEntities('350 uber', sources).transactions.map((t) => t.id)).toEqual(['t1'])
    expect(searchEntities('uber 999', sources).transactions).toHaveLength(0)
  })

  it('searches people by name, relationship and phone', () => {
    expect(searchEntities('rafiq', sources).persons.map((p) => p.id)).toEqual(['p1'])
    expect(searchEntities('friend', sources).persons.map((p) => p.id)).toEqual(['p1'])
    expect(searchEntities('0171', sources).persons.map((p) => p.id)).toEqual(['p2'])
  })

  it('searches investments by name, company and category', () => {
    expect(searchEntities('stocks', sources).investments.map((i) => i.id)).toEqual(['i1'])
    expect(searchEntities('bashundhara', sources).investments.map((i) => i.id)).toEqual(['i2'])
  })

  it('searches events by name, description and status with prefix ranking and start_date sort', () => {
    expect(searchEntities('cox', sources).events.map((e) => e.id)).toEqual(['ev1'])
    expect(searchEntities('clothes', sources).events.map((e) => e.id)).toEqual(['ev2'])
    expect(searchEntities('active', sources).events.map((e) => e.id)).toEqual(['ev4', 'ev1'])
    expect(searchEntities('ongoing', sources).events.map((e) => e.id)).toEqual(['ev4', 'ev1'])
    expect(searchEntities('past', sources).events.map((e) => e.id)).toEqual(['ev2', 'ev3'])
    expect(searchEntities('trip', sources).events.map((e) => e.id)).toEqual(['ev3', 'ev4', 'ev1'])
  })

  it('matches transactions by their linked event name', () => {
    const cox = ev({ id: 'ev1', name: "Cox's Bazar Trip" })
    const customSources: SearchSources = {
      ...sources,
      transactions: [
        ...sources.transactions,
        txn({ id: 't-ev', description: 'Beach snacks', event_id: 'ev1', event: cox, txn_date: '2026-09-15' }),
      ],
    }
    expect(searchEntities('bazar', customSources).transactions.map((t) => t.id)).toEqual(['t-ev'])
  })

  it('handles omitted or empty events safely', () => {
    const { events: _omitted, ...withoutEvents } = sources
    expect(searchEntities('trip', withoutEvents).events).toEqual([])
    expect(searchEntities('trip', { ...withoutEvents, events: [] }).events).toEqual([])
  })

  it('caps each group at the limit', () => {
    const many = {
      ...sources,
      transactions: Array.from({ length: 20 }, (_, n) => txn({ id: `m${n}`, description: 'coffee' })),
      events: Array.from({ length: 12 }, (_, n) => ev({ id: `e${n}`, name: `Event ${n}` })),
    }
    expect(searchEntities('coffee', many, 5).transactions).toHaveLength(5)
    expect(searchEntities('event', many, 4).events).toHaveLength(4)
  })
})
