import { create } from 'zustand'
import type { Session, User } from '@supabase/supabase-js'
import { setActiveCurrency } from '@/lib/utils'
import type { UserProfile } from '@/types/database.types'

interface AuthState {
  session: Session | null
  user: User | null
  profile: UserProfile | null
  loading: boolean
  signingIn: boolean
  setSession: (session: Session | null) => void
  setProfile: (profile: UserProfile | null) => void
  setLoading: (loading: boolean) => void
  setSigningIn: (signingIn: boolean) => void
  clear: () => void
}

// formatCurrency() reads the active currency from a module variable. Setting it
// before the store updates means every screen that re-renders for the new
// profile already formats with the right currency.
const applyCurrency = (profile: UserProfile | null) => setActiveCurrency(profile?.currency ?? 'BDT')

export const useAuthStore = create<AuthState>((set) => ({
  session: null,
  user: null,
  profile: null,
  loading: true,
  signingIn: false,
  setSession: (session) => set({ session, user: session?.user ?? null }),
  setProfile: (profile) => {
    applyCurrency(profile)
    set({ profile })
  },
  setLoading: (loading) => set({ loading }),
  setSigningIn: (signingIn) => set({ signingIn }),
  clear: () => {
    applyCurrency(null)
    set({ session: null, user: null, profile: null, signingIn: false })
  },
}))
