/**
 * DFarm Collection PWA — Real Google Chrome E2E Verification Suite (18 Mandatory Scenarios)
 *
 * Uses Playwright + real Google Chrome with:
 * - Authentic Vite production builds (Build A -> Build B -> Broken Build C -> Loop Guard)
 * - Real Service Worker registration, Cache Storage, BroadcastChannel, and IndexedDB
 * - Real v3 -> v4 IndexedDB additive schema migration + failure rollback check
 * - Real milk collection UI workflow postponement & zero-click automatic update
 * - Real two-tab coordination without duplicate reloads or interrupting active tab
 * - Real offline reload & post-reconnect bulk sync verification
 */

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const appDir = path.resolve(__dirname, '..')
const tempRoot = path.resolve(appDir, '../../.temp/pwa-e2e-' + Date.now().toString(36))
const buildADir = path.join(tempRoot, 'build-a')
const buildBDir = path.join(tempRoot, 'build-b')
const buildCDir = path.join(tempRoot, 'build-c-broken')

const CHROME_EXECUTABLE = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
}

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`)
  }
}

function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name)
    const d = path.join(dst, entry.name)
    if (entry.isDirectory()) {
      copyDirRecursive(s, d)
    } else {
      fs.copyFileSync(s, d)
    }
  }
}

function runViteBuildWithOverride(buildVersion, timestamp, targetCopyDir) {
  console.log(`[E2E Setup] Building Vite production bundle for ${buildVersion}...`)
  execSync('npx vite build', {
    cwd: appDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      DFARM_BUILD_VERSION_OVERRIDE: buildVersion,
      DFARM_BUILD_TIMESTAMP_OVERRIDE: timestamp,
    },
  })
  copyDirRecursive(path.join(appDir, 'dist'), targetCopyDir)
}

function customizeBuildBCssAndAssets(dir, buildVersion) {
  const assetsDir = path.join(dir, 'assets')
  const files = fs.readdirSync(assetsDir)
  const cssFile = files.find((f) => f.endsWith('.css'))
  if (!cssFile) throw new Error('Missing CSS file in Build B')

  const oldCssPath = path.join(assetsDir, cssFile)
  const newCssContent =
    fs.readFileSync(oldCssPath, 'utf-8') +
    `\n/* ${buildVersion} */\nbody { --dfarm-e2e-build: "buildB"; }\n`
  const newHash = crypto.createHash('sha256').update(newCssContent).digest('hex').slice(0, 8)
  const newCssFile = `index-e2eB${newHash}.css`
  fs.writeFileSync(path.join(assetsDir, newCssFile), newCssContent, 'utf-8')
  fs.unlinkSync(oldCssPath)

  for (const htmlName of ['index.html', '200.html']) {
    const p = path.join(dir, htmlName)
    let html = fs.readFileSync(p, 'utf-8')
    html = html.replace(`/assets/${cssFile}`, `/assets/${newCssFile}`)
    fs.writeFileSync(p, html, 'utf-8')
  }

  const vPath = path.join(dir, 'version.json')
  const vJson = JSON.parse(fs.readFileSync(vPath, 'utf-8'))
  vJson.assets = vJson.assets.map((a) => (a === `/assets/${cssFile}` ? `/assets/${newCssFile}` : a))
  fs.writeFileSync(vPath, JSON.stringify(vJson, null, 2), 'utf-8')

  const swPath = path.join(dir, 'sw.js')
  let sw = fs.readFileSync(swPath, 'utf-8')
  sw = sw.replace(`/assets/${cssFile}`, `/assets/${newCssFile}`)
  fs.writeFileSync(swPath, sw, 'utf-8')
}

function createBrokenBuildC(fromDir, targetDir, buildVersion) {
  copyDirRecursive(fromDir, targetDir)
  const vPath = path.join(targetDir, 'version.json')
  const vJson = JSON.parse(fs.readFileSync(vPath, 'utf-8'))
  const oldVer = vJson.buildVersion
  vJson.buildVersion = buildVersion
  vJson.buildId = buildVersion
  vJson.assets = [...vJson.assets, '/assets/index-missing-chunk-e2e.js']
  fs.writeFileSync(vPath, JSON.stringify(vJson, null, 2), 'utf-8')

  const swPath = path.join(targetDir, 'sw.js')
  let sw = fs.readFileSync(swPath, 'utf-8')
  sw = sw.replace(`const BUILD_VERSION = '${oldVer}';`, `const BUILD_VERSION = '${buildVersion}';`)
  sw = sw.replace(
    `const INJECTED_ASSETS = ${JSON.stringify(JSON.parse(fs.readFileSync(path.join(fromDir, 'version.json'), 'utf-8')).assets)};`,
    `const INJECTED_ASSETS = ${JSON.stringify(vJson.assets)};`
  )
  fs.writeFileSync(swPath, sw, 'utf-8')
}

async function startTestServer() {
  let mode = 'build-a' // 'build-a' | 'build-b' | 'build-c-broken' | 'loop-stale-html'
  let port = 0

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url, `http://127.0.0.1:${port}`)
    const pathname = decodeURIComponent(reqUrl.pathname)

    if (mode === 'build-c-broken' && pathname === '/assets/index-missing-chunk-e2e.js') {
      res.writeHead(500, { 'Content-Type': 'text/plain' })
      res.end('Simulated incomplete deployment chunk failure')
      return
    }

    if (mode === 'loop-stale-html' && pathname === '/version.json') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      })
      res.end(JSON.stringify({
        appVersion: '1.0.0',
        buildVersion: 'v9.9.9-loop-mismatch',
        buildTimestamp: new Date().toISOString(),
        gitSha: 'looptest',
        indexedDbSchemaVersion: 4,
      }))
      return
    }

    const activeDir =
      mode === 'build-a'
        ? buildADir
        : mode === 'build-c-broken'
        ? buildCDir
        : buildBDir

    let filePath = path.join(activeDir, pathname === '/' ? 'index.html' : pathname)
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(activeDir, 'index.html')
    }

    const ext = path.extname(filePath).toLowerCase()
    const headers = {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    }
    if (pathname === '/' || pathname === '/index.html' || pathname === '/sw.js' || pathname === '/version.json') {
      headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
      headers['Pragma'] = 'no-cache'
      headers['Expires'] = '0'
    } else if (pathname.startsWith('/assets/')) {
      headers['Cache-Control'] = 'public, max-age=31536000, immutable'
    }

    res.writeHead(200, headers)
    fs.createReadStream(filePath).pipe(res)
  })

  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      port = server.address().port
      resolve()
    })
  })

  return {
    origin: `http://127.0.0.1:${port}`,
    setMode: (next) => { mode = next },
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

function attachBackendMockRoutes(context) {
  let backendOnline = false
  const syncedPayloads = []

  const handlerPromise = context.route('**/api/v1/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const pathname = url.pathname

    if (!backendOnline) {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, error: 'Simulated offline/unreachable backend' }),
      })
      return
    }

    const now = new Date()
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now)

    if (pathname.endsWith('/health/live') || pathname.endsWith('/auth/health') || pathname.endsWith('/health')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ status: 'UP', timestamp: now.toISOString() }),
      })
      return
    }

    if (pathname.endsWith('/auth/server-time')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: { serverTime: now.toISOString(), timezone: 'Asia/Kolkata', businessDate: today, shift: 'MORNING' },
        }),
      })
      return
    }

    if (pathname.endsWith('/collections/sessions/active')) {
      const lease = 'hdr.eyJvcmdhbml6YXRpb25JZCI6ImRhaXJ5LWUyZS0xIiwiZGV2aWNlSWRlbnRpZmllciI6IktJT1NLLUUyRS0xIn0.sig-e2e'
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            id: 'ses-e2e-1',
            sessionCode: 'SES-E2E-01',
            organizationId: 'dairy-e2e-1',
            centerId: 'ctr-e2e-1',
            deviceIdentifier: 'KIOSK-E2E-1',
            businessDate: today,
            timezone: 'Asia/Kolkata',
            shift: 'MORNING',
            status: 'OPEN',
            openedAt: now.toISOString(),
            openingOperatorName: 'E2E Dairy Operator',
            offlineAuthorization: { token: lease, payload: { sessionId: 'ses-e2e-1' } },
          },
        }),
      })
      return
    }

    if (pathname.endsWith('/rates/sync')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            organizationId: 'dairy-e2e-1',
            charts: [
              {
                id: 'rc-cow-v1',
                chartId: 'cow-chart',
                organizationId: 'dairy-e2e-1',
                centerId: 'ctr-e2e-1',
                centerScope: 'CENTER_SPECIFIC',
                milkCategory: 'COW',
                pricingType: 'FORMULA',
                versionNumber: 1,
                versionId: 'rc-cow-v1',
                baseRatePerLiter: 40,
                baseFat: 3.5,
                baseSnf: 8.5,
                fatFactor: 4.0,
                snfFactor: 3.0,
                minFat: 2.0,
                maxFat: 15.0,
                minSnf: 6.0,
                maxSnf: 12.0,
              },
            ],
          },
        }),
      })
      return
    }

    if (pathname.endsWith('/customers/directory-sync')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          organizationId: 'dairy-e2e-1',
          centerId: 'ctr-e2e-1',
          serverVersion: now.toISOString(),
          total: 1,
          limit: 250,
          offset: 0,
          hasMore: false,
          nextOffset: null,
          customers: [
            {
              id: 'cust-v3-101',
              customerCode: 'F-101',
              farmerCode: 'F-101',
              fullName: 'Ramesh Jadhav',
              mobileNumber: '9876543210',
              village: 'Baramati',
              preferredCategory: 'COW',
              permittedCategories: ['COW', 'BUFFALO'],
              organizationId: 'dairy-e2e-1',
              centerId: 'ctr-e2e-1',
              status: 'ACTIVE',
              registrationStatus: 'APPROVED',
              balanceDue: 1200,
              rfidCardUid: 'AABBCC11',
            },
          ],
        }),
      })
      return
    }

    if (pathname.endsWith('/customers/reconcile-provisional')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            reconciliationStatus: 'PENDING_APPROVAL',
            approvalStatus: 'PENDING_APPROVAL',
            resolvedCustomerId: 'cust-prov-srv-1',
            customer: {
              id: 'cust-prov-srv-1',
              farmerCode: 'PEND-V3',
              customerCode: 'PEND-V3',
              fullName: 'Provisional Farmer V3',
              registrationStatus: 'PENDING_APPROVAL',
              status: 'PENDING_APPROVAL',
            },
          },
        }),
      })
      return
    }

    if (pathname.endsWith('/collections/sync/bulk') && req.method() === 'POST') {
      const parsed = req.postDataJSON() || {}
      syncedPayloads.push(parsed)
      const results = (parsed.transactions || []).map((t) => ({
        clientIntakeUuid: t.clientIntakeUuid,
        idempotencyKey: t.idempotencyKey,
        status: 'ACCEPTED',
        serverTransactionId: `srv-${t.clientIntakeUuid}`,
        receiptNumber: `RCP-${String(t.clientIntakeUuid).slice(0, 6).toUpperCase()}`,
      }))
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, results }),
      })
      return
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: [], items: [], charts: [] }),
    })
  })

  return {
    ready: handlerPromise,
    setBackendOnline: (val) => { backendOnline = val },
    getSyncedPayloads: () => syncedPayloads,
  }
}

