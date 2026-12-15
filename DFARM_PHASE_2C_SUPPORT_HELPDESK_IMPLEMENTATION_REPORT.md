# DFarm — Phase 2C: Support Helpdesk Implementation Report

**Repository:** `Swiftify0099/DFarm`  
**Branch:** `feat/unified-dairy-operations-platform`  
**Base Commit (`HEAD`):** `f2bf0403a6fa441ee4aba4ea5be627bfcfdb97e9`  
**Migration:** `supabase/migrations/071_dairy_support_helpdesk.sql` (`TENANT_OPERATIONAL`)  
**Status:** Implemented and verified across database migration/catalog, shared contracts, backend services/routes, Dairy Admin UI, Farmer Portal UI, Customer Mobile App (Farmer & Staff views), Super Admin Platform Support Queue UI, SLA reporting, notifications, and automated test suites.

---

## 1. Git Preflight & Migration Sequence Alignment

- Verified `feat/unified-dairy-operations-platform` at `f2bf0403a6fa441ee4aba4ea5be627bfcfdb97e9` and confirmed migrations `001`–`069` remain completely unmodified (`git diff --name-only supabase/migrations/` is empty).
- Because slot `069` on `HEAD` is occupied by `069_unified_identity_and_personal_devices.sql` (`CONTROL_PLANE`), Phase 2B occupied `070_annual_bonus_and_incentives.sql` (`TENANT_OPERATIONAL`) and Phase 2C was authored sequentially as forward-only migration `071_dairy_support_helpdesk.sql` (`TENANT_OPERATIONAL`).
- Preserved all existing user modifications, untracked work in the tree, and sibling worktrees (`DFarm`, `dfarm_customer_mobile_app`, `dfarm_trilingual_localization`).

---

## 2. Database Schema & Migration (`071_dairy_support_helpdesk.sql`)

Registered as `TENANT_OPERATIONAL` in `packages/database/src/catalog.ts` (`npm run db:validate`: `totalEntries: 70`, `activeEntries: 69`, `quarantinedEntries: 1`, `controlPlaneCount: 21`, `tenantOperationalCount: 57`, `diskSqlFilesChecked: 70`, exit `0`) and added to `testMigrationFiles` in `services/backend/src/infrastructure/database/PostgresPool.ts` and `TenantDatabaseManager.ts`.

