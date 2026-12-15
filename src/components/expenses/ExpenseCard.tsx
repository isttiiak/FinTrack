import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { motion, AnimatePresence } from 'framer-motion'
import { Edit2, CalendarDays } from 'lucide-react'
import DeleteButton from '@/components/common/DeleteButton'
import { ReceiptBadge } from '@/components/common/ReceiptUploader'
import type { Transaction } from '@/types/expense.types'
import { formatCurrency } from '@/lib/utils'
import { useDeleteExpense } from '@/hooks/useExpenses'
import { formatPaymentMethod } from '@/lib/region'

interface ExpenseCardProps {
  txn: Transaction
  onEdit: (txn: Transaction) => void
}

const CATEGORY_ICON_MAP: Record<string, string> = {
  Food: '🍚', Restaurants: '🍽️', Coffee: '☕', Fruits: '🍎', 'Dry Food': '🛒',
  Chicken: '🍗', 'Rickshaw Fare': '🛺', 'Ricksha Fare': '🛺', 'Bus Fare': '🚌', 'Uber/Pathao': '🛵',
  'Phone Bill': '📱', 'Internet Bill': '🌐', Laundry: '👕', Medical: '💊',
  Entertainment: '🎬', Education: '📚', Shopping: '🛍️', Fragrance: '🌸',
  Treats: '🍭', Donate: '❤️', Gift: '🎁', Others: '📌', 'Cashout Charge': '💸',
  Salary: '💰', Savings: '🏦', Business: '💼', 'Gift Received': '🎀',
}

export default function ExpenseCard({ txn, onEdit }: ExpenseCardProps) {
  const navigate = useNavigate()
  const [showActions, setShowActions] = useState(false)
  const { mutate: deleteExpense } = useDeleteExpense()

  const isQuickEventTxn = !txn.category && Boolean(txn.event)
  const catName = txn.category?.name ?? txn.event?.name ?? 'Uncategorised'
  const icon = CATEGORY_ICON_MAP[catName] ?? '📌'
  const isIncome = txn.type === 'Income'

  function handleDelete() {
    deleteExpense(txn.id)
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -60, transition: { duration: 0.25 } }}
      className="expense-card"
      onHoverStart={() => setShowActions(true)}
      onHoverEnd={() => setShowActions(false)}
      onTouchStart={(e) => {
        if ((e.target as HTMLElement).closest('.expense-card-actions')) return
        setShowActions((v) => !v)
      }}
    >
          <div
            className="expense-card-icon"
            style={
              isQuickEventTxn && txn.event
                ? { backgroundColor: `${txn.event.color_hex}18`, color: txn.event.color_hex }
                : undefined
            }
          >
            {isQuickEventTxn ? <CalendarDays size={18} /> : icon}
          </div>

          <div className="expense-card-body">
            <div className="expense-card-name">{catName}</div>
            {txn.description && (
              <div className="expense-card-desc">{txn.description}</div>
            )}
            {(txn.payment_method || txn.event || txn.receipt_path) && (
              <div className="expense-card-chips">
                {txn.payment_method && (
                  <span className="expense-card-method-chip">{formatPaymentMethod(txn.payment_method)}</span>
                )}
                {txn.event && (
                  <button
                    type="button"
                    className="expense-card-event-chip"
                    style={{
                      borderColor: `${txn.event.color_hex}55`,
                      backgroundColor: `${txn.event.color_hex}18`,
                      color: txn.event.color_hex,
                    }}
                    onClick={(e) => {
                      e.stopPropagation()
                      navigate({ to: '/events/$eventId', params: { eventId: txn.event!.id } })
                    }}
                    title={`View event: ${txn.event.name}`}
                  >
                    <span className="expense-card-event-dot" style={{ backgroundColor: txn.event.color_hex }} />
                    {txn.event.name}
                  </button>
                )}
                {txn.receipt_path && <ReceiptBadge path={txn.receipt_path} />}
              </div>
            )}
          </div>

          <div className="expense-card-right">
            <div className={`expense-card-amount ${isIncome ? 'expense-amount-income' : 'expense-amount-expense'}`}>
              {isIncome ? '+' : '-'}{formatCurrency(txn.amount)}
            </div>

            <AnimatePresence>
              {showActions && (
                <motion.div
                  className="expense-card-actions"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ duration: 0.1 }}
                >
                  <button
                    className="expense-action-btn expense-action-edit edit-btn-purple"
                    onClick={() => onEdit(txn)}
                  >
                    <Edit2 size={13} /> Edit
                  </button>
                  <DeleteButton onConfirm={handleDelete} iconSize={13} />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
    </motion.div>
  )
}

