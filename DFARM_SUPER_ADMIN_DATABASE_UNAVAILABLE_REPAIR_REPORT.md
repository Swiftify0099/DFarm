# DFarm Super Admin Dashboard `DATABASE_UNAVAILABLE` Repair Report

**Date:** 2026-12-02 (IST / UTC)  
**Repository:** `Swiftify0099/DFarm`  
**Branch:** `fix/superadmin-central-database-unavailable` (branched from clean `HEAD` `af36529e`, synced to `origin/main`)  
**Verification Scope Constraint:** Per strict repair rules, **no automated test suites, no live production API requests, and no destructive database or migration operations were executed** during this task. Static inspection, build, lint, and TypeScript typechecking only.

---

## 1. Exact Failing Dashboard API Endpoint

- **`DashboardPage.tsx`** (`apps/dfarm-super-admin/src/features/dashboard/DashboardPage.tsx`) invokes five endpoints on load:
  1. `GET /api/v1/super-admin/dashboard/metrics` -> `PostgresSuperAdminRepository.getDashboardMetrics()`
  2. `GET /api/v1/super-admin/dashboard/analytics` -> `PostgresSuperAdminRepository.getGlobalAnalytics()`
  3. **`GET /api/v1/dairies`** (`apiClient.getDairies()`) -> **`dairies.routes.ts` (`queryDairyDirectory()`)**
  4. `GET /api/v1/super-admin/audit` -> `PostgresSuperAdminRepository.getAuditLogs()`
  5. `GET /api/v1/super-admin/alerts` -> `PostgresSuperAdminRepository.listAlerts()`
- Across all five dashboard endpoints, **`GET /api/v1/dairies`** was the endpoint invoking `wrapDbUnavailableError(err, 'dairy directory listing')` (`services/backend/src/presentation/routes/dairies.routes.ts`), returning HTTP **`503`** with `{ success: false, error: { code: "DATABASE_UNAVAILABLE", message: "Service temporarily unavailable during dairy directory listing. Please retry once the database is reachable." } }`.
- Additionally, `getDashboardMetrics()` and `getGlobalAnalytics()` previously wrapped every SQL call in `.catch(() => ({ rows: [...] }))`, silently hiding central DB connection/schema failures behind fake `0` counts and `platformSyncHealthStatus: 'healthy'`, while `GET /api/v1/dairies` exposed `DATABASE_UNAVAILABLE`.

---

## 2. Exact Root Cause Analysis

> **Runtime Log Visibility Note:** No Render CLI (`render`) or hosted Render log stream is attached in this local workspace, and live production API probes were strictly prohibited under Section 9. Accordingly, we distinguish **verified schema/code causes** from **runtime Render environment/connection conditions that still require Render Dashboard verification**.

Four concrete code and schema-handling defects were identified via static code inspection and against our previously recorded Remote Supabase `postgres` (`001`–`044`) inventory:

1. **Pre-`053` Schema Mismatch Masked as `503 DATABASE_UNAVAILABLE` (`dairies.routes.ts`):**
   - Remote Supabase `postgres` (`schema_migrations`: `42` rows, versions `001`–`044`) does not yet have Control-Plane/Shared migrations `050`–`053`, so `organizations.timezone` (added in `053_staff_granular_permissions_and_audit.sql`) does not exist remotely (`42703`).
   - While commit `af36529e` added `queryDairyDirectory()` fallback specifically for missing `organizations.timezone`, **`wrapDbUnavailableError()` still mapped every non-`timezone` PostgreSQL error (`42P01`, `42703`, `42501`, `28P01`, `3D000`, `ECONNREFUSED`, `ENOTFOUND`, `ETIMEDOUT`) into an undifferentiated `DATABASE_UNAVAILABLE` error** with no `pgCode` or `category` in either logs or error details.
