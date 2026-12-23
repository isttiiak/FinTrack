import { useForm, Controller } from 'react-hook-form'
import ModalPortal from '@/components/common/ModalPortal'
import SmartAmountInput from '@/components/common/SmartAmountInput'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { motion, AnimatePresence } from 'framer-motion'
import { X } from 'lucide-react'
import { scaleIn } from '@/lib/animations'
import { cn, isSafeHttpUrl, toISODateString, getActiveCurrencySymbol } from '@/lib/utils'
import { INVESTMENT_CATEGORIES } from '@/types/investment.types'
import { useCreateInvestment, useUpdateInvestment } from '@/hooks/useInvestments'
import ReceiptUploader from '@/components/common/ReceiptUploader'
import { deleteReceipt } from '@/lib/receipts'
import { useDemoStore } from '@/stores/demoStore'
import { DemoBlockedError } from '@/hooks/useDemoGuard'
import { useModalA11y } from '@/hooks/useModalA11y'
import type { Investment } from '@/types/investment.types'
import './InvestmentForm.css'

const schema = z.object({
  name:             z.string().min(1, 'Name is required'),
  category:         z.enum(INVESTMENT_CATEGORIES).optional(),
  company_name:     z.string().optional(),
  committed_amount: z.number({ error: 'Enter a valid amount' }).positive('Amount must be positive').max(9999999999.99, 'Amount exceeds maximum limit').nullable().optional(),
  start_date:       z.string().optional(),
  end_date:         z.string().optional(),
  market_value:     z.number({ error: 'Enter a valid amount' }).nonnegative('Market value cannot be negative').max(9999999999.99, 'Amount exceeds maximum limit').nullable().optional(),
  doc_link:         z.string().optional().refine((v) => !v || isSafeHttpUrl(v), 'Enter a valid http(s) URL'),
  receipt_path:     z.string().nullable().optional(),
  notes:            z.string().optional(),
}).refine(
  (d) => !d.start_date || !d.end_date || d.end_date >= d.start_date,
  { message: 'End date must be on or after start date', path: ['end_date'] },
)
type FormValues = z.infer<typeof schema>

interface InvestmentFormProps {
  editing?: Investment | null
  onClose: () => void
}

const CATEGORY_ICONS: Record<string, string> = {
  'Real Estate': '🏢', 'Shared Business': '🤝', 'Garments': '👕',
  'Farming': '🌾', 'Stocks': '📈', 'Crypto': '₿',
  'Fixed Deposit': '🏦', 'Savings Bond': '📄', 'Other': '💼',
}

