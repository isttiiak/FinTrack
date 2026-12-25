import { useForm, Controller } from 'react-hook-form'
import ModalPortal from '@/components/common/ModalPortal'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { motion, AnimatePresence } from 'framer-motion'
import { X, Check } from 'lucide-react'
import SmartAmountInput from '@/components/common/SmartAmountInput'
import { EVENT_COLORS, HEX_COLOR_RE, safeEventColor } from '@/lib/events'
import { scaleIn } from '@/lib/animations'
import { cn, toISODateString, getActiveCurrencySymbol } from '@/lib/utils'
import { useCreateEvent, useUpdateEvent } from '@/hooks/useEvents'
import { DemoBlockedError } from '@/hooks/useDemoGuard'
import { useModalA11y } from '@/hooks/useModalA11y'
import type { FinEvent } from '@/types/event.types'
import './EventForm.css'

const schema = z.object({
  name: z.string().trim().min(1, 'Event name is required').max(100, 'Name must be 100 characters or less'),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Select a valid start date'),
  end_date: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Select a valid end date')]).optional(),
  color_hex: z.string().regex(HEX_COLOR_RE, 'Select a valid color'),
  budget: z
    .number({ error: 'Enter a valid budget' })
    .positive('Budget must be positive')
    .max(9999999999.99, 'Amount exceeds maximum limit')
    .nullable()
    .optional(),
  status: z.enum(['active', 'completed']),
  description: z.string().trim().max(500, 'Notes must be 500 characters or less').optional(),
}).refine(
  (d) => !d.end_date || d.end_date >= d.start_date,
  { message: 'End date must be on or after start date', path: ['end_date'] },
)

type FormValues = z.infer<typeof schema>

interface EventFormProps {
  editing?: FinEvent | null
  onClose: () => void
  onCreated?: (event: FinEvent) => void
}

export default function EventForm({ editing, onClose, onCreated }: EventFormProps) {
  const { mutateAsync: create, isPending: creating } = useCreateEvent()
  const { mutateAsync: update, isPending: updating } = useUpdateEvent()
  const isPending = creating || updating
  useModalA11y(onClose)

  const { register, control, handleSubmit, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: editing
      ? {
          name: editing.name,
          start_date: editing.start_date,
          end_date: editing.end_date ?? '',
          color_hex: safeEventColor(editing.color_hex),
          budget: editing.budget ?? undefined,
          status: editing.status,
          description: editing.description ?? '',
        }
      : {
          name: '',
          start_date: toISODateString(new Date()),
          end_date: '',
          color_hex: EVENT_COLORS[0],
          budget: undefined,
          status: 'active',
          description: '',
        },
  })

  async function onSubmit(values: FormValues) {
    const payload = {
      name: values.name.trim(),
      start_date: values.start_date,
      end_date: values.end_date ? values.end_date : null,
      color_hex: values.color_hex,
      budget: values.budget ?? null,
      status: values.status,
      description: values.description?.trim() ? values.description.trim() : null,
    }
    try {
      if (editing) {
        await update({ id: editing.id, ...payload })
      } else {
        const created = await create(payload)
        onCreated?.(created)
      }
      onClose()
    } catch (err) {
      if (err instanceof DemoBlockedError) onClose()
    }
  }

  return (
    <ModalPortal>
    <div className="evf-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="evf-modal-title"
        className="evf-panel"
        variants={scaleIn}
        initial="initial"
        animate="animate"
        exit="exit"
      >
        <div className="evf-header">
          <h2 id="evf-modal-title" className="evf-title">
            {editing ? 'Edit event' : 'New event'}
          </h2>
          <button aria-label="Close" className="evf-close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="evf-form">
          <div className="evf-field">
            <label className="evf-label">Event name <span className="req">*</span></label>
            <input
              {...register('name')}
              type="text"
              maxLength={100}
              placeholder="e.g. Beach trip, wedding"
              className={cn('evf-input', errors.name && 'evf-input-error')}
              autoFocus
            />
            {errors.name && <p className="evf-error">{errors.name.message}</p>}
          </div>

          <div className="evf-row">
            <div className="evf-field">
              <label className="evf-label">Start date <span className="req">*</span></label>
              <input
                aria-label="Start date"
                {...register('start_date')}
                type="date"
                className={cn('evf-input', errors.start_date && 'evf-input-error')}
              />
              {errors.start_date && <p className="evf-error">{errors.start_date.message}</p>}
            </div>

            <div className="evf-field">
              <label className="evf-label">
                End date <span className="evf-optional">(optional)</span>
              </label>
              <input
                aria-label="End date"
                {...register('end_date')}
                type="date"
                className={cn('evf-input', errors.end_date && 'evf-input-error')}
              />
              {errors.end_date && <p className="evf-error">{errors.end_date.message}</p>}
            </div>
          </div>

          <div className="evf-field">
            <label className="evf-label">Color tag</label>
            <Controller
              control={control}
              name="color_hex"
              render={({ field }) => (
                <div className="evf-color-row" role="radiogroup" aria-label="Event color">
                  {EVENT_COLORS.map((hex) => {
                    const selected = field.value === hex
                    return (
                      <button
                        key={hex}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={`Color ${hex}`}
                        className={cn('evf-color-swatch', selected && 'evf-color-swatch-active')}
                        style={{ backgroundColor: hex }}
                        onClick={() => field.onChange(hex)}
                      >
                        {selected && <Check size={13} strokeWidth={3} color="#fff" />}
                      </button>
                    )
                  })}
                </div>
              )}
            />
          </div>

          <div className="evf-field">
            <label className="evf-label">
              Target budget ({getActiveCurrencySymbol()}) <span className="evf-optional">(optional)</span>
            </label>
            <Controller
              control={control}
              name="budget"
              render={({ field }) => (
                <SmartAmountInput
                  value={field.value}
                  onChange={field.onChange}
                  placeholder="Leave empty or set a target"
                  className={cn('evf-input', errors.budget && 'evf-input-error')}
                  error={!!errors.budget}
                />
              )}
            />
            {errors.budget && <p className="evf-error">{errors.budget.message}</p>}
          </div>

          {editing && (
            <div className="evf-field">
              <label className="evf-label">Status</label>
              <Controller
                control={control}
                name="status"
                render={({ field }) => (
                  <div className="evf-status-toggle">
                    {([
                      ['active', 'Ongoing'],
                      ['completed', 'Past / Completed'],
                    ] as const).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        aria-pressed={field.value === val} className={cn('evf-status-btn', field.value === val && 'evf-status-btn-active')}
                        onClick={() => field.onChange(val)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              />
            </div>
          )}

          <div className="evf-field">
            <label className="evf-label">
              Notes <span className="evf-optional">(optional)</span>
            </label>
            <input
              {...register('description')}
              type="text"
              maxLength={500}
              placeholder="e.g. Hotel, tickets, dinner"
              className={cn('evf-input', errors.description && 'evf-input-error')}
            />
            {errors.description && <p className="evf-error">{errors.description.message}</p>}
          </div>

          <div className="evf-actions">
            <button type="button" className="btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <motion.button
              type="submit"
              className="btn-primary evf-submit"
              disabled={isPending}
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.97 }}
            >
              <AnimatePresence mode="wait">
                {isPending ? (
                  <motion.span
                    key="spin"
                    className="auth-spinner"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                  />
                ) : (
                  <motion.span
                    key="label"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                  >
                    {editing ? 'Save changes' : 'Create event'}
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
