import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { formatDate, relativeTime } from '@/lib/utils'
import { formatMoney } from '@/lib/household'
import type {
  HouseholdActivity,
  HouseholdMember,
} from '@/types/household.types'

interface ActivityLogPanelProps {
  activity: HouseholdActivity[]
  members: HouseholdMember[]
  currency: string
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

function actionBadgeLabel(action: string): string {
  switch (action) {
    case 'household_created': return 'Created'
    case 'household_disabled': return 'Closed'
    case 'household_reopened': return 'Re-opened'
    case 'settings_updated': return 'Settings'
    case 'invite_code_updated': return 'Invite'
    case 'member_joined': return 'Joined'
    case 'member_left': return 'Left'
    case 'member_removed': return 'Removed'
    case 'member_unlinked': return 'Unlinked'
    case 'member_role_changed': return 'Role'
    case 'ownership_transferred': return 'Ownership'
    case 'expense_created': return 'Expense'
    case 'expense_updated': return 'Edited'
    case 'expense_deleted': return 'Deleted'
    case 'expense_edit_requested': return 'Edit Request'
    case 'expense_edit_approved': return 'Approved'
    case 'expense_edit_declined': return 'Declined'
    case 'settlement_submitted': return 'Pending Pay'
    case 'settlement_verified': return 'Verified'
    case 'settlement_rejected': return 'Rejected'
    case 'settlement_cancelled': return 'Withdrawn'
    case 'settlement_voided': return 'Voided'
    case 'settlement_extra_kept': return 'Extra Kept'
    case 'payment_requested': return 'Request'
    case 'payment_request_cancelled': return 'Cancelled'
    case 'payment_request_declined': return 'Declined'
    default: return 'Audit'
  }
}

export default function ActivityLogPanel({
  activity,
  members,
  currency,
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
        const diffRows = buildMetadataRows(act, members, currency)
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
                  <span>{act.summary}</span>
                  <span className="hh-badge">{actionBadgeLabel(act.action)}</span>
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