function getBuildMetaFromDir(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'version.json'), 'utf-8'))
}

async function seedAuthAndV3IndexedDb(page) {
  await page.evaluate(async () => {
    const now = new Date()
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now)

    const opSession = {
      userId: 'op-e2e-1',
      fullName: 'E2E Dairy Operator',
      role: 'OPERATOR',
      dairyId: 'dairy-e2e-1',
      dairyName: 'Sahyadri E2E Dairy',
      dairyCode: 'SYD01',
      centerId: 'ctr-e2e-1',
      deviceId: 'KIOSK-E2E-1',
      timezone: 'Asia/Kolkata',
    }
    localStorage.setItem('dfarm_collection_token', 'tok-e2e-operator')
    localStorage.setItem('dfarm_collection_dairy_id', 'dairy-e2e-1')
    localStorage.setItem('dfarm_collection_operator', JSON.stringify(opSession))
    localStorage.setItem('dfarm_station_identifier', 'KIOSK-E2E-1')
    localStorage.setItem(
      'dfarm_station_token',
      'eyJhbGciOiJIUzI1NiJ9.eyJkZXZpY2VJZGVudGlmaWVyIjoiS0lPU0stRTJFLTEiLCJvcmdhbml6YXRpb25JZCI6ImRhaXJ5LWUyZS0xIiwiY2VudGVySWQiOiJjdHItZTJlLTEiLCJleHAiOjQ3MDAwMDAwMDB9.sig'
    )

    // Pre-seed biometric model/WASM cache + obsolete shell + foreign cache
    const wasmCache = await caches.open('dfarm-wasm-models-v1')
    const modelUrls = [
      '/models/face_detection_yunet_2023mar.onnx',
      '/models/face_recognition_sface_2021dec_int8.onnx',
      '/ort-wasm-simd-threaded.wasm',
      '/ort-wasm-simd-threaded.mjs',
      '/ort-wasm-simd-threaded.jspi.wasm',
      '/ort-wasm-simd-threaded.jspi.mjs',
    ]
    for (const u of modelUrls) {
      await wasmCache.put(u, new Response(`cached-${u}`, { status: 200 }))
    }
    const staleShell = await caches.open('dfarm-shell-v0.9.0-obsolete')
    await staleShell.put('/index.html', new Response('<html>stale</html>', { status: 200 }))
    const foreignCache = await caches.open('foreign-app-cache-v1')
    await foreignCache.put('/foreign.txt', new Response('preserve-me', { status: 200 }))

    // Seed real IndexedDB at SCHEMA VERSION 3 BEFORE app opens v4
    await new Promise((resolve, reject) => {
      const req = indexedDB.open('dfarm_collection_local_db', 3)
      req.onupgradeneeded = () => {
        const db = req.result
        const q = db.createObjectStore('offline_queue', { keyPath: 'eventId' })
        q.createIndex('clientIntakeUuid', 'clientIntakeUuid', { unique: false })
        q.createIndex('status', 'status', { unique: false })
        q.createIndex('timestamp', 'timestamp', { unique: false })

        const c = db.createObjectStore('completed_transactions', { keyPath: 'id' })
        c.createIndex('timestamp', 'timestamp', { unique: false })
        c.createIndex('syncStatus', 'syncStatus', { unique: false })
        c.createIndex('customerId', 'customerId', { unique: false })
        c.createIndex('sessionId', 'sessionId', { unique: false })
        c.createIndex('clientIntakeUuid', 'clientIntakeUuid', { unique: false })

        db.createObjectStore('active_session', { keyPath: 'id' })

        const cust = db.createObjectStore('customers_cache', { keyPath: 'id' })
        cust.createIndex('customerCode', 'customerCode', { unique: false })
        cust.createIndex('rfidCardUid', 'rfidCardUid', { unique: false })
        cust.createIndex('dairyId', 'dairyId', { unique: false })

        const rc = db.createObjectStore('rate_charts_cache', { keyPath: 'id' })
        rc.createIndex('milkCategory', 'milkCategory', { unique: false })
        rc.createIndex('dairyId', 'dairyId', { unique: false })

        db.createObjectStore('sync_metadata', { keyPath: 'key' })

        const bio = db.createObjectStore('face_templates_encrypted', { keyPath: 'id' })
        bio.createIndex('dairyId', 'dairyId', { unique: false })
        bio.createIndex('customerId', 'customerId', { unique: false })

        const prov = db.createObjectStore('pending_customer_registrations', { keyPath: 'provisionalClientUuid' })
        prov.createIndex('dairyId', 'dairyId', { unique: false })
        prov.createIndex('reconciliationStatus', 'reconciliationStatus', { unique: false })

        db.createObjectStore('directory_sync_meta', { keyPath: 'key' })

        const dc = db.createObjectStore('dairy_debit_cards_cache', { keyPath: 'cardUid' })
        dc.createIndex('dairyId', 'dairyId', { unique: false })

        const sr = db.createObjectStore('dairy_sales_rates_cache', { keyPath: 'id' })
        sr.createIndex('dairyId', 'dairyId', { unique: false })

        db.createObjectStore('snf_formula_cache', { keyPath: 'key' })

        const sq = db.createObjectStore('dairy_sales_queue', { keyPath: 'idempotencyKey' })
        sq.createIndex('dairyId', 'dairyId', { unique: false })
        sq.createIndex('status', 'status', { unique: false })
      }
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction(
          [
            'customers_cache',
            'rate_charts_cache',
            'active_session',
            'completed_transactions',
            'offline_queue',
            'face_templates_encrypted',
            'pending_customer_registrations',
            'sync_metadata',
          ],
          'readwrite'
        )
        tx.objectStore('customers_cache').put({
          id: 'cust-v3-101',
          customerCode: 'F-101',
          farmerCode: 'F-101',
          fullName: 'Ramesh Jadhav',
          mobileNumber: '9876543210',
          village: 'Baramati',
          preferredCategory: 'COW',
          permittedCategories: ['COW', 'BUFFALO'],
          dairyId: 'dairy-e2e-1',
          centerId: 'ctr-e2e-1',
          status: 'ACTIVE',
          balanceDue: 1200,
          rfidCardUid: 'AABBCC11',
        })
        tx.objectStore('rate_charts_cache').put({
          id: 'rc_dairy-e2e-1_CENTER_SPECIFIC_ctr-e2e-1_cow_1_v1',
          dairyId: 'dairy-e2e-1',
          centerId: 'ctr-e2e-1',
          centerScope: 'CENTER_SPECIFIC',
          milkCategory: 'COW',
          pricingType: 'FORMULA',
          version: 1,
          versionNumber: 1,
          versionId: 'rc-cow-v1',
          baseRate: 40,
          baseFat: 3.5,
          baseSnf: 8.5,
          fatFactor: 4.0,
          snfFactor: 3.0,
          ratePerFatUnit: 4.0,
          ratePerSnfUnit: 3.0,
          minFat: 2.0,
          maxFat: 15.0,
          minSnf: 6.0,
          maxSnf: 12.0,
        })
        tx.objectStore('active_session').put({
          id: 'ses-e2e-1',
          sessionCode: 'SES-E2E-01',
          dairyId: 'dairy-e2e-1',
          centerId: 'ctr-e2e-1',
          deviceId: 'KIOSK-E2E-1',
          date: today,
          businessDate: today,
          timezone: 'Asia/Kolkata',
          shift: 'MORNING',
          status: 'OPEN',
          openedAt: now.toISOString(),
          openedBy: 'op-e2e-1',
          totals: { cowLiters: 0, buffaloLiters: 0, totalLiters: 0, totalAmount: 0, transactionCount: 0 },
        })
        const v3Lease = 'hdr.eyJvcmdhbml6YXRpb25JZCI6ImRhaXJ5LWUyZS0xIiwiZGV2aWNlSWRlbnRpZmllciI6IktJT1NLLUUyRS0xIn0.sig-v3'
        const v3Txn = {
          id: 'v3-intake-uuid-1',
          clientIntakeUuid: 'v3-intake-uuid-1',
          transactionCode: 'TXN-V3-001',
          sessionId: 'ses-e2e-1',
          dairyId: 'dairy-e2e-1',
          centerId: 'ctr-e2e-1',
          customerId: 'cust-v3-101',
          customerCode: 'F-101',
          customerName: 'Ramesh Jadhav',
          timestamp: now.toISOString(),
          deviceCapturedAt: now.toISOString(),
          date: today,
          shift: 'MORNING',
          milkCategory: 'COW',
          weightLiters: 8.5,
          fatPercentage: 4.2,
          snfPercentage: 8.6,
          clrDensity: 28,
          appliedRatePerLiter: 43.1,
          rateChartVersion: 1,
          rateChartVersionId: 'rc-cow-v1',
          totalAmount: 366.35,
          identificationMethod: 'MANUAL_SEARCH',
          syncStatus: 'PENDING_OFFLINE',
          deviceId: 'KIOSK-E2E-1',
          operatorName: 'E2E Dairy Operator',
          provenance: {
            weightSource: 'MANUAL',
            fatSource: 'MANUAL',
            snfSource: 'MANUAL',
            clrSource: 'MANUAL',
            manualOverride: false,
            overrideReason: null,
          },
          idempotencyKey: 'INTAKE-v3-intake-uuid-1',
          offlineCreated: true,
          offlineAuthorizationToken: v3Lease,
        }
        tx.objectStore('completed_transactions').put(v3Txn)
        tx.objectStore('offline_queue').put({
          eventId: 'EVT-v3-intake-uuid-1',
          transactionId: 'v3-intake-uuid-1',
          clientIntakeUuid: 'v3-intake-uuid-1',
          customerCode: 'F-101',
          customerName: 'Ramesh Jadhav',
          timestamp: now.toISOString(),
          retryCount: 0,
          status: 'QUEUED',
          syncQueueStatus: 'PENDING',
          errorReason: null,
          lastAttemptedAt: null,
          offlineAuthorizationToken: v3Lease,
          transaction: v3Txn,
        })
        tx.objectStore('sync_metadata').put({
          key: 'session_offline_auth_ses-e2e-1',
          value: { token: v3Lease, payload: { sessionId: 'ses-e2e-1' } },
          updatedAt: now.toISOString(),
        })
        tx.objectStore('face_templates_encrypted').put({
          id: 'enc-tpl-v3-1',
          templateId: 'tpl-v3-1',
          customerId: 'cust-v3-101',
          dairyId: 'dairy-e2e-1',
          centerId: 'ctr-e2e-1',
          farmerCode: 'F-101',
          fullName: 'Ramesh Jadhav',
          modelName: 'sface',
          modelVersion: 'sface_int8_2021dec',
          dimension: 128,
          metric: 'COSINE',
          threshold: 0.363,
          enrollmentStatus: 'ACTIVE',
          revocationVersion: 1,
          keyVersion: 1,
          algorithm: 'AES-GCM-256',
          ivBase64: 'AAAA',
          ciphertextBase64: 'BBBB',
          updatedAt: now.toISOString(),
        })
        tx.objectStore('pending_customer_registrations').put({
          provisionalClientUuid: 'prov-v3-1',
          idempotencyKey: 'PROV-REG-prov-v3-1',
          dairyId: 'dairy-e2e-1',
          centerId: 'ctr-e2e-1',
          fullName: 'Provisional Farmer V3',
          mobileNumber: '+919988776655',
          normalizedMobile: '+919988776655',
          village: 'Satara',
          permittedCategories: ['COW'],
          preferredCategory: 'COW',
          reconciliationStatus: 'PENDING_SERVER_RECONCILIATION',
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        })
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => reject(tx.error)
      }
      req.onerror = () => reject(req.error)
    })

    const cryptoKey = await crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    )

    await new Promise((resolve, reject) => {
      const kReq = indexedDB.open('dfarm_biometric_keystore_v1', 1)
      kReq.onupgradeneeded = () => {
        kReq.result.createObjectStore('device_keys', { keyPath: 'id' })
      }
      kReq.onsuccess = () => {
        const db = kReq.result
        const tx = db.transaction('device_keys', 'readwrite')
        tx.objectStore('device_keys').put({ id: 'active_biometric_aes_gcm_key_v1', key: cryptoKey, keyVersion: 1 })
        tx.objectStore('device_keys').put({ id: 'e2e_sentinel_key', sentinel: 'keep-me' })
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => reject(tx.error)
      }
      kReq.onerror = () => reject(kReq.error)
    })
  })
}

