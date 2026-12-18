import type { OfflineDatabase } from './OfflineDatabase';
import {
  assertPlaintextSafeStorage,
  assertValidOfflineActorContext,
  toScopedQueryFilter,
} from './security';
import type {
  LocalEntityRecord,
  LocalEntitySyncStatus,
  OfflineActorContext,
  OfflineTransactionContext,
} from './types';

export interface ParsedLocalEntity<T = Record<string, unknown>> {
  record: LocalEntityRecord;
  data: T;
}

export class OfflineEntityRepository {
  constructor(private readonly db: OfflineDatabase) {}

  async getInTx<T = Record<string, unknown>>(
    tx: OfflineTransactionContext,
    context: OfflineActorContext,
    entityType: string,
    entityId: string
  ): Promise<ParsedLocalEntity<T> | null> {
    const filter = toScopedQueryFilter(context);
    const record = await tx.getLocalEntity(filter, entityType, entityId);
    if (!record || record.isDeleted) return null;
    return {
      record,
      data: JSON.parse(record.dataJson) as T,
    };
  }

  async get<T = Record<string, unknown>>(
    context: OfflineActorContext,
    entityType: string,
    entityId: string
  ): Promise<ParsedLocalEntity<T> | null> {
    return this.db.readOnly((tx) => this.getInTx<T>(tx, context, entityType, entityId));
  }

  async list<T = Record<string, unknown>>(
    context: OfflineActorContext,
    entityType?: string
  ): Promise<Array<ParsedLocalEntity<T>>> {
    const filter = toScopedQueryFilter(context);
    const rows = await this.db.readOnly((tx) => tx.listLocalEntities(filter, entityType));
    return rows.map((record) => ({
      record,
      data: JSON.parse(record.dataJson) as T,
    }));
  }

  async saveCleanSnapshotInTx<T extends Record<string, unknown>>(
    tx: OfflineTransactionContext,
    context: OfflineActorContext,
    params: {
      entityType: string;
      entityId: string;
      data: T;
      serverVersion: number | null;
      syncStatus?: LocalEntitySyncStatus;
      isDeleted?: boolean;
      nowIso?: string;
    }
  ): Promise<LocalEntityRecord> {
    assertValidOfflineActorContext(context);
    assertPlaintextSafeStorage(params.entityType, params.data, {
      isEncryptedAtRest: this.db.isEncryptedAtRest,
      strictNonSensitiveAllowlistEnforced: this.db.strictNonSensitiveAllowlistEnforced,
      label: `${params.entityType}.data`,
    });

    const filter = toScopedQueryFilter(context);
    const existing = await tx.getLocalEntity(filter, params.entityType, params.entityId);
    const now = params.nowIso || new Date().toISOString();

    const record: LocalEntityRecord = {
      entityType: params.entityType,
      entityId: params.entityId,
      organizationId: context.organizationId,
      dairyId: context.dairyId ?? context.organizationId,
      centerId: context.centerId,
      actorType: context.actorType,
      actorId: context.actorId,
      deviceId: context.deviceId,
      dataJson: JSON.stringify(params.data),
      localVersion: existing ? existing.localVersion + 1 : 1,
      serverVersion: params.serverVersion,
      syncStatus: params.syncStatus || 'CLEAN',
      isDeleted: Boolean(params.isDeleted),
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      lastSyncedAt: params.syncStatus === 'CLEAN' || !params.syncStatus ? now : existing?.lastSyncedAt || null,
    };

    await tx.upsertLocalEntity(record);
    return record;
  }
}