2. **Permanent Production Connection Poison Latch (`PostgresPool.ts`):**
   - In `PostgresDatabase.getClient()` and `PostgresDatabase.withTransaction()` (and in `query()` when `REQUIRE_REAL_POSTGRES=1`), a single transient connection timeout, `ECONNREFUSED`, or `ENOTFOUND` set `this.isPostgresConnected = false` **without checking whether in-memory fallback is allowed**. Because subsequent calls gated pool access on `if (this.isPostgresConnected !== false)`, any single transient timeout in production permanently latched `PostgresPool` into throwing `'PostgreSQL central database connection is currently unavailable.'` for all subsequent requests until container restart.
   - `isConnErr` also omitted `3D000` (`DATABASE_NOT_FOUND`), `ENETUNREACH`, `EAI_AGAIN`, `ETIMEDOUT`, `ECONNABORTED`, `08001`, `08006`, `57P02`, `57P03`, and Supabase Supavisor `XX000` errors, and `withTimeout` defaulted to `15000ms` instead of `30000ms` (`connectionTimeoutMillis`).
3. **Silent `CENTRAL_DATABASE_URL || DATABASE_URL` Precedence & Masked Errors:**
   - `PostgresPool.ts` selects `config.CENTRAL_DATABASE_URL || config.DATABASE_URL` with zero startup diagnostics identifying which variable is active, host category (`SUPABASE_POOLER` / `SUPABASE_DIRECT` / `LOCALHOST`), port, database name, or TLS mode. Local `.env` and `services/backend/.env` do not set `CENTRAL_DATABASE_URL` (`DATABASE_URL` -> Supabase Pooler port `6543`, `DIRECT_URL` -> Supabase Pooler port `5432`, `DATABASE_TLS_MODE=require`), so an unintended or stale `CENTRAL_DATABASE_URL` in Render overrides `DATABASE_URL` silently.
   - `PostgresSuperAdminRepository.getDashboardMetrics()` and `getGlobalAnalytics()` swallowed SQL errors via `.catch(() => ...)`, returning fake zero counts instead of failing closed cleanly when DB connectivity fails.
4. **Frontend Silent Failures & Missing Empty States (`apps/dfarm-super-admin`):**
   - `DashboardPage.tsx`, `DairyListPage.tsx`, `AuditLogsPage.tsx`, and `AlertsPage.tsx` did not inspect `isError` / `error` from React Query; failed API responses rendered blank lists, `'—'`, or even misleading healthy banners (`AlertsPage` rendered `"All monitored systems are within expected operational parameters"` on query failure), and `DashboardPage.tsx` lacked clean empty-state messaging when `0` dairies/audits existed.
   - `apps/dfarm-super-admin/src/api/client.ts` passed `body?.error` directly to `new Error(...)` in several methods and dropped structured `error.code` / `error.details`.

---

## 3. Actual PostgreSQL Error Code

- **Confirmed Schema Error on Pre-`053` Central DB (`001`–`044`):** PostgreSQL error code **`42703`** (`column "o.timezone" does not exist`) prior to commit `af36529e` deployment (verified directly on Remote Supabase and `pg-mem`).
- **Pending Live Render Runtime Log Verification:** If `DATABASE_UNAVAILABLE` still occurred on Render **after** `af36529e`, the exact runtime error code (`ECONNREFUSED`, `ENOTFOUND`, `ENETUNREACH`, `28P01`, `3D000`, `42P01`, `42703`, `42501`, or `ETIMEDOUT`) must be checked in Render Logs under `'Control-plane database failure during dairy lifecycle operation'`. With the updated `classifyPostgresError()` diagnostics, Render logs and response `details` now emit the exact `{ operation, category, pgCode }` without exposing credentials or URLs.

---

## 4. Issue Classification: Connection-Related vs. Schema-Related

- **Both dimensions apply (code fixes distinguish them cleanly without claiming live Render verification):**
  - **Schema-related (Confirmed on Remote `001`–`044`):** Missing `053` column `organizations.timezone` (`42703`), plus pending Control-Plane migrations `050`–`053`. Already mitigated in backend queries via `queryDairyDirectory()` fallback and schema-tolerant repository methods.
  - **Connection/Configuration-related (Hardened in code; requires Render check):** Production permanent poison latch (`isPostgresConnected = false`) in `PostgresPool.ts` and unvalidated `CENTRAL_DATABASE_URL` / pooler host/port/SSL configuration in Render Environment Settings.

