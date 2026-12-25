import { useEffect, useState } from 'react'
import ModalPortal from '@/components/common/ModalPortal'
import { motion } from 'framer-motion'
import { Check, KeyRound, UserPlus, X } from 'lucide-react'
import { scaleIn } from '@/lib/animations'
import { normalizeInviteCode } from '@/lib/householdInvite'
import { lookupInvite, useJoinHousehold, type InviteLookupResult } from '@/hooks/useHousehold'
import { useModalA11y } from '@/hooks/useModalA11y'
import { useDemoStore } from '@/stores/demoStore'
import { DemoBlockedError } from '@/hooks/useDemoGuard'
import { cn } from '@/lib/utils'

// The value that stands for "none of these names"
const NEW_MEMBER = 'new'

interface JoinHouseholdModalProps {
  initialCode?: string | null
  onClose: () => void
  onJoined: (householdId: string) => void
}

export default function JoinHouseholdModal({ initialCode, onClose, onJoined }: JoinHouseholdModalProps) {
  useModalA11y(onClose)
  const isDemo = useDemoStore((s) => s.isDemo)
  const { mutateAsync: join, isPending: joining } = useJoinHousehold()

  const [code, setCode] = useState(initialCode ?? '')
  const [invite, setInvite] = useState<InviteLookupResult | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [lookupError, setLookupError] = useState(() =>
    initialCode && isDemo
      ? 'Joining a household needs an account. Sign up, then open the invite link again.'
      : '',
  )
  const [looking, setLooking] = useState(Boolean(initialCode && !isDemo))

  function showInvite(res: InviteLookupResult) {
    setInvite(res)
    // With no names to choose from there is only one way to join
    setPicked(res.members.length === 0 ? NEW_MEMBER : null)
  }

  useEffect(() => {
    if (!initialCode || isDemo) return
    let cancelled = false
    const normalized = normalizeInviteCode(initialCode)
    lookupInvite(normalized)
      .then((res) => {
        if (cancelled) return
        showInvite(res)
        setLookupError('')
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setInvite(null)
        setLookupError((err as { message?: string }).message ?? 'Could not look up that invite code')
      })
      .finally(() => {
        if (!cancelled) setLooking(false)
      })
    return () => { cancelled = true }
  }, [initialCode, isDemo])

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault()
    const normalized = normalizeInviteCode(code)
    if (!normalized) return
    setCode(normalized)
    if (isDemo) {
      setLookupError('Joining a household needs an account. Sign up, then open the invite link again.')
      return
    }
    setLooking(true)
    setLookupError('')
    try {
      showInvite(await lookupInvite(normalized))
    } catch (err) {
      setInvite(null)
      setLookupError((err as { message?: string }).message ?? 'Could not look up that invite code')
    } finally {
      setLooking(false)
    }
  }

  async function handleJoin() {
    if (!picked) return
    const normalized = normalizeInviteCode(code)
    try {
      onJoined(await join({ code: normalized, memberId: picked === NEW_MEMBER ? null : picked }))
    } catch (err) {
      if (err instanceof DemoBlockedError) {
        onClose()
        return
      }
      // Someone may have taken the name in the meantime, so show who is free now
      try {
        showInvite(await lookupInvite(normalized))
      } catch {
        setInvite(null)
      }
    }
  }

  const joined = invite?.joined ?? []
  const pickedName = invite?.members.find((m) => m.id === picked)?.name
  const alreadyIn = invite?.my_household_id ?? null

  return (
    <ModalPortal>
    <div className="hh-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div
        className="hh-modal"
        variants={scaleIn}
        initial="initial"
        animate="animate"
        exit="exit"
        role="dialog"
        aria-modal="true"
        aria-label="Join household"
      >
        <div className="hh-modal-head">
          <h2 className="hh-modal-title"><KeyRound size={16} style={{ verticalAlign: -3, marginRight: 6 }} />Join household</h2>
          <button className="hh-close" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>

        {!invite ? (
          <form className="hh-form" onSubmit={handleLookup}>
            <p className="hh-note">
              Paste the invite link or code shared by an admin (for example <code>flat-4b-london</code>). Your personal finances stay private.
            </p>
            <div className="hh-field">
              <label className="hh-label" htmlFor="jh-code">Invite code or link</label>
              <input
                id="jh-code"
                className="hh-input"
                placeholder="Paste invite code or URL"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoCapitalize="off"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                autoFocus
              />
            </div>
            {lookupError && <p className="hh-error">{lookupError}</p>}
            <div className="hh-actions">
              <button type="button" className="hh-ghost-btn" onClick={onClose}>Cancel</button>
              <button className="btn-primary" disabled={looking || !code.trim()}>
                {looking ? 'Checking…' : 'Continue'}
              </button>
            </div>
          </form>
        ) : (
          <div className="hh-form">
            <div className="hh-preview-card" style={{ borderLeftColor: invite.color_hex ?? '#4FA981' }}>
              <div className="hh-preview-top">
                <span className="hh-preview-dot" style={{ background: invite.color_hex ?? '#4FA981' }} />
                <strong className="hh-preview-name">{invite.name}</strong>
                {invite.currency && <span className="hh-badge">{invite.currency}</span>}
              </div>
              <div className="hh-preview-desc">
                {alreadyIn
                  ? 'You are already a member of this household.'
                  : invite.members.length > 0
                    ? 'Who are you? Pick your name if it is here.'
                    : 'You will join as a new member.'}
              </div>
            </div>

            {!alreadyIn && invite.members.length > 0 && (
              <fieldset className="hh-pick" disabled={joining}>
                <legend className="hh-label">Choose one</legend>
                {invite.members.map((m) => (
                  <label key={m.id} className={cn('hh-pick-row', picked === m.id && 'hh-pick-row-active')}>
                    <input type="radio" name="join-as" checked={picked === m.id} onChange={() => setPicked(m.id)} />
                    <span className="hh-member-dot" style={{ background: m.color_hex ?? '#4FA981' }} />
                    <span className="hh-pick-text">
                      <span className="hh-pick-name">{m.name}</span>
                      <span className="hh-pick-hint">Keeps the expenses already added under this name</span>
                    </span>
                    <span className="hh-pick-tick" aria-hidden="true">{picked === m.id && <Check size={13} strokeWidth={3} />}</span>
                  </label>
                ))}
                <label className={cn('hh-pick-row', picked === NEW_MEMBER && 'hh-pick-row-active')}>
                  <input type="radio" name="join-as" checked={picked === NEW_MEMBER} onChange={() => setPicked(NEW_MEMBER)} />
                  <UserPlus size={14} className="hh-pick-icon" />
                  <span className="hh-pick-text">
                    <span className="hh-pick-name">None of these</span>
                    <span className="hh-pick-hint">Join as a new member</span>
                  </span>
                  <span className="hh-pick-tick" aria-hidden="true">{picked === NEW_MEMBER && <Check size={13} strokeWidth={3} />}</span>
                </label>
              </fieldset>
            )}

            {joined.length > 0 && (
              <div className="hh-field">
                <span className="hh-label">Already joined</span>
                <ul className="hh-joined">
                  {joined.map((m, i) => (
                    <li key={i} className="hh-joined-row">
                      <span className="hh-member-dot" style={{ background: m.color_hex ?? '#4FA981' }} />
                      <span className="hh-joined-name">{m.name}</span>
                      <span className="hh-badge"><Check size={10} /> Joined</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="hh-actions" style={{ justifyContent: 'space-between' }}>
              <button type="button" className="hh-ghost-btn" onClick={() => setInvite(null)} disabled={joining}>
                Back
              </button>
              {alreadyIn ? (
                <button type="button" className="btn-primary" onClick={() => onJoined(alreadyIn)}>Open household</button>
              ) : (
                <button type="button" className="btn-primary hh-join-btn" disabled={joining || !picked} onClick={handleJoin}>
                  {joining
                    ? 'Joining…'
                    : pickedName
                      ? `Join as ${pickedName}`
                      : picked
                        ? 'Join as a new member'
                        : 'Choose your name'}
                </button>
              )}
            </div>
          </div>
        )}
      </motion.div>
    </div>
    </ModalPortal>
  )
}
