import { useMemo, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { motion, AnimatePresence } from 'framer-motion'
import { Plus, CalendarDays, Edit2, Receipt, Sparkles, History, Copy, AlertTriangle } from 'lucide-react'
import { useEvents, useDuplicateEvent } from '@/hooks/useEvents'
import { useExpenses } from '@/hooks/useExpenses'
import {
  computeEventSummary,
  formatBudgetPct,
  formatEventDateRange,
  getEventBudgetAlertLevel,
  safeEventColor,
  sortEventList,
  type EventSort,
} from '@/lib/events'
import { formatCurrency, round2 } from '@/lib/utils'
import { fadeUp, staggerContainer, staggerItem } from '@/lib/animations'
import EventForm from '@/components/events/EventForm'
import ExpenseForm from '@/components/expenses/ExpenseForm'
import EmptyState from '@/components/common/EmptyState'
import ErrorBanner from '@/components/common/ErrorBanner'
import SearchToggle from '@/components/common/SearchToggle'
import SelectDropdown from '@/components/common/SelectDropdown'
import AnimatedNumber from '@/components/common/AnimatedNumber'
import type { FinEvent } from '@/types/event.types'
import type { Transaction } from '@/types/expense.types'
import './EventsPage.css'

type StatusFilter = 'all' | 'active' | 'completed'

export default function EventsPage() {
  const navigate = useNavigate()
  const eventsQ = useEvents()
  const txnsQ = useExpenses({ from: null, to: null, event_filter: 'Events' })
  const { data: events = [], isLoading } = eventsQ
  const { data: eventTxns = [] } = txnsQ
  const { mutateAsync: duplicateEvent, isPending: duplicating } = useDuplicateEvent()

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [sort, setSort] = useState<EventSort>('newest')
  const [createOpen, setCreateOpen] = useState(false)
  const [editingEvent, setEditingEvent] = useState<FinEvent | null>(null)
  const [quickExpenseEventId, setQuickExpenseEventId] = useState<string | null>(null)

  const summariesById = useMemo(() => {
    const byEvent = new Map<string, Transaction[]>()
    for (const t of eventTxns) {
      if (!t.event_id) continue
      const list = byEvent.get(t.event_id)
      if (list) list.push(t)
      else byEvent.set(t.event_id, [t])
    }
    const map = new Map<string, ReturnType<typeof computeEventSummary>>()
    for (const ev of events) {
      map.set(ev.id, computeEventSummary(ev, byEvent.get(ev.id) ?? []))
    }
    return map
  }, [events, eventTxns])

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase()
    const matched = events.filter((ev) => {
      if (statusFilter !== 'all' && ev.status !== statusFilter) return false
      if (!q) return true
      return (
        ev.name.toLowerCase().includes(q) ||
        (ev.description?.toLowerCase().includes(q) ?? false)
      )
    })
    return sortEventList(matched, summariesById, sort)
  }, [events, search, statusFilter, sort, summariesById])

  const ongoingEvents = useMemo(
    () => filteredEvents.filter((ev) => ev.status === 'active'),
    [filteredEvents],
  )
  const pastEvents = useMemo(
    () => filteredEvents.filter((ev) => ev.status === 'completed'),
    [filteredEvents],
  )

  const kpis = useMemo(() => {
    let activeCount = 0
    let activeSpend = 0
    let pastCount = 0
    let totalSpend = 0
    let totalIncome = 0
    let totalTxns = 0

    for (const ev of events) {
      const s = summariesById.get(ev.id)
      const spent = s?.totalSpent ?? 0
      const income = s?.totalIncome ?? 0
      const count = s?.transactionCount ?? 0
      if (ev.status === 'active') {
        activeCount += 1
        activeSpend = round2(activeSpend + spent)
      } else {
        pastCount += 1
      }
      totalSpend = round2(totalSpend + spent)
      totalIncome = round2(totalIncome + income)
      totalTxns += count
    }

    return {
      activeCount,
      activeSpend,
      pastCount,
      totalSpend,
      totalIncome,
      netSpend: round2(totalSpend - totalIncome),
      totalTxns,
    }
  }, [events, summariesById])

  async function handleDuplicate(ev: FinEvent) {
    if (duplicating) return
    try {
      const created = await duplicateEvent(ev)
      setEditingEvent(created)
    } catch {
      // useDuplicateEvent already surfaces error toast
    }
  }

  function renderEventCard(ev: FinEvent) {
    const summary = summariesById.get(ev.id)
    const totalSpent = summary?.totalSpent ?? 0
    const txnCount = summary?.transactionCount ?? 0
    const budgetPct = summary?.budgetUsedPct ?? null
    const alertLevel = summary ? getEventBudgetAlertLevel(summary) : 'ok'
    const isOngoing = ev.status === 'active'
    const eventColor = safeEventColor(ev.color_hex)

    return (
      <motion.article
        key={ev.id}
        className="ev-card"
        style={{ borderLeftColor: eventColor }}
        variants={staggerItem}
        onClick={() => navigate({ to: '/events/$eventId', params: { eventId: ev.id } })}
      >
        <div className="ev-card-top">
          <div className="ev-card-title-row">
            <span className="ev-color-dot" style={{ backgroundColor: eventColor }} />
            <h3 className="ev-card-name">
              <Link
                to="/events/$eventId"
                params={{ eventId: ev.id }}
                className="ev-card-title-link"
                onClick={(e) => e.stopPropagation()}
              >
                {ev.name}
              </Link>
            </h3>
            <span
              className={`ev-status-pill ${isOngoing ? 'ev-status-ongoing' : 'ev-status-past'}`}
              style={isOngoing ? { borderColor: `${eventColor}55`, color: eventColor, backgroundColor: `${eventColor}18` } : undefined}
            >
              {isOngoing ? 'Ongoing' : 'Past'}
            </span>
            {alertLevel !== 'ok' && (
              <span
                className={`ev-alert-badge ${alertLevel === 'exceeded' ? 'ev-alert-badge-exceeded' : 'ev-alert-badge-warning'}`}
              >
                <AlertTriangle size={10} /> {summary?.isOverBudget ? 'Over' : alertLevel === 'exceeded' ? 'Used up' : '80%+'}
              </span>
            )}
          </div>

          <div
            className="ev-card-actions"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {isOngoing && (
              <button
                type="button"
                className="ev-card-btn ev-card-btn-add"
                onClick={() => setQuickExpenseEventId(ev.id)}
                title={`Add expense to ${ev.name}`}
              >
                <Plus size={13} /> Expense
              </button>
            )}
            <button
              type="button"
              className="ev-card-btn"
              onClick={() => handleDuplicate(ev)}
              disabled={duplicating}
              aria-label={`Duplicate ${ev.name}`}
              title="Duplicate event"
            >
              <Copy size={13} />
            </button>
            <button
              type="button"
              className="ev-card-btn"
              onClick={() => setEditingEvent(ev)}
              aria-label={`Edit ${ev.name}`}
              title="Edit event"
            >
              <Edit2 size={13} />
            </button>
          </div>
        </div>

        <div className="ev-card-meta">
          <span className="ev-card-date">
            <CalendarDays size={12} /> {formatEventDateRange(ev.start_date, ev.end_date)}
          </span>
          {ev.description && <span className="ev-card-desc">· {ev.description}</span>}
        </div>

        <div className="ev-card-bottom">
          <div>
            <div className="ev-card-amount">{formatCurrency(totalSpent)}</div>
            {summary && summary.totalIncome > 0 && (
              <div className="ev-card-net">
                {summary.netSpent < 0
                  ? `${formatCurrency(Math.abs(summary.netSpent))} left over`
                  : `Your cost: ${formatCurrency(summary.netSpent)}`}
              </div>
            )}
            <div className="ev-card-count">
              {txnCount} {txnCount === 1 ? 'transaction' : 'transactions'}
            </div>
          </div>

          {ev.budget != null && ev.budget > 0 && budgetPct != null && (
            <div className="ev-card-budget">
              <div className="ev-card-budget-labels">
                <span>Budget {formatCurrency(ev.budget)}</span>
                <span className={summary?.isOverBudget ? 'ev-over' : alertLevel === 'warning' ? 'ev-warn' : ''}>
                  {summary ? formatBudgetPct(summary) : ''}
                </span>
              </div>
              <div className="ev-progress-track">
                <div
                  className="ev-progress-fill"
                  style={{
                    width: `${Math.min(100, budgetPct)}%`,
                    backgroundColor: summary?.isOverBudget
                      ? 'var(--accent-coral)'
                      : alertLevel === 'warning'
                        ? 'var(--accent-gold)'
                        : eventColor,
                  }}
                />
              </div>
            </div>
          )}
        </div>
      </motion.article>
    )
  }

  return (
    <motion.div variants={fadeUp} initial="initial" animate="animate" className="events-page">
      <div className="events-header">
        <div>
          <h1 className="page-title">Events</h1>
          <p className="page-subtitle">Track trips, hangouts, ceremonies &amp; occasional spending</p>
        </div>
        <motion.button
          className="btn-primary events-add-btn"
          onClick={() => setCreateOpen(true)}
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.97 }}
        >
          <Plus size={16} /> New event
        </motion.button>
      </div>

      {(eventsQ.isError || txnsQ.isError) && (
        <ErrorBanner onRetry={() => { eventsQ.refetch(); txnsQ.refetch() }} />
      )}

      {events.length > 0 && (
        <motion.div className="ev-kpi-grid" variants={staggerContainer} initial="initial" animate="animate">
          <motion.div className="ev-kpi-card ev-kpi-teal" variants={staggerItem}>
            <div className="ev-kpi-icon"><Sparkles size={16} /></div>
            <div className="ev-kpi-label">Ongoing</div>
            <div className="ev-kpi-value">{kpis.activeCount}</div>
            <div className="ev-kpi-sub">{formatCurrency(kpis.activeSpend)} spent so far</div>
          </motion.div>

          <motion.div className="ev-kpi-card ev-kpi-coral" variants={staggerItem}>
            <div className="ev-kpi-icon"><Receipt size={16} /></div>
            <div className="ev-kpi-label">Total Event Spend</div>
            <AnimatedNumber value={kpis.totalSpend} className="ev-kpi-value" />
            <div className="ev-kpi-sub">
              {kpis.totalIncome > 0
                ? `${kpis.netSpend < 0 ? `${formatCurrency(-kpis.netSpend)} left over` : `Your cost: ${formatCurrency(kpis.netSpend)}`} after ${formatCurrency(kpis.totalIncome)} contributions`
                : `${kpis.totalTxns} ${kpis.totalTxns === 1 ? 'transaction' : 'transactions'} across ${events.length} ${events.length === 1 ? 'event' : 'events'}`}
            </div>
          </motion.div>

          <motion.div className="ev-kpi-card ev-kpi-gold" variants={staggerItem}>
            <div className="ev-kpi-icon"><History size={16} /></div>
            <div className="ev-kpi-label">Past Events</div>
            <div className="ev-kpi-value">{kpis.pastCount}</div>
            <div className="ev-kpi-sub">Completed &amp; archived</div>
          </motion.div>
        </motion.div>
      )}

      {events.length > 0 && (
        <div className="ev-toolbar">
          <div className="ev-status-tabs" role="tablist" aria-label="Filter events by status">
            {([
              ['all', `All (${events.length})`],
              ['active', `Ongoing (${kpis.activeCount})`],
              ['completed', `Past (${kpis.pastCount})`],
            ] as const).map(([val, label]) => (
              <button
                key={val}
                type="button"
                role="tab"
                aria-selected={statusFilter === val}
                className={`ev-tab-btn${statusFilter === val ? ' ev-tab-btn-active' : ''}`}
                onClick={() => setStatusFilter(val)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="ev-toolbar-right">
            <SelectDropdown
              ariaLabel="Sort events"
              className="ev-sort-trigger"
              value={sort}
              onChange={(v) => setSort(v as EventSort)}
              options={[
                { value: 'newest', label: 'Newest' },
                { value: 'highest_spend', label: 'Highest Spend' },
                { value: 'budget_pct', label: 'Budget % Used' },
              ]}
            />
            <SearchToggle value={search} onChange={setSearch} placeholder="Search events…" />
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="ev-skeleton-grid">
          <div className="ev-skeleton" />
          <div className="ev-skeleton" />
        </div>
      ) : events.length === 0 ? (
        <EmptyState
          icon={<CalendarDays size={44} />}
          title="No events yet"
          description="Create an event for a trip, wedding, hangout, or admission cost to keep all related expenses grouped together."
          action={
            <button
              className="btn-primary"
              onClick={() => setCreateOpen(true)}
              style={{ display: 'flex', alignItems: 'center', gap: 8 }}
            >
              <Plus size={15} /> Create first event
            </button>
          }
        />
      ) : filteredEvents.length === 0 ? (
        <EmptyState
          icon={<CalendarDays size={40} />}
          title="No matching events"
          description="No events match your current search or filter."
          action={
            <button className="btn-ghost" onClick={() => { setSearch(''); setStatusFilter('all') }}>
              Clear filters
            </button>
          }
        />
      ) : (
        <div className="ev-sections">
          {(statusFilter === 'all' || statusFilter === 'active') && (
            <section className="ev-section">
              <div className="ev-section-header">
                <h2 className="ev-section-title">Ongoing events</h2>
                <span className="ev-section-count">{ongoingEvents.length}</span>
              </div>
              {ongoingEvents.length === 0 ? (
                <div className="ev-section-empty">
                  No ongoing events right now. Start one when a trip, hangout, or occasion begins.
                </div>
              ) : (
                <motion.div className="ev-card-grid" variants={staggerContainer} initial="initial" animate="animate">
                  {ongoingEvents.map(renderEventCard)}
                </motion.div>
              )}
            </section>
          )}

          {(statusFilter === 'all' || statusFilter === 'completed') && (
            <section className="ev-section">
              <div className="ev-section-header">
                <h2 className="ev-section-title">Past events</h2>
                <span className="ev-section-count">{pastEvents.length}</span>
              </div>
              {pastEvents.length === 0 ? (
                <div className="ev-section-empty">
                  Completed events will appear here once you mark an ongoing event as past.
                </div>
              ) : (
                <motion.div className="ev-card-grid" variants={staggerContainer} initial="initial" animate="animate">
                  {pastEvents.map(renderEventCard)}
                </motion.div>
              )}
            </section>
          )}
        </div>
      )}

      <AnimatePresence>
        {createOpen && <EventForm onClose={() => setCreateOpen(false)} />}
        {editingEvent && (
          <EventForm editing={editingEvent} onClose={() => setEditingEvent(null)} />
        )}
        {quickExpenseEventId && (
          <ExpenseForm
            defaultEventId={quickExpenseEventId}
            onClose={() => setQuickExpenseEventId(null)}
          />
        )}
      </AnimatePresence>
    </motion.div>
  )
}
