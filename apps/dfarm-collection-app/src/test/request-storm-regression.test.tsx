// @vitest-environment jsdom
import React, { StrictMode } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'

const { fetchLog, mockLocalDbState, mockLocalDB } = vi.hoisted(() => {
  const fetchLog: Array<{ method: string; path: string; url: string; time: number }> = []
  const mockLocalDbState = {
    metadata: new Map<string, any>(),
    queue: new Map<string, any>(),
    provisional: new Map<string, any>(),
    customers: [] as any[],
    templates: [] as any[],
    tombstonesApplied: [] as any[],
    replaceTemplatesCalls: 0,
    deletedAllData: false,
  }
  const mockLocalDB = {
    ensureDatabaseReady: vi.fn(async () => {}),
    getActiveSession: vi.fn(async () => null),
    saveActiveSession: vi.fn(async () => {}),
    clearActiveSession: vi.fn(async () => {}),
    saveSessionOfflineAuth: vi.fn(async () => {}),
    searchCustomersOffline: vi.fn(async () => [...mockLocalDbState.customers]),
    getDirectorySyncMeta: vi.fn(async () => null),
    saveDirectorySyncMeta: vi.fn(async () => {}),
    replaceDirectorySnapshot: vi.fn(async (payload: any) => {
      mockLocalDbState.customers = payload.customers || []
      if (Array.isArray(payload.tombstones)) {
        mockLocalDbState.tombstonesApplied.push(...payload.tombstones)
      }
    }),
    getEncryptedFaceTemplates: vi.fn(async () => [...mockLocalDbState.templates]),
    replaceEncryptedFaceTemplates: vi.fn(async (payload: any) => {
      mockLocalDbState.replaceTemplatesCalls += 1
      mockLocalDbState.templates = payload.records || []
    }),
    getPendingRegistrations: vi.fn(async (dairyId?: string) =>
      Array.from(mockLocalDbState.provisional.values()).filter(
        (r) => !dairyId || (r.dairyId || '').toLowerCase() === dairyId.toLowerCase()
      )
    ),
    savePendingRegistration: vi.fn(async (rec: any) => {
      mockLocalDbState.provisional.set(rec.provisionalClientUuid, rec)
    }),
    remapDependentTransactionsCustomer: vi.fn(async () => 0),
    getDairySalesRatesOffline: vi.fn(async () => []),
    saveDairySalesRatesCache: vi.fn(async () => {}),
    getSnfFormulaCache: vi.fn(async () => ({
      version: 1,
      name: 'Standard',
      expression: 'CLR/4 + 0.21*FAT + 0.36',
      clrDivisor: 4,
      fatMultiplier: 0.21,
      constantTerm: 0.36,
      minValidClr: 15,
      maxValidClr: 45,
      isDefault: true,
      organizationId: 'dairy-1',
      centerId: 'center-1',
    })),
    saveSnfFormulaCache: vi.fn(async () => {}),
    getMetadata: vi.fn(async (k: string) => mockLocalDbState.metadata.get(k) ?? null),
    setMetadata: vi.fn(async (k: string, v: any) => {
      mockLocalDbState.metadata.set(k, v)
    }),
    getOfflineQueue: vi.fn(async () => Array.from(mockLocalDbState.queue.values())),
    getEligibleQueueItems: vi.fn(async () =>
      Array.from(mockLocalDbState.queue.values()).filter((item) => {
        const st = item.syncQueueStatus || item.status
        return st === 'PENDING' || st === 'RETRYABLE'
      })
    ),
    getQueueSummary: vi.fn(async () => {
      const items = Array.from(mockLocalDbState.queue.values())
      return {
        total: items.length,
        pending: items.filter((i) => (i.syncQueueStatus || i.status) === 'PENDING').length,
        waitingCustomerReconciliation: 0,
        waitingCustomerApproval: 0,
        syncing: items.filter((i) => (i.syncQueueStatus || i.status) === 'SYNCING').length,
        synced: items.filter((i) => (i.syncQueueStatus || i.status) === 'SYNCED').length,
        retryable: items.filter((i) => (i.syncQueueStatus || i.status) === 'RETRYABLE').length,
        rejected: 0,
        manualReview: 0,
        authRequired: 0,
        deviceAuthRequired: 0,
        deviceBlocked: 0,
      }
    }),
    recoverStaleSyncingItems: vi.fn(async () => 0),
    markTransactionsSyncing: vi.fn(async (ids: string[]) => {
      for (const id of ids) {
        const cur = mockLocalDbState.queue.get(id)
        if (cur) mockLocalDbState.queue.set(id, { ...cur, syncQueueStatus: 'SYNCING', status: 'SYNCING' })
      }
    }),
    markTransactionSynced: vi.fn(async (id: string, ack: any) => {
      const cur = mockLocalDbState.queue.get(id)
      if (cur) {
        mockLocalDbState.queue.set(id, { ...cur, syncQueueStatus: 'SYNCED', status: 'SYNCED', ...ack })
      }
    }),
    markTransactionRetryable: vi.fn(async (id: string, opts: any) => {
      const cur = mockLocalDbState.queue.get(id)
      if (cur) {
        mockLocalDbState.queue.set(id, {
          ...cur,
          syncQueueStatus: 'RETRYABLE',
          status: 'RETRYABLE',
          retryCount: (cur.retryCount || 0) + 1,
          ...opts,
        })
      }
    }),
    markTransactionWaitingCustomerDependency: vi.fn(async () => {}),
    markTransactionRejected: vi.fn(async () => {}),
    markTransactionAuthRequired: vi.fn(async () => {}),
    markTransactionDeviceAuthRequired: vi.fn(async () => {}),
    resumeDeviceAuthRejectedTransactions: vi.fn(async () => 0),
    resumeAuthPausedTransactions: vi.fn(async () => 0),
    getSessionOfflineAuth: vi.fn(async () => null),
    getRateChart: vi.fn(async () => null),
    saveRateChart: vi.fn(async () => {}),
    saveDairyDebitCardsCache: vi.fn(async () => {}),
    getDairyMilkSalesQueue: vi.fn(async () => []),
    atomicAcquireAdvisoryLock: vi.fn(async () => true),
    atomicRenewAdvisoryLock: vi.fn(async () => true),
    atomicReleaseAdvisoryLock: vi.fn(async () => {}),
  }
  return { fetchLog, mockLocalDbState, mockLocalDB }
})

