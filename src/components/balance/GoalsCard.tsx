import { useState } from 'react'
import { motion } from 'framer-motion'
import { CheckCircle2, Pencil, Plus, RotateCcw, ShoppingBag } from 'lucide-react'
import DeleteButton from '@/components/common/DeleteButton'
import ExpenseForm from '@/components/expenses/ExpenseForm'
import { useDeleteGoal, useFinishGoal } from '@/hooks/useGoals'
import { staggerContainer, staggerItem } from '@/lib/animations'
import type { GoalProgress, GoalsSummary } from '@/lib/goals'
import { cn, formatCurrency, formatDate, toISODateString } from '@/lib/utils'
import { useConfirmStore } from '@/stores/confirmStore'
import BalanceModal from './BalanceModal'
import GoalAmountForm from './GoalAmountForm'
import GoalForm from './GoalForm'
import './GoalsCard.css'

function paceText({ goal, pace, left, reached }: GoalProgress): string {
  if (reached) return 'Target reached'
  if (!pace) return `${formatCurrency(left)} to go`
  const by = formatDate(goal.deadline!)
  if (pace.kind === 'late') return `${formatCurrency(left)} to go, was due ${by}`
  if (pace.kind === 'soon') return `${formatCurrency(left)} to go by ${by}`
  return `Save ${formatCurrency(pace.amount)} a month to reach it by ${by}`
}

type Dialog = { kind: 'new' } | { kind: 'edit' | 'amount' | 'finish'; id: string }

interface GoalsCardProps {
  goals: GoalsSummary
  /** Free to spend now; null when no balance is tracked */
  free: number | null
}

