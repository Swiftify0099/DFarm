# DFARM – PHASE 25A & 25B: BUILD, TYPECHECK & REGRESSION TEST REPORT

**Repository:** `Swiftify0099/DFarm`  
**Branch:** `fix/category-aware-milk-measurement-parity`  
**Pre-Change HEAD:** `ec4f4bf03f9fa49c7cc2f9591a4fcb3ea679d070` (clean working tree, synced with `origin/main`, `0` ahead / `0` behind)  
**Uncommitted Safety:** Zero commits, zero pushes, zero deploys, zero branch switches.

---

## 1. Build & Typecheck Results

| Package / App | Command | Exit Code | Status |
| --- | --- | ---: | --- |
| `@dfarm/database` | `npm run build --prefix packages/database` | `0` | **PASS** |
| `@dfarm/backend` | `npm run build --prefix services/backend` | `0` | **PASS** |
| `apps/dfarm-customer-app` | `npm run typecheck --prefix apps/dfarm-customer-app` | `0` | **PASS** |
| `apps/dfarm-collection-app` | `npm run build --prefix apps/dfarm-collection-app` (`tsc -b && vite build`) | `0` | **PASS** (2240 modules transformed in 2.78s) |
| `apps/dfarm-dairy-admin` | Untouched (`git status -s apps/dfarm-dairy-admin` empty) | N/A | **NOT CHANGED** |
| `apps/dfarm-super-admin` | Untouched (`git status -s apps/dfarm-super-admin` empty) | N/A | **NOT CHANGED** |

---

## 2. Customer App Jest Results (`apps/dfarm-customer-app`)

| Run | Test Suites | Passed | Failed | Skipped | Exit Code | Notes |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Regression batch (`src/test/mobile-category-measurement-parity.test.tsx`, `phase6-business-operations.test.tsx`, `phase23-checkout-and-animation.test.ts`, `member-home-collection-redesign.test.tsx`, `phase4-6-localization-parity.test.ts`, `d4-offline-policy-and-sync.test.ts`, `auth-401-refresh.test.ts`) | 7/7 existing regression suites | **53** | **0** | **0** | `0` (for those 7 suites) | Ran alongside initial Phase 25 draft (`phase25-refetch-loop-and-sse-polling.test.tsx` before mock fixes); includes `mobile-category-measurement-parity.test.tsx` Test 18 PASS |
| Phase 25A suite (`npx jest --config jest.config.cjs src/test/phase25-refetch-loop-and-sse-polling.test.tsx`) | 1/1 (`phase25-refetch-loop-and-sse-polling.test.tsx`) | **5** | **0** | **0** | `0` | Re-run after `useCustomerRealtimeSync` non-starvation timer fix + full `tsc --noEmit` exit `0` |

**Combined Customer App Unique Verified Tests:** **8/8 suites, 58 passed, 0 failed, 0 skipped.**

---

## 3. Collection App Vitest Results (`apps/dfarm-collection-app`)

| Run | Test Suites | Passed | Failed | Skipped | Exit Code | Notes |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Regression batch (`biometrics-keystore.test.ts`, `pwa-sync-and-network.test.ts`, `request-storm-regression.test.tsx`, `auth-401-recovery.test.tsx`, `audit-problems-1-to-4-kiosk.test.tsx`, `category-measurement-rate-parity.test.tsx`, `phase1-to-5-collection-ui.test.tsx`) | 7/7 existing suites | **28** | **0** | **0** | `0` (for those 7 suites) | `phase25-face-throttle-and-sync-retry.test.tsx` had 1 test-timer assertion (`7` vs `10`) fixed and re-run below |
| Phase 25A + remaining suites (`phase25-face-throttle-and-sync-retry.test.tsx`, `stale-shift-closure.test.tsx`, `pwa-safe-auto-update.test.ts`, `proxy-resilience-dedupe.test.ts`, `rate-axes-mismatch-settings.test.tsx`, `master-measurement-pricing-shift.test.tsx`) | 6/6 suites | **34** | **0** | **0** | `0` | Includes **11/11** Phase 25A tests (4 `P24-COL-001` + 7 `P24-COL-002`) |

