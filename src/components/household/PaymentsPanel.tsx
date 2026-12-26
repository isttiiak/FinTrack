import { useState } from 'react'
import {
  ArrowRightLeft,
  Ban,
  Check,
  Clock,
  Copy,
  MessageCircle,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react'
import { ReceiptPreviewThumb } from '@/components/common/ReceiptUploader'
import { formatDate, getActiveCurrency, relativeTime } from '@/lib/utils'
import { computeExtra, formatMoney, type SuggestedTransfer } from '@/lib/household'
import { currentRequests, isRequestAnswered } from '@/lib/householdPending'
import {
  buildPaymentNudgeText,
  buildWhatsAppUrl,
  getHouseholdShareUrl,
} from '@/lib/householdShareText'
import {
  buildPersonalTxnFromSettlement,
  canSyncSettlementToPersonal,
  getSettlementDirection,
  isCurrencyCompatible,
  matchPersonalCategoryId,
} from '@/lib/householdBridge'
import {
  useCancelPaymentRequest,
  useCancelSettlement,
  useDeclinePaymentRequest,
  useRejectSettlement,
  useVerifySettlement,
  useVoidSettlement,
} from '@/hooks/useHousehold'
import { useCategories } from '@/hooks/useCategories'
import { useLinkedPersonalTransaction, useUpsertLinkedExpense } from '@/hooks/useExpenses'
import { useIsExpensesOnly } from '@/hooks/useTrackingMode'
import { useAuthStore } from '@/stores/authStore'
import { useConfirmStore } from '@/stores/confirmStore'
import { useUIStore } from '@/stores/uiStore'
import type { SettleFormInitial } from './SettleForm'
import VerifyExtra from './VerifyExtra'
import type {
  Household,
  HouseholdMember,
  HouseholdSettlement,
  PaymentRequest,
} from '@/types/household.types'

interface PaymentsPanelProps {
  household: Household
  members: HouseholdMember[]
  settlements: HouseholdSettlement[]
  paymentRequests: PaymentRequest[]
  balances: Map<string, number>
  suggestions: SuggestedTransfer[]
  meId: string | null
  isAdmin: boolean
  isDisabled: boolean
  onOpenSettle: (initial?: SettleFormInitial) => void
  onOpenRequestPayment: () => void
}

export default function PaymentsPanel({
  household,
  members,
  settlements,
  paymentRequests,
  balances,
  suggestions,
  meId,
  isAdmin,
  isDisabled,
  onOpenSettle,
  onOpenRequestPayment,
}: PaymentsPanelProps) {
  const confirm = useConfirmStore((s) => s.confirm)
  const addToast = useUIStore((s) => s.addToast)
  const profileCurrency = useAuthStore((s) => s.profile?.currency)
  const activeCurrency = profileCurrency ?? getActiveCurrency()
  const isExpensesOnly = useIsExpensesOnly()
  const { data: incomeCategories = [] } = useCategories('Income')
  const { mutateAsync: upsertLinked } = useUpsertLinkedExpense()

  const { mutateAsync: verifySettlement, isPending: verifying } = useVerifySettlement()
  const { mutateAsync: rejectSettlement, isPending: rejecting } = useRejectSettlement()
  const { mutateAsync: cancelSettlement, isPending: cancelling } = useCancelSettlement()
  const { mutateAsync: voidSettlement, isPending: voiding } = useVoidSettlement()
  const { mutateAsync: cancelRequest, isPending: cancellingReq } = useCancelPaymentRequest()
  const { mutateAsync: declineRequest, isPending: decliningReq } = useDeclinePaymentRequest()

  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [voidingId, setVoidingId] = useState<string | null>(null)
  const [voidReason, setVoidReason] = useState('')
  const [syncOpenId, setSyncOpenId] = useState<string | null>(null)
  const [refusedExtraIds, setRefusedExtraIds] = useState<Record<string, boolean>>({})
  const [syncOnVerifyIds, setSyncOnVerifyIds] = useState<Record<string, boolean>>({})

  const fmt = (n: number) => formatMoney(n, household.currency)
  const nameOf = (id: string) => (id === meId ? 'You' : members.find((m) => m.id === id)?.name ?? 'Someone')

  const pendingRows = settlements.filter((s) => s.status === 'pending')
  const openRequests = currentRequests(paymentRequests)
  const verifiedRows = settlements.filter((s) => s.status === 'verified')
  const archivedRows = settlements.filter(
    (s) => s.status === 'voided' || s.status === 'rejected' || s.status === 'cancelled',
  )

  async function handleVerify(s: HouseholdSettlement) {
    try {
      await verifySettlement({ id: s.id, household_id: household.id, keep_extra: !refusedExtraIds[s.id] })
      const shouldSync = Boolean(syncOnVerifyIds[s.id])
      if (
        shouldSync &&
        canSyncSettlementToPersonal({
          settlement: { ...s, status: 'verified' },
          meId,
          householdCurrency: household.currency,
          activeCurrency,
          isExpensesOnly,
        })
      ) {
        const direction = getSettlementDirection(s.from_member, s.to_member, meId)
        if (direction) {
          const counterpartyId = direction === 'paid' ? s.to_member : s.from_member
          const counterpartyName = members.find((m) => m.id === counterpartyId)?.name ?? 'Household member'
          const defaultCat = direction === 'received' ? (incomeCategories[0]?.id ?? null) : null
          await upsertLinked(
            buildPersonalTxnFromSettlement({
              settlementId: s.id,
              householdName: household.name,
              counterpartyName,
              direction,
              amount: s.amount,
              date: s.settled_on,
              categoryId: defaultCat,
              note: s.note,
            }),
          )
        }
      }
    } catch {
      // Toast handled by hook
    }
  }

  async function handleRejectSubmit(s: HouseholdSettlement) {
    if (!rejectReason.trim()) return
    try {
      await rejectSettlement({ id: s.id, household_id: household.id, reason: rejectReason.trim() })
      setRejectingId(null)
      setRejectReason('')
    } catch {
      // Toast handled by hook
    }
  }

  async function handleWithdraw(s: HouseholdSettlement) {
    const ok = await confirm({
      title: 'Withdraw pending payment?',
      description: 'This pending payment will be cancelled and removed from verification queue.',
      itemName: fmt(s.amount),
      confirmLabel: 'Withdraw payment',
    })
    if (!ok) return
    try {
      await cancelSettlement({ id: s.id, household_id: household.id })
    } catch {
      // Toast handled by hook
    }
  }

  async function handleVoidSubmit(s: HouseholdSettlement) {
    if (!voidReason.trim()) return
    try {
      await voidSettlement({ id: s.id, household_id: household.id, reason: voidReason.trim() })
      setVoidingId(null)
      setVoidReason('')
    } catch {
      // Toast handled by hook
    }
  }

  async function handleCopyNudge(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      addToast({ type: 'success', message: 'Payment nudge copied' })
    } catch {
      addToast({ type: 'info', message: 'Could not copy automatically' })
    }
  }

  const shareUrl = getHouseholdShareUrl(household.id)

  const hasNothing =
    pendingRows.length === 0 &&
    openRequests.length === 0 &&
    verifiedRows.length === 0 &&
    archivedRows.length === 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {!isDisabled && members.filter((m) => m.status === 'active').length >= 2 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
          {meId && (
            <button type="button" className="hh-ghost-btn" onClick={onOpenRequestPayment}>
              <Send size={13} /> Request payment
            </button>
          )}
          <button type="button" className="btn-primary" style={{ padding: '7px 14px', fontSize: 13 }} onClick={() => onOpenSettle()}>
            Record payment
          </button>
        </div>
      )}

      {hasNothing && (
        <div className="hh-empty">
          No payments or requests yet. Record a payment you made or request payment from someone who owes you.
        </div>
      )}

      {/* 1. Pending Verification */}
      {pendingRows.length > 0 && (
        <div className="hh-sub-section">
          <h3 className="hh-sub-title">
            <Clock size={13} style={{ color: '#f59e0b' }} /> Pending Verification ({pendingRows.length})
          </h3>
          <div className="hh-list">
            {pendingRows.map((s) => {
              const fromMember = members.find((m) => m.id === s.from_member)
              const toMember = members.find((m) => m.id === s.to_member)
              const canVerify =
                !isDisabled &&
                (s.to_member === meId || (isAdmin && toMember?.user_id === null))
              const canWithdraw =
                !isDisabled &&
                (s.from_member === meId || (isAdmin && fromMember?.user_id === null))
              const canOfferVerifySync =
                s.to_member === meId &&
                canSyncSettlementToPersonal({
                  settlement: { ...s, status: 'verified' },
                  meId,
                  householdCurrency: household.currency,
                  activeCurrency,
                  isExpensesOnly,
                })

              return (
                <div key={s.id} className="hh-row">
                  <div className="hh-row-main" style={{ cursor: 'default', flexWrap: 'wrap' }}>
                    <span className="hh-row-left">
                      <span className="hh-row-title" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span>{nameOf(s.from_member)} → {nameOf(s.to_member)}</span>
                        <span className="hh-badge hh-badge-pending">Pending verification</span>
                        {s.verified_by_proxy && <span className="hh-badge hh-badge-proxy">Offline proxy</span>}
                      </span>
                      <span className="hh-row-meta">
                        {formatDate(s.settled_on)}
                        {s.payment_method ? ` · ${s.payment_method}` : ''}
                        {s.reference_code ? ` · TrxID: ${s.reference_code}` : ''}
                        {s.note ? ` · ${s.note}` : ''}
                        {' · Does not affect balances until verified'}
                      </span>
                      {s.receipt_path && (
                        <span style={{ marginTop: 6, display: 'inline-flex' }}>
                          <ReceiptPreviewThumb path={s.receipt_path} compact label="Payment proof" />
                        </span>
                      )}
                    </span>

                    <span className="hh-row-right" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="hh-row-amount">{fmt(s.amount)}</span>
                      {canVerify && (
                        <>
                          <button
                            type="button"
                            className="btn-primary"
                            style={{ padding: '6px 11px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            disabled={verifying}
                            onClick={() => handleVerify(s)}
                          >
                            <Check size={13} /> {toMember?.user_id === null ? 'Verify (Proxy)' : 'Verify'}
                          </button>
                          <button
                            type="button"
                            className="hh-ghost-btn hh-danger"
                            style={{ padding: '6px 10px', fontSize: 12 }}
                            onClick={() => {
                              setRejectingId(rejectingId === s.id ? null : s.id)
                              setRejectReason('')
                            }}
                          >
                            <X size={13} /> Reject
                          </button>
                        </>
                      )}
                      {canWithdraw && (
                        <button
                          type="button"
                          className="hh-ghost-btn"
                          style={{ padding: '6px 10px', fontSize: 12 }}
                          disabled={cancelling}
                          onClick={() => handleWithdraw(s)}
                        >
                          Withdraw
                        </button>
                      )}
                    </span>
                  </div>

                  {canVerify && (
                    <div className="hh-extra-row">
                      <VerifyExtra
                        settlement={s}
                        extra={computeExtra(s.amount, s.from_member, s.to_member, balances, suggestions)}
                        payerName={nameOf(s.from_member)}
                        receiverName={nameOf(s.to_member)}
                        fmt={fmt}
                        keep={!refusedExtraIds[s.id]}
                        onChange={(keep) => setRefusedExtraIds((prev) => ({ ...prev, [s.id]: !keep }))}
                      />
                    </div>
                  )}

                  {canVerify && canOfferVerifySync && (
                    <div style={{ padding: '0 14px 10px' }}>
                      <label className="hh-bridge-check" style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-secondary)' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(syncOnVerifyIds[s.id])}
                          onChange={(e) => setSyncOnVerifyIds((prev) => ({ ...prev, [s.id]: e.target.checked }))}
                        />
                        <span>Also record as Income ({fmt(s.amount)}) in Personal Expenses when I verify</span>
                      </label>
                    </div>
                  )}

                  {rejectingId === s.id && (
                    <div className="hh-row-detail">
                      <div className="hh-inline-prompt">
                        <label className="hh-label" htmlFor={`rej-${s.id}`}>Reason for rejecting (required)</label>
                        <div className="hh-inline">
                          <input
                            id={`rej-${s.id}`}
                            className="hh-input"
                            placeholder="e.g. Not received yet"
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            maxLength={200}
                            autoFocus
                          />
                          <button
                            type="button"
                            className="hh-ghost-btn hh-danger"
                            disabled={rejecting || !rejectReason.trim()}
                            onClick={() => handleRejectSubmit(s)}
                          >
                            {rejecting ? 'Rejecting…' : 'Confirm reject'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* 2. Open Payment Requests */}
      {openRequests.length > 0 && (
        <div className="hh-sub-section">
          <h3 className="hh-sub-title">
            <Send size={13} /> Open Payment Requests ({openRequests.length})
          </h3>
          <div className="hh-list">
            {openRequests.map((r) => {
              const fromMember = members.find((m) => m.id === r.from_member)
              const toMember = members.find((m) => m.id === r.to_member)
              const answered = isRequestAnswered(r, settlements)
              const canPay =
                !isDisabled &&
                !answered &&
                (r.from_member === meId || (isAdmin && fromMember?.user_id === null))
              const canDecline = !isDisabled && !answered && r.from_member === meId
              const canCancel = !isDisabled && (r.to_member === meId || isAdmin)
              const canNudge = !answered && (r.to_member === meId || isAdmin)
              const nudgeText = buildPaymentNudgeText({
                householdName: household.name,
                currency: household.currency,
                fromName: fromMember?.name ?? 'there',
                toName: r.to_member === meId ? 'I' : (toMember?.name ?? 'Someone'),
                amount: r.amount,
                note: r.note,
                payoutInfo: toMember?.payout_info,
                householdUrl: shareUrl,
              })

              return (
                <div key={r.id} className="hh-row">
                  <div className="hh-row-main" style={{ cursor: 'default', flexWrap: 'wrap' }}>
                    <span className="hh-row-left">
                      <span className="hh-row-title">
                        {nameOf(r.to_member)} requested {fmt(r.amount)} from {nameOf(r.from_member)}
                      </span>
                      <span className="hh-row-meta">
                        {relativeTime(r.created_at)}
                        {r.note ? ` · ${r.note}` : ''}
                      </span>
                    </span>
                    <span className="hh-row-right" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="hh-row-amount">{fmt(r.amount)}</span>
                      {answered && <span className="hh-badge hh-badge-pending">Payment waiting to be confirmed</span>}
                      {canNudge && (
                        <>
                          <a
                            href={buildWhatsAppUrl(nudgeText)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hh-ghost-btn hh-whatsapp-btn"
                            style={{ padding: '6px 10px', fontSize: 12 }}
                            title="Send reminder on WhatsApp"
                          >
                            <MessageCircle size={13} /> WhatsApp
                          </a>
                          <button
                            type="button"
                            className="hh-ghost-btn"
                            style={{ padding: '6px 10px', fontSize: 12 }}
                            title="Copy reminder text"
                            onClick={() => handleCopyNudge(nudgeText)}
                          >
                            <Copy size={13} /> Copy
                          </button>
                        </>
                      )}
                      {canPay && (
                        <button
                          type="button"
                          className="btn-primary"
                          style={{ padding: '6px 11px', fontSize: 12 }}
                          onClick={() =>
                            onOpenSettle({
                              from: r.from_member,
                              to: r.to_member,
                              amount: r.amount,
                              requestId: r.id,
                            })
                          }
                        >
                          Pay Now
                        </button>
                      )}
                      {canDecline && (
                        <button
                          type="button"
                          className="hh-ghost-btn"
                          style={{ padding: '6px 10px', fontSize: 12 }}
                          disabled={decliningReq}
                          onClick={() => declineRequest({ id: r.id, household_id: household.id })}
                        >
                          Decline
                        </button>
                      )}
                      {canCancel && r.from_member !== meId && (
                        <button
                          type="button"
                          className="hh-ghost-btn hh-danger"
                          style={{ padding: '6px 10px', fontSize: 12 }}
                          disabled={cancellingReq}
                          onClick={() => cancelRequest({ id: r.id, household_id: household.id })}
                        >
                          Cancel
                        </button>
                      )}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* 3. Verified History */}
      {verifiedRows.length > 0 && (
        <div className="hh-sub-section">
          <h3 className="hh-sub-title">
            <Check size={13} className="hh-pos" /> Verified History ({verifiedRows.length})
          </h3>
          <div className="hh-list">
            {verifiedRows.map((s) => {
              const involved = meId !== null && (s.from_member === meId || s.to_member === meId)
              const canSync = canSyncSettlementToPersonal({
                settlement: s,
                meId,
                householdCurrency: household.currency,
                activeCurrency,
                isExpensesOnly,
              })
              const currencyMismatch =
                involved && !isCurrencyCompatible(household.currency, activeCurrency)

              return (
                <div key={s.id} className="hh-row">
                  <div className="hh-row-main" style={{ cursor: 'default', flexWrap: 'wrap' }}>
                    <span className="hh-row-left">
                      <span className="hh-row-title" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span>{nameOf(s.from_member)} paid {nameOf(s.to_member)}</span>
                        <span className="hh-badge hh-badge-verified">Verified</span>
                        {s.extra_kept > 0 && <span className="hh-badge">{fmt(s.extra_kept)} extra kept with consent</span>}
                        {s.verified_by_proxy && <span className="hh-badge hh-badge-proxy">Proxy</span>}
                      </span>
                      <span className="hh-row-meta">
                        {formatDate(s.settled_on)}
                        {s.payment_method ? ` · ${s.payment_method}` : ''}
                        {s.reference_code ? ` · TrxID: ${s.reference_code}` : ''}
                        {s.note ? ` · ${s.note}` : ''}
                      </span>
                      {s.receipt_path && (
                        <span style={{ marginTop: 6, display: 'inline-flex' }}>
                          <ReceiptPreviewThumb path={s.receipt_path} compact label="Payment proof" />
                        </span>
                      )}
                    </span>

                    <span className="hh-row-right" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="hh-row-amount">{fmt(s.amount)}</span>
                      {canSync && (
                        <button
                          type="button"
                          className="hh-ghost-btn"
                          style={{ padding: '5px 10px', fontSize: 12 }}
                          onClick={() => setSyncOpenId(syncOpenId === s.id ? null : s.id)}
                        >
                          <ArrowRightLeft size={12} /> Sync to Personal
                        </button>
                      )}
                      {currencyMismatch && (
                        <span className="hh-badge" title={`Household uses ${household.currency}; personal currency is ${activeCurrency}`}>
                          {household.currency} ≠ {activeCurrency}
                        </span>
                      )}
                      {isAdmin && !isDisabled && (
                        <button
                          type="button"
                          className="hh-ghost-btn hh-danger"
                          style={{ padding: '5px 10px', fontSize: 12 }}
                          onClick={() => {
                            setVoidingId(voidingId === s.id ? null : s.id)
                            setVoidReason('')
                          }}
                        >
                          <Ban size={12} /> Void
                        </button>
                      )}
                    </span>
                  </div>

                  {syncOpenId === s.id && meId && (
                    <VerifiedSettlementSyncBox
                      settlement={s}
                      household={household}
                      members={members}
                      meId={meId}
                      onDone={() => setSyncOpenId(null)}
                    />
                  )}

                  {voidingId === s.id && (
                    <div className="hh-row-detail">
                      <div className="hh-inline-prompt">
                        <label className="hh-label" htmlFor={`void-${s.id}`}>
                          <ShieldAlert size={12} style={{ verticalAlign: -1, marginRight: 4 }} />
                          Mandatory reason to void this verified payment
                        </label>
                        <div className="hh-inline">
                          <input
                            id={`void-${s.id}`}
                            className="hh-input"
                            placeholder="e.g. Duplicate entry"
                            value={voidReason}
                            onChange={(e) => setVoidReason(e.target.value)}
                            maxLength={200}
                            autoFocus
                          />
                          <button
                            type="button"
                            className="hh-ghost-btn hh-danger"
                            disabled={voiding || !voidReason.trim()}
                            onClick={() => handleVoidSubmit(s)}
                          >
                            {voiding ? 'Voiding…' : 'Confirm void'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* 4. Voided / Rejected / Cancelled */}
      {archivedRows.length > 0 && (
        <div className="hh-sub-section">
          <h3 className="hh-sub-title">Voided / Rejected ({archivedRows.length})</h3>
          <div className="hh-list">
            {archivedRows.map((s) => (
              <div key={s.id} className="hh-row hh-row-struck">
                <div className="hh-row-main" style={{ cursor: 'default' }}>
                  <span className="hh-row-left">
                    <span className="hh-row-title" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span>{nameOf(s.from_member)} → {nameOf(s.to_member)}</span>
                      {s.status === 'voided' && <span className="hh-badge hh-badge-voided">Voided</span>}
                      {s.status === 'rejected' && <span className="hh-badge hh-badge-voided">Rejected</span>}
                      {s.status === 'cancelled' && <span className="hh-badge hh-badge-closed">Cancelled</span>}
                    </span>
                    <span className="hh-row-meta">
                      {formatDate(s.settled_on)}
                      {s.void_reason ? ` · Void reason: ${s.void_reason}` : ''}
                      {s.rejection_reason ? ` · Rejected: ${s.rejection_reason}` : ''}
                    </span>
                  </span>
                  <span className="hh-row-right">
                    <span className="hh-row-amount">{fmt(s.amount)}</span>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function VerifiedSettlementSyncBox({
  settlement,
  household,
  members,
  meId,
  onDone,
}: {
  settlement: HouseholdSettlement
  household: Household
  members: HouseholdMember[]
  meId: string
  onDone: () => void
}) {
  const direction = getSettlementDirection(settlement.from_member, settlement.to_member, meId) ?? 'paid'
  const txnType: 'Expense' | 'Income' = direction === 'received' ? 'Income' : 'Expense'
  const { data: categories = [] } = useCategories(txnType)
  const { data: linkedTxn } = useLinkedPersonalTransaction({ settlementId: settlement.id })
  const { mutateAsync: upsertLinked, isPending } = useUpsertLinkedExpense()

  const defaultCategoryId =
    txnType === 'Expense'
      ? matchPersonalCategoryId(null, categories)
      : (categories[0]?.id ?? null)

  const [categoryOverride, setCategoryOverride] = useState<string | null | undefined>(undefined)
  const selectedCategoryId =
    categoryOverride !== undefined
      ? categoryOverride
      : (linkedTxn?.category_id ?? defaultCategoryId)

  async function handleSync() {
    const counterpartyId = direction === 'paid' ? settlement.to_member : settlement.from_member
    const counterpartyName = members.find((m) => m.id === counterpartyId)?.name ?? 'Household member'
    const payload = buildPersonalTxnFromSettlement({
      settlementId: settlement.id,
      householdName: household.name,
      counterpartyName,
      direction,
      amount: settlement.amount,
      date: settlement.settled_on,
      categoryId: selectedCategoryId ?? null,
      note: settlement.note,
    })
    try {
      await upsertLinked(payload)
      onDone()
    } catch {
      // Toast handled by hook
    }
  }

  return (
    <div className="hh-row-detail">
      <div className="hh-inline-prompt">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <span className="hh-label">
            {linkedTxn ? 'Already synced: update personal transaction' : `Record as Personal ${txnType}`} ({formatMoney(settlement.amount, household.currency)})
          </span>
        </div>
        <div className="hh-inline hh-inline-wrap">
          <select
            className="hh-input"
            style={{ flex: 1, minWidth: 160 }}
            value={selectedCategoryId ?? ''}
            onChange={(e) => setCategoryOverride(e.target.value || null)}
            aria-label="Personal category"
          >
            <option value="">Uncategorised</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <button type="button" className="hh-ghost-btn" onClick={onDone}>Cancel</button>
          <button type="button" className="btn-primary" disabled={isPending} onClick={handleSync}>
            {isPending ? 'Syncing…' : linkedTxn ? 'Update sync' : 'Save to Personal'}
          </button>
        </div>
      </div>
    </div>
  )
}
