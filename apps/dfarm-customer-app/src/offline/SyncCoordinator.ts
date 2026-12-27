import { ConflictRepository } from './ConflictRepository';
import { ConnectivityMonitor } from './ConnectivityMonitor';
import type { OfflineDatabase } from './OfflineDatabase';
import { DEFAULT_SYNCED_RETENTION_MS, OutboxRepository } from './OutboxRepository';
import {
  assertValidOfflineActorContext,
  doesOutboxEventMatchContext,
  sanitizeErrorMessageForLog,
  toScopedQueryFilter,
} from './security';
import { SyncMetadataRepository } from './SyncMetadataRepository';
import type { SyncStatusService } from './SyncStatusService';
import type {
  OfflineActorContext,
  OutboxEventRecord,
  OutboxServerAckItem,
  OutboxSyncTransport,
  OutboxSyncTransportResponse,
  SyncErrorCategory,
} from './types';

function extractOfflineErrorCode(message: string): string {
  const match = message.match(/^([A-Z0-9_]+):/);
  return match ? match[1]! : 'OFFLINE_SYNC_ERROR';
}

export interface SyncCoordinatorConfig {
  batchSize?: number;
  maxBatchesPerPass?: number;
  requestTimeoutMs?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  jitterRatio?: number;
  maxAttempts?: number;
  syncedRetentionMs?: number;
  randomFn?: () => number;
  nowFn?: () => number;
}

export interface SyncPassResult {
  executed: boolean;
  reason?:
    | 'NO_ACTIVE_CONTEXT'
    | 'PAUSED_AUTH'
    | 'OFFLINE'
    | 'CONCURRENT_SYNC_IN_PROGRESS'
    | 'QUEUE_EMPTY'
    | 'COMPLETED';
  batchesProcessed: number;
  syncedCount: number;
  duplicateCount: number;
  conflictCount: number;
  rejectedCount: number;
  retriedCount: number;
  quarantinedCount: number;
  pausedForAuth: boolean;
  httpStatus?: number;
}

/**
 * Offline-first outbox synchronization coordinator.
 * Guarantees:
 * - Single-worker mutual exclusion (two workers cannot process overlapping batches simultaneously)
 * - Bounded batches & timeouts
 * - Strict per-aggregate FIFO ordering
 * - Exponential backoff with jitter (zero busy loops when offline)
 * - Full HTTP 401/403/409/422/429/5xx/Network/Timeout classification
 * - Strict actor/tenant/center/device isolation (logout pauses safely without deleting data)
 */
export class SyncCoordinator {
  private readonly batchSize: number;
  private readonly maxBatchesPerPass: number;
  private readonly requestTimeoutMs: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly jitterRatio: number;
  private readonly maxAttempts: number;
  private readonly syncedRetentionMs: number;
  private readonly randomFn: () => number;
  private readonly nowFn: () => number;

  private activeContext: OfflineActorContext | null = null;
  private contextEpoch = 0;
  private pausedForAuth = false;
  private activeWorkerPromise: Promise<SyncPassResult> | null = null;
  private currentAbortController: AbortController | null = null;
  private scheduledRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private concurrentRejectedAttempts = 0;
  private destroyed = false;
  private readonly unsubscribers: Array<() => void> = [];

