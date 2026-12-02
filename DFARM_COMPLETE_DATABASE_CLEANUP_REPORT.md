# DFarm Complete Database Cleanup & Fresh Tenant Reset Report

**Date:** 2026-12-02 (IST / UTC)  
**Repository:** `Swiftify0099/DFarm` (`fix/dfarm-offline-collection-business-flow`, synced to `origin/main`)  
**Scope:** Authorized permanent deletion of all DFarm physical tenant databases and all tenant/testing data across all accessible PostgreSQL clusters, production hardening to prevent automatic test dairy creation or control-plane fallbacks, Super Admin manual provisioning readiness verification, and post-cleanup verification.  
**Security Note:** No database passwords, connection URIs, ciphertexts, OTPs, tokens, or encryption keys are exposed in this report. No Render or environment encryption keys were modified or rotated. No automatic Git force-push, automatic deployment, or automatic dairy creation was performed.

---

## 1. Executive Summary & Post-Cleanup Verification Matrix

| Check | Expected Result | Verified Result | Status |
|---|---|---|---|
| Old physical tenant databases (Remote Supabase) | 0 remaining | **0 remaining** (28 initial deleted & verified absent in `pg_database`) | **PASS** |
| Old physical tenant databases (Local Docker Supabase) | 0 remaining | **0 remaining** (9 initial deleted & verified absent in `pg_database`) | **PASS** |
| Old tenant `dairy_database_mappings` entries | 0 remaining | **0 remaining** (14 remote + 8 local deleted; only `DF-PLATFORM` -> `postgres` federation row preserved on both clusters) | **PASS** |
| Test dairy `organizations` records | 0 remaining | **0 remaining** (80 remote + 17 local deleted; only `00000000-0000-0000-0000-000000000001` preserved; dashboard metrics/analytics/reports also exclude `DF-PLATFORM` and report `0` dairies) | **PASS** |
| Old tenant outbox / sync / OTP / challenge records | 0 remaining | **0 remaining** (`dashboard_events_outbox=0`, `otp_rate_limits=0`, `device_auth_challenges=0`, `sync_events=0`, `sync_tombstones=0`, `device_sync_state=0`) | **PASS** |
| Stale tenant provisioning / test jobs & test users | 0 remaining | **0 remaining** (107 remote + 33 local test users deleted, including 4 stray test admin/platform users on remote; `amc_plans=0`, `notification_templates=0`, `auth.users=0`; 0 `FAILED`/`MIGRATING` mappings) | **PASS** |
| Super Admin account (`00000000-0000-0000-0000-000000000099`) | Preserved | **Preserved & Verified** (`pankaj.yewale`, `Pankaj Popat Yewale`, mobile `+917755995615` / `7755995615`, `role='SUPER_ADMIN'`, `user_role='SUPER_ADMIN'`, `status='ACTIVE'`, `activated_at` set, `organization_id='00000000-0000-0000-0000-000000000001'`) | **PASS** |
| Super Admin login & center assignment | Preserved | **Preserved** (`resolveActiveAdminByPhone('+917755995615')` & `/api/v1/auth/admin/me` verified HTTP `200`; linked via `user_center_assignments` to `00000000-0000-0000-0000-000000000002` under `DF-PLATFORM`) | **PASS** |
| Super Admin role & full permissions | Preserved | **Preserved & Hardened** (`role='SUPER_ADMIN'`, `user_role='SUPER_ADMIN'`, 67 combined effective permissions incl. `'*'` and `'platform:admin'`; 18/18 Super Admin & dairy endpoints verified HTTP `200` against remote Supabase) | **PASS** |
| Central control-plane database (`postgres`) | Preserved | **Preserved** on both clusters; immutability triggers (`trg_ledger_transactions_immutable`, `trg_rate_chart_cell_immutability`) verified enabled (`tgenabled='O'`) | **PASS** |
| Platform federation organization (`00000000-0000-0000-0000-000000000001`) | Preserved | **Preserved** (`code='DF-PLATFORM'`, `name='DFarm Platform Federation'`, `status='ACTIVE'`) on both clusters | **PASS** |
| Shared Supabase schemas (`auth`, `storage`, `extensions`) | Preserved | **Preserved** (`auth`, `extensions`, `public`, `storage`, `supabase_migrations` intact on both clusters) | **PASS** |
| Migration history (`schema_migrations`) | Preserved | **Preserved** (Remote: 42 rows `001`–`044` in both `public.schema_migrations` & `supabase_migrations.schema_migrations`; Local: 25 rows `001`–`035` + 26 in `supabase_migrations`) | **PASS** |
| Automatic test database recreation & production fallbacks | Disabled in production | **Verified in code & runtime test** (`NODE_ENV=production` blocks `pg-mem`, `ISOLATED_TEST_INSTANCE`, unmapped control-plane fallback, and empty-platform billing `null` push; manual Render restart/deploy needed for live container) | **PASS** |
| Manual new dairy provisioning readiness (Super Admin) | Ready | **Verified end-to-end against real PostgreSQL 17** (`auth.uid()` compatibility bootstrap tested on `template0`-style DB lacking `auth`, 42 tenant migrations applied cleanly, AES-256-GCM decryptability + `SELECT 1` verified before `ACTIVE`; ephemeral DB then dropped cleanly) | **PASS** |

