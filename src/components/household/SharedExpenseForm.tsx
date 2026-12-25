import { useMemo, useState } from 'react'
import ModalPortal from '@/components/common/ModalPortal'
import { motion } from 'framer-motion'
import { Lock, Plus, Sparkles, X } from 'lucide-react'
import ReceiptUploader from '@/components/common/ReceiptUploader'
import SmartAmountInput from '@/components/common/SmartAmountInput'
import { isAIReady } from '@/lib/groq'
import { useAISettingsVersion } from '@/lib/aiKeySync'
import { parseNaturalLanguageSharedExpense } from '@/lib/aiParseSharedExpense'
import { scaleIn } from '@/lib/animations'
import { round2, toISODateString, getActiveCurrency } from '@/lib/utils'
import {
  canLogExpenseForOthers,
  formatMoney,
  splitByPercentages,
  splitByWeights,
  splitEqual,
} from '@/lib/household'
import { deleteReceipt } from '@/lib/receipts'
import {
  buildPersonalTxnFromSharedExpense,
  getMyShare,
  isCurrencyCompatible,
  matchPersonalCategoryId,
} from '@/lib/householdBridge'
import {
  getLastHouseholdPaymentMethod,
  setLastHouseholdPaymentMethod,
} from '@/lib/householdPrefs'
import {
  useAddHouseholdCategory,
  useAddHouseholdPaymentMethod,
  useSaveSharedExpense,
} from '@/hooks/useHousehold'
import { useCategories } from '@/hooks/useCategories'
import { useLinkedPersonalTransaction, useUpsertLinkedExpense } from '@/hooks/useExpenses'
import { useAuthStore } from '@/stores/authStore'
import { useModalA11y } from '@/hooks/useModalA11y'
import { DemoBlockedError } from '@/hooks/useDemoGuard'
import type {
  Household,
  HouseholdCategory,
  HouseholdMember,
  HouseholdPaymentMethod,
  HouseholdRole,
  SharedExpense,
} from '@/types/household.types'

const FALLBACK_CATEGORIES = [
  'Rent',
  'Groceries',
  'Utilities',
  'Dining',
  'Transport',
  'Household',
  'Travel',
  'Other',
] as const

const BUILTIN_METHODS = ['Cash', 'bKash', 'MFS', 'Bank Transfer'] as const

interface SharedExpenseFormProps {
  household: Household
  members: HouseholdMember[]
  householdCategories?: HouseholdCategory[]
  paymentMethods?: HouseholdPaymentMethod[]
  meId: string | null
  myRole?: HouseholdRole
  editing?: SharedExpense | null
  onClose: () => void
}

function wasEqual(e: SharedExpense): boolean {
  const saved = e.splits.map((s) => s.share).sort((a, b) => b - a)
  const equal = splitEqual(e.amount, e.splits.length).sort((a, b) => b - a)
  return saved.length === equal.length && saved.every((v, i) => v === equal[i])
}

