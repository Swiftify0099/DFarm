# DFarm Backend Tenant Database Ownership & Routing Map

Generated and verified as part of D1 remediation (`D1.1`–`D1.4`).

## 1. Two-Plane Database Architecture

DFarm uses two distinct PostgreSQL logical database planes managed through `TenantDatabaseManager` (`services/backend/src/infrastructure/database/TenantDatabaseManager.ts`):

1. **Control Plane Database (`MigrationTarget.CONTROL_PLANE` + `MigrationTarget.SHARED`):**
   - Stores global directory, identity, tenant registry, platform compliance, and cross-dairy memberships.
   - Resolved via `tenantDbManager.getControlPlaneDb()` (or legacy `PostgresPool.db` strictly in control-plane services/repositories).
2. **Tenant Operational Database (`MigrationTarget.TENANT_OPERATIONAL` + `MigrationTarget.SHARED`):**
   - Stores all dairy-specific operational, financial, HR/payroll, ledger, billing, collection, hardware, inventory, notification, and support data.
   - Resolved strictly via `tenantDbManager.getStrictTenantDb(organizationId, { strictOperational: true, bypassCache: true })` or shared module helpers (`queryModuleTenant`, `withModuleTenantTransaction`, `withStrictOrgIdTransaction`, `createStrictTenantMiddleware` in `services/backend/src/modules/shared/strict-tenant-context.ts`).
   - Transactions execute `SET LOCAL app.current_organization_id = '<uuid>'` (`setTenantTransactionContext`) so PostgreSQL Row-Level Security (`public.current_app_org_id()`) fails closed on any query lacking active tenant session state.

## 2. Database Ownership Map

### A. Control-Plane Tables (Central Database Only — NEVER Operational Tenant Writes)
- `organizations` (master registry — synced read-only copy in tenant DBs)
- `dairy_centers` (master registry — synced read-only copy in tenant DBs)
- `users` (control-plane identities — per-dairy roles synced by `TenantFoundationSyncService`)
- `user_center_assignments` (control-plane assignments — synced copy in tenant DBs)
- `customer_dairy_memberships` (`PostgresCustomerMembershipRepository`)
- `unified_otp_challenges`, `mobile_app_persons`, `personal_devices`, `account_security_alerts`, `session_jti_tracking`, `staff_invitations` (Migration `069`)
- `account_deletion_requests`, `account_deletion_audit_events` (Migrations `074`, `075` — `AccountDeletionService`)
- `tenant_databases` / `tenant_database_routing` (`TenantDatabaseControlService`, `TenantDatabaseManager`)
- `super_admin_*` / platform governance tables (`PostgresSuperAdminRepository`)
- `otp_codes` / `device_challenges` / `sse_tickets` / `revoked_tokens` (`DoveOtpService`, `DeviceChallengeService`, `SseTicketService`, `TokenRevocationService`)

