import { useEffect, useMemo, useState } from 'react'
import ModalPortal from '@/components/common/ModalPortal'
import { motion } from 'framer-motion'
import { Check, Copy, Lock, PauseCircle, RefreshCw, Share2, X } from 'lucide-react'
import { scaleIn } from '@/lib/animations'
import { generateQrMatrix, qrMatrixToSvgPath } from '@/lib/qrSvg'
import { inviteLink, isValidInviteCode, normalizeInviteCode } from '@/lib/householdInvite'
import {
  getHouseholdInvite,
  useRotateInviteCode,
  useSetInviteCode,
  useUpdateHouseholdSettings,
} from '@/hooks/useHousehold'
import { useModalA11y } from '@/hooks/useModalA11y'
import { useUIStore } from '@/stores/uiStore'
import { useConfirmStore } from '@/stores/confirmStore'
import type { Household } from '@/types/household.types'

interface ShareHouseholdModalProps {
  household: Household
  isAdmin: boolean
  onClose: () => void
  onOpenWorkspace?: () => void
}

export default function ShareHouseholdModal({
  household,
  isAdmin,
  onClose,
  onOpenWorkspace,
}: ShareHouseholdModalProps) {
  useModalA11y(onClose)
  const addToast = useUIStore((s) => s.addToast)
  const confirm = useConfirmStore((s) => s.confirm)

  const { mutateAsync: rotateCode, isPending: rotating } = useRotateInviteCode()
  const { mutateAsync: setCustomCode, isPending: savingCustom } = useSetInviteCode()
  const { mutateAsync: updateSettings, isPending: toggling } = useUpdateHouseholdSettings()

  const [inviteCode, setInviteCode] = useState(household.invite_code)
  const [inviteEnabled, setInviteEnabled] = useState(household.invite_enabled)
  const [loadError, setLoadError] = useState('')
  const [copied, setCopied] = useState<'link' | 'code' | null>(null)
  const [editingCode, setEditingCode] = useState(false)
  const [customDraft, setCustomDraft] = useState(household.invite_code)

  useEffect(() => {
    let cancelled = false
    getHouseholdInvite(household.id)
      .then((res) => {
        if (cancelled) return
        setInviteCode(res.invite_code)
        setInviteEnabled(res.invite_enabled)
        setCustomDraft(res.invite_code)
        setLoadError('')
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setLoadError((err as { message?: string }).message ?? 'Unable to load invite code')
      })
    return () => { cancelled = true }
  }, [household.id, household.invite_code, household.invite_enabled])

  const isDisabled = household.status === 'disabled'
  const link = inviteLink(inviteCode)
  const canWebShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  const qr = useMemo(() => {
    try {
      const matrix = generateQrMatrix(link)
      return qrMatrixToSvgPath(matrix, 2)
    } catch {
      return null
    }
  }, [link])

  const normalizedDraft = normalizeInviteCode(customDraft)
  const draftValid = isValidInviteCode(normalizedDraft)

  async function copy(what: 'link' | 'code') {
    try {
      await navigator.clipboard.writeText(what === 'link' ? link : inviteCode)
      setCopied(what)
      setTimeout(() => setCopied(null), 1500)
    } catch {
      addToast({ type: 'info', message: `Select the ${what} and copy it manually` })
    }
  }

  async function shareNative() {
    try {
      await navigator.share({
        title: `Join ${household.name} on Pencekeep`,
        text: `Join "${household.name}" on Pencekeep to track shared costs:`,
        url: link,
      })
    } catch {
      // User dismissed share sheet
    }
  }

  async function handleToggleInvite() {
    try {
      const next = !inviteEnabled
      await updateSettings({ household_id: household.id, invite_enabled: next })
      setInviteEnabled(next)
    } catch {
      // Toast handled by hook
    }
  }

  async function handleRotate() {
    const ok = await confirm({
      title: 'Replace invite link?',
      description: 'The current invite link and code will immediately stop working.',
      confirmLabel: 'Replace code',
    })
    if (!ok) return
    try {
      const nextCode = await rotateCode({ household_id: household.id })
      setInviteCode(nextCode)
      setCustomDraft(nextCode)
      setEditingCode(false)
    } catch {
      // Toast handled by hook
    }
  }

  async function handleSaveCustom(e: React.FormEvent) {
    e.preventDefault()
    if (!draftValid) return
    try {
      const nextCode = await setCustomCode({ household_id: household.id, invite_code: normalizedDraft })
      setInviteCode(nextCode)
      setCustomDraft(nextCode)
      setEditingCode(false)
    } catch {
      // Toast handled by hook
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
        aria-label={`Share ${household.name}`}
      >
        <div className="hh-modal-head">
          <h2 className="hh-modal-title">
            <span className="hh-preview-dot" style={{ background: household.color_hex, display: 'inline-block', marginRight: 8, verticalAlign: -1 }} />
            Share {household.name}
          </h2>
          <button className="hh-close" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>

        <div className="hh-form">
          {isDisabled && (
            <div className="hh-bridge-note">
              <Lock size={13} style={{ verticalAlign: -2, marginRight: 6 }} />
              This household is closed. Re-open it in Settings before inviting new members.
            </div>
          )}

          {!isDisabled && !inviteEnabled && (
            <div className="hh-bridge-note">
              <PauseCircle size={13} style={{ verticalAlign: -2, marginRight: 6 }} />
              Invites are currently paused. Existing invite links won’t accept new members until resumed.
            </div>
          )}

          {loadError ? (
            <p className="hh-error">{loadError}</p>
          ) : (
            <>
              {qr && (
                <div className="hh-qr-wrap">
                  <div className="hh-qr-frame" aria-label="Household invite QR code">
                    <svg
                      viewBox={`0 0 ${qr.viewBoxSize} ${qr.viewBoxSize}`}
                      width={168}
                      height={168}
                      shapeRendering="crispEdges"
                      role="img"
                      aria-label={`QR code for ${household.name}`}
                    >
                      <rect width={qr.viewBoxSize} height={qr.viewBoxSize} fill="#ffffff" />
                      <path d={qr.path} fill="#0f172a" />
                    </svg>
                  </div>
                  <span className="hh-note">Scan with a phone camera to open the join link</span>
                </div>
              )}

              <div className="hh-field">
                <span className="hh-label">Invite link</span>
                <div className="hh-code hh-invite-link">{link}</div>
              </div>

              <div className="hh-inline hh-inline-wrap">
                {canWebShare && !isDisabled && inviteEnabled && (
                  <button type="button" className="btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={shareNative}>
                    <Share2 size={14} /> Share
                  </button>
                )}
                <button type="button" className="hh-ghost-btn" onClick={() => copy('link')}>
                  {copied === 'link' ? <Check size={14} /> : <Copy size={14} />} {copied === 'link' ? 'Copied link' : 'Copy link'}
                </button>
                <button type="button" className="hh-ghost-btn" onClick={() => copy('code')}>
                  {copied === 'code' ? <Check size={14} /> : <Copy size={14} />} {copied === 'code' ? 'Copied code' : `Code: ${inviteCode}`}
                </button>
              </div>

              {isAdmin && !isDisabled && (
                <div className="hh-panel" style={{ gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <span className="hh-panel-title">Admin invite controls</span>
                    <div className="hh-inline hh-inline-wrap">
                      <button type="button" className="hh-ghost-btn" onClick={handleToggleInvite} disabled={toggling}>
                        {inviteEnabled ? 'Pause invites' : 'Resume invites'}
                      </button>
                      <button type="button" className="hh-ghost-btn" onClick={handleRotate} disabled={rotating}>
                        <RefreshCw size={13} /> Rotate
                      </button>
                      <button type="button" className="hh-ghost-btn" onClick={() => setEditingCode((v) => !v)}>
                        {editingCode ? 'Cancel edit' : 'Custom code'}
                      </button>
                    </div>
                  </div>

                  {editingCode && (
                    <form onSubmit={handleSaveCustom} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div className="hh-inline">
                        <input
                          className="hh-input"
                          value={customDraft}
                          onChange={(e) => setCustomDraft(e.target.value)}
                          placeholder="e.g. flat-4b-dhaka"
                          maxLength={24}
                          autoCapitalize="off"
                          autoCorrect="off"
                          spellCheck={false}
                          aria-label="Custom invite code"
                        />
                        <button className="btn-primary" disabled={savingCustom || !draftValid}>
                          {savingCustom ? 'Saving…' : 'Save'}
                        </button>
                      </div>
                      <span className={`hh-note ${draftValid ? '' : 'hh-neg'}`}>
                        Preview: <code>{normalizedDraft || '—'}</code> (6–24 lowercase letters, numbers, or hyphens)
                      </span>
                    </form>
                  )}
                </div>
              )}
            </>
          )}

          <div className="hh-actions">
            <button type="button" className="hh-ghost-btn" onClick={onClose}>Done</button>
            {onOpenWorkspace && (
              <button type="button" className="btn-primary" onClick={onOpenWorkspace}>
                Open workspace
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </div>
    </ModalPortal>
  )
}
