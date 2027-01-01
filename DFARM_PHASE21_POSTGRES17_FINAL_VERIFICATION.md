# DFarm Phase 21 — PostgreSQL 17 & Migration 088 Final Verification

- **Date**: `2027-01-01`
- **Branch**: `fix/category-aware-milk-measurement-parity`
- **HEAD / `origin/main`**: `990ed6d3667d35091d644cb1315a4432f0e63bb8`
- **PostgreSQL 17 Runtime Status**: **`BLOCKED`** — Real isolated staging PostgreSQL 17 is unavailable in this environment.
- **Migration 088 Static Audit Status**: **`SOURCE VERIFIED`** (with 3 pre-production hardening notes below).

## Environment Probe Results

| Check | Result |
|---|---|
| `psql` on PATH | `NOT_FOUND` |
| `postgres` on PATH | `NOT_FOUND` |
| `pg_isready` on PATH | `NOT_FOUND` |
| `supabase` CLI on PATH | `NOT_FOUND` |
| `docker` binary | Installed at `C:\Program Files\Docker\Docker\resources\bin\docker.exe`, daemon **not running** (`npipe:////./pipe/dockerDesktopLinuxEngine` unavailable) |
| Shell `DATABASE_URL` / `TEST_DATABASE_URL` / `CENTRAL_DATABASE_URL` / `SUPABASE_DB_URL` | All unset (`False`) |
| `.env` `DATABASE_URL` host | Points to `aws-1-ap-northeast-2.pooler.supabase.com:6543/postgres` (`fecxjzwookyirqbptsqg.supabase.co`) — **live Supabase database; strictly NOT touched, migrated, or queried** |

> Because no verified isolated PostgreSQL 17 staging database or backup was provided, Migration `088` was **NOT applied** to any real PostgreSQL database. Offline `pg-mem` test runs are explicitly **NOT** substituted for real PostgreSQL 17 verification.

## Independent SQL Audit of `supabase/migrations/088_canonical_billing_and_advance_installments.sql`

| Audit Area | Classification | Findings |
|---|---|---|
| Schema & constraint compatibility (`065`–`068`) | `SOURCE VERIFIED` | `chk_billing_cycle_type`, `chk_ledger_txn_type`, `chk_ledger_ref_entity` (including restored `RETAIL_MILK_PAYMENT` and `RETAIL_MILK_RETURN`), `chk_bill_item_type` preserve all values from `065`–`068` |
| Additive columns (`monthly_bills`, `customer_advances`) | `SOURCE VERIFIED` | All columns use `ADD COLUMN IF NOT EXISTS` with safe defaults (`accounting_mode` defaults to `'LEGACY_FULL_PRINCIPAL_DEBIT'`) |
| Foreign keys & unique constraints | `SOURCE VERIFIED` | `uq_adv_installment_num (advance_id, installment_number)`, `uq_adv_rec_entry_idem (organization_id, idempotency_key)`, `ON DELETE RESTRICT` across `organizations`, `customers`, `dairy_centers`, `customer_advances`, `monthly_bills`, `ledger_transactions`, `users` |
| Indexes | `SOURCE VERIFIED` | `idx_adv_inst_org_cust_due`, `idx_adv_inst_bill` (partial), `idx_adv_inst_advance`, `idx_adv_rec_entries_advance`, `idx_payment_bill_alloc_org_bill` |
| Triggers | `SOURCE VERIFIED` | Uses `public.trigger_set_updated_at()` (same convention as `066` and `068`) |
| RLS policies & tenant isolation | `SOURCE VERIFIED` / **PG17 `BLOCKED`** | `ENABLE ROW LEVEL SECURITY` + `tenant_session_*` using `public.current_app_org_id()` + `service_role_*` (matches `066`/`068` conventions). Real PG17 role enforcement requires staging verification |
| Duplicate migration / re-apply safety | `SOURCE VERIFIED` / **PG17 `BLOCKED`** | Uses `IF EXISTS` / `IF NOT EXISTS` and `DROP ... IF EXISTS` on all constraints, triggers, and policies |
| Upgrade ordering & runner registration | `SOURCE VERIFIED` | Registered as `TENANT_OPERATIONAL` in `packages/database/src/catalog.ts`, `TenantDatabaseManager.ts:2084`, and `PostgresPool.ts:435` |

## Pre-Production Hardening Findings (Non-Blocking for Isolated Staging)

1. **`ACCESS EXCLUSIVE` lock & full-table `CHECK` validation on `ledger_transactions`**: Lines 17–82 drop and re-add `chk_ledger_txn_type` and `chk_ledger_ref_entity` without `NOT VALID` + separate `VALIDATE CONSTRAINT`. Safe on isolated staging or low-volume tables; on large live `ledger_transactions` tables, use `ADD CONSTRAINT ... NOT VALID;` followed by `VALIDATE CONSTRAINT ...;` during a low-traffic window.
2. **Missing immutability trigger on `advance_receivable_entries`**: Unlike `ledger_transactions`, the new `advance_receivable_entries` subledger does not yet have a `BEFORE UPDATE OR DELETE` immutability trigger. Recommend adding one in a follow-up additive migration before production release.
3. **`service_role` dependency**: Policies target `TO service_role` (matching Supabase and migrations `066`/`068`). Ensure vanilla PG17 staging bootstraps `service_role` before running migrations.
4. **Timestamp timezone safety in `AdvanceService.recoverInstallmentForBillInTransaction`**: Uses `${input.businessDate}T12:00:00.000Z` (`17:30 IST`), which is safe for `Asia/Kolkata` and UTC−11..UTC+11, but could shift a day in extreme `UTC+14` timezones.
5. **Minor note**: `AdvanceService.ts` does not have any duplicate active billing engine; `billing.service.ts:413` only discovers eligible customer IDs from `milk_collections`, and all calculation math routes solely through `CanonicalFarmerAccountingService`.

## Required Staging Execution Steps (Pending Staging PG17 Provisioning)

1. Verify database identity (`SELECT current_database(), inet_server_addr(), version();`) confirms isolated PostgreSQL 17 staging (NOT `fecxjzwookyirqbptsqg.supabase.co`).
2. Confirm restorable backup snapshot before applying migration `088`.
3. Apply migration `088` once, then re-apply to prove idempotency.
4. Verify RLS cross-tenant isolation (`SET app.current_org_id = ...`), foreign keys, triggers, and real concurrent `FOR UPDATE` locking tests.
