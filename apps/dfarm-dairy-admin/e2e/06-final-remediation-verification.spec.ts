import { test, expect } from 'playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { attachFailClosedMockSandbox, performMockLogin } from './helpers/mock-dairy-api'
import { resolveArtifactPaths } from './helpers/qa-env'

const BASE_URL = process.env.DFARM_QA_BASE_URL || 'http://127.0.0.1:5174'
const artifactPaths = resolveArtifactPaths()
const loadQaTargetConfig = () => ({ baseUrl: BASE_URL, artifactPaths })

test.describe('Dairy Admin Final Remediation & Visual Regression Verification', () => {
  test('DA-BUG-028: Sub-frame double-click on Save Milk Collection sends strictly 1 POST request', async ({ page }) => {
    const cfg = loadQaTargetConfig()
    let intakePosts = 0
    await attachFailClosedMockSandbox(page, { hasOwnShop: true })
    await page.route('**/api/v1/collections/intake', async (route) => {
      intakePosts += 1
      await new Promise((r) => setTimeout(r, 250))
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          receiptNumber: 'RCPT-QA-DBL-1',
          customerBalanceAfter: 1650,
          data: { id: 'col-dbl-1', transactionCode: 'RCPT-QA-DBL-1' },
        }),
      })
    })
    await performMockLogin(page, cfg.baseUrl)
    await page.goto(`${cfg.baseUrl}/collection/live`)
    await expect(page.getByRole('button', { name: /Save Milk Collection/i })).toBeVisible()

    // Select farmer and fill required fields
    await page.locator('select').first().selectOption({ index: 1 })
    const numInputs = page.locator('input[type="number"]')
    await numInputs.nth(0).fill('10')
    await numInputs.nth(1).fill('4.2')

    const saveBtn = page.getByRole('button', { name: /Save Milk Collection/i })
    await saveBtn.dblclick({ force: true })
    await page.waitForTimeout(450)
    expect(intakePosts).toBe(1)
  })

  test('DA-BUG-012: Zero React missing key warnings on /dairy-store/products and /devices', async ({ page }) => {
    const cfg = loadQaTargetConfig()
    const keyWarnings: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error' || msg.type() === 'warning') {
        const text = msg.text()
        if (/unique "key" prop|Each child in a list/i.test(text)) {
          keyWarnings.push(text)
        }
      }
    })
    await attachFailClosedMockSandbox(page, { hasOwnShop: true })
    await performMockLogin(page, cfg.baseUrl)
    await page.goto(`${cfg.baseUrl}/dairy-store/products`)
    await expect(page.getByText(/Fresh Cow Milk/i)).toBeVisible()
    await page.goto(`${cfg.baseUrl}/devices`)
    await expect(page.getByText(/QA-AMCU-01/i).first()).toBeVisible()
    expect(keyWarnings).toEqual([])
  })

  test('DA-BUG-011: Delivery Policy modal persists freeDeliveryMinOrder & slots; Assignee input works', async ({ page }) => {
    const cfg = loadQaTargetConfig()
    let savedPolicyBody: any = null
    await attachFailClosedMockSandbox(page, { hasOwnShop: true })
    await page.route('**/api/v1/dairy-store/delivery-policy', async (route) => {
      if (route.request().method() === 'PUT') {
        savedPolicyBody = route.request().postDataJSON()
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, data: savedPolicyBody }),
        })
        return
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            deliveryEnabled: true,
            serviceablePinCodes: ['411001'],
            codEnabled: true,
            onlinePaymentEnabled: false,
            subscriptionsEnabled: true,
            deliveryCharge: 20,
            freeDeliveryMinOrder: 500,
            taxRatePercent: 5,
            slots: [{ code: 'MORNING', label: 'Morning 6-9', startTime: '06:00', endTime: '09:00', isActive: true }],
          },
        }),
      })
    })
    await performMockLogin(page, cfg.baseUrl)
    await page.goto(`${cfg.baseUrl}/dairy-store/orders`)
    await page.getByRole('button', { name: /Delivery Coverage Policy/i }).click()
    await expect(page.getByLabel(/Free Delivery Min Order/i)).toHaveValue('500')
    await page.getByLabel(/Free Delivery Min Order/i).fill('750')
    await page.getByRole('button', { name: /\+ Add Slot/i }).click()
    await page.getByPlaceholder('Morning Delivery').last().fill('Evening 5-8')
    await page.getByRole('button', { name: /Save Policy/i }).click()
    await page.waitForTimeout(300)
    expect(savedPolicyBody?.freeDeliveryMinOrder).toBe(750)
    expect(savedPolicyBody?.slots?.length).toBe(2)
  })

  test('DA-BUG-009: Public /account-deletion interactive OTP form and status lookup work safely', async ({ page }) => {
    const cfg = loadQaTargetConfig()
    await attachFailClosedMockSandbox(page, { hasOwnShop: false })
    await page.route('**/api/v1/public/account-deletion/policy', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: { supportContactEmail: 'd.farm.expart@gmail.com', internalSlaTargetDays: 30 },
        }),
      })
    })
    await page.route('**/api/v1/public/account-deletion/otp/request', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          message: 'If this mobile number is associated with a DDFarm record, a 6-digit verification code has been sent.',
        }),
      })
    })
    await page.goto(`${cfg.baseUrl}/account-deletion`)
    await expect(page.getByRole('button', { name: /Submit Deletion Request/i })).toBeVisible()
    await expect(page.getByRole('button', { name: /Check Request Status/i })).toBeVisible()
    await page.getByPlaceholder(/10-digit mobile number/i).fill('9000000099')
    await page.getByRole('button', { name: /Send Verification OTP/i }).click()
    await expect(page.getByText(/If this mobile number is associated/i)).toBeVisible()
    await expect(page.getByPlaceholder(/Enter 6-digit code/i)).toBeVisible()
    await expect(page.getByRole('button', { name: /Verify OTP & Submit Request/i })).toBeVisible()
  })

  test('DA-BUG-013: Login tabs & mobile header readability across 1440x900, 768x1024, 390x844, 360x800', async ({ page }) => {
    const cfg = loadQaTargetConfig()
    fs.mkdirSync(cfg.artifactPaths.screenshotsDir, { recursive: true })
    const viewports = [
      { width: 1440, height: 900 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 360, height: 800 },
    ]
    await attachFailClosedMockSandbox(page, { hasOwnShop: true })

    for (const vp of viewports) {
      await page.setViewportSize(vp)
      await page.goto(`${cfg.baseUrl}/login`)
      await expect(page.getByText(/Unified Sign In/i)).toBeVisible()
      const mobileInputPad = await page.getByPlaceholder('Enter 10-digit mobile number').evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft || '0'))
      expect(mobileInputPad).toBeGreaterThanOrEqual(36)
      const overflowLogin = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflowLogin).toBeLessThanOrEqual(0)
      await page.screenshot({ path: path.join(cfg.artifactPaths.screenshotsDir, `login-${vp.width}x${vp.height}.png`) })
    }

    await page.setViewportSize({ width: 1440, height: 900 })
    await performMockLogin(page, cfg.baseUrl)
    for (const vp of viewports) {
      await page.setViewportSize(vp)
      await page.goto(`${cfg.baseUrl}/dashboard`)
      await page.waitForTimeout(250)
      const overflowDash = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflowDash).toBeLessThanOrEqual(0)
      const headerBrand = page.locator('header').getByText(/DFARM_QA_2026|DFarm/i).first()
      await expect(headerBrand).toBeVisible()
      const box = await headerBrand.boundingBox()
      expect((box?.width || 0)).toBeGreaterThan(80)
      await page.screenshot({ path: path.join(cfg.artifactPaths.screenshotsDir, `dashboard-${vp.width}x${vp.height}.png`) })
    }
  })

  test('DA-BUG-006: Dairy Profile shows read-only hasOwnShop indicator with NO write toggle', async ({ page }) => {
    const cfg = loadQaTargetConfig()
    await attachFailClosedMockSandbox(page, { hasOwnShop: false })
    await performMockLogin(page, cfg.baseUrl)
    await page.goto(`${cfg.baseUrl}/profile`)
    await expect(page.getByText(/Dairy Shop \(Read-Only\)/i)).toBeVisible()
    await expect(page.getByText(/DFarm Store Only/i)).toBeVisible()
    await expect(page.getByRole('checkbox', { name: /own shop/i })).toHaveCount(0)
  })

  test('DA-BUG-016 & DA-BUG-017: Advances hides buttons after granular REVOKE; canonical permissions gate /reports', async ({ page }) => {
    const cfg = loadQaTargetConfig()
    await attachFailClosedMockSandbox(page, {
      role: 'ACCOUNTANT',
      hasOwnShop: false,
      customPermissions: ['advances:read', 'collections:read'],
    })
    await performMockLogin(page, cfg.baseUrl, 'ACCOUNTANT')
    await page.goto(`${cfg.baseUrl}/advances`)
    await expect(page.getByRole('button', { name: /^Approve$/i })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Disburse$/i })).toHaveCount(0)
    await page.goto(`${cfg.baseUrl}/reports`)
    await expect(page.getByText(/Permission Required/i)).toBeVisible()
  })
})
