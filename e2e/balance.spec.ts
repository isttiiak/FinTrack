import { test, expect, type Page } from '@playwright/test'
import { profile, session, signIn, user } from './fakeAccount'

const day = (ago: number) => {
  const d = new Date()
  d.setDate(d.getDate() - ago)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Midnight UTC is still ahead for part of the day in Dhaka
const justNow = () => new Date(Date.now() - 60_000).toISOString()

interface Server {
  entries: Record<string, unknown>[] | 'missing'
  /** Amounts per method; left out = a database without 035 */
  methods?: Record<string, unknown>[]
  fees?: Record<string, unknown>[]
  /** Savings goals; left out = a database without 036 */
  goals?: Record<string, unknown>[]
  goalEntries?: Record<string, unknown>[]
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
    const savings = { savings_goals: 'goals', savings_goal_entries: 'goalEntries' } as const
    const table = path.split('/').pop() as keyof typeof savings
    if (table in savings) {
      const rows = server[savings[table]]
      if (!rows) return reply({ code: 'PGRST205', message: `Could not find the table 'public.${table}' in the schema cache` }, 404)
      if (req.method() === 'POST') {
        const row = { id: `${table}${rows.length}`, completed_at: null, created_at: new Date().toISOString(), ...req.postDataJSON() }
        rows.push(row)
        return reply(row, 201)
      }
      if (req.method() === 'PATCH') {
        const id = new URL(req.url()).searchParams.get('id')?.replace('eq.', '')
        Object.assign(rows.find((r) => r.id === id)!, req.postDataJSON())
        return reply(null, 204)
      }
      return reply(rows)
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
  // Nor 036, so there are no goals; net worth needs no migration
  await expect(page.getByText('Savings goals')).toBeHidden()
  await expect(page.locator('.baln-total dd')).toHaveText('৳5,750')

  await page.getByRole('switch', { name: 'Lent and debt' }).click()
  await expect(page.getByText('Your total changes from ৳5,250 to ৳5,750.')).toBeVisible()
  expect(server.profilePatch).toBeUndefined()
  await page.getByRole('button', { name: 'Turn off' }).click()
  await expect(total).toHaveText('৳5,750')
  // What Rafiq owes still counts here, as money from outside the total
  await expect(page.locator('.baln-total dd')).toHaveText('৳6,250')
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
    entries: [{ id: 'b0', user_id: user.id, kind: 'set', amount: 10000, entry_date: day(0), note: null, created_at: justNow() }],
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

test('a goal sets money aside without changing the total, until it is bought', async ({ page }) => {
  const server: Server = {
    entries: [{ id: 'b0', user_id: user.id, kind: 'set', amount: 10000, entry_date: day(0), note: null, created_at: justNow() }],
    goals: [],
    goalEntries: [],
  }
  await serve(page, server)
  await page.getByRole('link', { name: 'See history' }).click()
  const total = page.locator('.bal-hero-value')

  await page.getByRole('button', { name: 'New goal' }).click()
  await page.getByLabel('What are you saving for?').fill('Phone')
  await page.getByLabel(/^Target/).fill('4000')
  await page.getByRole('button', { name: 'Add goal' }).click()
  await expect(page.getByText('৳4,000 to go')).toBeVisible()
  expect(server.goals).toMatchObject([{ name: 'Phone', target_amount: 4000, deadline: null, user_id: user.id }])

  await page.getByRole('button', { name: 'Set money aside, Phone' }).click()
  await page.getByLabel(/^Amount/).fill('4000')
  await expect(page.getByText('Free to spend after this: ৳6,000.')).toBeVisible()
  await page.getByRole('button', { name: 'Set aside', exact: true }).click()
  await expect(page.locator('.bal-free')).toHaveText('Free to spend: ৳6,000 (৳4,000 set aside for goals)')
  await expect(total).toHaveText('৳10,000')
  expect(server.goalEntries).toMatchObject([{ goal_id: 'savings_goals0', amount: 4000, entry_date: day(0), user_id: user.id }])

  // Taking out more than it holds is refused
  await page.getByRole('button', { name: 'Add or take out, Phone' }).click()
  await page.getByRole('group', { name: 'Direction' }).getByRole('button', { name: 'Take out' }).click()
  await page.getByLabel(/^Amount/).fill('4000.01')
  await page.locator('.balf-submit').click()
  await expect(page.getByText('This goal holds ৳4,000')).toBeVisible()
  await expect(page.getByText('Free to spend after this')).toBeHidden()
  await page.getByRole('button', { name: 'Cancel' }).click()

  await page.getByRole('button', { name: 'Finish' }).click()
  await page.getByRole('button', { name: /I bought it/ }).click()
  const form = page.getByRole('dialog', { name: 'Add transaction' })
  await expect(form.locator('input[placeholder="0.00"]').first()).toHaveValue('4000')
  await expect(form.getByPlaceholder('e.g. Lunch at office')).toHaveValue('Phone')
  await expect(page.locator('.bal-free')).toBeHidden()
  await expect(page.getByText('Finished (1)')).toBeVisible()
  expect(server.goals![0].completed_at).toBeTruthy()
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
