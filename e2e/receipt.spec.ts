import { test, expect } from '@playwright/test'
import { profile, session, signIn, user } from './fakeAccount'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const categories = ['Food', 'Treats', 'Others'].map((name, i) => ({
  id: `cat-${i}`, user_id: user.id, name, main_group: name, type: 'Expense', color_hex: null, is_default: true, event_id: null, created_at: user.created_at,
}))
const receipt = {
  shop: 'Test Mart', date: null, currency: 'BDT', discount: 10, added_charges: null, total_paid: 490, payment: 'Card',
  items: [['Butter', 160], ['Milk', 120], ['Lip balm', 155], ['Chocolate', 65]],
}

test('a receipt photo becomes expenses, changed by chat, added and undone together', async ({ page }) => {
  test.setTimeout(45_000)
  let saved: Record<string, unknown>[] = []
  let undone = ''
  let newCategories: Record<string, unknown>[] = []
  let categoryRemoved = ''
  const asked: { model: string; messages: { content: unknown }[] }[] = []
  const answers: unknown[] = [
    receipt,
    { categories: ['Food', 'Food', 'Personal Care', 'Treats'] },
    { about_receipt: true, changes: [{ item: 4, category: 'Food', include: null }] },
  ]
  await page.route('https://api.groq.com/**', async (route) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    asked.push(route.request().postDataJSON())
    await route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(answers.shift()) } }] }, headers })
  })
  await page.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    const reply = (json: unknown) => route.fulfill({ status: 200, json, headers })
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (path.endsWith('/auth/v1/token')) return reply(session())
    if (path.endsWith('/auth/v1/user')) return reply(user)
    if (path.endsWith('/rest/v1/profiles')) return reply({ ...profile, deleted_at: null })
    if (path.endsWith('/rest/v1/categories')) {
      if (req.method() === 'POST') {
        newCategories = req.postDataJSON()
        return reply(newCategories.map((c, i) => ({ id: `made-${i}`, name: c.name })))
      }
      if (req.method() === 'DELETE') categoryRemoved = decodeURIComponent(req.url())
      return reply(categories)
    }
    if (path.endsWith('/rest/v1/transactions') && req.method() === 'POST') {
      saved = req.postDataJSON()
      return reply(saved.map((_, i) => ({ id: `t-${i}` })))
    }
    if (path.endsWith('/rest/v1/transactions') && req.method() === 'DELETE') {
      undone = decodeURIComponent(req.url())
      return reply([])
    }
    return reply(path.includes('/rpc/') ? null : [])
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page)
  await page.waitForURL('**/dashboard')
  await page.evaluate(() => {
    localStorage.setItem('groq_api_key', 'gsk_test_not_real')
    localStorage.setItem('pencekeep_ai_consent_v1', 'true')
  })
  await page.goto('/advisor')

  // Permission comes before the first photo
  await page.getByRole('button', { name: /read a receipt photo/i }).click()
  await expect(page.getByRole('group', { name: 'Before you send a photo' })).toBeVisible()
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r-ask.png` })
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Agree and choose a photo' }).click()
  await (await chooser).setFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PNG })

  const card = page.getByRole('group', { name: 'Receipt from Test Mart' })
  await expect(card.getByRole('button', { name: /Add 3 expenses/ })).toBeVisible()
  expect(JSON.stringify(asked[0].messages)).toContain('data:image/jpeg;base64,') // redrawn, not the original file
  await card.getByRole('button', { name: /Personal Care New/ }).click()
  if (process.env.SHOT_DIR) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOT_DIR}/r-card.png` }) }

  await page.getByLabel('Ask AI Financial Advisor').fill('put the chocolate under food')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Chocolate is now under Food.')).toBeVisible()
  await expect(card).toHaveCount(1)
  if (process.env.SHOT_DIR) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOT_DIR}/r-edit.png` }) }

  await card.getByLabel(/Keep the photo/).uncheck()
  await card.getByRole('button', { name: /Add 2 expenses/ }).click()
  await expect(page.getByText(/Added 2 expenses from Test Mart/)).toBeVisible()
  expect(saved.map((r) => r.amount)).toEqual([338.1, 151.9])
  expect(saved[0]).toMatchObject({ user_id: user.id, category_id: 'cat-0', type: 'Expense', payment_method: 'Card' })
  expect(newCategories).toEqual([expect.objectContaining({ name: 'Personal Care', main_group: 'Lifestyle', user_id: user.id })])
  expect(saved[1].category_id).toBe('made-0')

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(card.getByRole('button', { name: /Add 2 expenses/ })).toBeVisible()
  expect(undone).toContain('id=in.(t-0,t-1)')
  expect(categoryRemoved).toContain('id=in.(made-0)')
  expect(asked).toHaveLength(3)
})

test('demo mode shows an example receipt and sends nothing', async ({ page }) => {
  const outside: string[] = []
  page.on('request', (r) => { if (/groq|supabase/.test(new URL(r.url()).host)) outside.push(r.url()) })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Try demo', exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'AI Advisor' }).click()
  await page.getByRole('button', { name: 'See an example receipt' }).click()
  const add = page.getByRole('button', { name: /Add 4 expenses/ })
  await expect(add).toBeVisible()
  if (process.env.SHOT_DIR) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOT_DIR}/r-demo.png` }) }
  await add.click()
  await expect(page.getByText(/Added 4 expenses from Corner Mart/)).toBeVisible()
  expect(outside).toEqual([])
})