vi.mock('@/services/local-storage', () => ({
  LocalCollectionDB: {
    buildRateChartCacheKey: vi.fn((p: any) => `${p.dairyId}_${p.milkCategory}_${p.versionNumber}`),
  },
  localDB: mockLocalDB,
}))

vi.mock('@/services/storage-persistence', () => ({
  storagePersistence: {
    requestPersistentStorage: vi.fn(async () => true),
    getStorageEstimate: vi.fn(async () => ({
      usageBytes: 1000,
      quotaBytes: 1000000,
      usagePercent: 0.1,
      persisted: true,
    })),
  },
}))

vi.mock('@/drivers', () => ({
  voiceAnnouncer: { resetAnnouncer: vi.fn() },
  buzzerDriver: {},
  rfidReaderDriver: {
    isConnected: vi.fn(() => false),
    isKeyboardWedgeListening: vi.fn(() => true),
    startKeyboardListener: vi.fn(),
    stopKeyboardListener: vi.fn(),
    onScan: vi.fn(() => () => {}),
  },
  scaleDriver: {
    isConnected: vi.fn(() => false),
    onReading: vi.fn(() => () => {}),
  },
  milkAnalyzerDriver: {
    isConnected: vi.fn(() => false),
    clearLastReading: vi.fn(),
    onReading: vi.fn(() => () => {}),
  },
  esp32BleGatewayDriver: {
    getSnapshot: vi.fn(() => ({
      status: 'DISCONNECTED',
      deviceId: null,
      bridgeDeviceId: null,
      deviceName: null,
      modelTarget: 'MILKANA_KAM98_2A',
      firmwareVersion: null,
      rssiDbm: null,
      trustStatus: 'UNVERIFIED',
      reconnectAttempts: 0,
      acceptedPackets: 0,
      rejectedPackets: 0,
      crcFailureCount: 0,
      lastRawFrameStatus: null,
      lastError: null,
      isSupported: false,
      isSecureContext: true,
      unsupportedReason: 'Web Bluetooth API is not supported in this test runtime.',
      latestFrame: null,
      latestSuitability: null,
      diagnosticPreview: null,
      lastRejectedFrameReason: null,
    })),
    getFreshFrame: vi.fn(() => null),
    connect: vi.fn(async () => false),
    disconnect: vi.fn(async () => {}),
    clearLatestFrame: vi.fn(),
    updateTrustContext: vi.fn(),
    onSnapshot: vi.fn(() => () => {}),
  },
  thermalPrinterDriver: {},
}))

vi.mock('@/hooks/useCamera', () => ({
  useCamera: () => ({
    videoRef: { current: null },
    isCameraActive: false,
    status: 'WAITING_FOR_FACE',
    errorMessage: null,
    boundingBox: null,
    matchedCustomer: null,
    confidenceScore: 0,
    latencyMs: 0,
    modelsReady: false,
    startCamera: vi.fn(),
    stopCamera: vi.fn(),
    retryCamera: vi.fn(),
    resetMatch: vi.fn(),
  }),
}))

import { AuthProvider, useAuth } from '@/context/AuthContext'
import { HardwareProvider, useHardware } from '@/context/HardwareContext'
import { CustomerIdentityPanel } from '@/components/workspace/CustomerIdentityPanel'
import {
  authApi,
  clearStoredOperatorAuth,
  collectionsApi,
  ratesApi,
  setStoredOperatorAuth,
} from '@/api/client'
import { stationCredentialStore } from '@/services/device-crypto'
import { networkManager } from '@/services/network-manager'
import { syncEngine } from '@/services/sync-engine'
import { pwaService } from '@/services/pwa-service'
import { multiTabLock } from '@/services/multi-tab-lock'
import { biometricKeystore } from '@/services/biometric-keystore'

