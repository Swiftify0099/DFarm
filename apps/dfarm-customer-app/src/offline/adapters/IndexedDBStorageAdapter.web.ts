import { OFFLINE_INDEXEDDB_NAME } from '../security';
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

const STORE_MIGRATIONS = 'schema_migrations';
const STORE_ENTITIES = 'local_entities';
const STORE_OUTBOX = 'outbox_events';
const STORE_SYNC_META = 'sync_metadata';
const STORE_CONFLICTS = 'offline_conflicts';

const ALL_STORES = [
  STORE_MIGRATIONS,
  STORE_ENTITIES,
  STORE_OUTBOX,
  STORE_SYNC_META,
  STORE_CONFLICTS,
] as const;

type StoredEntityRow = LocalEntityRecord & { _pk: string };

function entityPk(
  organizationId: string,
  actorType: string,
  actorId: string,
  entityType: string,
  entityId: string
): string {
  return `${organizationId}\u0000${actorType}\u0000${actorId}\u0000${entityType}\u0000${entityId}`;
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
  });
}

function openIdbDatabase(dbName: string): Promise<IDBDatabase> {
  if (typeof globalThis.indexedDB === 'undefined') {
    return Promise.reject(
      new Error('INDEXEDDB_UNAVAILABLE: globalThis.indexedDB is not available in this environment')
    );
  }
  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(dbName, OFFLINE_SCHEMA_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_MIGRATIONS)) {
        db.createObjectStore(STORE_MIGRATIONS, { keyPath: 'version' });
      }
      if (!db.objectStoreNames.contains(STORE_ENTITIES)) {
        const store = db.createObjectStore(STORE_ENTITIES, { keyPath: '_pk' });
        store.createIndex('by_scope', ['organizationId', 'actorType', 'actorId'], {
          unique: false,
        });
      }
      if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
        const store = db.createObjectStore(STORE_OUTBOX, { keyPath: 'id' });
        store.createIndex('by_org_idem', ['organizationId', 'idempotencyKey'], {
          unique: true,
        });
        store.createIndex(
          'by_scope_status',
          ['organizationId', 'actorType', 'actorId', 'status'],
          { unique: false }
        );
        store.createIndex(
          'by_aggregate_seq',
          ['organizationId', 'actorType', 'actorId', 'aggregateType', 'aggregateId', 'sequenceNumber'],
          { unique: true }
        );
      }
      if (!db.objectStoreNames.contains(STORE_SYNC_META)) {
        const store = db.createObjectStore(STORE_SYNC_META, { keyPath: 'scopeKey' });
        store.createIndex('by_scope', ['organizationId', 'actorType', 'actorId'], {
          unique: false,
        });
      }
      if (!db.objectStoreNames.contains(STORE_CONFLICTS)) {
        const store = db.createObjectStore(STORE_CONFLICTS, { keyPath: 'id' });
        store.createIndex('by_scope', ['organizationId', 'actorType', 'actorId'], {
          unique: false,
        });
        store.createIndex('by_outbox_event', 'outboxEventId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error(`Failed to open IndexedDB ${dbName}`));
  });
}

type QueuedWrite =
  | { store: typeof STORE_MIGRATIONS; op: 'put'; value: SchemaMigrationRecord }
  | { store: typeof STORE_ENTITIES; op: 'put'; value: StoredEntityRow }
  | { store: typeof STORE_ENTITIES; op: 'delete'; key: string }
  | { store: typeof STORE_OUTBOX; op: 'put'; value: OutboxEventRecord }
  | { store: typeof STORE_OUTBOX; op: 'delete'; key: string }
  | { store: typeof STORE_SYNC_META; op: 'put'; value: SyncMetadataRecord }
  | { store: typeof STORE_CONFLICTS; op: 'put'; value: ConflictRecord };

/**
 * Buffered unit-of-work IndexedDB transaction adapter.
 * Ensures read-your-own-writes inside async callbacks while flushing all writes
 * synchronously inside a single atomic `db.transaction(ALL_STORES, 'readwrite')` commit.
 * Completely isolated under `ddfarm_customer_offline_v1` (never touches `dfarm_collection_local_db`).
 */
export class IndexedDBStorageAdapter implements OfflineStorageBackend {
  readonly kind = 'indexeddb' as const;
  readonly storageName: string;
  readonly isEncryptedAtRest = false;

  private db: IDBDatabase | null = null;
  private initPromise: Promise<void> | null = null;
  private txMutex: Promise<void> = Promise.resolve();

  constructor(dbName: string = OFFLINE_INDEXEDDB_NAME) {
    this.storageName = dbName;
  }

