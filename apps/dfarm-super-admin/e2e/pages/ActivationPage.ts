import { expect, type Locator, type Page } from 'playwright/test'

export class ActivationPage {
  readonly statusHeading: Locator
  readonly returnToLoginLink: Locator

  constructor(private readonly page: Page) {
    this.statusHeading = page.locator('h1, h2').first()
    this.returnToLoginLink = page.getByRole('link', { name: /login|console/i }).first()
  }

  async goto(query = ''): Promise<void> {
    await this.page.goto(`/activate${query}`, { waitUntil: 'domcontentloaded' })
    await expect(this.statusHeading).toBeVisible()
  }
}
