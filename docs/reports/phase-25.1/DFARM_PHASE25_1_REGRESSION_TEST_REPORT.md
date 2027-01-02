# DFARM Phase 25.1 — Regression Test & Unresolved Failures Root-Cause Report

- **Tested Commit:** `ed0fd066ff0e6e65bb1f1e5592fc7cfa8aab17af` (plus pre-existing unstaged user edits — see `DFARM_PHASE25_1_GIT_BASELINE.md`)
- **Branch:** `fix/category-aware-milk-measurement-parity`
- **All Backend Tests Used Offline Isolation:** `NODE_ENV=test`, placeholder local Supabase/DB URLs — **zero** live Supabase or production calls.

---

## 1. Build & Typecheck Verification

| Package / App | Command | Exit Code | Result | Notes |
| --- | --- | ---: | --- | --- |
| `@dfarm/database` | `npx --prefix packages/database tsc --noEmit -p packages/database/tsconfig.json` | `0` | **PASS** | Non-mutating check to preserve dirty tracked `dist/` |
| `@dfarm/backend` | `npx --prefix services/backend tsc --noEmit -p services/backend/tsconfig.json` | `0` | **PASS** | Non-mutating check to preserve dirty tracked `dist/` |
| `apps/dfarm-customer-app` | `npm run typecheck --prefix apps/dfarm-customer-app` | `0` | **PASS** | `tsc --noEmit` |
| `apps/dfarm-collection-app` | `npx --prefix apps/dfarm-collection-app tsc --noEmit -p apps/dfarm-collection-app/tsconfig.json` | `0` | **PASS** | Typecheck clean |
| `apps/dfarm-collection-app` (Vite) | `npx vite build --outDir <scratch>/col-dist --emptyOutDir` | `0` | **PASS** | `2240` modules built in `3.08s` (output isolated to scratch dir) |

---

## 2. Customer App Jest Results (`apps/dfarm-customer-app`)

**Command:** `npx jest --config jest.config.cjs --runInBand src/test/phase25-refetch-loop-and-sse-polling.test.tsx src/test/mobile-category-measurement-parity.test.tsx src/test/phase6-business-operations.test.tsx src/test/phase23-checkout-and-animation.test.ts src/test/member-home-collection-redesign.test.tsx src/test/phase4-6-localization-parity.test.ts src/test/d4-offline-policy-and-sync.test.ts src/test/auth-401-refresh.test.ts`  
**Exit Code:** `0` — **`8/8` suites, `58/58` passed, `0` failed, `0` skipped** (`23.991s`).

| Suite | Status |
| --- | --- |
| `src/test/phase25-refetch-loop-and-sse-polling.test.tsx` (5 tests) | **PASS** |
| `src/test/mobile-category-measurement-parity.test.tsx` | **PASS** |
| `src/test/phase6-business-operations.test.tsx` | **PASS** |
| `src/test/phase23-checkout-and-animation.test.ts` | **PASS** |
| `src/test/member-home-collection-redesign.test.tsx` | **PASS** |
| `src/test/phase4-6-localization-parity.test.ts` | **PASS** |
| `src/test/d4-offline-policy-and-sync.test.ts` | **PASS** |
| `src/test/auth-401-refresh.test.ts` | **PASS** |

*Android / real-browser runtime verification:* **`NOT_VERIFIED`**.

---

## 3. Collection App Vitest Results (`apps/dfarm-collection-app`)

**Command:** `npx vitest run <13 test files>`  
**Exit Code:** `0` — **`13/13` files, `60/60` passed, `0` failed, `0` skipped** (`30.68s`).

| Suite | Tests | Status |
| --- | ---: | --- |
| `src/test/phase25-face-throttle-and-sync-retry.test.tsx` | 13 | **PASS** |
| `src/test/pwa-safe-auto-update.test.ts` | 11 | **PASS** |
| `src/test/request-storm-regression.test.tsx` | 7 | **PASS** |
| `src/test/phase1-to-5-collection-ui.test.tsx` | 6 | **PASS** |
| `src/test/category-measurement-rate-parity.test.tsx` | 5 | **PASS** |
| `src/test/master-measurement-pricing-shift.test.tsx` | 4 | **PASS** |
| `src/test/pwa-sync-and-network.test.ts` | 3 | **PASS** |
| `src/test/proxy-resilience-dedupe.test.ts` | 3 | **PASS** |
| `src/test/auth-401-recovery.test.tsx` | 2 | **PASS** |
| `src/test/audit-problems-1-to-4-kiosk.test.tsx` | 2 | **PASS** |
| `src/test/stale-shift-closure.test.tsx` | 2 | **PASS** |
| `src/test/biometrics-keystore.test.ts` | 1 | **PASS** |
| `src/test/rate-axes-mismatch-settings.test.tsx` | 1 | **PASS** |
| **Total** | **60** | **13/13 PASS** |

