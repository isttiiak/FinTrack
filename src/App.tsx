import { useEffect, useState } from 'react'
import {
  RouterProvider,
  createRouter,
  createRoute,
  createRootRoute,
  lazyRouteComponent,
  Outlet,
  redirect,
} from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { loadAISettings, resetAIKeySync } from '@/lib/aiKeySync'
import { clearLocalUserData, formatDate } from '@/lib/utils'
import DeleteNowPanel from '@/components/auth/DeleteNowPanel'
import { Logo } from '@/components/common/Logo'
import ToastContainer from '@/components/common/ToastContainer'
import type { UserProfile } from '@/types/database.types'

// Pages — code-split per route via lazyRouteComponent (TanStack Router's own
// wrapper around React.lazy/dynamic import; it integrates with the router's
// pending state instead of needing a hand-wrapped <Suspense> per route). See
// TODO.md §4.1 — this + the manualChunks split in vite.config.ts is what
// gets recharts/xlsx and each page's own code out of the initial bundle.
const LoginPage            = lazyRouteComponent(() => import('@/pages/auth/LoginPage'))
const SignupPage           = lazyRouteComponent(() => import('@/pages/auth/SignupPage'))
const ForgotPasswordPage   = lazyRouteComponent(() => import('@/pages/auth/ForgotPasswordPage'))
const ResetPasswordPage    = lazyRouteComponent(() => import('@/pages/auth/ResetPasswordPage'))
const ConfirmEmailPage     = lazyRouteComponent(() => import('@/pages/auth/ConfirmEmailPage'))
const DashboardPage        = lazyRouteComponent(() => import('@/pages/DashboardPage'))
const ExpensesPage         = lazyRouteComponent(() => import('@/pages/ExpensesPage'))
const BalancePage          = lazyRouteComponent(() => import('@/pages/BalancePage'))
const EventsPage           = lazyRouteComponent(() => import('@/pages/EventsPage'))
const EventDetailPage      = lazyRouteComponent(() => import('@/pages/EventDetailPage'))
const LedgerPage           = lazyRouteComponent(() => import('@/pages/LedgerPage'))
const PersonDetailPage     = lazyRouteComponent(() => import('@/pages/PersonDetailPage'))
const PeoplePage           = lazyRouteComponent(() => import('@/pages/PeoplePage'))
const InvestmentsPage      = lazyRouteComponent(() => import('@/pages/InvestmentsPage'))
const InvestmentDetailPage = lazyRouteComponent(() => import('@/pages/InvestmentDetailPage'))
const AnalyticsPage        = lazyRouteComponent(() => import('@/pages/AnalyticsPage'))
const AdvisorPage          = lazyRouteComponent(() => import('@/pages/AdvisorPage'))
const HouseholdPage         = lazyRouteComponent(() => import('@/pages/HouseholdPage'))
const HouseholdDetailPage   = lazyRouteComponent(() => import('@/pages/HouseholdDetailPage'))
const HouseholdSettingsPage = lazyRouteComponent(() => import('@/pages/HouseholdSettingsPage'))
const SettingsPage         = lazyRouteComponent(() => import('@/pages/SettingsPage'))
const DataSettingsPage     = lazyRouteComponent(() => import('@/pages/DataSettingsPage'))
const RecurringPage        = lazyRouteComponent(() => import('@/pages/RecurringPage'))
const ProfilePage          = lazyRouteComponent(() => import('@/pages/ProfilePage'))
const LandingPage          = lazyRouteComponent(() => import('@/pages/LandingPage'))
const PrivacyPage          = lazyRouteComponent(() => import('@/pages/PrivacyPage'))
const TermsPage            = lazyRouteComponent(() => import('@/pages/TermsPage'))

// Layout — not split: AppShell is needed immediately by every protected
// route, so lazy-loading it would only add a waterfall hop with no payoff.
import AppShell from '@/components/layout/AppShell'
import RoutePendingFallback from '@/components/common/RoutePendingFallback'
import { stashPendingInvite, getPendingInvite } from '@/lib/householdInvite'
import { getAuthenticatedRedirectTarget, isProtectedPath } from '@/lib/authRouting'
import { detectSettings } from '@/lib/region'
import './App.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 1000 * 60 * 5, retry: 1 },
  },
})

// ── Root route ────────────────────────────────────
const rootRoute = createRootRoute({
  component: Root,
})