### Key Schema Additions & Hardening (Additive atop `065_dairy_support_helpdesk_and_bill_reversals.sql` & `022_customer_notifications.sql`)
- **`public.dairy_support_sla_configs`:** Added `auto_escalate_enabled`, `warning_threshold_percent`, and `pause_on_waiting_customer` with range/positive check constraints and tenant RLS (`public.current_app_org_id()` + `service_role`).
- **`public.dairy_support_tickets`:** Extended with `requester_role_snapshot`, `subcategory`, `assigned_at`, `assigned_by_user_id`, `escalation_target` (`NONE` / `INTERNAL` / `PLATFORM`), `escalated_to_platform_at`, `platform_queue_status` (`NONE` / `PENDING` / `IN_REVIEW` / `AWAITING_DAIRY` / `ESCALATED_L2` / `RESOLVED`), `platform_team`, `platform_assigned_user_id`, `platform_assigned_name`, `platform_resolved_at`, `platform_resolution_note`, `resolution_summary`, `closure_reason`, `rejection_reason`, `duplicate_of_ticket_id`, `reopened_at`, `reopened_by_name`, `reopen_count`, `sla_paused_at`, `sla_total_paused_seconds`, `sla_breach_warning_sent_at`, `sla_response_breached_at`, `sla_resolution_breached_at`, `last_message_by_actor_type`, and `last_public_reply_at`. Enforced `ON DELETE RESTRICT` FKs (`uq_support_ticket_org_id`), updated category/status constraints (supporting `WAITING_FOR_CUSTOMER` and `REJECTED`), and added `fn_guard_support_ticket_no_delete()` so historical tickets cannot be hard-deleted.
- **`public.dairy_support_ticket_comments`:** Added `sender_actor_type` (`FARMER` / `DAIRY_STAFF` / `PLATFORM_SUPPORT` / `SYSTEM`), `visibility_scope` (`PUBLIC` / `INTERNAL_DAIRY` / `PLATFORM_SHARED`), `request_info_flag`, DB constraint `chk_ticket_msg_no_farmer_internal` blocking non-public farmer messages, replaced legacy `ON DELETE CASCADE` with `ON DELETE RESTRICT` (`fk_support_comment_org_ticket`), and attached `trg_guard_support_comments_append_only` (`fn_guard_support_append_only()`) blocking `UPDATE` and `DELETE`.
- **`public.dairy_support_ticket_history`:** Append-only immutable lifecycle ledger recording status transitions, priority changes, reassignments, escalations (`INTERNAL` / `PLATFORM`), SLA pause/resume/breach events, rejections, closures, and reopens with actor snapshots and reasons, protected by `trg_guard_support_history_append_only`.
- **`public.dairy_support_ticket_attachments`:** Stores attachment metadata only (`storage_key`, `original_filename`, `mime_type`, `byte_size <= 10485760`, `checksum_sha256`, `validation_state` in `PENDING`/`VALIDATED`/`QUARANTINED`/`REJECTED`, `is_internal_only`, uploader snapshots) — zero file bytes stored in SQL columns. Protected against farmer internal flags (`chk_support_att_no_farmer_internal`) and mutation/deletion (`trg_guard_support_attachment_retention`).
- **`public.dairy_support_sla_breach_events`:** Records deduplicated SLA breach & warning milestones keyed uniquely on `(organization_id, ticket_id, breach_type)`.
- **`public.dairy_support_notifications_log` & `public.customer_notifications`:** Added deduplicated notification audit table (`uq_support_notif_org_dedupe` on `(organization_id, dedupe_key)`) and extended `customer_notifications.chk_notification_type` with `SUPPORT_TICKET_CREATED`, `SUPPORT_TICKET_REPLY`, `SUPPORT_TICKET_ASSIGNED`, `SUPPORT_TICKET_ESCALATED`, `SUPPORT_TICKET_RESOLVED`, `SUPPORT_TICKET_REOPENED`, `SUPPORT_TICKET_CLOSED`, and `SUPPORT_TICKET_SLA_BREACH`.
- **`public.dairy_kb_articles` & `public.v_dairy_support_sla_report`:** Hardened FAQ/knowledge base with `subcategory`, `organization_id` FK (`ON DELETE RESTRICT`), and created tenant-scoped reporting view `v_dairy_support_sla_report` with `security_invoker = true`.

---

## 3. APIs, Authorization & Tenant/Center Isolation

All tenant endpoints live under `/api/v1/support` (`services/backend/src/presentation/routes/support.routes.ts`), and platform queue endpoints live under `/api/v1/super-admin/support-tickets` (`services/backend/src/presentation/routes/super-admin.routes.ts`).

### Authorization & Boundary Controls
- **Platform vs Tenant Split:** `resolveSupportOrgId` explicitly rejects `SUPER_ADMIN` and `PLATFORM_OPERATOR` with HTTP `403` on all `/api/v1/support/*` routes. Conversely, `/api/v1/super-admin/*` requires `requirePlatformStaffRole` (`403` for dairy staff/farmers).
- **Ledger / Report Protection:** Hardened `resolveAuthorizedOrgId` in `services/backend/src/presentation/routes/reports.routes.ts` to reject `SUPER_ADMIN` and `PLATFORM_OPERATOR` with HTTP `403`, preventing direct bypass reads of `/api/v1/reports/farmer-outstanding`, `/api/v1/reports/profit-loss`, or other dairy ledger reports even with an injected `x-dairy-tenant-id` header.
- **Farmer Ownership:** `FARMER_CUSTOMER` / `CUSTOMER` actors can only list (`restrictToCustomerOrUserId`), view, reply publicly, upload non-internal attachments, close, or reopen their own tickets (`creator_user_id` or `requester_customer_id`); cross-farmer access returns `403`, and non-existent or cross-tenant ticket IDs return `404` without existence leakage.
- **Center Scoping:** Inside every read/write transaction in `SupportHelpdeskService`, center-scoped staff roles (`CENTER_MANAGER`, `SUPERVISOR`, `COLLECTION_OPERATOR`, etc.) resolve their allowed centers from `user_center_assignments` (failing closed when unassigned) and are restricted to tickets in their assigned centers.
- **Role-Only Endpoint Separation:** `/sla` updates, `/sla/evaluate`, `/analytics`, `/reports/sla`, `/kb` creation, `/notifications` (staff log), `PATCH /tickets/:ticketId`, `/assign`, `/escalate`, and `/resolve` reject `FARMER_CUSTOMER` with `403`.
- **Internal Note Privacy:** `getTicketDetail` filters comments (`visibility_scope = 'PUBLIC' AND is_internal_note = FALSE`), attachments (`is_internal_only = FALSE`), and history (`event_type <> 'INTERNAL_NOTE'`) for farmer callers; posting a non-public comment as a farmer fails with `403`.

