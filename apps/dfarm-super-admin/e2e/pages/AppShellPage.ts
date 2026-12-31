import { expect, type Locator, type Page } from 'playwright/test'
import type { SuperAdminRouteMeta } from './route-registry'

export class AppShellPage {
  readonly sidebar: Locator
  readonly topbar: Locator
  readonly main: Locator
  readonly alertsBellLink: Locator
  readonly signOutButton: Locator

  constructor(private readonly page: Page) {
    this.sidebar = page.locator('aside').first()
    this.topbar = page.locator('header').first()
    this.main = page.locator('main').first()
    this.alertsBellLink = this.topbar.getByRole('link', { name: /Platform Alerts/i }).or(
      this.topbar.locator('a[href="/alerts"]')
    )
    this.signOutButton = page.getByRole('button', { name: 'Sign Out' })
  }

  async assertShellVisible(): Promise<void> {
    await expect(this.topbar).toBeVisible()
    await expect(this.main).toBeVisible()
  }

  async openSidebarRoute(route: SuperAdminRouteMeta): Promise<void> {
    if (!route.sidebarLabel) {
      await this.page.goto(route.path, { waitUntil: 'domcontentloaded' })
      return
    }
    const link = this.sidebar.getByRole('link', { name: new RegExp(route.sidebarLabel, 'i') }).first()
    await expect(link).toBeVisible()
    await link.click()
    await expect(this.page).toHaveURL(
      route.path === '/' ? /\/$/ : new RegExp(`${route.path.replace(/\//g, '\\/')}$`)
    )
  }

  async getHorizontalOverflowPx(): Promise<number> {
    return this.page.evaluate(() => {
      return Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
    })
  }

  async openMobileDrawer(): Promise<void> {
    const mobileToggle = this.topbar.locator('button').first()
    await expect(mobileToggle).toBeVisible()
    await mobileToggle.click()
    await expect(this.page.locator('aside').last()).toBeVisible()
  }
}
