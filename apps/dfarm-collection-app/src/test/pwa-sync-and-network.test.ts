// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Hoisted module mocks before importing services under test
const { mockStore, mockCollectionsApi, mockCustomersApi, mockSalesApi } = vi.hoisted(() => ({
  mockStore: {
    provisional: new Map<string, any>(),
    queue: new Map<string, any>(),
    salesQueue: new Map<string, any>(),
    markWaitingCalls: [] as Array<{ id: string; opts: any }>,
    markRejectedCalls: [] as Array<{ id: string; opts: any }>,
    markSyncedCalls: [] as Array<{ id: string; opts: any }>,
  },
  mockCollectionsApi: {
    bulkSync: vi.fn(),
    getCustomers: vi.fn(async () => []),
    getRates: vi.fn(async () => []),
    getActiveSession: vi.fn(async () => null),
  },
  mockCustomersApi: {
    reconcileProvisional: vi.fn(),
    getStatus: vi.fn(),
    getBiometricTemplates: vi.fn(async () => []),
  },
  mockSalesApi: {
    getDairyDebitCards: vi.fn(async () => []),
    bulkSyncSales: vi.fn(async () => ({ results: [] })),
  },
}))

vi.mock('@/services/local-storage', () => ({
  localDB: {
    getOfflineQueue: vi.fn(async () => Array.from(mockStore.queue.values())),
    getEligibleQueueItems: vi.fn(async () =>
      Array.from(mockStore.queue.values()).filter((i) => {
        const st = i.syncQueueStatus || i.status
        return st === 'PENDING' || st === 'RETRYABLE' || st === 'WAITING_CUSTOMER_RECONCILIATION' || st === 'WAITING_CUSTOMER_APPROVAL'
      })
    ),
    getPendingRegistrations: vi.fn(async (dairyId: string) =>
      Array.from(mockStore.provisional.values()).filter(
        (c) => (c.dairyId || '').toLowerCase() === dairyId.toLowerCase() && c.reconciliationStatus !== 'REJECTED'
      )
    ),
    savePendingRegistration: vi.fn(async (rec: any) => {
      mockStore.provisional.set(rec.provisionalClientUuid, rec)
    }),
    remapDependentTransactionsCustomer: vi.fn(async () => 0),
    markTransactionWaitingCustomerDependency: vi.fn(async (id: string, opts: any) => {
      mockStore.markWaitingCalls.push({ id, opts })
      const cur = mockStore.queue.get(id)
      if (cur) {
        mockStore.queue.set(id, { ...cur, syncQueueStatus: opts.status, errorCode: opts.errorCode, errorMessage: opts.errorMessage })
      }
    }),
    markTransactionRejected: vi.fn(async (id: string, opts: any) => {
      mockStore.markRejectedCalls.push({ id, opts })
      const cur = mockStore.queue.get(id)
      if (cur) {
        mockStore.queue.set(id, { ...cur, syncQueueStatus: opts.status, errorCode: opts.errorCode, errorMessage: opts.errorMessage })
      }
    }),
    markTransactionSynced: vi.fn(async (id: string, opts: any) => {
      mockStore.markSyncedCalls.push({ id, opts })
    }),
    markTransactionRetryable: vi.fn(async () => {}),
    markTransactionSyncing: vi.fn(async () => {}),
    saveDairyDebitSaleQueueItem: vi.fn(async () => {}),
    getEligibleDairyDebitSales: vi.fn(async () => Array.from(mockStore.salesQueue.values())),
    getDairyDebitSalesQueue: vi.fn(async () => Array.from(mockStore.salesQueue.values())),
    getDairyMilkSalesQueue: vi.fn(async () => Array.from(mockStore.salesQueue.values())),
    saveCustomers: vi.fn(async () => {}),
    saveRateCharts: vi.fn(async () => {}),
    saveSession: vi.fn(async () => {}),
    getOfflineAuthorization: vi.fn(async () => null),
    resetStuckSyncingItems: vi.fn(async () => 0),
    getQueueSummary: vi.fn(async () => ({
      totalPending: 0,
      pending: 0,
      waitingCustomerReconciliation: 0,
      waitingCustomerApproval: 0,
      syncing: 0,
      retryable: 0,
      manualReview: 0,
      rejected: 0,
      deviceAuthRequired: 0,
      deviceBlocked: 0,
      synced: 0,
    })),
  },
}))

vi.mock('@/services/multi-tab-lock', () => ({
  multiTabLock: {
    getLockKey: vi.fn((dairyId: string, centerId?: string) => `lock:${dairyId}:${centerId || 'all'}`),
    withLock: vi.fn(async (_key: string, fn: () => Promise<any>) => ({
      executed: true,
      result: await fn(),
    })),
  },
}))

vi.mock('@/api/client', () => ({
  getApiBaseUrl: () => 'https://api.example.test/api/v1',
  getStoredOperatorAuth: () => ({
    token: 'tok-operator-1',
    dairyId: 'dairy-1111',
    centerId: 'ctr-1',
    deviceId: 'KIOSK-TEST-01',
    operatorId: 'op-1',
    isAuthenticated: true,
  }),
  collectionsApi: mockCollectionsApi,
  customersApi: mockCustomersApi,
  salesApi: mockSalesApi,
  timeApi: {
    getServerTime: vi.fn(async () => ({ serverTime: new Date().toISOString() })),
  },
}))

import { pwaService } from '@/services/pwa-service'
import { networkManager } from '@/services/network-manager'
import { syncEngine } from '@/services/sync-engine'

