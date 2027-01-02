// DFarm Collection App — Industrial-Grade Automatic Client Sync Engine
// Orchestrates offline-to-online reconciliation, bounded batching, exponential backoff with jitter,
// multi-tab concurrency protection, crash recovery, and canonical server acknowledgement.
//
// Primary Invariant: Every milk collection is locally committed in IndexedDB before any network relay.
// Retries preserve original clientIntakeUuid, idempotencyKey, and measurement values.

import type {
  OfflineQueueItem,
  ProvisionalCustomerLocalRecord,
  SyncEngineStatus,
} from '@/types'
import type {
  BulkCollectionSyncRequestDTO,
  BulkCollectionSyncResponseDTO,
  BulkCollectionItemDTO,
  BulkCollectionResultItemDTO,
} from '@dfarm/shared-types'
import { localDB } from './local-storage'
import { multiTabLock } from './multi-tab-lock'
import { networkManager } from './network-manager'
import { pwaService } from './pwa-service'
import { collectionsApi, customersApi, salesApi, timeApi, getStoredOperatorAuth } from '@/api/client'

export type SyncEngineListener = (status: SyncEngineStatus) => void
export type SyncCompletedListener = (summary: {
  processed: number
  succeeded: number
  failed: number
  provisionalReconciled?: number
  salesSynced?: number
}) => void

export interface SyncEngineConfig {
  batchSize: number
  maxBatchSize: number
  baseBackoffMs: number
  maxBackoffMs: number
  maxRetries: number
  staleSyncingTimeoutMs: number
}

const DEFAULT_CONFIG: SyncEngineConfig = {
  batchSize: 25, // Conservative client batch size for fast mobile/kiosk processing
  maxBatchSize: 100, // Hard ceiling matching backend bulk limit
  baseBackoffMs: 1000, // 1s base backoff
  maxBackoffMs: 30000, // 30s maximum backoff
  maxRetries: 10,
  staleSyncingTimeoutMs: 60000, // 60s crash recovery threshold
}

export class CollectionSyncEngine {
  private config: SyncEngineConfig
  private isProcessing: boolean = false
  private initialized: boolean = false
  private initPromise: Promise<void> | null = null
  private initGeneration: number = 0
  private unsubNetworkRestored: (() => void) | null = null
  private initialSyncTimer: ReturnType<typeof setTimeout> | null = null
  private listeners: Set<SyncEngineListener> = new Set()
  private syncCompletedListeners: Set<SyncCompletedListener> = new Set()
  private scheduledRetryTimer: any = null
  private provisionalRetryCount: number = 0
  private status: SyncEngineStatus = {
    isSyncing: false,
    state: 'IDLE',
    pendingCount: 0,
    waitingCustomerReconciliationCount: 0,
    waitingCustomerApprovalCount: 0,
    syncingCount: 0,
    syncedCount: 0,
    retryableCount: 0,
    rejectedCount: 0,
    manualReviewCount: 0,
    deviceAuthRequiredCount: 0,
    deviceBlockedCount: 0,
    lastSyncTime: null,
    lastAttemptAt: null,
    lastSyncError: null,
    lastSyncErrorCode: null,
    nextRetryScheduledAt: null,
    currentBatchSize: DEFAULT_CONFIG.batchSize,
  }

