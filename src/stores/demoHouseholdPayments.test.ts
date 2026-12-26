// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { useDemoStore } from './demoStore'
import { computeBalances } from '@/lib/household'

const demo = () => useDemoStore.getState()
demo().enterDemo()
const firstActive = () => Object.values(demo().households).find((d) => d.household.status === 'active')!
const H = firstActive().household.id
const detail = () => demo().households[H]
const me = () => detail().members.find((m) => m.user_id === 'demo')!.id
const other = () => detail().members.find((m) => m.id !== me() && m.status === 'active')!.id
const start = structuredClone(useDemoStore.getState().households)
const actions = (id: string) => detail().activity.filter((a) => a.entity_id === id).map((a) => a.action)

// Exactly one debt of 100, in the direction asked for
function owe(from: string, to: string) {
  useDemoStore.setState((s) => ({
    households: { ...s.households, [H]: { ...s.households[H], expenses: [], settlements: [], paymentRequests: [], activity: [] } },
  }))
  demo().saveSharedExpense({
    household_id: H, paid_by: to, amount: 100, description: 'x', category: null, expense_date: '2026-12-01', notes: null,
    splits: [{ member_id: from, share: 100 }],
  })
}
const pay = (from: string, to: string, amount: number) =>
  demo().submitSettlement({ household_id: H, from_member: from, to_member: to, amount, settled_on: '2026-12-02' })
const change = (id: string, to_member: string, amount: number) => demo().changeSettlement({
  id, household_id: H, to_member, amount, settled_on: '2026-12-02', payment_method: null, reference_code: null, note: null,
  receipt_path: null, extra_kept: 0,
})

describe('demo household payments', () => {
  beforeEach(() => useDemoStore.setState({ households: structuredClone(start) }))

  it('replaces a waiting payment, even one that covers the debt', () => {
    owe(me(), other())
    const old = pay(me(), other(), 100)
    const next = change(old, other(), 90)
    expect(detail().settlements.map((s) => [s.id, s.status, s.amount])).toEqual([[next, 'pending', 90], [old, 'cancelled', 100]])
    expect(actions(old)).toEqual(['settlement_changed', 'settlement_submitted'])
    expect(() => change(old, other(), 80)).toThrow(/already confirmed or closed/)
  })

  it('closes a request once an expense evens it out, but not one nobody owed', () => {
    owe(other(), me())
    const request = demo().createPaymentRequest({ householdId: H, fromMember: other(), amount: 100 })
    demo().saveSharedExpense({
      household_id: H, paid_by: other(), amount: 100, description: 'y', category: null, expense_date: '2026-12-03', notes: null,
      splits: [{ member_id: me(), share: 100 }],
    })
    expect([...computeBalances(detail().members.map((m) => m.id), detail().expenses, detail().settlements).values()].every((b) => b === 0)).toBe(true)
    expect(detail().paymentRequests.find((r) => r.id === request)?.status).toBe('cancelled')
    expect(actions(request)).toEqual(['payment_request_closed', 'payment_requested'])
    const unowed = demo().createPaymentRequest({ householdId: H, fromMember: other(), amount: 5 })
    const free = pay(me(), other(), 1)
    demo().verifySettlement({ id: free, householdId: H })
    expect(detail().paymentRequests.find((r) => r.id === unowed)?.status).toBe('open')
  })

  it('marks a request as paid when its own payment is confirmed', () => {
    owe(other(), me())
    const request = demo().createPaymentRequest({ householdId: H, fromMember: other(), amount: 100 })
    demo().verifySettlement({ id: pay(other(), me(), 100), householdId: H })
    expect(detail().paymentRequests.find((r) => r.id === request)?.status).toBe('fulfilled')
    expect(actions(request)).toEqual(['payment_requested'])
  })

  it('limits reminders to one an hour', () => {
    owe(other(), me())
    const id = demo().createPaymentRequest({ householdId: H, fromMember: other(), amount: 100 })
    expect(() => demo().remindPaymentRequest({ id, householdId: H })).toThrow(/again in 60 min/)
  })
})
