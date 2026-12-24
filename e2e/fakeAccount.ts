import type { Page } from '@playwright/test'

// The real app against a pretend server: nothing here reaches Supabase.
export const EMAIL = 'account@example.com'
export const user = {
  id: '00000000-0000-4000-8000-000000000002',
  aud: 'authenticated',
  role: 'authenticated',
  email: EMAIL,
  app_metadata: { provider: 'email' },
  user_metadata: {},
  created_at: '2026-01-01T00:00:00Z',
}
export const profile = {
  id: user.id, email: EMAIL, full_name: 'Test User', avatar_url: null, currency: 'BDT', timezone: 'Asia/Dhaka',
  created_at: user.created_at, onboarded_at: user.created_at, transaction_mode: 'both',
  notify_budget_alerts: true, notify_weekly_digest: true, notify_monthly_digest: true,
}

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

export function session() {
  const exp = Math.floor(Date.now() / 1000) + 3600
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, role: 'authenticated', exp })}.c2ln`
  return { access_token: token, expires_at: exp, expires_in: 3600, refresh_token: 'r1', token_type: 'bearer', user }
}

export async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByPlaceholder('you@example.com').fill(EMAIL)
  await page.locator('input[type=password]').fill('Passw0rdd')
  await page.locator('form button[type=submit]').click()
}
