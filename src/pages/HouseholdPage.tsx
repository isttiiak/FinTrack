import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { motion, AnimatePresence } from 'framer-motion'
import { Archive, Home, KeyRound, Plus, Settings, Share2 } from 'lucide-react'
import ErrorBanner from '@/components/common/ErrorBanner'
import { SkeletonList } from '@/components/common/SkeletonCard'
import CreateHouseholdModal from '@/components/household/CreateHouseholdModal'
import JoinHouseholdModal from '@/components/household/JoinHouseholdModal'
import ShareHouseholdModal from '@/components/household/ShareHouseholdModal'
import { isHouseholdSchemaMissing, useHouseholdHubSummaries } from '@/hooks/useHousehold'
import { canShareHouseholdInvite, formatMoney, isHouseholdAdminRole } from '@/lib/household'
import { clearPendingInvite, getPendingInvite, inviteCodeFromUrl } from '@/lib/householdInvite'
import { fadeUp } from '@/lib/animations'
import type { HouseholdHubSummary } from '@/types/household.types'
import '@/components/household/Household.css'

function roleLabel(role: HouseholdHubSummary['myRole']): string {
  if (role === 'owner') return 'Owner'
  if (role === 'admin') return 'Admin'
  return 'Member'
}

export default function HouseholdPage() {
  const navigate = useNavigate()
  const hubQ = useHouseholdHubSummaries()
  const summaries = useMemo(() => hubQ.data ?? [], [hubQ.data])

  const [inviteCode] = useState(() => inviteCodeFromUrl() ?? getPendingInvite())
  const [showJoin, setShowJoin] = useState(Boolean(inviteCode))
  const [showCreate, setShowCreate] = useState(false)
  const [sharingHouseholdId, setSharingHouseholdId] = useState<string | null>(null)
  const [shareFromCreate, setShareFromCreate] = useState(false)

  useEffect(() => {
    if (!inviteCode) return
    clearPendingInvite()
    if (window.location.search) navigate({ to: '/household', replace: true })
  }, [inviteCode, navigate])

  const activeHouseholds = useMemo(
    () => summaries.filter((s) => s.household.status === 'active'),
    [summaries],
  )
  const archivedHouseholds = useMemo(
    () => summaries.filter((s) => s.household.status === 'disabled'),
    [summaries],
  )

  // Group net balances by currency across active households so mixed currencies
  // are never summed together.
  const globalStats = useMemo(() => {
    const owedToYou = new Map<string, number>()
    const youOwe = new Map<string, number>()
    let pendingActions = 0

    for (const s of activeHouseholds) {
      pendingActions += s.pendingActionCount
      if (s.myBalance > 0) {
        owedToYou.set(s.household.currency, (owedToYou.get(s.household.currency) ?? 0) + s.myBalance)
      } else if (s.myBalance < 0) {
        youOwe.set(s.household.currency, (youOwe.get(s.household.currency) ?? 0) + -s.myBalance)
      }
    }

    const formatTotals = (map: Map<string, number>) => {
      if (map.size === 0) return 'Settled'
      return [...map.entries()].map(([cur, amt]) => formatMoney(amt, cur)).join(' · ')
    }

    return {
      owedToYouText: formatTotals(owedToYou),
      youOweText: formatTotals(youOwe),
      hasOwedToYou: owedToYou.size > 0,
      hasYouOwe: youOwe.size > 0,
      pendingActions,
    }
  }, [activeHouseholds])

  const sharingSummary = sharingHouseholdId
    ? summaries.find((s) => s.household.id === sharingHouseholdId) ?? null
    : null

  const schemaMissing = isHouseholdSchemaMissing(hubQ.error)

  function renderCard(summary: HouseholdHubSummary) {
    const { household: h, myRole, myBalance, activeMembers, expenseCount, pendingActionCount } = summary
    const isArchived = h.status === 'disabled'
    const canShare = !isArchived && canShareHouseholdInvite(myRole, h.members_can_invite)
    const visibleMembers = activeMembers.slice(0, 5)
    const extraCount = Math.max(0, activeMembers.length - visibleMembers.length)

    return (
      <div
        key={h.id}
        className={`hh-hub-card ${isArchived ? 'hh-hub-card-archived' : ''}`}
        style={{ '--hh-accent': h.color_hex } as React.CSSProperties}
      >
        <div className="hh-hub-card-top">
          <Link to="/household/$householdId" params={{ householdId: h.id }} className="hh-hub-card-link">
            <div className="hh-hub-card-title-row">
              <span className="hh-hub-card-name">{h.name}</span>
              <span className="hh-badge">{h.currency}</span>
              <span className="hh-badge">{roleLabel(myRole)}</span>
              {isArchived && <span className="hh-badge hh-badge-closed">Closed</span>}
              {pendingActionCount > 0 && (
                <span className="hh-badge hh-badge-action">
                  {pendingActionCount} action{pendingActionCount === 1 ? '' : 's'}
                </span>
              )}
            </div>
            <div className="hh-hub-card-desc">
              {h.description || `${activeMembers.length} member${activeMembers.length === 1 ? '' : 's'} · ${expenseCount} expense${expenseCount === 1 ? '' : 's'}`}
            </div>
          </Link>

          <div className="hh-hub-card-actions">
            {canShare && (
              <button
                type="button"
                className="hh-icon-btn"
                title="Share invite"
                aria-label={`Share ${h.name}`}
                onClick={() => { setShareFromCreate(false); setSharingHouseholdId(h.id) }}
              >
                <Share2 size={14} />
              </button>
            )}
            <Link
              to="/household/$householdId/settings"
              params={{ householdId: h.id }}
              className="hh-icon-btn"
              title="Household settings"
              aria-label={`${h.name} settings`}
            >
              <Settings size={14} />
            </Link>
          </div>
        </div>

        <div className="hh-hub-card-footer">
          <div className="hh-avatar-stack" aria-label={`${activeMembers.length} active members`}>
            {visibleMembers.map((m) => (
              <span
                key={m.id}
                className="hh-avatar-chip"
                style={{ background: m.color_hex }}
                title={m.name}
              >
                {m.name.slice(0, 1).toUpperCase()}
              </span>
            ))}
            {extraCount > 0 && (
              <span className="hh-avatar-chip hh-avatar-more">+{extraCount}</span>
            )}
          </div>

          <Link
            to="/household/$householdId"
            params={{ householdId: h.id }}
            className={`hh-hub-balance ${myBalance > 0 ? 'hh-pos' : myBalance < 0 ? 'hh-neg' : 'hh-zero'}`}
            style={{ textDecoration: 'none' }}
          >
            {myBalance > 0
              ? `Owed ${formatMoney(myBalance, h.currency)}`
              : myBalance < 0
                ? `You owe ${formatMoney(-myBalance, h.currency)}`
                : 'Settled up'}
          </Link>
        </div>
      </div>
    )
  }

  return (
    <motion.div className="hh-page" variants={fadeUp} initial="initial" animate="animate">
      <div className="hh-header">
        <div>
          <h1 className="page-title">Household Hub</h1>
          <p className="page-subtitle">Shared spaces for family, flatmates, and group trips</p>
        </div>
        <div className="hh-header-actions">
          <button
            type="button"
            className="hh-ghost-btn"
            onClick={() => setShowJoin(true)}
          >
            <KeyRound size={15} /> Join household
          </button>
          <button
            type="button"
            className="btn-primary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            onClick={() => setShowCreate(true)}
          >
            <Plus size={15} /> Create household
          </button>
        </div>
      </div>

      {schemaMissing && (
        <div className="hh-panel">
          <h2 className="hh-panel-title">Household mode isn’t set up on this database yet</h2>
          <p className="hh-note">
            Run <code>supabase/migrations/012_households.sql</code> and <code>024_household_v2.sql</code>, then reload.
          </p>
        </div>
      )}

      {hubQ.isError && !schemaMissing && <ErrorBanner onRetry={() => hubQ.refetch()} />}

      {!schemaMissing && hubQ.isLoading && <SkeletonList count={3} />}

      {!schemaMissing && !hubQ.isLoading && !hubQ.isError && summaries.length === 0 && (
        <div className="hh-panel" style={{ alignItems: 'center', textAlign: 'center', padding: '32px 20px' }}>
          <Home size={36} style={{ opacity: 0.6 }} />
          <div>
            <strong style={{ display: 'block', marginBottom: 4, color: 'var(--text-primary)' }}>
              You’re not in any household yet
            </strong>
            <p className="hh-note">
              Create a shared household for your flat or family, or join an existing one with an invite code.
            </p>
          </div>
          <div className="hh-inline hh-inline-wrap" style={{ marginTop: 6 }}>
            <button type="button" className="hh-ghost-btn" onClick={() => setShowJoin(true)}>
              <KeyRound size={14} /> Join with code
            </button>
            <button type="button" className="btn-primary" onClick={() => setShowCreate(true)}>
              <Plus size={14} /> Create household
            </button>
          </div>
        </div>
      )}

      {!schemaMissing && !hubQ.isLoading && !hubQ.isError && summaries.length > 0 && (
        <>
          <div className="hh-hub-summary">
            <div className="hh-hub-stat">
              <span className="hh-hub-stat-label">Owed to you</span>
              <span className={`hh-hub-stat-val ${globalStats.hasOwedToYou ? 'hh-pos' : ''}`}>
                {globalStats.owedToYouText}
              </span>
            </div>
            <div className="hh-hub-stat">
              <span className="hh-hub-stat-label">You owe</span>
              <span className={`hh-hub-stat-val ${globalStats.hasYouOwe ? 'hh-neg' : ''}`}>
                {globalStats.youOweText}
              </span>
            </div>
            <div className="hh-hub-stat">
              <span className="hh-hub-stat-label">Pending actions</span>
              <span className="hh-hub-stat-val" style={{ color: globalStats.pendingActions > 0 ? '#f59e0b' : undefined }}>
                {globalStats.pendingActions}
              </span>
            </div>
          </div>

          {activeHouseholds.length > 0 && (
            <>
              <div className="hh-section-head">
                <h2 className="hh-section-title">Active Households ({activeHouseholds.length})</h2>
              </div>
              <div className="hh-hub-grid">
                {activeHouseholds.map(renderCard)}
              </div>
            </>
          )}

          {archivedHouseholds.length > 0 && (
            <>
              <div className="hh-section-head" style={{ marginTop: 8 }}>
                <h2 className="hh-section-title">
                  <Archive size={12} style={{ verticalAlign: -2, marginRight: 5 }} />
                  Closed / Archived Households ({archivedHouseholds.length})
                </h2>
              </div>
              <div className="hh-hub-grid">
                {archivedHouseholds.map(renderCard)}
              </div>
            </>
          )}
        </>
      )}

      <AnimatePresence>
        {showCreate && (
          <CreateHouseholdModal
            onClose={() => setShowCreate(false)}
            onCreated={(id) => {
              setShowCreate(false)
              setShareFromCreate(true)
              setSharingHouseholdId(id)
            }}
          />
        )}
        {showJoin && (
          <JoinHouseholdModal
            initialCode={inviteCode}
            onClose={() => setShowJoin(false)}
            onJoined={(id) => {
              setShowJoin(false)
              navigate({ to: '/household/$householdId', params: { householdId: id } })
            }}
          />
        )}
        {sharingSummary && (
          <ShareHouseholdModal
            key={sharingSummary.household.id}
            household={sharingSummary.household}
            isAdmin={isHouseholdAdminRole(sharingSummary.myRole)}
            onClose={() => { setSharingHouseholdId(null); setShareFromCreate(false) }}
            onOpenWorkspace={shareFromCreate
              ? () => {
                  const id = sharingSummary.household.id
                  setSharingHouseholdId(null)
                  setShareFromCreate(false)
                  navigate({ to: '/household/$householdId', params: { householdId: id } })
                }
              : undefined}
          />
        )}
      </AnimatePresence>
    </motion.div>
  )
}
