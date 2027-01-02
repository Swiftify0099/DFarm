// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

// ============================================================================
// Hoisted Mocks
// ============================================================================
const {
  mockMatchFace,
  mockDetect,
  mockGenerateEmbedding,
  mockLocalMatch,
  mockBulkSync,
  mockGetServerTime,
  mockQueue,
  mockCompleted,
  mockLocalDB,
  mockAuthState,
  mockOnlineState,
} = vi.hoisted(() => {
  const mockQueue = new Map<string, any>()
  const mockCompleted = new Map<string, any>()
  const mockAuthState = {
    token: 'tok-op-25',
    dairyId: 'dairy-a',
    centerId: 'center-1',
    deviceId: 'KIOSK-25',
    operatorId: 'op-25',
    isAuthenticated: true,
  }
  const mockOnlineState = { online: true }

  const mockLocalDB = {
    getOfflineQueue: vi.fn(async () => Array.from(mockQueue.values()).map((i) => ({ ...i }))),
    getEligibleQueueItems: vi.fn(async (limit = 100) => {
      const now = Date.now()
      return Array.from(mockQueue.values())
        .filter((i) => {
          const st = i.syncQueueStatus || i.status
          if (st !== 'PENDING' && st !== 'QUEUED' && st !== 'RETRYABLE' && st !== 'FAILED') {
            return false
          }
          const nextAt = i.nextAttemptAt || i.nextRetryAt
          if (nextAt && Date.parse(nextAt) > now) return false
          return true
        })
        .slice(0, limit)
        .map((i) => ({ ...i }))
    }),
    getPendingRegistrations: vi.fn(async () => []),
    getDairyMilkSalesQueue: vi.fn(async () => []),
    recoverStaleSyncingItems: vi.fn(async () => 0),
    getSessionOfflineAuth: vi.fn(async () => null),
    markTransactionsSyncing: vi.fn(async (uuids: string[]) => {
      for (const u of uuids) {
        const q = mockQueue.get(u)
        if (q) {
          q.status = 'SYNCING'
          q.syncQueueStatus = 'SYNCING'
        }
        const c = mockCompleted.get(u)
        if (c && c.syncStatus !== 'SYNCED_CLOUD') c.syncStatus = 'SYNCING'
      }
    }),
    markTransactionSynced: vi.fn(async (uuid: string, data: any) => {
      mockQueue.delete(uuid)
      const c = mockCompleted.get(uuid)
      if (c) {
        c.syncStatus = 'SYNCED_CLOUD'
        c.serverTransactionId = data.serverTransactionId
        c.receiptNumber = data.receiptNumber
      }
    }),
    markTransactionRetryable: vi.fn(async (uuid: string, data: any) => {
      const q = mockQueue.get(uuid)
      if (q) {
        q.status = 'RETRYABLE'
        q.syncQueueStatus = 'RETRYABLE'
        q.retryCount = (q.retryCount || 0) + 1
        q.errorCode = data.errorCode || null
        q.errorReason = data.errorReason
        q.lastError = data.errorReason
        q.nextRetryAt = data.nextRetryAt
        q.nextAttemptAt = data.nextRetryAt
      }
      const c = mockCompleted.get(uuid)
      if (c) {
        c.syncStatus = 'RETRYABLE'
        c.syncErrorCode = data.errorCode || null
        c.syncErrorMessage = data.errorReason
      }
    }),
    markTransactionRejected: vi.fn(async (uuid: string, data: any) => {
      const targetStatus = data.status || 'REJECTED'
      const q = mockQueue.get(uuid)
      if (q) {
        q.status = targetStatus
        q.syncQueueStatus = targetStatus
        q.errorCode = data.errorCode || null
        q.errorReason = data.errorMessage || null
        q.lastError = data.errorMessage || null
        q.nextRetryAt = null
        q.nextAttemptAt = null
        if (typeof data.retryCount === 'number') q.retryCount = data.retryCount
      }
      const c = mockCompleted.get(uuid)
      if (c) {
        c.syncStatus = targetStatus
        c.syncErrorCode = data.errorCode || null
        c.syncErrorMessage = data.errorMessage || null
      }
    }),
    markTransactionAuthRequired: vi.fn(async (uuid: string, data: any) => {
      const q = mockQueue.get(uuid)
      if (q) {
        q.status = 'AUTH_REQUIRED'
        q.syncQueueStatus = 'AUTH_REQUIRED'
        q.errorCode = data.errorCode || 'AUTH_REQUIRED'
        q.errorReason = data.errorReason
      }
      const c = mockCompleted.get(uuid)
      if (c) c.syncStatus = 'AUTH_REQUIRED'
    }),
    markTransactionDeviceAuthRequired: vi.fn(async (uuid: string, data: any) => {
      const q = mockQueue.get(uuid)
      if (q) {
        q.status = 'DEVICE_AUTH_REQUIRED'
        q.syncQueueStatus = 'DEVICE_AUTH_REQUIRED'
        q.errorCode = data.errorCode || 'OFFLINE_DEVICE_AUTH_REQUIRED'
        q.errorReason = data.errorReason
      }
      const c = mockCompleted.get(uuid)
      if (c) c.syncStatus = 'DEVICE_AUTH_REQUIRED'
    }),
    markTransactionWaitingCustomerDependency: vi.fn(async () => {}),
    requeueManualReviewTransactions: vi.fn(async (params: any) => {
      let requeuedCount = 0
      const skippedIds: string[] = []
      for (const uuid of params.clientIntakeUuids) {
        const q = mockQueue.get(uuid)
        if (!q) {
          skippedIds.push(uuid)
          continue
        }
        const st = q.syncQueueStatus || q.status
        if (st !== 'MANUAL_REVIEW' && st !== 'REJECTED') {
          skippedIds.push(uuid)
          continue
        }
        q.manualRetryHistory = [
          ...(q.manualRetryHistory || []),
          {
            requestedBy: params.requestedBy,
            requestedAt: new Date().toISOString(),
            reason: params.reason,
            previousStatus: st,
            previousErrorCode: q.errorCode,
            previousRetryCount: q.retryCount || 0,
          },
        ]
        q.status = 'PENDING'
        q.syncQueueStatus = 'PENDING'
        q.retryCount = 0
        q.errorCode = null
        q.errorReason = null
        q.nextRetryAt = null
        q.nextAttemptAt = null
        const c = mockCompleted.get(uuid)
        if (c && c.syncStatus !== 'SYNCED_CLOUD') c.syncStatus = 'PENDING_OFFLINE'
        requeuedCount++
      }
      return { requeuedCount, skippedIds }
    }),
    getQueueSummary: vi.fn(async () => {
      const items = Array.from(mockQueue.values())
      const count = (statuses: string[]) =>
        items.filter((i) => statuses.includes(i.syncQueueStatus || i.status)).length
      return {
        total: items.length,
        pending: count(['PENDING', 'QUEUED']),
        waitingCustomerReconciliation: count(['WAITING_CUSTOMER_RECONCILIATION']),
        waitingCustomerApproval: count(['WAITING_CUSTOMER_APPROVAL']),
        syncing: count(['SYNCING']),
        synced: count(['SYNCED', 'RESOLVED']),
        retryable: count(['RETRYABLE', 'FAILED']),
        rejected: count(['REJECTED']),
        manualReview: count(['MANUAL_REVIEW']),
        authRequired: count(['AUTH_REQUIRED']),
        deviceAuthRequired: count(['DEVICE_AUTH_REQUIRED']),
        deviceBlocked: count(['DEVICE_BLOCKED']),
      }
    }),
  }

  return {
    mockMatchFace: vi.fn(),
    mockDetect: vi.fn(),
    mockGenerateEmbedding: vi.fn(),
    mockLocalMatch: vi.fn(),
    mockBulkSync: vi.fn(),
    mockGetServerTime: vi.fn(),
    mockQueue,
    mockCompleted,
    mockLocalDB,
    mockAuthState,
    mockOnlineState,
  }
})

