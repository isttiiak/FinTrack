import { test, expect } from '@playwright/test'

test('demo-mode end-to-end smoke suite', async ({ page }) => {
  // 1. Landing → Enter Demo Mode
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /Personal finance/i })).toBeVisible()
  await page.getByRole('button', { name: 'Try demo', exact: true }).click()

  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByText('Demo mode: data is not saved.')).toBeVisible()

  // 2. Dashboard (KPIs & Ongoing Events card)
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  for (const label of [
    'Spent this month',
    'Income this month',
    'No-spend streak',
    'Net ledger position',
    'Spent this year',
  ]) {
    await expect(page.locator('.dash-kpi-label', { hasText: label })).toBeVisible()
  }
  const ongoingCard = page.locator('.dash-card', { hasText: 'Ongoing events' })
  await expect(ongoingCard).toBeVisible()
  await expect(ongoingCard.getByText("Cox's Bazar Trip")).toBeVisible()

  // 3. Add & delete Expense
  const mainNav = page.getByRole('navigation', { name: 'Main' })
  await mainNav.getByRole('link', { name: 'Expenses' }).click()
  await expect(page).toHaveURL(/\/expenses$/)

  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const addDialog = page.getByRole('dialog', { name: 'Add transaction' })
  await expect(addDialog).toBeVisible()

  const amountInput = addDialog.getByPlaceholder('0.00')
  await amountInput.fill('125*2')
  await amountInput.blur()
  await expect(amountInput).toHaveValue('250')
  await expect(addDialog.locator('.sai-chip-row')).toHaveCount(0)

  await addDialog.getByRole('button', { name: /Select category/i }).click()
  await expect(addDialog.getByPlaceholder('Search categories…')).toBeVisible()
  await addDialog.locator('.catcb-item', { hasText: 'Coffee' }).click()
  await expect(addDialog.getByPlaceholder('Search categories…')).toBeHidden()

  await addDialog.getByPlaceholder('e.g. Lunch at office').fill('E2E Iced Latte')
  await addDialog.getByRole('button', { name: 'Save' }).click()
  await expect(addDialog).toBeHidden()

  const addedCard = page.locator('.expense-card', { hasText: 'E2E Iced Latte' })
  await expect(addedCard).toBeVisible()
  await addedCard.hover()
  await addedCard.getByRole('button', { name: 'Delete' }).click()

  await expect(page.getByText('Delete this entry?')).toBeVisible()
  await page.getByRole('button', { name: /Delete →/i }).click()
  await expect(page.getByText('Are you absolutely sure?')).toBeVisible()
  await page.getByRole('button', { name: /Yes, permanently delete/i }).click()

  await expect(addedCard).toBeHidden()

  // 4. Events detail + quick-add
  await page.locator('.ongoing-event-link', { hasText: "Cox's Bazar Trip" }).click()
  await expect(page).toHaveURL(/\/events\/ev1$/)
  await expect(page.getByRole('heading', { name: "Cox's Bazar Trip" })).toBeVisible()
  await expect(page.locator('.edp-label', { hasText: 'Total spent' })).toBeVisible()

  await page.getByRole('button', { name: /Add expense/i }).click()
  const eventTxnDialog = page.getByRole('dialog', { name: 'Add transaction' })
  await expect(eventTxnDialog).toBeVisible()
  await eventTxnDialog.getByPlaceholder('0.00').fill('600')
  await eventTxnDialog.getByPlaceholder('e.g. Lunch at office').fill('E2E Beach Kayaking')
  await eventTxnDialog.getByRole('button', { name: 'Save' }).click()
  await expect(eventTxnDialog).toBeHidden()

  await page.getByRole('tab', { name: /Transactions/ }).click()
  await expect(page.locator('.expense-card', { hasText: 'E2E Beach Kayaking' })).toBeVisible()

  // The settings menu hands the focus to the dialog it opens
  await page.getByRole('button', { name: 'Event settings' }).click()
  await page.getByRole('menuitem', { name: 'Edit details' }).click()
  const editDialog = page.getByRole('dialog', { name: 'Edit event' })
  await expect(editDialog.getByPlaceholder('e.g. Beach trip, wedding')).toBeFocused()
  await editDialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(editDialog).toBeHidden()

  // 5. Household shared expense
  await mainNav.getByRole('link', { name: 'Household' }).click()
  await expect(page).toHaveURL(/\/household$/)
  await expect(page.getByRole('heading', { name: 'Household Hub' })).toBeVisible()
  await page.locator('.hh-hub-card-link').first().click()
  await expect(page).toHaveURL(/\/household\/[^/]+$/)
  await expect(page.getByText('September rent')).toBeVisible()

  await page.getByRole('button', { name: /Add expense/i }).click()
  const hhDialog = page.getByRole('dialog', { name: 'Add shared expense' })
  await expect(hhDialog).toBeVisible()
  await hhDialog.locator('#hx-desc').fill('E2E Shared Groceries')
  const hhAmountInput = hhDialog.locator('#hx-amount')
  await hhAmountInput.fill('90')
  await hhAmountInput.blur()
  await expect(hhDialog.locator('.sai-chip-row')).toHaveCount(0)
  await hhDialog.getByRole('button', { name: 'Add expense' }).click()
  await expect(hhDialog).toBeHidden()

  await expect(page.getByText('E2E Shared Groceries')).toBeVisible()

  // 6. Analytics "Exclude event expenses" toggle
  await mainNav.getByRole('link', { name: 'Analytics' }).click()
  await expect(page).toHaveURL(/\/analytics$/)

  const spentKpiValue = page
    .locator('.analytics-kpi', { hasText: 'Spent this month' })
    .locator('.analytics-kpi-value')
  await expect(spentKpiValue).toBeVisible()
  const beforeToggleSpent = await spentKpiValue.innerText()

  const excludeToggle = page.getByRole('button', { name: /Exclude event expenses/i })
  await expect(excludeToggle).toHaveAttribute('aria-pressed', 'false')
  await excludeToggle.click()
  await expect(excludeToggle).toHaveAttribute('aria-pressed', 'true')
  await expect(spentKpiValue).not.toHaveText(beforeToggleSpent)

  // 7. Ctrl+K jump
  await page.keyboard.press('Control+k')
  const paletteDialog = page.getByRole('dialog', { name: 'Search and commands' })
  await expect(paletteDialog).toBeVisible()

  await paletteDialog.getByRole('combobox').fill("Cox's Bazar")
  await paletteDialog.getByRole('option', { name: /Cox's Bazar Trip/i }).click()

  await expect(page).toHaveURL(/\/events\/ev1$/)
  await expect(page.getByRole('heading', { name: "Cox's Bazar Trip" })).toBeVisible()
})
