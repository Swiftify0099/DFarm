/**
 * DDFarm Phase 5 — Offline-First SQLite / Outbox Domain Types & Contracts
 */

export type OfflineStorageKind = 'sqlite' | 'indexeddb' | 'node-sqlite';

export type OfflineActorType = 'CUSTOMER' | 'STAFF';

export interface OfflineActorContext {
  actorType: OfflineActorType;
  actorId: string;
  organizationId: string;
  dairyId: string | null;
  centerId: string | null;
  allowedCenterIds?: string[];
  deviceId: string;
  personId?: string | null;
  role?: string;
  registrationStatus?: string;
}

export type LocalEntitySyncStatus =
  | 'CLEAN'
  | 'DIRTY_LOCAL'
  | 'CONFLICT'
  | 'QUARANTINED';

export type OutboxStatus =
  | 'PENDING'
  | 'SYNCING'
  | 'SYNCED'
  | 'CONFLICT'
  | 'REJECTED_AUTH'
  | 'REJECTED_VALIDATION'
  | 'QUARANTINED';

export type OutboxOperationType =
  | 'CREATE'
  | 'UPDATE'
  | 'UPSERT'
  | 'DELETE';

export type SyncErrorCategory =
  | 'NONE'
  | 'NETWORK_UNAVAILABLE'
  | 'TIMEOUT'
  | 'AUTH_401'
  | 'FORBIDDEN_403'
  | 'CONFLICT_409'
  | 'VALIDATION_422'
  | 'RATE_LIMITED_429'
  | 'SERVER_5XX'
  | 'SECURITY_QUARANTINE'
  | 'UNKNOWN';

export type ConflictType =
  | 'STALE_VERSION'
  | 'SERVER_DELETED'
  | 'CONCURRENT_DEVICE_UPDATE'
  | 'PERMISSION_OR_ASSIGNMENT_REVOKED'
  | 'DUPLICATE_CONFLICT'
  | 'PARENT_ORDER_CONFLICT'
  | 'CONTEXT_MISMATCH'
  | 'ACK_LOST_CONFLICT';

export type ConflictResolutionState =
  | 'OPEN'
  | 'KEEP_LOCAL_RETRY'
  | 'ACCEPT_SERVER'
  | 'REQUIRES_REVIEW'
  | 'RESOLVED';

export type DeviceSyncLifecycleState =
  | 'IDLE'
  | 'SYNCING'
  | 'OFFLINE'
  | 'PAUSED_AUTH'
  | 'BACKOFF'
  | 'ERROR';

export interface SchemaMigrationRecord {
  version: number;
  name: string;
  checksum: string;
  appliedAt: string;
}

export interface LocalEntityRecord {
  entityType: string;
  entityId: string;
  organizationId: string;
  dairyId: string | null;
  centerId: string | null;
  actorType: OfflineActorType;
  actorId: string;
  deviceId: string;
  dataJson: string;
  localVersion: number;
  serverVersion: number | null;
  syncStatus: LocalEntitySyncStatus;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
  lastSyncedAt: string | null;
}

export interface OutboxEventRecord {
  id: string;
  idempotencyKey: string;
  aggregateType: string;
  aggregateId: string;
  sequenceNumber: number;
  operationType: OutboxOperationType;
  payloadJson: string;
  expectedServerVersion: number | null;
  actorType: OfflineActorType;
  actorId: string;
  organizationId: string;
  dairyId: string | null;
  centerId: string | null;
  deviceId: string;
  status: OutboxStatus;
  attemptCount: number;
  createdAt: string;
  lastAttemptAt: string | null;
  nextRetryAt: string | null;
  lastErrorCode: string | null;
  lastErrorCategory: SyncErrorCategory;
  lastErrorMessage: string | null;
  serverRecordId: string | null;
  serverVersion: number | null;
  conflictJson: string | null;
  acknowledgedAt: string | null;
  retentionUntil: string | null;
  updatedAt: string;
}

export interface SyncMetadataRecord {
  scopeKey: string;
  organizationId: string;
  actorType: OfflineActorType;
  actorId: string;
  deviceId: string;
  resource: string;
  cursor: string | null;
  serverVersion: string | null;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  deviceSyncStatus: DeviceSyncLifecycleState;
  lastConnectivityState: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  updatedAt: string;
}

export interface ConflictRecord {
  id: string;
  outboxEventId: string;
  entityType: string;
  entityId: string;
  organizationId: string;
  dairyId: string | null;
  centerId: string | null;
  actorType: OfflineActorType;
  actorId: string;
  deviceId: string;
  conflictType: ConflictType;
  resolutionState: ConflictResolutionState;
  isSensitiveBusinessRecord: boolean;
  localSnapshotJson: string;
  serverSnapshotJson: string | null;
  localVersion: number;
  serverVersion: number | null;
  detailsJson: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

export interface OutboxCountsSummary {
  pending: number;
  syncing: number;
  synced: number;
  conflict: number;
  rejectedAuth: number;
  rejectedValidation: number;
  quarantined: number;
  openConflicts: number;
}

export interface ScopedQueryFilter {
  organizationId: string;
  actorType: OfflineActorType;
  actorId: string;
}

export interface OutboxQueryFilter extends ScopedQueryFilter {
  statuses?: OutboxStatus[];
  limit?: number;
  nowIso?: string;
}

export interface OfflineTransactionContext {
  // Migrations
  listAppliedMigrations(): Promise<SchemaMigrationRecord[]>;
  insertMigrationRecord(record: SchemaMigrationRecord): Promise<void>;

