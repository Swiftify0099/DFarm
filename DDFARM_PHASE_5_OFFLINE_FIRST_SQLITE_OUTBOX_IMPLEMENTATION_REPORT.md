# DDFarm — Phase 5: Offline-First SQLite / Outbox Engine Implementation Report

## 1. Initial Git State and Workspace Protection

- **Repository:** `Swiftify0099/DFarm`
- **Branch at Phase 5 Start:** `feat/unified-dairy-operations-platform`
- **HEAD Commit at Phase 5 Start:** `19eecc8d1e5be806bb7e21bedcb5ac77ac8dcf87` (committed atop prior HEAD `d949f1d3acb87f20311ea6557477b79823c09130` including Phase 4.6 and Phase 4.7 reports/remediation)
- **Working Tree at Phase 5 Start:** Clean (`git status --short` returned 0 tracked modifications and 0 untracked files)
- **Workspace Protection Actions Enforced:**
  - Zero `git reset`, `git clean`, `git stash`, destructive checkout, rebase, merge, commit, push, or branch switching executed.
  - Zero modifications made to `apps/dfarm-collection-app`, edge device `/api/v1/sync/*` endpoints, Phase 4 localization, permissions, actor isolation, center-scope guards, or mixed KG/LITERS safeguards.
  - Zero Phase 6 business workflow UI rebuilds or Phase 9 hardware integrations (Bluetooth, EKOMILK, weighing scales, cameras) introduced.

---

## 2. Architecture Discovered

1. **Unified Expo Application (`apps/dfarm-customer-app` / `com.dfarm.customer`):**
   - Expo SDK `~58.0.0`, React `19.3.0`, React Native `0.88.1` (`newArchEnabled=true`, `hermesEnabled=true`).
   - Authentication (`src/features/auth/useAuth.ts`, `src/features/auth/unified/useUnifiedAuth.ts`) stores credentials and persistent personal device secrets (`PERSONAL_INSTALLATION_ID`, `PERSONAL_DEVICE_CREDENTIAL`, `PREFERRED_LOCALE`, tokens) inside `src/services/secure-storage.ts` (`expo-secure-store` on native; `localStorage` fallback on web).
   - `src/services/api-client.ts` injects `Authorization`, `X-Dairy-Id`, `X-Dairy-Tenant-Id`, `X-Organization-Id`, executes single-flight 401 token refresh, and broadcasts session expiry / `MOBILE_DEVICE_REVOKED` events via `subscribeCustomerAuthExpired`.
   - `expo-sqlite` was not yet installed; `expo-sqlite@~58.0.17` (matching SDK 58 bundled native modules) was added to `apps/dfarm-customer-app/package.json`.
   - Root layout (`src/app/_layout.tsx`) mounts `QueryClientProvider` and `RouteAuthGate`.

2. **Backend & Migrations (`services/backend`, `packages/database`, `supabase/migrations`):**
   - Latest database migration prior to Phase 5 was `071_dairy_support_helpdesk.sql`, tracked in `packages/database/src/catalog.ts` (`MIGRATION_MANIFEST`) and `services/backend/src/infrastructure/database/TenantDatabaseManager.ts` (`testMigrationFiles`).
   - Existing `services/backend/src/modules/sync/sync.routes.ts` (`/api/v1/sync/*`) uses `authenticateDevice` for edge hardware terminals, separate from authenticated mobile users (`STAFF` / `CUSTOMER`) validated by `presentation/middleware/authenticate.ts` + `PersonalDeviceService` + `centerScope.ts` (`resolveStaffCenterScope`, `verifyCenterBelongsToOrg`).

3. **Legacy Collection PWA (`apps/dfarm-collection-app`):**
   - Continues using its independent IndexedDB database `dfarm_collection_local_db` at schema version `4` (`apps/dfarm-collection-app/src/config/pwa-constants.ts`).

---

## 3. Storage Adapter Design and Platform Compatibility

All offline storage is abstracted behind `OfflineStorageBackend` and `OfflineTransactionContext` (`apps/dfarm-customer-app/src/offline/types.ts`) so repositories, outbox logic, and sync coordinators never manipulate platform drivers directly:

