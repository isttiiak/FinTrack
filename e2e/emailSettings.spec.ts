import { test, expect } from '@playwright/test'
import { profile, session, signIn, user } from './fakeAccount'

test('the link in an email opens the email switches, and they save', async ({ page }) => {
  let saved: Record<string, unknown> = {}
  await page.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    const reply = (json: unknown) => route.fulfill({ status: 200, json, headers })
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (path.endsWith('/auth/v1/token')) return reply(session())
    if (path.endsWith('/auth/v1/user')) return reply(user)
    if (path.endsWith('/rest/v1/profiles')) {
      if (req.method() === 'PATCH') saved = { ...saved, ...req.postDataJSON() }
      return reply({ ...profile, deleted_at: null, ...saved })
    }
    return reply([])
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page)
  await page.waitForURL('**/dashboard')
  await page.goto('/settings#emails')

  await expect(page.getByRole('heading', { name: 'Emails' })).toBeInViewport()
  const yearEnd = page.getByRole('button', { name: 'Year-end summary' })
  const hide = page.getByRole('button', { name: 'Hide amounts' })
  await expect(yearEnd).toHaveAttribute('aria-pressed', 'true')
  await expect(hide).toHaveAttribute('aria-pressed', 'false')
  await hide.click()
  await expect(hide).toHaveAttribute('aria-pressed', 'true')
  await yearEnd.click()
  await expect(yearEnd).toHaveAttribute('aria-pressed', 'false')
  expect(saved).toEqual({ email_hide_amounts: true, notify_year_end: false })
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/set-emails.png` })
})
