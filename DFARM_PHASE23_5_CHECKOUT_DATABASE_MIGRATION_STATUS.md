# DFarm Phase 23.5 — Checkout Database & Migration Status

- **Date**: `2027-01-02`
- **Classification**: **`SOURCE VERIFIED`** (SQL files, manifest & runtime error mapping); **real PostgreSQL 17 staging / live Supabase migration state `BLOCKED`** (Docker engine stopped, no local `psql`, live Supabase untouched per strict safety rule).

## Migrations 081–090 Present on Disk (`supabase/migrations/`)

| File | Target | Checkout Role |
|---|---|---|
| `081_milk_buyer_identity_and_memberships.sql` | `CONTROL_PLANE` | Buyer identity & active membership checks |
| `082_dairy_has_own_shop_and_buyer_audit.sql` | `CONTROL_PLANE` | `organizations.has_own_shop` gate |
| `083_dairy_store_products.sql` | `TENANT_OPERATIONAL` | `dairy_store_categories`, `dairy_store_products`, `dairy_store_stock_movements` |
| `084_central_store_products.sql` | `CONTROL_PLANE` | `central_store_*` tables |
| `085_buyer_delivery_addresses.sql` | `CONTROL_PLANE` | `buyer_delivery_addresses` (nullable `lat`/`lng` pair check, `coord_source IN ('GPS','PIN_ADJUST','GEOCODE')`, 6-digit PIN check, RLS) |
| `086_buyer_orders_payments_subscriptions.sql` | `CONTROL_PLANE` | `buyer_seller_delivery_policies`, `buyer_checkouts` (`uq_buyer_checkout_idemp`), `buyer_seller_orders`, `buyer_order_items`, `buyer_inventory_reservations`, `buyer_payment_transactions`, `buyer_payment_allocations`, `buyer_webhook_events`, `buyer_refunds`, `buyer_subscriptions`, `buyer_notification_outbox` |
| `087_central_store_category_images.sql` | `CONTROL_PLANE` | Category images |
| `088_canonical_billing_and_advance_installments.sql` | `TENANT_OPERATIONAL` / billing | Unrelated to buyer checkout |
| **`089_buyer_stock_compensation_and_movement_idempotency.sql`** | **`CONTROL_PLANE`** | `central_store_stock_movements.idempotency_key` (`VARCHAR(160)`), `uq_central_store_mov_idemp`, `buyer_stock_compensation_jobs`, `buyer_stock_compensation_events`, RLS |
| **`090_dairy_store_stock_movement_idempotency.sql`** | **`TENANT_OPERATIONAL`** | `dairy_store_stock_movements.idempotency_key` (`VARCHAR(160)`), `uq_dairy_store_mov_org_idemp` |

## Migration Runner & Deployment Behavior

- `services/backend/src/infrastructure/database/MigrationRunner.ts` delegates to `@dfarm/database` (`CONTROL_PLANE_MIGRATIONS` and `TENANT_OPERATIONAL_MIGRATIONS`).
- `render.yaml` deploys with `buildCommand: npm install --include=dev && npm run build:backend` and `startCommand: npm run start:backend`.
- `server.ts` does **not** run automatic migrations at startup.
- Therefore, **presence of SQL files 089/090 in the repo does NOT prove they are applied on Supabase.**

## Staging / Operator Verification Required (`BLOCKED`)

Before live checkout sign-off, an authorized operator must run read-only verification on isolated PostgreSQL 17 staging (and before any production cutover):

- Control plane: verify `central_store_stock_movements.idempotency_key`, `uq_central_store_mov_idemp`, `buyer_stock_compensation_jobs`, `buyer_stock_compensation_events`, and `buyer_seller_delivery_policies` rows.
- Every tenant DB: verify `dairy_store_stock_movements.idempotency_key` and `uq_dairy_store_mov_org_idemp`.
- No migrations were executed against live Supabase in Phase 23.5.
