import { useState } from 'react'
import { useForm, Controller } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { motion } from 'framer-motion'
import { ArrowDownLeft, PiggyBank } from 'lucide-react'
import PaymentMethodPicker from '@/components/common/PaymentMethodPicker'
import SmartAmountInput from '@/components/common/SmartAmountInput'
import { useCreateBalanceEntry } from '@/hooks/useBalance'
import { useIsExpensesOnly } from '@/hooks/useTrackingMode'
import { cn, formatCurrency, getActiveCurrencySymbol, round2, toISODateString } from '@/lib/utils'
import type { BalanceSummary } from '@/lib/balance'
import BalanceModal from './BalanceModal'

export type BalanceFormMode = 'start' | 'set' | 'add'

const COPY: Record<BalanceFormMode, { title: string; sub: string; submit: string }> = {
  start: { title: 'Set your balance', sub: 'Add up your cash, wallets and bank. A rough number is fine, you can update it any time.', submit: 'Start tracking' },
  set: { title: 'Update balance', sub: 'Enter what you really have now. The difference is kept in the history.', submit: 'Update balance' },
  add: { title: 'Add money', sub: 'For money you already had. It will not show up as income.', submit: 'Add money' },
}

function buildSchema(mode: BalanceFormMode, minDate: string | null, today: string) {
  const amount = z.number({ error: 'Enter a valid amount' }).max(9999999999.99, 'Amount exceeds maximum limit')
  return z.object({
    amount: mode === 'add' ? amount.positive('Enter an amount above zero') : amount.min(0, 'The balance cannot be below zero'),
    entry_date: z.string().min(1, 'Select a date')
      .refine((d) => d <= today, 'The date cannot be in the future')
      .refine((d) => !minDate || d >= minDate, 'Choose a date after your last balance update'),
    note: z.string().max(200, 'Keep the note under 200 characters').optional(),
  })
}
type FormValues = z.infer<ReturnType<typeof buildSchema>>

interface BalanceFormProps {
  mode: BalanceFormMode
  summary: BalanceSummary | null
  /** Ask which method added money is in; only useful once the total is split */
  askMethod?: boolean
  onClose: () => void
  /** Money added turned out to be new income, which belongs in Expenses */
  onIncome: () => void
}

export default function BalanceForm({ mode, summary, askMethod = false, onClose, onIncome }: BalanceFormProps) {
  const isExpensesOnly = useIsExpensesOnly()
  const [asking, setAsking] = useState(mode === 'add' && !isExpensesOnly)
  const [method, setMethod] = useState<string | undefined>()
  const [account, setAccount] = useState<string | undefined>()
  const { mutateAsync: create, isPending } = useCreateBalanceEntry()
  const today = toISODateString(new Date())
  const minDate = mode === 'add' ? summary?.setOn ?? null : null

  const { register, control, handleSubmit, watch, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(buildSchema(mode, minDate, today)),
    defaultValues: { entry_date: today, note: '' },
  })
  const amount = watch('amount')
  const difference = mode === 'set' && summary && typeof amount === 'number' ? round2(amount - summary.balance) : null

  async function onSubmit(data: FormValues) {
    try {
      await create({
        kind: mode === 'add' ? 'add' : 'set',
        amount: round2(data.amount),
        entry_date: data.entry_date,
        note: data.note?.trim() || null,
        // Left out otherwise: databases without 035 don't have these columns
        ...(mode === 'add' && method ? { payment_method: method, account: account ?? null } : {}),
      })
      onClose()
    } catch {
      // useCreateBalanceEntry shows the error; keep the form open to retry
    }
  }

  return (
    <BalanceModal
      title={asking ? 'Is this new income?' : COPY[mode].title}
      sub={asking ? 'So it is counted once, in the right place.' : COPY[mode].sub}
      onClose={onClose}
    >
      {asking ? (
        <div className="balf-choices">
          <button type="button" className="balf-choice" onClick={onIncome}>
            <ArrowDownLeft size={18} />
            <span>
              <strong>Yes, new income</strong>
              <small>Salary, a gift, a sale. Saved as income and added to your balance.</small>
            </span>
          </button>
          <button type="button" className="balf-choice" onClick={() => setAsking(false)}>
            <PiggyBank size={18} />
            <span>
              <strong>No, I already had it</strong>
              <small>Savings or cash you had not counted yet. Only your balance changes.</small>
            </span>
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="balf-form" noValidate>
          <div className="balf-field">
            <label className="balf-label" htmlFor="balf-amount">
              {mode === 'add' ? 'Amount' : 'What you have now'} ({getActiveCurrencySymbol()})
            </label>
            <Controller
              control={control}
              name="amount"
              render={({ field }) => (
                <SmartAmountInput
                  id="balf-amount"
                  value={field.value}
                  onChange={field.onChange}
                  placeholder="0.00"
                  className={cn('balf-input balf-amount', errors.amount && 'balf-input-error')}
                  autoFocus
                />
              )}
            />
            {errors.amount && <p className="balf-error">{errors.amount.message}</p>}
            {difference !== null && (
              <p className="balf-hint">
                {difference === 0
                  ? 'Same as the app has. Nothing is missing.'
                  : `${formatCurrency(Math.abs(difference))} ${difference > 0 ? 'more' : 'less'} than the ${formatCurrency(summary!.balance)} in the app.`}
              </p>
            )}
          </div>

          {mode !== 'set' && (
            <div className="balf-field">
              <label className="balf-label" htmlFor="balf-date">{mode === 'start' ? 'Count from' : 'Date'}</label>
              <input
                id="balf-date"
                {...register('entry_date')}
                type="date"
                max={today}
                min={minDate ?? undefined}
                className={cn('balf-input', errors.entry_date && 'balf-input-error')}
              />
              {errors.entry_date && <p className="balf-error">{errors.entry_date.message}</p>}
              {mode === 'start' && <p className="balf-hint">Entries before this date do not change your balance.</p>}
            </div>
          )}

          {mode === 'add' && askMethod && (
            <div className="balf-field">
              <PaymentMethodPicker
                label="Where is it?"
                direction="in"
                method={method}
                account={account}
                onMethodChange={setMethod}
                onAccountChange={setAccount}
              />
            </div>
          )}

          <div className="balf-field">
            <label className="balf-label" htmlFor="balf-note">Note <span className="balf-optional">(optional)</span></label>
            <input
              id="balf-note"
              {...register('note')}
              className={cn('balf-input', errors.note && 'balf-input-error')}
              placeholder={mode === 'add' ? 'e.g. Savings from the drawer' : 'e.g. Counted cash and bKash'}
            />
            {errors.note && <p className="balf-error">{errors.note.message}</p>}
          </div>

          <div className="balf-actions">
            <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
            <motion.button type="submit" className="btn-primary balf-submit" disabled={isPending} whileTap={{ scale: 0.97 }}>
              {isPending ? <span className="balf-spinner" aria-label="Saving" /> : COPY[mode].submit}
            </motion.button>
          </div>
        </form>
      )}
    </BalanceModal>
  )
}
