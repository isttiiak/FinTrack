import { useState, useMemo, useEffect } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { motion, AnimatePresence } from 'framer-motion'
import { Plus, Receipt, Filter, X, CalendarRange, CalendarDays, CheckSquare } from 'lucide-react'
import { useExpenses } from '@/hooks/useExpenses'
import { useEvents } from '@/hooks/useEvents'
import { useBudgets } from '@/hooks/useBudgets'
import { useCategories } from '@/hooks/useCategories'
import { useNoSpendStreak } from '@/hooks/useNoSpendStreak'
import { splitMonthlySpend, safeEventColor } from '@/lib/events'
import ExpenseList, { type ExpenseSort } from '@/components/expenses/ExpenseList'
import ExpenseForm from '@/components/expenses/ExpenseForm'
import BudgetIndicator from '@/components/expenses/BudgetIndicator'
import BulkEditBar from '@/components/expenses/BulkEditBar'
import QuickAddFAB from '@/components/expenses/QuickAddFAB'
import EmptyState from '@/components/common/EmptyState'
import ErrorBanner from '@/components/common/ErrorBanner'
import { SkeletonList } from '@/components/common/SkeletonCard'
import AnimatedNumber from '@/components/common/AnimatedNumber'
import MonthPicker from '@/components/common/MonthPicker'
import SearchToggle from '@/components/common/SearchToggle'
import type { Transaction, TransactionFilters } from '@/types/expense.types'
import { getMfsProviders } from '@/lib/paymentMethodPrefs'
import { formatPaymentMethod } from '@/lib/region'
import { formatCurrency, round2, toISODateString } from '@/lib/utils'
import { fadeUp, staggerContainer, staggerItem } from '@/lib/animations'
import { cn } from '@/lib/utils'
import { useIsExpensesOnly } from '@/hooks/useTrackingMode'
import { useUIStore } from '@/stores/uiStore'
import './ExpensesPage.css'

const SORT_OPTIONS = [
  ['newest', 'Newest'],
  ['oldest', 'Oldest'],
  ['highest', 'Highest amount'],
  ['lowest', 'Lowest amount'],
] as const

