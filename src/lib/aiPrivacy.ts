export const AI_CONSENT_KEY = 'pencekeep_ai_consent_v1'
export const AI_CONSENT_AT_KEY = 'pencekeep_ai_consent_at'
export const AI_MASK_CONTACTS_KEY = 'pencekeep_ai_mask_contacts'
export const AI_PHOTO_CONSENT_KEY = 'pencekeep_ai_photo_consent'

export interface ProfileRedactionTokens {
  fullName?: string | null
  email?: string | null
  userId?: string | null
}

function getStorage(): Storage | null {
  return typeof localStorage === 'undefined' ? null : localStorage
}

export function hasAIConsent(): boolean {
  const storage = getStorage()
  if (!storage) return false
  return storage.getItem(AI_CONSENT_KEY) === 'true'
}

export function getAIConsentDate(): string | null {
  const storage = getStorage()
  if (!storage) return null
  return storage.getItem(AI_CONSENT_AT_KEY)
}

export function getMaskContacts(): boolean {
  const storage = getStorage()
  if (!storage) return false
  return storage.getItem(AI_MASK_CONTACTS_KEY) === 'true'
}

export function setMaskContacts(mask: boolean): void {
  const storage = getStorage()
  if (!storage) return
  storage.setItem(AI_MASK_CONTACTS_KEY, String(mask))
}

export function grantAIConsent(opts?: { maskContacts?: boolean }): void {
  const storage = getStorage()
  if (!storage) return
  storage.setItem(AI_CONSENT_KEY, 'true')
  storage.setItem(AI_CONSENT_AT_KEY, new Date().toISOString())
  if (typeof opts?.maskContacts === 'boolean') {
    storage.setItem(AI_MASK_CONTACTS_KEY, String(opts.maskContacts))
  }
}

// Asked for separately: names and numbers in a photo can't be hidden first.
export function hasPhotoConsent(): boolean {
  return getStorage()?.getItem(AI_PHOTO_CONSENT_KEY) === 'true'
}

export function grantPhotoConsent(): void {
  getStorage()?.setItem(AI_PHOTO_CONSENT_KEY, 'true')
}

export function revokeAIConsent(): void {
  const storage = getStorage()
  if (!storage) return
  storage.removeItem(AI_CONSENT_KEY)
  storage.removeItem(AI_CONSENT_AT_KEY)
  storage.removeItem(AI_PHOTO_CONSENT_KEY)
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi
const URL_RE = /\bhttps?:\/\/\S+/gi
// Matches international (+...), Bangladesh 11-digit mobile (01...), and standard 10-digit
// hyphen/dot/space phone patterns — while preserving ISO dates (YYYY-MM-DD) and currency.
const PHONE_RE = /(?:\+\d[\d\s()-]{7,15}\d|\b01\d{9}\b|\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b)/g

export function sanitizeTextForAI(text: string, redact?: ProfileRedactionTokens): string {
  if (!text) return ''
  let out = text

  // Redact explicit user profile identifiers first (case-insensitive)
  const literals = [redact?.email, redact?.userId, redact?.fullName]
    .map((v) => v?.trim() ?? '')
    .filter((v) => v.length >= 3)
    .sort((a, b) => b.length - a.length)

  for (const literal of literals) {
    out = out.replace(new RegExp(escapeRegExp(literal), 'gi'), '[redacted]')
  }

  out = out.replace(EMAIL_RE, '[redacted-email]')
  out = out.replace(URL_RE, '[redacted-link]')
  out = out.replace(PHONE_RE, '[redacted-phone]')

  return out.replace(/\s+/g, ' ').trim()
}

// Same, line by line, so indentation and line breaks survive.
export function sanitizeBlockForAI(text: string, redact?: ProfileRedactionTokens): string {
  return text
    .split('\n')
    .map((line) => {
      const leading = line.match(/^\s*/)?.[0] ?? ''
      return `${leading}${sanitizeTextForAI(line.trim(), redact)}`
    })
    .join('\n')
}

export function maskEntityName(
  name: string,
  index: number,
  prefix: string,
  mask: boolean,
  redact?: ProfileRedactionTokens,
): string {
  if (mask) return `${prefix} ${index + 1}`
  const cleaned = sanitizeTextForAI(name, redact)
  return cleaned || `${prefix} ${index + 1}`
}
