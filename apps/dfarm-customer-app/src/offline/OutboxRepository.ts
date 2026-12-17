import type { OfflineDatabase } from './OfflineDatabase';
import {
  assertPlaintextSafeStorage,
  assertValidOfflineActorContext,
  canonicalJsonStringify,
  doesOutboxEventMatchContext,
  generateUuidV4,
  sanitizeErrorMessageForLog,
  toScopedQueryFilter,
} from './security';
import type {
  LocalEntityRecord,
  OfflineActorContext,
  OfflineTransactionContext,
  OutboxCountsSummary,
  OutboxEventRecord,
  OutboxOperationType,
  OutboxStatus,
  SyncErrorCategory,
} from './types';

export interface SaveLocalAndEnqueueInput<
  TEntity extends Record<string, unknown> = Record<string, unknown>,
  TPayload extends Record<string, unknown> = Record<string, unknown>
> {
  aggregateType: string;
  aggregateId: string;
  operationType: OutboxOperationType;
  entityData: TEntity;
  outboxPayload?: TPayload;
  idempotencyKey?: string;
  expectedServerVersion?: number | null;
  nowIso?: string;
  /** Optional transaction hook for testing atomic rollback invariants. */
  afterLocalSaveHook?: (tx: OfflineTransactionContext) => Promise<void> | void;
}

export interface SaveLocalAndEnqueueResult {
  entity: LocalEntityRecord;
  event: OutboxEventRecord;
  deduplicated: boolean;
}