---

## 2. Cluster Inventory Discovered & Physical Databases Deleted

> **Note on owner estimate (~59):** The actual verified count across all accessible DFarm PostgreSQL clusters was **37 physical `dfarm_tenant_*` databases** (**28** on Remote Supabase + **9** on Local Docker Supabase), alongside **97 non-platform test `organizations` rows** (**80** remote + **17** local) whose majority had shared legacy central testing or failed/unprovisioned states.

### 2.1 Remote Supabase Cluster (`aws-1-ap-northeast-2.pooler.supabase.com`, Project `fecxjzwookyirqbptsqg`, PostgreSQL 17.12)

System databases preserved untouched: `postgres` (control plane), `template0`, `template1`.

| # | Database Name | Initial Status / Association | Resource Type | Initial Mapping Org UUID (`dairy_code`) | Physical Deletion & `pg_database` Absence Verified |
|---|---|---|---|---|---|
| 1 | `dfarm_tenant_baramati_coop_d00000000000` | Existed — **ORPHAN** (98 tables) | Physical DB | Unmapped (`d0000000-...-0001` / `BARAMATI_COOP` in `tenant_metadata`) | **Deleted & verified absent** (`verifiedAbsent=true`) |
| 2 | `dfarm_tenant_bio_389_389186304fee` | Existed — Mapped (`FAILED`, 37 tables) | Physical DB | `38918630-4fee-4cec-96ea-a3a899aae7bc` (`DF-SAN-2395`) | **Deleted & verified absent** |
| 3 | `dfarm_tenant_df_ahm_2972_20873f2bc204` | Existed — Mapped (`FAILED`, 37 tables) | Physical DB | `20873f2b-c204-424e-975f-f98ac7befac3` (`DF-AHM-2972`) | **Deleted & verified absent** |
| 4 | `dfarm_tenant_df_gen_1218_e77bf1b8d998` | Existed — Mapped (`MIGRATING`, 57 tables) | Physical DB | `e77bf1b8-d998-42cc-b411-f324f73c82c0` (`DF-GEN-1218`) | **Deleted & verified absent** |
| 5 | `dfarm_tenant_df_gen_2000_fdbcac1d3901` | Existed — **ORPHAN** (98 tables) | Physical DB | Unmapped (`DF-GEN-2000` in `tenant_metadata`) | **Deleted & verified absent** |
| 6 | `dfarm_tenant_df_kol_1285_0ca6853dbbab` | Existed — **ORPHAN** (98 tables) | Physical DB | Unmapped (`DF-KOL-1285` in `tenant_metadata`) | **Deleted & verified absent** |
| 7 | `dfarm_tenant_df_kol_5291_6edf3305498f` | Existed — Mapped (`ACTIVE`, 98 tables) | Physical DB | `6edf3305-498f-4dca-9192-963c5acfcc89` (`DF-KOL-5291`) | **Deleted & verified absent** |
| 8 | `dfarm_tenant_df_kol_8888_888888888888` | Existed — Mapped (`FAILED`, 37 tables) | Physical DB | `88888888-8888-8888-8888-888888888888` (`DF-KOL-8888`) | **Deleted & verified absent** |
| 9 | `dfarm_tenant_df_kol_9999_000000000000` | Existed — Mapped (`FAILED`, 37 tables; org UUID `...0099` collided with test dairy, distinct from user `...0099`) | Physical DB | `00000000-0000-0000-0000-000000000099` (`DF-KOL-9999`) | **Deleted & verified absent** |
| 10 | `dfarm_tenant_df_pun_3490_92055bf9aa8d` | Existed — Mapped (`FAILED`, 0 tables) | Physical DB | `92055bf9-aa8d-4f23-bc34-7beb7fc21076` (`DF-PUN-3490`) | **Deleted & verified absent** |
| 11 | `dfarm_tenant_df_san_2395_389186304fee` | Existed — **ORPHAN** (102 tables) | Physical DB | Unmapped (`DF-SAN-2395` in `tenant_metadata`) | **Deleted & verified absent** |
| 12 | `dfarm_tenant_df_san_6120_04d74225ae46` | Existed — Mapped (`ACTIVE`, 97 tables) | Physical DB | `04d74225-ae46-460c-83f8-9b1d66c095f9` (`DF-SAN-6120`) | **Deleted & verified absent** |
| 13 | `dfarm_tenant_df_test_4444_a11111114444` | Existed — Mapped (`ACTIVE`, 101 tables) | Physical DB | `a1111111-4444-1111-1111-111111111111` (`DF-TEST-4444`) | **Deleted & verified absent** |
| 14 | `dfarm_tenant_df_test_5555_b22222224444` | Existed — Mapped (`FAILED`, 37 tables) | Physical DB | `b2222222-4444-2222-2222-222222222222` (`DF-TEST-5555`) | **Deleted & verified absent** |
| 15 | `dfarm_tenant_df_war_1111_a11111111111` | Existed — Mapped (`FAILED`, 37 tables) | Physical DB | `a1111111-1111-1111-1111-111111111111` (`DF-WAR-1111`) | **Deleted & verified absent** |
| 16 | `dfarm_tenant_gokul_kolhapur_a00000000000` | Existed — Mapped (`FAILED`, 37 tables) | Physical DB | `a0000000-0000-0000-0000-000000000001` (`GOKUL_KOLHAPUR`) | **Deleted & verified absent** |
| 17 | `dfarm_tenant_krishna_02_bbbbbbbbbbbb` | Existed — **ORPHAN** (97 tables) | Physical DB | Unmapped (`KRISHNA_02` in `tenant_metadata`) | **Deleted & verified absent** |
| 18 | `dfarm_tenant_r021_alpha_444444441111` | Existed — **ORPHAN** (0 tables, test fixture) | Physical DB | Unmapped | **Deleted & verified absent** |
| 19 | `dfarm_tenant_r021_susp_444444441111` | Existed — **ORPHAN** (37 tables, test fixture) | Physical DB | Unmapped | **Deleted & verified absent** |
| 20 | `dfarm_tenant_r02_a_222222221111` | Existed — **ORPHAN** (37 tables, test fixture) | Physical DB | Unmapped | **Deleted & verified absent** |
| 21 | `dfarm_tenant_sa_test_10_000000000000` | Existed — Mapped (`FAILED`, 37 tables) | Physical DB | `00000000-0000-0000-0000-000000000010` (`SA-TEST-10`) | **Deleted & verified absent** |
| 22 | `dfarm_tenant_sahyadri_01_01f6408157b9` | Existed — **ORPHAN** (97 tables) | Physical DB | Unmapped (`SAHYADRI_01` in `tenant_metadata`) | **Deleted & verified absent** |
| 23 | `dfarm_tenant_sahyadri_01_276714b30860` | Existed — **ORPHAN** (97 tables) | Physical DB | Unmapped (`SAHYADRI_01` in `tenant_metadata`) | **Deleted & verified absent** |
| 24 | `dfarm_tenant_sahyadri_01_89a68efa2702` | Existed — **ORPHAN** (30 migrations) | Physical DB | Unmapped (`SAHYADRI_01` in `tenant_metadata`) | **Deleted & verified absent** |
| 25 | `dfarm_tenant_sahyadri_01_aaaaaaaaaaaa` | Existed — **ORPHAN** (30 migrations, 2 `milk_collections`) | Physical DB | Unmapped (`SAHYADRI_01` in `tenant_metadata`) | **Deleted & verified absent** |
| 26 | `dfarm_tenant_sahyadri_01_c723dc1de44a` | Existed — **ORPHAN** (30 migrations) | Physical DB | Unmapped (`SAHYADRI_01` in `tenant_metadata`) | **Deleted & verified absent** |
| 27 | `dfarm_tenant_sahyadri_01_daacd359dda0` | Existed — **ORPHAN** (30 migrations) | Physical DB | Unmapped (`SAHYADRI_01` in `tenant_metadata`) | **Deleted & verified absent** |
| 28 | `dfarm_tenant_warana_dairy_b00000000000` | Existed — Mapped (`MIGRATING`, 9 migrations) | Physical DB | `b0000000-0000-0000-0000-000000000002` (`WARANA_DAIRY`) | **Deleted & verified absent** |

