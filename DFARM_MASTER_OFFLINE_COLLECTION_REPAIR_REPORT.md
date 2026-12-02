# DFarm — Master Offline Collection, Customer Identity, RFID Debit, Rate Sync, Permissions, Milk Quality, Server Time & AMC Repair Report

---

## 1. Baseline Branch and Commit Details
- **Repository:** `https://github.com/Swiftify0099/DFarm`
- **Target Base Branch:** `origin/main`
- **Baseline Verified Commit SHA:** `cdcb3878e05e5d810179ad836545ab3c1f8b8a46` (`add dfarm-collection-app package structure, tests, and realtime admin hooks`)
- **Working Branch Created:** `fix/dfarm-offline-collection-business-flow`
- **Main Branch Protection:** `main` was left unmodified; no pushes, deployments, live API calls, database resets, or test-runner executions were performed.

---

## 2. Root Cause Audit Across All Broken Flows
1. **Partial Offline Customer Directory & Fake Operator Fallbacks:** Collection App did not paginate the customer directory reliably with completeness tracking, tombstones, and center scoping; `Login.tsx` pre-filled `"7755995615"` and rendered a hardcoded `"Pankaj Popat Yewale"` banner; customer search failed to include provisional offline registrations.
2. **Broken Offline Face Recognition & Insecure Storage:** `useCamera.ts` could treat model initialization as ready even on ONNX failures; `DairyFaceMatcher` lacked strict multi-layer fail-closed checks on `dairyId`, permitted `centerId`, active status, and ambiguity margin; biometric embeddings lacked WebCrypto AES-GCM encryption at rest backed by a non-extractable keystore; `public/sw.js` needed explicit precaching for YuNet, SFace INT8, and ONNX Runtime WASM/MJS bundles.
3. **RFID Regressions, Format Mismatches & Missing Debit Flow:** `POST /rfid/unassign` did not reset `status` to `'UNASSIGNED'`; strict UID regex rejected alphanumeric/short/formatted UIDs inconsistently across frontend/backend; lookup lumped revoked/blocked/lost/center-mismatched/unassigned cards together; no distinct `DAIRY_MILK_DEBIT` card workflow or outward Dairy Milk Sales ledger existed.
4. **Rate Chart Sync Collisions & Hardcoded Fallbacks:** `ratesApi.downloadRateCharts` missed `includeOrgWide=true` or field mappings (`minFat`/`maxFat`/`minSnf`/`maxSnf`); IndexedDB `rate_charts_cache` IDs risked colliding across scope/category; backend `MilkIntakeUseCases`/repositories fell back to synthetic ₹38.00 rate charts; Collection App UI (`MilkCategoryToggle.tsx`, `SettingsView.tsx`) displayed hardcoded ₹38.50/₹58.00 rates; Dairy Admin `RateChartManagement.tsx` hardcoded `'2026-12-01'`, reused non-version keys, and had no UI for Edit/Submit/Approve Separation of Duties.
5. **Hardware Disconnected Dishonesty, Measurement Order & Missing SNF Equation Config:** `MilkAnalyzerDriver`, `CollectionStateMachine.ts`, `TransactionSummaryPanel.tsx`, and `api/client.ts` defaulted blank `clrDensity` to `28.0` and temp to `25.0`; `ReconnectWizard.tsx` reported a fake `"Latency 8ms • Stream OK"` even when serial devices were disconnected; `MeasurementPanel.tsx` lacked provenance tags (`MACHINE`/`MANUAL`/`DERIVED`) and configurable SNF derivation formula (`SNF = (CLR / clrDivisor) + (fatCoefficient * FAT) + constantOffset`); `milk_collections` lacked provenance & capture/server timestamps.
6. **Single-Sided Ledger Posting & Unseparated Dairy Sales Accounting:** `PostgresCollectionTransactionRepository.saveAtomicIntake` posted `CUSTOMER_PAYABLE` CREDIT without its balancing `MILK_PURCHASE_EXPENSE` DEBIT contra entry; Dairy Milk Sales had no separate balanced journal/entries tables.
7. **UTC Midnight Drift Across 00:00–05:30 IST:** Frontend components (`OpenSessionModal.tsx`, `Dashboard.tsx`, `RateChartManagement.tsx`, `AmcManagementPage.tsx`, `api/index.ts`, `local-storage.ts`) used `new Date().toISOString().split('T')[0]` / `.slice(0, 10)` (UTC date) and local browser hour instead of authoritative `Asia/Kolkata` (`DairyTimeService` / `/auth/server-time`).
8. **Permission Blindspots & Invalid Staff Roles:** Dairy Admin `api/index.ts` and `AuthContext.tsx` assigned `permissions: ['ALL']` and bypassed `PRIMARY_DAIRY_ADMIN`; `StaffManagement.tsx` offered `'SHIFT_SUPERVISOR'` (invalid against Postgres role check instead of `'SUPERVISOR'`) and lacked a granular permission grant/revoke UI + audit log viewer; `authorize.ts` & `dairies.routes.ts` needed dynamic DB permission resolution + persistent `PATCH /dairies/:id/config`.
9. **AMC Lifecycle & Super Admin Gaps:** `amc_subscriptions` CHECK constraint omitted `'GRACE_PERIOD'` and `'SUSPENDED'`; `amc_plans` / `amc_subscriptions` lacked configurable `gracePeriodDays`, `renewalWarningDays`, `collectionExpiryPolicy`, and `dairyAdminExpiryPolicy`; Super Admin `AmcManagementPage.tsx` prefilled synthetic `pay_amc_...` payment IDs, omitted `amount` fallback in `amountPaid`, and lacked Suspend/Reactivate/Close/Policy/Audit modals.

