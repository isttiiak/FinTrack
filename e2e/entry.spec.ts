import { test, expect } from '@playwright/test'
import { profile, session, signIn, user } from './fakeAccount'

test('a bank CSV is matched, categorised from history and imported', async ({ page }) => {
  let inserted: Record<string, unknown>[] = []
  const food = { id: 'c-food', user_id: user.id, name: 'Food', main_group: 'Food', type: 'Expense', color_hex: null, is_default: true, event_id: null, created_at: '' }
  const others = { ...food, id: 'c-others', name: 'Others', main_group: 'Others' }
  const past = { id: 't1', user_id: user.id, category_id: food.id, category: food, event: null, event_id: null, txn_date: '2026-11-01', type: 'Expense', amount: 90, description: 'POS SHWAPNO', payment_method: null, account: null, created_at: '' }
  await page.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    const reply = (json: unknown) => route.fulfill({ json, headers })
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (path.endsWith('/auth/v1/token')) return reply(session())
    if (path.endsWith('/auth/v1/user')) return reply(user)
    if (path.endsWith('/rest/v1/profiles')) return reply({ ...profile, deleted_at: null })
    if (path.endsWith('/rest/v1/categories')) return reply([food, others])
    if (path.endsWith('/rest/v1/transactions')) {
      if (req.method() !== 'POST') return reply([past])
      inserted = req.postDataJSON()
      return reply(inserted.map((_, i) => ({ id: `n${i}` })))
    }
    return reply([])
  })
  await signIn(page)
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.goto('/settings')
  await page.locator('.import-drop-zone input[type=file]').setInputFiles({
    name: 'statement.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('BRAC Bank PLC\nTxn Date,Particulars,Withdrawal,Deposit,Balance\n13/12/2026,POS SHWAPNO,"1,250.00",,9000\n01/12/2026,ATM FEE,20,,10250\n,Closing balance,,,9000\n'),
  })
  await expect(page.getByLabel('Money out (debit)')).toHaveValue('Withdrawal')
  await expect(page.getByLabel('Date order')).toHaveValue('DMY')
  await page.getByRole('button', { name: 'Import transactions' }).click()
  await expect(page.getByText('Successfully imported 2 transactions')).toBeVisible()
  expect(inserted).toMatchObject([
    { txn_date: '2026-12-13', type: 'Expense', amount: 1250, description: 'POS SHWAPNO', category_id: 'c-food' },
    { txn_date: '2026-12-01', type: 'Expense', amount: 20, description: 'ATM FEE', category_id: 'c-others' },
  ])
})

test('on a phone, the edit bar stays on screen while selecting', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Try demo' }).first().click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.locator('.mobile-nav a[href="/expenses"]').click()
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await page.getByRole('checkbox', { name: /Lunch at office/ }).check()
  await page.getByRole('checkbox', { name: /Morning coffee/ }).check()
  const bar = page.getByRole('toolbar', { name: 'Edit selected transactions' })
  await expect(bar).toBeInViewport({ ratio: 1 })
  await bar.getByLabel('Change category').selectOption({ label: 'Medical' })
  await expect(page.getByText('2 transactions recategorised')).toBeVisible()
  await expect(bar).toBeHidden()
})

test('on a phone, a bank payment is picked in one step and kept when edited', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Try demo' }).first().click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.locator('.mobile-nav a[href="/expenses"]').click()

  // The demo's shirt was paid by card from BRAC Bank
  const edit = page.locator('.expense-card', { hasText: 'New shirt' }).getByRole('button', { name: 'Edit' })
  await edit.click()
  const source = page.getByRole('group', { name: 'Paid from' })
  const bankMethod = page.getByRole('group', { name: 'Card or transfer' })
  await expect(source.getByRole('button', { name: 'BRAC Bank Savings' })).toHaveAttribute('aria-pressed', 'true')
  await expect(bankMethod.getByRole('button', { name: 'Card' })).toHaveAttribute('aria-pressed', 'true')

  await source.getByRole('button', { name: 'Prime Bank' }).click()
  await bankMethod.getByRole('button', { name: 'Transfer' }).click()
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(source).toBeHidden()

  await edit.click()
  await expect(source.getByRole('button', { name: 'Prime Bank' })).toHaveAttribute('aria-pressed', 'true')
  await expect(bankMethod.getByRole('button', { name: 'Transfer' })).toHaveAttribute('aria-pressed', 'true')
})
