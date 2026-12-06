# DFARM — Central Database Schema Mismatch `42703` Fix Report

**Status:** `PARTIALLY_FIXED`

> Code repairs (Phases E & F), frontend error-state hardening, and regression tests (Phase G) are complete and verified locally. Live production migration execution (Phase D) and live authenticated verification (Phases A & H) are intentionally held at the mandatory safety gate because Supabase backup/PITR availability and Render logs/deployed commit could not be verified from this environment without Render/Supabase dashboard or API credentials.

---

## 1. Git & Environment Baseline

- **Starting Checked-out Branch:** `fix/deep-audit-problems-1-to-4`
- **Starting `HEAD`:** `2ef22cab3f0f3452aa62923bd907a505bd600661`
- **Verified `origin/main` `HEAD`:** `2ef22cab3f0f3452aa62923bd907a505bd600661` (up to date)
- **Initial Working Tree:** Clean (`nothing to commit`)
- **Git History Safety:** No reset, rebase, force-push, commit, push, or deploy was performed.

---

## 2. Phase A — Render & Missing Column Diagnosis

- **Verified Render Deployed Commit:** **UNVERIFIED** (no Render CLI, Render API key, or Render Dashboard session is available in this environment).
- **Render Logs Inspection:** **UNVERIFIED** (unable to query Render logs directly for `Control-plane database failure during dairy lifecycle operation`).
- **Live Render Public Probes (`https://dfarm-backend.onrender.com`):**
  - `GET /health/live` -> HTTP `200` (`status: "UP"`)
  - `GET /health` -> HTTP `200` (`status: "UP"`)
  - `GET /api/v1/health` -> HTTP `200` (`status: "UP"`)
  - `GET /health/ready` -> HTTP `200` (`status: "READY"`, `databaseMode: "PHYSICAL_POSTGRES"`, `controlPlane.status: "CONNECTED"`, `tenantInfrastructure.totalActiveTenants: 3`)
- **Exact Missing Column (Established via Controlled Read-Only Reproduction against Central DB):**
  - Executed `SELECT o.id, o.timezone, o.morning_shift_start_hour, o.morning_shift_end_hour FROM organizations o LIMIT 1;`
  - **PostgreSQL Error Code:** `42703`
  - **Exact PostgreSQL Error Message:** `column o.morning_shift_start_hour does not exist`
  - **Exact Missing Columns on `public.organizations`:** `morning_shift_start_hour` and `morning_shift_end_hour` (plus table `public.dairy_measurement_configs` from migration `058`).
  - **SQL Operation Referencing Them:** `buildDairyDirectorySelect()` -> `queryDairyDirectory()` in `services/backend/src/presentation/routes/dairies.routes.ts` (invoked by `GET /api/v1/dairies` under operation `'dairy directory listing'`).

---

## 3. Phase B — Central Database Identity & Schema Verification (Read-Only)

- **Selected Environment Source:** `DIRECT_URL` in `services/backend/.env` (matching `.env` `DATABASE_URL`/`DIRECT_URL` and `SUPABASE_URL=https://fecxjzwookyirqbptsqg.supabase.co`)
- **Host Category:** `supabase-pooler`
- **Supabase Project Reference:** `fecxjzwookyirqbptsqg`
- **Port:** `5432` (`DIRECT_URL`) / `6543` (`DATABASE_URL`)
- **Database Name:** `postgres` (PostgreSQL `17.12`)
- **Cross-Check with Deployed Backend:** Central database contains `3` `ACTIVE` rows in `organizations` and `3` `ACTIVE` rows in `dairy_database_mappings`, matching `totalActiveTenants: 3` reported live by `https://dfarm-backend.onrender.com/health/ready`.

### `information_schema.columns` (`public.organizations`)

| `column_name` | `data_type` | `column_default` | Status |
| --- | --- | --- | --- |
| `timezone` | `character varying` | `'Asia/Kolkata'::character varying` | **PRESENT** |
| `morning_shift_start_hour` | — | — | **MISSING** |
| `morning_shift_end_hour` | — | — | **MISSING** |

- `public.dairy_measurement_configs` table: **MISSING**

### `schema_migrations` Inspection

- **Total rows present:** `46`
- **Control-plane track (`CONTROL_PLANE` + `SHARED`, 19 canonical entries):**
  - **Present (`001`–`037`):** `001`, `002`, `003`, `028`, `029`, `031`, `032`, `033`, `035`, `037` (`checksum = HISTORICAL_SUPABASE_RECORD`)
  - **Present with exact SHA-256 disk match:** `038`, `040`, `043`, `044`, `050`, `051`, `052`, `053` (applied `2026-12-02T18:04:13Z–18Z`)
  - **Missing (Pending):** **`058` (`058_dairy_measurement_and_shift_config.sql`, target `SHARED`)**
