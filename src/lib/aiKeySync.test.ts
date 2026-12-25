// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isAIKeySynced, loadAISettings, pushAIPreferences, removeKeyFromAccount, resetAIKeySync, saveKeyToAccount } from './aiKeySync'
import { getMaskContacts, grantAIConsent, hasAIConsent } from './aiPrivacy'
import { getGroqKey, isAIEnabled } from './groq'
import { supabase } from './supabase'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'

vi.mock('./supabase', () => ({ supabase: { rpc: vi.fn() }, fetchAllRows: vi.fn() }))

const rpc = vi.mocked(supabase.rpc)
const reply = (data: unknown, error: unknown = null) => rpc.mockResolvedValue({ data, error } as never)
const remote = { api_key: 'gsk_account', model: 'openai/gpt-oss-120b', enabled: true, consent_at: '2026-12-01T00:00:00Z', mask_contacts: true }

describe('AI key sync', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    resetAIKeySync()
    useDemoStore.setState({ isDemo: false })
    useAuthStore.setState({ user: { id: 'u1' } as never })
  })

  it('brings the key, consent and masking to a new device', async () => {
    reply(remote)
    await loadAISettings('u1')
    expect([getGroqKey(), isAIKeySynced(), hasAIConsent(), getMaskContacts(), isAIEnabled()])
      .toEqual(['gsk_account', true, true, true, true])
  })

  it('never replaces or uploads a key kept on this device only', async () => {
    localStorage.setItem('groq_api_key', 'gsk_local')
    await loadAISettings('u1')
    await pushAIPreferences()
    expect(rpc).not.toHaveBeenCalled()
    expect(getGroqKey()).toBe('gsk_local')
  })

  it('removes the local copy after the key was removed on another device', async () => {
    reply(null)
    await saveKeyToAccount('gsk_account')
    localStorage.setItem('groq_api_key', 'gsk_account')
    await loadAISettings('u1')
    expect([getGroqKey(), isAIKeySynced()]).toEqual([null, false])
  })

  it('keeps the local key when the account cannot be reached', async () => {
    localStorage.setItem('groq_api_key', 'gsk_account')
    localStorage.setItem('pencekeep_ai_key_synced', 'true')
    reply(null, { message: 'offline' })
    await loadAISettings('u1')
    expect(getGroqKey()).toBe('gsk_account')
    await expect(removeKeyFromAccount()).rejects.toBeTruthy()
    expect(isAIKeySynced()).toBe(true)
  })

  it('drops a reply that arrives after the user signed out, and skips demo mode', async () => {
    rpc.mockImplementation((() => {
      useAuthStore.setState({ user: null })
      return Promise.resolve({ data: remote, error: null })
    }) as never)
    await loadAISettings('u1')
    expect(getGroqKey()).toBeNull()

    vi.clearAllMocks()
    useDemoStore.setState({ isDemo: true })
    await loadAISettings('u1')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('sends consent and masking changes without resending the key', async () => {
    localStorage.setItem('pencekeep_ai_key_synced', 'true')
    grantAIConsent({ maskContacts: true })
    reply(null)
    await pushAIPreferences()
    expect(rpc).toHaveBeenCalledWith('save_my_ai_settings', expect.objectContaining({ p_api_key: null, p_mask_contacts: true }))
    expect(rpc.mock.calls[0][1]).toHaveProperty('p_consent_at', expect.any(String))
  })
})