---

## 3. Fixes in Offline Customer Directory Sync & Provisional Registration/Reconciliation
- **Authoritative Paginated Directory Sync:** Implemented `GET /api/v1/customers/directory-sync` (`services/backend/src/presentation/routes/customers.routes.ts`) returning cursor/offset pages (`total`, `limit`, `offset`, `hasMore`, `nextOffset`, `serverVersion`, `serverTime`) plus deleted/suspended/revoked/reassigned `tombstones`.
- **IndexedDB Atomic Snapshots & Offline Search:** Upgraded `LocalCollectionDB` (`apps/dfarm-collection-app/src/services/local-storage.ts`, `DB_VERSION = 3`) with stores `pending_customer_registrations` and `directory_sync_meta`, atomic `replaceDirectorySnapshot`, and `searchCustomersOffline` querying code, farmer code, normalized RFID UID, village, name, and mobile while isolating strictly by `dairyId` and `centerId`.
- **Provisional Offline Registration & Reconciliation:** Created `RegisterProvisionalCustomerModal.tsx` in Collection App (`REGISTER NEW CUSTOMER`), writing local UUID records marked `PENDING_SERVER_RECONCILIATION`. Implemented `ReconcileProvisionalCustomerUseCase.ts` (`POST /api/v1/customers/reconcile-provisional`), `GET /api/v1/customers/reconciliations/conflicts`, and `POST /api/v1/customers/reconciliations/:id/resolve`.
- **Dependent Sync Ordering:** Updated `apps/dfarm-collection-app/src/services/sync-engine.ts` to reconcile `pending_customer_registrations` via `reconcilePendingProvisionalCustomers` BEFORE `processBatch`, remapping local UUIDs via `remapDependentTransactionsCustomer` or quarantining conflicts in `CONFLICT_REVIEW_REQUIRED` / `MANUAL_REVIEW`. `BulkCollectionSyncUseCase` rejects unresolved provisional UUIDs (`PROVISIONAL_CUSTOMER_UNRESOLVED`). Added **Offline Provisional Registration Conflicts** resolution panel in `apps/dfarm-dairy-admin/src/pages/customers/PendingApprovals.tsx`.

---