vi.mock('@/face-ai', async () => {
  const actual = await vi.importActual<any>('@/face-ai')
  return {
    ...actual,
    yuNetDetector: {
      initialize: vi.fn(async () => true),
      isModelReady: vi.fn(() => true),
      getLoadError: vi.fn(() => null),
      detect: mockDetect,
    },
    sFaceEmbedder: {
      initialize: vi.fn(async () => true),
      isModelReady: vi.fn(() => true),
      getLoadError: vi.fn(() => null),
      generateEmbedding: mockGenerateEmbedding,
    },
    DairyFaceMatcher: {
      match: mockLocalMatch,
    },
  }
})

vi.mock('@/api/client', () => ({
  identityApi: { matchFace: mockMatchFace },
  collectionsApi: { bulkSync: mockBulkSync },
  customersApi: { reconcileProvisional: vi.fn(), getStatus: vi.fn() },
  salesApi: { syncBulkSales: vi.fn(async () => ({ results: [] })) },
  timeApi: { getServerTime: mockGetServerTime },
  getStoredOperatorAuth: () => ({ ...mockAuthState }),
}))

vi.mock('@/services/local-storage', () => ({ localDB: mockLocalDB }))

vi.mock('@/services/multi-tab-lock', () => ({
  multiTabLock: {
    getLockKey: (d: string, c?: string | null) => `lock:${d}:${c || 'org'}`,
    isWebLockHeld: vi.fn(async () => false),
    withLock: vi.fn(async (_k: string, fn: () => Promise<any>) => ({
      executed: true,
      result: await fn(),
    })),
  },
}))

