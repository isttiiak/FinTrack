import { describe, expect, it } from 'vitest'
import { computeNetWorth } from './netWorth'
import type { HouseholdHubSummary } from '@/types/household.types'
import type { Investment } from '@/types/investment.types'
import type { PersonWithLedgers } from '@/types/ledger.types'

const TODAY = '2026-12-25'
const person = (ledgers: [string, number, string?][], payments: [string, number, string?][] = []) => ({
  ledgers: ledgers.map(([ledger_type, total_amount, start_date = '2026-12-01']) => ({ ledger_type, total_amount, start_date })),
  payments: payments.map(([ledger_type, amount, payment_date = '2026-12-02']) => ({ ledger_type, amount, payment_date })),
}) as unknown as PersonWithLedgers
const house = (myBalance: number, currency = 'BDT', status = 'active') => ({ household: { currency, status }, myBalance }) as unknown as HouseholdHubSummary
const inv = (over: Partial<Investment>) => ({ committed_amount: null, start_date: null, market_value: null, payments: [], returns: [], ...over }) as unknown as Investment
const run = (over: Partial<Parameters<typeof computeNetWorth>[0]>) => computeNetWorth({ balance: 1000, currency: 'BDT', today: TODAY, ...over })

describe('computeNetWorth', () => {
  it('adds what is owed to the user and what they own, and takes off what they owe', () => {
    expect(run({
      balance: 80000,
      persons: [person([['Lent', 8000]], [['Lent', 3000]]), person([['Debt', 10000]])],
      households: [house(1000)],
      investments: [inv({ committed_amount: 30000, market_value: 40000 })],
    })).toEqual({ total: 116000, balance: 80000, owedToYou: 5000, youOwe: 10000, household: 1000, investments: 40000, atCost: false })
  })

  it('never nets one person against another, or lending against debt', () => {
    expect(run({ persons: [person([['Lent', 500], ['Debt', 200]], [['Lent', 900]])] })).toMatchObject({ owedToYou: 0, youOwe: 200, total: 800 })
  })

  it('leaves out households in another currency and closed ones', () => {
    expect(run({ households: [house(-300), house(900, 'USD'), house(900, 'BDT', 'disabled')] })).toMatchObject({ household: -300, total: 700 })
  })

  it('values an investment at what was paid when no current value is entered', () => {
    const payments = [{ amount: 400, payment_date: '2026-12-01' }] as Investment['payments']
    expect(run({ investments: [inv({ committed_amount: 1000, payments })] })).toMatchObject({ investments: 400, atCost: true })
    expect(run({ investments: [inv({ committed_amount: 1000, market_value: 0 })] })).toMatchObject({ investments: 0, atCost: false })
  })

  it('ignores loans, payments and investments dated in the future', () => {
    const later = [{ amount: 400, payment_date: '2027-01-01' }] as Investment['payments']
    expect(run({
      persons: [person([['Lent', 500], ['Lent', 900, '2027-01-01']], [['Lent', 500, '2027-01-01']])],
      investments: [inv({ committed_amount: 1000, start_date: '2027-01-01' }), inv({ committed_amount: 1000, payments: later })],
    })).toMatchObject({ owedToYou: 500, investments: 0, total: 1500 })
  })
})
