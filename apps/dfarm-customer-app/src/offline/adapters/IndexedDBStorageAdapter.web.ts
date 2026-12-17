import { OFFLINE_SCHEMA_VERSION, OFFLINE_SQLITE_MIGRATIONS } from '../schema';
import { LEGACY_COLLECTION_PWA_DB_NAME, OFFLINE_INDEXEDDB_NAME } from '../security';
import {
  isWebEncryptedEnvelope,
  WebCryptoAesGcmManager,
  type WebCryptoKeyStoreBackend,
  type WebEncryptedEnvelope,
  type WebKeyStoreEntry,
} from '../webCryptoManager';
import type {
  AtRestEncryptionStatus,
  ConflictRecord,
  ConflictResolutionState,
  LocalEntityRecord,
  OfflineStorageBackend,
  OfflineTransactionContext,
  OutboxCountsSummary,
  OutboxEventRecord,
  OutboxQueryFilter,
  SchemaMigrationRecord,
  SyncMetadataRecord,
} from '../types';

const INDEXEDDB_STORAGE_VERSION = 2;
const STORE_MIGRATIONS = 'schema_migrations';
const STORE_ENTITIES = 'local_entities';
const STORE_OUTBOX = 'outbox_events';
const STORE_SYNC_META = 'sync_metadata';
const STORE_CONFLICTS = 'offline_conflicts';
const STORE_CRYPTO_KEYS = 'crypto_keys';

type StoreName =
  | typeof STORE_MIGRATIONS
  | typeof STORE_ENTITIES
  | typeof STORE_OUTBOX
  | typeof STORE_SYNC_META
  | typeof STORE_CONFLICTS
  | typeof STORE_CRYPTO_KEYS;

interface StoredEntityRowEncrypted {
  _pk: string;
  entityType: string;
  entityId: string;
  organizationId: string;
  dairyId: string | null;
  centerId: string | null;
  actorType: 'CUSTOMER' | 'STAFF';
  actorId: string;
  deviceId: string;
  localVersion: number;
  serverVersion: number | null;
  syncStatus: LocalEntityRecord['syncStatus'];
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
  lastSyncedAt: string | null;
  dataJson?: string;
  encryptedPayload?: WebEncryptedEnvelope;
}

interface StoredOutboxRowEncrypted {
  id: string;
  idempotencyKey: string;
  aggregateType: string;
  aggregateId: string;
  sequenceNumber: number;
  operationType: OutboxEventRecord['operationType'];
  expectedServerVersion: number | null;
  actorType: 'CUSTOMER' | 'STAFF';
  actorId: string;
  organizationId: string;
  dairyId: string | null;
  centerId: string | null;
  deviceId: string;
  status: OutboxEventRecord['status'];
  attemptCount: number;
  createdAt: string;
  lastAttemptAt: string | null;
  nextRetryAt: string | null;
  lastErrorCode: string | null;
  lastErrorCategory: OutboxEventRecord['lastErrorCategory'];
  serverRecordId: string | null;
  serverVersion: number | null;
  acknowledgedAt: string | null;
  retentionUntil: string | null;
  updatedAt: string;
  payloadJson?: string;
  conflictJson?: string | null;
  lastErrorMessage?: string | null;
  encryptedPayload?: WebEncryptedEnvelope;
}

interface StoredConflictRowEncrypted {
  id: string;
  outboxEventId: string;
  entityType: string;
  entityId: string;
  organizationId: string;
  dairyId: string | null;
  centerId: string | null;
  actorType: 'CUSTOMER' | 'STAFF';
  actorId: string;
  deviceId: string;
  conflictType: ConflictRecord['conflictType'];
  resolutionState: ConflictRecord['resolutionState'];
  isSensitiveBusinessRecord: boolean;
  localVersion: number;
  serverVersion: number | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  localSnapshotJson?: string;
  serverSnapshotJson?: string | null;
  detailsJson?: string | null;
  encryptedPayload?: WebEncryptedEnvelope;
}

type StoredEntityInMemory = LocalEntityRecord & { _pk: string };

function entityPk(
  organizationId: string,
  actorType: string,
  actorId: string,
  entityType: string,
  entityId: string
): string {
  return `${organizationId}\u0000${actorType}\u0000${actorId}\u0000${entityType}\u0000${entityId}`;
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
  });
}