### Implemented Endpoints
- **Dairy / Farmer Helpdesk (`/api/v1/support`):**
  - `GET /kb`, `POST /kb`
  - `GET /sla`, `PUT /sla`, `POST /sla/evaluate`
  - `GET /analytics`, `GET /reports/sla`
  - `GET /notifications`
  - `GET /tickets` (filters: `status`, `category`, `priority`, `centerId`, `assignedToMe`, `unassigned`, `escalated`, `slaBreached`, `search`), `POST /tickets`
  - `GET /tickets/:ticketId`, `GET /tickets/:ticketId/history`
  - `POST /tickets/:ticketId/comments` (alias `/messages`)
  - `POST /tickets/:ticketId/attachments`, `GET /tickets/:ticketId/attachments/:attachmentId/signed-url`, `GET /tickets/:ticketId/attachments/:attachmentId/download`
  - `PATCH /tickets/:ticketId`, `POST /tickets/:ticketId/assign`, `POST /tickets/:ticketId/escalate`, `POST /tickets/:ticketId/resolve`, `POST /tickets/:ticketId/close`, `POST /tickets/:ticketId/reopen`
- **Platform Support Queue (`/api/v1/super-admin`):**
  - `GET /support-tickets`
  - `GET /support-tickets/:organizationId/:ticketId`
  - `POST /support-tickets/:organizationId/:ticketId/reply`
  - `POST /support-tickets/:organizationId/:ticketId/escalate`
  - `POST /support-tickets/:organizationId/:ticketId/resolve`

---

## 4. Ticket State Machine

Managed exclusively in `SupportHelpdeskService` inside `FOR UPDATE` database transactions using `ALLOWED_STATUS_TRANSITIONS`:
- `OPEN` → `ASSIGNED` | `IN_PROGRESS` | `WAITING_FOR_CUSTOMER` | `ESCALATED` | `RESOLVED` | `REJECTED` | `CLOSED`
- `ASSIGNED` → `IN_PROGRESS` | `WAITING_FOR_CUSTOMER` | `ESCALATED` | `RESOLVED` | `REJECTED` | `CLOSED`
- `IN_PROGRESS` → `IN_PROGRESS` | `ASSIGNED` | `WAITING_FOR_CUSTOMER` | `ESCALATED` | `RESOLVED` | `REJECTED` | `CLOSED`
- `WAITING_FOR_CUSTOMER` (normalizes legacy `AWAITING_CUSTOMER`) → `IN_PROGRESS` | `ESCALATED` | `RESOLVED` | `REJECTED` | `CLOSED`
- `ESCALATED` → `IN_PROGRESS` | `WAITING_FOR_CUSTOMER` | `ESCALATED` | `RESOLVED` | `REJECTED` | `CLOSED`
- `RESOLVED` | `REJECTED` → `CLOSED`
- `CLOSED` → (terminal for generic `PATCH`; must invoke `reopenTicket`)