export default function InvestmentForm({ editing, onClose }: InvestmentFormProps) {
  const { mutateAsync: create, isPending: creating } = useCreateInvestment()
  const { mutateAsync: update, isPending: updating } = useUpdateInvestment()
  const isPending = creating || updating
  useModalA11y(onClose)

  const { register, control, handleSubmit, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: editing ? {
      name:             editing.name,
      category:         editing.category ?? undefined,
      company_name:     editing.company_name ?? '',
      committed_amount: editing.committed_amount ?? undefined,
      start_date:       editing.start_date ?? '',
      end_date:         editing.end_date ?? '',
      market_value:     editing.market_value ?? undefined,
      doc_link:         editing.doc_link ?? '',
      receipt_path:     editing.receipt_path ?? null,
      notes:            editing.notes ?? '',
    } : {
      start_date: toISODateString(new Date()),
      receipt_path: null,
    },
  })

  async function onSubmit(values: FormValues) {
    const nextReceipt = values.receipt_path || null
    const includeReceipt = Boolean(nextReceipt) || Boolean(editing?.receipt_path)
    const payload = {
      name:             values.name,
      category:         values.category ?? null,
      company_name:     values.company_name || null,
      committed_amount: values.committed_amount ?? null,
      start_date:       values.start_date || null,
      end_date:         values.end_date || null,
      market_value:     values.market_value ?? null,
      doc_link:         values.doc_link || null,
      notes:            values.notes || null,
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
      }
      onClose()
    } catch (err) {
      if (err instanceof DemoBlockedError) onClose()
    }
  }

  return (
    <ModalPortal>
    <div className="invf-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="invf-modal-title"
        className="invf-panel"
        variants={scaleIn}
        initial="initial"
        animate="animate"
        exit="exit"
      >
        <div className="invf-header">
          <h2 id="invf-modal-title" className="invf-title">{editing ? 'Edit investment' : 'Add investment'}</h2>
          <button aria-label="Close" className="invf-close" onClick={onClose}><X size={18} /></button>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="invf-form">
          <div className="invf-field">
            <label className="invf-label">Investment name <span className="req">*</span></label>
            <input
              {...register('name')}
              className={cn('invf-input', errors.name && 'invf-input-error')}
              placeholder="e.g. Bay Sand Hotel, Beximco Shares"
              autoFocus
            />
            {errors.name && <p className="invf-error">{errors.name.message}</p>}
          </div>

          <div className="invf-row">
            <div className="invf-field">
              <label className="invf-label">Category</label>
              <select aria-label="Category" {...register('category', { setValueAs: (v) => v || undefined })} className="invf-select">
                <option value="">— Select —</option>
                {INVESTMENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{CATEGORY_ICONS[c]} {c}</option>
                ))}
              </select>
            </div>
            <div className="invf-field">
              <label className="invf-label">Company / Entity <span className="invf-optional">(optional)</span></label>
              <input
                {...register('company_name')}
                className="invf-input"
                placeholder="e.g. ABC Ltd."
              />
            </div>
          </div>

          <div className="invf-field">
            <label className="invf-label">Committed amount ({getActiveCurrencySymbol()}) <span className="invf-optional">(optional)</span></label>
            <Controller
              control={control}
              name="committed_amount"
              render={({ field }) => (
                <SmartAmountInput
                  value={field.value}
                  onChange={field.onChange}
                  placeholder="0.00"
                  className={cn('invf-input invf-amount-input', errors.committed_amount && 'invf-input-error')}
                />
              )}
            />
            <p className="field-hint">Total capital you have agreed to invest in this deal.</p>
            {errors.committed_amount && <p className="invf-error">{errors.committed_amount.message}</p>}
          </div>

          <div className="invf-row">
            <div className="invf-field">
              <label className="invf-label">Start date</label>
              <input aria-label="Start date" {...register('start_date')} type="date" className="invf-input" />
            </div>
            <div className="invf-field">
              <label className="invf-label">Maturity / exit date <span className="invf-optional">(optional)</span></label>
              <input aria-label="End date" {...register('end_date')} type="date" className={cn('invf-input', errors.end_date && 'invf-input-error')} />
              {errors.end_date && <p className="invf-error">{errors.end_date.message}</p>}
              <p className="field-hint">When you expect to exit or get capital back — e.g. lease end date, bond maturity, or planned sale date.</p>
            </div>
          </div>

          <div className="invf-field">
            <label className="invf-label">Current market value ({getActiveCurrencySymbol()}) <span className="invf-optional">(optional — update any time)</span></label>
            <Controller
              control={control}
              name="market_value"
              render={({ field }) => (
                <SmartAmountInput
                  value={field.value}
                  onChange={field.onChange}
                  placeholder="Current value of your investment"
                  className={cn('invf-input', errors.market_value && 'invf-input-error')}
                />
              )}
            />
            <p className="field-hint">Leave blank if unknown. You can update this later as value changes.</p>
            {errors.market_value && <p className="invf-error">{errors.market_value.message}</p>}
          </div>

          <div className="invf-field">
            <label className="invf-label">Document link <span className="invf-optional">(optional)</span></label>
            <input
              {...register('doc_link')}
              className={cn('invf-input', errors.doc_link && 'invf-input-error')}
              placeholder="Google Drive, agreement URL…"
              type="url"
            />
            {errors.doc_link && <p className="invf-error">{errors.doc_link.message}</p>}
          </div>

          <Controller
            control={control}
            name="receipt_path"
            render={({ field }) => (
              <ReceiptUploader
                entity="investments"
                value={field.value}
                onChange={field.onChange}
                disabled={isPending}
                label="Agreement / receipt"
              />
            )}
          />

          <div className="invf-field">
            <label className="invf-label">Notes <span className="invf-optional">(optional)</span></label>
            <textarea
              {...register('notes')}
              className="invf-input invf-textarea"
              placeholder="Partners, terms, conditions…"
              rows={2}
            />
          </div>

          <div className="invf-actions">
            <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
            <motion.button
              type="submit"
              className="btn-primary invf-submit"
              disabled={isPending}
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.97 }}
            >
              <AnimatePresence mode="wait">
                {isPending ? (
                  <motion.span key="spin" className="invf-spinner" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
                ) : (
                  <motion.span key="label" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    {editing ? 'Save changes' : 'Add investment'}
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
