import { expect, type Locator, type Page } from 'playwright/test'

export class CreateDairyModalPage {
  readonly openButton: Locator
  readonly nextButton: Locator
  readonly backButton: Locator
  readonly submitButton: Locator
  readonly nameInput: Locator
  readonly businessPhoneInput: Locator
  readonly businessEmailInput: Locator
  readonly addressInput: Locator
  readonly districtInput: Locator
  readonly pincodeInput: Locator
  readonly adminNameInput: Locator
  readonly adminMobileInput: Locator

  constructor(private readonly page: Page) {
    this.openButton = page.getByRole('button', { name: 'Create New Dairy' })
    this.nextButton = page.getByRole('button', { name: 'Next: Assign Primary Admin' })
    this.backButton = page.getByRole('button', { name: 'Back' })
    this.submitButton = page.getByRole('button', { name: 'Provision Dairy & Dispatch Invite' })
    this.nameInput = page.getByPlaceholder('e.g. Sahyadri Valley Milk Co-op')
    this.businessPhoneInput = page.getByPlaceholder('e.g. 08027622345 or mobile')
    this.businessEmailInput = page.getByPlaceholder('e.g. admin@dairy.org')
    this.addressInput = page.getByPlaceholder('e.g. Survey No. 42, Main Chilling Road')
    this.districtInput = page.getByPlaceholder('e.g. Kolhapur')
    this.pincodeInput = page.getByPlaceholder('6-digit pin')
    this.adminNameInput = page.getByPlaceholder('e.g. Rajesh Patil')
    this.adminMobileInput = page.getByPlaceholder('10-digit mobile (e.g. 9822098765)')
  }

  async open(): Promise<void> {
    await expect(this.openButton).toBeVisible()
    await this.openButton.click()
    await expect(this.nameInput).toBeVisible()
  }

  async closeWithEscape(): Promise<void> {
    await this.page.keyboard.press('Escape')
  }

  async selectHasOwnShop(choice: 'YES' | 'NO'): Promise<void> {
    const label =
      choice === 'YES' ? /YES\s*–|YES -/i : /NO\s*–\s*DFarm Store Only|NO - DFarm Store Only/i
    await this.page.getByText(label).first().click()
  }
}
