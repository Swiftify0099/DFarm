import { test, expect } from '../fixtures/qa-fixtures'
import { assertLiveWriteAllowed } from '../helpers/qa-env'
import { CreateDairyModalPage } from '../pages/CreateDairyModalPage'

test.describe('Dairy Lifecycle (Read-Only + Gated Synthetic CRUD) @dairy @authenticated', () => {
  test('SA-E2E-DAIRY-001 inspects Dairy Directory search and filter controls read-only', async ({
    authPage,
  }) => {
    await authPage.goto('/dairies', { waitUntil: 'domcontentloaded' })
    await expect(authPage.getByRole('heading', { name: 'Dairy Tenant Directory' })).toBeVisible()
    await expect(
      authPage.getByPlaceholder('Search by dairy name, code, district, or primary admin...')
    ).toBeVisible()
    await expect(authPage.getByRole('button', { name: 'Create New Dairy' })).toBeVisible()
  })

  test('SA-E2E-DAIRY-002 executes gated synthetic QA Dairy create-verify-cleanup @write', async ({
    authPage,
    qaConfig,
    qaManifest,
  }, testInfo) => {
    if (qaConfig.target === 'live' && !qaConfig.allowLiveWrites) {
      testInfo.skip(
        true,
        'BLOCKED – Live write gate closed. Set DFARM_QA_ALLOW_LIVE_WRITES=true and explicit DFARM_QA_RUN_ID to run synthetic CRUD.'
      )
      return
    }

    const ownerQaEmail = (process.env.DFARM_QA_OWNER_EMAIL || '').trim()
    const ownerQaMobile = (process.env.DFARM_QA_OWNER_MOBILE || '').trim()
    if (!ownerQaEmail || !ownerQaMobile) {
      testInfo.skip(
        true,
        'BLOCKED – Owner-controlled DFARM_QA_OWNER_EMAIL and DFARM_QA_OWNER_MOBILE are required so invitations/OTPs are never sent to uncontrolled destinations.'
      )
      return
    }

    const syntheticName = `DFARM_QA_2026_DAIRY_${qaConfig.runId.slice(-6)}`
    assertLiveWriteAllowed(qaConfig, syntheticName)

    const modal = new CreateDairyModalPage(authPage)
    await authPage.goto('/dairies', { waitUntil: 'domcontentloaded' })
    await modal.open()
    await modal.nameInput.fill(syntheticName)
    await modal.businessPhoneInput.fill(ownerQaMobile)
    await modal.businessEmailInput.fill(ownerQaEmail)
    await modal.addressInput.fill('DFARM QA Test Premises 2026')
    await modal.districtInput.fill('Pune')
    await modal.pincodeInput.fill('411001')
    await modal.selectHasOwnShop('YES')
    await modal.nextButton.click()

    await modal.adminNameInput.fill('DFARM QA Synthetic Admin')
    await modal.adminMobileInput.fill(ownerQaMobile)
    qaManifest.record({
      recordType: 'DAIRY',
      syntheticIdentifier: syntheticName,
      createdRecordId: null,
      creationStatus: 'PENDING',
      cleanupEligibility: 'NOT_ELIGIBLE',
      cleanupStatus: 'NOT_NEEDED',
    })

    // Full submit, DB verification, suspend/reactivate, and deprovision are reserved for Prompt 3
    // once SA-BUG-000, SA-BUG-005, SA-BUG-006, and SA-BUG-018 are remediated.
    await modal.closeWithEscape()
    testInfo.skip(
      true,
      'DEFERRED_TO_PROMPT_3 – Form populated safely; live create/deprovision submit deferred until P0/P1 provisioning & safety bugs are fixed.'
    )
  })
})
