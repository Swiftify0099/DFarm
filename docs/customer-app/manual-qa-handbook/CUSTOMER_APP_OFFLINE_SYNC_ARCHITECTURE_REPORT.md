# DFarm Customer Mobile App — Offline-First & Synchronization Architecture Report

> **Evidence Scope Notice**: Read-only discovery on branch `fix/category-aware-milk-measurement-parity`, commit `4e442b222145177eef9f2469b0224e90670b41c0`, app `apps/dfarm-customer-app`.  
> **CRITICAL HONESTY STATEMENT**: **DO NOT assume offline milk collection, retail sales, advances, or offline business caching work end-to-end.** Although full offline policy, SQLite, outbox, sync coordinator, and backend `/sync/outbox/batch` code exist, **two hard locks prevent business offline operations at runtime** (`SOURCE VERIFIED`):
> 1. `readonly strictNonSensitiveAllowlistEnforced = true` is **hardcoded** on **every** storage adapter (`SQLiteStorageAdapter.native.ts:336`, `IndexedDBStorageAdapter.web.ts:229`, `InMemoryStorageAdapter.ts:54`, `SyncStatusService.ts:173`).
> 2. `OfflineBusinessOperations` is **never imported or invoked by any screen or UI component** anywhere in `src/` (only exported in `src/offline/index.ts` and exercised in unit tests).
>  
> **Runtime Status**: **`NOT VERIFIED`** on Android (0 devices/emulators attached via `adb`).

---

## 1. End-to-End Architecture Flow (Intended vs Actual Runtime)

### 1.1 Actual Active Runtime Flow Today (`SOURCE VERIFIED`)
```text
Mobile Screen (Farmer / Buyer / Staff)
  → User Action
  → Local Form Validation (inline / Zod)
  → Offline Check (OfflineSensitiveNoticeBanner / assertOnlineForSensitiveBusinessAction)
  → React Query (online-only HTTP via apiClient / Axios)
  → Backend API (/api/v1/*)
  → Business Logic Service
  → Control-Plane / Tenant PostgreSQL DB
  → Optional SSE Push (/customers/events or /dairy-admin/events; polling fallback)
  → Mobile UI Update
```

### 1.2 Built But Currently Locked/Unwired Offline Outbox Flow (`SOURCE VERIFIED`)
```text
RootLayout (_layout.tsx)
  → useOfflineSyncLifecycle() (ONLY listener mounted; no manual sync button in UI!)
  → ConnectivityMonitor (Web navigator.onLine/focus + RN AppState; NO NetInfo!)
  → OfflineDatabase (SQLCipher SQLite on native / AES-GCM IndexedDB on web)
  → strictNonSensitiveAllowlistEnforced === true  <── HARD LOCK!
       ├── ALLOWS ONLY 6 non-sensitive entities (diagnostic ping, checkpoint, prefs, checklist, notes)
       └── THROWS SECURITY_PHASE6_ALLOWLIST_LOCK on all 14 business entities
  → OutboxRepository (transactional FIFO-per-aggregate queue + idempotency key)
  → SyncCoordinator (mutex, batch 10, exp backoff 1s→5m + 25% jitter, 8 attempts)
  → HttpOutboxSyncTransport (POST /api/v1/sync/outbox/batch + X-Dairy-Id/X-Dairy-Tenant-Id/X-Center-Id)
  → MobileOfflineSyncService (server checks device, actor, center scope, idempotency receipt hash, version)
  → mobile_offline_outbox_receipts / mobile_offline_entity_versions / mobile_offline_sync_cursors
  → Per-event ACK (APPLIED | DUPLICATE | CONFLICT | REJECTED_AUTH | REJECTED_VALIDATION)
  → Local status update / reviewable offline_conflicts entry (NO blind LWW)
```

---

## 2. 5-Tier Offline Data Policy Matrix (`src/offline/offlineDataPolicy.ts`)