---

## 5. Files Changed

- **Backend Created:**
  - [`services/backend/src/shared/errors/postgres-error.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/shared/errors/postgres-error.ts) — Shared `classifyPostgresError()`, `isPostgresConnectionError()`, and `isMissingSchemaError()` diagnostics helper.
- **Backend Modified:**
  - [`services/backend/src/domain/errors/index.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/domain/errors/index.ts) — Added optional `details?: unknown` on `DomainError`.
  - [`services/backend/src/infrastructure/database/PostgresPool.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/PostgresPool.ts) — Removed production `isPostgresConnected` permanent poison latch, aligned timeouts to `30000ms`, shared `isPostgresConnectionError()`, and added redacted central pool target startup diagnostics.
  - [`services/backend/src/presentation/routes/dairies.routes.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/dairies.routes.ts) — Upgraded `wrapDbUnavailableError()` to log and return safe structured `{ operation, category, pgCode }` diagnostics via `classifyPostgresError()`.
  - [`services/backend/src/infrastructure/repositories/PostgresSuperAdminRepository.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/repositories/PostgresSuperAdminRepository.ts) — Stopped hiding connectivity/auth/core errors behind fake zero counts in `getDashboardMetrics()`, `getGlobalAnalytics()`, `getAuditLogs()`, `listAlerts()`, and `listHardware()`; removed duplicate `isMissingSchemaError`.
  - Corresponding compiled artifacts updated under `services/backend/dist/`.
- **Super Admin Frontend Created & Modified:**
  - [`apps/dfarm-super-admin/src/components/ui/DatabaseErrorBanner.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/components/ui/DatabaseErrorBanner.tsx) — Reusable error banner displaying `code`, diagnostic `category` / `pgCode`, actionable message, and Retry trigger.
  - [`apps/dfarm-super-admin/src/api/client.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/api/client.ts) — Normalized `buildApiError()` / `extractApiErrorMessage()` preserving `code` and `details` cleanly.
  - [`apps/dfarm-super-admin/src/features/dashboard/DashboardPage.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/features/dashboard/DashboardPage.tsx) — Added actionable `<DatabaseErrorBanner />` for failed dashboard APIs, eliminated misleading fake zero states on error, added clean empty states for empty dairy/analytics/audit panels, and preserved `Create New Dairy` flow.
  - [`apps/dfarm-super-admin/src/features/dairies/DairyListPage.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/features/dairies/DairyListPage.tsx), [`AuditLogsPage.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/features/audit/AuditLogsPage.tsx), [`AlertsPage.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/features/alerts/AlertsPage.tsx) — Added `<DatabaseErrorBanner />` + Retry instead of showing false empty/healthy cards on DB errors.

---

## 6. Central Database Configuration Checks Required in Render

No Render or `.env` keys were modified automatically. In **Render Dashboard -> `dfarm-backend` -> Environment**, manually verify:

1. **`CENTRAL_DATABASE_URL`:**
   - Recommend **leaving `CENTRAL_DATABASE_URL` unset** (so Render falls back cleanly to `DATABASE_URL`), **or** if set, ensure it points to the **exact central Supabase project `postgres` database** (never a deleted `dfarm_tenant_*` DB, stale Supabase project, or `localhost`).
2. **`DATABASE_URL` & `DIRECT_URL`:**
   - Verify host uses Supabase Session/Transaction Pooler (`*.pooler.supabase.com`) over IPv4 (`port=6543` for `DATABASE_URL` with pooler username format `postgres.<project_ref>`; `port=5432` for `DIRECT_URL`), **not** `db.<ref>.supabase.co` if Render lacks IPv6 routing.
   - Verify pathname is `/postgres` and user/password match Supabase Dashboard -> Connect.
3. **SSL Configuration:**
   - Ensure `DATABASE_TLS_MODE=require` (`render.yaml` default). `PostgresPool.ts` enables TLS (`{ rejectUnauthorized: false }`) automatically when `DATABASE_TLS_MODE=require`, in `NODE_ENV=production`, or for remote `pooler.supabase.com` hosts.
4. **Startup Log Check (After Deploy):**
   - Search startup logs for `Central PostgreSQL pool target configured` or `Central PostgreSQL pool using CENTRAL_DATABASE_URL override` to verify `source`, `hostKind`, `port`, `database`, and `sslEnabled`.

---

## 7. Schema Verification & Missing Migrations

Based on the canonical manifest ([`packages/database/src/catalog.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/database/src/catalog.ts)) and Remote Supabase schema observed earlier (`001`–`044`):

