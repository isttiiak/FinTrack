import { useMemo, useState } from 'react'
import ModalPortal from '@/components/common/ModalPortal'
import { motion } from 'framer-motion'
import { Check, Copy, Lock, Plus, X } from 'lucide-react'
import ReceiptUploader from '@/components/common/ReceiptUploader'
import SmartAmountInput from '@/components/common/SmartAmountInput'
import { scaleIn } from '@/lib/animations'
import { round2, toISODateString } from '@/lib/utils'
import {
  computeExtra,
  computePairwiseOwed,
  formatMoney,
  type SuggestedTransfer,
} from '@/lib/household'
import { isCoveredByWaiting, waitingPayments } from '@/lib/householdPending'
import {
  getLastHouseholdPaymentMethod,
  setLastHouseholdPaymentMethod,
} from '@/lib/householdPrefs'
import {
  useAddHouseholdPaymentMethod,
  useChangeSettlement,
  useSubmitSettlement,
} from '@/hooks/useHousehold'
import { useModalA11y } from '@/hooks/useModalA11y'
import { useUIStore } from '@/stores/uiStore'
import { DemoBlockedError } from '@/hooks/useDemoGuard'
import type {
  Household,
  HouseholdMember,
  HouseholdPaymentMethod,
  HouseholdSettlement,
} from '@/types/household.types'

const BUILTIN_METHODS = ['Cash', 'bKash', 'MFS', 'Bank Transfer'] as const

export interface SettleFormInitial {
  from?: string
  to?: string
  amount?: number
  requestId?: string | null
  /** A waiting payment to correct. Sending the form replaces it. */
  changing?: HouseholdSettlement
}

interface SettleFormProps {
  household: Household
  members: HouseholdMember[]
  balances: Map<string, number>
  suggestions: SuggestedTransfer[]
  settlements: HouseholdSettlement[]
  paymentMethods: HouseholdPaymentMethod[]
  meId: string | null
  isAdmin: boolean
  initial?: SettleFormInitial
  onClose: () => void
}