- **Reopen Rules:** `reopenTicket` permits authorized farmers/staff to transition `RESOLVED`, `REJECTED`, or `CLOSED` back to `IN_PROGRESS` with a mandatory `reason`, incrementing `reopen_count` and clearing closed/resolved/rejected closure state.
- **Reject / Close Reasons:** `REJECTED` requires `reason`; `closeTicketByActor` sets `CLOSED` without deletion and records `closure_reason`; every change appends a row to `dairy_support_ticket_history`.

---

## 5. Attachment & Storage Security (`SupportAttachmentStorage.ts`)

- **Validation & Filtering:** Enforces an allowlist (`image/jpeg`, `image/png`, `image/webp`, `application/pdf`, `text/plain`, `text/csv`, `application/json`), blocks dangerous executable/active extensions (`.exe`, `.msi`, `.bat`, `.cmd`, `.sh`, `.ps1`, `.js`, `.html`, `.htm`, `.svg`, `.php`, `.py`, etc.), caps size to `10 MB` (`10485760` bytes), validates `%PDF-` / PNG / JPEG / WEBP magic bytes, and computes SHA-256 digests.
- **Tenant-Aware Storage Keys:** Stores binaries in Supabase Storage bucket `support_attachments` (with local durable filesystem fallback at `storage/support_attachments`) under `<organizationId>/<ticketId>/<uuid>-<sanitizedFilename>`.
- **Signed Access & Authorization:** `createSignedDownloadToken` and `verifySignedDownloadToken` sign `(attachmentId, organizationId, ticketId, actorId, exp)` using HMAC-SHA256. Every `/signed-url` and `/download` call verifies actor ticket authorization inside the transaction, rejects farmers from internal attachments, blocks `QUARANTINED`/`REJECTED` files, and sets `X-Content-Type-Options: nosniff` + `Content-Disposition: attachment`.

---

## 6. SLA Calculations, Pause/Resume & Service Reports

- **Per-Priority Targets:** `dairy_support_sla_configs` stores configurable `first_response_minutes`, `resolution_minutes`, `escalation_minutes`, `warning_threshold_percent`, `auto_escalate_enabled`, and `pause_on_waiting_customer` across `CRITICAL`, `HIGH`, `MEDIUM`, and `LOW`.
- **Pause / Resume:** Entering `WAITING_FOR_CUSTOMER` calls `pauseSlaInTx` (`sla_paused_at = NOW()`). Resuming (`IN_PROGRESS` by staff or public customer reply) invokes `resumeSlaInTx`, computes elapsed pause seconds, adds to `sla_total_paused_seconds`, and extends `sla_response_due_at` and `sla_resolution_due_at` proportionally.
- **Breach Evaluation & Reports:** `evaluateSlaBreaches` skips terminal and SLA-paused tickets, records deduplicated `RESPONSE_BREACHED`, `RESOLUTION_BREACHED`, and `RESOLUTION_WARNING` rows in `dairy_support_sla_breach_events` (checked both in-transaction and via `ON CONFLICT (organization_id, ticket_id, breach_type) DO NOTHING`), and updates `sla_breached_flag`. `getAnalytics` computes open, in-progress, waiting-for-customer, escalated, resolved, closed, SLA-breached counts, average first-response and resolution minutes, priority breakdown, category breakdown, and center-wise volume.

---

## 7. Unified Dairy Application UI & Customer Mobile App

- **Dairy Admin & Web Farmer Portal (`apps/dfarm-dairy-admin`):**
  - `src/pages/support/SupportHelpdesk.tsx`: Role-adaptive UI showing either **Dairy Staff Support Inbox** (quick tabs: All / Unassigned / Assigned to Me / Escalated / SLA Breached; center/status/priority/category/search filters; inline assignment, priority change, Waiting Customer pause, Internal vs Platform Escalation modal, Resolve/Reject/Close/Reopen modals, public reply vs Internal Dairy Note toggle, file attachment upload & authenticated download, immutable audit history timeline, searchable/authorable KB, SLA policy config editor, and Service/SLA report tables) or **Farmer Help & Support Portal** (KPI counts, Create Ticket form with attachments, searchable FAQ, public-only conversation thread, attachments, Reopen & Close modals, timeline). No `window.alert` placeholders.
  - `src/pages/farmer/FarmerPortal.tsx`: Added navigation button to `/support` alongside existing bonus statement & formula details.
  - `src/pages/reports/ReportsHub.tsx`: Added Report `27. Dairy Helpdesk Service & SLA Performance`.
  - `src/api/index.ts`: Added full `api.support` typed client and aligned `api.bonus.getSummary`.
