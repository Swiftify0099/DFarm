# DFarm Phase 23.3 — Real PostgreSQL 17 Concurrency & Independent Audit Results

- **Date**: `2027-01-01`
- **Real PostgreSQL 17 Multi-Connection Concurrency**: **`BLOCKED`** (no isolated PG17 instance; `com.docker.service` stopped/requires elevation; live Supabase excluded)
- **Independent Source Review (R1–R6)**: **`SOURCE VERIFIED`**
- **Offline `pg-mem` Barrier-Synchronized Concurrency Rerun**: **`TEST VERIFIED`** (`phase23-2` `12/12`, `phase23-1` `7/7`, `phase23` `2/2`, `prompt5` `3/3`, exit `0`)

## Independent Phase 23.2 Source Review Findings

| Area | Independent Finding | Classification |
|---|---|---|
| **R1 Lock Ordering** | `BuyerPaymentService.processVerifiedWebhook()`, `BuyerOrderService.releaseExpiredReservationsOnce()`, `BuyerOrderService.transitionOrderStatus()`, and `BuyerOrderService.releaseOrderReservationsIdempotent()` all lock `buyer_checkouts` first, then `buyer_payment_transactions`, then `buyer_seller_orders ORDER BY id ASC`, then `buyer_inventory_reservations ORDER BY id ASC`. Deadlock-free across payment/expiry/cancel paths. | **`SOURCE VERIFIED`** |
| **R1 Stale Expiry Guard** | `releaseExpiredReservationsOnce()` rechecks `order_status = 'PENDING_PAYMENT'`, non-paid `payment_status`, non-paid checkout/tx, and `status = 'RESERVED' AND expires_at IS NOT NULL AND expires_at <= NOW()` inside the locked transaction. `COMMITTED` reservations cannot expire. | **`SOURCE VERIFIED`** |
| **R1 Late `CAPTURED` Guard** | If checkout/any order is `CANCELLED`/`REJECTED` or any reservation is `RELEASED`/`EXPIRED`, `CAPTURED` refuses confirmation, sets `buyer_payment_transactions.status = 'REFUND_PENDING'`, marks webhook event `LATE_AFTER_EXPIRY`, and returns `LATE_PAYMENT_NEEDS_REFUND`. | **`SOURCE VERIFIED`** |
| **R2–R4 Durability & Idempotency** | `buyer_stock_compensation_jobs` staged atomically inside the same control-plane tx as reservation claim; `DAIRY_STORE` executes strictly post-commit and keeps `PENDING` on any failure; `DFARM_STORE` commits claim + restore + movement + job `COMPLETED` atomically via `SAVEPOINT`. Explicit UUID match mitigates `pg-mem` `ON CONFLICT DO NOTHING RETURNING` quirk and stays PG17-safe. | **`SOURCE VERIFIED`** |
| **R5 Routing Parity** | `validateOwnershipScope()` + DB `chk_bscj_org_scope` prevent cross-DB routing (`DAIRY_STORE` requires non-null `organizationId` and strict tenant DB; `DFARM_STORE` requires `null` `organizationId` and control-plane DB). | **`SOURCE VERIFIED`** |
| **R6 `pg-mem` Isolation** | `db.backup()` / `backup.restore()`, `acquireMemDbMutex()`, and savepoint emulation are strictly inside `if (canFallbackToMem)`. Production PG17 path (`BEGIN`/`COMMIT`/`ROLLBACK`) is untouched. | **`SOURCE VERIFIED`** |
| **Minor Audit Observation (Non-Blocking)** | In `BuyerOrderService.placeCheckout()`, `dairyStoreItems` and `centralStoreItems` are locked via `FOR UPDATE` in normalized cart order rather than sorted by `productId`. Under real PG17, two concurrent checkouts containing `[A, B]` and `[B, A]` could trigger a transient `40P01` deadlock (safely rolled back with no corruption). Recommended low-risk follow-up: sort by `productId` before the lock loop. *(Not edited in Phase 23.3 per instruction not to rewrite working Phase 23.2 code.)* | **`SOURCE VERIFIED` (Note)** |

## Real PG17 Multi-Connection Test Matrix (Section 5)

| Scenario | Offline `pg-mem` Result | Real PG17 (2+ Connections) |
|---|---|---|
| `CAPTURED` webhook vs expiry scheduler (scheduler pauses → `CAPTURED` commits → scheduler resumes) | **PASS** (`phase23-2` Test 1, `phase23-1` Test 6: `PLACED`/`PAID`, `COMMITTED`, stock `4.000`, `0` `STOCK_IN`) | **`BLOCKED`** |
| Reverse ordering (scheduler releases → late `CAPTURED` arrives → `REFUND_PENDING`, not confirmed) | **PASS** (`phase23-2` Test 1: `LATE_PAYMENT_NEEDS_REFUND`, `REFUND_PENDING`, `CANCELLED`, `RELEASED`, stock `5.000`) | **`BLOCKED`** |
| `FAILED` vs expiry (both orderings) & two concurrent expiry workers | **PASS** (`phase23-2` Tests 2–3) | **`BLOCKED`** |
| Real `SELECT ... FOR UPDATE` blocking & deadlock freedom across two `pg.PoolClient` sessions | N/A (`pg-mem` strips `FOR UPDATE`) | **`BLOCKED`** |
| Real `23505` unique index enforcement & `pg_try_advisory_lock(770106)` | `pg-mem` `23505` verified (`phase23-2` Test 6); advisory lock skipped on `pg-mem` | **`BLOCKED`** |
| Real RLS policy isolation (`service_role` vs `anon`/`authenticated` & tenant session `current_app_org_id()`) | Not enforced by `pg-mem` | **`BLOCKED`** |

## Exact Requirements to Unblock Real PG17 Verification

1. Start Docker Desktop Service (`com.docker.service`) with Administrator privileges — OR provision an isolated PostgreSQL 17 staging database (never live Supabase).
2. Run migrations `001–089` (`CONTROL_PLANE`) on staging central DB and `001–090` (`TENANT_OPERATIONAL`) on two isolated staging tenant DBs after running the read-only preflight queries in `DFARM_PHASE23_3_MIGRATION_089_090_PG17.md`.
3. Execute `phase23-2`, `phase23-1`, `phase23`, and `prompt5` with `REQUIRE_REAL_POSTGRES=1` and staging `DATABASE_URL` / `CENTRAL_DATABASE_URL` pointing strictly to the isolated PG17 host.