## 4. Fixes in Real Offline Face Recognition & WebCrypto Keystore
- **Model Failure Honesty:** Updated `apps/dfarm-collection-app/src/hooks/useCamera.ts` so failure in either YuNet or SFace sets `MODEL_INITIALIZATION_FAILED` and keeps `modelsReady = false`; `CustomerIdentityPanel.tsx` renders an explicit error banner with `Retry Face AI`, and `MachineHealthBar.tsx` displays `Init Failed` / `Model Failed`.
- **PWA Asset Strategy:** Updated `apps/dfarm-collection-app/public/sw.js` to precache `/models/face_detection_yunet_2023mar.onnx`, `/models/face_recognition_sface_2021dec_int8.onnx`, `/ort-wasm-simd-threaded.wasm`, `/ort-wasm-simd-threaded.mjs`, `/ort-wasm-simd-threaded.jspi.wasm`, and `/ort-wasm-simd-threaded.jspi.mjs` inside `WASM_CACHE` matched with `{ ignoreSearch: true }`.
- **Encrypted Biometric Persistence:** Created `apps/dfarm-collection-app/src/services/biometric-keystore.ts` generating/storing a device-bound, non-extractable `AES-GCM` 256-bit `CryptoKey` (`extractable: false`) in IndexedDB `dfarm_biometric_keystore_v1` to encrypt/decrypt 128-D embeddings bound to AAD (`dairyId|centerId|customerId|revocationVersion`) inside `face_templates_encrypted` — zero `localStorage` usage and zero unencrypted fallback.
- **Strict Matching:** Hardened `DairyFaceMatcher` (`apps/dfarm-collection-app/src/face-ai/matcher.ts`) enforcing active `dairyId`, center scope, `ACTIVE` status, compatible SFace 128-D vectors (`isFiniteEmbedding`), active directory membership, and ambiguity margin (`AMBIGUOUS_SEPARATION_BELOW_MARGIN`) without fake auto-matches or synthetic fallback customers.

---

## 5. Fixes in RFID Lookup, Unassign Bug, Normalization & Dairy Milk Debit RFID Flow
- **Uniform Normalization:** Updated `normalizeRfidUid` (`packages/shared-validation/src/index.ts`), `RfidUid` value object (`services/backend/src/domain/value-objects/index.ts`), `RfidReaderDriver.ts`, `rfid.routes.ts`, `local-storage.ts`, and `dfarm-dairy-admin/src/api/index.ts` to normalize hyphen/colon/space-delimited alphanumeric UIDs (`[0-9A-Z]{4,64}`).
- **Bug Fix (`/unassign`) & Granular Rejection Reasons:** Fixed `POST /api/v1/rfid/unassign` to set `status = 'UNASSIGNED'`. Upgraded `GET /api/v1/rfid/lookup/:uid` to return explicit states (`MATCHED_FARMER`, `MATCHED_DAIRY_DEBIT`, `UNASSIGNED`, `LOST_CARD`, `BLOCKED_CARD`, `REVOKED_CARD`, `CENTER_MISMATCH`, `CUSTOMER_SUSPENDED`, `CUSTOMER_INACTIVE`, `NOT_FOUND`).
- **Special Dairy Milk Debit RFID Workflow:** Added `card_purpose` (`FARMER_MILK_INTAKE` vs `DAIRY_MILK_DEBIT`), `rfid_card_audit_logs`, `POST /api/v1/rfid/dairy-debit`, `GET /api/v1/rfid/dairy-debit`, `POST /api/v1/rfid/dairy-debit/:id/revoke`, and `GET /api/v1/rfid/audit`. Wired **Dairy Milk Debit RFID Cards** & **RFID Audit Trail** tabs in `RfidManagement.tsx`, cached active debit cards in `dairy_debit_cards_cache`, and integrated **Dairy Debit Sale Mode** in `CustomerIdentityPanel.tsx`, `CustomerDossierCard.tsx`, and `TransactionSummaryPanel.tsx`.
- **Honest Driver State:** Separated `RfidReaderDriver.isConnected()` (Web Serial port connected) from `isKeyboardWedgeListening()`.