*(Discrepancy noted: Phase 25A report claimed `62` tests across these 13 files; live Vitest execution confirmed **`60`**.)*  
*Android camera / physical webcam / real IndexedDB across restarts:* **`NOT_VERIFIED`**.

---

## 4. Backend `node --test` Results (`services/backend/tests/`)

Initial parallel batch (13 files at default concurrency, `--test-timeout=60000`) exited `1` with `37` passed and `5` CPU-contention timeouts (`60s`). Re-running those 5 files with `--test-concurrency=2 --test-timeout=120000` passed **`27/27`** (exit `0`). Combined unique results across all 15 files tested:

| File | Pass | Fail | Timeout/Cancel | Exit | Source Run |
| --- | ---: | ---: | ---: | ---: | --- |
| `phase25-backend-optimizations.test.mjs` | 10 | 0 | 0 | `0` | Batch 1 |
| `shift-scheduler-and-golden-pricing.test.mjs` | 3 | 0 | 0 | `0` | Batch 1 |
| `d7-schedulers-and-notifications.test.mjs` | 3 | 0 | 0 | `0` | Batch 1 |
| `buyer-admin-menu-and-scheduler-audit.test.mjs` | 2 | 0 | 0 | `0` | Batch 1 |
| `d1-tenant-isolation-regression.test.mjs` | 3 | 0 | 0 | `0` | Batch 1 |
| `phase23-4-checkout-root-cause.test.mjs` | 2 | 0 | 0 | `0` | Batch 1 |
| `phase23-5-address-checkout-integration.test.mjs` | 1 | 0 | 0 | `0` | Batch 1 |
| `phase5-offline-outbox-idempotency.test.mjs` | 5 | 0 | 0 | `0` | Batch 1 |
| `phase23-1-checkout-rollback-and-runtime.test.mjs` | 7 | 0 | 0 | `0` | Retry (`concurrency=2`) |
| `phase23-2-concurrency-compensation-reconciliation.test.mjs` | 12 | 0 | 0 | `0` | Retry (`concurrency=2`) |
| `phase23-checkout-and-payments.test.mjs` | 2 | 0 | 0 | `0` | Retry (`concurrency=2`) |
| `prompt5-orders-payments-subscriptions.test.mjs` | 3 | 0 | 0 | `0` | Retry (`concurrency=2`) |
| `shift-automation-ledger-feed.test.mjs` | 3 | 0 | 0 | `0` | Retry (`concurrency=2`) |
| `five-farmer-one-day-reconciliation.test.mjs` | **8** | **1** | 0 | **`1`** | Solo (`60s` timeout) |
| `d4-offline-outbox-sync.test.mjs` | **0** | 0 | **1** | **`1`** | Solo (`15s` timeout) |
| **Unique Totals (15 files)** | **64** | **1** | **1** | — | — |

*(Note: `five-farmer-one-day-reconciliation.test.mjs` initially ran with `--test-timeout=30000` and cancelled subtest 5; re-running with `--test-timeout=60000` completed all 9 tests with `8 pass, 1 fail, 0 cancelled`.)*

---

## 5. Root Cause A: `five-farmer-one-day-reconciliation.test.mjs` (`300000 !== 100000`)

- **Classification:** **Test fixture wall-clock date coupling bug** (NOT an accounting regression; NOT caused by Phase 25).
- **Exact Failing Assertion:** `services/backend/tests/five-farmer-one-day-reconciliation.test.mjs:975`:
  `Legacy advance MUST be debited ONCE (3000 - 2000 = 1000), never double-debited: 300000 !== 100000`
- **Root Cause:**
  1. The test was committed on `2027-01-01` (`e7c3dafa`) and hardcodes `businessDate: '2027-01-01'` and bill period `periodStart: '2027-01-01', periodEnd: '2027-01-01'`.
  2. `AdvanceService.ts:1161` stamps legacy advance `CUSTOMER_ADVANCE_DEBIT` rows with SQL **`NOW()`**.
  3. On `2027-01-02` (today), `disburse` writes `created_at = 2027-01-02T07:13:02.521Z` (`advance_date = 2027-01-02`), which falls **after** `periodEnd = 2027-01-01`.
