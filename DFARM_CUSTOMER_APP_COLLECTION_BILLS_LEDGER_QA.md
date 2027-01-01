# DFarm Customer App — Collection, Bills & Ledger QA

**Classification:** `SOURCE VERIFIED` | `TEST VERIFIED (Jest + Backend Canonical Engine)` | `LIVE ANDROID E2E: NOT VERIFIED`

## Data Integrity & Canonical Parity
- Mobile app performs **zero financial recalculation** — consumes canonical backend APIs (`/api/v1/collection/history`, `/api/v1/collection/summary/monthly`, `/api/v1/bills?includeItems=true`, `/api/v1/ledger/entries`, `/api/v1/ledger/summary`).
- Backend parity between `monthly_bills`, `customer_ledger_accounts`, settlement preview, and Customer App APIs remains **100% PASS** (`five-farmer-one-day-reconciliation.test.mjs`, `₹0.00` diff on all 5 synthetic farmers).

## Phase 22 Defects Found & Fixed
1. **Bills Loading / Error / Empty Confusion (`bills.tsx`):** Previously showed `"No bills yet"` empty state during initial load OR when API failed! Added explicit `ActivityIndicator` loading state (`commonLoadingText`) and explicit error + Retry button (`commonLoadErrorMsg` / `dashboardRetryBtn`).
2. **Hardcoded English Breakdown Labels (`bills.tsx`):** Replaced hardcoded `"Opening Balance"`, `"Feed Repayments (Credit)"`, `"Feed Returns (Credit)"`, `"Advance Installment Due"`, `"Previous Settled Payouts"`, and `"Closing Balance"` with localized `en`/`mr`/`kn` keys (`farmerBillsOpeningBal`, `farmerBillsFeedRepayCredit`, `farmerBillsFeedReturnCredit`, `farmerBillsAdvanceInstallment`, `farmerBillsPriorPayouts`, `farmerBillsClosingBal`).
3. **Cross-Session Cache Scoping (`profile/index.tsx`, `ledger.tsx`, `useCollection.ts`):**
   - Scoped `customer-support-ticket` detail query key + invalidation by `session?.dairyId` & `session?.customerId`.
   - Scoped `customer-advances` invalidation key by `session?.dairyId` & `session?.customerId`.
   - Scoped `useCollection.refetchAll()` invalidation strictly to current `dairyId` & `customerId`.
4. **Root Identity Wipe Preserved:** `_layout.tsx` calls `clearSensitiveBusinessQueries(qc)` whenever actor/customer/dairy/center signature changes.

## Verified Status
- `member-home-collection-redesign.test.tsx`: **PASS** (Cow/Buffalo/Morning/Evening split, mixed KG/L non-summation, IST midnight rollover, EN/MR/KN rendering).
- `phase22-optional-face-and-dashboard.test.tsx`: **PASS**.
- Live pull-to-refresh, offline cache restoration, logout/login, and multi-dairy switch on Android hardware: **NOT VERIFIED**.
