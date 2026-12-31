# DFarm Customer Mobile App — Form Validation & Input Handling Report

> **Run ID**: `P2-CUSTOMER-20261231-1930` | Cross-referenced with Prompt 1 `CUSTOMER_APP_FORM_FIELD_INVENTORY.md`. Live submission of mutations was **blocked** (`DFARM_QA_ALLOW_LIVE_WRITES=false`); validation behavior below is verified from source code + passing Jest unit tests (`tsc --noEmit` PASS).

## 1. Summary of Confirmed & Baseline Validation Defects

| Module / Form | Func ID | Defect | Risk / Behavior |
|---|---|---|---|
| `DairyStoreMobileView` (Add/Edit, Price, Stock) | `CM-STAFF-MOD-009` | Empty `sku` allowed; `Number('') === 0` passes `>= 0` on `newPrice` & `stockQty`; no negative/NaN checks on `openingStock`/`lowThreshold` | Silent zero-price / zero-stock corruption (`BUG-P2-016`) |
| `StockInventoryModuleView` (8 tabs) | `CM-STAFF-MOD-008` | `Number(prodMinStock) \|\| 10` silently replaces explicit `0` with `10`; no negative/NaN checks on `initialStock`, `discountAmount`, `paidAmount`, `taxRatePercent`; no `saleQty <= currentStock` or `retQty <= sale.quantity` check | Wrong reorder alerts & oversell/over-return attempts (`BUG-P2-021`) |
| `MilkCollectionModuleView` (Intake & Adjust) | `CM-STAFF-MOD-001` | `intakeAttemptKey` rotates on every keystroke; duplicate packet signature check skipped on `MANUAL_OVERRIDE`; blank `adjustReason` silently submits `'Weight correction'`; stale reason kept on row switch | Audit trail pollution & weak double-tap dedup (`BUG-P2-023`) |
| `FarmersModuleView` (Edit / Approve / Suspend) | `CM-STAFF-MOD-002` | Empty milk category toggles silently push `'COW'`; blank suspend reason substitutes `'Suspended by dairy staff'`; `customCode`/`editName` lack client checks; no confirm modal on Edit | Accidental `COW` classification |
| `BillingPaymentsModuleView` | `CM-STAFF-MOD-004` | No `YYYY-MM-DD` / `periodStart <= periodEnd` validation; `payIdempKey` rotates only on `payAmount` edit; hidden `selectedPayeeId \|\| billCustomer?.id` coupling | Wrong payee / invalid billing dates |
| `AdvancesModuleView` | `CM-STAFF-MOD-005` | Missing idempotency keys across all 5 mutations; no confirm modal on `DISBURSE`/`RECOVER`; stale `actionReason`/`actionRef` | Duplicate disbursement risk |
| `LedgerModuleView` | `CM-STAFF-MOD-006` | `adjMutation` lacks `idempotencyKey`; submit button stays enabled when empty; `cbIdempKey` rotates only on `cbAmount` | Duplicate adjustment risk |
| `BonusModuleView` | `CM-STAFF-MOD-007` | Hardcoded FY `'2025-26'` / dates; no date/FY validation; `CALC`/`SUBMIT` not status-gated; no `idempotencyKey` | Stale FY submissions |
| `RetailDispatchModuleView` | `CM-STAFF-MOD-010` | Optional `retailRate`/`bulkRate` lack `isFinite`/`> 0`; `payRetailMutation` lacks confirm modal & `idempotencyKey` | NaN/invalid pricing |
| `RateChartsModuleView` | `CM-STAFF-MOD-011` | `FORMULA` omits `Number.isFinite` on factors/floors; `MANUAL` slices editable grid to 40 rows; no OCR file size cap | Truncated edits / OOM risk (`BUG-P2-022`) |
| `ReportsHubView` | `CM-STAFF-MOD-012` | No `YYYY-MM-DD` / `fromDate <= toDate` check | Server rejects bad dates late |
| `EkomilkCalibrationSection` | `CM-HW-002` | No passcode length/format validation; `After Value` omits `decimal-pad`; passcodes not cleared on error/unmount | UX / residual sensitive input (`BUG-P2-024`) |
| `Buyer Subscriptions` | `CM-BUYER-SUB-002` | Free-text `YYYY-MM-DD` inputs; product picker truncated `.slice(0, 12)` | Typos & hidden SKUs |
| `Buyer Checkout` | `CM-BUYER-CHK-001` | `buildIdempotencyKey()` uses `Math.random()` | Non-CSPRNG key |

## 2. Live Read-Only Validation Probe Verified
- `GET /api/v1/staff/invitations/validate` (missing token) → **`HTTP 400`** `{success, code: "MISSING_TOKEN", error}` (clean server rejection).
- `GET /api/v1/dairies/nearby` (missing `lat`/`lng`) → **`HTTP 200`** (graceful fallback list, no crash).

*(Runtime keyboard-type, max-length, paste, and server `422` validation UI checks queued for Prompt 3 on local/staging backend.)*