- **Customer & Staff Mobile App (`apps/dfarm-customer-app`):**
  - `src/services/operations.service.ts`: Added full Phase 2C support client methods alongside restored `getMyBonusDetail` and `exportBonusStatementPdf`.
  - `src/app/(main)/support.tsx` & `src/app/(main)/profile/index.tsx`: Mobile Farmer Help & Support screen (My Tickets, Create Ticket, Category/Priority/Center selection, public replies, Reopen/Close modals, searchable FAQ).
  - `src/app/(staff)/support.tsx`, `src/app/(staff)/_layout.tsx`, & `src/app/(staff)/index.tsx`: Mobile Dairy Staff Support Inbox tab (filter chips, ticket assignment/status updates, internal notes & public replies, SLA breach overview).

---

## 8. Platform Support Separation (`apps/dfarm-super-admin`)

- **Separate Route & View:** Created `apps/dfarm-super-admin/src/features/support/PlatformSupportQueuePage.tsx` mounted at `/support-queue` (`Sidebar.tsx`, `App.tsx`, `api/client.ts`, `types/support.ts`), completely separate from existing controlled diagnostics in `SupportAccessPage.tsx` (`/support-access`).
- **Privacy Redaction:** `listPlatformEscalatedTickets` and `getPlatformTicketDetail` query ONLY `escalation_target = 'PLATFORM'`, omit farmer phone/bank/ledger fields, redact farmer names (`"Dairy Farmer Producer (Redacted)"`) across ticket metadata, messages, history entries, and attachment uploader names, and exclude `INTERNAL_DAIRY` notes/history/attachments.
- **Diagnostic Isolation:** Handling/replying/escalating/resolving a platform ticket never creates or activates a `support_diagnostic_sessions` record (verified in `support-071-helpdesk.test.mjs`).

---

## 9. Notifications

- `SupportHelpdeskService.dispatchNotificationInTx` / `emitNotificationWithDedupe` write deduplicated records to `dairy_support_notifications_log` keyed on `(organization_id, dedupe_key)` (`TICKET_CREATED`, `PUBLIC_REPLY`, `ASSIGNED`, `ESCALATED`, `RESOLVED`, `REOPENED`, `CLOSED`, `SLA_BREACH_WARNING`, `SLA_BREACHED`).
- Farmer-facing notifications mirror into `customer_notifications` (with `in-app.provider.ts` and `RealtimeEventPublisher.ts` updated for `SUPPORT_TICKET_*` types) and strip/suppress internal notes and restricted internal attachment links/filenames via an explicit `isInternalOrRestricted` privacy guard.

---

## 10. Verification & Test Results

All checks below ran cleanly after the final code edit (except `apps/dfarm-super-admin` Vitest and `apps/dfarm-customer-app` Jest, which ran cleanly after all edits to their respective workspaces, prior only to final backend-only fixes in `reports.routes.ts` / `SupportHelpdeskService.ts`):

