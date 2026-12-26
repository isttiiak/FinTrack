import { test, expect } from '@playwright/test'
import { openTrip, settlement, shot } from './fakeHousehold'

const request = (over: object = {}) => ({
  id: 'r1', household_id: 'h1', from_member: 'jawad', to_member: 'istiak', amount: 2300, note: null, status: 'open',
  created_by: 'other', created_at: '2026-12-23T09:00:00Z', resolved_at: null, ...over,
})

test('Pay Now goes away once a payment is sent, and the request is answered', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const settlements: object[] = []
  const sent = await openTrip(page, 'jawad', settlements, [request()], (name) => {
    if (name === 'submit_settlement') settlements.push(settlement({ amount: 2276.68, request_id: 'r1' }))
  })
  const list = page.locator('.hh-suggest')
  await expect(page.getByText('Action Needed (1)')).toBeVisible()
  await list.getByRole('button', { name: 'Pay Now' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Submit payment' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()

  // Checked at once: the form may only close after the page shows the new payment
  expect(await list.getByRole('button', { name: 'Pay Now' }).count()).toBe(0)
  await expect(list).toContainText('You sent ৳2,276.68. Waiting for Istiak to confirm.')
  await expect(page.getByText('Action Needed')).toBeHidden()
  expect(sent('submit_settlement')).toMatchObject([{ p_amount: 2276.68, p_request_id: 'r1' }])
  await shot(page, 'paid-waiting')

  // The other ways to pay are closed too
  await page.getByRole('tab', { name: /Payments/ }).or(page.getByRole('button', { name: /^Payments/ })).first().click()
  await expect(page.getByText('Payment waiting to be confirmed')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pay Now' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Record payment' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('#hs-to').selectOption('istiak')
  await expect(dialog.getByText(/already waiting for Istiak to confirm/)).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Submit payment' })).toBeDisabled()
  await shot(page, 'form-blocked')
})

test('a part payment leaves the rest payable', async ({ page }) => {
  await openTrip(page, 'jawad', [settlement({ amount: 2000 })])
  await page.locator('.hh-suggest').getByRole('button', { name: 'Pay the rest' }).click()
  await expect(page.getByRole('dialog').locator('#hs-amount')).toHaveValue('276.68')
})

test('a rejected payment makes the request payable again', async ({ page }) => {
  await openTrip(page, 'jawad', [settlement({ status: 'rejected', rejection_reason: 'no', request_id: 'r1' })], [request()])
  await expect(page.locator('.hh-action-banner').getByRole('button', { name: 'Pay Now' })).toBeVisible()
})

test('only the newest of several requests can be paid', async ({ page }) => {
  await openTrip(page, 'jawad', [], [
    request({ id: 'old', amount: 2276.68 }), request({ id: 'new', amount: 2300, created_at: '2026-12-23T12:00:00Z' }),
  ])
  const banner = page.locator('.hh-action-banner')
  await expect(banner.getByRole('button', { name: 'Pay Now' })).toHaveCount(1)
  await expect(banner).toContainText('৳2,300')
})

test('a request can be changed but not sent twice', async ({ page }) => {
  const sent = await openTrip(page, 'istiak', [], [request()])
  const list = page.locator('.hh-suggest')
  await expect(list).toContainText('You requested ৳2,300')
  await shot(page, 'requested')
  await list.getByRole('button', { name: 'Change request' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Replace request' }).click()
  await expect(dialog.getByText(/You already sent this request/)).toBeVisible()
  await shot(page, 'same-request')
  expect(sent('create_payment_request')).toEqual([])
  await dialog.locator('#pr-amount').fill('2280')
  await dialog.getByRole('button', { name: 'Replace request' }).click()
  await expect.poll(() => sent('create_payment_request')).toMatchObject([{ p_from_member: 'jawad', p_amount: 2280 }])
})

test('the receiver confirms a waiting payment instead of asking again', async ({ page }) => {
  await openTrip(page, 'istiak', [settlement({}), settlement({ id: 's2' })])
  const row = page.locator('.hh-suggest-row', { hasText: 'Jawad' })
  await expect(row).toContainText('Confirm it once you have the money.')
  await expect(row.getByRole('button')).toHaveCount(0)
  await expect(page.getByText('2 payments from Jawad are waiting.').first()).toBeVisible()
  await shot(page, 'receiver')
})
