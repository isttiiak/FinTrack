// Household invite links: /household?join=<code>. A signed-out visitor is
// sent to /login first, so the code is stashed in localStorage (not
// sessionStorage — email-confirmation signups come back in a new tab) and
// picked up again once they land on the Household page.

const LS_PENDING = 'pencekeep_pending_invite'

// For codes being chosen now. Older 6 and 7 character codes still work for
// joining, so never validate a code someone was given with this.
export const INVITE_CODE_REGEX = /^[a-z0-9][a-z0-9-]{6,22}[a-z0-9]$/

// Invite codes are lowercase alphanumeric (plus hyphens for custom codes).
// Accepts a pasted invite link too, and forgives the capital first letter
// phone keyboards add.
export function normalizeInviteCode(input: string): string {
  const trimmed = input.trim()
  const fromLink = /[?&]join=([^&#\s]+)/.exec(trimmed)?.[1]
  let raw = fromLink ?? trimmed
  try {
    raw = decodeURIComponent(raw)
  } catch {
    // Keep raw string if malformed URI sequence
  }
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
}

export function isValidInviteCode(code: string): boolean {
  return INVITE_CODE_REGEX.test(code)
}

export function generateRandomInviteCode(): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 10)
}

export function inviteLink(code: string): string {
  return `${window.location.origin}/household?join=${encodeURIComponent(code)}`
}

export function inviteCodeFromUrl(): string | null {
  if (window.location.pathname !== '/household') return null
  const code = new URLSearchParams(window.location.search).get('join')
  return code ? normalizeInviteCode(code) : null
}

// Call before redirecting a signed-out visitor to /login.
export function stashPendingInvite(): void {
  const code = inviteCodeFromUrl()
  if (code) {
    try { localStorage.setItem(LS_PENDING, code) } catch { /* private mode — link just won't survive login */ }
  }
}

export function getPendingInvite(): string | null {
  try { return localStorage.getItem(LS_PENDING) } catch { return null }
}

export function clearPendingInvite(): void {
  try { localStorage.removeItem(LS_PENDING) } catch { /* nothing stored */ }
}
