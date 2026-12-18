import {
  OFFLINE_SCHEMA_VERSION,
  OFFLINE_SQLITE_MIGRATIONS,
  type OfflineSchemaMigration,
} from '../schema';
import type {
  ConflictRecord,
  ConflictResolutionState,
  LocalEntityRecord,
  OfflineStorageBackend,
  OfflineStorageKind,
  OfflineTransactionContext,
  OutboxCountsSummary,
  OutboxEventRecord,
  OutboxQueryFilter,
  SchemaMigrationRecord,
  ScopedQueryFilter,
  SyncMetadataRecord,
} from '../types';

export type SqlBindParam = string | number | null;

export interface SqliteExecutionContext {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlBindParam[]): Promise<{ changes: number }>;
  getFirst<T extends Record<string, unknown>>(
    sql: string,
    params?: SqlBindParam[]
  ): Promise<T | null>;
  getAll<T extends Record<string, unknown>>(
    sql: string,
    params?: SqlBindParam[]
  ): Promise<T[]>;
}

export interface SqliteDriver extends SqliteExecutionContext {
  inExclusiveTransaction<T>(fn: (execCtx: SqliteExecutionContext) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function mapLocalEntityRow(row: Record<string, unknown>): LocalEntityRecord {
  return {
    entityType: String(row.entity_type),
    entityId: String(row.entity_id),
    organizationId: String(row.organization_id),
    dairyId: row.dairy_id == null ? null : String(row.dairy_id),
    centerId: row.center_id == null ? null : String(row.center_id),
    actorType: String(row.actor_type) as LocalEntityRecord['actorType'],
    actorId: String(row.actor_id),
    deviceId: String(row.device_id),
    dataJson: String(row.data_json),
    localVersion: Number(row.local_version),
    serverVersion: row.server_version == null ? null : Number(row.server_version),
    syncStatus: String(row.sync_status) as LocalEntityRecord['syncStatus'],
    isDeleted: Number(row.is_deleted) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    lastSyncedAt: row.last_synced_at == null ? null : String(row.last_synced_at),
  };
}

function mapOutboxEventRow(row: Record<string, unknown>): OutboxEventRecord {
  return {
    id: String(row.id),
    idempotencyKey: String(row.idempotency_key),
    aggregateType: String(row.aggregate_type),
    aggregateId: String(row.aggregate_id),
    sequenceNumber: Number(row.sequence_number),
    operationType: String(row.operation_type) as OutboxEventRecord['operationType'],
    payloadJson: String(row.payload_json),
    expectedServerVersion:
      row.expected_server_version == null ? null : Number(row.expected_server_version),
    actorType: String(row.actor_type) as OutboxEventRecord['actorType'],
    actorId: String(row.actor_id),
    organizationId: String(row.organization_id),
    dairyId: row.dairy_id == null ? null : String(row.dairy_id),
    centerId: row.center_id == null ? null : String(row.center_id),
    deviceId: String(row.device_id),
    status: String(row.status) as OutboxEventRecord['status'],
    attemptCount: Number(row.attempt_count),
    createdAt: String(row.created_at),
    lastAttemptAt: row.last_attempt_at == null ? null : String(row.last_attempt_at),
    nextRetryAt: row.next_retry_at == null ? null : String(row.next_retry_at),
    lastErrorCode: row.last_error_code == null ? null : String(row.last_error_code),
    lastErrorCategory: String(
      row.last_error_category || 'NONE'
    ) as OutboxEventRecord['lastErrorCategory'],
    lastErrorMessage: row.last_error_message == null ? null : String(row.last_error_message),
    serverRecordId: row.server_record_id == null ? null : String(row.server_record_id),
    serverVersion: row.server_version == null ? null : Number(row.server_version),
    conflictJson: row.conflict_json == null ? null : String(row.conflict_json),
    acknowledgedAt: row.acknowledged_at == null ? null : String(row.acknowledged_at),
    retentionUntil: row.retention_until == null ? null : String(row.retention_until),
    updatedAt: String(row.updated_at),
  };
}

function mapSyncMetadataRow(row: Record<string, unknown>): SyncMetadataRecord {
  return {
    scopeKey: String(row.scope_key),
    organizationId: String(row.organization_id),
    actorType: String(row.actor_type) as SyncMetadataRecord['actorType'],
    actorId: String(row.actor_id),
    deviceId: String(row.device_id),
    resource: String(row.resource),
    cursor: row.cursor == null ? null : String(row.cursor),
    serverVersion: row.server_version == null ? null : String(row.server_version),
    lastAttemptAt: row.last_attempt_at == null ? null : String(row.last_attempt_at),
    lastSuccessAt: row.last_success_at == null ? null : String(row.last_success_at),
    deviceSyncStatus: String(
      row.device_sync_status
    ) as SyncMetadataRecord['deviceSyncStatus'],
    lastConnectivityState:
      row.last_connectivity_state == null ? null : String(row.last_connectivity_state),
    lastErrorCode: row.last_error_code == null ? null : String(row.last_error_code),
    lastErrorMessage: row.last_error_message == null ? null : String(row.last_error_message),
    updatedAt: String(row.updated_at),
  };
}

function mapConflictRow(row: Record<string, unknown>): ConflictRecord {
  return {
    id: String(row.id),
    outboxEventId: String(row.outbox_event_id),
    entityType: String(row.entity_type),
    entityId: String(row.entity_id),
    organizationId: String(row.organization_id),
    dairyId: row.dairy_id == null ? null : String(row.dairy_id),
    centerId: row.center_id == null ? null : String(row.center_id),
    actorType: String(row.actor_type) as ConflictRecord['actorType'],
    actorId: String(row.actor_id),
    deviceId: String(row.device_id),
    conflictType: String(row.conflict_type) as ConflictRecord['conflictType'],
    resolutionState: String(row.resolution_state) as ConflictRecord['resolutionState'],
    isSensitiveBusinessRecord: Number(row.is_sensitive_business_record) === 1,
    localSnapshotJson: String(row.local_snapshot_json),
    serverSnapshotJson:
      row.server_snapshot_json == null ? null : String(row.server_snapshot_json),
    localVersion: Number(row.local_version),
    serverVersion: row.server_version == null ? null : Number(row.server_version),
    detailsJson: row.details_json == null ? null : String(row.details_json),
    createdAt: String(row.created_at),
    resolvedAt: row.resolved_at == null ? null : String(row.resolved_at),
    resolvedBy: row.resolved_by == null ? null : String(row.resolved_by),
  };
}

function createSqliteTransactionContext(
  ctx: SqliteExecutionContext
): OfflineTransactionContext {
  return {
    async listAppliedMigrations(): Promise<SchemaMigrationRecord[]> {
      const tableCheck = await ctx.getFirst<{ name: string }>(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations';`
      );
      if (!tableCheck) return [];
      const rows = await ctx.getAll<Record<string, unknown>>(
        `SELECT version, name, checksum, applied_at FROM schema_migrations ORDER BY version ASC;`
      );
      return rows.map((r) => ({
        version: Number(r.version),
        name: String(r.name),
        checksum: String(r.checksum),
        appliedAt: String(r.applied_at),
      }));
    },

    async insertMigrationRecord(record: SchemaMigrationRecord): Promise<void> {
      await ctx.run(
        `INSERT INTO schema_migrations (version, name, checksum, applied_at)
         VALUES (?, ?, ?, ?);`,
        [record.version, record.name, record.checksum, record.appliedAt]
      );
    },

    async getLocalEntity(
      filter: ScopedQueryFilter,
      entityType: string,
      entityId: string
    ): Promise<LocalEntityRecord | null> {
      const row = await ctx.getFirst<Record<string, unknown>>(
        `SELECT * FROM local_entities
         WHERE organization_id = ?
           AND actor_type = ?
           AND actor_id = ?
           AND entity_type = ?
           AND entity_id = ?
         LIMIT 1;`,
        [filter.organizationId, filter.actorType, filter.actorId, entityType, entityId]
      );
      return row ? mapLocalEntityRow(row) : null;
    },

    async listLocalEntities(
      filter: ScopedQueryFilter,
      entityType?: string
    ): Promise<LocalEntityRecord[]> {
      const rows = entityType
        ? await ctx.getAll<Record<string, unknown>>(
            `SELECT * FROM local_entities
             WHERE organization_id = ?
               AND actor_type = ?
               AND actor_id = ?
               AND entity_type = ?
               AND is_deleted = 0
             ORDER BY updated_at DESC;`,
            [filter.organizationId, filter.actorType, filter.actorId, entityType]
          )
        : await ctx.getAll<Record<string, unknown>>(
            `SELECT * FROM local_entities
             WHERE organization_id = ?
               AND actor_type = ?
               AND actor_id = ?
               AND is_deleted = 0
             ORDER BY updated_at DESC;`,
            [filter.organizationId, filter.actorType, filter.actorId]
          );
      return rows.map(mapLocalEntityRow);
    },

    async upsertLocalEntity(record: LocalEntityRecord): Promise<void> {
      await ctx.run(
        `INSERT INTO local_entities (
           entity_type, entity_id, organization_id, dairy_id, center_id,
           actor_type, actor_id, device_id, data_json, local_version,
           server_version, sync_status, is_deleted, created_at, updated_at, last_synced_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(organization_id, actor_type, actor_id, entity_type, entity_id)
         DO UPDATE SET
           dairy_id = excluded.dairy_id,
           center_id = excluded.center_id,
           device_id = excluded.device_id,
           data_json = excluded.data_json,
           local_version = excluded.local_version,
           server_version = excluded.server_version,
           sync_status = excluded.sync_status,
           is_deleted = excluded.is_deleted,
           updated_at = excluded.updated_at,
           last_synced_at = excluded.last_synced_at;`,
        [
          record.entityType,
          record.entityId,
          record.organizationId,
          record.dairyId,
          record.centerId,
          record.actorType,
          record.actorId,
          record.deviceId,
          record.dataJson,
          record.localVersion,
          record.serverVersion,
          record.syncStatus,
          record.isDeleted ? 1 : 0,
          record.createdAt,
          record.updatedAt,
          record.lastSyncedAt,
        ]
      );
    },

    async deleteLocalEntity(
      filter: ScopedQueryFilter,
      entityType: string,
      entityId: string
    ): Promise<boolean> {
      const res = await ctx.run(
        `DELETE FROM local_entities
         WHERE organization_id = ?
           AND actor_type = ?
           AND actor_id = ?
           AND entity_type = ?
           AND entity_id = ?;`,
        [filter.organizationId, filter.actorType, filter.actorId, entityType, entityId]
      );
      return res.changes > 0;
    },

    async getOutboxEventById(id: string): Promise<OutboxEventRecord | null> {
      const row = await ctx.getFirst<Record<string, unknown>>(
        `SELECT * FROM outbox_events WHERE id = ? LIMIT 1;`,
        [id]
      );
      return row ? mapOutboxEventRow(row) : null;
    },

    async getOutboxEventByIdempotencyKey(
      organizationId: string,
      idempotencyKey: string
    ): Promise<OutboxEventRecord | null> {
      const row = await ctx.getFirst<Record<string, unknown>>(
        `SELECT * FROM outbox_events
         WHERE organization_id = ? AND idempotency_key = ?
         LIMIT 1;`,
        [organizationId, idempotencyKey]
      );
      return row ? mapOutboxEventRow(row) : null;
    },

    async getMaxAggregateSequence(
      filter: ScopedQueryFilter,
      aggregateType: string,
      aggregateId: string
    ): Promise<number> {
      const row = await ctx.getFirst<{ max_seq: number | null }>(
        `SELECT MAX(sequence_number) AS max_seq
         FROM outbox_events
         WHERE organization_id = ?
           AND actor_type = ?
           AND actor_id = ?
           AND aggregate_type = ?
           AND aggregate_id = ?;`,
        [
          filter.organizationId,
          filter.actorType,
          filter.actorId,
          aggregateType,
          aggregateId,
        ]
      );
      return row && row.max_seq != null ? Number(row.max_seq) : 0;
    },

    async insertOutboxEvent(record: OutboxEventRecord): Promise<void> {
      await ctx.run(
        `INSERT INTO outbox_events (
           id, idempotency_key, aggregate_type, aggregate_id, sequence_number,
           operation_type, payload_json, expected_server_version,
           actor_type, actor_id, organization_id, dairy_id, center_id, device_id,
           status, attempt_count, created_at, last_attempt_at, next_retry_at,
           last_error_code, last_error_category, last_error_message,
           server_record_id, server_version, conflict_json,
           acknowledged_at, retention_until, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          record.id,
          record.idempotencyKey,
          record.aggregateType,
          record.aggregateId,
          record.sequenceNumber,
          record.operationType,
          record.payloadJson,
          record.expectedServerVersion,
          record.actorType,
          record.actorId,
          record.organizationId,
          record.dairyId,
          record.centerId,
          record.deviceId,
          record.status,
          record.attemptCount,
          record.createdAt,
          record.lastAttemptAt,
          record.nextRetryAt,
          record.lastErrorCode,
          record.lastErrorCategory,
          record.lastErrorMessage,
          record.serverRecordId,
          record.serverVersion,
          record.conflictJson,
          record.acknowledgedAt,
          record.retentionUntil,
          record.updatedAt,
        ]
      );
    },

    async updateOutboxEvent(record: OutboxEventRecord): Promise<void> {
      await ctx.run(
        `UPDATE outbox_events SET
           status = ?,
           attempt_count = ?,
           last_attempt_at = ?,
           next_retry_at = ?,
           last_error_code = ?,
           last_error_category = ?,
           last_error_message = ?,
           server_record_id = ?,
           server_version = ?,
           conflict_json = ?,
           acknowledged_at = ?,
           retention_until = ?,
           updated_at = ?
         WHERE id = ?;`,
        [
          record.status,
          record.attemptCount,
          record.lastAttemptAt,
          record.nextRetryAt,
          record.lastErrorCode,
          record.lastErrorCategory,
          record.lastErrorMessage,
          record.serverRecordId,
          record.serverVersion,
          record.conflictJson,
          record.acknowledgedAt,
          record.retentionUntil,
          record.updatedAt,
          record.id,
        ]
      );
    },

    async listOutboxEvents(filter: OutboxQueryFilter): Promise<OutboxEventRecord[]> {
      const clauses = [
        'organization_id = ?',
        'actor_type = ?',
        'actor_id = ?',
      ];
      const params: SqlBindParam[] = [
        filter.organizationId,
        filter.actorType,
        filter.actorId,
      ];

      if (filter.statuses && filter.statuses.length > 0) {
        const placeholders = filter.statuses.map(() => '?').join(', ');
        clauses.push(`status IN (${placeholders})`);
        params.push(...filter.statuses);
      }

      if (filter.nowIso) {
        clauses.push('(next_retry_at IS NULL OR next_retry_at <= ?)');
        params.push(filter.nowIso);
      }

      const limitClause =
        typeof filter.limit === 'number' && filter.limit > 0
          ? ` LIMIT ${Math.floor(filter.limit)}`
          : '';

      const rows = await ctx.getAll<Record<string, unknown>>(
        `SELECT * FROM outbox_events
         WHERE ${clauses.join(' AND ')}
         ORDER BY created_at ASC, sequence_number ASC${limitClause};`,
        params
      );
      return rows.map(mapOutboxEventRow);
    },

    async listAllOutboxEventsForOrg(organizationId: string): Promise<OutboxEventRecord[]> {
      const rows = await ctx.getAll<Record<string, unknown>>(
        `SELECT * FROM outbox_events
         WHERE organization_id = ?
         ORDER BY created_at ASC, sequence_number ASC;`,
        [organizationId]
      );
      return rows.map(mapOutboxEventRow);
    },

    async deletePurgedSyncedEvents(
      organizationId: string,
      olderThanOrRetentionBeforeIso: string
    ): Promise<number> {
      const res = await ctx.run(
        `DELETE FROM outbox_events
         WHERE organization_id = ?
           AND status = 'SYNCED'
           AND retention_until IS NOT NULL
           AND retention_until <= ?;`,
        [organizationId, olderThanOrRetentionBeforeIso]
      );
      return res.changes;
    },

    async getSyncMetadata(scopeKey: string): Promise<SyncMetadataRecord | null> {
      const row = await ctx.getFirst<Record<string, unknown>>(
        `SELECT * FROM sync_metadata WHERE scope_key = ? LIMIT 1;`,
        [scopeKey]
      );
      return row ? mapSyncMetadataRow(row) : null;
    },

    async listSyncMetadata(filter: ScopedQueryFilter): Promise<SyncMetadataRecord[]> {
      const rows = await ctx.getAll<Record<string, unknown>>(
        `SELECT * FROM sync_metadata
         WHERE organization_id = ? AND actor_type = ? AND actor_id = ?
         ORDER BY updated_at DESC;`,
        [filter.organizationId, filter.actorType, filter.actorId]
      );
      return rows.map(mapSyncMetadataRow);
    },

    async upsertSyncMetadata(record: SyncMetadataRecord): Promise<void> {
      await ctx.run(
        `INSERT INTO sync_metadata (
           scope_key, organization_id, actor_type, actor_id, device_id,
           resource, cursor, server_version, last_attempt_at, last_success_at,
           device_sync_status, last_connectivity_state, last_error_code, last_error_message, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(scope_key) DO UPDATE SET
           cursor = excluded.cursor,
           server_version = excluded.server_version,
           last_attempt_at = excluded.last_attempt_at,
           last_success_at = excluded.last_success_at,
           device_sync_status = excluded.device_sync_status,
           last_connectivity_state = excluded.last_connectivity_state,
           last_error_code = excluded.last_error_code,
           last_error_message = excluded.last_error_message,
           updated_at = excluded.updated_at;`,
        [
          record.scopeKey,
          record.organizationId,
          record.actorType,
          record.actorId,
          record.deviceId,
          record.resource,
          record.cursor,
          record.serverVersion,
          record.lastAttemptAt,
          record.lastSuccessAt,
          record.deviceSyncStatus,
          record.lastConnectivityState,
          record.lastErrorCode,
          record.lastErrorMessage,
          record.updatedAt,
        ]
      );
    },

    async getConflictById(id: string): Promise<ConflictRecord | null> {
      const row = await ctx.getFirst<Record<string, unknown>>(
        `SELECT * FROM offline_conflicts WHERE id = ? LIMIT 1;`,
        [id]
      );
      return row ? mapConflictRow(row) : null;
    },

    async listConflicts(
      filter: ScopedQueryFilter,
      resolutionStates?: ConflictResolutionState[]
    ): Promise<ConflictRecord[]> {
      const clauses = ['organization_id = ?', 'actor_type = ?', 'actor_id = ?'];
      const params: SqlBindParam[] = [
        filter.organizationId,
        filter.actorType,
        filter.actorId,
      ];
      if (resolutionStates && resolutionStates.length > 0) {
        const placeholders = resolutionStates.map(() => '?').join(', ');
        clauses.push(`resolution_state IN (${placeholders})`);
        params.push(...resolutionStates);
      }
      const rows = await ctx.getAll<Record<string, unknown>>(
        `SELECT * FROM offline_conflicts
         WHERE ${clauses.join(' AND ')}
         ORDER BY created_at DESC;`,
        params
      );
      return rows.map(mapConflictRow);
    },

    async upsertConflict(record: ConflictRecord): Promise<void> {
      await ctx.run(
        `INSERT INTO offline_conflicts (
           id, outbox_event_id, entity_type, entity_id,
           organization_id, dairy_id, center_id, actor_type, actor_id, device_id,
           conflict_type, resolution_state, is_sensitive_business_record,
           local_snapshot_json, server_snapshot_json, local_version, server_version,
           details_json, created_at, resolved_at, resolved_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           resolution_state = excluded.resolution_state,
           server_snapshot_json = excluded.server_snapshot_json,
           server_version = excluded.server_version,
           details_json = excluded.details_json,
           resolved_at = excluded.resolved_at,
           resolved_by = excluded.resolved_by;`,
        [
          record.id,
          record.outboxEventId,
          record.entityType,
          record.entityId,
          record.organizationId,
          record.dairyId,
          record.centerId,
          record.actorType,
          record.actorId,
          record.deviceId,
          record.conflictType,
          record.resolutionState,
          record.isSensitiveBusinessRecord ? 1 : 0,
          record.localSnapshotJson,
          record.serverSnapshotJson,
          record.localVersion,
          record.serverVersion,
          record.detailsJson,
          record.createdAt,
          record.resolvedAt,
          record.resolvedBy,
        ]
      );
    },

    async getOutboxCounts(filter: ScopedQueryFilter): Promise<OutboxCountsSummary> {
      const grouped = await ctx.getAll<{ status: string; cnt: number }>(
        `SELECT status, COUNT(*) AS cnt
         FROM outbox_events
         WHERE organization_id = ? AND actor_type = ? AND actor_id = ?
         GROUP BY status;`,
        [filter.organizationId, filter.actorType, filter.actorId]
      );

      const counts: OutboxCountsSummary = {
        pending: 0,
        syncing: 0,
        synced: 0,
        conflict: 0,
        rejectedAuth: 0,
        rejectedValidation: 0,
        quarantined: 0,
        openConflicts: 0,
      };

      for (const row of grouped) {
        const n = Number(row.cnt || 0);
        switch (row.status) {
          case 'PENDING':
            counts.pending = n;
            break;
          case 'SYNCING':
            counts.syncing = n;
            break;
          case 'SYNCED':
            counts.synced = n;
            break;
          case 'CONFLICT':
            counts.conflict = n;
            break;
          case 'REJECTED_AUTH':
            counts.rejectedAuth = n;
            break;
          case 'REJECTED_VALIDATION':
            counts.rejectedValidation = n;
            break;
          case 'QUARANTINED':
            counts.quarantined = n;
            break;
        }
      }

      const openConf = await ctx.getFirst<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt
         FROM offline_conflicts
         WHERE organization_id = ? AND actor_type = ? AND actor_id = ?
           AND resolution_state IN ('OPEN', 'REQUIRES_REVIEW', 'KEEP_LOCAL_RETRY');`,
        [filter.organizationId, filter.actorType, filter.actorId]
      );
      counts.openConflicts = openConf ? Number(openConf.cnt || 0) : 0;

      return counts;
    },
  };
}

export class BaseSqliteStorageAdapter implements OfflineStorageBackend {
  readonly kind: OfflineStorageKind;
  readonly storageName: string;
  readonly isEncryptedAtRest: boolean = false;
  readonly encryptionAlgorithm: string | null = null;
  readonly encryptionVersion: number = 0;
  readonly keyManagementProvider: string = 'none';
  readonly lastEncryptionVerificationAt: string | null = null;
  readonly isPayloadEncrypted: boolean = false;
  readonly isHardwareBackedEncryption: boolean = false;
  readonly activeKeyVersion: number | null = null;
  readonly strictNonSensitiveAllowlistEnforced?: boolean;

  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private readonly migrations: readonly OfflineSchemaMigration[];

  constructor(
    private readonly driver: SqliteDriver,
    options: {
      kind: OfflineStorageKind;
      storageName: string;
      migrations?: readonly OfflineSchemaMigration[];
    }
  ) {
    this.kind = options.kind;
    this.storageName = options.storageName;
    this.migrations = options.migrations || OFFLINE_SQLITE_MIGRATIONS;
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      await this.driver.exec('PRAGMA foreign_keys = ON;');
      try {
        await this.driver.exec('PRAGMA journal_mode = WAL;');
      } catch {
        // In-memory SQLite returns 'memory' or rejects WAL on certain virtual filesystems; safe to continue.
      }
      await this.driver.exec('PRAGMA busy_timeout = 5000;');

      await this.driver.inExclusiveTransaction(async (execCtx) => {
        const tx = createSqliteTransactionContext(execCtx);
        const applied = await tx.listAppliedMigrations();
        const appliedByVersion = new Map(applied.map((m) => [m.version, m]));

        const sorted = [...this.migrations].sort((a, b) => a.version - b.version);
        for (const migration of sorted) {
          const existing = appliedByVersion.get(migration.version);
          if (existing) {
            if (existing.checksum !== migration.checksum) {
              throw new Error(
                `OFFLINE_MIGRATION_CHECKSUM_MISMATCH: Migration v${migration.version} (${migration.name}) changed after application`
              );
            }
            continue;
          }

          for (const stmt of migration.statements) {
            await execCtx.exec(stmt);
          }

          await tx.insertMigrationRecord({
            version: migration.version,
            name: migration.name,
            checksum: migration.checksum,
            appliedAt: new Date().toISOString(),
          });
        }

        const targetVersion =
          sorted.length > 0 ? sorted[sorted.length - 1].version : OFFLINE_SCHEMA_VERSION;
        await execCtx.exec(`PRAGMA user_version = ${Math.floor(targetVersion)};`);
      });

      this.initialized = true;
    })();

    try {
      await this.initPromise;
    } finally {
      if (!this.initialized) {
        this.initPromise = null;
      }
    }
  }

  async withTransaction<T>(fn: (tx: OfflineTransactionContext) => Promise<T>): Promise<T> {
    await this.initialize();
    return this.driver.inExclusiveTransaction(async (execCtx) => {
      const tx = createSqliteTransactionContext(execCtx);
      return fn(tx);
    });
  }

  async readOnly<T>(fn: (tx: OfflineTransactionContext) => Promise<T>): Promise<T> {
    await this.initialize();
    const tx = createSqliteTransactionContext(this.driver);
    return fn(tx);
  }

  async close(): Promise<void> {
    await this.driver.close();
    this.initialized = false;
    this.initPromise = null;
  }
}