| Check / Suite | Command | Result | Exit Code |
|---|---|---|---|
| Migration Catalog Validation | `npm run db:validate` | `totalEntries: 70, activeEntries: 69, quarantinedEntries: 1, controlPlaneCount: 21, tenantOperationalCount: 57` | `0` |
| Disposable PostgreSQL 071 Script | `node scripts/test-migration-071-pg.mjs` | `STATUS: REAL_POSTGRES_UNAVAILABLE` (`TEST_POSTGRES_URL` unset in local environment) | `2` |
| Backend TypeScript Build | `npm run build:backend` | `shared-types`, `shared-validation`, `database`, `services/backend` built cleanly | `0` |
| Phase 2C Support Backend Tests | `node --test services/backend/tests/support-071-helpdesk.test.mjs` | `7 passed, 0 failed` | `0` |
| Full Backend Regression (`services/backend/tests/*.test.mjs`, 20 files) | Sequential `node --test` across all 20 `.test.mjs` files | `20/20 suites passed, 0 failed` (see breakdown below) | `0` |
| Dairy Admin Vitest Suite | `npx vitest run` (in `apps/dfarm-dairy-admin`) | `12/12 files passed, 36/36 tests passed` (includes `support-071-ui.test.tsx`: `2/2`, `bonus-070-ui.test.tsx`: `4/4`, `unified-operations-ui.test.tsx`: `5/5`) | `0` |
| Dairy Admin Production Build | `npm run build` (in `apps/dfarm-dairy-admin`) | `tsc -b && vite build` succeeded | `0` |
| Super Admin Production Build | `npm run build --workspace=apps/dfarm-super-admin` | `tsc -b && vite build` succeeded (`PlatformSupportQueuePage` bundled) | `0` |
| Super Admin Vitest Suite | `npx vitest run` (in `apps/dfarm-super-admin`) | `2/2 files passed, 4/4 tests passed` | `0` |
| Customer App TypeScript Check | `npm run typecheck --workspace=apps/dfarm-customer-app` | `tsc --noEmit` succeeded | `0` |
| Customer App Jest Suite | `npx jest --runInBand` (in `apps/dfarm-customer-app`) | `5/5 suites passed, 16/16 tests passed` (includes `support-071-operations.test.ts`, `customer-operations.test.ts`, `auth-401-refresh.test.ts`, `unified-auth-and-devices.test.ts`, `normalizers-and-auth.test.ts`) | `0` |

### Full 20-Suite Backend Breakdown (`TOTAL_SUITES: 20`, `FAILED_SUITES: 0`)
- `advances-066-lifecycle-reversal-auth.test.mjs`: `6 pass, 0 fail` (exit `0`)
- `audit-problems-1-to-4.test.mjs`: `5 pass, 0 fail` (exit `0`)
- `auth-role-policy-readiness.test.mjs`: `9 pass, 0 fail` (exit `0`)
- `bazaarlink-free-ocr-migration.test.mjs`: `7 pass, 0 fail` (exit `0`)
- `bonus-070-annual-incentives.test.mjs`: `10 pass, 0 fail` (exit `0`)
- `dairy-directory-schema-42703.test.mjs`: `8 pass, 0 fail` (exit `0`)
- `feed-accounting-lifecycle.test.mjs`: `5 pass, 0 fail` (exit `0`)
- `global-401-auth-regression.test.mjs`: `7 pass, 0 fail` (exit `0`)
- `hardware-protocol.test.mjs`: `6 pass, 0 fail` (exit `0`)
- `master-measurement-ocr-shift-regression.test.mjs`: `4 pass, 0 fail` (exit `0`)
- `offline-sync-provisional-rfid-ledger.test.mjs`: `4 pass, 0 fail` (exit `0`)
- `rate-chart-schema-42703.test.mjs`: `4 pass, 0 fail` (exit `0`)
- `retail-bulk-068-sales-dispatch.test.mjs`: `5 pass, 0 fail` (exit `0`)
- `root-cause-fixes-regression.test.mjs`: `6 pass, 0 fail` (exit `0`)
- `shift-automation-ledger-feed.test.mjs`: `3 pass, 0 fail` (exit `0`)
- `support-071-helpdesk.test.mjs`: `7 pass, 0 fail` (exit `0`)
- `three-critical-bugs-regression.test.mjs`: `8 pass, 0 fail` (exit `0`)
- `unified-auth-and-device-security.test.mjs`: `7 pass, 0 fail` (exit `0`)
- `unified-dairy-operations.test.mjs`: `6 pass, 0 fail` (exit `0`)
- `vision-ocr-provider-auth.test.mjs`: `9 pass, 0 fail` (exit `0`)

---

## 11. Files Added & Modified

