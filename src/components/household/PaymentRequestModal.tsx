import { useMemo, useState } from 'react'
import ModalPortal from '@/components/common/ModalPortal'
import { motion } from 'framer-motion'
import { Send, X } from 'lucide-react'
import SmartAmountInput from '@/components/common/SmartAmountInput'
import { scaleIn } from '@/lib/animations'
import { relativeTime, round2 } from '@/lib/utils'
import {
  computeExtra,
  computePairwiseOwed,
  formatMoney,
  type SuggestedTransfer,
} from '@/lib/household'
import { currentRequests, isCoveredByWaiting, waitingPayments } from '@/lib/householdPending'
import { useCreatePaymentRequest } from '@/hooks/useHousehold'
import { useModalA11y } from '@/hooks/useModalA11y'
import { DemoBlockedError } from '@/hooks/useDemoGuard'
import type { Household, HouseholdMember, HouseholdSettlement, PaymentRequest } from '@/types/household.types'

interface PaymentRequestModalProps {
  household: Household
  members: HouseholdMember[]
  balances: Map<string, number>
  suggestions: SuggestedTransfer[]
  settlements: HouseholdSettlement[]
  paymentRequests: PaymentRequest[]
  meId: string
  initial?: { fromMember?: string; amount?: number }
  onClose: () => void
}