// Blank or non-numeric input means "no bound".
function parseAmount(v: string): number | undefined {
  if (v.trim() === '') return undefined
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

export default function ExpensesPage() {
  const navigate = useNavigate()
  const isExpensesOnly = useIsExpensesOnly()
  const now = new Date()
  const [month, setMonth] = useState(() => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
  const [filterOpen, setFilterOpen] = useState(false)
  const [typeFilter, setTypeFilter] = useState<'All' | 'Expense' | 'Income'>('All')
  const [methodFilter, setMethodFilter] = useState<string>('All')
  const [groupFilter, setGroupFilter] = useState<string>('All')
  const [eventFilter, setEventFilter] = useState<string>('All')
  const [rangeMode, setRangeMode] = useState(false)
  const [rangeFrom, setRangeFrom] = useState('')
  const [rangeTo, setRangeTo] = useState('')
  const [search, setSearch] = useState('')
  const [categoryIds, setCategoryIds] = useState<string[]>([])
  const [minAmount, setMinAmount] = useState('')
  const [maxAmount, setMaxAmount] = useState('')
  const [sort, setSort] = useState<ExpenseSort>('newest')
  const [editingTxn, setEditingTxn] = useState<Transaction | null>(null)
  const [repeatingTxn, setRepeatingTxn] = useState<Transaction | null>(null)
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string> | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [quickEventId, setQuickEventId] = useState<string | null>(null)

  // The user's own wallet list (region preset or customised), refreshed when panels/forms open or close
  const methodRefreshKey = `${filterOpen}-${addOpen}-${Boolean(editingTxn)}`
  const methodChoices = useMemo(
    () => (methodRefreshKey ? ['All', 'Cash', ...getMfsProviders(), 'Card', 'Bank Transfer'] : []),
    [methodRefreshKey],
  )

  // Command palette hand-offs: "Add expense" opens the form; picking a
  // transaction jumps to its month with its description as the search.
  const quickAddOpen = useUIStore((s) => s.quickAddOpen)
  const setQuickAddOpen = useUIStore((s) => s.setQuickAddOpen)
  const expenseJump = useUIStore((s) => s.expenseJump)
  const setExpenseJump = useUIStore((s) => s.setExpenseJump)
  useEffect(() => {
    if (quickAddOpen) { setAddOpen(true); setQuickAddOpen(false) }
  }, [quickAddOpen, setQuickAddOpen])
  useEffect(() => {
    if (!expenseJump) return
    setRangeMode(false)
    setMonth(expenseJump.month)
    setSearch(expenseJump.search)
    setExpenseJump(null)
  }, [expenseJump, setExpenseJump])

  const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
  const [year, mon] = validMonth
    ? month.split('-').map(Number)
    : [now.getFullYear(), now.getMonth() + 1]
  const monthFrom = `${year}-${String(mon).padStart(2, '0')}-01`
  const monthTo   = toISODateString(new Date(year, mon, 0))

  const from = rangeMode ? (rangeFrom || null) : monthFrom
  const to   = rangeMode ? (rangeTo   || null) : monthTo

  const filters: TransactionFilters = {
    from, to,
    type: typeFilter === 'All' ? undefined : typeFilter,
    payment_method: methodFilter === 'All' ? undefined : (methodFilter as TransactionFilters['payment_method']),
    search: search.trim() || undefined,
    category_ids: categoryIds.length ? categoryIds : undefined,
    min_amount: parseAmount(minAmount),
    max_amount: parseAmount(maxAmount),
    event_filter: eventFilter === 'All' ? undefined : eventFilter,
  }

  const transactionsQ = useExpenses(filters)
  const { data: transactions = [], isLoading } = transactionsQ
  const eventsQ = useEvents()
  const { data: events = [] } = eventsQ
  const eventTxnsQ = useExpenses({ from: null, to: null, event_filter: 'Events' })
  const { data: eventTxns = [] } = eventTxnsQ
  const { data: budgets = [] } = useBudgets(month)
  const { data: allCategories = [] } = useCategories()

  useEffect(() => {
    if (
      eventFilter === 'All' ||
      eventFilter === 'Regular' ||
      eventFilter === 'Events' ||
      !eventsQ.isFetched
    ) {
      return
    }
    if (!events.some((ev) => ev.id === eventFilter)) {
      setEventFilter('All')
    }
  }, [eventFilter, events, eventsQ.isFetched])

  // Category multi-select choices follow the Type filter, so "Income" doesn't
  // offer expense categories that could never match.
  const categoryChoices = useMemo(
    () => allCategories.filter((c) => typeFilter === 'All' || c.type === typeFilter),
    [allCategories, typeFilter],
  )

  useEffect(() => {
    if (typeFilter === 'All' || allCategories.length === 0) return
    const validIds = new Set(allCategories.filter((c) => c.type === typeFilter).map((c) => c.id))
    setCategoryIds((cur) => {
      const next = cur.filter((id) => validIds.has(id))
      return next.length === cur.length ? cur : next
    })
  }, [typeFilter, allCategories])

  const hasActiveFilters =
    typeFilter !== 'All' || methodFilter !== 'All' || groupFilter !== 'All' || eventFilter !== 'All' ||
    categoryIds.length > 0 || minAmount !== '' || maxAmount !== ''

  function clearFilters(includeSearch = false) {
    setTypeFilter('All')
    setMethodFilter('All')
    setGroupFilter('All')
    setEventFilter('All')
    setCategoryIds([])
    setMinAmount('')
    setMaxAmount('')
    if (includeSearch) setSearch('')
  }

  function toggleCategory(id: string) {
    setCategoryIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
  }

  // The no-spend streak must be computed from the *unfiltered, all-time*
  // transaction list, not the month/type/method-filtered `transactions`
  // above — matches DashboardPage/AnalyticsPage. Passing the filtered list
  // here (as this page previously did) breaks in three ways: viewing a past
  // month counts every day since as "no-spend" (the hook counts back from
  // today, not from the viewed month); filtering to Income empties
  // spendDays entirely; filtering to one payment method treats days paid
  // another way as no-spend too. See TODO.md §3.2.
  const allTxnsQ = useExpenses({ from: '2000-01-01', to: toISODateString(new Date()) })
  const { data: allTxns = [] } = allTxnsQ
  const streak = useNoSpendStreak(allTxns)

  const mainGroups = useMemo(() => {
    const groups = new Set<string>()
    for (const c of categoryChoices) {
      if (c.main_group) groups.add(c.main_group)
    }
    for (const t of transactions) {
      if (t.category?.main_group) groups.add(t.category.main_group)
    }
    return Array.from(groups).sort()
  }, [categoryChoices, transactions])

  const displayedTransactions = useMemo(() => {
    if (groupFilter === 'All') return transactions
    return transactions.filter((t) => t.category?.main_group === groupFilter)
  }, [transactions, groupFilter])

  // Only what is on screen can be edited: entries hidden by a later filter or
  // month change drop out of the selection instead of being changed unseen.
  const selectedTxns = useMemo(
    () => (selectedIds ? displayedTransactions.filter((t) => selectedIds.has(t.id)) : []),
    [displayedTransactions, selectedIds],
  )

  function toggleSelect(id: string) {
    setSelectedIds((cur) => {
      const next = new Set(cur)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  const monthlyCategorySpend = useMemo(() => {
    const spend: Record<string, number> = {}
    for (const t of allTxns) {
      if (t.type === 'Expense' && t.category_id && t.txn_date >= monthFrom && t.txn_date <= monthTo) {
        spend[t.category_id] = (spend[t.category_id] ?? 0) + t.amount
      }
    }
    return spend
  }, [allTxns, monthFrom, monthTo])

  const { totalExpense, regularExpense, eventExpense, totalIncome } = useMemo(() => {
    const split = splitMonthlySpend(displayedTransactions)
    let income = 0
    for (const t of displayedTransactions) {
      if (t.type === 'Income') income += t.amount
    }
    return {
      totalExpense: split.totalExpense,
      regularExpense: split.regularExpense,
      eventExpense: split.eventExpense,
      totalIncome: income,
    }
  }, [displayedTransactions])

  const activeEvents = useMemo(
    () => events.filter((ev) => ev.status === 'active'),
    [events],
  )
  const filteredEventId =
    eventFilter !== 'All' && eventFilter !== 'Regular' && eventFilter !== 'Events'
      ? eventFilter
      : null

  const eventSpendById = useMemo(() => {
    const map = new Map<string, number>()
    for (const t of eventTxns) {
      if (t.type === 'Expense' && t.event_id) {
        const amt = Number(t.amount)
        if (!Number.isFinite(amt) || amt <= 0) continue
        map.set(t.event_id, round2((map.get(t.event_id) ?? 0) + amt))
      }
    }
    return map
  }, [eventTxns])

  const budgetsWithSpend = budgets.map((b) => ({
    ...b,
    spent: monthlyCategorySpend[b.category_id] ?? 0,
  })).filter((b) => b.effective_limit > 0)

  const isCurrentMonth = !rangeMode && month === `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`

  return (
    <motion.div
      variants={fadeUp}
      initial="initial"
      animate="animate"
      className="expenses-page"
    >
      {/* Header */}
      <div className="expenses-header">
        <div>
          <h1 className="page-title">Expenses</h1>
          <p className="page-subtitle">Track income and spending</p>
        </div>
        <motion.button
          className="btn-primary expenses-add-btn"
          onClick={() => setAddOpen(true)}
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.97 }}
        >
          <Plus size={16} /> Add
        </motion.button>
      </div>

      {(transactionsQ.isError || allTxnsQ.isError || eventTxnsQ.isError) && (
        <ErrorBanner onRetry={() => { transactionsQ.refetch(); allTxnsQ.refetch(); eventTxnsQ.refetch() }} />
      )}

      {/* Summary cards */}
      <motion.div
        className="expenses-summary"
        style={isExpensesOnly ? { gridTemplateColumns: '1fr' } : undefined}
        variants={staggerContainer}
        initial="initial"
        animate="animate"
      >
        <motion.div className="summary-card summary-card-expense" variants={staggerItem}>
          <div className="summary-label">Total spent</div>
          <AnimatedNumber value={totalExpense} className="summary-value" />
          {eventExpense > 0 && (
            <div className="summary-sub">
              Regular: {formatCurrency(regularExpense)} · Events: {formatCurrency(eventExpense)}
            </div>
          )}
          {isCurrentMonth && streak > 0 && (
            <div className="summary-sub">🔥 {streak}-day no-spend streak</div>
          )}
        </motion.div>

        {!isExpensesOnly && (
          <motion.div className="summary-card summary-card-income" variants={staggerItem}>
            <div className="summary-label">Total income</div>
            <AnimatedNumber value={totalIncome} className="summary-value summary-value-income" />
            <div className="summary-sub">Net: {formatCurrency(totalIncome - totalExpense)}</div>
          </motion.div>
        )}
      </motion.div>

      {/* Quick active events strip */}
      {activeEvents.length > 0 && (
        <div className="ongoing-events-strip">
          <div className="ongoing-events-header">
            <span className="ongoing-events-title">
              <CalendarDays size={13} /> Ongoing events
            </span>
            <Link to="/events" className="ongoing-events-all">
              View all →
            </Link>
          </div>
          <div className="ongoing-events-chips">
            {activeEvents.map((ev) => {
              const eventColor = safeEventColor(ev.color_hex)
              return (
              <div
                key={ev.id}
                className="ongoing-event-pill"
                style={{ borderColor: `${eventColor}55` }}
              >
                <button
                  type="button"
                  className="ongoing-event-link"
                  onClick={() => navigate({ to: '/events/$eventId', params: { eventId: ev.id } })}
                  title={`Open ${ev.name}`}
                >
                  <span className="ongoing-event-dot" style={{ backgroundColor: eventColor }} />
                  <span className="ongoing-event-name">{ev.name}</span>
                  <span className="ongoing-event-amt">
                    {formatCurrency(eventSpendById.get(ev.id) ?? 0)}
                  </span>
                </button>
                <button
                  type="button"
                  className="ongoing-event-add"
                  style={{ color: eventColor }}
                  onClick={() => setQuickEventId(ev.id)}
                  aria-label={`Add expense to ${ev.name}`}
                  title={`Quick add expense to ${ev.name}`}
                >
                  <Plus size={12} /> Add
                </button>
              </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Budget indicators */}
      <AnimatePresence>
        {budgetsWithSpend.length > 0 && (
          <motion.div
            className="budgets-section"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
          >
            <p className="section-label">Budget progress</p>
            <div className="budgets-grid">
              {budgetsWithSpend.map((b) => (
                <BudgetIndicator key={b.id} budget={b} spent={b.spent} />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Filters row */}
      <div className="filters-row">
        {rangeMode ? (
          <div className="date-range-wrap">
            <input aria-label="From date"
              type="date"
              value={rangeFrom}
              onChange={(e) => setRangeFrom(e.target.value)}
              className="range-date-input"
              placeholder="Start"
            />
            <span className="range-sep">→</span>
            <input aria-label="To date"
              type="date"
              value={rangeTo}
              onChange={(e) => setRangeTo(e.target.value)}
              className="range-date-input"
              placeholder="End"
            />
          </div>
        ) : (
          <MonthPicker value={month} onChange={setMonth} />
        )}
        <button
          className={cn('filter-toggle-btn', rangeMode && 'filter-toggle-active')}
          onClick={() => { setRangeMode((v) => !v); setRangeFrom(''); setRangeTo('') }}
          title={rangeMode ? 'Switch to month view' : 'Switch to date range'}
        >
          <CalendarRange size={14} /> {rangeMode ? 'Month' : 'Range'}
        </button>
        <button
          className={cn('filter-toggle-btn', filterOpen && 'filter-toggle-active')}
          onClick={() => setFilterOpen((v) => !v)}
        >
          <Filter size={14} /> Filters
          {hasActiveFilters && (
            <span className="filter-active-dot" />
          )}
        </button>
        <button
          className={cn('filter-toggle-btn', selectedIds && 'filter-toggle-active')}
          onClick={() => setSelectedIds((cur) => (cur ? null : new Set()))}
          aria-pressed={Boolean(selectedIds)}
          title="Select several to recategorise or delete"
        >
          <CheckSquare size={14} /> Select
        </button>
        <SearchToggle value={search} onChange={setSearch} placeholder="Search description…" className="expenses-search" />
      </div>

      <AnimatePresence>
        {filterOpen && (
          <motion.div
            className="filters-panel"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
          >
            <div className="filters-inner">
              {/* Type filter */}
              <div className="filter-group">
                <div className="filter-group-header">
                  <label className="filter-label">Type</label>
                  {typeFilter !== 'All' && (
                    <button className="filter-group-clear" onClick={() => setTypeFilter('All')}>Clear</button>
                  )}
                </div>
                <div className="filter-chips">
                  {(isExpensesOnly ? (['All', 'Expense'] as const) : (['All', 'Expense', 'Income'] as const)).map((t) => (
                    <button
                      key={t}
                      aria-pressed={typeFilter === t} className={cn('filter-chip', typeFilter === t && 'filter-chip-active')}
                      onClick={() => setTypeFilter(t)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {/* Main group filter */}
              {mainGroups.length > 0 && (
                <div className="filter-group">
                  <div className="filter-group-header">
                    <label className="filter-label">Category group</label>
                    {groupFilter !== 'All' && (
                      <button className="filter-group-clear" onClick={() => setGroupFilter('All')}>Clear</button>
                    )}
                  </div>
                  <div className="filter-chips filter-chips-wrap">
                    <button
                      className={cn('filter-chip', groupFilter === 'All' && 'filter-chip-active')}
                      onClick={() => setGroupFilter('All')}
                    >
                      All
                    </button>
                    {mainGroups.map((g) => (
                      <button
                        key={g}
                        aria-pressed={groupFilter === g} className={cn('filter-chip', groupFilter === g && 'filter-chip-active')}
                        onClick={() => setGroupFilter(g)}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Event filter */}
              {events.length > 0 && (
                <div className="filter-group">
                  <div className="filter-group-header">
                    <label className="filter-label">Event</label>
                    {eventFilter !== 'All' && (
                      <button className="filter-group-clear" onClick={() => setEventFilter('All')}>Clear</button>
                    )}
                  </div>
                  <div className="filter-chips filter-chips-wrap">
                    {([
                      ['All', 'All'],
                      ['Regular', 'Regular only'],
                      ['Events', 'Events only'],
                    ] as const).map(([val, label]) => (
                      <button
                        key={val}
                        aria-pressed={eventFilter === val} className={cn('filter-chip', eventFilter === val && 'filter-chip-active')}
                        onClick={() => setEventFilter(val)}
                      >
                        {label}
                      </button>
                    ))}
                    {events.map((ev) => (
                      <button
                        key={ev.id}
                        aria-pressed={eventFilter === ev.id} className={cn('filter-chip filter-chip-event', eventFilter === ev.id && 'filter-chip-active')}
                        onClick={() => setEventFilter(ev.id)}
                      >
                        <span className="filter-chip-dot" style={{ backgroundColor: safeEventColor(ev.color_hex) }} />
                        {ev.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Payment method filter */}
              <div className="filter-group">
                <div className="filter-group-header">
                  <label className="filter-label">Payment method</label>
                  {methodFilter !== 'All' && (
                    <button className="filter-group-clear" onClick={() => setMethodFilter('All')}>Clear</button>
                  )}
                </div>
                <div className="filter-chips">
                  {methodChoices.map((m) => (
                    <button
                      key={m}
                      aria-pressed={methodFilter === m} className={cn('filter-chip', methodFilter === m && 'filter-chip-active')}
                      onClick={() => setMethodFilter(m)}
                    >
                      {m === 'All' ? m : formatPaymentMethod(m)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Category multi-select */}
              {categoryChoices.length > 0 && (
                <div className="filter-group">
                  <div className="filter-group-header">
                    <label className="filter-label">Categories</label>
                    {categoryIds.length > 0 && (
                      <button className="filter-group-clear" onClick={() => setCategoryIds([])}>Clear</button>
                    )}
                  </div>
                  <div className="filter-chips filter-chips-wrap">
                    {categoryChoices.map((c) => (
                      <button
                        key={c.id}
                        className={cn('filter-chip', categoryIds.includes(c.id) && 'filter-chip-active')}
                        onClick={() => toggleCategory(c.id)}
                        aria-pressed={categoryIds.includes(c.id)}
                      >
                        {c.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Amount range */}
              <div className="filter-group">
                <div className="filter-group-header">
                  <label className="filter-label">Amount</label>
                  {(minAmount !== '' || maxAmount !== '') && (
                    <button className="filter-group-clear" onClick={() => { setMinAmount(''); setMaxAmount('') }}>Clear</button>
                  )}
                </div>
                <div className="date-range-wrap">
                  <input
                    type="number" inputMode="decimal" min="0" step="any"
                    value={minAmount} onChange={(e) => setMinAmount(e.target.value)}
                    className="range-date-input" placeholder="Min" aria-label="Minimum amount"
                  />
                  <span className="range-sep">→</span>
                  <input
                    type="number" inputMode="decimal" min="0" step="any"
                    value={maxAmount} onChange={(e) => setMaxAmount(e.target.value)}
                    className="range-date-input" placeholder="Max" aria-label="Maximum amount"
                  />
                </div>
              </div>

              {/* Sort order */}
              <div className="filter-group">
                <div className="filter-group-header">
                  <label className="filter-label">Sort by</label>
                </div>
                <div className="filter-chips">
                  {SORT_OPTIONS.map(([v, label]) => (
                    <button
                      key={v}
                      aria-pressed={sort === v} className={cn('filter-chip', sort === v && 'filter-chip-active')}
                      onClick={() => setSort(v)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Clear */}
              {hasActiveFilters && (
                <button
                  className="filter-clear-btn"
                  onClick={() => clearFilters(false)}
                >
                  <X size={13} /> Clear filters
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Transaction list */}
      <div className="expenses-list-area">
        {isLoading ? (
          <SkeletonList count={6} />
        ) : displayedTransactions.length === 0 ? (
          hasActiveFilters || search.trim() !== '' ? (
            <EmptyState
              icon={<Receipt size={44} />}
              title="No matching transactions"
              description="No transactions match your current search or filters."
              action={
                <button className="btn-ghost" onClick={() => clearFilters(true)} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <X size={15} /> Clear filters
                </button>
              }
            />
          ) : (
            <EmptyState
              icon={<Receipt size={44} />}
              title="No transactions yet"
              description="Add your first transaction using the + button above or the floating button."
              action={
                <button className="btn-primary" onClick={() => setAddOpen(true)} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Plus size={15} /> Add transaction
                </button>
              }
            />
          )
        ) : (
          <ExpenseList
            transactions={displayedTransactions}
            onEdit={setEditingTxn}
            sort={sort}
            activeEvents={activeEvents}
            onRepeat={setRepeatingTxn}
            selectedIds={selectedIds}
            onToggleSelect={toggleSelect}
          />
        )}
      </div>

      {/* Add / Edit form modal */}
      <AnimatePresence>
        {addOpen && <ExpenseForm defaultEventId={filteredEventId} onClose={() => setAddOpen(false)} />}
        {quickEventId && (
          <ExpenseForm
            defaultEventId={quickEventId}
            onClose={() => setQuickEventId(null)}
          />
        )}
        {editingTxn && (
          <ExpenseForm editing={editingTxn} onClose={() => setEditingTxn(null)} />
        )}
        {repeatingTxn && (
          <ExpenseForm repeatOf={repeatingTxn} onClose={() => setRepeatingTxn(null)} />
        )}
      </AnimatePresence>

      {selectedIds ? (
        <BulkEditBar
          selected={selectedTxns}
          total={displayedTransactions.length}
          categories={allCategories}
          onSelectAll={() => setSelectedIds(new Set(displayedTransactions.map((t) => t.id)))}
          onClose={() => setSelectedIds(null)}
        />
      ) : (
        <QuickAddFAB defaultEventId={filteredEventId} />
      )}

    </motion.div>
  )
}
