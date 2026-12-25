import { test, expect, type Page } from '@playwright/test'
import { profile, session, signIn, user } from './fakeAccount'

const day = (ago: number) => {
  const d = new Date()
  d.setDate(d.getDate() - ago)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

interface Server {
  entries: Record<string, unknown>[] | 'missing'
  /** Amounts per method; left out = a database without 035 */
  methods?: Record<string, unknown>[]
  fees?: Record<string, unknown>[]
  cashFrom?: string
  profilePatch?: Record<string, unknown>
}

async function serve(page: Page, server: Server) {
  const txn = (id: string, amount: number, over = {}) => ({
    id, user_id: user.id, category_id: null, category: null, event: null, event_id: null, txn_date: day(2), type: 'Expense',
    amount, description: id, payment_method: null, account: null, created_at: `${day(2)}T10:00:00Z`, ...over,
  })
  await page.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    const reply = (json: unknown, status = 200) => route.fulfill({ status, json, headers })
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (path.endsWith('/auth/v1/token')) return reply(session())
    if (path.endsWith('/auth/v1/user')) return reply(user)
    if (path.endsWith('/rest/v1/profiles')) {
      if (req.method() === 'PATCH' && 'balance_include_ledger' in req.postDataJSON()) server.profilePatch = req.postDataJSON()
      return reply({ ...profile, deleted_at: null, ...server.profilePatch })
    }
    if (path.endsWith('/rest/v1/balance_entries')) {
      if (server.entries === 'missing') {
        return reply({ code: 'PGRST205', message: "Could not find the table 'public.balance_entries' in the schema cache" }, 404)
      }
      if (req.method() === 'POST') {
        server.entries.push({ id: `b${server.entries.length}`, created_at: new Date().toISOString(), ...req.postDataJSON() })
        return reply(null, 201)
      }
      return reply(server.entries)
    }
    if (path.endsWith('/rest/v1/balance_method_entries')) {
      if (!server.methods) {
        return reply({ code: 'PGRST205', message: "Could not find the table 'public.balance_method_entries' in the schema cache" }, 404)
      }
      if (req.method() !== 'POST') return reply(server.methods)
      const rows = (req.postDataJSON() as object[]).map((r, i) => ({ id: `m${server.methods!.length + i}`, created_at: new Date().toISOString(), ...r }))
      server.methods.push(...rows)
      return reply(rows, 201)
    }
    if (path.endsWith('/rest/v1/transactions') && req.method() === 'POST') {
      server.fees = [{ ...txn('fee', 0), ...req.postDataJSON(), created_at: new Date().toISOString() }]
      return reply({ id: 'fee' }, 201)
    }
    if (path.endsWith('/rest/v1/rpc/get_my_household_cash')) {
      server.cashFrom = req.postDataJSON().p_from
      return reply([{ id: 'e1', kind: 'expense', household_name: 'Flat', currency: 'BDT', amount: -4000, moved_on: day(1), label: 'Rent', created_at: `${day(1)}T10:00:00Z` }])
    }
    // Groceries, plus the user's own share of that rent, which must not count again
    if (path.endsWith('/rest/v1/transactions')) return reply([txn('Groceries', 250), txn('My rent share', 1000, { shared_expense_id: 'e1' }), ...(server.fees ?? [])])
    if (path.endsWith('/rest/v1/persons')) return reply([{ id: 'p1', user_id: user.id, name: 'Rafiq', relationship: null, phone: null, notes: null, created_at: '' }])
    if (path.endsWith('/rest/v1/person_ledger')) {
      return reply([{ id: 'l1', user_id: user.id, person_id: 'p1', ledger_type: 'Lent', total_amount: 500, start_date: day(1), created_at: '' }])
    }
    return reply([])
  })
  await signIn(page)
  await expect(page).toHaveURL(/\/dashboard$/)
}

