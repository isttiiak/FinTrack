import { useMemo } from 'react'
import { useForm, Controller } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { motion } from 'framer-motion'
import SmartAmountInput from '@/components/common/SmartAmountInput'
import { useMoveMoney } from '@/hooks/useBalance'
import type { MethodAmount } from '@/lib/balance'
import { getBankAccounts, getMfsProviders } from '@/lib/paymentMethodPrefs'
import { buildPaymentOptions } from '@/lib/paymentSource'
import { cn, formatCurrency, getActiveCurrencySymbol, round2, toISODateString } from '@/lib/utils'
import BalanceModal from './BalanceModal'

function buildSchema(followed: Map<string, MethodAmount>, today: string) {
  const amount = z.number({ error: 'Enter a valid amount' }).max(9999999999.99, 'Amount exceeds maximum limit')
  return z.object({
    from: z.string(),
    to: z.string(),
    amount: amount.positive('Enter an amount above zero'),
    fee: amount.min(0, 'The fee cannot be below zero').optional(),
    entry_date: z.string().min(1, 'Select a date').refine((d) => d <= today, 'The date cannot be in the future'),
    note: z.string().max(200, 'Keep the note under 200 characters').optional(),
  })
    .refine((d) => d.from !== d.to, { path: ['to'], message: 'Choose two different methods' })
    // Before that date the move would change nothing
    .refine((d) => [d.from, d.to].every((k) => (followed.get(k)?.setOn ?? '') <= d.entry_date), {
      path: ['entry_date'], message: 'Choose a date after you last entered these amounts',
    })
}
type FormValues = z.infer<ReturnType<typeof buildSchema>>

/** Moves money between two methods, such as a cash out. Only the fee is spending. */
export default function MoveForm({ methods, onClose }: { methods: MethodAmount[]; onClose: () => void }) {
  const { mutateAsync: move, isPending } = useMoveMoney()
  const today = toISODateString(new Date())
  const followed = useMemo(() => new Map(methods.map((m) => [m.option.key, m])), [methods])
  const options = useMemo(
    () => buildPaymentOptions(getMfsProviders(), getBankAccounts(), methods.map((m) => m.option)),
    [methods],
  )
  // Most often a cash out, or a top-up when only cash is followed
  const from = methods.find((m) => m.option.key !== 'cash')?.option.key ?? 'cash'
  const to = from === 'cash' ? options.find((o) => o.key !== 'cash')?.key ?? 'cash' : 'cash'

  const { register, control, handleSubmit, watch, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(buildSchema(followed, today)),
    defaultValues: { from, to, entry_date: today, note: '' },
  })
  const source = followed.get(watch('from'))

  async function onSubmit(data: FormValues) {
    try {
      await move({
        from: options.find((o) => o.key === data.from)!,
        to: options.find((o) => o.key === data.to)!,
        amount: round2(data.amount),
        fee: round2(data.fee ?? 0),
        date: data.entry_date,
        note: data.note?.trim() || null,
      })
      onClose()
    } catch {
      // useMoveMoney shows the error; keep the form open to retry
    }
  }

  const select = (name: 'from' | 'to', label: string) => (
    <div className="balf-field">
      <label className="balf-label" htmlFor={`balf-${name}`}>{label}</label>
      <select id={`balf-${name}`} {...register(name)} className={cn('balf-input', errors[name] && 'balf-input-error')}>
        {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
      </select>
    </div>
  )

  return (
    <BalanceModal title="Move money" sub="Between your own methods, such as a cash out. Your total stays the same." onClose={onClose}>
      <form onSubmit={handleSubmit(onSubmit)} className="balf-form" noValidate>
        <div>
          <div className="balf-pair">
            {select('from', 'From')}
            {select('to', 'To')}
          </div>
          {errors.to && <p className="balf-error">{errors.to.message}</p>}
          {source && <p className="balf-hint">{source.option.label} has {formatCurrency(source.amount)}.</p>}
        </div>

        <div className="balf-field">
          <label className="balf-label" htmlFor="balf-move-amount">Amount ({getActiveCurrencySymbol()})</label>
          <Controller
            control={control}
            name="amount"
            render={({ field }) => (
              <SmartAmountInput
                id="balf-move-amount" value={field.value} onChange={field.onChange} placeholder="0.00" autoFocus
                className={cn('balf-input balf-amount', errors.amount && 'balf-input-error')}
              />
            )}
          />
          {errors.amount && <p className="balf-error">{errors.amount.message}</p>}
        </div>

        <div className="balf-pair balf-pair-date">
          <div className="balf-field">
            <label className="balf-label" htmlFor="balf-fee">Fee <span className="balf-optional">(optional)</span></label>
            <Controller
              control={control}
              name="fee"
              render={({ field }) => (
                <SmartAmountInput
                  id="balf-fee" value={field.value} onChange={field.onChange} placeholder="0.00"
                  className={cn('balf-input', errors.fee && 'balf-input-error')}
                />
              )}
            />
            {errors.fee && <p className="balf-error">{errors.fee.message}</p>}
          </div>
          <div className="balf-field">
            <label className="balf-label" htmlFor="balf-move-date">Date</label>
            <input
              id="balf-move-date" type="date" max={today} {...register('entry_date')}
              className={cn('balf-input', errors.entry_date && 'balf-input-error')}
            />
          </div>
        </div>
        {errors.entry_date && <p className="balf-error">{errors.entry_date.message}</p>}
        <p className="balf-hint">A fee is saved as an expense, paid from the first method.</p>

        <div className="balf-field">
          <label className="balf-label" htmlFor="balf-move-note">Note <span className="balf-optional">(optional)</span></label>
          <input id="balf-move-note" {...register('note')} className={cn('balf-input', errors.note && 'balf-input-error')} />
          {errors.note && <p className="balf-error">{errors.note.message}</p>}
        </div>

        <div className="balf-actions">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <motion.button type="submit" className="btn-primary balf-submit" disabled={isPending} whileTap={{ scale: 0.97 }}>
            {isPending ? <span className="balf-spinner" aria-label="Saving" /> : 'Move money'}
          </motion.button>
        </div>
      </form>
    </BalanceModal>
  )
}
