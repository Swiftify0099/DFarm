# DFarm Deep Audit Consolidated Fix Report (Problem Areas 1–4)

**Repository:** `Swiftify0099/DFarm`  
**Audit Baseline (`origin/main`):** `20a306077a9493f555178a7cffed35107b88e5be`  
**Implementation Branch:** `fix/deep-audit-problems-1-to-4`  
**Date:** 2026-12-06  

---

## Executive Summary

Implemented end-to-end structural fixes across all four owner-approved problem areas plus server timezone / shift-session protection without breaking existing tenant isolation, Maker-Checker governance, idempotency, double-entry accounting, or offline-first IndexedDB storage:

1. **Rate Chart Management (Existing Chart, Manual Matrix, Backend Vision OCR):** Separated Existing Rate Chart Inspection (displaying real persisted cells and live preview calculations), Interactive Manual Matrix Builder (eliminating silent formula fallback), and Backend-Only Vision OCR Upload (`OpenAICompatibleVisionClient` supporting `OPENAI`, `OPENAI_COMPATIBLE`, and self-hosted `QWEN_VL` `Qwen/Qwen3-VL-8B-Instruct` with `UNCERTAIN`/`MISSING`/`INVALID` flagging and Draft-only saving).
2. **Versioned Dairy-Wise Measurement & Rate Matching Configuration:** Added versioned `dairy_measurement_configs` (`FAT_ONLY`, `FAT_SNF`, `FAT_SNF_DEGREE`) separating `Enabled`, `Required`, and `Used for Rate Matching` plus Lactometer Degree (`CLR`, 15.0–45.0) across Super Admin Dairy Create/Edit, Dairy Profile (`MEASUREMENTS` tab), Collection App UI (`null` instead of `0` for omitted fields), Online Intake, and Offline Historical Sync.
3. **One Authoritative Milk Pricing Engine (`ROUND_HALF_UP`):** Consolidated shared BigInt decimal arithmetic (`packages/shared-types/src/rounding.ts` and `packages/shared-types/src/pricing.ts` `calculateAuthoritativeMilkPrice`) across backend Online Intake, Bulk Offline Sync, Rate Preview, and Collection App `ratesApi.calculateRate`, rejecting missing matrix cells explicitly (`RATE_CELL_NOT_FOUND`) with zero silent interpolation and preserving historical measurement config & global policy versions on sync.
4. **Ledger, Payments, Union Bank, Billing, Dairy P&L, Reports & Authoritative Server Time:**
   - Consolidated `POST/GET /payments` onto `customer_payouts` lifecycle, added `/payments/payable-customers` and `/payments/batches`, atomic linked bill settlement (`payment_status`, `amount_paid`, `remaining_payable`, `paid_at`, `last_payment_reference`), overpayment blocking (`409`), and durable `bank_submissions.file_content` persistence + browser CSV/TXT file download.
   - Removed the false `approved_at as paid_at` SQL alias; populated itemized date-wise `monthly_bill_items`; separated `billStatus` and `paymentStatus` across Backend, Dairy Admin, and Customer App.
   - Implemented `/reports/collection-trends`, `/reports/operating-expenses`, and `/reports/profit-loss` (including explicit `completenessStatus: 'COMPLETE' | 'PARTIAL'` and excluding farmer liability settlements from P&L expenses to prevent double-counting), wired Recharts collection trend charts on Dashboard, wired live ReportsHub + authenticated CSV Blob download.
   - Enforced DB Center -> Organization timezone priority over spoofed `x-timezone` headers, fixed midnight `00`/`24` hour parsing via `@dfarm/shared-types` `time.ts`, made Morning/Evening shift boundaries configurable per Dairy, and rejected stale previous-day `OPEN` shift sessions with `STALE_OPEN_SESSION_CLOSURE_REQUIRED` (`409`).

---

## Database Migrations & Catalog

Historical migrations `001`–`057` were preserved intact (with `031_` kept quarantined as designed). Two additive migrations were added and registered in `packages/database/src/catalog.ts`, `services/backend/src/infrastructure/database/PostgresPool.ts`, and `TenantDatabaseManager.ts`:

- `supabase/migrations/058_dairy_measurement_and_shift_config.sql` (`Target: SHARED`): Versioned `dairy_measurement_configs` table (`fat_*`, `snf_*`, `degree_*`, `CLR_LACTOMETER_DEGREE`, `pricing_axes_mode`, `morning_shift_start_hour`, `morning_shift_end_hour`) and shift boundary columns on `organizations`.
- `supabase/migrations/059_rates_collections_billing_payout_pnl.sql` (`Target: TENANT_OPERATIONAL`): Multi-axis support (`axes_mode`, `degree_min`, `degree_max`, `ocr_source_metadata`, nullable `rate_chart_cells.snf_percentage`, optional `degree_percentage`), nullable `milk_collections.snf_percentage` + config/rate snapshots (`measurement_config_id`, `measurement_config_version`, `pricing_rule`, `applied_rate_snapshot`), `bank_submissions.file_content`, `customer_payouts.linked_bill_id`, `monthly_bills` payment state columns (`payment_status`, `amount_paid`, `remaining_payable`, `paid_at`, `last_payment_reference`), and `dairy_operating_expenses`.

---

## Key Files Implemented / Modified

