# DFarm Phase 23.5 — Checkout API, Request Contract & Payment Audit

- **Date**: `2027-01-02`
- **Classification**: **`SOURCE VERIFIED` + `TEST VERIFIED`** (offline Express + `pg-mem`); unauthenticated Render route probe **`RUNTIME VERIFIED`**; live authenticated API trace **`NOT VERIFIED`**.

## Checkout Trace Pipeline

`Cart (cart.tsx)` → `Checkout (checkout.tsx)` → `GET /api/v1/buyer/addresses` → `resolve activeAddress` (only when `isSuccess && !isError && !isFetching`) → `POST /api/v1/buyer/checkout/quote` (gated on `activeAddress.id`) → `Select Payment Method` → `POST /api/v1/buyer/checkout/place` → `BuyerOrderService.placeCheckout()` → Tenant `tdb.withTransaction` (`DAIRY_STORE`) + Control-Plane `db.withTransaction` (`DFARM_STORE` + `buyer_checkouts` + `buyer_payment_transactions` + `buyer_seller_orders` + `buyer_order_items` + `buyer_inventory_reservations` + `buyer_payment_allocations` + `buyer_order_status_history`) → Post-commit notifications → `isValidPersistedCheckout()` → `clearCart()` → `/(buyer)/order-success`.

## Contract Compatibility Matrix

| Field | Frontend (`buyerApi.ts` / `checkout.tsx`) | Backend Zod (`buyer-orders.routes.ts`) | Status |
|---|---|---|---|
| `idempotencyKey` | `createOperationIdempotencyKey('chk')` | `z.string().trim().min(4).max(128)` (`PlaceCheckoutSchema`) | **`SOURCE VERIFIED`** — exact match |
| `addressId` | `activeAddress.id` (UUID; verified `quote.addressId === activeAddress.id`) | `z.string().uuid()` | **`SOURCE VERIFIED`** — exact match |
| `items` | `quoteItems` (`ownershipType`, `productId`, `quantity`, `expectedUnitPrice`) | `z.array(CheckoutItemSchema).min(1).max(50)` | **`SOURCE VERIFIED`** — exact match |
| `items[].ownershipType` | `'DAIRY_MILK' \| 'DAIRY_STORE' \| 'DFARM_STORE'` | `z.enum(['DAIRY_MILK', 'DAIRY_STORE', 'DFARM_STORE'])` | **`SOURCE VERIFIED`** — exact match |
| `items[].productId` | `milk-cow` / `milk-buffalo` / `milk-mixed` or UUID | `z.string().trim().min(1).max(100)` | **`SOURCE VERIFIED`** — exact match |
| `items[].quantity` | positive integer via cart store | `z.number().finite().positive().max(500)` | **`SOURCE VERIFIED`** — exact match |
| `items[].expectedUnitPrice` | `item.unitPrice` (non-negative number) | `z.number().finite().min(0).optional()` | **`SOURCE VERIFIED`** — exact match |
| `paymentMethod` | `'COD' \| 'ONLINE'` | `z.enum(BUYER_PAYMENT_METHODS)` | **`SOURCE VERIFIED`** — exact match |
| `selectedSlots` | `Record<string, string> \| undefined` | `z.record(z.string(), z.string()).optional()` | **`SOURCE VERIFIED`** — exact match |
| `confirmPriceChanges` | `Boolean(quote?.hasPriceChanges && priceConfirmed)` | `z.boolean().optional()` | **`SOURCE VERIFIED`** — exact match |

Backend Zod validation was **not** weakened.

## Minor Ownership Guard Fix Applied

- `services/backend/src/presentation/routes/buyer-catalog.routes.ts:84-94`: Fixed `req.body.globalCustomerId` comparison to check `req.user?.globalCustomerId` instead of `req.user?.userId` (`buyerMembershipId`). Cross-dairy headers and forged `globalCustomerId`/`buyerMembershipId` still fail closed with `403`.

## Delivery Policy & Seller Mapping Audit (`BuyerDeliveryPolicyService.ts`)

| Seller Type | Product Ownership Types | Policy Key | Fail-Closed Default |
|---|---|---|---|
| `DAIRY` | `DAIRY_MILK`, `DAIRY_STORE` | `DAIRY:{organizationId}` | `deliveryEnabled: false`, `serviceablePinCodes: []`, `codEnabled: false`, `onlinePaymentEnabled: false` |
| `DFARM_STORE` | `DFARM_STORE` | `DFARM_STORE` | `deliveryEnabled: false`, `serviceablePinCodes: []`, `codEnabled: false`, `onlinePaymentEnabled: false` |

- Discovery radius is **never** reused as delivery coverage.
- Mixed carts require **both** sellers to deliver to the saved address's PIN code and permit the selected payment method.
- If a synthetic dairy policy is missing, the dairy owner must configure it via `PUT /api/v1/dairy-store/delivery-policy` (and platform admin via `PUT /api/v1/platform/central-store/delivery-policy` for `DFARM_STORE`) with explicit `deliveryEnabled: true`, `serviceablePinCodes`, `codEnabled: true`, and delivery slots.

## Payment Provider Runtime Audit (`BuyerPaymentService.ts`)

- Inspected env keys **without printing secret values**:
  - `BUYER_PAYMENT_PROVIDER`: **NOT SET** in `services/backend/.env`, root `.env`, or `render.yaml`.
  - `BUYER_PAYMENT_WEBHOOK_SECRET`: **NOT SET** in `services/backend/.env`, root `.env`, or `render.yaml`.
- Behavior when `ONLINE` is chosen: HTTP `503` `PAYMENT_PROVIDER_NOT_CONFIGURED`. Zero auto-conversion to COD, zero fake payment success.
- Behavior when `COD` is enabled in policy: creates checkout with `payment_status = 'COD_PENDING'` (never falsely `PAID`).

## Live Render Unauthenticated Probe (`RUNTIME VERIFIED`)

- `https://dfarm-backend.onrender.com/health/live` → `200 UP` (`2027-01-02T04:57:38.186Z`)
- `GET /api/v1/buyer/addresses` → `401`
- `POST /api/v1/buyer/checkout/quote` → `401` (`UNAUTHORIZED`)
- `GET /api/v1/buyer/checkout/place` → `401`
- `GET /api/v1/buyer/checkouts/by-idempotency/test-key` → `401`
