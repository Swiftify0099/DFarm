# DFarm — Phase 11 Production Readiness & Residual Gap Report

- **Repository:** `Swiftify0099/DFarm`
- **Branch:** `fix/cloudflare-pages-production-deploy`
- **Base Commit Audited:** `20d4029f4c2ad75fcfd1d405ea945a3583fe0c00` *(parent: `017a6aede68a55d887bd9e9dae2ea3e2606d3fd5`, plus local final remediation & test updates)*
- **Generated At:** `2026-11-29`
- **Truth & Evidence Standard:** All offline (`pg-mem`, Vite, Vitest, Jest, `tsc`, static catalog checks) and external CI (`017a6ae`) runs are separated strictly from live PG 17, external cloud, hardware, and Gitleaks gates that could not execute locally on this host.

---

## 1. Honest Production-Readiness Verdict

**Current Status: `NOT YET PRODUCTION-GO LIVE READY (LOCAL CODE/OFFLINE REMEDIATION COMPLETE; ENVIRONMENT & EXTERNAL OPERATOR GATES REQUIRED)`**

Local code, database migrations (`001`–`051` + `031_quarantine`), workspace TypeScript/Vite builds, and offline test suites are clean, with all newly discovered code blockers (`DF-004`, `DF-005`, `DF-006`, `DF-010`, `DF-018`, `DF-023`, `DF-026`, `051`/`PLATFORM_OPERATOR`, `idempotency.ts`, explicit biometric `:id` bypass, rate-chart `status` alignment, Super Admin `503` forwarding, and `dfarm-dairy-admin` build break) fixed and verified locally. However, **go-live remains gated** on PostgreSQL 17 CI re-verification after push plus the external operator, security, banking, cloud, and hardware actions below.

---

## 2. Environment-Blocked Verification Gates (`BLOCKED_BY_ENVIRONMENT` on Host)

1. **Physical PostgreSQL `17.12` Test Suites (`BLOCKED_BY_ENVIRONMENT`):**
   - `psql` and `pg_ctl` are not installed on this Windows host, no PostgreSQL Windows service is registered, and `docker.exe` (`C:\Program Files\Docker\Docker\resources\bin\docker.exe`) cannot start containers because the Docker Desktop Linux engine pipe (`//./pipe/dockerDesktopLinuxEngine`) is unavailable.
   - Consequently, live PostgreSQL 17 suites were **not executed locally after the final edits** and must run cleanly in GitHub Actions after commit/push:
     - `RESTART-03` (`dfarm-restart03-postgres17.yml`): `restart03-real-postgres.test.js`, `restart032-real-postgres.test.js`, `restart033-real-postgres-repositories.test.js` (**includes repaired Test 6 biometric `CUSTOMER_SELF_SERVICE_VIOLATION`**), `customer-ledger-accounting.test.js` (**includes repaired Test 24 `$13::text` BillingService suite**), `concurrent-idempotency-financial.test.js`, plus `restart037-pool-lifecycle.test.js`.
     - `RESTART-04` (`dfarm-restart04-postgres17.yml`): `restart04-real-postgres-device-sync.test.js`.
     - `RESTART-05` (`dfarm-restart05-postgres17.yml`): `restart05-real-postgres-migrations.test.js` (**needs push so `051_platform_operator_role_and_nullable_org.sql` & updated `catalog.ts` verify against PG17**).
     - `RESTART-09` & `RESTART-10` (`dfarm-restart09-postgres17.yml`, `dfarm-restart10-postgres17.yml`): modified locally with runtime `openssl rand -hex 32` keys; require push + CI green run.
     - `@dfarm/database` `test:postgres` (`real-postgres-verification.test.js`) cleanly skipped offline.
     - Legacy/browser PG suites (`prompt223`, `prompt4*`, `prompt5*`, `prompt6*`, `prompt7*`, plus `15` legacy direct-`pg` backend suites `billing-engine`, `collection-workflow`, `customer-endpoints`, `customer-lifecycle-security`, `customer-mobile-p18`, `customer-payments-p15`, `dashboard-history-verification`, `employee-payroll-phase16`, `feed-inventory-phase14`, `health-and-auth`, `identification-phase08`, `notification-engine-p19`, `phase11-rate-and-integration`, `registration-app-connectivity`, `sync-engine`, and `prompt5-2-1-rate-sync-gate`) cannot run offline without a live PostgreSQL instance (`ECONNREFUSED 127.0.0.1:59999`).
   - Fail-closed safety verified: running `REQUIRE_REAL_POSTGRES=1 node --test services/backend/tests/restart033-real-postgres-repositories.test.js` exits `1` rather than silently passing on `pg-mem`.
2. **Local Gitleaks CLI Scan (`NOT_INSTALLED` on Host):**
   - `Get-Command gitleaks` returned not installed, so Gitleaks could not run locally after our final edits.
   - Tracked-file inspection across all `1,799` tracked files under `apps/`, `packages/`, `services/`, and `supabase/` found `0` tracked `.env`/`.pem`/`.key`/`.temp`/`chrome-cdp` files and `0` live credential matches (`AIza...`, `sk_live_`, `rzp_live_`, `ghp_`, `AKIA...`, `BEGIN ... PRIVATE KEY`). Full `.gitleaks.toml` validation awaits CI `secret-scan.yml` upon push.

---

## 3. Residual Code & Test Gaps Identified During Final Audit