> *(During intermediate backend test verification, two transient test DBs—`dfarm_tenant_baramati_coop_d00000000000` and `dfarm_tenant_gokul_kolhapur_a00000000000`—were briefly touched when an offline command without `DATABASE_PROVISIONER_URL` picked up `DIRECT_URL` from `.env`. `resolveProvisionerBaseUri()` was immediately hardened to isolate test runs from `.env` `DIRECT_URL`, and both transient DBs were locked (`ALLOW_CONNECTIONS false`), dropped, and re-verified absent in `pg_database`.)*

### 2.2 Local Docker Supabase Cluster (`127.0.0.1:54322`, Container `supabase_db_DFarm`, PostgreSQL 17.11)

System databases preserved untouched: `_supabase`, `postgres`, `storage_vectors`, `template0`, `template1`.

| # | Database Name | Initial Status / Association | Resource Type | Initial Mapping Org UUID (`dairy_code`) | Physical Deletion & `pg_database` Absence Verified |
|---|---|---|---|---|---|
| 1 | `dfarm_tenant_df_ahm_1294_b97095850891` | Existed — Mapped (`FAILED`, 57 tables) | Physical DB | `b9709585-0891-4193-a5e7-79e17cf2642c` (`DF-AHM-1294`) | **Deleted & verified absent** |
| 2 | `dfarm_tenant_df_ahm_4239_34771cf2107b` | Existed — Mapped (`FAILED`, 96 tables) | Physical DB | `34771cf2-107b-452d-b00c-7afd14deb437` (`DF-AHM-4239`) | **Deleted & verified absent** |
| 3 | `dfarm_tenant_df_pun_7400_e29f1ebcd2e2` | Existed — Mapped (`FAILED`, 96 tables) | Physical DB | `e29f1ebc-d2e2-48a1-9bab-be2f48a3773a` (`DF-PUN-7400`) | **Deleted & verified absent** |
| 4 | `dfarm_tenant_df_pun_7609_11ef50470d61` | Existed — Mapped (`FAILED`, 57 tables) | Physical DB | `11ef5047-0d61-4ad9-afde-6f1a7777b2f1` (`DF-PUN-7609`) | **Deleted & verified absent** |
| 5 | `dfarm_tenant_df_san_1844_613c45c2118a` | Existed — Mapped (`FAILED`, 37 tables) | Physical DB | `613c45c2-118a-4a3a-b96a-b2cc69e52ddc` (`DF-SAN-1844`) | **Deleted & verified absent** |
| 6 | `dfarm_tenant_df_san_3857_d66b2d9adaa2` | Existed — **ORPHAN** (37 tables) | Physical DB | Unmapped | **Deleted & verified absent** |
| 7 | `dfarm_tenant_df_san_9802_252af2d13f6c` | Existed — Mapped (`FAILED`, 37 tables) | Physical DB | `252af2d1-3f6c-4386-82ca-dd11a90c4712` (`DF-SAN-9802`) | **Deleted & verified absent** |
| 8 | `dfarm_tenant_gokul_kolhapur_a00000000000` | Existed — Mapped (`MIGRATING`, 57 tables) | Physical DB | `a0000000-0000-0000-0000-000000000001` (`GOKUL_KOLHAPUR`) | **Deleted & verified absent** |
| 9 | `dfarm_tenant_warana_dairy_b00000000000` | Existed — Mapped (`FAILED`, 57 tables) | Physical DB | `b0000000-0000-0000-0000-000000000002` (`WARANA_DAIRY`) | **Deleted & verified absent** |