| Runtime Platform | Adapter Module | Underlying Storage | Isolation & Transaction Semantics |
|---|---|---|---|
| **Android / iOS Native** | `SQLiteStorageAdapter.native.ts` + `BaseSqliteStorageAdapter.ts` (`createPlatformStorageAdapter.native.ts`) | `expo-sqlite@~58.0.17` (`openDatabaseAsync('ddfarm_customer_offline.db')`) | `PRAGMA foreign_keys = ON`, WAL mode, `withExclusiveTransactionAsync` atomic commit/rollback |
| **Expo Web (Browser)** | `IndexedDBStorageAdapter.web.ts` (`createPlatformStorageAdapter.web.ts`) | Browser IndexedDB `ddfarm_customer_offline_v1` | Buffered unit-of-work flushed synchronously inside single multi-store `db.transaction(..., 'readwrite')`; strictly isolated from `dfarm_collection_local_db` |
| **SSR / Headless Fallback** | `InMemoryStorageAdapter.ts` (`createPlatformStorageAdapter.ts`) | Transactional in-memory cloning map | Safe fallback when `indexedDB` and RN native modules are unavailable (e.g., static web export SSR / unrelated UI render tests) |
| **Jest C-Engine Integration Tests** | `src/test/helpers/nodeSqliteTestDriver.ts` + `BaseSqliteStorageAdapter.ts` | Node 22 built-in `node:sqlite` (`DatabaseSync`) | Real SQLite DDL, constraints, indexes, `BEGIN IMMEDIATE`/`COMMIT`/`ROLLBACK`, and on-disk `.sqlite` restart persistence |

**At-Rest Encryption Honesty Statement:** Standard `expo-sqlite@~58.0.17` (without custom SQLCipher native flags/key management) and browser IndexedDB do **not** provide verified database-file at-rest encryption. Accordingly, `OfflineStorageBackend.isEncryptedAtRest` is explicitly set to `false`, credentials/OTPs/tokens are strictly blocked from entering SQLite/IndexedDB (`assertNoSensitiveCredentialsInPayload`), and all sensitive auth material remains exclusively in `expo-secure-store`.

---

## 4. Local Database Schema and Migrations

Implemented additive versioned schema migration v1 (`OFFLINE_SCHEMA_VERSION = 1`, `OFFLINE_SQLITE_MIGRATIONS` in `apps/dfarm-customer-app/src/offline/schema.ts`, executed inside `BaseSqliteStorageAdapter.initialize()`):

1. `schema_migrations (version PRIMARY KEY, name, checksum, applied_at)` — verifies checksums and skips already-applied migrations so closing/reopening an existing database never clears or resets user data; updates `PRAGMA user_version = 1`.
2. `local_entities` — composite `PRIMARY KEY (organization_id, actor_type, actor_id, entity_type, entity_id)` isolating local entity state per tenant and actor; tracks `dairy_id`, `center_id`, `device_id`, `data_json`, `local_version`, `server_version`, `sync_status` (`CLEAN | DIRTY_LOCAL | CONFLICT | QUARANTINED`), `is_deleted`, `created_at`, `updated_at`, `last_synced_at`.
3. `outbox_events` — stores `id`, `idempotency_key`, `aggregate_type`, `aggregate_id`, `sequence_number`, `operation_type`, `payload_json`, `expected_server_version`, `actor_type`, `actor_id`, `organization_id`, `dairy_id`, `center_id`, `device_id`, `status` (`PENDING | SYNCING | SYNCED | CONFLICT | REJECTED_AUTH | REJECTED_VALIDATION | QUARANTINED`), `attempt_count`, `created_at`, `last_attempt_at`, `next_retry_at`, `last_error_code`, `last_error_category`, `last_error_message`, `server_record_id`, `server_version`, `conflict_json`, `acknowledged_at`, `retention_until`, `updated_at`.
   - Enforces `UNIQUE (organization_id, idempotency_key)` and `UNIQUE (organization_id, actor_type, actor_id, aggregate_type, aggregate_id, sequence_number)`.
   - Indexes: `idx_outbox_pending_lookup`, `idx_outbox_aggregate_order`, `idx_outbox_idempotency`, `idx_outbox_retention`.
4. `sync_metadata` — tracks per `(organization_id, actor_type, actor_id, device_id, resource)` `cursor`, `server_version`, `last_attempt_at`, `last_success_at`, `device_sync_status`, `last_connectivity_state`, `last_error_code`, `last_error_message`.
5. `offline_conflicts` — enforces `FOREIGN KEY (outbox_event_id) REFERENCES outbox_events(id) ON DELETE CASCADE` and stores `conflict_type`, `resolution_state`, `is_sensitive_business_record`, `local_snapshot_json`, `server_snapshot_json`, `local_version`, `server_version`, `details_json`, `created_at`, `resolved_at`, `resolved_by`.