- **Empirical Proof Executed:**
  ```text
  NOW_UTC: 2027-01-02T07:13:02.591Z
  LEDGER_TXNS: [{"transaction_type":"CUSTOMER_ADVANCE_DEBIT","direction":"DEBIT","amount":2000,"balance_after":-2000,"created_at":"2027-01-02T07:13:02.521Z"}]
  ADVANCES: [{"accounting_mode":"LEGACY_FULL_PRINCIPAL_DEBIT","advance_date":"2027-01-02T00:00:00.000Z","status":"ACTIVE","outstanding_amount":2000,"disbursed_at":"2027-01-02T07:13:02.546Z"}]
  2027-01-01 closingBalancePaise: 0 otherDebitsPaise: 0
  2027-01-02 closingBalancePaise: -200000 otherDebitsPaise: 0
  ```
- **Five Golden Farmers Status:** All 5 farmers (`QA-FARMER-001` through `QA-FARMER-005`) reconciled with **`₹0.00` difference** (`PASS`).
- **Accounting Code Touched:** **NO** — canonical accounting logic is correct and untouched.
- **Recommended Follow-Up Fix (outside Phase 25.1):** Use today's IST date (or freeze the test clock to `2027-01-01`) inside the legacy advance subtest fixture in `five-farmer-one-day-reconciliation.test.mjs:965-975`.

---

## 6. Root Cause B: `d4-offline-outbox-sync.test.mjs` (60s Timeout)

- **Classification:** **Pre-existing real runtime self-deadlock defect** (introduced in commit `97085676` on `2026-12-27`, NOT Phase 25).
- **Exact Deadlock Trace Captured:**
  ```text
  [+9003ms] sending POST /api/v1/sync/outbox/batch
  [TDB.withTx enter tdepth=1]
  [tx.query exit  tdepth=1] SELECT * FROM mobile_offline_outbox_receipts ...
  [tx.query exit  tdepth=1] INSERT INTO mobile_offline_outbox_receipts ...
  [tx.query exit  tdepth=1] SELECT * FROM mobile_offline_entity_versions ...
  [tx.query exit  tdepth=1] SELECT cs.weight_measurement_unit FROM center_settings cs ...
  [TDB.query enter tdepth=1] SELECT * FROM dairy_measurement_configs WHERE organization_id ...
  TRACE_TIMEOUT
  ```
- **Exact Root Cause & File/Lines:**
  1. `services/backend/src/application/services/MobileOfflineSyncService.ts:1002` opens `tenantDb.withTransaction(async (txDb) => { ... })`, acquiring `tenantDb`'s non-reentrant `txMutex` (`services/backend/src/infrastructure/database/TenantDatabaseManager.ts:2700-2709, 2799`).
  2. Inside that open transaction, `MobileOfflineSyncService.ts:1294` calls `RateService.calculateRate(...)` without passing `txDb`.
  3. `services/backend/src/modules/rates/rate.service.ts:1183, 1187` calls `dairyMeasurementConfigService.getActiveConfig(organizationId, centerId)` and `getTenantRateDb(organizationId)`, which invoke `tenantDb.query(...)` (`TenantDatabaseManager.ts:2791`) instead of `txDb.query(...)`.
  4. In `pg-mem`, `tenantDb.query(...)` blocks permanently waiting on `txMutex` already held by the outer `withTransaction()`.
  5. **Real PostgreSQL Risk:** Checking out a second pooled connection inside an open transaction causes pool-exhaustion deadlocks under concurrency (`pool.max` concurrent requests each holding 1 connection and waiting for a 2nd), reads outside the transaction snapshot, and bypasses `txDb`'s transaction-local RLS context.
- **Why `phase5-offline-outbox-idempotency.test.mjs` Still Passed:** Its `MILK_COLLECTION` fixture supplies a non-zero `appliedRatePerUnit` or non-rate-lookup path, bypassing line `1294` (`hasValidProvidedRate` branch).
- **Recommended Follow-Up Fix (outside Phase 25.1):** Either compute `RateService.calculateRate()` **before** entering `tenantDb.withTransaction()`, or thread `txDb` through `RateService.calculateRate()` and `dairyMeasurementConfigService.getActiveConfig()`. Do **not** increase the test timeout.
