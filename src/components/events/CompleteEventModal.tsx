import { useState } from 'react'
import { motion } from 'framer-motion'
import { X } from 'lucide-react'
import ModalPortal from '@/components/common/ModalPortal'
import { useModalA11y } from '@/hooks/useModalA11y'
import { formatDate, formatDateShort } from '@/lib/utils'
import { scaleIn } from '@/lib/animations'

interface CompleteEventModalProps {
  eventName: string
  startDate: string
  /** The planned end, when the event is being closed before it */
  plannedEndDate: string | null
  defaultEndDate: string
  latestTxnDate: string | null
  todayIso: string
  isPending: boolean
  onConfirm: (endDate: string | null) => void
  onClose: () => void
}

export default function CompleteEventModal({
  eventName, startDate, plannedEndDate, defaultEndDate, latestTxnDate, todayIso, isPending, onConfirm, onClose,
}: CompleteEventModalProps) {
  useModalA11y(onClose)
  const [endDate, setEndDate] = useState(defaultEndDate)

  return (
    <ModalPortal>
      <div className="edp-modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edp-complete-title"
          className="edp-modal-panel"
          variants={scaleIn}
          initial="initial"
          animate="animate"
          exit="exit"
        >
          <div className="edp-modal-header">
            <h2 id="edp-complete-title" className="edp-modal-title">Mark event as past</h2>
            <button type="button" aria-label="Close" className="edp-modal-close" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
          <p className="edp-modal-sub">
            When did <strong>{eventName}</strong> end? This keeps its length and daily average right.
          </p>

          <div className="edp-modal-field">
            <label className="edp-modal-label" htmlFor="edp-complete-date">End date</label>
            <input
              id="edp-complete-date"
              type="date"
              min={startDate}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="edp-input"
            />
            <div className="edp-chips">
              {todayIso >= startDate && (
                <button type="button" className="edp-chip" onClick={() => setEndDate(todayIso)}>
                  Today ({formatDate(todayIso)})
                </button>
              )}
              {latestTxnDate && latestTxnDate >= startDate && latestTxnDate !== todayIso && (
                <button type="button" className="edp-chip" onClick={() => setEndDate(latestTxnDate)}>
                  Last transaction ({formatDate(latestTxnDate)})
                </button>
              )}
            </div>
          </div>

          <div className="edp-modal-actions">
            <button type="button" className="edp-btn" disabled={isPending} onClick={() => onConfirm(null)}>
              {plannedEndDate ? `Keep ${formatDateShort(plannedEndDate)}` : 'Skip end date'}
            </button>
            <button
              type="button"
              className="btn-primary edp-modal-submit"
              disabled={isPending || !endDate || endDate < startDate}
              onClick={() => onConfirm(endDate)}
            >
              {isPending ? 'Saving…' : 'Mark as past'}
            </button>
          </div>
        </motion.div>
      </div>
    </ModalPortal>
  )
}
