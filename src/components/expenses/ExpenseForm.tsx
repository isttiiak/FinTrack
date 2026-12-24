import { useEffect, useMemo, useRef, useState } from 'react'
import ModalPortal from '@/components/common/ModalPortal'
import { useForm, Controller } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { motion, AnimatePresence } from 'framer-motion'
import { X, Repeat, Plus, Sparkles } from 'lucide-react'
import { useCategories, useEventCategories } from '@/hooks/useCategories'
import { useEvents } from '@/hooks/useEvents'
import { useCreateExpense, useUpdateExpense } from '@/hooks/useExpenses'
import { useCreateRecurringRule } from '@/hooks/useRecurring'
import { useAICategorySuggest } from '@/hooks/useAICategorySuggest'
import { isAIReady } from '@/lib/groq'
import { useAISettingsVersion } from '@/lib/aiKeySync'
import { parseNaturalLanguageTxn } from '@/lib/aiParseTransaction'
import { defaultEventTxnDate, safeEventColor } from '@/lib/events'
import { TXN_TYPES, RECURRING_CADENCES } from '@/lib/constants'
import type { PaymentMethod, Account, RecurringCadence } from '@/lib/constants'
import PaymentMethodPicker from '@/components/common/PaymentMethodPicker'
import ReceiptUploader from '@/components/common/ReceiptUploader'
import SmartAmountInput from '@/components/common/SmartAmountInput'
import EventForm from '@/components/events/EventForm'
import { deleteReceipt } from '@/lib/receipts'
import { toISODateString, getActiveCurrencySymbol } from '@/lib/utils'
import { scaleIn } from '@/lib/animations'
import { cn } from '@/lib/utils'
import type { Transaction } from '@/types/expense.types'
import CategoryCombobox from '@/components/expenses/CategoryCombobox'
import { useDemoStore } from '@/stores/demoStore'
import { DemoBlockedError } from '@/hooks/useDemoGuard'
import { useIsExpensesOnly } from '@/hooks/useTrackingMode'
import { useModalA11y } from '@/hooks/useModalA11y'
import './ExpenseForm.css'

const schema = z.object({
  type:           z.enum(['Expense', 'Income']),
  amount:         z.number({ error: 'Enter a valid amount' }).positive('Amount must be positive').max(9999999999.99, 'Amount exceeds maximum limit'),
  category_id:    z.string().optional(),
  description:    z.string().optional(),
  txn_date:       z.string().min(1, 'Select a date'),
  payment_method: z.string().optional(),
  account:        z.string().optional(),
  event_id:       z.string().nullable().optional(),
  receipt_path:   z.string().nullable().optional(),
}).superRefine((data, ctx) => {
  if (!data.event_id && !data.category_id?.trim()) {
    ctx.addIssue({ code: 'custom', path: ['category_id'], message: 'Select a category' })
  }
})
type FormValues = z.infer<typeof schema>

const LS_METHOD_KEY = 'fintrack_last_method'
const LS_ACCOUNT_KEY = 'fintrack_last_account'

interface ExpenseFormProps {
  editing?: Transaction | null
  defaultType?: 'Expense' | 'Income'
  defaultEventId?: string | null
  onClose: () => void
}

