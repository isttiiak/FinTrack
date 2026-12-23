import { describe, it, expect } from 'vitest'
import {
  buildHouseholdSummaryText,
  buildPaymentNudgeText,
  buildWhatsAppUrl,
  getHouseholdShareUrl,
} from '@/lib/householdShareText'
import { buildHouseholdAnalytics } from '@/lib/householdAnalytics'
import { DEMO_ARCHIVED_HOUSEHOLD, DEMO_HOUSEHOLD } from '@/lib/demoHousehold'
import type { HouseholdDetail } from '@/types/household.types'

describe('householdShareText', () => {
  it('builds household share URL and encoded WhatsApp URL', () => {
    const url = getHouseholdShareUrl('hh-123', 'https://fintrack.example/')
    expect(url).toBe('https://fintrack.example/household/hh-123')
    const wa = buildWhatsAppUrl('Hi Sara & Tom — ৳500 due')
    expect(wa).toBe(`https://wa.me/?text=${encodeURIComponent('Hi Sara & Tom — ৳500 due')}`)
  })

  it('formats a polite payment nudge with optional note and payout details', () => {
    const text = buildPaymentNudgeText({
      householdName: 'Flat 4B',
      currency: 'BDT',
      fromName: 'Rafiq',
      toName: 'You',
      amount: 1250.5,
      note: 'September WiFi share',
      payoutInfo: 'bKash: 01711-000000',
      householdUrl: 'https://fintrack.example/household/h1',
    })
    expect(text).toContain('Hi Rafiq')
    expect(text).toContain('Flat 4B')
    expect(text).toContain('৳1,250.50')
    expect(text).toContain('Note: September WiFi share')
    expect(text).toContain('Pay to: bKash: 01711-000000')
    expect(text).toContain('https://fintrack.example/household/h1')
  })

  it('formats household summary with balances and handles settled-up households', () => {
    const activeDetail: HouseholdDetail = structuredClone(DEMO_HOUSEHOLD)
    const activeReport = buildHouseholdAnalytics(activeDetail, {
      from: null,
      to: null,
      label: 'All Time',
    })
    const activeText = buildHouseholdSummaryText(activeReport, 'https://fintrack.example/household/h1')
    expect(activeText).toContain('Flat 4B — All Time')
    expect(activeText).toContain('To settle up:')
    expect(activeText).toContain('→')

    const archivedDetail: HouseholdDetail = structuredClone(DEMO_ARCHIVED_HOUSEHOLD)
    const archivedReport = buildHouseholdAnalytics(archivedDetail, {
      from: null,
      to: null,
      label: 'All Time',
    })
    const archivedText = buildHouseholdSummaryText(archivedReport, 'https://fintrack.example/household/h2')
    expect(archivedText).toContain('[Closed]')
    expect(archivedText).toContain('Everyone is settled up')
  })
})
