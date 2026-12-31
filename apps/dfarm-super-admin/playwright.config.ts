import { defineConfig, devices } from 'playwright/test'
import { resolveArtifactPaths, resolvePlaywrightConfigSummary } from './e2e/helpers/qa-env'

const paths = resolveArtifactPaths()
const summary = resolvePlaywrightConfigSummary()
const browserChannel = (process.env.DFARM_QA_BROWSER_CHANNEL || 'chrome').trim()

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  outputDir: paths.testResultsDir,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  // Sequential execution prevents accidental rate-limit bursts or state collisions on live/shared backends.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: [
    ['list'],
    [
      'html',
      {
        outputFolder: paths.htmlReportDir,
        open: 'never',
      },
    ],
    [
      'json',
      {
        outputFile: `${paths.telemetryDir}/playwright-results.json`,
      },
    ],
  ],
  use: {
    baseURL: summary.baseUrl || undefined,
    headless: process.env.DFARM_QA_INTERACTIVE_LOGIN === 'true' ? false : true,
    // Security rule: never persist production auth state, traces, or videos containing tokens/OTPs/PII.
    trace: 'off',
    video: 'off',
    screenshot: 'only-on-failure',
    actionTimeout: 10_000,
    navigationTimeout: 20_000,
    ignoreHTTPSErrors: false,
  },
  projects: [
    {
      name: 'super-admin-desktop',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        channel: browserChannel === 'chromium' ? undefined : browserChannel,
      },
    },
  ],
})
