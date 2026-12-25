import { useForm, Controller } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { motion } from 'framer-motion'
import SmartAmountInput from '@/components/common/SmartAmountInput'
import { useSaveGoal } from '@/hooks/useGoals'
import { cn, getActiveCurrencySymbol, round2, toISODateString } from '@/lib/utils'
import type { SavingsGoal } from '@/types/goal.types'
import BalanceModal from './BalanceModal'

function buildSchema(current: SavingsGoal | null, today: string) {
  return z.object({
    name: z.string().trim().min(1, 'Give the goal a name').max(80, 'Keep the name under 80 characters'),
    target_amount: z.number({ error: 'Enter a valid amount' }).positive('Enter an amount above zero').max(9999999999.99, 'Amount exceeds maximum limit'),
    // A deadline that has passed may stay while something else is changed
    deadline: z.string().refine((d) => !d || d >= today || d === current?.deadline, 'Choose a date from today on'),
  })
}
type FormValues = z.infer<ReturnType<typeof buildSchema>>

interface GoalFormProps {
  /** The goal to change, or null for a new one */
  current: SavingsGoal | null
  onClose: () => void
  onFinish: () => void
  onDelete: () => void
}

export default function GoalForm({ current, onClose, onFinish, onDelete }: GoalFormProps) {
  const { mutateAsync: save, isPending } = useSaveGoal()
  const today = toISODateString(new Date())
  const { register, control, handleSubmit, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(buildSchema(current, today)),
    defaultValues: { name: current?.name ?? '', target_amount: current?.target_amount, deadline: current?.deadline ?? '' },
  })

  async function onSubmit(data: FormValues) {
    try {
      await save({ id: current?.id, name: data.name, target_amount: round2(data.target_amount), deadline: data.deadline || null })
      onClose()
    } catch {
      // useSaveGoal shows the error; keep the form open to retry
    }
  }

  return (
    <BalanceModal
      title={current ? 'Edit goal' : 'New goal'}
      sub="Money you set aside stays in your total. It is never an expense."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit(onSubmit)} className="balf-form" noValidate>
        <div className="balf-field">
          <label className="balf-label" htmlFor="balg-name">What are you saving for?</label>
          <input
            id="balg-name" placeholder="e.g. New laptop" autoFocus={!current} {...register('name')}
            className={cn('balf-input', errors.name && 'balf-input-error')}
          />
          {errors.name && <p className="balf-error">{errors.name.message}</p>}
        </div>
        <div className="balf-field">
          <label className="balf-label" htmlFor="balg-target">Target ({getActiveCurrencySymbol()})</label>
          <Controller
            control={control}
            name="target_amount"
            render={({ field }) => (
              <SmartAmountInput
                id="balg-target" value={field.value} onChange={field.onChange} placeholder="0.00"
                className={cn('balf-input balf-amount', errors.target_amount && 'balf-input-error')}
              />
            )}
          />
          {errors.target_amount && <p className="balf-error">{errors.target_amount.message}</p>}
        </div>
        <div className="balf-field">
          <label className="balf-label" htmlFor="balg-deadline">Deadline <span className="balf-optional">(optional)</span></label>
          <input
            id="balg-deadline" type="date" {...register('deadline')}
            className={cn('balf-input', errors.deadline && 'balf-input-error')}
          />
          {errors.deadline && <p className="balf-error">{errors.deadline.message}</p>}
        </div>
        {current && (
          <button type="button" className="btn-ghost balg-finish" onClick={onFinish}>Finish this goal</button>
        )}
        <div className="balf-actions">
          {current && <button type="button" className="balf-stop" onClick={onDelete}>Delete</button>}
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <motion.button type="submit" className="btn-primary balf-submit" disabled={isPending} whileTap={{ scale: 0.97 }}>
            {isPending ? <span className="balf-spinner" aria-label="Saving" /> : current ? 'Save goal' : 'Add goal'}
          </motion.button>
        </div>
      </form>
    </BalanceModal>
  )
}