1. **Legacy Employee/HR/Payroll & Legacy Ledger Services Still Import Central `pool` (`services/backend/src/db.js`) — `P1/P2` Architecture Gap:**
   - [services/backend/src/presentation/routes/index.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/index.ts#L26-L56) mounts `/employees` ([employee.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/employees/employee.routes.ts)), `/attendance` ([attendance.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/employees/attendance.routes.ts)), and `/payroll` ([payroll.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/employees/payroll.routes.ts)).
   - Inspection confirmed `employee.service.ts`, `attendance.service.ts`, `salary.service.ts`, `payroll.service.ts` (`lines 58..720`), and `modules/ledger/ledger.controller.ts` (`line 16`) still execute queries against single-pool `pool` from `../../db.js` instead of `tenantDbManager.getStrictTenantDb(orgId)`.
   - Additionally, [employee.service.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/employees/employee.service.ts#L544) interpolates `auth.organizationId` directly into a SQL string (`WHERE id = $1 AND organization_id = '${auth.organizationId}'`) instead of using a bound parameter.
   - **Impact:** These HR/payroll endpoints are outside milk collection/billing/Union Bank payouts, but must NOT be exposed to multi-tenant production traffic until refactored onto `tenantDbManager.getStrictTenantDb(organizationId)` with fully parameterized SQL.
2. **Routes Covered Only Offline Without Dedicated PG17 CI Tests (`P2` Verification Gap):**
   - Super Admin HTTP routes (`/dairies/*`, `/super-admin/*`), cross-instance `044` `revoked_tokens` HTTP replay, Dairy Admin operational endpoints (`/staff`, `/notifications`, `/dashboard`, `/reports`), and Customer `/memberships`/`/switch-dairy` HTTP endpoints are thoroughly verified in `pg-mem` / Vitest / Jest offline suites, not yet inside live PG17 CI workflows.
3. **Production-Mode Guarded Legacy Branch in `BillingService.getBillingDb`:**
   - [billing.service.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/billing/billing.service.ts#L80-L114) enforces strict `tenantDbManager.getStrictTenantDb` / `TENANT_ORGANIZATION_REQUIRED` when `NODE_ENV === 'production'` or `REQUIRE_REAL_POSTGRES === '1'`, leaving a non-strict `pool` fallback only for unmapped dev/test calls.
4. **Local Untracked `.env` Maps Key Injection Risk:**
   - As noted in `DFARM_GITLEAKS_02_OPERATOR_REMEDIATION_AND_HISTORY_CLEANUP_PLAN.md` §2.3, building `apps/dfarm-super-admin` locally reads untracked `.env` `VITE_GOOGLE_MAPS_API_KEY`; operators must replace/rotate that key in Google Cloud Console, local `.env`, and Cloudflare Pages before building/deploying any release bundle.

---

## 4. Mandatory External & Operator Release Blockers

| Blocker ID | Related Issues | Required External Action (Do Not Automate Without Authorization) |
| :--- | :--- | :--- |
| **EXT-01** | `DF-003`, `DF-013`, `DF-032` | **Credential Rotation:** Revoke/replace historical Google Maps API key (HTTP referrer + API restricted), rotate `DOVE_SMS_AUTHKEY` & WhatsApp secrets, sign out / audit Google accounts associated with historical `.temp/chrome-cdp/`, rotate `JWT_SECRET`/`DATA_ENCRYPTION_KEY_HEX`/`TENANT_DB_ENCRYPTION_KEY`/SMTP/DB secrets, and verify `DF-SAN-2813` state. |
| **EXT-02** | `DF-003` | **Redacted Git History Rewrite (`git-filter-repo`):** Push clean branch commit first; take a fresh verified `--mirror` backup + `git bundle`; purge `.temp/chrome-cdp/` (`--invert-paths`) and scrub exposed Maps key / `DF-SAN-2813` token / legacy SMS string (`--replace-text`); force-push all `4` branches and request GitHub Support cleanup of read-only `refs/pull/1..8/head`; verify `secret-scan.yml` passes `0` findings. |
| **EXT-03** | `DF-020` | **Production Schema Migration (`001`–`051`):** Run `node scripts/migrate.js --validate-only` (`52` catalog entries: `18` control-plane, `39` tenant-operational, `031_quarantine` excluded) and roll out cleanly after full backups. |
| **EXT-04** | `DF-022` | **Legacy Beneficiary Bank Encryption Backfill:** Encrypt any legacy plaintext `customers.bank_account_number` rows per tenant using `DATA_ENCRYPTION_KEY_HEX` and backfill `bank_account_mask` before enabling bank payouts. |
| **EXT-05** | `DF-024` | **Union Bank Corporate Onboarding & UAT:** Complete corporate account onboarding, mTLS/credentials, and Reverse MIS UAT sign-off before enabling `HOST_TO_HOST_API`. |
| **EXT-06** | `DF-019` | **Physical Kiosk Hardware Bench Test:** Validate RS232 scale, ultrasonic analyzer, RFID reader, and ESC/POS printer end-to-end against `apps/dfarm-collection-app` on physical hardware. |
| **EXT-07** | `DF-008`, `DF-027`, `DF-028`, `DF-031`, `DF-032` | **Cloud & Worktree Sign-Off:** Audit Render production env vars (`NODE_ENV=production`, secrets, `CORS_ORIGIN`, TLS DB URLs), Cloudflare Pages `_headers` CSP/HSTS & domain mapping, and archive external sibling worktrees (`C:/Users/panka/OneDrive/Desktop/DFarm` & stale `dfarm-audit-mirror.git`). |
