# DFarm Phase 23.4 — Request Payload Audit

- **Date**: `2027-01-01`
- **Repository**: `Swiftify0099/DFarm`
- **Branch**: `fix/category-aware-milk-measurement-parity`
- **HEAD**: `71e2f29f` (`origin/main`)
- **Classification**: **`SOURCE VERIFIED` + `TEST VERIFIED`** (offline Express + `pg-mem` + Jest); live Android network capture **`NOT VERIFIED`** (`0` ADB devices).

## Frontend-to-Backend Endpoints Audited

| Purpose | Frontend Call | Backend Route | Auth / Permission Middleware |
|---|---|---|---|
| List saved addresses | `buyerApi.listAddresses()` → `GET /buyer/addresses` | `buyer-catalog.routes.ts` (`/api/v1/buyer/addresses`) | `authenticate` + `authorizeRoles('MILK_BUYER')` + `authorizePermission('buyer:address:manage')` |
| Calculate checkout quote | `buyerApi.getCheckoutQuote(payload)` → `POST /buyer/checkout/quote` | `buyer-orders.routes.ts` (`/api/v1/buyer/checkout/quote`) | `authenticate` + `authorizeRoles('MILK_BUYER')` + `authorizePermission('buyer:orders:create')` + `checkoutLimiter` |
| Place order | `buyerApi.placeCheckout(payload)` → `POST /buyer/checkout/place` | `buyer-orders.routes.ts` (`/api/v1/buyer/checkout/place`) | `authenticate` + `authorizeRoles('MILK_BUYER')` + `authorizePermission('buyer:orders:create')` + `checkoutLimiter` |
| Reconcile by idempotency key | `buyerApi.getCheckoutByIdempotencyKey(key)` → `GET /buyer/checkouts/by-idempotency/:idempotencyKey` | `buyer-orders.routes.ts` (`/api/v1/buyer/checkouts/by-idempotency/:idempotencyKey`) | `authenticate` + `authorizeRoles('MILK_BUYER')` + `authorizePermission('buyer:orders:read')` |
| Order confirmation detail | `buyerApi.getCheckoutDetail(id)` → `GET /buyer/checkouts/:checkoutId` | `buyer-orders.routes.ts` (`/api/v1/buyer/checkouts/:checkoutId`) | `authenticate` + `authorizeRoles('MILK_BUYER')` + `authorizePermission('buyer:orders:read')` |
| My Orders list | `buyerApi.listCheckouts()` → `GET /buyer/checkouts` | `buyer-orders.routes.ts` (`/api/v1/buyer/checkouts`) | `authenticate` + `authorizeRoles('MILK_BUYER')` + `authorizePermission('buyer:orders:read')` |

Base URL resolution (`apps/dfarm-customer-app/src/services/api-client.ts`):
- `apps/dfarm-customer-app/.env` configures `EXPO_PUBLIC_API_URL=https://dfarm-backend.onrender.com/api/v1` and `EXPO_PUBLIC_API_BASE_URL=https://dfarm-backend.onrender.com/api/v1`.
- `resolveDefaultBaseUrl()` step 0 honors explicit `https://` URLs without downgrade or double `/api/v1` suffix.
- `api-client.ts` injects `Authorization: Bearer <accessToken>`, `X-Dairy-Id`, `X-Dairy-Tenant-Id`, `X-Organization-Id`, and `X-Request-Id`.

## Field-by-Field Payload Compatibility Matrix (`PlaceCheckoutSchema` & `QuoteSchema`)

