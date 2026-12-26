import { test, expect, type Page } from '@playwright/test'
import { openTrip, settlement, shot } from './fakeHousehold'

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString()
const request = (over: object = {}) => ({
  id: 'r1', household_id: 'h1', from_member: 'jawad', to_member: 'istiak', amount: 2276.68, note: 'Hotel', status: 'open',
  created_by: 'other', created_at: minutesAgo(180), resolved_at: null, reminded_at: null, was_owed: true, ...over,
})
const line = (id: string, action: string, entity_id: string, summary: string) => ({
  id, household_id: 'h1', actor_member_id: 'jawad', actor_name: 'Jawad', action,
  entity_type: action.startsWith('settlement') ? 'settlement' : 'payment_request', entity_id, summary, metadata: {},
  created_at: minutesAgo(60),
})
const row = (page: Page, name: string) => page.locator('.hh-suggest-row', { hasText: `You → ${name}` }).or(page.locator('.hh-suggest-row', { hasText: `${name} → You` }))
const openTab = (page: Page, name: RegExp) => page.getByRole('tab', { name }).click()

test('the payer corrects a waiting payment from the balance card', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const settlements: object[] = [settlement({ amount: 2300, extra_kept: 23.32, note: 'cash', reference_code: 'BK1' })]
  const sent = await openTrip(page, 'jawad', settlements, [], (name) => {
    if (name === 'change_settlement') settlements.splice(0, 1, settlement({ id: 's2', amount: 2276.68 }), settlement({ status: 'cancelled' }))
  })
  await shot(page, 'card-waiting')
  await row(page, 'Istiak').getByRole('button', { name: 'Change payment' }).click()
  const dialog = page.getByRole('dialog', { name: 'Change payment' })
  await expect(dialog.locator('#hs-amount')).toHaveValue('2300')
  await expect(dialog.locator('#hs-note')).toHaveValue('cash')
  await expect(dialog.locator('#hs-date')).toHaveValue('2026-12-23')
  await expect(dialog.getByRole('button', { name: 'Cash' })).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.getByText(/already waiting/)).toBeHidden()

  await dialog.getByRole('button', { name: 'Send change' }).click()
  await expect(dialog.getByText('Nothing has changed yet')).toBeVisible()
  expect(sent('change_settlement')).toEqual([])

  await dialog.locator('#hs-amount').fill('2276.68')
  await shot(page, 'change-form')
  await dialog.getByRole('button', { name: 'Send change' }).click()
  await expect(dialog).toBeHidden()
  expect(sent('change_settlement')).toEqual([{
    p_settlement_id: 's1', p_to_member: 'istiak', p_amount: 2276.68, p_settled_on: '2026-12-23', p_payment_method: 'Cash',
    p_reference_code: 'BK1', p_note: 'cash', p_receipt_path: null, p_extra_kept: 0,
  }])
  expect(sent('submit_settlement')).toEqual([])
  await expect(row(page, 'Istiak')).toContainText('You sent ৳2,276.68')
})

test('the payer cancels a waiting payment, and can pay again', async ({ page }) => {
  const settlements: object[] = [settlement({})]
  const sent = await openTrip(page, 'jawad', settlements, [], (name) => {
    if (name === 'cancel_settlement') settlements.splice(0, 1, settlement({ status: 'cancelled' }))
  })
  await row(page, 'Istiak').getByRole('button', { name: 'Cancel payment' }).click()
  const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'))
  await expect(dialog).toContainText('Cancel this payment?')
  await shot(page, 'cancel-confirm')
  await dialog.getByRole('button', { name: 'Cancel payment →' }).click()
  await dialog.getByRole('button', { name: 'Yes, cancel payment' }).click()
  await expect(row(page, 'Istiak').getByRole('button', { name: 'Pay Now' })).toBeVisible()
  expect(sent('cancel_settlement')).toEqual([{ p_settlement_id: 's1' }])
})

test('a reminder sends no second request and waits an hour', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const requests: object[] = [request()]
  const sent = await openTrip(page, 'istiak', [], requests, (name) => {
    if (name === 'remind_payment_request') requests.splice(0, 1, request({ reminded_at: new Date().toISOString() }))
  })
  await shot(page, 'card-request')
  await row(page, 'Jawad').getByRole('button', { name: 'Remind' }).click()
  await expect(row(page, 'Jawad').getByRole('button', { name: /Remind in (59|60) min/ })).toBeDisabled()
  await expect(row(page, 'Jawad')).toContainText('Reminded')
  expect(sent('remind_payment_request')).toEqual([{ p_request_id: 'r1' }])
  expect(sent('create_payment_request')).toEqual([])

  await row(page, 'Jawad').getByRole('button', { name: 'Change request' }).click()
  await expect(page.getByRole('dialog').locator('#pr-note')).toHaveValue('Hotel')
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await row(page, 'Jawad').getByRole('button', { name: 'Cancel request' }).click()
  await expect.poll(() => sent('cancel_payment_request')).toEqual([{ p_request_id: 'r1' }])
})

test('activity shows where things stand, with buttons only on your own open ones', async ({ page }) => {
  const settlements = [settlement({}), settlement({ id: 's0', status: 'verified', amount: 1 }), settlement({ id: 's9', status: 'cancelled' })]
  const requests = [request({ id: 'mine', from_member: 'chaity', to_member: 'jawad', was_owed: false }), request({ id: 'old', status: 'cancelled' })]
  await openTrip(page, 'jawad', settlements, requests, undefined, [
    line('a1', 'settlement_submitted', 's1', 'Jawad submitted a 2300.00 payment to Istiak (pending verification)'),
    line('a2', 'settlement_submitted', 's0', 'Jawad submitted a 1.00 payment to Istiak (pending verification)'),
    line('a3', 'settlement_submitted', 's9', 'Jawad submitted a 2200.00 payment to Istiak (pending verification)'),
    line('a4', 'payment_requested', 'old', 'Istiak requested 2276.68 from Jawad'),
    line('a5', 'payment_requested', 'mine', 'Jawad requested 5.00 from Chaity'),
  ])
  await openTab(page, /Activity/)
  const lines = page.locator('.hh-list > .hh-row')
  await expect(lines.locator('.hh-badge')).toHaveText(['Waiting', 'Verified', 'Replaced', 'Replaced', 'Waiting'])
  await expect(page.getByText('pending verification')).toHaveCount(0)
  await shot(page, 'activity')
  await expect(lines.nth(0).getByRole('button', { name: /payment$/ })).toHaveCount(2)
  for (const n of [1, 2, 3]) await expect(lines.nth(n).getByRole('button', { name: /^(Change|Cancel|Remind)/ })).toHaveCount(0)
  await expect(lines.nth(4).getByRole('button', { name: /^(Change|Cancel|Remind)/ })).toHaveCount(3)
  await lines.nth(0).getByRole('button', { name: 'Change payment' }).click()
  await expect(page.getByRole('dialog', { name: 'Change payment' }).locator('#hs-amount')).toHaveValue('2300')
})

test('the receiver gets no change or cancel buttons', async ({ page }) => {
  await openTrip(page, 'istiak', [settlement({})], [], undefined, [
    line('a1', 'settlement_submitted', 's1', 'Jawad submitted a 2300.00 payment to Istiak (pending verification)'),
  ])
  await openTab(page, /Activity/)
  await expect(page.locator('.hh-list .hh-badge')).toHaveText('Waiting')
  await openTab(page, /Payments/)
  await expect(page.getByRole('button', { name: 'Verify' }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: /(Change|Cancel) payment/ })).toHaveCount(0)
})
