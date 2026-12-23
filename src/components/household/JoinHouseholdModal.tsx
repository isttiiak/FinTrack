import { useEffect, useState } from 'react'
import ModalPortal from '@/components/common/ModalPortal'
import { motion } from 'framer-motion'
import { KeyRound, X } from 'lucide-react'
import { scaleIn } from '@/lib/animations'
import { normalizeInviteCode } from '@/lib/householdInvite'
import { lookupInvite, useJoinHousehold, type InviteLookupResult } from '@/hooks/useHousehold'
import { useModalA11y } from '@/hooks/useModalA11y'
import { useDemoStore } from '@/stores/demoStore'
import { DemoBlockedError } from '@/hooks/useDemoGuard'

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
  const [lookupError, setLookupError] = useState(() =>
    initialCode && isDemo
      ? 'Joining a household needs an account — sign up, then open the invite link again.'
      : '',
  )
  const [looking, setLooking] = useState(Boolean(initialCode && !isDemo))

  useEffect(() => {
    if (!initialCode || isDemo) return
    let cancelled = false
    const normalized = normalizeInviteCode(initialCode)
    lookupInvite(normalized)
      .then((res) => {
        if (cancelled) return
        setInvite(res)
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
      setLookupError('Joining a household needs an account — sign up, then open the invite link again.')
      return
    }
    setLooking(true)
    setLookupError('')
    try {
      const res = await lookupInvite(normalized)
      setInvite(res)
    } catch (err) {
      setInvite(null)
      setLookupError((err as { message?: string }).message ?? 'Could not look up that invite code')
    } finally {
      setLooking(false)
    }
  }

  async function handleJoin(memberId: string | null) {
    try {
      const hid = await join({ code: normalizeInviteCode(code), memberId })
      onJoined(hid)
    } catch (err) {
      if (err instanceof DemoBlockedError) onClose()
    }
  }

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
                {invite.members.length > 0
                  ? 'Are you one of the people already listed below?'
                  : 'You will join as a new member.'}
              </div>
            </div>

            {invite.members.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {invite.members.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className="hh-ghost-btn"
                    style={{ justifyContent: 'flex-start' }}
                    disabled={joining}
                    onClick={() => handleJoin(m.id)}
                  >
                    <span className="hh-member-dot" style={{ background: m.color_hex ?? '#4FA981' }} />
                    I’m {m.name} (claim existing history)
                  </button>
                ))}
              </div>
            )}

            <div className="hh-actions" style={{ justifyContent: 'space-between' }}>
              <button type="button" className="hh-ghost-btn" onClick={() => setInvite(null)} disabled={joining}>
                Back
              </button>
              <button type="button" className="btn-primary" disabled={joining} onClick={() => handleJoin(null)}>
                {joining ? 'Joining…' : invite.members.length > 0 ? 'None of these — join as new' : 'Join household'}
              </button>
            </div>
          </div>
        )}
      </motion.div>
    </div>
    </ModalPortal>
  )
}