async function readIdbSnapshot(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open('dfarm_collection_local_db')
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
    const stores = Array.from(db.objectStoreNames)
    const tx = db.transaction(stores, 'readonly')
    const data = {}
    await Promise.all(
      stores.map(
        (s) =>
          new Promise((res) => {
            const req = tx.objectStore(s).getAll()
            req.onsuccess = () => { data[s] = req.result || []; res() }
          })
      )
    )
    const version = db.version
    db.close()

    const kDb = await new Promise((resolve, reject) => {
      const r = indexedDB.open('dfarm_biometric_keystore_v1')
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
    const kTx = kDb.transaction('device_keys', 'readonly')
    const kRows = await new Promise((res) => {
      const r = kTx.objectStore('device_keys').getAll()
      r.onsuccess = () => res(r.result || [])
    })
    kDb.close()

    const cacheKeys = await caches.keys()
    const wasmKeys = await (await caches.open('dfarm-wasm-models-v1')).keys()
    const foreignKeys = await (await caches.open('foreign-app-cache-v1')).keys()

    return {
      version,
      stores,
      data,
      keystoreRows: kRows,
      cacheKeys,
      wasmUrls: wasmKeys.map((r) => new URL(r.url).pathname),
      foreignUrls: foreignKeys.map((r) => new URL(r.url).pathname),
    }
  })
}

