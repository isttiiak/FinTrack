import { describe, expect, it } from 'vitest'
import { activityState, activityText } from './householdActivity'

const line = (action: string, entity_id = 'x') => ({ action, entity_id })
const pay = (status: 'pending' | 'verified' | 'rejected' | 'cancelled' | 'voided', request_id: string | null = null) =>
  [{ id: 'x', status, request_id }]
const ask = (status: 'open' | 'fulfilled' | 'declined' | 'cancelled') => [{ id: 'x', status }]
const label = (...args: Parameters<typeof activityState>) => activityState(...args).label

describe('activityState', () => {
  it('shows where a payment stands now', () => {
    const sent = line('settlement_submitted')
    expect(activityState(sent, [sent], pay('pending'), [])).toEqual({ label: 'Waiting', tone: 'pending' })
    expect(label(sent, [sent], pay('verified'), [])).toBe('Verified')
    expect(label(sent, [sent], pay('rejected'), [])).toBe('Rejected')
    expect(label(sent, [sent], pay('voided'), [])).toBe('Voided')
    expect(label(sent, [line('settlement_cancelled'), sent], pay('cancelled'), [])).toBe('Cancelled')
    expect(label(sent, [line('settlement_changed'), sent], pay('cancelled'), [])).toBe('Replaced')
    expect(label(sent, [sent], [], [])).toBe('Payment')
  })

  it('shows where a request stands now', () => {
    const asked = line('payment_requested')
    expect(label(asked, [asked], [], ask('open'))).toBe('Waiting')
    expect(label(asked, [asked], [{ id: 'p', status: 'pending', request_id: 'x' }], ask('open'))).toBe('Payment sent')
    expect(label(asked, [asked], [{ id: 'p', status: 'rejected', request_id: 'x' }], ask('open'))).toBe('Waiting')
    expect(label(asked, [asked], [], ask('fulfilled'))).toBe('Paid')
    expect(label(asked, [asked], [], ask('declined'))).toBe('Declined')
    expect(label(asked, [line('payment_request_cancelled'), asked], [], ask('cancelled'))).toBe('Cancelled')
    expect(label(asked, [line('payment_request_closed'), asked], [], ask('cancelled'))).toBe('Settled')
    // Someone else's cancellation is not this one's
    expect(label(asked, [line('payment_request_cancelled', 'y'), asked], [], ask('cancelled'))).toBe('Replaced')
  })

  it('leaves other lines alone', () => {
    expect(label(line('settlement_verified'), [], pay('voided'), [])).toBe('Verified')
    expect(label(line('something_new'), [], [], [])).toBe('Audit')
  })

  it('drops the old wording only from sent payments', () => {
    const summary = 'A submitted a 5 payment to B (pending verification)'
    expect(activityText({ action: 'settlement_submitted', summary })).toBe('A submitted a 5 payment to B')
    expect(activityText({ action: 'expense_created', summary })).toBe(summary)
  })
})