  async initialize(): Promise<void> {
    if (this.db) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const db = await openIdbDatabase(this.storageName);
      this.db = db;

      await this.withTransaction(async (tx) => {
        const applied = await tx.listAppliedMigrations();
        if (!applied.some((m) => m.version === OFFLINE_SCHEMA_VERSION)) {
          await tx.insertMigrationRecord({
            version: OFFLINE_SCHEMA_VERSION,
            name: '001_initial_offline_entities_outbox_sync_conflicts_idb',
            checksum: 'ddfarm-offline-idb-v1-001',
            appliedAt: new Date().toISOString(),
          });
        }
      });
    })();

    try {
      await this.initPromise;
    } finally {
      if (!this.db) {
        this.initPromise = null;
      }
    }
  }

  private async readStoreAll<T>(storeName: string): Promise<T[]> {
    if (!this.db) throw new Error('IndexedDB database not open');
    const tx = this.db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    return idbReq<T[]>(store.getAll());
  }

  private buildTxContext(isWrite: boolean, writes: QueuedWrite[]): OfflineTransactionContext {
    // Lazily populated per-transaction overlays so multiple reads/writes inside the same
    // transaction observe uncommitted mutations cleanly and roll back completely if fn throws.
    let entitiesCache: Map<string, StoredEntityRow> | null = null;
    let outboxCache: Map<string, OutboxEventRecord> | null = null;
    let syncMetaCache: Map<string, SyncMetadataRecord> | null = null;
    let conflictsCache: Map<string, ConflictRecord> | null = null;
    let migrationsCache: SchemaMigrationRecord[] | null = null;

    const loadEntities = async (): Promise<Map<string, StoredEntityRow>> => {
      if (!entitiesCache) {
        const all = await this.readStoreAll<StoredEntityRow>(STORE_ENTITIES);
        entitiesCache = new Map(all.map((r) => [r._pk, r]));
      }
      return entitiesCache;
    };

    const loadOutbox = async (): Promise<Map<string, OutboxEventRecord>> => {
      if (!outboxCache) {
        const all = await this.readStoreAll<OutboxEventRecord>(STORE_OUTBOX);
        outboxCache = new Map(all.map((r) => [r.id, r]));
      }
      return outboxCache;
    };

    const loadSyncMeta = async (): Promise<Map<string, SyncMetadataRecord>> => {
      if (!syncMetaCache) {
        const all = await this.readStoreAll<SyncMetadataRecord>(STORE_SYNC_META);
        syncMetaCache = new Map(all.map((r) => [r.scopeKey, r]));
      }
      return syncMetaCache;
    };

    const loadConflicts = async (): Promise<Map<string, ConflictRecord>> => {
      if (!conflictsCache) {
        const all = await this.readStoreAll<ConflictRecord>(STORE_CONFLICTS);
        conflictsCache = new Map(all.map((r) => [r.id, r]));
      }
      return conflictsCache;
    };

    const idbGetMigrations = () =>
      this.readStoreAll<SchemaMigrationRecord>(STORE_MIGRATIONS);

    const assertWritable = () => {
      if (!isWrite) {
        throw new Error('READONLY_TRANSACTION: Write attempted inside readOnly context');
      }
    };

    return {
      async listAppliedMigrations() {
        if (!migrationsCache) {
          migrationsCache = (await idbGetMigrations()).sort((a, b) => a.version - b.version);
        }
        return [...migrationsCache];
      },

      async insertMigrationRecord(record) {
        assertWritable();
        if (!migrationsCache) {
          migrationsCache = await idbGetMigrations();
        }
        migrationsCache.push({ ...record });
        writes.push({ store: STORE_MIGRATIONS, op: 'put', value: { ...record } });
      },

      async getLocalEntity(filter, entityType, entityId) {
        const cache = await loadEntities();
        const pk = entityPk(
          filter.organizationId,
          filter.actorType,
          filter.actorId,
          entityType,
          entityId
        );
        const row = cache.get(pk);
        if (!row) return null;
        const { _pk: _ignored, ...entity } = row;
        return { ...entity };
      },

      async listLocalEntities(filter, entityType) {
        const cache = await loadEntities();
        const list: LocalEntityRecord[] = [];
        for (const row of cache.values()) {
          if (
            row.organizationId === filter.organizationId &&
            row.actorType === filter.actorType &&
            row.actorId === filter.actorId &&
            !row.isDeleted &&
            (!entityType || row.entityType === entityType)
          ) {
            const { _pk: _ignored, ...entity } = row;
            list.push({ ...entity });
          }
        }
        return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      },

      async upsertLocalEntity(record) {
        assertWritable();
        const cache = await loadEntities();
        const pk = entityPk(
          record.organizationId,
          record.actorType,
          record.actorId,
          record.entityType,
          record.entityId
        );
        const stored: StoredEntityRow = { ...record, _pk: pk };
        cache.set(pk, stored);
        writes.push({ store: STORE_ENTITIES, op: 'put', value: stored });
      },

      async deleteLocalEntity(filter, entityType, entityId) {
        assertWritable();
        const cache = await loadEntities();
        const pk = entityPk(
          filter.organizationId,
          filter.actorType,
          filter.actorId,
          entityType,
          entityId
        );
        if (!cache.has(pk)) return false;
        cache.delete(pk);
        writes.push({ store: STORE_ENTITIES, op: 'delete', key: pk });
        return true;
      },

      async getOutboxEventById(id) {
        const cache = await loadOutbox();
        const row = cache.get(id);
        return row ? { ...row } : null;
      },

      async getOutboxEventByIdempotencyKey(organizationId, idempotencyKey) {
        const cache = await loadOutbox();
        for (const row of cache.values()) {
          if (
            row.organizationId === organizationId &&
            row.idempotencyKey === idempotencyKey
          ) {
            return { ...row };
          }
        }
        return null;
      },

      async getMaxAggregateSequence(filter, aggregateType, aggregateId) {
        const cache = await loadOutbox();
        let maxSeq = 0;
        for (const row of cache.values()) {
          if (
            row.organizationId === filter.organizationId &&
            row.actorType === filter.actorType &&
            row.actorId === filter.actorId &&
            row.aggregateType === aggregateType &&
            row.aggregateId === aggregateId &&
            row.sequenceNumber > maxSeq
          ) {
            maxSeq = row.sequenceNumber;
          }
        }
        return maxSeq;
      },

      async insertOutboxEvent(record) {
        assertWritable();
        const cache = await loadOutbox();
        if (cache.has(record.id)) {
          throw new Error(`UNIQUE_CONSTRAINT_FAILED: Duplicate outbox event id ${record.id}`);
        }
        for (const existing of cache.values()) {
          if (
            existing.organizationId === record.organizationId &&
            existing.idempotencyKey === record.idempotencyKey
          ) {
            throw new Error(
              `UNIQUE_CONSTRAINT_FAILED: Duplicate idempotency_key ${record.idempotencyKey}`
            );
          }
          if (
            existing.organizationId === record.organizationId &&
            existing.actorType === record.actorType &&
            existing.actorId === record.actorId &&
            existing.aggregateType === record.aggregateType &&
            existing.aggregateId === record.aggregateId &&
            existing.sequenceNumber === record.sequenceNumber
          ) {
            throw new Error(
              `UNIQUE_CONSTRAINT_FAILED: Duplicate sequence_number ${record.sequenceNumber}`
            );
          }
        }
        const clone = { ...record };
        cache.set(clone.id, clone);
        writes.push({ store: STORE_OUTBOX, op: 'put', value: clone });
      },

      async updateOutboxEvent(record) {
        assertWritable();
        const cache = await loadOutbox();
        if (!cache.has(record.id)) {
          return;
        }
        const clone = { ...record };
        cache.set(clone.id, clone);
        writes.push({ store: STORE_OUTBOX, op: 'put', value: clone });
      },

      async listOutboxEvents(filter: OutboxQueryFilter) {
        const cache = await loadOutbox();
        const allowedStatuses =
          filter.statuses && filter.statuses.length > 0 ? new Set(filter.statuses) : null;
        const rows = Array.from(cache.values())
          .filter((row) => {
            if (
              row.organizationId !== filter.organizationId ||
              row.actorType !== filter.actorType ||
              row.actorId !== filter.actorId
            ) {
              return false;
            }
            if (allowedStatuses && !allowedStatuses.has(row.status)) {
              return false;
            }
            if (filter.nowIso && row.nextRetryAt && row.nextRetryAt > filter.nowIso) {
              return false;
            }
            return true;
          })
          .sort((a, b) => {
            const cmp = a.createdAt.localeCompare(b.createdAt);
            return cmp !== 0 ? cmp : a.sequenceNumber - b.sequenceNumber;
          })
          .map((r) => ({ ...r }));
        return typeof filter.limit === 'number' && filter.limit > 0
          ? rows.slice(0, Math.floor(filter.limit))
          : rows;
      },

      async listAllOutboxEventsForOrg(organizationId) {
        const cache = await loadOutbox();
        return Array.from(cache.values())
          .filter((r) => r.organizationId === organizationId)
          .sort((a, b) => {
            const cmp = a.createdAt.localeCompare(b.createdAt);
            return cmp !== 0 ? cmp : a.sequenceNumber - b.sequenceNumber;
          })
          .map((r) => ({ ...r }));
      },

      async deletePurgedSyncedEvents(organizationId, beforeIso) {
        assertWritable();
        const cache = await loadOutbox();
        let removed = 0;
        for (const row of cache.values()) {
          if (
            row.organizationId === organizationId &&
            row.status === 'SYNCED' &&
            row.retentionUntil &&
            row.retentionUntil <= beforeIso
          ) {
            cache.delete(row.id);
            writes.push({ store: STORE_OUTBOX, op: 'delete', key: row.id });
            removed += 1;
          }
        }
        return removed;
      },

      async getSyncMetadata(scopeKey) {
        const cache = await loadSyncMeta();
        const row = cache.get(scopeKey);
        return row ? { ...row } : null;
      },

      async listSyncMetadata(filter) {
        const cache = await loadSyncMeta();
        return Array.from(cache.values())
          .filter(
            (r) =>
              r.organizationId === filter.organizationId &&
              r.actorType === filter.actorType &&
              r.actorId === filter.actorId
          )
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map((r) => ({ ...r }));
      },

      async upsertSyncMetadata(record) {
        assertWritable();
        const cache = await loadSyncMeta();
        const clone = { ...record };
        cache.set(clone.scopeKey, clone);
        writes.push({ store: STORE_SYNC_META, op: 'put', value: clone });
      },

      async getConflictById(id) {
        const cache = await loadConflicts();
        const row = cache.get(id);
        return row ? { ...row } : null;
      },

      async listConflicts(filter, resolutionStates?: ConflictResolutionState[]) {
        const cache = await loadConflicts();
        const allowed =
          resolutionStates && resolutionStates.length > 0
            ? new Set(resolutionStates)
            : null;
        return Array.from(cache.values())
          .filter(
            (r) =>
              r.organizationId === filter.organizationId &&
              r.actorType === filter.actorType &&
              r.actorId === filter.actorId &&
              (!allowed || allowed.has(r.resolutionState))
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((r) => ({ ...r }));
      },

      async upsertConflict(record) {
        assertWritable();
        const outbox = await loadOutbox();
        if (!outbox.has(record.outboxEventId)) {
          throw new Error(
            `FOREIGN_KEY_CONSTRAINT_FAILED: outbox_event_id ${record.outboxEventId} does not exist`
          );
        }
        const cache = await loadConflicts();
        const clone = { ...record };
        cache.set(clone.id, clone);
        writes.push({ store: STORE_CONFLICTS, op: 'put', value: clone });
      },

      async getOutboxCounts(filter) {
        const outbox = await loadOutbox();
        const conflicts = await loadConflicts();
        const summary: OutboxCountsSummary = {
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
          if (r.status === 'PENDING') summary.pending += 1;
          else if (r.status === 'SYNCING') summary.syncing += 1;
          else if (r.status === 'SYNCED') summary.synced += 1;
          else if (r.status === 'CONFLICT') summary.conflict += 1;
          else if (r.status === 'REJECTED_AUTH') summary.rejectedAuth += 1;
          else if (r.status === 'REJECTED_VALIDATION') summary.rejectedValidation += 1;
          else if (r.status === 'QUARANTINED') summary.quarantined += 1;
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
            summary.openConflicts += 1;
          }
        }
        return summary;
      },
    };
  }

  private flushWritesAtomically(writes: QueuedWrite[]): Promise<void> {
    if (writes.length === 0) return Promise.resolve();
    if (!this.db) {
      return Promise.reject(new Error('IndexedDB database is closed'));
    }
    const db = this.db;
    return new Promise((resolve, reject) => {
      const idbTx = db.transaction([...ALL_STORES], 'readwrite');
      idbTx.oncomplete = () => resolve();
      idbTx.onerror = () =>
        reject(idbTx.error || new Error('IndexedDB transaction aborted on error'));
      idbTx.onabort = () =>
        reject(idbTx.error || new Error('IndexedDB transaction aborted'));

      for (const write of writes) {
        const store = idbTx.objectStore(write.store);
        if (write.op === 'put') {
          store.put(write.value);
        } else {
          store.delete(write.key);
        }
      }
    });
  }

  async withTransaction<T>(fn: (tx: OfflineTransactionContext) => Promise<T>): Promise<T> {
    await this.initialize();
    const runTask = async (): Promise<T> => {
      const writes: QueuedWrite[] = [];
      const ctx = this.buildTxContext(true, writes);
      const result = await fn(ctx);
      await this.flushWritesAtomically(writes);
      return result;
    };

    const next = this.txMutex.then(runTask, runTask);
    this.txMutex = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async readOnly<T>(fn: (tx: OfflineTransactionContext) => Promise<T>): Promise<T> {
    await this.initialize();
    return fn(this.buildTxContext(false, []));
  }

  async close(): Promise<void> {
    await this.txMutex;
    if (this.db) {
      this.db.close();
      this.db = null;
      this.initPromise = null;
    }
  }
}
