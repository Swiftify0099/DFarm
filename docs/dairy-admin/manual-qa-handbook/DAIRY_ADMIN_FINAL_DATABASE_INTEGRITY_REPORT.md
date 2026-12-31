# DFarm Dairy Admin — Final Database Integrity Report

**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Actual HEAD:** `4e442b222145177eef9f2469b0224e90670b41c0` (+ uncommitted local fixes)  
**Safety Statement:** **0 live Supabase writes / 0 production migrations executed.** All database checks ran via `migrate.js --validate-only` and isolated local `pg-mem` fixtures.

---

## Key Verification Results

- **Migration Manifest Validation:** `node scripts/migrate.js --validate-only` → **`EXIT 0` PASS** (`85` manifest = `84` active + `1` quarantined; `29` control-plane, `65` tenant-operational).
- **Cross-Dairy & Center Isolation (`pg-mem`):** **PASS** across `prompt4-security-audit`, `phase4-4-2-center-isolation`, `phase4-5-security-remediation`, `phase4-5-support-center-assignment-authority`, and `milk-buyer-identity-and-auth`.
- **Financial Ledger Integrity:**
  - `DA-BUG-015` (COD Cash Book Mirror): Exactly 1 `INFLOW` on confirm, 0 duplicates on retry (both Cash Book & `audit_logs`), durable `buyer_notification_outbox` `PENDING`→`SYNCED` recovery, net `₹0` reversal on cancel/reject/refund.
  - `DA-BUG-026` (Payroll Cash Book Mirror): `FOR UPDATE` lock on `employee_payslips`, strictly 1 `OUTFLOW` per paid finalized payslip, `409` on draft/calculated/approved or duplicate payout, `payroll_audit_logs` (`SALARY_DISBURSED`).
  - `DA-BUG-027` (₹800 Advance Recovery Mismatch): Fixed SQL `CURRENT_DATE` → explicit Dairy-timezone `YYYY-MM-DD` string in `AdvanceService.ts` and `RetailAndBulkMilkSalesService.ts`; `totalCashIn = 1400` verified.
  - `payments.routes.ts` (`P4`): Fixed SQL `NOW()` / `new Date()` → `getServerNow()`, aligning `customer_payouts.created_at` with `reports.routes.ts` settlement date filters (`audit-problems-1-to-4.test.mjs` 5/5 PASS).
- **Legacy Schema Compatibility (`DA-BUG-029`):** `RateService.getActiveRateVersion()` handles pre-059 tenant databases missing `axes_mode` (and minimal legacy schemas) cleanly (`rate-chart-schema-42703.test.mjs` 4/4 PASS). `dairy-directory-schema-42703.test.mjs` 8/8 PASS.
- **Duplicate Farmer Prevention (`DA-BUG-032`):** `004_customer_identity.sql:27` enforces `UNIQUE (organization_id, normalized_mobile_number)`. Concurrent `Promise.all` registration produces strictly **1** DB row (`dairy-admin-final-remediation.test.mjs` #4 PASS).
- **Pool Deadlock Prevention:** Removed nested `resolveDairyTimezone()` calls inside open `withTenantTransaction` callbacks (`AdvanceService.ts`, `RetailAndBulkMilkSalesService.ts`, `payroll.service.ts`).

## Remaining Live DB Limitations

- Live PostgreSQL execution of `ON CONFLICT DO NOTHING` + `FOR UPDATE` row locking under multi-connection concurrency has NOT yet been executed on staging PostgreSQL (only `pg-mem`).
- `d4-offline-outbox-sync.test.mjs` timed out silently at 60s in isolated `pg-mem` (while `phase5-offline-outbox-idempotency.test.mjs` 5/5 and `offline-sync-provisional-rfid-ledger.test.mjs` 4/4 passed).