| Tier | Entity Types | Designed Encryption Requirement | Designed Read Cache | Designed Offline Write | Conflict Rule | Max TTL | **Actual Runtime Today (`strictNonSensitiveAllowlistEnforced = true`)** |
|---|---|---|---|---|---|---|---|
| **Tier 1: `SAFE_ENCRYPTED_STORAGE`** | `OFFLINE_DIAGNOSTIC_PING`, `SYNC_CHECKPOINT`, `PROFILE_PREFERENCE_DRAFT`, `STAFF_SHIFT_CHECKLIST_DRAFT`, `CLIENT_NOTE`, `FARMER_DRAFT_NOTE` | `false` (plaintext-safe flat allowlist, max 240 chars, PII regex scan) | Yes | Yes | `CLIENT_PREFERENCE_LAST_WRITE` | 7–30 days | **ONLY these 6 entities are allowed** (if SQLCipher/WebCrypto initializes) |
| **Tier 1 (Encrypted-only): `SAFE_ENCRYPTED_STORAGE`** | `RATE_CHART` | `true` | Yes | No | `SERVER_AUTHORITATIVE_SNAPSHOT` | 7 days | **BLOCKED** by allowlist lock + unwired |
| **Tier 2: `LIMITED_MINIMIZED_CACHE`** | `CUSTOMER_PROFILE`, `STAFF_PROFILE`, `FARMER_LEDGER`, `BONUS`, `STOCK`, `INVENTORY` | `true` (strict minimized field allowlist — strips full PII/bank/Aadhaar) | Yes | No | `SERVER_AUTHORITATIVE_SNAPSHOT` | 6–24 h | **BLOCKED** by allowlist lock + unwired |
| **Tier 3: `PROVISIONAL_OFFLINE_WRITE`** | `MILK_COLLECTION`, `RETAIL_SALE` (cash/credit only — blocks UPI/ONLINE/BANK_TRANSFER), `ADVANCE` | `true` (tagged `PROVISIONAL_OFFLINE`; explicit `KG`/`LITERS` unit required) | Yes | Yes | `MANUAL_REVIEW_REQUIRED` | 7–14 days | **BLOCKED** by allowlist lock + unwired (`OfflineBusinessOperations` unused) |
| **Tier 4: `ONLINE_ONLY`** | `BILL_PAYMENT`, `PAYMENT`, `BULK_DISPATCH` | `true` | No | No | `NOT_APPLICABLE` | 0 | **BLOCKED** (online-only on both client & server) |
| **Tier 5: `PROHIBITED_LOCAL_PERSISTENCE`** | `BIOMETRIC_DATA` | `true` | No | No | `NOT_APPLICABLE` | 0 | **STRICTLY PROHIBITED** (client & server reject `BIOMETRIC_OFFLINE_SYNC_PROHIBITED`) |

**Evidence**: `SOURCE VERIFIED` (`src/offline/offlineDataPolicy.ts:1-475`, `src/offline/security.ts:29-108`, `services/backend/src/application/services/MobileOfflineSyncService.ts:64-69,759-770`).

---

## 3. Offline Capability Matrix (Prompt 1 Categories A–D)

| Category | Functionalities | Without Internet Behavior | Page Available? | Cached Data? | Can Create Record? | SQLite / Outbox? | On Reconnect |
|---|---|---|---|---|---|---|---|
| **A. Fully Offline (Actually Permitted Today)** | Language preference (`en`/`mr`/`kn`), diagnostic ping / note / checklist drafts (API layer only — **not wired to user forms**) | Language works from `SecureStore` / `localStorage`. Drafts only if invoked via adapter/tests. | Language toggle yes; draft screens **no** | Locale yes | Locale only (no UI for the 6 draft entities) | `SecureStore`/`localStorage` for locale; SQLite allowlist only | Locale stays local; outbox (if populated) syncs via `SyncCoordinator` |
| **B. Read-Only Cached Operations** | Currently loaded TanStack Query screens (in-memory only — lost on app kill!), Farmer/Staff dashboards while app stays open | Stale in-memory query cache stays visible until GC/restart; pull-to-refresh fails cleanly | Yes (if already authenticated) | **Memory only** (no persistent SQLite cache wired) | No | **No** | React Query `refetchOnReconnect` refreshes |
| **C. Draft Operations That Sync Later** | `MILK_COLLECTION`, `RETAIL_SALE`, `ADVANCE` (`OfflineBusinessOperations.ts`) | **NOT active in production UI** — currently fails closed online-only (`OfflineSensitiveNoticeBanner`) | Screen opens, writes blocked offline | No | **No** (throws `SECURITY_PHASE6_ALLOWLIST_LOCK` even if called) | Code exists in `src/offline/`, **not wired** | Would post to `POST /api/v1/sync/outbox/batch` once lock lifted & wired |
| **D. Server-Confirmed / Online-Only Operations** | Auth/OTP, Dairy selection, Registration, Face enrollment/update, Device register/revoke/recovery, Farmer/Staff Bills, Payments, Payout batches, Bulk dispatch, Buyer checkout/orders/subscriptions/addresses, Support tickets, Rate chart publish/OCR, Account deletion | Fails closed; displays offline notice/error banner; never falsely shows completed | Yes (some show offline banner) | No authoritative write cache | **No** | **No** | Requires manual retry once online |

