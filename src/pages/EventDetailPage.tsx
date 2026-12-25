import { useMemo, useState } from 'react'
import { useParams, useNavigate } from '@tanstack/react-router'
import { motion, AnimatePresence } from 'framer-motion'
import * as Tabs from '@radix-ui/react-tabs'
import { ArrowLeft, CalendarDays, Link2, Plus, Receipt, SearchX } from 'lucide-react'
import { useEvents, useUpdateEvent, useDeleteEvent, useDuplicateEvent } from '@/hooks/useEvents'
import { useExpenses } from '@/hooks/useExpenses'
import { useEventCategories } from '@/hooks/useCategories'
import { useIsExpensesOnly } from '@/hooks/useTrackingMode'
import {
  computeEventBurnMetrics,
  computeEventSummary,
  formatEventDateRange,
  safeEventColor,
  suggestedEventEndDate,
} from '@/lib/events'
import { buildEventDeepContext } from '@/lib/aiContext'
import { askFinanceAI } from '@/lib/aiMoney'
import { exportEventCsv, exportEventExcel } from '@/lib/export'
import { toISODateString } from '@/lib/utils'
import { fadeUp } from '@/lib/animations'
import { useConfirmStore } from '@/stores/confirmStore'
import { useUIStore } from '@/stores/uiStore'
import InlineAIInsightCard from '@/components/ai/InlineAIInsightCard'
import ExpenseForm from '@/components/expenses/ExpenseForm'
import EventForm from '@/components/events/EventForm'
import EventSettingsMenu from '@/components/events/EventSettingsMenu'
import EventOverviewTab from '@/components/events/EventOverviewTab'
import EventTransactionsTab from '@/components/events/EventTransactionsTab'
import EventInsightsTab from '@/components/events/EventInsightsTab'
import EventContributionsTab from '@/components/events/EventContributionsTab'
import EventCategoriesModal from '@/components/events/EventCategoriesModal'
import CompleteEventModal from '@/components/events/CompleteEventModal'
import LinkTransactionsModal from '@/components/events/LinkTransactionsModal'
import { DEFAULT_TXN_VIEW, type EventTxnView } from '@/components/events/eventTxnView'
import EmptyState from '@/components/common/EmptyState'
import ErrorBanner from '@/components/common/ErrorBanner'
import type { Transaction } from '@/types/expense.types'
import './EventDetailPage.css'

type Tab = 'overview' | 'transactions' | 'insights' | 'contributions'

export default function EventDetailPage() {
  const { eventId } = useParams({ strict: false }) as { eventId: string }
  // A new event starts fresh, so a filter or tab never carries over from the last one
  return <EventDetail key={eventId} eventId={eventId} />
}

