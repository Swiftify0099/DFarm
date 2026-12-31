import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from 'playwright/test'
import { attachFailClosedMockSandbox, performMockLogin } from './helpers/mock-dairy-api'
import { resolveArtifactPaths } from './helpers/qa-env'

const paths = resolveArtifactPaths()
const BASE_URL = process.env.DFARM_QA_BASE_URL || 'http://localhost:5174'

test.describe('Public Pages, Auth Flows, Token Refresh & Role Gate (MOCK SANDBOX)', () => {
  test('Public legal & activation routes load cleanly with zero console errors', async ({ page }) => {
    const rec = await attachFailClosedMockSandbox(page)
    fs.mkdirSync(paths.screenshotsDir, { recursive: true })

    // /privacy & /privacy-policy
    await page.goto(`${BASE_URL}/privacy`, { waitUntil: 'networkidle' })
    await expect(page.locator('body')).toContainText(/Privacy/i)
    await page.goto(`${BASE_URL}/privacy-policy`, { waitUntil: 'networkidle' })
    await expect(page.locator('body')).toContainText(/Privacy/i)

    // /account-deletion & /delete-account (check static info vs OTP deletion form gap)
    await page.goto(`${BASE_URL}/account-deletion`, { waitUntil: 'networkidle' })
    const delText = await page.locator('body').innerText()
    const hasInteractiveOtpForm = (await page.locator('input[type="tel"], input[name*="mobile" i]').count()) > 0
    await page.screenshot({ path: path.join(paths.screenshotsDir, '01-account-deletion-spa.png'), fullPage: true })
    expect.soft(hasInteractiveOtpForm, 'GAP-09 / DA-LEGAL-002: React SPA /account-deletion lacks interactive OTP deletion form').toBe(true)
    expect(delText.length).toBeGreaterThan(50)

    await page.goto(`${BASE_URL}/delete-account`, { waitUntil: 'networkidle' })
    await expect(page.locator('body')).toContainText(/Deletion|Delete/i)

    // /activate without token
    await page.goto(`${BASE_URL}/activate`, { waitUntil: 'networkidle' })
    await page.screenshot({ path: path.join(paths.screenshotsDir, '01-activate-missing-token.png'), fullPage: true })
    await expect(page.locator('body')).toContainText(/invalid|missing|token|activation/i)

    // Unauthenticated protected route redirects to /login
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' })
    await expect(page).toHaveURL(/\/login/)

    // Browser back/forward check
    await page.goBack()
    await page.goForward()
    await expect(page).toHaveURL(/\/login/)

    expect(rec.blockedExternalUrls, 'No external traffic leaked').toEqual([])
    expect(rec.pageErrors, 'Zero uncaught page errors').toEqual([])
  })

  test('Login form validation & Staff OTP login + Logout revocation call', async ({ page }) => {
    const rec = await attachFailClosedMockSandbox(page, { role: 'PRIMARY_DAIRY_ADMIN' })
    fs.mkdirSync(paths.screenshotsDir, { recursive: true })

    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' })
    await page.screenshot({ path: path.join(paths.screenshotsDir, '01-login-desktop.png'), fullPage: true })

    // Empty submit validation
    await page.getByRole('button', { name: /Send Authentication OTP/i }).click()
    await expect(page.locator('body')).toContainText(/10-digit|valid|mobile|required/i)

    // Invalid short mobile validation
    await page.getByPlaceholder('Enter 10-digit mobile number').fill('98765')
    await page.getByRole('button', { name: /Send Authentication OTP/i }).click()
    await expect(page.locator('body')).toContainText(/10-digit|valid|mobile/i)

    // Valid mock login
    await performMockLogin(page, BASE_URL, 'PRIMARY_DAIRY_ADMIN')
    await expect(page).toHaveURL(/\/dashboard/)

    // Verify token is NOT stored in plain localStorage
    const lsKeys = await page.evaluate(() => Object.keys(localStorage))
    const hasPlainTokenInLs = lsKeys.some((k) => /token|jwt|session|auth/i.test(k))
    expect(hasPlainTokenInLs).toBe(false)

    // Refresh preserves encrypted session
    await page.reload({ waitUntil: 'networkidle' })
    await expect(page).toHaveURL(/\/dashboard/)

    // Logout button check (inside Account menu dropdown)
    await page.getByRole('button', { name: 'Account menu' }).click()
    await page.getByRole('button', { name: /Sign Out/i }).click()
    await page.waitForTimeout(600)
    expect(rec.logoutCalled).toBe(true)
    await expect(page).toHaveURL(/\/login/)
  })

  test('Unified OTP context selector shows Milk Buyer disabled and allows Staff selection', async ({ page }) => {
    const rec = await attachFailClosedMockSandbox(page, { role: 'PRIMARY_DAIRY_ADMIN' })
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' })
    const unifiedTab = page.getByRole('button', { name: /Unified/i })
    if ((await unifiedTab.count()) > 0) {
      await unifiedTab.first().click()
      await page.getByPlaceholder('Enter 10-digit mobile number').fill('9000000001')
      await page.getByRole('button', { name: /Send/i }).click()
      await page.getByPlaceholder('123456').waitFor({ state: 'visible', timeout: 10_000 })
      await page.getByPlaceholder('123456').fill('123456')
      await page.getByRole('button', { name: /Verify/i }).click()
      await page.waitForTimeout(800)
      await page.screenshot({ path: path.join(paths.screenshotsDir, '01-unified-context-picker.png'), fullPage: true })
      const staffOption = page.getByRole('button', { name: /PRIMARY DAIRY ADMIN/i })
      const buyerOption = page.getByRole('button', { name: /BUYER \(Use Mobile App\)/i })
      await expect(buyerOption).toBeDisabled()
      await expect(staffOption).toBeEnabled()
      await staffOption.click()
      await page.waitForURL(/\/dashboard/, { timeout: 10_000 })
    }
    expect(rec.pageErrors).toEqual([])
  })

  test('SUPER_ADMIN and MILK_BUYER roles are blocked from Dairy Admin web login (403)', async ({ page }) => {
    for (const blockedRole of ['SUPER_ADMIN', 'MILK_BUYER'] as const) {
      await page.unrouteAll({ behavior: 'ignoreErrors' })
      await attachFailClosedMockSandbox(page, { role: blockedRole })
      await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' })
      await page.getByPlaceholder('Enter 10-digit mobile number').fill('9000000001')
      await page.getByRole('button', { name: /Send Authentication OTP/i }).click()
      await page.getByPlaceholder('123456').waitFor({ state: 'visible', timeout: 10_000 })
      await page.getByPlaceholder('123456').fill('123456')
      await page.getByRole('button', { name: /Verify OTP/i }).click()
      await page.waitForTimeout(600)
      await expect(page).toHaveURL(/\/login/)
      await expect(page.locator('body')).toContainText(/dedicated portal|forbidden|not allowed|blocked/i)
    }
  })

  test('401 on /auth/dairy-admin/me triggers automatic refresh-token recovery', async ({ page }) => {
    const rec = await attachFailClosedMockSandbox(page, { role: 'PRIMARY_DAIRY_ADMIN', forceInitial401: true })
    await performMockLogin(page, BASE_URL, 'PRIMARY_DAIRY_ADMIN')
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForTimeout(1000)
    await expect(page).toHaveURL(/\/dashboard/)
    expect(rec.refreshAttempted).toBe(true)
  })
})
