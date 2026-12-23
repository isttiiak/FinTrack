import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AI_CONSENT_AT_KEY,
  AI_CONSENT_KEY,
  getAIConsentDate,
  getMaskContacts,
  grantAIConsent,
  hasAIConsent,
  maskEntityName,
  revokeAIConsent,
  sanitizeTextForAI,
  setMaskContacts,
} from '@/lib/aiPrivacy'

function makeStorageMock(): Storage {
  const store = new Map<string, string>()
  return {
    get length() { return store.size },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => { store.delete(k) },
    setItem: (k: string, v: string) => { store.set(k, String(v)) },
  }
}

describe('aiPrivacy consent lifecycle', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeStorageMock())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('defaults to unconsented and tracks grant, maskContacts, and revoke', () => {
    expect(hasAIConsent()).toBe(false)
    expect(getAIConsentDate()).toBeNull()
    expect(getMaskContacts()).toBe(false)

    grantAIConsent({ maskContacts: true })
    expect(hasAIConsent()).toBe(true)
    expect(localStorage.getItem(AI_CONSENT_KEY)).toBe('true')
    expect(localStorage.getItem(AI_CONSENT_AT_KEY)).toBeTruthy()
    expect(getAIConsentDate()).toBeTruthy()
    expect(getMaskContacts()).toBe(true)

    setMaskContacts(false)
    expect(getMaskContacts()).toBe(false)

    revokeAIConsent()
    expect(hasAIConsent()).toBe(false)
    expect(getAIConsentDate()).toBeNull()
  })
})

describe('sanitizeTextForAI & maskEntityName', () => {
  it('strips profile identifiers, emails, URLs, and phone numbers while keeping dates & currency', () => {
    const raw =
      'Paid Istiak Islam (user-uuid-12345) at istiak@example.com or +880 1712-345678 / 01712345678 https://example.com/receipt.pdf on 2026-12-23 for ৳1,20,000'
    const clean = sanitizeTextForAI(raw, {
      fullName: 'Istiak Islam',
      email: 'istiak@example.com',
      userId: 'user-uuid-12345',
    })

    expect(clean).not.toContain('Istiak Islam')
    expect(clean).not.toContain('user-uuid-12345')
    expect(clean).not.toContain('istiak@example.com')
    expect(clean).not.toContain('01712345678')
    expect(clean).not.toContain('1712-345678')
    expect(clean).not.toContain('https://example.com')

    expect(clean).toContain('[redacted]')
    expect(clean).toContain('[redacted-phone]')
    expect(clean).toContain('[redacted-link]')
    expect(clean).toContain('2026-12-23')
    expect(clean).toContain('৳1,20,000')
  })

  it('masks entity names when mask is true and sanitizes when false', () => {
    expect(maskEntityName('Karim Hossain', 0, 'Person', true)).toBe('Person 1')
    expect(maskEntityName('Flat 4B', 2, 'Household', true)).toBe('Household 3')
    expect(
      maskEntityName('Rahim 01712345678', 0, 'Person', false, { fullName: 'Istiak Islam' }),
    ).toBe('Rahim [redacted-phone]')
  })
})
