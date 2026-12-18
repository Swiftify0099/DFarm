# DDFarm — Phase 10.2.1 Final Source Security & Concurrency Audit Report

- **Branch:** `feat/unified-dairy-operations-platform`
- **Local `HEAD` & Local `origin/feat/unified-dairy-operations-platform` Ref:** `15ace8545ddd0f002385c91ba9547dff817f8dc3` (parent: `3e294c4586b2fb6bdf296fbbef8bf82b2d451b20`)
- **Previous Report:** [DDFARM_PHASE_10_2_DETERMINISTIC_QA_AND_DELETION_COMPLIANCE_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DDFARM_PHASE_10_2_DETERMINISTIC_QA_AND_DELETION_COMPLIANCE_REPORT.md)
- **Final Production Readiness Verdict:** **BLOCKED** *(Source security, Migration `075` RLS/privilege hardening, account-deletion concurrency controls, SMS/email fail-closed readiness, and all offline backend/frontend test suites + builds **PASS**; production release remains **BLOCKED** until Android upload signing keystore, live disposable PostgreSQL 17 execution, scheduled SLA monitoring, live DOVE SMS & HTTPS email delivery credentials, public HTTPS deployment verification, and physical device acceptance are completed by the operator.)*

---

## 1. Git State Reconciliation & Report Discrepancy

- **Observed Git Refs (read-only inspection; no `fetch`, `merge`, `reset`, `commit`, `push`, or `tag` executed):**
  - `git rev-parse --abbrev-ref HEAD` -> `feat/unified-dairy-operations-platform`
  - `git rev-parse HEAD` -> `15ace8545ddd0f002385c91ba9547dff817f8dc3`
  - `git rev-parse origin/feat/unified-dairy-operations-platform` -> `15ace8545ddd0f002385c91ba9547dff817f8dc3`
  - Commit `15ace854` (`feat: implement phase 10 release blocker closure and account deletion compliance features`) committed **122 files** (`8,175 insertions(+), 375 deletions(-)`), including Migration `074`, the deterministic clock refactor, the deletion compliance implementation, and [DDFARM_PHASE_10_2_DETERMINISTIC_QA_AND_DELETION_COMPLIANCE_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DDFARM_PHASE_10_2_DETERMINISTIC_QA_AND_DELETION_COMPLIANCE_REPORT.md).
- **Discrepancy Documented:**
  - Lines 3–4 and line 202 of [DDFARM_PHASE_10_2_DETERMINISTIC_QA_AND_DELETION_COMPLIANCE_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DDFARM_PHASE_10_2_DETERMINISTIC_QA_AND_DELETION_COMPLIANCE_REPORT.md) state `"Base HEAD: 3e294c45... no commits, tags, or pushes created"`. That statement is now superseded by commit `15ace854`, which committed those Phase 10.1 + 10.2 deliverables cleanly onto `feat/unified-dairy-operations-platform` (reflected in local `origin/feat/unified-dairy-operations-platform` as well).
- **Preserved Working Tree State:**
  - Prior to Phase 10.2.1 edits, the local working tree already contained preserved user changes in `apps/dfarm-customer-app/src/` (16 modified files + untracked `src/utils/apiError.ts` and `src/test/api-error-extraction.test.tsx`) and `packages/shared-types/tsconfig.json`. All existing user edits were preserved untouched, with Phase 10.2.1 changes layered cleanly on top as uncommitted working-tree edits.

---

## 2. Migration 074 RLS & Grant Audit + Additive Migration 075

