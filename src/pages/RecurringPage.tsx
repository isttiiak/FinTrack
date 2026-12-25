import { useEffect, useMemo, useRef, useState } from 'react'
import ModalPortal from '@/components/common/ModalPortal'
import { useNavigate } from '@tanstack/react-router'
import { useForm, Controller } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { motion, AnimatePresence } from 'framer-motion'
import { ArrowLeft, Plus, Pause, Play, Pencil, X, Repeat, Sparkles } from 'lucide-react'
import {
  useRecurringRules, useCreateRecurringRule, useUpdateRecurringRule, useDeleteRecurringRule,
} from '@/hooks/useRecurring'
import { useExpenses } from '@/hooks/useExpenses'
import { useCategories } from '@/hooks/useCategories'
import { getNextOccurrence, detectRecurringCandidates, type DetectedRecurringCandidate } from '@/lib/recurring'
import { RECURRING_CADENCES } from '@/lib/constants'
import type { PaymentMethod, Account } from '@/lib/constants'
import CategoryCombobox from '@/components/expenses/CategoryCombobox'
import PaymentMethodPicker from '@/components/common/PaymentMethodPicker'
import SmartAmountInput from '@/components/common/SmartAmountInput'
import DeleteButton from '@/components/common/DeleteButton'
import ErrorBanner from '@/components/common/ErrorBanner'
import { formatCurrency, formatDateShort, getActiveCurrencySymbol, toISODateString } from '@/lib/utils'
import { fadeUp, staggerContainer, staggerItem, modalIn } from '@/lib/animations'
import { cn } from '@/lib/utils'
import { DemoBlockedError } from '@/hooks/useDemoGuard'
import { useIsExpensesOnly } from '@/hooks/useTrackingMode'
import { useModalA11y } from '@/hooks/useModalA11y'
import type { RecurringRule, RecurringRuleFormData } from '@/types/recurring.types'
import './RecurringPage.css'

const schema = z.object({
  type:           z.enum(['Expense', 'Income']),
  amount:         z.number({ error: 'Enter a valid amount' }).positive('Amount must be positive').max(9999999999.99, 'Amount exceeds maximum limit'),
  category_id:    z.string().min(1, 'Select a category'),
  description:    z.string().optional(),
  cadence:        z.enum(['Weekly', 'Monthly', 'Yearly']),
  start_date:     z.string().min(1, 'Select a start date'),
  end_date:       z.string().optional(),
  payment_method: z.string().optional(),
  account:        z.string().optional(),
}).refine((d) => !d.start_date || !d.end_date || d.end_date >= d.start_date, {
  message: 'End date must be on or after start date',
  path: ['end_date'],
})
type FormValues = z.infer<typeof schema>

