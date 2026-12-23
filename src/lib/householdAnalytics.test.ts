import { describe, expect, it } from 'vitest'
import { DEMO_ARCHIVED_HOUSEHOLD, DEMO_HOUSEHOLD } from '@/lib/demoHousehold'
import { buildHouseholdAnalytics, resolveHouseholdPeriod } from '@/lib/householdAnalytics'
import type { HouseholdDetail } from '@/types/household.types'

describe('resolveHouseholdPeriod', () => {
  const fixedNow = new Date(2026, 8, 18) // 18 Sep 2026 (local)

  it('resolves this_month, last_month, last_3_months, all_time, and custom ranges', () => {
    expect(resolveHouseholdPeriod('this_month', undefined, fixedNow)).toEqual({
      from: '2026-09-01',
      to: '2026-09-30',
      label: 'September 2026',
    })

    expect(resolveHouseholdPeriod('last_month', undefined, fixedNow)).toEqual({
      from: '2026-08-01',
      to: '2026-08-31',
      label: 'August 2026',
    })

    const last3 = resolveHouseholdPeriod('last_3_months', undefined, fixedNow)
    expect(last3.from).toBe('2026-07-01')
    expect(last3.to).toBe('2026-09-30')

    expect(resolveHouseholdPeriod('all_time', undefined, fixedNow)).toEqual({
      from: null,
      to: null,
      label: 'All Time',
    })

    const custom = resolveHouseholdPeriod('custom', { from: '2026-09-10', to: '2026-09-20' }, fixedNow)
    expect(custom.from).toBe('2026-09-10')
    expect(custom.to).toBe('2026-09-20')
    expect(custom.label).toContain('2026')
    expect(custom.label).toContain('–')
  })
})

describe('buildHouseholdAnalytics', () => {
  it('computes KPIs, verified-only settlements, breakdowns, member paid vs share, and budget utilization', () => {
    const report = buildHouseholdAnalytics(DEMO_HOUSEHOLD, { from: null, to: null, label: 'All Time' })

    // Expenses: 900 + 64.5 + 45 + 30 = 1039.5
    expect(report.kpis.totalSpend).toBe(1039.5)
    expect(report.kpis.expenseCount).toBe(4)
    expect(report.kpis.activeMonths).toBe(1)
    expect(report.kpis.avgMonthlySpend).toBe(1039.5)

    // Only verified settlement (£100) counts; pending (£42.50) must be excluded
    expect(report.kpis.verifiedSettledVolume).toBe(100)
    expect(report.kpis.verifiedSettlementCount).toBe(1)

    // Budget: 1039.5 / 1400 = 74.25% -> 74.3%
    expect(report.kpis.monthlyBudget).toBe(1400)
    expect(report.kpis.budgetUtilizationPct).toBe(74.3)

    // Rent is the largest category (900 / 1039.5 = 86.6%)
    expect(report.categories[0].name).toBe('Rent')
    expect(report.categories[0].amount).toBe(900)
    expect(report.categories[0].pct).toBe(86.6)

    // Payment methods sorted descending
    expect(report.paymentMethods[0].name).toBe('Bank Transfer')
    expect(report.paymentMethods[0].amount).toBe(945)

    // Member paid vs fair share
    const you = report.members.find((m) => m.name === 'You')!
    expect(you.paid).toBe(930)
    expect(you.fairShare).toBe(351.5)
    expect(you.netInPeriod).toBe(578.5)
    // All-time verified balance subtracts the £100 verified payment from Tom
    expect(you.verifiedBalanceAllTime).toBe(478.5)

    // Debt instruction sum matches outstandingDebt
    const transferTotal = report.settlementInstructions.reduce((s, t) => s + t.amount, 0)
    expect(Math.round(transferTotal * 100)).toBe(Math.round(report.kpis.outstandingDebt * 100))

    // Output is strictly JSON-serializable for future AI consumption
    expect(() => JSON.stringify(report)).not.toThrow()
    expect(JSON.parse(JSON.stringify(report)).kpis.totalSpend).toBe(1039.5)
  })

  it('filters expenses and settlements by date range and handles multi-month averages', () => {
    const detail: HouseholdDetail = structuredClone(DEMO_HOUSEHOLD)
    detail.expenses.push({
      id: 'extra-aug',
      household_id: detail.household.id,
      paid_by: 'demo-m2',
      amount: 160.5,
      description: 'August electricity',
      category: 'Utilities',
      expense_date: '2026-08-15',
      notes: null,
      payment_method: 'bKash',
      receipt_path: null,
      grace_until: null,
      updated_at: null,
      updated_by: null,
      created_by: 'demo-u2',
      created_at: '2026-08-15T10:00:00Z',
      splits: [
        { member_id: 'demo-m1', share: 80.25 },
        { member_id: 'demo-m2', share: 80.25 },
      ],
    })

    const allTime = buildHouseholdAnalytics(detail)
    expect(allTime.kpis.totalSpend).toBe(1200)
    expect(allTime.kpis.activeMonths).toBe(2)
    expect(allTime.kpis.avgMonthlySpend).toBe(600)
    expect(allTime.monthlyTrend.map((p) => p.month)).toEqual(['2026-08', '2026-09'])

    const sepOnly = buildHouseholdAnalytics(detail, { from: '2026-09-01', to: '2026-09-30', label: 'September 2026' })
    expect(sepOnly.kpis.totalSpend).toBe(1039.5)
    expect(sepOnly.kpis.expenseCount).toBe(4)
  })

  it('works identically on disabled / closed households', () => {
    const report = buildHouseholdAnalytics(DEMO_ARCHIVED_HOUSEHOLD)
    expect(report.household.status).toBe('disabled')
    expect(report.kpis.totalSpend).toBe(12000)
    expect(report.kpis.verifiedSettledVolume).toBe(6000)
    expect(report.kpis.outstandingDebt).toBe(0)
    expect(report.settlementInstructions).toEqual([])
  })
})
