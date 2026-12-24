import { test, expect, type Page } from '@playwright/test'

// The real app against a pretend server: nothing here reaches Supabase.
const EMAIL = 'account@example.com'
const user = {
  id: '00000000-0000-4000-8000-000000000002',
  aud: 'authenticated',
  role: 'authenticated',
  email: EMAIL,
  app_metadata: { provider: 'email' },
  user_metadata: {},
  created_at: '2026-01-01T00:00:00Z',
}
const profile = {
  id: user.id, email: EMAIL, full_name: 'Test User', avatar_url: null, currency: 'BDT', timezone: 'Asia/Dhaka',
  created_at: user.created_at, onboarded_at: user.created_at, transaction_mode: 'both',
  notify_budget_alerts: true, notify_weekly_digest: true, notify_monthly_digest: true,
}

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

function session() {
  const exp = Math.floor(Date.now() / 1000) + 3600
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, role: 'authenticated', exp })}.c2ln`
  return { access_token: token, expires_at: exp, expires_in: 3600, refresh_token: 'r1', token_type: 'bearer', user }
}

async function mockServer(page: Page, options: { deletedAt?: string; signup?: object } = {}) {
  let deletedAt = options.deletedAt ?? null
  let receipts = ['bill.jpg']
  const steps: string[] = []
  await page.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    const reply = (json: unknown) => route.fulfill({ json, headers })
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (path.endsWith('/auth/v1/signup')) return reply(options.signup ?? {})
    if (path.endsWith('/auth/v1/token')) return reply(session())
    if (path.endsWith('/auth/v1/user')) return reply(user)
    if (path.endsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers })
    if (path.endsWith('/rest/v1/profiles')) {
      if (req.method() === 'PATCH') deletedAt = req.postDataJSON().deleted_at
      return reply({ ...profile, deleted_at: deletedAt })
    }
    if (path.includes('/storage/v1/object/list/')) {
      const { prefix } = req.postDataJSON()
      return reply(prefix.endsWith('/transactions') ? receipts.map((name) => ({ name })) : [])
    }
    if (path.endsWith('/storage/v1/object/receipts') && req.method() === 'DELETE') {
      steps.push(...req.postDataJSON().prefixes)
      receipts = []
      return reply([{ name: 'bill.jpg' }])
    }
    if (path.endsWith('/rpc/delete_my_account_now')) {
      steps.push('account deleted')
      return route.fulfill({ status: 204, headers })
    }
    return reply([])
  })
  return steps
}

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByPlaceholder('you@example.com').fill(EMAIL)
  await page.locator('input[type=password]').fill('Passw0rdd')
  await page.locator('form button[type=submit]').click()
}

async function signUp(page: Page) {
  await page.goto('/signup')
  await page.locator('input[autocomplete=name]').fill('Test User')
  await page.locator('input[type=email]').fill(EMAIL)
  await page.locator('input[type=password]').nth(0).fill('Passw0rdd')
  await page.locator('input[type=password]').nth(1).fill('Passw0rdd')
  await page.locator('form button[type=submit]').click()
}

test('a new sign-up is asked to check their inbox', async ({ page }) => {
  await mockServer(page, { signup: { ...user, identities: [{ id: '1', provider: 'email' }] } })
  await signUp(page)
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible()
})

test('signing up with a registered email says so', async ({ page }) => {
  await mockServer(page, { signup: { ...user, identities: [] } })
  await signUp(page)
  await expect(page.getByText('This email already has an account')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeHidden()
})

test('deleting an account from Settings schedules it and explains what happens', async ({ page }) => {
  await mockServer(page)
  await signIn(page)
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Locked' }).click()
  await page.getByRole('button', { name: 'Delete my account' }).click()
  await page.getByRole('button', { name: 'Continue to delete' }).click()
  await page.getByPlaceholder('Type DELETE').fill('DELETE')
  await page.getByRole('button', { name: 'Delete account', exact: true }).click()
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByText('Account scheduled for deletion.')).toBeVisible()
})

test('a scheduled account can be deleted right away, receipts first', async ({ page }) => {
  const steps = await mockServer(page, { deletedAt: '2026-12-20T00:00:00Z' })
  await signIn(page)
  await expect(page.getByRole('heading', { name: 'Account Scheduled for Deletion' })).toBeVisible()
  await page.getByRole('button', { name: 'Delete permanently now' }).click()
  const confirm = page.getByRole('button', { name: 'Delete everything now' })
  await expect(confirm).toBeDisabled()
  await page.getByPlaceholder('Type DELETE').fill('DELETE')
  await confirm.click()
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByText('permanently deleted')).toBeVisible()
  expect(steps).toEqual([`${user.id}/transactions/bill.jpg`, 'account deleted'])
})

test('a scheduled account can be restored', async ({ page }) => {
  await mockServer(page, { deletedAt: '2026-12-20T00:00:00Z' })
  await signIn(page)
  await page.getByRole('button', { name: 'Restore My Account' }).click()
  await expect(page.getByRole('heading', { name: 'Account Scheduled for Deletion' })).toBeHidden()
  await expect(page).toHaveURL(/\/dashboard$/)
})
