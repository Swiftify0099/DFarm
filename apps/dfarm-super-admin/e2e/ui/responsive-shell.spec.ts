import { test, expect } from '../fixtures/qa-fixtures'
import { VIEWPORT_PRESETS } from '../pages/route-registry'

test.describe('Responsive Layout & Visual Consistency @ui @smoke', () => {
  for (const vp of VIEWPORT_PRESETS) {
    test(`SA-E2E-UI-PUBLIC-${vp.name} renders /login and /privacy without horizontal overflow`, async ({
      guardedPage,
      loginPage,
      captureSafeScreenshot,
    }) => {
      await guardedPage.setViewportSize({ width: vp.width, height: vp.height })
      await loginPage.goto()

      const loginOverflow = await guardedPage.evaluate(() =>
        Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
      )
      expect(loginOverflow, `Horizontal overflow on /login at ${vp.name}`).toBeLessThanOrEqual(2)
      await captureSafeScreenshot(guardedPage, `login_${vp.name}`)

      await guardedPage.goto('/privacy', { waitUntil: 'domcontentloaded' })
      await expect(guardedPage.getByRole('heading', { name: 'Privacy Policy' })).toBeVisible()
      const privacyOverflow = await guardedPage.evaluate(() =>
        Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
      )
      expect(privacyOverflow, `Horizontal overflow on /privacy at ${vp.name}`).toBeLessThanOrEqual(2)
      await captureSafeScreenshot(guardedPage, `privacy_${vp.name}`)
    })
  }

  test('SA-E2E-UI-SHELL-RESPONSIVE checks Dashboard shell across 4 viewports @authenticated', async ({
    authPage,
    shellPage,
    captureSafeScreenshot,
  }) => {
    for (const vp of VIEWPORT_PRESETS) {
      await authPage.setViewportSize({ width: vp.width, height: vp.height })
      await authPage.goto('/', { waitUntil: 'domcontentloaded' })
      await shellPage.assertShellVisible()
      const overflowPx = await shellPage.getHorizontalOverflowPx()
      expect.soft(overflowPx, `Horizontal overflow on / at ${vp.name}`).toBeLessThanOrEqual(2)
      await captureSafeScreenshot(authPage, `dashboard_${vp.name}`)
    }
    await authPage.setViewportSize({ width: 390, height: 844 })
    await shellPage.openMobileDrawer()
    await captureSafeScreenshot(authPage, 'dashboard_mobile_drawer')
  })
})
