import { describe, expect, it } from 'vitest'
import {
  getAuthenticatedRedirectTarget,
  isAuthOrLandingPath,
  isProtectedPath,
  isRecoveryHash,
  normalizePathname,
} from './authRouting'

describe('authRouting', () => {
  describe('normalizePathname', () => {
    it('keeps root slash as-is', () => {
      expect(normalizePathname('/')).toBe('/')
    })

    it('strips trailing slash on non-root paths', () => {
      expect(normalizePathname('/login/')).toBe('/login')
      expect(normalizePathname('/dashboard/')).toBe('/dashboard')
    })

    it('leaves paths without trailing slash unchanged', () => {
      expect(normalizePathname('/expenses/new')).toBe('/expenses/new')
    })
  })

  describe('isProtectedPath', () => {
    it('matches exact and nested protected prefixes', () => {
      expect(isProtectedPath('/dashboard')).toBe(true)
      expect(isProtectedPath('/dashboard/')).toBe(true)
      expect(isProtectedPath('/expenses')).toBe(true)
      expect(isProtectedPath('/household/abc-123/settings')).toBe(true)
      expect(isProtectedPath('/settings/recurring')).toBe(true)
    })

    it('returns false for public and auth routes', () => {
      expect(isProtectedPath('/')).toBe(false)
      expect(isProtectedPath('/login')).toBe(false)
      expect(isProtectedPath('/signup')).toBe(false)
      expect(isProtectedPath('/privacy')).toBe(false)
      expect(isProtectedPath('/terms')).toBe(false)
      expect(isProtectedPath('/reset-password')).toBe(false)
    })
  })

  describe('isAuthOrLandingPath', () => {
    it('matches landing and auth paths including trailing slashes', () => {
      expect(isAuthOrLandingPath('/')).toBe(true)
      expect(isAuthOrLandingPath('/login')).toBe(true)
      expect(isAuthOrLandingPath('/login/')).toBe(true)
      expect(isAuthOrLandingPath('/signup')).toBe(true)
      expect(isAuthOrLandingPath('/forgot-password')).toBe(true)
    })

    it('returns false for app, legal, and reset-password paths', () => {
      expect(isAuthOrLandingPath('/dashboard')).toBe(false)
      expect(isAuthOrLandingPath('/privacy')).toBe(false)
      expect(isAuthOrLandingPath('/terms')).toBe(false)
      expect(isAuthOrLandingPath('/reset-password')).toBe(false)
    })
  })

  describe('isRecoveryHash', () => {
    it('detects recovery type in hash with or without leading #', () => {
      expect(isRecoveryHash('#access_token=abc&type=recovery')).toBe(true)
      expect(isRecoveryHash('access_token=abc&type=recovery')).toBe(true)
      expect(isRecoveryHash('#access_token=abc&type=signup')).toBe(false)
      expect(isRecoveryHash('')).toBe(false)
    })
  })

  describe('getAuthenticatedRedirectTarget', () => {
    it('redirects signed-in users from landing and auth pages to /dashboard', () => {
      for (const pathname of ['/', '/login', '/signup', '/forgot-password', '/login/']) {
        expect(
          getAuthenticatedRedirectTarget({
            pathname,
            hash: '',
            hasSession: true,
            isDemo: false,
            hasPendingInvite: false,
          }),
        ).toBe('/dashboard')
      }
    })

    it('does not redirect signed-in users from app, legal, or reset-password pages', () => {
      for (const pathname of ['/dashboard', '/expenses', '/privacy', '/terms', '/reset-password']) {
        expect(
          getAuthenticatedRedirectTarget({
            pathname,
            hash: '',
            hasSession: true,
            isDemo: false,
            hasPendingInvite: false,
          }),
        ).toBeNull()
      }
    })

    it('redirects signed-in users with a pending invite from auth/landing or /dashboard to /household', () => {
      for (const pathname of ['/', '/login', '/signup', '/forgot-password', '/dashboard']) {
        expect(
          getAuthenticatedRedirectTarget({
            pathname,
            hash: '',
            hasSession: true,
            isDemo: false,
            hasPendingInvite: true,
          }),
        ).toBe('/household')
      }

      expect(
        getAuthenticatedRedirectTarget({
          pathname: '/household',
          hash: '',
          hasSession: true,
          isDemo: false,
          hasPendingInvite: true,
        }),
      ).toBeNull()

      expect(
        getAuthenticatedRedirectTarget({
          pathname: '/privacy',
          hash: '',
          hasSession: true,
          isDemo: false,
          hasPendingInvite: true,
        }),
      ).toBeNull()
    })

    it('redirects demo users from landing/auth pages to /dashboard even when a pending invite exists', () => {
      expect(
        getAuthenticatedRedirectTarget({
          pathname: '/',
          hash: '',
          hasSession: false,
          isDemo: true,
          hasPendingInvite: false,
        }),
      ).toBe('/dashboard')

      expect(
        getAuthenticatedRedirectTarget({
          pathname: '/login',
          hash: '',
          hasSession: false,
          isDemo: true,
          hasPendingInvite: false,
        }),
      ).toBe('/dashboard')

      expect(
        getAuthenticatedRedirectTarget({
          pathname: '/',
          hash: '',
          hasSession: false,
          isDemo: true,
          hasPendingInvite: true,
        }),
      ).toBe('/dashboard')
    })

    it('never redirects when handling a password recovery hash', () => {
      expect(
        getAuthenticatedRedirectTarget({
          pathname: '/',
          hash: '#access_token=abc&type=recovery',
          hasSession: true,
          isDemo: false,
          hasPendingInvite: false,
        }),
      ).toBeNull()
    })

    it('returns null for signed-out non-demo users on any path', () => {
      for (const pathname of ['/', '/login', '/signup', '/forgot-password', '/dashboard', '/privacy']) {
        expect(
          getAuthenticatedRedirectTarget({
            pathname,
            hash: '',
            hasSession: false,
            isDemo: false,
            hasPendingInvite: true,
          }),
        ).toBeNull()
      }
    })
  })
})