function Root() {
  const { setSession, setLoading, setProfile, setSigningIn, loading, signingIn, session, profile } = useAuthStore()
  const [restoring, setRestoring] = useState(false)
  const [restoreError, setRestoreError] = useState<string | null>(null)

  useEffect(() => {
    if (!signingIn) return
    const target = getPendingInvite() ? '/household' : '/dashboard'
    void router.preloadRoute({ to: target }).catch(() => {})
  }, [signingIn])

  useEffect(() => {
    async function loadProfile(userId: string) {
      void loadAISettings(userId).catch(() => {}) // this device's settings stay as they are
      const { data } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single()
      if (!data) return
      if ((data as UserProfile).onboarded_at === null) {
        // New account's first sign-in: currency, timezone and (outside
        // Bangladesh) a neutral starter category set, from the browser.
        // Strictly null — undefined means migration 016 hasn't run.
        const { currency, timezone, region } = detectSettings()
        const { error } = await supabase.rpc('complete_onboarding', {
          p_currency: currency, p_timezone: timezone, p_region: region,
        })
        if (!error) {
          const { data: fresh } = await supabase.from('profiles').select('*').eq('id', userId).single()
          queryClient.invalidateQueries({ queryKey: ['categories'] })
          if (fresh) { setProfile(fresh as UserProfile); return }
        }
      }
      setProfile(data as UserProfile)
    }

    let cancelled = false
    let initialSessionResolved = false
    let signedInTimer: ReturnType<typeof setTimeout> | null = null

    async function initSession() {
      try {
        const { data: { session: initialSession } } = await supabase.auth.getSession()
        if (cancelled) return

        // Prefer a session already delivered by a concurrent live auth event if getSession returned null.
        const resolvedSession = initialSession ?? useAuthStore.getState().session
        setSession(resolvedSession)
        if (resolvedSession?.user) {
          await loadProfile(resolvedSession.user.id)
        }
        if (cancelled) return

        const { pathname } = router.state.location
        const isDemo = useDemoStore.getState().isDemo
        const authRedirect = getAuthenticatedRedirectTarget({
          pathname,
          hash: window.location.hash,
          hasSession: Boolean(resolvedSession),
          isDemo,
          hasPendingInvite: Boolean(getPendingInvite()),
        })

        if (authRedirect) {
          await router.navigate({ to: authRedirect, replace: true })
        } else if (!resolvedSession && !isDemo && isProtectedPath(pathname)) {
          stashPendingInvite()
          await router.navigate({ to: '/login', replace: true })
        }
      } catch {
        // Always clear the splash screen in finally even if session/profile loading fails.
      } finally {
        if (!cancelled) {
          initialSessionResolved = true
          setLoading(false)
        }
      }
    }
    void initSession()

    // Listen to all auth events and drive navigation from here
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return

      setSession(session)

      if (event === 'PASSWORD_RECOVERY') {
        if (initialSessionResolved) setLoading(false)
        void router.navigate({ to: '/reset-password', replace: true })
        return
      }

      if (event === 'SIGNED_IN') {
        if (!initialSessionResolved) return
        setLoading(false)

        const target = getAuthenticatedRedirectTarget({
          pathname: router.state.location.pathname,
          hash: window.location.hash,
          hasSession: Boolean(session),
          isDemo: useDemoStore.getState().isDemo,
          hasPendingInvite: Boolean(getPendingInvite()),
        })

        if (target) {
          setSigningIn(true)
          if (signedInTimer) clearTimeout(signedInTimer)
          signedInTimer = setTimeout(() => {
            signedInTimer = null
            void (async () => {
              try {
                if (cancelled) return
                await Promise.allSettled([
                  session?.user ? loadProfile(session.user.id) : Promise.resolve(),
                  router.navigate({ to: target, replace: true }),
                ])
              } finally {
                if (!cancelled) setSigningIn(false)
              }
            })()
          }, 0)
        } else {
          if (useAuthStore.getState().signingIn) setSigningIn(false)
          if (session?.user) {
            if (signedInTimer) clearTimeout(signedInTimer)
            signedInTimer = setTimeout(() => {
              signedInTimer = null
              if (!cancelled) void loadProfile(session.user.id)
            }, 0)
          }
        }
      } else if (event === 'SIGNED_OUT') {
        if (signedInTimer) {
          clearTimeout(signedInTimer)
          signedInTimer = null
        }
        useAuthStore.getState().clear()
        queryClient.clear()
        clearLocalUserData()
        resetAIKeySync()
        if (initialSessionResolved) setLoading(false)
        if (router.state.location.pathname !== '/reset-password') {
          void router.navigate({ to: '/login', replace: true })
        }
      }
    })

    return () => {
      cancelled = true
      if (signedInTimer) {
        clearTimeout(signedInTimer)
        signedInTimer = null
      }
      subscription.unsubscribe()
    }
  }, [setSession, setLoading, setProfile, setSigningIn])

  async function handleRestoreAccount() {
    if (!profile) return
    setRestoring(true)
    setRestoreError(null)
    const { data, error } = await supabase
      .from('profiles')
      .update({ deleted_at: null })
      .eq('id', profile.id)
      .select()
      .single()
    setRestoring(false)
    if (error) {
      setRestoreError(error.message)
      return
    }
    if (data) setProfile(data as UserProfile)
    router.navigate({ to: '/dashboard', replace: true })
  }

  // Splash screen while we wait for the initial getSession() call.
  // Prevents flash of wrong page (login vs dashboard) on hard refresh.
  if (loading) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--bg-page)',
      }}>
        <motion.div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 16,
          }}
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.2 }}
        >
          <Logo size={52} />
          <div style={{
            width: 24,
            height: 24,
            border: '2px solid rgba(79, 169, 129,0.3)',
            borderTopColor: '#4FA981',
            borderRadius: '50%',
            animation: 'spin 0.7s linear infinite',
          }} />
        </motion.div>
      </div>
    )
  }

  if (session && profile?.deleted_at) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--bg-page)',
        padding: 20,
      }}>
        <div style={{
          width: '100%',
          maxWidth: 440,
          background: 'var(--bg-card)',
          border: '1px solid rgba(194, 91, 85, 0.35)',
          borderRadius: 20,
          padding: 32,
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 14,
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
        }}>
          <Logo size={42} />
          <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
            Account Scheduled for Deletion
          </h1>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0, lineHeight: 1.6 }}>
            Your account was marked for deletion on <strong style={{ color: 'var(--text-primary)' }}>{formatDate(profile.deleted_at)}</strong>.
            Everything is removed 30 days after that. Restore your account to keep using Pencekeep, or sign out.
          </p>
          {restoreError && (
            <p style={{ fontSize: 12, color: '#FCA5A5', margin: 0 }}>{restoreError}</p>
          )}
          <div style={{ display: 'flex', gap: 10, width: '100%', marginTop: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-primary"
              style={{ flex: 1, minWidth: 160 }}
              onClick={handleRestoreAccount}
              disabled={restoring}
            >
              {restoring ? 'Restoring…' : 'Restore My Account'}
            </button>
            <button
              type="button"
              className="btn-ghost"
              style={{ flex: 1, minWidth: 120 }}
              onClick={() => supabase.auth.signOut()}
              disabled={restoring}
            >
              Sign Out
            </button>
          </div>
          <DeleteNowPanel userId={profile.id} disabled={restoring} />
        </div>
        <ToastContainer />
      </div>
    )
  }

  return (
    <>
      <AnimatePresence mode="wait">
        <Outlet />
      </AnimatePresence>
      {signingIn && (
        <div
          role="status"
          aria-live="polite"
          aria-label="Signing you in"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'var(--bg-page)',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
            <Logo size={52} />
            <div style={{
              width: 24,
              height: 24,
              border: '2px solid rgba(79, 169, 129,0.3)',
              borderTopColor: '#4FA981',
              borderRadius: '50%',
              animation: 'spin 0.7s linear infinite',
            }} />
            <span style={{ fontSize: 14, color: 'var(--text-secondary)', fontWeight: 500 }}>
              Signing you in…
            </span>
          </div>
        </div>
      )}
      <ToastContainer />
    </>
  )
}

