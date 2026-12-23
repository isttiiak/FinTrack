import { useState } from 'react'
import ModalPortal from '@/components/common/ModalPortal'
import { motion } from 'framer-motion'
import { FileEdit, X } from 'lucide-react'
import { scaleIn } from '@/lib/animations'
import { formatMoney } from '@/lib/household'
import { useRequestExpenseEdit } from '@/hooks/useHousehold'
import { useModalA11y } from '@/hooks/useModalA11y'
import { DemoBlockedError } from '@/hooks/useDemoGuard'
import type { Household, SharedExpense } from '@/types/household.types'

interface EditRequestModalProps {
  household: Household
  expense: SharedExpense
  onClose: () => void
}

export default function EditRequestModal({
  household,
  expense,
  onClose,
}: EditRequestModalProps) {
  useModalA11y(onClose)
  const { mutateAsync: requestEdit, isPending } = useRequestExpenseEdit()
  const [reason, setReason] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const error = !reason.trim() ? 'Explain what needs to be changed' : ''

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    if (error) return
    try {
      await requestEdit({
        household_id: household.id,
        expense_id: expense.id,
        reason: reason.trim(),
      })
      onClose()
    } catch (err) {
      if (err instanceof DemoBlockedError) onClose()
    }
  }

  return (
    <ModalPortal>
    <div className="hh-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div
        className="hh-modal"
        variants={scaleIn}
        initial="initial"
        animate="animate"
        exit="exit"
        role="dialog"
        aria-modal="true"
        aria-label="Request expense edit"
      >
        <div className="hh-modal-head">
          <h2 className="hh-modal-title">
            <FileEdit size={16} style={{ marginRight: 7 }} /> Request edit approval
          </h2>
          <button type="button" className="hh-close" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form className="hh-form" onSubmit={handleSubmit}>
          <div className="hh-context-card">
            <div className="hh-context-row">
              <strong>{expense.description}</strong>
              <strong>{formatMoney(expense.amount, household.currency)}</strong>
            </div>
            <span className="hh-note">
              The 7-minute self-edit window has expired. Once an admin approves your request, you’ll get a fresh 7-minute window to update this expense.
            </span>
          </div>

          <div className="hh-field">
            <label className="hh-label" htmlFor="er-reason">What needs to be changed?</label>
            <textarea
              id="er-reason"
              className="hh-input"
              rows={3}
              placeholder="e.g. Entered £30 instead of £34.50 from the receipt"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
              autoFocus
            />
          </div>

          {submitted && error && <p className="hh-error">{error}</p>}

          <div className="hh-actions">
            <button type="button" className="hh-ghost-btn" onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={isPending}>
              {isPending ? 'Sending…' : 'Send edit request'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
    </ModalPortal>
  )
}
