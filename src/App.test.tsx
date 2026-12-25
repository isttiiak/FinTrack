// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Session } from '@supabase/supabase-js'
import type { UserProfile } from '@/types/database.types'

type AuthCallback = (event: string, session: Session | null) => void

const mockSession: Session = {
  access_token: 'tok-123',
  refresh_token: 'ref-123',
  expires_in: 3600,
  token_type: 'bearer',
  user: {
    id: 'user-1',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'test@example.com',
    app_metadata: {},
    user_metadata: {},
    created_at: '2026-01-01T00:00:00Z',
  },
}

const mockProfile: UserProfile = {
  id: 'user-1',
  email: 'test@example.com',
  full_name: 'Test User',
  avatar_url: null,
  currency: 'USD',
  timezone: 'UTC',
  created_at: '2026-01-01T00:00:00Z',
  deleted_at: null,
  notify_budget_alerts: false,
  notify_weekly_digest: false,
  notify_monthly_digest: false,
  transaction_mode: 'both',
  onboarded_at: '2026-01-01T00:00:00Z',
}

let landingRendered = false
let loginRendered = false
let appShellRendered = false
let currentSessionResult: Session | null = null
let authCallback: AuthCallback | null = null
let pendingProfileResolver: ((value: { data: UserProfile | null }) => void) | null = null
let deferProfile = false

const mockGetSession = vi.fn(async () => ({ data: { session: currentSessionResult } }))
const mockOnAuthStateChange = vi.fn((cb: AuthCallback) => {
  authCallback = cb
  return { data: { subscription: { unsubscribe: vi.fn() } } }
})
const mockProfileSingle = vi.fn(async () => {
  if (deferProfile) {
    return new Promise<{ data: UserProfile | null }>((resolve) => {
      pendingProfileResolver = resolve
    })
  }
  return { data: mockProfile }
})

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: mockGetSession,
      onAuthStateChange: mockOnAuthStateChange,
      signOut: vi.fn(async () => ({ error: null })),
    },
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: mockProfileSingle,
        })),
      })),
    })),
    rpc: vi.fn(async () => ({ error: null })),
  },
}))

vi.mock('@/components/layout/AppShell', async () => {
  const { Outlet } = await import('@tanstack/react-router')
  return {
    default: () => {
      appShellRendered = true
      return (
        <div data-testid="app-shell">
          <Outlet />
        </div>
      )
    },
  }
})

vi.mock('@/components/common/ToastContainer', () => ({
  default: () => null,
}))

vi.mock('@/pages/LandingPage', () => ({
  default: () => {
    landingRendered = true
    return <div data-testid="landing-page">Landing</div>
  },
}))

vi.mock('@/pages/DashboardPage', () => ({
  default: () => <div data-testid="dashboard-page">Dashboard</div>,
}))

vi.mock('@/pages/auth/LoginPage', () => ({
  default: () => {
    loginRendered = true
    return <div data-testid="login-page">Login</div>
  },
}))

vi.mock('@/pages/HouseholdPage', () => ({
  default: () => <div data-testid="household-page">Household</div>,
}))

vi.mock('@/pages/PrivacyPage', async () => {
  const { Link } = await import('@tanstack/react-router')
  return {
    default: () => (
      <div data-testid="privacy-page">
        <Link to="/">Go Home</Link>
      </div>
    ),
  }
})

vi.mock('@/pages/auth/ResetPasswordPage', () => ({
  default: () => <div data-testid="reset-password-page">Reset Password</div>,
}))

async function renderAppAt(path: string) {
  window.history.replaceState({}, '', path)
  const { default: App } = await import('./App')
  return render(<App />)
}