function EventDetail({ eventId }: { eventId: string }) {
  const navigate = useNavigate()
  const { data: events = [], isLoading: eventsLoading, isError: eventsError, refetch: refetchEvents } = useEvents()
  const event = events.find((e) => e.id === eventId)
  const { data: eventTxns = [], isLoading: txnsLoading, isError: txnsError, refetch: refetchTxns } = useExpenses(
    { from: null, to: null, event_filter: event?.id },
    { enabled: Boolean(event?.id) },
  )

  const { mutateAsync: updateEvent, isPending: updatingStatus } = useUpdateEvent()
  const { mutateAsync: deleteEvent, isPending: deleting } = useDeleteEvent()
  const { mutateAsync: duplicateEvent, isPending: duplicating } = useDuplicateEvent()
  const { data: eventCategories = [] } = useEventCategories(event?.id)
  const confirm = useConfirmStore((s) => s.confirm)
  const addToast = useUIStore((s) => s.addToast)
  const isExpensesOnly = useIsExpensesOnly()

  const [tab, setTab] = useState<Tab>('overview')
  const [txnView, setTxnView] = useState<EventTxnView>(DEFAULT_TXN_VIEW)
  const [editOpen, setEditOpen] = useState(false)
  const [linkOpen, setLinkOpen] = useState(false)
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const [completeOpen, setCompleteOpen] = useState(false)
  const [addTxnType, setAddTxnType] = useState<'Expense' | 'Income' | null>(null)
  const [editingTxn, setEditingTxn] = useState<Transaction | null>(null)
  const [exporting, setExporting] = useState(false)

  const todayIso = toISODateString(new Date())
  const summary = useMemo(() => (event ? computeEventSummary(event, eventTxns) : null), [event, eventTxns])
  const burn = useMemo(
    () => (event ? computeEventBurnMetrics(event, eventTxns, todayIso) : null),
    [event, eventTxns, todayIso],
  )
  const latestTxnDate = useMemo(
    () => eventTxns.reduce<string | null>((max, t) => (!max || t.txn_date > max ? t.txn_date : max), null),
    [eventTxns],
  )

  const backLink = (
    <button type="button" className="edp-back" onClick={() => navigate({ to: '/events' })}>
      <ArrowLeft size={15} /> Events
    </button>
  )

  if (eventsLoading) {
    return (
      <div className="edp-page">
        {backLink}
        <div className="edp-skeleton" />
      </div>
    )
  }

  if (eventsError || txnsError) {
    return (
      <div className="edp-page">
        {backLink}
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
        {backLink}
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
  const hasTxns = eventTxns.length > 0
  const endsLater = event.end_date != null && todayIso >= event.start_date && todayIso < event.end_date
  const tabs: Array<{ key: Tab; label: string; count?: number }> = [
    { key: 'overview', label: 'Overview' },
    { key: 'transactions', label: 'Transactions', count: eventTxns.length },
    { key: 'insights', label: 'Insights' },
  ]
  if (!isExpensesOnly || summary.incomeCount > 0) {
    tabs.push({ key: 'contributions', label: 'Contributions', count: summary.incomeCount })
  }
  // Deleting the last contribution can take its tab away
  const activeTab = tabs.some((t) => t.key === tab) ? tab : 'overview'

  function openCategory(category: string) {
    setTxnView({ ...DEFAULT_TXN_VIEW, type: 'Expense', category })
    setTab('transactions')
  }

  async function handleExportExcel() {
    if (!event || !summary || exporting) return
    setExporting(true)
    try {
      await exportEventExcel(event, summary, eventTxns)
    } catch {
      addToast({ type: 'error', message: 'Could not export Excel file. Please try again.' })
    } finally {
      setExporting(false)
    }
  }

  async function handleToggleStatus() {
    if (!event) return
    // Ask for the real end when there is none, or when closing before the planned one
    if (isOngoing && (!event.end_date || endsLater)) {
      setCompleteOpen(true)
      return
    }
    try {
      await updateEvent({ id: event.id, status: isOngoing ? 'completed' : 'active' })
    } catch {
      // useUpdateEvent already surfaces error toast
    }
  }

  async function handleConfirmComplete(endDate: string | null) {
    if (!event) return
    try {
      await updateEvent({ id: event.id, status: 'completed', ...(endDate ? { end_date: endDate } : {}) })
      setCompleteOpen(false)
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
    const count = eventCategories.length
    const catWarning = count > 0
      ? ` Its ${count} custom event ${count === 1 ? 'category' : 'categories'} will be deleted, and transactions using ${count === 1 ? 'it' : 'them'} will become uncategorised.`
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

  const noTransactions = (
    <EmptyState
      icon={<Receipt size={40} />}
      title="No transactions yet"
      description="Add your first expense, or link ones you already saved. They still count toward their own month."
      action={
        <div className="edp-empty-actions">
          <button type="button" className="btn-primary" onClick={() => setAddTxnType('Expense')}>
            <Plus size={15} /> Add first expense
          </button>
          <button type="button" className="btn-ghost" onClick={() => setLinkOpen(true)}>
            <Link2 size={15} /> Link existing
          </button>
        </div>
      }
    />
  )

  return (
    <motion.div className="edp-page" variants={fadeUp} initial="initial" animate="animate">
      {backLink}

      <header className="edp-header">
        <div className="edp-header-text">
          <div className="edp-title-row">
            <span className="edp-title-dot" style={{ backgroundColor: eventColor }} />
            <h1 className="edp-title">{event.name}</h1>
            <span className={`edp-pill${isOngoing ? ' edp-pill-on' : ''}`}>{isOngoing ? 'Ongoing' : 'Past'}</span>
          </div>
          <div className="edp-meta">
            <CalendarDays size={13} /> {formatEventDateRange(event.start_date, event.end_date)}
          </div>
          {event.description && <p className="edp-desc">{event.description}</p>}
        </div>
        <div className="edp-header-actions">
          <button type="button" className="btn-primary edp-add-btn" onClick={() => setAddTxnType('Expense')}>
            <Plus size={16} /> Add expense
          </button>
          <EventSettingsMenu
            isOngoing={isOngoing}
            busy={updatingStatus || duplicating || deleting || exporting}
            canExport={hasTxns}
            onEdit={() => setEditOpen(true)}
            onCategories={() => setCategoriesOpen(true)}
            onToggleStatus={handleToggleStatus}
            onDuplicate={handleDuplicate}
            onExportExcel={handleExportExcel}
            onExportCsv={() => exportEventCsv(event, eventTxns)}
            onDelete={handleDelete}
          />
        </div>
      </header>

      <Tabs.Root value={activeTab} onValueChange={(value) => setTab(value as Tab)}>
        <Tabs.List className="edp-tabs" aria-label="Event sections">
          {tabs.map((t) => (
            <Tabs.Trigger key={t.key} value={t.key} className="edp-tab">
              {t.label}
              {t.count ? <span className="edp-tab-count">{t.count}</span> : null}
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        {txnsLoading ? (
          <div className="edp-skeleton" />
        ) : (
          <>
            <Tabs.Content value="overview" className="edp-panel">
              {hasTxns ? (
                <EventOverviewTab
                  event={event}
                  summary={summary}
                  burn={burn}
                  transactions={eventTxns}
                  eventColor={eventColor}
                  todayIso={todayIso}
                  onSetBudget={() => setEditOpen(true)}
                  onMarkPast={handleToggleStatus}
                  onEditTxn={setEditingTxn}
                  onOpenCategory={openCategory}
                  onSeeTransactions={() => setTab('transactions')}
                  onSeeInsights={() => setTab('insights')}
                  onSeeContributions={() => setTab('contributions')}
                />
              ) : noTransactions}
            </Tabs.Content>

            <Tabs.Content value="transactions" className="edp-panel">
              {hasTxns ? (
                <EventTransactionsTab
                  transactions={eventTxns}
                  view={txnView}
                  onViewChange={setTxnView}
                  onEditTxn={setEditingTxn}
                  onLink={() => setLinkOpen(true)}
                />
              ) : noTransactions}
            </Tabs.Content>

            {/* Stays mounted, so an AI answer is still there after looking at another tab */}
            <Tabs.Content value="insights" className="edp-panel" forceMount hidden={activeTab !== 'insights'}>
              {summary.expenseCount > 0 ? (
                <div className="edp-stack">
                  {activeTab === 'insights' && (
                    <EventInsightsTab
                      event={event}
                      summary={summary}
                      burn={burn}
                      eventColor={eventColor}
                      onOpenCategory={openCategory}
                      onManageCategories={() => setCategoriesOpen(true)}
                    />
                  )}
                  <InlineAIInsightCard
                    title="AI event brief"
                    subtitle="A short read on budget, pace and where the money went"
                    accent={eventColor}
                    resetKey={`${event.id}:${eventTxns.length}:${summary.totalSpent}:${summary.totalIncome}:${event.budget ?? ''}`}
                    onRun={(signal) =>
                      askFinanceAI(
                        'Give a concise event spending brief in 3-4 bullet points: budget status, daily burn rate, top category driver, and one practical takeaway. Never use a markdown table.',
                        buildEventDeepContext([event], eventTxns, todayIso, event.id),
                        { maxTokens: 900, signal },
                      )
                    }
                  />
                </div>
              ) : (
                <EmptyState
                  icon={<Receipt size={40} />}
                  title="Nothing to show yet"
                  description="Daily pace, categories and payment methods appear after the first expense."
                />
              )}
            </Tabs.Content>

            <Tabs.Content value="contributions" className="edp-panel">
              <EventContributionsTab
                summary={summary}
                transactions={eventTxns}
                onAdd={isExpensesOnly ? undefined : () => setAddTxnType('Income')}
                onEditTxn={setEditingTxn}
              />
            </Tabs.Content>
          </>
        )}
      </Tabs.Root>

      <AnimatePresence>
        {editOpen && <EventForm key="edit" editing={event} onClose={() => setEditOpen(false)} />}
        {linkOpen && <LinkTransactionsModal key="link" event={event} onClose={() => setLinkOpen(false)} />}
        {categoriesOpen && (
          <EventCategoriesModal
            key="categories"
            event={event}
            transactions={eventTxns}
            onClose={() => setCategoriesOpen(false)}
          />
        )}
        {completeOpen && (
          <CompleteEventModal
            key="complete"
            eventName={event.name}
            startDate={event.start_date}
            plannedEndDate={event.end_date}
            defaultEndDate={endsLater ? todayIso : suggestedEventEndDate(event, eventTxns, todayIso)}
            latestTxnDate={latestTxnDate}
            todayIso={todayIso}
            isPending={updatingStatus}
            onConfirm={handleConfirmComplete}
            onClose={() => setCompleteOpen(false)}
          />
        )}
        {addTxnType && (
          <ExpenseForm
            key="add"
            defaultType={addTxnType}
            defaultEventId={event.id}
            onClose={() => setAddTxnType(null)}
          />
        )}
        {editingTxn && <ExpenseForm key="edit-txn" editing={editingTxn} onClose={() => setEditingTxn(null)} />}
      </AnimatePresence>
    </motion.div>
  )
}