test('a signed-in user sets a balance that follows their entries and household payments', async ({ page }) => {
  const server: Server = { entries: [] }
  await serve(page, server)
  await page.getByRole('link', { name: 'Set it up' }).click()
  await page.getByRole('button', { name: 'Set your balance' }).click()
  await page.getByLabel(/What you have now/).fill('10000')
  await page.getByLabel('Count from').fill(day(5))
  await page.getByRole('button', { name: 'Start tracking' }).click()

  // 10,000 - 250 groceries - 4,000 rent - 500 lent
  const total = page.locator('.bal-hero-value')
  await expect(total).toHaveText('৳5,250')
  expect(server.entries).toMatchObject([{ kind: 'set', amount: 10000, entry_date: day(5), user_id: user.id }])
  expect(server.cashFrom).toBe(day(5))
  await expect(page.getByText('Rent (Flat)')).toBeVisible()
  await expect(page.getByText('My rent share')).toBeHidden()
  // This database has no 035 yet, so only the split is missing
  await expect(page.getByText('Where it is')).toBeHidden()

  await page.getByRole('switch', { name: 'Lent and debt' }).click()
  await expect(page.getByText('Your total changes from ৳5,250 to ৳5,750.')).toBeVisible()
  expect(server.profilePatch).toBeUndefined()
  await page.getByRole('button', { name: 'Turn off' }).click()
  await expect(total).toHaveText('৳5,750')
  expect(server.profilePatch).toEqual({ balance_include_ledger: false, balance_include_investments: false })
})

test('the balance stays out of the way on a database without migration 034', async ({ page }) => {
  await serve(page, { entries: 'missing' })
  await expect(page.getByText('No-spend streak')).toBeVisible()
  await expect(page.getByText('Total balance')).toBeHidden()
  await expect(page.getByRole('link', { name: 'Set it up' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Retry' })).toBeHidden()
})

test('a total can be split by method, and a cash out only costs its fee', async ({ page }) => {
  const server: Server = {
    entries: [{ id: 'b0', user_id: user.id, kind: 'set', amount: 10000, entry_date: day(0), note: null, created_at: `${day(0)}T00:00:00Z` }],
    methods: [],
  }
  await serve(page, server)
  await page.getByRole('link', { name: 'See history' }).click()
  const total = page.locator('.bal-hero-value')
  const row = (name: string) => page.locator('.balm-row', { hasText: name }).locator('.balm-amount')

  for (const [name, amount] of [['bKash', '3000'], ['Cash', '500']]) {
    await page.getByRole('button', { name: 'Add a method' }).click()
    await page.getByRole('group', { name: 'Method' }).getByRole('button', { name }).click()
    await page.getByLabel(/What it has now/).fill(amount)
    await page.getByRole('button', { name: 'Save amount' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
  }
  await expect(row('Not assigned')).toHaveText('৳6,500')

  await page.getByRole('button', { name: 'Move money' }).click()
  await expect(page.getByLabel('From')).toHaveValue('wallet:mfs - bkash')
  await expect(page.getByLabel('To', { exact: true })).toHaveValue('cash')
  await page.getByLabel(/^Amount/).fill('1000')
  await page.getByLabel(/^Fee/).fill('18.5')
  await page.getByRole('dialog').getByRole('button', { name: 'Move money' }).click()
  await expect(page.getByText('Money moved, fee saved as an expense')).toBeVisible()

  await expect(row('bKash')).toHaveText('৳1,981.5')
  await expect(row('Cash')).toHaveText('৳1,500')
  await expect(row('Not assigned')).toHaveText('৳6,500')
  await expect(total).toHaveText('৳9,981.5')
  expect(server.fees).toMatchObject([{ type: 'Expense', amount: 18.5, payment_method: 'MFS - bKash', account: 'bKash', user_id: user.id }])
  expect(server.methods![2]).toMatchObject({ kind: 'move', amount: 1000, payment_method: 'MFS - bKash', to_payment_method: 'Cash', user_id: user.id })
})

test('in demo mode, money can be added, corrected and undone', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try demo' }).first().click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.getByRole('link', { name: 'See history' }).click()
  const total = page.locator('.bal-hero-value')

  await page.getByRole('button', { name: 'Update balance' }).click()
  await page.getByLabel(/What you have now/).fill('20000')
  await page.locator('.balf-submit').click()
  await expect(total).toHaveText('৳20,000')

  await page.getByRole('button', { name: 'Add money' }).click()
  await page.getByRole('button', { name: /I already had it/ }).click()
  await page.getByLabel(/^Amount/).fill('500')
  await page.locator('.balf-submit').click()
  await expect(total).toHaveText('৳20,500')

  await page.getByRole('button', { name: 'Add money' }).click()
  await page.getByRole('button', { name: /new income/ }).click()
  // The normal income form, so it is counted as income too
  await expect(page.getByRole('dialog', { name: 'Add transaction' }).getByRole('group', { name: 'Received in' })).toBeVisible()
})
