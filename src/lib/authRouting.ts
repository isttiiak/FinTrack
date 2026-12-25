export const PROTECTED_PREFIXES = [
  '/dashboard',
  '/expenses',
  '/balance',
  '/events',
  '/ledger',
  '/analytics',
  '/advisor',
  '/settings',
  '/profile',
  '/investments',
  '/investment',
  '/household',
] as const

export const AUTH_PATHS = ['/', '/login', '/signup', '/forgot-password'] as const

export function normalizePathname(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) {
    return pathname.slice(0, -1)
  }
  return pathname
}

export function isProtectedPath(pathname: string): boolean {
  const normalized = normalizePathname(pathname)
  return PROTECTED_PREFIXES.some((p) => normalized === p || normalized.startsWith(p + '/'))
}

export function isAuthOrLandingPath(pathname: string): boolean {
  const normalized = normalizePathname(pathname)
  return (AUTH_PATHS as readonly string[]).includes(normalized)
}

export function isRecoveryHash(hash: string): boolean {
  return hash.includes('type=recovery')
}

// Our auth emails link to this app with ?token_hash=…, so the link is on the
// app's own domain, and the page exchanges it for a session.
export function getEmailLinkToken(search: string): string | null {
  return new URLSearchParams(search).get('token_hash') || null
}

export function getAuthenticatedRedirectTarget(options: {
  pathname: string
  hash: string
  hasSession: boolean
  isDemo: boolean
  hasPendingInvite: boolean
}): '/dashboard' | '/household' | null {
  const { pathname, hash, hasSession, isDemo, hasPendingInvite } = options
  if (!hasSession && !isDemo) return null

  const normalized = normalizePathname(pathname)
  if (isRecoveryHash(hash) || normalized === '/reset-password') return null

  if (
    hasSession &&
    hasPendingInvite &&
    normalized !== '/household' &&
    (isAuthOrLandingPath(normalized) || normalized === '/dashboard')
  ) {
    return '/household'
  }

  if (isAuthOrLandingPath(normalized)) {
    return '/dashboard'
  }

  return null
}
