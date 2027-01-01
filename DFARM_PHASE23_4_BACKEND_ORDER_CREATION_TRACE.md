# DFarm Phase 23.4 — Backend Order Creation Trace

- **Date**: `2027-01-01`
- **Repository**: `Swiftify0099/DFarm`
- **HEAD**: `71e2f29f` (`origin/main`)
- **Classification**: **`SOURCE VERIFIED` + `TEST VERIFIED`** (offline Express + `pg-mem`); live PostgreSQL 17 staging **`BLOCKED`**.

## End-to-End Execution Trace

```text
1. Product Listing / Details
   apps/dfarm-customer-app/src/app/(buyer)/index.tsx
   apps/dfarm-customer-app/src/app/(buyer)/explore.tsx
   apps/dfarm-customer-app/src/app/(buyer)/product/[source]/[id].tsx
   → buyerCartStore.addItem(product, qty)

2. Cart Screen
   apps/dfarm-customer-app/src/app/(buyer)/cart.tsx
   → validates items.length > 0 and finite positive quantity
   → router.push('/(buyer)/checkout')

3. Checkout Screen
   apps/dfarm-customer-app/src/app/(buyer)/checkout.tsx
   → GET  /api/v1/buyer/addresses
   → POST /api/v1/buyer/checkout/quote
   → User taps "Place Order"
   → isSubmittingRef synchronous double-tap lock
   → usePendingCheckoutStore.setPendingAttempt({ scopeKey, idempotencyKey, fingerprint, state: 'IN_FLIGHT' })
   → buyerApi.placeCheckout(payload)
   → api-client.ts (adds Bearer token, X-Dairy-Id, X-Dairy-Tenant-Id, X-Organization-Id, X-Request-Id)
   → POST https://dfarm-backend.onrender.com/api/v1/buyer/checkout/place

4. Express Routing & Auth Middleware
   services/backend/src/app.ts → cleanApiRouter.use('/buyer', buyerOrdersRoutes)
   services/backend/src/presentation/routes/buyer-orders.routes.ts
   → authenticate → authorizeRoles('MILK_BUYER') → authorizePermission('buyer:orders:create')
   → checkoutLimiter → resolveBuyerScope(req)
   → rejects mismatched X-Dairy-Id / X-Dairy-Tenant-Id / X-Organization-Id / body/query org IDs (403 CROSS_DAIRY_FORBIDDEN)
   → rejects forged globalCustomerId / buyerMembershipId (403 FORGED_OWNER_REJECTED)
   → PlaceCheckoutSchema.parse(req.body)

5. BuyerOrderService.placeCheckout(scope, params)
   services/backend/src/application/services/BuyerOrderService.ts
   a) Pre-check idempotency: SELECT id FROM buyer_checkouts WHERE buyer_membership_id=$1 AND idempotency_key=$2
      → If found: return { ...getBuyerCheckoutDetail(...), isDuplicate: true } (HTTP 200)
   b) Recompute authoritative quote: calculateQuote(scope, params)
      - Re-reads buyer_delivery_addresses (owner + org + deleted_at IS NULL)
      - Re-reads organizations (has_own_shop, status)
      - Calls listDairyMilkItems, listDairyStoreSection (tenant DB), listCentralStoreSection (control-plane DB)
      - Calls buyerDeliveryPolicyService.getPolicy() for DAIRY and DFARM_STORE (defaults FAIL-CLOSED!)
      - Merges duplicate (ownershipType, productId) lines via normalizeRequestedItems()
      - Validates active status, stock availability, PIN serviceability, slot code
      - Computes subtotal, deliveryCharge, taxAmount, grandTotal strictly server-side
      - Computes availablePaymentMethods via buyerPaymentService.getAvailablePaymentMethods()
   c) Price drift guard: quote.hasPriceChanges && !confirmPriceChanges → 409 PRICE_CHANGED_RECONFIRM_REQUIRED
   d) Payment method guard:
      - ONLINE unconfigured → 503 PAYMENT_PROVIDER_NOT_CONFIGURED
      - Disabled by seller policy → 400 PAYMENT_METHOD_UNAVAILABLE
   e) Re-read address snapshot (owner + org + deleted_at IS NULL)
   f) DAIRY_STORE tenant DB transaction (if dairyStoreItems.length > 0):
      - tenantDbManager.getStrictTenantDb(scope.organizationId)
      - tdb.withTransaction(): sets transaction-local app.current_organization_id (RLS matches current_app_org_id())
      - SELECT version, stock_quantity FROM dairy_store_products ... FOR UPDATE
      - Exact BigInt milli-unit arithmetic (toMilliUnits / fromMilliUnits)
      - UPDATE dairy_store_products ... WHERE id=$2 AND organization_id=$3 AND version=$4 AND stock_quantity >= $5::numeric
      - INSERT INTO dairy_store_stock_movements (..., idempotency_key)  [REQUIRES Migration 090]
      - Commits tenant deduction; records dairyDeductions[] for durable compensation if control-plane tx fails
   g) Control-plane atomic transaction (db.withTransaction):
      - Re-check idempotency (DuplicateCheckoutSentinel on race)
      - For each centralStoreItem:
          SELECT ... FROM central_store_products ... FOR UPDATE
          UPDATE central_store_products ... WHERE id=$2 AND version=$3 AND stock_quantity >= $4::numeric
          INSERT INTO central_store_stock_movements (..., idempotency_key)  [REQUIRES Migration 089]
      - INSERT INTO buyer_checkouts
      - INSERT INTO buyer_payment_transactions
      - For each sellerGroup ('DAIRY' or 'DFARM_STORE'):
          INSERT INTO buyer_seller_orders (DAIRY: org_id = scope.organizationId; DFARM_STORE: org_id = NULL)
          INSERT INTO buyer_order_items
          INSERT INTO buyer_inventory_reservations (COD: COMMITTED, expires_at=NULL; ONLINE: RESERVED, +15m)
          INSERT INTO buyer_payment_allocations
          INSERT INTO buyer_order_status_history
      - On catch:
          compensateRestoreStock(dairyDeductions) → buyer_stock_compensation_jobs  [REQUIRES Migration 089]
          DuplicateCheckoutSentinel or PG 23505 → recover existing checkout (isDuplicate: true)
          Otherwise rethrow → errorHandler
            (Phase 23.4: PG 42703 / 42P01 → 503 SCHEMA_MIGRATION_REQUIRED instead of generic 500!)
   h) Post-commit durable notifications (buyer_notification_outbox)
   i) Returns hydrated checkout + sellerOrders + isDuplicate (HTTP 201 new / HTTP 200 duplicate)

6. Customer App Completion & Confirmation
   checkout.tsx → completePersistedCheckout(created)
   → isValidPersistedCheckout(created)
   → clearPendingAttempt(scopeKey), clearCart()
   → seeds ['buyerOrderSuccess', dairyId, customerId, checkoutId, checkoutRef] cache
   → invalidates buyerCheckouts, buyerNotifications, buyerCatalogHome
   → router.replace('/(buyer)/order-success') (fallback '/(buyer)/orders')
   order-success.tsx → verifies persisted record; plays one-shot OrderSuccessConfetti ONLY if
   isConfirmedOrderForCelebration(record) === true (COD_PENDING/COD_COLLECTED or ONLINE PAID).
```

