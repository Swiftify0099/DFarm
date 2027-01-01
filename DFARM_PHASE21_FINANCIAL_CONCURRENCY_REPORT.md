# DFarm Phase 21 — Financial Concurrency, Idempotency & Isolation Report

- **Date**: `2027-01-01`
- **Real PostgreSQL 17 Concurrency Verification**: **`BLOCKED`** (no isolated PG17 staging DB available; Docker daemon not running; `.env` points to live Supabase which is strictly off-limits).
- **Offline `pg-mem` Concurrency/Idempotency Tests**: **`TEST VERIFIED`** (note: `pg-mem` does **not** prove true multi-connection PG17 row-lock contention or `SERIALIZABLE`/`READ COMMITTED` race semantics).

## Concurrency & Idempotency Matrix

| Scenario | Code Guard (`SOURCE VERIFIED`) | `pg-mem` Status | Real PG17 Status |
|---|---|---|---|
| Concurrent bill generation (same farmer & date) | `FOR UPDATE` customer & period lock + `bill_status <> 'CANCELLED'` check in `bills.routes.ts` | `TEST VERIFIED` (`Promise.all` → `[201, 409]`) | **`BLOCKED`** |
| Repeated `BillingService.generateBills()` | Upsert + `bill_status <> 'CANCELLED'` + `recoverInstallmentForBillInTransaction` replay check | `TEST VERIFIED` (1 recovered installment, outstanding `₹11,000`) | **`BLOCKED`** |
| Concurrent payout creation / duplicate idempotency | Unique `(organization_id, idempotency_key)` index (`060`) + `PENDING_PAYOUT_RESERVATION_STATUSES` check | `TEST VERIFIED` (`pendingReservedAmount = 125000`, `available = 0`) | **`BLOCKED`** |
| Duplicate feed sale / repayment retry | Unique idempotency key in `feed.routes.ts` / `FeedAccountingService` | `TEST VERIFIED` (`replayRes.status === 200`, single debit) | **`BLOCKED`** |
| Concurrent advance disbursement / recovery / reversal | `FOR UPDATE` on advance, installment, recovery & ledger account + unique `uq_adv_rec_entry_idem` | `TEST VERIFIED` (`advances-066` + 5-farmer suite) | **`BLOCKED`** |
| Concurrent payout reconciliation & duplicate UTR | `FOR UPDATE` on `customer_payouts` + `bill_id` sorted locks + `DUPLICATE_UTR_REFERENCE` check | `TEST VERIFIED` (idempotent replay + duplicate UTR rejected) | **`BLOCKED`** |
| Cross-dairy isolation | Separate tenant DB routing (`getStrictTenantDb`) + `organization_id` filters + RLS policies | `TEST VERIFIED` (`d1`, `five-farmer`, `retail-bulk-068`) | **`BLOCKED`** |
| Center isolation | `centerId` validation on `SettlementCalculationService`, `BatchService`, `AdvanceService` | `TEST VERIFIED` (`CROSS_CENTER_ACCESS_DENIED`) | **`BLOCKED`** |

## Key PG17 Safety Check Verified in Source

- `BatchService.createBatch()` locks `monthly_bills` **without** `LEFT JOIN ... FOR UPDATE` (avoiding PostgreSQL `0A000: FOR UPDATE cannot be applied to the nullable side of an outer join`).
- Parameterized `IN (...)` replaced `ANY($3::text[])` / `ANY($1::uuid[])` in `canonical-accounting.service.ts`, `batch.service.ts`, and `payout.service.ts` for consistent behavior across both PostgreSQL 17 and `pg-mem`.
- Multi-bill locks in `payout.service.ts` sort `billIds` lexicographically before locking to prevent deadlock cycles.

## Required PG17 Concurrency Verification (When Staging Is Available)

Execute parallel multi-connection tests (separate `pg.Client` sessions) against isolated PostgreSQL 17 staging for:
1. Simultaneous `POST /api/v1/bills/generate` for identical `(customer_id, periodStart, periodEnd)`.
2. Simultaneous `createBatch` for the same eligible farmer balance (verify no double reservation).
3. Simultaneous `confirmPayout` with the same UTR on two distinct payouts (verify exactly 1 succeeds).
4. Simultaneous `recoverAdvance` / `reverseManualAdvanceRecovery` on the same advance/recovery ID.
5. Simultaneous `POST /api/v1/feed/sales` with identical idempotency key and low stock.
6. Explicit `SET app.current_org_id` RLS probes on `customer_advance_installments` and `advance_receivable_entries`.
