# DFarm Phase 23.4 — Database Migration Compatibility

- **Date**: `2027-01-01`
- **Repository**: `Swiftify0099/DFarm`
- **HEAD**: `71e2f29f` (`origin/main`)
- **Classification**: **`SOURCE VERIFIED`** (manifest & SQL schema audit); real PostgreSQL 17 runtime / live DB migration state **`BLOCKED`** (Docker Desktop engine stopped, no local `psql`/`postgres`, live Supabase explicitly untouched per Phase 23.4 rule `"Do not use live production database."`).

## Migration Manifest Verification (`packages/database/src/catalog.ts`)

Verified via `validateMigrationsDirectory(path.resolve('supabase/migrations'))`:
- `totalEntries`: `89`
- `activeEntries`: `88`
- `quarantinedEntries`: `1` (`031_remove_dairy_admin_7507495615.sql`)
- `controlPlaneCount`: `31`
- `tenantOperationalCount`: `67`
- `diskSqlFilesChecked`: `89` (0 unregistered files, 0 missing files)

## Checkout-Required Migrations & Targets

| Migration | Target | Objects Provided | Required By |
|---|---|---|---|
| `081_milk_buyer_identity_and_memberships.sql` | `CONTROL_PLANE` | `customer_buyer_memberships`, `customer_buyer_membership_audit_events` | Buyer auth & `resolveBuyerScope` |
| `082_dairy_has_own_shop_and_buyer_audit.sql` | `CONTROL_PLANE` | `organizations.has_own_shop` | `DAIRY_STORE` eligibility |
| `083_dairy_store_products.sql` | `TENANT_OPERATIONAL` | `dairy_store_categories`, `dairy_store_products`, `dairy_store_stock_movements` + RLS (`public.current_app_org_id()` = `app.current_organization_id`) | `DAIRY_STORE` catalog & checkout |
| `084_central_store_products.sql` | `CONTROL_PLANE` | `central_store_inventory_locations`, `central_store_categories`, `central_store_products`, `central_store_stock_movements`, `central_store_audit_events` | `DFARM_STORE` catalog & checkout |
| `085_buyer_delivery_addresses.sql` | `CONTROL_PLANE` | `buyer_delivery_addresses` | Address lookup & snapshot |
| `086_buyer_orders_payments_subscriptions.sql` | `CONTROL_PLANE` | `buyer_seller_delivery_policies`, `buyer_checkouts`, `buyer_seller_orders`, `buyer_order_items`, `buyer_order_status_history`, `buyer_inventory_reservations`, `buyer_payment_transactions`, `buyer_payment_allocations`, `buyer_webhook_events`, `buyer_refunds`, `buyer_subscriptions`, `buyer_subscription_executions`, `buyer_notification_outbox` | Full checkout, quote, orders, payments & subscriptions |
| `087_central_store_category_images.sql` | `CONTROL_PLANE` | `central_store_categories.image_*` columns | Home/catalog category display |
| **`089_buyer_stock_compensation_and_movement_idempotency.sql`** | **`CONTROL_PLANE`** | **`central_store_stock_movements.idempotency_key` (`VARCHAR(160)`), `uq_central_store_mov_idemp`, `buyer_stock_compensation_jobs` (25 cols), `buyer_stock_compensation_events` (11 cols)** | **CRITICAL: `BuyerOrderService.ts:716` (`DFARM_STORE` checkout) & `compensateRestoreStock()`** |
| **`090_dairy_store_stock_movement_idempotency.sql`** | **`TENANT_OPERATIONAL`** | **`dairy_store_stock_movements.idempotency_key` (`VARCHAR(160)`), `uq_dairy_store_mov_org_idemp`** | **CRITICAL: `BuyerOrderService.ts:632` (`DAIRY_STORE` checkout)** |

## Static SQL Column & Value-Count Audit (Migrations `081`–`090`)

