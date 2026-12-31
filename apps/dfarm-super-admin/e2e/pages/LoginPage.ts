import { expect, type Locator, type Page } from 'playwright/test'

export class LoginPage {
  readonly heading: Locator
  readonly mobileInput: Locator
  readonly sendOtpButton: Locator
  readonly otpInput: Locator
  readonly verifyButton: Locator
  readonly privacyPolicyLink: Locator
  readonly restrictedGatewayBanner: Locator

  constructor(private readonly page: Page) {
    this.heading = page.getByRole('heading', { name: 'Platform Super Admin' })
    this.mobileInput = page.getByPlaceholder('Enter 10-digit mobile number')
    this.sendOtpButton = page.getByRole('button', { name: 'Send Verification OTP' })
    this.otpInput = page.getByPlaceholder('• • • • • •')
    this.verifyButton = page.getByRole('button', { name: 'Verify & Open Console' })
    this.privacyPolicyLink = page.getByRole('link', { name: 'Privacy Policy' })
    this.restrictedGatewayBanner = page.getByText(/Restricted Gateway:/i)
  }

  async goto(): Promise<void> {
    await this.page.goto('/login', { waitUntil: 'domcontentloaded' })
    await expect(this.heading).toBeVisible()
  }

  async assertPublicSignupAbsent(): Promise<void> {
    await expect(this.page.getByRole('link', { name: /sign up|register|create account/i })).toHaveCount(0)
    await expect(this.page.getByRole('button', { name: /sign up|register|create account/i })).toHaveCount(0)
  }
}