// ── Public routes — redirect to /dashboard if already signed in ───
function redirectIfAuthenticated({ location }: { location: { pathname: string; hash: string } }) {
  const { session, loading } = useAuthStore.getState()
  const { isDemo } = useDemoStore.getState()
  if (loading) return // wait for getSession to resolve
  const target = getAuthenticatedRedirectTarget({
    pathname: location.pathname,
    hash: location.hash || window.location.hash,
    hasSession: Boolean(session),
    isDemo,
    hasPendingInvite: Boolean(getPendingInvite()),
  })
  if (target) throw redirect({ to: target, replace: true })
}

const landingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: redirectIfAuthenticated,
  component: LandingPage,
})

const privacyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/privacy',
  component: PrivacyPage,
})

const termsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/terms',
  component: TermsPage,
})

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  beforeLoad: redirectIfAuthenticated,
  component: LoginPage,
})

const signupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/signup',
  beforeLoad: redirectIfAuthenticated,
  component: SignupPage,
})

const forgotPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/forgot-password',
  beforeLoad: redirectIfAuthenticated,
  component: ForgotPasswordPage,
})

const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reset-password',
  component: ResetPasswordPage,
})

const confirmEmailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/confirm',
  component: ConfirmEmailPage,
})

// ── Protected layout route ────────────────────────
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  beforeLoad: () => {
    const { session, loading } = useAuthStore.getState()
    const { isDemo } = useDemoStore.getState()
    if (loading) return  // Root shows splash screen; getSession callback handles redirect
    if (!session && !isDemo) {
      stashPendingInvite()
      throw redirect({ to: '/login', replace: true })
    }
  },
  component: AppShell,
})