export default function SharedExpenseForm({
  household,
  members,
  householdCategories = [],
  paymentMethods = [],
  meId,
  myRole = 'member',
  editing,
  onClose,
}: SharedExpenseFormProps) {
  useModalA11y(onClose)
  const { mutateAsync: save, isPending } = useSaveSharedExpense()
  const { mutateAsync: addCategory, isPending: addingCat } = useAddHouseholdCategory()
  const { mutateAsync: addPaymentMethod, isPending: addingMethod } = useAddHouseholdPaymentMethod()
  const { mutateAsync: upsertLinked, isPending: isSyncingPersonal } = useUpsertLinkedExpense()
  const { data: expenseCategories = [] } = useCategories('Expense')
  const { data: linkedTxn } = useLinkedPersonalTransaction(editing ? { sharedExpenseId: editing.id } : null)
  const profileCurrency = useAuthStore((s) => s.profile?.currency)
  const activeCurrency = profileCurrency ?? getActiveCurrency()
  const fmt = (n: number) => formatMoney(n, household.currency)

  const canPickAnyPayer = canLogExpenseForOthers(myRole, household.who_can_log_for_others)

  const [description, setDescription] = useState(editing?.description ?? '')
  const [amount, setAmount] = useState<number | undefined>(editing?.amount)
  const [date, setDate] = useState(editing?.expense_date ?? toISODateString(new Date()))
  const [paidBy, setPaidBy] = useState(() => {
    if (editing?.paid_by) return editing.paid_by
    return meId ?? members[0]?.id ?? ''
  })
  const [category, setCategory] = useState(editing?.category ?? '')
  const [addingCustomCat, setAddingCustomCat] = useState(false)
  const [customCatDraft, setCustomCatDraft] = useState('')

  const availableCategories = useMemo(() => {
    const names = householdCategories.length > 0
      ? householdCategories.map((c) => c.name)
      : [...FALLBACK_CATEGORIES]
    const seen = new Set<string>()
    const out: string[] = []
    for (const raw of [...names, ...(editing?.category ? [editing.category] : [])]) {
      const clean = raw.trim()
      if (!clean) continue
      const lower = clean.toLowerCase()
      if (!seen.has(lower)) {
        seen.add(lower)
        out.push(clean)
      }
    }
    return out
  }, [householdCategories, editing?.category])

  const availableMethods = useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const raw of [
      ...BUILTIN_METHODS,
      ...paymentMethods.map((pm) => pm.name),
      ...(editing?.payment_method ? [editing.payment_method] : []),
    ]) {
      const clean = raw.trim()
      if (!clean) continue
      const lower = clean.toLowerCase()
      if (!seen.has(lower)) {
        seen.add(lower)
        out.push(clean)
      }
    }
    return out
  }, [paymentMethods, editing?.payment_method])

  const [paymentMethod, setPaymentMethod] = useState<string>(() => {
    if (editing) return editing.payment_method ?? ''
    const remembered = getLastHouseholdPaymentMethod(household.id)
    if (!remembered) return ''
    const matched = [...BUILTIN_METHODS, ...paymentMethods.map((p) => p.name)]
      .find((m) => m.trim().toLowerCase() === remembered.trim().toLowerCase())
    return matched ?? ''
  })
  const [addingCustomMethod, setAddingCustomMethod] = useState(false)
  const [customMethodDraft, setCustomMethodDraft] = useState('')

  const [notes, setNotes] = useState(editing?.notes ?? '')
  const [receiptPath, setReceiptPath] = useState<string | null>(editing?.receipt_path ?? null)
  const [mode, setMode] = useState<'equal' | 'shares' | 'percent' | 'custom'>(
    editing && !wasEqual(editing) ? 'custom' : 'equal',
  )
  const [included, setIncluded] = useState<Set<string>>(
    () => new Set(editing ? editing.splits.map((s) => s.member_id) : members.map((m) => m.id)),
  )
  const [sharesDraft, setSharesDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(members.map((m) => [m.id, String(m.default_split_weight ?? 1)])),
  )
  const [percentDraft, setPercentDraft] = useState<Record<string, string>>(() => {
    const totalW = members.reduce((sum, m) => sum + Math.max(0, Number(m.default_split_weight ?? 1)), 0)
    if (members.length === 0) return {}
    if (totalW <= 0) {
      const base = Math.floor(10000 / members.length)
      const rem = 10000 - base * members.length
      return Object.fromEntries(
        members.map((m, i) => [m.id, String((base + (i < rem ? 1 : 0)) / 100)]),
      )
    }
    const raw = members.map((m, i) => {
      const exact = (10000 * Math.max(0, Number(m.default_split_weight ?? 1))) / totalW
      const fl = Math.floor(exact)
      return { id: m.id, i, bp: fl, frac: exact - fl }
    })
    const left = 10000 - raw.reduce((s, r) => s + r.bp, 0)
    const sorted = [...raw].sort((a, b) => (Math.abs(b.frac - a.frac) > 1e-12 ? b.frac - a.frac : a.i - b.i))
    for (let k = 0; k < left; k++) sorted[k % sorted.length].bp += 1
    return Object.fromEntries(raw.map((r) => [r.id, String(r.bp / 100)]))
  })
  const [custom, setCustom] = useState<Record<string, string>>(
    () => Object.fromEntries((editing?.splits ?? []).map((s) => [s.member_id, String(s.share)])),
  )
  const [submitted, setSubmitted] = useState(false)
  const [logOverride, setLogOverride] = useState<boolean | null>(null)
  const [categoryOverride, setCategoryOverride] = useState<string | null | undefined>(undefined)

  useAISettingsVersion() // re-render when AI settings arrive from the account
  const showQuickFill = !editing && isAIReady()
  const [quickText, setQuickText] = useState('')
  const [quickLoading, setQuickLoading] = useState(false)
  const [quickError, setQuickError] = useState<string | null>(null)
  const [quickFilled, setQuickFilled] = useState(false)

  async function handleQuickFill() {
    const text = quickText.trim()
    if (!text || quickLoading) return
    setQuickLoading(true)
    setQuickError(null)
    setQuickFilled(false)
    try {
      const parsed = await parseNaturalLanguageSharedExpense(text, {
        members,
        meId,
        categories: availableCategories,
        paymentMethods: availableMethods,
        currency: household.currency,
        today: toISODateString(new Date()),
        canPickAnyPayer,
      })
      if (!parsed) {
        setQuickError("Couldn't parse that. Try including what it was for and an amount.")
        return
      }
      if (parsed.description !== undefined) setDescription(parsed.description)
      if (parsed.amount !== undefined) setAmount(parsed.amount)
      if (parsed.expense_date) setDate(parsed.expense_date)
      if (parsed.category !== undefined) setCategory(parsed.category)
      if (parsed.payment_method !== undefined) setPaymentMethod(parsed.payment_method)
      if (canPickAnyPayer && parsed.paid_by) setPaidBy(parsed.paid_by)
      if (parsed.split_member_ids && parsed.split_member_ids.length > 0) {
        setMode('equal')
        setIncluded(new Set(parsed.split_member_ids))
      }
      setQuickFilled(true)
    } catch (e: unknown) {
      setQuickError(e instanceof Error ? e.message : 'Quick fill failed. Try again.')
    } finally {
      setQuickLoading(false)
    }
  }

  const effectivePaidBy = canPickAnyPayer ? paidBy : (editing?.paid_by ?? meId ?? paidBy)
  const lockedPayerMember = members.find((m) => m.id === effectivePaidBy) ?? null

  const amountNaN = typeof amount === 'number' && Number.isNaN(amount)
  const amountNum = typeof amount === 'number' && !Number.isNaN(amount) ? round2(amount) : 0

  const splits = useMemo(() => {
    if (mode === 'equal') {
      const ids = members.filter((m) => included.has(m.id)).map((m) => m.id)
      const shares = splitEqual(amountNum, ids.length)
      return ids.map((member_id, i) => ({ member_id, share: shares[i] }))
    }
    if (mode === 'shares') {
      return splitByWeights(
        amountNum,
        members.map((m) => ({
          member_id: m.id,
          weight: Math.max(0, Number(sharesDraft[m.id]) || 0),
        })),
      )
    }
    if (mode === 'percent') {
      return splitByPercentages(
        amountNum,
        members.map((m) => ({
          member_id: m.id,
          percent: Math.max(0, Number(percentDraft[m.id]) || 0),
        })),
      )
    }
    return members
      .map((m) => ({ member_id: m.id, share: round2(Number(custom[m.id]) || 0) }))
      .filter((s) => s.share > 0)
  }, [mode, members, included, sharesDraft, percentDraft, custom, amountNum])

  const hasNegativeCustom =
    (mode === 'custom' &&
      members.some((m) => {
        const raw = custom[m.id]
        return raw !== undefined && raw !== '' && Number(raw) < 0
      })) ||
    (mode === 'shares' &&
      members.some((m) => {
        const raw = sharesDraft[m.id]
        return raw !== undefined && raw !== '' && Number(raw) < 0
      })) ||
    (mode === 'percent' &&
      members.some((m) => {
        const raw = percentDraft[m.id]
        return raw !== undefined && raw !== '' && Number(raw) < 0
      }))

  const totalSharesWeight = useMemo(
    () => round2(members.reduce((sum, m) => sum + Math.max(0, Number(sharesDraft[m.id]) || 0), 0)),
    [members, sharesDraft],
  )
  const totalPercent = useMemo(
    () => round2(members.reduce((sum, m) => sum + Math.max(0, Number(percentDraft[m.id]) || 0), 0)),
    [members, percentDraft],
  )
  const percentRemaining = round2(100 - totalPercent)

  const assigned = round2(splits.reduce((sum, s) => sum + s.share, 0))
  const remaining = round2(amountNum - assigned)
  const myShare = getMyShare(splits, meId)
  const currencyOk = isCurrencyCompatible(household.currency, activeCurrency)
  const logToPersonal = logOverride ?? Boolean(linkedTxn)
  const autoCategoryId = useMemo(
    () => matchPersonalCategoryId(category, expenseCategories),
    [category, expenseCategories],
  )
  const selectedCategoryId =
    categoryOverride !== undefined ? categoryOverride : (linkedTxn?.category_id ?? autoCategoryId)

  let error = ''
  if (!description.trim()) error = 'Add a description'
  else if (amountNaN) error = 'Invalid calculation'
  else if (amountNum <= 0) error = 'Enter an amount greater than 0'
  else if (amountNum > 9999999999.99) error = 'Amount is too large'
  else if (!date.trim()) error = 'Date is required'
  else if (hasNegativeCustom) error = 'Split values cannot be negative'
  else if (mode === 'shares' && totalSharesWeight <= 0) error = 'Enter at least one share weight greater than 0'
  else if (mode === 'percent' && Math.abs(percentRemaining) > 0.01) {
    error = percentRemaining > 0 ? `${percentRemaining}% still unassigned` : `Percentages are ${round2(-percentRemaining)}% over 100%`
  }
  else if (splits.length === 0) error = 'Pick at least one person to split with'
  else if (remaining !== 0) error = remaining > 0 ? `${fmt(remaining)} still unassigned` : `Shares are ${fmt(-remaining)} over the amount`

  function switchToCustom() {
    const hasCustomValues = Object.values(custom).some((v) => v.trim() !== '')
    if (!hasCustomValues && amountNum > 0) {
      const ids = members.filter((m) => included.has(m.id)).map((m) => m.id)
      if (ids.length > 0) {
        const shares = splitEqual(amountNum, ids.length)
        setCustom(Object.fromEntries(ids.map((id, i) => [id, String(shares[i])])))
      }
    }
    setMode('custom')
  }

  function toggle(id: string) {
    setIncluded((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function handleCreateCustomCategory() {
    const clean = customCatDraft.trim()
    if (!clean) return
    try {
      const created = await addCategory({ household_id: household.id, name: clean })
      setCategory(created.name)
      setCustomCatDraft('')
      setAddingCustomCat(false)
    } catch (err) {
      if (err instanceof DemoBlockedError) {
        setCustomCatDraft('')
        setAddingCustomCat(false)
      }
    }
  }

  async function handleCreateCustomMethod() {
    const clean = customMethodDraft.trim()
    if (!clean) return
    try {
      const created = await addPaymentMethod({ household_id: household.id, name: clean })
      setPaymentMethod(created.name)
      setCustomMethodDraft('')
      setAddingCustomMethod(false)
    } catch (err) {
      if (err instanceof DemoBlockedError) {
        setCustomMethodDraft('')
        setAddingCustomMethod(false)
      }
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    if (error) return
    try {
      const prevReceipt = editing?.receipt_path ?? null
      const clearingReceipt = Boolean(prevReceipt && !receiptPath)
      const savedId = await save({
        id: editing?.id,
        household_id: household.id,
        paid_by: effectivePaidBy,
        amount: amountNum,
        description: description.trim(),
        category: category || null,
        expense_date: date,
        notes: notes.trim() || null,
        payment_method: paymentMethod || null,
        receipt_path: receiptPath,
        clear_receipt: clearingReceipt,
        splits,
      })
      if (prevReceipt && prevReceipt !== receiptPath) {
        deleteReceipt(prevReceipt).catch(() => {})
      }
      if (paymentMethod) {
        setLastHouseholdPaymentMethod(household.id, paymentMethod)
      }
      if (logToPersonal && meId && myShare > 0 && currencyOk && savedId) {
        const payload = buildPersonalTxnFromSharedExpense({
          sharedExpenseId: savedId,
          householdName: household.name,
          description: description.trim(),
          category: category || null,
          date,
          myShare,
          categories: expenseCategories,
          overrideCategoryId: selectedCategoryId ?? null,
        })
        try {
          await upsertLinked(payload)
        } catch {
          // Toast handled by useUpsertLinkedExpense
        }
      }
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
        aria-label={editing ? 'Edit shared expense' : 'Add shared expense'}
      >
        <div className="hh-modal-head">
          <h2 className="hh-modal-title">{editing ? 'Edit shared expense' : 'Add shared expense'}</h2>
          <button type="button" className="hh-close" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form className="hh-form" onSubmit={onSubmit}>
          {showQuickFill && (
            <div className="hh-quickfill">
              <span className="hh-quickfill-title"><Sparkles size={13} /> Quick fill: describe it in your own words</span>
              <div className="hh-quickfill-row">
                <input
                  type="text"
                  className="hh-input"
                  style={{ flex: 1, minWidth: 0 }}
                  placeholder="1200 for groceries"
                  enterKeyHint="go"
                  aria-label="Quick fill shared expense from natural language"
                  value={quickText}
                  onChange={(e) => {
                    setQuickText(e.target.value)
                    if (quickError) setQuickError(null)
                    if (quickFilled) setQuickFilled(false)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleQuickFill()
                    }
                  }}
                  disabled={quickLoading}
                />
                <button
                  type="button"
                  className="hh-ghost-btn"
                  style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  onClick={handleQuickFill}
                  disabled={quickLoading || !quickText.trim()}
                >
                  {quickLoading ? '…' : 'Fill'}
                </button>
              </div>
              {quickError && <p className="hh-error" style={{ margin: 0, fontSize: 11 }}>{quickError}</p>}
              {quickFilled && !quickError && (
                <p className="hh-note" style={{ margin: 0, fontSize: 11, color: 'var(--accent-primary)' }}>
                  Filled. Review splits &amp; save below
                </p>
              )}
            </div>
          )}

          <div className="hh-field">
            <label className="hh-label" htmlFor="hx-desc">What was it for?</label>
            <input
              id="hx-desc"
              className="hh-input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Weekly groceries"
              autoFocus
              maxLength={200}
            />
          </div>

          <div className="hh-two">
            <div className="hh-field">
              <label className="hh-label" htmlFor="hx-amount">Amount ({household.currency})</label>
              <SmartAmountInput
                id="hx-amount"
                className="hh-input"
                value={amount}
                onChange={setAmount}
                error={submitted && (amountNaN || amountNum <= 0 || amountNum > 9999999999.99)}
                placeholder="0.00"
              />
            </div>
            <div className="hh-field">
              <label className="hh-label" htmlFor="hx-date">Date</label>
              <input
                id="hx-date"
                className="hh-input"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          </div>

          <div className="hh-two">
            <div className="hh-field">
              <label className="hh-label" htmlFor="hx-paid">Paid by</label>
              {canPickAnyPayer ? (
                <select
                  id="hx-paid"
                  className="hh-input"
                  value={effectivePaidBy}
                  onChange={(e) => setPaidBy(e.target.value)}
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id === meId ? `${m.name} (you)` : m.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="hh-locked-pill" title="Only household admins can log expenses paid by someone else">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {lockedPayerMember && (
                      <span className="hh-member-dot" style={{ background: lockedPayerMember.color_hex }} />
                    )}
                    <span>
                      {lockedPayerMember
                        ? (lockedPayerMember.id === meId ? `${lockedPayerMember.name} (you)` : lockedPayerMember.name)
                        : 'You'}
                    </span>
                  </span>
                  <Lock size={13} style={{ color: 'var(--text-muted)' }} />
                </div>
              )}
            </div>

            <div className="hh-field">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <label className="hh-label" htmlFor="hx-cat">Category</label>
                <button
                  type="button"
                  onClick={() => setAddingCustomCat((v) => !v)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--accent-primary)',
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  {addingCustomCat ? 'Cancel' : '+ Add custom'}
                </button>
              </div>
              <select
                id="hx-cat"
                className="hh-input"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">None</option>
                {availableCategories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          {addingCustomCat && (
            <div className="hh-inline">
              <input
                className="hh-input"
                value={customCatDraft}
                onChange={(e) => setCustomCatDraft(e.target.value)}
                placeholder={`New category for ${household.name} only`}
                maxLength={50}
                aria-label="New household category"
              />
              <button
                type="button"
                className="hh-ghost-btn"
                disabled={addingCat || !customCatDraft.trim()}
                onClick={handleCreateCustomCategory}
              >
                {addingCat ? 'Saving…' : 'Save'}
              </button>
            </div>
          )}

          {/* Optional Payment Method */}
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
                onClick={() => setAddingCustomMethod((v) => !v)}
              >
                <Plus size={12} /> Custom
              </button>
            </div>
            {addingCustomMethod && (
              <div className="hh-inline" style={{ marginTop: 4 }}>
                <input
                  className="hh-input"
                  value={customMethodDraft}
                  onChange={(e) => setCustomMethodDraft(e.target.value)}
                  placeholder="e.g. Nagad, Shared Card"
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

          <div className="hh-field">
            <span className="hh-label">Split</span>
            <div className="hh-seg hh-seg-4">
              <button
                type="button"
                className={mode === 'equal' ? 'hh-seg-active' : ''}
                onClick={() => setMode('equal')}
              >
                Equally
              </button>
              <button
                type="button"
                className={mode === 'shares' ? 'hh-seg-active' : ''}
                onClick={() => setMode('shares')}
              >
                By Shares
              </button>
              <button
                type="button"
                className={mode === 'percent' ? 'hh-seg-active' : ''}
                onClick={() => setMode('percent')}
              >
                Percentages (%)
              </button>
              <button
                type="button"
                className={mode === 'custom' ? 'hh-seg-active' : ''}
                onClick={switchToCustom}
              >
                Custom
              </button>
            </div>
            <div>
              {members.map((m) => {
                const share = splits.find((s) => s.member_id === m.id)?.share
                return (
                  <div key={m.id} className="hh-split-row">
                    {mode === 'equal' ? (
                      <>
                        <label>
                          <input type="checkbox" checked={included.has(m.id)} onChange={() => toggle(m.id)} />
                          <span className="hh-member-dot" style={{ background: m.color_hex }} />
                          <span>{m.name}{m.id === meId && ' (you)'}</span>
                        </label>
                        <span className="hh-split-amt">{share !== undefined ? fmt(share) : '-'}</span>
                      </>
                    ) : mode === 'shares' ? (
                      <>
                        <label>
                          <span className="hh-member-dot" style={{ background: m.color_hex }} />
                          <span>{m.name}{m.id === meId && ' (you)'}</span>
                        </label>
                        <span className="hh-split-amt hh-split-preview">
                          {share !== undefined ? fmt(share) : '-'}
                        </span>
                        <input
                          className="hh-input hh-split-share"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.25"
                          value={sharesDraft[m.id] ?? ''}
                          onChange={(e) => setSharesDraft((d) => ({ ...d, [m.id]: e.target.value }))}
                          placeholder="1"
                          aria-label={`${m.name}'s share weight`}
                        />
                      </>
                    ) : mode === 'percent' ? (
                      <>
                        <label>
                          <span className="hh-member-dot" style={{ background: m.color_hex }} />
                          <span>{m.name}{m.id === meId && ' (you)'}</span>
                        </label>
                        <span className="hh-split-amt hh-split-preview">
                          {share !== undefined ? fmt(share) : '-'}
                        </span>
                        <div className="hh-pct-input-wrap">
                          <input
                            className="hh-input hh-split-share"
                            type="number"
                            inputMode="decimal"
                            min="0"
                            max="100"
                            step="any"
                            value={percentDraft[m.id] ?? ''}
                            onChange={(e) => setPercentDraft((d) => ({ ...d, [m.id]: e.target.value }))}
                            placeholder="0"
                            aria-label={`${m.name}'s percentage`}
                          />
                          <span className="hh-pct-suffix">%</span>
                        </div>
                      </>
                    ) : (
                      <>
                        <label>
                          <span className="hh-member-dot" style={{ background: m.color_hex }} />
                          <span>{m.name}{m.id === meId && ' (you)'}</span>
                        </label>
                        <input
                          className="hh-input hh-split-share"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="any"
                          value={custom[m.id] ?? ''}
                          onChange={(e) => setCustom((c) => ({ ...c, [m.id]: e.target.value }))}
                          placeholder="0"
                          aria-label={`${m.name}'s share`}
                        />
                      </>
                    )}
                  </div>
                )
              })}
            </div>
            {mode === 'shares' && (
              <span className={`hh-remaining ${totalSharesWeight > 0 ? 'hh-pos' : 'hh-neg'}`}>
                {totalSharesWeight > 0
                  ? `Total shares: ${totalSharesWeight}x (pre-filled from member weights)`
                  : 'Set at least one share weight above 0'}
              </span>
            )}
            {mode === 'percent' && (
              <span className={`hh-remaining ${Math.abs(percentRemaining) <= 0.01 ? 'hh-pos' : 'hh-neg'}`}>
                {Math.abs(percentRemaining) <= 0.01
                  ? 'Total: 100% ✓'
                  : percentRemaining > 0
                    ? `${percentRemaining}% left to assign`
                    : `${round2(-percentRemaining)}% over 100%`}
              </span>
            )}
            {mode === 'custom' && amountNum > 0 && (
              <span className={`hh-remaining ${remaining === 0 ? 'hh-pos' : 'hh-neg'}`}>
                {remaining === 0
                  ? 'Shares add up ✓'
                  : remaining > 0
                    ? `${fmt(remaining)} left to assign`
                    : `${fmt(-remaining)} over`}
              </span>
            )}
          </div>

          <div className="hh-field">
            <label className="hh-label" htmlFor="hx-notes">
              Notes <span style={{ color: 'var(--text-muted)' }}>(optional)</span>
            </label>
            <input id="hx-notes" className="hh-input" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          <ReceiptUploader
            entity="expenses"
            householdId={household.id}
            value={receiptPath}
            onChange={setReceiptPath}
            label="Bill / receipt"
          />

          {meId && myShare > 0 && (
            currencyOk ? (
              <div className="hh-bridge">
                <label className="hh-bridge-check">
                  <input
                    type="checkbox"
                    checked={logToPersonal}
                    onChange={(e) => setLogOverride(e.target.checked)}
                  />
                  <span>Also log my share ({fmt(myShare)}) to Personal Expenses</span>
                </label>
                {linkedTxn && (
                  <span className="hh-bridge-hint">
                    {logToPersonal
                      ? 'Updates your existing linked personal transaction.'
                      : 'Already linked. Unchecking leaves your existing personal transaction as-is.'}
                  </span>
                )}
                {logToPersonal && (
                  <div className="hh-field">
                    <label className="hh-label" htmlFor="hx-personal-cat">Personal category</label>
                    <select
                      id="hx-personal-cat"
                      className="hh-input"
                      value={selectedCategoryId ?? ''}
                      onChange={(e) => setCategoryOverride(e.target.value || null)}
                    >
                      <option value="">Uncategorised</option>
                      {expenseCategories.map((c) => (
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
          <div className="hh-actions">
            <button type="button" className="hh-ghost-btn" onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={isPending || isSyncingPersonal}>
              {isPending || isSyncingPersonal ? 'Saving…' : editing ? 'Save changes' : 'Add expense'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
    </ModalPortal>
  )
}
