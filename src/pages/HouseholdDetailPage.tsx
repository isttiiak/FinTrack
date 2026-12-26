import { useMemo, useState } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { motion, AnimatePresence } from 'framer-motion'
import { ArrowLeft, CalendarClock, Download, FileText, Lock, Plus, Settings, Share2 } from 'lucide-react'
import ErrorBanner from '@/components/common/ErrorBanner'
import { SkeletonList } from '@/components/common/SkeletonCard'
import ActionNeededBanner from '@/components/household/ActionNeededBanner'
import ActivityLogPanel from '@/components/household/ActivityLogPanel'
import BalanceSummary from '@/components/household/BalanceSummary'
import EditRequestModal from '@/components/household/EditRequestModal'
import HouseholdAnalyticsTab from '@/components/household/HouseholdAnalyticsTab'
import HouseholdReportModal from '@/components/household/HouseholdReportModal'
import MembersPanel from '@/components/household/MembersPanel'
import PaymentRequestModal from '@/components/household/PaymentRequestModal'
import { currentRequests } from '@/lib/householdPending'
import PaymentsPanel from '@/components/household/PaymentsPanel'
import SettleForm, { type SettleFormInitial } from '@/components/household/SettleForm'
import SharedExpenseForm from '@/components/household/SharedExpenseForm'
import { SharedExpenseList } from '@/components/household/SharedExpenseList'
import ShareHouseholdModal from '@/components/household/ShareHouseholdModal'
import {
  isHouseholdSchemaMissing,
  useDeleteSharedExpense,
  useHouseholdDetail,
  useMaterializeHouseholdRecurringBills,
  useMyMembership,
} from '@/hooks/useHousehold'
import {
  canShareHouseholdInvite,
  computeBalances,
  findUnkeptExtras,
  formatMoney,
  suggestSettlements,
} from '@/lib/household'
import { exportHouseholdCsv } from '@/lib/householdExport'
import { getDueHouseholdBills } from '@/lib/householdRecurring'
import { useConfirmStore } from '@/stores/confirmStore'
import { useUIStore } from '@/stores/uiStore'
import { fadeUp } from '@/lib/animations'
import { cn } from '@/lib/utils'
import type { SharedExpense } from '@/types/household.types'
import '@/components/household/Household.css'

type Tab = 'expenses' | 'payments' | 'members' | 'activity' | 'analytics'