---

## 5. Transactional Outbox Design

Implemented in `apps/dfarm-customer-app/src/offline/OutboxRepository.ts`:

- **Single-Transaction Atomicity (`saveLocalAndEnqueue`):** Local entity save and outbox enqueue execute inside one exclusive database transaction (`db.withTransaction`). If any validation, constraint, or hook fails, both writes roll back together.
- **Credential Rejection:** `assertNoSensitiveCredentialsInPayload` recursively blocks `otp`, `password`, `pin`, `mpin`, `accessToken`, `refreshToken`, `deviceCredential`, `jwt`, `privateKey`, and aliases before persistence.
- **Deterministic Deduplication:** Re-enqueuing an identical `idempotencyKey` + canonical payload within an organization returns `{ deduplicated: true }` without creating a duplicate row or advancing `sequenceNumber`. Reusing the same `idempotencyKey` with a different payload or aggregate throws `IDEMPOTENCY_KEY_REUSE_CONFLICT` and rolls back.
- **Strict Per-Aggregate FIFO Ordering:** `claimDispatchableBatch` tracks the lowest non-`SYNCED` `sequenceNumber` per `(aggregateType, aggregateId)` so subsequent operations never leapfrog an earlier `PENDING`, `SYNCING`, `CONFLICT`, `REJECTED_*`, or `QUARANTINED` event for that aggregate.
- **Crash Recovery & Retention:** `recoverInterruptedSyncEvents` restores `SYNCING` rows back to `PENDING` on restart/session bind. `SYNCED` rows retain `acknowledgedAt` and are eligible for purge (`purgeExpiredSyncedEvents`) only after `retentionUntil` (`7 days` default); `PENDING`, `CONFLICT`, and rejected events are never auto-purged.

---

## 6. Sync Coordinator and Retry Model

Implemented in `apps/dfarm-customer-app/src/offline/SyncCoordinator.ts`, `ConnectivityMonitor.ts`, `HttpOutboxSyncTransport.ts`, `SyncStatusService.ts`, and `useOfflineSyncCoordinator.ts`:

- **Lifecycle Triggers:** Hooks into `RouteAuthGate` (`src/app/_layout.tsx`) via `useOfflineSyncLifecycle()` and `subscribeCustomerAuthExpired` to bind active session context on restore/login, pause cleanly on logout, sync on network reconnect (`ConnectivityMonitor`), sync on foreground resume (`AppState` / `window` focus), and expose `triggerManualOfflineSync()` and reactive `useOfflineSyncStatus()`.
- **Mutual Exclusion & Bounds:** Single-worker lock (`activeWorkerPromise`) prevents overlapping concurrent sync workers (`CONCURRENT_SYNC_IN_PROGRESS`), bounded `batchSize` (default `10`, max `50`), `maxBatchesPerPass` (default `10`), and `AbortController` `requestTimeoutMs` (default `15000ms`), with zero polling loop when offline.
- **HTTP Response Classification:**
  - `Network Unavailable (0)`: Preserves event as `PENDING`, sets state to `OFFLINE`, resumes on reconnect.
  - `Timeout (408 / Abort)`: Keeps event `PENDING` with the same `idempotencyKey`, schedules exponential backoff + jitter (`attemptCount` incremented).
  - `401 Unauthorized`: Sets `pausedForAuth = true` and `syncState = 'PAUSED_AUTH'`, keeps pending events intact until `resumeAfterAuth()` or new session bind.
  - `403 Forbidden`: Marks affected event(s) `REJECTED_AUTH`, creates diagnosable `PERMISSION_OR_ASSIGNMENT_REVOKED` conflict record, never bypasses authorization.
  - `409 Conflict`: Marks event `CONFLICT`, creates structured `ConflictRecord` preserving both local and server snapshots.
  - `422 Unprocessable Entity`: Marks event `REJECTED_VALIDATION` (`nextRetryAt = null`) to prevent infinite retry loops.
  - `429 Too Many Requests`: Respects `Retry-After` header seconds before next scheduled attempt.
  - `5xx Server Error`: Schedules exponential backoff with jitter up to configurable `maxAttempts`.
  - `200 Validated Ack (APPLIED / DUPLICATE)`: Marks event `SYNCED` with `acknowledgedAt`, `serverRecordId`, `serverVersion`, and `retentionUntil`, and updates local entity to `CLEAN` when no newer pending ops remain for that aggregate. Missing acknowledgements revert safely to `PENDING` for idempotent retry.
