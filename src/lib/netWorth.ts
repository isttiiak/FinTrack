import { isCurrencyCompatible } from '@/lib/householdBridge'
import { investmentPosition } from '@/lib/investmentAnalytics'
import { aggregateForType } from '@/lib/ledgerAggregate'
import { round2 } from '@/lib/utils'
import type { HouseholdHubSummary } from '@/types/household.types'
import type { Investment } from '@/types/investment.types'
import type { PersonWithLedgers } from '@/types/ledger.types'

export interface NetWorthSources {
  balance: number
  persons?: PersonWithLedgers[]
  households?: HouseholdHubSummary[]
  investments?: Investment[]
  currency: string
  today: string
}

export interface NetWorth {
  total: number
  balance: number
  owedToYou: number
  youOwe: number
  /** Signed: below zero = the user owes their households */
  household: number
  investments: number
  /** Some investments have no current value entered, so they count at what was paid */
  atCost: boolean
}

/**
 * What the user owns minus what they owe. Lending and investments count even
 * when their balance switch is off: off means that money comes from savings
 * outside the total, so it was never in it and can't count twice.
 *
 * Loans and investments dated in the future are left out, as in the balance:
 * that money hasn't moved yet.
 */
export function computeNetWorth({ balance, persons = [], households = [], investments = [], currency, today }: NetWorthSources): NetWorth {
  let owedToYou = 0
  let youOwe = 0
  for (const p of persons) {
    const ledgers = p.ledgers.filter((l) => l.start_date <= today)
    const payments = p.payments.filter((pay) => pay.payment_date <= today)
    const remaining = (type: 'Lent' | 'Debt') => aggregateForType(
      ledgers.filter((l) => l.ledger_type === type), payments.filter((pay) => pay.ledger_type === type),
    ).remaining
    owedToYou += remaining('Lent')
    youOwe += remaining('Debt')
  }

  let household = 0
  for (const s of households) {
    if (s.household.status === 'active' && isCurrencyCompatible(s.household.currency, currency)) household += s.myBalance
  }

  let invested = 0
  let atCost = false
  for (const inv of investments) {
    if (inv.start_date && inv.start_date > today) continue
    const all = inv.payments ?? []
    const payments = all.filter((p) => p.payment_date <= today)
    // Without this it would fall back to the committed amount
    if (all.length > 0 && payments.length === 0 && inv.market_value == null) continue
    const position = investmentPosition({
      ...inv, payments, returns: (inv.returns ?? []).filter((r) => r.return_date <= today),
    })
    invested += position.currentValue
    if (position.valueIsEstimate && position.currentValue > 0) atCost = true
  }

  return {
    total: round2(balance + owedToYou - youOwe + household + invested),
    balance,
    owedToYou: round2(owedToYou),
    youOwe: round2(youOwe),
    household: round2(household),
    investments: round2(invested),
    atCost,
  }
}
