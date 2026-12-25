import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { motion } from 'framer-motion'
import { ChevronRight, Landmark, X } from 'lucide-react'
import { staggerItem } from '@/lib/animations'
import { formatCurrency, round2 } from '@/lib/utils'
import { useGoals } from '@/hooks/useGoals'
import type { useBalance } from '@/hooks/useBalance'
import './BalanceCard.css'

const DISMISSED_KEY = 'pencekeep_balance_prompt_dismissed'

function wasDismissed() {
  try {
    return localStorage.getItem(DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

/** The Dashboard's total, or a small invitation to set one up. */
export default function BalanceCard({ balance }: { balance: ReturnType<typeof useBalance> }) {
  const [dismissed, setDismissed] = useState(wasDismissed)
  const { summary, tracking, available, isLoading, isError } = balance
  const setAside = useGoals({ enabled: tracking }).summary?.setAside ?? 0

  function dismiss() {
    setDismissed(true)
    try {
      localStorage.setItem(DISMISSED_KEY, '1')
    } catch {
      // Storage is blocked: it is hidden until the next visit
    }
  }

  if (!available || isError) return null

  if (tracking) {
    const negative = (summary?.balance ?? 0) < 0
    return (
      <motion.div className={`dash-kpi ${negative ? 'dash-kpi-coral' : 'dash-kpi-teal'} balc-card`} variants={staggerItem} whileHover={{ scale: 1.02 }}>
        <div className="dash-kpi-icon"><Landmark size={17} /></div>
        <div className="dash-kpi-label">Total balance</div>
        <div className="dash-kpi-value">
          {summary ? formatCurrency(summary.balance) : <span className="dash-kpi-skeleton" />}
        </div>
        {summary && setAside > 0 && (
          <div className="balc-free">{formatCurrency(round2(summary.balance - setAside))} free to spend</div>
        )}
        <Link to="/balance" className="dash-kpi-delta dash-delta-neutral balc-link">
          See history <ChevronRight size={12} />
        </Link>
      </motion.div>
    )
  }

  if (isLoading || dismissed) return null

  return (
    <motion.div className="balc-prompt" variants={staggerItem}>
      <Landmark size={18} />
      <p>Want to see what you have left? Enter your balance once and it follows your entries.</p>
      <Link to="/balance" className="balc-prompt-link">Set it up</Link>
      <button type="button" aria-label="Dismiss" onClick={dismiss}><X size={15} /></button>
    </motion.div>
  )
}