describe('App auth routing', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    localStorage.clear()
    landingRendered = false
    loginRendered = false
    appShellRendered = false
    currentSessionResult = null
    authCallback = null
    pendingProfileResolver = null
    deferProfile = false
    window.history.replaceState({}, '', '/')
  })

  it('redirects signed-in user opening / to /dashboard without flashing LandingPage even when INITIAL_SESSION fires before profile resolves', async () => {
    currentSessionResult = mockSession
    deferProfile = true

    await renderAppAt('/')

    await waitFor(() => {
      expect(authCallback).not.toBeNull()
      expect(mockProfileSingle).toHaveBeenCalled()
    })

    // Simulate Supabase v2 emitting INITIAL_SESSION while profile fetch is still pending
    act(() => {
      authCallback?.('INITIAL_SESSION', mockSession)
    })

    // Splash must stay up; neither landing nor dashboard should be visible yet
    expect(landingRendered).toBe(false)
    expect(screen.queryByTestId('landing-page')).not.toBeInTheDocument()
    expect(screen.queryByTestId('dashboard-page')).not.toBeInTheDocument()

    // Now finish loading profile
    await act(async () => {
      pendingProfileResolver?.({ data: mockProfile })
    })

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-page')).toBeInTheDocument()
    })
    expect(window.location.pathname).toBe('/dashboard')
    expect(landingRendered).toBe(false)
  })

  it('redirects signed-in user opening /login directly to /dashboard without rendering LoginPage', async () => {
    currentSessionResult = mockSession

    await renderAppAt('/login')

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-page')).toBeInTheDocument()
    })
    expect(window.location.pathname).toBe('/dashboard')
    expect(loginRendered).toBe(false)
  })

  it('renders LandingPage at / for signed-out users', async () => {
    currentSessionResult = null

    await renderAppAt('/')

    await waitFor(() => {
      expect(screen.getByTestId('landing-page')).toBeInTheDocument()
    })
    expect(window.location.pathname).toBe('/')
  })

  it('redirects signed-in user opening / with pending household invite to /household', async () => {
    currentSessionResult = mockSession
    localStorage.setItem('pencekeep_pending_invite', 'roommates-123')

    await renderAppAt('/')

    await waitFor(() => {
      expect(screen.getByTestId('household-page')).toBeInTheDocument()
    })
    expect(window.location.pathname).toBe('/household')
    expect(landingRendered).toBe(false)
  })

  it('redirects signed-in user navigating from /privacy to / straight to /dashboard without rendering LandingPage', async () => {
    currentSessionResult = mockSession
    const user = userEvent.setup()

    await renderAppAt('/privacy')

    await waitFor(() => {
      expect(screen.getByTestId('privacy-page')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('link', { name: 'Go Home' }))

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-page')).toBeInTheDocument()
    })
    expect(window.location.pathname).toBe('/dashboard')
    expect(landingRendered).toBe(false)
  })

  it('does not redirect recovery hash to /dashboard and handles PASSWORD_RECOVERY event', async () => {
    currentSessionResult = mockSession

    await renderAppAt('/#access_token=tok&type=recovery')

    await waitFor(() => {
      expect(screen.getByTestId('landing-page')).toBeInTheDocument()
    })
    expect(window.location.pathname).toBe('/')

    act(() => {
      authCallback?.('PASSWORD_RECOVERY', mockSession)
    })

    await waitFor(() => {
      expect(screen.getByTestId('reset-password-page')).toBeInTheDocument()
    })
    expect(window.location.pathname).toBe('/reset-password')
  })

  it('redirects signed-out user opening /dashboard directly to /login without rendering AppShell or DashboardPage', async () => {
    currentSessionResult = null

    await renderAppAt('/dashboard')

    await waitFor(() => {
      expect(screen.getByTestId('login-page')).toBeInTheDocument()
    })
    expect(window.location.pathname).toBe('/login')
    expect(appShellRendered).toBe(false)
  })

  it('keeps full-screen Signing you in overlay visible from Google callback until profile load and navigation to /dashboard complete', async () => {
    currentSessionResult = null

    await renderAppAt('/login')

    await waitFor(() => {
      expect(screen.getByTestId('login-page')).toBeInTheDocument()
    })

    const { useAuthStore } = await import('@/stores/authStore')
    act(() => {
      useAuthStore.getState().setSigningIn(true)
    })

    expect(screen.getByRole('status', { name: 'Signing you in' })).toBeInTheDocument()

    deferProfile = true
    act(() => {
      authCallback?.('SIGNED_IN', mockSession)
    })

    await waitFor(() => {
      expect(mockProfileSingle).toHaveBeenCalled()
    })
    expect(screen.getByRole('status', { name: 'Signing you in' })).toBeInTheDocument()

    await act(async () => {
      pendingProfileResolver?.({ data: mockProfile })
    })

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-page')).toBeInTheDocument()
      expect(screen.queryByRole('status', { name: 'Signing you in' })).not.toBeInTheDocument()
    })
    expect(window.location.pathname).toBe('/dashboard')
  })

  it('does not show Signing you in overlay on mid-session SIGNED_IN token refresh while on /dashboard', async () => {
    currentSessionResult = mockSession

    await renderAppAt('/dashboard')

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-page')).toBeInTheDocument()
    })

    act(() => {
      authCallback?.('SIGNED_IN', mockSession)
    })

    expect(screen.queryByRole('status', { name: 'Signing you in' })).not.toBeInTheDocument()
    expect(window.location.pathname).toBe('/dashboard')
    expect(screen.getByTestId('dashboard-page')).toBeInTheDocument()
  })
})