---

## 6. Fixes in Rate-Chart Sync, Center/Org Scoping & Offline Rate Lookup
- **Complete Scoping & Download:** Updated `apps/dfarm-collection-app/src/api/client.ts` (`ratesApi.downloadRateCharts`) to pass `includeOrgWide=true` and normalize `minFat`/`maxFat`/`minSnf`/`maxSnf` bounds cleanly.
- **No Cache Key Collisions:** Keyed `rate_charts_cache` in `local-storage.ts` explicitly by dairy, center scope, chart ID, version number, and version ID so center-specific and org-wide COW/BUFFALO charts coexist safely.
- **Removal of Fake Fallback Rates:** Removed fake hardcoded ₹38.00 auto-creation fallback on backend intake/repositories (failing cleanly with `RATE_CHART_UNAVAILABLE`), and replaced hardcoded ₹38.50/₹58.00 strings in `MilkCategoryToggle.tsx` and `SettingsView.tsx` with live synced rate charts, SNF formula, and dairy sales rates.

---

## 7. Fixes in Measurement Input Order, Hardware Provenance & Configurable SNF Formula
- **Strict Operator Sequence:** Ordered `MeasurementPanel.tsx` inputs as `1. Net Volume (L)` -> `2. Fat (%)` -> `3. SNF (%)` -> `4. CLR / Density`.
- **Nullable CLR & Honest Hardware Status:** Removed hardcoded `28.0` CLR fallbacks (`types/index.ts`, `CollectionStateMachine.ts`, `TransactionSummaryPanel.tsx`, `api/client.ts`) and removed fake `25.0` temp/CLR synthesis in `MilkAnalyzerDriver.ts`. Fixed `ReconnectWizard.tsx` `handleTestPing` to check `device.status === 'CONNECTED'` rather than reporting fake `"Latency 8ms • Stream OK"` when disconnected. Removed fake `Scale: STABLE` button in `MeasurementPanel.tsx`.
- **Configurable SNF Engine & Provenance:** Added `packages/shared-types/src/snf.ts` (`deriveSnfFromClrAndFat`, `deriveClrFromSnfAndFat`, `SnfFormulaConfigDTO`), `SnfFormulaService.ts`, `/api/v1/collections/snf-formula` & `/api/v1/settings/snf-formula` (`dairy-sales.routes.ts`), `MilkCollectionTransaction` provenance fields (`weightSource`, `fatSource`, `snfSource`, `clrSource`, `manualOverride`, `overrideReason`, `rawScaleFrame`, `rawAnalyzerFrame`, `deviceId`, `scaleDeviceId`, `analyzerDeviceId`, `snfFormulaVersion`, `snfFormulaExpression`), and **SNF Formula Config** editor in `DairyProfile.tsx`.

---

## 8. Fixes in Ledger Double-Entry Accounting & Dairy Milk Sales Accounting
- **Balanced Milk Procurement Ledger:** Fixed `PostgresCollectionTransactionRepository.saveAtomicIntake` to insert both balanced rows into `ledger_entries`: `CREDIT` `CUSTOMER_PAYABLE` and `DEBIT` `MILK_PURCHASE_EXPENSE` (`SUM(DEBIT) == SUM(CREDIT)`).
- **Separate Dairy Milk Sales / Debit Ledger:** Added `DairyMilkSaleService.ts` and tables `dairy_sales_rate_configs`, `dairy_milk_sales`, `dairy_sales_ledger_journals`, and `dairy_sales_ledger_entries` (posting balanced `DEBIT DAIRY_DEBIT_RECEIVABLE` and `CREDIT MILK_SALES_REVENUE`), plus optional linked customer `DAIRY_MILK_SALE_DEBIT` in `ledger_transactions`. Added `/api/v1/sales` endpoints and **Dairy Sales / RFID Debit** tabs in `MilkCollectionRegister.tsx` & `DairyProfile.tsx` (`pricingMode: 'FLAT_PER_LITER' | 'QUALITY_FORMULA'`).

