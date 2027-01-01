# DFarm Phase 23.2 — Payment Capture vs. Expiry Race Fix (R1)

- **Date**: `2027-01-01`
- **Repository**: `Swiftify0099/DFarm`
- **Branch**: `fix/category-aware-milk-measurement-parity`
- **HEAD**: `e7c3dafa73f92ee8e1268fba6997045504767cb3`
- **Status**: **`SOURCE VERIFIED` / `TEST VERIFIED` (offline `pg-mem`)** · **Real PG17 Locking & Live Gateway Sandbox: `BLOCKED`**

## Root Cause (R1 — HIGH)

1. `releaseExpiredReservationsOnce()` selected candidate `seller_order_id` rows with `status = 'RESERVED' AND expires_at IS NOT NULL AND expires_at <= NOW()`, then called `releaseOrderReservationsIdempotent()` outside any shared transaction.
2. `releaseOrderReservationsIdempotent()` selected and updated `status IN ('RESERVED', 'COMMITTED')`, so if a `CAPTURED` webhook committed between the scheduler's `SELECT` and `UPDATE`, the scheduler flipped `COMMITTED → RELEASED` and restored stock (`4 → 5`) on a `PLACED`/`PAID` order.
3. `BuyerPaymentService.processVerifiedWebhook()` previously read `buyer_checkouts` and `buyer_seller_orders` *outside* `db.withTransaction()` with no `FOR UPDATE` locking, leaving the opposite race window open (expiry committing after the pre-tx read and before the `CAPTURED` tx).
4. Under concurrent duplicate webhook delivery in `pg-mem`, `INSERT ... ON CONFLICT (provider, event_id) DO NOTHING RETURNING id` returned the existing conflicting row instead of 0 rows.

## Reservation Lifecycle (Existing Schema `086` — No New Enum States Invented)

- `RESERVED`: Initial state for `ONLINE` checkouts awaiting payment (`expires_at = NOW() + 15 min`, `committed_at = NULL`). Stock is already deducted at checkout creation.
- `COMMITTED`: Initial state for `COD` checkouts, and transitioned from `RESERVED` when `CAPTURED` succeeds (`expires_at = NULL`, `committed_at = COALESCE(committed_at, NOW())`). May only be released on explicit lifecycle cancellation/rejection (`CANCELLED`/`REJECTED`), **never** by the expiry scheduler.
- `RELEASED`: Released via cancellation, rejection, or unpaid expiry.
- `EXPIRED`: Retained in schema `chk_bir_status` (existing enum preserved; expiry transitions to `RELEASED` for parity with existing tests).

## Implemented Protocol

### Canonical Deadlock-Free Lock Order

All three state-transition paths acquire row locks (`SELECT ... FOR UPDATE`) inside `db.withTransaction(...)` in the exact same order:
1. `buyer_checkouts` (`WHERE id = $1 FOR UPDATE`)
2. `buyer_payment_transactions` (`WHERE checkout_id = $1 ORDER BY id ASC FOR UPDATE` or `WHERE id = $1 FOR UPDATE`)
3. `buyer_seller_orders` (`WHERE checkout_id = $1 ORDER BY id ASC FOR UPDATE`)
4. `buyer_inventory_reservations` (`WHERE seller_order_id = $1 ORDER BY id ASC FOR UPDATE`)

*(Note: `FOR UPDATE` runs natively on PostgreSQL 17; `PostgresPool.normalizePgMemSql()` strips it in `pg-mem`, where `acquireMemDbMutex()` serializes test transactions.)*

### `BuyerOrderService.releaseExpiredReservationsOnce()` & `claimAndStageOrderReservationReleasesTx()`

- Candidate discovery `SELECT DISTINCT seller_order_id ... WHERE status = 'RESERVED' AND expires_at IS NOT NULL AND expires_at <= NOW()` is **non-authoritative**.
- Each candidate runs inside its own `db.withTransaction(...)`, locks the checkout/tx/orders/reservations, and rechecks:
  - `order_status === 'PENDING_PAYMENT'`
  - `order.payment_status` not in `PAID`, `COD_COLLECTED`, `REFUND_PENDING`, `PARTIALLY_REFUNDED`, `REFUNDED`
  - `checkout.payment_status !== 'PAID'` and no payment transaction has `status === 'PAID'`
  - Reservation strictly matches `status = 'RESERVED' AND expires_at IS NOT NULL AND expires_at <= NOW()` (`allowedStatuses: ['RESERVED']`, `requireExpired: true`, `requireUnpaidPendingOrder: true`).