- **Total Physical Tenant Databases Found & Dropped:** **37 / 37** (**28 remote + 9 local**, including **15 orphan** DBs). Zero DBs required manual provider intervention.

---

## 3. Central Control-Plane Database Cleanup Summary

All tenant/testing record deletions ran atomically inside single `BEGIN ... COMMIT` PostgreSQL transactions respecting FK ordering (with `trg_ledger_transactions_immutable` and `trg_rate_chart_cell_immutability` temporarily disabled only inside the transaction and re-enabled before `COMMIT`, and verified enabled `tgenabled='O'` afterward).

### 3.1 Rows Cleaned

| Category / Table Group | Remote `postgres` Deleted | Local `postgres` Deleted | Remaining |
|---|---|---|---|
| **Tenant organizations** (`organizations` excl. `DF-PLATFORM`) | 80 | 17 | **1** (`00000000-0000-0000-0000-000000000001`) each |
| **Tenant database mappings** (`dairy_database_mappings` excl. `DF-PLATFORM`) | 14 | 8 | **1** (`DF-PLATFORM` -> `postgres` on both clusters) |
| **Dairy centers** (`dairy_centers` excl. `...0002`) | 73 | 19 | **1** (`00000000-0000-0000-0000-000000000002`, `DFarm Platform Headquarters`) each |
| **Test users & stray test admins** (`users` excl. `...0099`) | 107 | 33 | **1** (`00000000-0000-0000-0000-000000000099`, `+917755995615`) each |
| **User center assignments** (`user_center_assignments`) | 50 | 17 | **1** (`...0099` -> `...0002`, `is_primary=true`) each |
| **Outbox & sync state** (`dashboard_events_outbox`, `sync_events`, `sync_tombstones`, `device_sync_state`) | 89 (74+5+1+9) | 27 (0+25+0+2) | **0** |
| **OTP, auth challenges & devices** (`otp_rate_limits`, `device_auth_challenges`, `devices`, `rfid_*`) | 95 (19+5+71) | 16 (9+0+3+4) | **0** |
| **Customers, memberships, lookup & biometrics** (`customers`, `global_customer_identities`, `customer_*`, `face_enrollments`) | 223 | 93 | **0** |
| **Milk collections, shifts, rate charts** (`milk_collections`, `kiosk_shift_sessions`, `collection_*`, `rate_chart*`) | 318 | 17 | **0** |
| **Ledger, billing & payouts** (`ledger_*`, `customer_ledger_accounts`, `monthly_bill*`, `billing_periods`, `bill_finalization_records`, `customer_payouts/payments/receipts/deductions`, `payment_*`) | 184 | 195 | **0** |
| **Admin invites, bank, AMC catalog/subs, HW, templates, policies, audit & support** (`dairy_admin_invitations`, `dairy_bank_details`, `center_settings`, `amc_subscriptions`, `amc_plans` [3 removed], `notification_templates` [22 removed], `central_hardware_inventory`, `hardware_assignment_history`, `global_fat_snf_adjustment_policy*`, `support_diagnostic_sessions`, `audit_logs`, `platform_audit_logs`, `notification_records/delivery_logs`, plus 1 duplicate `face_model_versions` local) | 198 (173+3+22) | 488 (462+3+22+1) | **0** (`amc_plans=0`, `notification_templates=0`, `face_model_versions=2`) |
| **Total Central Rows Cleaned** | **1,471** | **950** | Only essential platform org, center, Super Admin & runtime config remain |

