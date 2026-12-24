import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { motion } from 'framer-motion'
import {
  Archive,
  ArrowLeft,
  CalendarClock,
  Check,
  Lock,
  LogOut,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Shield,
  Trash2,
  Unlink,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react'
import ErrorBanner from '@/components/common/ErrorBanner'
import SmartAmountInput from '@/components/common/SmartAmountInput'
import { SkeletonList } from '@/components/common/SkeletonCard'
import {
  isHouseholdSchemaMissing,
  useAddHouseholdCategory,
  useAddHouseholdPaymentMethod,
  useAddMember,
  useDeleteHousehold,
  useDeleteHouseholdCategory,
  useDeleteHouseholdPaymentMethod,
  useDeleteHouseholdRecurringBill,
  useHouseholdDetail,
  useLeaveHousehold,
  useMyMembership,
  useRemoveMember,
  useSaveHouseholdRecurringBill,
  useSetHouseholdStatus,
  useSetMemberRole,
  useSetMemberSplitWeight,
  useTransferOwnership,
  useUnlinkPlaceholder,
  useUpdateHouseholdSettings,
  useUpdateMyMemberProfile,
} from '@/hooks/useHousehold'
import {
  canManageHouseholdRoles,
  canRemoveHouseholdMember,
  computeBalances,
  formatMoney,
} from '@/lib/household'
import { HOUSEHOLD_ACCENT_COLORS, MEMBER_COLORS } from '@/lib/householdColors'
import { getNextOccurrence } from '@/lib/recurring'
import { useConfirmStore } from '@/stores/confirmStore'
import { DemoBlockedError } from '@/hooks/useDemoGuard'
import { fadeUp } from '@/lib/animations'
import { formatDate, round2, toISODateString } from '@/lib/utils'
import type { RecurringCadence } from '@/lib/constants'
import type {
  HouseholdDetail,
  HouseholdMember,
  HouseholdRecurringBill,
  HouseholdRole,
  RecurringBillSplitMode,
  WhoCanLogForOthers,
} from '@/types/household.types'
import '@/components/household/Household.css'

export default function HouseholdSettingsPage() {
  const { householdId } = useParams({ strict: false }) as { householdId: string }
  const detailQ = useHouseholdDetail(householdId ?? null)
  const detail = detailQ.data
  const { member: myMember, memberId, role, isOwner, isAdmin, isDisabled } = useMyMembership(
    detail?.members,
    detail?.household,
  )
  const schemaMissing = isHouseholdSchemaMissing(detailQ.error)

  return (
    <motion.div className="hh-page" variants={fadeUp} initial="initial" animate="animate">
      <div>
        <Link
          to="/household/$householdId"
          params={{ householdId }}
          className="hh-back-link"
        >
          <ArrowLeft size={14} /> Back to workspace
        </Link>
      </div>

      {schemaMissing && (
        <div className="hh-panel">
          <h2 className="hh-panel-title">Household mode isn’t set up on this database yet</h2>
          <p className="hh-note">Run <code>024_household_v2.sql</code>, then reload.</p>
        </div>
      )}

      {detailQ.isError && !schemaMissing && <ErrorBanner onRetry={() => detailQ.refetch()} />}

      {!schemaMissing && detailQ.isLoading && <SkeletonList count={4} />}

      {!schemaMissing && !detailQ.isLoading && !detailQ.isError && !detail && (
        <div className="hh-panel" style={{ alignItems: 'flex-start' }}>
          <h2 className="hh-panel-title">Household not found</h2>
          <Link to="/household" className="hh-ghost-btn">Return to Hub</Link>
        </div>
      )}

      {detail && (
        <SettingsBody
          key={`${detail.household.id}-${detail.household.status}-${myMember?.id ?? 'none'}-${detail.household.name}-${detail.household.color_hex}-${detail.household.monthly_budget ?? ''}-${myMember?.name ?? ''}-${myMember?.color_hex ?? ''}-${myMember?.payout_info ?? ''}-${detail.members.map((m) => `${m.id}:${m.default_split_weight}`).join(',')}`}
          detail={detail}
          myMember={myMember}
          meId={memberId}
          myRole={role}
          isOwner={isOwner}
          isAdmin={isAdmin}
          isDisabled={isDisabled}
        />
      )}
    </motion.div>
  )
}

interface SettingsBodyProps {
  detail: HouseholdDetail
  myMember: HouseholdMember | null
  meId: string | null
  myRole: HouseholdRole
  isOwner: boolean
  isAdmin: boolean
  isDisabled: boolean
}

function SettingsBody({
  detail,
  myMember,
  meId,
  myRole,
  isOwner,
  isAdmin,
  isDisabled,
}: SettingsBodyProps) {
  const navigate = useNavigate()
  const confirm = useConfirmStore((s) => s.confirm)
  const h = detail.household

  // My Profile state
  const [myName, setMyName] = useState(myMember?.name ?? '')
  const [myColor, setMyColor] = useState(myMember?.color_hex ?? MEMBER_COLORS[0].hex)
  const [myPayout, setMyPayout] = useState(myMember?.payout_info ?? '')

  // Household Management state
  const [hhName, setHhName] = useState(h.name)
  const [hhDesc, setHhDesc] = useState(h.description ?? '')
  const [hhColor, setHhColor] = useState(h.color_hex)
  const [hhBudget, setHhBudget] = useState(h.monthly_budget != null ? String(h.monthly_budget) : '')
  const [inviteEnabled, setInviteEnabled] = useState(h.invite_enabled)
  const [membersCanInvite, setMembersCanInvite] = useState(h.members_can_invite)
  const [whoCanLog, setWhoCanLog] = useState<WhoCanLogForOthers>(h.who_can_log_for_others)

  // Categories, Payment Methods, Placeholder members
  const [newCategory, setNewCategory] = useState('')
  const [newMethod, setNewMethod] = useState('')
  const [newPlaceholder, setNewPlaceholder] = useState('')

  // Owner Governance state
  const activeMembers = useMemo(
    () => detail.members.filter((m) => m.status === 'active'),
    [detail.members],
  )
  const transferCandidates = useMemo(
    () => activeMembers.filter((m) => m.id !== meId && m.user_id !== null),
    [activeMembers, meId],
  )
  const [transferTargetId, setTransferTargetId] = useState(transferCandidates[0]?.id ?? '')
  const [statusConfirmText, setStatusConfirmText] = useState('')
  const [deleteConfirmText, setDeleteConfirmText] = useState('')

  // Mutations
  const { mutateAsync: updateProfile, isPending: savingProfile } = useUpdateMyMemberProfile()
  const { mutateAsync: leaveHousehold, isPending: leaving } = useLeaveHousehold()
  const { mutateAsync: updateSettings, isPending: savingSettings } = useUpdateHouseholdSettings()
  const { mutateAsync: addCategory, isPending: addingCat } = useAddHouseholdCategory()
  const { mutateAsync: deleteCategory } = useDeleteHouseholdCategory()
  const { mutateAsync: addMethod, isPending: addingMethod } = useAddHouseholdPaymentMethod()
  const { mutateAsync: deleteMethod } = useDeleteHouseholdPaymentMethod()
  const { mutateAsync: addPlaceholder, isPending: addingMember } = useAddMember()
  const { mutateAsync: removeMember } = useRemoveMember()
  const { mutateAsync: unlinkMember } = useUnlinkPlaceholder()
  const { mutateAsync: setMemberRole } = useSetMemberRole()
  const { mutateAsync: setMemberWeight, isPending: savingWeight } = useSetMemberSplitWeight()
  const { mutateAsync: saveRecurringBill, isPending: savingBill } = useSaveHouseholdRecurringBill()
  const { mutateAsync: deleteRecurringBill } = useDeleteHouseholdRecurringBill()
  const { mutateAsync: transferOwnership, isPending: transferring } = useTransferOwnership()
  const { mutateAsync: setStatus, isPending: changingStatus } = useSetHouseholdStatus()
  const { mutateAsync: deleteHousehold, isPending: deleting } = useDeleteHousehold()

  // Member default split weight drafts
  const [weightDrafts, setWeightDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(activeMembers.map((m) => [m.id, String(m.default_split_weight ?? 1)])),
  )

  // Recurring bills state
  const [showBillForm, setShowBillForm] = useState(false)
  const [editingBillId, setEditingBillId] = useState<string | null>(null)
  const [billDesc, setBillDesc] = useState('')
  const [billAmount, setBillAmount] = useState<number | undefined>(undefined)
  const [billPaidBy, setBillPaidBy] = useState(meId ?? activeMembers[0]?.id ?? '')
  const [billCategory, setBillCategory] = useState('')
  const [billMethod, setBillMethod] = useState('')
  const [billNotes, setBillNotes] = useState('')
  const [billCadence, setBillCadence] = useState<RecurringCadence>('Monthly')
  const [billStartDate, setBillStartDate] = useState(() => toISODateString(new Date()))
  const [billEndDate, setBillEndDate] = useState('')
  const [billSplitMode, setBillSplitMode] = useState<RecurringBillSplitMode>('equal')
  const [billCustomSplits, setBillCustomSplits] = useState<Record<string, string>>({})
  const [billIsActive, setBillIsActive] = useState(true)
  const [billError, setBillError] = useState('')

  function resetBillForm() {
    setEditingBillId(null)
    setBillDesc('')
    setBillAmount(undefined)
    setBillPaidBy(meId ?? activeMembers[0]?.id ?? '')
    setBillCategory('')
    setBillMethod('')
    setBillNotes('')
    setBillCadence('Monthly')
    setBillStartDate(toISODateString(new Date()))
    setBillEndDate('')
    setBillSplitMode('equal')
    setBillCustomSplits({})
    setBillIsActive(true)
    setBillError('')
  }

  function openEditBill(b: HouseholdRecurringBill) {
    setEditingBillId(b.id)
    setBillDesc(b.description)
    setBillAmount(b.amount)
    setBillPaidBy(b.paid_by)
    setBillCategory(b.category ?? '')
    setBillMethod(b.payment_method ?? '')
    setBillNotes(b.notes ?? '')
    setBillCadence(b.cadence)
    setBillStartDate(b.start_date)
    setBillEndDate(b.end_date ?? '')
    setBillSplitMode(b.split_mode)
    setBillCustomSplits(
      Object.fromEntries((b.custom_splits ?? []).map((s) => [s.member_id, String(s.share)])),
    )
    setBillIsActive(b.is_active)
    setBillError('')
    setShowBillForm(true)
  }

  async function handleSaveBill(e: React.FormEvent) {
    e.preventDefault()
    if (isDisabled) return
    const amt = typeof billAmount === 'number' && !Number.isNaN(billAmount) ? round2(billAmount) : 0
    if (!billDesc.trim()) { setBillError('Add a description'); return }
    if (amt <= 0) { setBillError('Enter an amount greater than 0'); return }
    if (!billPaidBy) { setBillError('Select who pays'); return }
    if (!billStartDate) { setBillError('Select a start date'); return }
    if (billEndDate && billEndDate < billStartDate) {
      setBillError('End date cannot be before start date')
      return
    }
    let customSplitsPayload = null
    if (billSplitMode === 'custom') {
      const rows = activeMembers
        .map((m) => ({ member_id: m.id, share: round2(Number(billCustomSplits[m.id]) || 0) }))
        .filter((s) => s.share > 0)
      const total = round2(rows.reduce((sum, s) => sum + s.share, 0))
      if (rows.length === 0 || total !== amt) {
        setBillError(`Custom split shares must add up to ${formatMoney(amt, h.currency)}`)
        return
      }
      customSplitsPayload = rows
    }
    setBillError('')
    try {
      await saveRecurringBill({
        id: editingBillId ?? undefined,
        household_id: h.id,
        paid_by: billPaidBy,
        amount: amt,
        description: billDesc.trim(),
        category: billCategory || null,
        payment_method: billMethod || null,
        notes: billNotes.trim() || null,
        cadence: billCadence,
        start_date: billStartDate,
        end_date: billEndDate || null,
        split_mode: billSplitMode,
        custom_splits: customSplitsPayload,
        is_active: billIsActive,
      })
      resetBillForm()
      setShowBillForm(false)
    } catch {
      // Toast handled by hook
    }
  }

  async function handleToggleBillActive(b: HouseholdRecurringBill) {
    try {
      await saveRecurringBill({
        id: b.id,
        household_id: h.id,
        paid_by: b.paid_by,
        amount: b.amount,
        description: b.description,
        category: b.category,
        payment_method: b.payment_method,
        notes: b.notes,
        cadence: b.cadence,
        start_date: b.start_date,
        end_date: b.end_date,
        split_mode: b.split_mode,
        custom_splits: b.custom_splits,
        is_active: !b.is_active,
      })
    } catch {
      // Toast handled by hook
    }
  }

  async function handleDeleteBill(b: HouseholdRecurringBill) {
    const ok = await confirm({
      title: `Delete recurring bill "${b.description}"?`,
      description: 'Future occurrences will stop being suggested. Previously logged expenses stay intact.',
      itemName: b.description,
      confirmLabel: 'Delete bill',
    })
    if (!ok) return
    try {
      await deleteRecurringBill({ id: b.id, household_id: h.id })
    } catch {
      // Toast handled by hook
    }
  }

  async function handleSaveWeight(m: HouseholdMember) {
    const raw = weightDrafts[m.id] ?? String(m.default_split_weight ?? 1)
    const parsed = Number(raw)
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) return
    try {
      await setMemberWeight({ household_id: h.id, member_id: m.id, weight: round2(parsed) })
    } catch {
      // Toast handled by hook
    }
  }

  const balances = useMemo(
    () => computeBalances(detail.members.map((m) => m.id), detail.expenses, detail.settlements),
    [detail],
  )
  const myBalance = meId ? (balances.get(meId) ?? 0) : 0
  const myBalanceCents = Math.round(myBalance * 100)
  const myPendingSettlements = useMemo(
    () => detail.settlements.filter((s) => s.status === 'pending' && (s.from_member === meId || s.to_member === meId)),
    [detail.settlements, meId],
  )
  const canSelfLeave = !isOwner && !isDisabled && myBalanceCents === 0 && myPendingSettlements.length === 0

  // Pre-close checklist counts
  const preCloseSummary = useMemo(() => {
    const unsettledCount = [...balances.values()].filter((v) => Math.round(v * 100) !== 0).length
    const pendingSettlements = detail.settlements.filter((s) => s.status === 'pending').length
    const openRequests = detail.paymentRequests.filter((r) => r.status === 'open').length
    const pendingEdits = detail.editRequests.filter((er) => er.status === 'pending').length
    return { unsettledCount, pendingSettlements, openRequests, pendingEdits }
  }, [balances, detail])

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault()
    if (!myName.trim() || isDisabled) return
    try {
      await updateProfile({
        household_id: h.id,
        name: myName.trim(),
        color_hex: myColor,
        payout_info: myPayout.trim() || null,
      })
    } catch {
      // Toast handled by hook
    }
  }

  async function handleLeave() {
    const ok = await confirm({
      title: `Leave ${h.name}?`,
      description: 'You will lose access to this household. Historical splits stay intact.',
      itemName: h.name,
      confirmLabel: 'Leave household',
    })
    if (!ok) return
    try {
      await leaveHousehold({ household_id: h.id })
      navigate({ to: '/household' })
    } catch {
      // Toast handled by hook
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault()
    if (!hhName.trim() || isDisabled) return
    const parsedBudget = hhBudget.trim() ? Number(hhBudget) : null
    if (parsedBudget !== null && (Number.isNaN(parsedBudget) || parsedBudget <= 0)) return
    try {
      await updateSettings({
        household_id: h.id,
        name: hhName.trim(),
        description: hhDesc.trim() || null,
        color_hex: hhColor,
        monthly_budget: parsedBudget,
        clear_monthly_budget: parsedBudget === null,
        invite_enabled: inviteEnabled,
        members_can_invite: membersCanInvite,
        who_can_log_for_others: whoCanLog,
      })
    } catch {
      // Toast handled by hook
    }
  }

  async function handleAddCat(e: React.FormEvent) {
    e.preventDefault()
    if (!newCategory.trim() || isDisabled) return
    try {
      await addCategory({ household_id: h.id, name: newCategory.trim() })
      setNewCategory('')
    } catch (err) {
      if (err instanceof DemoBlockedError) setNewCategory('')
    }
  }

  async function handleAddMethod(e: React.FormEvent) {
    e.preventDefault()
    if (!newMethod.trim() || isDisabled) return
    try {
      await addMethod({ household_id: h.id, name: newMethod.trim() })
      setNewMethod('')
    } catch (err) {
      if (err instanceof DemoBlockedError) setNewMethod('')
    }
  }

  async function handleAddPlaceholder(e: React.FormEvent) {
    e.preventDefault()
    if (!newPlaceholder.trim() || isDisabled) return
    try {
      await addPlaceholder({ household_id: h.id, name: newPlaceholder.trim() })
      setNewPlaceholder('')
    } catch (err) {
      if (err instanceof DemoBlockedError) setNewPlaceholder('')
    }
  }

  async function handleRemoveMember(m: HouseholdMember) {
    const ok = await confirm({
      title: `Remove ${m.name}?`,
      description: 'They will immediately lose access, while historical expenses and verified payments stay intact. To let them back in later, change the invite code and share the new one.',
      itemName: m.name,
      confirmLabel: 'Remove member',
    })
    if (!ok) return
    try {
      await removeMember({ id: m.id, household_id: h.id })
    } catch {
      // Toast handled by hook
    }
  }

  async function handleUnlink(m: HouseholdMember) {
    const ok = await confirm({
      title: `Unlink ${m.name}'s account?`,
      description: 'This turns the member back into an unclaimed placeholder so the right person can claim it.',
      itemName: m.name,
      confirmLabel: 'Unlink account',
    })
    if (!ok) return
    try {
      await unlinkMember({ household_id: h.id, member_id: m.id })
    } catch {
      // Toast handled by hook
    }
  }

  async function handleToggleRole(m: HouseholdMember) {
    const nextRole = m.role === 'admin' ? 'member' : 'admin'
    const ok = await confirm({
      title: nextRole === 'admin' ? `Promote ${m.name} to Admin?` : `Demote ${m.name} to Member?`,
      description: nextRole === 'admin'
        ? 'Admins can edit settings, categories, expenses, and verify/void payments, but cannot close, delete, or transfer ownership.'
        : 'They will return to standard member permissions.',
      confirmLabel: nextRole === 'admin' ? 'Promote to Admin' : 'Demote to Member',
    })
    if (!ok) return
    try {
      await setMemberRole({ household_id: h.id, member_id: m.id, role: nextRole })
    } catch {
      // Toast handled by hook
    }
  }

  async function handleTransferOwnership() {
    if (!transferTargetId) return
    const target = transferCandidates.find((m) => m.id === transferTargetId)
    if (!target) return
    const ok = await confirm({
      title: `Transfer ownership to ${target.name}?`,
      description: 'You will become a secondary Admin. Only the new Owner can close, delete, or transfer ownership again.',
      itemName: h.name,
      confirmLabel: 'Transfer ownership',
    })
    if (!ok) return
    try {
      await transferOwnership({ household_id: h.id, new_owner_member_id: target.id })
    } catch {
      // Toast handled by hook
    }
  }

  async function handleToggleHouseholdStatus() {
    if (statusConfirmText.trim() !== h.name) return
    const nextStatus = isDisabled ? 'active' : 'disabled'
    try {
      await setStatus({ household_id: h.id, status: nextStatus })
      setStatusConfirmText('')
    } catch {
      // Toast handled by hook
    }
  }

  async function handleDeleteHousehold() {
    if (deleteConfirmText.trim() !== h.name) return
    try {
      await deleteHousehold({ household_id: h.id })
      navigate({ to: '/household' })
    } catch {
      // Toast handled by hook
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        className="hh-workspace-header"
        style={{ '--hh-accent': h.color_hex } as React.CSSProperties}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="hh-preview-dot" style={{ background: h.color_hex }} />
            <h1 className="page-title" style={{ margin: 0 }}>{h.name} · Settings</h1>
            <span className="hh-badge">{h.currency}</span>
            {isDisabled && <span className="hh-badge hh-badge-closed">Closed (Read-only)</span>}
          </div>
          <p className="page-subtitle" style={{ marginTop: 4 }}>
            Your role: <strong>{myRole === 'owner' ? 'Owner' : myRole === 'admin' ? 'Admin' : 'Member'}</strong>
          </p>
        </div>
      </div>

      {isDisabled && (
        <div className="hh-closed-banner">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Lock size={14} />
            <span>This household is closed. All profile, category, member, and general settings are locked until re-opened by the Owner.</span>
          </span>
        </div>
      )}

      {/* 1. My Household Profile (Everyone) */}
      {myMember && (
        <form className="hh-panel" onSubmit={handleSaveProfile}>
          <h2 className="hh-panel-title">My Household Profile</h2>
          <div className="hh-two">
            <div className="hh-field">
              <label className="hh-label" htmlFor="hs-my-name">Display nickname</label>
              <input
                id="hs-my-name"
                className="hh-input"
                value={myName}
                onChange={(e) => setMyName(e.target.value)}
                maxLength={60}
                disabled={isDisabled}
              />
            </div>
            <div className="hh-field">
              <label className="hh-label" htmlFor="hs-my-payout">My payout details (bKash / MFS / Bank)</label>
              <input
                id="hs-my-payout"
                className="hh-input"
                placeholder="e.g. bKash Personal: 017XX-XXXXXX"
                value={myPayout}
                onChange={(e) => setMyPayout(e.target.value)}
                maxLength={140}
                disabled={isDisabled}
              />
            </div>
          </div>

          <div className="hh-field">
            <span className="hh-label">My member color</span>
            <div className="hh-swatches">
              {MEMBER_COLORS.map((c) => {
                const active = myColor === c.hex
                return (
                  <button
                    key={c.hex}
                    type="button"
                    disabled={isDisabled}
                    className={`hh-swatch ${active ? 'hh-swatch-active' : ''}`}
                    style={{ background: c.hex }}
                    title={c.label}
                    aria-label={c.label}
                    onClick={() => setMyColor(c.hex)}
                  >
                    {active && <Check size={13} color="#fff" strokeWidth={3} />}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="hh-actions" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            {!isOwner ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <button
                  type="button"
                  className="hh-ghost-btn hh-danger"
                  disabled={!canSelfLeave || leaving}
                  onClick={handleLeave}
                >
                  <LogOut size={14} /> {leaving ? 'Leaving…' : 'Leave household'}
                </button>
                {!canSelfLeave && !isDisabled && (
                  <span className="hh-note">
                    {myBalanceCents !== 0
                      ? `Settle your ${formatMoney(Math.abs(myBalance), h.currency)} balance before leaving.`
                      : 'Resolve pending payments before leaving.'}
                  </span>
                )}
              </div>
            ) : (
              <span className="hh-note">Transfer ownership below before leaving as Owner.</span>
            )}
            <button className="btn-primary" disabled={isDisabled || savingProfile || !myName.trim()}>
              {savingProfile ? 'Saving…' : 'Save profile'}
            </button>
          </div>
        </form>
      )}

      {/* 2. Management (Owner & Admins) */}
      {isAdmin && (
        <>
          <form className="hh-panel" onSubmit={handleSaveSettings}>
            <h2 className="hh-panel-title">General & Governance</h2>
            <div className="hh-two">
              <div className="hh-field">
                <label className="hh-label" htmlFor="hs-hh-name">Household name</label>
                <input
                  id="hs-hh-name"
                  className="hh-input"
                  value={hhName}
                  onChange={(e) => setHhName(e.target.value)}
                  maxLength={80}
                  disabled={isDisabled}
                />
              </div>
              <div className="hh-field">
                <label className="hh-label" htmlFor="hs-hh-budget">Monthly budget ({h.currency}, optional)</label>
                <input
                  id="hs-hh-budget"
                  className="hh-input"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="No budget"
                  value={hhBudget}
                  onChange={(e) => setHhBudget(e.target.value)}
                  disabled={isDisabled}
                />
              </div>
            </div>

            <div className="hh-field">
              <label className="hh-label" htmlFor="hs-hh-desc">Description</label>
              <input
                id="hs-hh-desc"
                className="hh-input"
                value={hhDesc}
                onChange={(e) => setHhDesc(e.target.value)}
                maxLength={160}
                placeholder="Optional note about this household"
                disabled={isDisabled}
              />
            </div>

            <div className="hh-field">
              <span className="hh-label">Household theme color</span>
              <div className="hh-swatches">
                {HOUSEHOLD_ACCENT_COLORS.map((c) => {
                  const active = hhColor === c.hex
                  return (
                    <button
                      key={c.hex}
                      type="button"
                      disabled={isDisabled}
                      className={`hh-swatch ${active ? 'hh-swatch-active' : ''}`}
                      style={{ background: c.hex }}
                      title={c.label}
                      aria-label={c.label}
                      onClick={() => setHhColor(c.hex)}
                    >
                      {active && <Check size={13} color="#fff" strokeWidth={3} />}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="hh-lock-note">
              <Lock size={12} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>Currency is locked to <strong>{h.currency}</strong> permanently.</span>
            </div>

            <div className="hh-field">
              <span className="hh-label">Who can log expenses paid by someone else?</span>
              <div className="hh-seg">
                <button
                  type="button"
                  disabled={isDisabled}
                  className={whoCanLog === 'admins_only' ? 'hh-seg-active' : ''}
                  onClick={() => setWhoCanLog('admins_only')}
                >
                  Admins & Owner only
                </button>
                <button
                  type="button"
                  disabled={isDisabled}
                  className={whoCanLog === 'everyone' ? 'hh-seg-active' : ''}
                  onClick={() => setWhoCanLog('everyone')}
                >
                  Everyone
                </button>
              </div>
            </div>

            <label className="hh-check-row">
              <input
                type="checkbox"
                checked={inviteEnabled}
                onChange={(e) => setInviteEnabled(e.target.checked)}
                disabled={isDisabled}
              />
              <span>Allow joining via invite link/code</span>
            </label>

            <label className="hh-check-row">
              <input
                type="checkbox"
                checked={membersCanInvite}
                onChange={(e) => setMembersCanInvite(e.target.checked)}
                disabled={isDisabled}
              />
              <span>Let regular members view and share the invite link</span>
            </label>

            <div className="hh-actions">
              <button className="btn-primary" disabled={isDisabled || savingSettings || !hhName.trim()}>
                {savingSettings ? 'Saving…' : 'Save household settings'}
              </button>
            </div>
          </form>

          {/* Household-scoped Categories */}
          <div className="hh-panel">
            <h2 className="hh-panel-title">Household Categories</h2>
            <p className="hh-note">Custom categories belong only to {h.name} and never affect your personal categories.</p>
            <div className="hh-chips">
              {detail.categories.map((cat) => (
                <span key={cat.id} className="hh-chip">
                  <span>{cat.name}</span>
                  {!cat.is_default && !isDisabled && (
                    <button
                      type="button"
                      className="hh-chip-remove"
                      aria-label={`Remove category ${cat.name}`}
                      onClick={() => deleteCategory({ household_id: h.id, id: cat.id })}
                    >
                      <X size={12} />
                    </button>
                  )}
                </span>
              ))}
            </div>
            {!isDisabled && (
              <form className="hh-inline" onSubmit={handleAddCat}>
                <input
                  className="hh-input"
                  placeholder="Add custom category"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  maxLength={50}
                  aria-label="New household category"
                />
                <button className="hh-ghost-btn" disabled={addingCat || !newCategory.trim()}>
                  <Plus size={14} /> Add
                </button>
              </form>
            )}
          </div>

          {/* Household-scoped Payment Methods */}
          <div className="hh-panel">
            <h2 className="hh-panel-title">Household Payment Methods</h2>
            <div className="hh-chips">
              {detail.paymentMethods.map((pm) => (
                <span key={pm.id} className="hh-chip">
                  <span>{pm.name}</span>
                  {!pm.is_default && !isDisabled && (
                    <button
                      type="button"
                      className="hh-chip-remove"
                      aria-label={`Remove payment method ${pm.name}`}
                      onClick={() => deleteMethod({ household_id: h.id, id: pm.id })}
                    >
                      <X size={12} />
                    </button>
                  )}
                </span>
              ))}
            </div>
            {!isDisabled && (
              <form className="hh-inline" onSubmit={handleAddMethod}>
                <input
                  className="hh-input"
                  placeholder="Add custom payment method (e.g. Nagad, Wise)"
                  value={newMethod}
                  onChange={(e) => setNewMethod(e.target.value)}
                  maxLength={50}
                  aria-label="New household payment method"
                />
                <button className="hh-ghost-btn" disabled={addingMethod || !newMethod.trim()}>
                  <Plus size={14} /> Add
                </button>
              </form>
            )}
          </div>

          {/* Members & Role Management */}
          <div className="hh-panel">
            <h2 className="hh-panel-title">Members & Roles</h2>
            <p className="hh-note">
              Default split weights are used by &ldquo;By Shares&rdquo; splits on future expenses; past expenses are unchanged.
            </p>
            <div className="hh-list">
              {activeMembers.map((m) => {
                const canRemove = !isDisabled && canRemoveHouseholdMember(myRole, meId, m)
                const canToggleAdmin = !isDisabled && canManageHouseholdRoles(myRole) && m.role !== 'owner' && m.user_id !== null
                const canUnlink = !isDisabled && isAdmin && m.role === 'member' && m.user_id !== null
                const weightStr = weightDrafts[m.id] ?? String(m.default_split_weight ?? 1)
                const parsedWeight = Number(weightStr)
                const weightValid = Number.isFinite(parsedWeight) && parsedWeight >= 0 && parsedWeight <= 100
                const weightDirty = weightValid && round2(parsedWeight) !== round2(Number(m.default_split_weight ?? 1))

                return (
                  <div key={m.id} className="hh-member">
                    <span className="hh-member-name">
                      <span className="hh-member-dot" style={{ background: m.color_hex }} />
                      <strong>{m.name}</strong>
                      {m.id === meId && <span className="hh-badge">You</span>}
                      <span className="hh-badge">{m.role === 'owner' ? 'Owner' : m.role === 'admin' ? 'Admin' : 'Member'}</span>
                      {m.user_id === null && <span className="hh-badge">No account</span>}
                    </span>

                    <div className="hh-inline hh-inline-wrap">
                      <div className="hh-weight-control">
                        <label htmlFor={`wt-${m.id}`}>Weight</label>
                        <input
                          id={`wt-${m.id}`}
                          type="number"
                          min="0"
                          max="100"
                          step="0.25"
                          className="hh-input hh-weight-input"
                          value={weightStr}
                          disabled={isDisabled}
                          onChange={(e) => setWeightDrafts((d) => ({ ...d, [m.id]: e.target.value }))}
                          aria-label={`${m.name}'s default split weight`}
                        />
                        <span>x</span>
                        {!isDisabled && weightDirty && (
                          <button
                            type="button"
                            className="hh-ghost-btn"
                            style={{ padding: '4px 8px', fontSize: 11 }}
                            disabled={savingWeight}
                            onClick={() => handleSaveWeight(m)}
                          >
                            Save
                          </button>
                        )}
                      </div>
                      {canToggleAdmin && (
                        <button type="button" className="hh-ghost-btn" onClick={() => handleToggleRole(m)}>
                          <Shield size={13} /> {m.role === 'admin' ? 'Demote' : 'Make admin'}
                        </button>
                      )}
                      {canUnlink && (
                        <button type="button" className="hh-ghost-btn" onClick={() => handleUnlink(m)} title="Unlink misclaimed account">
                          <Unlink size={13} /> Unlink
                        </button>
                      )}
                      {canRemove && (
                        <button type="button" className="hh-ghost-btn hh-danger" onClick={() => handleRemoveMember(m)}>
                          <UserMinus size={13} /> Remove
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            {!isDisabled && (
              <form className="hh-inline" onSubmit={handleAddPlaceholder}>
                <input
                  className="hh-input"
                  placeholder="Add offline member name (no account)"
                  value={newPlaceholder}
                  onChange={(e) => setNewPlaceholder(e.target.value)}
                  maxLength={60}
                  aria-label="Offline member name"
                />
                <button className="hh-ghost-btn" disabled={addingMember || !newPlaceholder.trim()}>
                  <UserPlus size={14} /> Add
                </button>
              </form>
            )}
          </div>

          {/* Recurring Shared Bills */}
          <div className="hh-panel">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <h2 className="hh-panel-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <CalendarClock size={16} /> Recurring Shared Bills
              </h2>
              {!isDisabled && (
                <button
                  type="button"
                  className="hh-ghost-btn"
                  onClick={() => {
                    if (showBillForm) {
                      resetBillForm()
                      setShowBillForm(false)
                    } else {
                      resetBillForm()
                      setShowBillForm(true)
                    }
                  }}
                >
                  {showBillForm ? <><X size={13} /> Close</> : <><Plus size={13} /> Add bill</>}
                </button>
              )}
            </div>
            <p className="hh-note">
              Configure repeating bills (Rent, WiFi, Utilities, Maid). When due, a banner on the workspace lets admins log them in one click.
            </p>

            {showBillForm && !isDisabled && (
              <form className="hh-recurring-form" onSubmit={handleSaveBill}>
                <div className="hh-two">
                  <div className="hh-field">
                    <label className="hh-label" htmlFor="rb-desc">Bill name</label>
                    <input
                      id="rb-desc"
                      className="hh-input"
                      placeholder="e.g. Monthly Rent, WiFi"
                      value={billDesc}
                      onChange={(e) => setBillDesc(e.target.value)}
                      maxLength={120}
                    />
                  </div>
                  <div className="hh-field">
                    <label className="hh-label" htmlFor="rb-amount">Amount ({h.currency})</label>
                    <SmartAmountInput
                      id="rb-amount"
                      className="hh-input"
                      value={billAmount}
                      onChange={setBillAmount}
                      placeholder="0.00"
                    />
                  </div>
                </div>

                <div className="hh-two">
                  <div className="hh-field">
                    <label className="hh-label" htmlFor="rb-payer">Paid by</label>
                    <select
                      id="rb-payer"
                      className="hh-input"
                      value={billPaidBy}
                      onChange={(e) => setBillPaidBy(e.target.value)}
                    >
                      {activeMembers.map((m) => (
                        <option key={m.id} value={m.id}>{m.name}{m.id === meId ? ' (you)' : ''}</option>
                      ))}
                    </select>
                  </div>
                  <div className="hh-field">
                    <label className="hh-label" htmlFor="rb-cadence">Cadence</label>
                    <select
                      id="rb-cadence"
                      className="hh-input"
                      value={billCadence}
                      onChange={(e) => setBillCadence(e.target.value as RecurringCadence)}
                    >
                      <option value="Weekly">Weekly</option>
                      <option value="Monthly">Monthly</option>
                      <option value="Yearly">Yearly</option>
                    </select>
                  </div>
                </div>

                <div className="hh-two">
                  <div className="hh-field">
                    <label className="hh-label" htmlFor="rb-start">Start date</label>
                    <input
                      id="rb-start"
                      type="date"
                      className="hh-input"
                      value={billStartDate}
                      onChange={(e) => setBillStartDate(e.target.value)}
                    />
                  </div>
                  <div className="hh-field">
                    <label className="hh-label" htmlFor="rb-end">End date (optional)</label>
                    <input
                      id="rb-end"
                      type="date"
                      className="hh-input"
                      value={billEndDate}
                      onChange={(e) => setBillEndDate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="hh-two">
                  <div className="hh-field">
                    <label className="hh-label" htmlFor="rb-cat">Category</label>
                    <select
                      id="rb-cat"
                      className="hh-input"
                      value={billCategory}
                      onChange={(e) => setBillCategory(e.target.value)}
                    >
                      <option value="">None</option>
                      {detail.categories.map((c) => (
                        <option key={c.id} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="hh-field">
                    <label className="hh-label" htmlFor="rb-pm">Payment method</label>
                    <select
                      id="rb-pm"
                      className="hh-input"
                      value={billMethod}
                      onChange={(e) => setBillMethod(e.target.value)}
                    >
                      <option value="">None</option>
                      {detail.paymentMethods.map((pm) => (
                        <option key={pm.id} value={pm.name}>{pm.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="hh-field">
                  <span className="hh-label">Split mode</span>
                  <div className="hh-seg">
                    <button
                      type="button"
                      className={billSplitMode === 'equal' ? 'hh-seg-active' : ''}
                      onClick={() => setBillSplitMode('equal')}
                    >
                      Equally
                    </button>
                    <button
                      type="button"
                      className={billSplitMode === 'weights' ? 'hh-seg-active' : ''}
                      onClick={() => setBillSplitMode('weights')}
                    >
                      By member weights
                    </button>
                    <button
                      type="button"
                      className={billSplitMode === 'custom' ? 'hh-seg-active' : ''}
                      onClick={() => setBillSplitMode('custom')}
                    >
                      Custom amounts
                    </button>
                  </div>
                </div>

                {billSplitMode === 'custom' && (
                  <div className="hh-field">
                    {activeMembers.map((m) => (
                      <div key={m.id} className="hh-split-row">
                        <label>
                          <span className="hh-member-dot" style={{ background: m.color_hex }} />
                          <span>{m.name}</span>
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          className="hh-input hh-split-share"
                          placeholder="0"
                          value={billCustomSplits[m.id] ?? ''}
                          onChange={(e) => setBillCustomSplits((prev) => ({ ...prev, [m.id]: e.target.value }))}
                          aria-label={`${m.name}'s recurring bill share`}
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div className="hh-field">
                  <label className="hh-label" htmlFor="rb-notes">Notes (optional)</label>
                  <input
                    id="rb-notes"
                    className="hh-input"
                    value={billNotes}
                    onChange={(e) => setBillNotes(e.target.value)}
                    maxLength={160}
                  />
                </div>

                <label className="hh-check-row">
                  <input
                    type="checkbox"
                    checked={billIsActive}
                    onChange={(e) => setBillIsActive(e.target.checked)}
                  />
                  <span>Active</span>
                </label>

                {billError && <p className="hh-error">{billError}</p>}

                <div className="hh-actions">
                  <button
                    type="button"
                    className="hh-ghost-btn"
                    onClick={() => {
                      resetBillForm()
                      setShowBillForm(false)
                    }}
                  >
                    Cancel
                  </button>
                  <button className="btn-primary" disabled={savingBill}>
                    {savingBill ? 'Saving…' : editingBillId ? 'Save changes' : 'Add recurring bill'}
                  </button>
                </div>
              </form>
            )}

            {(detail.recurringBills ?? []).length === 0 ? (
              <p className="hh-note">No recurring bills configured yet.</p>
            ) : (
              <div className="hh-list">
                {(detail.recurringBills ?? []).map((b) => {
                  const payer = detail.members.find((m) => m.id === b.paid_by)
                  const nextDate = b.is_active ? getNextOccurrence(b, new Date()) : null
                  const modeLabel =
                    b.split_mode === 'weights'
                      ? 'By weights'
                      : b.split_mode === 'custom'
                        ? 'Custom'
                        : 'Equally'
                  return (
                    <div key={b.id} className="hh-recurring-row">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 13 }}>{b.description}</strong>
                          <span className="hh-badge">{formatMoney(b.amount, h.currency)}</span>
                          <span className="hh-badge">{b.cadence}</span>
                          <span className="hh-badge">{modeLabel}</span>
                          {!b.is_active && <span className="hh-badge hh-badge-closed">Paused</span>}
                        </div>
                        <span className="hh-note" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                          {payer && <span className="hh-member-dot" style={{ background: payer.color_hex }} />}
                          <span>{payer?.name ?? 'Member'} pays</span>
                          {b.category && <span>· {b.category}</span>}
                          {nextDate && <span>· Next: {formatDate(nextDate)}</span>}
                        </span>
                      </div>

                      {!isDisabled && (
                        <div className="hh-inline hh-inline-wrap">
                          <button
                            type="button"
                            className="hh-ghost-btn"
                            style={{ padding: '5px 9px', fontSize: 12 }}
                            onClick={() => handleToggleBillActive(b)}
                            title={b.is_active ? 'Pause bill' : 'Resume bill'}
                          >
                            {b.is_active ? <><Pause size={12} /> Pause</> : <><Play size={12} /> Resume</>}
                          </button>
                          <button
                            type="button"
                            className="hh-ghost-btn"
                            style={{ padding: '5px 9px', fontSize: 12 }}
                            onClick={() => openEditBill(b)}
                          >
                            <Pencil size={12} /> Edit
                          </button>
                          <button
                            type="button"
                            className="hh-ghost-btn hh-danger"
                            style={{ padding: '5px 9px', fontSize: 12 }}
                            onClick={() => handleDeleteBill(b)}
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* 3. Owner-Only Governance & Danger Zone */}
      {isOwner && (
        <div className="hh-panel hh-panel-danger">
          <h2 className="hh-panel-title" style={{ color: 'var(--accent-red)' }}>Owner Governance & Danger Zone</h2>

          {!isDisabled && (
            <div className="hh-field">
              <span className="hh-label">Transfer ownership</span>
              {transferCandidates.length === 0 ? (
                <p className="hh-note">At least one other member with a Pencekeep account is needed before you can transfer ownership.</p>
              ) : (
                <div className="hh-inline hh-inline-wrap">
                  <select
                    className="hh-input"
                    style={{ flex: 1, minWidth: 180 }}
                    value={transferTargetId}
                    onChange={(e) => setTransferTargetId(e.target.value)}
                    aria-label="New owner"
                  >
                    {transferCandidates.map((m) => (
                      <option key={m.id} value={m.id}>{m.name} ({m.role})</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="hh-ghost-btn"
                    disabled={transferring || !transferTargetId}
                    onClick={handleTransferOwnership}
                  >
                    <Shield size={14} /> {transferring ? 'Transferring…' : 'Transfer ownership'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Disable / Re-open Household */}
          <div className="hh-field" style={{ paddingTop: 8, borderTop: '1px solid var(--border)' }}>
            <span className="hh-label">
              {isDisabled ? 'Re-open household' : 'Close / Archive household (read-only)'}
            </span>
            <p className="hh-note">
              {isDisabled
                ? 'Re-opening restores the ability to add expenses, record payments, and edit settings.'
                : 'Closing locks all edits for everyone while keeping Expenses, Payments, Analytics, PDF reports, and CSV exports available read-only.'}
            </p>

            {!isDisabled && (
              <div className="hh-checklist">
                <div className="hh-checklist-item">
                  <span>Members with non-zero balances</span>
                  <strong className={preCloseSummary.unsettledCount > 0 ? 'hh-neg' : 'hh-pos'}>
                    {preCloseSummary.unsettledCount}
                  </strong>
                </div>
                <div className="hh-checklist-item">
                  <span>Pending payment verifications</span>
                  <strong className={preCloseSummary.pendingSettlements > 0 ? 'hh-neg' : 'hh-pos'}>
                    {preCloseSummary.pendingSettlements}
                  </strong>
                </div>
                <div className="hh-checklist-item">
                  <span>Open payment requests</span>
                  <strong className={preCloseSummary.openRequests > 0 ? 'hh-neg' : 'hh-pos'}>
                    {preCloseSummary.openRequests}
                  </strong>
                </div>
                <div className="hh-checklist-item">
                  <span>Pending expense edit requests</span>
                  <strong className={preCloseSummary.pendingEdits > 0 ? 'hh-neg' : 'hh-pos'}>
                    {preCloseSummary.pendingEdits}
                  </strong>
                </div>
              </div>
            )}

            <div className="hh-inline hh-inline-wrap">
              <input
                className="hh-input"
                style={{ flex: 1, minWidth: 180 }}
                placeholder={`Type "${h.name}" to confirm`}
                value={statusConfirmText}
                onChange={(e) => setStatusConfirmText(e.target.value)}
                aria-label="Confirm household name for status change"
              />
              <button
                type="button"
                className="hh-ghost-btn"
                disabled={changingStatus || statusConfirmText.trim() !== h.name}
                onClick={handleToggleHouseholdStatus}
              >
                {isDisabled ? <RotateCcw size={14} /> : <Archive size={14} />}
                {changingStatus ? 'Updating…' : isDisabled ? 'Re-open household' : 'Close household'}
              </button>
            </div>
          </div>

          {/* Delete Household */}
          <div className="hh-field" style={{ paddingTop: 8, borderTop: '1px solid var(--border)' }}>
            <span className="hh-label" style={{ color: 'var(--accent-red)' }}>Delete household permanently</span>
            <p className="hh-note">
              Permanently deletes this household, every shared expense, payment, and activity log for all members. This cannot be undone.
            </p>
            <div className="hh-inline hh-inline-wrap">
              <input
                className="hh-input"
                style={{ flex: 1, minWidth: 180 }}
                placeholder={`Type "${h.name}" to delete`}
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                aria-label="Confirm household name for permanent deletion"
              />
              <button
                type="button"
                className="hh-ghost-btn hh-danger"
                disabled={deleting || deleteConfirmText.trim() !== h.name}
                onClick={handleDeleteHousehold}
              >
                <Trash2 size={14} /> {deleting ? 'Deleting…' : 'Delete household'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