vi.mock('@/services/network-manager', () => ({
  networkManager: {
    isOnline: () => mockOnlineState.online,
    subscribeRestored: vi.fn(() => () => {}),
    reportApiResult: vi.fn(),
  },
}))

vi.mock('@/services/pwa-service', () => ({
  pwaService: {
    beginCriticalOperation: vi.fn(),
    endCriticalOperation: vi.fn(),
  },
}))

import {
  useCamera,
  ONLINE_FACE_MATCH_COOLDOWN_MS,
  LOCAL_FACE_INFERENCE_INTERVAL_MS,
} from '@/hooks/useCamera'
import { CollectionSyncEngine } from '@/services/sync-engine'

function makeUnitVec(axis: number, dim = 128): number[] {
  const vec = new Array(dim).fill(0)
  vec[axis % dim] = 1
  return vec
}

function makeQueueEntry(uuid: string, overrides: any = {}) {
  const txn = {
    id: uuid,
    clientIntakeUuid: uuid,
    idempotencyKey: `IDEMP-${uuid}`,
    dairyId: 'dairy-a',
    centerId: 'center-1',
    sessionId: 'sess-1',
    customerId: 'cust-1',
    customerCode: 'F001',
    customerName: 'Ramesh',
    milkCategory: 'BUFFALO',
    weightLiters: 10.5,
    fatPercentage: 6.5,
    snfPercentage: 8.8,
    appliedRatePerLiter: 55,
    totalAmount: 577.5,
    date: '2027-01-02',
    shift: 'MORNING',
    timestamp: '2027-01-02T01:00:00.000Z',
    deviceCapturedAt: '2027-01-02T01:00:00.000Z',
    deviceId: 'KIOSK-25',
    rateChartVersion: 1,
    offlineAuthorizationToken: `lease-token-${uuid}`,
    identificationMethod: 'MANUAL',
    syncStatus: 'PENDING_OFFLINE',
    ...(overrides.transaction || {}),
  }
  const entry = {
    eventId: `EVT-${uuid}`,
    transactionId: uuid,
    clientIntakeUuid: uuid,
    customerCode: txn.customerCode,
    customerName: txn.customerName,
    timestamp: txn.timestamp,
    retryCount: 0,
    status: 'PENDING',
    syncQueueStatus: 'PENDING',
    errorReason: null,
    errorCode: null,
    lastAttemptedAt: null,
    nextRetryAt: null,
    nextAttemptAt: null,
    offlineAuthorizationToken: txn.offlineAuthorizationToken,
    ...overrides,
    transaction: txn,
  }
  mockQueue.set(uuid, entry)
  mockCompleted.set(uuid, { ...txn })
  return entry
}

