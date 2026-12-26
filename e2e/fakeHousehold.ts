import { expect, type Page } from '@playwright/test'
import { profile, session, signIn, user } from './fakeAccount'

// A trip where Jawad owes 2,276.68 and pays a round 2,300
const member = (id: string, name: string, user_id: string, role = 'member') => ({
  id, household_id: 'h1', user_id, name, role, status: 'active', left_at: null, color_hex: '#4FA981',
  default_split_weight: 1, payout_info: null, created_at: '2026-12-01T00:00:00Z',
})
export const settlement = (over: object) => ({
  id: 's1', household_id: 'h1', from_member: 'jawad', to_member: 'istiak', amount: 2300, extra_kept: 0,
  settled_on: '2026-12-23', note: null, status: 'pending', payment_method: 'Cash', reference_code: null, receipt_path: null,
  verified_by: null, verified_at: null, rejection_reason: null, voided_by: null, voided_at: null, void_reason: null,
  verified_by_proxy: false, request_id: null, created_by: 'other', created_at: '2026-12-23T10:00:00Z', ...over,
})

export async function openTrip(
  page: Page,
  me: string,
  settlements: object[],
  requests: object[] = [],
  // Changes the lists the way the database would
  onCall: (name: string, body: Record<string, unknown>) => void = () => {},
  activity: object[] = [],
) {
  const calls: { name: string; body: unknown }[] = []
  const tables: Record<string, unknown> = {
    households: {
      id: 'h1', name: 'Conference Peeps', currency: 'BDT', invite_code: 'conf-peeps', color_hex: '#D97706', description: null,
      monthly_budget: null, status: 'active', invite_enabled: true, members_can_invite: true, who_can_log_for_others: 'everyone',
      created_by: 'other', created_at: '2026-12-01T00:00:00Z',
    },
    household_members: [['niloy', 'Niloy'], ['istiak', 'Istiak'], ['chaity', 'Chaity'], ['jawad', 'Jawad']]
      .map(([id, name]) => member(id, name, id === me ? user.id : `u-${id}`, id === 'niloy' ? 'owner' : 'member')),
    shared_expenses: [{
      id: 'e1', household_id: 'h1', paid_by: 'istiak', amount: 4872.52, description: 'Hotel', category: null,
      expense_date: '2026-12-20', notes: null, created_by: 'other', created_at: '2026-12-20T10:00:00Z', grace_until: null,
      splits: [{ member_id: 'chaity', share: 2595.84 }, { member_id: 'jawad', share: 2276.68 }],
    }],
    household_settlements: settlements,
    household_payment_requests: requests,
    household_activity_log: activity,
  }
  await page.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    const reply = (json: unknown) => route.fulfill({ status: 200, json, headers })
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (path.endsWith('/auth/v1/token')) return reply(session())
    if (path.endsWith('/auth/v1/user')) return reply(user)
    if (path.endsWith('/rest/v1/profiles')) return reply({ ...profile, deleted_at: null })
    const rpc = path.match(/\/rpc\/(\w+)$/)
    if (rpc) {
      calls.push({ name: rpc[1], body: req.postDataJSON() })
      onCall(rpc[1], req.postDataJSON())
      return reply('new-id')
    }
    const table = path.split('/').pop()!
    const one = req.headers().accept?.includes('pgrst.object')
    if (table === 'households') return reply(one ? tables.households : [tables.households])
    return reply(tables[table] ?? [])
  })
  await signIn(page)
  await page.waitForURL('**/dashboard')
  await page.goto('/household/h1')
  await expect(page.getByRole('heading', { name: 'Conference Peeps' })).toBeVisible()
  return (name: string) => calls.filter((c) => c.name === name).map((c) => c.body)
}
export const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` })
}
