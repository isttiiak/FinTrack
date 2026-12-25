import { useMemo, useState } from 'react'
import ModalPortal from '@/components/common/ModalPortal'
import { motion } from 'framer-motion'
import { X, Search, Link2 } from 'lucide-react'
import { useExpenses, useBulkAssignEvent } from '@/hooks/useExpenses'
import { useModalA11y } from '@/hooks/useModalA11y'
import { safeEventColor } from '@/lib/events'
import { formatPaymentMethod } from '@/lib/region'
import { formatCurrency, formatDateShort, parseDate, round2, toISODateString } from '@/lib/utils'
import { scaleIn } from '@/lib/animations'
import type { FinEvent } from '@/types/event.types'
import './LinkTransactionsModal.css'

interface LinkTransactionsModalProps {
  event: FinEvent
  onClose: () => void
}

function shiftIsoDays(iso: string, deltaDays: number): string {
  const d = parseDate(iso)
  d.setDate(d.getDate() + deltaDays)
  return toISODateString(d)
}

export default function LinkTransactionsModal({ event, onClose }: LinkTransactionsModalProps) {
  useModalA11y(onClose)
  const { data: allTxns = [], isLoading } = useExpenses({ from: null, to: null })
  const { mutateAsync: bulkAssign, isPending } = useBulkAssignEvent()

  const [aroundDates, setAroundDates] = useState(true)
  const [includeOtherEvents, setIncludeOtherEvents] = useState(false)
  const [query, setQuery] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())

  const eventColor = safeEventColor(event.color_hex)
  const todayIso = useMemo(() => toISODateString(new Date()), [])
  const windowFrom = useMemo(() => shiftIsoDays(event.start_date, -7), [event.start_date])
  const windowTo = useMemo(
    () => shiftIsoDays(event.end_date ?? todayIso, 7),
    [event.end_date, todayIso],
  )

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase()
    return allTxns
      .filter((t) => {
        if (t.event_id === event.id) return false
        // Skip transactions bound to another event's scoped category so RLS WITH CHECK passes cleanly
        if (t.category?.event_id) return false
        if (!includeOtherEvents && t.event_id) return false
        if (aroundDates && (t.txn_date < windowFrom || t.txn_date > windowTo)) return false
        if (q) {
          const hay = [
            t.description,
            t.category?.name,
            t.payment_method,
            t.event?.name,
            String(t.amount),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
          if (!hay.includes(q)) return false
        }
        return true
      })
      .sort((a, b) => b.txn_date.localeCompare(a.txn_date))
  }, [allTxns, event.id, includeOtherEvents, aroundDates, windowFrom, windowTo, query])

  const allVisibleSelected =
    candidates.length > 0 && candidates.every((t) => selectedIds.has(t.id))

  const selectedSummary = useMemo(() => {
    let count = 0
    let spent = 0
    let received = 0
    for (const t of allTxns) {
      if (!selectedIds.has(t.id)) continue
      count += 1
      if (t.type === 'Income') received = round2(received + Number(t.amount))
      else spent = round2(spent + Number(t.amount))
    }
    return { count, spent, received }
  }, [allTxns, selectedIds])

  function toggleId(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleAllVisible() {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (allVisibleSelected) {
        for (const t of candidates) next.delete(t.id)
      } else {
        for (const t of candidates) next.add(t.id)
      }
      return next
    })
  }

  async function handleConfirm() {
    if (selectedSummary.count === 0 || isPending) return
    try {
      await bulkAssign({ transactionIds: Array.from(selectedIds), eventId: event.id })
      onClose()
    } catch {
      // useBulkAssignEvent already surfaces error toast
    }
  }

  return (
    <ModalPortal>
    <div className="ltm-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ltm-title"
        className="ltm-panel"
        variants={scaleIn}
        initial="initial"
        animate="animate"
        exit="exit"
      >
        <div className="ltm-header">
          <div>
            <h2 id="ltm-title" className="ltm-title">Link existing transactions</h2>
            <p className="ltm-sub">
              Attach past transactions to{' '}
              <strong style={{ color: eventColor }}>{event.name}</strong>
            </p>
          </div>
          <button type="button" aria-label="Close" className="ltm-close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="ltm-controls">
          <div className="ltm-search-wrap">
            <Search size={14} className="ltm-search-icon" />
            <input
              type="text"
              className="ltm-search"
              placeholder="Search transactions…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div className="ltm-toggles">
            <label className="ltm-check">
              <input
                type="checkbox"
                checked={aroundDates}
                onChange={(e) => setAroundDates(e.target.checked)}
              />
              <span>Around event dates ({formatDateShort(windowFrom)} – {formatDateShort(windowTo)})</span>
            </label>
            <label className="ltm-check">
              <input
                type="checkbox"
                checked={includeOtherEvents}
                onChange={(e) => setIncludeOtherEvents(e.target.checked)}
              />
              <span>Include other events</span>
            </label>
            {candidates.length > 0 && (
              <button type="button" className="ltm-select-all" onClick={toggleAllVisible}>
                {allVisibleSelected ? 'Clear visible' : `Select all (${candidates.length})`}
              </button>
            )}
          </div>
        </div>

        <div className="ltm-list">
          {isLoading ? (
            <div className="ltm-empty">Loading transactions…</div>
          ) : candidates.length === 0 ? (
            <div className="ltm-empty">
              No matching transactions found.
              {aroundDates && ' Try unchecking "Around event dates" to browse all history.'}
            </div>
          ) : (
            candidates.map((t) => {
              const checked = selectedIds.has(t.id)
              const label = t.description || t.category?.name || 'Transaction'
              return (
                <label
                  key={t.id}
                  className={`ltm-row${checked ? ' ltm-row-selected' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleId(t.id)}
                  />
                  <div className="ltm-row-body">
                    <div className="ltm-row-top">
                      <span className="ltm-row-name">{label}</span>
                      {t.event && (
                        <span
                          className="ltm-event-tag"
                          style={{ borderColor: `${safeEventColor(t.event.color_hex)}55`, color: safeEventColor(t.event.color_hex) }}
                        >
                          {t.event.name}
                        </span>
                      )}
                    </div>
                    <div className="ltm-row-meta">
                      <span>{formatDateShort(t.txn_date)}</span>
                      {t.category?.name && <span>· {t.category.name}</span>}
                      {t.payment_method && <span>· {formatPaymentMethod(t.payment_method)}</span>}
                    </div>
                  </div>
                  <div className={`ltm-row-amount${t.type === 'Income' ? ' ltm-income' : ''}`}>
                    {t.type === 'Income' ? '+' : '−'}{formatCurrency(t.amount)}
                  </div>
                </label>
              )
            })
          )}
        </div>

        <div className="ltm-footer">
          <div className="ltm-summary">
            {selectedSummary.count > 0
              ? [
                  `${selectedSummary.count} selected`,
                  selectedSummary.spent > 0 && `${formatCurrency(selectedSummary.spent)} spent`,
                  selectedSummary.received > 0 && `${formatCurrency(selectedSummary.received)} received`,
                ].filter(Boolean).join(' · ')
              : 'Select transactions to link'}
          </div>
          <div className="ltm-actions">
            <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
            <button
              type="button"
              className="btn-primary ltm-submit"
              disabled={selectedSummary.count === 0 || isPending}
              onClick={handleConfirm}
            >
              <Link2 size={14} />{' '}
              {isPending
                ? 'Linking…'
                : `Link ${selectedSummary.count || ''} transaction${selectedSummary.count === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      </motion.div>
    </div>
    </ModalPortal>
  )
}