  constructor(
    private readonly deps: {
      db: OfflineDatabase;
      outboxRepo: OutboxRepository;
      syncMetaRepo: SyncMetadataRepository;
      conflictRepo: ConflictRepository;
      connectivity: ConnectivityMonitor;
      statusService: SyncStatusService;
      transport: OutboxSyncTransport;
    },
    config: SyncCoordinatorConfig = {}
  ) {
    this.batchSize = Math.max(1, Math.min(50, config.batchSize ?? 10));
    this.maxBatchesPerPass = Math.max(1, config.maxBatchesPerPass ?? 10);
    this.requestTimeoutMs = Math.max(1000, config.requestTimeoutMs ?? 15000);
    this.baseBackoffMs = Math.max(200, config.baseBackoffMs ?? 1000);
    this.maxBackoffMs = Math.max(this.baseBackoffMs, config.maxBackoffMs ?? 5 * 60 * 1000);
    this.jitterRatio = Math.max(0, Math.min(0.5, config.jitterRatio ?? 0.25));
    this.maxAttempts = Math.max(1, config.maxAttempts ?? 8);
    this.syncedRetentionMs = config.syncedRetentionMs ?? DEFAULT_SYNCED_RETENTION_MS;
    this.randomFn = config.randomFn ?? Math.random;
    this.nowFn = config.nowFn ?? Date.now;

    this.unsubscribers.push(
      this.deps.connectivity.subscribeReconnect(() => {
        if (this.activeContext && !this.pausedForAuth && !this.destroyed) {
          this.triggerBackgroundSync('reconnect');
        }
      }),
      this.deps.connectivity.subscribeState((online) => {
        if (!online) {
          this.clearScheduledRetryTimer();
          this.deps.statusService.updateRuntimeState({
            isOnline: false,
            syncState: this.pausedForAuth ? 'PAUSED_AUTH' : 'OFFLINE',
          });
        } else {
          this.deps.statusService.updateRuntimeState({ isOnline: true });
        }
      }),
      this.deps.connectivity.subscribeForeground(() => {
        if (this.activeContext && !this.pausedForAuth && !this.destroyed && this.deps.connectivity.isOnline()) {
          this.triggerBackgroundSync('foreground');
        }
      })
    );
  }

  getConcurrentBlockedCount(): number {
    return this.concurrentRejectedAttempts;
  }

  /**
   * Binds an authenticated session context (or clears on logout when `null`).
   * Logout aborts active transport & pauses sync while preserving ALL pending outbox records.
   */
  async setActiveContext(
    context: OfflineActorContext | null,
    options?: { autoSync?: boolean }
  ): Promise<void> {
    this.clearScheduledRetryTimer();

    if (!context) {
      this.contextEpoch += 1;
      this.activeContext = null;
      this.pausedForAuth = false;
      if (this.currentAbortController) {
        this.currentAbortController.abort();
        this.currentAbortController = null;
      }
      await this.deps.statusService.refreshFromStorage(null, {
        syncState: 'IDLE',
        retryScheduledAt: null,
        isOnline: this.deps.connectivity.isOnline(),
      });
      return;
    }

    assertValidOfflineActorContext(context);
    const epoch = ++this.contextEpoch;
    const nextContext = { ...context };
    this.activeContext = null;
    this.pausedForAuth = false;

    try {
      await this.deps.db.initialize();
      if (this.destroyed || this.contextEpoch !== epoch) return;

      await this.deps.outboxRepo.recoverInterruptedSyncEvents(nextContext);
      if (this.destroyed || this.contextEpoch !== epoch) return;

      this.activeContext = nextContext;
      await this.deps.statusService.refreshFromStorage(nextContext, {
        syncState: this.deps.connectivity.isOnline() ? 'IDLE' : 'OFFLINE',
        isOnline: this.deps.connectivity.isOnline(),
        lastErrorCode: null,
        lastErrorMessage: null,
      });
    } catch (err) {
      if (!this.destroyed && this.contextEpoch === epoch) {
        this.activeContext = null;
        const message = err instanceof Error ? err.message : String(err);
        this.deps.statusService.updateRuntimeState({
          syncState: 'ERROR',
          hasActiveContext: false,
          activeScope: null,
          lastErrorCode: extractOfflineErrorCode(message),
          lastErrorMessage: message,
        });
      }
      throw err;
    }

    if (this.destroyed || this.contextEpoch !== epoch) return;

    if (options?.autoSync !== false && this.deps.connectivity.isOnline()) {
      await this.syncNow('session_restore');
    }
  }

  resumeAfterAuth(autoSync = true): Promise<SyncPassResult> | void {
    this.pausedForAuth = false;
    this.clearScheduledRetryTimer();
    if (this.activeContext) {
      this.deps.statusService.updateRuntimeState({
        syncState: this.deps.connectivity.isOnline() ? 'IDLE' : 'OFFLINE',
      });
      if (autoSync && this.deps.connectivity.isOnline()) {
        return this.syncNow('auth_resumed');
      }
    }
  }

