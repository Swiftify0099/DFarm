# DFarm Customer Mobile App — Regression Test Report (Prompt 5)

> **Date**: `2026-12-31` | **Branch**: `fix/category-aware-milk-measurement-parity` | **Base Commit**: `4e442b222145177eef9f2469b0224e90670b41c0`

## 1. Exact Test & Build Command Results

| Layer | Exact Command | Executed | Exit | Passed | Failed | Skipped | Classification |
|---|---|---|---|---:|---:|---:|---|
| Mobile TypeScript | `apps/dfarm-customer-app`: `npm run typecheck` (`tsc --noEmit`) | Yes | `0` | N/A | `0` | `0` | **`PASS`** |
| Mobile Jest (Full) | `apps/dfarm-customer-app`: `npx jest --maxWorkers=2 --json --outputFile=../../docs/customer-app/manual-qa-handbook/evidence/prompt5/jest-results.json` | Yes | `0` | **`42/42` suites (`215/215` tests)** | `0` | `0` | **`PASS`** *(up from `37/41`, `180/180`!)* |
| Backend Build | `services/backend`: `npm run build` (`tsc`) | Yes | `0` | N/A | `0` | `0` | **`PASS`** |
| Backend `pg-mem` Regression (15 suites) | `node --test services/backend/tests/<suite>` (from repo root) | Yes | `0` (all `# fail 0`) | **`15/15` suites (`76/76` tests)** | `0` | `0` | **`PASS`** |
| SQLite Engine (P3 reused) | `node:sqlite` + `SyncCoordinator` harness (`evidence/prompt3/p3-harness-results.json`) | Reused | `0` | **`18/18` checks** | `0` | `0` | **`PASS`** |
| Android APK Build | Not re-run (no signing credential auth; no runnable AVD) | No | N/A | `0` | `0` | N/A | **`NOT RUN` / `BLOCKED`** |
| Android Native E2E (Maestro) | Blocked (`adb devices -l` = `0`; `15.5 GB` AVD > `7.35 GB` host RAM) | No | N/A | `0` | `0` | N/A | **`BLOCKED`** (`BUG-P2-005`) |
| `d4-offline-outbox-sync.test.mjs` | Not re-run (timed out at 90s in Prompt 3) | No | N/A | `0` | `0` | N/A | **`NOT RUN` (needs profiling)** |

## 2. All 15 Executed Backend `pg-mem` Regression Suites (`76/76` PASS, `0` FAIL)

| Suite | Tests | Pass | Fail | Skipped | Status |
|---|---:|---:|---:|---:|---|
| `prompt5-account-deletion-buyer-device.test.mjs` **(NEW `SEC-002`)** | 1 | 1 | 0 | 0 | **`PASS`** |
| `account-deletion-compliance.test.mjs` | 9 | 9 | 0 | 0 | **`PASS`** |
| `milk-buyer-identity-and-auth.test.mjs` | 6 | 6 | 0 | 0 | **`PASS`** |
| `unified-auth-and-device-security.test.mjs` | 7 | 7 | 0 | 0 | **`PASS`** |
| `prompt2-shop-config-and-buyer-registration.test.mjs` | 4 | 4 | 0 | 0 | **`PASS`** |
| `prompt3-stores-and-catalog.test.mjs` | 3 | 3 | 0 | 0 | **`PASS`** |
| `prompt4-buyer-catalog-and-addresses.test.mjs` | 3 | 3 | 0 | 0 | **`PASS`** |
| `prompt5-orders-payments-subscriptions.test.mjs` | 3 | 3 | 0 | 0 | **`PASS`** |
| `d1-tenant-isolation-regression.test.mjs` | 3 | 3 | 0 | 0 | **`PASS`** |
| `phase4-5-security-remediation.test.mjs` | 9 | 9 | 0 | 0 | **`PASS`** |
| `global-401-auth-regression.test.mjs` | 7 | 7 | 0 | 0 | **`PASS`** |
| `phase4-4-2-center-isolation.test.mjs` | 8 | 8 | 0 | 0 | **`PASS`** |
| `phase5-offline-outbox-idempotency.test.mjs` | 5 | 5 | 0 | 0 | **`PASS`** |
| `offline-sync-provisional-rfid-ledger.test.mjs` | 4 | 4 | 0 | 0 | **`PASS`** |
| `phase8-reports-exports-security.test.mjs` | 4 | 4 | 0 | 0 | **`PASS`** |
| **TOTAL** | **76** | **76** | **0** | **0** | **`PASS`** |

## 3. Mandatory Business-Rule Protection Verification (§20)
1. **Customer/Farmer & Buyer data isolation**: `PASS` (`milk-buyer-identity-and-auth` `6/6`, `phase4-5` `9/9`, `global-401` `7/7`, `phase8` `4/4`).
2. **Tenant & center boundaries enforced on backend**: `PASS` (`d1` `3/3`, `phase4-4-2` `8/8`).
3. **Fresh milk independent of `hasOwnShop`**: `PASS` (`prompt2` `4/4`, `prompt3` `3/3`, `prompt4` `3/3`, `prompt5-orders` `3/3`, mobile `buyer-ui-rules-and-helpers.test.ts` PASS).
4. **Device limit & dual-role account deletion (`SEC-002`)**: `PASS` (`unified-auth-and-device-security` `7/7`, `prompt5-account-deletion-buyer-device` `1/1`, `account-deletion-compliance` `9/9`).
5. **Offline idempotency & duplicate prevention**: `PASS` (`phase5-offline-outbox-idempotency` `5/5`, `offline-sync-provisional-rfid-ledger` `4/4`, P3 `node:sqlite` `18/18`).
6. **Trilingual `en`/`mr`/`kn` parity (Farmer/Auth/Onboarding/Staff core)**: `PASS` (`phase4-6-localization-parity.test.ts`, `phase4-6-screens-formatting-security.test.tsx` now unblocked and green!). *(Buyer `(buyer)` EN-only gap remains open as `BUG-P2-018`.)*
7. **Zero regression on existing migrations**: `PASS` (no migration files altered or deleted).
8. **Android runtime UI / hardware / live dual-tenant**: **`BLOCKED`** (`BUG-P2-005`, live write prohibition).
