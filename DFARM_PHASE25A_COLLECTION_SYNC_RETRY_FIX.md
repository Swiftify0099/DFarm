# DFARM – PHASE 25A: COLLECTION APP SYNC RETRY & ERROR CLASSIFICATION FIX (`P24-COL-002`)

**Priority:** P0  
**Files Modified:**
- `apps/dfarm-collection-app/src/services/sync-engine.ts`
- `apps/dfarm-collection-app/src/services/local-storage.ts`

**Tests Added:** `apps/dfarm-collection-app/src/test/phase25-face-throttle-and-sync-retry.test.tsx`  
**Classification:** **`SOURCE VERIFIED` / `TEST VERIFIED`** (`Real Chromium IndexedDB + Android PWA runtime`: **`NOT VERIFIED`**)

---

## 1. Root Cause Analysis

1. `DEFAULT_CONFIG.maxRetries` (`10`) was declared in `sync-engine.ts` but never enforced in batch network failures, unmapped server response handling, or item-level `RETRYABLE` responses.
2. Generic HTTP `403` errors (where `errorCode !== 'DEVICE_BLOCKED'`) fell through into Case 4 retryable backoff and retried indefinitely every 1–30s.
3. Permanent 4xx errors (`400`, `409`, `422`, etc.) also fell through into infinite retryable backoff.
4. Multiple `RETRYABLE` items in one batch called `scheduleNextRetry()` in a loop, overwriting the timer with the last item's delay instead of the earliest delay.
5. `localDB.markTransactionRejected()` did not support passing a terminal `retryCount` without double-incrementing, and there was no dedicated auditable manual-retry method for `MANUAL_REVIEW` / `REJECTED` records.

---

## 2. Queue Error Classification Matrix (Implemented)

| Failure / Status | Resulting State | Auto-Retry? | Data Preservation |
| --- | --- | --- | --- |
| HTTP `401` | `AUTH_REQUIRED` (sync paused) | **No** (waits for re-auth) | Full payload & `idempotencyKey` preserved |
| HTTP `403` + `DEVICE_BLOCKED` | `DEVICE_BLOCKED` | **Never** | Full payload preserved for admin audit |
| HTTP `403` + `OFFLINE_DEVICE_AUTH_REQUIRED` | `DEVICE_AUTH_REQUIRED` | **No** (waits for verified station login) | Full payload & original offline lease preserved |
| Generic HTTP `403` (other codes) | `MANUAL_REVIEW` (sync `PAUSED`) | **No** | Full payload, error code & message preserved |
| Permanent `4xx` (`400`, `404`, `405`, `409` non-transient, `410`, `412`, `422`, etc.) | `MANUAL_REVIEW` (sync `PAUSED`) | **No** | Full payload, error code & message preserved |
| HTTP `413` | Batch split; single item → `MANUAL_REVIEW` (`PAYLOAD_TOO_LARGE`) | **No** (for single item) | Preserved |
| HTTP `429` | `RETRYABLE` (until `maxRetries`) → `MANUAL_REVIEW` (`MAX_RETRIES_EXCEEDED`) | Yes, honors `Retry-After` + `0–20%` positive jitter | Never shortened below `Retry-After`; preserved |
| HTTP `408`, `425`, `5xx`, network error (`0`) | `RETRYABLE` (until `maxRetries`) → `MANUAL_REVIEW` (`MAX_RETRIES_EXCEEDED`) | Yes, bounded exponential backoff (`1s–30s ±20%`) | Preserved; `retryCount` incremented once per attempt |
| Missing response mapping (`!res`) | `RETRYABLE` (until `maxRetries`) → `MANUAL_REVIEW` (`MAX_RETRIES_EXCEEDED`) | Yes, bounded | Never marked `SYNCED` without server confirmation |
| Item `res.status === 'RETRYABLE'` | `RETRYABLE` (until `maxRetries`) → `MANUAL_REVIEW` (`MAX_RETRIES_EXCEEDED`) | Yes, honors `retryAfter` + jitter | Preserved |
| Persisted `RETRYABLE` already at `retryCount >= maxRetries` on restart | Moved straight to `MANUAL_REVIEW` (`MAX_RETRIES_EXCEEDED`) | **No** (0 extra network calls) | Preserved |
| Pre-flight `/server-time` HTTP `403` (non-`DEVICE_BLOCKED`) | Engine state `PAUSED` | **No** | Preserved |

---

## 3. Additional Fixes

- **Unified `handleRetryableItemFailure()`** enforces `maxRetries` consistently across all 3 retryable paths without double-incrementing `retryCount`.
- **Single earliest retry timer per batch** in `processBatch()` instead of overwriting per item.
- **`PAUSED` loop guard** in `executeSyncCycle()` prevents further batch/sales calls or persisted retry scheduling after a permanent `403` / `4xx` pause.
- **Auditable manual recovery path:**
  - `localDB.requeueManualReviewTransactions({ clientIntakeUuids, requestedBy, reason, dairyId })`
  - `syncEngine.retryManualReviewItems(clientIntakeUuids, { requestedBy, reason })`
  - Strictly refuses `SYNCED`, `RESOLVED`, `DEVICE_BLOCKED`, `AUTH_REQUIRED`, and `DEVICE_AUTH_REQUIRED`.
  - Resets `retryCount = 0` and clears `nextRetryAt`/`nextAttemptAt`, preserves exact `clientIntakeUuid`, `idempotencyKey`, `offlineAuthorizationToken`, and all measurements, and appends an auditable `manualRetryHistory` entry.
- **No deletion / no silent discard:** `cleanupSyncedTransactions` continues to purge only `SYNCED_CLOUD` records past retention.

---

## 4. Verification Summary

- `npm run build --prefix apps/dfarm-collection-app`: **PASS** (exit `0`).
- `phase25-face-throttle-and-sync-retry.test.tsx` (`P24-COL-002` tests): **7/7 PASS** (`401`, `403 DEVICE_BLOCKED`, generic `403`, `400`/`409`/`422`, `429 Retry-After` jitter bounds, `503` maxRetries=10 with zero 11th call, restart at `retryCount=10`, manual recovery + `REPLAYED` lost-ACK recovery, unmapped + item-level `RETRYABLE` maxRetries).
- Existing Collection App regression suites (`request-storm-regression`, `pwa-sync-and-network`, `auth-401-recovery`, `biometrics-keystore`, `audit-problems-1-to-4-kiosk`, `category-measurement-rate-parity`, `phase1-to-5-collection-ui`, `stale-shift-closure`, `pwa-safe-auto-update`, `proxy-resilience-dedupe`, `rate-axes-mismatch-settings`, `master-measurement-pricing-shift`): **PASS**.