export default function SettleForm({
  household,
  members,
  balances,
  suggestions,
  settlements,
  paymentMethods,
  meId,
  isAdmin,
  initial,
  onClose,
}: SettleFormProps) {
  useModalA11y(onClose)
  const addToast = useUIStore((s) => s.addToast)
  const { mutateAsync: submitSettlement, isPending: submitting } = useSubmitSettlement()
  const { mutateAsync: changeSettlement, isPending: savingChange } = useChangeSettlement()
  const isPending = submitting || savingChange
  const changing = initial?.changing
  const { mutateAsync: addPaymentMethod, isPending: addingMethod } = useAddHouseholdPaymentMethod()

  // Security Invariant 5: Who paid is strictly locked to You, except Owner/Admin
  // may proxy strictly for offline (user_id === null) members.
  const allowedPayers = useMemo(() => {
    if (changing) return members.filter((m) => m.id === changing.from_member)
    return members.filter((m) => m.id === meId || (isAdmin && m.user_id === null))
  }, [members, meId, isAdmin, changing])

  const initialFrom = useMemo(() => {
    if (initial?.from && allowedPayers.some((m) => m.id === initial.from)) {
      return initial.from
    }
    return meId ?? allowedPayers[0]?.id ?? ''
  }, [initial?.from, allowedPayers, meId])

  const [from, setFrom] = useState(initialFrom)
  const recipientOptions = useMemo(() => members.filter((m) => m.id !== from), [members, from])

  const [to, setTo] = useState(() => {
    if (initial?.to && initial.to !== initialFrom && members.some((m) => m.id === initial.to)) {
      return initial.to
    }
    // Prefer someone `initialFrom` actually owes
    const suggested = suggestions.find((t) => t.from === initialFrom)
    if (suggested && members.some((m) => m.id === suggested.to)) return suggested.to
    return members.find((m) => m.id !== initialFrom)?.id ?? ''
  })

  const effectiveTo = to && to !== from && recipientOptions.some((m) => m.id === to)
    ? to
    : (recipientOptions[0]?.id ?? '')

  const owedToRecipient = useMemo(
    () => computePairwiseOwed(from, effectiveTo, balances, suggestions),
    [from, effectiveTo, balances, suggestions],
  )

  // The payment being changed makes way for the new one
  const otherPayments = changing ? settlements.filter((s) => s.id !== changing.id) : settlements
  const waiting = waitingPayments(otherPayments, from, effectiveTo).total
  const covered = isCoveredByWaiting(waiting, from, effectiveTo, balances)
  const stillOwed = Math.max(round2(owedToRecipient - waiting), 0)

  const [amount, setAmount] = useState<number | undefined>(() => {
    if (initial?.amount && initial.amount > 0) return initial.amount
    return stillOwed > 0 ? stillOwed : undefined
  })
  const [date, setDate] = useState(() => changing?.settled_on ?? toISODateString(new Date()))

  const availableMethods = useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const name of [...BUILTIN_METHODS, ...paymentMethods.map((pm) => pm.name), changing?.payment_method ?? '']) {
      const clean = name.trim()
      if (!clean) continue
      const lower = clean.toLowerCase()
      if (!seen.has(lower)) {
        seen.add(lower)
        out.push(clean)
      }
    }
    return out
  }, [paymentMethods, changing])

  const [paymentMethod, setPaymentMethod] = useState<string>(() => {
    if (changing) return availableMethods.find((m) => m.toLowerCase() === changing.payment_method?.trim().toLowerCase()) ?? ''
    const remembered = getLastHouseholdPaymentMethod(household.id)
    if (!remembered) return ''
    const matched = [...BUILTIN_METHODS, ...paymentMethods.map((p) => p.name)]
      .find((m) => m.trim().toLowerCase() === remembered.trim().toLowerCase())
    return matched ?? ''
  })
  const [addingCustom, setAddingCustom] = useState(false)
  const [customMethodDraft, setCustomMethodDraft] = useState('')
  const [referenceCode, setReferenceCode] = useState(changing?.reference_code ?? '')
  const [note, setNote] = useState(changing?.note ?? '')
  const [receiptPath, setReceiptPath] = useState<string | null>(changing?.receipt_path ?? null)
  const [copiedPayout, setCopiedPayout] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  // A payment that was more than the debt with nothing to keep: the payer said no
  const [keepExtra, setKeepExtra] = useState(
    () => !changing || changing.extra_kept > 0 ||
      computeExtra(changing.amount, changing.from_member, changing.to_member, balances, suggestions) === 0,
  )

  const fromMember = members.find((m) => m.id === from) ?? null
  const toMember = members.find((m) => m.id === effectiveTo) ?? null
  const isOfflineProxy = Boolean(fromMember && fromMember.id !== meId && fromMember.user_id === null)
  const fmt = (n: number) => formatMoney(n, household.currency)

  const amountNaN = typeof amount === 'number' && Number.isNaN(amount)
  const amountNum = typeof amount === 'number' && !Number.isNaN(amount) ? round2(amount) : 0

  const extra = owedToRecipient > 0 ? computeExtra(amountNum, from, effectiveTo, balances, suggestions) : 0
  const payerLabel = from === meId ? 'you' : (fromMember?.name ?? 'the payer')
  const receiverLabel = effectiveTo === meId ? 'you' : (toMember?.name ?? 'the receiver')

  let error = ''
  if (!from || !effectiveTo) error = 'Add another active member before recording a payment'
  else if (from === effectiveTo) error = 'Pick two different people'
  else if (covered) error = `Your earlier payment is still waiting for ${receiverLabel} to confirm it`
  else if (amountNaN) error = 'Invalid calculation'
  else if (amountNum <= 0) error = 'Enter an amount greater than 0'
  else if (amountNum > 9999999999.99) error = 'Amount is too large'
  else if (!date.trim()) error = 'Date is required'
  else if (
    changing && effectiveTo === changing.to_member && amountNum === changing.amount && date === changing.settled_on &&
    paymentMethod.toLowerCase() === (changing.payment_method ?? '').trim().toLowerCase() &&
    referenceCode.trim() === (changing.reference_code ?? '') && note.trim() === (changing.note ?? '') &&
    receiptPath === changing.receipt_path && (keepExtra ? extra : 0) === changing.extra_kept
  ) error = 'Nothing has changed yet'

  function handleChangeFrom(nextFrom: string) {
    setFrom(nextFrom)
    if (nextFrom === effectiveTo) {
      const alt = members.find((m) => m.id !== nextFrom)?.id ?? ''
      setTo(alt)
    }
  }

  async function handleCopyPayout() {
    if (!toMember?.payout_info) return
    try {
      await navigator.clipboard.writeText(toMember.payout_info)
      setCopiedPayout(true)
      setTimeout(() => setCopiedPayout(false), 1500)
    } catch {
      addToast({ type: 'info', message: 'Copy payout details manually' })
    }
  }

  async function handleCreateCustomMethod() {
    const clean = customMethodDraft.trim()
    if (!clean) return
    try {
      const created = await addPaymentMethod({ household_id: household.id, name: clean })
      setPaymentMethod(created.name)
      setCustomMethodDraft('')
      setAddingCustom(false)
    } catch (err) {
      if (err instanceof DemoBlockedError) {
        setCustomMethodDraft('')
        setAddingCustom(false)
      }
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    if (error) return
    try {
      const details = {
        household_id: household.id,
        to_member: effectiveTo,
        amount: amountNum,
        settled_on: date,
        payment_method: paymentMethod || null,
        reference_code: referenceCode.trim() || null,
        note: note.trim() || null,
        receipt_path: receiptPath,
        extra_kept: keepExtra ? extra : 0,
      }
      if (changing) {
        await changeSettlement({ ...details, id: changing.id })
      } else {
        await submitSettlement({
          ...details,
          from_member: from,
          // Only for the people it was made between: both can be changed in this form
          request_id: from === initial?.from && effectiveTo === initial?.to ? (initial?.requestId ?? null) : null,
        })
      }
      if (paymentMethod) {
        setLastHouseholdPaymentMethod(household.id, paymentMethod)
      }
      onClose()
    } catch (err) {
      if (err instanceof DemoBlockedError) onClose()
    }
  }

  const labelOf = (m: HouseholdMember) =>
    m.id === meId ? `${m.name} (you)` : m.user_id === null ? `${m.name} (offline)` : m.name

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
        aria-label={changing ? 'Change payment' : 'Record a payment'}
      >
        <div className="hh-modal-head">
          <h2 className="hh-modal-title">{changing ? 'Change payment' : 'Record a payment'}</h2>
          <button type="button" className="hh-close" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form className="hh-form" onSubmit={onSubmit}>
          <div className="hh-two">
            <div className="hh-field">
              <label className="hh-label" htmlFor="hs-from">Who paid</label>
              {allowedPayers.length <= 1 ? (
                <div className="hh-locked-pill" aria-label="Who paid">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {fromMember && <span className="hh-member-dot" style={{ background: fromMember.color_hex }} />}
                    <span>{fromMember ? labelOf(fromMember) : 'You'}</span>
                  </span>
                  <Lock size={13} style={{ color: 'var(--text-muted)' }} />
                </div>
              ) : (
                <select
                  id="hs-from"
                  className="hh-input"
                  value={from}
                  onChange={(e) => handleChangeFrom(e.target.value)}
                >
                  {allowedPayers.map((m) => (
                    <option key={m.id} value={m.id}>{labelOf(m)}</option>
                  ))}
                </select>
              )}
              {isOfflineProxy && (
                <span className="hh-badge hh-badge-proxy" style={{ alignSelf: 'flex-start', marginTop: 2 }}>
                  Proxy for offline member
                </span>
              )}
            </div>

            <div className="hh-field">
              <label className="hh-label" htmlFor="hs-to">Paid to</label>
              <select
                id="hs-to"
                className="hh-input"
                value={effectiveTo}
                onChange={(e) => setTo(e.target.value)}
              >
                {recipientOptions.map((m) => (
                  <option key={m.id} value={m.id}>{labelOf(m)}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Dynamic Paid-to context card */}
          {toMember && (
            <div className="hh-context-card">
              <div className="hh-context-row">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <span className="hh-member-dot" style={{ background: toMember.color_hex }} />
                  {owedToRecipient > 0 ? (
                    <span>
                      {from === meId ? 'You owe' : `${fromMember?.name ?? 'Payer'} owes`}{' '}
                      <strong>{toMember.id === meId ? 'You' : toMember.name}</strong>{' '}
                      <strong className="hh-neg">{fmt(owedToRecipient)}</strong>
                    </span>
                  ) : (
                    <span style={{ color: 'var(--text-secondary)' }}>
                      No balance currently owed to <strong>{toMember.id === meId ? 'You' : toMember.name}</strong>
                    </span>
                  )}
                </span>

                {stillOwed > 0 && !covered && round2(amountNum) !== stillOwed && (
                  <button
                    type="button"
                    className="hh-ghost-btn"
                    style={{ padding: '4px 9px', fontSize: 12 }}
                    onClick={() => setAmount(stillOwed)}
                  >
                    {waiting > 0 ? 'Fill the rest' : 'Fill full owed'} ({fmt(stillOwed)})
                  </button>
                )}
              </div>

              {waiting > 0 && (
                <div className="hh-warn-note">
                  {fmt(waiting)} is already waiting for {receiverLabel} to confirm.
                  {covered && ' To correct it, use Change payment in the Payments tab.'}
                </div>
              )}

              {toMember.payout_info && (
                <div className="hh-payout-box">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)' }}>
                      {toMember.name}’s payout details
                    </div>
                    <div className="hh-payout-text">{toMember.payout_info}</div>
                  </div>
                  <button
                    type="button"
                    className="hh-ghost-btn"
                    style={{ padding: '5px 9px', fontSize: 12, flexShrink: 0 }}
                    onClick={handleCopyPayout}
                  >
                    {copiedPayout ? <Check size={13} /> : <Copy size={13} />}
                    {copiedPayout ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}

              {amountNum > 0 && owedToRecipient === 0 && (
                <div className="hh-warn-note">
                  Nothing is currently owed to {toMember.id === meId ? 'you' : toMember.name}. Submitting this will move their balance once verified.
                </div>
              )}
              {amountNum > 0 && owedToRecipient > 0 && amountNum > owedToRecipient && (
                extra > 0 ? (
                  <div className="hh-extra">
                    <label className="hh-bridge-check">
                      <input type="checkbox" checked={keepExtra} onChange={(e) => setKeepExtra(e.target.checked)} />
                      <span>Let {receiverLabel} keep the extra {fmt(extra)}</span>
                    </label>
                    <span className="hh-note">
                      {keepExtra
                        ? 'Once it is accepted, nobody owes it back.'
                        : `${effectiveTo === meId ? 'You' : receiverLabel} will owe ${fmt(extra)} back to ${payerLabel}.`}
                    </span>
                  </div>
                ) : (
                  <div className="hh-note">
                    This is more than the suggested {fmt(owedToRecipient)}, but it all counts towards what {payerLabel === 'you' ? 'you still owe' : `${payerLabel} still owes`} in this household.
                  </div>
                )
              )}
            </div>
          )}

          <div className="hh-two">
            <div className="hh-field">
              <label className="hh-label" htmlFor="hs-amount">Amount ({household.currency})</label>
              <SmartAmountInput
                id="hs-amount"
                className="hh-input"
                value={amount}
                onChange={setAmount}
                error={submitted && (amountNaN || amountNum <= 0 || amountNum > 9999999999.99)}
                placeholder="0.00"
                autoFocus
              />
            </div>
            <div className="hh-field">
              <label className="hh-label" htmlFor="hs-date">Date</label>
              <input
                id="hs-date"
                className="hh-input"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          </div>

          {/* Payment Method Chips */}
          <div className="hh-field">
            <span className="hh-label">Payment method <span style={{ color: 'var(--text-muted)' }}>(optional)</span></span>
            <div className="hh-method-chips" role="group" aria-label="Payment method">
              {availableMethods.map((m) => {
                const active = paymentMethod === m
                return (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={active} className={`hh-method-chip ${active ? 'hh-method-chip-active' : ''}`}
                    onClick={() => setPaymentMethod(active ? '' : m)}
                  >
                    {m}
                  </button>
                )
              })}
              <button
                type="button"
                className="hh-method-chip hh-method-chip-add"
                onClick={() => setAddingCustom((v) => !v)}
              >
                <Plus size={12} /> Custom
              </button>
            </div>
            {addingCustom && (
              <div className="hh-inline" style={{ marginTop: 4 }}>
                <input
                  className="hh-input"
                  value={customMethodDraft}
                  onChange={(e) => setCustomMethodDraft(e.target.value)}
                  placeholder="e.g. Nagad, Rocket, Wise"
                  maxLength={50}
                  aria-label="Custom payment method"
                />
                <button
                  type="button"
                  className="hh-ghost-btn"
                  disabled={addingMethod || !customMethodDraft.trim()}
                  onClick={handleCreateCustomMethod}
                >
                  {addingMethod ? 'Adding…' : 'Add'}
                </button>
              </div>
            )}
          </div>

          <div className="hh-two">
            <div className="hh-field">
              <label className="hh-label" htmlFor="hs-ref">
                TrxID / Reference <span style={{ color: 'var(--text-muted)' }}>(optional)</span>
              </label>
              <input
                id="hs-ref"
                className="hh-input"
                value={referenceCode}
                onChange={(e) => setReferenceCode(e.target.value)}
                placeholder="e.g. BK981273"
                maxLength={80}
              />
            </div>
            <div className="hh-field">
              <label className="hh-label" htmlFor="hs-note">
                Note <span style={{ color: 'var(--text-muted)' }}>(optional)</span>
              </label>
              <input
                id="hs-note"
                className="hh-input"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. September rent share"
                maxLength={160}
              />
            </div>
          </div>

          <ReceiptUploader
            entity="settlements"
            householdId={household.id}
            value={receiptPath}
            onChange={setReceiptPath}
            label="Payment proof (bKash / bank screenshot)"
          />

          <div className="hh-bridge-note">
            {changing && `This replaces the payment of ${fmt(changing.amount)}. `}
            Submitted as <strong>pending verification</strong>. Balances update once{' '}
            {toMember?.user_id === null ? 'an admin' : (toMember?.name ?? 'the recipient')} verifies receipt, after which you can sync it to Personal Expenses.
          </div>

          {submitted && error && <p className="hh-error">{error}</p>}

          <div className="hh-actions">
            <button type="button" className="hh-ghost-btn" onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={isPending || covered}>
              {isPending ? 'Submitting…' : changing ? 'Send change' : 'Submit payment'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
    </ModalPortal>
  )
}
