# DFarm Phase 23.3 — Migration 089 & 090 Preflight & PG17 Report

- **Date**: `2027-01-01`
- **Repository**: `Swiftify0099/DFarm`
- **Branch**: `fix/category-aware-milk-measurement-parity`
- **HEAD**: `71e2f29fbda8efad300a268c67cc15a63e2eaa7a`
- **Static & Manifest Preflight**: **`SOURCE VERIFIED` / `TEST VERIFIED` (`pg-mem` + `validateMigrationsDirectory`)**
- **Real PostgreSQL 17 Migration Execution & Data Preflight**: **`BLOCKED`**

## Why Real PostgreSQL 17 Verification Is `BLOCKED`

| Check | Observed State | Status |
|---|---|---|
| Local `psql` / `pg_ctl` / `initdb` / `postgres` | Not installed on PATH or in `C:\Program Files\PostgreSQL` | **`BLOCKED`** |
| Docker Desktop (`com.docker.service`) | `docker.exe` installed (`29.5.2`), WSL2 `docker-desktop` distro `Stopped`; `Start-Service com.docker.service` failed: `Cannot open com.docker.service service on computer '.'` (requires elevated Administrator privileges) | **`BLOCKED`** |
| `.env` / `services/backend/.env` `DATABASE_URL` | Targets live Supabase (`[SUPABASE_LIVE]`) — **strictly excluded, never queried or mutated** | **PROHIBITED** |
| Isolated PG17 staging database | Not provisioned | **`BLOCKED`** |

- **PostgreSQL Version Verified**: **None (`BLOCKED`)**
- **Database Identity Verified**: **None (`BLOCKED` — live Supabase intentionally never contacted)**
- **Real RLS Verification**: **None (`BLOCKED`)**

## Static Preflight Review of Migrations `089` & `090`

| Criterion | `089_buyer_stock_compensation_and_movement_idempotency.sql` | `090_dairy_store_stock_movement_idempotency.sql` |
|---|---|---|
| Catalog registration (`packages/database/src/catalog.ts`) | Registered version `'089'`, exact filename match | Registered version `'090'`, exact filename match |
| Target ownership | `MigrationTarget.CONTROL_PLANE` (`dfarm_central`) | `MigrationTarget.TENANT_OPERATIONAL` (each Dairy tenant DB) |
| Ordering dependency | Follows `084` (`central_store_stock_movements`) and `086` (`buyer_seller_orders`, `buyer_inventory_reservations`) | Follows `083` (`dairy_store_stock_movements`) |
| Added column | `central_store_stock_movements.idempotency_key VARCHAR(160)` (nullable; backward-compatible) | `dairy_store_stock_movements.idempotency_key VARCHAR(160)` (nullable; backward-compatible) |
| Unique index | `uq_central_store_mov_idemp` on `(idempotency_key)` (non-partial standard UNIQUE index; allows multiple `NULL`s) | `uq_dairy_store_mov_org_idemp` on `(organization_id, idempotency_key)` (non-partial standard UNIQUE index; allows multiple `NULL`s) |
| Foreign keys | `organization_id → organizations(id)`, `seller_order_id → buyer_seller_orders(id)`, `reservation_id → buyer_inventory_reservations(id)` (`ON DELETE RESTRICT`); `product_id` & `completed_movement_id` intentionally have **no** FK (cross-DB safe for `DAIRY_STORE`) | None added (existing FKs preserved) |
| Constraints | `chk_bscj_comp_type`, `chk_bscj_source_type`, `chk_bscj_org_scope`, `chk_bscj_qty_pos`, `chk_bscj_status`, `chk_bscj_attempts_non_neg`, `chk_bscj_max_attempts_pos`, `chk_bsce_event_type` | None conflicting with `083` |
| RLS & ACLs | `ENABLE ROW LEVEL SECURITY`, `REVOKE ALL` from `PUBLIC`/`anon`/`authenticated`, `GRANT ALL` + `service_role_all_*` policy to `service_role` | Inherits existing `tenant_session_dairy_store_stock_movements` RLS policy from `083` |
| Re-application safety | `ADD COLUMN IF NOT EXISTS`, `CREATE UNIQUE INDEX IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `DROP POLICY IF EXISTS`, trigger guarded by `IF NOT EXISTS` | `ADD COLUMN IF NOT EXISTS`, `CREATE UNIQUE INDEX IF NOT EXISTS` |
| Locking risk | `MigrationRunner` runs each file inside `BEGIN; ... COMMIT;` (`packages/database/src/runner.ts:486-508`), so `CREATE UNIQUE INDEX` (non-`CONCURRENTLY`) is atomic and acquires a `SHARE` lock blocking concurrent writes during index build — instant on empty/new tables; schedule during low write traffic on large existing tables | Same `SHARE` lock note on `dairy_store_stock_movements` |
| Non-destructive note | Does not delete or alter existing rows; `buyer_stock_compensation_events` relies on append-only app convention + `service_role`-only RLS (optional future hardening: add `BEFORE UPDATE OR DELETE` immutability trigger) | Does not delete or alter existing rows |

## Mandatory Read-Only Preflight SQL (Run on PG17 Staging / Pre-Production Before Applying)

### Control-Plane DB (before `089`)
```sql
SELECT version(), current_database(), current_user, inet_server_addr();
SELECT to_regclass('public.central_store_stock_movements') AS mov_tbl,
       to_regclass('public.buyer_seller_orders') AS ord_tbl,
       to_regclass('public.buyer_inventory_reservations') AS resv_tbl,
       to_regclass('public.buyer_stock_compensation_jobs') AS comp_jobs_tbl;
-- Check if idempotency_key already exists and has duplicate non-null values:
SELECT column_name, data_type, character_maximum_length, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'central_store_stock_movements'
  AND column_name = 'idempotency_key';
-- Only if column exists:
SELECT idempotency_key, COUNT(*) AS dup_count
FROM public.central_store_stock_movements
WHERE idempotency_key IS NOT NULL
GROUP BY idempotency_key
HAVING COUNT(*) > 1;
```

### Each Tenant DB (before `090`)
```sql
SELECT version(), current_database(), current_user;
SELECT to_regclass('public.dairy_store_stock_movements') AS mov_tbl;
SELECT column_name, data_type, character_maximum_length, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'dairy_store_stock_movements'
  AND column_name = 'idempotency_key';
-- Only if column exists:
SELECT organization_id, idempotency_key, COUNT(*) AS dup_count
FROM public.dairy_store_stock_movements
WHERE idempotency_key IS NOT NULL
GROUP BY organization_id, idempotency_key
HAVING COUNT(*) > 1;
```

If any duplicate non-null rows are found, **stop for manual review** — never auto-delete or rewrite stock movement history.
