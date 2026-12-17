import { OFFLINE_SCHEMA_VERSION } from '../schema';
import type {
  ConflictRecord,
  ConflictResolutionState,
  LocalEntityRecord,
  OfflineStorageBackend,
  OfflineTransactionContext,
  OutboxCountsSummary,
  OutboxEventRecord,
  OutboxQueryFilter,
  SchemaMigrationRecord,
  ScopedQueryFilter,
  SyncMetadataRecord,
} from '../types';

type EntityMap = Map<string, LocalEntityRecord>;
type OutboxMap = Map<string, OutboxEventRecord>;
type SyncMetaMap = Map<string, SyncMetadataRecord>;
type ConflictMap = Map<string, ConflictRecord>;

function entityKey(
  organizationId: string,
  actorType: string,
  actorId: string,
  entityType: string,
  entityId: string
): string {
  return `${organizationId}\u0000${actorType}\u0000${actorId}\u0000${entityType}\u0000${entityId}`;
}

function cloneMap<V>(src: Map<string, V>): Map<string, V> {
  const out = new Map<string, V>();
  for (const [k, v] of src.entries()) {
    out.set(k, { ...v });
  }
  return out;
}

/**
 * Transactional in-memory fallback adapter used ONLY in SSR / headless React UI render tests
 * when neither React Native SQLite nor browser IndexedDB is attached.
 */
export class InMemoryStorageAdapter implements OfflineStorageBackend {
  readonly kind = 'indexeddb' as const;
  readonly storageName: string;
  readonly isEncryptedAtRest = false;
  readonly encryptionAlgorithm = null;
  readonly encryptionVersion = 0;
  readonly keyManagementProvider = 'none';
  readonly lastEncryptionVerificationAt = null;
  readonly isPayloadEncrypted = false;
  readonly isHardwareBackedEncryption = false;
  readonly activeKeyVersion = null;
  readonly strictNonSensitiveAllowlistEnforced = true;

  private migrations: SchemaMigrationRecord[] = [];
  private entities: EntityMap = new Map();
  private outbox: OutboxMap = new Map();
  private syncMeta: SyncMetaMap = new Map();
  private conflicts: ConflictMap = new Map();
  private mutex: Promise<void> = Promise.resolve();

  constructor(storageName = 'ddfarm_customer_offline_memory_fallback') {
    this.storageName = storageName;
  }

  async initialize(): Promise<void> {
    if (this.migrations.length === 0) {
      this.migrations.push({
        version: OFFLINE_SCHEMA_VERSION,
        name: '001_initial_offline_entities_outbox_sync_conflicts_mem',
        checksum: 'ddfarm-offline-mem-v1-001',
        appliedAt: new Date().toISOString(),
      });
    }
  }