### 2.1 Findings on Migration 074
Inspected [074_account_deletion_compliance_requests.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/074_account_deletion_compliance_requests.sql), historical grant migrations (`010_devices_sync_and_audit.sql`, `069_unified_identity_and_personal_devices.sql`), and [catalog.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/database/src/catalog.ts):
1. **Missing Explicit Privilege Revocations (`REVOKE ALL`) in `074`:** Unlike `069`, Migration `074` did not revoke `PUBLIC`, `anon`, or `authenticated` table privileges on `account_deletion_requests` or `account_deletion_audit_events`. Under Supabase `ALTER DEFAULT PRIVILEGES` or broad table grants such as `010_devices_sync_and_audit.sql` (`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated`), the `authenticated` role receives `SELECT`, `INSERT`, `UPDATE`, and `DELETE` privileges by default.
2. **Over-Broad `FOR ALL TO authenticated` Policy in `074`:**
   - `rls_adr_service_or_platform` on `account_deletion_requests` was defined `FOR ALL TO authenticated` with a `USING (...)` clause allowing any session whose `public.current_org_id()` appears in `linked_tenants` (`(elem->>'organizationId')::uuid = public.current_org_id()`), while `WITH CHECK (...)` restricted `INSERT`/`UPDATE` to `('SUPER_ADMIN', 'PLATFORM_OPERATOR')`.
   - Because PostgreSQL **`DELETE` RLS evaluation checks `USING` and ignores `WITH CHECK`**, an authenticated tenant user belonging to an org listed in `linked_tenants` satisfied `USING` for `DELETE` — allowing direct SQL/PostgREST `DELETE` on `account_deletion_requests` whenever table `DELETE` privilege exists on `authenticated`.
   - Additionally, `USING` did not exclude non-privileged tenant roles (such as `FARMER_CUSTOMER` or `COLLECTION_OPERATOR`), allowing direct `SELECT` of rows containing unmasked `normalized_mobile_number` and foreign tenants inside `linked_tenants`, while `account_deletion_audit_events` lacked explicit `INSERT`/`UPDATE`/`DELETE` policies.