- **Verified Present on Remote `postgres` (`001`–`044`):**
  - **`organizations`:** All 21 required dairy directory columns (`id`, `code`, `name`, `status`, `primary_admin_activated`, `activated_at`, `latitude`, `longitude`, `formatted_address`, `place_id`, `address_line1`, `village_locality`, `city`, `district`, `state`, `postal_code`, `country`, `business_phone`, `business_email`, `created_at`, `updated_at`) are present. (`timezone` is optional and handled by fallback.)
  - **`users`:** All 7 required columns (`id`, `organization_id`, `role`, `user_role`, `full_name`, `mobile_number`, `phone_number`) are present.
  - **`dairy_database_mappings`:** Present (`0` tenant rows, `1` `DF-PLATFORM` -> `postgres` federation row) with all 11 columns from [`031_dairy_database_mappings.sql`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/031_dairy_database_mappings.sql).
  - No destructive changes or new unapplied SQL files were needed for those columns.
- **Pending Control-Plane / Shared Migrations Not Yet Applied on Remote `postgres` (`001`–`044`):**
  - [`050_durable_otp_challenges_and_rate_limits.sql`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/050_durable_otp_challenges_and_rate_limits.sql) (`CONTROL_PLANE`)
  - [`051_platform_operator_role_and_nullable_org.sql`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/051_platform_operator_role_and_nullable_org.sql) (`SHARED`)
  - [`052_amc_policy_and_entitlement_rules.sql`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/052_amc_policy_and_entitlement_rules.sql) (`CONTROL_PLANE`)
  - [`053_staff_granular_permissions_and_audit.sql`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/053_staff_granular_permissions_and_audit.sql) (`SHARED` — adds `organizations.timezone`, `users.counter_name`, `staff_permission_grants`, `staff_permission_audit_logs`)
  *(Not applied automatically per Section 9 rules.)*

---

## 8. Super Admin Preservation Verification

- Central control-plane database, platform federation org (`00000000-0000-0000-0000-000000000001`, `DF-PLATFORM`), HQ center (`00000000-0000-0000-0000-000000000002`), migration history, and sole active Super Admin user (`00000000-0000-0000-0000-000000000099`, `pankaj.yewale`, `Pankaj Popat Yewale`, `+917755995615`, `SUPER_ADMIN`, `ACTIVE`) remain completely untouched and preserved.
- Authentication (`authenticate`, `TokenRevocationService`, `AccountAuthorityService`) and RBAC authorization remain strictly enforced with fail-closed 503 `AUTH_DB_UNAVAILABLE` on revocation/identity DB failure.

---

## 9. Empty Dairy Registry Behaviour

- When the central PostgreSQL database is healthy and empty (`0` dairies, `0` tenant mappings, `0` audits, `0` alerts):
  - Dashboard KPI cards display genuine **`0`** counts (`0 Active • 0 Suspended`, `0 Allocated • 0 Stock`, `HEALTHY`).
  - Analytics panels display clear empty states (`No dairy onboarding history yet`, `No geographic footprint yet`, neutral `Awaiting First Dairy` status).
  - `Recent Dairy Onboarding` and `Administrative Actions Audit` display clean empty-state panels (`No Dairies Registered Yet` with CTA, `No Administrative Audit Events Yet`).
  - **`Create New Dairy`** button stays enabled in header and empty state.
