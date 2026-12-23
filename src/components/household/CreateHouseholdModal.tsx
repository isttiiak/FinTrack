import { useState } from 'react'
import ModalPortal from '@/components/common/ModalPortal'
import { motion } from 'framer-motion'
import { Check, Home, Lock, Sparkles, X } from 'lucide-react'
import { scaleIn } from '@/lib/animations'
import { CURRENCIES } from '@/lib/constants'
import { getActiveCurrency } from '@/lib/utils'
import { DEFAULT_HOUSEHOLD_COLOR, HOUSEHOLD_ACCENT_COLORS } from '@/lib/householdColors'
import { isValidInviteCode, normalizeInviteCode } from '@/lib/householdInvite'
import { useCreateHousehold } from '@/hooks/useHousehold'
import { useModalA11y } from '@/hooks/useModalA11y'
import { useAuthStore } from '@/stores/authStore'
import { DemoBlockedError } from '@/hooks/useDemoGuard'

interface CreateHouseholdModalProps {
  onClose: () => void
  onCreated: (householdId: string) => void
}

export default function CreateHouseholdModal({ onClose, onCreated }: CreateHouseholdModalProps) {
  useModalA11y(onClose)
  const profileCurrency = useAuthStore((s) => s.profile?.currency)
  const { mutateAsync: create, isPending } = useCreateHousehold()

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [currency, setCurrency] = useState<string>(() => profileCurrency ?? getActiveCurrency())
  const [colorHex, setColorHex] = useState<string>(DEFAULT_HOUSEHOLD_COLOR)
  const [codeMode, setCodeMode] = useState<'auto' | 'custom'>('auto')
  const [customCodeRaw, setCustomCodeRaw] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const normalizedCustom = normalizeInviteCode(customCodeRaw)
  const customValid = codeMode === 'auto' || isValidInviteCode(normalizedCustom)
  const currencies = Array.from(new Set([currency, ...CURRENCIES]))

  let error = ''
  if (!name.trim()) error = 'Enter a household name'
  else if (codeMode === 'custom' && !normalizedCustom) error = 'Enter a custom invite code or switch to Auto-generated'
  else if (codeMode === 'custom' && !customValid) error = 'Custom code must be 6–24 characters (a–z, 0–9, hyphens; cannot start/end with a hyphen)'

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    if (error) return
    try {
      const id = await create({
        name: name.trim(),
        currency,
        description: description.trim() || null,
        color_hex: colorHex,
        invite_code: codeMode === 'custom' ? normalizedCustom : null,
      })
      onCreated(id)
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
        aria-label="Create household"
      >
        <div className="hh-modal-head">
          <h2 className="hh-modal-title"><Home size={16} style={{ verticalAlign: -3, marginRight: 6 }} />Create household</h2>
          <button className="hh-close" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>

        <form className="hh-form" onSubmit={handleSubmit}>
          {/* Live card preview */}
          <div className="hh-preview-card" style={{ borderLeftColor: colorHex }}>
            <div className="hh-preview-top">
              <span className="hh-preview-dot" style={{ background: colorHex }} />
              <strong className="hh-preview-name">{name.trim() || 'Flat 4B'}</strong>
              <span className="hh-badge">{currency}</span>
            </div>
            <div className="hh-preview-desc">
              {description.trim() || 'Shared expenses & balances stay private from your personal finances'}
            </div>
          </div>

          <div className="hh-field">
            <label className="hh-label" htmlFor="ch-name">Household name</label>
            <input
              id="ch-name"
              className="hh-input"
              placeholder="e.g. Flat 4B, Family Support, Sylhet Trip"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              autoFocus
            />
          </div>

          <div className="hh-field">
            <label className="hh-label" htmlFor="ch-desc">Description <span style={{ color: 'var(--text-muted)' }}>(optional)</span></label>
            <input
              id="ch-desc"
              className="hh-input"
              placeholder="e.g. Rent, groceries & monthly utility bills"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={160}
            />
          </div>

          <div className="hh-field">
            <span className="hh-label">Theme color</span>
            <div className="hh-swatches" role="radiogroup" aria-label="Household theme color">
              {HOUSEHOLD_ACCENT_COLORS.map((c) => {
                const active = colorHex === c.hex
                return (
                  <button
                    key={c.hex}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={c.label}
                    title={c.label}
                    className={`hh-swatch ${active ? 'hh-swatch-active' : ''}`}
                    style={{ background: c.hex }}
                    onClick={() => setColorHex(c.hex)}
                  >
                    {active && <Check size={13} color="#fff" strokeWidth={3} />}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="hh-field">
            <label className="hh-label" htmlFor="ch-currency">Currency</label>
            <select
              id="ch-currency"
              className="hh-input"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <p className="hh-lock-note">
              <Lock size={12} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>Currency is permanent once created so member balances can never mix currencies.</span>
            </p>
          </div>

          <div className="hh-field">
            <span className="hh-label">Invite code</span>
            <div className="hh-seg">
              <button
                type="button"
                className={codeMode === 'auto' ? 'hh-seg-active' : ''}
                onClick={() => setCodeMode('auto')}
              >
                <Sparkles size={13} style={{ verticalAlign: -2, marginRight: 4 }} />Auto-generated
              </button>
              <button
                type="button"
                className={codeMode === 'custom' ? 'hh-seg-active' : ''}
                onClick={() => setCodeMode('custom')}
              >
                Custom code
              </button>
            </div>
            {codeMode === 'custom' && (
              <>
                <input
                  className="hh-input"
                  placeholder="e.g. flat-4b-dhaka"
                  value={customCodeRaw}
                  onChange={(e) => setCustomCodeRaw(e.target.value)}
                  maxLength={24}
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-label="Custom invite code"
                />
                {customCodeRaw.trim() && (
                  <p className={`hh-note ${customValid ? 'hh-pos' : 'hh-neg'}`}>
                    Code: <code>{normalizedCustom || '—'}</code> ({customValid ? 'valid' : '6–24 lowercase letters, digits, or hyphens'})
                  </p>
                )}
              </>
            )}
          </div>

          {submitted && error && <p className="hh-error">{error}</p>}

          <div className="hh-actions">
            <button type="button" className="hh-ghost-btn" onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={isPending}>
              {isPending ? 'Creating…' : 'Create household'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
    </ModalPortal>
  )
}
