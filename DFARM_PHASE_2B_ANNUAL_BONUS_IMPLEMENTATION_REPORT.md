# DFarm — Phase 2B: Annual Bonus & Incentives Implementation Report

**Repository:** `Swiftify0099/DFarm`  
**Branch:** `feat/unified-dairy-operations-platform`  
**Base Commit:** `f2bf0403`  
**Implementation Status:** Complete across database, shared types/validation, deterministic backend engine, API routes, Dairy Admin UI, Farmer Portal UI, Customer App UI, reports, PDF statements, and automated test suites.

---

## 1. Preflight & Migration Numbering Decision

- **Preflight Checks:** Verified clean git state on `feat/unified-dairy-operations-platform` (`f2bf0403`) with predecessor migration `068_retail_milk_sales_and_bulk_dispatch.sql` and initial `064_annual_bonus_and_incentives.sql` in place.
- **Collision Discovery & User-Approved Resolution:** Migration prefix `069` was already occupied on `HEAD` by `supabase/migrations/069_unified_identity_and_personal_devices.sql` (`CONTROL_PLANE`), and `validateMigrationCatalog` in `packages/database/src/catalog.ts` fails closed on duplicate active prefixes. Following explicit user approval, all Phase 2B database extensions and hardening were authored in forward-only migration `supabase/migrations/070_annual_bonus_and_incentives.sql` (`TENANT_OPERATIONAL`), leaving `001`–`069` completely unmodified (`git diff --name-only supabase/migrations` returned empty).

---

## 2. Database Schema (`070_annual_bonus_and_incentives.sql`)

Migration `070` upgrades the Phase 1 bonus tables (`064`) while preserving existing data and avoiding duplicate ledger or customer accounting tables:

### New Tables & Views
1. `public.annual_bonus_periods` — Annual, half-yearly, quarterly, and custom bonus cycles (`status IN ('OPEN', 'CLOSED')`), tracking `closed_by`, `closed_at`, `closure_notes`, `reopened_by`, `reopened_at`, and `reopen_reason`, with check constraints enforcing `start_date <= end_date` and closure metadata completeness.
2. `public.annual_bonus_eligibility_rules` — Structured center-specific and Cow/Buffalo category-specific eligibility and rate overrides (`milk_category IN ('ALL', 'COW', 'BUFFALO')`, Tier A `NUMERIC(12,3)` min liters, `NUMERIC(5,2)` FAT/SNF thresholds, Tier B `NUMERIC(12,2)` fixed/rate/percentage overrides).
3. `public.annual_bonus_calculation_snapshots` — Strictly append-only immutable input snapshots per `(scheme_id, allocation_id, calculation_run_no)` across `PREVIEW` and `APPROVED_LOCKED` phases (`scheme_config_snapshot`, `customer_snapshot`, `collections_snapshot`, `formula_breakdown`, SHA-256 `snapshot_hash`). Protected against `UPDATE`/`DELETE` by `trg_guard_bonus_snapshots_append_only`.
4. `public.annual_bonus_approvals` — Strictly append-only workflow transition, maker-checker decision, and manual override history (`CALCULATED`, `REVIEWED`, `APPROVED`, `REJECTED`, `CANCELLED`, `POSTED`, `REVERSED`, `OVERRIDE_ADJUSTED`), protected by `trg_guard_bonus_approvals_append_only`.
5. `public.annual_bonus_posting_failures` — Per-allocation ledger posting failure audit log with `attempt_number`, `error_code`, `error_message`, `idempotency_key`, `resolved_at`, and `resolved_ledger_transaction_id`.
6. `public.annual_bonus_idempotency_records` — Scoped operation idempotency registry (`CREATE_SCHEME`, `CALCULATE`, `POST_SCHEME`, `POST_ALLOCATION`, `REVERSE_SCHEME`, `REVERSE_ALLOCATION`, `CLOSE_PERIOD`) keyed on `(organization_id, operation_type, idempotency_key)` with `request_hash` payload verification.
7. `public.v_annual_bonus_center_summary` — Tenant-safe summary view created with `security_invoker = true` aggregating eligible, posted, failed, and reversed counts/amounts by center and financial year.