- **Shared Packages:** `packages/shared-types/src/{rounding.ts, measurement.ts, pricing.ts, rates.ts, collection.ts, time.ts, index.ts}`, `packages/shared-validation/src/index.ts`, `packages/database/src/catalog.ts`.
- **Backend Services & Entities:** `services/backend/src/application/services/{DairyMeasurementConfigService.ts, DairyTimeService.ts}`, `services/backend/src/domain/services/FinancialPolicyResolutionService.ts`, `services/backend/src/domain/entities/{MilkCollectionTransaction.ts, RateChart.ts}`, `services/backend/src/domain/errors/index.ts`, `services/backend/src/integrations/vision/VisionOcrProvider.ts`, `services/backend/src/integrations/banking/union-bank/UnionBankSubmissionService.ts`.
- **Backend Use Cases, Repositories & Modules:** `MilkIntakeUseCases.ts`, `BulkCollectionSyncUseCase.ts`, `CustomerLedgerUseCases.ts`, `ShiftSessionUseCases.ts`, `PostgresRateChartRepository.ts`, `PostgresCollectionTransactionRepository.ts`, `modules/rates/{rate.service.ts, rate.routes.ts}`, `modules/payments/{payout.service.ts, serializers/BankFileService.ts}`, `modules/reports/reports.service.ts`, `modules/dashboard/dashboard.service.ts`.
- **Backend Routes:** `services/backend/src/presentation/routes/{rate-charts.routes.ts, dairies.routes.ts, collections.routes.ts, payments.routes.ts, bills.routes.ts, reports.routes.ts}`.
- **Dairy Admin (`apps/dfarm-dairy-admin`):** `RateChartManagement.tsx`, `DairyProfile.tsx`, `PaymentRegister.tsx`, `BillingManagement.tsx`, `Dashboard.tsx`, `ReportsHub.tsx`, `api/index.ts`, `types/index.ts`, `utils/billing.ts`.
- **Super Admin (`apps/dfarm-super-admin`):** `types/dairy.ts`, `api/client.ts`, `CreateDairyModal.tsx`, `DairyDetailPage.tsx`.
- **Collection App (`apps/dfarm-collection-app`):** `types/index.ts`, `api/client.ts`, `HardwareContext.tsx`, `MeasurementPanel.tsx`, `TransactionSummaryPanel.tsx`, `RecentIntakeTable.tsx`, `ThermalPrinterDriver.ts`, `sync-engine.ts`, `CollectionHeader.tsx`, `OpenSessionModal.tsx`.
- **Customer App (`apps/dfarm-customer-app`):** `types/bills.ts`, `utils/normalizers.ts`, `features/bills/useBills.ts`, `app/(main)/bills.tsx`, `app/(main)/index.tsx`.

---

## Verification Ledger (Observed Results After Final Edit)

| Check | Scope / Command | Status | Observed Result |
| :--- | :--- | :--- | :--- |
| **Migration Catalog Validation** | `npm run db:validate` | **PASS** | 58 total entries, 57 active, 1 quarantined (`031_`), 19 control-plane, 46 tenant-operational, 58 SQL files verified |
| **Shared Types Build** | `npm run build --workspace=packages/shared-types` | **PASS** | Exit code 0 (`tsc`) |
| **Shared Validation Build** | `npm run build --workspace=packages/shared-validation` | **PASS** | Exit code 0 (`tsc`) |
| **Backend Build** | `npm run build --workspace=services/backend` | **PASS** | Exit code 0 (`tsc`) |
| **Dairy Admin Build** | `npm run build --workspace=apps/dfarm-dairy-admin` | **PASS** | Exit code 0 (`tsc -b && vite build`, 2557 modules) |
| **Super Admin Build** | `npm run build --workspace=apps/dfarm-super-admin` | **PASS** | Exit code 0 (`tsc -b && vite build`, 2665 modules) |
| **Collection App Build** | `npm run build --workspace=apps/dfarm-collection-app` | **PASS** | Exit code 0 (`tsc -b && vite build`, 2224 modules) |
| **Customer App Typecheck** | `npm run typecheck --workspace=apps/dfarm-customer-app` | **PASS** | Exit code 0 (`tsc --noEmit`) |
| **Backend Integration & Unit Tests (`pg-mem`)** | `node --test services/backend/tests/*.test.mjs` | **PASS** | 3 suites (`audit-problems-1-to-4.test.mjs`, `feed-accounting-lifecycle.test.mjs`, `offline-sync-provisional-rfid-ledger.test.mjs`), **14 tests passed, 0 failed, 0 skipped** |
| **Dairy Admin Vitest Suite** | `npx --workspace=apps/dfarm-dairy-admin vitest run` | **PASS** | 4 files (`billing.test.ts`, `audit-problems-1-to-4-ui.test.tsx`, `feed-inventory.test.tsx`, `dashboard-and-feed-accounting.test.tsx`), **12 tests passed, 0 failed** |
| **Collection App Vitest Suite** | `npx --workspace=apps/dfarm-collection-app vitest run` | **PASS** | 5 files (`biometrics-keystore.test.ts`, `pwa-sync-and-network.test.ts`, `ui-participation.test.tsx`, `audit-problems-1-to-4-kiosk.test.tsx`, `pwa-safe-auto-update.test.ts`), **17 tests passed, 0 failed** |
| **Super Admin Vitest Suite** | `npx --workspace=apps/dfarm-super-admin vitest run --passWithNoTests` | **PASS (0 tests)** | No test files defined in workspace |
| **Frontend `VITE_` Secret Scan** | `git grep -n "VITE_.*OPENAI\|VITE_.*VISION\|sk-proj-\|sk-ant-" apps/ packages/ services/` | **PASS** | 0 matches |
| **`gitleaks` CLI Scan** | `Get-Command gitleaks` | **NOT EXECUTED** | `gitleaks` binary not installed in local Windows environment |
| **Live PostgreSQL 17 / Live External Vision & Union Bank APIs** | N/A | **NOT EXECUTED** | Backend tests executed against in-memory `pg-mem` and mocked HTTP transports; live PostgreSQL 17, OpenAI/Qwen3-VL endpoints, Union Bank H2H endpoint, and Expo physical device runtime require deployed environment credentials |