  async syncNow(_trigger = 'manual'): Promise<SyncPassResult> {
    if (this.destroyed || !this.activeContext) {
      return {
        executed: false,
        reason: 'NO_ACTIVE_CONTEXT',
        batchesProcessed: 0,
        syncedCount: 0,
        duplicateCount: 0,
        conflictCount: 0,
        rejectedCount: 0,
        retriedCount: 0,
        quarantinedCount: 0,
        pausedForAuth: this.pausedForAuth,
      };
    }

    if (this.pausedForAuth) {
      return {
        executed: false,
        reason: 'PAUSED_AUTH',
        batchesProcessed: 0,
        syncedCount: 0,
        duplicateCount: 0,
        conflictCount: 0,
        rejectedCount: 0,
        retriedCount: 0,
        quarantinedCount: 0,
        pausedForAuth: true,
      };
    }

    if (!this.deps.connectivity.isOnline()) {
      await this.deps.statusService.refreshFromStorage(this.activeContext, {
        syncState: 'OFFLINE',
        isOnline: false,
      });
      return {
        executed: false,
        reason: 'OFFLINE',
        batchesProcessed: 0,
        syncedCount: 0,
        duplicateCount: 0,
        conflictCount: 0,
        rejectedCount: 0,
        retriedCount: 0,
        quarantinedCount: 0,
        pausedForAuth: false,
      };
    }

    if (this.activeWorkerPromise) {
      this.concurrentRejectedAttempts += 1;
      return {
        executed: false,
        reason: 'CONCURRENT_SYNC_IN_PROGRESS',
        batchesProcessed: 0,
        syncedCount: 0,
        duplicateCount: 0,
        conflictCount: 0,
        rejectedCount: 0,
        retriedCount: 0,
        quarantinedCount: 0,
        pausedForAuth: this.pausedForAuth,
      };
    }

    const contextSnapshot = { ...this.activeContext };
    const workerPromise = this.runWorkerPass(contextSnapshot);
    this.activeWorkerPromise = workerPromise;

    try {
      return await workerPromise;
    } finally {
      if (this.activeWorkerPromise === workerPromise) {
        this.activeWorkerPromise = null;
      }
      this.currentAbortController = null;
    }
  }

