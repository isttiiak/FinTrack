import type { ReactNode } from 'react'
import { motion } from 'framer-motion'
import { X } from 'lucide-react'
import ModalPortal from '@/components/common/ModalPortal'
import { useModalA11y } from '@/hooks/useModalA11y'
import { scaleIn } from '@/lib/animations'
import './BalanceForm.css'

interface BalanceModalProps {
  title: string
  sub: string
  onClose: () => void
  children: ReactNode
}

/** The dialog around every balance form; on phones it is a bottom sheet. */
export default function BalanceModal({ title, sub, onClose, children }: BalanceModalProps) {
  useModalA11y(onClose)
  return (
    <ModalPortal>
      <div className="balf-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="balf-title"
          className="balf-panel"
          variants={scaleIn}
          initial="initial"
          animate="animate"
        >
          <div className="balf-header">
            <div>
              <h2 id="balf-title" className="balf-title">{title}</h2>
              <p className="balf-sub">{sub}</p>
            </div>
            <button type="button" aria-label="Close" className="balf-close" onClick={onClose}><X size={18} /></button>
          </div>
          {children}
        </motion.div>
      </div>
    </ModalPortal>
  )
}