function transactionToPromise(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

function assertNotLegacyCollectionPwaDb(dbName: string): void {
  if (dbName === LEGACY_COLLECTION_PWA_DB_NAME) {
    throw new Error(
      `SECURITY_LEGACY_PWA_DB_ISOLATION: Expo offline engine is forbidden from opening Collection PWA database "${LEGACY_COLLECTION_PWA_DB_NAME}"`
    );
  }
}

function openIdbDatabase(dbName: string): Promise<IDBDatabase> {
  assertNotLegacyCollectionPwaDb(dbName);
  const idbFactory = globalThis.indexedDB;
  if (!idbFactory) {
    return Promise.reject(
      new Error('INDEXEDDB_UNAVAILABLE: Browser IndexedDB API is not available in this runtime')
    );
  }

  return new Promise((resolve, reject) => {
    const req = idbFactory.open(dbName, INDEXEDDB_STORAGE_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_MIGRATIONS)) {
        db.createObjectStore(STORE_MIGRATIONS, { keyPath: 'version' });
      }
      if (!db.objectStoreNames.contains(STORE_ENTITIES)) {
        const entityStore = db.createObjectStore(STORE_ENTITIES, { keyPath: '_pk' });
        entityStore.createIndex('scope_type', [
          'organizationId',
          'actorType',
          'actorId',
          'entityType',
        ]);
      }
      if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
        const outboxStore = db.createObjectStore(STORE_OUTBOX, { keyPath: 'id' });
        outboxStore.createIndex(
          'org_idempotency',
          ['organizationId', 'idempotencyKey'],
          { unique: true }
        );
        outboxStore.createIndex('scope_status', [
          'organizationId',
          'actorType',
          'actorId',
          'status',
        ]);
      }
      if (!db.objectStoreNames.contains(STORE_SYNC_META)) {
        db.createObjectStore(STORE_SYNC_META, { keyPath: 'scopeKey' });
      }
      if (!db.objectStoreNames.contains(STORE_CONFLICTS)) {
        const conflictStore = db.createObjectStore(STORE_CONFLICTS, { keyPath: 'id' });
        conflictStore.createIndex('scope_state', [
          'organizationId',
          'actorType',
          'actorId',
          'resolutionState',
        ]);
      }
      if (!db.objectStoreNames.contains(STORE_CRYPTO_KEYS)) {
        db.createObjectStore(STORE_CRYPTO_KEYS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed opening IndexedDB offline storage'));
  });
}

type PendingWrite =
  | { store: StoreName; op: 'put'; value: unknown }
  | { store: StoreName; op: 'delete'; key: IDBValidKey };

/**
 * Isolated browser IndexedDB adapter (`ddfarm_customer_offline_v1`) with
 * WebCrypto AES-256-GCM payload encryption, unique 96-bit CSPRNG IVs, and AAD context binding.
 *
 * Security disclosure: `isEncryptedAtRest` stays `false` on Web because a non-extractable
 * `CryptoKey` in IndexedDB does not defeat same-origin JavaScript / XSS threats or provide
 * hardware-backed Android Keystore isolation. All Phase 6 sensitive entities remain disabled on Web.
 */
export class IndexedDBStorageAdapter implements OfflineStorageBackend {
  readonly kind = 'indexeddb' as const;
  readonly storageName: string;
  readonly isEncryptedAtRest = false;
  readonly strictNonSensitiveAllowlistEnforced = true;

  private dbPromise: Promise<IDBDatabase> | null = null;
  private dbInstance: IDBDatabase | null = null;
  private cryptoManager: WebCryptoAesGcmManager | null = null;
  private payloadEncrypted = false;
  private encryptionAlg: string | null = null;
  private encryptionVer = 0;
  private keyProvider = 'webcrypto-uninitialized';
  private verifiedAt: string | null = null;
  private activeKeyVer: number | null = null;
  private initPromise: Promise<void> | null = null;
  private txMutex: Promise<void> = Promise.resolve();
  private rotationInProgress = false;

  constructor(storageName: string = OFFLINE_INDEXEDDB_NAME) {
    assertNotLegacyCollectionPwaDb(storageName);
    this.storageName = storageName;
  }

  get encryptionAlgorithm(): string | null {
    return this.encryptionAlg;
  }

  get encryptionVersion(): number {
    return this.encryptionVer;
  }

  get keyManagementProvider(): string {
    return this.keyProvider;
  }

  get lastEncryptionVerificationAt(): string | null {
    return this.verifiedAt;
  }

  get isPayloadEncrypted(): boolean {
    return this.payloadEncrypted;
  }

  get isHardwareBackedEncryption(): boolean {
    return false;
  }

  get activeKeyVersion(): number | null {
    return this.activeKeyVer;
  }

  getEncryptionStatus(): AtRestEncryptionStatus {
    return {
      isEncryptedAtRest: false,
      encryptionAlgorithm: this.encryptionAlg,
      encryptionVersion: this.encryptionVer,
      keyManagementProvider: this.keyProvider,
      lastEncryptionVerificationAt: this.verifiedAt,
      isPayloadEncrypted: this.payloadEncrypted,
      isHardwareBackedEncryption: false,
      activeKeyVersion: this.activeKeyVer,
      sqlcipherVersion: null,
      strictNonSensitiveAllowlistEnforced: true,
    };
  }

  private async getDb(): Promise<IDBDatabase> {
    if (this.dbInstance) return this.dbInstance;
    if (!this.dbPromise) {
      this.dbPromise = openIdbDatabase(this.storageName).then((db) => {
        this.dbInstance = db;
        return db;
      });
    }
    return this.dbPromise;
  }

  private createKeyStoreBackend(): WebCryptoKeyStoreBackend {
    return {
      getEntry: async (id: string): Promise<WebKeyStoreEntry | null> => {
        const db = await this.getDb();
        const tx = db.transaction([STORE_CRYPTO_KEYS], 'readonly');
        const store = tx.objectStore(STORE_CRYPTO_KEYS);
        const res = await requestToPromise(store.get(id));
        await transactionToPromise(tx);
        return (res as WebKeyStoreEntry | undefined) ?? null;
      },
      putEntry: async (entry: WebKeyStoreEntry): Promise<void> => {
        const db = await this.getDb();
        const tx = db.transaction([STORE_CRYPTO_KEYS], 'readwrite');
        tx.objectStore(STORE_CRYPTO_KEYS).put(entry);
        await transactionToPromise(tx);
      },
      putEntriesAndDeleteOldKeys: async (
        puts: WebKeyStoreEntry[],
        deleteIds: string[]
      ): Promise<void> => {
        const db = await this.getDb();
        const tx = db.transaction([STORE_CRYPTO_KEYS], 'readwrite');
        const store = tx.objectStore(STORE_CRYPTO_KEYS);
        for (const p of puts) {
          store.put(p);
        }
        for (const id of deleteIds) {
          store.delete(id);
        }
        await transactionToPromise(tx);
      },
    };
  }

  private async readStoreAll<T>(storeName: StoreName): Promise<T[]> {
    const db = await this.getDb();
    const tx = db.transaction([storeName], 'readonly');
    const req = tx.objectStore(storeName).getAll();
    const rows = await requestToPromise(req);
    await transactionToPromise(tx);
    return (rows || []) as T[];
  }

  private getRequiredCrypto(): WebCryptoAesGcmManager {
    if (!this.cryptoManager) {
      throw new Error('WEB_CRYPTO_NOT_INITIALIZED: IndexedDB crypto manager not initialized');
    }
    return this.cryptoManager;
  }

  private async serializeEntityRow(
    record: StoredEntityInMemory,
    overrideKey?: { version: number; key: CryptoKey }
  ): Promise<StoredEntityRowEncrypted> {
    const crypto = this.getRequiredCrypto();
    const envelope = await crypto.encryptJsonWithKey(
      { dataJson: record.dataJson },
      {
        organizationId: record.organizationId,
        actorType: record.actorType,
        actorId: record.actorId,
        storeName: STORE_ENTITIES,
        recordId: record._pk,
      },
      overrideKey
    );
    const { dataJson: _omitPlaintext, ...metadata } = record;
    return {
      ...metadata,
      encryptedPayload: envelope,
    };
  }

  private async deserializeEntityRow(row: StoredEntityRowEncrypted): Promise<StoredEntityInMemory> {
    if (row.encryptedPayload && isWebEncryptedEnvelope(row.encryptedPayload)) {
      const crypto = this.getRequiredCrypto();
      const dec = await crypto.decryptJson<{ dataJson: string }>(row.encryptedPayload, {
        organizationId: row.organizationId,
        actorType: row.actorType,
        actorId: row.actorId,
        storeName: STORE_ENTITIES,
        recordId: row._pk,
      });
      const { encryptedPayload: _omitEnv, ...metadata } = row;
      return {
        ...metadata,
        dataJson: dec.dataJson,
      };
    }
    if (typeof row.dataJson === 'string') {
      throw new Error(
        'WEB_CRYPTO_UNENCRYPTED_ROW_REJECTED: Unmigrated plaintext entity row detected'
      );
    }
    throw new Error('WEB_CRYPTO_MALFORMED_ROW: Missing encryptedPayload in entity store');
  }

  private async serializeOutboxRow(
    record: OutboxEventRecord,
    overrideKey?: { version: number; key: CryptoKey }
  ): Promise<StoredOutboxRowEncrypted> {
    const crypto = this.getRequiredCrypto();
    const envelope = await crypto.encryptJsonWithKey(
      {
        payloadJson: record.payloadJson,
        conflictJson: record.conflictJson,
        lastErrorMessage: record.lastErrorMessage,
      },
      {
        organizationId: record.organizationId,
        actorType: record.actorType,
        actorId: record.actorId,
        storeName: STORE_OUTBOX,
        recordId: record.id,
      },
      overrideKey
    );
    const {
      payloadJson: _omitPayload,
      conflictJson: _omitConflict,
      lastErrorMessage: _omitErr,
      ...metadata
    } = record;
    return {
      ...metadata,
      encryptedPayload: envelope,
    };
  }

  private async deserializeOutboxRow(row: StoredOutboxRowEncrypted): Promise<OutboxEventRecord> {
    if (row.encryptedPayload && isWebEncryptedEnvelope(row.encryptedPayload)) {
      const crypto = this.getRequiredCrypto();
      const dec = await crypto.decryptJson<{
        payloadJson: string;
        conflictJson: string | null;
        lastErrorMessage: string | null;
      }>(row.encryptedPayload, {
        organizationId: row.organizationId,
        actorType: row.actorType,
        actorId: row.actorId,
        storeName: STORE_OUTBOX,
        recordId: row.id,
      });
      const { encryptedPayload: _omitEnv, ...metadata } = row;
      return {
        ...metadata,
        payloadJson: dec.payloadJson,
        conflictJson: dec.conflictJson ?? null,
        lastErrorMessage: dec.lastErrorMessage ?? null,
      };
    }
    if (typeof row.payloadJson === 'string') {
      throw new Error(
        'WEB_CRYPTO_UNENCRYPTED_ROW_REJECTED: Unmigrated plaintext outbox row detected'
      );
    }
    throw new Error('WEB_CRYPTO_MALFORMED_ROW: Missing encryptedPayload in outbox store');
  }

  private async serializeConflictRow(
    record: ConflictRecord,
    overrideKey?: { version: number; key: CryptoKey }
  ): Promise<StoredConflictRowEncrypted> {
    const crypto = this.getRequiredCrypto();
    const envelope = await crypto.encryptJsonWithKey(
      {
        localSnapshotJson: record.localSnapshotJson,
        serverSnapshotJson: record.serverSnapshotJson,
        detailsJson: record.detailsJson,
      },
      {
        organizationId: record.organizationId,
        actorType: record.actorType,
        actorId: record.actorId,
        storeName: STORE_CONFLICTS,
        recordId: record.id,
      },
      overrideKey
    );
    const {
      localSnapshotJson: _omitLocal,
      serverSnapshotJson: _omitServer,
      detailsJson: _omitDetails,
      ...metadata
    } = record;
    return {
      ...metadata,
      encryptedPayload: envelope,
    };
  }

  private async deserializeConflictRow(row: StoredConflictRowEncrypted): Promise<ConflictRecord> {
    if (row.encryptedPayload && isWebEncryptedEnvelope(row.encryptedPayload)) {
      const crypto = this.getRequiredCrypto();
      const dec = await crypto.decryptJson<{
        localSnapshotJson: string;
        serverSnapshotJson: string | null;
        detailsJson: string | null;
      }>(row.encryptedPayload, {
        organizationId: row.organizationId,
        actorType: row.actorType,
        actorId: row.actorId,
        storeName: STORE_CONFLICTS,
        recordId: row.id,
      });
      const { encryptedPayload: _omitEnv, ...metadata } = row;
      return {
        ...metadata,
        localSnapshotJson: dec.localSnapshotJson,
        serverSnapshotJson: dec.serverSnapshotJson ?? null,
        detailsJson: dec.detailsJson ?? null,
      };
    }
    if (typeof row.localSnapshotJson === 'string') {
      throw new Error(
        'WEB_CRYPTO_UNENCRYPTED_ROW_REJECTED: Unmigrated plaintext conflict row detected'
      );
    }
    throw new Error('WEB_CRYPTO_MALFORMED_ROW: Missing encryptedPayload in conflict store');
  }

  async initialize(): Promise<void> {
    if (this.initPromise) {
      return this.initPromise;
    }
    this.initPromise = this.performInitialize().finally(() => {
      this.initPromise = null;
    });
    return this.initPromise;
  }

  private async performInitialize(): Promise<void> {
    const crypto = new WebCryptoAesGcmManager(this.createKeyStoreBackend());
    this.cryptoManager = crypto;

    const [rawEntities, rawOutbox, rawConflicts, existingMigrations] = await Promise.all([
      this.readStoreAll<StoredEntityRowEncrypted>(STORE_ENTITIES),
      this.readStoreAll<StoredOutboxRowEncrypted>(STORE_OUTBOX),
      this.readStoreAll<StoredConflictRowEncrypted>(STORE_CONFLICTS),
      this.readStoreAll<SchemaMigrationRecord>(STORE_MIGRATIONS),
    ]);

    const hasEncryptedRows =
      rawEntities.some((r) => isWebEncryptedEnvelope(r.encryptedPayload)) ||
      rawOutbox.some((r) => isWebEncryptedEnvelope(r.encryptedPayload)) ||
      rawConflicts.some((r) => isWebEncryptedEnvelope(r.encryptedPayload));

    const activeVersion = await crypto.loadActiveVersionOrFailIfEncrypted(hasEncryptedRows);

    // Migrate any legacy v1 plaintext rows atomically into encrypted AES-256-GCM envelopes.
    const upgradedEntities: StoredEntityRowEncrypted[] = [];
    for (const r of rawEntities) {
      if (!r.encryptedPayload && typeof r.dataJson === 'string') {
        const record: StoredEntityInMemory = {
          ...(r as unknown as StoredEntityInMemory),
          dataJson: r.dataJson,
        };
        upgradedEntities.push(await this.serializeEntityRow(record));
      }
    }

    const upgradedOutbox: StoredOutboxRowEncrypted[] = [];
    for (const r of rawOutbox) {
      if (!r.encryptedPayload && typeof r.payloadJson === 'string') {
        const record: OutboxEventRecord = {
          ...(r as unknown as OutboxEventRecord),
          payloadJson: r.payloadJson,
          conflictJson: r.conflictJson ?? null,
          lastErrorMessage: r.lastErrorMessage ?? null,
        };
        upgradedOutbox.push(await this.serializeOutboxRow(record));
      }
    }

    const upgradedConflicts: StoredConflictRowEncrypted[] = [];
    for (const r of rawConflicts) {
      if (!r.encryptedPayload && typeof r.localSnapshotJson === 'string') {
        const record: ConflictRecord = {
          ...(r as unknown as ConflictRecord),
          localSnapshotJson: r.localSnapshotJson,
          serverSnapshotJson: r.serverSnapshotJson ?? null,
          detailsJson: r.detailsJson ?? null,
        };
        upgradedConflicts.push(await this.serializeConflictRow(record));
      }
    }

    const appliedVersions = new Set(existingMigrations.map((m) => m.version));
    const missingBaseMigrations = OFFLINE_SQLITE_MIGRATIONS.filter(
      (m) => !appliedVersions.has(m.version)
    );
    const needsV2Record = !appliedVersions.has(INDEXEDDB_STORAGE_VERSION);

    if (
      upgradedEntities.length > 0 ||
      upgradedOutbox.length > 0 ||
      upgradedConflicts.length > 0 ||
      missingBaseMigrations.length > 0 ||
      needsV2Record
    ) {
      const db = await this.getDb();
      const tx = db.transaction(
        [STORE_ENTITIES, STORE_OUTBOX, STORE_CONFLICTS, STORE_MIGRATIONS],
        'readwrite'
      );
      const entityStore = tx.objectStore(STORE_ENTITIES);
      const outboxStore = tx.objectStore(STORE_OUTBOX);
      const conflictStore = tx.objectStore(STORE_CONFLICTS);
      const migStore = tx.objectStore(STORE_MIGRATIONS);

      for (const e of upgradedEntities) entityStore.put(e);
      for (const o of upgradedOutbox) outboxStore.put(o);
      for (const c of upgradedConflicts) conflictStore.put(c);

      const now = new Date().toISOString();
      for (const m of missingBaseMigrations) {
        migStore.put({
          version: m.version,
          name: `${m.name}_idb`,
          checksum: m.checksum,
          appliedAt: now,
        } satisfies SchemaMigrationRecord);
      }
      if (needsV2Record) {
        migStore.put({
          version: INDEXEDDB_STORAGE_VERSION,
          name: '002_webcrypto_aes_gcm_payload_encryption_idb',
          checksum: 'ddfarm-offline-idb-aesgcm-v2',
          appliedAt: now,
        } satisfies SchemaMigrationRecord);
      }
      await transactionToPromise(tx);
    }

    // Verify existing or migrated ciphertexts (or self-test round-trip when store is empty).
    if (rawEntities.length > 0 || upgradedEntities.length > 0) {
      const checkRows = await this.readStoreAll<StoredEntityRowEncrypted>(STORE_ENTITIES);
      for (const row of checkRows) {
        await this.deserializeEntityRow(row);
      }
    }
    if (rawOutbox.length > 0 || upgradedOutbox.length > 0) {
      const checkRows = await this.readStoreAll<StoredOutboxRowEncrypted>(STORE_OUTBOX);
      for (const row of checkRows) {
        await this.deserializeOutboxRow(row);
      }
    }
    if (rawConflicts.length > 0 || upgradedConflicts.length > 0) {
      const checkRows = await this.readStoreAll<StoredConflictRowEncrypted>(STORE_CONFLICTS);
      for (const row of checkRows) {
        await this.deserializeConflictRow(row);
      }
    }

    const probeCtx = {
      organizationId: '__self_check__',
      actorType: 'SYSTEM',
      actorId: '__probe__',
      storeName: STORE_CRYPTO_KEYS,
      recordId: '__probe__',
    };
    const probeEnv = await crypto.encryptJsonWithKey({ probeVersion: activeVersion }, probeCtx);
    const probeOut = await crypto.decryptJson<{ probeVersion: number }>(probeEnv, probeCtx);
    if (probeOut.probeVersion !== activeVersion) {
      throw new Error('WEB_CRYPTO_SELF_CHECK_FAILED');
    }

    this.payloadEncrypted = true;
    this.encryptionAlg = 'AES-256-GCM';
    this.encryptionVer = INDEXEDDB_STORAGE_VERSION;
    this.keyProvider = 'webcrypto-nonextractable-indexeddb-xss-unprotected';
    this.activeKeyVer = activeVersion;
    this.verifiedAt = new Date().toISOString();
  }

  private async runTransaction<T>(
    isWrite: boolean,
    fn: (tx: OfflineTransactionContext) => Promise<T>
  ): Promise<T> {
    if (this.rotationInProgress) {
      throw new Error(
        'OFFLINE_DB_ROTATION_IN_PROGRESS: Browser offline storage paused while rotating AES-GCM key'
      );
    }

    const prev = this.txMutex;
    let release!: () => void;
    this.txMutex = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;

    try {
      await this.initialize();
      const db = await this.getDb();

      let entitiesCache: Map<string, StoredEntityInMemory> | null = null;
      let outboxCache: Map<string, OutboxEventRecord> | null = null;
      let syncMetaCache: Map<string, SyncMetadataRecord> | null = null;
      let conflictsCache: Map<string, ConflictRecord> | null = null;
      let migrationsCache: SchemaMigrationRecord[] | null = null;

      const writes: PendingWrite[] = [];

      const loadEntities = async (): Promise<Map<string, StoredEntityInMemory>> => {
        if (!entitiesCache) {
          const rows = await this.readStoreAll<StoredEntityRowEncrypted>(STORE_ENTITIES);
          const decoded = await Promise.all(rows.map((r) => this.deserializeEntityRow(r)));
          entitiesCache = new Map(decoded.map((r) => [r._pk, r]));
        }
        return entitiesCache;
      };

      const loadOutbox = async (): Promise<Map<string, OutboxEventRecord>> => {
        if (!outboxCache) {
          const rows = await this.readStoreAll<StoredOutboxRowEncrypted>(STORE_OUTBOX);
          const decoded = await Promise.all(rows.map((r) => this.deserializeOutboxRow(r)));
          outboxCache = new Map(decoded.map((r) => [r.id, r]));
        }
        return outboxCache;
      };

      const loadSyncMeta = async (): Promise<Map<string, SyncMetadataRecord>> => {
        if (!syncMetaCache) {
          const rows = await this.readStoreAll<SyncMetadataRecord>(STORE_SYNC_META);
          syncMetaCache = new Map(rows.map((r) => [r.scopeKey, r]));
        }
        return syncMetaCache;
      };

      const loadConflicts = async (): Promise<Map<string, ConflictRecord>> => {
        if (!conflictsCache) {
          const rows = await this.readStoreAll<StoredConflictRowEncrypted>(STORE_CONFLICTS);
          const decoded = await Promise.all(rows.map((r) => this.deserializeConflictRow(r)));
          conflictsCache = new Map(decoded.map((r) => [r.id, r]));
        }
        return conflictsCache;
      };

      const assertWritable = () => {
        if (!isWrite) {
          throw new Error('READONLY_TRANSACTION: Write attempted inside readOnly context');
        }
      };

      const ctx: OfflineTransactionContext = {
        async listAppliedMigrations() {
          if (!migrationsCache) {
            const tx = db.transaction([STORE_MIGRATIONS], 'readonly');
            const rows = (await requestToPromise(
              tx.objectStore(STORE_MIGRATIONS).getAll()
            )) as SchemaMigrationRecord[];
            await transactionToPromise(tx);
            migrationsCache = (rows || []).sort((a, b) => a.version - b.version);
          }
          return [...migrationsCache];
        },

        async insertMigrationRecord(record) {
          assertWritable();
          if (!migrationsCache) {
            const tx = db.transaction([STORE_MIGRATIONS], 'readonly');
            migrationsCache =
              ((await requestToPromise(
                tx.objectStore(STORE_MIGRATIONS).getAll()
              )) as SchemaMigrationRecord[]) || [];
            await transactionToPromise(tx);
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
          const stored: StoredEntityInMemory = { ...record, _pk: pk };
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
          for (const row of outbox.values()) {
            if (
              row.organizationId !== filter.organizationId ||
              row.actorType !== filter.actorType ||
              row.actorId !== filter.actorId
            ) {
              continue;
            }
            if (row.status === 'PENDING') summary.pending += 1;
            else if (row.status === 'SYNCING') summary.syncing += 1;
            else if (row.status === 'SYNCED') summary.synced += 1;
            else if (row.status === 'CONFLICT') summary.conflict += 1;
            else if (row.status === 'REJECTED_AUTH') summary.rejectedAuth += 1;
            else if (row.status === 'REJECTED_VALIDATION') summary.rejectedValidation += 1;
            else if (row.status === 'QUARANTINED') summary.quarantined += 1;
          }
          for (const row of conflicts.values()) {
            if (
              row.organizationId === filter.organizationId &&
              row.actorType === filter.actorType &&
              row.actorId === filter.actorId &&
              (row.resolutionState === 'OPEN' || row.resolutionState === 'REQUIRES_REVIEW')
            ) {
              summary.openConflicts += 1;
            }
          }
          return summary;
        },
      };

      const result = await fn(ctx);

      if (isWrite && writes.length > 0) {
        // Encrypt payloads asynchronously BEFORE opening the IndexedDB readwrite transaction,
        // preventing IndexedDB TransactionInactiveError while committing multi-store changes atomically.
        const preparedWrites: PendingWrite[] = [];
        for (const w of writes) {
          if (w.op === 'put') {
            if (w.store === STORE_ENTITIES) {
              preparedWrites.push({
                store: STORE_ENTITIES,
                op: 'put',
                value: await this.serializeEntityRow(w.value as StoredEntityInMemory),
              });
              continue;
            }
            if (w.store === STORE_OUTBOX) {
              preparedWrites.push({
                store: STORE_OUTBOX,
                op: 'put',
                value: await this.serializeOutboxRow(w.value as OutboxEventRecord),
              });
              continue;
            }
            if (w.store === STORE_CONFLICTS) {
              preparedWrites.push({
                store: STORE_CONFLICTS,
                op: 'put',
                value: await this.serializeConflictRow(w.value as ConflictRecord),
              });
              continue;
            }
          }
          preparedWrites.push(w);
        }

        const storesInvolved = Array.from(new Set(preparedWrites.map((w) => w.store)));
        const idbTx = db.transaction(storesInvolved, 'readwrite');
        for (const w of preparedWrites) {
          const store = idbTx.objectStore(w.store);
          if (w.op === 'put') {
            store.put(w.value);
          } else {
            store.delete(w.key);
          }
        }
        await transactionToPromise(idbTx);
      }

      return result;
    } finally {
      release();
    }
  }

  async withTransaction<T>(fn: (tx: OfflineTransactionContext) => Promise<T>): Promise<T> {
    return this.runTransaction(true, fn);
  }

  async readOnly<T>(fn: (tx: OfflineTransactionContext) => Promise<T>): Promise<T> {
    return this.runTransaction(false, fn);
  }

  async rotateEncryptionKey(options?: {
    onPauseSync?: () => Promise<void> | void;
    onResumeSync?: () => Promise<void> | void;
  }): Promise<{ previousKeyVersion: number; activeKeyVersion: number }> {
    await this.initialize();
    const crypto = this.getRequiredCrypto();
    const currentVer = this.activeKeyVer;
    if (!currentVer) {
      throw new Error('WEB_CRYPTO_NOT_INITIALIZED');
    }

    const prevMutex = this.txMutex;
    let release!: () => void;
    this.txMutex = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prevMutex;

    this.rotationInProgress = true;
    try {
      if (options?.onPauseSync) {
        await options.onPauseSync();
      }
      const db = await this.getDb();
      const [rawEntities, rawOutbox, rawConflicts] = await Promise.all([
        this.readStoreAll<StoredEntityRowEncrypted>(STORE_ENTITIES),
        this.readStoreAll<StoredOutboxRowEncrypted>(STORE_OUTBOX),
        this.readStoreAll<StoredConflictRowEncrypted>(STORE_CONFLICTS),
      ]);

      const plainEntities = await Promise.all(
        rawEntities.map((r) => this.deserializeEntityRow(r))
      );
      const plainOutbox = await Promise.all(
        rawOutbox.map((r) => this.deserializeOutboxRow(r))
      );
      const plainConflicts = await Promise.all(
        rawConflicts.map((r) => this.deserializeConflictRow(r))
      );

      const nextVer = currentVer + 1;
      const newKey = await crypto.generateNonExtractableAes256Key();
      const override = { version: nextVer, key: newKey };

      const reEncryptedEntities = await Promise.all(
        plainEntities.map((r) => this.serializeEntityRow(r, override))
      );
      const reEncryptedOutbox = await Promise.all(
        plainOutbox.map((r) => this.serializeOutboxRow(r, override))
      );
      const reEncryptedConflicts = await Promise.all(
        plainConflicts.map((r) => this.serializeConflictRow(r, override))
      );

      const now = new Date().toISOString();
      const idbTx = db.transaction(
        [STORE_CRYPTO_KEYS, STORE_ENTITIES, STORE_OUTBOX, STORE_CONFLICTS],
        'readwrite'
      );
      const keyStore = idbTx.objectStore(STORE_CRYPTO_KEYS);
      keyStore.put({ id: `key_v${nextVer}`, kind: 'KEY', version: nextVer, key: newKey, createdAt: now });
      keyStore.put({ id: '__meta__', kind: 'META', activeVersion: nextVer, createdAt: now });
      keyStore.delete(`key_v${currentVer}`);

      const entityStore = idbTx.objectStore(STORE_ENTITIES);
      const outboxStore = idbTx.objectStore(STORE_OUTBOX);
      const conflictStore = idbTx.objectStore(STORE_CONFLICTS);
      for (const r of reEncryptedEntities) entityStore.put(r);
      for (const r of reEncryptedOutbox) outboxStore.put(r);
      for (const r of reEncryptedConflicts) conflictStore.put(r);

      await transactionToPromise(idbTx);

      crypto.activateRotatedKey(nextVer, newKey);
      this.activeKeyVer = nextVer;
      this.verifiedAt = now;

      return { previousKeyVersion: currentVer, activeKeyVersion: nextVer };
    } finally {
      this.rotationInProgress = false;
      release();
      if (options?.onResumeSync) {
        await options.onResumeSync();
      }
    }
  }

  async close(): Promise<void> {
    if (this.dbInstance) {
      this.dbInstance.close();
      this.dbInstance = null;
    }
    this.dbPromise = null;
    this.cryptoManager = null;
    this.payloadEncrypted = false;
    this.encryptionAlg = null;
    this.encryptionVer = 0;
    this.activeKeyVer = null;
    this.verifiedAt = null;
    this.keyProvider = 'webcrypto-uninitialized';
  }
}

export function createWebIndexedDbStorageAdapter(
  dbName: string = OFFLINE_INDEXEDDB_NAME
): IndexedDBStorageAdapter {
  return new IndexedDBStorageAdapter(dbName);
}
