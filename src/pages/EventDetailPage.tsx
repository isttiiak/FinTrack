import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useNavigate } from '@tanstack/react-router'
import { motion, AnimatePresence } from 'framer-motion'
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Download,
  Edit2,
  FileSpreadsheet,
  FileText,
  Plus,
  Receipt,
  RotateCcw,
  Scale,
  SearchX,
  Tag,
  Trash2,
  Wallet,
  X,
} from 'lucide-react'
import { useEvents, useUpdateEvent, useDeleteEvent } from '@/hooks/useEvents'
import { useExpenses } from '@/hooks/useExpenses'
import {
  useEventCategories,
  useCreateCategory,
  useDeleteCategory,
  usePromoteEventCategory,
} from '@/hooks/useCategories'
import { computeEventSummary, formatEventDateRange } from '@/lib/events'
import { exportEventCsv, exportEventExcel } from '@/lib/export'
import { formatCurrency } from '@/lib/utils'
import { fadeUp, staggerContainer, staggerItem } from '@/lib/animations'
import { useConfirmStore } from '@/stores/confirmStore'
import { useIsExpensesOnly } from '@/hooks/useTrackingMode'
import ExpenseList, { type ExpenseSort } from '@/components/expenses/ExpenseList'
import ExpenseForm from '@/components/expenses/ExpenseForm'
import EventForm from '@/components/events/EventForm'
import EmptyState from '@/components/common/EmptyState'
import ErrorBanner from '@/components/common/ErrorBanner'
import AnimatedNumber from '@/components/common/AnimatedNumber'
import type { Transaction } from '@/types/expense.types'
import './EventDetailPage.css'

const SORT_OPTIONS: Array<[ExpenseSort, string]> = [
  ['newest', 'Newest'],
  ['oldest', 'Oldest'],
  ['highest', 'Highest'],
  ['lowest', 'Lowest'],
]

