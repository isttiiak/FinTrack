import { formatMoney, type SuggestedTransfer } from '@/lib/household'
import type { Household, HouseholdMember } from '@/types/household.types'

interface BalanceSummaryProps {
  household: Household
  members: HouseholdMember[]
  balances: Map<string, number>
  meId: string | null
  isAdmin?: boolean
  suggestions: SuggestedTransfer[]
  expenseCount: number
  isDisabled?: boolean
  onPayNow: (initial: { from: string; to: string; amount: number }) => void
  onRequestPayment?: (initial: { fromMember: string; amount: number }) => void
}

export default function BalanceSummary({
  household,
  members,
  balances,
  meId,
  isAdmin = false,
  suggestions,
  expenseCount,
  isDisabled = false,
  onPayNow,
  onRequestPayment,
}: BalanceSummaryProps) {
  const fmt = (n: number) => formatMoney(n, household.currency)
  const nameOf = (id: string) => (id === meId ? 'You' : members.find((m) => m.id === id)?.name ?? 'Someone')

  const mine = meId ? balances.get(meId) ?? 0 : 0
  const visibleOthers = members.filter((m) => {
    if (m.id === meId) return false
    if (m.status === 'active') return true
    return Math.round((balances.get(m.id) ?? 0) * 100) !== 0
  })
  const allSquare = [...balances.values()].every((b) => Math.round(b * 100) === 0)

  return (
    <div className="hh-hero">
      {meId ? (
        <>
          <div className="hh-hero-label">Your balance (verified)</div>
          <div className={`hh-hero-amount ${mine > 0 ? 'hh-pos' : mine < 0 ? 'hh-neg' : 'hh-zero'}`}>
            {mine > 0 ? `You are owed ${fmt(mine)}` : mine < 0 ? `You owe ${fmt(-mine)}` : 'You’re all settled up'}
          </div>
        </>
      ) : (
        <>
          <div className="hh-hero-label">Household balance</div>
          <div className="hh-hero-amount hh-zero">{allSquare ? 'Everyone is settled up' : 'Balances'}</div>
        </>
      )}
      <div className="hh-hero-sub">
        {expenseCount} shared expense{expenseCount === 1 ? '' : 's'} · {household.currency}
        {household.monthly_budget ? ` · Budget ${fmt(household.monthly_budget)}/mo` : ''}
      </div>

      {visibleOthers.length > 0 && (
        <div className="hh-people">
          {visibleOthers.map((m) => {
            const b = balances.get(m.id) ?? 0
            return (
              <span key={m.id} className="hh-person">
                <span className="hh-member-dot" style={{ background: m.color_hex }} />
                <strong>{m.name}</strong>
                {m.status !== 'active' && <span className="hh-badge">Former</span>}
                <span className={b > 0 ? 'hh-pos' : b < 0 ? 'hh-neg' : ''}>
                  {b > 0 ? `is owed ${fmt(b)}` : b < 0 ? `owes ${fmt(-b)}` : 'settled'}
                </span>
              </span>
            )
          })}
        </div>
      )}

      {suggestions.length > 0 && (
        <div className="hh-suggest">
          <div className="hh-suggest-title">To settle up</div>
          {suggestions.map((t) => {
            const fromMember = members.find((m) => m.id === t.from)
            const isMyDebt = meId !== null && t.from === meId
            const isOwedToMe = meId !== null && t.to === meId
            const canProxyFrom = !isMyDebt && isAdmin && fromMember?.user_id === null && fromMember.status === 'active'

            return (
              <div key={`${t.from}-${t.to}`} className="hh-suggest-row">
                <span>
                  {nameOf(t.from)} → {nameOf(t.to)} · <strong>{fmt(t.amount)}</strong>
                </span>

                {!isDisabled && (
                  <div className="hh-inline hh-inline-wrap">
                    {isMyDebt && (
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ padding: '6px 12px', fontSize: 12 }}
                        onClick={() => onPayNow(t)}
                      >
                        Pay Now
                      </button>
                    )}
                    {isOwedToMe && onRequestPayment && fromMember?.user_id !== null && (
                      <button
                        type="button"
                        className="hh-ghost-btn"
                        style={{ padding: '6px 11px', fontSize: 12 }}
                        onClick={() => onRequestPayment({ fromMember: t.from, amount: t.amount })}
                      >
                        Request Payment
                      </button>
                    )}
                    {canProxyFrom && (
                      <button
                        type="button"
                        className="hh-ghost-btn"
                        style={{ padding: '6px 11px', fontSize: 12 }}
                        title={`Record proxy payment for offline member ${fromMember?.name ?? ''}`}
                        onClick={() => onPayNow(t)}
                      >
                        Pay Now (Proxy)
                      </button>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
