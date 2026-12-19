# Employee HR, Attendance, Salary & Payroll Workflow (D1 / D2)

> **Source of truth:** [employee.service.ts](file:///services/backend/src/modules/employees/employee.service.ts), [attendance.service.ts](file:///services/backend/src/modules/employees/attendance.service.ts), [salary.service.ts](file:///services/backend/src/modules/employees/salary.service.ts), [payroll.service.ts](file:///services/backend/src/modules/employees/payroll.service.ts), [payroll-calculation.util.ts](file:///services/backend/src/modules/employees/payroll-calculation.util.ts), Dairy Admin HR pages (`apps/dfarm-dairy-admin/src/pages/hr/`)

## 1. Identity & Tenant Isolation Model

- **HR Records vs Application Login Identities:** Employee HR records (`employees` table in each dairy's isolated tenant operational DB) are strictly distinct from application login users (`users` / `PRIMARY_DAIRY_ADMIN` / `COLLECTION_OPERATOR` identities).
- **Strict Tenant Database Routing:** All employee, attendance, salary structure, payroll run, and salary payment queries route through [resolveEmployeeTenantDb](file:///services/backend/src/modules/employees/employee-tenant-context.ts) (`tenantDbManager.getStrictTenantDb(organizationId)`). Central control-plane DB fallback is prohibited, client-supplied `organizationId` overrides are rejected, and RLS (`076_employee_payroll_and_rls_hardening.sql`) protects every `016_*` table.
- **Role Scope:** Both `DAIRY_OWNER`, `PRIMARY_DAIRY_ADMIN`, `DAIRY_ADMIN`, `CENTER_MANAGER`, and `ACCOUNTANT` (for payroll) follow strict dairy and assigned center scoping.

---

## 2. Employee Directory, Attendance & Duplicate Guard

1. **Directory & Safe Archival:** Dairy admins can search/filter employees by status/designation/center, create profiles, update allowlisted fields (parameterized SQL), toggle status (`ACTIVE`/`INACTIVE`), or archive cleanly without wiping historical payroll/attendance.
2. **Timezone-Accurate Attendance:** Current business dates resolve against the center's / dairy's timezone (`resolveDairyTimezone` + `formatDateInTimeZone`), preventing UTC midnight boundary errors.
3. **Duplicate Prevention & Auditable Corrections:** Re-marking daily attendance when a non-open record already exists rejects silently overwriting with `409 DUPLICATE_ATTENDANCE_RECORD` (open check-ins can complete check-out). Corrections require explicit notes and write immutable rows into `employee_attendance_audits`.

---

## 3. Salary Structures & Payroll Calculation

- **Supported Calculation Bases (`calculationBasis`):** `'MONTHLY'`, `'DAILY_WAGE'`, and `'HOURLY'` (using `workedHours` aggregated from `total_hours`).
- **Exact Financial Arithmetic:** All salary prorations, overtime, deductions, and disbursement totals compute in integer **paise (`BigInt`)** inside `payroll-calculation.util.ts`, eliminating IEEE-754 floating-point drift.
- **Duplicate Period Guard & Immutability:** `payroll_runs` enforces uniqueness per `(employee_id, period_month, period_year)`. Once `FINALIZED` or `PAID`, past payroll runs do not silently recalculate when attendance or salary structures change.
- **UI & Localization:** Integrated into Dairy Admin (`/hr/employees`, `/hr/attendance`, `/hr/payroll`) using EN/MR/KN translation bundles.