const dashboardRoute      = createRoute({ getParentRoute: () => appRoute, path: '/dashboard',         component: DashboardPage })
const expensesRoute       = createRoute({ getParentRoute: () => appRoute, path: '/expenses',          component: ExpensesPage })
const balanceRoute        = createRoute({ getParentRoute: () => appRoute, path: '/balance',           component: BalancePage })
const eventsRoute         = createRoute({ getParentRoute: () => appRoute, path: '/events',            component: EventsPage })
const eventDetailRoute    = createRoute({ getParentRoute: () => appRoute, path: '/events/$eventId',   component: EventDetailPage })
const ledgerRoute         = createRoute({ getParentRoute: () => appRoute, path: '/ledger',            component: LedgerPage })
const peopleRoute         = createRoute({ getParentRoute: () => appRoute, path: '/ledger/people',     component: PeoplePage })
const personDetailRoute   = createRoute({ getParentRoute: () => appRoute, path: '/ledger/$personId',  component: PersonDetailPage })
const investmentsRoute       = createRoute({ getParentRoute: () => appRoute, path: '/investments',                 component: InvestmentsPage })
const investmentDetailRoute  = createRoute({ getParentRoute: () => appRoute, path: '/investments/$investmentId',   component: InvestmentDetailPage })
const analyticsRoute      = createRoute({ getParentRoute: () => appRoute, path: '/analytics',         component: AnalyticsPage })
const advisorRoute        = createRoute({ getParentRoute: () => appRoute, path: '/advisor',           component: AdvisorPage })
const householdRoute         = createRoute({ getParentRoute: () => appRoute, path: '/household',                      component: HouseholdPage })
const householdDetailRoute   = createRoute({ getParentRoute: () => appRoute, path: '/household/$householdId',         component: HouseholdDetailPage })
const householdSettingsRoute = createRoute({ getParentRoute: () => appRoute, path: '/household/$householdId/settings', component: HouseholdSettingsPage })
const settingsRoute       = createRoute({ getParentRoute: () => appRoute, path: '/settings',          component: SettingsPage })
const dataSettingsRoute   = createRoute({ getParentRoute: () => appRoute, path: '/settings/data',     component: DataSettingsPage })
const recurringRoute      = createRoute({ getParentRoute: () => appRoute, path: '/settings/recurring', component: RecurringPage })
const profileRoute        = createRoute({ getParentRoute: () => appRoute, path: '/profile',           component: ProfilePage })

// ── Router ────────────────────────────────────────
const routeTree = rootRoute.addChildren([
  landingRoute,
  privacyRoute,
  termsRoute,
  loginRoute,
  signupRoute,
  forgotPasswordRoute,
  resetPasswordRoute,
  confirmEmailRoute,
  appRoute.addChildren([
    dashboardRoute,
    expensesRoute,
    balanceRoute,
    eventsRoute,
    eventDetailRoute,
    ledgerRoute,
    peopleRoute,
    personDetailRoute,
    investmentsRoute,
    investmentDetailRoute,
    analyticsRoute,
    advisorRoute,
    householdRoute,
    householdDetailRoute,
    householdSettingsRoute,
    settingsRoute,
    dataSettingsRoute,
    recurringRoute,
    profileRoute,
  ]),
])

const router = createRouter({ routeTree, defaultPendingComponent: RoutePendingFallback })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}
