import { test, expect } from '../fixtures/qa-fixtures'
import { HIDDEN_AUTHENTICATED_ROUTES, SIDEBAR_ROUTES } from '../pages/route-registry'

test.describe('Sidebar & Complete Route Smoke @smoke @nav @authenticated', () => {
  test('SA-E2E-NAV-001 visits all 17 sidebar menu entries and checks headings and errors', async ({
    authPage,
    shellPage,
    telemetry,
    captureSafeScreenshot,
  }) => {
    await shellPage.assertShellVisible()

    for (const route of SIDEBAR_ROUTES) {
      telemetry.setTestCaseId(`NAV:${route.id}:${route.path}`)
      await shellPage.openSidebarRoute(route)
      await expect(
        authPage.getByRole('heading', { name: route.expectedHeading, level: 1 })
      ).toBeVisible({ timeout: 15_000 })

      const overflowPx = await shellPage.getHorizontalOverflowPx()
      expect.soft(overflowPx, `Horizontal overflow on ${route.path}`).toBeLessThanOrEqual(2)
      await captureSafeScreenshot(authPage, `route_${route.id}`)
    }

    const fatalPageErrors = telemetry.getErrors().filter((e) => e.kind === 'page_error')
    expect(fatalPageErrors, 'Unhandled page errors across sidebar routes').toEqual([])
  })

  test('SA-E2E-NAV-002 visits hidden active routes (/alerts and /platform-access)', async ({
    authPage,
    shellPage,
    telemetry,
    captureSafeScreenshot,
  }) => {
    await shellPage.assertShellVisible()

    for (const route of HIDDEN_AUTHENTICATED_ROUTES) {
      telemetry.setTestCaseId(`NAV:${route.id}:${route.path}`)
      await authPage.goto(route.path, { waitUntil: 'domcontentloaded' })
      await expect(
        authPage.getByRole('heading', { name: route.expectedHeading, level: 1 })
      ).toBeVisible({ timeout: 15_000 })
      await captureSafeScreenshot(authPage, `route_${route.id}`)
    }

    const fatalPageErrors = telemetry.getErrors().filter((e) => e.kind === 'page_error')
    expect(fatalPageErrors).toEqual([])
  })

  test('SA-E2E-NAV-003 supports direct URL load, browser reload, and back navigation', async ({
    authPage,
    shellPage,
  }) => {
    await authPage.goto('/dairies', { waitUntil: 'domcontentloaded' })
    await expect(authPage.getByRole('heading', { name: 'Dairy Tenant Directory' })).toBeVisible()
    await authPage.reload({ waitUntil: 'domcontentloaded' })
    await expect(authPage.getByRole('heading', { name: 'Dairy Tenant Directory' })).toBeVisible()

    await authPage.goto('/settings', { waitUntil: 'domcontentloaded' })
    await expect(
      authPage.getByRole('heading', { name: 'Platform Configuration & Gateway Status' })
    ).toBeVisible()

    await authPage.goBack({ waitUntil: 'domcontentloaded' })
    await expect(authPage).toHaveURL(/\/dairies$/)
    await shellPage.assertShellVisible()
  })
})
