import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from 'playwright/test'
import { attachFailClosedMockSandbox, performMockLogin, type TestRoleKey } from './helpers/mock-dairy-api'
import { resolveArtifactPaths } from './helpers/qa-env'

const paths = resolveArtifactPaths()
const BASE_URL = process.env.DFARM_QA_BASE_URL || 'http://localhost:5174'

test.describe('hasOwnShop Business Rule & Role-Aware Access Matrix (MOCK SANDBOX)', () => {
  test('hasOwnShop=false hides Dairy Store Products menu while keeping Fresh Milk Buyers & Orders active', async ({ page }) => {
    const rec = await attachFailClosedMockSandbox(page, { role: 'PRIMARY_DAIRY_ADMIN', hasOwnShop: false })
    fs.mkdirSync(paths.screenshotsDir, { recursive: true })
    fs.mkdirSync(paths.telemetryDir, { recursive: true })

    await performMockLogin(page, BASE_URL, 'PRIMARY_DAIRY_ADMIN')
    await page.waitForTimeout(800)

    const sidebarText = await page.locator('aside').innerText()
    const hasStoreProductsLink = (await page.locator('aside a[href="/dairy-store/products"]').count()) > 0
    const hasBuyersLink = (await page.locator('aside a[href="/customers/buyers"]').count()) > 0
    const hasOrdersLink = (await page.locator('aside a[href="/dairy-store/orders"]').count()) > 0
    const hasMilkSalesLink = (await page.locator('aside a[href="/milk-sales"]').count()) > 0

    await page.screenshot({ path: path.join(paths.screenshotsDir, '03-hasownshop-false-sidebar.png'), fullPage: true })

    // Direct URL access to /dairy-store/products when hasOwnShop=false
    await page.goto(`${BASE_URL}/dairy-store/products`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(600)
    const directStoreBody = await page.locator('main').innerText()
    await page.screenshot({ path: path.join(paths.screenshotsDir, '03-hasownshop-false-store-direct.png'), fullPage: true })

    // Fresh milk orders still accessible
    await page.goto(`${BASE_URL}/dairy-store/orders`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(600)
    const ordersBody = await page.locator('main').innerText()

    fs.writeFileSync(
      path.join(paths.telemetryDir, 'hasownshop-false.json'),
      JSON.stringify({
        hasStoreProductsLink,
        hasBuyersLink,
        hasOrdersLink,
        hasMilkSalesLink,
        directStoreShowsDisabledNotice: /disabled|own shop|not enabled|fresh milk/i.test(directStoreBody),
        ordersPageAccessible: /QA-ORD-001|Fresh Cow Milk|Orders/i.test(ordersBody),
        sidebarLen: sidebarText.length,
        blockedExternalUrls: rec.blockedExternalUrls,
      }, null, 2)
    )

    expect(hasStoreProductsLink).toBe(false)
    expect(hasBuyersLink).toBe(true)
    expect(hasOrdersLink).toBe(true)
    expect(hasMilkSalesLink).toBe(true)
  })

  test('hasOwnShop=true displays Dairy Store Products menu and loads products cleanly', async ({ page }) => {
    await attachFailClosedMockSandbox(page, { role: 'PRIMARY_DAIRY_ADMIN', hasOwnShop: true })
    await performMockLogin(page, BASE_URL, 'PRIMARY_DAIRY_ADMIN')
    await page.waitForTimeout(800)

    const hasStoreProductsLink = (await page.locator('aside a[href="/dairy-store/products"]').count()) > 0
    expect(hasStoreProductsLink).toBe(true)
    await page.goto(`${BASE_URL}/dairy-store/products`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(600)
    await expect(page.locator('main')).toContainText(/QA Pure Cow Ghee|Dairy Store|Products/i)
    await page.screenshot({ path: path.join(paths.screenshotsDir, '03-hasownshop-true-store.png'), fullPage: true })
  })

  test('Role matrix: Sidebar visibility & unauthorized direct route redirects', async ({ page }) => {
    test.setTimeout(120_000)
    const roles: TestRoleKey[] = [
      'DAIRY_ADMIN',
      'CENTER_MANAGER',
      'COLLECTION_OPERATOR',
      'ACCOUNTANT',
      'INVENTORY_MANAGER',
      'REGISTRATION_OFFICER',
      'FARMER_CUSTOMER',
    ]
    const results: Record<string, any> = {}

    for (const role of roles) {
      await page.unrouteAll({ behavior: 'ignoreErrors' })
      await page.evaluate(() => { sessionStorage.clear(); localStorage.clear() }).catch(() => null)
      await attachFailClosedMockSandbox(page, { role, hasOwnShop: true })
      await performMockLogin(page, BASE_URL, role)
      await page.waitForTimeout(600)

      const navHrefs = await page.locator('aside a[href]').evaluateAll((els) => els.map((e) => e.getAttribute('href')))
      const startUrl = new URL(page.url()).pathname

      // Test restricted route access
      await page.goto(`${BASE_URL}/staff`, { waitUntil: 'networkidle' })
      await page.waitForTimeout(400)
      const staffAttemptUrl = new URL(page.url()).pathname
      const staffBlockedText = /unauthorized|access denied|permission|restricted/i.test(await page.locator('body').innerText())

      await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' })
      await page.waitForTimeout(400)
      const dashboardAttemptUrl = new URL(page.url()).pathname

      results[role] = {
        startUrl,
        sidebarLinkCount: navHrefs.length,
        navHrefs,
        staffAttemptUrl,
        staffBlockedText,
        dashboardAttemptUrl,
      }
    }

    fs.mkdirSync(paths.telemetryDir, { recursive: true })
    fs.writeFileSync(path.join(paths.telemetryDir, 'role-matrix-runtime.json'), JSON.stringify(results, null, 2))

    // Farmer must never stay on /dashboard or /staff
    expect(results.FARMER_CUSTOMER.dashboardAttemptUrl).toMatch(/\/farmer\/home/)
    expect(results.FARMER_CUSTOMER.staffAttemptUrl).toMatch(/\/farmer\/home/)
  })
})
