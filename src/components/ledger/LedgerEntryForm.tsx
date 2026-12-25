import { useForm, Controller } from 'react-hook-form'
import ModalPortal from '@/components/common/ModalPortal'
import SmartAmountInput from '@/components/common/SmartAmountInput'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { motion, AnimatePresence } from 'framer-motion'
import { X } from 'lucide-react'
import { scaleIn } from '@/lib/animations'
import { cn, isSafeHttpUrl, toISODateString, getActiveCurrencySymbol } from '@/lib/utils'
import { LEDGER_TYPES } from '@/lib/constants'
import type { PaymentMethod, Account } from '@/lib/constants'
import PaymentMethodPicker from '@/components/common/PaymentMethodPicker'
import ReceiptUploader from '@/components/common/ReceiptUploader'
import { deleteReceipt } from '@/lib/receipts'
import { useCreateLedgerEntry, useUpdateLedgerEntry } from '@/hooks/useLedger'
import { useDemoStore } from '@/stores/demoStore'
import { DemoBlockedError } from '@/hooks/useDemoGuard'
import { useModalA11y } from '@/hooks/useModalA11y'
import type { PersonLedger } from '@/types/ledger.types'
import './LedgerEntryForm.css'

const schema = z.object({
  ledger_type:    z.enum(LEDGER_TYPES),
  total_amount:   z.number({ error: 'Enter a valid amount' }).positive().max(9999999999.99, 'Amount exceeds maximum limit'),
  start_date:     z.string().min(1, 'Select a date'),
  due_date:       z.string().optional(),
  reason:         z.string().optional(),
  payment_method: z.string().optional(),
  account:        z.string().optional(),
  doc_link:       z.string().optional().refine((v) => !v || isSafeHttpUrl(v), 'Enter a valid http(s) URL'),
  receipt_path:   z.string().nullable().optional(),
  notes:          z.string().optional(),
})
type FormValues = z.infer<typeof schema>

interface LedgerEntryFormProps {
  personId: string
  editing?: PersonLedger | null
  defaultType?: 'Lent' | 'Debt'
  onClose: () => void
}

