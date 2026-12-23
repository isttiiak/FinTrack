import { useEffect, useState } from 'react'
import { Check, Clock, FileEdit, Paperclip, Pencil, Trash2, X } from 'lucide-react'
import { ReceiptPreviewThumb } from '@/components/common/ReceiptUploader'
import { formatDate } from '@/lib/utils'
import {
  formatGraceRemaining,
  formatMoney,
  getExpenseEditAccess,
  isHouseholdAdminRole,
  positionOn,
} from '@/lib/household'
import { useRespondExpenseEditRequest } from '@/hooks/useHousehold'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import type {
  ExpenseEditRequest,
  HouseholdMember,
  HouseholdRole,
  SharedExpense,
} from '@/types/household.types'

interface ExpenseListProps {
  householdId: string
  expenses: SharedExpense[]
  editRequests?: ExpenseEditRequest[]
  members: HouseholdMember[]
  meId: string | null
  myRole?: HouseholdRole
  currency: string
  isDisabled?: boolean
  onEdit: (e: SharedExpense) => void
  onDelete: (e: SharedExpense) => void
  onRequestEdit?: (e: SharedExpense) => void
}

export function SharedExpenseList({
  householdId,
  expenses,
  editRequests = [],
  members,
  meId,
  myRole = 'member',
  currency,
  isDisabled = false,
  onEdit,
  onDelete,
  onRequestEdit,
}: ExpenseListProps) {
  const [openId, setOpenId] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const authUserId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)
  const currentUserId = isDemo ? 'demo' : (authUserId ?? null)
  const { mutateAsync: respondEditReq, isPending: responding } = useRespondExpenseEditRequest()

  // Live tick every 15s so the 7-minute grace countdown updates automatically
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15000)
    return () => window.clearInterval(timer)
  }, [])

  const fmt = (n: number) => formatMoney(n, currency)
  const nameOf = (id: string) => (id === meId ? 'You' : members.find((m) => m.id === id)?.name ?? 'Someone')
  const isAdmin = isHouseholdAdminRole(myRole)

  if (expenses.length === 0) {
    return <div className="hh-empty">No shared expenses yet. Add the first one by picking who paid and who shares it.</div>
  }

  return (
    <div className="hh-list">
      {expenses.map((e) => {
        const pos = positionOn(e, meId)
        const open = openId === e.id
        const payerMember = members.find((m) => m.id === e.paid_by)
        const loggerMember = e.created_by ? members.find((m) => m.user_id === e.created_by) : null
        // Security Invariant 6: Whenever created_by differs from paid_by.user_id, render "Logged by <Name>"
        const loggedByOther = Boolean(
          e.created_by && payerMember && payerMember.user_id !== e.created_by,
        )
        const loggerDisplay = loggerMember
          ? (loggerMember.id === meId ? 'You' : loggerMember.name)
          : (e.created_by === currentUserId ? 'You' : 'Admin')

        const editAccess = getExpenseEditAccess({
          expense: e,
          userId: currentUserId,
          myMemberId: meId,
          myRole,
          isDisabled,
          editRequests,
          nowMs,
        })

        const pendingAdminRequests = isAdmin && !isDisabled
          ? editRequests.filter((r) => r.expense_id === e.id && r.status === 'pending')
          : []

        return (
          <div key={e.id} className="hh-row">
            <button
              type="button"
              className="hh-row-main"
              onClick={() => setOpenId(open ? null : e.id)}
              aria-expanded={open}
            >
              <span className="hh-row-left">
                <span className="hh-row-title" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span>{e.description}</span>
                  {loggedByOther && (
                    <span className="hh-badge">Logged by {loggerDisplay}</span>
                  )}
                  {e.receipt_path && (
                    <span className="hh-badge">
                      <Paperclip size={10} style={{ verticalAlign: -1, marginRight: 3 }} />
                      Receipt
                    </span>
                  )}
                  {editAccess.kind === 'grace' && (
                    <span className="hh-badge hh-badge-verified">
                      <Clock size={10} style={{ verticalAlign: -1, marginRight: 3 }} />
                      {formatGraceRemaining(editAccess.remainingMs)}
                    </span>
                  )}
                  {editAccess.kind === 'approved' && (
                    <span className="hh-badge hh-badge-verified">Edit approved</span>
                  )}
                  {pendingAdminRequests.length > 0 && (
                    <span className="hh-badge hh-badge-action">Edit requested</span>
                  )}
                </span>
                <span className="hh-row-meta">
                  {nameOf(e.paid_by)} paid · {formatDate(e.expense_date)}
                  {e.category ? ` · ${e.category}` : ''}
                  {e.payment_method ? ` · ${e.payment_method}` : ''}
                </span>
              </span>
              <span className="hh-row-right">
                <span className="hh-row-amount">{fmt(e.amount)}</span>
                {pos.kind === 'lent' && <span className="hh-row-you hh-pos">you lent {fmt(pos.amount)}</span>}
                {pos.kind === 'borrowed' && <span className="hh-row-you hh-neg">you owe {fmt(pos.amount)}</span>}
              </span>
            </button>

            {open && (
              <div className="hh-row-detail">
                <div className="hh-split-table">
                  {e.splits.map((s) => (
                    <div key={s.member_id} className="hh-split-line">
                      <strong>{nameOf(s.member_id)}</strong>
                      <span>{fmt(s.share)}</span>
                    </div>
                  ))}
                </div>
                {e.notes && <p className="hh-notes">{e.notes}</p>}
                {e.receipt_path && (
                  <div style={{ marginTop: 4 }}>
                    <ReceiptPreviewThumb path={e.receipt_path} label="Bill / receipt" />
                  </div>
                )}

                {pendingAdminRequests.map((req) => (
                  <div key={req.id} className="hh-inline-prompt">
                    <div style={{ fontSize: 12, color: 'var(--text-primary)' }}>
                      <strong>{nameOf(req.requested_by_member)}</strong> requested to edit:{' '}
                      <span style={{ color: 'var(--text-secondary)' }}>“{req.reason}”</span>
                    </div>
                    <div className="hh-inline hh-inline-wrap">
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ padding: '5px 11px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        disabled={responding}
                        onClick={() =>
                          respondEditReq({
                            household_id: householdId,
                            request_id: req.id,
                            decision: 'approved',
                          })
                        }
                      >
                        <Check size={12} /> Approve edit
                      </button>
                      <button
                        type="button"
                        className="hh-ghost-btn hh-danger"
                        style={{ padding: '5px 10px', fontSize: 12 }}
                        disabled={responding}
                        onClick={() =>
                          respondEditReq({
                            household_id: householdId,
                            request_id: req.id,
                            decision: 'declined',
                          })
                        }
                      >
                        <X size={12} /> Decline
                      </button>
                    </div>
                  </div>
                ))}

                {editAccess.kind !== 'locked_disabled' && (
                  <div className="hh-row-actions">
                    {editAccess.kind === 'admin' && (
                      <>
                        <button type="button" className="hh-ghost-btn" onClick={() => onEdit(e)}>
                          <Pencil size={13} /> Edit
                        </button>
                        <button type="button" className="hh-ghost-btn hh-danger" onClick={() => onDelete(e)}>
                          <Trash2 size={13} /> Delete
                        </button>
                      </>
                    )}
                    {editAccess.kind === 'grace' && (
                      <>
                        <button type="button" className="hh-ghost-btn" onClick={() => onEdit(e)}>
                          <Pencil size={13} /> Edit ({formatGraceRemaining(editAccess.remainingMs)})
                        </button>
                        <button type="button" className="hh-ghost-btn hh-danger" onClick={() => onDelete(e)}>
                          <Trash2 size={13} /> Delete
                        </button>
                      </>
                    )}
                    {editAccess.kind === 'approved' && (
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ padding: '6px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                        onClick={() => onEdit(e)}
                      >
                        <Pencil size={13} /> Edit (Approved)
                      </button>
                    )}
                    {editAccess.kind === 'pending_request' && (
                      <span className="hh-badge hh-badge-pending" style={{ padding: '5px 10px', fontSize: 11 }}>
                        <Clock size={11} style={{ verticalAlign: -1, marginRight: 4 }} />
                        Edit request awaiting admin approval
                      </span>
                    )}
                    {editAccess.kind === 'request_needed' && onRequestEdit && (
                      <button type="button" className="hh-ghost-btn" onClick={() => onRequestEdit(e)}>
                        <FileEdit size={13} /> Request Edit
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