- **Observability:** `SyncStatusService` tracks `pendingCount`, `inProgressCount`, `syncedCount`, `rejectedCount`, `conflictCount`, `openConflictsCount`, `lastSuccessfulSyncAt`, `syncState`, `lastErrorCategory`, and `retryScheduledAt` while redacting Bearer tokens, JWTs, phone numbers, and secret fields.

---

## 7. Server-Side Idempotency and Acknowledgement Contract

1. **Additive Migration (`supabase/migrations/072_mobile_offline_outbox_idempotency.sql`):**
   - Registered in `packages/database/src/catalog.ts` (`MigrationTarget.TENANT_OPERATIONAL`) and `services/backend/src/infrastructure/database/TenantDatabaseManager.ts` (`testMigrationFiles`).
   - Adds three tenant-scoped, RLS-enabled tables:
     - `mobile_offline_outbox_receipts` (`uq_mobile_offline_outbox_org_idem (organization_id, idempotency_key)`)
     - `mobile_offline_entity_versions` (`uq_mobile_offline_entity_key (organization_id, entity_type, entity_id)`)
     - `mobile_offline_sync_cursors` (`uq_mobile_offline_sync_cursor (organization_id, actor_type, actor_id, device_id, resource)`)

2. **Authenticated Endpoints (`POST /api/v1/sync/outbox/batch` and `GET /api/v1/sync/outbox/status`):**
   - Mounted under `/api/v1/sync/outbox` in `services/backend/src/presentation/routes/sync.routes.ts` prior to existing edge-device `syncRouter`, using presentation `authenticate` middleware (`PersonalDeviceService` mobile device verification + JWT verification + staff/customer DB checks).
   - Validated via Zod (`services/backend/src/presentation/routes/mobileOfflineSync.routes.ts`).
   - `MobileOfflineSyncService.ts` performs per-`(organizationId, idempotencyKey)` single-flight concurrency serialization (`withIdempotencyKeyLock`) backed by tenant DB transactions and `uq_mobile_offline_outbox_org_idem`:
     - Identical replay returns `DUPLICATE` with cached `serverRecordId`, `serverVersion`, and `serverSnapshot` without re-applying mutations.
     - Reusing an `idempotencyKey` with a different SHA-256 `requestHash` returns `CONFLICT` (`IDEMPOTENCY_PAYLOAD_MISMATCH`).
     - Restricts generic mobile outbox sync strictly to explicitly allowlisted safe entity types (`OFFLINE_DIAGNOSTIC_PING`, `SYNC_CHECKPOINT`, `CLIENT_NOTE`, `PROFILE_PREFERENCE_DRAFT`, `FARMER_DRAFT_NOTE`, `STAFF_SHIFT_CHECKLIST_DRAFT`), rejects forbidden credential fields and invalid/ambiguous `MIXED` unit payloads with `422`.

---

## 8. Authentication, Actor, Tenant and Device Isolation

- Every local entity, outbox event, sync metadata row, and conflict record is explicitly bound to `(organizationId, dairyId, centerId, actorType, actorId, deviceId)`.
- `validateOfflineActorContext` rejects missing `actorId`/`organizationId`/`deviceId`, rejects `SUPER_ADMIN`, `PLATFORM_OPERATOR`, and `GUEST_FARMER`, rejects unapproved customers (`registrationStatus !== 'APPROVED'`), and rejects contradictory `dairyId` or out-of-scope `centerId`.
- `claimDispatchableBatch` and `SyncCoordinator` verify `doesOutboxEventMatchContext(ev, activeContext)` before every dispatch: mismatched or center-revoked queued events are transitioned to `QUARANTINED` rather than rewritten or synced under another actor/center.
- On the backend, `MobileOfflineSyncService` enforces:
  - `SUPER_ADMIN` / `PLATFORM_OPERATOR` and federation tenant blocked (`403`).
  - Pending/unapproved customers blocked (`403 FARMER_APPROVAL_REQUIRED`).
  - Cross-dairy headers and cross-tenant event payloads blocked (`403`).
  - Actor A event submitted with Actor B token blocked (`403 CROSS_ACTOR_EVENT_REJECTED`).
  - Active `mobileDeviceId` verified via `authenticate`; mismatched `deviceId` rejected (`403 DEVICE_IDENTITY_MISMATCH`).
  - `STAFF` callers re-verified against live active center assignments via `resolveStaffCenterScope(..., { verifyDbAssignments: true, db: tenantDb })` and `verifyCenterBelongsToOrg`; DB lookup failure fails closed with `503`.
