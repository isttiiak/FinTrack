const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client'

export interface GoogleCredentialResponse {
  credential: string
  select_by?: string
}

export interface GoogleIdConfiguration {
  client_id: string
  nonce?: string
  callback: (response: GoogleCredentialResponse) => void
  ux_mode?: 'popup' | 'redirect'
  context?: 'signin' | 'signup' | 'use'
  auto_select?: boolean
}

export interface GoogleButtonOptions {
  type?: 'standard' | 'icon'
  theme?: 'outline' | 'filled_blue' | 'filled_black'
  size?: 'large' | 'medium' | 'small'
  text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin'
  shape?: 'rectangular' | 'pill' | 'circle' | 'square'
  logo_alignment?: 'left' | 'center'
  width?: number
}

export interface GoogleAccountsId {
  initialize: (config: GoogleIdConfiguration) => void
  renderButton: (parent: HTMLElement, options: GoogleButtonOptions) => void
  cancel: () => void
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId
      }
    }
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Generates a cryptographic nonce pair for Google Identity Services + Supabase
 * `signInWithIdToken`. Google receives the SHA-256 hex digest; Supabase receives
 * the raw nonce and validates its SHA-256 hash matches the ID token claim.
 */
export async function generateGoogleNonce(): Promise<{ rawNonce: string; hashedNonce: string }> {
  const randomBytes = new Uint8Array(32)
  crypto.getRandomValues(randomBytes)
  const rawNonce = bytesToHex(randomBytes)
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawNonce))
  const hashedNonce = bytesToHex(new Uint8Array(digest))
  return { rawNonce, hashedNonce }
}

let gisLoadPromise: Promise<GoogleAccountsId> | null = null

export function loadGoogleIdentityScript(): Promise<GoogleAccountsId> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Identity Services requires a browser environment'))
  }
  const existing = window.google?.accounts?.id
  if (existing) return Promise.resolve(existing)
  if (gisLoadPromise) return gisLoadPromise

  gisLoadPromise = new Promise<GoogleAccountsId>((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_SRC}"]`)
    if (existingScript) {
      existingScript.addEventListener('load', () => {
        const api = window.google?.accounts?.id
        if (api) resolve(api)
        else {
          gisLoadPromise = null
          reject(new Error('Google Identity Services failed to initialize'))
        }
      })
      existingScript.addEventListener('error', () => {
        gisLoadPromise = null
        reject(new Error('Failed to load Google Identity Services script'))
      })
      return
    }

    const script = document.createElement('script')
    script.src = GIS_SCRIPT_SRC
    script.async = true
    script.defer = true
    script.onload = () => {
      const api = window.google?.accounts?.id
      if (api) resolve(api)
      else {
        gisLoadPromise = null
        reject(new Error('Google Identity Services failed to initialize'))
      }
    }
    script.onerror = () => {
      gisLoadPromise = null
      reject(new Error('Failed to load Google Identity Services script'))
    }
    document.head.appendChild(script)
  })

  return gisLoadPromise
}