### 2.2 Additive Migration 075 Design
Migration `074` was **left completely unmodified** because it is already committed in migration history (`15ace854`). Created additive Migration `075` at [075_account_deletion_rls_privilege_hardening.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/075_account_deletion_rls_privilege_hardening.sql) and registered it in [catalog.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/database/src/catalog.ts#L94) (`MigrationTarget.CONTROL_PLANE`):
- **Least-Privilege Table & Function ACLs:**
  - `REVOKE ALL ON TABLE public.account_deletion_requests` and `public.account_deletion_audit_events` from `PUBLIC`, `anon`, and `authenticated`.
  - `REVOKE ALL ON FUNCTION public.prevent_account_deletion_audit_mutation()` from `PUBLIC`, `anon`, and `authenticated`; grant `EXECUTE` only to `service_role`.
  - Grant `SELECT, INSERT, UPDATE` (never `DELETE` or `TRUNCATE`) on `account_deletion_requests` to `service_role`, and `SELECT, INSERT` (append-only; never `UPDATE`/`DELETE`) on `account_deletion_audit_events` to `service_role`.
- **Separate Explicit Per-Command RLS Policies:**
  - Drops combined `rls_adr_service_or_platform` and `rls_adae_service_or_platform`.
  - Creates 24 explicit `SELECT`, `INSERT`, `UPDATE`, and `DELETE` policies across `anon`, `authenticated`, and `service_role` on both tables:
    - `anon`: `false` on `SELECT`, `INSERT`, `UPDATE`, and `DELETE`.
    - `authenticated`: `false` on `INSERT`, `UPDATE`, and `DELETE`; `SELECT` strictly restricted to `public.current_user_role() IN ('SUPER_ADMIN', 'PLATFORM_OPERATOR')` (all tenant/customer workflows execute exclusively via backend `service_role` endpoints applying masking and org/center isolation).
    - `service_role`: `DELETE` explicitly `false` on `account_deletion_requests`, and both `UPDATE` and `DELETE` explicitly `false` on `account_deletion_audit_events`.
- **Immutable Audit Trigger Preserved:** Re-asserts `trg_immutable_account_deletion_audit BEFORE UPDATE OR DELETE ON public.account_deletion_audit_events` executing `public.prevent_account_deletion_audit_mutation()`.
- **Verification Status:** Catalog validation + static SQL/ACL regression test #8 **PASS**; live PG17 execution remains **NOT EXECUTED** (`psql`/`pg_dump`/Docker unavailable locally).

---

## 3. Confirmed vs. Hypothetical Security & Concurrency Risks

| Finding | Classification | Resolution / Current Status |
| :--- | :---: | :--- |
| Migration `074` `FOR ALL TO authenticated` + missing `REVOKE ALL` allows `USING`-matched `DELETE` & broad tenant `SELECT` under default grants | **Confirmed** | **Fixed** additively via [075_account_deletion_rls_privilege_hardening.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/075_account_deletion_rls_privilege_hardening.sql) (static/catalog **PASS**; live PG17 **NOT EXECUTED**) |
| Lost `linked_tenants` JSONB & `completion_summary` updates, duplicate audits/notifications, and premature multi-dairy device revocation in `AccountDeletionService` | **Confirmed** | **Fixed** via 3-phase claim/execute/merge protocol + keyed async locks + `FOR UPDATE` row locks in [AccountDeletionService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/AccountDeletionService.ts) (verified via `Promise.all` tests #5–7 **PASS**) |
| Re-entrant `target:` lock deadlock uncovered between `completeDeletionRequest` Phase 2 and `executeCustomerSoftDeletionInTenant` | **Confirmed** | **Fixed** by extracting `executeCustomerSoftDeletionInTenantLocked` (all 9 subtests pass in ~19s) |
| Duplicate route mounting of `/deletion-requests/*` in `customers.routes.ts` | **Confirmed** | **Fixed** by removing the redundant second block (lines 2499–2617) in [customers.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/customers.routes.ts) |
| `pg-mem` singleton `client.query` recursive re-wrapping across repeated `withTransaction` calls | **Confirmed** | **Fixed** in [TenantDatabaseManager.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/TenantDatabaseManager.ts) & [PostgresPool.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/PostgresPool.ts) |
| Overdue SLA escalation `evaluateOverdueDeletionRequests()` has no background scheduler and lacked `WHERE overdue_escalated_at IS NULL ... RETURNING id` | **Confirmed** | Atomic idempotent claim **Fixed**; manual-only invocation documented truthfully; scheduler design prepared below (**BLOCKED** until operated/deployed) |
| `DoveSmsService` only aborted missing/placeholder `DOVE_SMS_AUTHKEY` when `NODE_ENV=production`; `EmailService` `STANDBY_GATEWAY` returned `success: true` | **Confirmed** | `DoveSmsService` fails closed for missing/placeholder key in all envs; added `EmailService.sendOperationalComplianceNotification()` returning `delivered: false, status: 'NOT_SENT_PROVIDER_UNCONFIGURED', retryable: true` when unconfigured (test #9 **PASS**) |
| Multi-node PostgreSQL 17 `FOR UPDATE` contention and live Supabase `authenticated` role execution | **Hypothetical / Unverified Live** | Modeled in SQL + tested with single-process `Promise.all` on `pg-mem`; true multi-process PG17 verification **NOT EXECUTED** |
| Live external SMS/SMTP delivery, hosted staging URLs, and Play Store release signing | **Blocked Prerequisite** | **BLOCKED** pending operator credentials, keystore, and staging environment |

---

## 4. Account Deletion Concurrency Fixes (`AccountDeletionService.ts`)

Refactored [AccountDeletionService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/AccountDeletionService.ts) to prevent lost updates, duplicate execution, and long-lived database transactions:
1. **`createOrReplayVerifiedRequest()` Idempotent Concurrency Control:**
   - Serialized by `withDeletionLock(\`create:\${e164}:\${scope}\`)`, merges `preCreatedTicket` additions inside a `FOR UPDATE`-locked transaction, and catches PostgreSQL unique-violation `23505` on `uq_adr_active_mobile_scope` to replay cleanly without duplicate rows.
2. **Three-Phase `completeDeletionRequest()` Without Cross-DB TX Hold:**
   - **Phase 1 (Short `req:${requestId}` lock + `FOR UPDATE` claim TX):** Locks `account_deletion_requests WHERE id = $1 FOR UPDATE`, enforces `alreadyCompleted` replay, org/center authorization, and test-only `simulateTransientFailure` persistence, marks open requests `IN_PROGRESS`, computes `pendingTargets`, and releases the control-plane transaction **before** opening tenant database connections.
   - **Phase 2 (Per-target `target:${orgId}:${customerId}` serialized execution):** Re-checks fresh target status, invokes `executeCustomerSoftDeletionInTenantLocked` (locking `customers ... FOR UPDATE`, erasing non-erased `face_enrollments`, revoking `customer_consent_records`, updating `biometric_retention_records`, deactivating `rfid_card_assignments`, soft-deleting `customers` only if not already `SOFT_DELETED`, recording a single `audit_logs` entry and single `customer_notifications` row only on actual mutation, and suspending `customer_dairy_memberships`), resolves the owning dairy's `dairy_support_tickets`, and **defers global device revocation** (`forceDeviceRevocationIfNoRemainingActiveContexts: false`) until all dairies complete.
   - **Phase 3 (Short `req:${requestId}` lock + `FOR UPDATE` merge + final commit):** Merges only newly executed targets into `linked_tenants` and increments `completion_summary` cleanly inside `FOR UPDATE` so Dairy A and Dairy B completing simultaneously never overwrite each other's array entries or counts. Only when `allTargetsDone` becomes `true` does it invoke `revokeDevicesIfNoRemainingActiveContexts()` (locked by `device:${e164}`) once outside the final commit TX, then executes `UPDATE account_deletion_requests SET status = 'COMPLETED' ... WHERE id = $5 AND status <> 'COMPLETED' RETURNING *` and appends single `DEVICES_REVOKED` and `REQUEST_COMPLETED` audit events.
3. **Failure & Retry Preservation:** Transient errors update `status = 'FAILED' ... WHERE status <> 'COMPLETED'`, increment `retry_count`, log `REQUEST_FAILED`, and preserve any already-completed sibling dairy flags in `linked_tenants` for clean idempotent retry.

---

## 5. Overdue Escalation Automation & Scheduler Design

- **Actual Current State (Verified across entire `services/backend/src/`):**
  - `accountDeletionService.evaluateOverdueDeletionRequests()` is invoked **only** by the authenticated HTTP endpoint `POST /api/v1/customers/deletion-requests/evaluate-overdue` ([customers.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/customers.routes.ts#L355)).
  - Neither [server.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/server.ts) nor [ShiftSessionScheduler.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/ShiftSessionScheduler.ts) triggers `evaluateOverdueDeletionRequests()` automatically. Therefore, automated background SLA escalation is **not active today**.
- **Duplicate Escalation Idempotency Fix:**
  - `evaluateOverdueDeletionRequests()` now runs under `withDeletionLock('overdue-escalation-sweep')` and executes an atomic conditional claim:
    `UPDATE account_deletion_requests SET overdue_escalated_at = $1, escalation_notes = $2 WHERE id = $3 AND overdue_escalated_at IS NULL AND status IN ('VERIFIED_PENDING_REVIEW', 'IN_PROGRESS', 'FAILED') RETURNING id;`
  - Only when `RETURNING id` yields a row are tenant `dairy_support_tickets` updated and `OVERDUE_ESCALATED` audit events written. Verified with 3 concurrent `Promise.all` sweeps in test #7 (strictly 1 claim).
- **Safe Scheduler Integration Design (Operator Implementation Guide):**
  1. Modeled on [ShiftSessionScheduler.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/ShiftSessionScheduler.ts): introduce a `DeletionSlaScheduler` class with `start(intervalMs = 3_600_000)` / `stop()` (skipping `NODE_ENV=test`, calling `.unref?.()`, and coalescing concurrent local ticks via `activeSweep`), wired alongside `shiftSessionScheduler` in `server.ts`.
  2. Acquire a PostgreSQL transaction- or session-scoped advisory lock (`SELECT pg_try_advisory_lock(hashtext('dfarm_deletion_sla_sweep'))`) across replicas before invoking `evaluateOverdueDeletionRequests({ actorRole: 'PLATFORM_OPERATOR', actorUserId: SYSTEM_ESCALATOR_UUID })` so horizontal backend instances do not race.
  3. After escalation, dispatch compliance alert via `emailService.sendOperationalComplianceNotification(...)` only when `isLiveDeliveryConfigured()` is `true`, persisting explicit delivery status (`DELIVERED` vs `NOT_SENT_PROVIDER_UNCONFIGURED` / `FAILED`) for retryable alerting rather than failing silently.

---

## 6. SMS & Email Operational Readiness

- **DOVE SMS Gateway ([DoveSmsService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/sms/DoveSmsService.ts)) & OTP Service ([DoveOtpService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/otp/DoveOtpService.ts)):**
  - Startup config ([env.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/config/env.ts#L313-L322)) throws fatally in `production` if `DOVE_SMS_AUTHKEY` is empty or contains `placeholder`.
  - Runtime `sendLoginOtpSms()` now aborts cleanly (`{ success: false, response: 'SMS gateway is not configured...' }`) whenever `DOVE_SMS_AUTHKEY` is missing or placeholder across all environments.
  - When `sendLoginOtpSms()` returns `success: false`, `DoveOtpService.sendOtp()` deletes both the unconsumed OTP challenge and the `otp_rate_limits` cooldown reservation, logs an error, and throws `DomainError('...', 'SMS_DISPATCH_FAILED', 502)` so requesters receive an observable retryable failure and are not locked out for 60s.
  - Production responses and public `/api/v1/public/account-deletion/*` endpoints never expose `previewOtp`; `publicDeletionLimiter` limits public IP bursts to `12` requests/min outside `NODE_ENV=test`, and `otp_rate_limits` enforces a 60s durable cooldown per `(phone, purpose)`.
- **Operational Email Readiness ([EmailService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/email/EmailService.ts)):**
  - When `BREVO_API_KEY`, Gmail OAuth2 HTTPS, `RESEND_API_KEY`, and SMTP credentials are unset, `getProviderStatus()` reports `STANDBY_GATEWAY` (`isConfigured: false`).
  - Added `isLiveDeliveryConfigured()` and `sendOperationalComplianceNotification()` which **never** report `DELIVERED` or `success: true` on `STANDBY_GATEWAY` — returning `{ delivered: false, status: 'NOT_SENT_PROVIDER_UNCONFIGURED', retryable: true }` instead.
  - No SMS/SMTP/API secrets were invented or committed. Manual/live fulfillment via `d.farm.expart@gmail.com` and live DOVE SMS delivery remain **BLOCKED** pending operator credentials.

---

## 7. Verification & Regression Test Results

### 7.1 Targeted & Backend Three-Clock Verification (Post-Final-Edits)
| Check & Command | Exact Observed Result | Status |
| :--- | :--- | :---: |
| `@dfarm/database` + Backend build (`npm --workspace=@dfarm/database run build; npm run build:backend`) | Clean `tsc` exit `0` across `@dfarm/shared-types`, `@dfarm/shared-validation`, `@dfarm/database`, `@dfarm/backend` | **PASS** |
| Migration catalog (`$env:NODE_ENV='test'; node scripts/migrate.js --validate-only`) | `totalEntries: 74, activeEntries: 73, quarantinedEntries: 1, controlPlaneCount: 24, tenantOperationalCount: 59, diskSqlFilesChecked: 74` | **PASS** |
| PG17 static & mocked cleanup suite (`node --test scripts/test-pg17-harness-static.mjs`) | `3/3` subtests pass across `1` suite (`0` fail, `0` skipped, `0` cancelled) | **PASS** |
| Account deletion security & concurrency suite (`$env:NODE_ENV='test'; node --test services/backend/tests/account-deletion-compliance.test.mjs`) | `9/9` subtests pass across `1` suite (`0` fail, `0` skipped, `0` cancelled, `19,369 ms`) covering Migration `075` policy/grant hardening, concurrent multi-dairy `Promise.all`, same-org concurrency, partial failure retry, concurrent overdue idempotency, and SMS/email failure handling | **PASS** |
| Full backend suite — **Mid-day Closed Gap** (`DFARM_TEST_CLOCK_NOW='2026-12-18T14:24:00+05:30' node --test services/backend/tests/*.test.mjs`) | `200/200` subtests pass across `38/38` suites (`0` fail, `0` cancelled, `0` skipped, `214,529.87 ms`, exit `0`) | **PASS** |
| Full backend suite — **Morning Shift** (`DFARM_TEST_CLOCK_NOW='2026-12-18T08:30:00+05:30' node --test services/backend/tests/*.test.mjs`) | `200/200` subtests pass across `38/38` suites (`0` fail, `0` cancelled, `0` skipped, `207,825.34 ms`, exit `0`) | **PASS** |
| Full backend suite — **Evening Shift** (`DFARM_TEST_CLOCK_NOW='2026-12-18T19:00:00+05:30' node --test services/backend/tests/*.test.mjs`) | `200/200` subtests pass across `38/38` suites (`0` fail, `0` cancelled, `0` skipped, `197,048.81 ms`, exit `0`) | **PASS** |

### 7.2 Frontend Workspace & Signing / Infrastructure Checks
| Check & Command | Exact Observed Result | Status |
| :--- | :--- | :---: |
| Expo Customer App Jest (`npm --workspace=apps/dfarm-customer-app exec -- npx jest --runInBand`) | `25/25` test suites, `117/117` tests pass (`exit 0`, incl. `account-deletion-compliance.test.tsx` & `api-error-extraction.test.tsx`) | **PASS** |
| Expo Customer App TypeScript (`npm --workspace=apps/dfarm-customer-app run typecheck`) | `tsc --noEmit` (`exit 0`) | **PASS** |
| Dairy Admin Vitest & Build (`npx vitest run` & `npm run build`) | `14/14` test files, `45/45` tests pass; `tsc -b && vite build` (`exit 0`) | **PASS** |
| Super Admin Vitest & Build (`npx vitest run` & `npm run build`) | `2/2` test files, `4/4` tests pass; `tsc -b && vite build` (`exit 0`) | **PASS** |
| Collection PWA Read-Only Vitest (`npx vitest run` on `apps/dfarm-collection-app`) | `11/11` test files, `41/41` tests pass (`exit 0`); zero diff | **PASS** |
| Live PostgreSQL 17 (`scripts/verify-pg17-migration-and-backup.ps1` + Migration `075` live SQL/RLS) | `psql`/`pg_dump`/`pg_restore` and running Docker daemon unavailable | **NOT EXECUTED** |
| Upload Keystore / Release AAB (`apps/dfarm-customer-app/android/signing.properties`) | `Test-Path apps/dfarm-customer-app/android/signing.properties` -> `False` (operator key absent; fail-closed release gate intact) | **BLOCKED** |
| Live DOVE SMS / Live Outbound Email / Hosted Staging Play URLs / Physical Device Acceptance | External infrastructure and operator secrets unavailable | **BLOCKED** |

---

## 8. Exact Changed Files (Phase 10.2.1 Delta Over Commit `15ace854`)

### Phase 10.2.1 Created Files
- [supabase/migrations/075_account_deletion_rls_privilege_hardening.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/075_account_deletion_rls_privilege_hardening.sql)
- [DDFARM_PHASE_10_2_1_SECURITY_CONCURRENCY_CLOSURE_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DDFARM_PHASE_10_2_1_SECURITY_CONCURRENCY_CLOSURE_REPORT.md)

### Phase 10.2.1 Modified Source, Build & Test Files
- [packages/database/src/catalog.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/database/src/catalog.ts) *(+ rebuilt `packages/database/dist/catalog.*`)*
- [services/backend/src/application/services/AccountDeletionService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/AccountDeletionService.ts)
- [services/backend/src/presentation/routes/customers.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/customers.routes.ts)
- [services/backend/src/infrastructure/sms/DoveSmsService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/sms/DoveSmsService.ts)
- [services/backend/src/infrastructure/email/EmailService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/email/EmailService.ts)
- [services/backend/src/infrastructure/database/PostgresPool.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/PostgresPool.ts)
- [services/backend/src/infrastructure/database/TenantDatabaseManager.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/TenantDatabaseManager.ts) *(+ rebuilt `services/backend/dist/*`)*
- [services/backend/tests/account-deletion-compliance.test.mjs](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/account-deletion-compliance.test.mjs)

### Pre-Existing Preserved Working-Tree Modifications (Present Before Phase 10.2.1; Untouched by Audit)
- `packages/shared-types/tsconfig.json`
- Modified files under `apps/dfarm-customer-app/src/`: `(auth)/account-context.tsx`, `(auth)/device-recovery.tsx`, `(auth)/login.tsx`, `(auth)/select-dairy.tsx`, `(auth)/staff-dairy-select.tsx`, `(auth)/staff-invite-activate.tsx`, `(auth)/unified-login.tsx`, `(auth)/unified-verify-otp.tsx`, `(auth)/verify-otp.tsx`, `(main)/profile/update-face.tsx`, `(onboarding)/face-enroll.tsx`, `components/DairySwitchModal.tsx`, `components/LegalPrivacyDeletionViews.tsx`, `components/modules/RateChartsModuleView.tsx`, `features/registration/faceEnrollmentService.ts`, `services/api-client.ts`
- Untracked files under `apps/dfarm-customer-app/src/`: `src/utils/apiError.ts`, `src/test/api-error-extraction.test.tsx`

---

## 9. Proof Collection PWA Has Zero Diff

- Executed `git diff -- apps/dfarm-collection-app` -> **empty output** (`0` modified files / bytes).
- Executed `git status --short -- apps/dfarm-collection-app` -> **empty output** (`0` modified or untracked files).

---

## 10. Remaining Operator Prerequisites (Why Production Verdict Remains BLOCKED)

1. **Live Disposable PostgreSQL 17 Verification:** Execute `scripts/verify-pg17-migration-and-backup.ps1` against disposable `dfarm_qa_*` databases (and run `scripts/test-migration-069-pg.mjs` / role-level verification covering Migrations `074` + `075` with Supabase `anon`, `authenticated`, `authenticator`, and `service_role` under real PostgreSQL 17).
2. **Android Upload Keystore & Play Release Build:** Provision private Play App Signing upload key offline into git-ignored `apps/dfarm-customer-app/android/signing.properties` or `DFARM_UPLOAD_*` env vars and build an upload-signed release `.aab` / `.apk`.
3. **Production SMS & Transactional Email Credentials + Support Operations:** Configure real `DOVE_SMS_AUTHKEY` and live transactional email provider credentials (`BREVO_API_KEY`, Gmail OAuth2 HTTPS, `RESEND_API_KEY`, or SMTP where outbound ports are open), wire/schedule the advisory-locked overdue deletion SLA sweep (`DeletionSlaScheduler` / cron), and operate `d.farm.expart@gmail.com` manual fallback handling.
4. **Staging Deployment, Public Play Compliance URL Verification & Physical Acceptance:** Deploy backend + Expo Web (including Migration `075`), verify live public HTTPS URLs (`/privacy-policy`, `/account-deletion`, `/api/v1/public/account-deletion/*`) via `scripts/smoke-test-play-urls.mjs`, and complete physical mobile/kiosk acceptance testing before production release.
