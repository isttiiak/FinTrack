import { motion } from 'framer-motion'
import { fadeUp } from '@/lib/animations'
import FinancialAdvisorChat from '@/components/ai/FinancialAdvisorChat'
import './AdvisorPage.css'

export default function AdvisorPage() {
  return (
    <motion.div className="advisor-page" variants={fadeUp} initial="initial" animate="animate">
      <div className="advisor-page-inner">
        <FinancialAdvisorChat variant="page" />
      </div>
    </motion.div>
  )
}