export default function ExpenseForm({ editing, defaultType = 'Expense', defaultEventId = null, onClose }: ExpenseFormProps) {
  const { data: categories = [] } = useCategories()
  const { data: events = [] } = useEvents()
  const { mutateAsync: create, isPending: creating } = useCreateExpense()
  const { mutateAsync: update, isPending: updating } = useUpdateExpense()
  const { mutateAsync: createRule } = useCreateRecurringRule()
  const isPending = creating || updating
  useModalA11y(onClose)

  const [newEventOpen, setNewEventOpen] = useState(false)

  // In Expenses-only mode, don't offer switching a transaction to Income —
  // except an already-Income transaction being edited, so it stays visible
  // and editable rather than silently stuck. New transactions and existing
  // Expense ones simply never see the toggle.
  const isExpensesOnly = useIsExpensesOnly()
  const showTypeToggle = !isExpensesOnly || editing?.type === 'Income'

  // Only offered when adding a new transaction — editing an existing one
  // doesn't retroactively make sense as "the start of a recurring rule".
  const [makeRecurring, setMakeRecurring] = useState(false)
  const [recurringCadence, setRecurringCadence] = useState<RecurringCadence>('Monthly')

  useAISettingsVersion() // re-render when AI settings arrive from the account
  const showQuickFill = !editing && isAIReady()
  const [quickText, setQuickText] = useState('')
  const [quickLoading, setQuickLoading] = useState(false)
  const [quickError, setQuickError] = useState<string | null>(null)
  const [quickFilled, setQuickFilled] = useState(false)

  const lastMethod = (localStorage.getItem(LS_METHOD_KEY) ?? 'Cash') as FormValues['payment_method']
  const lastAccount = (localStorage.getItem(LS_ACCOUNT_KEY) ?? 'Cash') as FormValues['account']
  const todayIso = useMemo(() => toISODateString(new Date()), [])
  const initialDefaultEvent = defaultEventId ? events.find((ev) => ev.id === defaultEventId) ?? null : null

  const { register, control, handleSubmit, watch, setValue, formState: { errors, dirtyFields } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: editing
      ? {
          type:           editing.type,
          amount:         editing.amount,
          category_id:    editing.category_id ?? '',
          description:    editing.description ?? '',
          txn_date:       editing.txn_date,
          payment_method: editing.payment_method ?? '',
          account:        editing.account ?? '',
          event_id:       editing.event_id ?? null,
          receipt_path:   editing.receipt_path ?? null,
        }
      : {
          type:           isExpensesOnly ? 'Expense' : defaultType,
          category_id:    '',
          txn_date:       defaultEventTxnDate(initialDefaultEvent, todayIso),
          payment_method: lastMethod,
          account:        lastAccount,
          event_id:       defaultEventId ?? null,
          receipt_path:   null,
        },
  })

  const selectedType    = watch('type')
  const description     = watch('description') ?? ''
  const categoryId      = watch('category_id') ?? ''
  const txnDate         = watch('txn_date') ?? ''
  const selectedEventId = watch('event_id') ?? null

  const { data: eventCategories = [] } = useEventCategories(selectedEventId, selectedType)

  const selectableEvents = useMemo(
    () =>
      events.filter(
        (ev) =>
          ev.status === 'active' ||
          ev.id === selectedEventId ||
          ev.id === editing?.event_id ||
          ev.id === defaultEventId,
      ),
    [events, selectedEventId, editing?.event_id, defaultEventId],
  )

  const selectedEvent = useMemo(
    () => events.find((ev) => ev.id === selectedEventId) ?? null,
    [events, selectedEventId],
  )

  const appliedSmartDateRef = useRef(Boolean(editing || !defaultEventId || initialDefaultEvent))
  useEffect(() => {
    if (appliedSmartDateRef.current || editing || !defaultEventId || dirtyFields.txn_date) return
    const target = events.find((ev) => ev.id === defaultEventId)
    if (!target) return
    appliedSmartDateRef.current = true
    const suggested = defaultEventTxnDate(target, todayIso)
    if (suggested !== txnDate) {
      setValue('txn_date', suggested)
    }
  }, [events, editing, defaultEventId, dirtyFields.txn_date, todayIso, txnDate, setValue])

  const dateOutsideEvent = Boolean(
    selectedEvent &&
    txnDate &&
    (txnDate < selectedEvent.start_date || (selectedEvent.end_date && txnDate > selectedEvent.end_date)),
  )

  const filteredCategories = categories.filter((c) => c.type === selectedType)
  const suggestCategories = useMemo(() => {
    if (eventCategories.length === 0) return filteredCategories
    const seen = new Set(filteredCategories.map((c) => c.id))
    return [...filteredCategories, ...eventCategories.filter((c) => !seen.has(c.id))]
  }, [filteredCategories, eventCategories])

  const { suggestedCategory, loading: suggestLoading, dismiss: dismissSuggest } =
    useAICategorySuggest(description, suggestCategories, categoryId)

  // Categories are per type, so switching Expense↔Income clears the pick —
  // including when editing, or the hidden old category would be saved with
  // the new type. Skips the first render so an edit opens with its category.
  const typeOnOpen = useRef(selectedType)
  useEffect(() => {
    if (selectedType !== typeOnOpen.current) {
      typeOnOpen.current = selectedType
      setValue('category_id', '')
    }
  }, [selectedType, setValue])

  // If the user switches away from an event (or between events) while an
  // event-only category was selected, clear category_id so it doesn't leak.
  const eventOnOpen = useRef(selectedEventId)
  useEffect(() => {
    if (selectedEventId === eventOnOpen.current) return
    eventOnOpen.current = selectedEventId
    if (selectedEventId) setMakeRecurring(false)
    if (categoryId && categories.length > 0 && !categories.some((c) => c.id === categoryId)) {
      setValue('category_id', '')
    }
  }, [selectedEventId, categoryId, categories, setValue])

  async function handleQuickFill() {
    const text = quickText.trim()
    if (!text || quickLoading) return
    setQuickLoading(true)
    setQuickError(null)
    setQuickFilled(false)
    try {
      const parseCategories = selectedEventId ? [...categories, ...eventCategories] : categories
      const parsed = await parseNaturalLanguageTxn(text, {
        categories: parseCategories,
        events: selectableEvents,
        today: toISODateString(new Date()),
        allowIncome: !isExpensesOnly,
      })
      if (!parsed) {
        setQuickError("Couldn't parse that. Try including an amount and what it was for.")
        return
      }
      if (!isExpensesOnly && parsed.type) {
        const typeChanged = parsed.type !== selectedType
        typeOnOpen.current = parsed.type
        setValue('type', parsed.type, { shouldValidate: true, shouldDirty: true })
        if (typeChanged && parsed.category_id === undefined) {
          setValue('category_id', '', { shouldValidate: true, shouldDirty: true })
        }
      }
      if (parsed.amount !== undefined) {
        setValue('amount', parsed.amount, { shouldValidate: true, shouldDirty: true })
      }
      if (parsed.txn_date) {
        setValue('txn_date', parsed.txn_date, { shouldValidate: true, shouldDirty: true })
      }
      if (parsed.description !== undefined) {
        setValue('description', parsed.description, { shouldValidate: true, shouldDirty: true })
      }
      if (parsed.category_id !== undefined) {
        setValue('category_id', parsed.category_id, { shouldValidate: true, shouldDirty: true })
        dismissSuggest()
      }
      if (parsed.payment_method !== undefined) {
        setValue('payment_method', parsed.payment_method, { shouldValidate: true, shouldDirty: true })
        setValue('account', parsed.account ?? '', { shouldValidate: true, shouldDirty: true })
      }
      if (parsed.event_id !== undefined) {
        const eventChanged = parsed.event_id !== selectedEventId
        eventOnOpen.current = parsed.event_id
        setValue('event_id', parsed.event_id, { shouldValidate: true, shouldDirty: true })
        if (parsed.event_id) setMakeRecurring(false)
        if (
          eventChanged &&
          parsed.category_id === undefined &&
          categoryId &&
          categories.length > 0 &&
          !categories.some((c) => c.id === categoryId)
        ) {
          setValue('category_id', '', { shouldValidate: true, shouldDirty: true })
        }
      }
      setQuickFilled(true)
    } catch (e: unknown) {
      setQuickError(e instanceof Error ? e.message : 'Quick fill failed. Try again.')
    } finally {
      setQuickLoading(false)
    }
  }

  async function onSubmit(values: FormValues) {
    if (values.payment_method) localStorage.setItem(LS_METHOD_KEY, values.payment_method)
    if (values.account) localStorage.setItem(LS_ACCOUNT_KEY, values.account)

    const nextReceipt = values.receipt_path || null
    const includeReceipt = Boolean(nextReceipt) || Boolean(editing?.receipt_path)
    const payload = {
      type:           values.type,
      amount:         values.amount,
      txn_date:       values.txn_date,
      category_id:    values.category_id ? values.category_id : null,
      description:    values.description    ?? null,
      payment_method: (values.payment_method || null) as PaymentMethod | null,
      account:        (values.account || null) as Account | null,
      event_id:       values.event_id || null,
      ...(includeReceipt && { receipt_path: nextReceipt }),
    }
    try {
      if (editing) {
        await update({ id: editing.id, ...payload })
        if (editing.receipt_path && editing.receipt_path !== nextReceipt && !useDemoStore.getState().isDemo) {
          deleteReceipt(editing.receipt_path).catch(() => {})
        }
      } else {
        await create(payload)
        if (makeRecurring && payload.category_id) {
          // start_date = this transaction's own date — it's the first
          // occurrence and already exists, so last_materialized_date is set
          // to match rather than left null, or the next "materialize on app
          // open" would immediately create a duplicate for today.
          await createRule({
            type: payload.type,
            amount: payload.amount,
            category_id: payload.category_id,
            description: payload.description ?? undefined,
            cadence: recurringCadence,
            start_date: payload.txn_date,
            payment_method: payload.payment_method ?? undefined,
            account: payload.account ?? undefined,
            last_materialized_date: payload.txn_date,
          })
        }
      }
      onClose()
    } catch (err) {
      // Demo-blocked edits have nothing further to do (the toast already
      // explained it) — close like a normal save. Real errors leave the
      // form open with the entered values so the user can retry.
      if (err instanceof DemoBlockedError) onClose()
    }
  }

  return (
    <ModalPortal>
    <div className="expense-form-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ef-modal-title"
        className="expense-form-panel"
        variants={scaleIn}
        initial="initial"
        animate="animate"
        exit="exit"
      >
        {/* Header */}
        <div className="ef-header">
          <h2 id="ef-modal-title" className="ef-title">{editing ? 'Edit transaction' : 'Add transaction'}</h2>
          <button aria-label="Close" className="ef-close" onClick={onClose}><X size={18} /></button>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="ef-form">
          {showQuickFill && (
            <div className="ef-quickfill">
              <span className="ef-quickfill-title"><Sparkles size={13} /> Quick fill: describe it in your own words</span>
              <div className="ef-quickfill-row">
                <input
                  type="text"
                  className="ef-input ef-quickfill-input"
                  placeholder="Spent 450 on Uber"
                  enterKeyHint="go"
                  aria-label="Quick fill transaction from natural language"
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
                  className="ef-quickfill-btn"
                  onClick={handleQuickFill}
                  disabled={quickLoading || !quickText.trim()}
                >
                  {quickLoading ? <span className="ef-quickfill-spinner" /> : 'Fill'}
                </button>
              </div>
              {quickError && <p className="ef-quickfill-error">{quickError}</p>}
              {quickFilled && !quickError && (
                <p className="ef-quickfill-hint">Filled. Review &amp; save below</p>
              )}
            </div>
          )}

          {/* Type toggle — hidden in Expenses-only mode, see showTypeToggle above */}
          {showTypeToggle && (
            <div className="ef-type-toggle">
              {TXN_TYPES.map((t) => (
                <Controller
                  key={t}
                  control={control}
                  name="type"
                  render={({ field }) => (
                    <button
                      type="button"
                      className={cn('ef-type-btn', field.value === t && 'ef-type-btn-active')}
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

          {/* Amount */}
          <div className="ef-field">
            <label className="ef-label">Amount ({getActiveCurrencySymbol()}) <span className="req">*</span></label>
            <Controller
              control={control}
              name="amount"
              render={({ field }) => (
                <SmartAmountInput
                  value={field.value}
                  onChange={field.onChange}
                  placeholder="0.00"
                  className={cn('ef-input ef-amount-input', errors.amount && 'ef-input-error')}
                  autoFocus={!editing}
                />
              )}
            />
            {errors.amount && <p className="ef-error">{errors.amount.message}</p>}
          </div>

          {/* Category */}
          <div className="ef-field">
            <label className="ef-label">
              Category{' '}
              {selectedEvent ? (
                <span className="ef-optional">(optional, uses {selectedEvent.name})</span>
              ) : (
                <span className="req">*</span>
              )}
            </label>
            <Controller
              control={control}
              name="category_id"
              render={({ field }) => (
                <CategoryCombobox
                  value={field.value ?? ''}
                  onChange={field.onChange}
                  categories={filteredCategories}
                  eventCategories={eventCategories}
                  selectedEvent={selectedEvent}
                  optional={Boolean(selectedEvent)}
                  txnType={selectedType}
                  error={!!errors.category_id}
                />
              )}
            />
            {errors.category_id && <p className="ef-error">{errors.category_id.message}</p>}
          </div>

          {/* Description + AI category hint */}
          <div className="ef-field">
            <label className="ef-label">Description <span className="ef-optional">(optional)</span></label>
            <input
              {...register('description')}
              type="text"
              placeholder={selectedType === 'Income' && selectedEvent ? 'e.g. Friend split share, reimbursement' : 'e.g. Lunch at office'}
              className="ef-input"
            />
            <AnimatePresence>
              {(suggestLoading || suggestedCategory) && !categoryId && (
                <motion.div
                  className="ef-ai-hint"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.15 }}
                >
                  {suggestLoading ? (
                    <span className="ef-ai-loading">✨ Detecting category…</span>
                  ) : suggestedCategory ? (
                    <>
                      <span className="ef-ai-label">✨ AI suggests:</span>
                      <button
                        type="button"
                        className="ef-ai-chip"
                        onClick={() => { setValue('category_id', suggestedCategory.id); dismissSuggest() }}
                      >
                        {suggestedCategory.main_group} › {suggestedCategory.name}
                      </button>
                      <button type="button" className="ef-ai-dismiss" onClick={dismissSuggest}>✕</button>
                    </>
                  ) : null}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Date */}
          <div className="ef-field">
            <label className="ef-label">Date <span className="req">*</span></label>
            <input aria-label="Date"
              {...register('txn_date')}
              type="date"
              className={cn('ef-input', errors.txn_date && 'ef-input-error')}
            />
            {dateOutsideEvent && selectedEvent && (
              <div className="ef-date-hints">
                <span className="ef-date-hints-label">Outside {selectedEvent.name} dates:</span>
                <button
                  type="button"
                  className="ef-date-hint-btn"
                  onClick={() => setValue('txn_date', selectedEvent.start_date, { shouldDirty: true, shouldValidate: true })}
                >
                  Use start ({selectedEvent.start_date})
                </button>
                {selectedEvent.end_date && selectedEvent.end_date !== selectedEvent.start_date && (
                  <button
                    type="button"
                    className="ef-date-hint-btn"
                    onClick={() => setValue('txn_date', selectedEvent.end_date!, { shouldDirty: true, shouldValidate: true })}
                  >
                    Use end ({selectedEvent.end_date})
                  </button>
                )}
              </div>
            )}
            {errors.txn_date && <p className="ef-error">{errors.txn_date.message}</p>}
          </div>

          {/* Payment method + Account — linked picker */}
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
                  />
                )}
              />
            )}
          />

          {/* Optional Event tag */}
          <div className="ef-field">
            <label className="ef-label">
              Event <span className="ef-optional">(optional)</span>
            </label>
            <Controller
              control={control}
              name="event_id"
              render={({ field }) => (
                <div className="ef-event-chips">
                  <button
                    type="button"
                    className={cn('ef-event-chip', !field.value && 'ef-event-chip-active')}
                    onClick={() => field.onChange(null)}
                  >
                    None
                  </button>
                  {selectableEvents.map((ev) => {
                    const active = field.value === ev.id
                    const eventColor = safeEventColor(ev.color_hex)
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        className={cn('ef-event-chip', active && 'ef-event-chip-active')}
                        style={
                          active
                            ? {
                                borderColor: eventColor,
                                backgroundColor: `${eventColor}22`,
                                color: 'var(--text-primary)',
                              }
                            : undefined
                        }
                        onClick={() => field.onChange(active ? null : ev.id)}
                      >
                        <span className="ef-event-dot" style={{ backgroundColor: eventColor }} />
                        {ev.name}
                      </button>
                    )
                  })}
                  <button
                    type="button"
                    className="ef-event-chip ef-event-chip-new"
                    onClick={() => setNewEventOpen(true)}
                  >
                    <Plus size={12} /> New event
                  </button>
                </div>
              )}
            />
          </div>

          {/* Optional Receipt Upload */}
          <Controller
            control={control}
            name="receipt_path"
            render={({ field }) => (
              <ReceiptUploader
                entity="transactions"
                value={field.value}
                onChange={field.onChange}
                disabled={isPending}
              />
            )}
          />

          {/* Make recurring — only offered when adding a non-event transaction */}
          {!editing && !selectedEventId && (
            <div className="ef-field">
              <button
                type="button"
                className={cn('ef-recur-toggle', makeRecurring && 'ef-recur-toggle-active')}
                onClick={() => setMakeRecurring((v) => !v)}
              >
                <Repeat size={14} /> Make this recurring
              </button>
              <AnimatePresence>
                {makeRecurring && (
                  <motion.div
                    className="ef-recur-cadence-row"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.15 }}
                  >
                    {RECURRING_CADENCES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={cn('ef-recur-cadence-btn', recurringCadence === c && 'ef-recur-cadence-btn-active')}
                        onClick={() => setRecurringCadence(c)}
                      >
                        {c}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* Actions */}
          <div className="ef-actions">
            <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
            <motion.button
              type="submit"
              className="btn-primary ef-submit"
              disabled={isPending}
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.97 }}
            >
              <AnimatePresence mode="wait">
                {isPending ? (
                  <motion.span key="spin" className="auth-spinner" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
                ) : (
                  <motion.span key="label" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    {editing ? 'Save changes' : 'Save'}
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.button>
          </div>
        </form>
      </motion.div>

      <AnimatePresence>
        {newEventOpen && (
          <EventForm
            onCreated={(ev) => setValue('event_id', ev.id)}
            onClose={() => setNewEventOpen(false)}
          />
        )}
      </AnimatePresence>
    </div>
    </ModalPortal>
  )
}
