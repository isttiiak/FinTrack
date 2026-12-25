import { useMemo } from 'react'
import ErrorBanner from '@/components/common/ErrorBanner'
import { isHouseholdSchemaMissing, useHouseholdHubSummaries } from '@/hooks/useHousehold'
import { useInvestments } from '@/hooks/useInvestments'
import { usePersons } from '@/hooks/useLedger'
import { computeNetWorth } from '@/lib/netWorth'
import { cn, formatCurrency, getActiveCurrency, toISODateString } from '@/lib/utils'
import type { BalanceSettings } from '@/types/balance.types'
import './NetWorthCard.css'

/** The total plus everything else the user owns, minus what they owe. */
export default function NetWorthCard({ balance, settings }: { balance: number; settings: BalanceSettings }) {
  const personsQ = usePersons()
  const investmentsQ = useInvestments()
  const householdsQ = useHouseholdHubSummaries()
  const { data: persons } = personsQ
  const { data: investments } = investmentsQ
  const { data: households } = householdsQ
  const householdsFailed = householdsQ.isError && !isHouseholdSchemaMissing(householdsQ.error)
  const isError = personsQ.isError || investmentsQ.isError || householdsFailed
  const isLoading = personsQ.isLoading || investmentsQ.isLoading || householdsQ.isLoading
  const currency = getActiveCurrency()
  const today = toISODateString(new Date())

  const worth = useMemo(
    () => computeNetWorth({ balance, persons, investments, households, currency, today }),
    [balance, persons, investments, households, currency, today],
  )

  function retry() {
    for (const q of [personsQ, investmentsQ, householdsQ]) if (q.isError) void q.refetch()
  }

  const lines = [
    { label: 'People owe you', amount: worth.owedToYou },
    { label: 'You owe people', amount: -worth.youOwe },
    { label: worth.household < 0 ? 'You owe in households' : 'Households owe you', amount: worth.household },
    { label: 'Investments', amount: worth.investments },
  ].filter((l) => l.amount !== 0)

  // With nothing to add or take off it would only repeat the total
  if (!isError && (isLoading || lines.length === 0)) return null

  // Money from outside the total surprises people who expect the switch to hide it
  const outside = [
    !settings.includeLedger && (worth.owedToYou > 0 || worth.youOwe > 0) && 'lent and debt',
    !settings.includeInvestments && worth.investments > 0 && 'investments',
  ].filter(Boolean).join(' and ')

  return (
    <section className="bal-card" aria-labelledby="baln-title">
      <h2 id="baln-title" className="bal-card-title">Net worth</h2>
      <p className="bal-card-desc">What you own minus what you owe. Only the total balance is money you have at hand.</p>
      {isError ? <ErrorBanner onRetry={retry} /> : (
        <>
          <dl className="baln-list">
            <div><dt>Total balance</dt><dd>{formatCurrency(balance)}</dd></div>
            {lines.map((l) => (
              <div key={l.label}>
                <dt>{l.label}</dt>
                <dd className={l.amount < 0 ? 'bal-negative' : 'bal-positive'}>{l.amount < 0 ? '−' : '+'}{formatCurrency(Math.abs(l.amount))}</dd>
              </div>
            ))}
            <div className="baln-total">
              <dt>Net worth</dt>
              <dd className={cn(worth.total < 0 && 'bal-negative')}>{formatCurrency(worth.total)}</dd>
            </div>
          </dl>
          {worth.atCost && <p className="baln-note">Investments without a current value count at what you paid.</p>}
          {outside && <p className="baln-note">Your total leaves out {outside}, so here they count as money from outside it.</p>}
        </>
      )}
    </section>
  )
}