**Combined Collection App Unique Verified Tests:** **13/13 suites, 62 passed, 0 failed, 0 skipped.**

---

## 4. Backend `node --test` Results (`services/backend`)

All backend tests ran with explicit offline test env vars (`NODE_ENV=test`, local placeholder Supabase env vars — **zero** live Supabase traffic, **zero** production traffic).

| Suite / File | Tests Passed | Failed | Cancelled / Timed Out | Status |
| --- | ---: | ---: | ---: | --- |
| `phase25-backend-optimizations.test.mjs` | **10** | 0 | 0 | **PASS** (Batch 1, exit `0`) |
| `shift-scheduler-and-golden-pricing.test.mjs` | **3** | 0 | 0 | **PASS** (Batch 1, exit `0`) |
| `phase23-1-checkout-rollback-and-runtime.test.mjs` | **7** | 0 | 0 | **PASS** (Batch 1, exit `0`) |
| `phase23-2-concurrency-compensation-reconciliation.test.mjs` | **12** | 0 | 0 | **PASS** (Batch 1, exit `0`, incl. `091` manifest check) |
| `phase23-4-checkout-root-cause.test.mjs` + `phase23-5-address-checkout-integration.test.mjs` + `phase23-checkout-and-payments.test.mjs` | **5** | 0 | 0 | **PASS** (Batch 1 total: `37/37` passed, exit `0`) |
| `buyer-admin-menu-and-scheduler-audit.test.mjs` | **2** | 0 | 0 | **PASS** (earlier run `task-171`) |
| `d1-tenant-isolation-regression.test.mjs` | **3** | 0 | 0 | **PASS** (earlier run `task-171`) |
| `d7-schedulers-and-notifications.test.mjs` | **3** | 0 | 0 | **PASS** (Batch 2b, `task-229`) |
| `prompt5-orders-payments-subscriptions.test.mjs` | **3** | 0 | 0 | **PASS** (Batch 2b, `task-229`) |
| `shift-automation-ledger-feed.test.mjs` | **3** | 0 | 0 | **PASS** (Batch 2b, `task-229`) |
| `phase5-offline-outbox-idempotency.test.mjs` | **5** | 0 | 0 | **PASS** (`task-230`) |
| `five-farmer-one-day-reconciliation.test.mjs` | **5-farmer golden PASS** (`₹0.00` diff across all 5 farmers) | **1** | 0 | **Pre-existing unrelated failure** in `Focused Edge Cases #3` (`Legacy advance MUST be debited ONCE (3000 - 2000 = 1000): 300000 !== 100000`). Accounting/billing logic was **not** modified in Phase 25. |
| `d4-offline-outbox-sync.test.mjs` | 0 | 0 | **1** (timed out at 60s solo) | **`BLOCKED` / `TIMEOUT`** — test does not reference `RealtimeEventPublisher`, `BuyerOrderService`, or schedulers; hung during `pg-mem` execution and was not altered in Phase 25. |

*(Batch 2b exact summary from `task-229`: `# tests 18, # pass 17, # fail 1`; outbox batch `task-230`: `phase5` 5/5 PASS + `d4` timeout; Batch 1 exact summary from `task-217`: `# tests 37, # pass 37, # fail 0`.)*

---

## 5. Honest Gaps & Blocked Checks

- **Real PostgreSQL 17 staging tests:** **`BLOCKED`** (see `DFARM_PHASE25B_POSTGRES_STAGING_VERIFICATION.md`).
- **Real Android / emulator runtime verification (Customer App `MilkCollectionModuleView`, SSE XHR, Collection App webcam/face recognition, real IndexedDB across restarts):** **`NOT VERIFIED`** (`adb devices` empty / no emulator / no device).
- **Real HTTP HAR / p50 / p95 runtime benchmarks against local staging backend:** **`NOT VERIFIED`**.