- Logout (`coordinator.setActiveContext(null)`) pauses sync and aborts active requests without deleting pending outbox records or cached local entities.

---

## 9. Conflict-Handling Design

Implemented via `ConflictRepository.ts` and `MobileOfflineSyncService.ts`:

- Explicit conflict categories detected cleanly: `STALE_VERSION`, `SERVER_DELETED`, `CONCURRENT_DEVICE_UPDATE`, `PERMISSION_OR_ASSIGNMENT_REVOKED`, `DUPLICATE_CONFLICT`, `CONTEXT_MISMATCH`, `PARENT_ORDER_CONFLICT`, and `ACK_LOST_CONFLICT`.
- Server checks `expectedServerVersion`, `is_deleted`, existing `CREATE` collisions, and cross-device concurrent updates inside the tenant transaction before mutating `mobile_offline_entity_versions`.
- For sensitive business entities (`MILK_COLLECTION`, `COLLECTION`, `FARMER_LEDGER`, `LEDGER_ENTRY`, `PAYMENT`, `BILL_PAYMENT`, `ADVANCE`, `BONUS`, `STOCK`, `INVENTORY`, `RETAIL_SALE`, `BULK_DISPATCH`, `RATE_CHART`), conflicts enter `REQUIRES_REVIEW`, preserve both local and server snapshots, and `ConflictRepository.resolveConflict(..., 'KEEP_LOCAL_RETRY')` rejects automatic/blind last-write-wins (`FORBIDDEN_AUTO_LWW_OVERRIDE`) unless `explicitHumanReviewConfirmed: true` is provided.

---

## 10. Exact Files Added and Modified

### Modified Files (Tracked)
- `apps/dfarm-customer-app/package.json` (`expo-sqlite@~58.0.17` dependency)
- `package-lock.json`
- `apps/dfarm-customer-app/src/app/_layout.tsx` (mount `useOfflineSyncLifecycle()` inside `RouteAuthGate`)
- `packages/database/src/catalog.ts` & compiled `packages/database/dist/catalog.*` (register migration `072`)
- `services/backend/src/infrastructure/database/TenantDatabaseManager.ts` & compiled `dist/.../TenantDatabaseManager.*` (add `072_mobile_offline_outbox_idempotency.sql` to tenant `testMigrationFiles`)
- `services/backend/src/presentation/routes/sync.routes.ts` & compiled `dist/.../sync.routes.*` (mount `mobileOfflineSyncRouter` at `/outbox`)

### Added Files (Untracked)
- `supabase/migrations/072_mobile_offline_outbox_idempotency.sql`
- `services/backend/src/application/services/MobileOfflineSyncService.ts` (+ compiled `dist/...`)
- `services/backend/src/presentation/routes/mobileOfflineSync.routes.ts` (+ compiled `dist/...`)
- `services/backend/tests/phase5-offline-outbox-idempotency.test.mjs`
- `apps/dfarm-customer-app/src/offline/types.ts`
- `apps/dfarm-customer-app/src/offline/security.ts`
- `apps/dfarm-customer-app/src/offline/schema.ts`
- `apps/dfarm-customer-app/src/offline/OfflineDatabase.ts`
- `apps/dfarm-customer-app/src/offline/OfflineEntityRepository.ts`
- `apps/dfarm-customer-app/src/offline/OutboxRepository.ts`
- `apps/dfarm-customer-app/src/offline/SyncMetadataRepository.ts`
- `apps/dfarm-customer-app/src/offline/ConflictRepository.ts`
- `apps/dfarm-customer-app/src/offline/ConnectivityMonitor.ts`
- `apps/dfarm-customer-app/src/offline/SyncStatusService.ts`
- `apps/dfarm-customer-app/src/offline/HttpOutboxSyncTransport.ts`
- `apps/dfarm-customer-app/src/offline/SyncCoordinator.ts`
- `apps/dfarm-customer-app/src/offline/useOfflineSyncCoordinator.ts`
- `apps/dfarm-customer-app/src/offline/index.ts`
- `apps/dfarm-customer-app/src/offline/adapters/BaseSqliteStorageAdapter.ts`
- `apps/dfarm-customer-app/src/offline/adapters/SQLiteStorageAdapter.native.ts`
- `apps/dfarm-customer-app/src/offline/adapters/IndexedDBStorageAdapter.web.ts`
- `apps/dfarm-customer-app/src/offline/adapters/InMemoryStorageAdapter.ts`
- `apps/dfarm-customer-app/src/offline/adapters/createPlatformStorageAdapter.native.ts`
- `apps/dfarm-customer-app/src/offline/adapters/createPlatformStorageAdapter.web.ts`
- `apps/dfarm-customer-app/src/offline/adapters/createPlatformStorageAdapter.ts`
- `apps/dfarm-customer-app/src/test/helpers/nodeSqliteTestDriver.ts`
- `apps/dfarm-customer-app/src/test/phase5-sqlite-storage-and-outbox.test.ts`
- `apps/dfarm-customer-app/src/test/phase5-sync-coordinator-and-security.test.ts`

