import type { Page, Route } from 'playwright/test'
import { UNIFIED_ROLE_DEFAULT_PERMISSIONS } from '@dfarm/shared-types'
import { extractBodyFieldNames, sanitizeRoutePath, sanitizeText } from './qa-env'

export type TestRoleKey =
  | 'PRIMARY_DAIRY_ADMIN'
  | 'DAIRY_ADMIN'
  | 'CENTER_MANAGER'
  | 'COLLECTION_OPERATOR'
  | 'ACCOUNTANT'
  | 'INVENTORY_MANAGER'
  | 'REGISTRATION_OFFICER'
  | 'FARMER_CUSTOMER'
  | 'SUPER_ADMIN'
  | 'MILK_BUYER'

export interface ApiObservation {
  method: string
  path: string
  status: number
  requestFieldNames: string[]
  ts: string
  mocked: boolean
  note?: string
}

export interface ConsoleObservation {
  type: string
  text: string
  url: string
}

export interface SandboxOptions {
  role?: TestRoleKey
  hasOwnShop?: boolean
  zeroDevices?: boolean
  emptyNotifications?: boolean
  customer404?: boolean
  forceInitial401?: boolean
  unassignedCenter?: boolean
  customPermissions?: string[]
  includeManyParticipationRows?: number
}

export interface SandboxRecorder {
  apiCalls: ApiObservation[]
  blockedExternalUrls: string[]
  consoleErrors: ConsoleObservation[]
  pageErrors: string[]
  dialogs: Array<{ type: string; message: string }>
  lastAuthVerifyPayload: Record<string, unknown> | null
  lastRatePreviewPayload: Record<string, unknown> | null
  lastCollectionSubmitPayload: Record<string, unknown> | null
  refreshAttempted: boolean
  logoutCalled: boolean
}

const QA_DAIRY_ID = '00000000-0000-4000-8000-00000000d001'
const QA_CENTER_ID = '00000000-0000-4000-8000-00000000c001'
const QA_USER_ID = '00000000-0000-4000-8000-00000000u001'
const QA_CUSTOMER_ID = '00000000-0000-4000-8000-00000000f001'
const SYNTH_JWT_LIKE = 'qa-sandbox-access-placeholder-not-a-real-jwt'
const SYNTH_REFRESH_LIKE = 'qa-sandbox-refresh-placeholder-not-a-real-jwt'

function buildUserPayload(opts: SandboxOptions) {
  const role = opts.role || 'PRIMARY_DAIRY_ADMIN'
  const permissions = opts.customPermissions
    ? opts.customPermissions
    : [...(UNIFIED_ROLE_DEFAULT_PERMISSIONS[role] || [])]

  const isFarmer = role === 'FARMER_CUSTOMER'
  const isUnassigned = Boolean(opts.unassignedCenter)

  return {
    id: QA_USER_ID,
    name: `DFARM_QA_2026 ${role}`,
    fullName: `DFARM_QA_2026 ${role}`,
    mobileNumber: '9000000001',
    role,
    actorType: isFarmer ? 'CUSTOMER' : 'STAFF',
    dairyId: QA_DAIRY_ID,
    dairyName: 'DFARM_QA_2026 Sahyadri Test Dairy',
    dairyCode: 'QAD01',
    centerId: isFarmer || isUnassigned ? null : QA_CENTER_ID,
    centerName: isFarmer || isUnassigned ? null : 'Main QA Center',
    centerCode: isFarmer || isUnassigned ? null : 'CTR-QA-01',
    centerIds: isFarmer || isUnassigned ? [] : [QA_CENTER_ID],
    isPrimaryAdmin: role === 'PRIMARY_DAIRY_ADMIN',
    timezone: 'Asia/Kolkata',
    permissions,
    status: isFarmer ? 'APPROVED' : 'ACTIVE',
    membershipStatus: isFarmer ? 'APPROVED' : undefined,
    farmerCode: isFarmer ? 'F-QA-001' : undefined,
  }
}

function buildAmcEntitlement() {
  return {
    status: 'ACTIVE',
    isExpired: false,
    inGracePeriod: false,
    graceEndsAt: null,
    planName: 'DFARM QA Enterprise',
    validUntil: '2027-12-31T00:00:00.000Z',
    daysRemaining: 365,
    accessLevel: 'FULL',
    bannerSeverity: 'NONE',
    message: null,
  }
}

