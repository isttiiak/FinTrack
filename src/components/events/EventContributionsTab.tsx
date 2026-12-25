import { HandCoins, Plus } from 'lucide-react'
import EmptyState from '@/components/common/EmptyState'
import ExpenseList from '@/components/expenses/ExpenseList'
import type { EventSummary } from '@/lib/events'
import { formatCurrency } from '@/lib/utils'
import type { Transaction } from '@/types/expense.types'

interface EventContributionsTabProps {
  summary: EventSummary
  transactions: Transaction[]
  /** Missing when the account only tracks expenses */
  onAdd?: () => void
  onEditTxn: (txn: Transaction) => void
}

export default function EventContributionsTab({ summary, transactions, onAdd, onEditTxn }: EventContributionsTabProps) {
  const contributions = transactions.filter((t) => t.type === 'Income')
  const addButton = onAdd && (
    <button type="button" className="edp-btn" onClick={onAdd}>
      <Plus size={14} /> Add contribution
    </button>
  )

  return (
    <div className="edp-stack">
      <section className="edp-card">
        <div className="edp-card-head">
          <h2 className="edp-card-title">Money others put in</h2>
          {contributions.length > 0 && addButton}
        </div>
        <p className="edp-explain">
          Record a contribution when someone gives you money for this event, such as a friend paying their share or a cash
          gift. It is saved as income and lowers your own cost. Your budget still counts everything that was spent.
        </p>
        {contributions.length > 0 && (
          <div className="edp-sum">
            <div>
              <div className="edp-label">Total spent</div>
              <div className="edp-tile-value">{formatCurrency(summary.totalSpent)}</div>
            </div>
            <span className="edp-sum-sign" aria-hidden="true">−</span>
            <div>
              <div className="edp-label">Contributed</div>
              <div className="edp-tile-value">{formatCurrency(summary.totalIncome)}</div>
            </div>
            <span className="edp-sum-sign" aria-hidden="true">=</span>
            <div>
              <div className="edp-label">{summary.netSpent < 0 ? 'Left over' : 'Your cost'}</div>
              <div className="edp-tile-value">{formatCurrency(Math.abs(summary.netSpent))}</div>
            </div>
          </div>
        )}
      </section>

      {contributions.length > 0 ? (
        <ExpenseList transactions={contributions} onEdit={onEditTxn} insideEvent />
      ) : (
        <EmptyState
          icon={<HandCoins size={40} />}
          title="No contributions yet"
          description="If you are paying for everything yourself, you can ignore this tab."
          action={addButton}
        />
      )}
    </div>
  )
}