---

## 11. Exact Commands and Actual Test Results

All commands below were executed after all code edits:

| Check | Exact Command | Environment / Mode | Exit Code | Result |
|---|---|---|---|---|
| **Database & Backend Build** | `npm run build --workspace=packages/database; npm run build --workspace=services/backend` | TypeScript `tsc` | `0` | Clean compilation (0 errors) |
| **Targeted Backend Phase 5 Suite** | `Push-Location services\backend; node --test tests\phase5-offline-outbox-idempotency.test.mjs; Pop-Location` | Express Supertest + `pg-mem` (Migration 072 applied) | `0` | **1/1 suite, 5/5 tests passed** |
| **Full Backend Regression** | `Push-Location services\backend; node --test tests/*.test.mjs; Pop-Location` | `node:test` + `pg-mem` | `0` | **29/29 suites, 166/166 tests passed, 0 failed, 0 skipped** |
| **Expo TypeScript Check** | `npm run typecheck --workspace=apps/dfarm-customer-app` | `tsc --noEmit` | `0` | **0 TypeScript errors** |
| **Complete Expo Jest Suite** | `Push-Location apps\dfarm-customer-app; npx jest --no-cache; Pop-Location` | Jest (`ts-jest` + real Node 22 `node:sqlite` C-library driver + disk SQLite files + controllable transport mocks) | `0` | **18/18 suites passed, 87/87 tests passed, 0 failed** |
| **Collection PWA Regression (Solo)** | `npm run test --workspace=apps/dfarm-collection-app` | Vitest (`vitest run`) | `0` | **11/11 test files passed, 41/41 tests passed** |
| **Expo Web Export** | `npx expo export --platform web --clear --output-dir <scratch>\p5-web-export` | Metro Web Bundler | `0` | Export succeeded (**1127 modules**, 39 JS bundles + `index.html`) |
| **Expo Android Hermes Export** | `npx expo export --platform android --clear --output-dir <scratch>\p5-android-export` | Metro Android Hermes Bundler | `0` | Export succeeded (**1501 modules**, `4.3MB` `.hbc` bundle) |

*(Note: An earlier run of `npm run test --workspace=apps/dfarm-collection-app` executed in parallel with both Expo Jest and backend regression hit 5000ms jsdom startup timeouts under CPU contention (`6/11` passed, `5` files timed out); re-running `vitest run` without competing test runners exited `0` with `11/11` files, `41/41` tests passing.)*

---

## 12. Existing Phase 4 Regression Results

- All 16 pre-existing Expo Jest suites covering Phase 4.1 design system, Phase 4.2 shell & permissions, Phase 4.2.1 actor isolation, Phase 4.2.1.1 registration identity, Phase 4.3 Owner Command Center, Phase 4.4 / 4.4.1 staff homes & center scope, Phase 4.5 module shells & farmer workflows, Phase 4.6 EN/MR/KN localization parity & formatting, and Phase 4.7 support analytics permissions passed inside the `18/18` (`87/87`) Jest run.
- All 24 pre-existing backend `tests/*.test.mjs` suites covering Phase 4.4.2 center isolation, Phase 4.5 security remediation, and Phase 4.7 four-report center isolation passed inside the `29/29` (`166/166`) backend run.

---

## 13. Collection PWA IndexedDB v4 Preservation Evidence