### Hardening of Existing Tables
- `public.annual_bonus_schemes`: Extended with `period_id`, `parent_scheme_id`, `scheme_type`, `period_type`, `ledger_transaction_type` (`CUSTOMER_INCENTIVE_CREDIT` / `ANNUAL_BONUS_CREDIT`), `bonus_percentage`, `max_bonus_per_farmer`, `min_collection_count`, `quality_gate_mode`, `missing_measurement_policy`, `rounding_mode` (`ROUND_HALF_UP`), Cow/Buffalo differentiated parameters, workflow actors (`reviewed_by`, `rejected_by`, `cancelled_by`, `maker_checker_override_reason`), and unique partial idempotency indexes (`uidx_bonus_scheme_org_post_idem`, `uidx_bonus_scheme_org_rev_idem`). Backfills pre-070 `PENDING_APPROVAL` rows to `REVIEWED`.
- `public.annual_bonus_allocations`: Replaced `ON DELETE CASCADE` on `scheme_id` with `ON DELETE RESTRICT`; added customer/center/rate snapshot columns (`farmer_code_snapshot`, `customer_name_snapshot`, `center_name_snapshot`, `cow_liters`, `buffalo_liters`, `missing_fat_count`, `missing_snf_count`, `invalid_measurement_count`, `quality_basis`), component columns, `override_reason`, failure/retry counters, `is_snapshot_locked`, unique indexes on `ledger_transaction_id` and `reversal_ledger_transaction_id`, mathematical check constraint (`ABS(final_bonus_amount - GREATEST(0.00, calculated_amount + adjusted_amount)) <= 0.01`), and `trg_guard_bonus_allocation_immutability` (`fn_guard_bonus_allocation_immutability`).
- `public.annual_bonus_audit_logs`: Replaced `ON DELETE CASCADE` with `ON DELETE RESTRICT`, added composite `(organization_id, scheme_id)` FK, `actor_name`, `actor_role`, `allocation_id`, and append-only trigger `trg_guard_bonus_audit_append_only`.
- **Tenant Isolation & RLS:** Every table carries composite `(organization_id, id)` parent/child foreign keys (`ON DELETE RESTRICT`) and RLS policies using `public.current_app_org_id()` + `service_role`.
- **Catalog & Harnesses Updated:** `packages/database/src/catalog.ts` (`070` registered as `TENANT_OPERATIONAL`), `PostgresPool.ts`, and `TenantDatabaseManager.ts` (`testMigrationFiles` updated for disposable PG & `pg-mem` harnesses).

---

## 3. Shared Types, Validation & Calculation Engine

### Shared Contracts
- **`@dfarm/shared-types`** (`packages/shared-types/src/enums.ts`, `operations.ts`): Added `BonusSchemeStatus` (`DRAFT`, `CALCULATED`, `REVIEWED`, `APPROVED`, `POSTED`, `REJECTED`, `CANCELLED`, `REVERSED`), `BonusPeriodType`, `BonusPeriodStatus`, `BonusSchemeType`, `BonusAllocationStatus`, `BonusQualityGateMode`, `BonusMissingMeasurementPolicy`, and DTOs (`AnnualBonusPeriodDTO`, `AnnualBonusEligibilityRuleDTO`, `AnnualBonusSchemeDTO`, `AnnualBonusAllocationDTO`, `AnnualBonusSnapshotDTO`, `AnnualBonusApprovalRecordDTO`, `AnnualBonusPostingFailureDTO`, `FarmerBonusStatementDetailDTO`, `AnnualBonusReportSummaryDTO`).
- **`@dfarm/shared-validation`** (`packages/shared-validation/src/index.ts`): Added Zod schemas `BonusPeriodCreateSchema`, `BonusPeriodCloseSchema`, `BonusPeriodReopenSchema`, `BonusEligibilityRuleSchema`, `BonusSchemeCreateSchema`, `BonusSchemeUpdateSchema`, `BonusAllocationAdjustSchema` (`reason >= 5` chars), `BonusReviewSchema`, `BonusApproveSchema`, `BonusRejectSchema` (`reason >= 3` chars), `BonusCancelSchema` (`reason >= 3` chars), `BonusPostSchema`, and `BonusReverseSchema` (`reason >= 3` chars).

