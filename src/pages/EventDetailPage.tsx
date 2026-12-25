import { useEffect, useMemo, useRef, useState } from 'react'
import ModalPortal from '@/components/common/ModalPortal'
import { useParams, useNavigate } from '@tanstack/react-router'
import { motion, AnimatePresence } from 'framer-motion'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts'
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Edit2,
  FileSpreadsheet,
  FileText,
  Link2,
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
import { useEvents, useUpdateEvent, useDeleteEvent, useDuplicateEvent } from '@/hooks/useEvents'
import { useExpenses } from '@/hooks/useExpenses'
import {
  useCategories,
  useEventCategories,
  useCreateCategory,
  useDeleteCategory,
  usePromoteEventCategory,
} from '@/hooks/useCategories'
import {
  computeEventBurnMetrics,
  computeEventSummary,
  formatEventDateRange,
  getEventBudgetAlertLevel,
  pickNextEventCategoryColor,
  safeEventColor,
  suggestedEventEndDate,
} from '@/lib/events'
import { AXIS_TICK, GRID_STROKE, TOOLTIP_STYLE } from '@/lib/chartTheme'
import { buildEventDeepContext } from '@/lib/aiContext'
import { askFinanceAI } from '@/lib/aiMoney'
import InlineAIInsightCard from '@/components/ai/InlineAIInsightCard'
import { exportEventCsv, exportEventExcel } from '@/lib/export'
import { formatCurrency, formatDate, getActiveCurrencySymbol, toISODateString } from '@/lib/utils'
import { fadeUp, staggerContainer, staggerItem, scaleIn } from '@/lib/animations'
import { useConfirmStore } from '@/stores/confirmStore'
import { useUIStore } from '@/stores/uiStore'
import { useIsExpensesOnly } from '@/hooks/useTrackingMode'
import { useModalA11y } from '@/hooks/useModalA11y'
import ExpenseList, { type ExpenseSort } from '@/components/expenses/ExpenseList'
import ExpenseForm from '@/components/expenses/ExpenseForm'
import EventForm from '@/components/events/EventForm'
import LinkTransactionsModal from '@/components/events/LinkTransactionsModal'
import EmptyState from '@/components/common/EmptyState'
import ErrorBanner from '@/components/common/ErrorBanner'
import AnimatedNumber from '@/components/common/AnimatedNumber'
import SearchToggle from '@/components/common/SearchToggle'
import type { Transaction } from '@/types/expense.types'
import './EventDetailPage.css'

const SORT_OPTIONS: Array<[ExpenseSort, string]> = [
  ['newest', 'Newest'],
  ['oldest', 'Oldest'],
  ['highest', 'Highest'],
  ['lowest', 'Lowest'],
]

function CompleteEventModal({
  eventName,
  startDate,
  defaultEndDate,
  latestTxnDate,
  todayIso,
  isPending,
  onConfirm,
  onClose,
}: {
  eventName: string
  startDate: string
  defaultEndDate: string
  latestTxnDate: string | null
  todayIso: string
  isPending: boolean
  onConfirm: (endDate: string | null) => void
  onClose: () => void
}) {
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
          Set an end date for <strong>{eventName}</strong> so duration and daily averages stay accurate.
        </p>

        <div className="edp-modal-field">
          <label className="edp-modal-label" htmlFor="edp-complete-date">End date</label>
          <input
            id="edp-complete-date"
            type="date"
            min={startDate}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="edp-cat-input"
          />
          <div className="edp-modal-chips">
            {todayIso >= startDate && (
              <button
                type="button"
                className="edp-sort-chip"
                onClick={() => setEndDate(todayIso)}
              >
                Today ({formatDate(todayIso)})
              </button>
            )}
            {latestTxnDate && latestTxnDate >= startDate && latestTxnDate !== todayIso && (
              <button
                type="button"
                className="edp-sort-chip"
                onClick={() => setEndDate(latestTxnDate)}
              >
                Last transaction ({formatDate(latestTxnDate)})
              </button>
            )}
          </div>
        </div>

        <div className="edp-modal-actions">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="edp-action-btn"
            disabled={isPending}
            onClick={() => onConfirm(null)}
          >
            Skip end date
          </button>
          <button
            type="button"
            className="btn-primary edp-modal-submit"
            disabled={isPending || !endDate || endDate < startDate}
            onClick={() => onConfirm(endDate)}
          >
            {isPending ? 'Saving…' : 'Mark Past'}
          </button>
        </div>
      </motion.div>
    </div>
    </ModalPortal>
  )
}

