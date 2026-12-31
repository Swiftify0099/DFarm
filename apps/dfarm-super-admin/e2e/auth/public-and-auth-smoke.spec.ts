import { test, expect } from '../fixtures/qa-fixtures'
import { ALL_AUTHENTICATED_STATIC_ROUTES } from '../pages/route-registry'

test.describe('Public Routes & Unauthenticated Auth Smoke @smoke @auth', () => {
  test('SA-E2E-AUTH-001 renders /login without public signup controls', async ({
    guardedPage,
    loginPage,
    telemetry,
    captureSafeScreenshot,
  }) => {
    await loginPage.goto()
    await loginPage.assertPublicSignupAbsent()
    await expect(loginPage.restrictedGatewayBanner).toBeVisible()
    await expect(loginPage.mobileInput).toBeVisible()
    await expect(loginPage.sendOtpButton).toBeVisible()
    await expect(loginPage.privacyPolicyLink).toBeVisible()
    await captureSafeScreenshot(guardedPage, 'login-desktop')

    const pageErrors = telemetry.getErrors().filter((e) => e.kind === 'page_error')
    expect(pageErrors).toEqual([])
  })

  test('SA-E2E-AUTH-002 blocks empty mobile submission without sending OTP POST', async ({
    guardedPage,
    loginPage,
    blockedRequests,
  }) => {
    void guardedPage
    await loginPage.goto()
    await loginPage.sendOtpButton.click()
    await expect(loginPage.heading).toBeVisible()
    await expect(loginPage.otpInput).toHaveCount(0)
    const validity = await loginPage.mobileInput.evaluate(
      (el) => (el as HTMLInputElement).validity.valueMissing
    )
    expect(validity).toBe(true)
    expect(blockedRequests.filter((b) => b.reason === 'EXTERNAL_SIDE_EFFECT_BLOCK')).toHaveLength(0)
  })

  test('SA-E2E-AUTH-003 renders /privacy and /privacy-policy publicly', async ({
    guardedPage,
    telemetry,
  }) => {
    for (const path of ['/privacy', '/privacy-policy']) {
      await guardedPage.goto(path, { waitUntil: 'domcontentloaded' })
      await expect(guardedPage.getByRole('heading', { name: 'Privacy Policy' })).toBeVisible()
    }
    const pageErrors = telemetry.getErrors().filter((e) => e.kind === 'page_error')
    expect(pageErrors).toEqual([])
  })

  test('SA-E2E-AUTH-004 rejects /activate without token and with dairyCode-only query', async ({
    guardedPage,
    activationPage,
    blockedRequests,
  }) => {
    await activationPage.goto('')
    await expect(guardedPage.getByText(/invalid|missing|not found|required/i).first()).toBeVisible()

    await activationPage.goto('?dairyCode=DF-QA-0000')
    await expect(guardedPage.getByText(/invalid|missing|not found|required/i).first()).toBeVisible()
    // SA-RT-001 regression: missing token must short-circuit client-side without calling backend validate.
    expect(blockedRequests.filter((b) => b.endpoint.includes('/invitations/validate'))).toHaveLength(0)
  })

  test('SA-E2E-AUTH-005 redirects unauthenticated direct protected routes to /login', async ({
    guardedPage,
  }) => {
    for (const route of ALL_AUTHENTICATED_STATIC_ROUTES.slice(0, 6)) {
      await guardedPage.goto(route.path, { waitUntil: 'domcontentloaded' })
      await expect(guardedPage).toHaveURL(/\/login$/)
      await expect(guardedPage.getByRole('heading', { name: 'Platform Super Admin' })).toBeVisible()
    }
  })
})
