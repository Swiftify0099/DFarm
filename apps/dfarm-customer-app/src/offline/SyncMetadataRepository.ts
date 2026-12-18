import type { OfflineDatabase } from './OfflineDatabase';
import {
  buildSyncMetadataScopeKey,
  sanitizeErrorMessageForLog,
  toScopedQueryFilter,
} from './security';
import type {
  DeviceSyncLifecycleState,
  OfflineActorContext,
  OfflineTransactionContext,
  SyncMetadataRecord,
} from './types';

export interface UpdateSyncMetadataInput {
  resource?: string;
  cursor?: string | null;
  serverVersion?: string | null;
  lastAttemptAt?: string | null;
  lastSuccessAt?: string | null;
  deviceSyncStatus?: DeviceSyncLifecycleState;
  lastConnectivityState?: string | null;
  lastErrorCode?: string | null;
  lastErrorMessage?: string | null;
}

export class SyncMetadataRepository {
  constructor(private readonly db: OfflineDatabase) {}

  async get(
    context: OfflineActorContext,
    resource = 'outbox'
  ): Promise<SyncMetadataRecord | null> {
    const filter = toScopedQueryFilter(context);
    const scopeKey = buildSyncMetadataScopeKey(filter, context.deviceId, resource);
    return this.db.readOnly((tx) => tx.getSyncMetadata(scopeKey));
  }

  async list(context: OfflineActorContext): Promise<SyncMetadataRecord[]> {
    const filter = toScopedQueryFilter(context);
    return this.db.readOnly((tx) => tx.listSyncMetadata(filter));
  }

  async upsertInTx(
    tx: OfflineTransactionContext,
    context: OfflineActorContext,
    input: UpdateSyncMetadataInput
  ): Promise<SyncMetadataRecord> {
    const filter = toScopedQueryFilter(context);
    const resource = input.resource || 'outbox';
    const scopeKey = buildSyncMetadataScopeKey(filter, context.deviceId, resource);
    const existing = await tx.getSyncMetadata(scopeKey);
    const now = new Date().toISOString();

    const record: SyncMetadataRecord = {
      scopeKey,
      organizationId: context.organizationId,
      actorType: context.actorType,
      actorId: context.actorId,
      deviceId: context.deviceId,
      resource,
      cursor: input.cursor !== undefined ? input.cursor : existing?.cursor ?? null,
      serverVersion:
        input.serverVersion !== undefined
          ? input.serverVersion
          : existing?.serverVersion ?? null,
      lastAttemptAt:
        input.lastAttemptAt !== undefined
          ? input.lastAttemptAt
          : existing?.lastAttemptAt ?? null,
      lastSuccessAt:
        input.lastSuccessAt !== undefined
          ? input.lastSuccessAt
          : existing?.lastSuccessAt ?? null,
      deviceSyncStatus:
        input.deviceSyncStatus ?? existing?.deviceSyncStatus ?? 'IDLE',
      lastConnectivityState:
        input.lastConnectivityState !== undefined
          ? input.lastConnectivityState
          : existing?.lastConnectivityState ?? null,
      lastErrorCode:
        input.lastErrorCode !== undefined
          ? input.lastErrorCode
          : existing?.lastErrorCode ?? null,
      lastErrorMessage:
        input.lastErrorMessage !== undefined
          ? sanitizeErrorMessageForLog(input.lastErrorMessage)
          : existing?.lastErrorMessage ?? null,
      updatedAt: now,
    };

    await tx.upsertSyncMetadata(record);
    return record;
  }

  async upsert(
    context: OfflineActorContext,
    input: UpdateSyncMetadataInput
  ): Promise<SyncMetadataRecord> {
    return this.db.withTransaction((tx) => this.upsertInTx(tx, context, input));
  }
}
