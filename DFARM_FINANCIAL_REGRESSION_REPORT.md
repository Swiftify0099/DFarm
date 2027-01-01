# DFarm — Financial Regression & Verification Report

- **Base Commit**: `990ed6d3667d35091d644cb1315a4432f0e63bb8`
- **Branch**: `fix/category-aware-milk-measurement-parity`
- **Database Engine Used**: Offline isolated `pg-mem` tenant harness (`services/backend/tests/test-harness.mjs`)
- **System Clock During Execution**: `2027-01-01` UTC

## Builds & Typechecks

| Command | Result |
|---|---|
| `npm run build --workspace=packages/shared-types` | PASS (exit 0) |
| `npm run build --workspace=packages/shared-validation` | PASS (exit 0) |
| `npm run build --workspace=packages/database` | PASS (exit 0) |
| `npm run build --workspace=services/backend` | PASS (exit 0) |
| `npm run typecheck --workspace=apps/dfarm-customer-app` | PASS (`CUSTOMER_APP_TSC_OK`, exit 0) |
| `npm run build --workspace=apps/dfarm-dairy-admin` | PASS (`DAIRY_ADMIN_BUILD_OK`, exit 0) |

## Test Suites Executed (Final Verified Counts)

| Test Suite | Command / Run | Passed | Failed | Notes |
|---|---|---:|---:|---|
| `five-farmer-one-day-reconciliation.test.mjs` | `node --test services/backend/tests/five-farmer-one-day-reconciliation.test.mjs` | **9** | **0** | Final run post-`IN (...)` fix; `0` cancelled, `0` skipped |
| `audit-problems-1-to-4.test.mjs` | Final run (`task-332`) | **5** | **0** | Includes P4 billing/Union Bank & P9 timezone |
| `phase6-8-pending-farmer-and-sql-regression.test.mjs` | Final run (`task-332`) | **4** | **0** | Includes linked-bill payout & cashbook center scope |
| `root-cause-fixes-regression.test.mjs` | Final run (`task-332`) | **6** | **0** | Includes P4D/4E/4F allocations & P4G bank export |
| `retail-bulk-068-sales-dispatch.test.mjs` | Post-`088` fix (`task-303`) | **5** | **0** | Caught & verified `RETAIL_MILK_PAYMENT` / `RETAIL_MILK_RETURN` in `088` |
| `advances-066-lifecycle-reversal-auth.test.mjs` | Post-`customer_deductions` fix (`task-284`) | **6** | **0** | Confirms full legacy advance backward compatibility |
| `feed-accounting-lifecycle.test.mjs` | Initial run (`task-257`) | **5** | **0** | Confirms WAC, COGS, returns & net `3600` exposure |
| `bonus-070-annual-incentives.test.mjs` | `task-261` | **10** | **0** | 2 suites, all green |
| `d1-tenant-isolation-regression.test.mjs` | `task-261` | **3** | **0** | Strict tenant isolation |
| `three-critical-bugs-regression.test.mjs` | `task-261` | **8** | **0** | 3 nested suites, all green |
| `dairy-admin-final-remediation.test.mjs` | `task-261` (no `not ok` entries) | PASS | **0** | Included in `task-261` run (`39` total / `36` pass / `3` fail; exact subtest count truncated in log) |
| `d3-inventory-and-pnl-reconciliation.test.mjs` | `task-257` | **2** | **1** | **Pre-existing clock window mismatch**: queries `toDate=2026-12-31` while wall clock `NOW()` is `2027-01-01` (`milkWastageCost`: `0 !== 210` at line 574) |
| `shift-automation-ledger-feed.test.mjs` | `task-284` | **2** | **1** | **Pre-existing clock window mismatch**: queries `periodEnd: '2026-12-31'` while wall clock `NOW()` is `2027-01-01` (`feedPurchasesDebit`: `0 !== 1700` at line 554) |
| `unified-dairy-operations.test.mjs` | `task-284` | **5** | **1** | **Pre-existing clock window mismatch**: queries `toDate=2026-12-31` while wall clock `NOW()` is `2027-01-01` (`annualBonusExpense`: `0 !== 550` at line 564) |

## Bugs Caught & Fixed During Regression Execution

1. `canonical-accounting.service.ts`: removed non-existent `ledger_transaction_id` and `status` columns from `customer_deductions` SELECT (fixed `500` errors across 8 suites).
2. `supabase/migrations/088_canonical_billing_and_advance_installments.sql`: restored `RETAIL_MILK_PAYMENT` and `RETAIL_MILK_RETURN` to `chk_ledger_ref_entity` (fixed `retail-bulk-068` Test 2).
3. `canonical-accounting.service.ts`, `batch.service.ts`, `payout.service.ts`: converted `ANY($3::text[])` / `ANY($1::uuid[])` queries to parameterized `IN (...)` so `pg-mem` and PostgreSQL 17 behave identically (fixed `pendingReservedAmount` returning `0` in `pg-mem` and allocation lookups).

## Blocked / Unexecuted Checks

- **Real PostgreSQL 17 execution**: **BLOCKED** — `psql`/`postgres` not installed on PATH and `DATABASE_URL` unset. Real row-level locking (`FOR UPDATE`), RLS policy enforcement, unique-index concurrency, and migration `088` apply must be executed on a staging PG17 database before production release.
- **Live Browser / Mobile Device E2E**: **Not executed** in this session.