---

## 4. Connectivity Detection (`ConnectivityMonitor.ts` & `useStaffConnectivity.ts`)

| Aspect | Actual Implementation | Risk / Gap | Evidence |
|---|---|---|---|
| **Native network package** | **`@react-native-community/netinfo` is NOT installed** (`package.json`) | On native React Native where `navigator.onLine` may be `undefined`, `ConnectivityMonitor` defaults to **`online = true`**! | `SOURCE VERIFIED` |
| **Platform listeners** | Web: `window` `online`, `offline`, `focus` events. Native: React Native `AppState` `'active'` event | Does **not** fire proactively when Wi-Fi/cellular drops mid-screen; relies on HTTP transport status `0` or explicit ping failure | `SOURCE VERIFIED` (`ConnectivityMonitor.ts`) |
| **Staff connectivity pill** | `useStaffConnectivity.ts` polls `/health/live` to show `ONLINE` (+ latency ms) / `OFFLINE` / `CHECKING` | Accurate for Staff header, but separate from `ConnectivityMonitor` used by `SyncCoordinator` | `SOURCE VERIFIED` |

---

## 5. `SyncCoordinator` Engine Parameters & Failure Handling

Source: `apps/dfarm-customer-app/src/offline/SyncCoordinator.ts` (L34–918), `HttpOutboxSyncTransport.ts`, `OutboxRepository.ts`.

### 5.1 Engine Configuration Defaults
| Parameter | Default Value | Hard Bounds / Notes |
|---|---|---|
| `batchSize` | `10` | Clamped `1..50` (matches server max 50 events/batch) |
| `maxBatchesPerPass` | `10` | Max 100 events processed per sync pass |
| `requestTimeoutMs` | `15000` ms | Uses `AbortController` |
| `baseBackoffMs` | `1000` ms | Exponential: `base * 2^(attempt - 1)` |
| `maxBackoffMs` | `300000` ms (5 min) | Capped |
| `jitterRatio` | `0.25` (up to +25%) | Random jitter added via `randomFn()` |
| `maxAttempts` | `8` | Applied to 429/5xx (`!isNetworkOrTimeout && attemptCount >= maxAttempts`); network/`status=0`/408/504 keep retrying |
| `syncedRetentionMs` | `7 days` (`604,800,000` ms) | `DEFAULT_SYNCED_RETENTION_MS` (`OutboxRepository.ts:44`) |
| Concurrency guard | Single-worker mutex | Prevents parallel batch flushes |
| Ordering | FIFO per `(organizationId, actorType, actorId, aggregateType, aggregateId, sequenceNumber)` | Enforced by SQLite UNIQUE + `claimDispatchableBatch` |
| Logout / Context Switch | Outbox **preserved** (never deleted) | `doesOutboxEventMatchContext()` isolates events strictly to matching org/actor/center/device |

### 5.2 HTTP Response Classification Matrix (`SyncCoordinator.ts:444-815`)
| HTTP / ACK Outcome | Event Status Transition | Retry? | Conflict Record? | Metadata / UI State |
|---|---|---|---|---|
| `0` / `408` / `504` / Abort timeout | Stays `PENDING` (`TIMEOUT` / `NETWORK_UNAVAILABLE`) | Yes (unbounded backoff) | No | `OFFLINE` (on `0`) or `BACKOFF` |
| `429` Rate Limit | `PENDING` (or `QUARANTINED` at `attempt >= 8`) | Yes (respects `Retry-After`, clamped ≤ 1 h) | No | `BACKOFF` |
| `5xx` Server Error | `PENDING` (or `QUARANTINED` at `attempt >= 8`) | Yes (exp backoff + jitter) | No | `BACKOFF` / `ERROR` |
| `401` Unauthorized | Sync halted (`PAUSED_AUTH`); event preserved | Resumes after re-auth | No | `PAUSED_AUTH` |
| `403` Forbidden | `REJECTED_AUTH` | No | Yes (conflict row created) | Error / conflict |
| `409` Conflict | `CONFLICT` | No (requires human review on sensitive entities) | Yes (stores server snapshot) | `openConflicts` incremented |
| `422` Validation Error | `REJECTED_VALIDATION` | No | No | Needs manual correction |
| `200` with missing per-event ACK | **Never marks synced!** Resets `PENDING` | Yes (exp backoff) | No | Safe idempotent retry |
| `200` with `APPLIED` / `DUPLICATE` | `SYNCED` (+ `retentionUntil = now + 7d`) | No | No | `IDLE` |