describe('Collection App 11.1-11.2: PWA Safe Update, Network Reachability & Sync Engine Recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockStore.provisional.clear()
    mockStore.queue.clear()
    mockStore.salesQueue.clear()
    mockStore.markWaitingCalls.length = 0
    mockStore.markRejectedCalls.length = 0
    mockStore.markSyncedCalls.length = 0
    pwaService.resetForTesting()
    networkManager.setSimulatedOffline(false)
    networkManager.setStatus('BROWSER_OFFLINE')
  })

  it('PWA 1.2: detects build info, postpones update during active critical operation, preserves IndexedDB, and applies when idle', async () => {
    const deleteDbSpy = vi.fn()
    Object.defineProperty(window, 'indexedDB', {
      configurable: true,
      value: { deleteDatabase: deleteDbSpy, open: vi.fn() },
    })

    const waitingWorker = {
      postMessage: vi.fn((msg: any, ports?: MessagePort[]) => {
        if (msg?.type === 'GET_VERSION' && ports?.[0]) {
          ports[0].postMessage({ version: 'sw-v2', shellCache: 'dfarm-shell-v2' })
        }
      }),
      state: 'installed',
      addEventListener: vi.fn(),
    }
    const mockReg: any = {
      scope: '/',
      waiting: waitingWorker,
      active: {
        postMessage: vi.fn((msg: any, ports?: MessagePort[]) => {
          if (msg?.type === 'GET_VERSION' && ports?.[0]) {
            ports[0].postMessage({ version: 'sw-v1', shellCache: 'dfarm-shell-v1' })
          }
        }),
        state: 'activated',
      },
      installing: null,
      update: vi.fn(async () => {}),
      addEventListener: vi.fn(),
    }
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        register: vi.fn(async () => mockReg),
        getRegistration: vi.fn(async () => mockReg),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    })

    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ buildVersion: 'v1.0.remote99', appVersion: '1.0.0', gitSha: 'abc1234' }),
    })) as any

    const diag0 = pwaService.getDiagnostics()
    expect(diag0.appVersion).toBeTruthy()
    expect(diag0.buildVersion).toBeTruthy()

    const detected = await pwaService.checkForUpdates(true)
    expect(detected).toBe(true)

    // Register active milk intake critical operation -> update MUST postpone, NOT reload
    pwaService.beginCriticalOperation('intake-1', 'Active milk intake transaction')
    const appliedWhileBusy = await pwaService.applyUpdate(() => true)
    expect(appliedWhileBusy).toBe(false)
    expect(pwaService.getDiagnostics().swStatus).toBe('POSTPONED_UNTIL_IDLE')
    expect(waitingWorker.postMessage).not.toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(deleteDbSpy).not.toHaveBeenCalled()

    // End critical operation -> postponed update safely sends SKIP_WAITING without touching IndexedDB
    pwaService.endCriticalOperation('intake-1')
    await Promise.resolve()
    expect(waitingWorker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(deleteDbSpy).not.toHaveBeenCalled()
  })

  it('Network 2.1: distinguishes BROWSER_OFFLINE, rejects HTML SPA fallback as BACKEND_UNREACHABLE, and emits ONLINE recovery', async () => {
    const onRestoredSpy = vi.fn()
    const unsub = networkManager.subscribeRestored(onRestoredSpy)

    // 1. Browser offline
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    expect(await networkManager.checkReachability(true)).toBe('BROWSER_OFFLINE')

    // 2. Browser online but Cloudflare returns SPA index.html on health check
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'text/html; charset=utf-8' },
    })) as any
    expect(await networkManager.checkReachability(true)).toBe('BACKEND_UNREACHABLE')
    expect(onRestoredSpy).not.toHaveBeenCalled()

    // 3. Backend reachable with genuine JSON response
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ status: 'UP' }),
    })) as any
    expect(await networkManager.checkReachability(true)).toBe('ONLINE')
    expect(onRestoredSpy).toHaveBeenCalledTimes(1)
    unsub()
  })

  it('Sync 2.3: keeps dependent milk transactions in non-destructive WAITING_CUSTOMER_RECONCILIATION on timeout and preserves original offline lease', async () => {
    networkManager.setStatus('ONLINE')

    mockStore.provisional.set('prov-1', {
      provisionalClientUuid: 'prov-1',
      dairyId: 'dairy-1111',
      centerId: 'ctr-1',
      fullName: 'Offline Farmer',
      mobileNumber: '9876543210',
      syncStatus: 'PENDING_RECONCILIATION',
      idempotencyKey: 'rec-prov-1',
    })

    const originalLease = 'hdr.pay.sig-original-lease-123'
    mockStore.queue.set('intake-1', {
      clientIntakeUuid: 'intake-1',
      transactionId: 'intake-1',
      syncQueueStatus: 'PENDING',
      status: 'PENDING',
      transaction: {
        dairyId: 'dairy-1111',
        centerId: 'ctr-1',
        customerId: 'prov-1',
        sessionId: 'ses-closed-1',
        isProvisionalCustomer: true,
        offlineAuthorizationToken: originalLease,
        weightLiters: 5,
        fat: 4.0,
        snf: 8.5,
        ratePerLiter: 45,
        totalAmount: 225,
      },
    })

    // Simulate transient network timeout during provisional reconciliation
    mockCustomersApi.reconcileProvisional.mockRejectedValueOnce(new Error('Network timeout'))

    await syncEngine.triggerSync()

    // Must NOT mark MANUAL_REVIEW! Must keep waiting non-destructively!
    expect(mockStore.markRejectedCalls.length).toBe(0)
    expect(mockStore.markWaitingCalls.some((c) => c.id === 'intake-1' && c.opts.status === 'WAITING_CUSTOMER_RECONCILIATION')).toBe(true)
    expect(mockStore.queue.get('intake-1')?.transaction.offlineAuthorizationToken).toBe(originalLease)
    expect(mockCollectionsApi.bulkSync).not.toHaveBeenCalled()
  })
})