### Deterministic Calculation Engine (`services/backend/src/application/services/BonusCalculationEngine.ts`)
Uses exact `BigInt` commercial rounding (`roundHalfUp`, `multiplyDecimalHalfUp` to 2 decimals for Tier B currency; 3 decimals for liters):
1. **`FIXED_AMOUNT`:** `fixedComponent = roundHalfUp(fixedAmountPerFarmer, 2)`.
2. **`PER_LITER`:**
   - Standard: `multiplyDecimalHalfUp(totalLiters, ratePerLiter, 2)`
   - Category-differentiated (when Cow/Buffalo overrides apply under `ALL`): `roundHalfUp(multiplyDecimalHalfUp(cowLiters, cowRatePerLiter, 2) + multiplyDecimalHalfUp(buffaloLiters, buffaloRatePerLiter, 2), 2)`
   - Optional value percentage: `multiplyDecimalHalfUp(eligibleMilkAmount, bonusPercentage / 100, 2)`
3. **`QUALITY_BASED`:** Evaluates weighted average FAT and/or SNF across valid non-null readings. Awards `multiplyDecimalHalfUp(totalLiters, qualityBonusPerLiter, 2)` (+ category-specific Cow/Buffalo quality rates when configured) + optional `bonusPercentage` when thresholds are met.
4. **`HYBRID`:** Combines `fixedComponent + volumeComponent + qualityComponent + percentageComponent`. Under `qualityGateMode = 'COMPONENT_ONLY'`, base fixed/volume components remain payable even if quality thresholds fail; under `'FULL_SCHEME_GATE'`, failing quality excludes the entire bonus.
5. **Center & Category Rule Precedence (`resolveMatchingRule`):** `(centerId, category) -> (centerId, 'ALL') -> (null, category) -> (null, 'ALL')`.
6. **Cap & Boundary Enforcement:** Applies optional `maxBonusPerFarmer` cap (`min(calculatedAmount, maxBonusPerFarmer)`), ignores `REVERSED`/`CANCELLED` collections, checks `minCollectionLiters`, `minActiveDays`, and `minCollectionCount`.
7. **Missing / Invalid Quality Handling:** Missing `fatPercentage` or `snfPercentage` is **never** silently substituted with `0`. Weighted averages divide strictly by valid-reading liters; when quality readings are required (explicit min FAT/SNF threshold, `QUALITY_BASED` model, or `missingMeasurementPolicy = 'REQUIRE_ALL_MEASUREMENTS'`), missing or out-of-bounds readings (`FAT` outside `1.0..18.0`, `SNF` outside `4.0..16.0`, `netWeight <= 0` or `> 50000`) mark the farmer ineligible with an explicit exclusion reason.
8. **Historical Reproducibility (`reproduceCalculationFromSnapshot`):** Re-evaluates purely from frozen `schemeConfigSnapshot`, `customerSnapshot`, and `collectionsSnapshot` and verifies deterministic SHA-256 `snapshotHash` parity regardless of later changes to customer profiles, center assignments, or rate charts.

---

## 4. Workflow, Permissions & Authoritative Ledger Posting

