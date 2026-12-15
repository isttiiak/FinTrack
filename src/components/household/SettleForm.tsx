import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { X } from 'lucide-react'
import SmartAmountInput from '@/components/common/SmartAmountInput'
import { scaleIn } from '@/lib/animations'
import { round2, toISODateString, getActiveCurrency } from '@/lib/utils'
import { formatMoney } from '@/lib/household'
import {
  buildPersonalTxnFromSettlement,
  getSettlementDirection,
  isCurrencyCompatible,
  matchPersonalCategoryId,
} from '@/lib/householdBridge'
import { useAddSettlement } from '@/hooks/useHousehold'
import { useCategories } from '@/hooks/useCategories'
import { useLinkedPersonalTransaction, useUpsertLinkedExpense } from '@/hooks/useExpenses'
import { useIsExpensesOnly } from '@/hooks/useTrackingMode'
import { useAuthStore } from '@/stores/authStore'
import { useModalA11y } from '@/hooks/useModalA11y'
import { DemoBlockedError } from '@/hooks/useDemoGuard'
import type { Household, HouseholdMember, HouseholdSettlement } from '@/types/household.types'

interface SettleFormProps {
  household: Household
  members: HouseholdMember[]
  meId: string | null
  // Prefill from a suggested payment
  initial?: { from: string; to: string; amount: number }
  editing?: HouseholdSettlement | null
  onClose: () => void
}

