# DFarm Dairy Admin — Financial & Cash Book Reconciliation Report

**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **HEAD:** `4e442b222145177eef9f2469b0224e90670b41c0` (+ uncommitted local fixes)  
**Safety Statement:** Synthetic `pg-mem` transactions only. Zero live bank/UPI/payout/salary transfers and zero writes to remote Supabase.

---

## Executive Summary

All three confirmed P0/P1 Cash & Bank Book financial reconciliation bugs (`DA-BUG-015`, `DA-BUG-026`, `DA-BUG-027`) **plus** the related `RetailAndBulkMilkSalesService` `CURRENT_DATE` bug and `payments.routes.ts` `getServerNow()` timestamp mismatch are **FIXED AND VERIFIED** in isolated `pg-mem` end-to-end integration tests.

| Bug ID | Workflow | Root Cause | Fix Applied | Idempotency / Reversal | Verification Suite | Status |
|---|---|---|---|---|---|---|
| `DA-BUG-015` | Buyer COD Collection → Tenant Cash Book (`dairy_cash_bank_entries`) | `confirmCodCollection()` updated only Central `buyer_seller_orders` and never mirrored cash inflow into Tenant DB. Also needed dedupe guard so retry skips duplicate `audit_logs`. | Added `mirrorDairyOrderCodToTenantCashBook()`, `mirrorDairyOrderCodReversalToTenantCashBook()`, `reconcilePendingCodCashBookMirrors()` in `BuyerOrderService.ts`; wired cancellation/rejection & `BuyerPaymentService.ts` refund reversals. Durable retry tracked via Central `buyer_notification_outbox` (`PENDING` → `SYNCED`). | Pre-insert lookup + `ON CONFLICT (organization_id, idempotency_key) DO NOTHING` (`BUYER-ORDER-COD-<orderId>`, `BUYER-ORDER-REFUND-<refundId>`). Cancel nets to `₹0`. | `dairy-admin-final-remediation.test.mjs` #2 + `prompt5-orders-payments-subscriptions.test.mjs` (3/3) | **`FIXED AND VERIFIED`** |
| `DA-BUG-026` | Payroll Salary Disbursement → Tenant Cash Book | `recordSalaryPayment()` wrote `employee_salary_payments` without creating a corresponding `OUTFLOW` row in `dairy_cash_bank_entries` or `payroll_audit_logs`. | In `payroll.service.ts`: validate positive `paymentAmount`, resolve Dairy timezone **before** transaction (avoiding pool deadlock), lock `employee_payslips` `FOR UPDATE OF ps`, reject non-`FINALIZED`/already-`PAID` (`409`), atomically insert 1 `OUTFLOW` (`EMPLOYEE_SALARY_PAYMENT`) + `payroll_audit_logs` (`SALARY_DISBURSED`). | `idempotency_key = 'EMP-SALARY-PAY-' + payslipId` with `ON CONFLICT DO NOTHING`. Duplicate payment blocked `409`. Draft/Calculated/Approved cannot disburse. | `dairy-admin-final-remediation.test.mjs` #3 + `d2-employee-hr-payroll.test.mjs` (5/5) | **`FIXED AND VERIFIED`** |
| `DA-BUG-027` | ₹800 Manual Advance Recovery missing (`totalCashIn`: expected `1400`, actual `600`) | `AdvanceService.ts` (`recordRecovery`, `reverseRecovery`) inserted raw SQL `CURRENT_DATE`. In `pg-mem`, `CURRENT_DATE` evaluated to a non-midnight timestamp (`2026-12-31T08:56:32Z`), silently failing `entry_date <= '2026-12-31'::date` (and in Postgres uses UTC instead of Dairy IST timezone). | Replaced SQL `CURRENT_DATE` with explicit `YYYY-MM-DD` string formatted in Dairy timezone queried from active `tx` connection (`SELECT timezone FROM organizations...`). Same fix applied to 3 `CURRENT_DATE` inserts in `RetailAndBulkMilkSalesService.ts`. | Advance recovery counted strictly once (`totalCashIn = 1400`). Reversal posts compensating outflow atomically. | `unified-dairy-operations.test.mjs` (6/6) + `advances-066-lifecycle-reversal-auth.test.mjs` (6/6) + `retail-bulk-068-sales-dispatch.test.mjs` (5/5) | **`FIXED AND VERIFIED`** |
| Related (`P4`) | Single Farmer Payout → P&L `farmerPayoutsSettled` | `payments.routes.ts` used raw SQL `NOW()` / `new Date()` instead of `getServerNow()`, drifting outside `withTestClock` date filters. | Switched `payments.routes.ts` timestamp parameters to `getServerNow()`. | Idempotency key preserved; partial payout `₹400` appears under settlements and is NOT double-counted in direct/opEx costs. | `audit-problems-1-to-4.test.mjs` (5/5) | **`FIXED AND VERIFIED`** |

---

## Cross-Database Safety Pattern (`DA-BUG-015`)

Because Central DB (`buyer_seller_orders`, `buyer_notification_outbox`) and Tenant DB (`dairy_cash_bank_entries`, `audit_logs`) are independent PostgreSQL connections, a single SQL transaction cannot span both atomically:
1. Central DB commits `payment_status = 'COD_COLLECTED'`.
2. `mirrorDairyOrderCodToTenantCashBook()` checks tenant `users` actor FK, checks existing `idempotency_key`, inserts `INFLOW` (`ON CONFLICT DO NOTHING`), logs `BUYER_ORDER_COD_MIRRORED` only when `newlyCreated === true`, and marks `buyer_notification_outbox` (`dedupe_key = 'cod-cashbook-sync:<orderId>'`) as `SYNCED`.
3. On transient tenant DB outage, the outbox row is persisted as `PENDING` (never silently lost). Retrying `confirmCodCollection()` or running `reconcilePendingCodCashBookMirrors()` replays idempotently until `SYNCED`.
4. Test verified outage simulation → `PENDING` → replay → `SYNCED` with strictly 1 Cash Book row and 1 audit row.

---

## Transaction Pool Deadlock Safeguard

Never invoke `resolveDairyTimezone()` inside a `withTenantTransaction` callback (`tx`). Query `SELECT timezone FROM organizations WHERE id = $1 LIMIT 1` directly on `tx` (used in `AdvanceService.ts` & `RetailAndBulkMilkSalesService.ts`), or call `resolveDairyTimezone()` **before** opening the transaction (used in `payroll.service.ts`).

---

## Remaining Reconciliation / Accounting Verification Needed on Staging

- Live multi-connection Postgres test against real PostgreSQL (not `pg-mem`) confirming `ON CONFLICT DO NOTHING` and `FOR UPDATE` row locks under concurrent HTTP load.
- Verify operational cron/scheduler invokes `reconcilePendingCodCashBookMirrors()` periodically in production deployment.
- Human tester execution of `MOD-17`, `MOD-20`, `MOD-21`, `MOD-22`, `MOD-25`, and `MOD-29` CSV manual cases remains `NOT RUN`.
