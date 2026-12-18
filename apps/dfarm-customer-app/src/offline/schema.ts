/**
 * DDFarm Phase 5 — Versioned Additive Local SQLite Schema Migrations
 */

export interface OfflineSchemaMigration {
  version: number;
  name: string;
  checksum: string;
  statements: readonly string[];
}

export const OFFLINE_SCHEMA_VERSION = 1;

export const OFFLINE_SQLITE_MIGRATIONS: readonly OfflineSchemaMigration[] = [
  {
    version: 1,
    name: '001_initial_offline_entities_outbox_sync_conflicts',
    checksum: 'ddfarm-offline-sqlite-v1-001',
    statements: [
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        checksum TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );`,

      `CREATE TABLE IF NOT EXISTS local_entities (
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        organization_id TEXT NOT NULL,
        dairy_id TEXT,
        center_id TEXT,
        actor_type TEXT NOT NULL CHECK (actor_type IN ('CUSTOMER', 'STAFF')),
        actor_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        data_json TEXT NOT NULL,
        local_version INTEGER NOT NULL DEFAULT 1,
        server_version INTEGER,
        sync_status TEXT NOT NULL CHECK (sync_status IN ('CLEAN', 'DIRTY_LOCAL', 'CONFLICT', 'QUARANTINED')),
        is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_synced_at TEXT,
        PRIMARY KEY (organization_id, actor_type, actor_id, entity_type, entity_id)
      );`,

      `CREATE INDEX IF NOT EXISTS idx_local_entities_scope_type
        ON local_entities (organization_id, actor_type, actor_id, entity_type, is_deleted, updated_at);`,

      `CREATE TABLE IF NOT EXISTS outbox_events (
        id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL,
        aggregate_type TEXT NOT NULL,
        aggregate_id TEXT NOT NULL,
        sequence_number INTEGER NOT NULL CHECK (sequence_number >= 1),
        operation_type TEXT NOT NULL CHECK (operation_type IN ('CREATE', 'UPDATE', 'UPSERT', 'DELETE')),
        payload_json TEXT NOT NULL,
        expected_server_version INTEGER,
        actor_type TEXT NOT NULL CHECK (actor_type IN ('CUSTOMER', 'STAFF')),
        actor_id TEXT NOT NULL,
        organization_id TEXT NOT NULL,
        dairy_id TEXT,
        center_id TEXT,
        device_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('PENDING', 'SYNCING', 'SYNCED', 'CONFLICT', 'REJECTED_AUTH', 'REJECTED_VALIDATION', 'QUARANTINED')),
        attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
        created_at TEXT NOT NULL,
        last_attempt_at TEXT,
        next_retry_at TEXT,
        last_error_code TEXT,
        last_error_category TEXT NOT NULL DEFAULT 'NONE',
        last_error_message TEXT,
        server_record_id TEXT,
        server_version INTEGER,
        conflict_json TEXT,
        acknowledged_at TEXT,
        retention_until TEXT,
        updated_at TEXT NOT NULL,
        UNIQUE (organization_id, idempotency_key),
        UNIQUE (organization_id, actor_type, actor_id, aggregate_type, aggregate_id, sequence_number)
      );`,

      `CREATE INDEX IF NOT EXISTS idx_outbox_pending_lookup
        ON outbox_events (organization_id, actor_type, actor_id, status, next_retry_at, created_at);`,

      `CREATE INDEX IF NOT EXISTS idx_outbox_aggregate_order
        ON outbox_events (organization_id, aggregate_type, aggregate_id, sequence_number);`,

      `CREATE INDEX IF NOT EXISTS idx_outbox_idempotency
        ON outbox_events (organization_id, idempotency_key);`,

      `CREATE INDEX IF NOT EXISTS idx_outbox_retention
        ON outbox_events (status, retention_until);`,

      `CREATE TABLE IF NOT EXISTS sync_metadata (
        scope_key TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        actor_type TEXT NOT NULL CHECK (actor_type IN ('CUSTOMER', 'STAFF')),
        actor_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        resource TEXT NOT NULL,
        cursor TEXT,
        server_version TEXT,
        last_attempt_at TEXT,
        last_success_at TEXT,
        device_sync_status TEXT NOT NULL CHECK (device_sync_status IN ('IDLE', 'SYNCING', 'OFFLINE', 'PAUSED_AUTH', 'BACKOFF', 'ERROR')),
        last_connectivity_state TEXT,
        last_error_code TEXT,
        last_error_message TEXT,
        updated_at TEXT NOT NULL,
        UNIQUE (organization_id, actor_type, actor_id, device_id, resource)
      );`,

      `CREATE INDEX IF NOT EXISTS idx_sync_metadata_scope
        ON sync_metadata (organization_id, actor_type, actor_id, device_id);`,

      `CREATE TABLE IF NOT EXISTS offline_conflicts (
        id TEXT PRIMARY KEY,
        outbox_event_id TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        organization_id TEXT NOT NULL,
        dairy_id TEXT,
        center_id TEXT,
        actor_type TEXT NOT NULL CHECK (actor_type IN ('CUSTOMER', 'STAFF')),
        actor_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        conflict_type TEXT NOT NULL,
        resolution_state TEXT NOT NULL CHECK (resolution_state IN ('OPEN', 'KEEP_LOCAL_RETRY', 'ACCEPT_SERVER', 'REQUIRES_REVIEW', 'RESOLVED')),
        is_sensitive_business_record INTEGER NOT NULL CHECK (is_sensitive_business_record IN (0, 1)),
        local_snapshot_json TEXT NOT NULL,
        server_snapshot_json TEXT,
        local_version INTEGER NOT NULL,
        server_version INTEGER,
        details_json TEXT,
        created_at TEXT NOT NULL,
        resolved_at TEXT,
        resolved_by TEXT,
        FOREIGN KEY (outbox_event_id) REFERENCES outbox_events(id) ON DELETE CASCADE
      );`,

      `CREATE INDEX IF NOT EXISTS idx_offline_conflicts_scope
        ON offline_conflicts (organization_id, actor_type, actor_id, resolution_state, created_at);`,
    ],
  },
];