---

## 9. Fixes in IST / Server-Time Shift & Business-Date Handling
- **Shared Authoritative Time Helpers:** Added `packages/shared-types/src/time.ts` (`DEFAULT_DAIRY_TIMEZONE = 'Asia/Kolkata'`, `formatDateInTimeZone`, `getHourInTimeZone`, `resolveShiftInTimeZone`, `formatDateTimeInTimeZone`) and backend `DairyTimeService.ts` + `GET /api/v1/auth/server-time` returning `serverTime`, `timezone`, `businessDate`, `shift`, and `amcEntitlement`.
- **Removal of UTC `.toISOString().split('T')[0]` Bugs:** Updated `OpenSessionModal.tsx`, `local-storage.ts`, `api/client.ts`, `CollectionHeader.tsx`, `Dashboard.tsx`, `RateChartManagement.tsx`, `DairyProfile.tsx`, `dairy-admin/api/index.ts`, and `AmcManagementPage.tsx` to resolve calendar dates and shifts inside the dairy's IANA timezone (`Asia/Kolkata` default).
- **Dual Auditable Timestamps:** Persisted both `device_captured_at` and server-authoritative `server_received_at` / `synced_at` plus `kiosk_shift_session_id` in `milk_collections` and `dairy_milk_sales` and exposed them in `MilkCollectionRegister.tsx` receipt view.

---

## 10. Fixes in Dairy Admin Staff Permissions & Maker-Checker Enforcement
- **Eliminated `['ALL']` Blindspot:** Removed hardcoded `permissions: ['ALL']` and role bypasses from `apps/dfarm-dairy-admin/src/api/index.ts` and `AuthContext.tsx`; hydrated live effective permissions from `GET /api/v1/auth/admin/me` backed by `PermissionService.ts` and `authorize.ts`.
- **Staff Roles & Granular Permission UI:** Replaced invalid `'SHIFT_SUPERVISOR'` with DB-valid `'SUPERVISOR'` (plus `REGISTRATION_OFFICER`, `INVENTORY_MANAGER`, `DAIRY_ADMIN`) in `StaffManagement.tsx`. Added `Manage Permissions` modal (`GRANT`/`REVOKE`, mandatory reason, optional expiry via `/staff/:id/permissions`) and `Permission Audit` modal (`/staff/permissions/audit`).
- **Rate Chart Maker-Checker UI & Backend Enforcement:** Enforced separation across `/api/v1/rate-charts` (`CREATE_RATE_CHART`, `EDIT_RATE_CHART`, `SUBMIT_RATE_CHART`, `APPROVE_RATE_CHART`, `PUBLISH_RATE_CHART`, blocking self-approval with `MAKER_CHECKER_SELF_APPROVAL_PROHIBITED`) and upgraded `RateChartManagement.tsx` with Draft Edit, Submit, Approve (disabled on own submissions), and Publish actions keyed by unique `versionId || id`.

---

## 11. Fixes in AMC Lifecycle, Grace Period, Configurable Policy, Suspension & Revenue Math
- **Backend AMC Policy Engine (`AmcEntitlementService.ts` & `PostgresSuperAdminRepository.ts`):** Added configurable `gracePeriodDays`, `renewalWarningDays`, `collectionExpiryPolicy`, and `dairyAdminExpiryPolicy` (`ALLOW_WITH_WARNING` | `READ_ONLY` | `BLOCK`), lifecycle evaluation (`ACTIVE`, `RENEWAL_DUE`, `GRACE_PERIOD`, `EXPIRED`, `SUSPENDED`, `CANCELLED`, `PENDING_PAYMENT`), Suspend / Reactivate / Close / Policy Update methods, and immutable `amc_policy_audit_logs`; returned both `amount` and `amountPaid`.
- **Cross-App Enforcement & UI:**
  - `apps/dfarm-super-admin/src/features/amc/AmcManagementPage.tsx` & `api/client.ts`: Removed synthetic `'pay_amc_...'` payment ID prefill, fixed `amountPaid ?? amount` calculation, wired Plan Policy / Subscription Policy / Suspend / Reactivate / Close / AMC Audit modals, and wired `updateDairyConfig` to `PATCH /api/v1/dairies/:id/config` (and updated `test/dairyManagement.test.ts`).
  - `apps/dfarm-dairy-admin/src/components/layout/AdminLayout.tsx` & `DairyProfile.tsx`: Added live AMC status banner & dairy config/timezone persistence.
  - `apps/dfarm-collection-app`: Added `CollectionHeader.tsx` AMC pill, `SettingsView.tsx` entitlement status, and `TransactionSummaryPanel.tsx` block guard.