  private async runWorkerPass(context: OfflineActorContext): Promise<SyncPassResult> {
    this.clearScheduledRetryTimer();

    const summary: SyncPassResult = {
      executed: true,
      reason: 'COMPLETED',
      batchesProcessed: 0,
      syncedCount: 0,
      duplicateCount: 0,
      conflictCount: 0,
      rejectedCount: 0,
      retriedCount: 0,
      quarantinedCount: 0,
      pausedForAuth: false,
    };

    await this.deps.outboxRepo.recoverInterruptedSyncEvents(context);
    await this.deps.statusService.refreshFromStorage(context, {
      syncState: 'SYNCING',
      isOnline: true,
      lastAttemptAt: new Date(this.nowFn()).toISOString(),
    });

    for (let batchIdx = 0; batchIdx < this.maxBatchesPerPass; batchIdx += 1) {
      if (this.isContextStaleOrStopped(context)) break;

      const nowMs = this.nowFn();
      const nowIso = new Date(nowMs).toISOString();
      const { claimed, quarantinedCount } = await this.deps.outboxRepo.claimDispatchableBatch(
        context,
        { batchSize: this.batchSize, nowIso }
      );
      summary.quarantinedCount += quarantinedCount;

      if (claimed.length === 0) {
        if (batchIdx === 0 && quarantinedCount === 0) {
          summary.reason = 'QUEUE_EMPTY';
        }
        break;
      }

      // Guard against session changes or corrupted claimed events immediately prior to transport
      const validClaimed: OutboxEventRecord[] = [];
      for (const ev of claimed) {
        const match = doesOutboxEventMatchContext(ev, context);
        if (!match.matches) {
          await this.deps.outboxRepo.quarantineEvent(
            ev.id,
            match.reason || 'Session context mismatch prior to transport'
          );
          summary.quarantinedCount += 1;
        } else {
          validClaimed.push(ev);
        }
      }

      if (validClaimed.length === 0) {
        continue;
      }

      summary.batchesProcessed += 1;

      const abortController = new AbortController();
      this.currentAbortController = abortController;
      const timeoutHandle = setTimeout(() => abortController.abort(), this.requestTimeoutMs);

      let transportRes: OutboxSyncTransportResponse;
      try {
        transportRes = await this.deps.transport.sendBatch(
          validClaimed,
          abortController.signal
        );
      } catch (err: any) {
        const isAbort =
          abortController.signal.aborted || err?.name === 'AbortError';
        transportRes = {
          httpStatus: isAbort ? 408 : 0,
          errorCode: isAbort ? 'REQUEST_TIMEOUT' : 'NETWORK_UNAVAILABLE',
          errorMessage: err?.message || 'Transport dispatch failed',
        };
      } finally {
        clearTimeout(timeoutHandle);
        if (this.currentAbortController === abortController) {
          this.currentAbortController = null;
        }
      }

      summary.httpStatus = transportRes.httpStatus;

      // If logout occurred mid-flight, return in-flight events safely to PENDING and stop without deleting anything
      if (this.isContextStaleOrStopped(context)) {
        await this.returnClaimedEventsPendingOnAbort(validClaimed, 'Sync paused due to logout or session switch');
        break;
      }

      const stopPass = await this.handleBatchResponse(
        context,
        validClaimed,
        transportRes,
        summary
      );
      if (stopPass) break;
    }

    await this.finalizeWorkerStatus(context, summary);
    return summary;
  }

  private async returnClaimedEventsPendingOnAbort(
    events: OutboxEventRecord[],
    reason: string
  ): Promise<void> {
    await this.deps.db.withTransaction(async (tx) => {
      for (const ev of events) {
        await this.deps.outboxRepo.markEventOutcomeInTx(tx, ev.id, {
          status: 'PENDING',
          lastErrorMessage: reason,
        });
      }
    });
  }

  private computeRetryIso(
    attemptCount: number,
    explicitRetryAfterSeconds?: number | null
  ): string {
    const nowMs = this.nowFn();
    if (explicitRetryAfterSeconds && explicitRetryAfterSeconds > 0) {
      const clampedMs = Math.min(explicitRetryAfterSeconds * 1000, 60 * 60 * 1000);
      return new Date(nowMs + clampedMs).toISOString();
    }
    const exp = Math.min(
      this.maxBackoffMs,
      this.baseBackoffMs * Math.pow(2, Math.max(0, attemptCount - 1))
    );
    const jitter = Math.floor(exp * this.jitterRatio * this.randomFn());
    return new Date(nowMs + exp + jitter).toISOString();
  }