### Workflow & State Machine
- **Scheme Lifecycle:** `DRAFT -> CALCULATED -> REVIEWED -> APPROVED -> POSTED` (+ `REJECTED`, `CANCELLED`, `REVERSED`, and `POSTED` -> `createNewSchemeVersion` `DRAFT` v2).
- **Period Closure:** Open cycles accept schemes/recalculations/postings/reversals; `closePeriod` blocks closure (`409 ConflictError`) while any linked scheme remains in `DRAFT`, `CALCULATED`, `REVIEWED`, or `APPROVED`; once `CLOSED`, creating, editing, recalculating, versioning, approving, posting, or reversing schemes/allocations inside the closed period is blocked until `PRIMARY_DAIRY_ADMIN`/`DAIRY_OWNER` reopens with a mandatory audit reason (`>= 5` chars).

### Permissions & Governance Boundaries
- `packages/shared-types/src/permissions.ts` was left untouched (`UNIFIED_ROLE_DEFAULT_PERMISSIONS.SUPER_ADMIN` unaltered).
- **`SUPER_ADMIN` & `PLATFORM_OPERATOR`:** Strictly denied (`403`) on all dairy-side bonus routes (`resolveBonusOrgId`) and transactional service methods (`resolveStaffActorInTx`).
- **`ACCOUNTANT`:** Holds `bonus:read`, `bonus:manage`, `bonus:post`, allowing scheme preparation, preview calculation, and ledger posting after checker approval, but is denied `bonus:approve` (`403`) on `/approve`, `/reject`, `/reverse`, `/allocations/:allocationId/reverse`, `/periods/:periodId/close`, and `/periods/:periodId/reopen`. `payouts:approve` was removed from bonus approval endpoints to enforce strict policy isolation.
- **Maker-Checker Policy:** Creator, calculator, submitter, or reviewer cannot self-approve (`403 MAKER_CHECKER_SELF_APPROVAL_PROHIBITED`) when another active approver exists in the dairy; solo `PRIMARY_DAIRY_ADMIN`/`DAIRY_OWNER` self-approval requires an explicit auditable `makerCheckerOverrideReason >= 5` characters (`400 MAKER_CHECKER_OVERRIDE_REASON_REQUIRED`).
- **Center & Farmer Isolation:** `CENTER_MANAGER` is restricted to assigned `centerIds` (`assertCenterScopeInTx`); farmers (`FARMER_CUSTOMER`) can only read their own `/bonus/my` and `/bonus/my/:allocationId(/pdf)` statements for `APPROVED`/`POSTED`/`REVERSED` schemes and are blocked (`403`) from dairy rosters and peer allocations.

### Double-Entry Ledger Integration (`AnnualBonusService.ts`, `billing.service.ts`, `ledger.service.ts`, `settlement-calculation.service.ts`, `reports.routes.ts`)
- Reuses `customer_ledger_accounts`, `ledger_transactions`, and `ledger_entries` (no duplicate ledger schema).
- Supports `CUSTOMER_INCENTIVE_CREDIT` (default, `reference_entity = 'CUSTOMER_INCENTIVE'`) and `ANNUAL_BONUS_CREDIT` (`reference_entity = 'ANNUAL_BONUS'`), posting balanced double-entry rows (`INCENTIVE_EXPENSE` DEBIT / `CUSTOMER_PAYABLE` CREDIT) in `NUMERIC(12,2)`.
- Re-posting with identical `idempotencyKey` replays safely without double-crediting; re-posting an already-`POSTED` scheme with a new key is rejected (`409`).
- Posting failures (e.g., `MISSING_LEDGER_ACCOUNT`, `INACTIVE_OR_DELETED_CUSTOMER`) are captured into `annual_bonus_posting_failures`, keep the scheme in `APPROVED` with `FAILED` allocation status, and resolve upon `{ retryFailedOnly: true }`.
- Full scheme reversal (`reverseScheme`) and individual allocation reversal (`reverseAllocation`) issue compensating `ANNUAL_BONUS_REVERSAL_DEBIT` transactions (`CUSTOMER_PAYABLE` DEBIT / `INCENTIVE_EXPENSE` CREDIT), updating net `total_posted_amount` while preserving all original credit & snapshot records.
- Aligned `billing.service.ts`, `ledger.service.ts`, `settlement-calculation.service.ts`, and `reports.routes.ts` (`computeProfitLoss` & `/bonus`) to include both `CUSTOMER_INCENTIVE_CREDIT` and `ANNUAL_BONUS_CREDIT` credits and deduct `ANNUAL_BONUS_REVERSAL_DEBIT` reversals cleanly.