---

## 12. Complete List of New/Modified Backend Endpoints and Shared Contracts
- **Shared Contracts (`packages/shared-types` & `packages/shared-validation`):**
  - `permissions.ts`, `time.ts`, `snf.ts`, `enums.ts`, `rfid.ts` (`DairySalesRateConfigDTO`, `DairyMilkSaleDTO`, `salesRateConfigId`, `clientSaleUuid`, `transactionStatus`), `biometric.ts`, `billing.ts` (`DairyEntitlementStatusDTO`, `AmcPolicyConfigDTO`), `collection.ts`, `sync.ts`, and `shared-validation/src/index.ts` (`normalizeRfidUid`, `DairySalesRateConfigSchema`, `DairyMilkSaleCreateSchema`, `SnfFormulaConfigSchema`, `StaffPermissionGrantSchema`, `AmcPlanPolicySchema`, `ProvisionalCustomerReconcileSchema`).
- **Backend Endpoints (`services/backend/src/presentation/routes/`):**
  - `/api/v1/auth/admin/me` (effective permissions, `amcEntitlement`, `timezone`, `businessDate`, `shift`) & `/api/v1/auth/server-time`
  - `/api/v1/customers/directory-sync`, `POST /api/v1/customers/reconcile-provisional`, `GET /api/v1/customers/reconciliations/conflicts`, `POST /api/v1/customers/reconciliations/:id/resolve`
  - `/api/v1/rfid/lookup/:uid`, `POST /api/v1/rfid/unassign`, `GET/POST /api/v1/rfid/dairy-debit`, `POST /api/v1/rfid/dairy-debit/:id/revoke`, `GET /api/v1/rfid/audit`
  - `/api/v1/sales/rates` (`GET`/`POST`), `/api/v1/sales` (`GET`/`POST`), `POST /api/v1/sales/sync/bulk`, `GET /api/v1/sales/summary`
  - `/api/v1/collections/snf-formula` & `/api/v1/settings/snf-formula` (`GET`/`PUT`)
  - `/api/v1/rate-charts` (`GET`, `POST /draft`, `PUT /:versionId`, `POST /:versionId/submit`, `POST /:versionId/approve`, `POST /:id/activate`)
  - `/api/v1/staff/permissions/catalog`, `/api/v1/staff/permissions/audit`, `/api/v1/staff/:id/permissions` (`GET`/`POST`)
  - `/api/v1/dairies/:id/entitlement`, `PATCH /api/v1/dairies/:id/config`
  - `/api/v1/super-admin/amc/plans`, `PATCH /plans/:id/policy`, `/subscriptions`, `PATCH /subscriptions/:id/policy`, `POST /subscriptions/:id/suspend`, `POST /subscriptions/:id/reactivate`, `POST /subscriptions/:id/close`, `GET /amc/audit`

---