export const DEFAULT_SYNCED_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export class OutboxRepository {
  constructor(private readonly db: OfflineDatabase) {}

  async saveLocalAndEnqueueInTx<
    TEntity extends Record<string, unknown>,
    TPayload extends Record<string, unknown>
  >(
    tx: OfflineTransactionContext,
    context: OfflineActorContext,
    input: SaveLocalAndEnqueueInput<TEntity, TPayload>
  ): Promise<SaveLocalAndEnqueueResult> {
    assertValidOfflineActorContext(context);
    const filter = toScopedQueryFilter(context);

    const payload = (input.outboxPayload ?? input.entityData) as Record<string, unknown>;
    assertPlaintextSafeStorage(input.aggregateType, input.entityData, {
      isEncryptedAtRest: this.db.isEncryptedAtRest,
      strictNonSensitiveAllowlistEnforced: this.db.strictNonSensitiveAllowlistEnforced,
      label: `${input.aggregateType}.entityData`,
    });
    assertPlaintextSafeStorage(input.aggregateType, payload, {
      isEncryptedAtRest: this.db.isEncryptedAtRest,
      strictNonSensitiveAllowlistEnforced: this.db.strictNonSensitiveAllowlistEnforced,
      label: `${input.aggregateType}.outboxPayload`,
    });

    const canonicalPayloadJson = canonicalJsonStringify(payload);
    const idempotencyKey =
      input.idempotencyKey?.trim() ||
      `${context.organizationId}:${context.actorType}:${context.actorId}:${input.aggregateType}:${input.aggregateId}:${generateUuidV4()}`;

    const existingDup = await tx.getOutboxEventByIdempotencyKey(
      context.organizationId,
      idempotencyKey
    );
    if (existingDup) {
      if (
        existingDup.actorType !== context.actorType ||
        existingDup.actorId !== context.actorId ||
        existingDup.aggregateType !== input.aggregateType ||
        existingDup.aggregateId !== input.aggregateId ||
        existingDup.payloadJson !== canonicalPayloadJson
      ) {
        throw new Error(
          `IDEMPOTENCY_KEY_REUSE_CONFLICT: Key "${idempotencyKey}" already exists with a different payload or aggregate`
        );
      }
      const existingEntity = await tx.getLocalEntity(
        filter,
        input.aggregateType,
        input.aggregateId
      );
      if (existingEntity) {
        return { entity: existingEntity, event: existingDup, deduplicated: true };
      }
    }

    const now = input.nowIso || new Date().toISOString();
    const existingEntity = await tx.getLocalEntity(
      filter,
      input.aggregateType,
      input.aggregateId
    );
    const nextLocalVersion = existingEntity ? existingEntity.localVersion + 1 : 1;
    const isDeleteOp = input.operationType === 'DELETE';

    const entityRecord: LocalEntityRecord = {
      entityType: input.aggregateType,
      entityId: input.aggregateId,
      organizationId: context.organizationId,
      dairyId: context.dairyId ?? context.organizationId,
      centerId: context.centerId,
      actorType: context.actorType,
      actorId: context.actorId,
      deviceId: context.deviceId,
      dataJson: JSON.stringify(input.entityData),
      localVersion: nextLocalVersion,
      serverVersion:
        input.expectedServerVersion !== undefined
          ? input.expectedServerVersion
          : existingEntity?.serverVersion ?? null,
      syncStatus: 'DIRTY_LOCAL',
      isDeleted: isDeleteOp,
      createdAt: existingEntity ? existingEntity.createdAt : now,
      updatedAt: now,
      lastSyncedAt: existingEntity?.lastSyncedAt ?? null,
    };

    await tx.upsertLocalEntity(entityRecord);

    if (input.afterLocalSaveHook) {
      await input.afterLocalSaveHook(tx);
    }

    const maxSeq = await tx.getMaxAggregateSequence(
      filter,
      input.aggregateType,
      input.aggregateId
    );

    const eventRecord: OutboxEventRecord = {
      id: generateUuidV4(),
      idempotencyKey,
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      sequenceNumber: maxSeq + 1,
      operationType: input.operationType,
      payloadJson: canonicalPayloadJson,
      expectedServerVersion:
        input.expectedServerVersion !== undefined
          ? input.expectedServerVersion
          : existingEntity?.serverVersion ?? null,
      actorType: context.actorType,
      actorId: context.actorId,
      organizationId: context.organizationId,
      dairyId: context.dairyId ?? context.organizationId,
      centerId: context.centerId,
      deviceId: context.deviceId,
      status: 'PENDING',
      attemptCount: 0,
      createdAt: now,
      lastAttemptAt: null,
      nextRetryAt: null,
      lastErrorCode: null,
      lastErrorCategory: 'NONE',
      lastErrorMessage: null,
      serverRecordId: null,
      serverVersion: null,
      conflictJson: null,
      acknowledgedAt: null,
      retentionUntil: null,
      updatedAt: now,
    };

    await tx.insertOutboxEvent(eventRecord);

    return {
      entity: entityRecord,
      event: eventRecord,
      deduplicated: false,
    };
  }

  /**
   * Atomically persists local state AND enqueues outbox event in one transaction.
   * Either both commit or both roll back cleanly.
   */
  async saveLocalAndEnqueue<
    TEntity extends Record<string, unknown>,
    TPayload extends Record<string, unknown>
  >(
    context: OfflineActorContext,
    input: SaveLocalAndEnqueueInput<TEntity, TPayload>
  ): Promise<SaveLocalAndEnqueueResult> {
    return this.db.withTransaction((tx) =>
      this.saveLocalAndEnqueueInTx(tx, context, input)
    );
  }

  async recoverInterruptedSyncEvents(context: OfflineActorContext): Promise<number> {
    const filter = toScopedQueryFilter(context);
    return this.db.withTransaction(async (tx) => {
      const syncingEvents = await tx.listOutboxEvents({
        ...filter,
        statuses: ['SYNCING'],
      });
      const now = new Date().toISOString();
      for (const ev of syncingEvents) {
        await tx.updateOutboxEvent({
          ...ev,
          status: 'PENDING',
          updatedAt: now,
          lastErrorMessage: ev.lastErrorMessage || 'Recovered interrupted in-flight sync on restart',
        });
      }
      return syncingEvents.length;
    });
  }

  /**
   * Claims up to `batchSize` head-of-line events per aggregate in strict FIFO order,
   * quarantining any context-mismatched event instead of mutating its scope or leaking it.
   */
  async claimDispatchableBatch(
    context: OfflineActorContext,
    options: { batchSize: number; nowIso?: string }
  ): Promise<{ claimed: OutboxEventRecord[]; quarantinedCount: number }> {
    const filter = toScopedQueryFilter(context);
    const nowIso = options.nowIso || new Date().toISOString();
    const limit = Math.max(1, Math.floor(options.batchSize));

    return this.db.withTransaction(async (tx) => {
      const allNonSynced = await tx.listOutboxEvents({
        ...filter,
        statuses: [
          'PENDING',
          'SYNCING',
          'CONFLICT',
          'REJECTED_AUTH',
          'REJECTED_VALIDATION',
          'QUARANTINED',
        ],
      });

      // Track the lowest non-SYNCED sequence per aggregate so dependent later events NEVER leapfrog
      // blocked, in-flight, or earlier pending operations for the same aggregate.
      const blockingHeadSequence = new Map<string, number>();
      for (const ev of allNonSynced) {
        const key = `${ev.aggregateType}\u0000${ev.aggregateId}`;
        const prev = blockingHeadSequence.get(key);
        if (prev === undefined || ev.sequenceNumber < prev) {
          blockingHeadSequence.set(key, ev.sequenceNumber);
        }
      }

      const claimed: OutboxEventRecord[] = [];
      let quarantinedCount = 0;

      for (const ev of allNonSynced) {
        if (claimed.length >= limit) break;
        if (ev.status !== 'PENDING') continue;
        if (ev.nextRetryAt && ev.nextRetryAt > nowIso) continue;

        const aggKey = `${ev.aggregateType}\u0000${ev.aggregateId}`;
        const headSeq = blockingHeadSequence.get(aggKey);
        if (headSeq !== undefined && ev.sequenceNumber !== headSeq) {
          continue;
        }

        const contextCheck = doesOutboxEventMatchContext(ev, context);
        if (!contextCheck.matches) {
          await tx.updateOutboxEvent({
            ...ev,
            status: 'QUARANTINED',
            lastErrorCode: 'CONTEXT_MISMATCH_QUARANTINE',
            lastErrorCategory: 'SECURITY_QUARANTINE',
            lastErrorMessage: sanitizeErrorMessageForLog(contextCheck.reason),
            updatedAt: nowIso,
          });
          const localEntity = await tx.getLocalEntity(
            filter,
            ev.aggregateType,
            ev.aggregateId
          );
          if (localEntity) {
            await tx.upsertLocalEntity({
              ...localEntity,
              syncStatus: 'QUARANTINED',
              updatedAt: nowIso,
            });
          }
          quarantinedCount += 1;
          continue;
        }

        const syncingEvent: OutboxEventRecord = {
          ...ev,
          status: 'SYNCING',
          attemptCount: ev.attemptCount + 1,
          lastAttemptAt: nowIso,
          updatedAt: nowIso,
        };
        await tx.updateOutboxEvent(syncingEvent);
        claimed.push(syncingEvent);
        // Prevent claiming a 2nd operation on the same aggregate in the same batch.
        blockingHeadSequence.set(aggKey, -1);
      }

      return { claimed, quarantinedCount };
    });
  }

  async markEventOutcomeInTx(
    tx: OfflineTransactionContext,
    eventId: string,
    patch: {
      status: OutboxStatus;
      nextRetryAt?: string | null;
      lastErrorCode?: string | null;
      lastErrorCategory?: SyncErrorCategory;
      lastErrorMessage?: string | null;
      serverRecordId?: string | null;
      serverVersion?: number | null;
      conflictJson?: string | null;
      acknowledgedAt?: string | null;
      retentionUntil?: string | null;
    }
  ): Promise<OutboxEventRecord | null> {
    const existing = await tx.getOutboxEventById(eventId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const updated: OutboxEventRecord = {
      ...existing,
      status: patch.status,
      nextRetryAt:
        patch.nextRetryAt !== undefined ? patch.nextRetryAt : existing.nextRetryAt,
      lastErrorCode:
        patch.lastErrorCode !== undefined ? patch.lastErrorCode : existing.lastErrorCode,
      lastErrorCategory:
        patch.lastErrorCategory !== undefined
          ? patch.lastErrorCategory
          : existing.lastErrorCategory,
      lastErrorMessage:
        patch.lastErrorMessage !== undefined
          ? sanitizeErrorMessageForLog(patch.lastErrorMessage)
          : existing.lastErrorMessage,
      serverRecordId:
        patch.serverRecordId !== undefined ? patch.serverRecordId : existing.serverRecordId,
      serverVersion:
        patch.serverVersion !== undefined ? patch.serverVersion : existing.serverVersion,
      conflictJson:
        patch.conflictJson !== undefined ? patch.conflictJson : existing.conflictJson,
      acknowledgedAt:
        patch.acknowledgedAt !== undefined ? patch.acknowledgedAt : existing.acknowledgedAt,
      retentionUntil:
        patch.retentionUntil !== undefined ? patch.retentionUntil : existing.retentionUntil,
      updatedAt: now,
    };
    await tx.updateOutboxEvent(updated);
    return updated;
  }

  async listForContext(
    context: OfflineActorContext,
    statuses?: OutboxStatus[]
  ): Promise<OutboxEventRecord[]> {
    const filter = toScopedQueryFilter(context);
    return this.db.readOnly((tx) => tx.listOutboxEvents({ ...filter, statuses }));
  }

  async getCounts(context: OfflineActorContext): Promise<OutboxCountsSummary> {
    const filter = toScopedQueryFilter(context);
    return this.db.readOnly((tx) => tx.getOutboxCounts(filter));
  }

  async quarantineEvent(
    eventId: string,
    reason: string,
    errorCode = 'SECURITY_QUARANTINE'
  ): Promise<void> {
    await this.db.withTransaction(async (tx) => {
      await this.markEventOutcomeInTx(tx, eventId, {
        status: 'QUARANTINED',
        nextRetryAt: null,
        lastErrorCode: errorCode,
        lastErrorCategory: 'SECURITY_QUARANTINE',
        lastErrorMessage: reason,
      });
    });
  }

  async purgeExpiredSyncedEvents(
    organizationId: string,
    nowIso: string = new Date().toISOString()
  ): Promise<number> {
    return this.db.withTransaction((tx) =>
      tx.deletePurgedSyncedEvents(organizationId, nowIso)
    );
  }
}