  private buildContext(
    migrations: SchemaMigrationRecord[],
    entities: EntityMap,
    outbox: OutboxMap,
    syncMeta: SyncMetaMap,
    conflicts: ConflictMap,
    isWrite: boolean
  ): OfflineTransactionContext {
    const assertWritable = () => {
      if (!isWrite) {
        throw new Error('READONLY_TRANSACTION: Write attempted in readOnly context');
      }
    };

    return {
      async listAppliedMigrations() {
        return migrations.map((m) => ({ ...m }));
      },
      async insertMigrationRecord(rec) {
        assertWritable();
        migrations.push({ ...rec });
      },
      async getLocalEntity(filter, entityType, entityId) {
        const key = entityKey(
          filter.organizationId,
          filter.actorType,
          filter.actorId,
          entityType,
          entityId
        );
        const found = entities.get(key);
        return found ? { ...found } : null;
      },
      async listLocalEntities(filter, entityType) {
        const items: LocalEntityRecord[] = [];
        for (const r of entities.values()) {
          if (
            r.organizationId === filter.organizationId &&
            r.actorType === filter.actorType &&
            r.actorId === filter.actorId &&
            !r.isDeleted &&
            (!entityType || r.entityType === entityType)
          ) {
            items.push({ ...r });
          }
        }
        return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      },
      async upsertLocalEntity(record) {
        assertWritable();
        entities.set(
          entityKey(
            record.organizationId,
            record.actorType,
            record.actorId,
            record.entityType,
            record.entityId
          ),
          { ...record }
        );
      },
      async deleteLocalEntity(filter, entityType, entityId) {
        assertWritable();
        return entities.delete(
          entityKey(
            filter.organizationId,
            filter.actorType,
            filter.actorId,
            entityType,
            entityId
          )
        );
      },
      async getOutboxEventById(id) {
        const found = outbox.get(id);
        return found ? { ...found } : null;
      },
      async getOutboxEventByIdempotencyKey(organizationId, idempotencyKey) {
        for (const r of outbox.values()) {
          if (r.organizationId === organizationId && r.idempotencyKey === idempotencyKey) {
            return { ...r };
          }
        }
        return null;
      },
      async getMaxAggregateSequence(filter, aggregateType, aggregateId) {
        let maxSeq = 0;
        for (const r of outbox.values()) {
          if (
            r.organizationId === filter.organizationId &&
            r.actorType === filter.actorType &&
            r.actorId === filter.actorId &&
            r.aggregateType === aggregateType &&
            r.aggregateId === aggregateId &&
            r.sequenceNumber > maxSeq
          ) {
            maxSeq = r.sequenceNumber;
          }
        }
        return maxSeq;
      },
      async insertOutboxEvent(record) {
        assertWritable();
        if (outbox.has(record.id)) {
          throw new Error(`UNIQUE_CONSTRAINT_FAILED: Duplicate event id ${record.id}`);
        }
        for (const ex of outbox.values()) {
          if (
            ex.organizationId === record.organizationId &&
            ex.idempotencyKey === record.idempotencyKey
          ) {
            throw new Error(
              `UNIQUE_CONSTRAINT_FAILED: Duplicate idempotencyKey ${record.idempotencyKey}`
            );
          }
        }
        outbox.set(record.id, { ...record });
      },
      async updateOutboxEvent(record) {
        assertWritable();
        if (outbox.has(record.id)) {
          outbox.set(record.id, { ...record });
        }
      },
      async listOutboxEvents(filter: OutboxQueryFilter) {
        const allowed =
          filter.statuses && filter.statuses.length > 0 ? new Set(filter.statuses) : null;
        const rows = Array.from(outbox.values())
          .filter(
            (r) =>
              r.organizationId === filter.organizationId &&
              r.actorType === filter.actorType &&
              r.actorId === filter.actorId &&
              (!allowed || allowed.has(r.status)) &&
              (!filter.nowIso || !r.nextRetryAt || r.nextRetryAt <= filter.nowIso)
          )
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.sequenceNumber - b.sequenceNumber)
          .map((r) => ({ ...r }));
        return typeof filter.limit === 'number' && filter.limit > 0
          ? rows.slice(0, Math.floor(filter.limit))
          : rows;
      },
      async listAllOutboxEventsForOrg(organizationId) {
        return Array.from(outbox.values())
          .filter((r) => r.organizationId === organizationId)
          .map((r) => ({ ...r }));
      },
      async deletePurgedSyncedEvents(organizationId, beforeIso) {
        assertWritable();
        let count = 0;
        for (const r of outbox.values()) {
          if (
            r.organizationId === organizationId &&
            r.status === 'SYNCED' &&
            r.retentionUntil &&
            r.retentionUntil <= beforeIso
          ) {
            outbox.delete(r.id);
            count += 1;
          }
        }
        return count;
      },
      async getSyncMetadata(scopeKey) {
        const found = syncMeta.get(scopeKey);
        return found ? { ...found } : null;
      },
      async listSyncMetadata(filter) {
        return Array.from(syncMeta.values())
          .filter(
            (r) =>
              r.organizationId === filter.organizationId &&
              r.actorType === filter.actorType &&
              r.actorId === filter.actorId
          )
          .map((r) => ({ ...r }));
      },
      async upsertSyncMetadata(record) {
        assertWritable();
        syncMeta.set(record.scopeKey, { ...record });
      },
      async getConflictById(id) {
        const found = conflicts.get(id);
        return found ? { ...found } : null;
      },
      async listConflicts(filter, resolutionStates?: ConflictResolutionState[]) {
        const allowed =
          resolutionStates && resolutionStates.length > 0
            ? new Set(resolutionStates)
            : null;
        return Array.from(conflicts.values())
          .filter(
            (r) =>
              r.organizationId === filter.organizationId &&
              r.actorType === filter.actorType &&
              r.actorId === filter.actorId &&
              (!allowed || allowed.has(r.resolutionState))
          )
          .map((r) => ({ ...r }));
      },
      async upsertConflict(record) {
        assertWritable();
        if (!outbox.has(record.outboxEventId)) {
          throw new Error('FOREIGN_KEY_CONSTRAINT_FAILED: missing outbox_event_id');
        }
        conflicts.set(record.id, { ...record });
      },
      async getOutboxCounts(filter: ScopedQueryFilter): Promise<OutboxCountsSummary> {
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
        for (const r of outbox.values()) {
          if (
            r.organizationId !== filter.organizationId ||
            r.actorType !== filter.actorType ||
            r.actorId !== filter.actorId
          ) {
            continue;
          }
          if (r.status === 'PENDING') counts.pending += 1;
          else if (r.status === 'SYNCING') counts.syncing += 1;
          else if (r.status === 'SYNCED') counts.synced += 1;
          else if (r.status === 'CONFLICT') counts.conflict += 1;
          else if (r.status === 'REJECTED_AUTH') counts.rejectedAuth += 1;
          else if (r.status === 'REJECTED_VALIDATION') counts.rejectedValidation += 1;
          else if (r.status === 'QUARANTINED') counts.quarantined += 1;
        }
        for (const c of conflicts.values()) {
          if (
            c.organizationId === filter.organizationId &&
            c.actorType === filter.actorType &&
            c.actorId === filter.actorId &&
            (c.resolutionState === 'OPEN' ||
              c.resolutionState === 'REQUIRES_REVIEW' ||
              c.resolutionState === 'KEEP_LOCAL_RETRY')
          ) {
            counts.openConflicts += 1;
          }
        }
        return counts;
      },
    };
  }

  async withTransaction<T>(fn: (tx: OfflineTransactionContext) => Promise<T>): Promise<T> {
    await this.initialize();
    const run = async (): Promise<T> => {
      const m = this.migrations.map((x) => ({ ...x }));
      const e = cloneMap(this.entities);
      const o = cloneMap(this.outbox);
      const s = cloneMap(this.syncMeta);
      const c = cloneMap(this.conflicts);
      const res = await fn(this.buildContext(m, e, o, s, c, true));
      this.migrations = m;
      this.entities = e;
      this.outbox = o;
      this.syncMeta = s;
      this.conflicts = c;
      return res;
    };
    const next = this.mutex.then(run, run);
    this.mutex = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async readOnly<T>(fn: (tx: OfflineTransactionContext) => Promise<T>): Promise<T> {
    await this.initialize();
    return fn(
      this.buildContext(
        this.migrations,
        this.entities,
        this.outbox,
        this.syncMeta,
        this.conflicts,
        false
      )
    );
  }

  async close(): Promise<void> {
    await this.mutex;
  }
}
