import { useState } from 'react'
import { ShieldCheck, Lock, CheckCircle2 } from 'lucide-react'
import { getMaskContacts, grantAIConsent } from '@/lib/aiPrivacy'
import { pushAIPreferences } from '@/lib/aiKeySync'
import './AIConsentCard.css'

interface AIConsentCardProps {
  compact?: boolean
  onConsentGranted: () => void
}

export default function AIConsentCard({ compact = false, onConsentGranted }: AIConsentCardProps) {
  const [agreed, setAgreed] = useState(false)
  const [maskContacts, setMaskContacts] = useState(() => getMaskContacts())

  function handleAccept() {
    if (!agreed) return
    grantAIConsent({ maskContacts })
    void pushAIPreferences()
    onConsentGranted()
  }

  return (
    <div className={`aic-card${compact ? ' aic-card-compact' : ''}`} role="region" aria-label="AI privacy consent">
      <div className="aic-head">
        <div className="aic-icon">
          <ShieldCheck size={18} />
        </div>
        <div>
          <h3 className="aic-title">Review AI data sharing before activating</h3>
          <p className="aic-sub">
            Requests go directly from your browser to <strong>Groq</strong> using your own API key, never through a Pencekeep server.
          </p>
        </div>
      </div>

      <div className="aic-grid">
        <div className="aic-col aic-col-sent">
          <div className="aic-col-title">
            <CheckCircle2 size={13} /> Shared with Groq (financial context only)
          </div>
          <ul>
            <li>All-time spending, income &amp; yearly/monthly totals</li>
            <li>Categories, budgets, rollovers &amp; month-end forecast</li>
            <li>Recurring rules, investments (no doc links/notes) &amp; events</li>
            <li>Your own share of household expenses, with their descriptions</li>
            <li>Ledger &amp; household balances + matched transactions for your question</li>
          </ul>
        </div>
        <div className="aic-col aic-col-blocked">
          <div className="aic-col-title">
            <Lock size={13} /> Never sent (excluded &amp; redacted locally)
          </div>
          <ul>
            <li>Profile name, email address, user ID &amp; avatar</li>
            <li>Contact phone numbers &amp; personal/ledger notes</li>
            <li>Household invite codes, member emails &amp; payout info</li>
            <li>Saved receipt files, document links &amp; detected URLs/emails/phones</li>
          </ul>
        </div>
      </div>

      <div className="aic-checks">
        <label className="aic-check-label">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
          />
          <span>
            I consent to sending my anonymized financial summaries (without profile data) to Groq for AI analysis &amp; chat.
          </span>
        </label>
        <label className="aic-check-label aic-check-muted">
          <input
            type="checkbox"
            checked={maskContacts}
            onChange={(e) => setMaskContacts(e.target.checked)}
          />
          <span>
            Strict privacy: mask contact &amp; household names (e.g. <em>Person 1</em>, <em>Household 1</em>).
          </span>
        </label>
      </div>

      <div className="aic-actions">
        <button
          type="button"
          className="btn-primary aic-accept-btn"
          disabled={!agreed}
          onClick={handleAccept}
        >
          <ShieldCheck size={14} /> Enable AI Advisor
        </button>
      </div>
    </div>
  )
}