- **Forward Repair Migration Needed?** **No.** Migration `058` is cleanly pending (not recorded in `schema_migrations`, no partial/failed row, no checksum conflict).

---

## 4. Phase C & D — Canonical Migration Validation & Execution Status

- **`npm run db:validate`:** **PASSED**
  - `totalEntries: 59`, `activeEntries: 58`, `quarantinedEntries: 1` (`031_remove_dairy_admin_7507495615.sql`), `controlPlaneCount: 19`, `tenantOperationalCount: 47`, `diskSqlFilesChecked: 59`.
- **Canonical Track Integrity:** `CONTROL_PLANE_MIGRATIONS` excludes `TENANT_OPERATIONAL` migrations (`054`–`057`, `059`, `060`) and excludes quarantined `031_remove_dairy_admin_7507495615.sql`.
- **Migration Execution Results (`npm run db:migrate -- --track=control-plane`):** **NOT EXECUTED (SAFETY GATE)**
  - **Blocker:** Cannot programmatically verify a current recoverable Supabase backup/PITR restore point without Supabase Management API or Dashboard access. Per Phase D safety rules, production mutation was halted prior to running `npm run db:migrate -- --track=control-plane`.

---

## 5. Phase E & F — Code Fixes Applied

1. **`services/backend/src/shared/errors/postgres-error.ts`**
   - Added `missingColumn`, `tableName`, and `expectedMigrations` fields to `ClassifiedPostgresError`.
   - Added `extractMissingColumnDiagnostics()` to safely parse PostgreSQL (`42703`) and `pg-mem` (`ColumnNotFound`) column/relation identifiers using strict SQL identifier matching (`^[a-zA-Z_][a-zA-Z0-9_]*$`) and map known schema columns (e.g. `timezone` -> `053`, `morning_shift_start_hour` / `morning_shift_end_hour` -> `058`) to expected migration versions.
   - Added `sanitizePostgresLogMessage()` to redact any `postgres://` / `postgresql://` connection credentials in logged error strings.
   - Preserved `DATABASE_UNAVAILABLE`, `MISSING_COLUMN`, `42703`, `42501` (`PERMISSION_DENIED`), and connection error classifications.

2. **`services/backend/src/presentation/routes/dairies.routes.ts`**
   - Updated `wrapDbUnavailableError()` to log `missingColumn`, `tableName`, and `expectedMigrations` (and sanitize error strings) while returning safe `DATABASE_UNAVAILABLE` details without credentials or SQL parameters.
   - Updated `isMissingTimezoneColumnError()` to match **only** `organizations.timezone` (instead of substring `/timezone/i`), preventing silent swallowing of unrelated `42703` errors or missing `058` shift columns.
   - Updated `buildDairyDirectorySelect()` and `queryDairyDirectory()` so:
     - When `organizations.timezone` is missing, only `timezone` falls back to `DEFAULT_DAIRY_TIMEZONE` (`'Asia/Kolkata'`) with a structured `logger.warn`, while preserving `o.morning_shift_start_hour` and `o.morning_shift_end_hour`.
     - Missing `morning_shift_start_hour` or `morning_shift_end_hour` (`058`) is **not** concealed by fallback defaults and is surfaced cleanly as `DATABASE_UNAVAILABLE` (`42703`) with `expectedMigrations: ['058']`.
   - Fixed stale shift defaults (`5` / `14`) in `buildDairyDirectorySelect`, `mapOrganizationRowToDairyDto`, and `POST /api/v1/dairies` to use canonical `DEFAULT_DAIRY_MEASUREMENT_CONFIG.morningShiftStartHour` (`4`) and `DEFAULT_DAIRY_MEASUREMENT_CONFIG.morningShiftEndHour` (`15`) matching migration `058` and `resolveShiftInTimeZone`.
   - Tightened `PATCH /api/v1/dairies/:id/config` fallback guards so missing `058` shift columns or unrelated `42703` errors are never silently dropped when updating config/shift values.

3. **`apps/dfarm-super-admin/src/features/locations/DairyLocationsPage.tsx` & `apps/dfarm-super-admin/src/components/ui/DatabaseErrorBanner.tsx`**
   - Wired `isError` / `error` / `refetch` in `DairyLocationsPage` to `<DatabaseErrorBanner />` so database errors are surfaced rather than showing an empty dairy table.
   - Updated `DatabaseErrorBanner` to display safe `missingColumn` and `expectedMigrations` tags when provided in error details.