/** What the user is saving for. Money set aside here is still part of the total. */
export default function GoalsCard({ goals, free }: GoalsCardProps) {
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [bought, setBought] = useState<{ amount: number; description: string } | null>(null)
  const { mutate: remove } = useDeleteGoal()
  const { mutateAsync: finish, isPending: finishing } = useFinishGoal()
  const confirm = useConfirmStore((s) => s.confirm)
  const { active, done } = goals
  const current = dialog && 'id' in dialog ? active.find((g) => g.goal.id === dialog.id) ?? null : null
  const close = () => setDialog(null)

  async function deleteGoal(progress: GoalProgress) {
    const ok = await confirm({
      title: 'Delete this goal?',
      description: progress.saved > 0
        ? `The ${formatCurrency(progress.saved)} set aside is free to spend again. Your total stays the same.`
        : 'Your total stays the same.',
      itemName: progress.goal.name,
      confirmLabel: 'Delete goal',
      undoable: true,
    })
    if (!ok) return
    close()
    remove(progress)
  }

  async function finishGoal(progress: GoalProgress, boughtIt: boolean) {
    try {
      await finish({ goal: progress.goal, done: true })
      close()
      if (boughtIt) setBought({ amount: progress.saved || progress.goal.target_amount, description: progress.goal.name })
    } catch {
      // useFinishGoal shows the error
    }
  }

  return (
    <section className="bal-card" aria-labelledby="balg-title">
      <h2 id="balg-title" className="bal-card-title">Savings goals</h2>
      {active.length === 0 ? (
        <p className="bal-card-desc">Optional: set money aside for something, and see what is still free to spend.</p>
      ) : (
        <motion.ul className="balg-list" variants={staggerContainer} initial="initial" animate="animate">
          {active.map((g) => (
            <motion.li key={g.goal.id} className="balg-row" variants={staggerItem}>
              <div className="balg-head">
                <span className="balg-name">{g.goal.name}</span>
                <button type="button" className="balg-edit" aria-label={`Edit ${g.goal.name}`} onClick={() => setDialog({ kind: 'edit', id: g.goal.id })}>
                  <Pencil size={13} />
                </button>
              </div>
              <div
                className="balg-bar"
                role="progressbar"
                aria-label={g.goal.name}
                aria-valuenow={g.percent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <motion.span
                  className={cn('balg-bar-fill', g.reached && 'balg-bar-reached')}
                  initial={{ width: 0 }}
                  animate={{ width: `${g.percent}%` }}
                  transition={{ duration: 0.5, ease: 'easeOut' }}
                />
              </div>
              <p className="balg-amounts">
                <strong>{formatCurrency(g.saved)}</strong> of {formatCurrency(g.goal.target_amount)}
                <span>{g.percent}%</span>
              </p>
              <p className={cn('balg-pace', g.pace?.kind === 'late' && 'bal-negative', g.reached && 'bal-positive')}>{paceText(g)}</p>
              <div className="balm-actions balg-actions">
                {g.reached && (
                  <button type="button" className="btn-primary" onClick={() => setDialog({ kind: 'finish', id: g.goal.id })}>
                    <CheckCircle2 size={14} /> Finish
                  </button>
                )}
                <button
                  type="button"
                  className="btn-ghost"
                  aria-label={`${g.saved > 0 ? 'Add or take out' : 'Set money aside'}, ${g.goal.name}`}
                  onClick={() => setDialog({ kind: 'amount', id: g.goal.id })}
                >
                  {g.saved > 0 ? 'Add or take out' : 'Set money aside'}
                </button>
              </div>
            </motion.li>
          ))}
        </motion.ul>
      )}
      <div className="balm-actions">
        <button type="button" className="btn-ghost" onClick={() => setDialog({ kind: 'new' })}><Plus size={14} /> New goal</button>
      </div>

      {done.length > 0 && (
        <details className="balg-done">
          <summary>Finished ({done.length})</summary>
          <ul>
            {done.map((g) => (
              <li key={g.goal.id}>
                <span className="balg-done-name">
                  {g.goal.name}
                  <small>{formatCurrency(g.saved)}, {formatDate(toISODateString(new Date(g.goal.completed_at!)))}</small>
                </span>
                <button
                  type="button" className="balg-edit" aria-label={`Open ${g.goal.name} again`} title="Open again" disabled={finishing}
                  onClick={() => finish({ goal: g.goal, done: false }).catch(() => {})}
                >
                  <RotateCcw size={13} />
                </button>
                <DeleteButton
                  title="Delete this goal?"
                  description="Only the goal and its history are removed. Your total stays the same."
                  itemName={g.goal.name}
                  undoable
                  onConfirm={() => remove(g)}
                />
              </li>
            ))}
          </ul>
        </details>
      )}

      {dialog?.kind === 'new' && <GoalForm current={null} onClose={close} onFinish={close} onDelete={close} />}
      {dialog?.kind === 'edit' && current && (
        <GoalForm
          current={current.goal}
          onClose={close}
          onFinish={() => setDialog({ kind: 'finish', id: current.goal.id })}
          onDelete={() => deleteGoal(current)}
        />
      )}
      {dialog?.kind === 'amount' && current && <GoalAmountForm progress={current} free={free} onClose={close} />}
      {dialog?.kind === 'finish' && current && (
        <BalanceModal
          title={`Finish ${current.goal.name}?`}
          sub={current.saved > 0 ? `The ${formatCurrency(current.saved)} will no longer be set aside.` : 'Nothing is set aside for it.'}
          onClose={close}
        >
          <div className="balf-choices">
            <button type="button" className="balf-choice" disabled={finishing} onClick={() => finishGoal(current, true)}>
              <ShoppingBag size={18} />
              <span>
                <strong>I bought it</strong>
                <small>Save it as an expense next, so your total goes down once.</small>
              </span>
            </button>
            <button type="button" className="balf-choice" disabled={finishing} onClick={() => finishGoal(current, false)}>
              <CheckCircle2 size={18} />
              <span>
                <strong>Just finish it</strong>
                <small>I already saved the expense, or I will use the money for something else.</small>
              </span>
            </button>
          </div>
        </BalanceModal>
      )}
      {bought && <ExpenseForm prefill={bought} onClose={() => setBought(null)} />}
    </section>
  )
}
