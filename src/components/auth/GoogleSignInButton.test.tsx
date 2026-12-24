// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { generateGoogleNonce, type GoogleIdConfiguration } from '@/lib/googleAuth'
import { useAuthStore } from '@/stores/authStore'

const mockSignInWithOAuth = vi.fn()
const mockSignInWithIdToken = vi.fn()
const mockGisInitialize = vi.fn()
const mockGisRenderButton = vi.fn()
const mockGisCancel = vi.fn()
const mockLoadGoogleIdentityScript = vi.fn()

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithOAuth: (...args: unknown[]) => mockSignInWithOAuth(...args),
      signInWithIdToken: (...args: unknown[]) => mockSignInWithIdToken(...args),
    },
  },
}))

vi.mock('@/lib/googleAuth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/googleAuth')>()
  return {
    ...actual,
    loadGoogleIdentityScript: () => mockLoadGoogleIdentityScript(),
  }
})

import GoogleSignInButton from './GoogleSignInButton'

describe('GoogleSignInButton', () => {
  beforeEach(() => {
    mockSignInWithOAuth.mockReset().mockResolvedValue({ error: null })
    mockSignInWithIdToken.mockReset().mockResolvedValue({ error: null })
    mockGisInitialize.mockReset()
    mockGisRenderButton.mockReset()
    mockGisCancel.mockReset()
    mockLoadGoogleIdentityScript.mockReset().mockResolvedValue({
      initialize: mockGisInitialize,
      renderButton: mockGisRenderButton,
      cancel: mockGisCancel,
    })
    useAuthStore.setState({ signingIn: false })
  })

  afterEach(() => {
    useAuthStore.setState({ signingIn: false })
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

  it('sets global signingIn immediately while signInWithIdToken is pending', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client-id.apps.googleusercontent.com')
    let resolveSignIn: ((v: { error: null }) => void) | null = null
    mockSignInWithIdToken.mockImplementation(
      () => new Promise<{ error: null }>((resolve) => { resolveSignIn = resolve }),
    )
    const onError = vi.fn()

    render(<GoogleSignInButton mode="signin" onError={onError} />)
    await waitFor(() => expect(mockGisInitialize).toHaveBeenCalledTimes(1))

    const config = mockGisInitialize.mock.calls[0][0] as GoogleIdConfiguration
    expect(config.nonce).toMatch(/^[0-9a-f]{64}$/)

    act(() => {
      config.callback({ credential: 'google-id-token' })
    })

    expect(useAuthStore.getState().signingIn).toBe(true)
    expect(onError).toHaveBeenCalledWith(null)
    expect(mockSignInWithIdToken).toHaveBeenCalledTimes(1)
    expect(mockSignInWithIdToken).toHaveBeenCalledWith({
      provider: 'google',
      token: 'google-id-token',
      nonce: expect.stringMatching(/^[0-9a-f]{64}$/),
    })

    const sentRawNonce = (mockSignInWithIdToken.mock.calls[0][0] as { nonce: string }).nonce
    const digestBuffer = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(sentRawNonce),
    )
    const expectedHash = Array.from(new Uint8Array(digestBuffer), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('')
    expect(config.nonce).toBe(expectedHash)

    await act(async () => {
      resolveSignIn?.({ error: null })
    })
    // App.tsx clears signingIn after profile + navigation complete
    expect(useAuthStore.getState().signingIn).toBe(true)
  })

  it('clears signingIn, reports error, and re-initializes with a fresh nonce when signInWithIdToken returns an error', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client-id.apps.googleusercontent.com')
    mockSignInWithIdToken.mockResolvedValueOnce({ error: { message: 'Invalid token' } })
    const onError = vi.fn()

    render(<GoogleSignInButton mode="signin" onError={onError} />)
    await waitFor(() => expect(mockGisInitialize).toHaveBeenCalledTimes(1))

    const firstConfig = mockGisInitialize.mock.calls[0][0] as GoogleIdConfiguration
    await act(async () => {
      await firstConfig.callback({ credential: 'bad-token' })
    })

    await waitFor(() => {
      expect(mockGisInitialize).toHaveBeenCalledTimes(2)
    })
    expect(useAuthStore.getState().signingIn).toBe(false)
    expect(onError).toHaveBeenCalledWith('Invalid token')
    const secondConfig = mockGisInitialize.mock.calls[1][0] as GoogleIdConfiguration
    expect(secondConfig.nonce).not.toBe(firstConfig.nonce)
  })

  it('clears signingIn, reports error, and re-initializes when signInWithIdToken rejects', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client-id.apps.googleusercontent.com')
    mockSignInWithIdToken.mockRejectedValueOnce(new Error('Network down'))
    const onError = vi.fn()

    render(<GoogleSignInButton mode="signin" onError={onError} />)
    await waitFor(() => expect(mockGisInitialize).toHaveBeenCalledTimes(1))

    const firstConfig = mockGisInitialize.mock.calls[0][0] as GoogleIdConfiguration
    await act(async () => {
      await firstConfig.callback({ credential: 'tok' })
    })

    await waitFor(() => {
      expect(mockGisInitialize).toHaveBeenCalledTimes(2)
    })
    expect(useAuthStore.getState().signingIn).toBe(false)
    expect(onError).toHaveBeenCalledWith('Network down')
  })
})
