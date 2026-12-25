import { useMemo } from 'react'
import { Link2, Receipt } from 'lucide-react'
import EmptyState from '@/components/common/EmptyState'
import SearchToggle from '@/components/common/SearchToggle'
import SelectDropdown from '@/components/common/SelectDropdown'
import ExpenseList, { type ExpenseSort } from '@/components/expenses/ExpenseList'
import { formatCurrency, round2 } from '@/lib/utils'
import type { TxnType } from '@/lib/constants'
import type { Transaction } from '@/types/expense.types'
import { DEFAULT_TXN_VIEW, type EventTxnView } from './eventTxnView'

interface EventTransactionsTabProps {
  transactions: Transaction[]
  view: EventTxnView
  onViewChange: (view: EventTxnView) => void
  onEditTxn: (txn: Transaction) => void
  onLink: () => void
}

const SORT_OPTIONS: Array<{ value: ExpenseSort; label: string }> = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'highest', label: 'Highest amount' },
  { value: 'lowest', label: 'Lowest amount' },
]

const TYPE_OPTIONS: Array<{ value: TxnType | 'All'; label: string }> = [
  { value: 'All', label: 'All' },
  { value: 'Expense', label: 'Expenses' },
  { value: 'Income', label: 'Contributions' },
]

const categoryOf = (t: Transaction) => t.category?.name ?? 'General'

export default function EventTransactionsTab({ transactions, view, onViewChange, onEditTxn, onLink }: EventTransactionsTabProps) {
  const categories = useMemo(
    () => Array.from(new Set(transactions.map(categoryOf))).sort((a, b) => a.localeCompare(b)),
    [transactions],
  )
  const hasIncome = transactions.some((t) => t.type === 'Income')
  // A filter whose last transaction is gone must not hide the rest
  const type = hasIncome ? view.type : 'All'
  const category = categories.includes(view.category) ? view.category : 'All'

  const filtered = useMemo(() => {
    const q = view.search.trim().toLowerCase()
    return transactions.filter((t) => {
      if (type !== 'All' && t.type !== type) return false
      if (category !== 'All' && categoryOf(t) !== category) return false
      if (!q) return true
      return [t.description, categoryOf(t), t.payment_method, String(t.amount)]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [transactions, type, category, view.search])

  const isFiltered = type !== 'All' || category !== 'All' || view.search.trim() !== ''
  const sumOf = (kind: TxnType) =>
    filtered.reduce((sum, t) => (t.type === kind ? round2(sum + Number(t.amount)) : sum), 0)
  const spent = sumOf('Expense')
  const received = sumOf('Income')

  return (
    <div className="edp-stack">
      <div className="edp-toolbar">
        {hasIncome && (
          <div className="edp-chips">
            {TYPE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={type === opt.value}
                className={`edp-chip${type === opt.value ? ' edp-chip-active' : ''}`}
                onClick={() => onViewChange({ ...view, type: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
        {categories.length > 1 && (
          <SelectDropdown
            ariaLabel="Filter by category"
            className="edp-select"
            value={category}
            onChange={(value) => onViewChange({ ...view, category: value })}
            options={[{ value: 'All', label: 'All categories' }, ...categories.map((c) => ({ value: c, label: c }))]}
          />
        )}
        <SelectDropdown
          ariaLabel="Sort transactions"
          className="edp-select"
          value={view.sort}
          onChange={(value) => onViewChange({ ...view, sort: value as ExpenseSort })}
          options={SORT_OPTIONS}
        />
        <SearchToggle
          value={view.search}
          onChange={(search) => onViewChange({ ...view, search })}
          placeholder="Search transactions…"
        />
      </div>

      <div className="edp-count-row">
        <span>
          {isFiltered ? `${filtered.length} of ${transactions.length}` : transactions.length}{' '}
          {transactions.length === 1 ? 'transaction' : 'transactions'}
          {spent > 0 && ` · ${formatCurrency(spent)} spent`}
          {received > 0 && ` · ${formatCurrency(received)} contributed`}
          {isFiltered && (
            <>
              {' '}
              <button type="button" className="edp-link" onClick={() => onViewChange({ ...DEFAULT_TXN_VIEW, sort: view.sort })}>
                Clear filters
              </button>
            </>
          )}
        </span>
        <button type="button" className="edp-btn" onClick={onLink}>
          <Link2 size={14} /> Link existing
        </button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Receipt size={40} />}
          title="No matching transactions"
          description="Nothing in this event matches your search or filters."
        />
      ) : (
        <ExpenseList transactions={filtered} onEdit={onEditTxn} sort={view.sort} insideEvent />
      )}
    </div>
  )
}
