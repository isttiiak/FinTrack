import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { cn, formatDate, relativeTime } from '@/lib/utils'
import { formatMoney } from '@/lib/household'
import { activityState, activityText } from '@/lib/householdActivity'
import { RequestActions, WaitingPaymentActions } from './MoneyActions'
import type { SettleFormInitial } from './SettleForm'
import type {
  Household,
  HouseholdActivity,
  HouseholdMember,
  HouseholdSettlement,
  PaymentRequest,
} from '@/types/household.types'

interface ActivityLogPanelProps {
  household: Household
  activity: HouseholdActivity[]
  members: HouseholdMember[]
  settlements: HouseholdSettlement[]
  paymentRequests: PaymentRequest[]
  meId: string | null
  isAdmin: boolean
  onOpenSettle: (initial: SettleFormInitial) => void
  onOpenRequestPayment: (initial: { fromMember: string; amount: number }) => void
}

interface DiffRow {
  label: string
  before?: string
  after: string
}

function buildMetadataRows(
  act: HouseholdActivity,
  members: HouseholdMember[],
  currency: string,
): DiffRow[] {
  const meta = act.metadata ?? {}
  const rows: DiffRow[] = []
  const fmt = (val: unknown) =>
    typeof val === 'number' ? formatMoney(val, currency) : String(val ?? '-')
  const memberName = (id: unknown) => {
    if (typeof id !== 'string') return String(id ?? '-')
    return members.find((m) => m.id === id)?.name ?? id
  }

  // Before/after expense diff
  const before = meta.before && typeof meta.before === 'object' ? (meta.before as Record<string, unknown>) : null
  const after = meta.after && typeof meta.after === 'object' ? (meta.after as Record<string, unknown>) : null
  if (before && after) {
    if (before.description !== after.description) {
      rows.push({
        label: 'Description',
        before: String(before.description ?? '-'),
        after: String(after.description ?? '-'),
      })
    }
    if (Number(before.amount) !== Number(after.amount)) {
      rows.push({
        label: 'Amount',
        before: fmt(Number(before.amount)),
        after: fmt(Number(after.amount)),
      })
    }
    if (before.paid_by !== after.paid_by) {
      rows.push({
        label: 'Paid by',
        before: memberName(before.paid_by),
        after: memberName(after.paid_by),
      })
    }
    if (before.date !== after.date) {
      rows.push({
        label: 'Date',
        before: before.date ? formatDate(String(before.date)) : '-',
        after: after.date ? formatDate(String(after.date)) : '-',
      })
    }
    if (rows.length === 0) {
      rows.push({ label: 'Changes', after: 'Updated split shares, category, or notes' })
    }
    return rows
  }

  // Role changes
  if (meta.old_role && meta.new_role) {
    rows.push({
      label: 'Role',
      before: String(meta.old_role),
      after: String(meta.new_role),
    })
  }

  // Ownership transfer
  if (meta.from_member && meta.to_member && act.action === 'ownership_transferred') {
    rows.push({
      label: 'Owner',
      before: memberName(meta.from_member),
      after: memberName(meta.to_member),
    })
  }

  // Changed payment
  if (act.action === 'settlement_changed' && Number(meta.amount) !== Number(meta.new_amount)) {
    rows.push({ label: 'Amount', before: fmt(Number(meta.amount)), after: fmt(Number(meta.new_amount)) })
  }

  // Void / Reject reason
  if (typeof meta.reason === 'string' && meta.reason.trim()) {
    rows.push({ label: 'Reason', after: meta.reason })
  }

  // Deleted expense snapshot
  if (act.action === 'expense_deleted' && meta.description) {
    rows.push({ label: 'Deleted item', after: String(meta.description) })
    if (meta.amount !== undefined) rows.push({ label: 'Amount', after: fmt(Number(meta.amount)) })
    if (meta.date) rows.push({ label: 'Expense date', after: formatDate(String(meta.date)) })
  }

  // Proxy note
  if (meta.proxy === true) {
    rows.push({ label: 'Verification', after: 'Submitted or verified via admin offline proxy' })
  }

  return rows
}

const TONE_CLASS = { pending: 'hh-badge-pending', verified: 'hh-badge-verified', voided: 'hh-badge-voided', plain: '' }

export default function ActivityLogPanel({
  household,
  activity,
  members,
  settlements,
  paymentRequests,
  meId,
  isAdmin,
  onOpenSettle,
  onOpenRequestPayment,
}: ActivityLogPanelProps) {
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set())

  if (activity.length === 0) {
    return (
      <div className="hh-empty">
        No activity recorded yet. Expense edits, payment verifications, voids, and role changes appear here permanently.
      </div>
    )
  }

  function toggleOpen(id: string) {
    setOpenIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div className="hh-list">
      {activity.map((act) => {
        const actor = act.actor_member_id
          ? members.find((m) => m.id === act.actor_member_id)
          : null
        const diffRows = buildMetadataRows(act, members, household.currency)
        const state = activityState(act, activity, settlements, paymentRequests)
        const payment = act.action === 'settlement_submitted'
          ? settlements.find((s) => s.id === act.entity_id && s.status === 'pending')
          : undefined
        const request = act.action === 'payment_requested'
          ? paymentRequests.find((r) => r.id === act.entity_id && r.status === 'open')
          : undefined
        const mine = { household, members, meId, isAdmin }
        const hasDetails = diffRows.length > 0
        const isOpen = openIds.has(act.id)

        return (
          <div key={act.id} className="hh-row">
            <button
              type="button"
              className="hh-row-main"
              style={{ cursor: hasDetails ? 'pointer' : 'default' }}
              onClick={() => hasDetails && toggleOpen(act.id)}
              aria-expanded={hasDetails ? isOpen : undefined}
            >
              <span className="hh-row-left">
                <span className="hh-row-title" style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap', whiteSpace: 'normal' }}>
                  <span className="hh-member-dot" style={{ background: actor?.color_hex ?? '#64748B' }} />
                  <span>{activityText(act)}</span>
                  <span className={cn('hh-badge', TONE_CLASS[state.tone])}>{state.label}</span>
                </span>
                <span className="hh-row-meta">
                  {act.actor_name} · {relativeTime(act.created_at)} ({formatDate(act.created_at)})
                </span>
              </span>

              {hasDetails && (
                <span className="hh-row-right" style={{ color: 'var(--text-muted)' }}>
                  {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                </span>
              )}
            </button>

            {(payment || request) && (
              <div className="hh-activity-actions">
                {payment && <WaitingPaymentActions {...mine} payment={payment} onChange={onOpenSettle} />}
                {request && (
                  <RequestActions {...mine} request={request} settlements={settlements} onChange={onOpenRequestPayment} />
                )}
              </div>
            )}

            {hasDetails && isOpen && (
              <div className="hh-row-detail">
                <div className="hh-diff-box">
                  {diffRows.map((row, idx) => (
                    <div key={`${act.id}-${idx}`} className="hh-diff-line">
                      <span className="hh-diff-key">{row.label}</span>
                      {row.before !== undefined ? (
                        <>
                          <span className="hh-diff-old">{row.before}</span>
                          <span style={{ color: 'var(--text-muted)' }}>→</span>
                          <span className="hh-diff-new">{row.after}</span>
                        </>
                      ) : (
                        <span style={{ color: 'var(--text-primary)' }}>{row.after}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