| Field | Frontend Source (`checkout.tsx` / `buyerCartStore.ts`) | Frontend Type / Example (Synthetic) | Backend Zod Rule (`buyer-orders.routes.ts`) | Compatible? |
|---|---|---|---|---|
| `idempotencyKey` | `createOperationIdempotencyKey('chk')` | `string` (e.g. `"CHK-M8X4K1-A1B2C3D4E5F6..."`, ~38 chars) | `z.string().trim().min(4).max(128)` (`PlaceCheckoutSchema` only) | **YES** |
| `addressId` | `activeAddress.id` from `GET /buyer/addresses` | UUID `string` (e.g. `"<uuid>"`) | `z.string().uuid()` | **YES** (null blocked before fetch/submit) |
| `items` | `quoteItems` mapped from `useBuyerCartStore.items` | Array of 1..N objects | `z.array(CheckoutItemSchema).min(1).max(50)` | **YES** |
| `items[].ownershipType` | `item.ownershipType` | `'DAIRY_MILK' \| 'DAIRY_STORE' \| 'DFARM_STORE'` | `z.enum(['DAIRY_MILK', 'DAIRY_STORE', 'DFARM_STORE'])` | **YES** |
| `items[].productId` | `item.productId` | `'milk-cow' \| 'milk-buffalo' \| 'milk-mixed'` or product UUID | `z.string().trim().min(1).max(100)` | **YES** |
| `items[].quantity` | `item.quantity` (`Math.floor` >= 1 via cart store) | positive finite `number` | `z.number().finite().positive().max(500)` | **YES** (cart guard blocks `<= 0` / non-finite) |
| `items[].expectedUnitPrice` | `item.unitPrice` | non-negative finite `number` | `z.number().finite().min(0).optional()` | **YES** (server ignores client total & re-prices authoritatively) |
| `paymentMethod` | `paymentMethod` state from `quote.availablePaymentMethods` | `'COD' \| 'ONLINE'` | `z.enum(BUYER_PAYMENT_METHODS)` (`['COD', 'ONLINE']`) | **YES** |
| `selectedSlots` | `selectedSlots` keyed by `sellerType` (`'DAIRY' \| 'DFARM_STORE'`) | `Record<string, string> \| undefined` | `z.record(z.string(), z.string()).optional()` | **YES** |
| `confirmPriceChanges` | `Boolean(quote?.hasPriceChanges && priceConfirmed)` | `boolean` | `z.boolean().optional()` | **YES** |
| Customer identity | JWT `Authorization` header (`userId`, `globalCustomerId`, `buyerMembershipId`) | Derived server-side from verified JWT + DB row | Client-supplied `globalCustomerId` / `buyerMembershipId` rejected (`403 FORGED_OWNER_REJECTED`) | **YES** |
| Dairy identity | `X-Dairy-Id` / `X-Dairy-Tenant-Id` / `X-Organization-Id` headers | UUID `string` matching JWT `organizationId` | Mismatch rejected (`403 CROSS_DAIRY_FORBIDDEN`) | **YES** |

## Minor Non-Checkout Finding Noted (Out of Scope / Unchanged)

- `services/backend/src/presentation/routes/buyer-catalog.routes.ts:88` compares client-supplied `req.body.globalCustomerId` against `req.user?.userId` (which `authenticate.ts` sets to `buyerMembershipId` for `MILK_BUYER`). `buyer-orders.routes.ts:90` already compares against `req.user?.globalCustomerId` correctly. The Customer App never sends `globalCustomerId` in request bodies, so checkout is unaffected.
- `services/backend/src/app.ts` uses `express.json({ limit: '1mb' })` for `/api/v1/buyer/*`, which is ample for up to 50 checkout items.

## Checks Confirmed Clean

- No missing required fields in `buyerApi.placeCheckout` or `buyerApi.getCheckoutQuote`.
- No wrong property names, numeric-vs-string mismatches, or invalid enums.
- No variant-ID vs product-ID confusion (`DAIRY_STORE`/`DFARM_STORE` use UUID `id`; `DAIRY_MILK` uses `milk-cow`/`milk-buffalo`/`milk-mixed`).
- Duplicate lines in `items` are merged server-side by `normalizeRequestedItems()` in `BuyerOrderService.ts`.
- Backend Zod validation was **not** weakened.
