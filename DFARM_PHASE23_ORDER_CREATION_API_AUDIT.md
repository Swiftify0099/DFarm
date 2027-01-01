# DFarm Phase 23 — Order Creation API & Schema Audit

- **Date**: `2027-01-01`
- **Database Schema Audited**: `supabase/migrations/083_dairy_store_products.sql`, `084_central_store_products.sql`, `085_buyer_delivery_addresses.sql`, `086_buyer_orders_payments_subscriptions.sql`
- **Routes Audited**: `services/backend/src/presentation/routes/buyer-orders.routes.ts`, `buyer-catalog.routes.ts`, `buyer-payment-webhook.routes.ts`
- **Services Audited**: `BuyerOrderService.ts`, `BuyerPaymentService.ts`, `BuyerCatalogService.ts`, `BuyerDeliveryPolicyService.ts`, `BuyerAddressService.ts`, `BuyerNotificationService.ts`

## Verified API Endpoints

| Method | Path | Permission | Purpose | Status |
|---|---|---|---|---|
| `POST` | `/api/v1/buyer/checkout/quote` | `buyer:orders:create` | Server-authoritative quote, PIN coverage, slots, payment availability | `TEST VERIFIED` |
| `POST` | `/api/v1/buyer/checkout/place` | `buyer:orders:create` | Atomic idempotent multi-seller checkout creation (`201` new, `200` duplicate) | `TEST VERIFIED` |
| `GET` | `/api/v1/buyer/checkouts` | `buyer:orders:read` | Lists authenticated buyer's persisted checkouts + seller orders | `TEST VERIFIED` |
| `GET` | `/api/v1/buyer/checkouts/by-idempotency/:idempotencyKey` | `buyer:orders:read` | Exact owner-scoped reconciliation lookup (**added in Phase 23**) | `TEST VERIFIED` |
| `GET` | `/api/v1/buyer/checkouts/:checkoutId` | `buyer:orders:read` | Single persisted checkout detail | `TEST VERIFIED` |
| `GET` | `/api/v1/buyer/orders/:orderId` | `buyer:orders:read` | Single seller order detail + items + timeline + refunds | `TEST VERIFIED` |
| `POST` | `/api/v1/buyer/orders/:orderId/cancel` | `buyer:orders:create` | Cancels single seller order & idempotently restores stock once | `TEST VERIFIED` |
| `POST` | `/api/v1/webhooks/buyer-payments` | HMAC-SHA256 signature | Replay-protected payment webhook verification | `TEST VERIFIED` |

## Actual Request & Response Payloads

### Request: `POST /api/v1/buyer/checkout/place`
```json
{
  "idempotencyKey": "CHK-m9abc123-0123456789abcdef01234567",
  "addressId": "<uuid>",
  "items": [
    {
      "ownershipType": "DAIRY_STORE",
      "productId": "<uuid>",
      "quantity": 2,
      "expectedUnitPrice": 120
    },
    {
      "ownershipType": "DFARM_STORE",
      "productId": "<uuid>",
      "quantity": 1,
      "expectedUnitPrice": 200
    }
  ],
  "paymentMethod": "COD",
  "selectedSlots": { "DAIRY": "MORNING", "DFARM_STORE": "STANDARD" },
  "confirmPriceChanges": false
}
```

### Response: `201 Created` (or `200 OK` with `isDuplicate: true` on replay)
```json
{
  "success": true,
  "data": {
    "checkout": {
      "id": "<uuid>",
      "checkoutRef": "CHK-...",
      "paymentMethod": "COD",
      "paymentStatus": "COD_PENDING",
      "checkoutStatus": "PLACED",
      "address": { "id": "<uuid>", "pinCode": "416001", "formattedAddress": "..." },
      "grandSubtotal": 440,
      "grandDeliveryCharge": 40,
      "grandTaxAmount": 0,
      "grandTotal": 480,
      "createdAt": "2027-01-01T07:00:00.000Z"
    },
    "sellerOrders": [
      {
        "id": "<uuid>",
        "orderNumber": "DRY-...",
        "sellerType": "DAIRY",
        "organizationId": "<dairy-org-uuid>",
        "orderStatus": "PLACED",
        "paymentMethod": "COD",
        "paymentStatus": "COD_PENDING",
        "subtotalAmount": 240,
        "deliveryCharge": 15,
        "taxAmount": 0,
        "totalAmount": 255,
        "codAmountDue": 255,
        "items": [ "..." ],
        "timeline": [ "..." ],
        "refunds": []
      }
    ],
    "isDuplicate": false
  }
}
```

