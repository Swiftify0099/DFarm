import { test, expect } from '../fixtures/qa-fixtures'
import { installNetworkSafetyGuard } from '../helpers/network-guard'

test.describe('Session Protection & Reload Lifecycle @session @smoke', () => {
  test('SA-E2E-SES-001 keeps protected URLs blocked across multiple tabs when unauthenticated', async ({
    context,
    qaConfig,
  }) => {
    const tab1 = await context.newPage()
    const tab2 = await context.newPage()
    try {
      await installNetworkSafetyGuard(tab1, qaConfig)
      await installNetworkSafetyGuard(tab2, qaConfig)
      await tab1.goto(`${qaConfig.baseOrigin}/dairies`, { waitUntil: 'domcontentloaded' })
      await tab2.goto(`${qaConfig.baseOrigin}/audit`, { waitUntil: 'domcontentloaded' })
      await expect(tab1).toHaveURL(/\/login$/)
      await expect(tab2).toHaveURL(/\/login$/)
    } finally {
      await tab1.close()
      await tab2.close()
    }
  })

  test('SA-E2E-SES-002 preserves authenticated session across reload without logging out @authenticated', async ({
    authPage,
    shellPage,
  }) => {
    await authPage.goto('/', { waitUntil: 'domcontentloaded' })
    await shellPage.assertShellVisible()
    await authPage.reload({ waitUntil: 'domcontentloaded' })
    await expect(authPage).not.toHaveURL(/\/login$/)
    await shellPage.assertShellVisible()
  })
})