  // Local entities
  getLocalEntity(
    filter: ScopedQueryFilter,
    entityType: string,
    entityId: string
  ): Promise<LocalEntityRecord | null>;
  listLocalEntities(
    filter: ScopedQueryFilter,
    entityType?: string
  ): Promise<LocalEntityRecord[]>;
  upsertLocalEntity(record: LocalEntityRecord): Promise<void>;
  deleteLocalEntity(
    filter: ScopedQueryFilter,
    entityType: string,
    entityId: string
  ): Promise<boolean>;

  // Outbox events
  getOutboxEventById(id: string): Promise<OutboxEventRecord | null>;
  getOutboxEventByIdempotencyKey(
    organizationId: string,
    idempotencyKey: string
  ): Promise<OutboxEventRecord | null>;
  getMaxAggregateSequence(
    filter: ScopedQueryFilter,
    aggregateType: string,
    aggregateId: string
  ): Promise<number>;
  insertOutboxEvent(record: OutboxEventRecord): Promise<void>;
  updateOutboxEvent(record: OutboxEventRecord): Promise<void>;
  listOutboxEvents(filter: OutboxQueryFilter): Promise<OutboxEventRecord[]>;
  listAllOutboxEventsForOrg(organizationId: string): Promise<OutboxEventRecord[]>;
  deletePurgedSyncedEvents(
    organizationId: string,
    olderThanOrRetentionBeforeIso: string
  ): Promise<number>;

  // Sync metadata
  getSyncMetadata(scopeKey: string): Promise<SyncMetadataRecord | null>;
  listSyncMetadata(filter: ScopedQueryFilter): Promise<SyncMetadataRecord[]>;
  upsertSyncMetadata(record: SyncMetadataRecord): Promise<void>;

  // Conflicts
  getConflictById(id: string): Promise<ConflictRecord | null>;
  listConflicts(
    filter: ScopedQueryFilter,
    resolutionStates?: ConflictResolutionState[]
  ): Promise<ConflictRecord[]>;
  upsertConflict(record: ConflictRecord): Promise<void>;

  // Diagnostics / summary
  getOutboxCounts(filter: ScopedQueryFilter): Promise<OutboxCountsSummary>;
}

export interface AtRestEncryptionStatus {
  readonly isEncryptedAtRest: boolean;
  readonly encryptionAlgorithm: string | null;
  readonly encryptionVersion: number;
  readonly keyManagementProvider: string;
  readonly lastEncryptionVerificationAt: string | null;
  readonly isPayloadEncrypted: boolean;
  readonly isHardwareBackedEncryption: boolean;
  readonly activeKeyVersion: number | null;
  readonly sqlcipherVersion?: string | null;
  readonly strictNonSensitiveAllowlistEnforced: boolean;
}

export interface OfflineStorageBackend {
  readonly kind: OfflineStorageKind;
  readonly storageName: string;
  readonly isEncryptedAtRest: boolean;
  readonly encryptionAlgorithm?: string | null;
  readonly encryptionVersion?: number;
  readonly keyManagementProvider?: string;
  readonly lastEncryptionVerificationAt?: string | null;
  readonly isPayloadEncrypted?: boolean;
  readonly isHardwareBackedEncryption?: boolean;
  readonly activeKeyVersion?: number | null;
  readonly strictNonSensitiveAllowlistEnforced?: boolean;
  getEncryptionStatus?(): AtRestEncryptionStatus;
  rotateEncryptionKey?(options?: {
    onPauseSync?: () => Promise<void> | void;
    onResumeSync?: () => Promise<void> | void;
  }): Promise<{ previousKeyVersion: number; activeKeyVersion: number }>;
  initialize(): Promise<void>;
  withTransaction<T>(fn: (tx: OfflineTransactionContext) => Promise<T>): Promise<T>;
  readOnly<T>(fn: (tx: OfflineTransactionContext) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface OutboxServerAckItem {
  eventId: string;
  idempotencyKey: string;
  status:
    | 'APPLIED'
    | 'DUPLICATE'
    | 'CONFLICT'
    | 'REJECTED_AUTH'
    | 'REJECTED_VALIDATION'
    | 'RATE_LIMITED';
  serverRecordId?: string | null;
  serverVersion?: number | null;
  serverSnapshot?: Record<string, unknown> | null;
  conflictType?: ConflictType | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  retryAfterSeconds?: number | null;
}

export interface OutboxSyncTransportResponse {
  httpStatus: number;
  retryAfterSeconds?: number | null;
  results?: OutboxServerAckItem[];
  errorCode?: string | null;
  errorMessage?: string | null;
}

export interface OutboxSyncTransport {
  sendBatch(
    events: OutboxEventRecord[],
    signal?: AbortSignal
  ): Promise<OutboxSyncTransportResponse>;
}