// ── Rule form (add / edit) ──────────────────────────────────────────────────
function RecurringRuleForm({
  editing,
  prefill,
  onClose,
}: {
  editing?: RecurringRule | null
  prefill?: Partial<RecurringRuleFormData> | null
  onClose: () => void
}) {
  const { data: categories = [] } = useCategories()
  const { mutateAsync: create, isPending: creating } = useCreateRecurringRule()
  const { mutateAsync: update, isPending: updating } = useUpdateRecurringRule()
  const isPending = creating || updating
  useModalA11y(onClose)

  const { register, control, handleSubmit, watch, setValue, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: editing
      ? {
          type:           editing.type,
          amount:         editing.amount,
          category_id:    editing.category_id ?? '',
          description:    editing.description ?? '',
          cadence:        editing.cadence,
          start_date:     editing.start_date,
          end_date:       editing.end_date ?? '',
          payment_method: editing.payment_method ?? '',
          account:        editing.account ?? '',
        }
      : {
          type:           prefill?.type ?? 'Expense',
          amount:         prefill?.amount,
          category_id:    prefill?.category_id ?? '',
          description:    prefill?.description ?? '',
          cadence:        prefill?.cadence ?? 'Monthly',
          start_date:     prefill?.start_date ?? toISODateString(new Date()),
          end_date:       '',
          payment_method: prefill?.payment_method ?? 'Cash',
          account:        prefill?.account ?? 'Cash',
        },
  })

  const selectedType = watch('type')
  const prevType = useRef(selectedType)
  useEffect(() => {
    if (prevType.current !== selectedType) {
      prevType.current = selectedType
      setValue('category_id', '')
    }
  }, [selectedType, setValue])
  const filteredCategories = categories.filter((c) => c.type === selectedType)

  // Same rule as ExpenseForm: don't offer switching to Income in
  // Expenses-only mode, except an already-Income rule being edited.
  const isExpensesOnly = useIsExpensesOnly()
  const showTypeToggle = !isExpensesOnly || editing?.type === 'Income'

  async function onSubmit(values: FormValues) {
    const payload = {
      ...values,
      description: values.description || undefined,
      end_date:    values.end_date    || undefined,
      payment_method: (values.payment_method || undefined) as PaymentMethod | undefined,
      account:        (values.account || undefined) as Account | undefined,
    }
    try {
      if (editing) {
        // null, not undefined, so picking "None" clears a previously set method
        await update({
          id: editing.id,
          ...payload,
          payment_method: payload.payment_method ?? null,
          account:        payload.account ?? null,
        })
      } else {
        await create(payload)
      }
      onClose()
    } catch (err) {
      if (err instanceof DemoBlockedError) onClose()
    }
  }

  return (
    <ModalPortal>
    <div className="rf-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rf-modal-title"
        className="rf-panel"
        variants={modalIn}
        initial="initial"
        animate="animate"
        exit="exit"
      >
        <div className="rf-header">
          <h2 id="rf-modal-title" className="rf-title">{editing ? 'Edit recurring rule' : 'New recurring rule'}</h2>
          <button aria-label="Close" className="rf-close" onClick={onClose}><X size={18} /></button>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="rf-form">
          {showTypeToggle && (
            <div className="rf-type-toggle">
              {(['Expense', 'Income'] as const).map((t) => (
                <Controller
                  key={t}
                  control={control}
                  name="type"
                  render={({ field }) => (
                    <button
                      type="button"
                      aria-pressed={field.value === t} className={cn('rf-type-btn', field.value === t && 'rf-type-btn-active')}
                      onClick={() => field.onChange(t)}
                      style={field.value === t ? {
                        background: t === 'Expense'
                          ? 'linear-gradient(135deg, #C9736E, #C25B55)'
                          : 'linear-gradient(135deg, #4FA981, #3E9B72)',
                      } : undefined}
                    >
                      {t === 'Expense' ? '📉' : '📈'} {t}
                    </button>
                  )}
                />
              ))}
            </div>
          )}

          <div className="rf-field">
            <label className="rf-label">Amount ({getActiveCurrencySymbol()}) <span className="req">*</span></label>
            <Controller
              control={control}
              name="amount"
              render={({ field }) => (
                <SmartAmountInput
                  value={field.value}
                  onChange={field.onChange}
                  placeholder="0.00"
                  className={cn('rf-input rf-amount-input', errors.amount && 'rf-input-error')}
                />
              )}
            />
            {errors.amount && <p className="rf-error">{errors.amount.message}</p>}
          </div>

          <div className="rf-field">
            <label className="rf-label">Category <span className="req">*</span></label>
            <Controller
              control={control}
              name="category_id"
              render={({ field }) => (
                <CategoryCombobox
                  value={field.value}
                  onChange={field.onChange}
                  categories={filteredCategories}
                  txnType={selectedType}
                  error={!!errors.category_id}
                />
              )}
            />
            {errors.category_id && <p className="rf-error">{errors.category_id.message}</p>}
          </div>

          <div className="rf-field">
            <label className="rf-label">Description <span className="rf-optional">(optional)</span></label>
            <input {...register('description')} type="text" placeholder="e.g. Netflix subscription" className="rf-input" />
          </div>

          <div className="rf-field">
            <label className="rf-label">Repeats <span className="req">*</span></label>
            <div className="rf-cadence-row">
              {RECURRING_CADENCES.map((c) => (
                <Controller
                  key={c}
                  control={control}
                  name="cadence"
                  render={({ field }) => (
                    <button
                      type="button"
                      aria-pressed={field.value === c} className={cn('rf-cadence-btn', field.value === c && 'rf-cadence-btn-active')}
                      onClick={() => field.onChange(c)}
                    >
                      {c}
                    </button>
                  )}
                />
              ))}
            </div>
          </div>

          <div className="rf-row">
            <div className="rf-field">
              <label className="rf-label">Start date <span className="req">*</span></label>
              <input aria-label="Start date" {...register('start_date')} type="date" className={cn('rf-input', errors.start_date && 'rf-input-error')} />
              {errors.start_date && <p className="rf-error">{errors.start_date.message}</p>}
            </div>
            <div className="rf-field">
              <label className="rf-label">End date <span className="rf-optional">(optional)</span></label>
              <input aria-label="End date" {...register('end_date')} type="date" className={cn('rf-input', errors.end_date && 'rf-input-error')} />
              {errors.end_date && <p className="rf-error">{errors.end_date.message}</p>}
            </div>
          </div>

          <Controller
            control={control}
            name="payment_method"
            render={({ field: mField }) => (
              <Controller
                control={control}
                name="account"
                render={({ field: aField }) => (
                  <PaymentMethodPicker
                    method={mField.value as PaymentMethod | undefined}
                    account={aField.value as Account | undefined}
                    onMethodChange={mField.onChange}
                    onAccountChange={aField.onChange}
                    direction={selectedType === 'Income' ? 'in' : 'out'}
                  />
                )}
              />
            )}
          />

          <div className="rf-actions">
            <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-primary rf-submit" disabled={isPending}>
              {isPending ? 'Saving…' : editing ? 'Save changes' : 'Add rule'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
    </ModalPortal>
  )
}

