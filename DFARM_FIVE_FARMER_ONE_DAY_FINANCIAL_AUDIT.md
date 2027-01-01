# DFarm — Five-Farmer One-Day Financial Audit

- **Repository**: `Swiftify0099/DFarm`
- **Branch**: `fix/category-aware-milk-measurement-parity`
- **Base Commit (`HEAD`)**: `990ed6d3667d35091d644cb1315a4432f0e63bb8` (matches `origin/main` at start of audit)
- **Trial Business Date**: `2027-01-01` (`Asia/Kolkata`)
- **Database Runtime Status**: Automated runtime tests executed against isolated offline `pg-mem` tenants; real PostgreSQL 17 is **not installed** in this environment (`psql`/`postgres` unavailable, `DATABASE_URL` unset).

## Executive Summary

Before remediation, DFarm maintained three divergent financial calculation paths (`POST /api/v1/bills/generate`, `BillingService.generateBills()` / preview, and `SettlementCalculationService.calculateSettlement()`), omitted feed repayment and return credits from billing, lacked scheduled monthly advance installment accounting, allowed missing period dates to default to a full year, mixed UTC/SQL `created_at::date` boundaries, left batch payouts unlinked in `payment_bill_allocations`, and silently dropped Customer App bill line items due to wrong column names.

## Confirmed Defects Found & Fixed

| # | Defect | Severity | Location | Resolution |
|---|---|---|---|---|
| 1 | `FEED_REPAYMENT_CREDIT` and `FEED_RETURN_CREDIT` omitted from billing & settlement | P0 | `bills.routes.ts`, `billing.service.ts`, `settlement-calculation.service.ts` | Unified in `CanonicalFarmerAccountingService` whitelist |
| 2 | Three separate calculation engines drifted in formulas & rounding | P0 | `bills.routes.ts`, `billing.service.ts`, `settlement-calculation.service.ts` | Replaced with single `CanonicalFarmerAccountingService` |
| 3 | Advance disbursement always debited full principal from `CUSTOMER_PAYABLE`; `installment_count` ignored | P0 | `AdvanceService.ts`, `bills.routes.ts`, `billing.service.ts` | Added `INSTALLMENT_SCHEDULE` double-entry receivable model + `customer_advance_installments` & `advance_receivable_entries` (migration `088`); preserved `LEGACY_FULL_PRINCIPAL_DEBIT` |
| 4 | Customer App `GetCustomerBillsUseCase` queried non-existent `mbi.source_type` / `mbi.source_id` and swallowed error returning `items: []` | P0 | `CustomerLedgerUseCases.ts` | Fixed to `mbi.item_type` / `mbi.reference_id` and exposed all canonical fields |
| 5 | `POST /bills/generate` defaulted missing dates to `'2026-01-01'`/`'2026-12-31'` & used collision-prone `billNumber` | P1 | `bills.routes.ts` | Enforced strict `YYYY-MM-DD` validation (400 on missing/invalid) + nonce-suffixed `billNumber` |
| 6 | Inconsistent `created_at::date` / UTC boundary bucketing | P1 | `bills.routes.ts`, `billing.service.ts`, `settlement-calculation.service.ts` | Centralized `resolveDairyTimezone` + `formatDateInTimeZone` (`milk_collections.business_date` for milk) |
| 7 | `BillingCycleType` enum lacked `DAILY` (present in migration `065`) | P1 | `packages/shared-types/src/enums.ts`, `088` | Added `DAILY`, `AdvanceAccountingMode`, `AdvanceInstallmentStatus`, feed/installment ledger types |
| 8 | `BatchService.createBatch()` never populated `payment_bill_allocations` / `linked_bill_id` / `bill_allocations` | P0 | `batch.service.ts` | Deterministic oldest-due-first integer-paise allocation inside batch tx |
| 9 | `reconcileBatch()` fallback UTR collided across items in same batch | P1 | `batch.service.ts` | Changed to per-item `BATCH-UTR-${batchNumber}-${farmerCode || itemId8}` |
| 10 | `confirmPayoutInTransaction()` lacked cross-payout duplicate UTR check; `reversePayoutInTransaction()` did not restore `monthly_bills` | P0 | `payout.service.ts` | Added `DUPLICATE_UTR_REFERENCE` conflict check, integer-paise math, and atomic bill restoration |
| 11 | `BillingService.generateBills()` did not exclude `CANCELLED` bills from existing-bill check or period totals | P1 | `billing.service.ts` | Added `bill_status <> 'CANCELLED'` filter |
| 12 | `customer_deductions` SQL referenced non-existent `ledger_transaction_id` / `status` (caught by tests) | P0 | `canonical-accounting.service.ts` | Removed non-existent columns; deduplicates by `deductionRefIdsInLedger` |
| 13 | Migration `088` `chk_ledger_ref_entity` initially omitted `RETAIL_MILK_PAYMENT` and `RETAIL_MILK_RETURN` (caught by `retail-bulk-068`) | P0 | `088_canonical_billing_and_advance_installments.sql` | Restored both values; `retail-bulk-068` passes 5/5 |
| 14 | `status = ANY($3::text[])` and `id = ANY($1::uuid[])` returned 0 rows under `pg-mem` (caught by 5-farmer test) | P1 | `canonical-accounting.service.ts`, `batch.service.ts`, `payout.service.ts` | Converted to parameterized `IN (...)` for PG17 + `pg-mem` parity |
| 15 | Customer App `normalizeLedgerEntry` mislabeled non-milk credits as `MILK_CREDIT` & omitted canonical bill fields | P1 | `apps/dfarm-customer-app/src/utils/normalizers.ts`, `bills.tsx`, `types/bills.ts` | Mapped `ADVANCE_INSTALLMENT_DEBIT` & non-milk credits accurately; rendered negative `amountDueToDairy` & full breakdown |
| 16 | Dairy Admin `PaymentRegister.tsx` did not invalidate `dairyBills`, `dairyBillDetail`, or `ledgerEntries` after settlement | P2 | `apps/dfarm-dairy-admin/src/pages/payments/PaymentRegister.tsx` | Added query invalidation keys |

## Git Safety Compliance

No `git reset`, `git clean`, `git stash`, branch checkout, `rebase`, `merge`, `commit`, `push`, deployment, or live database mutation was executed. All changes remain uncommitted in the working tree on top of `990ed6d3667d35091d644cb1315a4432f0e63bb8`.
