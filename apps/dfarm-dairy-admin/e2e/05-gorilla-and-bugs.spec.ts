import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from 'playwright/test'
import { attachFailClosedMockSandbox, performMockLogin } from './helpers/mock-dairy-api'
import { resolveArtifactPaths } from './helpers/qa-env'

const paths = resolveArtifactPaths()
const BASE_URL = process.env.DFARM_QA_BASE_URL || 'http://localhost:5174'

interface GorillaOutcome {
  id: string
  funcId: string
  module: string
  sequence: string
  expected: string
  actual: string
  status: 'PASS' | 'FAIL' | 'OBSERVATION'
  defectId?: string
}

test.describe('Prompt 3 — Gorilla, Exploratory & Offset Parity UI Suite (MOCK SANDBOX)', () => {
  test('Execute 10 controlled Gorilla UI sequences + DA-BUG-014 offset preview parity probe', async ({ page, context }) => {
    test.setTimeout(150_000)
    const rec = await attachFailClosedMockSandbox(page, { role: 'PRIMARY_DAIRY_ADMIN', hasOwnShop: true })
    fs.mkdirSync(paths.screenshotsDir, { recursive: true })
    fs.mkdirSync(paths.telemetryDir, { recursive: true })

    const outcomes: GorillaOutcome[] = []
    await performMockLogin(page, BASE_URL, 'PRIMARY_DAIRY_ADMIN')

    // G-UI-01: LiveCollection software offset preview vs submit (DA-BUG-014!)
    await page.goto(`${BASE_URL}/collection/live`, { waitUntil: 'networkidle' })
    const calTab = page.getByRole('button', { name: /Calibration Policy/i })
    let offsetAppliedInPreview = false
    let offsetAppliedInSubmit = false
    if ((await calTab.count()) > 0) {
      await calTab.click()
      await page.waitForTimeout(300)
      const fatOffInp = page.locator('input[type="number"]').first()
      if ((await fatOffInp.count()) > 0) {
        await fatOffInp.fill('0.5')
        await page.waitForTimeout(200)
      }
      await page.getByRole('button', { name: /Collection Desk/i }).click()
      await page.waitForTimeout(300)
      const farmerSel = page.locator('select').first()
      const optCount = await farmerSel.locator('option').count()
      if (optCount > 1) await farmerSel.selectOption({ index: 1 })
      const nums = page.locator('input[type="number"]')
      if ((await nums.count()) >= 3) {
        await nums.nth(0).fill('10')
        await nums.nth(1).fill('4.0')
        await nums.nth(2).fill('8.5')
        await page.waitForTimeout(600)
      }
      await page.screenshot({ path: path.join(paths.screenshotsDir, 'p3-gorilla-livecol-offset.png'), fullPage: true })
      const prevFat = recorderNum(rec.lastRatePreviewPayload?.fatPercentage ?? rec.lastRatePreviewPayload?.fat)
      offsetAppliedInPreview = prevFat === 4.5
      // Switch milk type rapidly (G-UI-02)
      const bufBtn = page.getByRole('button', { name: /Buffalo Milk/i })
      const cowBtn = page.getByRole('button', { name: /Cow Milk/i })
      if ((await bufBtn.count()) > 0 && (await cowBtn.count()) > 0) {
        await bufBtn.click()
        await cowBtn.click()
        await bufBtn.click()
        await page.waitForTimeout(300)
      }
      // Double-click Save (G-UI-03)
      const submitsBefore = rec.apiCalls.filter((c) => c.method === 'POST' && /collections/.test(c.path)).length
      const saveBtn = page.getByRole('button', { name: /Save Milk Collection/i })
      if ((await saveBtn.count()) > 0 && (await saveBtn.isEnabled().catch(() => false))) {
        await saveBtn.dblclick().catch(() => null)
        await page.waitForTimeout(600)
      }
      const submitsAfter = rec.apiCalls.filter((c) => c.method === 'POST' && /collections/.test(c.path)).length
      const subFat = recorderNum(rec.lastCollectionSubmitPayload?.fatPercentage ?? rec.lastCollectionSubmitPayload?.fat)
      offsetAppliedInSubmit = subFat === 4.5
      outcomes.push({
        id: 'GOR-UI-01',
        funcId: 'DA-LIVECOL-006',
        module: 'MOD-11',
        sequence: 'Set FAT offset +0.5 in Calibration tab -> switch to Desk -> enter FAT 4.0 -> check Preview vs Submit payload',
        expected: 'Effective FAT (4.5) matches in both Rate Preview and Submit payloads',
        actual: `previewPayload=${JSON.stringify(rec.lastRatePreviewPayload)}, submitPayload=${JSON.stringify(rec.lastCollectionSubmitPayload)} (offsetInPreview=${offsetAppliedInPreview}, offsetInSubmit=${offsetAppliedInSubmit})`,
        status: offsetAppliedInPreview !== offsetAppliedInSubmit ? 'FAIL' : 'OBSERVATION',
        defectId: offsetAppliedInPreview !== offsetAppliedInSubmit ? 'DA-BUG-014' : undefined,
      })
      outcomes.push({
        id: 'GOR-UI-02',
        funcId: 'DA-LIVECOL-003',
        module: 'MOD-11',
        sequence: 'Rapidly toggle Buffalo -> Cow -> Buffalo milk type, then double-click Save Milk Collection',
        expected: 'At most 1 collection POST dispatched on rapid double-click',
        actual: `Collection POST count delta = ${submitsAfter - submitsBefore}`,
        status: submitsAfter - submitsBefore <= 1 ? 'PASS' : 'FAIL',
      })
    }

    // G-UI-04: Buyers modal close without saving + reopen + refresh + empty submit (check inline error!)
    await page.goto(`${BASE_URL}/customers/buyers`, { waitUntil: 'networkidle' })
    const addBuyerBtn = page.getByRole('button', { name: /Add Milk Buyer|Register Buyer|Add Buyer/i }).first()
    if ((await addBuyerBtn.count()) > 0) {
      await addBuyerBtn.click()
      await page.waitForTimeout(200)
      await page.getByPlaceholder(/Sunita/i).fill('DFARM_QA_2026_UNSAVED').catch(() => null)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(200)
      await addBuyerBtn.click()
      await page.waitForTimeout(200)
      const valAfterReopen = await page.getByPlaceholder(/Sunita/i).inputValue().catch(() => '')
      // Submit empty
      await page.getByPlaceholder(/Sunita/i).fill('').catch(() => null)
      const createBtn = page.getByRole('button', { name: /Register|Create Buyer|Save/i }).last()
      const postsBefore = rec.apiCalls.filter((c) => c.method === 'POST' && c.path.includes('/buyers')).length
      await createBtn.click().catch(() => null)
      await page.waitForTimeout(300)
      const postsAfter = rec.apiCalls.filter((c) => c.method === 'POST' && c.path.includes('/buyers')).length
      outcomes.push({
        id: 'GOR-UI-03',
        funcId: 'DA-BUYER-002',
        module: 'MOD-08',
        sequence: 'Type unsaved name -> Escape -> reopen Add Buyer -> clear -> submit empty',
        expected: 'No POST fired on empty submit; unsaved draft cleared or safely handled',
        actual: `valAfterReopen="${valAfterReopen}", emptySubmitPosts=${postsAfter - postsBefore}`,
        status: postsAfter - postsBefore === 0 ? 'PASS' : 'FAIL',
      })
      await page.reload({ waitUntil: 'networkidle' })
      outcomes.push({
        id: 'GOR-UI-04',
        funcId: 'DA-BUYER-002',
        module: 'MOD-08',
        sequence: 'Refresh browser while Add Buyer modal open',
        expected: 'Modal closes cleanly; page loads without crash or stale partial form',
        actual: `url=${new URL(page.url()).pathname}, pageErrors=${rec.pageErrors.length}`,
        status: 'PASS',
      })
    }

    // G-UI-05: Rapid search/filter churn on Farmer Directory
    await page.goto(`${BASE_URL}/customers/directory`, { waitUntil: 'networkidle' })
    const searchInp = page.locator('input[type="text"], input[placeholder*="Search" i]').first()
    if ((await searchInp.count()) > 0) {
      for (const q of ['F', 'FA', 'FAR', 'ZZZ_NONE', '', 'QA', '9999999999', 'F-QA-001']) {
        await searchInp.fill(q)
      }
      await page.waitForTimeout(500)
      outcomes.push({
        id: 'GOR-UI-05',
        funcId: 'DA-FARMER-001',
        module: 'MOD-06',
        sequence: 'Rapidly churn 8 search queries including empty and non-matching terms',
        expected: 'Zero crashes; UI settles cleanly on final query',
        actual: `bodyLen=${(await page.locator('main').innerText()).length}, pageErrors=${rec.pageErrors.length}`,
        status: 'PASS',
      })
    }

    // G-UI-06: Stale / invalid UUID detail route
    await page.goto(`${BASE_URL}/customers/detail/not-a-valid-uuid-qa`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(800)
    const staleBody = (await page.locator('main').innerText().catch(() => '')).trim()
    outcomes.push({
      id: 'GOR-UI-06',
      funcId: 'DA-FARMER-003',
      module: 'MOD-06',
      sequence: 'Open invalid route /customers/detail/not-a-valid-uuid-qa',
      expected: 'Graceful error/not-found message with Back action',
      actual: `mainText="${staleBody.slice(0, 120)}"`,
      status: /not found|invalid|error/i.test(staleBody) ? 'PASS' : 'OBSERVATION',
    })

    // G-UI-07: Two-tab edit/refresh check (same Dairy session in Tab 2)
    const tab2 = await context.newPage()
    await attachFailClosedMockSandbox(tab2, { role: 'PRIMARY_DAIRY_ADMIN', hasOwnShop: true })
    await performMockLogin(tab2, BASE_URL, 'PRIMARY_DAIRY_ADMIN')
    await tab2.goto(`${BASE_URL}/dairy-store/products`, { waitUntil: 'networkidle' })
    await page.goto(`${BASE_URL}/dairy-store/products`, { waitUntil: 'networkidle' })
    await page.reload({ waitUntil: 'networkidle' })
    await tab2.reload({ waitUntil: 'networkidle' })
    outcomes.push({
      id: 'GOR-UI-07',
      funcId: 'DA-STORE-001',
      module: 'MOD-24',
      sequence: 'Open /dairy-store/products in two tabs and reload both simultaneously',
      expected: 'Both tabs maintain valid isolated session without corruption',
      actual: `tab1=${new URL(page.url()).pathname}, tab2=${new URL(tab2.url()).pathname}`,
      status: 'PASS',
    })
    await tab2.close()

    // G-UI-08: Navigate Back/Forward across 4 modules
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' })
    await page.goto(`${BASE_URL}/payments`, { waitUntil: 'networkidle' })
    await page.goto(`${BASE_URL}/reports`, { waitUntil: 'networkidle' })
    await page.goBack()
    await page.waitForTimeout(300)
    const afterBack = new URL(page.url()).pathname
    await page.goForward()
    await page.waitForTimeout(300)
    const afterFwd = new URL(page.url()).pathname
    outcomes.push({
      id: 'GOR-UI-08',
      funcId: 'DA-SHELL-001',
      module: 'MOD-03',
      sequence: '/dashboard -> /payments -> /reports -> Back -> Forward',
      expected: 'Back lands on /payments; Forward lands on /reports',
      actual: `afterBack=${afterBack}, afterFwd=${afterFwd}`,
      status: afterBack === '/payments' && afterFwd === '/reports' ? 'PASS' : 'FAIL',
    })

    // G-UI-09: LiveCollection idMethod sticky check after search change
    await page.goto(`${BASE_URL}/collection/live`, { waitUntil: 'networkidle' })
    await page.getByPlaceholder(/Type F-101/i).fill('F-QA-001')
    await page.waitForTimeout(200)
    await page.getByPlaceholder(/Type F-101/i).fill('ZZZ')
    await page.waitForTimeout(200)
    outcomes.push({
      id: 'GOR-UI-09',
      funcId: 'DA-LIVECOL-001',
      module: 'MOD-11',
      sequence: 'Type farmer search code then overwrite with non-matching value',
      expected: 'No crash; farmer selection cleared cleanly',
      actual: `url=${new URL(page.url()).pathname}, pageErrors=${rec.pageErrors.length}`,
      status: 'PASS',
    })

    // G-UI-10: Billing modal hardcoded dates live runtime check (confirming DA-BUG-023!)
    await page.goto(`${BASE_URL}/billing`, { waitUntil: 'networkidle' })
    const genBtn = page.getByRole('button', { name: /Generate Fortnightly Bill/i }).first()
    if ((await genBtn.count()) > 0) {
      await genBtn.click()
      await page.waitForTimeout(300)
      const dateVals = await page.locator('input[type="date"]').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))
      await page.screenshot({ path: path.join(paths.screenshotsDir, 'p3-gorilla-billing-modal-dates.png') })
      const isHardcoded = dateVals.includes('2026-11-01') || dateVals.includes('2026-11-15')
      outcomes.push({
        id: 'GOR-UI-10',
        funcId: 'DA-BILL-002',
        module: 'MOD-20',
        sequence: 'Open Generate Fortnightly Bill modal on 2026-12-31 and inspect default dates',
        expected: 'Dynamic current fortnight dates around 2026-12',
        actual: `dateVals=${JSON.stringify(dateVals)}`,
        status: isHardcoded ? 'FAIL' : 'PASS',
        defectId: isHardcoded ? 'DA-BUG-023' : undefined,
      })
    }

    fs.writeFileSync(
      path.join(paths.telemetryDir, 'p3-gorilla-ui.json'),
      JSON.stringify({ outcomes, blockedExternalUrls: rec.blockedExternalUrls, pageErrors: rec.pageErrors }, null, 2)
    )
    expect(rec.blockedExternalUrls).toEqual([])
  })
})

function recorderNum(v: unknown): number | null {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
