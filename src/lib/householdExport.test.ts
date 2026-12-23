import { describe, expect, it } from 'vitest'
import { DEMO_ARCHIVED_HOUSEHOLD, DEMO_HOUSEHOLD } from '@/lib/demoHousehold'
import { buildHouseholdCsvText } from '@/lib/householdExport'
import type { HouseholdDetail } from '@/types/household.types'

describe('buildHouseholdCsvText', () => {
  it('starts with UTF-8 BOM and contains all 5 structured sections', () => {
    const csv = buildHouseholdCsvText(DEMO_HOUSEHOLD, { generatedAt: '2026-12-16T00:00:00Z' })

    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('"Summary"')
    expect(csv).toContain('"Member Balances"')
    expect(csv).toContain('"Shared Expenses"')
    expect(csv).toContain('"Payments (Verified & Voided)"')
    expect(csv).toContain('"Activity Log"')
    expect(csv).toContain('"Flat 4B"')
    expect(csv).toContain('"2026-12-16T00:00:00Z"')
  })

  it('includes verified and voided payments only (excludes pending, rejected, cancelled)', () => {
    const detail: HouseholdDetail = structuredClone(DEMO_HOUSEHOLD)
    detail.settlements.push(
      {
        ...detail.settlements[0],
        id: 'voided-1',
        status: 'voided',
        amount: 55,
        reference_code: 'VOID-55',
        void_reason: 'Duplicate transfer',
      },
      {
        ...detail.settlements[0],
        id: 'rej-1',
        status: 'rejected',
        amount: 77,
        reference_code: 'REJ-77',
        rejection_reason: 'Not received',
      },
    )

    const csv = buildHouseholdCsvText(detail)
    // Verified & Voided appear
    expect(csv).toContain('REF-4B-901')
    expect(csv).toContain('VOID-55')
    expect(csv).toContain('Duplicate transfer')
    // Pending (demo-s2 MONZO-8821) & Rejected (REJ-77) are excluded from Payments section
    expect(csv).not.toContain('MONZO-8821')
    expect(csv).not.toContain('REJ-77')
  })

  it('sanitizes formula-injection payloads, escapes quotes, and preserves Unicode/৳ Taka', () => {
    const detail: HouseholdDetail = structuredClone(DEMO_ARCHIVED_HOUSEHOLD)
    detail.expenses.push({
      id: 'evil-1',
      household_id: detail.household.id,
      paid_by: detail.members[0].id,
      amount: 150,
      description: '=HYPERLINK("http://evil.example","Click")',
      category: '+Utilities',
      expense_date: '2026-08-21',
      notes: 'বাজার খরচ ৳150, "urgent"\n@mention',
      payment_method: '-Cash',
      receipt_path: null,
      grace_until: null,
      updated_at: null,
      updated_by: null,
      created_by: 'demo',
      created_at: '2026-08-21T10:00:00Z',
      splits: [{ member_id: detail.members[0].id, share: 150 }],
    })

    const csv = buildHouseholdCsvText(detail)
    // Formula prefixes neutralized with leading single quote and quotes doubled
    expect(csv).toContain('"\'=HYPERLINK(""http://evil.example"",""Click"")"')
    expect(csv).toContain('"\'+Utilities"')
    expect(csv).toContain('"\'-Cash"')
    // Bangla Unicode & Taka symbol preserved intact
    expect(csv).toContain('বাজার খরচ ৳150, ""urgent""')
    expect(csv).toContain('"Closed"')
  })
})