async function flushMicrotasks(rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve()
  }
}

// ============================================================================
// P24-COL-001 — FACE MATCH API THROTTLE & SECURITY TESTS
// ============================================================================
describe('Phase 25A — P24-COL-001 Face Match Throttle & Cancellation', () => {
  let rafQueue: FrameRequestCallback[] = []
  let rafId = 0

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-01-02T06:00:00.000Z'))
    rafQueue = []
    rafId = 0
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb)
      return ++rafId
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [{ stop: vi.fn() }],
        })),
      },
    })
    mockDetect.mockReset()
    mockGenerateEmbedding.mockReset()
    mockLocalMatch.mockReset()
    mockMatchFace.mockReset()
    mockDetect.mockResolvedValue([
      {
        confidence: 0.95,
        boundingBox: { x: 10, y: 10, width: 100, height: 100 },
        landmarks: {
          rightEye: { x: 30, y: 40 },
          leftEye: { x: 70, y: 40 },
          noseTip: { x: 50, y: 60 },
          rightMouthCorner: { x: 35, y: 80 },
          leftMouthCorner: { x: 65, y: 80 },
        },
      },
    ])
    mockLocalMatch.mockReturnValue({
      isMatch: false,
      matchedCustomer: null,
      confidenceScore: 0,
      similarity: 0.1,
      threshold: 0.363,
      rejectionReason: 'NO_MATCH_BELOW_THRESHOLD',
    })
    mockMatchFace.mockResolvedValue({
      isMatch: false,
      matchedCustomer: null,
      similarity: 0.1,
      confidenceScore: 0,
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  async function mountAndStartCamera(props: Partial<Parameters<typeof useCamera>[0]> = {}) {
    const onCustomerMatched = vi.fn()
    const rendered = renderHook(
      (p: Parameters<typeof useCamera>[0]) => useCamera(p),
      {
        initialProps: {
          activeDairyId: 'dairy-a',
          activeCenterId: 'center-1',
          enrolledTemplates: [],
          customersMap: new Map(),
          onCustomerMatched,
          isRecognitionLocked: false,
          ...props,
        },
      }
    )

    const fakeVideo: any = {
      readyState: 4,
      paused: false,
      ended: false,
      videoWidth: 640,
      videoHeight: 480,
      muted: true,
      playsInline: true,
      autoplay: true,
      srcObject: null,
      play: vi.fn(async () => {}),
      pause: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }
    rendered.result.current.videoRef.current = fakeVideo

    await act(async () => {
      await rendered.result.current.startCamera()
    })

    return { ...rendered, onCustomerMatched }
  }

  async function runOneFrame(advanceMs: number) {
    vi.advanceTimersByTime(advanceMs)
    const callbacks = rafQueue.splice(0, rafQueue.length)
    await act(async () => {
      for (const cb of callbacks) {
        await cb(performance.now())
      }
      await flushMicrotasks(10)
    })
  }

  it('bounds online POST /identity/face/match for the same unknown face across 30 seconds', async () => {
    const faceA = makeUnitVec(0)
    mockGenerateEmbedding.mockResolvedValue({ embedding: faceA, latencyMs: 5 })

    await mountAndStartCamera()

    // Simulate 30s at 1000ms ticks (would trigger ~50 POSTs previously at 600ms!)
    for (let t = 0; t <= 30_000; t += 1_000) {
      await runOneFrame(t === 0 ? 1_000 : 1_000)
    }

    // With 8,000ms per-face cooldown over 30s: at most 4 online attempts (t=1s, 9s, 17s, 25s)
    expect(mockMatchFace.mock.calls.length).toBeGreaterThanOrEqual(1)
    expect(mockMatchFace.mock.calls.length).toBeLessThanOrEqual(
      Math.ceil(31_000 / ONLINE_FACE_MATCH_COOLDOWN_MS)
    )
    // Verify AbortSignal was passed to identityApi.matchFace
    expect(mockMatchFace.mock.calls[0]?.[3]?.signal).toBeInstanceOf(AbortSignal)
  })

  it('allows a genuinely different unknown face immediately while keeping same face on cooldown', async () => {
    const faceA = makeUnitVec(0)
    const faceB = makeUnitVec(1) // orthogonal -> similarity 0.0
    mockGenerateEmbedding.mockResolvedValueOnce({ embedding: faceA, latencyMs: 5 })
    mockGenerateEmbedding.mockResolvedValueOnce({ embedding: faceA, latencyMs: 5 })
    mockGenerateEmbedding.mockResolvedValueOnce({ embedding: faceB, latencyMs: 5 })

    await mountAndStartCamera()
    await runOneFrame(LOCAL_FACE_INFERENCE_INTERVAL_MS + 10)
    expect(mockMatchFace).toHaveBeenCalledTimes(1)

    // Repeat same unknown face within cooldown -> deduplicated
    await runOneFrame(LOCAL_FACE_INFERENCE_INTERVAL_MS + 10)
    expect(mockMatchFace).toHaveBeenCalledTimes(1)

    // Genuinely different face -> allowed immediately without waiting 8s!
    await runOneFrame(LOCAL_FACE_INFERENCE_INTERVAL_MS + 10)
    expect(mockMatchFace).toHaveBeenCalledTimes(2)
  })

  it('skips online POST for local match, ambiguity, cross-dairy, center mismatch, and offline', async () => {
    mockGenerateEmbedding.mockResolvedValue({ embedding: makeUnitVec(2), latencyMs: 5 })
    await mountAndStartCamera()

    const blockedCases = [
      { isMatch: true, matchedCustomer: { id: 'c1', status: 'ACTIVE', dairyId: 'dairy-a', centerId: 'center-1' }, confidenceScore: 92, similarity: 0.85, threshold: 0.363 },
      { isMatch: false, matchedCustomer: null, confidenceScore: 50, similarity: 0.5, threshold: 0.363, rejectionReason: 'AMBIGUOUS_SEPARATION_BELOW_MARGIN' },
      { isMatch: false, matchedCustomer: null, confidenceScore: 50, similarity: 0.5, threshold: 0.363, rejectionReason: 'CROSS_DAIRY_BLOCKED' },
      { isMatch: false, matchedCustomer: null, confidenceScore: 50, similarity: 0.5, threshold: 0.363, rejectionReason: 'CENTER_MISMATCH' },
    ]
    for (const r of blockedCases) {
      mockLocalMatch.mockReturnValueOnce(r)
      await runOneFrame(LOCAL_FACE_INFERENCE_INTERVAL_MS + 10)
    }

    // Offline
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    mockLocalMatch.mockReturnValueOnce({
      isMatch: false,
      matchedCustomer: null,
      confidenceScore: 0,
      similarity: 0.1,
      threshold: 0.363,
      rejectionReason: 'NO_MATCH_BELOW_THRESHOLD',
    })
    await runOneFrame(LOCAL_FACE_INFERENCE_INTERVAL_MS + 10)

    expect(mockMatchFace).not.toHaveBeenCalled()
  })

  it('enforces single in-flight guard and aborts/ignores stale response on camera stop or dairy switch', async () => {
    let capturedSignal: AbortSignal | undefined
    let resolveDelayed!: (v: any) => void
    mockGenerateEmbedding.mockResolvedValue({ embedding: makeUnitVec(3), latencyMs: 5 })
    mockMatchFace.mockImplementationOnce((_e: any, _d: any, _c: any, opts?: { signal?: AbortSignal }) => {
      capturedSignal = opts?.signal
      return new Promise((res) => {
        resolveDelayed = res
      })
    })

    const { result, rerender, onCustomerMatched } = await mountAndStartCamera()
    await runOneFrame(LOCAL_FACE_INFERENCE_INTERVAL_MS + 10)
    expect(mockMatchFace).toHaveBeenCalledTimes(1)

    // Different face while first POST is still in-flight -> single in-flight guard prevents overlap
    mockGenerateEmbedding.mockResolvedValueOnce({ embedding: makeUnitVec(4), latencyMs: 5 })
    await runOneFrame(LOCAL_FACE_INFERENCE_INTERVAL_MS + 10)
    expect(mockMatchFace).toHaveBeenCalledTimes(1)

    // Switch dairy mid-flight -> old request MUST abort and stale match MUST be ignored
    await act(async () => {
      rerender({
        activeDairyId: 'dairy-b',
        activeCenterId: 'center-2',
        enrolledTemplates: [],
        customersMap: new Map(),
        onCustomerMatched,
        isRecognitionLocked: false,
      })
      await flushMicrotasks(4)
    })
    expect(capturedSignal?.aborted).toBe(true)

    await act(async () => {
      resolveDelayed({
        isMatch: true,
        matchedCustomer: { id: 'stale-c1', status: 'ACTIVE', dairyId: 'dairy-a', centerId: 'center-1' },
        similarity: 0.9,
        confidenceScore: 95,
      })
      await flushMicrotasks(8)
    })
    expect(result.current.matchedCustomer).toBeNull()
    expect(onCustomerMatched).not.toHaveBeenCalled()

    // Stop camera clears cleanly
    act(() => {
      result.current.stopCamera()
    })
    expect(result.current.isCameraActive).toBe(false)
  })
})

