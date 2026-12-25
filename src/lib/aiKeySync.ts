import { create } from 'zustand'
import { supabase } from './supabase'
import { AI_CONSENT_AT_KEY, AI_CONSENT_KEY, getAIConsentDate, getMaskContacts, hasAIConsent, setMaskContacts } from './aiPrivacy'
import { clearGroqKey, getGroqKey, getGroqModel, isAIEnabled, setGroqModel } from './groq'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'

// Optional account copy of the AI setup, so a new device doesn't need the key
// again. The key is encrypted in Supabase Vault (031_ai_settings_sync.sql) and
// only its owner's session can read it back. The rest of the app keeps reading
// localStorage; this file copies between the two.
// Consent and name masking travel with the key: a second device must not send
// names the user chose to mask on the first.
const SYNC_FLAG = 'pencekeep_ai_key_synced'

interface RemoteAISettings {
  api_key: string
  model: string | null
  enabled: boolean
  consent_at: string | null
  mask_contacts: boolean
}

// Bumped when settings arrive from the account, so mounted screens re-read them.
const useVersionStore = create<{ version: number }>(() => ({ version: 0 }))
export const useAISettingsVersion = () => useVersionStore((s) => s.version)

export function isAIKeySynced(): boolean {
  return typeof localStorage !== 'undefined' && localStorage.getItem(SYNC_FLAG) === 'true'
}

let loadedFor: string | null = null

export function resetAIKeySync(): void {
  loadedFor = null
}

// Runs once per sign-in or page load. A failure (offline, or a self-hosted
// database without migration 031) leaves this device's settings as they are.
export async function loadAISettings(userId: string): Promise<void> {
  if (useDemoStore.getState().isDemo || loadedFor === userId) return
  // A key saved only on this device, by choice, is never replaced
  if (getGroqKey() && !isAIKeySynced()) return
  loadedFor = userId

  const { data, error } = await supabase.rpc('get_my_ai_settings')
  // The user may have signed out, or in as someone else, while this was loading
  if (useAuthStore.getState().user?.id !== userId) return
  if (error) {
    loadedFor = null
    return
  }
  if (getGroqKey() && !isAIKeySynced()) return

  const remote = data as RemoteAISettings | null
  if (!remote) {
    if (!isAIKeySynced()) return
    // Removed from another device
    clearGroqKey()
    localStorage.removeItem(SYNC_FLAG)
  } else {
    localStorage.setItem('groq_api_key', remote.api_key)
    localStorage.setItem(SYNC_FLAG, 'true')
    if (remote.model) setGroqModel(remote.model)
    localStorage.setItem('pencekeep_ai_enabled', String(remote.enabled))
    setMaskContacts(remote.mask_contacts)
    if (remote.consent_at) {
      localStorage.setItem(AI_CONSENT_KEY, 'true')
      localStorage.setItem(AI_CONSENT_AT_KEY, remote.consent_at)
    } else {
      localStorage.removeItem(AI_CONSENT_KEY)
      localStorage.removeItem(AI_CONSENT_AT_KEY)
    }
  }
  useVersionStore.setState((s) => ({ version: s.version + 1 }))
}

async function save(apiKey: string | null): Promise<void> {
  const { error } = await supabase.rpc('save_my_ai_settings', {
    p_api_key: apiKey,
    p_model: getGroqModel(),
    p_enabled: isAIEnabled(),
    p_consent_at: hasAIConsent() ? (getAIConsentDate() ?? new Date().toISOString()) : null,
    p_mask_contacts: getMaskContacts(),
  })
  if (error) throw error
}

export async function saveKeyToAccount(apiKey: string): Promise<void> {
  await save(apiKey)
  localStorage.setItem(SYNC_FLAG, 'true')
}

// After a change to the model, on/off switch, consent or masking. Does nothing
// when the key is kept on this device only. Never throws: the change already
// applies here, so a failure is only worth a message.
export async function pushAIPreferences(): Promise<void> {
  if (useDemoStore.getState().isDemo || !isAIKeySynced()) return
  try {
    await save(null)
  } catch {
    useUIStore.getState().addToast({
      type: 'error',
      message: 'AI settings changed on this device only. Your account could not be reached.',
    })
  }
}

export async function removeKeyFromAccount(): Promise<void> {
  const { error } = await supabase.rpc('delete_my_ai_settings')
  if (error) throw error
  localStorage.removeItem(SYNC_FLAG)
}
