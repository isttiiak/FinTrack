import { test, expect, type Page } from '@playwright/test'

const WIDE_ANSWER = [
  '| Category | October 2026 | November 2026 | December 2026 | Change vs last month |',
  '|---|---|---|---|---|',
  '| Transport and commuting | BDT 12,450.00 | BDT 13,980.50 | BDT 9,120.25 | -34.8% |',
  '',
  `Reference ${'x'.repeat(120)}`,
].join('\n')

async function openAdvisor(page: Page) {
  await page.addInitScript((text) => {
    const now = new Date().toISOString()
    localStorage.setItem('groq_api_key', 'gsk_test_not_real')
    localStorage.setItem('pencekeep_ai_consent_v1', 'true')
    localStorage.setItem('pencekeep_ai_advisor_sessions_v1', JSON.stringify([{
      id: 's1', title: 'Three month comparison', createdAt: now, updatedAt: now, scope: 'all_time', focus: 'general',
      messages: [
        { id: 'u1', role: 'user', text: 'Compare the last three months', createdAt: now },
        { id: 'a1', role: 'ai', text, createdAt: now },
      ],
    }]))
  }, WIDE_ANSWER)
  await page.goto('/')
  await page.getByRole('button', { name: 'Try demo', exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'AI Advisor' }).click()
  await expect(page.getByRole('region', { name: 'AI Financial Advisor' })).toBeVisible()
}

for (const viewport of [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 667, height: 375 }]) {
  test(`advisor fits a ${viewport.width}x${viewport.height} phone, wide answers included`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await openAdvisor(page)
    await expect(page.getByRole('cell', { name: 'Transport and commuting' })).toBeAttached()

    // The page itself never gets wider than the screen
    const barWidth = await page.locator('.app-topbar').evaluate((el) => el.getBoundingClientRect().width)
    expect(barWidth).toBe(viewport.width)

    // The composer is above the bottom bar
    const composer = (await page.getByLabel('Ask AI Financial Advisor').boundingBox())!
    const nav = (await page.getByRole('navigation', { name: 'Mobile' }).boundingBox())!
    expect(composer.y + composer.height).toBeLessThanOrEqual(nav.y)

    // History opens on request and has a way out
    const history = page.getByRole('complementary', { name: 'Chat history' })
    await expect(history).toBeHidden()
    await page.getByRole('button', { name: 'Show chat history' }).click()
    await expect(history).toBeVisible()
    await page.getByRole('button', { name: 'Close chat history' }).click()
    await expect(history).toBeHidden()
  })
}

test('top bar buttons sit below the blur iOS 26 draws over Home Screen apps', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true })
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 })
  })
  await openAdvisor(page)

  const button = (await page.getByRole('button', { name: 'Open sidebar' }).boundingBox())!
  expect(button.y).toBeGreaterThanOrEqual(34)

  // WebKit looks for a solid, full-width fixed element 4px from the top
  const strip = page.locator('.ios-status-edge')
  await expect(strip).toBeVisible()
  const box = (await strip.boundingBox())!
  expect(box).toMatchObject({ x: 0, y: 0, width: 375 })
  expect(box.height).toBeGreaterThanOrEqual(12)
})

test('date fields opt out of the sizing iOS forces on them', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await openAdvisor(page)
  await page.getByRole('navigation', { name: 'Mobile' }).getByRole('link', { name: 'Expenses' }).click()
  await page.getByRole('button', { name: 'Add', exact: true }).first().click()

  // With any other appearance, iOS sets content-box and the field sticks out of the form
  const date = page.getByRole('dialog').getByLabel('Date')
  await expect(date).toHaveCSS('appearance', 'none')
  await expect(date).toHaveCSS('box-sizing', 'border-box')
})