## 13. Database Migrations Added and Static Validation Results
Four additive migrations (`052`–`055`) were created without editing any previously applied migrations (`001`–`051`) and registered in `packages/database/src/catalog.ts`:
- `supabase/migrations/052_amc_policy_and_entitlement_rules.sql` (`amc_plans` & `amc_subscriptions` policy columns/constraints, `amc_policy_audit_logs`)
- `supabase/migrations/053_staff_granular_permissions_and_audit.sql` (`organizations.timezone`, `users.counter_name`, `staff_permission_grants`, `staff_permission_audit_logs`)
- `supabase/migrations/054_offline_customers_provisional_and_rfid_debit.sql` (`customer_offline_reconciliations`, `rfid_cards` Dairy Debit columns, `rfid_card_audit_logs`, `dairy_sales_rate_configs`, `dairy_milk_sales`, `dairy_sales_ledger_journals`, `dairy_sales_ledger_entries`, `ledger_transactions`/`ledger_entries` Dairy Sale constraint extensions)
- `supabase/migrations/055_snf_formula_provenance_and_timestamps.sql` (`snf_formula_configs`, `milk_collections` CLR/temperature, provenance flags, hardware frames/device IDs, SNF formula version, `kiosk_shift_session_id`, `device_captured_at`, `server_received_at`)
- **Static Migration Catalog Validation (`node scripts/migrate.js --validate-only`):** PASSED (`totalEntries: 56`, `activeEntries: 55`, `quarantinedEntries: 1`, `controlPlaneCount: 20`, `tenantOperationalCount: 42`, `diskSqlFilesChecked: 56`).

---

## 14. Complete List of Modified Frontend Files
- **`apps/dfarm-collection-app/`:** `public/sw.js`, `src/types/index.ts`, `src/api/client.ts`, `src/services/biometric-keystore.ts` (new), `src/services/local-storage.ts`, `src/services/sync-engine.ts`, `src/services/CollectionStateMachine.ts`, `src/face-ai/matcher.ts`, `src/hooks/useCamera.ts`, `src/drivers/MilkAnalyzerDriver.ts`, `src/drivers/RfidReaderDriver.ts`, `src/context/HardwareContext.tsx`, `src/components/layout/CollectionHeader.tsx`, `src/components/layout/MachineHealthBar.tsx`, `src/components/workspace/RegisterProvisionalCustomerModal.tsx` (new), `src/components/workspace/CustomerDossierCard.tsx`, `src/components/workspace/CustomerIdentityPanel.tsx`, `src/components/workspace/CustomerLookupModal.tsx`, `src/components/workspace/MeasurementPanel.tsx`, `src/components/workspace/MilkCategoryToggle.tsx`, `src/components/workspace/ReadingCard.tsx`, `src/components/workspace/SaveTransactionButton.tsx`, `src/components/workspace/TransactionSummaryPanel.tsx`, `src/pages/auth/Login.tsx`, `src/pages/customers/CustomerLookup.tsx`, `src/pages/devices/ReconnectWizard.tsx`, `src/pages/sessions/OpenSessionModal.tsx`, `src/pages/settings/SettingsView.tsx`, `src/pages/sync/OfflineQueueView.tsx`
- **`apps/dfarm-dairy-admin/`:** `src/types/index.ts`, `src/api/index.ts`, `src/context/AuthContext.tsx`, `src/components/layout/AdminLayout.tsx`, `src/components/layout/Header.tsx`, `src/pages/collection/MilkCollectionRegister.tsx`, `src/pages/customers/PendingApprovals.tsx`, `src/pages/dashboard/Dashboard.tsx`, `src/pages/profile/DairyProfile.tsx`, `src/pages/rate-charts/RateChartManagement.tsx`, `src/pages/rfid/RfidManagement.tsx`, `src/pages/staff/StaffManagement.tsx`
- **`apps/dfarm-super-admin/`:** `src/types/hardware.ts`, `src/api/client.ts`, `src/features/amc/AmcManagementPage.tsx`, `src/test/dairyManagement.test.ts`

---

## 15. Static Build, Lint & Typecheck Results
In strict compliance with Safety Rules 8, 9, and 10, **only static compilation, bundle builds, linting, and static migration validation were executed**. Zero test suites (`npm test`, `vitest`, `jest`, `node --test`, `db:validate`), browser automation, or live API checks were executed.