### B. Tenant Operational Tables (Strictly Isolated Per Dairy — NEVER Queried on Central Pool)
- **Customers & Identification (`003`–`006`, `013`):** `customers`, `customer_addresses`, `customer_milk_categories`, `customer_registration_records`, `customer_status_history`, `customer_consent_records`, `face_model_versions`, `face_enrollments`, `biometric_retention_records`, `rfid_cards`, `rfid_card_assignments`, `identification_audit_logs`, `supervisor_verification_records`
- **Rates & Collections (`007`–`009`, `017`–`018`):** `rate_charts`, `rate_chart_versions`, `rate_chart_cells`, `rate_applicability_rules`, `collection_sessions`, `collection_quality_readings`, `collection_weight_readings`, `milk_collections`, `collection_receipts`, `collection_adjustments`, `collection_reversals`, `center_settings`, `collection_shifts`
- **Double-Entry Ledger, Advances, Billing, Payouts & Bonus (`019`–`025`, `048`, `062`, `064`, `066`–`070`):** `customer_ledger_accounts`, `ledger_transactions`, `ledger_entries`, `customer_advances`, `customer_deductions`, `customer_adjustments`, `monthly_bills`, `billing_periods`, `customer_payouts`, `payment_batches`, `payment_batch_items`, `customer_receipts`, `payment_reconciliation_records`, `payment_adjustments`, `payment_approvals`, `bank_submissions`, `payment_settlement_snapshots`, `beneficiary_audit_logs`, `annual_bonus_*`
- **Employees, Attendance, Leaves, Salary & Payroll (`016`, `076`):** `employees`, `employee_center_assignments`, `employee_shifts`, `employee_attendance`, `employee_attendance_audits`, `employee_leaves`, `employee_salary_structures`, `employee_advances`, `employee_advance_repayments`, `payroll_runs`, `employee_payslips`, `employee_salary_payments`, `payroll_audit_logs`
- **Retail, Bulk Dispatch, Cash/Bank Book & Feed (`063`, `068`):** `retail_milk_sales*`, `bulk_buyers*`, `bulk_milk_dispatches*`, `dairy_cash_bank_transactions`, `feed_products`, `center_product_inventory`
- **Notifications, Sync & Helpdesk (`010`, `022`–`023`, `065`, `071`–`072`):** `customer_notifications`, `notification_logs`, `device_tokens`, `devices`, `device_sync_state`, `sync_events`, `sync_tombstones`, `sync_conflict_records`, `dairy_support_tickets*`, `audit_logs`, `approval_records`

### C. Shared Baseline Migrations (`MigrationTarget.SHARED`)
Applied to both Control Plane and every Tenant Operational DB so foreign keys and schemas stay consistent (`TenantFoundationSyncService` populates scoped org/center/user rows into each tenant DB):
- `001` Extensions/helpers, `002` `organizations` & `dairy_centers`, `061` automatic shift windows, `073` `users` role & mobile parity.

### D. Tables Never Queried Across Tenant Boundaries
Every table in Section B above is tenant-owned and MUST NEVER be queried across organizations or against the central/control-plane pool. All operational routes enforce `createStrictTenantMiddleware({ rejectPlatformRoles: true })` (rejecting missing/invalid/disabled tenants, client-supplied org overrides, and platform roles `SUPER_ADMIN` / `PLATFORM_OPERATOR`).

## 3. D1 Audit Remediations Applied

1. **`services/backend/src/modules/shared/strict-tenant-context.ts`:** Shared fail-closed tenant validator & transaction wrapper rejecting missing/non-UUID/disabled/platform-federation tenants, client org overrides (`x-organization-id`, `x-dairy-id`, `body.organizationId`, `query.organizationId`, etc.), and platform roles on operational routers.
2. **Employees / Attendance / Salary / Payroll (`services/backend/src/modules/employees/*`):** Migrated `employee.service.ts`, `attendance.service.ts`, `salary.service.ts`, and `payroll.service.ts` from central `pool` to `employee-tenant-context.ts` + strict middleware; eliminated unsafe `'${auth.organizationId}'` string interpolation in `employee.service.ts`; enforced path/body `:id` match in `employee.controller.ts`; switched advance recovery math to `toPaise`/`fromPaise`; blocked duplicate `PAID` disbursement in `payroll.service.ts`.
3. **Ledger / Passbook (`modules/ledger/*` & `presentation/routes/ledger.routes.ts`):** Migrated `LedgerController` & `LedgerService` from central `pool` to strict tenant transactions; validated customer org + center scope before passbook queries; removed `SUPER_ADMIN` bypass on operational `/ledger/*` routes.
4. **Billing, Notifications, Identification, Customers, Reports, Dashboard, Collections, RFID Modules:** Removed central `pool`/`query` usage from tenant-owned module services and repositories (`billing.service.ts`, `notifications/*`, `identification.repository.ts`, `customer.service.ts`, `dashboard.service.ts`, `reports.service.ts`, `collection.service.ts`, `rfid.repository.ts`, `rfid.service.ts`).
5. **Migration `076_employee_payroll_and_rls_hardening.sql`:** Enabled Row-Level Security (`ROW LEVEL SECURITY`) and `public.current_app_org_id()` `tenant_session_*` policies across all 13 `016` employee/payroll tables plus `005`/`006` identification & RFID tables.