export function createSandboxRecorder(): SandboxRecorder {
  return {
    apiCalls: [],
    blockedExternalUrls: [],
    consoleErrors: [],
    pageErrors: [],
    dialogs: [],
    lastAuthVerifyPayload: null,
    lastRatePreviewPayload: null,
    lastCollectionSubmitPayload: null,
    refreshAttempted: false,
    logoutCalled: false,
  }
}

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
}

export async function attachFailClosedMockSandbox(
  page: Page,
  options: SandboxOptions = {},
  recorder: SandboxRecorder = createSandboxRecorder()
): Promise<SandboxRecorder> {
  const role = options.role || 'PRIMARY_DAIRY_ADMIN'
  const hasOwnShop = options.hasOwnShop ?? true
  let initial401Fired = false

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      recorder.consoleErrors.push({
        type: msg.type(),
        text: sanitizeText(msg.text()),
        url: sanitizeRoutePath(msg.location()?.url || ''),
      })
    }
  })
  page.on('pageerror', (err) => {
    recorder.pageErrors.push(sanitizeText(err.message || String(err)))
  })
  page.on('dialog', async (dialog) => {
    recorder.dialogs.push({ type: dialog.type(), message: sanitizeText(dialog.message()) })
    if (dialog.type() === 'prompt') {
      await dialog.dismiss()
    } else {
      await dialog.dismiss()
    }
  })

  await page.route('**/*', async (route) => {
    const req = route.request()
    const rawUrl = req.url()
    let parsed: URL
    try {
      parsed = new URL(rawUrl)
    } catch {
      return route.abort()
    }

    // Allow data/blob URIs used by browser/Recharts/canvas
    if (parsed.protocol === 'data:' || parsed.protocol === 'blob:') {
      return route.continue()
    }

    const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]'
    if (!isLocal) {
      recorder.blockedExternalUrls.push(`${parsed.origin}${parsed.pathname}`)
      return route.abort('blockedbyclient')
    }

    // Non-API requests (Vite HTML/JS/CSS/HMR) go through normally
    if (!parsed.pathname.startsWith('/api/')) {
      return route.continue()
    }

    const method = req.method().toUpperCase()
    const apiPath = parsed.pathname.replace(/^\/api\/v1/, '')
    const fieldNames = extractBodyFieldNames(req.postData())
    const record = (status: number, note?: string) => {
      recorder.apiCalls.push({
        method,
        path: sanitizeRoutePath(rawUrl),
        status,
        requestFieldNames: fieldNames,
        ts: new Date().toISOString(),
        mocked: true,
        note,
      })
    }

    let bodyJson: Record<string, any> | null = null
    try {
      if (req.postData()) bodyJson = JSON.parse(req.postData()!)
    } catch {
      bodyJson = null
    }

    // --- AUTH ENDPOINTS ---
    if (apiPath === '/auth/dairy-admin/otp/request' && method === 'POST') {
      record(200, 'OTP request mocked')
      return json(route, { success: true, message: 'Mock OTP dispatched', cooldownSeconds: 60 })
    }
    if (apiPath === '/auth/dairy-admin/otp/verify' && method === 'POST') {
      recorder.lastAuthVerifyPayload = bodyJson ? { mobileLen: String(bodyJson.mobileNumber || '').length, otpLen: String(bodyJson.otp || '').length } : null
      if (role === 'SUPER_ADMIN' || role === 'MILK_BUYER') {
        record(403, `Blocked portal role ${role}`)
        return json(route, { success: false, code: 'PORTAL_ROLE_FORBIDDEN', error: { code: 'PORTAL_ROLE_FORBIDDEN', message: 'This account must sign in via its dedicated portal.' } }, 403)
      }
      const user = buildUserPayload(options)
      record(200, `Verified role=${role}`)
      return json(route, {
        success: true,
        token: SYNTH_JWT_LIKE,
        accessToken: SYNTH_JWT_LIKE,
        refreshToken: SYNTH_REFRESH_LIKE,
        timezone: 'Asia/Kolkata',
        amcEntitlement: buildAmcEntitlement(),
        user,
      })
    }
    if (apiPath === '/auth/unified/otp/request' && method === 'POST') {
      record(200)
      return json(route, { success: true, message: 'Mock unified OTP sent', cooldownSeconds: 60 })
    }
    if (apiPath === '/auth/unified/otp/verify' && method === 'POST') {
      record(200)
      return json(route, {
        success: true,
        requiresContextSelection: true,
        proofToken: 'qa-mock-proof-token',
        contexts: [
          {
            contextId: 'ctx-staff-1',
            contextType: 'STAFF',
            actorType: 'STAFF',
            role: 'PRIMARY_DAIRY_ADMIN',
            dairyId: QA_DAIRY_ID,
            dairyName: 'DFARM_QA_2026 Sahyadri Test Dairy',
            dairyCode: 'QAD01',
            status: 'ACTIVE',
            label: 'Dairy Admin',
            isSelectable: true,
            allowedOnWeb: true,
          },
          {
            contextId: 'ctx-buyer-1',
            contextType: 'BUYER',
            actorType: 'BUYER',
            role: 'MILK_BUYER',
            dairyId: QA_DAIRY_ID,
            dairyName: 'DFARM_QA_2026 Sahyadri Test Dairy',
            dairyCode: 'QAD01',
            status: 'ACTIVE',
            label: 'Milk Buyer (Mobile App Only)',
            isSelectable: false,
            allowedOnWeb: false,
          },
        ],
      })
    }
    if (apiPath === '/auth/unified/context/select' && method === 'POST') {
      record(200)
      return json(route, {
        success: true,
        token: SYNTH_JWT_LIKE,
        accessToken: SYNTH_JWT_LIKE,
        refreshToken: SYNTH_REFRESH_LIKE,
        user: buildUserPayload(options),
        amcEntitlement: buildAmcEntitlement(),
      })
    }
    if (apiPath === '/auth/customer/request-otp' && method === 'POST') {
      record(200)
      return json(route, { success: true, message: 'Mock farmer OTP sent', cooldownSeconds: 60 })
    }
    if (apiPath === '/auth/customer/verify-otp' && method === 'POST') {
      record(200)
      const farmerUser = buildUserPayload({ ...options, role: 'FARMER_CUSTOMER' })
      return json(route, {
        success: true,
        token: SYNTH_JWT_LIKE,
        accessToken: SYNTH_JWT_LIKE,
        refreshToken: SYNTH_REFRESH_LIKE,
        user: farmerUser,
        selectedDairy: {
          dairyId: QA_DAIRY_ID,
          dairyName: 'DFARM_QA_2026 Sahyadri Test Dairy',
          dairyCode: 'QAD01',
          membershipStatus: 'APPROVED',
          farmerCode: 'F-QA-001',
          tenantCustomerId: QA_CUSTOMER_ID,
        },
        memberships: [{
          organizationId: QA_DAIRY_ID,
          dairyName: 'DFARM_QA_2026 Sahyadri Test Dairy',
          dairyCode: 'QAD01',
          membershipStatus: 'APPROVED',
          farmerCode: 'F-QA-001',
          tenantCustomerId: QA_CUSTOMER_ID,
        }],
        permissions: farmerUser.permissions,
      })
    }
    if (apiPath === '/auth/dairy-admin/me' && method === 'GET') {
      if (options.forceInitial401 && !initial401Fired) {
        initial401Fired = true
        record(401, 'Simulated expired access token')
        return json(route, { success: false, code: 'TOKEN_EXPIRED', message: 'Expired token' }, 401)
      }
      record(200)
      return json(route, {
        success: true,
        user: buildUserPayload(options),
        timezone: 'Asia/Kolkata',
        businessDate: '2026-12-31',
        serverTime: '2026-12-31T06:45:00.000Z',
        amcEntitlement: buildAmcEntitlement(),
      })
    }
    if (apiPath === '/auth/refresh-token' && method === 'POST') {
      recorder.refreshAttempted = true
      record(200, 'Token refresh succeeded')
      return json(route, {
        success: true,
        token: SYNTH_JWT_LIKE + '-refreshed',
        accessToken: SYNTH_JWT_LIKE + '-refreshed',
        refreshToken: SYNTH_REFRESH_LIKE + '-rotated',
      })
    }
    if (apiPath === '/auth/logout' && method === 'POST') {
      recorder.logoutCalled = true
      record(200)
      return json(route, { success: true })
    }
    if (apiPath === '/dairies/invitations/validate' && method === 'GET') {
      record(400)
      return json(route, { success: false, status: 'invalid', code: 'INVALID_TOKEN', message: 'Invitation token is invalid or expired.' }, 400)
    }

    // --- SSE & SHELL ---
    if (apiPath === '/dairy-admin/events/ticket') {
      record(200)
      return json(route, { success: true, ticket: 'qa-sse-ticket' })
    }
    if (apiPath === '/dairy-admin/events') {
      record(200, 'SSE mocked closed')
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: ': heartbeat\n\n' })
    }
    if (apiPath === '/notifications') {
      record(200)
      return json(route, { success: true, data: options.emptyNotifications ? [] : [{ id: 'n1', title: 'QA Alert', message: 'Synthetic notification', isRead: false, createdAt: '2026-12-31T06:00:00.000Z' }] })
    }
    if (apiPath === '/devices' && method === 'GET') {
      record(200)
      return json(route, {
        success: true,
        data: options.zeroDevices ? [] : [
          { id: 'dev-1', deviceId: 'dev-1', deviceIdentifier: 'QA-AMCU-01', name: 'QA Counter Kiosk', deviceType: 'KIOSK', centerId: QA_CENTER_ID, centerName: 'Main QA Center', status: 'ONLINE', isBlocked: false, lastSeenAt: '2026-12-31T06:44:00.000Z', appVersion: '1.4.2' },
        ],
      })
    }
    if (apiPath === '/dairy-admin/stations') {
      record(200)
      return json(route, {
        success: true,
        data: options.zeroDevices ? [] : [
          { id: 'dev-1', deviceId: 'dev-1', deviceIdentifier: 'QA-AMCU-01', name: 'QA Counter Kiosk', deviceType: 'KIOSK', centerId: QA_CENTER_ID, centerName: 'Main QA Center', status: 'ONLINE', isBlocked: false, lastSeenAt: '2026-12-31T06:44:00.000Z' },
        ],
      })
    }

    // --- DAIRY STORE ACCESS (hasOwnShop!) ---
    if (apiPath === '/dairy-store/access') {
      record(200, `hasOwnShop=${hasOwnShop}`)
      return json(route, {
        success: true,
        data: {
          hasOwnShop,
          freshMilkAvailable: true,
          milkSalesPath: '/milk-sales',
          canReadProducts: hasOwnShop,
          canManageProducts: hasOwnShop,
          canReadOrders: true,
          canManageOrders: true,
        },
      })
    }
    if (apiPath === '/dairy-store/milk-offerings') {
      record(200)
      return json(route, {
        success: true,
        data: [
          { milkCategory: 'COW', category: 'COW', displayName: 'Fresh Cow Milk', ratePerLiter: 52, availableStockQuantity: 180, availableLiters: 180, measurementUnit: 'L', hasActiveRate: true, available: true, source: 'DAIRY_MILK' },
          { milkCategory: 'BUFFALO', category: 'BUFFALO', displayName: 'Fresh Buffalo Milk', ratePerLiter: 68, availableStockQuantity: 140, availableLiters: 140, measurementUnit: 'L', hasActiveRate: true, available: true, source: 'DAIRY_MILK' },
        ],
      })
    }
    if (apiPath === '/dairy-store/products') {
      if (!hasOwnShop) {
        record(403, 'hasOwnShop=false blocks store products')
        return json(route, { success: false, code: 'SHOP_DISABLED', error: { code: 'SHOP_DISABLED', message: 'Own shop is disabled for this dairy. Fresh milk sales remain active.' } }, 403)
      }
      record(200)
      return json(route, {
        success: true,
        data: [
          { id: 'prod-1', name: 'QA Pure Cow Ghee', sku: 'QA-GHEE-500', categoryId: 'cat-1', categoryName: 'Ghee', unit: 'JAR', packSize: '500ml', sellingPrice: 380, stockQty: 25, lowStockThreshold: 5, availabilityStatus: 'IN_STOCK', isActive: true, version: 1 },
        ],
        meta: { total: 1 },
      })
    }
    if (apiPath === '/dairy-store/categories') {
      record(200)
      return json(route, { success: true, data: [{ id: 'cat-1', name: 'Ghee', slug: 'ghee' }] })
    }
    if (apiPath === '/dairy-store/delivery-policy') {
      record(200)
      if (method === 'PUT') {
        const body = route.request().postDataJSON() || {}
        return json(route, { success: true, data: body })
      }
      return json(route, {
        success: true,
        data: {
          deliveryEnabled: true,
          serviceablePinCodes: ['411001'],
          codEnabled: true,
          onlinePaymentEnabled: true,
          onlineEnabled: true,
          subscriptionsEnabled: true,
          deliveryCharge: 20,
          freeDeliveryMinOrder: 500,
          taxRatePercent: 0,
          slots: [
            { code: 'MORNING', label: 'Morning Slot', startTime: '06:00', endTime: '09:00', isActive: true },
          ],
        },
      })
    }
    if (apiPath === '/dairy-store/orders') {
      record(200)
      return json(route, {
        success: true,
        data: [
          { id: 'ord-1', orderNumber: 'QA-ORD-001', sellerType: 'DAIRY', status: 'PLACED', buyerName: 'QA Buyer', buyerMobile: '9000000009', totalAmount: 104, paymentMethod: 'COD', paymentStatus: 'PENDING', createdAt: '2026-12-31T05:30:00.000Z', items: [{ productName: 'Fresh Cow Milk', quantity: 2, unitPrice: 52, lineTotal: 104, source: 'DAIRY_MILK' }] },
        ],
        meta: { total: 1 },
      })
    }

    // --- DASHBOARD & METRICS ---
    if (apiPath === '/dairy-admin/metrics' || apiPath === '/dashboard/metrics' || apiPath === '/dashboard/summary') {
      record(200)
      return json(route, {
        success: true,
        data: {
          totalCollections: 48, totalLiters: 420.5, totalAmount: 21866, avgFat: 4.3, avgSnf: 8.6,
          activeFarmers: 12, activeCenters: 1, onlineStations: 1, pendingApprovals: 1,
          cowLiters: 260, buffaloLiters: 160.5,
          morningLiters: 250, eveningLiters: 170.5,
          recentCollections: [],
          totalMilkLiters: 420.5, totalPayoutAmount: 21866, totalCustomers: 12,
          sessions: [],
        },
      })
    }
    if (apiPath === '/dairy-admin/participation') {
      const n = options.includeManyParticipationRows || 5
      const rows = Array.from({ length: n }, (_, i) => ({
        customerId: `cust-${i + 1}`, farmerCode: `F-QA-${String(i + 1).padStart(3, '0')}`,
        customerName: `QA Farmer ${i + 1}`, pouredToday: i % 2 === 0, totalLiters: 12.5, pourCount: 2, centerName: 'Main QA Center',
      }))
      record(200)
      return json(route, { success: true, data: rows, meta: { total: n } })
    }
    if (apiPath === '/dairy-admin/centers/metrics' || apiPath === '/dairy-admin/collections/feed' || apiPath === '/dairy-admin/sessions') {
      record(200)
      return json(route, { success: true, data: [] })
    }

    // --- PROFILE & CONFIG ---
    if (apiPath === `/dairies/${QA_DAIRY_ID}` && method === 'GET') {
      record(200)
      return json(route, { success: true, data: { id: QA_DAIRY_ID, name: 'DFARM_QA_2026 Sahyadri Test Dairy', code: 'QAD01', timezone: 'Asia/Kolkata', status: 'ACTIVE', hasOwnShop, address: 'QA Test Address, Pune', contactPhone: '9000000001' } })
    }
    if (apiPath.endsWith('/measurement-config') && method === 'GET') {
      record(200)
      return json(route, { success: true, data: { milkCategories: ['COW', 'BUFFALO'], mode: 'FAT_SNF', fatRequired: true, snfRequired: true, clrRequired: false, snfSource: 'ANALYZER', morningStart: '05:00', morningEnd: '12:00', eveningStart: '16:00', eveningEnd: '22:00', version: 1 } })
    }
    if (apiPath.includes('snf-formula') && method === 'GET') {
      record(200)
      return json(route, { success: true, data: { formulaType: 'CLR_FAT_CONSTANT', clrMultiplier: 0.25, fatMultiplier: 0.21, constant: 0.36, version: 1 } })
    }
    if (apiPath === '/sales/rates' && method === 'GET') {
      record(200)
      return json(route, { success: true, data: [{ id: 'sr-1', milkCategory: 'COW', ratePerLiter: 52, isActive: true }, { id: 'sr-2', milkCategory: 'BUFFALO', ratePerLiter: 68, isActive: true }] })
    }
    if (apiPath === '/staff/centers') {
      record(200)
      return json(route, { success: true, data: [{ id: QA_CENTER_ID, name: 'Main QA Center', code: 'CTR-QA-01', isActive: true }] })
    }

    // --- CUSTOMERS / FARMERS / BUYERS ---
    if (apiPath === '/customers/me') {
      record(200)
      return json(route, { success: true, data: { ...buildUserPayload({ ...options, role: 'FARMER_CUSTOMER' }), id: QA_CUSTOMER_ID, fullName: 'QA Farmer One', registrationStatus: 'APPROVED', status: 'ACTIVE' } })
    }
    if (apiPath === '/customers/memberships') {
      record(200)
      return json(route, { success: true, data: [{ organizationId: QA_DAIRY_ID, dairyName: 'DFARM_QA_2026 Sahyadri Test Dairy', dairyCode: 'QAD01', membershipStatus: 'APPROVED', farmerCode: 'F-QA-001', tenantCustomerId: QA_CUSTOMER_ID }] })
    }
    if (apiPath === '/customers/buyers' && method === 'GET') {
      record(200)
      return json(route, { success: true, data: [{ buyerMembershipId: 'bm-1', fullName: 'QA Milk Buyer', mobileNumber: '9000000009', status: 'ACTIVE', createdAt: '2026-12-01T00:00:00.000Z' }], meta: { total: 1 } })
    }
    if (apiPath === `/customers/${QA_CUSTOMER_ID}` && method === 'GET') {
      if (options.customer404) {
        record(404, 'Simulated missing farmer 404')
        return json(route, { success: false, code: 'NOT_FOUND', error: { code: 'NOT_FOUND', message: 'Customer not found' } }, 404)
      }
      record(200)
      return json(route, { success: true, data: { id: QA_CUSTOMER_ID, farmerCode: 'F-QA-001', fullName: 'QA Farmer One', mobileNumber: '9000000010', status: 'ACTIVE', centerId: QA_CENTER_ID, centerName: 'Main QA Center', milkCategories: ['COW', 'BUFFALO'], balance: 1250 } })
    }
    if (apiPath === '/customers' && method === 'GET') {
      record(200)
      return json(route, {
        success: true,
        data: [
          { id: QA_CUSTOMER_ID, farmerCode: 'F-QA-001', fullName: 'QA Farmer One', mobileNumber: '9000000010', status: 'ACTIVE', registrationStatus: 'APPROVED', centerId: QA_CENTER_ID, centerName: 'Main QA Center', milkCategories: ['COW', 'BUFFALO'], balance: 1250 },
        ],
        meta: { total: 1, page: 1, pageSize: 20 },
      })
    }

    // --- COLLECTIONS, QUALITY & RATE PREVIEW ---
    if (apiPath === '/collections/quality/readings') {
      record(200)
      return json(route, {
        success: true,
        data: [
          { id: 'qr-1', capturedAt: '2026-12-31T06:00:00.000Z', shift: 'MORNING', milkCategory: 'COW', fat: 4.1, snf: 8.5, clr: 28.5, customerCode: 'F-QA-001', centerName: 'Main QA Center' },
          { id: 'qr-2', capturedAt: '2026-12-31T06:15:00.000Z', shift: 'MORNING', milkCategory: 'BUFFALO', fat: 6.8, snf: 9.2, clr: 31.0, customerCode: 'F-QA-002', centerName: 'Main QA Center' },
        ],
      })
    }
    if (apiPath.includes('/rate-charts') && apiPath.includes('preview')) {
      recorder.lastRatePreviewPayload = bodyJson
      record(200, 'Rate preview captured')
      return json(route, { success: true, data: { ratePerLiter: 48.5, totalAmount: 485, chartTitle: 'QA Cow Chart' } })
    }
    if ((apiPath === '/collections' || apiPath === '/collections/intake') && method === 'POST') {
      recorder.lastCollectionSubmitPayload = bodyJson
      record(201, 'Collection submit captured')
      return json(route, { success: true, data: { id: 'col-qa-1', receiptNumber: 'RCPT-QA-1', ratePerLiter: 48.5, totalAmount: 485 } }, 201)
    }

    // --- RFID ---
    if (apiPath === '/rfid/cards' || apiPath === '/rfid') {
      record(200)
      return json(route, { success: true, data: [{ id: 'rf-1', cardUid: 'QA1234ABCD', status: 'ACTIVE', customerId: QA_CUSTOMER_ID, customerName: 'QA Farmer One', farmerCode: 'F-QA-001', cardType: 'FARMER_INTAKE' }] })
    }
    if (apiPath === '/rfid/dairy-debit') {
      record(200)
      return json(route, { success: true, data: [{ id: 'dd-1', cardUid: 'DBT0001QA', label: 'QA Booth Card #1', status: 'ACTIVE', centerName: 'Main QA Center', maxDailyLiters: 50 }] })
    }

    // --- RATE CHARTS ---
    if (apiPath === '/rate-charts' || apiPath === '/rates/charts') {
      record(200)
      return json(route, { success: true, data: [{ id: 'rc-1', title: 'QA Cow Standard Chart', milkCategory: 'COW', status: 'PUBLISHED', version: 1, effectiveDate: '2026-12-01', mode: 'FAT_SNF' }] })
    }

    // --- PAYMENTS & BILLS ---
    if (apiPath === '/payments/payable-customers' || apiPath === '/bills/payable') {
      record(200)
      return json(route, { success: true, data: [{ customerId: QA_CUSTOMER_ID, farmerCode: 'F-QA-001', fullName: 'QA Farmer One', eligibleAmount: 1250, billCount: 1 }] })
    }

    // --- STAFF & AUDIT ---
    if (apiPath === '/staff' && method === 'GET') {
      record(200)
      return json(route, { success: true, data: [{ id: 'st-1', fullName: 'QA Operator', mobileNumber: '9000000020', role: 'COLLECTION_OPERATOR', status: 'ACTIVE', centerId: QA_CENTER_ID, centerName: 'Main QA Center' }] })
    }
    if (apiPath === '/staff/permissions/catalog') {
      record(200)
      return json(route, { success: true, data: [{ key: 'APPROVE_RATE_CHART', label: 'Approve Rate Charts', category: 'RATE_CHARTS' }] })
    }
    if (apiPath === '/audit') {
      record(200)
      return json(route, { success: true, data: [{ id: 'au-1', action: 'BUYER_CREATED', actorName: 'QA Admin', entityType: 'BUYER', createdAt: '2026-12-31T05:00:00.000Z', metadata: {} }], meta: { total: 1 } })
    }

    // --- DEFAULT SAFE MOCK FOR ALL OTHER /api/v1/* GET/POST ---
    if (method === 'GET') {
      record(200, 'Default empty list/object mock')
      return json(route, { success: true, data: [], items: [], meta: { total: 0, page: 1, pageSize: 20 } })
    }
    record(200, 'Default safe mutation mock (no live side effect)')
    return json(route, { success: true, data: { id: 'mock-id-qa' }, message: 'Mock sandbox success (no live write)' })
  })

  return recorder
}

export async function performMockLogin(page: Page, baseUrl: string, role: TestRoleKey = 'PRIMARY_DAIRY_ADMIN') {
  await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded' })
  await page.getByPlaceholder('Enter 10-digit mobile number').fill('9000000001')
  await page.getByRole('button', { name: /Send Authentication OTP/i }).click()
  const otpInput = page.getByPlaceholder('123456')
  await otpInput.waitFor({ state: 'visible', timeout: 10_000 })
  await otpInput.fill('123456')
  await page.getByRole('button', { name: /Verify OTP/i }).click()
  if (role === 'FARMER_CUSTOMER') {
    await page.waitForURL(/\/farmer\/home/, { timeout: 15_000 })
  } else if (role !== 'SUPER_ADMIN' && role !== 'MILK_BUYER') {
    await page.waitForURL(/\/dashboard/, { timeout: 15_000 })
  }
}