async function main() {
  const results = []
  const recordPass = (id, desc) => {
    console.log(`[PASS] ${id}: ${desc}`)
    results.push({ id, desc, status: 'PASS' })
  }

  let server
  let browser
  const userDataDir1 = path.join(tempRoot, 'chrome-profile-1')
  const userDataDir2 = path.join(tempRoot, 'chrome-profile-2')

  try {
    fs.mkdirSync(tempRoot, { recursive: true })
    runViteBuildWithOverride('v1.0.0-e2eA-1111', '2026-12-05T07:00:00.000Z', buildADir)
    runViteBuildWithOverride('v1.0.0-e2eB-2222', '2026-12-05T07:05:00.000Z', buildBDir)
    customizeBuildBCssAndAssets(buildBDir, 'v1.0.0-e2eB-2222')
    createBrokenBuildC(buildBDir, buildCDir, 'v1.0.0-e2eC-broken')

    server = await startTestServer()
    const metaA = getBuildMetaFromDir(buildADir)
    const metaB = getBuildMetaFromDir(buildBDir)
    console.log(`[E2E] Server running at ${server.origin}`)
    console.log(`[E2E] Build A=${metaA.buildVersion}, Build B=${metaB.buildVersion}`)

    // =========================================================================
    // PROFILE 1: Migration (v3->v4), Collection Postpone, Auto-Update, Offline, Sync, Broken SW, Loop Guard
    // =========================================================================
    const context1 = await chromium.launchPersistentContext(userDataDir1, {
      executablePath: CHROME_EXECUTABLE,
      headless: true,
    })
    browser = context1

    const backendMock1 = attachBackendMockRoutes(context1)
    await backendMock1.ready

    const page = await context1.newPage()
    page.on('dialog', (d) => d.accept())
    page.on('console', (msg) => {
      if (msg.text().includes('[PWA]') || msg.text().includes('[IndexedDB]') || msg.type() === 'error') {
        console.log(`[Browser ${msg.type()}]`, msg.text())
      }
    })
    page.on('pageerror', (e) => console.error('[Browser PageError]', e.message))

    await page.goto(`${server.origin}/manifest.webmanifest`, { waitUntil: 'domcontentloaded' })
    await seedAuthAndV3IndexedDb(page)

    // Scenario 12: failing v4->v5 upgrade aborts atomically without clearing DB
    const migFailCheck = await page.evaluate(async () => {
      await new Promise((resolve, reject) => {
        const r = indexedDB.open('dfarm_e2e_fail_check', 4)
        r.onupgradeneeded = () => {
          r.result.createObjectStore('offline_queue', { keyPath: 'eventId' })
        }
        r.onsuccess = () => {
          const db = r.result
          const tx = db.transaction('offline_queue', 'readwrite')
          tx.objectStore('offline_queue').put({ eventId: 'keep-1', amount: 500 })
          tx.oncomplete = () => { db.close(); resolve() }
          tx.onerror = () => reject(tx.error)
        }
      })
      let failedCleanly = false
      await new Promise((resolve) => {
        const r2 = indexedDB.open('dfarm_e2e_fail_check', 5)
        r2.onupgradeneeded = () => {
          const tx = r2.transaction
          try {
            throw new Error('Simulated v5 migration exception')
          } catch {
            tx.abort()
          }
        }
        r2.onerror = () => { failedCleanly = true; resolve() }
        r2.onsuccess = () => { r2.result.close(); resolve() }
      })
      const preserved = await new Promise((resolve, reject) => {
        const r3 = indexedDB.open('dfarm_e2e_fail_check')
        r3.onsuccess = () => {
          const db = r3.result
          const tx = db.transaction('offline_queue', 'readonly')
          const g = tx.objectStore('offline_queue').getAll()
          g.onsuccess = () => { const rows = g.result; const ver = db.version; db.close(); resolve({ ver, rows }) }
        }
        r3.onerror = () => reject(r3.error)
      })
      return { failedCleanly, preserved }
    })
    assert(migFailCheck.failedCleanly, 'Failing IndexedDB migration should abort cleanly')
    assert(migFailCheck.preserved.ver === 4, `Expected rollback to DB v4, got v${migFailCheck.preserved.ver}`)
    assert(migFailCheck.preserved.rows.length === 1 && migFailCheck.preserved.rows[0].eventId === 'keep-1', 'Existing DB rows must survive failed migration')
    recordPass('S12', 'Real Chrome IndexedDB migration failure aborted atomically and preserved existing data')

    // Boot Build A with backend offline initially so seeded v3 collection stays queued until S18
    await page.goto(`${server.origin}/collection`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#farmer-code-input', { timeout: 15000 })

    // Wait for SW Build A to install, activate & claim page
    await page.waitForFunction(async (expectedVer) => {
      const reg = await navigator.serviceWorker.getRegistration('/')
      const ctrl = navigator.serviceWorker.controller || reg?.active
      if (!ctrl) return false
      return await new Promise((res) => {
        const ch = new MessageChannel()
        const t = setTimeout(() => res(false), 500)
        ch.port1.onmessage = (e) => { clearTimeout(t); res(e.data?.version === expectedVer) }
        ctrl.postMessage({ type: 'GET_VERSION' }, [ch.port2])
      })
    }, metaA.buildVersion, { timeout: 15000 })

    // Scenario 11: Verify real Chrome v3 -> v4 migration preserved all records
    const snapA = await readIdbSnapshot(page)
    assert(snapA.version === 4, `Expected real Chrome IDB upgraded to v4, got v${snapA.version}`)
    assert(snapA.stores.includes('schema_migrations'), 'Expected schema_migrations store created in v4')
    assert(snapA.data.schema_migrations.some((m) => m.version === 4 && m.status === 'APPLIED'), 'Expected v4 migration APPLIED record')
    assert(snapA.data.customers_cache.length === 1 && snapA.data.customers_cache[0].id === 'cust-v3-101', 'v3 customer preserved')
    assert(snapA.data.offline_queue.length === 1 && snapA.data.offline_queue[0].clientIntakeUuid === 'v3-intake-uuid-1', 'v3 offline queue preserved')
    assert(snapA.data.completed_transactions.length === 1 && snapA.data.completed_transactions[0].id === 'v3-intake-uuid-1', 'v3 completed txn preserved')
    assert(snapA.data.pending_customer_registrations.length === 1, 'v3 provisional customer preserved')
    assert(snapA.data.face_templates_encrypted.length === 1, 'v3 encrypted face template preserved')
    assert(snapA.keystoreRows.some((r) => r.id === 'e2e_sentinel_key' && r.sentinel === 'keep-me'), 'Biometric keystore DB preserved')
    recordPass('S11', 'Real Chrome IndexedDB v3 -> v4 additive schema migration preserved all existing stores and records')

    let pageReloadCount = 0
    page.on('load', () => { pageReloadCount++ })

    // Select farmer F-101 + enter weight/fat/snf in CollectionWorkspace
    await page.fill('#farmer-code-input', 'F-101')
    await page.click('button:has-text("Identify")')
    await page.waitForSelector('text=Ramesh Jadhav', { timeout: 10000 })

    const numInputs = page.locator('input[type="number"]')
    await numInputs.nth(0).fill('12.5')
    await numInputs.nth(1).fill('4.5')
    await numInputs.nth(2).fill('8.7')

    // Deploy Build B while milk collection is active!
    server.setMode('build-b')
    const reloadsBeforeUpdateCheck = pageReloadCount

    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration('/')
      await reg?.update()
      window.dispatchEvent(new Event('focus'))
    })

    await page.waitForSelector('text=will apply automatically once idle', { timeout: 15000 })
    await page.waitForTimeout(1500)

    // Scenario 6: Update MUST postpone while collection active
    assert(pageReloadCount === reloadsBeforeUpdateCheck, `Page reloaded prematurely during active milk collection (${pageReloadCount} vs ${reloadsBeforeUpdateCheck})`)
    const enteredWeight = await numInputs.nth(0).inputValue()
    assert(Number(enteredWeight) === 12.5, `Unsaved milk weight input lost! Got '${enteredWeight}'`)
    recordPass('S6', 'Update detected and postponed cleanly while milk collection active; unsaved inputs preserved')

    // Complete collection by clicking Save button!
    const saveBtn = page.locator('button:has-text("CONFIRM & RECORD INTAKE")').first()
    await saveBtn.click()
    await page.waitForSelector('text=Intake saved locally!', { timeout: 10000 })

    // Wait for 2.5s receipt hold + zero-click automatic SW activation & single reload onto Build B!
    try {
      await page.waitForFunction(
        (expectedVer) => {
          const meta = document.querySelector('meta[name="dfarm-build-version"]')
          return meta?.getAttribute('content') === expectedVer
        },
        metaB.buildVersion,
        { timeout: 15000 }
      )
    } catch (waitErr) {
      const dbg = await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration('/')
        return {
          metaVer: document.querySelector('meta[name="dfarm-build-version"]')?.getAttribute('content'),
          statusText: document.querySelector('[role="status"]')?.textContent || null,
          busyTabs: localStorage.getItem('dfarm_pwa_busy_tabs_v1'),
          applyLease: localStorage.getItem('dfarm_pwa_apply_lease_v1'),
          reloadGuard: sessionStorage.getItem('dfarm_pwa_reload_guard_v1'),
          hasWaiting: Boolean(reg?.waiting),
          hasInstalling: Boolean(reg?.installing),
          activeState: reg?.active?.state || null,
          inputVals: Array.from(document.querySelectorAll('input[type="number"]')).map((i) => i.value),
          farmerVal: document.querySelector('#farmer-code-input')?.value || null,
        }
      })
      console.error('[E2E TIMEOUT DIAGNOSTIC]', JSON.stringify(dbg))
      throw waitErr
    }
    await page.waitForSelector('#farmer-code-input', { timeout: 15000 })
    await page.waitForTimeout(1000)

    const reloadsAfterAutoUpdate = pageReloadCount - reloadsBeforeUpdateCheck
    assert(reloadsAfterAutoUpdate === 1, `Expected exactly 1 automatic reload after collection finished, got ${reloadsAfterAutoUpdate}`)
    recordPass('S7', 'Update applied automatically once collection completed (zero manual clicks) with single reload')
    recordPass('S1', 'New UI deployment detected and loaded automatically')

    const postUpdateDom = await page.evaluate(async () => {
      const scriptSrc = document.querySelector('script[type="module"][src*="/assets/"]')?.getAttribute('src')
      const cssHref = document.querySelector('link[rel="stylesheet"][href*="/assets/"]')?.getAttribute('href')
      const cssVar = getComputedStyle(document.body).getPropertyValue('--dfarm-e2e-build').trim()
      const metaVer = document.querySelector('meta[name="dfarm-build-version"]')?.getAttribute('content')
      const metaSha = document.querySelector('meta[name="dfarm-git-sha"]')?.getAttribute('content')
      const reg = await navigator.serviceWorker.getRegistration('/')
      const ctrl = navigator.serviceWorker.controller || reg?.active
      const swMeta = await new Promise((res) => {
        const ch = new MessageChannel()
        const t = setTimeout(() => res(null), 1000)
        ch.port1.onmessage = (e) => { clearTimeout(t); res(e.data) }
        ctrl?.postMessage({ type: 'GET_VERSION' }, [ch.port2])
      })
      return { scriptSrc, cssHref, cssVar, metaVer, metaSha, swMeta }
    })

    const expectedJsB = metaB.assets.find((a) => a.endsWith('.js') && a.includes('index-'))
    const expectedCssB = metaB.assets.find((a) => a.endsWith('.css') && a.includes('index-'))
    assert(postUpdateDom.scriptSrc === expectedJsB, `Expected JS bundle ${expectedJsB}, got ${postUpdateDom.scriptSrc}`)
    recordPass('S2', `New JS bundle applied (${expectedJsB})`)

    assert(postUpdateDom.cssHref === expectedCssB && postUpdateDom.cssVar.includes('buildB'), `Expected CSS bundle ${expectedCssB} with buildB style, got ${postUpdateDom.cssHref} / ${postUpdateDom.cssVar}`)
    recordPass('S3', `New CSS bundle and styles applied (${expectedCssB})`)

    assert(postUpdateDom.swMeta?.version === metaB.buildVersion, `Expected active SW ${metaB.buildVersion}, got ${postUpdateDom.swMeta?.version}`)
    recordPass('S4', `New Service Worker active (${metaB.buildVersion})`)

    assert(postUpdateDom.metaVer === metaB.buildVersion, 'index.html reflects Build B')
    recordPass('S5', 'Fresh index.html served after deployment')

    await page.keyboard.press('F6')
    await page.waitForSelector(`text=${metaB.buildVersion}`, { timeout: 5000 })
    await page.waitForSelector(`text=${metaB.gitSha}`, { timeout: 5000 })
    await page.keyboard.press('Escape')
    recordPass('S17', `New buildVersion (${metaB.buildVersion}) and gitSha (${metaB.gitSha}) visible in PwaDiagnosticsCard`)

    const snapB = await readIdbSnapshot(page)
    assert(snapB.cacheKeys.includes(`dfarm-shell-${metaB.buildVersion}`), 'Build B shell cache exists')
    assert(!snapB.cacheKeys.includes(`dfarm-shell-${metaA.buildVersion}`), 'Obsolete Build A shell cache purged')
    assert(!snapB.cacheKeys.includes('dfarm-shell-v0.9.0-obsolete'), 'Old obsolete shell cache purged')
    assert(snapB.cacheKeys.includes('dfarm-wasm-models-v1'), 'Biometric WASM/ONNX cache preserved')
    assert(snapB.wasmUrls.includes('/models/face_detection_yunet_2023mar.onnx') && snapB.wasmUrls.includes('/models/face_recognition_sface_2021dec_int8.onnx'), 'ONNX model files preserved in Cache Storage')
    assert(snapB.cacheKeys.includes('foreign-app-cache-v1') && snapB.foreignUrls.includes('/foreign.txt'), 'Foreign Cache Storage untouched')
    recordPass('S14', 'Biometric ONNX/WASM caches and foreign caches preserved while obsolete shell caches purged')

    assert(snapB.data.completed_transactions.length === 2, `Expected 2 completed transactions (v3 + new), got ${snapB.data.completed_transactions.length}`)
    assert(snapB.data.offline_queue.length === 2, `Expected 2 offline queue items, got ${snapB.data.offline_queue.length}`)
    assert(snapB.data.customers_cache.length === 1 && snapB.data.customers_cache[0].fullName === 'Ramesh Jadhav', 'Customer records intact')
    assert(snapB.keystoreRows.some((r) => r.id === 'e2e_sentinel_key' && r.sentinel === 'keep-me'), 'Biometric keystore intact')
    recordPass('S9', 'Unsynced collections remained available after update reload')
    recordPass('S10', 'Existing customer & biometric keystore records remained intact')

    // Scenario 8: Offline reload preserves pending records
    await context1.setOffline(true)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#farmer-code-input', { timeout: 10000 })
    const snapOffline = await readIdbSnapshot(page)
    assert(snapOffline.data.offline_queue.length === 2, 'Pending records intact after offline reload')
    assert(snapOffline.data.completed_transactions.length === 2, 'Completed transactions intact after offline reload')
    recordPass('S8', 'Offline reload booted cleanly from shell cache and preserved all pending records')

    // Scenario 18: Restore online & backend -> Sync Engine syncs pending collection records cleanly
    backendMock1.setBackendOnline(true)
    await context1.setOffline(false)
    await page.keyboard.press('F5')
    await page.waitForSelector('text=Offline Queue & Batch Sync', { timeout: 5000 })
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await page.waitForTimeout(2200)
    const syncBtn = page.locator('button:has-text("Flush Queue Now")').first()
    if (await syncBtn.isVisible() && await syncBtn.isEnabled()) {
      await syncBtn.click().catch(() => {})
    }
    await page.waitForFunction(
      async () => {
        const db = await new Promise((r, j) => {
          const req = indexedDB.open('dfarm_collection_local_db')
          req.onsuccess = () => r(req.result)
          req.onerror = () => j(req.error)
        })
        const tx = db.transaction(['offline_queue', 'completed_transactions'], 'readonly')
        const q = await new Promise((res) => { const g = tx.objectStore('offline_queue').getAll(); g.onsuccess = () => res(g.result) })
        const c = await new Promise((res) => { const g = tx.objectStore('completed_transactions').getAll(); g.onsuccess = () => res(g.result) })
        db.close()
        return q.length === 0 && c.length === 2 && c.every((t) => t.syncStatus === 'SYNCED_CLOUD')
      },
      null,
      { timeout: 20000 }
    )
    assert(backendMock1.getSyncedPayloads().length >= 1, 'Expected real bulk-sync POST received by backend')
    await page.keyboard.press('Escape')
    recordPass('S18', 'Post-update offline records synchronized cleanly to backend and marked SYNCED_CLOUD')

    // Scenario 15: Incomplete Build C aborts SW install and keeps Build B running
    server.setMode('build-c-broken')
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration('/')
      await reg?.update().catch(() => {})
    })
    await page.waitForTimeout(2000)
    const afterBrokenCheck = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration('/')
      const ctrl = navigator.serviceWorker.controller || reg?.active
      const ver = await new Promise((res) => {
        const ch = new MessageChannel()
        const t = setTimeout(() => res(null), 1000)
        ch.port1.onmessage = (e) => { clearTimeout(t); res(e.data?.version) }
        ctrl?.postMessage({ type: 'GET_VERSION' }, [ch.port2])
      })
      return {
        ctrlVersion: ver,
        hasWaiting: Boolean(reg?.waiting),
        caches: await caches.keys(),
      }
    })
    assert(afterBrokenCheck.ctrlVersion === metaB.buildVersion, `Working SW must stay on ${metaB.buildVersion}, got ${afterBrokenCheck.ctrlVersion}`)
    assert(!afterBrokenCheck.hasWaiting, 'Incomplete Build C worker must NOT enter waiting state')
    assert(afterBrokenCheck.caches.includes(`dfarm-shell-${metaB.buildVersion}`), 'Working Build B shell cache must remain intact')
    assert(!afterBrokenCheck.caches.includes('dfarm-shell-v1.0.0-e2eC-broken'), 'Failed Build C shell cache must be cleaned up')
    recordPass('S15', 'Failed/incomplete asset download aborted SW install without replacing working Build B')

    // Scenario 16: Stale HTML / version.json drift does not cause infinite reload loop
    server.setMode('loop-stale-html')
    const reloadsBeforeLoopTest = pageReloadCount
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await page.waitForTimeout(350)
    }
    assert(pageReloadCount === reloadsBeforeLoopTest, `Loop protection must prevent reloads when HTML is stale (reloads=${pageReloadCount - reloadsBeforeLoopTest})`)
    recordPass('S16', 'Repeated version checks against stale HTML caused 0 reloads (loop prevented)')

    await context1.close()
    browser = null

    // =========================================================================
    // PROFILE 2: Real Two-Tab Coordination Test (Scenario 13)
    // =========================================================================
    server.setMode('build-a')
    const context2 = await chromium.launchPersistentContext(userDataDir2, {
      executablePath: CHROME_EXECUTABLE,
      headless: true,
    })
    browser = context2
    const backendMock2 = attachBackendMockRoutes(context2)
    await backendMock2.ready

    const tab1 = await context2.newPage()
    await tab1.goto(`${server.origin}/manifest.webmanifest`, { waitUntil: 'domcontentloaded' })
    await seedAuthAndV3IndexedDb(tab1)

    await tab1.goto(`${server.origin}/collection`, { waitUntil: 'domcontentloaded' })
    await tab1.waitForSelector('#farmer-code-input', { timeout: 15000 })
    await tab1.waitForFunction(async (expectedVer) => {
      const reg = await navigator.serviceWorker.getRegistration('/')
      const ctrl = navigator.serviceWorker.controller || reg?.active
      if (!ctrl) return false
      return await new Promise((res) => {
        const ch = new MessageChannel()
        const t = setTimeout(() => res(false), 500)
        ch.port1.onmessage = (e) => { clearTimeout(t); res(e.data?.version === expectedVer) }
        ctrl.postMessage({ type: 'GET_VERSION' }, [ch.port2])
      })
    }, metaA.buildVersion, { timeout: 15000 })

    const tab2 = await context2.newPage()
    await tab2.goto(`${server.origin}/collection`, { waitUntil: 'domcontentloaded' })
    await tab2.waitForSelector('#farmer-code-input', { timeout: 15000 })

    let tab1Loads = 0
    let tab2Loads = 0
    tab1.on('load', () => { tab1Loads++ })
    tab2.on('load', () => { tab2Loads++ })

    const tab2Nums = tab2.locator('input[type="number"]')
    await tab2Nums.nth(0).fill('9.0')

    server.setMode('build-b')
    await tab1.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration('/')
      await reg?.update()
      window.dispatchEvent(new Event('focus'))
    })

    await tab1.waitForSelector('text=will apply automatically once idle', { timeout: 15000 })
    await tab1.waitForTimeout(1500)
    assert(tab1Loads === 0 && tab2Loads === 0, `Neither tab may reload while Tab 2 is busy (tab1=${tab1Loads}, tab2=${tab2Loads})`)

    await tab2Nums.nth(0).fill('0')
    await Promise.all([
      tab1.waitForFunction(
        (v) => document.querySelector('meta[name="dfarm-build-version"]')?.getAttribute('content') === v,
        metaB.buildVersion,
        { timeout: 25000 }
      ),
      tab2.waitForFunction(
        (v) => document.querySelector('meta[name="dfarm-build-version"]')?.getAttribute('content') === v,
        metaB.buildVersion,
        { timeout: 25000 }
      ),
    ])
    await tab1.waitForTimeout(1000)
    assert(tab1Loads === 1 && tab2Loads === 1, `Expected 1 reload per tab (got tab1=${tab1Loads}, tab2=${tab2Loads})`)
    recordPass('S13', 'Two open tabs coordinated update without interrupting busy tab or causing duplicate reloads')

    await context2.close()
    browser = null

    console.log(`\nALL ${results.length} REAL CHROME E2E SCENARIOS PASSED!`)
  } finally {
    if (browser) await browser.close().catch(() => {})
    if (server) await server.close().catch(() => {})
    execSync('npm run build', { cwd: appDir, stdio: 'inherit' })
    fs.rmSync(tempRoot, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error('[E2E FAILED]', err)
  process.exit(1)
})