  private async handleBatchResponse(
    context: OfflineActorContext,
    claimed: OutboxEventRecord[],
    res: OutboxSyncTransportResponse,
    summary: SyncPassResult
  ): Promise<boolean> {
    const status = res.httpStatus;
    const nowIso = new Date(this.nowFn()).toISOString();

    // 401 -> Pause authentication without losing or rejecting events
    if (status === 401) {
      this.pausedForAuth = true;
      summary.pausedForAuth = true;
      await this.deps.db.withTransaction(async (tx) => {
        for (const ev of claimed) {
          await this.deps.outboxRepo.markEventOutcomeInTx(tx, ev.id, {
            status: 'PENDING',
            nextRetryAt: null,
            lastErrorCode: res.errorCode || 'HTTP_401',
            lastErrorCategory: 'AUTH_401',
            lastErrorMessage: res.errorMessage || 'Session requires re-authentication',
          });
        }
        await this.deps.syncMetaRepo.upsertInTx(tx, context, {
          lastAttemptAt: nowIso,
          deviceSyncStatus: 'PAUSED_AUTH',
          lastErrorCode: res.errorCode || 'HTTP_401',
          lastErrorMessage: res.errorMessage || 'Paused for authentication',
        });
      });
      return true;
    }

    // Network down / Timeout / 429 / 5xx -> retry safely with backoff (unless maxAttempts exceeded)
    const isNetworkOrTimeout = status === 0 || status === 408 || status === 504;
    const isRateLimit = status === 429;
    const isServerError = status >= 500;

    if (isNetworkOrTimeout || isRateLimit || isServerError) {
      const category: SyncErrorCategory =
        status === 0
          ? 'NETWORK_UNAVAILABLE'
          : status === 408 || status === 504
          ? 'TIMEOUT'
          : isRateLimit
          ? 'RATE_LIMITED_429'
          : 'SERVER_5XX';

      if (status === 0) {
        this.deps.connectivity.setOnline(false);
      }

      let earliestRetryIso: string | null = null;
      await this.deps.db.withTransaction(async (tx) => {
        for (const ev of claimed) {
          const exhausted = !isNetworkOrTimeout && ev.attemptCount >= this.maxAttempts;
          const retryIso = exhausted
            ? null
            : status === 0
            ? null
            : this.computeRetryIso(ev.attemptCount, res.retryAfterSeconds);

          if (retryIso && (!earliestRetryIso || retryIso < earliestRetryIso)) {
            earliestRetryIso = retryIso;
          }

          await this.deps.outboxRepo.markEventOutcomeInTx(tx, ev.id, {
            status: 'PENDING',
            nextRetryAt: retryIso,
            lastErrorCode: exhausted
              ? 'MAX_RETRIES_EXCEEDED'
              : res.errorCode || `HTTP_${status}`,
            lastErrorCategory: category,
            lastErrorMessage:
              res.errorMessage ||
              (category === 'NETWORK_UNAVAILABLE'
                ? 'Network unavailable; event preserved for reconnect sync'
                : `Transient failure (${category}); scheduled safe retry`),
          });

          if (!exhausted) {
            summary.retriedCount += 1;
          }
        }

        await this.deps.syncMetaRepo.upsertInTx(tx, context, {
          lastAttemptAt: nowIso,
          deviceSyncStatus:
            status === 0 ? 'OFFLINE' : earliestRetryIso ? 'BACKOFF' : 'ERROR',
          lastConnectivityState: status === 0 ? 'offline' : 'online',
          lastErrorCode: res.errorCode || `HTTP_${status}`,
          lastErrorMessage: res.errorMessage || `Transient failure (${category})`,
        });
      });

      if (earliestRetryIso && status !== 0) {
        const delayMs = Math.max(50, Date.parse(earliestRetryIso) - this.nowFn());
        this.scheduleRetryWakeup(delayMs);
      }
      return true;
    }

    // Per-item acknowledgement processing (supports 200 mixed batches AND 403/409/422 responses)
    const ackMap = new Map<string, OutboxServerAckItem>();
    if (Array.isArray(res.results)) {
      for (const item of res.results) {
        if (item?.idempotencyKey) {
          ackMap.set(item.idempotencyKey, item);
        }
      }
    }

    const filter = toScopedQueryFilter(context);

    await this.deps.db.withTransaction(async (tx) => {
      let appliedAny = false;

      for (const ev of claimed) {
        const ack = ackMap.get(ev.idempotencyKey);

        if (!ack) {
          // Top-level HTTP 403 / 409 / 422 without item list -> apply class safely
          if (status === 403) {
            await this.applyForbiddenOutcomeInTx(
              tx,
              context,
              ev,
              res.errorCode || 'FORBIDDEN',
              res.errorMessage || 'Authorization rejected'
            );
            summary.rejectedCount += 1;
            continue;
          }
          if (status === 409) {
            await this.applyConflictOutcomeInTx(tx, context, ev, {
              eventId: ev.id,
              idempotencyKey: ev.idempotencyKey,
              status: 'CONFLICT',
              conflictType: 'STALE_VERSION',
              errorCode: res.errorCode || 'CONFLICT',
              errorMessage: res.errorMessage || 'Server reported version conflict',
            });
            summary.conflictCount += 1;
            continue;
          }
          if (status === 422 || status === 400) {
            await this.applyValidationOutcomeInTx(
              tx,
              ev,
              res.errorCode || 'VALIDATION_ERROR',
              res.errorMessage || 'Payload rejected by server validation'
            );
            summary.rejectedCount += 1;
            continue;
          }

          // Server returned 200 WITHOUT a validated acknowledgement for this specific event:
          // Never mark synced blindly! Reset back to PENDING so idempotent retry completes safely.
          await this.deps.outboxRepo.markEventOutcomeInTx(tx, ev.id, {
            status: 'PENDING',
            nextRetryAt: this.computeRetryIso(ev.attemptCount),
            lastErrorCode: 'ACK_MISSING_OR_LOST',
            lastErrorCategory: 'UNKNOWN',
            lastErrorMessage:
              'No validated server acknowledgement received for event; preserving for idempotent retry',
          });
          summary.retriedCount += 1;
          continue;
        }

        if (ack.status === 'APPLIED' || ack.status === 'DUPLICATE') {
          appliedAny = true;
          const retentionIso = new Date(
            this.nowFn() + this.syncedRetentionMs
          ).toISOString();
          await this.deps.outboxRepo.markEventOutcomeInTx(tx, ev.id, {
            status: 'SYNCED',
            nextRetryAt: null,
            lastErrorCode: null,
            lastErrorCategory: 'NONE',
            lastErrorMessage: null,
            serverRecordId: ack.serverRecordId ?? null,
            serverVersion: ack.serverVersion ?? ev.serverVersion ?? null,
            acknowledgedAt: nowIso,
            retentionUntil: retentionIso,
          });

          const localEntity = await tx.getLocalEntity(
            filter,
            ev.aggregateType,
            ev.aggregateId
          );
          if (localEntity) {
            const remainingForAggregate = (
              await tx.listOutboxEvents({
                ...filter,
                statuses: ['PENDING', 'SYNCING', 'CONFLICT', 'REJECTED_AUTH', 'REJECTED_VALIDATION', 'QUARANTINED'],
              })
            ).filter(
              (other) =>
                other.id !== ev.id &&
                other.aggregateType === ev.aggregateType &&
                other.aggregateId === ev.aggregateId
            );

            if (remainingForAggregate.length === 0) {
              await tx.upsertLocalEntity({
                ...localEntity,
                serverVersion: ack.serverVersion ?? localEntity.serverVersion,
                syncStatus: 'CLEAN',
                lastSyncedAt: nowIso,
                updatedAt: nowIso,
              });
            }
          }

          if (ack.status === 'DUPLICATE') {
            summary.duplicateCount += 1;
          } else {
            summary.syncedCount += 1;
          }
        } else if (ack.status === 'CONFLICT') {
          await this.applyConflictOutcomeInTx(tx, context, ev, ack);
          summary.conflictCount += 1;
        } else if (ack.status === 'REJECTED_AUTH') {
          await this.applyForbiddenOutcomeInTx(
            tx,
            context,
            ev,
            ack.errorCode || 'FORBIDDEN',
            ack.errorMessage || 'Server rejected authorization for event'
          );
          summary.rejectedCount += 1;
        } else if (ack.status === 'REJECTED_VALIDATION') {
          await this.applyValidationOutcomeInTx(
            tx,
            ev,
            ack.errorCode || 'VALIDATION_ERROR',
            ack.errorMessage || 'Server rejected validation for event'
          );
          summary.rejectedCount += 1;
        } else if (ack.status === 'RATE_LIMITED') {
          const retryIso = this.computeRetryIso(
            ev.attemptCount,
            ack.retryAfterSeconds ?? res.retryAfterSeconds
          );
          await this.deps.outboxRepo.markEventOutcomeInTx(tx, ev.id, {
            status: 'PENDING',
            nextRetryAt: retryIso,
            lastErrorCode: ack.errorCode || 'RATE_LIMITED',
            lastErrorCategory: 'RATE_LIMITED_429',
            lastErrorMessage: ack.errorMessage || 'Rate limited by server',
          });
          summary.retriedCount += 1;
        }
      }

      const lastItemWithAck = [...ackMap.values()].reverse().find(
        (a) => a.status === 'APPLIED' || a.status === 'DUPLICATE'
      );

      await this.deps.syncMetaRepo.upsertInTx(tx, context, {
        lastAttemptAt: nowIso,
        ...(appliedAny ? { lastSuccessAt: nowIso } : {}),
        ...(lastItemWithAck?.serverVersion != null
          ? { serverVersion: String(lastItemWithAck.serverVersion) }
          : {}),
        deviceSyncStatus:
          status === 403 ? 'ERROR' : 'IDLE',
        lastErrorCode:
          status === 200 ? null : res.errorCode || `HTTP_${status}`,
        lastErrorMessage:
          status === 200 ? null : sanitizeErrorMessageForLog(res.errorMessage),
      });
    });

    return status === 403;
  }

