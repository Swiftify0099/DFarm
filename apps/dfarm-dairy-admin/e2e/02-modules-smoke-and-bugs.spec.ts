import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from 'playwright/test'
import { attachFailClosedMockSandbox, performMockLogin } from './helpers/mock-dairy-api'
import { resolveArtifactPaths } from './helpers/qa-env'

const paths = resolveArtifactPaths()
const BASE_URL = process.env.DFARM_QA_BASE_URL || 'http://localhost:5174'

interface ModuleProbe {
  route: string
  moduleCode: string
  title: string
  screenshot?: string
  rendered: boolean
  redirectedTo: string
  bodySnippet: string
  hasErrorBoundary: boolean
  unnamedButtons: number
  unlabeledInputs: number
  horizontalOverflow: boolean
  consoleErrorCount: number
  httpErrorCount: number
  findings: string[]
}

test.describe('All Authenticated Dairy Admin Modules Smoke & Known Defect Probes (MOCK SANDBOX)', () => {
  test('Walk all 32 authenticated routes as PRIMARY_DAIRY_ADMIN and record telemetry + defects', async ({ page }) => {
    test.setTimeout(180_000)
    const rec = await attachFailClosedMockSandbox(page, {
      role: 'PRIMARY_DAIRY_ADMIN',
      hasOwnShop: true,
      includeManyParticipationRows: 65,
    })
    fs.mkdirSync(paths.screenshotsDir, { recursive: true })
    fs.mkdirSync(paths.telemetryDir, { recursive: true })

    await performMockLogin(page, BASE_URL, 'PRIMARY_DAIRY_ADMIN')

    const routes: Array<[string, string, string, string?]> = [
      ['/dashboard', 'MOD-04', 'Dashboard', '02-dashboard.png'],
      ['/profile', 'MOD-05', 'Dairy Profile'],
      ['/customers/directory', 'MOD-06', 'Farmer Directory'],
      ['/customers/detail/00000000-0000-4000-8000-00000000f001', 'MOD-06', 'Customer Detail'],
      ['/customers/approvals', 'MOD-07', 'Pending Approvals'],
      ['/customers/buyers', 'MOD-08', 'Milk Buyers'],
      ['/biometrics/face-enrollment', 'MOD-09', 'Face Enrollment'],
      ['/rfid/cards', 'MOD-10', 'RFID Cards', '02-rfid-manage-bug.png'],
      ['/collection/live', 'MOD-11', 'Live Collection', '02-live-collection.png'],
      ['/collection/sessions', 'MOD-12', 'Collection Sessions'],
      ['/collection/register', 'MOD-13', 'Collection Register'],
      ['/quality/analytics', 'MOD-14', 'Quality Analytics (Hidden)', '02-quality-analytics-hidden.png'],
      ['/rate-charts', 'MOD-15', 'Rate Charts'],
      ['/milk-sales', 'MOD-16', 'Milk Sales & Tanks'],
      ['/advances', 'MOD-17', 'Advances'],
      ['/bonus', 'MOD-18', 'Annual Bonus'],
      ['/ledger', 'MOD-19', 'Customer Ledger'],
      ['/billing', 'MOD-20', 'Billing', '02-billing-hardcoded-dates.png'],
      ['/payments', 'MOD-21', 'Payment Register', '02-payments.png'],
      ['/cash-bank-book', 'MOD-22', 'Cash & Bank Book'],
      ['/feed/inventory', 'MOD-23', 'Feed Inventory'],
      ['/feed/sales', 'MOD-23', 'Feed Sales Alias'],
      ['/dairy-store/products', 'MOD-24', 'Dairy Store Products'],
      ['/dairy-store/orders', 'MOD-25', 'Buyer Orders'],
      ['/devices', 'MOD-26', 'Devices & Calibration'],
      ['/reports', 'MOD-27', 'Reports Hub'],
      ['/staff', 'MOD-28', 'Staff Management'],
      ['/hr/employees', 'MOD-29', 'HR Employees'],
      ['/hr/attendance', 'MOD-29', 'HR Attendance'],
      ['/hr/payroll', 'MOD-29', 'HR Payroll'],
      ['/audit', 'MOD-30', 'Audit Log', '02-audit-log.png'],
      ['/support', 'MOD-31', 'Support Helpdesk'],
    ]

    const probes: ModuleProbe[] = []

    for (const [route, moduleCode, title, shot] of routes) {
      const consoleBefore = rec.consoleErrors.length
      const apiBefore = rec.apiCalls.length
      const findings: string[] = []

      await page.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' }).catch(async () => {
        await page.waitForLoadState('domcontentloaded')
      })
      await page.waitForTimeout(500)

      const domStats = await page.evaluate(() => {
        const bodyText = (document.body.innerText || '').trim()
        const hasErrorBoundary = /something went wrong|unexpected error|error boundary/i.test(bodyText)
        const btns = Array.from(document.querySelectorAll('button'))
        const unnamedButtons = btns.filter((b) => {
          const text = (b.textContent || '').trim()
          const aria = (b.getAttribute('aria-label') || b.getAttribute('title') || '').trim()
          return !text && !aria && b.offsetParent !== null
        }).length
        const inputs = Array.from(document.querySelectorAll('input:not([type="hidden"]), select, textarea'))
        const unlabeledInputs = inputs.filter((el) => {
          if ((el as HTMLElement).offsetParent === null) return false
          const id = el.getAttribute('id')
          const aria = el.getAttribute('aria-label') || el.getAttribute('placeholder') || ''
          const wrappedByLabel = Boolean(el.closest('label'))
          const hasForLabel = Boolean(id && document.querySelector(`label[for="${CSS.escape(id)}"]`))
          return !aria && !wrappedByLabel && !hasForLabel
        }).length
        const horizontalOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
        return {
          bodyLen: bodyText.length,
          bodySnippet: bodyText.slice(0, 180).replace(/\s+/g, ' '),
          hasErrorBoundary,
          unnamedButtons,
          unlabeledInputs,
          horizontalOverflow,
        }
      })

      // Route-specific real defect assertions!
      if (route === '/rfid/cards') {
        const hasAssignBtn = (await page.getByRole('button', { name: /Assign Farmer Card|Assign Card/i }).count()) > 0
        const hasIssueDebitBtn = (await page.getByRole('button', { name: /Issue Dairy Debit Card/i }).count()) > 0
        if (!hasAssignBtn) findings.push('CONFIRMED BUG GAP-01: Assign Farmer RFID Card button HIDDEN for PRIMARY_DAIRY_ADMIN due to broken MANAGE_RFID permission check')
        if (!hasIssueDebitBtn) findings.push('CONFIRMED BUG GAP-01: Issue Dairy Debit Card button HIDDEN for PRIMARY_DAIRY_ADMIN due to broken MANAGE_RFID permission check')
      }

      if (route === '/quality/analytics') {
        const sidebarLinkExists = (await page.locator('aside a[href="/quality/analytics"]').count()) > 0
        if (!sidebarLinkExists) findings.push('CONFIRMED BUG GAP-03: /quality/analytics has NO sidebar navigation link')
      }

      if (route === '/billing') {
        const dateInputs = await page.locator('input[type="date"]').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))
        if (dateInputs.includes('2026-11-01') || dateInputs.includes('2026-11-15')) {
          findings.push(`CONFIRMED DEFECT: Billing default cycle dates hardcoded to ${dateInputs.join(' .. ')}`)
        }
      }

      if (route === '/dashboard') {
        const rowCount = await page.locator('table tbody tr').count()
        if (rowCount === 50) {
          findings.push('CONFIRMED DEFECT: Dashboard participation table capped at 50 rows despite 65 returned rows (no pagination)')
        }
      }

      if (route === '/audit') {
        const actionOptions = await page.locator('select').first().locator('option').allInnerTexts().catch(() => [])
        if (actionOptions.length > 0 && !actionOptions.some((o) => /BUYER|ADVANCE|BONUS|STORE/i.test(o))) {
          findings.push(`CONFIRMED DEFECT: Audit filter dropdown has hardcoded legacy options (${actionOptions.length} options), missing BUYER/ADVANCE/BONUS/STORE actions`)
        }
      }

      if (route === '/feed/sales') {
        const activeText = await page.locator('body').innerText()
        findings.push(/Feed Products|Add Feed Product|Catalog/i.test(activeText.slice(0, 600)) ? 'CONFIRMED DEFECT: /feed/sales alias opens FeedInventory on default Products tab' : 'Opened Feed Sales')
      }

      if (route === '/profile') {
        const hasOwnShopControl = await page.locator('body').innerText()
        if (!/hasOwnShop|Own Shop|Shop Enabled/i.test(hasOwnShopControl)) {
          findings.push('CONFIRMED GAP-02: DairyProfile has NO hasOwnShop visibility or toggle control')
        }
      }

      if (route === '/collection/sessions') {
        const hasOpenBtn = (await page.getByRole('button', { name: /Open Session|Start Session|New Session/i }).count()) > 0
        if (!hasOpenBtn) findings.push('CONFIRMED GAP-07: CollectionSessions has no manual Open Session button')
      }

      if (shot) {
        await page.screenshot({ path: path.join(paths.screenshotsDir, shot), fullPage: true })
      }

      const apiSlice = rec.apiCalls.slice(apiBefore)
      const httpErrorCount = apiSlice.filter((a) => a.status >= 400).length
      const consoleErrorCount = rec.consoleErrors.length - consoleBefore

      probes.push({
        route,
        moduleCode,
        title,
        screenshot: shot,
        rendered: domStats.bodyLen > 40,
        redirectedTo: new URL(page.url()).pathname,
        bodySnippet: domStats.bodySnippet,
        hasErrorBoundary: domStats.hasErrorBoundary,
        unnamedButtons: domStats.unnamedButtons,
        unlabeledInputs: domStats.unlabeledInputs,
        horizontalOverflow: domStats.horizontalOverflow,
        consoleErrorCount,
        httpErrorCount,
        findings,
      })

      expect.soft(domStats.bodyLen, `${route} should render content`).toBeGreaterThan(40)
      expect.soft(domStats.hasErrorBoundary, `${route} should not hit ErrorBoundary`).toBe(false)
    }

    fs.writeFileSync(path.join(paths.telemetryDir, 'module-probes.json'), JSON.stringify({ probes, totalApiCalls: rec.apiCalls.length, blockedExternalUrls: rec.blockedExternalUrls, pageErrors: rec.pageErrors, apiCalls: rec.apiCalls, consoleErrors: rec.consoleErrors }, null, 2))
    expect(rec.blockedExternalUrls).toEqual([])
  })

  test('Specific defect reproductions: CustomerDetail 404 spinner, Header 0-devices pill & empty notifications', async ({ page }) => {
    const rec = await attachFailClosedMockSandbox(page, {
      role: 'PRIMARY_DAIRY_ADMIN',
      zeroDevices: true,
      emptyNotifications: true,
      customer404: true,
    })
    fs.mkdirSync(paths.screenshotsDir, { recursive: true })

    await performMockLogin(page, BASE_URL, 'PRIMARY_DAIRY_ADMIN')

    // 1. Header 0-devices pill check
    const headerText = await page.locator('header').innerText()
    const saysAllSynced = /All Devices Synced|Synced/i.test(headerText)
    await page.screenshot({ path: path.join(paths.screenshotsDir, '02-header-zero-devices.png') })

    // 2. Empty notifications drawer check
    const bellBtn = page.locator('header button').filter({ has: page.locator('svg') }).nth(1)
    if ((await bellBtn.count()) > 0) {
      await bellBtn.click().catch(() => null)
      await page.waitForTimeout(300)
      await page.screenshot({ path: path.join(paths.screenshotsDir, '02-notifications-drawer-empty.png') })
    }

    // 3. CustomerDetail 404 infinite spinner check
    await page.goto(`${BASE_URL}/customers/detail/00000000-0000-4000-8000-00000000f001`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(1500)
    const detailText = await page.locator('main').innerText().catch(() => '')
    const hasSpinner = (await page.locator('main .animate-spin, main [role="status"]').count()) > 0
    await page.screenshot({ path: path.join(paths.screenshotsDir, '02-customer-detail-404.png'), fullPage: true })

    fs.writeFileSync(
      path.join(paths.telemetryDir, 'specific-defects.json'),
      JSON.stringify({
        headerSaysAllSyncedWhenZeroDevices: saysAllSynced,
        headerText: headerText.replace(/\s+/g, ' ').slice(0, 200),
        customerDetail404HasSpinnerAfter1500ms: hasSpinner,
        customerDetail404Text: detailText.replace(/\s+/g, ' ').slice(0, 200),
        consoleErrors: rec.consoleErrors,
      }, null, 2)
    )
    expect(rec.blockedExternalUrls).toEqual([])
  })
})