1. **Full Monorepo Workspace Build (`npm run build`):** Exit code `0` — `@dfarm/shared-types` (`tsc`), `@dfarm/shared-validation` (`tsc`), `@dfarm/database` (`tsc`), `@dfarm/backend` (`tsc`), `dfarm-collection-app` (`tsc -b && vite build`, 2.12s), `dfarm-customer-app` (`tsc --noEmit`), `dfarm-dairy-admin` (`tsc -b && vite build`, 1.92s), `dfarm-super-admin` (`tsc -b && vite build`, 1.86s).
2. **Post-final-edit Build & Typecheck:** After final Dairy Sales `pricingMode` enum alignment in `dfarm-dairy-admin`, re-ran `npm --workspace=apps/dfarm-dairy-admin run build` (`tsc -b && vite build`, 1.94s, exit `0`) and `npm --workspace=apps/dfarm-customer-app run typecheck` (`tsc --noEmit`, exit `0`).
3. **Static Migration Validation (`node scripts/migrate.js --validate-only`):** Exit code `0` (56 SQL files checked, 55 active + 1 quarantined catalog entry).
4. **Workspace Linters:**
   - `@dfarm/shared-types` (`eslint src --ext .ts`): Exit `0`, 0 errors.
   - `@dfarm/shared-validation` (`eslint src --ext .ts`): Exit `0`, 0 errors.
   - `@dfarm/backend` (`eslint src --ext .ts`): Exit `0`, 0 errors, 5 pre-existing warnings (`no-unused-vars`).
   - `dfarm-collection-app` (`oxlint`): Exit `0`, 0 errors, 255 warnings across 91 files.
   - `dfarm-dairy-admin` (`oxlint`, re-run after final edit): Exit `0`, 0 errors, 99 warnings across 53 files.
   - `dfarm-super-admin` (`oxlint`): Exit `0`, 0 errors, 131 warnings across 77 files.
   - `@dfarm/database` (`eslint src tests --ext .ts,.js`): Reported 1 pre-existing error in untouched `packages/database/src/runner.ts:696` (`no-unsafe-finally`); `packages/database/src/catalog.ts` had 0 lint errors.

---

## 16. Production Safety Confirmation
- No live Render backend, Cloudflare/Supabase production URL, or production PostgreSQL database was called or modified.
- No production migrations were executed (`node scripts/migrate.js --validate-only` runs purely offline against disk SQL & `catalog.ts`).
- Zero `.env`, API secret, Razorpay key, Google Maps key, or credential files were modified.
- Zero database tables, Docker volumes, or user IndexedDB stores were reset or deleted.
- Existing `main` branch was untouched (`git branch` remains isolated on `fix/dfarm-offline-collection-business-flow`).

---

## 17. Remaining Manual Verification Steps for Owner
1. **Apply Additive Migrations (`052`–`055`) to Staging/Local DBs** (control-plane + tenant DBs) when ready to test, then restart backend & frontends locally.
2. **Run Workspace Unit/Integration Tests Locally (Optional/Staging):** E.g., `npm run test` in isolated local test mode when desired (agent intentionally did not run test commands per rules).
3. **Execute All 31 Scenarios in `DFARM_MASTER_OFFLINE_AND_BUSINESS_FLOW_MANUAL_TEST_GUIDE.md`**, paying close attention to:
   - Offline directory full sync, browser close/reopen, and provisional customer registration + conflict reconciliation.
   - WebCrypto encrypted biometrics in DevTools IndexedDB (`dfarm_collection_local_db` -> `face_templates_encrypted` and `dfarm_biometric_keystore_v1`).
   - Dairy Milk Debit RFID issuance, Dairy Sales Rate creation (`FLAT_PER_LITER` / `QUALITY_FORMULA`), and separate sales ledger verification in Postgres.
   - Rate Chart Maker-Checker workflows & staff granular permissions in Dairy Admin.
   - IST 00:00–05:30 boundary shift/date checks and Super Admin AMC lifecycle/grace policy transitions.