Cross-checked all `INSERT INTO` / `UPDATE ... SET` statements across:
- `BuyerOrderService.ts`
- `BuyerPaymentService.ts`
- `BuyerStockCompensationService.ts`
- `BuyerDeliveryPolicyService.ts`
- `BuyerAddressService.ts`
- `BuyerNotificationService.ts`
- `BuyerCatalogService.ts`
- `BuyerSubscriptionService.ts`
- `PostgresBuyerMembershipRepository.ts`

Result against `081`–`090`:
- Missing columns: **`[]` (0)**
- `INSERT` column-count vs `VALUES`-count mismatches: **`[]` (0)**
- RLS session variable parity verified: `083_dairy_store_products.sql` uses `public.current_app_org_id()`, defined in `048_union_bank_reconciliation_idempotency_hardening.sql:343` reading `current_setting('app.current_organization_id', true)`, which matches `TenantDatabaseManager.ts:76` (`set_config('app.current_organization_id', $1, true)`).

## Critical Deployment / Runtime Schema Hazard Identified

1. **`render.yaml` auto-deploys `origin/main` (`71e2f29f`) with `startCommand: npm run start:backend`**, and `services/backend/src/server.ts` does **not** run `MigrationRunner` on startup.
2. In `HEAD` (`71e2f29f`, committed `2027-01-01 13:41:52 +0530`), `BuyerOrderService.placeCheckout()` unconditionally references:
   - `dairy_store_stock_movements.idempotency_key` (**Migration `090`**)
   - `central_store_stock_movements.idempotency_key` (**Migration `089`**)
   - `buyer_stock_compensation_jobs` / `buyer_stock_compensation_events` (**Migration `089`**)
3. Prior Phase 23.2 confirmed real PostgreSQL 17 staging was **BLOCKED**, so Migrations `089` and `090` are **not verified as applied** to the runtime Supabase database(s).
4. **Exact failure when `089` or `090` is missing**:
   - `DAIRY_STORE` checkout fails with PG **`42703`** (`column "idempotency_key" does not exist`) on tenant DB.
   - `DFARM_STORE` checkout fails with PG **`42703`** on control-plane DB.
   - Mixed `DAIRY_STORE` + `DFARM_STORE` checkout where `090` is applied but `089` is missing commits `DAIRY_STORE` deduction, fails control-plane with `42703`, and then `compensateRestoreStock()` fails with **`42P01`** (`relation "buyer_stock_compensation_jobs" does not exist`), leaving `DAIRY_STORE` stock deducted with no order and no compensation job!
   - Previously, `services/backend/src/middleware/error-handler.ts` returned generic HTTP `500 INTERNAL_SERVER_ERROR` for `42703`/`42P01`, causing the Customer App to enter a `"Check Order Status"` retry loop.
   - **Fixed in Phase 23.4**: `error-handler.ts` now maps `42703` and `42P01` to HTTP `503 SCHEMA_MIGRATION_REQUIRED` with non-leaking message (while logging full details server-side), and `checkoutFlow.ts` sets `needsReconciliation: false` so the user gets an honest message with cart preserved.

## Required Read-Only Pre-Flight SQL (Run by Authorized Operator on Staging / Before Production Cutover)

**Control-plane DB** (verify `081`, `082`, `084`–`087`, `089`):
```sql
SELECT table_name, column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'central_store_stock_movements' AND column_name = 'idempotency_key')
    OR table_name IN ('buyer_checkouts', 'buyer_seller_orders', 'buyer_stock_compensation_jobs', 'buyer_stock_compensation_events')
  )
ORDER BY table_name, column_name;

SELECT seller_type, organization_id, delivery_enabled, cod_enabled, online_payment_enabled,
       jsonb_array_length(serviceable_pin_codes) AS pin_count
FROM buyer_seller_delivery_policies;
```

**Each tenant DB** (verify `083`, `090`):
```sql
SELECT table_name, column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'dairy_store_stock_movements'
  AND column_name = 'idempotency_key';
```

**Do NOT apply migrations to live Supabase without explicit authorization.** Apply `089` to control-plane DB and `090` to every tenant DB on isolated PostgreSQL 17 staging first, then coordinate production migration before serving `71e2f29f`.
