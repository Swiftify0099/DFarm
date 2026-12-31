import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from 'playwright/test'
import { attachFailClosedMockSandbox, performMockLogin } from './helpers/mock-dairy-api'
import { resolveArtifactPaths } from './helpers/qa-env'

const paths = resolveArtifactPaths()
const BASE_URL = process.env.DFARM_QA_BASE_URL || 'http://localhost:5174'

test.describe('Responsive Viewports & Form Validation Observations (MOCK SANDBOX)', () => {
  test('Responsive overflow audit across Desktop (1440x900), Tablet (768x1024), Mobile (390x844)', async ({ page }) => {
    test.setTimeout(120_000)
    await attachFailClosedMockSandbox(page, { role: 'PRIMARY_DAIRY_ADMIN', hasOwnShop: true })
    fs.mkdirSync(paths.screenshotsDir, { recursive: true })
    fs.mkdirSync(paths.telemetryDir, { recursive: true })

    await performMockLogin(page, BASE_URL, 'PRIMARY_DAIRY_ADMIN')

    const viewports = [
      { name: 'desktop', width: 1440, height: 900 },
      { name: 'tablet', width: 768, height: 1024 },
      { name: 'mobile', width: 390, height: 844 },
    ]
    const targetRoutes = ['/dashboard', '/customers/directory', '/collection/live', '/billing', '/dairy-store/products', '/dairy-store/orders']
    const matrix: Array<{ viewport: string; route: string; scrollWidth: number; clientWidth: number; overflowPx: number }> = []

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      for (const route of targetRoutes) {
        await page.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' })
        await page.waitForTimeout(400)
        const m = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }))
        matrix.push({ viewport: vp.name, route, scrollWidth: m.scrollWidth, clientWidth: m.clientWidth, overflowPx: Math.max(0, m.scrollWidth - m.clientWidth) })
        if (vp.name === 'mobile' && (route === '/dashboard' || route === '/collection/live')) {
          await page.screenshot({ path: path.join(paths.screenshotsDir, `04-mobile-${route.replace(/\//g, '_')}.png`), fullPage: true })
        }
        if (vp.name === 'tablet' && route === '/dashboard') {
          await page.screenshot({ path: path.join(paths.screenshotsDir, '04-tablet-dashboard.png'), fullPage: true })
        }
      }
    }

    fs.writeFileSync(path.join(paths.telemetryDir, 'responsive-matrix.json'), JSON.stringify(matrix, null, 2))
  })

  test('Form validation checks on Buyers, Dairy Store Products, Delivery Policy, Staff & Live Collection', async ({ page }) => {
    const rec = await attachFailClosedMockSandbox(page, { role: 'PRIMARY_DAIRY_ADMIN', hasOwnShop: true })
    await performMockLogin(page, BASE_URL, 'PRIMARY_DAIRY_ADMIN')
    const results: Record<string, any> = {}

    // 1. Buyers create modal validation
    await page.goto(`${BASE_URL}/customers/buyers`, { waitUntil: 'networkidle' })
    const addBuyerBtn = page.getByRole('button', { name: /Add Milk Buyer|Register Buyer|Add Buyer/i }).first()
    if ((await addBuyerBtn.count()) > 0) {
      await addBuyerBtn.click()
      await page.waitForTimeout(300)
      const submitBtn = page.getByRole('button', { name: /Create Buyer|Register|Save Buyer/i }).last()
      const disabledEmpty = await submitBtn.isDisabled().catch(() => false)
      if (!disabledEmpty) await submitBtn.click().catch(() => null)
      await page.waitForTimeout(300)
      results.buyerEmpty = { disabledEmpty, errorText: (await page.locator('body').innerText()).match(/(required|invalid|10-digit|enter)/i)?.[0] || null }
    }

    // 2. Dairy Store Product modal HTML5 / React required fields
    await page.goto(`${BASE_URL}/dairy-store/products`, { waitUntil: 'networkidle' })
    const addProdBtn = page.getByRole('button', { name: /Add Product|New Product/i }).first()
    if ((await addProdBtn.count()) > 0) {
      await addProdBtn.click()
      await page.waitForTimeout(300)
      const reqCount = await page.locator('form input[required]').count()
      results.dairyStoreProductModal = { requiredInputsCount: reqCount }
    }

    // 3. Delivery Policy modal gap check (slots / freeDeliveryMinOrder)
    await page.goto(`${BASE_URL}/dairy-store/orders`, { waitUntil: 'networkidle' })
    const policyBtn = page.getByRole('button', { name: /Delivery Policy|Policy/i }).first()
    if ((await policyBtn.count()) > 0) {
      await policyBtn.click()
      await page.waitForTimeout(300)
      const modalText = await page.locator('[role="dialog"], .fixed').last().innerText().catch(() => '')
      results.deliveryPolicyModal = {
        mentionsSlots: /slot/i.test(modalText),
        mentionsFreeDeliveryMinOrder: /free delivery/i.test(modalText),
      }
      await page.screenshot({ path: path.join(paths.screenshotsDir, '04-delivery-policy-modal.png') }).catch(() => null)
    }

    // 4. Live Collection software offset check (Calibration tab -> preview)
    await page.goto(`${BASE_URL}/collection/live`, { waitUntil: 'networkidle' })
    const weightInput = page.locator('input[type="number"]').first()
    results.liveCollectionControls = { numericInputsCount: await page.locator('input[type="number"]').count(), hasWeightInput: (await weightInput.count()) > 0 }

    // 5. Staff Management modal check
    await page.goto(`${BASE_URL}/staff`, { waitUntil: 'networkidle' })
    const addStaffBtn = page.getByRole('button', { name: /Add Staff|Create Staff|New Staff/i }).first()
    if ((await addStaffBtn.count()) > 0) {
      await addStaffBtn.click()
      await page.waitForTimeout(300)
      results.staffModalOpened = true
      results.staffModalRequiredCount = await page.locator('input[required], select[required]').count()
    }

    fs.mkdirSync(paths.telemetryDir, { recursive: true })
    fs.writeFileSync(path.join(paths.telemetryDir, 'form-validation-results.json'), JSON.stringify({ results, dialogs: rec.dialogs, apiCallsCount: rec.apiCalls.length }, null, 2))
  })
})