  constructor(config: Partial<SyncEngineConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config }
  }

  /**
   * Initializes the sync engine on application startup.
   * Idempotent: recovers stale in-flight records, attaches a single network recovery listener,
   * and refreshes metrics without duplicating listeners or startup timers.
   */
  public async init(): Promise<void> {
    if (this.initialized) return
    if (this.initPromise) return this.initPromise

    const gen = ++this.initGeneration

    const runInit = async () => {
      try {
        const { dairyId, centerId, isAuthenticated } = getStoredOperatorAuth()

        // 1. Crash Recovery: Return interrupted in-flight records to RETRYABLE.
        // When real Chrome Web Locks confirms no live tab holds the sync lock, crash recovery
        // executes immediately without waiting for staleSyncingTimeoutMs.
        let staleThresholdMs = this.config.staleSyncingTimeoutMs
        if (isAuthenticated && dairyId) {
          const lockKey = multiTabLock.getLockKey(dairyId, centerId)
          const webLockHeld = await multiTabLock.isWebLockHeld(lockKey)
          if (webLockHeld === false) {
            staleThresholdMs = 0
          }
        }
        if (gen !== this.initGeneration) return

        const recovered = await localDB.recoverStaleSyncingItems(staleThresholdMs)
        if (gen !== this.initGeneration) return
        if (recovered > 0) {
          console.info(`[SyncEngine] Crash recovery: Safely returned ${recovered} in-flight items to RETRYABLE.`)
        }

        // 2. Subscribe to Network State Manager recovery events (retain unsubscribe for destroy)
        if (this.unsubNetworkRestored) {
          this.unsubNetworkRestored()
          this.unsubNetworkRestored = null
        }
        this.unsubNetworkRestored = networkManager.subscribeRestored(() => {
          console.info('[SyncEngine] Automatic network restoration detected. Triggering sync.')
          this.triggerSync().catch((err) => {
            console.warn('[SyncEngine] Error triggering sync on network recovery:', err)
          })
        })

        // 3. Initial Queue Metrics Refresh
        await this.refreshStatusMetrics()
        if (gen !== this.initGeneration) {
          this.unsubNetworkRestored?.()
          this.unsubNetworkRestored = null
          return
        }

        // 4. Preserve and honor persisted future nextAttemptAt retry schedules across restarts
        await this.scheduleNextPersistedRetry()
        if (gen !== this.initGeneration) {
          this.unsubNetworkRestored?.()
          this.unsubNetworkRestored = null
          return
        }

        this.initialized = true

        // 5. Initial opportunistic sync if already online (only picks up eligible items whose nextAttemptAt has elapsed)
        if (networkManager.isOnline()) {
          if (this.initialSyncTimer) {
            clearTimeout(this.initialSyncTimer)
          }
          this.initialSyncTimer = setTimeout(() => {
            this.initialSyncTimer = null
            if (!this.initialized) return
            this.triggerSync().catch(() => {})
          }, 500)
        }
      } catch (err) {
        console.warn('[SyncEngine] Initialization error:', err)
      } finally {
        if (this.initPromise === pending) {
          this.initPromise = null
        }
      }
    }

    const pending = runInit()
    this.initPromise = pending
    return pending
  }

  public isInitialized(): boolean {
    return this.initialized
  }

  private async scheduleNextPersistedRetry(): Promise<void> {
    try {
      const allItems = await localDB.getOfflineQueue()
      const now = Date.now()
      let earliestFutureMs = Infinity

      for (const item of allItems) {
        const st = item.syncQueueStatus || item.status
        const isRetryable =
          st === 'PENDING' ||
          st === 'QUEUED' ||
          st === 'RETRYABLE' ||
          (st === 'FAILED' && !item.errorCode?.startsWith('PERM_'))
        if (!isRetryable) continue

        const nextAt = item.nextAttemptAt || item.nextRetryAt
        if (!nextAt) continue
        const targetMs = Date.parse(nextAt)
        if (Number.isFinite(targetMs) && targetMs > now && targetMs < earliestFutureMs) {
          earliestFutureMs = targetMs
        }
      }

      if (Number.isFinite(earliestFutureMs)) {
        const waitMs = Math.max(50, earliestFutureMs - now)
        this.status.nextRetryScheduledAt = new Date(earliestFutureMs).toISOString()
        if (!this.scheduledRetryTimer) {
          this.scheduleNextRetry(waitMs)
        }
      }
    } catch (err) {
      console.warn('[SyncEngine] Failed to inspect persisted retry schedule:', err)
    }
  }

  public getStatus(): SyncEngineStatus {
    return { ...this.status }
  }

  public subscribe(listener: SyncEngineListener): () => void {
    this.listeners.add(listener)
    listener(this.getStatus())
    return () => this.listeners.delete(listener)
  }

  public subscribeSyncCompleted(listener: SyncCompletedListener): () => void {
    this.syncCompletedListeners.add(listener)
    return () => this.syncCompletedListeners.delete(listener)
  }

  private notify(): void {
    const current = this.getStatus()
    this.listeners.forEach((listener) => {
      try {
        listener(current)
      } catch (err) {
        console.warn('[SyncEngine] Error in status listener:', err)
      }
    })
  }

  /**
   * Refreshes queue counts from local IndexedDB.
   */
  public async refreshStatusMetrics(): Promise<void> {
    try {
      const summary = await localDB.getQueueSummary()
      this.status.pendingCount = summary.pending
      this.status.waitingCustomerReconciliationCount = summary.waitingCustomerReconciliation || 0
      this.status.waitingCustomerApprovalCount = summary.waitingCustomerApproval || 0
      this.status.syncingCount = summary.syncing
      this.status.syncedCount = summary.synced
      this.status.retryableCount = summary.retryable
      this.status.rejectedCount = summary.rejected
      this.status.manualReviewCount = summary.manualReview
      this.status.deviceAuthRequiredCount = summary.deviceAuthRequired || 0
      this.status.deviceBlockedCount = summary.deviceBlocked || 0
      this.notify()
    } catch (err) {
      console.warn('[SyncEngine] Failed to refresh queue metrics:', err)
    }
  }

  /**
   * Public entrypoint to trigger a queue synchronization cycle.
   * Thread-safe, multi-tab locked, and non-overlapping.
   */
  public async triggerSync(): Promise<{ processed: number; succeeded: number; failed: number }> {
    if (this.isProcessing) {
      console.info('[SyncEngine] Sync cycle already in progress locally. Yielding.')
      return { processed: 0, succeeded: 0, failed: 0 }
    }

    if (!networkManager.isOnline()) {
      console.info('[SyncEngine] Network is currently offline or unreachable. Postponing sync.')
      return { processed: 0, succeeded: 0, failed: 0 }
    }

    const { dairyId, centerId, deviceId, isAuthenticated } = getStoredOperatorAuth()
    if (!isAuthenticated || !dairyId) {
      this.status.state = 'AUTH_REQUIRED'
      this.notify()
      return { processed: 0, succeeded: 0, failed: 0 }
    }
    if (!deviceId) {
      this.status.state = 'DEVICE_AUTH_REQUIRED'
      this.status.lastSyncError = 'Verified station device identity is required before syncing collections.'
      this.status.lastSyncErrorCode = 'OFFLINE_DEVICE_AUTH_REQUIRED'
      this.notify()
      return { processed: 0, succeeded: 0, failed: 0 }
    }

    const lockKey = multiTabLock.getLockKey(dairyId, centerId)

    // Execute within multi-tab mutual exclusion lock
    const lockResult = await multiTabLock.withLock(lockKey, async () => {
      return await this.executeSyncCycle(dairyId)
    })

    if (!lockResult.executed) {
      console.info(`[SyncEngine] Yielded to active sync worker in another tab (${lockResult.reason}).`)
      return { processed: 0, succeeded: 0, failed: 0 }
    }

    return lockResult.result || { processed: 0, succeeded: 0, failed: 0 }
  }

  /**
   * Resumes eligible OFFLINE_DEVICE_AUTH_REQUIRED and AUTH_REQUIRED transactions ONLY after
   * a server-verified, station-bound login (confirmed dairyId + deviceId).
   * Never triggered on plain navigator.onLine events alone.
   */
  public async resumeAfterDeviceAuthentication(): Promise<number> {
    const { token, dairyId, deviceId, isAuthenticated } = getStoredOperatorAuth()
    if (!isAuthenticated || !token || !dairyId || !deviceId) {
      return 0
    }

    const [deviceResumed, authResumed] = await Promise.all([
      localDB.resumeDeviceAuthRejectedTransactions({
        dairyId,
        verifiedDeviceId: deviceId,
      }),
      localDB.resumeAuthPausedTransactions(),
    ])

    await this.refreshStatusMetrics()
    if (networkManager.isOnline()) {
      await this.triggerSync()
    }
    return deviceResumed + authResumed
  }

  /**
   * Controlled, auditable manual retry for MANUAL_REVIEW / REJECTED records.
   * Refuses SYNCED, DEVICE_BLOCKED, AUTH_REQUIRED, and DEVICE_AUTH_REQUIRED items.
   */
  public async retryManualReviewItems(
    clientIntakeUuids: string[],
    context: { requestedBy: string; reason: string }
  ): Promise<{ requeuedCount: number; skippedIds: string[] }> {
    const { dairyId, isAuthenticated } = getStoredOperatorAuth()
    const result = await localDB.requeueManualReviewTransactions({
      clientIntakeUuids,
      requestedBy: context.requestedBy,
      reason: context.reason,
      dairyId: dairyId || undefined,
    })
    await this.refreshStatusMetrics()
    if (result.requeuedCount > 0 && isAuthenticated && networkManager.isOnline()) {
      await this.triggerSync()
    }
    return result
  }

  /**
   * Classifies a retryable failure for a single item and enforces maxRetries without double-incrementing.
   * When maxRetries is reached, moves the record to MANUAL_REVIEW while preserving all original payload data.
   */
  private async handleRetryableItemFailure(
    item: OfflineQueueItem,
    params: { errorReason: string; errorCode: string; delayMs: number }
  ): Promise<{ exhausted: boolean; nextRetryIso: string | null }> {
    const uuid = item.clientIntakeUuid || item.transactionId
    const nextRetryCount = (item.retryCount || 0) + 1
    if (nextRetryCount >= this.config.maxRetries) {
      await localDB.markTransactionRejected(uuid, {
        errorCode: 'MAX_RETRIES_EXCEEDED',
        errorMessage: `Auto-retry limit (${this.config.maxRetries}) reached after ${params.errorCode}: ${params.errorReason}. Collection preserved for manual review.`,
        status: 'MANUAL_REVIEW',
        rejectionTimestamp: new Date().toISOString(),
        retryCount: nextRetryCount,
      })
      return { exhausted: true, nextRetryIso: null }
    }

    const nextRetryIso = new Date(Date.now() + params.delayMs).toISOString()
    await localDB.markTransactionRetryable(uuid, {
      errorReason: params.errorReason,
      errorCode: params.errorCode,
      nextRetryAt: nextRetryIso,
    })
    return { exhausted: false, nextRetryIso }
  }

  private isPermanentClientError(statusCode: number, errorCode: string): boolean {
    if (statusCode < 400 || statusCode >= 500) return false
    // Retryable 4xx statuses are handled separately (408 timeout, 425 too early, 429 rate limit)
    if (statusCode === 408 || statusCode === 425 || statusCode === 429) return false
    // 401, 403, 413 have dedicated branches
    if (statusCode === 401 || statusCode === 403 || statusCode === 413) return false
    // Explicit transient conflict codes may retry up to maxRetries
    if (statusCode === 409 && (errorCode === 'TEMPORARY_CONFLICT' || errorCode === 'CONCURRENT_MODIFICATION')) {
      return false
    }
    return true
  }

  private addBoundedJitter(baseMs: number): number {
    // Add 0–20% positive jitter so Retry-After directives are never shortened.
    return Math.round(baseMs * (1 + Math.random() * 0.2))
  }

  private async reconcilePendingProvisionalCustomers(dairyId: string): Promise<{
    temporaryUnresolvedIds: Set<string>
    waitingApprovalIds: Set<string>
    conflictIds: Set<string>
    rejectedIds: Set<string>
    reconciledCount: number
  }> {
    const temporaryUnresolvedIds = new Set<string>()
    const waitingApprovalIds = new Set<string>()
    const conflictIds = new Set<string>()
    const rejectedIds = new Set<string>()
    let reconciledCount = 0

    try {
      const pendingList = await localDB.getPendingRegistrations(dairyId)
      for (const rec of pendingList) {
        const nowIso = new Date().toISOString()

        if (rec.reconciliationStatus === 'CONFLICT_REVIEW_REQUIRED') {
          conflictIds.add(rec.provisionalClientUuid)
          if (rec.resolvedCustomerId) conflictIds.add(rec.resolvedCustomerId)
          continue
        }

        if (rec.reconciliationStatus === 'REJECTED' || rec.approvalStatus === 'REJECTED') {
          rejectedIds.add(rec.provisionalClientUuid)
          if (rec.resolvedCustomerId) rejectedIds.add(rec.resolvedCustomerId)
          continue
        }

        // Already reconciled on backend; verify whether APPROVED or still PENDING_APPROVAL
        if (
          (rec.reconciliationStatus === 'CREATED_NEW' ||
            rec.reconciliationStatus === 'RECONCILED_EXISTING' ||
            rec.reconciliationStatus === 'PENDING_APPROVAL' ||
            rec.reconciliationStatus === 'APPROVED') &&
          rec.resolvedCustomerId
        ) {
          let effectiveApprovalStatus: ProvisionalCustomerLocalRecord['approvalStatus'] =
            rec.approvalStatus || (rec.reconciliationStatus === 'APPROVED' ? 'APPROVED' : undefined)

          if (effectiveApprovalStatus !== 'APPROVED') {
            try {
              const statusResp = await customersApi.getStatus(rec.resolvedCustomerId)
              if (statusResp.registrationStatus === 'APPROVED' || statusResp.status === 'ACTIVE') {
                effectiveApprovalStatus = 'APPROVED'
                reconciledCount++
                await localDB.savePendingRegistration({
                  ...rec,
                  reconciliationStatus: 'APPROVED',
                  approvalStatus: 'APPROVED',
                  resolvedFarmerCode: statusResp.farmerCode || rec.resolvedFarmerCode || null,
                  updatedAt: nowIso,
                })
              } else if (statusResp.registrationStatus === 'REJECTED') {
                effectiveApprovalStatus = 'REJECTED'
                await localDB.savePendingRegistration({
                  ...rec,
                  reconciliationStatus: 'REJECTED',
                  approvalStatus: 'REJECTED',
                  conflictReason: statusResp.rejectionReason || 'Registration rejected by Dairy Admin',
                  updatedAt: nowIso,
                })
                rejectedIds.add(rec.provisionalClientUuid)
                rejectedIds.add(rec.resolvedCustomerId)
                continue
              } else {
                effectiveApprovalStatus = 'PENDING_APPROVAL'
              }
            } catch {
              waitingApprovalIds.add(rec.provisionalClientUuid)
              waitingApprovalIds.add(rec.resolvedCustomerId)
              continue
            }
          }

          if (effectiveApprovalStatus === 'APPROVED') {
            await localDB.remapDependentTransactionsCustomer({
              provisionalClientUuid: rec.provisionalClientUuid,
              resolvedCustomerId: rec.resolvedCustomerId,
              resolvedFarmerCode: rec.resolvedFarmerCode || `CUS-${rec.resolvedCustomerId.slice(0, 6).toUpperCase()}`,
              resolvedFullName: rec.fullName,
              releaseToPending: true,
            })
          } else {
            await localDB.remapDependentTransactionsCustomer({
              provisionalClientUuid: rec.provisionalClientUuid,
              resolvedCustomerId: rec.resolvedCustomerId,
              resolvedFarmerCode: rec.resolvedFarmerCode || `PEND-${rec.provisionalClientUuid.slice(0, 6).toUpperCase()}`,
              resolvedFullName: rec.fullName,
              releaseToPending: false,
            })
            waitingApprovalIds.add(rec.provisionalClientUuid)
            waitingApprovalIds.add(rec.resolvedCustomerId)
          }
          continue
        }

        // PENDING_SERVER_RECONCILIATION -> attempt authoritative server reconciliation first
        try {
          const outcome = await customersApi.reconcileProvisional(rec)
          if (outcome.reconciliationStatus === 'CONFLICT_REVIEW_REQUIRED') {
            conflictIds.add(rec.provisionalClientUuid)
            await localDB.savePendingRegistration({
              ...rec,
              reconciliationStatus: 'CONFLICT_REVIEW_REQUIRED',
              conflictReason: outcome.conflictReason || 'Identity conflict requires supervisor/admin review',
              lastAttemptAt: nowIso,
              updatedAt: nowIso,
            })
            continue
          }

          if (
            (outcome.reconciliationStatus === 'CREATED_NEW' ||
              outcome.reconciliationStatus === 'RECONCILED_EXISTING' ||
              outcome.reconciliationStatus === 'PENDING_APPROVAL') &&
            outcome.resolvedCustomerId
          ) {
            const approvedNow =
              outcome.approvalStatus === 'APPROVED' || outcome.customer?.registrationStatus === 'APPROVED'
            const updatedRec = {
              ...rec,
              reconciliationStatus: outcome.reconciliationStatus,
              approvalStatus: outcome.approvalStatus,
              resolvedCustomerId: outcome.resolvedCustomerId,
              resolvedFarmerCode: outcome.customer?.farmerCode || outcome.customer?.customerCode || null,
              conflictReason: null,
              lastAttemptAt: nowIso,
              lastError: null,
              updatedAt: nowIso,
            }
            await localDB.savePendingRegistration(updatedRec)
            reconciledCount++
            if (outcome.customer && approvedNow) {
              await localDB.saveCustomersCache([outcome.customer], dairyId, rec.centerId)
            }
            await localDB.remapDependentTransactionsCustomer({
              provisionalClientUuid: rec.provisionalClientUuid,
              resolvedCustomerId: outcome.resolvedCustomerId,
              resolvedFarmerCode: updatedRec.resolvedFarmerCode || '',
              resolvedFullName: outcome.customer?.fullName || rec.fullName,
              releaseToPending: approvedNow,
            })
            if (!approvedNow) {
              waitingApprovalIds.add(rec.provisionalClientUuid)
              waitingApprovalIds.add(outcome.resolvedCustomerId)
            }
          } else {
            temporaryUnresolvedIds.add(rec.provisionalClientUuid)
            await localDB.savePendingRegistration({
              ...rec,
              reconciliationStatus: 'PENDING_SERVER_RECONCILIATION',
              reconciliationAttempts: (rec.reconciliationAttempts || 0) + 1,
              lastAttemptAt: nowIso,
              lastError: 'Awaiting complete provisional reconciliation confirmation from server',
              updatedAt: nowIso,
            })
          }
        } catch (recErr: any) {
          const code = Number(recErr?.statusCode || recErr?.status || 0)
          const errCode = recErr?.code || recErr?.errorCode
          if (code === 401 || errCode === 'DEVICE_BLOCKED') {
            networkManager.reportApiResult(code, errCode)
            throw recErr
          }
          // Temporary network error, timeout (408), 429, or 5xx MUST remain RETRYABLE
          console.warn(`[SyncEngine] Provisional registration ${rec.provisionalClientUuid} deferred (retryable):`, recErr?.message)
          temporaryUnresolvedIds.add(rec.provisionalClientUuid)
          await localDB.savePendingRegistration({
            ...rec,
            reconciliationStatus: 'PENDING_SERVER_RECONCILIATION',
            reconciliationAttempts: (rec.reconciliationAttempts || 0) + 1,
            lastAttemptAt: nowIso,
            lastError: recErr?.message || 'Temporary network error during customer reconciliation',
            updatedAt: nowIso,
          })
        }
      }
    } catch (err: any) {
      if (err?.statusCode === 401 || err?.code === 'DEVICE_BLOCKED') {
        throw err
      }
      console.warn('[SyncEngine] Failed reading pending provisional customers:', err)
    }

    return { temporaryUnresolvedIds, waitingApprovalIds, conflictIds, rejectedIds, reconciledCount }
  }

  private async syncPendingDairySales(dairyId: string): Promise<number> {
    let syncedCount = 0
    try {
      const queue = await localDB.getDairyMilkSalesQueue(dairyId)
      const pendingSales = queue.filter((s) => s.status === 'PENDING' || s.status === 'RETRYABLE')
      if (pendingSales.length === 0) return 0

      const payload = pendingSales.map((s) => ({
        idempotencyKey: s.idempotencyKey,
        clientSaleUuid: s.clientSaleUuid,
        centerId: s.centerId,
        sessionId: s.sessionId || null,
        cardUid: s.cardUid,
        milkCategory: s.milkCategory,
        quantityLiters: s.quantityLiters,
        fatPercentage: s.fatPercentage ?? null,
        snfPercentage: s.snfPercentage ?? null,
        clrDensity: s.clrDensity ?? null,
        appliedRatePerLiter: s.appliedRatePerLiter,
        totalAmount: s.totalAmount,
        businessDate: s.businessDate,
        shift: s.shift,
        deviceCapturedAt: s.deviceCapturedAt,
        deviceId: s.deviceId,
        weightSource: s.provenance.weightSource,
        fatSource: s.provenance.fatSource,
        snfSource: s.provenance.snfSource,
        clrSource: s.provenance.clrSource,
        rawScaleFrame: s.provenance.rawScaleFrame || null,
        rawAnalyzerFrame: s.provenance.rawAnalyzerFrame || null,
      }))

      const res = await salesApi.syncBulkSales(payload)
      const resultMap = new Map(res.results.map((r) => [r.idempotencyKey, r]))
      for (const item of pendingSales) {
        const out = resultMap.get(item.idempotencyKey)
        if (!out) continue
        if (out.status === 'ACCEPTED' || out.status === 'REPLAYED') {
          syncedCount++
          await localDB.enqueueDairyMilkSale({
            ...item,
            status: 'SYNCED',
            serverSaleId: out.serverSaleId || item.serverSaleId,
            saleCode: out.saleCode || item.saleCode,
            syncedAt: new Date().toISOString(),
            errorReason: null,
          })
        } else if (out.status === 'REJECTED') {
          await localDB.enqueueDairyMilkSale({
            ...item,
            status: 'REJECTED',
            retryCount: (item.retryCount || 0) + 1,
            errorReason: out.error || 'Rejected by server',
          })
        }
      }
    } catch (err: any) {
      console.warn('[SyncEngine] Dairy milk sales sync deferred:', err?.message)
    }
    return syncedCount
  }

  /**
   * Core bounded batch processing loop.
   */
  private async executeSyncCycle(
    dairyId: string
  ): Promise<{ processed: number; succeeded: number; failed: number }> {
    const normalizedDairy = dairyId.trim().toLowerCase()
    const [pendingProvisional, eligiblePrecheck, fullQueuePrecheck, salesPrecheck] = await Promise.all([
      localDB.getPendingRegistrations(dairyId).catch(() => []),
      localDB.getEligibleQueueItems(this.config.batchSize).catch(() => []),
      localDB.getOfflineQueue().catch(() => []),
      localDB.getDairyMilkSalesQueue(dairyId).catch(() => []),
    ])

    const hasPendingProvisional = pendingProvisional.some(
      (rec) =>
        rec.reconciliationStatus !== 'CONFLICT_REVIEW_REQUIRED' &&
        rec.reconciliationStatus !== 'REJECTED' &&
        rec.approvalStatus !== 'REJECTED' &&
        !(rec.reconciliationStatus === 'APPROVED' && rec.approvalStatus === 'APPROVED')
    )
    const hasWaitingCustomerCollections = fullQueuePrecheck.some((item) => {
      if ((item.transaction?.dairyId || '').trim().toLowerCase() !== normalizedDairy) return false
      const st = item.syncQueueStatus || item.status
      return st === 'WAITING_CUSTOMER_RECONCILIATION' || st === 'WAITING_CUSTOMER_APPROVAL'
    })
    const hasEligibleCollections = eligiblePrecheck.some(
      (item) => (item.transaction?.dairyId || '').trim().toLowerCase() === normalizedDairy
    )
    const hasPendingSales = salesPrecheck.some(
      (s) => s.status === 'PENDING' || s.status === 'RETRYABLE'
    )

    if (!hasPendingProvisional && !hasWaitingCustomerCollections && !hasEligibleCollections && !hasPendingSales) {
      this.provisionalRetryCount = 0
      if (this.status.state !== 'IDLE') {
        this.status.state = 'IDLE'
        this.status.lastSyncError = null
        this.status.lastSyncErrorCode = null
        this.notify()
      }
      return { processed: 0, succeeded: 0, failed: 0 }
    }

    this.isProcessing = true
    this.status.isSyncing = true
    this.status.state = 'SYNCING'
    this.status.lastAttemptAt = new Date().toISOString()
    this.notify()

    let totalProcessed = 0
    let totalSucceeded = 0
    let totalFailed = 0
    let provisionalReconciledCount = 0
    let salesSyncedCount = 0

    try {
      // Pre-flight 1 & 2: Verify operator authentication & server-authorized station identity before syncing
      try {
        await timeApi.getServerTime(dairyId)
        networkManager.reportApiResult(200)
      } catch (authErr: any) {
        const sc = Number(authErr?.statusCode || authErr?.status || 0)
        const ec = authErr?.code || authErr?.errorCode
        networkManager.reportApiResult(sc, ec)
        if (sc === 401) {
          this.status.state = 'AUTH_REQUIRED'
          this.status.lastSyncError = 'Operator session expired. Please re-authenticate to resume sync.'
          this.status.lastSyncErrorCode = 'AUTH_REQUIRED'
          return { processed: 0, succeeded: 0, failed: 0 }
        }
        if (sc === 403 && ec === 'DEVICE_BLOCKED') {
          this.status.state = 'DEVICE_BLOCKED'
          this.status.lastSyncError = 'Collection station is BLOCKED or revoked by dairy administrator.'
          this.status.lastSyncErrorCode = 'DEVICE_BLOCKED'
          return { processed: 0, succeeded: 0, failed: 0 }
        }
        if (sc === 403) {
          this.status.state = 'PAUSED'
          this.status.lastSyncError =
            authErr?.message || 'Collection sync paused due to authorization denial (HTTP 403).'
          this.status.lastSyncErrorCode = ec || 'HTTP_403_FORBIDDEN'
          return { processed: 0, succeeded: 0, failed: 0 }
        }
        const delayMs = this.calculateBackoff(this.provisionalRetryCount++)
        this.status.state = 'BACKOFF'
        this.status.lastSyncError = authErr?.message || 'Backend unreachable during sync pre-flight check.'
        this.status.lastSyncErrorCode = 'BACKEND_UNREACHABLE'
        this.status.nextRetryScheduledAt = new Date(Date.now() + delayMs).toISOString()
        this.scheduleNextRetry(delayMs)
        return { processed: 0, succeeded: 0, failed: 0 }
      }

      // Phase 2.3 Ordering Guarantee: reconcile provisional offline registrations BEFORE dependent milk collections
      const { temporaryUnresolvedIds, waitingApprovalIds, conflictIds, rejectedIds, reconciledCount } =
        await this.reconcilePendingProvisionalCustomers(dairyId)
      provisionalReconciledCount = reconciledCount

      // Update dependent transactions cleanly into non-destructive waiting states or conflict/rejected states
      const allQueued = await localDB.getOfflineQueue()
      for (const item of allQueued) {
        if ((item.transaction?.dairyId || '').trim().toLowerCase() !== dairyId.trim().toLowerCase()) {
          continue
        }
        const st = item.syncQueueStatus || item.status
        if (st === 'SYNCED' || st === 'RESOLVED' || st === 'DEVICE_BLOCKED') continue
        const uuid = item.clientIntakeUuid || item.transactionId
        const custId = item.transaction?.customerId || ''

        if (conflictIds.has(custId)) {
          await localDB.markTransactionRejected(uuid, {
            errorCode: 'PROVISIONAL_CUSTOMER_CONFLICT',
            errorMessage: 'Provisional customer has an identity conflict requiring Dairy Admin review.',
            status: 'MANUAL_REVIEW',
            rejectionTimestamp: new Date().toISOString(),
          })
        } else if (rejectedIds.has(custId)) {
          await localDB.markTransactionRejected(uuid, {
            errorCode: 'PROVISIONAL_REGISTRATION_REJECTED',
            errorMessage: 'Provisional customer registration was rejected by Dairy Admin.',
            status: 'MANUAL_REVIEW',
            rejectionTimestamp: new Date().toISOString(),
          })
        } else if (waitingApprovalIds.has(custId)) {
          await localDB.markTransactionWaitingCustomerDependency(uuid, {
            status: 'WAITING_CUSTOMER_APPROVAL',
            errorCode: 'CUSTOMER_PENDING_APPROVAL',
            errorMessage: 'Customer reconciled and queued in Pending Approvals. Waiting for Dairy Admin approval before milk sync.',
          })
        } else if (temporaryUnresolvedIds.has(custId) || item.transaction?.isProvisionalCustomer) {
          await localDB.markTransactionWaitingCustomerDependency(uuid, {
            status: 'WAITING_CUSTOMER_RECONCILIATION',
            errorCode: 'WAITING_CUSTOMER_RECONCILIATION',
            errorMessage: 'Waiting for provisional customer identity reconciliation retry.',
          })
        }
      }

      // Loop while there are eligible items and network remains healthy
      while (networkManager.isOnline()) {
        const eligibleItems = await localDB.getEligibleQueueItems(this.config.batchSize)
        if (!eligibleItems || eligibleItems.length === 0) {
          break
        }

        // Filter and partition by organization + exclude transactions still bound to unresolved provisional customers
        const readyItems: OfflineQueueItem[] = []
        for (const item of eligibleItems) {
          if ((item.transaction?.dairyId || '').trim().toLowerCase() !== dairyId.trim().toLowerCase()) {
            continue
          }
          const custId = item.transaction?.customerId || ''
          if (temporaryUnresolvedIds.has(custId) || item.transaction?.isProvisionalCustomer) {
            const uuid = item.clientIntakeUuid || item.transactionId
            await localDB.markTransactionWaitingCustomerDependency(uuid, {
              status: 'WAITING_CUSTOMER_RECONCILIATION',
              errorCode: 'WAITING_CUSTOMER_RECONCILIATION',
              errorMessage: 'Waiting for provisional customer identity reconciliation before syncing collection.',
            })
            continue
          }
          if (waitingApprovalIds.has(custId)) {
            const uuid = item.clientIntakeUuid || item.transactionId
            await localDB.markTransactionWaitingCustomerDependency(uuid, {
              status: 'WAITING_CUSTOMER_APPROVAL',
              errorCode: 'CUSTOMER_PENDING_APPROVAL',
              errorMessage: 'Waiting for Dairy Admin customer registration approval before syncing collection.',
            })
            continue
          }
          if ((item.retryCount || 0) >= this.config.maxRetries) {
            const uuid = item.clientIntakeUuid || item.transactionId
            await localDB.markTransactionRejected(uuid, {
              errorCode: 'MAX_RETRIES_EXCEEDED',
              errorMessage: `Auto-retry limit (${this.config.maxRetries}) already reached (last error: ${item.errorCode || 'UNKNOWN'}). Collection preserved for manual review.`,
              status: 'MANUAL_REVIEW',
              rejectionTimestamp: new Date().toISOString(),
              retryCount: item.retryCount || this.config.maxRetries,
            })
            totalFailed++
            continue
          }
          readyItems.push(item)
        }

        if (readyItems.length === 0) {
          break
        }

        const batchResult = await this.processBatch(readyItems)
        totalProcessed += batchResult.processed
        totalSucceeded += batchResult.succeeded
        totalFailed += batchResult.failed

        await this.refreshStatusMetrics()

        // If batch was aborted due to auth, device auth pause, device revocation, or permanent 4xx pause, halt loop immediately
        if (
          (this.status.state as string) === 'AUTH_REQUIRED' ||
          (this.status.state as string) === 'DEVICE_AUTH_REQUIRED' ||
          (this.status.state as string) === 'DEVICE_BLOCKED' ||
          (this.status.state as string) === 'PAUSED'
        ) {
          break
        }

        // If batch encountered temporary error and scheduled retry, yield loop to observe backoff
        if (batchResult.hasTemporaryFailure) {
          break
        }
      }

      // Also push any offline Dairy Milk Debit sales queued while disconnected
      if (
        networkManager.isOnline() &&
        (this.status.state as string) !== 'AUTH_REQUIRED' &&
        (this.status.state as string) !== 'DEVICE_AUTH_REQUIRED' &&
        (this.status.state as string) !== 'DEVICE_BLOCKED' &&
        (this.status.state as string) !== 'PAUSED'
      ) {
        salesSyncedCount = await this.syncPendingDairySales(dairyId)
      }

      const nowIso = new Date().toISOString()
      this.status.lastSyncTime = nowIso
      this.status.lastSyncedAt = nowIso
      this.status.recordsSyncedLastRun = totalSucceeded

      if (temporaryUnresolvedIds.size > 0 && networkManager.isOnline()) {
        const delayMs = this.calculateBackoff(this.provisionalRetryCount++)
        this.status.state = 'BACKOFF'
        this.status.nextRetryScheduledAt = new Date(Date.now() + delayMs).toISOString()
        this.status.lastSyncError = 'Temporary failure reconciling provisional customer(s). Automatic retry scheduled.'
        this.scheduleNextRetry(delayMs)
      } else {
        this.provisionalRetryCount = 0
        if (this.status.state === 'SYNCING') {
          this.status.state = 'IDLE'
          this.status.lastSyncError = null
          this.status.lastSyncErrorCode = null
        }
      }
      if (
        (this.status.state as string) !== 'AUTH_REQUIRED' &&
        (this.status.state as string) !== 'DEVICE_AUTH_REQUIRED' &&
        (this.status.state as string) !== 'DEVICE_BLOCKED' &&
        (this.status.state as string) !== 'PAUSED'
      ) {
        await this.scheduleNextPersistedRetry()
      }

      // Notify post-recovery cache refreshers ONLY when relevant data actually synced/changed
      if (totalProcessed > 0 || totalSucceeded > 0 || provisionalReconciledCount > 0 || salesSyncedCount > 0) {
        this.syncCompletedListeners.forEach((listener) => {
          try {
            listener({
              processed: totalProcessed,
              succeeded: totalSucceeded,
              failed: totalFailed,
              provisionalReconciled: provisionalReconciledCount,
              salesSynced: salesSyncedCount,
            })
          } catch (err) {
            console.warn('[SyncEngine] Post-sync listener error:', err)
          }
        })
      }
    } catch (err: any) {
      console.warn('[SyncEngine] Unexpected error during sync cycle:', err)
      this.status.lastSyncError = err.message || 'Unknown sync error'
      this.status.state = 'IDLE'
    } finally {
      this.isProcessing = false
      this.status.isSyncing = false
      await this.refreshStatusMetrics()
    }

    return { processed: totalProcessed, succeeded: totalSucceeded, failed: totalFailed }
  }

  /**
   * Submits a single bounded batch to the backend and applies per-item reconciliation.
   */
  private async processBatch(
    items: OfflineQueueItem[]
  ): Promise<{ processed: number; succeeded: number; failed: number; hasTemporaryFailure: boolean }> {
    pwaService.beginCriticalOperation('sync-batch-commit', `Committing sync batch (${items.length} record(s))`)
    try {
      const clientUuids = items.map((i) => i.clientIntakeUuid || i.transactionId)

      // Step 1: Mark batch in-flight in IndexedDB
      await localDB.markTransactionsSyncing(clientUuids)

    // Step 2: Build BulkCollectionSyncRequestDTO with strict per-transaction lease mapping
    // RULE: A batch-level offline lease must never silently override or replace a transaction's original per-item lease.
    // If an item's original lease is missing, reject or pause that item for manual review. Never substitute the currently active session lease.
    const transactions: BulkCollectionItemDTO[] = []
    let allShareSameLease = true
    let firstItemLease: string | undefined = undefined

    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx]
      const t = item.transaction
      const clientIntakeUuid = item.clientIntakeUuid || item.transactionId || t.id
      const idempotencyKey = t.idempotencyKey || `SYNC-${clientIntakeUuid}`

      // Authoritative per-transaction offline lease resolution:
      // 1. Transaction's own offlineAuthorizationToken attached at creation
      // 2. Queue item's offlineAuthorizationToken
      // 3. Original session-specific lease stored in IndexedDB for that session
      // STRICT REQUIREMENT: NEVER substitute the currently active session lease!
      let itemLease: string | undefined = t.offlineAuthorizationToken || item.offlineAuthorizationToken
      if (!itemLease) {
        const originalSessionAuth = await localDB.getSessionOfflineAuth(t.sessionId || (t as any).sessionCode)
        if (originalSessionAuth?.token) {
          itemLease = originalSessionAuth.token
        }
      }

      if (idx === 0) {
        firstItemLease = itemLease
      } else if (itemLease !== firstItemLease) {
        allShareSameLease = false
      }

      transactions.push({
        clientIntakeUuid,
        idempotencyKey,
        customerId: t.customerId,
        sessionId: t.sessionId,
        centerId: t.centerId,
        milkCategory: t.milkCategory as any,
        weightLiters: t.weightLiters,
        quantityLiters: t.weightLiters,
        fatPercentage: t.fatPercentage,
        fat: t.fatPercentage,
        snfPercentage: t.snfPercentage,
        snf: t.snfPercentage,
        clrDensity: t.clrDensity ?? undefined,
        degreeValue: (t as any).degreeValue ?? undefined,
        temperatureC: t.temperatureC ?? undefined,
        collectionTimestamp: t.deviceCapturedAt || t.timestamp,
        deviceCapturedAt: t.deviceCapturedAt || t.timestamp,
        businessDate: t.date,
        shift: t.shift,
        rateChartVersion: t.rateChartVersion,
        rateChartVersionId: t.rateChartVersionId || undefined,
        ...(t.axesMode || t.appliedRateSnapshot?.axesMode
          ? { axesMode: t.axesMode || (t.appliedRateSnapshot?.axesMode as any) }
          : {}),
        measurementConfigId: t.measurementConfigId || undefined,
        measurementConfigVersion: t.measurementConfigVersion ?? undefined,
        appliedRateSnapshot: t.appliedRateSnapshot || undefined,
        ratePerLiter: t.appliedRatePerLiter,
        totalAmount: t.totalAmount,
        identificationMethod: t.identificationMethod,
        deviceId: t.deviceId,
        provenance: t.provenance,
        offlineAuthorizationToken: itemLease || undefined,
      })
    }

    const batchId = `client-batch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    // RULE: A batch-level offline lease must never silently override or replace a transaction's original per-item lease.
    // In Prompt 5.1+, every transaction carries its authoritative per-item offline lease.
    // Never attach active session lease at batch level. Only attach if all items share the exact same original lease.
    const batchLevelLease = (allShareSameLease && firstItemLease) ? firstItemLease : undefined

    const payload: BulkCollectionSyncRequestDTO = {
      batchId,
      schemaVersion: 1,
      deviceId: transactions[0]?.deviceId || 'KIOSK_MAIN',
      offlineAuthorizationToken: batchLevelLease || undefined,
      transactions,
    }

    let response: BulkCollectionSyncResponseDTO
    try {
      console.log('[SyncEngine DEBUG] Sending bulkSync payload with items:', transactions.length)
      response = await collectionsApi.bulkSync(payload)
      console.log('[SyncEngine DEBUG] Received bulkSync response:', JSON.stringify(response))
      networkManager.reportApiResult(200)
    } catch (netErr: any) {
      console.error('[SyncEngine DEBUG] bulkSync failed:', netErr)
      return await this.handleBatchNetworkFailure(items, netErr)
    }

    // Step 3: Handle Canonical Results per Item
    let succeeded = 0
    let failed = 0
    let hasTemporaryFailure = false
    let earliestRetryDelayMs = Infinity
    let earliestRetryIso: string | null = null

    const resultsMap = new Map<string, BulkCollectionResultItemDTO>()
    const rawResults = response.results || (response as any).items || []
    for (const res of rawResults) {
      if (res.clientIntakeUuid) {
        resultsMap.set(res.clientIntakeUuid, res)
      }
      if (res.idempotencyKey) {
        resultsMap.set(res.idempotencyKey, res)
      }
    }

    for (const item of items) {
      const uuid = item.clientIntakeUuid || item.transactionId
      const idempKey = item.transaction?.idempotencyKey
      const res = resultsMap.get(uuid) || (idempKey ? resultsMap.get(idempKey) : undefined)

      if (!res) {
        // Unmapped item (malformed or missing in backend response)
        // Strictly protect against data loss: never mark synced without server confirmation, and enforce maxRetries!
        console.warn(`[SyncEngine] Item ${uuid} missing from backend response. Scheduling bounded retry.`)
        const backoffMs = this.calculateBackoff(item.retryCount || 0)
        const outcome = await this.handleRetryableItemFailure(item, {
          errorReason: 'Missing result mapping in server response',
          errorCode: 'UNMAPPED_SERVER_RESPONSE',
          delayMs: backoffMs,
        })
        failed++
        if (!outcome.exhausted) {
          hasTemporaryFailure = true
          if (backoffMs < earliestRetryDelayMs) {
            earliestRetryDelayMs = backoffMs
            earliestRetryIso = outcome.nextRetryIso
          }
        }
        continue
      }

      console.log(`[SyncEngine DEBUG] Item status: ${res.status}, serverTransactionId: ${res.serverTransactionId}, receipt: ${res.receiptNumber}`)
      if (res.status === 'ACCEPTED' || res.status === 'REPLAYED') {
        // ====================================================================
        // TEST-ONLY FAULT INJECTION POINT (Prompt 5.1 Verification)
        // Strictly excluded from production bundles via import.meta.env.DEV.
        // Triggers AFTER backend committed PostgreSQL transaction and BEFORE
        // client persists acknowledgement in IndexedDB.
        // ====================================================================
        if (import.meta.env.DEV) {
          const testWindow = typeof window !== 'undefined' ? (window as any) : null
          if (testWindow && typeof testWindow.__DFARM_TEST_CRASH_BEFORE_ACK__ === 'function') {
            await testWindow.__DFARM_TEST_CRASH_BEFORE_ACK__({
              clientIntakeUuid: uuid,
              idempotencyKey: idempKey || (res as any).idempotencyKey,
              responseItem: res,
              backendCommitted: true,
            })
          }
        }

        // ACCEPTED or REPLAYED: Apply canonical server acknowledgement atomically
        await localDB.markTransactionSynced(uuid, {
          serverTransactionId: res.serverTransactionId,
          receiptNumber: res.receiptNumber,
          syncedAt: new Date().toISOString(),
        })
        succeeded++
      } else if (res.status === 'REJECTED') {
        const errCode = res.errorCode || (res as any).code
        const errMsg = res.errorMessage || (res as any).message || 'Server rejected collection'

        if (errCode === 'OFFLINE_DEVICE_AUTH_REQUIRED') {
          await localDB.markTransactionDeviceAuthRequired(uuid, {
            errorCode: errCode,
            errorReason: errMsg,
          })
          this.status.state = 'DEVICE_AUTH_REQUIRED'
          this.status.lastSyncError =
            'Station device authentication required. Re-authenticate with provisioned station credentials to resume sync.'
          this.status.lastSyncErrorCode = 'OFFLINE_DEVICE_AUTH_REQUIRED'
          failed++
        } else {
          const isManualReview =
            errCode === 'IDEMPOTENCY_PAYLOAD_MISMATCH' ||
            errCode === 'OFFLINE_AUTHORIZATION_MISSING' ||
            errCode === 'OFFLINE_AUTHORIZATION_INVALID'
          const targetStatus = isManualReview ? 'MANUAL_REVIEW' : 'REJECTED'

          await localDB.markTransactionRejected(uuid, {
            errorCode: errCode,
            errorMessage: errMsg,
            status: targetStatus,
            rejectionTimestamp: new Date().toISOString(),
          })
          failed++

          if (errCode === 'DEVICE_BLOCKED') {
            networkManager.reportApiResult(403, 'DEVICE_BLOCKED')
            this.status.state = 'DEVICE_BLOCKED'
          }
        }
      } else if (res.status === 'RETRYABLE') {
        const errCode = res.errorCode || (res as any).code || 'SERVER_RETRYABLE'
        const errMsg = res.errorMessage || (res as any).message || 'Temporary server retry requested'
        const retryAfterMs = this.parseRetryAfterMs((res as any).retryAfter)
        const backoffMs =
          retryAfterMs !== null
            ? this.addBoundedJitter(retryAfterMs)
            : this.calculateBackoff(item.retryCount || 0)

        const outcome = await this.handleRetryableItemFailure(item, {
          errorReason: errMsg,
          errorCode: errCode,
          delayMs: backoffMs,
        })
        failed++
        if (!outcome.exhausted) {
          hasTemporaryFailure = true
          if (backoffMs < earliestRetryDelayMs) {
            earliestRetryDelayMs = backoffMs
            earliestRetryIso = outcome.nextRetryIso
          }
        }
      }
    }

    if (hasTemporaryFailure && Number.isFinite(earliestRetryDelayMs) && earliestRetryDelayMs > 0) {
      this.status.nextRetryScheduledAt = earliestRetryIso
      this.scheduleNextRetry(earliestRetryDelayMs)
    }

      return {
        processed: items.length,
        succeeded,
        failed,
        hasTemporaryFailure,
      }
    } finally {
      pwaService.endCriticalOperation('sync-batch-commit')
    }
  }

  /**
   * Classifies network, HTTP, and transport failures with exponential backoff & jitter.
   */
  private async handleBatchNetworkFailure(
    items: OfflineQueueItem[],
    error: any
  ): Promise<{ processed: number; succeeded: number; failed: number; hasTemporaryFailure: boolean }> {
    const statusCode = error.statusCode || error.status || 0
    const errorCode = error.code || error.errorCode || 'NETWORK_FAILURE'
    const errorMsg = error.message || 'Network request failed'

    networkManager.reportApiResult(statusCode, errorCode)

    // Case 1: Payload Too Large (HTTP 413) -> Split batch safely
    if (statusCode === 413 || errorCode === 'BATCH_SIZE_EXCEEDED') {
      console.warn(`[SyncEngine] Received HTTP 413 (Payload Too Large). Downscaling batch size.`)
      if (items.length > 1) {
        const half = Math.ceil(items.length / 2)
        const firstHalf = items.slice(0, half)
        const secondHalf = items.slice(half)

        // Reset in-flight status so halves can process
        await localDB.markTransactionsSyncing(items.map((i) => i.clientIntakeUuid || i.transactionId))

        const res1 = await this.processBatch(firstHalf)
        const res2 = await this.processBatch(secondHalf)
        return {
          processed: res1.processed + res2.processed,
          succeeded: res1.succeeded + res2.succeeded,
          failed: res1.failed + res2.failed,
          hasTemporaryFailure: res1.hasTemporaryFailure || res2.hasTemporaryFailure,
        }
      } else if (items.length === 1) {
        // Single item payload is too large for server acceptance.
        // Prevent an infinite retry loop of the same single item!
        const singleItem = items[0]
        const singleUuid = singleItem.clientIntakeUuid || singleItem.transactionId
        console.error(
          `[SyncEngine] Single transaction ${singleUuid} rejected with HTTP 413 (Payload Too Large). Marking for MANUAL_REVIEW.`
        )

        await localDB.markTransactionRejected(singleUuid, {
          errorCode: 'PAYLOAD_TOO_LARGE',
          errorMessage: 'Single transaction payload exceeds server limit (HTTP 413). Preserved locally for manual review.',
          status: 'MANUAL_REVIEW',
          rejectionTimestamp: new Date().toISOString(),
        })

        return {
          processed: 1,
          succeeded: 0,
          failed: 1,
          hasTemporaryFailure: false, // NOT temporary - do not retry automatically!
        }
      }
    }

    // Case 2: Authentication Expired (HTTP 401)
    if (statusCode === 401) {
      console.warn('[SyncEngine] HTTP 401: Authentication expired. Pausing sync engine.')
      this.status.state = 'AUTH_REQUIRED'
      this.status.lastSyncError = 'Operator authentication token expired. Please re-authenticate.'
      this.status.lastSyncErrorCode = 'AUTH_REQUIRED'
      for (const item of items) {
        const uuid = item.clientIntakeUuid || item.transactionId
        await localDB.markTransactionAuthRequired(uuid, {
          errorReason: 'Authentication expired (HTTP 401)',
          errorCode: 'AUTH_REQUIRED',
        })
      }
      return { processed: items.length, succeeded: 0, failed: items.length, hasTemporaryFailure: false }
    }

    // Case 3: Station Revoked or Forbidden (HTTP 403)
    if (statusCode === 403) {
      console.warn(`[SyncEngine] HTTP 403: Forbidden (${errorCode}: ${errorMsg}).`)
      const isDeviceBlocked =
        errorCode === 'DEVICE_BLOCKED' ||
        String(errorMsg).toUpperCase().includes('DEVICE_BLOCKED') ||
        String(errorMsg).toUpperCase().includes('BLOCKED')
      if (isDeviceBlocked) {
        this.status.state = 'DEVICE_BLOCKED'
        this.status.lastSyncError = 'Collection station is BLOCKED or revoked by dairy administrator.'
        this.status.lastSyncErrorCode = 'DEVICE_BLOCKED'
        for (const item of items) {
          const uuid = item.clientIntakeUuid || item.transactionId
          await localDB.markTransactionRejected(uuid, {
            errorCode: 'DEVICE_BLOCKED',
            errorMessage: 'Station revoked. Offline transactions preserved for admin audit.',
            status: 'DEVICE_BLOCKED',
          })
        }
        return { processed: items.length, succeeded: 0, failed: items.length, hasTemporaryFailure: false }
      }

      if (errorCode === 'OFFLINE_DEVICE_AUTH_REQUIRED') {
        this.status.state = 'DEVICE_AUTH_REQUIRED'
        this.status.lastSyncError =
          'Station device authentication required. Re-authenticate with provisioned station credentials to resume sync.'
        this.status.lastSyncErrorCode = 'OFFLINE_DEVICE_AUTH_REQUIRED'
        for (const item of items) {
          const uuid = item.clientIntakeUuid || item.transactionId
          await localDB.markTransactionDeviceAuthRequired(uuid, {
            errorCode: 'OFFLINE_DEVICE_AUTH_REQUIRED',
            errorReason: errorMsg,
          })
        }
        return { processed: items.length, succeeded: 0, failed: items.length, hasTemporaryFailure: false }
      }

      // Non-DEVICE_BLOCKED HTTP 403 is a permanent authorization/permission error.
      // Never auto-retry forever; move to MANUAL_REVIEW and preserve original collection payload.
      const resolvedCode = errorCode && errorCode !== 'NETWORK_FAILURE' ? errorCode : 'HTTP_403_FORBIDDEN'
      this.status.state = 'PAUSED'
      this.status.lastSyncError = errorMsg
      this.status.lastSyncErrorCode = resolvedCode
      for (const item of items) {
        const uuid = item.clientIntakeUuid || item.transactionId
        await localDB.markTransactionRejected(uuid, {
          errorCode: resolvedCode,
          errorMessage: `Permanent authorization error (HTTP 403): ${errorMsg}. Collection preserved for manual review.`,
          status: 'MANUAL_REVIEW',
          rejectionTimestamp: new Date().toISOString(),
        })
      }
      return { processed: items.length, succeeded: 0, failed: items.length, hasTemporaryFailure: false }
    }

    // Case 3B: Other permanent 4xx validation / conflict / security errors (do not retry forever)
    if (this.isPermanentClientError(statusCode, errorCode)) {
      const resolvedCode =
        errorCode && errorCode !== 'NETWORK_FAILURE' ? errorCode : `HTTP_${statusCode}_ERROR`
      this.status.state = 'PAUSED'
      this.status.lastSyncError = errorMsg
      this.status.lastSyncErrorCode = resolvedCode
      for (const item of items) {
        const uuid = item.clientIntakeUuid || item.transactionId
        await localDB.markTransactionRejected(uuid, {
          errorCode: resolvedCode,
          errorMessage: `Permanent sync error (HTTP ${statusCode}): ${errorMsg}. Collection preserved for manual review.`,
          status: 'MANUAL_REVIEW',
          rejectionTimestamp: new Date().toISOString(),
        })
      }
      return { processed: items.length, succeeded: 0, failed: items.length, hasTemporaryFailure: false }
    }

    // Case 4: Temporary Server or Network Failure (5xx, 429, 408, 425, timeout, network offline)
    const parsedRetryAfterMs = this.parseRetryAfterMs(error.retryAfter)
    let anyRetryable = false
    let earliestDelayMs = Infinity
    let earliestRetryIso: string | null = null

    for (const item of items) {
      const itemDelayMs =
        parsedRetryAfterMs !== null
          ? this.addBoundedJitter(parsedRetryAfterMs)
          : this.calculateBackoff(item.retryCount || 0)
      const outcome = await this.handleRetryableItemFailure(item, {
        errorReason: errorMsg,
        errorCode,
        delayMs: itemDelayMs,
      })
      if (!outcome.exhausted) {
        anyRetryable = true
        if (itemDelayMs < earliestDelayMs) {
          earliestDelayMs = itemDelayMs
          earliestRetryIso = outcome.nextRetryIso
        }
      }
    }

    if (!anyRetryable) {
      this.status.state = 'PAUSED'
      this.status.nextRetryScheduledAt = null
      this.status.lastSyncError = `Auto-retry limit (${this.config.maxRetries}) reached for ${items.length} record(s). Preserved for manual review.`
      this.status.lastSyncErrorCode = 'MAX_RETRIES_EXCEEDED'
      return { processed: items.length, succeeded: 0, failed: items.length, hasTemporaryFailure: false }
    }

    const scheduledDelayMs = Number.isFinite(earliestDelayMs)
      ? earliestDelayMs
      : this.calculateBackoff(0)
    this.status.state = 'BACKOFF'
    this.status.nextRetryScheduledAt = earliestRetryIso
    this.status.lastSyncError = errorMsg
    this.status.lastSyncErrorCode = errorCode

    console.info(
      `[SyncEngine] Temporary failure (${errorMsg}). Scheduling retry in ${(scheduledDelayMs / 1000).toFixed(1)}s.`
    )

    this.scheduleNextRetry(scheduledDelayMs)

    return { processed: items.length, succeeded: 0, failed: items.length, hasTemporaryFailure: true }
  }

  /**
   * Parses HTTP Retry-After header values (integer seconds or HTTP-date),
   * bounded safely at 1 hour max without truncating explicit >30s directives down to maxBackoffMs.
   */
  public parseRetryAfterMs(retryAfter: unknown): number | null {
    if (retryAfter === undefined || retryAfter === null || retryAfter === '') return null
    const MAX_RETRY_AFTER_MS = 3600 * 1000
    if (typeof retryAfter === 'number' && Number.isFinite(retryAfter) && retryAfter > 0) {
      return Math.min(Math.round(retryAfter * 1000), MAX_RETRY_AFTER_MS)
    }
    const raw = String(retryAfter).trim()
    if (/^\d+(\.\d+)?$/.test(raw)) {
      const secs = Number(raw)
      if (Number.isFinite(secs) && secs > 0) {
        return Math.min(Math.round(secs * 1000), MAX_RETRY_AFTER_MS)
      }
    }
    const dateMs = Date.parse(raw)
    if (Number.isFinite(dateMs)) {
      const deltaMs = dateMs - Date.now()
      if (deltaMs > 0) {
        return Math.min(deltaMs, MAX_RETRY_AFTER_MS)
      }
    }
    return null
  }

  /**
   * Bounded exponential backoff with random jitter.
   * Schedule: 1s, 2s, 4s, 8s, 16s, max 30s.
   * Jitter: ±20% randomized spread to prevent thundering herd on backend recovery.
   */
  public calculateBackoff(retryCount: number): number {
    const exp = Math.min(retryCount, 6)
    const delay = Math.min(this.config.baseBackoffMs * Math.pow(2, exp), this.config.maxBackoffMs)
    // Add jitter between -20% and +20%
    const jitter = delay * (0.8 + Math.random() * 0.4)
    return Math.floor(jitter)
  }

  public destroy(): void {
    this.initGeneration++
    this.initialized = false
    this.initPromise = null
    if (this.unsubNetworkRestored) {
      this.unsubNetworkRestored()
      this.unsubNetworkRestored = null
    }
    if (this.initialSyncTimer) {
      clearTimeout(this.initialSyncTimer)
      this.initialSyncTimer = null
    }
    if (this.scheduledRetryTimer) {
      clearTimeout(this.scheduledRetryTimer)
      this.scheduledRetryTimer = null
    }
    this.status.nextRetryScheduledAt = null
    this.listeners.clear()
    this.syncCompletedListeners.clear()
    this.isProcessing = false
  }

  private scheduleNextRetry(delayMs: number): void {
    if (this.scheduledRetryTimer) clearTimeout(this.scheduledRetryTimer)

    this.scheduledRetryTimer = setTimeout(() => {
      this.scheduledRetryTimer = null
      this.status.nextRetryScheduledAt = null
      if (networkManager.isOnline()) {
        this.triggerSync().catch(() => {})
      }
    }, delayMs)
  }
}

export const syncEngine = new CollectionSyncEngine()
