import { useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { motion } from 'framer-motion'
import { AlertTriangle, MailCheck } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { scaleIn } from '@/lib/animations'
import { getEmailLinkToken } from '@/lib/authRouting'
import { getPendingInvite } from '@/lib/householdInvite'
import './ResetPasswordPage.css'

// Target of the sign-up email (supabase/templates/confirmation.html). The
// token is spent on the button press, not on load: mail scanners open links,
// and would otherwise use it up before the person does.
export default function ConfirmEmailPage() {
  const navigate = useNavigate()
  const [token] = useState(() => getEmailLinkToken(window.location.search))
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(!token)

  async function handleConfirm() {
    if (!token) return
    setLoading(true)
    const { error } = await supabase.auth.verifyOtp({ token_hash: token, type: 'email' })
    if (error) {
      setFailed(true)
      setLoading(false)
      return
    }
    await navigate({ to: getPendingInvite() ? '/household' : '/dashboard', replace: true })
  }

  return (
    <div className="auth-shell">
      <div className="auth-orb auth-orb-1" aria-hidden="true" />
      <div className="auth-orb auth-orb-2" aria-hidden="true" />
      <motion.div className="auth-card" variants={scaleIn} initial="initial" animate="animate">
        <div className="auth-confirm-screen">
          {failed ? <AlertTriangle size={48} color="#C9736E" /> : <MailCheck size={48} color="#4FA981" />}
          <h1 className="auth-title" style={{ marginTop: 16 }}>
            {failed ? 'Link expired or already used' : 'Confirm your email'}
          </h1>
          <p className="auth-subtitle" style={{ maxWidth: 300, margin: '8px auto 0' }}>
            {failed
              ? 'If you already confirmed your email, just sign in. Otherwise sign up again to get a new link.'
              : 'One tap and your Pencekeep account is ready.'}
          </p>
          {failed ? (
            <Link to="/login" className="auth-submit-btn" style={{ display: 'inline-flex', marginTop: 24, textDecoration: 'none', justifyContent: 'center' }}>
              Go to sign in
            </Link>
          ) : (
            <button className="auth-submit-btn" style={{ marginTop: 24 }} onClick={handleConfirm} disabled={loading}>
              {loading ? <span className="resetpasswordpage-auth-spinner" /> : 'Confirm email'}
            </button>
          )}
        </div>
      </motion.div>
    </div>
  )
}