export default function EventDetailPage() {
  const { eventId } = useParams({ strict: false }) as { eventId: string }
  const navigate = useNavigate()
  const eventsQ = useEvents()
  const { data: events = [], isLoading: eventsLoading, isError: eventsError, refetch: refetchEvents } = eventsQ
  const event = events.find((e) => e.id === eventId)
  const txnsQ = useExpenses(
    { from: null, to: null, event_filter: event?.id },
    { enabled: Boolean(event?.id) },
  )
  const { data: eventTxns = [], isLoading: txnsLoading, isError: txnsError, refetch: refetchTxns } = txnsQ

  const { mutateAsync: updateEvent, isPending: updatingStatus } = useUpdateEvent()
  const { mutateAsync: deleteEvent } = useDeleteEvent()
  const { mutateAsync: duplicateEvent, isPending: duplicating } = useDuplicateEvent()
  const { data: mainCategories = [] } = useCategories('Expense')
  const { data: eventCategories = [] } = useEventCategories(event?.id)
  const { mutateAsync: createCategory, isPending: creatingCat } = useCreateCategory()
  const { mutateAsync: deleteCategory, isPending: deletingCat } = useDeleteCategory()
  const { mutate: promoteCategory, isPending: promotingCat } = usePromoteEventCategory()
  const confirm = useConfirmStore((s) => s.confirm)
  const addToast = useUIStore((s) => s.addToast)
  const isExpensesOnly = useIsExpensesOnly()

  const [editOpen, setEditOpen] = useState(false)
  const [linkOpen, setLinkOpen] = useState(false)
  const [completeModalOpen, setCompleteModalOpen] = useState(false)
  const [addTxnType, setAddTxnType] = useState<'Expense' | 'Income' | null>(null)
  const [editingTxn, setEditingTxn] = useState<Transaction | null>(null)
  const [sort, setSort] = useState<ExpenseSort>('newest')
  const [txnSearch, setTxnSearch] = useState('')
  const [txnTypeFilter, setTxnTypeFilter] = useState<'All' | 'Expense' | 'Income'>('All')
  const [txnCatFilter, setTxnCatFilter] = useState<string>('All')
  const [catFormOpen, setCatFormOpen] = useState(false)
  const [newCatName, setNewCatName] = useState('')
  const [alsoAddToMain, setAlsoAddToMain] = useState(false)
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const exportMenuRef = useRef<HTMLDivElement | null>(null)

  const todayIso = useMemo(() => toISODateString(new Date()), [])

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

  const summary = useMemo(
    () => (event ? computeEventSummary(event, eventTxns) : null),
    [event, eventTxns],
  )
  const burn = useMemo(
    () => (event ? computeEventBurnMetrics(event, eventTxns, todayIso) : null),
    [event, eventTxns, todayIso],
  )
  const latestTxnDate = useMemo(() => {
    let max: string | null = null
    for (const t of eventTxns) {
      if (t.txn_date && (!max || t.txn_date > max)) max = t.txn_date
    }
    return max
  }, [eventTxns])

  const txnCategoryOptions = useMemo(() => {
    const names = new Set<string>()
    for (const t of eventTxns) {
      names.add(t.category?.name ?? 'General')
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b))
  }, [eventTxns])

  useEffect(() => {
    if (txnCatFilter !== 'All' && !txnCategoryOptions.includes(txnCatFilter)) {
      setTxnCatFilter('All')
    }
  }, [txnCatFilter, txnCategoryOptions])

  const filteredEventTxns = useMemo(() => {
    const q = txnSearch.trim().toLowerCase()
    return eventTxns.filter((t) => {
      if (txnTypeFilter !== 'All' && t.type !== txnTypeFilter) return false
      if (txnCatFilter !== 'All') {
        const catName = t.category?.name ?? 'General'
        if (catName !== txnCatFilter) return false
      }
      if (q) {
        const hay = [t.description, t.category?.name ?? 'General', t.payment_method, String(t.amount)]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [eventTxns, txnTypeFilter, txnCatFilter, txnSearch])

  const hasTxnFilters = txnTypeFilter !== 'All' || txnCatFilter !== 'All' || txnSearch.trim() !== ''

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
          message="Couldn't load this event. Your connection or session may have hiccuped."
          onRetry={() => { refetchEvents(); refetchTxns() }}
        />
      </div>
    )
  }

  if (!event || !summary || !burn) {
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
  const eventColor = safeEventColor(event.color_hex)
  const topCategory = summary.categoryBreakdown[0] ?? null
  const hasContributions = summary.totalIncome > 0
  const budgetAlertLevel = getEventBudgetAlertLevel(summary)

  function clearTxnFilters() {
    setTxnSearch('')
    setTxnTypeFilter('All')
    setTxnCatFilter('All')
  }

  async function handleExportExcel() {
    if (!event || !summary || exporting) return
    setExporting(true)
    setExportMenuOpen(false)
    try {
      await exportEventExcel(event, summary, eventTxns)
    } catch {
      addToast({ type: 'error', message: 'Could not export Excel file. Please try again.' })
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
    if (isOngoing && !event.end_date) {
      setCompleteModalOpen(true)
      return
    }
    try {
      await updateEvent({
        id: event.id,
        status: isOngoing ? 'completed' : 'active',
      })
    } catch {
      // useUpdateEvent already surfaces error toast
    }
  }

  async function handleConfirmComplete(endDate: string | null) {
    if (!event) return
    try {
      await updateEvent({
        id: event.id,
        status: 'completed',
        ...(endDate ? { end_date: endDate } : {}),
      })
      setCompleteModalOpen(false)
    } catch {
      // useUpdateEvent already surfaces error toast
    }
  }

  async function handleDuplicate() {
    if (!event || duplicating) return
    try {
      const created = await duplicateEvent(event)
      navigate({ to: '/events/$eventId', params: { eventId: created.id } })
    } catch {
      // useDuplicateEvent already surfaces error toast
    }
  }

  async function handleDelete() {
    if (!event) return
    const catWarning = eventCategories.length > 0
      ? ` Its ${eventCategories.length} custom event ${eventCategories.length === 1 ? 'category' : 'categories'} will be deleted, and transactions using ${eventCategories.length === 1 ? 'it' : 'them'} will become uncategorised.`
      : ''
    const ok = await confirm({
      title: 'Delete event?',
      description: `Transactions linked to this event will stay in your Expenses as regular transactions.${catWarning}`,
      itemName: event.name,
    })
    if (!ok) return
    try {
      await deleteEvent(event.id)
      navigate({ to: '/events' })
    } catch {
      // useDeleteEvent already surfaces error toast
    }
  }

  async function handleAddEventCategory(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = newCatName.trim()
    if (!event || !trimmed || creatingCat) return
    const needle = trimmed.toLowerCase()
    const pool = alsoAddToMain ? mainCategories : eventCategories
    if (pool.some((c) => c.name.trim().toLowerCase() === needle)) {
      addToast({
        type: 'error',
        message: alsoAddToMain
          ? `Main category "${trimmed}" already exists`
          : `Event category "${trimmed}" already exists`,
      })
      return
    }
    try {
      await createCategory({
        name: trimmed,
        type: 'Expense',
        event_id: alsoAddToMain ? null : event.id,
        main_group: alsoAddToMain ? 'Others' : 'Event',
        color_hex: alsoAddToMain ? null : pickNextEventCategoryColor(eventCategories, eventColor),
        is_default: false,
      })
      addToast({
        type: 'success',
        message: alsoAddToMain
          ? `Added "${trimmed}" to main categories`
          : `Added event category "${trimmed}"`,
      })
      setNewCatName('')
      setAlsoAddToMain(false)
      setCatFormOpen(false)
    } catch {
      // useCreateCategory already surfaces error toast
    }
  }

  async function handleDeleteEventCategory(cat: { id: string; name: string }) {
    const affected = eventTxns.filter((t) => t.category_id === cat.id).length
    const description = affected > 0
      ? `${affected} transaction${affected !== 1 ? 's' : ''} using this category will become uncategorised (shown under General).`
      : 'No transactions currently use this category.'
    const ok = await confirm({
      title: 'Delete event category?',
      description,
      itemName: cat.name,
    })
    if (!ok) return
    try {
      await deleteCategory(cat.id)
    } catch {
      // useDeleteCategory already surfaces error toast
    }
  }

  return (
    <motion.div className="edp-page" variants={fadeUp} initial="initial" animate="animate">
      <button className="edp-back" onClick={() => navigate({ to: '/events' })}>
        <ArrowLeft size={15} /> Back to Events
      </button>

      {/* Hero */}
      <div className="edp-hero" style={{ borderLeftColor: eventColor }}>
        <div className="edp-hero-left">
          <div
            className="edp-hero-badge"
            style={{ backgroundColor: `${eventColor}1E`, borderColor: `${eventColor}55` }}
          >
            <span className="edp-hero-dot" style={{ backgroundColor: eventColor }} />
          </div>
          <div>
            <div className="edp-hero-title-row">
              <h1 className="edp-hero-name">{event.name}</h1>
              <span
                className={`edp-status-pill ${isOngoing ? 'edp-status-ongoing' : 'edp-status-past'}`}
                style={
                  isOngoing
                    ? { borderColor: `${eventColor}55`, color: eventColor, backgroundColor: `${eventColor}18` }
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
          <button
            type="button"
            className="edp-action-btn"
            onClick={() => setLinkOpen(true)}
          >
            <Link2 size={14} /> Link existing
          </button>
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
            type="button"
            className="edp-action-btn"
            onClick={handleDuplicate}
            disabled={duplicating}
          >
            <Copy size={14} /> {duplicating ? 'Copying…' : 'Duplicate'}
          </button>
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

      {/* Budget threshold alert banner */}
      {budgetAlertLevel !== 'ok' && summary.budgetUsedPct != null && summary.budgetRemaining != null && (
        <div
          className={`edp-alert-banner ${budgetAlertLevel === 'exceeded' ? 'edp-alert-exceeded' : 'edp-alert-warning'}`}
          role="status"
        >
          <AlertTriangle size={16} />
          <span>
            {budgetAlertLevel === 'exceeded'
              ? summary.budgetRemaining < 0
                ? `Over budget by ${formatCurrency(Math.abs(summary.budgetRemaining))} (${Math.round(summary.budgetUsedPct)}% of budget used).`
                : `Budget reached: ${Math.round(summary.budgetUsedPct)}% of ${formatCurrency(event.budget ?? 0)} used.`
              : `Approaching budget: ${Math.round(summary.budgetUsedPct)}% used, ${formatCurrency(summary.budgetRemaining)} remaining.`}
          </span>
        </div>
      )}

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
              <div className="edp-kpi-sub" style={{ color: summary.isOverBudget ? 'var(--accent-coral)' : budgetAlertLevel === 'warning' ? 'var(--accent-gold)' : 'var(--accent-teal)' }}>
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
                    backgroundColor: summary.isOverBudget
                      ? 'var(--accent-coral)'
                      : budgetAlertLevel === 'warning'
                        ? 'var(--accent-gold)'
                        : eventColor,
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
              : isOngoing
                ? 'Ongoing'
                : 'Completed'}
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
            {topCategory ? topCategory.name : '-'}
          </div>
          <div className="edp-kpi-sub">
            {topCategory
              ? `${formatCurrency(topCategory.amount)} (${topCategory.pct}%)`
              : 'No expenses logged yet'}
          </div>
        </motion.div>
      </motion.div>

      {/* AI Event Brief */}
      {eventTxns.length > 0 && (
        <InlineAIInsightCard
          title="AI Event Brief"
          subtitle="Budget pacing, burn rate, contributions & category takeaways"
          accent={eventColor}
          resetKey={`${event.id}:${eventTxns.length}:${summary.totalSpent}`}
          onRun={(signal) =>
            askFinanceAI(
              'Give a concise event spending brief in 3-4 bullet points: budget status, daily burn rate, top category driver, and one practical takeaway. Never use a markdown table.',
              buildEventDeepContext([event], eventTxns, todayIso, event.id),
              { maxTokens: 900, signal },
            )
          }
        />
      )}

      {/* Daily spend & burn-rate insights */}
      {summary.expenseCount > 0 && (
        <div className="edp-insights-card">
          <div className="edp-breakdown-header">
            <h2 className="edp-section-title">Daily pace &amp; payment split</h2>
            <span className="edp-insights-days">
              {burn.elapsedDays} {burn.elapsedDays === 1 ? 'day' : 'days'} elapsed
            </span>
          </div>

          <div className="edp-insight-stats">
            <div className="edp-insight-pill">
              <span className="edp-insight-label">Daily avg</span>
              <strong className="edp-insight-val">{formatCurrency(burn.avgPerDay)}/day</strong>
            </div>
            {burn.projectedTotal != null && (
              <div className="edp-insight-pill">
                <span className="edp-insight-label">Projected total</span>
                <strong
                  className="edp-insight-val"
                  style={
                    event.budget != null && burn.projectedTotal > event.budget
                      ? { color: 'var(--accent-coral)' }
                      : undefined
                  }
                >
                  {formatCurrency(burn.projectedTotal)}
                </strong>
              </div>
            )}
            {burn.safeDailyBudget != null && burn.remainingDays != null && (
              <div className="edp-insight-pill">
                <span className="edp-insight-label">Safe daily pace</span>
                <strong className="edp-insight-val" style={{ color: 'var(--accent-teal)' }}>
                  {formatCurrency(burn.safeDailyBudget)}/day ({burn.remainingDays}d left)
                </strong>
              </div>
            )}
          </div>

          {burn.dailyPoints.length >= 2 && (
            <div className="edp-daily-chart">
              <ResponsiveContainer width="100%" height={160}>
                <BarChart data={burn.dailyPoints} margin={{ top: 6, right: 8, bottom: 0, left: 0 }} barSize={16}>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                  <YAxis
                    tickFormatter={(v) => `${getActiveCurrencySymbol()}${v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : v}`}
                    tick={AXIS_TICK}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <Tooltip {...TOOLTIP_STYLE} formatter={(v) => formatCurrency(Number(v ?? 0))} />
                  <Bar dataKey="amount" name="Spent" fill={eventColor} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {burn.methodBreakdown.length > 0 && (
            <div className="edp-method-pills">
              {burn.methodBreakdown.map((m) => (
                <span key={m.method} className="edp-method-pill">
                  <span>{m.method}</span>
                  <strong>{formatCurrency(m.amount)}</strong>
                  <span className="edp-legend-pct">{m.pct}%</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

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
                style={{ flex: `${slice.amount} 0 0%`, minWidth: 4, backgroundColor: slice.color }}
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
              Custom categories just for this event, or promote any to your main list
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
                maxLength={60}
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
                style={{ borderColor: `${eventColor}44` }}
              >
                <span className="edp-legend-dot" style={{ backgroundColor: cat.color_hex ?? eventColor }} />
                <span className="edp-cat-chip-name">{cat.name}</span>
                <button
                  type="button"
                  className="edp-cat-chip-btn edp-cat-promote"
                  disabled={promotingCat || deletingCat}
                  onClick={() => promoteCategory(cat)}
                  title="Also add to main categories"
                  aria-label={`Promote ${cat.name} to main categories`}
                >
                  <ArrowUpRight size={13} />
                </button>
                <button
                  type="button"
                  className="edp-cat-chip-btn edp-cat-del"
                  disabled={deletingCat || promotingCat}
                  onClick={() => handleDeleteEventCategory(cat)}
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
            Transaction history ({hasTxnFilters ? `${filteredEventTxns.length} of ${eventTxns.length}` : eventTxns.length})
          </h2>
          {eventTxns.length > 0 && (
            <div className="edp-history-controls">
              <SearchToggle value={txnSearch} onChange={setTxnSearch} placeholder="Search transactions…" />
              {eventTxns.length > 1 && (
                <div className="edp-sort-chips">
                  {SORT_OPTIONS.map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={sort === val} className={`edp-sort-chip ${sort === val ? 'edp-sort-chip-active' : ''}`}
                      onClick={() => setSort(val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {eventTxns.length > 0 && (summary.incomeCount > 0 || txnCategoryOptions.length >= 2) && (
          <div className="edp-filter-row">
            {summary.incomeCount > 0 && (
              <div className="edp-sort-chips">
                {([
                  ['All', 'All'],
                  ['Expense', 'Expenses'],
                  ['Income', 'Contributions'],
                ] as const).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={txnTypeFilter === val} className={`edp-sort-chip ${txnTypeFilter === val ? 'edp-sort-chip-active' : ''}`}
                    onClick={() => setTxnTypeFilter(val)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {txnCategoryOptions.length >= 2 && (
              <div className="edp-sort-chips">
                <button
                  type="button"
                  className={`edp-sort-chip ${txnCatFilter === 'All' ? 'edp-sort-chip-active' : ''}`}
                  onClick={() => setTxnCatFilter('All')}
                >
                  All categories
                </button>
                {txnCategoryOptions.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={txnCatFilter === cat} className={`edp-sort-chip ${txnCatFilter === cat ? 'edp-sort-chip-active' : ''}`}
                    onClick={() => setTxnCatFilter(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {txnsLoading ? (
          <div className="edp-skeleton-list" />
        ) : eventTxns.length === 0 ? (
          <EmptyState
            icon={<Receipt size={40} />}
            title="No expenses for this event yet"
            description="Add your first expense for this event. It will count toward its month and appear right here."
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
        ) : filteredEventTxns.length === 0 ? (
          <EmptyState
            icon={<Receipt size={40} />}
            title="No matching transactions"
            description="No transactions in this event match your current search or filters."
            action={
              <button type="button" className="btn-ghost" onClick={clearTxnFilters}>
                Clear filters
              </button>
            }
          />
        ) : (
          <ExpenseList transactions={filteredEventTxns} onEdit={setEditingTxn} sort={sort} />
        )}
      </div>

      <AnimatePresence>
        {editOpen && <EventForm editing={event} onClose={() => setEditOpen(false)} />}
        {linkOpen && <LinkTransactionsModal event={event} onClose={() => setLinkOpen(false)} />}
        {completeModalOpen && (
          <CompleteEventModal
            eventName={event.name}
            startDate={event.start_date}
            defaultEndDate={suggestedEventEndDate(event, eventTxns, todayIso)}
            latestTxnDate={latestTxnDate}
            todayIso={todayIso}
            isPending={updatingStatus}
            onConfirm={handleConfirmComplete}
            onClose={() => setCompleteModalOpen(false)}
          />
        )}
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
