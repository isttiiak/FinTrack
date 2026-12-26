import { describe, expect, it } from 'vitest'
import type { PaymentRequest } from '@/types/household.types'
import { countMoneyActions, currentRequests, isCoveredByWaiting, isRequestAnswered, minutesUntilReminder, settledRequests, waitingPayments } from './householdPending'

const pay = (over = {}) => ({
  from_member: 'a', to_member: 'b', amount: 50, status: 'pending' as const, request_id: null, created_at: '2026-12-02', ...over,
})
const ask = (over = {}) => ({ id: 'r1', from_member: 'a', to_member: 'b', status: 'open' as const, created_at: '2026-12-01', ...over })
const members = [{ id: 'a', user_id: 'ua' }, { id: 'b', user_id: 'ub' }, { id: 'off', user_id: null }]

describe('householdPending', () => {
  it('adds up only waiting payments in the same direction', () => {
    const rows = [pay({ amount: 0.1 }), pay({ amount: 0.2 }), pay({ status: 'verified' }), pay({ from_member: 'b', to_member: 'a' })]
    expect(waitingPayments(rows, 'a', 'b')).toEqual({ total: 0.3, count: 2 })
  })

  it('is covered only when the whole debt is on its way', () => {
    const balances = new Map([['a', -100], ['b', 100]])
    expect(isCoveredByWaiting(0, 'a', 'b', balances)).toBe(false)
    expect(isCoveredByWaiting(99.99, 'a', 'b', balances)).toBe(false)
    expect(isCoveredByWaiting(100, 'a', 'b', balances)).toBe(true)
    expect(isCoveredByWaiting(0, 'b', 'a', balances)).toBe(false)
    expect(isCoveredByWaiting(5, 'b', 'a', balances)).toBe(true)
  })

  it('keeps the newest open request per pair', () => {
    const rows = [ask(), ask({ id: 'r2', created_at: '2026-12-03' }), ask({ id: 'r3', status: 'cancelled', created_at: '2026-12-04' }),
      ask({ id: 'r4', from_member: 'b', to_member: 'a' })]
    expect(currentRequests(rows).map((r) => r.id)).toEqual(['r2', 'r4'])
  })

  it('counts a request as answered only while its payment waits', () => {
    expect(isRequestAnswered(ask(), [pay({ request_id: 'r1' })])).toBe(true)
    expect(isRequestAnswered(ask(), [pay({ request_id: 'r1', status: 'rejected' })])).toBe(false)
    expect(isRequestAnswered(ask(), [pay()])).toBe(false)
  })

  it('counts what a member still has to do', () => {
    expect(countMoneyActions([], [ask(), ask({ id: 'r2' })], members, 'a', 'member')).toBe(1)
    expect(countMoneyActions([pay({ request_id: 'r1' })], [ask()], members, 'a', 'member')).toBe(0)
    expect(countMoneyActions([pay({ request_id: 'r1' })], [ask()], members, 'b', 'member')).toBe(1)
    expect(countMoneyActions([pay({ to_member: 'off' })], [], members, 'b', 'member')).toBe(0)
    expect(countMoneyActions([pay({ to_member: 'off' })], [], members, 'b', 'admin')).toBe(1)
  })

  it('allows a reminder an hour after the request or the last reminder', () => {
    const now = Date.parse('2026-12-26T12:00:00Z')
    expect(minutesUntilReminder({ created_at: '2026-12-26T11:59:59Z' }, now)).toBe(60)
    expect(minutesUntilReminder({ created_at: '2026-12-26T11:00:30Z' }, now)).toBe(1)
    expect(minutesUntilReminder({ created_at: '2026-12-26T11:00:00Z', reminded_at: null }, now)).toBe(0)
    expect(minutesUntilReminder({ created_at: '2026-12-01T00:00:00Z', reminded_at: '2026-12-26T11:30:00Z' }, now)).toBe(30)
  })

  it('finds requests with nothing left to pay', () => {
    const request = (over = {}) => ask(over) as PaymentRequest
    const even = new Map([['a', 0], ['b', 0]])
    const owing = new Map([['a', -5], ['b', 5]])
    expect(settledRequests([request()], [], even)).toHaveLength(1)
    expect(settledRequests([request()], [], owing)).toEqual([])
    expect(settledRequests([request({ was_owed: false })], [], even)).toEqual([])
    expect(settledRequests([request({ status: 'declined' })], [], even)).toEqual([])
    expect(settledRequests([request()], [pay({ request_id: 'r1' })], even)).toEqual([])
  })
})
