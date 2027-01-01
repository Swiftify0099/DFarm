# DFarm Phase 21 — Customer App & Dairy Admin Visual QA Report

- **Date**: `2027-01-01`
- **Live Browser E2E (Dairy Admin)**: **`NOT VERIFIED`**
- **Live Android Device/Emulator E2E (Customer App)**: **`NOT VERIFIED`**
- **Static Typecheck / Production Build Verification**: **`RUNTIME VERIFIED`** (build-time compilation)
- **API Payload & Normalizer Parity Verification**: **`SOURCE VERIFIED`** + **`TEST VERIFIED`**

## Why Visual QA Is Marked `NOT VERIFIED`

| Surface | Environment Check | Reason Not Run |
|---|---|---|
| Android Customer App (`dfarm-customer-app`) | `adb devices` returned **0 attached devices / emulators** | No Android emulator or physical device connected |
| Dairy Admin Web (`dfarm-dairy-admin`) | `.env` points to live Supabase (`fecxjzwookyirqbptsqg.supabase.co`), no isolated staging backend/DB/credentials configured | Forbidden to run live UI financial writes/logins against production Supabase |

## What Was Verified

| Check | Classification | Evidence |
|---|---|---|
| `dfarm-customer-app` TypeScript (`npm run typecheck --workspace=apps/dfarm-customer-app`) | `RUNTIME VERIFIED` (compile) | Exit code 0 (`CUSTOMER_APP_TSC_OK`) |
| `dfarm-dairy-admin` production build (`npm run build --workspace=apps/dfarm-dairy-admin`) | `RUNTIME VERIFIED` (compile/bundle) | Exit code 0 (`DAIRY_ADMIN_BUILD_OK`, `vite build` 2.33s) |
| Backend API `GET /api/v1/bills` (with `items`) and `GET /api/v1/ledger/accounts/:id` parity vs `monthly_bills` & `customer_ledger_accounts` | `TEST VERIFIED` | `₹0.00` variance across all 5 QA farmers (`five-farmer-one-day-reconciliation.test.mjs`) |
| `apps/dfarm-customer-app/src/utils/normalizers.ts` (`ADVANCE_INSTALLMENT_DEBIT`, non-milk credits, `openingBalance`, `closingBalance`, `feedRepaymentCredits`, `feedReturnCredits`, `feedNetDebit`, `advanceInstallmentDebit`, `settledPayoutsAmount`, `pendingPayoutReservations`, `amountDueToDairy`, `clrDensity`) | `SOURCE VERIFIED` | Inspected diff & verified `tsc --noEmit` |
| `apps/dfarm-customer-app/src/app/(main)/bills.tsx` (negative `Due to Dairy` display, breakdown rows, CLR density) | `SOURCE VERIFIED` | Inspected diff & verified `tsc --noEmit` |
| `apps/dfarm-dairy-admin/src/pages/billing/BillingManagement.tsx` & `utils/billing.ts` | `SOURCE VERIFIED` | Inspected diff & Vite build |
| `apps/dfarm-dairy-admin/src/pages/payments/PaymentRegister.tsx` cache invalidation (`dairyBills`, `dairyBillDetail`, `ledgerEntries`) | `SOURCE VERIFIED` | Inspected diff & Vite build |
| Live loading / empty / error / retry / success visual states on browser & Android | **`NOT VERIFIED`** | Requires staging server + browser / Android device |
| 5-way live UI comparison (API, `monthly_bills`, `customer_ledger_accounts`, Payment Register screen, Customer App screen) | **`NOT VERIFIED`** | Backend 4-way API/DB parity is `TEST VERIFIED`; live rendered UI screens remain unverified |