### Added Files (Phase 2C)
- `supabase/migrations/071_dairy_support_helpdesk.sql`
- `services/backend/src/application/services/SupportAttachmentStorage.ts`
- `services/backend/tests/support-071-helpdesk.test.mjs`
- `scripts/test-migration-071-pg.mjs`
- `apps/dfarm-dairy-admin/src/test/support-071-ui.test.tsx`
- `apps/dfarm-super-admin/src/features/support/PlatformSupportQueuePage.tsx`
- `apps/dfarm-customer-app/src/app/(main)/support.tsx`
- `apps/dfarm-customer-app/src/app/(staff)/support.tsx`
- `apps/dfarm-customer-app/src/test/support-071-operations.test.ts`
- `DFARM_PHASE_2C_SUPPORT_HELPDESK_IMPLEMENTATION_REPORT.md`

### Modified Files (Phase 2C + Co-Located Branch Work)
- `packages/database/src/catalog.ts`
- `packages/shared-types/src/enums.ts`, `packages/shared-types/src/operations.ts`
- `packages/shared-validation/src/index.ts`
- `services/backend/src/application/services/SupportHelpdeskService.ts`
- `services/backend/src/presentation/routes/support.routes.ts`
- `services/backend/src/presentation/routes/super-admin.routes.ts`
- `services/backend/src/presentation/routes/reports.routes.ts`
- `services/backend/src/infrastructure/database/PostgresPool.ts`
- `services/backend/src/infrastructure/database/TenantDatabaseManager.ts`
- `services/backend/src/infrastructure/realtime/RealtimeEventPublisher.ts`
- `services/backend/src/modules/notifications/providers/in-app.provider.ts`
- `apps/dfarm-dairy-admin/src/api/index.ts`
- `apps/dfarm-dairy-admin/src/pages/support/SupportHelpdesk.tsx`
- `apps/dfarm-dairy-admin/src/pages/farmer/FarmerPortal.tsx`
- `apps/dfarm-dairy-admin/src/pages/reports/ReportsHub.tsx`
- `apps/dfarm-super-admin/src/types/support.ts`, `src/api/client.ts`, `src/components/layout/Sidebar.tsx`, `src/App.tsx`
- `apps/dfarm-customer-app/src/services/operations.service.ts`, `src/app/(main)/_layout.tsx`, `src/app/(main)/profile/index.tsx`, `src/app/(staff)/_layout.tsx`, `src/app/(staff)/index.tsx`
- *(Co-located Phase 2B & pre-existing worktree modifications preserved cleanly alongside Phase 2C: `070_annual_bonus_and_incentives.sql`, `AnnualBonusService.ts`, `BonusCalculationEngine.ts`, `bonus.routes.ts`, `bonus-070-annual-incentives.test.mjs`, `bonus-070-ui.test.tsx`, `AnnualBonusManagement.tsx`, `DFARM_PHASE_2B_ANNUAL_BONUS_IMPLEMENTATION_REPORT.md`, `ledger.tsx`, `customer-operations.test.ts`, `useCustomerLanguage.ts`, `billing.service.ts`, `ledger.service.ts`, `settlement-calculation.service.ts`, `unified-dairy-operations.test.mjs`, and built `dist/` outputs.)*

---

## 12. Remaining Limitations & Git Safety Statement

- **Remaining Limitations:**
  - `scripts/test-migration-071-pg.mjs` requires `TEST_POSTGRES_URL` pointing to a disposable PostgreSQL instance to execute real-Postgres RLS/trigger/FK checks; in this workstation environment `TEST_POSTGRES_URL` is unset (`exit 2`), so SQL behavior in tests ran under `pg-mem` and static DDL verification (`npm run db:validate`). Run `TEST_POSTGRES_URL=postgresql://... node scripts/test-migration-071-pg.mjs` in CI or local Postgres before release.
  - `supabase/full_schema.sql` was intentionally not regenerated.
- **Git Safety Statement:**
  - Migrations `001`–`069` are 100% untouched.
  - No destructive Git operations (`reset`, `clean`, `stash`, `checkout`, `commit`, `push`, `merge`, `rebase`) were executed.
  - Super Admin and Dairy Admin applications remain strictly separated.