// ============================================================================
// P24-COL-002 — COLLECTION SYNC RETRY LIMITS & ERROR CLASSIFICATION
// ============================================================================
describe('Phase 25A — P24-COL-002 Sync Engine Error Classification & Max Retries', () => {
  let engine: CollectionSyncEngine

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-01-02T06:00:00.000Z'))
    mockQueue.clear()
    mockCompleted.clear()
    mockBulkSync.mockReset()
    mockGetServerTime.mockReset()
    mockGetServerTime.mockResolvedValue({ serverTime: new Date().toISOString() })
    mockOnlineState.online = true
    mockAuthState.isAuthenticated = true
    mockAuthState.dairyId = 'dairy-a'
    mockAuthState.centerId = 'center-1'
    mockAuthState.deviceId = 'KIOSK-25'
    engine = new CollectionSyncEngine({
      maxRetries: 10,
      baseBackoffMs: 1_000,
      maxBackoffMs: 30_000,
    })
  })

  afterEach(() => {
    engine.destroy()
    vi.useRealTimers()
  })

  it('classifies 401 -> AUTH_REQUIRED, 403 DEVICE_BLOCKED -> DEVICE_BLOCKED, generic 403 -> MANUAL_REVIEW without retry', async () => {
    // 1. HTTP 401
    makeQueueEntry('u-401')
    mockBulkSync.mockRejectedValueOnce(Object.assign(new Error('Unauthorized'), { statusCode: 401 }))
    await engine.triggerSync()
    expect(mockQueue.get('u-401').status).toBe('AUTH_REQUIRED')
    expect(engine.getStatus().state).toBe('AUTH_REQUIRED')
    expect(engine.getStatus().nextRetryScheduledAt).toBeNull()

    // 2. HTTP 403 DEVICE_BLOCKED
    mockQueue.clear(); mockCompleted.clear()
    makeQueueEntry('u-blocked')
    mockBulkSync.mockRejectedValueOnce(Object.assign(new Error('Device blocked'), { statusCode: 403, code: 'DEVICE_BLOCKED' }))
    await engine.triggerSync()
    expect(mockQueue.get('u-blocked').status).toBe('DEVICE_BLOCKED')
    expect(engine.getStatus().state).toBe('DEVICE_BLOCKED')
    expect(mockCompleted.get('u-blocked')).toBeTruthy()

    // 3. Generic HTTP 403 (non-DEVICE_BLOCKED) -> MANUAL_REVIEW, ZERO automatic retry!
    mockQueue.clear(); mockCompleted.clear()
    makeQueueEntry('u-403')
    mockBulkSync.mockRejectedValueOnce(Object.assign(new Error('Center access denied'), { statusCode: 403, code: 'FORBIDDEN_CENTER' }))
    await engine.triggerSync()
    expect(mockQueue.get('u-403').status).toBe('MANUAL_REVIEW')
    expect(mockQueue.get('u-403').errorCode).toBe('FORBIDDEN_CENTER')
    expect(mockQueue.get('u-403').transaction.idempotencyKey).toBe('IDEMP-u-403')
    expect(mockQueue.get('u-403').transaction.weightLiters).toBe(10.5)
    expect(engine.getStatus().nextRetryScheduledAt).toBeNull()

    // Advance 2 minutes — must NOT retry!
    vi.advanceTimersByTime(120_000)
    await flushMicrotasks(6)
    expect(mockBulkSync).toHaveBeenCalledTimes(3)
  })

  it.each([
    [400, 'VALIDATION_ERROR'],
    [409, 'IDEMPOTENCY_PAYLOAD_MISMATCH'],
    [422, 'INVALID_MEASUREMENT'],
  ])('moves permanent HTTP %i (%s) directly to MANUAL_REVIEW and preserves data', async (statusCode, code) => {
    makeQueueEntry(`u-${statusCode}`)
    mockBulkSync.mockRejectedValueOnce(Object.assign(new Error(`Error ${code}`), { statusCode, code }))
    await engine.triggerSync()

    const q = mockQueue.get(`u-${statusCode}`)
    expect(q.status).toBe('MANUAL_REVIEW')
    expect(q.errorCode).toBe(code)
    expect(q.transaction.idempotencyKey).toBe(`IDEMP-u-${statusCode}`)
    expect(q.nextRetryAt).toBeNull()
    expect(mockCompleted.get(`u-${statusCode}`).syncStatus).toBe('MANUAL_REVIEW')
  })

  it('respects HTTP 429 Retry-After with bounded positive jitter', async () => {
    makeQueueEntry('u-429')
    mockBulkSync.mockRejectedValueOnce(
      Object.assign(new Error('Too many requests'), { statusCode: 429, code: 'RATE_LIMITED', retryAfter: '12' })
    )
    const before = Date.now()
    await engine.triggerSync()

    const q = mockQueue.get('u-429')
    expect(q.status).toBe('RETRYABLE')
    expect(q.retryCount).toBe(1)
    const delayMs = Date.parse(q.nextRetryAt) - before
    expect(delayMs).toBeGreaterThanOrEqual(12_000)
    expect(delayMs).toBeLessThanOrEqual(14_400)
  })

  it('enforces maxRetries=10 cleanly across 500/503/timeout without double-increment or data loss', async () => {
    makeQueueEntry('u-503')
    mockBulkSync.mockRejectedValue(Object.assign(new Error('Service unavailable'), { statusCode: 503, code: 'BACKEND_503' }))

    // Trigger initial attempt, then let the engine's own scheduled retry timer drive attempts 2..10
    await engine.triggerSync()
    for (let attempt = 2; attempt <= 10; attempt++) {
      await vi.advanceTimersByTimeAsync(60_000)
      await flushMicrotasks(8)
    }

    const q = mockQueue.get('u-503')
    expect(mockBulkSync).toHaveBeenCalledTimes(10)
    expect(q.retryCount).toBe(10)
    expect(q.status).toBe('MANUAL_REVIEW')
    expect(q.errorCode).toBe('MAX_RETRIES_EXCEEDED')
    expect(q.transaction.idempotencyKey).toBe('IDEMP-u-503')
    expect(q.transaction.offlineAuthorizationToken).toBe('lease-token-u-503')
    expect(mockCompleted.get('u-503').syncStatus).toBe('MANUAL_REVIEW')

    // Even after advancing time, no 11th request fires
    await vi.advanceTimersByTimeAsync(120_000)
    await flushMicrotasks(6)
    expect(mockBulkSync).toHaveBeenCalledTimes(10)
  })

  it('never sends an extra network call on restart if persisted retryCount is already at maxRetries', async () => {
    makeQueueEntry('u-restarted', { status: 'RETRYABLE', syncQueueStatus: 'RETRYABLE', retryCount: 10, errorCode: 'BACKEND_500' })
    await engine.triggerSync()

    expect(mockBulkSync).not.toHaveBeenCalled()
    expect(mockQueue.get('u-restarted').status).toBe('MANUAL_REVIEW')
    expect(mockQueue.get('u-restarted').errorCode).toBe('MAX_RETRIES_EXCEEDED')
    expect(mockQueue.get('u-restarted').retryCount).toBe(10)
  })

  it('supports auditable manual recovery and idempotent REPLAYED acknowledgement after lost ACK', async () => {
    makeQueueEntry('u-recover', { status: 'MANUAL_REVIEW', syncQueueStatus: 'MANUAL_REVIEW', errorCode: 'MAX_RETRIES_EXCEEDED', retryCount: 10 })
    makeQueueEntry('u-blocked-stay', { status: 'DEVICE_BLOCKED', syncQueueStatus: 'DEVICE_BLOCKED', errorCode: 'DEVICE_BLOCKED' })

    mockBulkSync.mockResolvedValueOnce({
      batchId: 'b1',
      results: [
        {
          clientIntakeUuid: 'u-recover',
          idempotencyKey: 'IDEMP-u-recover',
          status: 'REPLAYED',
          serverTransactionId: 'srv-123',
          receiptNumber: 'RCP-123',
        },
      ],
    })

    const res = await engine.retryManualReviewItems(['u-recover', 'u-blocked-stay'], {
      requestedBy: 'owner-1',
      reason: 'Backend outage resolved',
    })
    expect(res.requeuedCount).toBe(1)
    expect(res.skippedIds).toEqual(['u-blocked-stay'])

    // Same idempotencyKey replayed -> acknowledged cleanly without duplicate!
    expect(mockBulkSync.mock.calls[0][0].transactions[0].idempotencyKey).toBe('IDEMP-u-recover')
    expect(mockQueue.has('u-recover')).toBe(false)
    expect(mockCompleted.get('u-recover').syncStatus).toBe('SYNCED_CLOUD')
    expect(mockCompleted.get('u-recover').serverTransactionId).toBe('srv-123')
    // DEVICE_BLOCKED record untouched and preserved
    expect(mockQueue.get('u-blocked-stay').status).toBe('DEVICE_BLOCKED')
  })

  it('enforces maxRetries on unmapped responses and item-level RETRYABLE', async () => {
    makeQueueEntry('u-unmapped', { retryCount: 9, status: 'RETRYABLE', syncQueueStatus: 'RETRYABLE' })
    makeQueueEntry('u-item-retry', { retryCount: 9, status: 'RETRYABLE', syncQueueStatus: 'RETRYABLE' })

    mockBulkSync.mockResolvedValueOnce({
      batchId: 'b-mixed',
      results: [
        {
          clientIntakeUuid: 'u-item-retry',
          idempotencyKey: 'IDEMP-u-item-retry',
          status: 'RETRYABLE',
          errorCode: 'TEMP_LOCK',
          errorMessage: 'Row busy',
        },
      ],
    })

    await engine.triggerSync()

    expect(mockQueue.get('u-unmapped').status).toBe('MANUAL_REVIEW')
    expect(mockQueue.get('u-unmapped').errorCode).toBe('MAX_RETRIES_EXCEEDED')
    expect(mockQueue.get('u-unmapped').retryCount).toBe(10)

    expect(mockQueue.get('u-item-retry').status).toBe('MANUAL_REVIEW')
    expect(mockQueue.get('u-item-retry').errorCode).toBe('MAX_RETRIES_EXCEEDED')
    expect(mockQueue.get('u-item-retry').retryCount).toBe(10)
    expect(engine.getStatus().nextRetryScheduledAt).toBeNull()
  })
})