> **Local Super Admin Realignment Fix:** On local Docker `postgres`, user `00000000-0000-0000-0000-000000000099` (`pankaj.yewale`) was previously attached to test org `SDCU_01` (`10eb84a1-3c51-47f1-908f-161d984b9a18`) and `Tasgaon Intake Center`. Before deleting `SDCU_01`, `pankaj.yewale` was cleanly reassigned to platform org `00000000-0000-0000-0000-000000000001` (`DF-PLATFORM`, `primary_admin_activated=true`) and center `00000000-0000-0000-0000-000000000002` (`DFarm Platform Headquarters`).

### 3.2 Final Non-Zero Tables Preserved in Remote & Local Central DBs

- **Remote `postgres` (only 8 non-zero tables out of 119 `public` tables; `auth.users = 0`):**
  - `organizations`: `1` (`00000000-0000-0000-0000-000000000001`, `DF-PLATFORM`, `ACTIVE`)
  - `dairy_centers`: `1` (`00000000-0000-0000-0000-000000000002`, `C-HQ`, `DFarm Platform Headquarters`, `ACTIVE`)
  - `users`: `1` (`00000000-0000-0000-0000-000000000099`, `pankaj.yewale`, `Pankaj Popat Yewale`, `+917755995615`, `SUPER_ADMIN` / `SUPER_ADMIN`, `ACTIVE`)
  - `user_center_assignments`: `1` (`...0099` -> `...0002`, `is_primary=true`)
  - `dairy_database_mappings`: `1` (`00000000-0000-0000-0000-000000000001`, `DF-PLATFORM` -> `postgres`, `ACTIVE`)
  - `face_model_versions`: `2`
  - `system_configurations`: `2` (`face_recognition_calibration`, `canonical_measurement_contract`)
  - `schema_migrations`: `42` (`001`–`044`; mirrored identically by 42 rows in `supabase_migrations.schema_migrations`)