const DISMISSED_KEY = 'pencekeep_dismissed_recurring_candidates'

function readDismissedCandidates(): string[] {
  try {
    const raw = localStorage.getItem(DISMISSED_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

// ── Root ─────────────────────────────────────────────────────────────────────
export default function RecurringPage() {
  const navigate = useNavigate()
  const rulesQ = useRecurringRules()
  const { data: rules = [], isLoading } = rulesQ
  const { mutate: update } = useUpdateRecurringRule()
  const { mutate: deleteRule } = useDeleteRecurringRule()
  const isExpensesOnly = useIsExpensesOnly()

  const today = useMemo(() => new Date(), [])
  const sixMonthsAgoIso = useMemo(() => {
    const d = new Date(today.getFullYear(), today.getMonth() - 6, today.getDate())
    return toISODateString(d)
  }, [today])
  const todayIso = useMemo(() => toISODateString(today), [today])
  const { data: historyTxns = [] } = useExpenses({ from: sixMonthsAgoIso, to: todayIso })

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<RecurringRule | null>(null)
  const [prefill, setPrefill] = useState<Partial<RecurringRuleFormData> | null>(null)
  const [prefillKey, setPrefillKey] = useState<string | null>(null)
  const [dismissedIds, setDismissedIds] = useState<string[]>(() => readDismissedCandidates())

  const candidates = useMemo(() => {
    const all = detectRecurringCandidates(historyTxns, rules, today)
    return isExpensesOnly ? all.filter((c) => c.type === 'Expense') : all
  }, [historyTxns, rules, today, isExpensesOnly])

  const visibleCandidates = useMemo(() => {
    const dismissed = new Set(dismissedIds)
    return candidates.filter((c) => !dismissed.has(c.id))
  }, [candidates, dismissedIds])

  function persistDismissed(next: string[]) {
    setDismissedIds(next)
    try {
      localStorage.setItem(DISMISSED_KEY, JSON.stringify(next))
    } catch {
      // ignore storage quota errors
    }
  }

  function dismissCandidate(id: string) {
    if (dismissedIds.includes(id)) return
    persistDismissed([...dismissedIds, id])
  }

  function dismissAllCandidates() {
    const next = Array.from(new Set([...dismissedIds, ...visibleCandidates.map((c) => c.id)]))
    persistDismissed(next)
  }

  function openAdd() {
    setEditing(null)
    setPrefill(null)
    setPrefillKey(null)
    setFormOpen(true)
  }
  function openEdit(rule: RecurringRule) {
    setEditing(rule)
    setPrefill(null)
    setPrefillKey(null)
    setFormOpen(true)
  }
  function openFromCandidate(c: DetectedRecurringCandidate) {
    setEditing(null)
    setPrefill({
      type: c.type,
      amount: c.amount,
      category_id: c.category_id,
      description: c.description ?? '',
      cadence: c.cadence,
      start_date: c.next_start_date,
      payment_method: c.payment_method ?? undefined,
      account: c.account ?? undefined,
    })
    setPrefillKey(c.id)
    setFormOpen(true)
  }
  function closeForm() {
    setFormOpen(false)
    setEditing(null)
    setPrefill(null)
    setPrefillKey(null)
  }

  return (
    <motion.div className="rp-page" variants={fadeUp} initial="initial" animate="animate">
      <button className="rp-back-btn" onClick={() => navigate({ to: '/settings' })}>
        <ArrowLeft size={16} /> Back to Settings
      </button>

      <div className="rp-header-row">
        <div>
          <h1 className="rp-title">Recurring transactions</h1>
          <p className="rp-sub">Bills and income that repeat on a schedule, added for you automatically each time they&apos;re due.</p>
        </div>
        <button className="btn-primary rp-add-btn" onClick={openAdd}>
          <Plus size={15} /> New rule
        </button>
      </div>

      {rulesQ.isError && <ErrorBanner onRetry={() => rulesQ.refetch()} />}

      <AnimatePresence>
        {visibleCandidates.length > 0 && (
          <motion.section
            className="rp-detected-card"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
          >
            <div className="rp-detected-header">
              <div className="rp-detected-title-wrap">
                <Sparkles size={15} className="rp-detected-icon" />
                <div>
                  <h2 className="rp-detected-title">Detected recurring patterns</h2>
                  <p className="rp-detected-sub">Repeated transactions from the last 6 months without an active rule.</p>
                </div>
              </div>
              <button
                type="button"
                className="rp-detected-dismiss-all"
                onClick={dismissAllCandidates}
              >
                Dismiss all
              </button>
            </div>

            <div className="rp-detected-list">
              {visibleCandidates.map((c) => (
                <div key={c.id} className="rp-detected-row">
                  <div className="rp-detected-main">
                    <div className="rp-detected-row-top">
                      <span className="rp-row-desc">{c.description || c.category_name || 'Recurring pattern'}</span>
                      <span className={cn('rp-row-amount', c.type === 'Income' ? 'rp-amount-income' : 'rp-amount-expense')}>
                        {c.type === 'Income' ? '+' : '−'}{formatCurrency(c.amount)}
                      </span>
                    </div>
                    <div className="rp-row-meta">
                      <span>{c.category_name ?? 'Uncategorised'}</span>
                      <span className="rp-dot">·</span>
                      <span>{c.cadence}</span>
                      <span className="rp-dot">·</span>
                      <span>{c.occurrences} matches</span>
                      <span className="rp-dot">·</span>
                      <span>Next: {formatDateShort(c.next_start_date)}</span>
                    </div>
                  </div>
                  <div className="rp-detected-actions">
                    <button
                      type="button"
                      className="rp-detected-create-btn"
                      onClick={() => openFromCandidate(c)}
                    >
                      Create rule
                    </button>
                    <button
                      type="button"
                      className="rp-icon-btn"
                      title="Dismiss suggestion"
                      aria-label={`Dismiss ${c.description || c.category_name || 'pattern'}`}
                      onClick={() => dismissCandidate(c.id)}
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {isLoading ? (
        <div className="rp-empty">Loading…</div>
      ) : rules.length === 0 ? (
        <div className="rp-empty">
          <Repeat size={28} strokeWidth={1.5} />
          <p>No recurring rules yet. Add rent, subscriptions, or your salary and Pencekeep will log them for you.</p>
        </div>
      ) : (
        <motion.div className="rp-list" variants={staggerContainer} initial="initial" animate="animate">
          <AnimatePresence>
            {rules.map((rule) => {
              const next = rule.is_active ? getNextOccurrence(rule, today) : null
              return (
                <motion.div
                  key={rule.id}
                  className={cn('rp-row', !rule.is_active && 'rp-row-paused')}
                  variants={staggerItem}
                  exit={{ opacity: 0, x: -16 }}
                  layout
                >
                  <div className="rp-row-main">
                    <div className="rp-row-top">
                      <span className="rp-row-desc">{rule.description || rule.category?.name || 'Recurring rule'}</span>
                      <span className={cn('rp-row-amount', rule.type === 'Income' ? 'rp-amount-income' : 'rp-amount-expense')}>
                        {rule.type === 'Income' ? '+' : '−'}{formatCurrency(rule.amount)}
                      </span>
                    </div>
                    <div className="rp-row-meta">
                      <span>{rule.category?.name ?? 'Uncategorised'}</span>
                      <span className="rp-dot">·</span>
                      <span>{rule.cadence}</span>
                      <span className="rp-dot">·</span>
                      <span>{rule.is_active ? (next ? `Next: ${next}` : 'No more occurrences') : 'Paused'}</span>
                    </div>
                  </div>
                  <div className="rp-row-actions">
                    <button
                      className="rp-icon-btn"
                      title={rule.is_active ? 'Pause' : 'Resume'}
                      onClick={() => update({ id: rule.id, is_active: !rule.is_active })}
                    >
                      {rule.is_active ? <Pause size={14} /> : <Play size={14} />}
                    </button>
                    <button className="rp-icon-btn" title="Edit" onClick={() => openEdit(rule)}>
                      <Pencil size={14} />
                    </button>
                    <DeleteButton
                      onConfirm={() => deleteRule(rule.id)}
                      description="This recurring rule will be removed. Transactions it already created are not affected."
                      itemName={rule.description || rule.category?.name || undefined}
                    />
                  </div>
                </motion.div>
              )
            })}
          </AnimatePresence>
        </motion.div>
      )}

      <AnimatePresence>
        {formOpen && (
          <RecurringRuleForm
            key={editing?.id ?? prefillKey ?? 'new'}
            editing={editing}
            prefill={prefill}
            onClose={closeForm}
          />
        )}
      </AnimatePresence>

    </motion.div>
  )
}