### 5.3 Server Outbox Endpoint (`services/backend/src/application/services/MobileOfflineSyncService.ts`)
- `POST /api/v1/sync/outbox/batch` (`authenticate`, max 50 events/batch).
- `GET /api/v1/sync/outbox/status?deviceId=...`.
- Header scope: `X-Dairy-Id`, `X-Dairy-Tenant-Id`, `X-Center-Id` (`HttpOutboxSyncTransport.ts`).
- Server checks: forbids `SUPER_ADMIN`/`PLATFORM_OPERATOR`, `BIOMETRIC_DATA`, `BILL_PAYMENT`/`PAYMENT`/`BULK_DISPATCH`, revoked `global_mobile_app_devices`, cross-tenant/center spoofing, and online/UPI claims on offline `RETAIL_SALE`.
- Idempotency: unique `(organization_id, idempotency_key)` in tenant `mobile_offline_outbox_receipts` with SHA-256 `request_hash`. Same key + same hash → `DUPLICATE`; same key + different hash → `CONFLICT` (`IDEMPOTENCY_PAYLOAD_MISMATCH`).
- Version conflict: `mobile_offline_entity_versions` triggers `SERVER_DELETED`, `CONCURRENT_DEVICE_UPDATE`, `STALE_VERSION`, or `RATE_OR_MEASUREMENT_CHANGED` (center unit mismatch on `MILK_COLLECTION`).

---

## 6. Realtime Sync Channels (Online Mode)

| Portal | Hook | Endpoint | Web Transport | Native Transport | Polling Fallback | Evidence |
|---|---|---|---|---|---|---|
| **Farmer `(main)`** | `useCustomerRealtimeSync.ts` | `/api/v1/customers/events` | `EventSource` using ticket from `POST /customers/events/ticket` | Streaming `XMLHttpRequest` | **8 s** | `SOURCE VERIFIED` |
| **Staff `(staff)`** | `useStaffRealtimeSync.ts` | `/api/v1/dairy-admin/events` | `EventSource` using ticket from `POST /dairy-admin/events/ticket` | Streaming `XMLHttpRequest` | **30 s** | `SOURCE VERIFIED` |
| **Buyer `(buyer)`** | None | None | N/A | N/A | Manual pull-to-refresh / screen focus only | `SOURCE VERIFIED` (gap) |

---

## 7. Critical Gaps in Offline & Sync Architecture

1. **Allowlist lock hardcoded `true`** across all 4 adapters + `SyncStatusService` — zero business offline caching/writes operate at runtime.
2. **`OfflineBusinessOperations` is dead/unwired in UI** — never imported by `MilkCollectionModuleView`, `RetailDispatchModuleView`, or `AdvancesModuleView`.
3. **No manual "Sync Now" UI button** — `triggerManualOfflineSync` in `useOfflineSyncCoordinator.ts` has zero UI callers.
4. **No Outbox / Conflict Review UI** — no screen lists pending outbox events, retry counts, quarantined items, or `offline_conflicts` for manual human resolution.
5. **No `@react-native-community/netinfo`** — native offline detection lags until an HTTP request fails.
6. **App background/restart persistence untested on real Android** — `SQLiteStorageAdapter.native.ts` and `HttpOutboxSyncTransport.ts` have 0 unit tests and 0 Android runtime tests.
7. **Buyer cart/favorites lack SQLite/native persistence** — `buyerCartStore` only persists to Web `localStorage`; `buyerFavoritesStore` is memory-only everywhere.
8. **Legacy PWA Kiosk Sync separation** — `/api/v1/sync/bulk` (max 100 txns) and `/api/v1/sync/push|pull` (`authenticateDevice`, HS256 offline lease tokens `DFARM-OFFLINE-SESSION-AUTH`) are for kiosk/collection hardware, **not** wired to `dfarm-customer-app`.
