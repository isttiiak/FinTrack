import { test, expect } from '@playwright/test'
import { openTrip, settlement, shot } from './fakeHousehold'

test('the payer offers the extra by default and can turn it off', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const sent = await openTrip(page, 'jawad', [])
  await page.getByRole('button', { name: 'Pay Now' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('#hs-amount').fill('2300')
  const keep = dialog.getByRole('checkbox', { name: /Let Istiak keep the extra ৳23.32/ })
  await expect(keep).toBeChecked()
  await shot(page, 'pay')
  await keep.uncheck()
  await expect(dialog.getByText('Istiak will owe ৳23.32 back to you.')).toBeVisible()
  await keep.check()
  await dialog.locator('button[type=submit], .btn-primary').last().click()
  await expect.poll(() => sent('submit_settlement')).toMatchObject([{ p_amount: 2300, p_extra_kept: 23.32 }])
})

test('the receiver accepts the extra by default', async ({ page }) => {
  const sent = await openTrip(page, 'istiak', [settlement({ extra_kept: 23.32 })])
  await expect(page.getByRole('checkbox', { name: /Accept the extra ৳23.32/ }).first()).toBeChecked()
  await shot(page, 'verify')
  await page.getByRole('button', { name: 'Verify' }).first().click()
  await expect.poll(() => sent('verify_settlement')).toEqual([{ p_settlement_id: 's1' }])
})

test('the receiver can refuse the extra', async ({ page }) => {
  const sent = await openTrip(page, 'istiak', [settlement({ extra_kept: 23.32 })])
  await page.getByRole('checkbox', { name: /Accept the extra/ }).first().uncheck()
  await expect(page.getByText('You will owe ৳23.32 back to Jawad.').first()).toBeVisible()
  await page.getByRole('button', { name: 'Verify' }).first().click()
  await expect.poll(() => sent('verify_settlement')).toEqual([{ p_settlement_id: 's1', p_keep_extra: false }])
})

const overpaid = settlement({ status: 'verified', verified_at: '2026-12-23T11:00:00Z' })

test('an extra nobody agreed on stays between the two people', async ({ page }) => {
  await openTrip(page, 'istiak', [overpaid])
  const list = page.locator('.hh-suggest')
  await expect(list).toContainText('You → Jawad · ৳23.32')
  await expect(list).toContainText('Chaity → You · ৳2,595.84')
  await expect(list).not.toContainText('Chaity → Jawad')
  await expect(list.getByRole('button', { name: 'Pay Now' })).toBeVisible()
  await shot(page, 'settle-up')
})

test('the payer can let the receiver keep it later', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const sent = await openTrip(page, 'jawad', [overpaid])
  await shot(page, 'keep-later')
  await page.getByRole('button', { name: 'Let Istiak keep it' }).click()
  await page.getByRole('button', { name: 'Let them keep it →' }).click()
  await page.getByRole('button', { name: 'Yes, let them keep it' }).click()
  await expect.poll(() => sent('keep_settlement_extra')).toEqual([{ p_settlement_id: 's1', p_extra: 23.32 }])
})
