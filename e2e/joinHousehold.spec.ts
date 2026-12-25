import { test, expect } from '@playwright/test'
import { profile, session, signIn, user } from './fakeAccount'

test('joining a household: pick a free name, then confirm', async ({ page }) => {
  const joins: unknown[] = []
  await page.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    const reply = (json: unknown) => route.fulfill({ status: 200, json, headers })
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (path.endsWith('/auth/v1/token')) return reply(session())
    if (path.endsWith('/auth/v1/user')) return reply(user)
    if (path.endsWith('/rest/v1/profiles')) return reply({ ...profile, deleted_at: null })
    if (path.endsWith('/rpc/household_claimables')) {
      return reply({
        name: 'Flat 7C', color_hex: '#4FA981', currency: 'BDT',
        members: [{ id: 'p1', name: 'Rahim', color_hex: '#C2A24E' }, { id: 'p2', name: 'Karim', color_hex: '#5E8FC9' }],
        joined: [{ name: 'Nadia', color_hex: '#C9736E' }], my_household_id: null,
      })
    }
    if (path.endsWith('/rpc/join_household')) {
      joins.push(req.postDataJSON())
      return reply({ household_id: 'h1' })
    }
    return reply([])
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page)
  await page.waitForURL('**/dashboard')
  await page.goto('/household?join=flat-7c-code')

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Already joined')).toBeVisible()
  await expect(dialog.getByText('Nadia')).toBeVisible()
  await expect(dialog.getByRole('radio')).toHaveCount(3)
  await expect(dialog.getByRole('button', { name: 'Choose your name' })).toBeDisabled()

  await dialog.getByText('Rahim').click()
  await expect(dialog.getByRole('radio', { name: /Rahim/ })).toBeChecked()
  expect(joins).toEqual([])
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/join.png` })

  await dialog.getByRole('button', { name: 'Join as Rahim' }).click()
  await expect(page).toHaveURL(/\/household\/h1$/)
  expect(joins).toEqual([{ p_invite_code: 'flat-7c-code', p_member_id: 'p1' }])
})
