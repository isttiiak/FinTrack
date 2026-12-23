import { motion } from 'framer-motion'
import { useNavigate } from '@tanstack/react-router'
import ModalPortal from '@/components/common/ModalPortal'
import { useModalA11y } from '@/hooks/useModalA11y'
import { useUIStore } from '@/stores/uiStore'
import FinancialAdvisorChat from './FinancialAdvisorChat'
import './GlobalAdvisorDrawer.css'

export default function GlobalAdvisorDrawer() {
  const navigate = useNavigate()
  const setAdvisorOpen = useUIStore((s) => s.setAdvisorOpen)
  const close = () => setAdvisorOpen(false)
  useModalA11y(close)

  function handleExpand() {
    close()
    navigate({ to: '/advisor' })
  }

  return (
    <ModalPortal>
      <motion.div
        className="gad-overlay"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16 }}
        onClick={(e) => e.target === e.currentTarget && close()}
      >
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="AI Financial Advisor"
          className="gad-panel"
          initial={{ x: '100%' }}
          animate={{ x: 0 }}
          exit={{ x: '100%' }}
          transition={{ type: 'spring', damping: 32, stiffness: 320 }}
        >
          <FinancialAdvisorChat variant="drawer" onClose={close} onExpand={handleExpand} />
        </motion.div>
      </motion.div>
    </ModalPortal>
  )
}
