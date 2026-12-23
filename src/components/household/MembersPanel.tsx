import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Check, Copy, Settings, Share2, UserPlus } from 'lucide-react'
import { useAddMember } from '@/hooks/useHousehold'
import { useUIStore } from '@/stores/uiStore'
import { DemoBlockedError } from '@/hooks/useDemoGuard'
import { canShareHouseholdInvite } from '@/lib/household'
import type { Household, HouseholdMember, HouseholdRole } from '@/types/household.types'

interface MembersPanelProps {
  household: Household
  members: HouseholdMember[]
  meId: string | null
  myRole: HouseholdRole
  isAdmin: boolean
  isDisabled: boolean
  onOpenShare?: () => void
}

function roleLabel(role: HouseholdRole): string {
  if (role === 'owner') return 'Owner'
  if (role === 'admin') return 'Admin'
  return 'Member'
}

export default function MembersPanel({
  household,
  members,
  meId,
  myRole,
  isAdmin,
  isDisabled,
  onOpenShare,
}: MembersPanelProps) {
  const { mutateAsync: addMember, isPending: adding } = useAddMember()
  const addToast = useUIStore((s) => s.addToast)

  const [name, setName] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [showFormer, setShowFormer] = useState(false)

  const activeMembers = members.filter((m) => m.status === 'active')
  const formerMembers = members.filter((m) => m.status !== 'active')
  const canShare = !isDisabled && canShareHouseholdInvite(myRole, household.members_can_invite)

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    try {
      await addMember({ household_id: household.id, name })
      setName('')
    } catch (err) {
      if (err instanceof DemoBlockedError) setName('')
    }
  }

  async function copyPayout(member: HouseholdMember) {
    if (!member.payout_info) return
    try {
      await navigator.clipboard.writeText(member.payout_info)
      setCopiedId(member.id)
      setTimeout(() => setCopiedId(null), 1500)
    } catch {
      addToast({ type: 'info', message: 'Copy payout info manually' })
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="hh-list">
        {activeMembers.map((m) => (
          <div key={m.id} className="hh-member">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
              <span className="hh-member-name">
                <span className="hh-member-dot" style={{ background: m.color_hex }} />
                <strong>{m.name}</strong>
                {m.id === meId && <span className="hh-badge">You</span>}
                <span className="hh-badge">{roleLabel(m.role)}</span>
                {m.user_id === null && <span className="hh-badge">No account</span>}
              </span>
              {m.payout_info && (
                <span className="hh-note" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span>Payout: {m.payout_info}</span>
                </span>
              )}
            </div>

            <div className="hh-inline hh-inline-wrap">
              {m.payout_info && (
                <button type="button" className="hh-ghost-btn" onClick={() => copyPayout(m)}>
                  {copiedId === m.id ? <Check size={13} /> : <Copy size={13} />}
                  {copiedId === m.id ? 'Copied' : 'Copy payout'}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {formerMembers.length > 0 && (
        <div className="hh-panel">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span className="hh-panel-title">Former Members ({formerMembers.length})</span>
            <button type="button" className="hh-ghost-btn" onClick={() => setShowFormer((v) => !v)}>
              {showFormer ? 'Hide' : 'Show'}
            </button>
          </div>
          {showFormer && (
            <div className="hh-list">
              {formerMembers.map((m) => (
                <div key={m.id} className="hh-member" style={{ opacity: 0.72 }}>
                  <span className="hh-member-name">
                    <span className="hh-member-dot" style={{ background: m.color_hex }} />
                    <span>{m.name}</span>
                    <span className="hh-badge">{m.status === 'left' ? 'Left' : 'Removed'}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {isAdmin && !isDisabled && (
        <form className="hh-panel" onSubmit={handleAdd}>
          <h2 className="hh-panel-title">Add someone without an account</h2>
          <p className="hh-note">
            For a parent, partner, or flatmate who won’t use Pencekeep yet. If they sign up later, they can join via invite link and claim their name.
          </p>
          <div className="hh-inline">
            <input
              className="hh-input"
              placeholder="Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              aria-label="Member name"
            />
            <button className="btn-primary" disabled={adding || !name.trim()} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <UserPlus size={14} /> Add
            </button>
          </div>
        </form>
      )}

      <div className="hh-panel">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <div>
            <h2 className="hh-panel-title" style={{ marginBottom: 4 }}>Invites, Roles & Preferences</h2>
            <p className="hh-note">
              Customize your profile color or payout info, or manage roles and household settings.
            </p>
          </div>
          <div className="hh-inline hh-inline-wrap">
            {canShare && onOpenShare && (
              <button type="button" className="hh-ghost-btn" onClick={onOpenShare}>
                <Share2 size={14} /> Share invite
              </button>
            )}
            <Link
              to="/household/$householdId/settings"
              params={{ householdId: household.id }}
              className="hh-ghost-btn"
            >
              <Settings size={14} /> Open settings
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