## Schema Contract Verification (`086_buyer_orders_payments_subscriptions.sql`)

| Required Concept | Actual Column / Table | Server-Derived / Validated |
|---|---|---|
| Customer ID | `global_customer_id`, `buyer_membership_id` | Strictly from JWT + DB membership lookup (client overrides rejected `403`) |
| Dairy ID | `organization_id` (`NULL` for `DFARM_STORE`, `NOT NULL` for `DAIRY`) | Enforced by CHECK constraint `chk_bso_org_scope` & `resolveBuyerScope` |
| Product ID | `buyer_order_items.source_product_id` | Resolved against authoritative live catalog (`DAIRY_MILK` / tenant `DAIRY_STORE` / central `DFARM_STORE`) |
| Product name snapshot | `buyer_order_items.product_name` (`VARCHAR(160)`) | Truncated safely server-side from catalog |
| Quantity | `buyer_order_items.quantity` (`NUMERIC(12,3) > 0`) | Validated finite positive (`max 500` via Zod); duplicates merged before stock check |
| Unit | `buyer_order_items.unit` (`VARCHAR(20)`) | From authoritative catalog |
| Unit price snapshot | `buyer_order_items.unit_price` (`NUMERIC(12,2) >= 0`) | Authoritative backend catalog price only; mismatch vs `expectedUnitPrice` returns `409 PRICE_CHANGED_RECONFIRM_REQUIRED` |
| Item subtotal | `buyer_order_items.line_total` | `roundHalfUp(unitPrice * qty, 2)` server-side |
| Discounts | Not present in existing schema | No fake discount field invented |
| Delivery charges & tax | `delivery_charge`, `tax_amount` | Computed strictly from `buyer_seller_delivery_policies` (defaults `0.00`, fail-closed `delivery_enabled = FALSE`) |
| Final order amount | `total_amount` / `grand_total` | Recomputed server-side; spoofed client `grandTotal` ignored (`TEST VERIFIED`) |
| Payment mode & status | `payment_method`, `payment_status` | `COD` → `COD_PENDING`; `ONLINE` → `PENDING` (never `PAID` on creation) |
| Order status | `order_status` | `COD` → `PLACED`; `ONLINE` → `PENDING_PAYMENT` |
| Business timestamp | `created_at`, `updated_at` (`TIMESTAMPTZ`) | Server `NOW()` |
| Order reference | `checkout_ref`, `order_number` (`VARCHAR(40) UNIQUE`) | Generated server-side (`CHK-...`, `DRY-...`, `DFC-...`) |

## SQL Parameter Type-Inference Audit

Static scan of all SQL queries across `BuyerOrderService.ts`, `BuyerPaymentService.ts`, `BuyerDeliveryPolicyService.ts`, `BuyerAddressService.ts`, `BuyerCatalogService.ts`, `BuyerNotificationService.ts`, `BuyerSubscriptionService.ts`, and `DairyStoreService.ts` confirmed:
- Repeated parameters in `BuyerOrderService.ts` (`$1::numeric`, `$1::varchar`, `$4::uuid` from commit `8a4dfc79`) are explicitly cast.
- Remaining repeated uncast parameters (`start_date`/`next_run_date`, `created_by`/`updated_by`, `previous_status`/`new_status`) bind to columns of identical PostgreSQL types (`DATE`, `UUID`, `VARCHAR(30)`).
- **Live PostgreSQL 17 runtime validation remains `BLOCKED`** (no isolated PG17 staging DB available).
