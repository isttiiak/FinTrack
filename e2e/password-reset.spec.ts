import { test, expect, type Page } from '@playwright/test'

// The real app and Supabase client, with the auth server answered here, so no
// email is sent and no account is touched.
const user = {
  id: '00000000-0000-4000-8000-000000000001',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'reset@example.com',
  app_metadata: { provider: 'email' },
  user_metadata: {},
  created_at: '2026-01-01T00:00:00Z',
}

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

function recoveryHash() {
  const exp = Math.floor(Date.now() / 1000) + 3600
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, role: 'authenticated', exp })}.c2ln`
  return `#access_token=${token}&expires_at=${exp}&expires_in=3600&refresh_token=r1&token_type=bearer&type=recovery`
}

async function mockSupabase(page: Page) {
  const calls: { path: string; method: string; query: URLSearchParams; body: unknown }[] = []
  await page.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    calls.push({ path: url.pathname, method: req.method(), query: url.searchParams, body: req.postDataJSON() })
    if (url.pathname.endsWith('/auth/v1/user')) return route.fulfill({ json: user, headers })
    if (url.pathname.endsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers })
    return route.fulfill({ json: {}, headers })
  })
  return calls
}

test('requesting a reset link sends the user back to /reset-password', async ({ page, baseURL }) => {
  const calls = await mockSupabase(page)
  await page.goto('/login')
  await page.getByRole('link', { name: /forgot/i }).click()
  await expect(page).toHaveURL(/\/forgot-password$/)

  await page.getByPlaceholder('you@example.com').fill(user.email)
  await page.getByRole('button', { name: 'Send reset link' }).click()
  await expect(page.getByRole('heading', { name: 'Reset link sent' })).toBeVisible()

  const recover = calls.find((c) => c.path.endsWith('/auth/v1/recover'))
  expect(recover?.body).toMatchObject({ email: user.email })
  expect(recover?.query.get('redirect_to')).toBe(`${baseURL}/reset-password`)
})

test('the emailed link lets the user set a new password, then signs them out', async ({ page }) => {
  const calls = await mockSupabase(page)
  await page.goto(`/reset-password${recoveryHash()}`)
  await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible()

  const password = page.getByPlaceholder('Create a strong password')
  const confirm = page.getByPlaceholder('Repeat your password')
  const submit = page.getByRole('button', { name: 'Update password' })

  await password.fill('weak')
  await confirm.fill('weak')
  await submit.click()
  await expect(page.getByText('Password must be at least 8 characters')).toBeVisible()

  await password.fill('NewPassw0rd')
  await confirm.fill('NewPassw0rd-typo')
  await submit.click()
  await expect(page.getByText('Passwords do not match')).toBeVisible()
  expect(calls.some((c) => c.method === 'PUT')).toBe(false)

  await confirm.fill('NewPassw0rd')
  await submit.click()
  await expect(page.getByRole('heading', { name: 'Password updated' })).toBeVisible()
  expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ path: '/auth/v1/user', body: { password: 'NewPassw0rd' } })
  await expect.poll(() => calls.some((c) => c.path.endsWith('/auth/v1/logout'))).toBe(true)

  await page.getByRole('button', { name: 'Back to sign in' }).click()
  await expect(page).toHaveURL(/\/login$/)
})

test('an expired link explains itself and offers a new one', async ({ page }) => {
  await mockSupabase(page)
  await page.goto('/reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')
  await expect(page.getByRole('heading', { name: 'Link expired or invalid' })).toBeVisible()
  await page.getByRole('link', { name: 'Request new link' }).click()
  await expect(page).toHaveURL(/\/forgot-password/)
})
