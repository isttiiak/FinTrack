import { useState } from 'react'
import { motion } from 'framer-motion'
import SmartAmountInput from '@/components/common/SmartAmountInput'
import { useAddToGoal } from '@/hooks/useGoals'
import type { GoalProgress } from '@/lib/goals'
import { cn, formatCurrency, formatDate, getActiveCurrencySymbol, round2 } from '@/lib/utils'
import BalanceModal from './BalanceModal'

const MAX_AMOUNT = 9999999999.99

interface GoalAmountFormProps {
  progress: GoalProgress
  /** Free to spend now; null when no balance is tracked */
  free: number | null
  onClose: () => void
}

/** Sets money aside for a goal or takes it out. The total itself never changes here. */
export default function GoalAmountForm({ progress, free, onClose }: GoalAmountFormProps) {
  const { goal, entries, saved, left } = progress
  const [out, setOut] = useState(false)
  const [amount, setAmount] = useState<number | undefined>()
  const [error, setError] = useState<string>()
  const { mutateAsync: add, isPending } = useAddToGoal()

  const freeAfter = free === null || !amount || amount < 0 || (out && amount > saved) ? null : round2(free + (out ? amount : -amount))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const value = round2(amount ?? 0)
    const problem = amount === undefined ? 'Enter a valid amount'
      : value <= 0 ? 'Enter an amount above zero'
      : value > MAX_AMOUNT ? 'Amount exceeds maximum limit'
      : out && value > saved ? `This goal holds ${formatCurrency(saved)}` : undefined
    setError(problem)
    if (problem) return
    try {
      await add({ goalId: goal.id, amount: out ? -value : value })
      onClose()
    } catch {
      // useAddToGoal shows the error; keep the form open to retry
    }
  }

  return (
    <BalanceModal
      title={goal.name}
      sub={`${formatCurrency(saved)} set aside, ${left > 0 ? `${formatCurrency(left)} to go` : 'target reached'}. Your total stays the same.`}
      onClose={onClose}
    >
      <form onSubmit={submit} className="balf-form" noValidate>
        {saved > 0 && (
          <div className="balg-toggle" role="group" aria-label="Direction">
            {[false, true].map((o) => (
              <button
                key={String(o)}
                type="button"
                aria-pressed={out === o}
                className={cn('bal-filter-btn', out === o && 'bal-filter-btn-active')}
                onClick={() => { setOut(o); setError(undefined) }}
              >
                {o ? 'Take out' : 'Add'}
              </button>
            ))}
          </div>
        )}
        <div className="balf-field">
          <label className="balf-label" htmlFor="balg-amount">Amount ({getActiveCurrencySymbol()})</label>
          <SmartAmountInput
            id="balg-amount" value={amount} onChange={setAmount} placeholder="0.00" autoFocus
            className={cn('balf-input balf-amount', error && 'balf-input-error')}
          />
          {error && <p className="balf-error">{error}</p>}
          {freeAfter !== null && (
            <p className="balf-hint">
              {freeAfter < 0
                ? `Your goals would hold ${formatCurrency(-freeAfter)} more than you have.`
                : `Free to spend after this: ${formatCurrency(freeAfter)}.`}
            </p>
          )}
        </div>
        <div className="balf-actions">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <motion.button type="submit" className="btn-primary balf-submit" disabled={isPending} whileTap={{ scale: 0.97 }}>
            {isPending ? <span className="balf-spinner" aria-label="Saving" /> : out ? 'Take out' : 'Set aside'}
          </motion.button>
        </div>
      </form>
      {entries.length > 0 && (
        <ul className="balg-entries" aria-label="Goal history">
          {entries.map((e) => (
            <li key={e.id}>
              <span>{formatDate(e.entry_date)}</span>
              <span className={e.amount > 0 ? 'bal-positive' : 'bal-negative'}>
                {e.amount > 0 ? '+' : '−'}{formatCurrency(Math.abs(e.amount))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </BalanceModal>
  )
}