- `apps/dfarm-collection-app` had **0 modified files** and **0 untracked files**.
- Automated check in `phase5-sqlite-storage-and-outbox.test.ts` verified `apps/dfarm-collection-app/src/config/pwa-constants.ts` still declares `DFARM_INDEXEDDB_NAME = 'dfarm_collection_local_db'` and `DFARM_INDEXEDDB_SCHEMA_VERSION = 4`, completely isolated from `OFFLINE_INDEXEDDB_NAME = 'ddfarm_customer_offline_v1'`.
- Solo Vitest execution of `apps/dfarm-collection-app` passed **11/11 files (41/41 tests)**, including `pwa-sync-and-network.test.ts` and `pwa-safe-auto-update.test.ts`.

---

## 14. Incomplete Implementation or Blockers

- **Intentional Scope Boundary:** Per Phase 5 boundaries, `MobileOfflineSyncService` accepts explicitly allowlisted generic offline entity checkpoints/notes (`OFFLINE_DIAGNOSTIC_PING`, `SYNC_CHECKPOINT`, `CLIENT_NOTE`, `PROFILE_PREFERENCE_DRAFT`, `FARMER_DRAFT_NOTE`, `STAFF_SHIFT_CHECKLIST_DRAFT`) cleanly versioned via `072_mobile_offline_outbox_idempotency.sql`. Phase 6 operational dairy domain write endpoints (e.g., mobile milk collection writes, advance approvals, stock updates, billing actions) remain intentionally unconnected until Phase 6 authorization/validation contracts are added.
- **Browser IndexedDB & Native Android Execution:** No automated live browser Playwright test of `IndexedDBStorageAdapter` or physical Android `expo-sqlite` execution was run in this phase; SQLite engine logic was verified against real C-library SQLite via Node 22 `node:sqlite`, while native/web bundles were verified via `expo export --platform android` and `--platform web`.

---

## 15. Physical-Device and Live-Service Testing Limitations

- **Physical Android Device / Native Binary:** `npx expo export --platform android --clear` verified Hermes JS bundling (`1501` modules -> `.hbc`) with `expo-sqlite@~58.0.17` linked in JS, but did **not** compile a native Gradle APK/AAB or execute `ExpoSqliteDriver` against Android OS SQLite storage.
- **Live PostgreSQL / Supabase Migration:** Backend API and SQL migration `072` were verified against `pg-mem` (in-memory PostgreSQL emulator) rather than a live Supabase PostgreSQL instance (`supabase db push`), live RLS session role transitions, or live OTP/SMS/push gateways.
- **Browser Runtime IndexedDB:** `IndexedDBStorageAdapter.web.ts` compiles cleanly into the Expo Web export bundle and implements multi-store unit-of-work commits matching `OfflineStorageBackend`, but was not executed inside a live browser IndexedDB runtime in Phase 5.

---

## 16. Phase 6 Integration Prerequisites

1. **Apply Additive DB Migration:** Run `072_mobile_offline_outbox_idempotency.sql` against target Supabase PostgreSQL tenant databases before enabling mobile outbox traffic against live backend environments.
2. **Domain Write Endpoint Integration:** When wiring each Phase 6 dairy module to offline writes:
   - Reuse `OutboxRepository.saveLocalAndEnqueue(context, ...)` with explicit domain-specific idempotency keys and `expectedServerVersion`.
   - Extend `MobileOfflineSyncService` / dedicated domain sync handlers per authorized permission/center rule without removing actor/center/device checks or mixed-unit safeguards.
3. **Device QA:** Perform an Android native build (`expo run:android` / EAS dev client) to verify native `expo-sqlite` AAR linking, SQLite WAL persistence across Android process kill, and background/foreground `AppState` resume transitions, plus Playwright browser smoke testing of `ddfarm_customer_offline_v1` IndexedDB persistence on Expo Web.

---

## 17. Final Git Status and Confirmation of No Commit or Push

- **Branch:** `feat/unified-dairy-operations-platform`
- **HEAD Commit:** `19eecc8d1e5be806bb7e21bedcb5ac77ac8dcf87`
- **Commit / Push Confirmation:** Zero commits, zero staging (`git add`), zero pushes, zero merges/rebases, zero resets, and zero stashes were performed.
- **Remaining Modified / Untracked State:** Only Phase 5 dependencies/source/build artifacts and this Phase 5 report exist cleanly in the workspace.
