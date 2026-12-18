import type { OfflineDatabase } from './OfflineDatabase';
import {
  generateUuidV4,
  isSensitiveBusinessEntityType,
  sanitizePlaintextSnapshot,
  toScopedQueryFilter,
} from './security';
import type {
  ConflictRecord,
  ConflictResolutionState,
  ConflictType,
  OfflineActorContext,
  OfflineTransactionContext,
  OutboxEventRecord,
} from './types';

export interface RecordConflictInput {
  outboxEvent: OutboxEventRecord;
  conflictType: ConflictType;
  serverSnapshot?: Record<string, unknown> | null;
  serverVersion?: number | null;
  details?: Record<string, unknown> | null;
}

export class ConflictRepository {
  constructor(private readonly db: OfflineDatabase) {}

  async list(
    context: OfflineActorContext,
    resolutionStates?: ConflictResolutionState[]
  ): Promise<ConflictRecord[]> {
    const filter = toScopedQueryFilter(context);
    return this.db.readOnly((tx) => tx.listConflicts(filter, resolutionStates));
  }

  async recordConflictInTx(
    tx: OfflineTransactionContext,
    input: RecordConflictInput
  ): Promise<ConflictRecord> {
    const ev = input.outboxEvent;
    const isSensitive = isSensitiveBusinessEntityType(ev.aggregateType);
    const localEntity = await tx.getLocalEntity(
      {
        organizationId: ev.organizationId,
        actorType: ev.actorType,
        actorId: ev.actorId,
      },
      ev.aggregateType,
      ev.aggregateId
    );

    const sanitizedServerSnapshot = sanitizePlaintextSnapshot(
      ev.aggregateType,
      input.serverSnapshot ?? null,
      {
        isEncryptedAtRest: this.db.isEncryptedAtRest,
        strictNonSensitiveAllowlistEnforced: this.db.strictNonSensitiveAllowlistEnforced,
      }
    );
    const sanitizedDetails = sanitizePlaintextSnapshot(
      ev.aggregateType,
      input.details ?? null,
      {
        isEncryptedAtRest: this.db.isEncryptedAtRest,
        strictNonSensitiveAllowlistEnforced: this.db.strictNonSensitiveAllowlistEnforced,
      }
    );

    const record: ConflictRecord = {
      id: generateUuidV4(),
      outboxEventId: ev.id,
      entityType: ev.aggregateType,
      entityId: ev.aggregateId,
      organizationId: ev.organizationId,
      dairyId: ev.dairyId,
      centerId: ev.centerId,
      actorType: ev.actorType,
      actorId: ev.actorId,
      deviceId: ev.deviceId,
      conflictType: input.conflictType,
      resolutionState: isSensitive ? 'REQUIRES_REVIEW' : 'OPEN',
      isSensitiveBusinessRecord: isSensitive,
      localSnapshotJson: localEntity?.dataJson || ev.payloadJson,
      serverSnapshotJson: sanitizedServerSnapshot
        ? JSON.stringify(sanitizedServerSnapshot)
        : null,
      localVersion: localEntity?.localVersion ?? ev.expectedServerVersion ?? 1,
      serverVersion: input.serverVersion ?? null,
      detailsJson: sanitizedDetails ? JSON.stringify(sanitizedDetails) : null,
      createdAt: new Date().toISOString(),
      resolvedAt: null,
      resolvedBy: null,
    };

    await tx.upsertConflict(record);
    return record;
  }

  /**
   * Explicitly rejects automatic/blind last-write-wins overwrite for financial, milk collection,
   * ledger, advance, bonus, or stock records. Caller must record an explicit human resolution action.
   */
  async resolveConflict(
    context: OfflineActorContext,
    conflictId: string,
    resolution: 'ACCEPT_SERVER' | 'KEEP_LOCAL_RETRY' | 'RESOLVED',
    options?: { explicitHumanReviewConfirmed?: boolean }
  ): Promise<ConflictRecord> {
    const filter = toScopedQueryFilter(context);

    return this.db.withTransaction(async (tx) => {
      const existing = await tx.getConflictById(conflictId);
      if (!existing) {
        throw new Error(`CONFLICT_NOT_FOUND: ${conflictId}`);
      }
      if (
        existing.organizationId !== filter.organizationId ||
        existing.actorType !== filter.actorType ||
        existing.actorId !== filter.actorId
      ) {
        throw new Error('CONFLICT_SCOPE_MISMATCH: Conflict belongs to another actor or tenant');
      }

      if (
        existing.isSensitiveBusinessRecord &&
        resolution === 'KEEP_LOCAL_RETRY' &&
        !options?.explicitHumanReviewConfirmed
      ) {
        throw new Error(
          'FORBIDDEN_AUTO_LWW_OVERRIDE: Sensitive business/financial records require explicit review before retrying local overwrite'
        );
      }

      const now = new Date().toISOString();
      const updated: ConflictRecord = {
        ...existing,
        resolutionState: resolution,
        resolvedAt: now,
        resolvedBy: context.actorId,
      };
      await tx.upsertConflict(updated);

      if (resolution === 'ACCEPT_SERVER' && existing.serverSnapshotJson) {
        const entity = await tx.getLocalEntity(
          filter,
          existing.entityType,
          existing.entityId
        );
        if (entity) {
          await tx.upsertLocalEntity({
            ...entity,
            dataJson: existing.serverSnapshotJson,
            serverVersion: existing.serverVersion,
            syncStatus: 'CLEAN',
            updatedAt: now,
            lastSyncedAt: now,
          });
        }
        const outboxEv = await tx.getOutboxEventById(existing.outboxEventId);
        if (outboxEv) {
          await tx.updateOutboxEvent({
            ...outboxEv,
            status: 'SYNCED',
            acknowledgedAt: now,
            updatedAt: now,
            lastErrorMessage: 'Accepted server state during conflict resolution',
          });
        }
      } else if (resolution === 'KEEP_LOCAL_RETRY') {
        const outboxEv = await tx.getOutboxEventById(existing.outboxEventId);
        if (outboxEv) {
          await tx.updateOutboxEvent({
            ...outboxEv,
            status: 'PENDING',
            expectedServerVersion: existing.serverVersion ?? outboxEv.expectedServerVersion,
            nextRetryAt: null,
            updatedAt: now,
          });
        }
      }

      return updated;
    });
  }
}