export default function HouseholdDetailPage() {
  const { householdId } = useParams({ strict: false }) as { householdId: string }
  const detailQ = useHouseholdDetail(householdId ?? null)
  const detail = detailQ.data
  const { memberId: meId, role: myRole, isOwner, isAdmin, isDisabled } = useMyMembership(
    detail?.members,
    detail?.household,
  )

  const [tab, setTab] = useState<Tab>('expenses')
  const [expenseForm, setExpenseForm] = useState<{ editing: SharedExpense | null } | null>(null)
  const [settleModal, setSettleModal] = useState<{ initial?: SettleFormInitial } | null>(null)
  const [paymentReqModal, setPaymentReqModal] = useState<{ fromMember?: string; amount?: number } | null>(null)
  const [editReqExpense, setEditReqExpense] = useState<SharedExpense | null>(null)
  const [showShare, setShowShare] = useState(false)
  const [showReport, setShowReport] = useState(false)

  const { mutateAsync: deleteExpense } = useDeleteSharedExpense()
  const { mutateAsync: materializeBills, isPending: materializing } = useMaterializeHouseholdRecurringBills()
  const confirm = useConfirmStore((s) => s.confirm)
  const addToast = useUIStore((s) => s.addToast)

  function handleExportCsv() {
    if (!detail) return
    exportHouseholdCsv(detail)
    addToast({ type: 'success', message: 'CSV exported' })
  }

  const activeMembers = useMemo(
    () => (detail ? detail.members.filter((m) => m.status === 'active') : []),
    [detail],
  )

  const dueRecurring = useMemo(() => {
    if (!detail || isDisabled) return { totalDueCount: 0, items: [] }
    return getDueHouseholdBills(
      detail.recurringBills ?? [],
      new Set(activeMembers.map((m) => m.id)),
    )
  }, [detail, activeMembers, isDisabled])

  const { balances, suggestions } = useMemo(() => {
    if (!detail) return { balances: new Map<string, number>(), suggestions: [] }
    const b = computeBalances(
      detail.members.map((m) => m.id),
      detail.expenses,
      detail.settlements,
    )
    return { balances: b, suggestions: suggestSettlements(b, findUnkeptExtras(detail.expenses, detail.settlements)) }
  }, [detail])

  const schemaMissing = isHouseholdSchemaMissing(detailQ.error)
  const canShare = Boolean(detail && !isDisabled && canShareHouseholdInvite(myRole, detail.household.members_can_invite))

  async function handleDeleteExpense(e: SharedExpense) {
    if (!detail || isDisabled) return
    const ok = await confirm({
      title: 'Delete this expense?',
      description: 'It will be removed for everyone in the household and balances will update.',
      itemName: `${e.description} (${formatMoney(e.amount, detail.household.currency)})`,
      confirmLabel: 'Delete expense',
    })
    if (!ok) return
    try {
      await deleteExpense({ id: e.id, household_id: e.household_id })
    } catch {
      // Toast handled by hook
    }
  }

  const formMembersForExpense = useMemo(() => {
    if (!detail) return []
    if (!expenseForm?.editing) return activeMembers
    const usedIds = new Set([
      expenseForm.editing.paid_by,
      ...expenseForm.editing.splits.map((s) => s.member_id),
    ])
    return detail.members.filter((m) => m.status === 'active' || usedIds.has(m.id))
  }, [detail, activeMembers, expenseForm])

  const paymentsCountLabel = detail
    ? detail.settlements.filter((s) => s.status === 'verified' || s.status === 'pending').length +
      currentRequests(detail.paymentRequests).length
    : 0

  return (
    <motion.div className="hh-page" variants={fadeUp} initial="initial" animate="animate">
      <div>
        <Link to="/household" className="hh-back-link">
          <ArrowLeft size={14} /> Back to Household Hub
        </Link>
      </div>

      {schemaMissing && (
        <div className="hh-panel">
          <h2 className="hh-panel-title">Household mode isn’t set up on this database yet</h2>
          <p className="hh-note">
            Run <code>supabase/migrations/012_households.sql</code> and <code>024_household_v2.sql</code>, then reload.
          </p>
        </div>
      )}

      {detailQ.isError && !schemaMissing && <ErrorBanner onRetry={() => detailQ.refetch()} />}

      {!schemaMissing && detailQ.isLoading && <SkeletonList count={4} />}

      {!schemaMissing && !detailQ.isLoading && !detailQ.isError && !detail && (
        <div className="hh-panel" style={{ alignItems: 'flex-start' }}>
          <h2 className="hh-panel-title">Household not found</h2>
          <p className="hh-note">This household may have been deleted or you are no longer an active member.</p>
          <Link to="/household" className="hh-ghost-btn">Return to Hub</Link>
        </div>
      )}

      {detail && (
        <>
          <div
            className="hh-workspace-header"
            style={{ '--hh-accent': detail.household.color_hex } as React.CSSProperties}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="hh-preview-dot" style={{ background: detail.household.color_hex }} />
                <h1 className="page-title" style={{ margin: 0 }}>{detail.household.name}</h1>
                <span className="hh-badge">{detail.household.currency}</span>
                <span className="hh-badge">{myRole === 'owner' ? 'Owner' : myRole === 'admin' ? 'Admin' : 'Member'}</span>
                {isDisabled && <span className="hh-badge hh-badge-closed">Closed (Read-only)</span>}
              </div>
              {detail.household.description && (
                <p className="page-subtitle" style={{ marginTop: 4 }}>{detail.household.description}</p>
              )}
            </div>

            <div className="hh-header-actions">
              <button type="button" className="hh-ghost-btn" onClick={() => setShowReport(true)}>
                <FileText size={14} /> Report
              </button>
              <button type="button" className="hh-ghost-btn" onClick={handleExportCsv}>
                <Download size={14} /> CSV
              </button>
              {canShare && (
                <button type="button" className="hh-ghost-btn" onClick={() => setShowShare(true)}>
                  <Share2 size={14} /> Share
                </button>
              )}
              <Link
                to="/household/$householdId/settings"
                params={{ householdId: detail.household.id }}
                className="hh-ghost-btn"
              >
                <Settings size={14} /> Settings
              </Link>
              <button
                type="button"
                className="btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                disabled={isDisabled}
                title={isDisabled ? 'This household is closed and read-only' : undefined}
                onClick={() => setExpenseForm({ editing: null })}
              >
                <Plus size={15} /> Add expense
              </button>
            </div>
          </div>

          {isDisabled && (
            <div className="hh-closed-banner">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <Lock size={14} />
                <span>
                  This household is <strong>closed</strong>. Expenses, payments, and settings are read-only while history stays available.
                </span>
              </span>
              {isOwner && (
                <Link
                  to="/household/$householdId/settings"
                  params={{ householdId: detail.household.id }}
                  className="hh-ghost-btn"
                >
                  Re-open in Settings
                </Link>
              )}
            </div>
          )}

          <ActionNeededBanner
            household={detail.household}
            members={detail.members}
            expenses={detail.expenses}
            settlements={detail.settlements}
            paymentRequests={detail.paymentRequests}
            editRequests={detail.editRequests}
            balances={balances}
            suggestions={suggestions}
            meId={meId}
            isAdmin={isAdmin}
            isDisabled={isDisabled}
            onPayRequest={(initial) => setSettleModal({ initial })}
          />

          {!isDisabled && dueRecurring.totalDueCount > 0 && (
            <div className="hh-recurring-banner" role="region" aria-label="Due recurring bills">
              <div className="hh-recurring-banner-info">
                <span className="hh-recurring-banner-title">
                  <CalendarClock size={15} />
                  <span>
                    {dueRecurring.totalDueCount} due recurring bill{dueRecurring.totalDueCount === 1 ? '' : 's'}
                  </span>
                </span>
                <span className="hh-note">
                  {dueRecurring.items
                    .map(({ bill, dueDates }) =>
                      `${bill.description} (${formatMoney(bill.amount, detail.household.currency)}${dueDates.length > 1 ? ` ×${dueDates.length}` : ''})`,
                    )
                    .join(' · ')}
                </span>
              </div>
              <div className="hh-inline hh-inline-wrap">
                {isAdmin ? (
                  <>
                    <Link
                      to="/household/$householdId/settings"
                      params={{ householdId: detail.household.id }}
                      className="hh-ghost-btn"
                      style={{ padding: '6px 11px', fontSize: 12 }}
                    >
                      Manage
                    </Link>
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ padding: '6px 12px', fontSize: 12 }}
                      disabled={materializing}
                      onClick={() => materializeBills({ household_id: detail.household.id })}
                    >
                      {materializing
                        ? 'Logging…'
                        : `Log ${dueRecurring.totalDueCount} due bill${dueRecurring.totalDueCount === 1 ? '' : 's'}`}
                    </button>
                  </>
                ) : (
                  <span className="hh-note">An admin can log these due bills.</span>
                )}
              </div>
            </div>
          )}

          <BalanceSummary
            household={detail.household}
            members={detail.members}
            balances={balances}
            meId={meId}
            isAdmin={isAdmin}
            suggestions={suggestions}
            settlements={detail.settlements}
            paymentRequests={detail.paymentRequests}
            expenseCount={detail.expenses.length}
            isDisabled={isDisabled}
            onPayNow={(initial) => setSettleModal({ initial })}
            onRequestPayment={(initial) => setPaymentReqModal(initial)}
          />

          {activeMembers.length === 1 && !isDisabled && (
            <p className="hh-note">
              You’re the only active member so far. Share the invite link or add someone under <strong>Members</strong> to start splitting.
            </p>
          )}

          <div className="hh-tabs" role="tablist">
            {(
              [
                ['expenses', `Expenses (${detail.expenses.length})`],
                ['payments', `Payments (${paymentsCountLabel})`],
                ['members', `Members (${activeMembers.length})`],
                ['activity', `Activity (${detail.activity.length})`],
                ['analytics', 'Analytics'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={cn('hh-tab', tab === key && 'hh-tab-active')}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'expenses' && (
            <SharedExpenseList
              householdId={detail.household.id}
              expenses={detail.expenses}
              editRequests={detail.editRequests}
              members={detail.members}
              meId={meId}
              myRole={myRole}
              currency={detail.household.currency}
              isDisabled={isDisabled}
              onEdit={(e) => setExpenseForm({ editing: e })}
              onDelete={handleDeleteExpense}
              onRequestEdit={(e) => setEditReqExpense(e)}
            />
          )}

          {tab === 'payments' && (
            <PaymentsPanel
              household={detail.household}
              members={detail.members}
              settlements={detail.settlements}
              paymentRequests={detail.paymentRequests}
              balances={balances}
              suggestions={suggestions}
              meId={meId}
              isAdmin={isAdmin}
              isDisabled={isDisabled}
              onOpenSettle={(initial) => setSettleModal({ initial })}
              onOpenRequestPayment={(initial) => setPaymentReqModal(initial ?? {})}
            />
          )}

          {tab === 'members' && (
            <MembersPanel
              household={detail.household}
              members={detail.members}
              meId={meId}
              myRole={myRole}
              isAdmin={isAdmin}
              isDisabled={isDisabled}
              onOpenShare={canShare ? () => setShowShare(true) : undefined}
            />
          )}

          {tab === 'activity' && (
            <ActivityLogPanel
              household={detail.household}
              activity={detail.activity}
              members={detail.members}
              settlements={detail.settlements}
              paymentRequests={detail.paymentRequests}
              meId={meId}
              isAdmin={isAdmin}
              onOpenSettle={(initial) => setSettleModal({ initial })}
              onOpenRequestPayment={setPaymentReqModal}
            />
          )}

          {tab === 'analytics' && (
            <HouseholdAnalyticsTab
              detail={detail}
              onOpenReport={() => setShowReport(true)}
              onExportCsv={handleExportCsv}
            />
          )}
        </>
      )}

      <AnimatePresence>
        {detail && expenseForm && (
          <SharedExpenseForm
            key={expenseForm.editing?.id ?? 'new'}
            household={detail.household}
            members={formMembersForExpense}
            householdCategories={detail.categories}
            paymentMethods={detail.paymentMethods}
            meId={meId}
            myRole={myRole}
            editing={expenseForm.editing}
            onClose={() => setExpenseForm(null)}
          />
        )}
        {detail && settleModal && (
          <SettleForm
            key={`${settleModal.initial?.from ?? 'me'}-${settleModal.initial?.to ?? 'any'}-${settleModal.initial?.changing?.id ?? settleModal.initial?.requestId ?? 'direct'}`}
            household={detail.household}
            members={activeMembers}
            balances={balances}
            suggestions={suggestions}
            settlements={detail.settlements}
            paymentMethods={detail.paymentMethods}
            meId={meId}
            isAdmin={isAdmin}
            initial={settleModal.initial}
            onClose={() => setSettleModal(null)}
          />
        )}
        {detail && paymentReqModal && meId && (
          <PaymentRequestModal
            key={`pr-${paymentReqModal.fromMember ?? 'any'}`}
            household={detail.household}
            members={activeMembers}
            balances={balances}
            suggestions={suggestions}
            settlements={detail.settlements}
            paymentRequests={detail.paymentRequests}
            meId={meId}
            initial={paymentReqModal}
            onClose={() => setPaymentReqModal(null)}
          />
        )}
        {detail && editReqExpense && (
          <EditRequestModal
            key={`er-${editReqExpense.id}`}
            household={detail.household}
            expense={editReqExpense}
            onClose={() => setEditReqExpense(null)}
          />
        )}
        {detail && showShare && (
          <ShareHouseholdModal
            key={`share-${detail.household.id}`}
            household={detail.household}
            isAdmin={isAdmin}
            onClose={() => setShowShare(false)}
          />
        )}
        {detail && showReport && (
          <HouseholdReportModal
            key={`report-${detail.household.id}`}
            detail={detail}
            onClose={() => setShowReport(false)}
          />
        )}
      </AnimatePresence>
    </motion.div>
  )
}