### Files Changed

- `services/backend/src/shared/errors/postgres-error.ts`
- `services/backend/src/presentation/routes/dairies.routes.ts`
- `services/backend/dist/shared/errors/postgres-error.{js,js.map,d.ts,d.ts.map}` (compiled output)
- `services/backend/dist/presentation/routes/dairies.routes.{js,js.map,d.ts,d.ts.map}` (compiled output)
- `services/backend/tests/dairy-directory-schema-42703.test.mjs` (new)
- `apps/dfarm-super-admin/src/features/locations/DairyLocationsPage.tsx`
- `apps/dfarm-super-admin/src/components/ui/DatabaseErrorBanner.tsx`
- `DFARM_CENTRAL_DATABASE_SCHEMA_42703_FIX_REPORT.md` (this report)

---

## 6. Phase G — Verification & Regression Test Results

All checks ran after the final edit:

1. `npm run db:validate` -> **PASSED** (`59` disk files reconciled, `0` errors)
2. `npm run build:backend` -> **PASSED** (`@dfarm/shared-types`, `@dfarm/shared-validation`, `@dfarm/database`, `@dfarm/backend` compiled with exit code `0`)
3. `node --test services/backend/tests/dairy-directory-schema-42703.test.mjs` -> **8/8 PASSED** (`pg-mem` + controlled SQL fault injection):
   - Directory query & `GET /api/v1/dairies` succeed for Super Admin and return exact `timezone` and shift values (`8` & `9` & `1`)
   - Missing `timezone` triggers only intended backward-compat fallback while preserving shift hours (`2`)
   - Missing `morning_shift_start_hour` (`42703`) fails closed and is diagnosed with `organizations` + migration `058` (`3`)
   - Missing `morning_shift_end_hour` (`42703`) fails closed and is diagnosed with `organizations` + migration `058` (`4`)
   - Unrelated `42703` errors are not swallowed and PostgreSQL URLs are sanitized (`5`)
   - Permission errors (`42501`) remain distinguishable (`6`)
   - Connection errors (`ECONNREFUSED`, `28P01`, `ETIMEDOUT`) remain distinguishable (`7`)
   - Unauthenticated (`401`), non-Super-Admin (`403`), and cross-tenant (`403`) isolation preserved (`10`)
4. `node --test services/backend/tests/global-401-auth-regression.test.mjs services/backend/tests/root-cause-fixes-regression.test.mjs` -> **13/13 PASSED** (`6` + `6` subtests across 2 suites)
5. `npm run build --workspace=apps/dfarm-super-admin` -> **PASSED** (`tsc -b && vite build`)
6. `npm --workspace=apps/dfarm-super-admin exec -- vitest run` -> **2/2 PASSED** (`src/test/auth-401-recovery.test.tsx`)

---

## 7. Phase H — Live Verification & Outstanding Manual Actions

- **Live API Result (`GET /api/v1/dairies`):** **UNVERIFIED** (requires Super Admin auth + applying pending migration `058` on production central DB).
- **Render Verification Result:** Public health/readiness endpoints return HTTP `200`; Render logs and deployed commit SHA remain **UNVERIFIED**.

### Required Next Steps Before Declaring `FIXED_AND_LIVE_VERIFIED`

1. **Verify Render State (Phase A):** Check Render Dashboard logs for `Control-plane database failure during dairy lifecycle operation` and confirm which commit is currently deployed on `dfarm-backend`.
2. **Verify Supabase Backup/PITR (Phase D Gate):** Confirm in Supabase Dashboard for project `fecxjzwookyirqbptsqg` that a current recoverable backup / PITR restore point exists.
3. **Apply Pending Control-Plane Migration `058`:** Once backup/PITR is confirmed, run ONLY:
   ```powershell
   npm run db:migrate -- --track=control-plane
   ```
   Verify `organizations.morning_shift_start_hour`, `organizations.morning_shift_end_hour`, `dairy_measurement_configs`, and `schema_migrations` version `058` exist in `fecxjzwookyirqbptsqg`.
4. **Commit, Push & Deploy:** Review and commit the code changes, push to `main` (when ready), and deploy to Render.
5. **Live Production Verification (Phase H):** Verify `GET /api/v1/dairies` returns HTTP `200` for an authorized Super Admin, check `GET /api/v1/dairies/:id`, confirm zero `42703` entries in Render logs, and confirm tenant isolation remains intact.