function createFakeJwt(payload: Record<string, unknown>): string {
  const h = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).replace(/=/g, '')
  const p = btoa(JSON.stringify(payload)).replace(/=/g, '')
  return `${h}.${p}.sig`
}

function seedAuth(dairyId = 'dairy-1', centerId = 'center-1', deviceId = 'KIOSK-01') {
  stationCredentialStore.setCredentials(deviceId, 'station-secret')
  const token = createFakeJwt({ userId: 'op-1', deviceId, organizationId: dairyId, jti: `${dairyId}-${centerId}` })
  setStoredOperatorAuth(token, dairyId, {
    id: 'op-1',
    mobileNumber: '+919999999999',
    fullName: 'Operator One',
    dairyId,
    centerId,
    dairyName: 'Dairy One',
    dairyCode: 'D1',
    timezone: 'Asia/Kolkata',
    role: 'COLLECTION_OPERATOR',
    sessionToken: token,
    refreshToken: 'ref-1',
    deviceId,
  })
}

function countByPath(pathSuffix: string): number {
  return fetchLog.filter((entry) => entry.path.endsWith(pathSuffix)).length
}

function installMockFetch(options?: {
  delayMs?: number
  healthStatus?: number
  directoryCustomers?: any[]
  tombstones?: any[]
  templates?: any[]
  bulkSyncImpl?: (body: any) => Response
}) {
  globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
    const urlStr = String(input)
    const method = String(init?.method || 'GET').toUpperCase()
    const pathOnly = urlStr.replace(/^https?:\/\/[^/]+/, '').split('?')[0]
    fetchLog.push({ method, path: pathOnly, url: urlStr, time: Date.now() })

    if (options?.delayMs) {
      await new Promise((r) => setTimeout(r, options.delayMs))
    }

    if (pathOnly.endsWith('/health/live')) {
      const st = options?.healthStatus ?? 200
      return new Response(JSON.stringify({ success: st === 200, data: { status: st === 200 ? 'UP' : 'DOWN' } }), {
        status: st,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (pathOnly.endsWith('/collections/sessions/active')) {
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 'sess-1',
            sessionCode: 'SH-001',
            organizationId: 'dairy-1',
            centerId: 'center-1',
            businessDate: '2026-12-06',
            shift: 'MORNING',
            status: 'OPEN',
            openedAt: '2026-12-06T05:00:00Z',
            deviceIdentifier: 'KIOSK-01',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }
    if (pathOnly.endsWith('/customers/directory-sync')) {
      const urlObj = new URL(urlStr, 'http://localhost')
      const org = urlObj.searchParams.get('organizationId') || 'dairy-1'
      const ctr = urlObj.searchParams.get('centerId') || null
      return new Response(
        JSON.stringify({
          success: true,
          organizationId: org,
          centerId: ctr,
          serverVersion: 'v1',
          total: (options?.directoryCustomers || []).length,
          limit: 250,
          offset: 0,
          hasMore: false,
          nextOffset: null,
          customers: options?.directoryCustomers || [],
          tombstones: options?.tombstones || [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }
    if (pathOnly.endsWith('/identity/face/templates')) {
      return new Response(JSON.stringify({ success: true, data: options?.templates || [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (pathOnly.endsWith('/rates/sync')) {
      const urlObj = new URL(urlStr, 'http://localhost')
      const org = urlObj.searchParams.get('organizationId') || 'dairy-1'
      return new Response(
        JSON.stringify({ success: true, data: { organizationId: org, charts: [] } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }
    if (pathOnly.endsWith('/auth/server-time')) {
      return new Response(
        JSON.stringify({
          success: true,
          serverTime: '2026-12-06T09:00:00Z',
          timezone: 'Asia/Kolkata',
          businessDate: '2026-12-06',
          shift: 'MORNING',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }
    if (pathOnly.endsWith('/collections/snf-formula')) {
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            version: 1,
            name: 'Standard',
            expression: 'CLR/4 + 0.21*FAT + 0.36',
            clrDivisor: 4,
            fatMultiplier: 0.21,
            constantTerm: 0.36,
            minValidClr: 15,
            maxValidClr: 45,
            isDefault: true,
            organizationId: 'dairy-1',
            centerId: 'center-1',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }
    if (pathOnly.endsWith('/collections/sync/bulk')) {
      if (options?.bulkSyncImpl) {
        return options.bulkSyncImpl(init?.body ? JSON.parse(String(init.body)) : {})
      }
      return new Response(JSON.stringify({ results: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (pathOnly.endsWith('/version.json')) {
      return new Response(
        JSON.stringify({ buildVersion: 'dev', appVersion: '1.0.0' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }
    return new Response(JSON.stringify({ success: true, data: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as any
}

describe('DFarm Collection App — Request Storm & Lifecycle Regression Suite', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    fetchLog.length = 0
    mockLocalDbState.metadata.clear()
    mockLocalDbState.queue.clear()
    mockLocalDbState.provisional.clear()
    mockLocalDbState.customers = []
    mockLocalDbState.templates = []
    mockLocalDbState.tombstonesApplied = []
    mockLocalDbState.replaceTemplatesCalls = 0
    mockLocalDbState.deletedAllData = false

    localStorage.clear()
    clearStoredOperatorAuth()
    pwaService.resetForTesting()
    networkManager.destroy()
    networkManager.setSimulatedOffline(false)
    networkManager.setStatus('BACKEND_UNREACHABLE')
    syncEngine.destroy()

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        register: vi.fn(async () => ({
          scope: '/',
          update: vi.fn(async () => {}),
          addEventListener: vi.fn(),
        })),
        getRegistration: vi.fn(async () => null),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    })
  })

  afterEach(() => {
    cleanup()
    networkManager.destroy()
    syncEngine.destroy()
    pwaService.resetForTesting()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('Startup 1-2 & Duplicate 10: cold authenticated startup under React StrictMode + CustomerIdentityPanel loads each endpoint exactly once', async () => {
    seedAuth('dairy-1', 'center-1', 'KIOSK-01')
    installMockFetch()
    pwaService.init()

    render(
      <StrictMode>
        <AuthProvider>
          <HardwareProvider>
            <CustomerIdentityPanel onCustomerSelected={vi.fn()} onOpenManualSearch={vi.fn()} />
          </HardwareProvider>
        </AuthProvider>
      </StrictMode>
    )

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })

    expect(countByPath('/collections/sessions/active')).toBe(1)
    expect(countByPath('/customers/directory-sync')).toBe(1)
    expect(countByPath('/identity/face/templates')).toBe(1)
    expect(countByPath('/rfid/dairy-debit')).toBe(1)
    expect(countByPath('/rates/sync')).toBe(1)
    expect(countByPath('/rate-charts')).toBe(1)
    expect(countByPath('/sales/rates')).toBe(1)
    expect(countByPath('/collections/snf-formula')).toBe(1)
    expect(countByPath('/dairies/dairy-1/entitlement')).toBe(1)
    expect(countByPath('/auth/server-time')).toBe(1)
    expect(countByPath('/health/live')).toBe(1)
    expect(countByPath('/version.json')).toBe(1)
  })

  it('Startup 3-6: re-renders from camera state, RFID state, measurements, and activeSession updates trigger zero extra API calls', async () => {
    seedAuth('dairy-1', 'center-1', 'KIOSK-01')
    installMockFetch()

    let hwRef!: ReturnType<typeof useHardware>
    const Harness: React.FC = () => {
      hwRef = useHardware()
      return <div data-testid="sess">{hwRef.activeSession?.sessionCode || 'none'}</div>
    }

    render(
      <StrictMode>
        <AuthProvider>
          <HardwareProvider>
            <Harness />
          </HardwareProvider>
        </AuthProvider>
      </StrictMode>
    )

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })

    const baselineTotal = fetchLog.length

    await act(async () => {
      hwRef.updateFaceState({ status: 'UNKNOWN_PERSON', unknownPersonAlert: true })
      hwRef.updateMeasurements({ weightLiters: 12.5, fat: 4.5, snf: 8.6 })
      hwRef.resetRfidState()
      hwRef.setManualCustomer({
        id: 'c-1',
        customerCode: 'F-001',
        fullName: 'Farmer One',
        mobileNumber: '+919000000001',
        village: 'V1',
        preferredCategory: 'COW',
        permittedCategories: ['COW'],
        status: 'ACTIVE',
      })
      await hwRef.refreshSession()
    })

    // Only the explicit refreshSession() call should hit /collections/sessions/active; zero directory/rate/live storms
    expect(countByPath('/customers/directory-sync')).toBe(1)
    expect(countByPath('/identity/face/templates')).toBe(1)
    expect(countByPath('/rates/sync')).toBe(1)
    expect(countByPath('/rate-charts')).toBe(1)
    expect(countByPath('/collections/snf-formula')).toBe(1)
    expect(countByPath('/dairies/dairy-1/entitlement')).toBe(1)
    expect(countByPath('/auth/server-time')).toBe(1)
    expect(fetchLog.length).toBe(baselineTotal + 1)
  })

  it('Startup 7-9: handles unauthenticated mount -> login -> logout (clears memory, preserves IndexedDB) -> subsequent login', async () => {
    installMockFetch()

    let authRef!: ReturnType<typeof useAuth>
    let hwRef!: ReturnType<typeof useHardware>
    const Harness: React.FC = () => {
      authRef = useAuth()
      hwRef = useHardware()
      return <span>{authRef.isAuthenticated ? 'AUTH' : 'ANON'}</span>
    }

    render(
      <AuthProvider>
        <HardwareProvider>
          <Harness />
        </HardwareProvider>
      </AuthProvider>
    )

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })

    // Unauthenticated mount must not fire authenticated tenant APIs
    expect(countByPath('/collections/sessions/active')).toBe(0)
    expect(countByPath('/customers/directory-sync')).toBe(0)
    expect(countByPath('/rates/sync')).toBe(0)

    // Seed offline queue record to verify logout preserves IndexedDB data
    mockLocalDbState.queue.set('offline-col-1', {
      clientIntakeUuid: 'offline-col-1',
      status: 'PENDING',
      syncQueueStatus: 'PENDING',
      transaction: { dairyId: 'dairy-1', customerId: 'c-1' },
    })

    // Login event via AuthContext.loginWithOtp() triggers exactly ONE bootstrap
    stationCredentialStore.setCredentials('KIOSK-01', 'station-secret')
    const token1 = createFakeJwt({ userId: 'op-1', deviceId: 'KIOSK-01', organizationId: 'dairy-1', jti: 'login-1' })
    const verifySpy = vi.spyOn(authApi, 'verifyOtp').mockImplementation(async () => {
      const op: any = {
        id: 'op-1',
        mobileNumber: '+919999999999',
        fullName: 'Operator One',
        dairyId: 'dairy-1',
        centerId: 'center-1',
        dairyName: 'Dairy One',
        dairyCode: 'D1',
        timezone: 'Asia/Kolkata',
        role: 'COLLECTION_OPERATOR',
        sessionToken: token1,
        refreshToken: 'ref-1',
        deviceId: 'KIOSK-01',
      }
      setStoredOperatorAuth(token1, 'dairy-1', op)
      return op
    })

    await act(async () => {
      await authRef.loginWithOtp('+919999999999', '123456')
      await vi.advanceTimersByTimeAsync(600)
    })
    verifySpy.mockRestore()
    expect(countByPath('/customers/directory-sync')).toBe(1)
    expect(countByPath('/rates/sync')).toBe(1)
    expect(countByPath('/collections/sessions/active')).toBe(1)

    // Logout clears in-memory state while preserving IndexedDB queue
    await act(async () => {
      authRef.logout()
      await vi.advanceTimersByTimeAsync(200)
    })
    expect(hwRef.activeSession).toBeNull()
    expect(hwRef.customersList).toHaveLength(0)
    expect(hwRef.enrolledTemplates).toHaveLength(0)
    expect(hwRef.rateCharts.COW).toBeNull()
    expect(mockLocalDbState.queue.has('offline-col-1')).toBe(true)

    // Subsequent login after logout triggers 1 clean bootstrap
    fetchLog.length = 0
    const token2 = createFakeJwt({ userId: 'op-1', deviceId: 'KIOSK-01', organizationId: 'dairy-1', jti: 'login-2' })
    const verifySpy2 = vi.spyOn(authApi, 'verifyOtp').mockImplementation(async () => {
      const op: any = {
        id: 'op-1',
        mobileNumber: '+919999999999',
        fullName: 'Operator One',
        dairyId: 'dairy-1',
        centerId: 'center-1',
        dairyName: 'Dairy One',
        dairyCode: 'D1',
        timezone: 'Asia/Kolkata',
        role: 'COLLECTION_OPERATOR',
        sessionToken: token2,
        refreshToken: 'ref-2',
        deviceId: 'KIOSK-01',
      }
      setStoredOperatorAuth(token2, 'dairy-1', op)
      return op
    })
    await act(async () => {
      await authRef.loginWithOtp('+919999999999', '123456')
      await vi.advanceTimersByTimeAsync(600)
    })
    verifySpy2.mockRestore()
    expect(countByPath('/customers/directory-sync')).toBe(1)
    expect(countByPath('/rates/sync')).toBe(1)

    // Scope change (center-1 -> center-2) triggers fresh bootstrap for center-2
    cleanup()
    fetchLog.length = 0
    seedAuth('dairy-1', 'center-2', 'KIOSK-01')
    render(
      <AuthProvider>
        <HardwareProvider>
          <Harness />
        </HardwareProvider>
      </AuthProvider>
    )
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    expect(countByPath('/customers/directory-sync')).toBe(1)
    expect(fetchLog.some((e) => e.url.includes('centerId=center-2'))).toBe(true)
  })

  it('Duplicate 11-14: concurrent same-scope refreshes share 1 promise, isolate customer vs rate endpoints, isolate scopes, and allow manual sequential refresh', async () => {
    seedAuth('dairy-1', 'center-1', 'KIOSK-01')
    installMockFetch({ delayMs: 25 })

    let hwRef!: ReturnType<typeof useHardware>
    const Harness: React.FC = () => {
      hwRef = useHardware()
      return null
    }

    render(
      <AuthProvider>
        <HardwareProvider>
          <Harness />
        </HardwareProvider>
      </AuthProvider>
    )

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })

    // Clear initial bootstrap counts so we test explicit concurrent & sequential refresh behavior cleanly
    fetchLog.length = 0

    // 11. Concurrent refreshCustomersAndTemplates for same scope
    await act(async () => {
      const p1 = hwRef.refreshCustomersAndTemplates('dairy-1', 'center-1')
      const p2 = hwRef.refreshCustomersAndTemplates('dairy-1', 'center-1')
      await vi.advanceTimersByTimeAsync(200)
      await Promise.all([p1, p2])
    })
    expect(countByPath('/customers/directory-sync')).toBe(1)
    expect(countByPath('/identity/face/templates')).toBe(1)
    expect(countByPath('/rfid/dairy-debit')).toBe(1)
    // Must NOT touch unrelated rate/snf/entitlement/server-time endpoints
    expect(countByPath('/rates/sync')).toBe(0)
    expect(countByPath('/rate-charts')).toBe(0)
    expect(countByPath('/sales/rates')).toBe(0)
    expect(countByPath('/collections/snf-formula')).toBe(0)
    expect(countByPath('/dairies/dairy-1/entitlement')).toBe(0)
    expect(countByPath('/auth/server-time')).toBe(0)

    fetchLog.length = 0

    // 12. Concurrent refreshRateCharts for same scope
    await act(async () => {
      const p1 = hwRef.refreshRateCharts('dairy-1', 'center-1')
      const p2 = hwRef.refreshRateCharts('dairy-1', 'center-1')
      await vi.advanceTimersByTimeAsync(200)
      await Promise.all([p1, p2])
    })
    expect(countByPath('/rates/sync')).toBe(1)
    expect(countByPath('/rate-charts')).toBe(1)
    expect(countByPath('/sales/rates')).toBe(1)
    expect(countByPath('/collections/snf-formula')).toBe(1)
    expect(countByPath('/dairies/dairy-1/entitlement')).toBe(1)
    expect(countByPath('/auth/server-time')).toBe(1)
    // Must NOT touch customer/template/debit endpoints
    expect(countByPath('/customers/directory-sync')).toBe(0)
    expect(countByPath('/identity/face/templates')).toBe(0)
    expect(countByPath('/rfid/dairy-debit')).toBe(0)

    fetchLog.length = 0

    // 13. Different scopes must NOT share requests
    await act(async () => {
      const p1 = hwRef.refreshCustomersAndTemplates('dairy-1', 'center-1')
      const p2 = hwRef.refreshCustomersAndTemplates('dairy-1', 'center-2')
      await vi.advanceTimersByTimeAsync(200)
      await Promise.all([p1, p2])
    })
    expect(countByPath('/customers/directory-sync')).toBe(2)

    fetchLog.length = 0

    // 14. Sequential manual refresh after completion executes a fresh legitimate request
    await act(async () => {
      const p = hwRef.refreshCustomersAndTemplates('dairy-1', 'center-1')
      await vi.advanceTimersByTimeAsync(200)
      await p
    })
    expect(countByPath('/customers/directory-sync')).toBe(1)
  })

  it('Network Lifecycle 15-20: idempotent init, exact listener cleanup, single sync subscription, burst coalescing, and bounded backoff', async () => {
    installMockFetch({ delayMs: 20 })
    const winAddSpy = vi.spyOn(window, 'addEventListener')
    const winRemoveSpy = vi.spyOn(window, 'removeEventListener')
    const docAddSpy = vi.spyOn(document, 'addEventListener')
    const docRemoveSpy = vi.spyOn(document, 'removeEventListener')

    // 15. Repeated networkManager.init() does not stack listeners
    networkManager.init()
    networkManager.init()
    networkManager.init()

    const addedWinTypes = winAddSpy.mock.calls.map((c) => c[0]).filter((t) => ['online', 'offline', 'focus'].includes(String(t)))
    expect(addedWinTypes).toEqual(['online', 'offline', 'focus'])
    const addedVis = docAddSpy.mock.calls.filter((c) => c[0] === 'visibilitychange')
    expect(addedVis).toHaveLength(1)

    // Let initial 100ms probe settle first
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })
    fetchLog.length = 0

    // 19a. Concurrent forced probes share 1 in-flight request
    await act(async () => {
      const p1 = networkManager.checkReachability(true)
      const p2 = networkManager.checkReachability(true)
      await vi.advanceTimersByTimeAsync(100)
      await Promise.all([p1, p2])
    })
    expect(countByPath('/health/live')).toBe(1)

    // 19b. Online/focus/visibility bursts coalesce into 1 debounced probe
    fetchLog.length = 0
    await act(async () => {
      window.dispatchEvent(new Event('online'))
      window.dispatchEvent(new Event('focus'))
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(1600)
    })
    expect(countByPath('/health/live')).toBe(1)

    // 17. Repeated syncEngine.init() creates only one restored-network subscription
    const triggerSpy = vi.spyOn(syncEngine, 'triggerSync').mockResolvedValue({ processed: 0, succeeded: 0, failed: 0 })
    await syncEngine.init()
    await syncEngine.init()

    networkManager.setStatus('BROWSER_OFFLINE')
    networkManager.setStatus('ONLINE')
    expect(triggerSpy).toHaveBeenCalledTimes(1)

    // 18. syncEngine.destroy() unsubscribes restored listener
    syncEngine.destroy()
    networkManager.setStatus('BROWSER_OFFLINE')
    networkManager.setStatus('ONLINE')
    expect(triggerSpy).toHaveBeenCalledTimes(1)

    // 16. networkManager.destroy() removes exact attached listeners
    networkManager.destroy()
    const removedWinTypes = winRemoveSpy.mock.calls.map((c) => c[0]).filter((t) => ['online', 'offline', 'focus'].includes(String(t)))
    expect(removedWinTypes).toEqual(['online', 'offline', 'focus'])
    const removedVis = docRemoveSpy.mock.calls.filter((c) => c[0] === 'visibilitychange')
    expect(removedVis).toHaveLength(1)

    // 20. Probe retry backoff remains bounded when backend is unreachable
    fetchLog.length = 0
    installMockFetch({ healthStatus: 503 })
    networkManager.setStatus('BACKEND_UNREACHABLE')
    networkManager.init()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000)
    })
    // Initial (100ms) + exponential backoff (10s/20s/40s/60s): bounded <= 5 probes in 2 minutes, never 1/sec
    expect(countByPath('/health/live')).toBeGreaterThanOrEqual(2)
    expect(countByPath('/health/live')).toBeLessThanOrEqual(5)
  })

  it('Idle Dashboard (>= 10 min): zero polling of directory, templates, rate-charts, server-time, or active session; intended probe & PWA cadence only', async () => {
    seedAuth('dairy-1', 'center-1', 'KIOSK-01')
    installMockFetch()
    pwaService.init()

    render(
      <StrictMode>
        <AuthProvider>
          <HardwareProvider>
            <CustomerIdentityPanel onCustomerSelected={vi.fn()} onOpenManualSearch={vi.fn()} />
          </HardwareProvider>
        </AuthProvider>
      </StrictMode>
    )

    await act(async () => {
      await vi.advanceTimersByTimeAsync(11 * 60 * 1000)
    })

    expect(countByPath('/customers/directory-sync')).toBe(1)
    expect(countByPath('/identity/face/templates')).toBe(1)
    expect(countByPath('/rates/sync')).toBe(1)
    expect(countByPath('/rate-charts')).toBe(1)
    expect(countByPath('/sales/rates')).toBe(1)
    expect(countByPath('/collections/snf-formula')).toBe(1)
    expect(countByPath('/dairies/dairy-1/entitlement')).toBe(1)
    expect(countByPath('/auth/server-time')).toBe(1)
    expect(countByPath('/collections/sessions/active')).toBe(1)
    expect(countByPath('/rfid/dairy-debit')).toBe(1)
    // 1 initial probe + 10-11 periodic 60s probes in 11 minutes
    expect(countByPath('/health/live')).toBeGreaterThanOrEqual(11)
    expect(countByPath('/health/live')).toBeLessThanOrEqual(12)
    // 1 initial check + 2 periodic 5-minute PWA checks in 11 minutes
    expect(countByPath('/version.json')).toBe(3)
  })

  it('Offline & Financial Safety 21-26: idempotent sync, retry backoff, multi-tab lock, non-deduped POST, and tombstone/revocation propagation', async () => {
    seedAuth('dairy-1', 'center-1', 'KIOSK-01')

    // 21 & 22 & 23 & 24: Offline collection queue, 503 retry, idempotent replay, POST never deduplicated
    const originalLease = 'lease.jwt.sig-123'
    mockLocalDbState.queue.set('intake-uuid-1', {
      clientIntakeUuid: 'intake-uuid-1',
      transactionId: 'intake-uuid-1',
      syncQueueStatus: 'PENDING',
      status: 'PENDING',
      retryCount: 0,
      transaction: {
        id: 'intake-uuid-1',
        dairyId: 'dairy-1',
        centerId: 'center-1',
        customerId: 'cust-1',
        sessionId: 'sess-1',
        milkCategory: 'COW',
        weightLiters: 10,
        fatPercentage: 4.2,
        snfPercentage: 8.5,
        appliedRatePerLiter: 42,
        totalAmount: 420,
        date: '2026-12-06',
        shift: 'MORNING',
        deviceCapturedAt: '2026-12-06T06:00:00Z',
        timestamp: '2026-12-06T06:00:00Z',
        identificationMethod: 'MANUAL_SEARCH',
        deviceId: 'KIOSK-01',
        idempotencyKey: 'SYNC-intake-uuid-1',
        offlineAuthorizationToken: originalLease,
        rateChartVersion: 1,
        provenance: { weightSource: 'MANUAL', fatSource: 'MANUAL', snfSource: 'MANUAL', clrSource: 'MANUAL' },
      },
    })

    let bulkAttempts = 0
    const receivedKeys: string[] = []
    installMockFetch({
      bulkSyncImpl: (body) => {
        bulkAttempts += 1
        for (const t of body.transactions || []) {
          receivedKeys.push(t.idempotencyKey)
        }
        if (bulkAttempts === 1) {
          return new Response(JSON.stringify({ message: 'Service Unavailable' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        return new Response(
          JSON.stringify({
            results: [
              {
                clientIntakeUuid: 'intake-uuid-1',
                idempotencyKey: 'SYNC-intake-uuid-1',
                status: 'ACCEPTED',
                serverTransactionId: 'srv-txn-1',
                receiptNumber: 'RCP-001',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      },
    })

    networkManager.init()
    networkManager.setStatus('ONLINE')
    await syncEngine.init()
    const firstRun = await syncEngine.triggerSync()
    expect(firstRun.succeeded).toBe(0)
    expect(mockLocalDbState.queue.get('intake-uuid-1')?.syncQueueStatus).toBe('RETRYABLE')

    // Advance past networkManager's recovery probe window (20s) so backend recovery -> sync retry executes with same idempotencyKey
    await act(async () => {
      await vi.advanceTimersByTimeAsync(35_000)
    })
    expect(bulkAttempts).toBe(2)
    expect(receivedKeys).toEqual(['SYNC-intake-uuid-1', 'SYNC-intake-uuid-1'])
    expect(mockLocalDbState.queue.get('intake-uuid-1')?.syncQueueStatus).toBe('SYNCED')

    // 24. Explicit POST requests are NEVER deduplicated
    fetchLog.length = 0
    await Promise.all([
      collectionsApi.bulkSync({ batchId: 'b1', schemaVersion: 1, deviceId: 'KIOSK-01', transactions: [] }),
      collectionsApi.bulkSync({ batchId: 'b1', schemaVersion: 1, deviceId: 'KIOSK-01', transactions: [] }),
    ])
    expect(countByPath('/collections/sync/bulk')).toBe(2)

    // 25. Multi-tab locking prevents overlapping lock execution
    let releaseFirst!: () => void
    const firstLockDone = new Promise<void>((r) => {
      releaseFirst = r
    })
    const lockKey = multiTabLock.getLockKey('dairy-1', 'center-1')
    const pA = multiTabLock.withLock(lockKey, async () => {
      await firstLockDone
      return 'A'
    })
    const pB = await multiTabLock.withLock(lockKey, async () => 'B')
    expect(pB.executed).toBe(false)
    releaseFirst()
    expect((await pA).result).toBe('A')

    // 26. Tombstones and biometric template revocations propagate properly on refresh
    vi.spyOn(biometricKeystore, 'encryptEmbedding').mockResolvedValue({
      keyVersion: 1,
      algorithm: 'AES-GCM',
      ivBase64: 'iv',
      ciphertextBase64: 'ct',
    } as any)
    vi.spyOn(biometricKeystore, 'decryptEmbedding').mockResolvedValue(new Array(128).fill(0.1))

    installMockFetch({
      directoryCustomers: [
        {
          id: 'cust-active',
          farmerCode: 'F-002',
          fullName: 'Active Farmer',
          mobileNumber: '+919000000002',
          village: 'V2',
          organizationId: 'dairy-1',
          centerId: 'center-1',
          status: 'ACTIVE',
          registrationStatus: 'APPROVED',
        },
      ],
      tombstones: [{ customerId: 'cust-deleted', reason: 'DELETED', updatedAt: '2026-12-06T09:00:00Z' }],
      templates: [
        {
          templateId: 'tpl-active',
          customerId: 'cust-active',
          dairyId: 'dairy-1',
          centerId: 'center-1',
          embedding: new Array(128).fill(0.1),
          status: 'ACTIVE',
          revocationVersion: 2,
        },
        {
          templateId: 'tpl-revoked',
          customerId: 'cust-revoked',
          dairyId: 'dairy-1',
          centerId: 'center-1',
          embedding: new Array(128).fill(0.2),
          status: 'REVOKED',
          revocationVersion: 3,
        },
      ],
    })

    let hwRef!: ReturnType<typeof useHardware>
    const Harness: React.FC = () => {
      hwRef = useHardware()
      return null
    }
    render(
      <AuthProvider>
        <HardwareProvider>
          <Harness />
        </HardwareProvider>
      </AuthProvider>
    )
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })
    expect(mockLocalDbState.tombstonesApplied.some((t) => t.customerId === 'cust-deleted')).toBe(true)
    expect(mockLocalDbState.templates).toHaveLength(1)
    expect(mockLocalDbState.templates[0].templateId).toBe('tpl-active')
    expect(hwRef.enrolledTemplates).toHaveLength(1)

    // Offline rate chart calculation remains functional
    const calc = ratesApi.calculateRate('COW', 4.0, 8.5, null, { weightLiters: 5 })
    expect(calc.isValid).toBe(false)
  })
})
