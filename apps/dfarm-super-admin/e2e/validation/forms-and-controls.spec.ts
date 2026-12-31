import { test, expect } from '../fixtures/qa-fixtures'
import { CreateDairyModalPage } from '../pages/CreateDairyModalPage'

test.describe('Non-Destructive Form Validation & Controls @validation @authenticated', () => {
  test('SA-E2E-VAL-001 validates Create Dairy Step 1 empty & invalid fields without writes', async ({
    authPage,
  }) => {
    const modal = new CreateDairyModalPage(authPage)
    await authPage.goto('/dairies', { waitUntil: 'domcontentloaded' })
    await modal.open()

    await modal.nextButton.click()
    await expect(authPage.getByText(/at least 3 characters/i)).toBeVisible()
    await expect(authPage.getByText(/valid email address|required/i).first()).toBeVisible()
    await expect(authPage.getByText(/own shop/i).first()).toBeVisible()

    await modal.nameInput.fill('DFARM_QA_2026_VAL_ONLY')
    await modal.businessEmailInput.fill('not-an-email')
    await modal.pincodeInput.fill('012345')
    await modal.nextButton.click()
    await expect(authPage.getByText(/valid email address/i)).toBeVisible()
    await expect(authPage.getByText(/exactly 6 digits/i)).toBeVisible()

    // Cancel without submitting any backend write.
    await modal.closeWithEscape()
  })

  test('SA-E2E-VAL-002 checks Create Dairy modal reset behavior on close and reopen (SA-BUG-023)', async ({
    authPage,
  }) => {
    const modal = new CreateDairyModalPage(authPage)
    await authPage.goto('/dairies', { waitUntil: 'domcontentloaded' })
    await modal.open()
    await modal.nameInput.fill('DFARM_QA_2026_RESET_CHECK')
    await modal.closeWithEscape()
    await modal.open()
    await expect(modal.nameInput).toHaveValue('')
    await modal.closeWithEscape()
  })
})
