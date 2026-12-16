import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { motion } from 'framer-motion'
import {
  Archive,
  ArrowLeft,
  Check,
  Lock,
  LogOut,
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
import { SkeletonList } from '@/components/common/SkeletonCard'
import {
  isHouseholdSchemaMissing,
  useAddHouseholdCategory,
  useAddHouseholdPaymentMethod,
  useAddMember,
  useDeleteHousehold,
  useDeleteHouseholdCategory,
  useDeleteHouseholdPaymentMethod,
  useHouseholdDetail,
  useLeaveHousehold,
  useMyMembership,
  useRemoveMember,
  useSetHouseholdStatus,
  useSetMemberRole,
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
import { useConfirmStore } from '@/stores/confirmStore'
import { DemoBlockedError } from '@/hooks/useDemoGuard'
import { fadeUp } from '@/lib/animations'
import type {
  HouseholdDetail,
  HouseholdMember,
  HouseholdRole,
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
          key={`${detail.household.id}-${detail.household.status}-${myMember?.id ?? 'none'}-${detail.household.name}-${detail.household.color_hex}-${detail.household.monthly_budget ?? ''}-${myMember?.name ?? ''}-${myMember?.color_hex ?? ''}-${myMember?.payout_info ?? ''}`}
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
  const { mutateAsync: transferOwnership, isPending: transferring } = useTransferOwnership()
  const { mutateAsync: setStatus, isPending: changingStatus } = useSetHouseholdStatus()
  const { mutateAsync: deleteHousehold, isPending: deleting } = useDeleteHousehold()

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
      description: 'They will immediately lose access, while historical expenses and verified payments stay intact.',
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
            <div className="hh-list">
              {activeMembers.map((m) => {
                const canRemove = !isDisabled && canRemoveHouseholdMember(myRole, meId, m)
                const canToggleAdmin = !isDisabled && canManageHouseholdRoles(myRole) && m.role !== 'owner' && m.user_id !== null
                const canUnlink = !isDisabled && isAdmin && m.role === 'member' && m.user_id !== null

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
                <p className="hh-note">At least one other member with a FinTrack account is needed before you can transfer ownership.</p>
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
