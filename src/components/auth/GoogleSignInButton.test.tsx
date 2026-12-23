// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { generateGoogleNonce } from '@/lib/googleAuth'

const mockSignInWithOAuth = vi.fn()
const mockSignInWithIdToken = vi.fn()

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithOAuth: (...args: unknown[]) => mockSignInWithOAuth(...args),
      signInWithIdToken: (...args: unknown[]) => mockSignInWithIdToken(...args),
    },
  },
}))

import GoogleSignInButton from './GoogleSignInButton'

describe('GoogleSignInButton', () => {
  beforeEach(() => {
    mockSignInWithOAuth.mockReset().mockResolvedValue({ error: null })
    mockSignInWithIdToken.mockReset().mockResolvedValue({ error: null })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('generates distinct 64-char hex nonces with matching SHA-256 digests', async () => {
    const first = await generateGoogleNonce()
    const second = await generateGoogleNonce()

    expect(first.rawNonce).toMatch(/^[0-9a-f]{64}$/)
    expect(first.hashedNonce).toMatch(/^[0-9a-f]{64}$/)
    expect(first.rawNonce).not.toBe(second.rawNonce)

    const digestBuffer = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(first.rawNonce),
    )
    const expectedHash = Array.from(new Uint8Array(digestBuffer), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('')
    expect(first.hashedNonce).toBe(expectedHash)
  })

  it('falls back to signInWithOAuth when VITE_GOOGLE_CLIENT_ID is unset', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '')
    const user = userEvent.setup()
    const onError = vi.fn()

    render(<GoogleSignInButton mode="signin" onError={onError} />)
    const button = screen.getByRole('button', { name: /Continue with Google/i })
    await user.click(button)

    expect(mockSignInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    })
    expect(onError).toHaveBeenCalledWith(null)
  })
})