// Records that one member paid another to square up. It only ever moves
// balances — it isn't an expense, so it never shows in the expense list.
export default function SettleForm({ household, members, meId, initial, editing, onClose }: SettleFormProps) {
  useModalA11y(onClose)
  const { mutateAsync: add, isPending } = useAddSettlement()
  const { mutateAsync: upsertLinked, isPending: isSyncingPersonal } = useUpsertLinkedExpense()
  const isExpensesOnly = useIsExpensesOnly()
  const profileCurrency = useAuthStore((s) => s.profile?.currency)
  const activeCurrency = profileCurrency ?? getActiveCurrency()
  const { data: linkedTxn } = useLinkedPersonalTransaction(editing ? { settlementId: editing.id } : null)
  const defaultFrom = editing?.from_member ?? initial?.from ?? meId ?? members[0]?.id ?? ''
  const [from, setFrom] = useState(defaultFrom)
  const [to, setTo] = useState(
    editing?.to_member ?? initial?.to ?? members.find((m) => m.id !== defaultFrom)?.id ?? '',
  )
  const [amount, setAmount] = useState<number | undefined>(editing?.amount ?? initial?.amount)
  const [date, setDate] = useState(editing?.settled_on ?? toISODateString(new Date()))
  const [note, setNote] = useState(editing?.note ?? '')
  const [submitted, setSubmitted] = useState(false)
  const [logOverride, setLogOverride] = useState<boolean | null>(null)
  const [categoryOverrideByType, setCategoryOverrideByType] = useState<
    Partial<Record<'Expense' | 'Income', string | null>>
  >({})

  const direction = getSettlementDirection(from, to, meId)
  const showBridge = direction !== null && !(direction === 'received' && isExpensesOnly)
  const txnType: 'Expense' | 'Income' = direction === 'received' ? 'Income' : 'Expense'
  const { data: categories = [] } = useCategories(txnType)
  const currencyOk = isCurrencyCompatible(household.currency, activeCurrency)
  const logToPersonal = logOverride ?? Boolean(linkedTxn)
  const defaultCatId = useMemo(
    () => (txnType === 'Expense' ? matchPersonalCategoryId(null, categories) : null),
    [txnType, categories],
  )
  const selectedCategoryId =
    categoryOverrideByType[txnType] !== undefined
      ? categoryOverrideByType[txnType]!
      : (linkedTxn && linkedTxn.type === txnType ? linkedTxn.category_id : defaultCatId)

  const amountNaN = typeof amount === 'number' && Number.isNaN(amount)
  const amountNum = typeof amount === 'number' && !Number.isNaN(amount) ? round2(amount) : 0
  let error = ''
  if (!from || !to) error = 'Add another member before recording a payment'
  else if (from === to) error = 'Pick two different people'
  else if (amountNaN) error = 'Invalid calculation'
  else if (amountNum <= 0) error = 'Enter an amount greater than 0'
  else if (amountNum > 9999999999.99) error = 'Amount is too large'
  else if (!date.trim()) error = 'Date is required'

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    if (error) return
    try {
      const savedId = await add({
        id: editing?.id,
        household_id: household.id,
        from_member: from,
        to_member: to,
        amount: amountNum,
        settled_on: date,
        note: note.trim() || null,
      })
      if (logToPersonal && showBridge && currencyOk && savedId && direction) {
        const counterpartyId = direction === 'paid' ? to : from
        const counterpartyName = members.find((m) => m.id === counterpartyId)?.name ?? 'Household member'
        const payload = buildPersonalTxnFromSettlement({
          settlementId: savedId,
          householdName: household.name,
          counterpartyName,
          direction,
          amount: amountNum,
          date,
          categoryId: selectedCategoryId ?? null,
          note: note.trim() || null,
        })
        try {
          await upsertLinked(payload)
        } catch {
          /* toast handled by useUpsertLinkedExpense */
        }
      }
      onClose()
    } catch (err) {
      if (err instanceof DemoBlockedError) onClose()
    }
  }

  const label = (m: HouseholdMember) => (m.id === meId ? `${m.name} (you)` : m.name)

  return (
    <div className="hh-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div className="hh-modal" variants={scaleIn} initial="initial" animate="animate" exit="exit" role="dialog" aria-modal="true" aria-label={editing ? 'Edit recorded payment' : 'Record a payment'}>
        <div className="hh-modal-head">
          <h2 className="hh-modal-title">{editing ? 'Edit recorded payment' : 'Record a payment'}</h2>
          <button className="hh-close" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <form className="hh-form" onSubmit={onSubmit}>
          <div className="hh-two">
            <div className="hh-field">
              <label className="hh-label" htmlFor="hs-from">Who paid</label>
              <select id="hs-from" className="hh-input" value={from} onChange={(e) => setFrom(e.target.value)}>
                {members.map((m) => <option key={m.id} value={m.id}>{label(m)}</option>)}
              </select>
            </div>
            <div className="hh-field">
              <label className="hh-label" htmlFor="hs-to">Paid to</label>
              <select id="hs-to" className="hh-input" value={to} onChange={(e) => setTo(e.target.value)}>
                {members.map((m) => <option key={m.id} value={m.id}>{label(m)}</option>)}
              </select>
            </div>
          </div>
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
              <input id="hs-date" className="hh-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>
          <div className="hh-field">
            <label className="hh-label" htmlFor="hs-note">Note <span style={{ color: 'var(--text-muted)' }}>(optional)</span></label>
            <input id="hs-note" className="hh-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Bank transfer" />
          </div>
          {showBridge && (
            currencyOk ? (
              <div className="hh-bridge">
                <label className="hh-bridge-check">
                  <input
                    type="checkbox"
                    checked={logToPersonal}
                    onChange={(e) => setLogOverride(e.target.checked)}
                  />
                  <span>
                    Also record in Personal Expenses ({txnType}
                    {amountNum > 0 ? `: ${formatMoney(amountNum, household.currency)}` : ''})
                  </span>
                </label>
                {linkedTxn && (
                  <span className="hh-bridge-hint">
                    {logToPersonal
                      ? 'Updates your existing linked personal transaction.'
                      : 'Already linked — unchecking leaves your existing personal transaction as-is.'}
                  </span>
                )}
                {logToPersonal && (
                  <div className="hh-field">
                    <label className="hh-label" htmlFor="hs-personal-cat">Personal category</label>
                    <select
                      id="hs-personal-cat"
                      className="hh-input"
                      value={selectedCategoryId ?? ''}
                      onChange={(e) =>
                        setCategoryOverrideByType((prev) => ({
                          ...prev,
                          [txnType]: e.target.value || null,
                        }))
                      }
                    >
                      <option value="">Uncategorised</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            ) : (
              <div className="hh-bridge-note">
                Personal expense sync is unavailable because this household uses {household.currency}, while your personal currency is {activeCurrency}.
              </div>
            )
          )}
          {submitted && error && <p className="hh-error">{error}</p>}
          {amountNum > 0 && from !== to && (
            <p className="hh-note">
              {members.find((m) => m.id === from)?.name} paid {members.find((m) => m.id === to)?.name} {formatMoney(amountNum, household.currency)}.
            </p>
          )}
          <div className="hh-actions">
            <button type="button" className="hh-ghost-btn" onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={isPending || isSyncingPersonal}>
              {isPending || isSyncingPersonal ? 'Saving…' : editing ? 'Save changes' : 'Record payment'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  )
}
