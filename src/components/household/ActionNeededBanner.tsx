import { useState } from 'react'
import { AlertCircle, Check, X } from 'lucide-react'
import { ReceiptPreviewThumb } from '@/components/common/ReceiptUploader'
import { computeExtra, formatMoney, type SuggestedTransfer } from '@/lib/household'
import { currentRequests, isRequestAnswered, waitingPayments } from '@/lib/householdPending'
import {
  useDeclinePaymentRequest,
  useRejectSettlement,
  useRespondExpenseEditRequest,
  useVerifySettlement,
} from '@/hooks/useHousehold'
import type { SettleFormInitial } from './SettleForm'
import VerifyExtra from './VerifyExtra'
import type {
  ExpenseEditRequest,
  Household,
  HouseholdMember,
  HouseholdSettlement,
  PaymentRequest,
  SharedExpense,
} from '@/types/household.types'

interface ActionNeededBannerProps {
  household: Household
  members: HouseholdMember[]
  expenses: SharedExpense[]
  settlements: HouseholdSettlement[]
  paymentRequests: PaymentRequest[]
  editRequests: ExpenseEditRequest[]
  balances: Map<string, number>
  suggestions: SuggestedTransfer[]
  meId: string | null
  isAdmin: boolean
  isDisabled: boolean
  onPayRequest: (initial: SettleFormInitial) => void
}