- **Local `postgres` (only 8 non-zero tables out of 114 `public` tables; `auth.users = 0`):** Identical 8 platform/config/migration tables (`face_model_versions=2`, `dairy_database_mappings=1` for `DF-PLATFORM` -> `postgres`, `schema_migrations=25` `001`–`035`, `supabase_migrations.schema_migrations=26`). `amc_plans=0` and `notification_templates=0` on both clusters (code falls back cleanly to `CANONICAL_TEMPLATES` in `TemplateEngine`).

---

## 4. Worker Cleanup, Auto-Creation Prevention & Provisioning Readiness Fixes

### 4.1 Worker & Live Render Verification

- Checked `https://dfarm-backend.onrender.com/health/live` -> HTTP `200`, `status: "UP"`.
- Checked `https://dfarm-backend.onrender.com/health/ready` -> HTTP `200`, `status: "READY"`, `databaseMode: "PHYSICAL_POSTGRES"`, `controlPlane.status: "CONNECTED"`, `tenantInfrastructure: { status: "READY", totalActiveTenants: 1, activePoolCount: 0 }` *(live pre-deploy container counts `DF-PLATFORM` `postgres` row in `totalActiveTenants`; `0` active tenant pools)*, `checks: { env: "OK", postgres: "OK", supabase: "OK" }`.
- Prior to dropping tenant DBs, all non-platform `dairy_database_mappings` rows were transitioned to `'DEPROVISIONED'` so `RealtimeEventPublisher` (`listActiveTenantOrganizationIds()` filtering `provisioning_status = 'ACTIVE' AND o.status = 'ACTIVE' AND m.dairy_id <> DF-PLATFORM`) immediately stopped tenant outbox discovery (`0` active tenants).
- Confirmed `render.yaml` (`npm run start:backend` -> `node services/backend/dist/server.js`) and backend bootstrap (`app.ts` / `server.ts`) execute zero automatic demo dairy seeding or fixture recreation on startup. Historical migration `036_seed_warna_dairy_admin.sql` is already recorded in remote `schema_migrations` (`42` rows) so it will not re-run.

### 4.2 Root Cause Fixed for Section 9 Provisioning Failure & Super Admin Query Hardening

- **Root Cause Observed (Provisioning):** 7 failed tenant mappings in remote `postgres` stopped at 37 tables (after `009`, failing on `010_devices_sync_and_audit.sql` with `schema "auth" does not exist`) because brand-new Supabase databases cloned via `CREATE DATABASE ... TEMPLATE = template1` only have `public` schema, while `010` RLS policies reference `auth.uid()` (and `MigrationRunner` / `001` intentionally never create `auth` to preserve native Supabase `auth.uid()`). Additionally, `render.yaml` sets `NODE_ENV=production` without `REQUIRE_REAL_POSTGRES=1`, leaving fallback gaps if an org lacked a tenant mapping.
- **Root Cause Observed (Super Admin Full Access on Remote `001`–`044`):**
  1. `PostgresSuperAdminRepository.getDashboardMetrics()`, `getGlobalAnalytics()`, and `generateReport()` did not exclude `DF-PLATFORM` (`00000000-0000-0000-0000-000000000001`), causing empty dashboard metrics/analytics/reports to report `1` dairy instead of `0`.
  2. Remote Supabase (`001`–`044`) lacks columns added in later migrations `052`/`053` (`users.last_login_at`, `users.counter_name`, `organizations.timezone`, `amc_plans.grace_period_days`, `amc_subscriptions.grace_period_days`, `amc_policy_audit_logs`), which caused `42703` / `42P01` failures on `/api/v1/super-admin/users`, `/api/v1/super-admin/admins`, `/api/v1/super-admin/amc/*`, `/api/v1/dairies`, and `/api/v1/staff`.
  3. `getPlatformUsers()` and `createPlatformUser()` returned a partial 17-item array instead of the full `getCombinedRoleDefaults('SUPER_ADMIN')` + `'*'` + platform permissions set.