- When central DB queries fail (`503 DATABASE_UNAVAILABLE` / network / schema / permission errors), panels show an actionable **`DatabaseErrorBanner`** with `code`, diagnostic `category`/`pgCode`, and **`Retry`** button instead of silent zero/healthy states.

---

## 10. Build, Typecheck & Lint Results (After Final Edit)

Per Section 9, **only static inspection, build, typecheck, and lint were executed** (no test suites or live API calls):

| Command | Scope | Outcome | Notes |
|---|---|---|---|
| `npm run build:backend` | `@dfarm/shared-types`, `@dfarm/shared-validation`, `@dfarm/database`, `@dfarm/backend` (`tsc`) | **PASS** (`exit 0`) | Ran cleanly after all backend TS edits |
| `npx tsc -p services/backend/tsconfig.json --noEmit` | Backend TypeScript project strict typecheck | **PASS** (`exit 0`, 0 errors) | Verified with zero diagnostics after final backend edit |
| `npx tsc -p apps/dfarm-super-admin/tsconfig.app.json --noEmit` | Super Admin TypeScript app typecheck | **PASS** (`exit 0`, 0 errors) | Verified with zero diagnostics after final UI edit (`DatabaseErrorBanner.tsx`) |
| `npm run build --workspace=apps/dfarm-super-admin` | Super Admin frontend (`tsc -b && vite build`) | **PASS** (`exit 0`, built in `2.40s`, 2661 modules) | Ran after final UI edit (`DatabaseErrorBanner.tsx`) |
| `npm run lint --workspace=apps/dfarm-super-admin` | Super Admin frontend (`oxlint`) | **PASS** (`exit 0`, 0 errors, 127 pre-existing warnings, 237ms across 78 files) | Zero errors; 0 warnings in `DatabaseErrorBanner.tsx` |

---

## 11. Remaining Manual Actions (Required for Production Resolution)

Because this workspace does not have Render CLI access and live production deployment/testing is prohibited:

1. **Inspect Render Logs for the Exact Live Failure:**
   - Open Render Dashboard -> `dfarm-backend` -> Logs -> search for `Control-plane database failure during dairy lifecycle operation` or `Central PostgreSQL pool` to confirm whether Render was running stale pre-`af36529e` code or experiencing a `CENTRAL_DATABASE_URL` / connection/SSL/permission failure.
2. **Verify Render Environment Variables:**
   - Confirm `CENTRAL_DATABASE_URL` is either unset or points to the valid Supabase central `postgres` DB, and verify `DATABASE_URL` / `DIRECT_URL` / `DATABASE_TLS_MODE=require` per Section 6 *(without modifying `JWT_SECRET`, `TENANT_DB_ENCRYPTION_KEY`, `ADMIN_OTP_SECRET`, `DATA_ENCRYPTION_KEY_HEX`, or `OFFLINE_LEASE_SIGNING_KEY`)*.
3. **Commit, Push & Deploy Repair Branch + Updated Super Admin Frontend:**
   - Commit and push branch `fix/superadmin-central-database-unavailable`, merge/deploy `dfarm-backend` manually on Render and deploy the rebuilt `apps/dfarm-super-admin` frontend (`Cloudflare Pages`).
4. **Apply Pending Control-Plane Migrations (`050`–`053`) Manually (Recommended):**
   - Review and run `npm run db:migrate` against production central DB when ready so `organizations.timezone`, durable OTP challenges, `PLATFORM_OPERATOR` constraint, and AMC policy tables match the backend code natively.
5. **Verify Live `/health/ready` and Super Admin Dashboard After Deploy:**
   - Confirm `/health/ready` returns `status: "READY"` (`controlPlane.status: "CONNECTED"`), then log into Super Admin with `7755995615` and verify the Dashboard shows `0` dairies cleanly and allows `Create New Dairy`.
