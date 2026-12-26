import { formatMoney, type SuggestedTransfer, type UnkeptExtra } from '@/lib/household'
import { currentRequests, isRequestAnswered, waitingPayments } from '@/lib/householdPending'
import { relativeTime, round2 } from '@/lib/utils'
import { useKeepSettlementExtra } from '@/hooks/useHousehold'
import { useConfirmStore } from '@/stores/confirmStore'
import { RequestActions, WaitingPaymentActions } from './MoneyActions'
import type { SettleFormInitial } from './SettleForm'
import type { Household, HouseholdMember, HouseholdSettlement, PaymentRequest } from '@/types/household.types'

interface BalanceSummaryProps {
  household: Household
  members: HouseholdMember[]
  balances: Map<string, number>
  meId: string | null
  isAdmin?: boolean
  suggestions: SuggestedTransfer[]
  settlements: HouseholdSettlement[]
  paymentRequests: PaymentRequest[]
  expenseCount: number
  isDisabled?: boolean
  onPayNow: (initial: SettleFormInitial) => void
  onRequestPayment?: (initial: { fromMember: string; amount: number }) => void
}

const sumExtras = (extras: UnkeptExtra[]) => round2(extras.reduce((sum, x) => sum + x.amount, 0))

export default function BalanceSummary({
  household,
  members,
  balances,
  meId,
  isAdmin = false,
  suggestions,
  settlements,
  paymentRequests,
  expenseCount,
  isDisabled = false,
  onPayNow,
  onRequestPayment,
}: BalanceSummaryProps) {
  const confirm = useConfirmStore((s) => s.confirm)
  const { mutateAsync: keepExtra, isPending: keeping } = useKeepSettlementExtra()
  const fmt = (n: number) => formatMoney(n, household.currency)
  const nameOf = (id: string) => (id === meId ? 'You' : members.find((m) => m.id === id)?.name ?? 'Someone')

  async function handleKeepExtra(t: SuggestedTransfer, extras: UnkeptExtra[]) {
    const receiver = nameOf(t.from)
    const total = fmt(sumExtras(extras))
    const ok = await confirm({
      title: `Let ${receiver} keep the extra?`,
      description: `${receiver} will no longer owe it back, and it can't be asked for again.`,
      itemName: total,
      confirmLabel: 'Let them keep it',
    })
    if (!ok) return
    try {
      await keepExtra({ household_id: household.id, extras })
    } catch {
      // Toast handled by hook
    }
  }

  const mine = meId ? balances.get(meId) ?? 0 : 0
  const visibleOthers = members.filter((m) => {
    if (m.id === meId) return false
    if (m.status === 'active') return true
    return Math.round((balances.get(m.id) ?? 0) * 100) !== 0
  })
  const openRequests = currentRequests(paymentRequests)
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
            const toMember = members.find((m) => m.id === t.to)
            const extras = t.extras ?? []
            const canKeepExtra = extras.length > 0 && (isOwedToMe || (isAdmin && toMember?.user_id === null))
            const waiting = waitingPayments(settlements, t.from, t.to)
            const covered = waiting.total >= t.amount
            // With several, each has its own buttons in the Payments tab
            const waitingPayment = waiting.count === 1
              ? settlements.find((s) => s.status === 'pending' && s.from_member === t.from && s.to_member === t.to)
              : undefined
            const request = openRequests.find(
              (r) => r.from_member === t.from && r.to_member === t.to && !isRequestAnswered(r, settlements),
            )
            const pay = () => onPayNow({ from: t.from, to: t.to, amount: round2(t.amount - waiting.total), requestId: request?.id })
            const canProxyFrom = !isMyDebt && isAdmin && fromMember?.user_id === null && fromMember.status === 'active'

            return (
              <div key={`${t.from}-${t.to}`} className="hh-suggest-row">
                <span>
                  {nameOf(t.from)} → {nameOf(t.to)} · <strong>{fmt(t.amount)}</strong>
                  {extras.length > 0 && (
                    <span className="hh-note hh-suggest-note">
                      {fmt(sumExtras(extras))} was paid extra by {isOwedToMe ? 'you' : nameOf(t.to)}.
                      {isMyDebt && ` Pay it back, or ask ${nameOf(t.to)} to let you keep it.`}
                    </span>
                  )}
                  {waiting.count > 0 && (
                    <span className="hh-note hh-suggest-note">
                      {nameOf(t.from)} sent {fmt(waiting.total)}.{' '}
                      {isOwedToMe ? 'Confirm it once you have the money.' : `Waiting for ${nameOf(t.to)} to confirm.`}
                    </span>
                  )}
                  {request && !covered && (
                    <span className="hh-note hh-suggest-note">
                      {nameOf(t.to)} requested {fmt(request.amount)} {relativeTime(request.created_at)}.
                      {request.reminded_at && ` Reminded ${relativeTime(request.reminded_at)}.`}
                    </span>
                  )}
                </span>

                {!isDisabled && (
                  <div className="hh-inline hh-inline-wrap">
                    {covered && !(isMyDebt && waitingPayment) && <span className="hh-badge hh-badge-pending">Waiting to be confirmed</span>}
                    {isMyDebt && !covered && (
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ padding: '6px 12px', fontSize: 12 }}
                        onClick={pay}
                      >
                        {waiting.count > 0 ? 'Pay the rest' : 'Pay Now'}
                      </button>
                    )}
                    {waitingPayment && (
                      <WaitingPaymentActions
                        payment={waitingPayment}
                        household={household}
                        members={members}
                        meId={meId}
                        isAdmin={isAdmin}
                        onChange={onPayNow}
                      />
                    )}
                    {canKeepExtra && waiting.count === 0 && (
                      <button
                        type="button"
                        className="hh-ghost-btn"
                        style={{ padding: '6px 11px', fontSize: 12 }}
                        disabled={keeping}
                        onClick={() => handleKeepExtra(t, extras)}
                      >
                        Let {nameOf(t.from)} keep it
                      </button>
                    )}
                    {isOwedToMe && !covered && onRequestPayment && request && (
                      <RequestActions
                        request={request}
                        settlements={settlements}
                        household={household}
                        members={members}
                        meId={meId}
                        isAdmin={isAdmin}
                        onChange={onRequestPayment}
                      />
                    )}
                    {isOwedToMe && !covered && onRequestPayment && !request && fromMember?.user_id !== null && (
                      <button
                        type="button"
                        className="hh-ghost-btn"
                        style={{ padding: '6px 11px', fontSize: 12 }}
                        onClick={() => onRequestPayment({ fromMember: t.from, amount: round2(t.amount - waiting.total) })}
                      >
                        Request Payment
                      </button>
                    )}
                    {canProxyFrom && !covered && (
                      <button
                        type="button"
                        className="hh-ghost-btn"
                        style={{ padding: '6px 11px', fontSize: 12 }}
                        title={`Record proxy payment for offline member ${fromMember?.name ?? ''}`}
                        onClick={pay}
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