export default function PaymentRequestModal({
  household,
  members,
  balances,
  suggestions,
  settlements,
  paymentRequests,
  meId,
  initial,
  onClose,
}: PaymentRequestModalProps) {
  useModalA11y(onClose)
  const { mutateAsync: createRequest, isPending } = useCreatePaymentRequest()

  const candidates = useMemo(() => members.filter((m) => m.id !== meId), [members, meId])
  const [fromMember, setFromMember] = useState(() => {
    if (initial?.fromMember && candidates.some((m) => m.id === initial.fromMember)) {
      return initial.fromMember
    }
    const debtor = suggestions.find((t) => t.to === meId)
    if (debtor && candidates.some((m) => m.id === debtor.from)) return debtor.from
    return candidates[0]?.id ?? ''
  })

  const owedToMe = useMemo(
    () => computePairwiseOwed(fromMember, meId, balances, suggestions),
    [fromMember, meId, balances, suggestions],
  )

  const [amount, setAmount] = useState<number | undefined>(() => {
    if (initial?.amount && initial.amount > 0) return initial.amount
    return owedToMe > 0 ? owedToMe : undefined
  })
  const [note, setNote] = useState(
    () => currentRequests(paymentRequests).find((r) => r.from_member === fromMember && r.to_member === meId)?.note ?? '',
  )
  const [submitted, setSubmitted] = useState(false)

  const waiting = waitingPayments(settlements, fromMember, meId).total
  const covered = isCoveredByWaiting(waiting, fromMember, meId, balances)
  const existing = currentRequests(paymentRequests).find((r) => r.from_member === fromMember && r.to_member === meId)

  const target = candidates.find((m) => m.id === fromMember) ?? null
  const fmt = (n: number) => formatMoney(n, household.currency)
  const amountNaN = typeof amount === 'number' && Number.isNaN(amount)
  const amountNum = typeof amount === 'number' && !Number.isNaN(amount) ? round2(amount) : 0

  const extra = owedToMe > 0 && meId ? computeExtra(amountNum, fromMember, meId, balances, suggestions) : 0

  let error = ''
  if (!fromMember) error = 'Pick a household member to request payment from'
  else if (covered) error = `${target?.name ?? 'They'} already sent a payment. Confirm or reject it first`
  else if (amountNaN) error = 'Invalid calculation'
  else if (amountNum <= 0) error = 'Enter an amount greater than 0'
  else if (amountNum > 9999999999.99) error = 'Amount is too large'
  else if (existing && existing.amount === amountNum && (existing.note ?? '') === note.trim()) {
    error = 'You already sent this request. Change the amount or the note, or use Remind to ask again'
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    if (error) return
    try {
      await createRequest({
        household_id: household.id,
        from_member: fromMember,
        amount: amountNum,
        note: note.trim() || null,
      })
      onClose()
    } catch (err) {
      if (err instanceof DemoBlockedError) onClose()
    }
  }

  return (
    <ModalPortal>
    <div className="hh-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div
        className="hh-modal"
        variants={scaleIn}
        initial="initial"
        animate="animate"
        exit="exit"
        role="dialog"
        aria-modal="true"
        aria-label="Request payment"
      >
        <div className="hh-modal-head">
          <h2 className="hh-modal-title">
            <Send size={15} style={{ marginRight: 7 }} /> Request payment
          </h2>
          <button type="button" className="hh-close" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form className="hh-form" onSubmit={handleSubmit}>
          <div className="hh-field">
            <label className="hh-label" htmlFor="pr-from">Request from</label>
            <select
              id="pr-from"
              className="hh-input"
              value={fromMember}
              onChange={(e) => {
                const nextId = e.target.value
                setFromMember(nextId)
                const nextOwed = computePairwiseOwed(nextId, meId, balances, suggestions)
                if (nextOwed > 0) setAmount(nextOwed)
              }}
            >
              {candidates.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}{m.user_id === null ? ' (offline)' : ''}
                </option>
              ))}
            </select>
          </div>

          {target && (
            <div className="hh-context-card">
              <div className="hh-context-row">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <span className="hh-member-dot" style={{ background: target.color_hex }} />
                  {owedToMe > 0 ? (
                    <span>
                      <strong>{target.name}</strong> owes you <strong className="hh-pos">{fmt(owedToMe)}</strong>
                    </span>
                  ) : (
                    <span style={{ color: 'var(--text-secondary)' }}>
                      <strong>{target.name}</strong> does not currently owe you a balance
                    </span>
                  )}
                </span>
                {owedToMe > 0 && round2(amountNum) !== round2(owedToMe) && (
                  <button
                    type="button"
                    className="hh-ghost-btn"
                    style={{ padding: '4px 9px', fontSize: 12 }}
                    onClick={() => setAmount(owedToMe)}
                  >
                    Fill {fmt(owedToMe)}
                  </button>
                )}
              </div>
            </div>
          )}

          {waiting > 0 && target && (
            <div className="hh-warn-note">
              {target.name} sent {fmt(waiting)}, waiting for you to confirm.
            </div>
          )}
          {existing && !covered && (
            <div className="hh-note">
              You requested {fmt(existing.amount)} {relativeTime(existing.created_at)}. A new request replaces it.
              To ask again for the same amount, use Remind.
            </div>
          )}

          <div className="hh-field">
            <label className="hh-label" htmlFor="pr-amount">Amount ({household.currency})</label>
            <SmartAmountInput
              id="pr-amount"
              className="hh-input"
              value={amount}
              onChange={setAmount}
              error={submitted && (amountNaN || amountNum <= 0 || amountNum > 9999999999.99)}
              placeholder="0.00"
              autoFocus
            />
          </div>

          {extra > 0 && target && (
            <div className="hh-note">
              {fmt(extra)} more than {target.name} owes. When paying, {target.name} can agree to let you keep it. If either of you says no, you will owe it back.
            </div>
          )}

          <div className="hh-field">
            <label className="hh-label" htmlFor="pr-note">
              Note <span style={{ color: 'var(--text-muted)' }}>(optional)</span>
            </label>
            <input
              id="pr-note"
              className="hh-input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. September rent & broadband"
              maxLength={160}
            />
          </div>

          <p className="hh-note">
            Sends an in-app payment request notification to {target?.name ?? 'them'}. Balances only change once they submit payment and you verify receipt.
          </p>

          {submitted && error && <p className="hh-error">{error}</p>}

          <div className="hh-actions">
            <button type="button" className="hh-ghost-btn" onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={isPending || covered}>
              {isPending ? 'Sending…' : existing ? 'Replace request' : 'Send request'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
    </ModalPortal>
  )
}
