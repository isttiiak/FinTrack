import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/stores/authStore'
import { generateGoogleNonce, loadGoogleIdentityScript, type GoogleAccountsId } from '@/lib/googleAuth'
import './GoogleSignInButton.css'

interface GoogleSignInButtonProps {
  mode: 'signin' | 'signup'
  onError: (message: string | null) => void
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" fill="#4285F4"/>
      <path d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z" fill="#34A853"/>
      <path d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z" fill="#FBBC05"/>
      <path d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z" fill="#EA4335"/>
    </svg>
  )
}

export default function GoogleSignInButton({ mode, onError }: GoogleSignInButtonProps) {
  const clientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim()
  const buttonContainerRef = useRef<HTMLDivElement>(null)
  const rawNonceRef = useRef<string>('')
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError

  const [useFallback, setUseFallback] = useState(!clientId)
  const [signingIn, setSigningIn] = useState(false)
  const [ready, setReady] = useState(false)
  const [fallbackLoading, setFallbackLoading] = useState(false)

  useEffect(() => {
    if (!clientId) {
      setUseFallback(true)
      return
    }

    let cancelled = false
    let gisApi: GoogleAccountsId | null = null

    async function setupGisButton() {
      try {
        const gis = await loadGoogleIdentityScript()
        if (cancelled) return
        gisApi = gis

        const initWithFreshNonce = async () => {
          const { rawNonce, hashedNonce } = await generateGoogleNonce()
          if (cancelled) return
          rawNonceRef.current = rawNonce

          gis.initialize({
            client_id: clientId,
            nonce: hashedNonce,
            ux_mode: 'popup',
            context: mode,
            callback: async (response) => {
              if (!response.credential) {
                onErrorRef.current('Google sign-in did not return a credential.')
                return
              }
              setSigningIn(true)
              useAuthStore.getState().setSigningIn(true)
              onErrorRef.current(null)
              try {
                const { error } = await supabase.auth.signInWithIdToken({
                  provider: 'google',
                  token: response.credential,
                  nonce: rawNonceRef.current,
                })
                if (error) {
                  onErrorRef.current(error.message)
                  setSigningIn(false)
                  useAuthStore.getState().setSigningIn(false)
                  // Re-initialize with a fresh nonce so retrying works without reloading.
                  await initWithFreshNonce()
                }
              } catch (err) {
                onErrorRef.current(
                  err instanceof Error ? err.message : 'Google sign-in failed. Please try again.',
                )
                setSigningIn(false)
                useAuthStore.getState().setSigningIn(false)
                await initWithFreshNonce()
              }
              // On success, the auth state listener in App.tsx keeps the overlay up until
              // profile loading and navigation to /dashboard (or /household) finish.
            },
          })

          const container = buttonContainerRef.current
          if (!container || cancelled) return
          container.innerHTML = ''
          const measuredWidth = Math.round(
            Math.max(220, Math.min(400, container.parentElement?.clientWidth || 356)),
          )
          gis.renderButton(container, {
            type: 'standard',
            theme: 'filled_black',
            size: 'large',
            shape: 'rectangular',
            text: mode === 'signup' ? 'signup_with' : 'continue_with',
            logo_alignment: 'center',
            width: measuredWidth,
          })
          setReady(true)
        }

        await initWithFreshNonce()
      } catch {
        if (!cancelled) setUseFallback(true)
      }
    }

    void setupGisButton()

    return () => {
      cancelled = true
      gisApi?.cancel()
    }
  }, [clientId, mode])

  async function handleFallbackOAuth() {
    setFallbackLoading(true)
    onError(null)
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    })
    if (error) {
      onError(error.message)
      setFallbackLoading(false)
    }
  }

  if (useFallback) {
    return (
      <motion.button
        type="button"
        className="auth-google-btn"
        onClick={handleFallbackOAuth}
        disabled={fallbackLoading}
        whileHover={{ scale: 1.01 }}
        whileTap={{ scale: 0.98 }}
      >
        {fallbackLoading ? <span className="auth-spinner" /> : <GoogleIcon />}
        <span>{mode === 'signup' ? 'Sign up with Google' : 'Continue with Google'}</span>
      </motion.button>
    )
  }

  return (
    <div className="gis-btn-wrap">
      {signingIn && (
        <div className="gis-btn-status" role="status" aria-live="polite">
          <span className="auth-spinner" />
          <span>Signing in with Google…</span>
        </div>
      )}
      {!signingIn && !ready && (
        <div className="gis-btn-status">
          <GoogleIcon />
          <span>{mode === 'signup' ? 'Sign up with Google' : 'Continue with Google'}</span>
        </div>
      )}
      <div
        ref={buttonContainerRef}
        className={`gis-btn-slot${signingIn || !ready ? ' gis-btn-slot-hidden' : ''}`}
      />
    </div>
  )
}