- `COMMITTED` reservations are **never** eligible for expiry release.
- Conditional `UPDATE` repeats `WHERE id = $1 AND status = 'RESERVED' AND expires_at IS NOT NULL AND expires_at <= NOW()`.
- If invalidated by a concurrent `CAPTURED` webhook, the sweep skips cleanly (`expiredOrders = 0`, `skippedOrders += 1`), leaves order `PLACED`/`PAID`, reservation `COMMITTED`, and stock untouched.

### `BuyerPaymentService.processVerifiedWebhook()`

- Explicit row ID check on `INSERT INTO buyer_webhook_events (id, ...) ... ON CONFLICT (provider, event_id) DO NOTHING RETURNING id` (`rows.length === 0 || rows[0].id !== newEventRowId`) fixes `pg-mem`'s conflict-return bug and preserves PG17 semantics.
- All checks and updates run inside `db.withTransaction(...)` under the canonical lock order.
- On `CAPTURED`:
  - `tx.status === 'PAID'` → `ALREADY_PAID` (no duplicate commit or notification).
  - `tx.status IN ('REFUND_PENDING', 'REFUNDED')` → `LATE_PAYMENT_NEEDS_REFUND`.
  - If checkout is `CANCELLED`, any order is `CANCELLED`/`REJECTED`, or **any** reservation is `RELEASED`/`EXPIRED` → refuses to confirm unavailable stock, marks `buyer_webhook_events.processing_status = 'LATE_AFTER_EXPIRY'`, sets `tx.status = 'REFUND_PENDING'`, emits deduplicated `PLATFORM_ADMIN` alert after commit, returns `LATE_PAYMENT_NEEDS_REFUND`.
  - Otherwise transitions tx/alloc/checkout/orders to `PAID`/`PLACED` and `RESERVED` reservations to `COMMITTED` (`expires_at = NULL`), then verifies inside the same transaction that zero non-`COMMITTED` reservations remain.
- On `FAILED`:
  - If `tx`, `checkout`, or any order is `PAID` → `IGNORED_AFTER_PAID`.
  - If checkout/all orders are `CANCELLED`/`REJECTED` or `tx.status === 'REFUND_PENDING'` → `IGNORED_AFTER_CANCEL`.
  - Otherwise updates only non-`PAID`, non-cancelled rows.
- Notifications emit strictly after transaction commit.

## Verification

| Check | Result | Classification |
|---|---|---|
| Ordering A: scheduler pauses after candidate select → `CAPTURED` commits → scheduler resumes | `expiredOrders = 0`, `skippedOrders >= 1`, `order = PLACED/PAID`, `reservation = COMMITTED (expires_at = NULL)`, stock `4.000`, `0` `STOCK_IN`, `0` compensation jobs | **`TEST VERIFIED`** (`pg-mem`, `phase23-2` Test 1 & `phase23-1` Test 6) |
| Ordering B: scheduler expires first → late `CAPTURED` arrives | `LATE_PAYMENT_NEEDS_REFUND`, `tx = REFUND_PENDING`, `order = CANCELLED` (not `PAID`), `reservation = RELEASED`, stock `5.000`, `1` `STOCK_IN` | **`TEST VERIFIED`** (`pg-mem`, `phase23-2` Test 1) |
| `FAILED` vs expiry (both orderings) | `FAILED` + expired releases cleanly (`CANCELLED`/`FAILED`, stock `5.000`); delayed `FAILED` after expiry returns `IGNORED_AFTER_CANCEL` | **`TEST VERIFIED`** (`pg-mem`, `phase23-2` Test 2) |
| Duplicate `CAPTURED` & `FAILED` (same concurrent `eventId` & distinct `eventId`) | `['CAPTURED', 'DUPLICATE_IGNORED']`, distinct `CAPTURED` → `ALREADY_PAID`, `['DUPLICATE_IGNORED', 'FAILED']`, `1` `PAYMENT_CONFIRMED` notif | **`TEST VERIFIED`** (`pg-mem`, `phase23-2` Test 4) |
| Physical PostgreSQL 17 row-lock contention (`FOR UPDATE`) | Not runnable locally (no PG17/Docker installed; live Supabase excluded) | **`BLOCKED`** |
| Real payment gateway sandbox webhooks | No SDK or `BUYER_PAYMENT_PROVIDER` / `BUYER_PAYMENT_WEBHOOK_SECRET` configured | **`BLOCKED`** |