  private async applyForbiddenOutcomeInTx(
    tx: Parameters<OfflineDatabase['withTransaction']>[0] extends (tx: infer T) => any ? T : never,
    context: OfflineActorContext,
    ev: OutboxEventRecord,
    errorCode: string,
    errorMessage: string
  ): Promise<void> {
    await this.deps.outboxRepo.markEventOutcomeInTx(tx, ev.id, {
      status: 'REJECTED_AUTH',
      nextRetryAt: null,
      lastErrorCode: errorCode,
      lastErrorCategory: 'FORBIDDEN_403',
      lastErrorMessage: errorMessage,
    });

    await this.deps.conflictRepo.recordConflictInTx(tx, {
      outboxEvent: ev,
      conflictType: 'PERMISSION_OR_ASSIGNMENT_REVOKED',
      details: { errorCode, errorMessage },
    });

    const entity = await tx.getLocalEntity(
      toScopedQueryFilter(context),
      ev.aggregateType,
      ev.aggregateId
    );
    if (entity) {
      await tx.upsertLocalEntity({
        ...entity,
        syncStatus: 'CONFLICT',
        updatedAt: new Date(this.nowFn()).toISOString(),
      });
    }
  }

  private async applyConflictOutcomeInTx(
    tx: Parameters<OfflineDatabase['withTransaction']>[0] extends (tx: infer T) => any ? T : never,
    context: OfflineActorContext,
    ev: OutboxEventRecord,
    ack: OutboxServerAckItem
  ): Promise<void> {
    const conflictType = ack.conflictType || 'STALE_VERSION';
    await this.deps.outboxRepo.markEventOutcomeInTx(tx, ev.id, {
      status: 'CONFLICT',
      nextRetryAt: null,
      lastErrorCode: ack.errorCode || conflictType,
      lastErrorCategory: 'CONFLICT_409',
      lastErrorMessage: ack.errorMessage || 'Synchronization conflict detected',
      serverRecordId: ack.serverRecordId ?? null,
      serverVersion: ack.serverVersion ?? null,
      conflictJson: JSON.stringify({
        conflictType,
        serverSnapshot: ack.serverSnapshot ?? null,
        serverVersion: ack.serverVersion ?? null,
      }),
    });

    await this.deps.conflictRepo.recordConflictInTx(tx, {
      outboxEvent: ev,
      conflictType,
      serverSnapshot: ack.serverSnapshot ?? null,
      serverVersion: ack.serverVersion ?? null,
      details: {
        errorCode: ack.errorCode ?? null,
        errorMessage: ack.errorMessage ?? null,
      },
    });

    const entity = await tx.getLocalEntity(
      toScopedQueryFilter(context),
      ev.aggregateType,
      ev.aggregateId
    );
    if (entity) {
      await tx.upsertLocalEntity({
        ...entity,
        serverVersion: ack.serverVersion ?? entity.serverVersion,
        syncStatus: 'CONFLICT',
        updatedAt: new Date(this.nowFn()).toISOString(),
      });
    }
  }

