import path from 'node:path'
import { test as base, chromium, expect, type Browser, type BrowserContext, type Page } from 'playwright/test'
import {
  ensureArtifactDirs,
  formatSanitizedTargetBanner,
  resolveQaTargetConfig,
  type QaTargetConfig,
} from '../helpers/qa-env'
import { installNetworkSafetyGuard, type BlockedRequestRecord } from '../helpers/network-guard'
import { QaRunManifest } from '../helpers/qa-manifest'
import { SanitizedTelemetryCollector } from '../helpers/telemetry'
import { ActivationPage } from '../pages/ActivationPage'
import { AppShellPage } from '../pages/AppShellPage'
import { LoginPage } from '../pages/LoginPage'

export interface QaFixtures {
  qaConfig: QaTargetConfig
  qaManifest: QaRunManifest
  telemetry: SanitizedTelemetryCollector
  blockedRequests: BlockedRequestRecord[]
  guardedPage: Page
  authPage: Page
  loginPage: LoginPage
  activationPage: ActivationPage
  shellPage: AppShellPage
  captureSafeScreenshot: (page: Page, label: string) => Promise<string>
}

export const test = base.extend<QaFixtures>({
  qaConfig: async ({}, use, testInfo) => {
    const config = resolveQaTargetConfig()
    ensureArtifactDirs(config.artifactPaths)
    if (testInfo.repeatEachIndex === 0) {
      testInfo.annotations.push({
        type: 'qa-target',
        description: formatSanitizedTargetBanner(config),
      })
    }
    await use(config)
  },

  qaManifest: async ({ qaConfig }, use) => {
    const manifest = new QaRunManifest(qaConfig)
    await use(manifest)
    manifest.flush()
  },

  telemetry: async ({ qaConfig }, use, testInfo) => {
    const collector = new SanitizedTelemetryCollector(qaConfig)
    collector.setTestCaseId(testInfo.title)
    await use(collector)
  },

  blockedRequests: async ({ page, qaConfig }, use) => {
    const blocked = await installNetworkSafetyGuard(page, qaConfig)
    await use(blocked)
  },

  guardedPage: async ({ page, telemetry, blockedRequests }, use) => {
    void blockedRequests
    const detach = telemetry.attach(page)
    try {
      await use(page)
    } finally {
      detach()
    }
  },

  /**
   * Provides an authenticated Super Admin Page WITHOUT copying Chrome profiles,
   * exporting cookies/JWTs, persisting storageState, or automating OTP interception.
   *
   * Priority:
   * 1. Approved loopback CDP endpoint (`DFARM_QA_CDP_URL`) attached in memory.
   * 2. Explicit headed interactive login (`DFARM_QA_INTERACTIVE_LOGIN=true`) where
   *    a human completes OTP directly in the isolated browser window.
   * 3. Otherwise skips cleanly with an explicit BLOCKED reason.
   */
  authPage: async ({ qaConfig, telemetry }, use, testInfo) => {
    let cdpBrowser: Browser | null = null
    let isolatedContext: BrowserContext | null = null
    let isolatedBrowser: Browser | null = null
    let detach: (() => void) | null = null

    if (qaConfig.cdpUrl) {
      try {
        cdpBrowser = await chromium.connectOverCDP(qaConfig.cdpUrl, { timeout: 10_000 })
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        testInfo.skip(
          true,
          `BLOCKED – CDP endpoint unreachable (${qaConfig.cdpUrl}): ${message}`
        )
        return
      }

      const existingContexts = cdpBrowser.contexts()
      const context = existingContexts[0]
      if (!context) {
        testInfo.skip(true, 'BLOCKED – Attached CDP browser has no active context.')
        return
      }

      const existingPages = context.pages()
      const targetPage =
        existingPages.find((p) => p.url().startsWith(qaConfig.baseOrigin)) || existingPages[0]
      if (!targetPage) {
        testInfo.skip(true, 'BLOCKED – Attached CDP browser has no open Super Admin tab.')
        return
      }

      await installNetworkSafetyGuard(targetPage, qaConfig)
      detach = telemetry.attach(targetPage)
      try {
        await use(targetPage)
      } finally {
        detach()
        // Never close owner's tabs, never log out, and never persist storageState.
      }
      return
    }

    if (qaConfig.interactiveLogin) {
      isolatedBrowser = await chromium.launch({
        headless: false,
        channel:
          (process.env.DFARM_QA_BROWSER_CHANNEL || 'chrome').trim() === 'chromium'
            ? undefined
            : (process.env.DFARM_QA_BROWSER_CHANNEL || 'chrome').trim(),
      })
      isolatedContext = await isolatedBrowser.newContext({
        baseURL: qaConfig.baseOrigin,
        viewport: { width: 1440, height: 900 },
      })
      const page = await isolatedContext.newPage()
      await installNetworkSafetyGuard(page, qaConfig)
      detach = telemetry.attach(page)
      await page.goto('/login', { waitUntil: 'domcontentloaded' })
      // Wait up to 3 minutes for the human tester to complete OTP sign-in directly in the UI.
      await page.waitForURL((url) => url.pathname !== '/login', { timeout: 180_000 })
      try {
        await use(page)
      } finally {
        detach()
        await isolatedContext.close()
        await isolatedBrowser.close()
      }
      return
    }

    testInfo.skip(
      true,
      'BLOCKED – AUTHENTICATED BROWSER SESSION NOT AVAILABLE. Set DFARM_QA_CDP_URL (loopback remote-debugging Chrome) or DFARM_QA_INTERACTIVE_LOGIN=true (headed human OTP login).'
    )
  },

  loginPage: async ({ guardedPage }, use) => {
    await use(new LoginPage(guardedPage))
  },

  activationPage: async ({ guardedPage }, use) => {
    await use(new ActivationPage(guardedPage))
  },

  shellPage: async ({ authPage }, use) => {
    await use(new AppShellPage(authPage))
  },

  captureSafeScreenshot: async ({ qaConfig }, use) => {
    const capture = async (page: Page, label: string): Promise<string> => {
      const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)
      const filePath = path.join(
        qaConfig.artifactPaths.screenshotsDir,
        `${qaConfig.runId}_${safeLabel}.png`
      )
      await page.screenshot({ path: filePath, fullPage: true })
      return filePath
    }
    await use(capture)
  },
})

export { expect }