export default function LedgerEntryForm({ personId, editing, defaultType = 'Lent', onClose }: LedgerEntryFormProps) {
  const { mutateAsync: create, isPending: creating } = useCreateLedgerEntry()
  const { mutateAsync: update, isPending: updating } = useUpdateLedgerEntry()
  const isPending = creating || updating
  useModalA11y(onClose)

  const { register, control, handleSubmit, watch, setValue, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: editing
      ? {
          ledger_type:    editing.ledger_type,
          total_amount:   editing.total_amount,
          start_date:     editing.start_date,
          due_date:       editing.due_date ?? '',
          reason:         editing.reason ?? '',
          payment_method: editing.payment_method ?? '',
          account:        editing.account ?? '',
          doc_link:       editing.doc_link ?? '',
          receipt_path:   editing.receipt_path ?? null,
          notes:          editing.notes ?? '',
        }
      : {
          ledger_type:    defaultType,
          start_date:     toISODateString(new Date()),
          payment_method: 'Cash',
          account:        'Cash',
          receipt_path:   null,
        },
  })

  const selectedType   = watch('ledger_type')
  const paymentMethod  = watch('payment_method')
  const accountValue   = watch('account')

  async function onSubmit(values: FormValues) {
    const nextReceipt = values.receipt_path || null
    const includeReceipt = Boolean(nextReceipt) || Boolean(editing?.receipt_path)
    const payload = {
      person_id:      personId,
      ledger_type:    values.ledger_type,
      total_amount:   values.total_amount,
      start_date:     values.start_date,
      reason:         values.reason || null,
      payment_method: (values.payment_method || null) as PaymentMethod | null,
      account:        (values.account || null) as Account | null,
      doc_link:       values.doc_link || null,
      notes:          values.notes || null,
      settled_date:   editing?.settled_date ?? null,
      ...(includeReceipt && { receipt_path: nextReceipt }),
      // Sent only when used, so saving still works before migration 033 is run
      ...((values.due_date || editing?.due_date) && { due_date: values.due_date || null }),
    }
    try {
      if (editing) {
        await update({ id: editing.id, ...payload })
        if (editing.receipt_path && editing.receipt_path !== nextReceipt && !useDemoStore.getState().isDemo) {
          deleteReceipt(editing.receipt_path).catch(() => {})
        }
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
    <div className="lef-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="lef-modal-title"
        className="lef-panel"
        variants={scaleIn}
        initial="initial"
        animate="animate"
        exit="exit"
      >
        <div className="lef-header">
          <h2 id="lef-modal-title" className="lef-title">{editing ? 'Edit entry' : 'Add ledger entry'}</h2>
          <button aria-label="Close" className="lef-close" onClick={onClose}><X size={18} /></button>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="lef-form">
          <div className="lef-body">
          {/* Type toggle */}
          <div className="lef-type-toggle">
            {LEDGER_TYPES.map((t) => (
              <label
                key={t}
                className={cn('lef-type-btn', selectedType === t && `lef-type-btn-active lef-type-${t.toLowerCase()}`)}
              >
                <input {...register('ledger_type')} type="radio" value={t} style={{ display: 'none' }} />
                {t === 'Lent' ? '💸 Lent' : '🏦 Debt'}
              </label>
            ))}
          </div>
          <p className="lef-type-hint">
            {selectedType === 'Lent' ? 'You gave money (they owe you)' : 'You received money (you owe them)'}
          </p>

          {/* Amount */}
          <div className="lef-field">
            <label className="lef-label">Amount ({getActiveCurrencySymbol()})</label>
            <Controller
              control={control}
              name="total_amount"
              render={({ field }) => (
                <SmartAmountInput
                  value={field.value}
                  onChange={field.onChange}
                  placeholder="0.00"
                  className={cn('lef-input lef-amount-input', errors.total_amount && 'lef-input-error')}
                  autoFocus={!editing}
                />
              )}
            />
            {errors.total_amount && <p className="lef-error">{errors.total_amount.message}</p>}
          </div>

          {/* Date */}
          <div className="lef-field">
            <label className="lef-label">Date</label>
            <input aria-label="Date"
              {...register('start_date')}
              type="date"
              className={cn('lef-input', errors.start_date && 'lef-input-error')}
            />
            {errors.start_date && <p className="lef-error">{errors.start_date.message}</p>}
          </div>

          {/* Due date */}
          <div className="lef-field">
            <label className="lef-label">Pay back by <span className="lef-optional">(optional)</span></label>
            <input aria-label="Pay back by" {...register('due_date')} type="date" className="lef-input" />
          </div>

          {/* Reason */}
          <div className="lef-field">
            <label className="lef-label">Reason <span className="lef-optional">(optional)</span></label>
            <input
              {...register('reason')}
              className="lef-input"
              placeholder="e.g. Medical emergency"
            />
          </div>

          {/* Payment method + Account */}
          <div className="lef-field">
            <PaymentMethodPicker
              method={paymentMethod}
              account={accountValue}
              onMethodChange={(m) => setValue('payment_method', m ?? '')}
              onAccountChange={(a) => setValue('account', a ?? '')}
              direction={selectedType === 'Debt' ? 'in' : 'out'}
            />
          </div>

          {/* Doc link */}
          <div className="lef-field">
            <label className="lef-label">Document link <span className="lef-optional">(optional)</span></label>
            <input
              {...register('doc_link')}
              className={cn('lef-input', errors.doc_link && 'lef-input-error')}
              placeholder="Google Drive, receipt link…"
              type="url"
            />
            {errors.doc_link && <p className="lef-error">{errors.doc_link.message}</p>}
          </div>

          {/* Receipt upload */}
          <Controller
            control={control}
            name="receipt_path"
            render={({ field }) => (
              <ReceiptUploader
                entity="ledger"
                value={field.value}
                onChange={field.onChange}
                disabled={isPending}
              />
            )}
          />

          {/* Notes */}
          <div className="lef-field">
            <label className="lef-label">Notes <span className="lef-optional">(optional)</span></label>
            <input
              {...register('notes')}
              className="lef-input"
              placeholder="Any extra context…"
            />
          </div>

          </div>

          <div className="lef-actions">
            <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
            <motion.button
              type="submit"
              className="btn-primary lef-submit"
              disabled={isPending}
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.97 }}
            >
              <AnimatePresence mode="wait">
                {isPending ? (
                  <motion.span key="spin" className="lef-spinner" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
                ) : (
                  <motion.span key="label" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    {editing ? 'Save changes' : 'Add entry'}
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.button>
          </div>
        </form>
      </motion.div>

    </div>
    </ModalPortal>
  )
}