  private async applyValidationOutcomeInTx(
    tx: Parameters<OfflineDatabase['withTransaction']>[0] extends (tx: infer T) => any ? T : never,
    ev: OutboxEventRecord,
    errorCode: string,
    errorMessage: string
  ): Promise<void> {
    await this.deps.outboxRepo.markEventOutcomeInTx(tx, ev.id, {
      status: 'REJECTED_VALIDATION',
      nextRetryAt: null,
      lastErrorCode: errorCode,
      lastErrorCategory: 'VALIDATION_422',
      lastErrorMessage: errorMessage,
    });
  }

  private async finalizeWorkerStatus(
    context: OfflineActorContext,
    summary: SyncPassResult
  ): Promise<void> {
    if (this.isContextStaleOrStopped(context)) return;

    const counts = await this.deps.outboxRepo.getCounts(context);
    const pendingWithRetry = (
      await this.deps.outboxRepo.listForContext(context, ['PENDING'])
    )
      .map((e) => e.nextRetryAt)
      .filter((v): v is string => Boolean(v))
      .sort()[0] ?? null;

    let nextSyncState: OfflineSyncDiagnosticsSnapshotState = 'IDLE';
    if (this.pausedForAuth) nextSyncState = 'PAUSED_AUTH';
    else if (!this.deps.connectivity.isOnline()) nextSyncState = 'OFFLINE';
    else if (pendingWithRetry) nextSyncState = 'BACKOFF';
    else if (
      summary.rejectedCount > 0 ||
      counts.conflict > 0 ||
      counts.rejectedAuth > 0 ||
      counts.rejectedValidation > 0
    ) {
      nextSyncState = 'ERROR';
    }

    await this.deps.statusService.refreshFromStorage(context, {
      syncState: nextSyncState,
      retryScheduledAt: pendingWithRetry,
      isOnline: this.deps.connectivity.isOnline(),
    });
  }