export default function EventDetailPage() {
  const { eventId } = useParams({ strict: false }) as { eventId: string }
  const navigate = useNavigate()
  const eventsQ = useEvents()
  const txnsQ = useExpenses({ from: null, to: null, event_filter: eventId })
  const { data: events = [], isLoading: eventsLoading, isError: eventsError, refetch: refetchEvents } = eventsQ
  const { data: eventTxns = [], isLoading: txnsLoading, isError: txnsError, refetch: refetchTxns } = txnsQ

  const { mutateAsync: updateEvent, isPending: updatingStatus } = useUpdateEvent()
  const { mutateAsync: deleteEvent } = useDeleteEvent()
  const { data: eventCategories = [] } = useEventCategories(eventId)
  const { mutateAsync: createCategory, isPending: creatingCat } = useCreateCategory()
  const { mutate: deleteCategory } = useDeleteCategory()
  const { mutate: promoteCategory } = usePromoteEventCategory()
  const confirm = useConfirmStore((s) => s.confirm)
  const isExpensesOnly = useIsExpensesOnly()

  const [editOpen, setEditOpen] = useState(false)
  const [addTxnType, setAddTxnType] = useState<'Expense' | 'Income' | null>(null)
  const [editingTxn, setEditingTxn] = useState<Transaction | null>(null)
  const [sort, setSort] = useState<ExpenseSort>('newest')
  const [catFormOpen, setCatFormOpen] = useState(false)
  const [newCatName, setNewCatName] = useState('')
  const [alsoAddToMain, setAlsoAddToMain] = useState(false)
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const exportMenuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!exportMenuOpen) return
    function handleOutside(e: MouseEvent) {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false)
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setExportMenuOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [exportMenuOpen])

  const event = events.find((e) => e.id === eventId)
  const summary = useMemo(
    () => (event ? computeEventSummary(event, eventTxns) : null),
    [event, eventTxns],
  )

  if (eventsLoading) {
    return (
      <div className="edp-page">
        <button className="edp-back" onClick={() => navigate({ to: '/events' })}>
          <ArrowLeft size={15} /> Back to Events
        </button>
        <div className="edp-skeleton-hero" />
      </div>
    )
  }

  if (eventsError || txnsError) {
    return (
      <div className="edp-page">
        <button className="edp-back" onClick={() => navigate({ to: '/events' })}>
          <ArrowLeft size={15} /> Back to Events
        </button>
        <ErrorBanner
          message="Couldn't load this event — your connection or session may have hiccuped."
          onRetry={() => { refetchEvents(); refetchTxns() }}
        />
      </div>
    )
  }

  if (!event || !summary) {
    return (
      <div className="edp-page">
        <button className="edp-back" onClick={() => navigate({ to: '/events' })}>
          <ArrowLeft size={15} /> Back to Events
        </button>
        <EmptyState
          icon={<SearchX size={32} />}
          title="Event not found"
          description="It may have been deleted, or the link is incorrect."
        />
      </div>
    )
  }

  const isOngoing = event.status === 'active'
  const topCategory = summary.categoryBreakdown[0] ?? null
  const hasContributions = summary.totalIncome > 0

  async function handleExportExcel() {
    if (!event || !summary || exporting) return
    setExporting(true)
    setExportMenuOpen(false)
    try {
      await exportEventExcel(event, summary, eventTxns)
    } finally {
      setExporting(false)
    }
  }

  function handleExportCsv() {
    if (!event) return
    setExportMenuOpen(false)
    exportEventCsv(event, eventTxns)
  }

  async function handleToggleStatus() {
    if (!event) return
    await updateEvent({
      id: event.id,
      status: isOngoing ? 'completed' : 'active',
    })
  }

  async function handleDelete() {
    if (!event) return
    const ok = await confirm({
      title: 'Delete event?',
      description: 'Transactions linked to this event will stay in your Expenses as regular transactions.',
      itemName: event.name,
    })
    if (!ok) return
    await deleteEvent(event.id)
    navigate({ to: '/events' })
  }

  async function handleAddEventCategory(e: React.FormEvent) {
    e.preventDefault()
    if (!event || !newCatName.trim() || creatingCat) return
    await createCategory({
      name: newCatName.trim(),
      type: 'Expense',
      event_id: alsoAddToMain ? null : event.id,
      main_group: alsoAddToMain ? 'Others' : 'Event',
      color_hex: event.color_hex,
      is_default: false,
    })
    setNewCatName('')
    setAlsoAddToMain(false)
    setCatFormOpen(false)
  }

  return (
    <motion.div className="edp-page" variants={fadeUp} initial="initial" animate="animate">
      <button className="edp-back" onClick={() => navigate({ to: '/events' })}>
        <ArrowLeft size={15} /> Back to Events
      </button>

      {/* Hero */}
      <div className="edp-hero" style={{ borderLeftColor: event.color_hex }}>
        <div className="edp-hero-left">
          <div
            className="edp-hero-badge"
            style={{ backgroundColor: `${event.color_hex}1E`, borderColor: `${event.color_hex}55` }}
          >
            <span className="edp-hero-dot" style={{ backgroundColor: event.color_hex }} />
          </div>
          <div>
            <div className="edp-hero-title-row">
              <h1 className="edp-hero-name">{event.name}</h1>
              <span
                className={`edp-status-pill ${isOngoing ? 'edp-status-ongoing' : 'edp-status-past'}`}
                style={
                  isOngoing
                    ? { borderColor: `${event.color_hex}55`, color: event.color_hex, backgroundColor: `${event.color_hex}18` }
                    : undefined
                }
              >
                {isOngoing ? 'Ongoing' : 'Past'}
              </span>
            </div>
            <div className="edp-hero-meta">
              <span className="edp-hero-date">
                <CalendarDays size={13} /> {formatEventDateRange(event.start_date, event.end_date)}
              </span>
              {event.description && <span className="edp-hero-desc">· {event.description}</span>}
            </div>
          </div>
        </div>

        <div className="edp-hero-actions">
          <button
            className="btn-primary edp-add-expense-btn"
            onClick={() => setAddTxnType('Expense')}
          >
            <Plus size={14} /> Add expense
          </button>
          {!isExpensesOnly && (
            <button
              type="button"
              className="edp-action-btn edp-action-contribution"
              onClick={() => setAddTxnType('Income')}
            >
              <ArrowDownLeft size={14} /> Add contribution
            </button>
          )}
          <div className="edp-export-wrap" ref={exportMenuRef}>
            <button
              type="button"
              className="edp-action-btn"
              onClick={() => setExportMenuOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={exportMenuOpen}
              disabled={exporting}
            >
              <Download size={14} /> {exporting ? 'Exporting…' : 'Export'} <ChevronDown size={13} />
            </button>
            {exportMenuOpen && (
              <div className="edp-export-menu" role="menu">
                <button type="button" className="edp-export-item" role="menuitem" onClick={handleExportExcel}>
                  <FileSpreadsheet size={14} /> Excel (.xlsx)
                </button>
                <button type="button" className="edp-export-item" role="menuitem" onClick={handleExportCsv}>
                  <FileText size={14} /> CSV (.csv)
                </button>
              </div>
            )}
          </div>
          <button
            className="edp-action-btn edp-action-edit edit-btn-purple"
            onClick={() => setEditOpen(true)}
          >
            <Edit2 size={14} /> Edit
          </button>
          <button
            className="edp-action-btn edp-action-status"
            onClick={handleToggleStatus}
            disabled={updatingStatus}
          >
            {isOngoing ? <CheckCircle2 size={14} /> : <RotateCcw size={14} />}
            {isOngoing ? 'Mark Past' : 'Reopen'}
          </button>
          <button
            className="edp-action-btn edp-action-delete"
            onClick={handleDelete}
          >
            <Trash2 size={14} /> Delete
          </button>
        </div>
      </div>

      {/* KPI cards */}
      <motion.div
        className={`edp-kpis${hasContributions ? ' edp-kpis-expanded' : ''}`}
        variants={staggerContainer}
        initial="initial"
        animate="animate"
      >
        <motion.div className="edp-kpi edp-kpi-coral" variants={staggerItem}>
          <div className="edp-kpi-icon"><Receipt size={16} /></div>
          <div className="edp-kpi-label">Total Spent</div>
          <AnimatedNumber value={summary.totalSpent} className="edp-kpi-value" />
          <div className="edp-kpi-sub">
            {summary.expenseCount} {summary.expenseCount === 1 ? 'expense' : 'expenses'}
            {summary.expenseCount > 0 ? ` · avg ${formatCurrency(summary.avgExpense)}` : ''}
          </div>
        </motion.div>

        {hasContributions && (
          <>
            <motion.div className="edp-kpi edp-kpi-teal" variants={staggerItem}>
              <div className="edp-kpi-icon"><ArrowDownLeft size={16} /></div>
              <div className="edp-kpi-label">Contributions</div>
              <AnimatedNumber value={summary.totalIncome} className="edp-kpi-value" />
              <div className="edp-kpi-sub">
                {summary.incomeCount} {summary.incomeCount === 1 ? 'contribution' : 'contributions'}
              </div>
            </motion.div>

            <motion.div
              className={`edp-kpi ${summary.netSpent <= 0 ? 'edp-kpi-teal' : 'edp-kpi-coral'}`}
              variants={staggerItem}
            >
              <div className="edp-kpi-icon"><Scale size={16} /></div>
              <div className="edp-kpi-label">Net Cost</div>
              {summary.netSpent < 0 ? (
                <>
                  <div className="edp-kpi-value">+{formatCurrency(Math.abs(summary.netSpent))}</div>
                  <div className="edp-kpi-sub">Surplus after costs</div>
                </>
              ) : (
                <>
                  <AnimatedNumber value={summary.netSpent} className="edp-kpi-value" />
                  <div className="edp-kpi-sub">After contributions</div>
                </>
              )}
            </motion.div>
          </>
        )}

        <motion.div
          className={`edp-kpi ${summary.isOverBudget ? 'edp-kpi-coral' : 'edp-kpi-teal'}`}
          variants={staggerItem}
        >
          <div className="edp-kpi-icon"><Wallet size={16} /></div>
          <div className="edp-kpi-label">{hasContributions ? 'Budget (Gross)' : 'Budget'}</div>
          {event.budget != null && event.budget > 0 && summary.budgetRemaining != null ? (
            <>
              <div className="edp-kpi-value">{formatCurrency(event.budget)}</div>
              <div className="edp-kpi-sub" style={{ color: summary.isOverBudget ? 'var(--accent-coral)' : 'var(--accent-teal)' }}>
                {summary.isOverBudget
                  ? `${formatCurrency(Math.abs(summary.budgetRemaining))} over budget`
                  : `${formatCurrency(summary.budgetRemaining)} remaining`}
                {hasContributions ? ' · vs gross' : ''}
              </div>
              <div className="edp-progress-wrap" title="Compared against gross spend">
                <div
                  className="edp-progress-bar"
                  style={{
                    width: `${Math.min(100, summary.budgetUsedPct ?? 0)}%`,
                    backgroundColor: summary.isOverBudget ? 'var(--accent-coral)' : event.color_hex,
                  }}
                />
              </div>
            </>
          ) : (
            <>
              <div className="edp-kpi-value edp-kpi-muted">No budget</div>
              <button type="button" className="edp-set-budget-btn" onClick={() => setEditOpen(true)}>
                Set budget
              </button>
            </>
          )}
        </motion.div>

        <motion.div className="edp-kpi edp-kpi-gold" variants={staggerItem}>
          <div className="edp-kpi-icon"><CalendarDays size={16} /></div>
          <div className="edp-kpi-label">Timeline</div>
          <div className="edp-kpi-value edp-kpi-value-sm">
            {summary.durationDays != null
              ? `${summary.durationDays} ${summary.durationDays === 1 ? 'day' : 'days'}`
              : 'Ongoing'}
          </div>
          <div className="edp-kpi-sub">
            {summary.monthsSpanned.length > 1
              ? `Spans ${summary.monthsSpanned.length} months`
              : formatEventDateRange(event.start_date, event.end_date)}
          </div>
        </motion.div>

        <motion.div className="edp-kpi edp-kpi-neutral" variants={staggerItem}>
          <div className="edp-kpi-icon"><Tag size={16} /></div>
          <div className="edp-kpi-label">Top Category</div>
          <div className="edp-kpi-value edp-kpi-value-sm">
            {topCategory ? topCategory.name : '—'}
          </div>
          <div className="edp-kpi-sub">
            {topCategory
              ? `${formatCurrency(topCategory.amount)} (${topCategory.pct}%)`
              : 'No expenses logged yet'}
          </div>
        </motion.div>
      </motion.div>

      {/* Category breakdown */}
      {summary.categoryBreakdown.length > 0 && (
        <div className="edp-breakdown-card">
          <div className="edp-breakdown-header">
            <h2 className="edp-section-title">Spending by category</h2>
            <span className="edp-breakdown-total">{formatCurrency(summary.totalSpent)}</span>
          </div>
          <div className="edp-breakdown-bar" aria-hidden="true">
            {summary.categoryBreakdown.map((slice) => (
              <div
                key={slice.name}
                className="edp-breakdown-seg"
                style={{ width: `${Math.max(slice.pct, 2)}%`, backgroundColor: slice.color }}
                title={`${slice.name}: ${formatCurrency(slice.amount)} (${slice.pct}%)`}
              />
            ))}
          </div>
          <div className="edp-breakdown-legend">
            {summary.categoryBreakdown.map((slice) => (
              <div key={slice.name} className="edp-legend-row">
                <span className="edp-legend-left">
                  <span className="edp-legend-dot" style={{ backgroundColor: slice.color }} />
                  <span className="edp-legend-name">{slice.name}</span>
                </span>
                <span className="edp-legend-right">
                  <strong>{formatCurrency(slice.amount)}</strong>
                  <span className="edp-legend-pct">{slice.pct}%</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Event categories strip */}
      <div className="edp-cats-card">
        <div className="edp-cats-header">
          <div>
            <h2 className="edp-section-title">Event categories</h2>
            <p className="edp-cats-sub">
              Custom categories just for this event — or promote any to your main list
            </p>
          </div>
          {!catFormOpen && (
            <button
              type="button"
              className="edp-action-btn edp-action-edit"
              onClick={() => setCatFormOpen(true)}
            >
              <Plus size={13} /> Add category
            </button>
          )}
        </div>

        {catFormOpen && (
          <form className="edp-cat-form" onSubmit={handleAddEventCategory}>
            <div className="edp-cat-form-row">
              <input
                type="text"
                className="edp-cat-input"
                placeholder="e.g. Stage, Catering, Boat ride"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                autoFocus
              />
              <button
                type="submit"
                className="btn-primary edp-cat-save"
                disabled={!newCatName.trim() || creatingCat}
              >
                {creatingCat ? 'Saving…' : 'Add'}
              </button>
              <button
                type="button"
                className="edp-action-btn"
                onClick={() => { setCatFormOpen(false); setNewCatName(''); setAlsoAddToMain(false) }}
              >
                Cancel
              </button>
            </div>
            <label className="edp-cat-check">
              <input
                type="checkbox"
                checked={alsoAddToMain}
                onChange={(e) => setAlsoAddToMain(e.target.checked)}
              />
              <span>Also add to main categories</span>
            </label>
          </form>
        )}

        {eventCategories.length === 0 ? (
          !catFormOpen && (
            <div className="edp-cats-empty">
              No event-only categories yet. Quick-tracked items without a category appear under General.
            </div>
          )
        ) : (
          <div className="edp-cat-chips">
            {eventCategories.map((cat) => (
              <div
                key={cat.id}
                className="edp-cat-chip"
                style={{ borderColor: `${event.color_hex}44` }}
              >
                <span className="edp-legend-dot" style={{ backgroundColor: event.color_hex }} />
                <span className="edp-cat-chip-name">{cat.name}</span>
                <button
                  type="button"
                  className="edp-cat-chip-btn edp-cat-promote"
                  onClick={() => promoteCategory(cat.id)}
                  title="Also add to main categories"
                  aria-label={`Promote ${cat.name} to main categories`}
                >
                  <ArrowUpRight size={13} />
                </button>
                <button
                  type="button"
                  className="edp-cat-chip-btn edp-cat-del"
                  onClick={() => deleteCategory(cat.id)}
                  title="Delete event category"
                  aria-label={`Delete ${cat.name}`}
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Transaction history */}
      <div className="edp-history-section">
        <div className="edp-history-header">
          <h2 className="edp-section-title">
            Transaction history ({eventTxns.length})
          </h2>
          {eventTxns.length > 1 && (
            <div className="edp-sort-chips">
              {SORT_OPTIONS.map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`edp-sort-chip ${sort === val ? 'edp-sort-chip-active' : ''}`}
                  onClick={() => setSort(val)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {txnsLoading ? (
          <div className="edp-skeleton-list" />
        ) : eventTxns.length === 0 ? (
          <EmptyState
            icon={<Receipt size={40} />}
            title="No expenses for this event yet"
            description="Add your first expense for this event — it will count toward its month and appear right here."
            action={
              <button
                className="btn-primary"
                onClick={() => setAddTxnType('Expense')}
                style={{ display: 'flex', alignItems: 'center', gap: 8 }}
              >
                <Plus size={15} /> Add first expense
              </button>
            }
          />
        ) : (
          <ExpenseList transactions={eventTxns} onEdit={setEditingTxn} sort={sort} />
        )}
      </div>

      <AnimatePresence>
        {editOpen && <EventForm editing={event} onClose={() => setEditOpen(false)} />}
        {addTxnType && (
          <ExpenseForm
            defaultType={addTxnType}
            defaultEventId={event.id}
            onClose={() => setAddTxnType(null)}
          />
        )}
        {editingTxn && (
          <ExpenseForm
            editing={editingTxn}
            onClose={() => setEditingTxn(null)}
          />
        )}
      </AnimatePresence>
    </motion.div>
  )
}