---

## 5. Backend APIs (`services/backend/src/presentation/routes/bonus.routes.ts` & `reports.routes.ts`)

| Method | Endpoint | Permission(s) | Behavior |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/bonus/my` | `bonus:read`, `ledger:read`, `billing:read` | Farmer-scoped approved/posted/reversed bonus statements |
| `GET` | `/api/v1/bonus/my/:allocationId` | `bonus:read`, `ledger:read`, `billing:read` | Single statement detail (cross-farmer `403`, draft `403`) |
| `GET` | `/api/v1/bonus/my/:allocationId/pdf` | `bonus:read`, `ledger:read`, `billing:read` | PDFKit downloadable/printable statement PDF (`application/pdf`) |
| `GET` | `/api/v1/bonus/periods` | `bonus:read`, `bonus:manage`, `reports:dairy_read` | List bonus cycles with scheme counts & posted expense |
| `POST` | `/api/v1/bonus/periods` | `bonus:manage`, `billing:manage` | Create bonus period cycle |
| `POST` | `/api/v1/bonus/periods/:periodId/close` | `bonus:approve` | Safe closure (blocks unsettled schemes) |
| `POST` | `/api/v1/bonus/periods/:periodId/reopen` | `bonus:approve` | Reopen closed period (Owner-only + reason >= 5 chars) |
| `GET` | `/api/v1/bonus/summary` & `/reports/summary` | `bonus:read`, `bonus:manage`, `reports:dairy_read` | Summary KPIs, period-wise, center-wise, failure analytics |
| `GET` | `/api/v1/bonus/failures` & `/schemes/:schemeId/failures` | `bonus:read`, `bonus:manage`, `bonus:post`, `reports:dairy_read` | View posting failure diagnostics |
| `GET` | `/api/v1/bonus/schemes` | `bonus:read`, `bonus:manage`, `reports:dairy_read` | Filterable list of schemes |
| `POST` | `/api/v1/bonus/schemes` | `bonus:manage`, `billing:manage` | Create scheme + optional preview calculation |
| `PUT/PATCH` | `/api/v1/bonus/schemes/:schemeId` | `bonus:manage`, `billing:manage` | Edit draft/calculated/rejected scheme |
| `POST` | `/api/v1/bonus/schemes/:schemeId/version` | `bonus:manage`, `billing:manage` | Clone next version (`v2+`) draft |
| `GET` | `/api/v1/bonus/schemes/:schemeId` | `bonus:read`, `bonus:manage`, `reports:dairy_read` | Scheme details, rules, allocations, approvals, failures |
| `POST` | `/api/v1/bonus/schemes/:schemeId/calculate` & `/recalculate` | `bonus:manage`, `billing:manage` | Calculate / recompute preview without posting ledger |
| `GET` | `/api/v1/bonus/schemes/:schemeId/allocations/:allocationId/reproduce` & `/snapshots/:allocationId/verify` | `bonus:read`, `bonus:manage`, `reports:dairy_read` | Verify & reproduce calculation from immutable snapshot |
| `PUT` | `/api/v1/bonus/schemes/:schemeId/allocations/:allocationId` | `bonus:manage`, `billing:manage` | Manual adjustment override with mandatory reason >= 5 chars |
| `POST` | `/api/v1/bonus/schemes/:schemeId/review` & `/submit` | `bonus:manage`, `billing:manage` | Transition to `REVIEWED` for checker sign-off |
| `POST` | `/api/v1/bonus/schemes/:schemeId/approve` | `bonus:approve` | Maker-checker approval & lock snapshots |
| `POST` | `/api/v1/bonus/schemes/:schemeId/reject` | `bonus:approve` | Reject with mandatory reason |
| `POST` | `/api/v1/bonus/schemes/:schemeId/cancel` | `bonus:manage`, `bonus:approve`, `billing:manage` | Cancel unposted scheme with reason |
| `POST` | `/api/v1/bonus/schemes/:schemeId/post` | `bonus:post`, `bonus:approve` | Atomic idempotent ledger posting & failure retry |
| `POST` | `/api/v1/bonus/schemes/:schemeId/reverse` | `bonus:approve` | Reverse entire posted scheme via compensating debit |
| `POST` | `/api/v1/bonus/schemes/:schemeId/allocations/:allocationId/reverse` | `bonus:approve` | Reverse individual posted allocation via compensating debit |
| `GET` | `/api/v1/reports/bonus` | `reports:dairy_read`, `bonus:read`, `billing:read` | Full period/center/scheme/failure JSON report & CSV export |

---

## 6. UI Applications Implemented

1. **Dairy Admin App (`apps/dfarm-dairy-admin`):**
   - `AnnualBonusManagement.tsx`: Responsive mobile & desktop Bonus Dashboard (4 KPI cards), 4 tabs (`Schemes & Allocations`, `Bonus Cycles & Closure`, `Posting Failures & Reversals`, `Center & Period Expense`), financial year/status/center filters, 3-step Create/Edit Scheme Wizard modal (Cycle & Scope -> Eligibility & Missing-Data Policy -> Formula & Cow/Buffalo Overrides), Farmer Allocations table with `ALL`/`ELIGIBLE`/`INELIGIBLE`/`FAILED`/`REVERSED` filter pills & exclusion reasons, Snapshot Reproducibility audit modal, Manual Override modal, Review/Approve (with Owner override field)/Reject/Cancel/Post/Retry/Reverse modals (zero `window.prompt`/`window.alert`), and Approval & Audit Timeline.
   - `FarmerPortal.tsx`: Enhanced Annual Bonus Summary & Statements view showing total earned, cycle metadata, quantity/quality basis, calculation explanation, ledger credit reference, and authenticated PDF download/print button.
   - `ReportsHub.tsx`: Upgraded Report #21 (`Annual Bonus & Incentive Expense Report`) showing 5 KPI metrics, Period-Wise Bonus Expense, Center-Wise Breakdown, Scheme-Wise Allocations, Reversed Totals, and Posting Failure Audit Log + CSV download.
2. **Customer App (`apps/dfarm-customer-app`):**
   - `src/app/(main)/ledger.tsx`: Upgraded `Annual Bonus` (`BONUS`) tab displaying Annual Bonus Summary banner (`Latest Cycle Bonus` & `Total Approved / Credited`), separated `Previous Period History`, Quantity & Quality basis (Cow/Buffalo split + days + FAT/SNF), plain-language calculation explanation, Posted Ledger Credit reference, detailed breakdown modal, and Download/Print PDF Statement buttons.
   - `src/services/operations.service.ts`: Enriched `FarmerBonusStatementItem`, added `getMyBonusDetail`, and implemented `exportBonusStatementPdf` supporting Web blob download/print iframe fallback and Expo native authenticated PDF download/SAF save/preview.
   - `src/features/i18n/useCustomerLanguage.ts`: Added trilingual (`en`, `mr`, `kn`) localization strings for bonus summary, basis, calculation explanation, ledger credit reference, and statement download/print.

---

## 7. Verification, Tests & Exit Codes

All commands below were executed against the final codebase after all edits:

| Check / Suite | Command | Exit Code | Result Summary |
| :--- | :--- | :---: | :--- |
| Migration Catalog Validation | `npm run db:validate` | `0` | Passed (`totalEntries: 70, activeEntries: 69, quarantinedEntries: 1, controlPlaneCount: 21, tenantOperationalCount: 57, diskSqlFilesChecked: 70`) |
| Unchanged 001–069 Check | `git diff --name-only supabase/migrations` | `0` | Empty output (0 modifications to `001`–`069`) |
| Monorepo Backend Build | `npm run build:backend` | `0` | Passed (`@dfarm/shared-types`, `@dfarm/shared-validation`, `@dfarm/database`, `@dfarm/backend`) |
| Dairy Admin Build | `npm run build --workspace=apps/dfarm-dairy-admin` | `0` | Passed (`tsc -b && vite build`, built in 2.44s) |
| Customer App Typecheck | `npm run build --workspace=apps/dfarm-customer-app` | `0` | Passed (`tsc --noEmit`) |
| Disposable Real PG Integration | `node scripts/test-migration-070-pg.mjs` | `1` | `STATUS: REAL_POSTGRES_UNAVAILABLE` (Docker daemon / local `postgres` binary absent on this host) |
| Backend Targeted + Regressions | `node --test services/backend/tests/bonus-070-annual-incentives.test.mjs ...` (10 suites) | `0` | **12 suites / 60 tests passed, 0 failed** (`bonus-070` 10/10, `unified-dairy-operations` 6/6, `advances-066` 6/6, `retail-bulk-068` 5/5, `feed-accounting`, `audit-problems-1-to-4`, `shift-automation`, `offline-sync`, `auth-role-policy`, `unified-auth-and-device-security`) |
| Dairy Admin Vitest Suite | `npx vitest run` (in `apps/dfarm-dairy-admin`) | `0` | **11 test files / 34 tests passed, 0 failed** (including `bonus-070-ui.test.tsx` 4/4 & `unified-operations-ui.test.tsx` 5/5) |
| Customer App Jest Suite | `npx jest src/test/customer-operations.test.ts` | `0` | **1 suite / 4 tests passed, 0 failed** |

---

## 8. Exact Files Created & Modified (Phase 2B Scope)

### Created
- `supabase/migrations/070_annual_bonus_and_incentives.sql`
- `scripts/test-migration-070-pg.mjs`
- `services/backend/src/application/services/BonusCalculationEngine.ts`
- `services/backend/tests/bonus-070-annual-incentives.test.mjs`
- `apps/dfarm-dairy-admin/src/test/bonus-070-ui.test.tsx`
- `DFARM_PHASE_2B_ANNUAL_BONUS_IMPLEMENTATION_REPORT.md`

### Modified
- `packages/database/src/catalog.ts`
- `packages/shared-types/src/enums.ts`
- `packages/shared-types/src/operations.ts`
- `packages/shared-validation/src/index.ts`
- `services/backend/src/infrastructure/database/PostgresPool.ts`
- `services/backend/src/infrastructure/database/TenantDatabaseManager.ts`
- `services/backend/src/application/services/AnnualBonusService.ts`
- `services/backend/src/presentation/routes/bonus.routes.ts`
- `services/backend/src/presentation/routes/reports.routes.ts`
- `services/backend/src/modules/billing/billing.service.ts`
- `services/backend/src/modules/ledger/ledger.service.ts`
- `services/backend/src/modules/payments/settlement-calculation.service.ts`
- `services/backend/tests/unified-dairy-operations.test.mjs`
- `apps/dfarm-dairy-admin/src/api/index.ts`
- `apps/dfarm-dairy-admin/src/pages/bonus/AnnualBonusManagement.tsx`
- `apps/dfarm-dairy-admin/src/pages/farmer/FarmerPortal.tsx`
- `apps/dfarm-dairy-admin/src/pages/reports/ReportsHub.tsx`
- `apps/dfarm-customer-app/src/app/(main)/ledger.tsx`
- `apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts`
- `apps/dfarm-customer-app/src/services/operations.service.ts`
- `apps/dfarm-customer-app/src/test/customer-operations.test.ts`