  private isContextStaleOrStopped(context: OfflineActorContext): boolean {
    if (this.destroyed || !this.activeContext) return true;
    return (
      this.activeContext.actorId !== context.actorId ||
      this.activeContext.actorType !== context.actorType ||
      this.activeContext.organizationId !== context.organizationId ||
      this.activeContext.deviceId !== context.deviceId
    );
  }

  private triggerBackgroundSync(trigger: string): void {
    void this.syncNow(trigger).catch((err: unknown) => {
      if (this.destroyed) return;
      const message = err instanceof Error ? err.message : String(err);
      this.deps.statusService.updateRuntimeState({
        syncState: 'ERROR',
        lastErrorCode: extractOfflineErrorCode(message),
        lastErrorMessage: message,
      });
    });
  }

  private scheduleRetryWakeup(delayMs: number): void {
    this.clearScheduledRetryTimer();
    if (this.destroyed || !this.activeContext || this.pausedForAuth) return;
    this.scheduledRetryTimer = setTimeout(() => {
      this.scheduledRetryTimer = null;
      if (!this.destroyed && this.activeContext && !this.pausedForAuth) {
        this.triggerBackgroundSync('retry_timer');
      }
    }, delayMs);
    if (typeof (this.scheduledRetryTimer as any)?.unref === 'function') {
      (this.scheduledRetryTimer as any).unref();
    }
  }

  private clearScheduledRetryTimer(): void {
    if (this.scheduledRetryTimer) {
      clearTimeout(this.scheduledRetryTimer);
      this.scheduledRetryTimer = null;
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.clearScheduledRetryTimer();
    if (this.currentAbortController) {
      this.currentAbortController.abort();
      this.currentAbortController = null;
    }
    while (this.unsubscribers.length > 0) {
      const fn = this.unsubscribers.pop();
      fn?.();
    }
    this.deps.connectivity.destroy();
  }
}

type OfflineSyncDiagnosticsSnapshotState =
  | 'IDLE'
  | 'SYNCING'
  | 'OFFLINE'
  | 'PAUSED_AUTH'
  | 'BACKOFF'
  | 'ERROR';