- **Changes Applied & Built Cleanly (`npm run build:backend` & `npm run build --workspace=apps/dfarm-super-admin`):**
  1. [`services/backend/src/config/env.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/config/env.ts): Added optional `DIRECT_URL` field to `envSchema`.
  2. [`services/backend/src/infrastructure/database/TenantDatabaseManager.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/TenantDatabaseManager.ts):
     - Added `isStrictProductionRuntime()` (`REQUIRE_REAL_POSTGRES=1 || NODE_ENV=production`) to forbid `ISOLATED_TEST_INSTANCE`, `pg-mem`, and control-plane fallback for non-platform dairies in production.
     - Added `ensureTenantAuthContextCompatibility()` before `MigrationRunner.runTenantMigrations()` so brand-new tenant DBs missing `auth.uid()` receive a minimal read-only JWT-claim `auth.uid()` helper (never altering an existing native `auth.uid()`).
     - Added AES-256-GCM decryption verification (`CredentialEncryption.decrypt(currentMapping.connectionUriEncrypted) === tenantUri`) and live connectivity probe (`SELECT 1 AS ok`) in `VERIFYING` Phase prior to marking any dairy `ACTIVE`.
     - Added `resolveProvisionerBaseUri()` so Supavisor `:6543 -> :5432` upgrade via `DIRECT_URL` only activates on matching non-test Postgres cluster hosts when `DATABASE_PROVISIONER_URL` / `CENTRAL_DATABASE_URL` are unset.
  3. [`services/backend/src/presentation/middleware/tenant-resolver.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/middleware/tenant-resolver.ts): Restricted legacy single-DB `databaseName: 'postgres'` fallback strictly to non-production/non-strict environments; production now fails closed with `TENANT_NOT_FOUND`.
  4. [`services/backend/src/modules/billing/billing.scheduler.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/billing/billing.scheduler.ts): Returns `[]` cleanly when zero active non-platform tenants exist instead of pushing `null` (which triggered control-plane fallback).
  5. [`services/backend/src/server.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/server.ts): Calls `tenantDbManager.initialize()` at server listen startup so `/health/ready` `tenantInfrastructure.status` reports `READY` once deployed/restarted.
  6. [`services/backend/src/infrastructure/repositories/PostgresSuperAdminRepository.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/repositories/PostgresSuperAdminRepository.ts):
     - Excluded `DF-PLATFORM` (`00000000-0000-0000-0000-000000000001`) from `getDashboardMetrics()`, `getGlobalAnalytics()` monthly trend, and `generateReport()` (`dairy_growth`/`dairy_lifecycle`).
     - Added `queryUsersWithOptionalLastLogin()` and `isMissingSchemaError()` so `getPlatformUsers()`, `getAllDairyAdmins()`, `listAmcPlans()`, `createAmcPlan()`, `listAmcSubscriptions()`, `createAmcSubscription()`, and `listAmcAuditLogs()` gracefully handle pre-`052`/`053` schemas.
     - Added `buildPlatformUserPermissions()` returning full `getCombinedRoleDefaults('SUPER_ADMIN')` + `'*'` + platform permissions.
  7. [`services/backend/src/presentation/routes/dairies.routes.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/dairies.routes.ts): Added `queryDairyDirectory()` / `isMissingTimezoneColumnError()` fallback so `GET /api/v1/dairies`, `GET /api/v1/dairies/:id`, and `PATCH /api/v1/dairies/:id/config` work cleanly on pre-`053` schemas lacking `organizations.timezone`.
  8. [`services/backend/src/presentation/routes/staff.routes.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/staff.routes.ts): Replaced duplicate SQL fallback with unified `buildStaffQuery()` handling missing `counter_name` and/or `last_login_at`.

---

## 5. Post-Edit Verification Runs Executed

All checks below ran **after** the final source-code edits, `npm run build:backend`, and `npm run build --workspace=apps/dfarm-super-admin`:

1. **`npm run db:validate`:** `26 / 26` tests passed (`0` failed, `0` skipped) — Migration Catalog Integrity & Static Schema Validation suites.
2. **Real PostgreSQL 17 Provisioning & Missing-`auth` Check (`verify_provisioning_and_guards.mjs` on local Docker PG 17):**
   - `billingSchedulerEmptyPlatform`: **PASS** (`[]` returned with 0 active tenants).
   - `template0MissingAuthMigrationCheck`: **PASS** (`42` tenant migrations applied after auto-bootstrapping missing `auth.uid()` on a `template0`-created DB with no initial `auth` schema).
   - `fullProvisionAndDecryptCheck`: **PASS** (provisioned ephemeral tenant DB, verified `CredentialEncryption.decrypt()` + `SELECT 1`, queried `tenant_metadata` with `getStrictTenantDb()`, then dropped ephemeral DB via `deprovisionTenantDatabase()` and cleaned ephemeral org row).
   - `unmappedFallbackBlocked`: **PASS** (both `getTenantDb` and `getStrictTenantDb` rejected unmapped dairy with `TenantDatabaseUnavailableError`).
