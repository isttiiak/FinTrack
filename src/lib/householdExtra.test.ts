import { describe, expect, it } from 'vitest'
import {
  computeBalances, computeExtra, findUnkeptExtras, splitEqual, suggestSettlements,
} from '@/lib/household'
import { useDemoStore } from '@/stores/demoStore'

const ids = ['istiak', 'niloy', 'chaity', 'jawad']
let clock = 0
const next = () => new Date(Date.UTC(2026, 11, 1) + clock++ * 60000).toISOString()

const expense = (paid_by: string, amount: number, shares: Record<string, number>) => ({
  paid_by, amount, created_at: next(),
  splits: Object.entries(shares).map(([member_id, share]) => ({ member_id, share })),
})
const payment = (from_member: string, to_member: string, amount: number, extra_kept = 0) => {
  const at = next()
  return { id: `s${clock}`, from_member, to_member, amount, extra_kept, status: 'verified' as const, verified_at: at, created_at: at }
}
function settleUp(expenses: ReturnType<typeof expense>[], payments: ReturnType<typeof payment>[], members = ids) {
  const balances = computeBalances(members, expenses, payments)
  return { balances, suggestions: suggestSettlements(balances, findUnkeptExtras(expenses, payments)) }
}
const rows = (s: ReturnType<typeof suggestSettlements>) => s.map((t) => `${t.from}>${t.to} ${t.amount}`).sort()
const trip = () => expense('istiak', 4872.52, { chaity: 2595.84, jawad: 2276.68 })

describe('paying a round figure', () => {
  it('settles exactly when both agree the receiver keeps the extra', () => {
    const { balances, suggestions } = settleUp([trip()], [payment('jawad', 'istiak', 2300, 23.32)])
    expect(balances.get('jawad')).toBe(0)
    expect(balances.get('istiak')).toBe(2595.84)
    expect(rows(suggestions)).toEqual(['chaity>istiak 2595.84'])
  })

  it('keeps a refused extra between the two people, never a third', () => {
    const paid = payment('jawad', 'istiak', 2300)
    const { balances, suggestions } = settleUp([trip()], [paid])
    expect(balances.get('jawad')).toBe(23.32)
    expect(rows(suggestions)).toEqual(['chaity>istiak 2595.84', 'istiak>jawad 23.32'])
    expect(suggestions.find((t) => t.to === 'jawad')?.extras).toMatchObject([{ settlementId: paid.id, amount: 23.32 }])
  })

  it('is cleared by paying the extra back', () => {
    const { suggestions } = settleUp([trip()], [payment('jawad', 'istiak', 2300), payment('istiak', 'jawad', 23.32)])
    expect(rows(suggestions)).toEqual(['chaity>istiak 2595.84'])
  })

  it('is used up by what the payer owes next', () => {
    const first = trip()
    const paid = payment('jawad', 'istiak', 2300)
    const { suggestions } = settleUp([first, expense('istiak', 200, { istiak: 100, jawad: 100 })], [paid])
    expect(rows(suggestions)).toEqual(['chaity>istiak 2595.84', 'jawad>istiak 76.68'])
  })

  it('stays between the two when the payer still owes someone else', () => {
    const { suggestions } = settleUp(
      [expense('istiak', 100, { jawad: 100 }), expense('niloy', 50, { jawad: 50 })],
      [payment('jawad', 'istiak', 120)],
    )
    expect(rows(suggestions)).toEqual(['istiak>jawad 20', 'jawad>niloy 50'])
  })
})

describe('computeExtra', () => {
  it('is what is above the debt', () => {
    const { balances, suggestions } = settleUp([trip()], [])
    expect(computeExtra(2300, 'jawad', 'istiak', balances, suggestions)).toBe(23.32)
    expect(computeExtra(2000, 'jawad', 'istiak', balances, suggestions)).toBe(0)
  })

  it('does not treat money that is really owed as extra', () => {
    // b is told to pay x 20 and y 30, but may pay x the whole 50
    const balances = new Map([['a', -50], ['b', -50], ['x', 70], ['y', 30]])
    const suggestions = suggestSettlements(balances)
    expect(rows(suggestions)).toEqual(['a>x 50', 'b>x 20', 'b>y 30'])
    expect(computeExtra(50, 'b', 'x', balances, suggestions)).toBe(0)
    expect(computeExtra(60, 'b', 'x', balances, suggestions)).toBe(10)
  })
})

it('settle-up always clears every balance, whatever was overpaid or kept', () => {
  let seed = 11
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  for (let run = 0; run < 1500; run++) {
    const members = Array.from({ length: 2 + Math.floor(rand() * 5) }, (_, i) => `m${i}`)
    const pick = () => members[Math.floor(rand() * members.length)]
    const expenses: ReturnType<typeof expense>[] = []
    const payments: ReturnType<typeof payment>[] = []
    for (let i = 0; i < 12; i++) {
      const amount = (1 + Math.floor(rand() * 500000)) / 100
      if (rand() < 0.5) {
        const shares = splitEqual(amount, members.length)
        expenses.push(expense(pick(), amount, Object.fromEntries(members.map((m, k) => [m, shares[k]]))))
      } else {
        const from = pick()
        const to = members.find((m) => m !== from)!
        payments.push(payment(from, to, amount, rand() < 0.3 ? Math.floor(amount * 50) / 100 : 0))
      }
    }
    const { balances, suggestions } = settleUp(expenses, payments, members)
    const left = new Map([...balances].map(([id, b]) => [id, Math.round(b * 100)]))
    for (const t of suggestions) {
      expect(t.amount).toBeGreaterThan(0)
      left.set(t.from, left.get(t.from)! + Math.round(t.amount * 100))
      left.set(t.to, left.get(t.to)! - Math.round(t.amount * 100))
    }
    expect([...left.values()].every((c) => c === 0)).toBe(true)
    expect(new Set(suggestions.map((t) => [t.from, t.to].sort().join())).size).toBe(suggestions.length)
  }
})

describe('demo mode', () => {
  function setup() {
    const store = useDemoStore.getState()
    store.enterDemo()
    const hid = store.createHousehold({ name: 'Trip', currency: 'BDT' })
    store.addHouseholdMember({ householdId: hid, name: 'Jawad' })
    const detail = () => useDemoStore.getState().households[hid]
    const jawad = detail().members.find((m) => m.name === 'Jawad')!.id
    const me = detail().members.find((m) => m.id !== jawad)!.id
    store.saveSharedExpense({
      household_id: hid, paid_by: me, amount: 2276.68, description: 'Hotel', category: null,
      expense_date: '2026-12-20', notes: null, splits: [{ member_id: jawad, share: 2276.68 }],
    })
    const id = store.submitSettlement({
      household_id: hid, from_member: jawad, to_member: me, amount: 2300, settled_on: '2026-12-23', extra_kept: 23.32,
    })
    const balance = () => computeBalances([me, jawad], detail().expenses, detail().settlements).get(jawad)
    return { hid, id, balance }
  }

  it('settles exactly when accepted, and later when first refused', () => {
    const a = setup()
    expect(a.balance()).toBe(-2276.68)
    useDemoStore.getState().verifySettlement({ id: a.id, householdId: a.hid })
    expect(a.balance()).toBe(0)

    const b = setup()
    useDemoStore.getState().verifySettlement({ id: b.id, householdId: b.hid, keepExtra: false })
    expect(b.balance()).toBe(23.32)
    useDemoStore.getState().keepSettlementExtra({ id: b.id, householdId: b.hid, extra: 23.32 })
    expect(b.balance()).toBe(0)
    useDemoStore.getState().exitDemo()
  })
})