export default function ActionNeededBanner({
  household,
  members,
  expenses,
  settlements,
  paymentRequests,
  editRequests,
  balances,
  suggestions,
  meId,
  isAdmin,
  isDisabled,
  onPayRequest,
}: ActionNeededBannerProps) {
  const { mutateAsync: verifySettlement, isPending: verifying } = useVerifySettlement()
  const { mutateAsync: rejectSettlement, isPending: rejecting } = useRejectSettlement()
  const { mutateAsync: declineRequest, isPending: declining } = useDeclinePaymentRequest()
  const { mutateAsync: respondEdit, isPending: respondingEdit } = useRespondExpenseEditRequest()

  const [rejectId, setRejectId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [refusedExtraIds, setRefusedExtraIds] = useState<Record<string, boolean>>({})

  if (isDisabled || !meId) return null

  const fmt = (n: number) => formatMoney(n, household.currency)
  const nameOf = (id: string) => (id === meId ? 'You' : members.find((m) => m.id === id)?.name ?? 'Someone')

  const pendingToVerify = settlements.filter((s) => {
    if (s.status !== 'pending') return false
    if (s.to_member === meId) return true
    if (isAdmin) {
      const toM = members.find((m) => m.id === s.to_member)
      return toM?.user_id === null
    }
    return false
  })

  const incomingRequests = currentRequests(paymentRequests).filter((r) => {
    if (isRequestAnswered(r, settlements)) return false
    if (r.from_member === meId) return true
    if (isAdmin) {
      const fromM = members.find((m) => m.id === r.from_member)
      return fromM?.user_id === null
    }
    return false
  })

  const pendingEdits = isAdmin
    ? editRequests.filter((er) => er.status === 'pending')
    : []

  const totalActions = pendingToVerify.length + incomingRequests.length + pendingEdits.length
  if (totalActions === 0) return null

  async function submitReject(settlementId: string) {
    if (!rejectReason.trim()) return
    try {
      await rejectSettlement({
        id: settlementId,
        household_id: household.id,
        reason: rejectReason.trim(),
      })
      setRejectId(null)
      setRejectReason('')
    } catch {
      // Toast handled by hook
    }
  }

  return (
    <div className="hh-action-banner" role="region" aria-label="Action needed">
      <div className="hh-action-banner-head">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <AlertCircle size={14} />
          <span>Action Needed ({totalActions})</span>
        </span>
      </div>

      {/* 1. Pending payment verifications */}
      {pendingToVerify.map((s) => {
        const toM = members.find((m) => m.id === s.to_member)
        const isProxy = toM?.user_id === null
        const samePair = waitingPayments(settlements, s.from_member, s.to_member).count
        return (
          <div key={`ver-${s.id}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="hh-action-item">
              <div className="hh-action-item-text">
                <span>
                  <strong>{nameOf(s.from_member)}</strong> recorded a payment of{' '}
                  <strong>{fmt(s.amount)}</strong> to <strong>{nameOf(s.to_member)}</strong>
                  {isProxy && <span className="hh-badge hh-badge-proxy" style={{ marginLeft: 6 }}>Offline proxy</span>}
                </span>
                <span className="hh-note">
                  {s.payment_method ? `${s.payment_method} · ` : ''}
                  {s.reference_code ? `TrxID: ${s.reference_code} · ` : ''}
                  Verify once funds arrive
                </span>
                {s.receipt_path && (
                  <div style={{ marginTop: 4 }}>
                    <ReceiptPreviewThumb path={s.receipt_path} compact label="Payment proof" />
                  </div>
                )}
              </div>
              <div className="hh-inline hh-inline-wrap">
                <button
                  type="button"
                  className="btn-primary"
                  style={{ padding: '6px 11px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  disabled={verifying}
                  onClick={() => verifySettlement({ id: s.id, household_id: household.id, keep_extra: !refusedExtraIds[s.id] })}
                >
                  <Check size={13} /> Verify
                </button>
                <button
                  type="button"
                  className="hh-ghost-btn hh-danger"
                  style={{ padding: '6px 10px', fontSize: 12 }}
                  onClick={() => {
                    setRejectId(rejectId === s.id ? null : s.id)
                    setRejectReason('')
                  }}
                >
                  <X size={13} /> Reject
                </button>
              </div>
            </div>

            {samePair > 1 && (
              <div className="hh-warn-note">
                {samePair} payments from {nameOf(s.from_member)} are waiting. Verify only the ones that arrived.
              </div>
            )}

            <VerifyExtra
              settlement={s}
              extra={computeExtra(s.amount, s.from_member, s.to_member, balances, suggestions)}
              payerName={nameOf(s.from_member)}
              receiverName={nameOf(s.to_member)}
              fmt={fmt}
              keep={!refusedExtraIds[s.id]}
              onChange={(keep) => setRefusedExtraIds((prev) => ({ ...prev, [s.id]: !keep }))}
            />

            {rejectId === s.id && (
              <div className="hh-inline-prompt" style={{ marginTop: 0 }}>
                <div className="hh-inline">
                  <input
                    className="hh-input"
                    placeholder="Reason for rejecting (required)"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    maxLength={200}
                    aria-label="Rejection reason"
                    autoFocus
                  />
                  <button
                    type="button"
                    className="hh-ghost-btn hh-danger"
                    disabled={rejecting || !rejectReason.trim()}
                    onClick={() => submitReject(s.id)}
                  >
                    {rejecting ? 'Rejecting…' : 'Confirm'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )
      })}

      {/* 2. Incoming payment requests */}
      {incomingRequests.map((r) => (
        <div key={`req-${r.id}`} className="hh-action-item">
          <div className="hh-action-item-text">
            <span>
              <strong>{nameOf(r.to_member)}</strong> requested <strong>{fmt(r.amount)}</strong> from{' '}
              <strong>{nameOf(r.from_member)}</strong>
            </span>
            {r.note && <span className="hh-note">“{r.note}”</span>}
          </div>
          <div className="hh-inline hh-inline-wrap">
            <button
              type="button"
              className="btn-primary"
              style={{ padding: '6px 11px', fontSize: 12 }}
              onClick={() =>
                onPayRequest({
                  from: r.from_member,
                  to: r.to_member,
                  amount: r.amount,
                  requestId: r.id,
                })
              }
            >
              Pay Now
            </button>
            {r.from_member === meId && (
              <button
                type="button"
                className="hh-ghost-btn"
                style={{ padding: '6px 10px', fontSize: 12 }}
                disabled={declining}
                onClick={() => declineRequest({ id: r.id, household_id: household.id })}
              >
                Decline
              </button>
            )}
          </div>
        </div>
      ))}

      {/* 3. Pending expense edit requests (Admins/Owner) */}
      {pendingEdits.map((er) => {
        const exp = expenses.find((e) => e.id === er.expense_id)
        return (
          <div key={`er-${er.id}`} className="hh-action-item">
            <div className="hh-action-item-text">
              <span>
                <strong>{nameOf(er.requested_by_member)}</strong> requested to edit{' '}
                <strong>“{exp?.description ?? 'an expense'}”</strong>
              </span>
              <span className="hh-note">Reason: “{er.reason}”</span>
            </div>
            <div className="hh-inline hh-inline-wrap">
              <button
                type="button"
                className="btn-primary"
                style={{ padding: '6px 11px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                disabled={respondingEdit}
                onClick={() =>
                  respondEdit({
                    household_id: household.id,
                    request_id: er.id,
                    decision: 'approved',
                  })
                }
              >
                <Check size={13} /> Approve
              </button>
              <button
                type="button"
                className="hh-ghost-btn hh-danger"
                style={{ padding: '6px 10px', fontSize: 12 }}
                disabled={respondingEdit}
                onClick={() =>
                  respondEdit({
                    household_id: household.id,
                    request_id: er.id,
                    decision: 'declined',
                  })
                }
              >
                <X size={13} /> Decline
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