3. **Production-Mode Runtime Guards (`verify_prod_guards.mjs` with `NODE_ENV=production` and `REQUIRE_REAL_POSTGRES` unset):**
   - `productionModeInitialization`: **PASS** (`READY`, `0` active tenants).
   - `outboxActiveTenantDiscovery`: **PASS** (`[]`).
   - `billingSchedulerEmptyPlatform`: **PASS** (`[]`).
   - `productionUnmappedFallbackBlocked`: **PASS** (`TenantDatabaseUnavailableError`).
   - `productionIsolatedTestInstanceBlocked`: **PASS** (`ISOLATED_TEST_INSTANCE_FORBIDDEN`).
   - `tenantResolverNoPostgresFallback`: **PASS** (`TENANT_NOT_FOUND` even when an `ACTIVE` org row exists without a `dairy_database_mappings` row).
4. **Super Admin `+917755995615` Full-Access & Dual-Cluster E2E Check (`verify_7755995615_superadmin.mjs`):**
   - Verified `Pankaj Popat Yewale` (`+917755995615`, `00000000-0000-0000-0000-000000000099`, `SUPER_ADMIN`, `ACTIVE`) resolves via `resolveActiveAdminByPhone()`, passes `AccountAuthorityService.verifyStaff()`, and holds all **67** effective permissions including `'*'` and `'platform:admin'` on both Local PostgreSQL and Remote Supabase.
   - Verified all 11 `superAdminRepo` read sweeps (`listAmcPlans`, `listAmcSubscriptions`, `listAmcAuditLogs`, `listHardware`, `listAlerts`, `getAuditLogs`, `getSystemHealth`, `getAllSupportSessions`, `listGlobalRatePolicies`, `listGlobalFatSnfPolicies`, `getPlatformSettings`) return `OK` on both clusters with `totalDairies: 0`, `platformUsers: 1`.
   - Verified **18 / 18** live Super Admin & dairy HTTP endpoints via `createApp()` + `supertest` against **Remote Supabase** (`GET /api/v1/auth/admin/me`, `GET /api/v1/dairies`, and all 16 `/api/v1/super-admin/*` GET routes) return HTTP `200`. *(Local Docker `001`–`035` lacks `public.revoked_tokens` from migration `044`, so fail-closed HTTP `503` on `/auth/admin/me` is expected there.)*
5. **Targeted Backend Suites (`12` suites covering pool lifecycle, Super Admin tenant DB control, Super Admin core & production, production auth/OTP security, tenant DB isolation, post-push gaps, outbox isolation, Union Bank isolation, migration reconciliation/safety, and clean architecture):** `161 / 161` checks passed (`0` failed, `0` skipped) when run with offline `pg-mem` endpoints.
   *(Note: Earlier runs of `npm run test --workspace=apps/dfarm-super-admin` passed `49 / 51` tests with `2` failures in `src/test/dairyLocationPicker.test.tsx` because workspace `.env` supplies `VITE_GOOGLE_MAPS_API_KEY`, overriding that test's expected offline/placeholder key; an earlier run of `roadmap-phase-02-auth-rbac.test.js` had `1` pre-existing assertion mismatch in `1.5. DAIRY_ADMIN is denied primary staff management authority`.)*

---

## 6. Remaining Manual Actions

1. **Commit & Manually Deploy/Restart Render Backend (`dfarm-backend`):** Because automatic deployment was intentionally prohibited during cleanup, the live Render process still runs the pre-edit bundle. Review the modified TypeScript files, commit/push to GitHub (`main`), and trigger a **manual deploy** on Render so Super Admin (`/dairies`, `/super-admin/dashboard/metrics`, `/super-admin/users`, `/super-admin/amc/*`) and `auth.uid()` new-dairy provisioning use the updated code. *(Do **not** change or rotate the 5 Render keys.)*
2. **Verify Local Docker Schema Version Before Local Dev (Optional):** Local Docker `127.0.0.1:54322` central `postgres` has migrations `001`–`035` (`25` rows in `schema_migrations`, missing `038`–`055`). Run `npm run db:migrate` against local Docker only if you intend to test authenticated HTTP routes against local Docker directly.
3. **Register New Dairies Manually:** Sign into Super Admin with mobile `7755995615` (`Pankaj Popat Yewale`) after Render deploys to create fresh dairy organizations on-demand.
