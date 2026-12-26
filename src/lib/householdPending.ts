import { round2 } from '@/lib/utils'
import { computePairwiseOwed, isHouseholdAdminRole } from '@/lib/household'
import type { HouseholdMember, HouseholdRole, HouseholdSettlement, PaymentRequest } from '@/types/household.types'

// What is already on its way between two members. Migration 041 enforces the same rules in the database.

type Payment = Pick<HouseholdSettlement, 'from_member' | 'to_member' | 'amount' | 'status' | 'request_id' | 'created_at'>
type Request = Pick<PaymentRequest, 'id' | 'from_member' | 'to_member' | 'status' | 'created_at'>

/** Payments from one member to another that nobody has confirmed yet. */
export function waitingPayments(settlements: Payment[], from: string, to: string): { total: number; count: number } {
  const rows = settlements.filter((s) => s.status === 'pending' && s.from_member === from && s.to_member === to)
  return { total: round2(rows.reduce((sum, s) => sum + s.amount, 0)), count: rows.length }
}

/** True once the waiting payments cover the whole debt, so nothing more should be paid or asked for. */
export function isCoveredByWaiting(waiting: number, from: string, to: string, balances: Map<string, number>): boolean {
  return waiting > 0 && waiting >= computePairwiseOwed(from, to, balances, [])
}

/** The open requests that still count: the newest one per pair. A newer request replaces an older one. */
export function currentRequests<T extends Request>(requests: T[]): T[] {
  const newest = new Map<string, T>()
  for (const r of requests) {
    if (r.status !== 'open') continue
    const key = `${r.from_member}>${r.to_member}`
    const other = newest.get(key)
    if (!other || r.created_at > other.created_at) newest.set(key, r)
  }
  return requests.filter((r) => newest.get(`${r.from_member}>${r.to_member}`) === r)
}

/** True while a payment for this request waits to be confirmed. */
export function isRequestAnswered(request: Request, settlements: Payment[]): boolean {
  return settlements.some((s) => s.status === 'pending' && s.request_id === request.id)
}

const REMIND_EVERY_MS = 60 * 60 * 1000

/** Minutes until the payer can be reminded again. The request itself counts as the first time. */
export function minutesUntilReminder(request: Pick<PaymentRequest, 'created_at' | 'reminded_at'>, now = Date.now()): number {
  const last = new Date(request.reminded_at ?? request.created_at).getTime()
  return Math.max(Math.ceil((last + REMIND_EVERY_MS - now) / 60_000), 0)
}

/** Open requests with nothing left to pay. One whose payment still waits is closed by confirming that payment. */
export function settledRequests(requests: PaymentRequest[], settlements: Payment[], balances: Map<string, number>): PaymentRequest[] {
  return requests.filter(
    (r) =>
      r.status === 'open' &&
      r.was_owed !== false &&
      !isRequestAnswered(r, settlements) &&
      computePairwiseOwed(r.from_member, r.to_member, balances, []) === 0,
  )
}

/** Payments to confirm and requests to pay, for the member themself and, for an admin, offline members. */
export function countMoneyActions(
  settlements: Payment[],
  requests: Request[],
  members: Pick<HouseholdMember, 'id' | 'user_id'>[],
  myId: string,
  myRole: HouseholdRole,
): number {
  const actsFor = (id: string) =>
    id === myId || (isHouseholdAdminRole(myRole) && members.find((m) => m.id === id)?.user_id === null)
  return (
    settlements.filter((s) => s.status === 'pending' && actsFor(s.to_member)).length +
    currentRequests(requests).filter((r) => actsFor(r.from_member) && !isRequestAnswered(r, settlements)).length
  )
}