## Database Routing Parity (`DAIRY_STORE` vs `DFARM_STORE` vs `DAIRY_MILK`)

| Item `ownershipType` | Seller Order `seller_type` | `organization_id` | Inventory Source / Deduction DB | Required Migrations |
|---|---|---|---|---|
| `DAIRY_MILK` | `DAIRY` | `scope.organizationId` | Read from tenant `dairy_sales_rate_configs` & `milk_tanks`; reservation row in control-plane `buyer_inventory_reservations` (no store stock table deduction) | `086` (+ tenant milk tables) |
| `DAIRY_STORE` | `DAIRY` | `scope.organizationId` | Tenant DB (`dairy_store_products`, `dairy_store_stock_movements`) | `083`, `086`, **`090`** (+ **`089`** for rollback compensation job) |
| `DFARM_STORE` | `DFARM_STORE` | `NULL` | Control-plane DB (`central_store_products`, `central_store_stock_movements`) | `084`, `086`, **`089`** |

## Note on Live Render Deployment State

- Unauthenticated probe of `https://dfarm-backend.onrender.com`:
  - `GET /health/live` → `200 UP`
  - `POST /api/v1/buyer/checkout/quote` → `401 UNAUTHORIZED`
  - `POST /api/v1/buyer/checkout/place` → `401 UNAUTHORIZED`
  - `GET /api/v1/buyer/checkouts/by-idempotency/test-probe-key` → `401 UNAUTHORIZED`
  - `GET /api/v1/buyer/definitely-does-not-exist-234` → `401 UNAUTHORIZED`
- Because `router.use(authenticate, ...)` executes before Express matches child routes under `/api/v1/buyer`, `/api/v1/platform/central-store`, and `/api/v1/dairy-store`, unauthenticated `401` confirms router-prefix mounting only — it does **not** prove which individual sub-route or commit (`e7c3dafa` vs `71e2f29f`) is currently live on Render.
- `render.yaml` specifies `autoDeploy: true` from `main`, and `origin/main` is currently `71e2f29f`.
