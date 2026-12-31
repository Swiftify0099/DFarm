# DFarm Customer Mobile App — Backend, Control-Plane & Tenant Relationship Map

> **Evidence Scope Notice**: Read-only survey on branch `fix/category-aware-milk-measurement-parity`, commit `4e442b222145177eef9f2469b0224e90670b41c0`. Backend source: `services/backend/src/`, migrations: `supabase/migrations/` & `packages/database/src/catalog.ts`.  
> **Live Database Status**: Live PostgreSQL/Supabase queries were **NOT** executed (`DATABASE VERIFIED` is not claimed); all table relationships and constraints are **`SOURCE VERIFIED`** from SQL migrations and repository services.

---

## 1. Dual-Plane Architecture Overview

DFarm separates **Control-Plane** (global identity, dairies, personal devices, buyer marketplace, orders) from **Tenant-Operational Databases** (per-dairy farmers, biometrics, RFID, milk collections, bills, ledger, advances, bonus, dairy store, support, mobile offline receipts).

```text
apps/dfarm-customer-app
   │  Authorization: Bearer <HS256 JWT>
   │  Headers: X-Dairy-Id, X-Dairy-Tenant-Id, X-Center-Id, X-Correlation-Id
   ▼
services/backend/src/app.ts  (1mb default JSON; 16mb on 8 allowlisted routes)
   ├── Control-Plane DB  (global identities, memberships, devices, buyers, central store, orders, OTPs, revocations)
   └── Tenant DB (per organization_id, RLS current_app_org_id() + service_role bypass)
          └── customers, milk_collections, ledger_transactions, monthly_bills, advances, bonus, dairy_store, support, offline sync
```

- **Migration Count** (`SOURCE VERIFIED`): **85 `.sql` files** in `supabase/migrations/` (`MIGRATION_MANIFEST`: **84 active, 1 quarantined** `031_remove_dairy_admin_7507495615.sql`). Numbered `001`–`086` (`030` and `036` absent; two `031_*` files exist).
- **Latest Migrations (080–086)**:
  - `080_ekomilk_calibration_tickets_and_profiles.sql` — `TENANT`
  - `081_milk_buyer_identity_and_memberships.sql` — `CONTROL_PLANE`
  - `082_dairy_has_own_shop_and_buyer_audit.sql` — `CONTROL_PLANE`
  - `083_dairy_store_products.sql` — `TENANT`
  - `084_central_store_products.sql` — `CONTROL_PLANE`
  - `085_buyer_delivery_addresses.sql` — `CONTROL_PLANE`
  - `086_buyer_orders_payments_subscriptions.sql` — `CONTROL_PLANE`

---

## 2. Backend Route Mounts (`services/backend/src/app.ts` & `presentation/routes/index.ts`)

| Mount Path | Router / Module | Used By Customer App? | Notes / Auth |
|---|---|---|---|
| `/health`, `/api/v1/health` | `healthRoutes` | Yes (`/health/live`) | Unauthenticated, no rate limit |
| `/privacy`, `/privacy-policy`, `/account-deletion`, `/delete-account`, `/account-deletion.js` | Public HTML/JS pages (`app.ts:70-97`) | Web legal fallback | Public |
| `/api/v1/auth` | `presentation/routes/auth.routes.ts` (incl. `/unified` → `unified-auth.routes.ts`) | Yes | **Note**: Dual-mounted with `modules/auth/auth.routes.ts` (`app.ts:111`), adding `GET /me`, `GET /centers`, `POST /otp/send`, `POST /otp/verify` |
| `/api/v1/dairies` | `dairies.routes.ts` (`/:dairyId/database` nested) | Yes (`/nearby`, `/:id/measurement-config`) | `/nearby` is public |
| `/api/v1/customers/buyers` | `dairyBuyersRoutes` (precedes `/customers`) | Staff buyer mgmt (backend) | `customers:buyer_read/manage` |
| `/api/v1/customers` | `customers.routes.ts` + `customerBiometricRouter` | Yes (Farmer + Staff) | Blocks `MILK_BUYER` on `/me`, biometrics |
| `/api/v1/collections`, `/api/v1/collection` | `collectionRoutes` (+ `snfFormulaRoutes`) | Yes (Farmer + Staff) | `/collection` alias kept for Customer App |
| `/api/v1/bills` | `billsRoutes` | Yes (Farmer + Staff) | PDF + generate + cancel |
| `/api/v1/ledger` | `ledgerRoutes` | Yes (Farmer + Staff) | Accounts, entries, adjustments, advances |
| `/api/v1/payments` | `paymentsRoutes` (+ `paymentRouter`) | Staff billing/payouts | Online-only |
| `/api/v1/bonus` | `bonusRoutes` | Yes (Farmer `/my*` + Staff) | Schemes, periods, approvals, posting |
| `/api/v1/reports` | `reportsRoutes` | Staff Analytics / Reports Hub | Org-wide restrictions apply |
| `/api/v1/feed` | `feedRoutes` | Staff Stock & Inventory | Products, stock, sales, suppliers, repayments, returns |
| `/api/v1/sales` | `dairySalesRoutes` (+ `snfFormulaRoutes`) | Staff Retail & Bulk Dispatch | 33 routes |
| `/api/v1/rate-charts` | `rateChartsRoutes` | Staff Rate Charts + OCR | Draft/submit/approve/activate/preview |
| `/api/v1/rfid` | `presentation/routes/rfid.routes.ts` | Staff Biometrics & RFID | Active RFID router |
| `/api/v1/identity` | `identityRoutes` + `identityBiometricRouter` | Onboarding / Face update / Staff | `/face/readiness`, `/face/detect-and-embed`, `/face-models` |
| `/api/v1/identification` | `identificationRouter` | Staff identification | Rejects `MILK_BUYER`; P07 engine currently uninitialized |
| `/api/v1/devices` | `devicesRoutes` | Staff Hardware & EKOMILK | Collection kiosk stations (separate from personal mobile devices!) |
| `/api/v1/sync` | `syncRoutes` (`/outbox` → `mobileOfflineSyncRouter`, `/` → `modules/sync`) | Mobile outbox + Kiosk sync | `POST /sync/outbox/batch` max 50 events |
| `/api/v1/notifications` | `notificationsRoutes` | Farmer notifications (minimal) | Only `GET /` (last 50) & `POST /:id/read` |
| `/api/v1/support` | `supportRoutes` | Farmer + Staff Helpdesk | Tickets, comments, attachments, KB, SLA |
| `/api/v1/dairy-admin` | `dairyAdminRoutes` | Staff SSE + metrics/sessions | `/events/ticket`, `/events` |
| `/api/v1/staff` | `staffRoutes` | Staff invite activation + centers | Public invite validate/OTP/activate |
| `/api/v1/buyer` | `buyerProfileRoutes`, `buyerCatalogRoutes`, `buyerOrdersRoutes` | Buyer Portal `(buyer)` | Strictly `MILK_BUYER` + `buyer:*` |
| `/api/v1/dairy-store` | `dairyStoreRoutes`, `dairyOrdersRoutes` | Staff Dairy Store | Requires `organizations.has_own_shop = TRUE` |
| `/api/v1/platform/central-store` | `centralStoreRoutes`, `centralOrdersRoutes` | Super Admin (public image route) | Not editable by mobile |
| `/api/v1/webhooks/buyer-payments` | `buyerPaymentWebhookRoutes` | Payment provider webhook | HMAC-SHA256 verified |
| `/api/v1/public/account-deletion` | `publicDeletionRoutes` | Public deletion routes | Unauthenticated OTP + status check |

### Unmounted / Dead Backend Routers (`SOURCE VERIFIED`)
- `modules/notifications/routes/customer-notification.routes.ts` — **NOT mounted** (FCM push tokens, communication prefs, read-all, delivery receipts unreachable).
- `modules/notifications/routes/notification.routes.ts` — **NOT mounted**.
- `modules/rfid/rfid.routes.ts` (`customerRfidRouter`, `rfidRouter`) — **NOT mounted** (superseded by `presentation/routes/rfid.routes.ts`).

---

## 3. Control-Plane Database Entities & Relationships

All `069`, `081`, `084`, `085`, `086` tables enforce **`service_role`-only RLS**.

### 3.1 Identity, Org, Auth & Personal Mobile Devices
| Table | Key Unique Constraints / Triggers | Cross-Plane Links | Purpose |
|---|---|---|---|
| `organizations` | Primary org record (`has_own_shop` col from `082`) | Referenced by `organization_id` across all tenant DBs | Dairy tenant registry; `has_own_shop` gates Dairy Store & buyer dairy-store catalog |
| `dairy_centers` | Per-org collection center | `organization_id` → `organizations` | Center scope validation |
| `users` | Staff/admin accounts (NO `LIMIT 1` in unified resolution) | `organization_id` | Staff login contexts (excludes `SUPER_ADMIN`/`PLATFORM_OPERATOR` in mobile) |
| `user_center_assignments` | Staff-to-center scopes | `user_id`, `center_id` | Enforces center-scoped staff isolation |
| `global_customer_identities` | Verified phone identity (`phone_verified_at`) | `global_customer_id` | Shared identity across dairies (PII `full_name` kept in tenant DB per migration `037`) |
| `customer_dairy_memberships` | Farmer membership link | `organization_id`, `global_customer_id` | Maps verified phone → tenant `customers` row |
| `customer_buyer_memberships` (`081`) | `uq_customer_buyer_membership (organization_id, global_customer_id)` | `organization_id`, `global_customer_id` | Authoritative `MILK_BUYER` membership |
| `customer_buyer_membership_audit_events` (`082`) | Append-only audit | `buyer_membership_id` | Buyer membership changes |
| `unified_otp_challenges` (`UNIFIED_AUTH`, `DEVICE_RECOVERY`, `STAFF_INVITATION`), `admin_otp_challenges`, `customer_otp_challenges`, `otp_rate_limits` | TTL 5 min, resend 60 s, max 5 attempts (`DoveOtpService.ts:80-82`) | Phone / purpose | Isolated OTP challenge tables |
| `revoked_tokens` | Single-use refresh JTI atomic insert | Token `jti` | Fail-closed `503` if DB down |
| `global_mobile_app_identities` (`069`) | Per-person mobile lock row (`FOR UPDATE`) | `person_id` | Concurrency root for max-2 device rule |
| `global_mobile_app_devices` (`069`) | `uq_mobile_device_active_primary`, `uq_mobile_device_active_secondary`, `uq_mobile_device_active_installation`, `uq_mobile_device_active_credential`, `uq_mobile_device_active_pubkey`, trigger `trg_enforce_max_two_active_mobile_devices` | `person_id` | Personal device slots (`PRIMARY` / `SECONDARY`), HMAC-SHA256 credential |
| `global_mobile_app_sessions` (`069`) | `session_version`, `revoked_at`, JTI tracking | `mobile_device_id` | Immediate session invalidation on revoke |
| `global_mobile_app_device_events`, `global_mobile_app_security_alerts` (`069`) | Audit + `NEW_SECONDARY_DEVICE` alert | `mobile_device_id` | Security feed & alerts |
| `staff_invitations` | Invite token & OTP activation | `organization_id` | Staff onboarding |
| `account_deletion_requests`, `account_deletion_audit_events` | 30-day internal SLA (`FULL_ACCOUNT` / `BIOMETRIC_ONLY`) | `organization_id`, `global_customer_id` | External & self-deletion queue |
| `device_auth_challenges` | 60 s single-use challenge, max 3 failed attempts | Kiosk `device_id` | Collection station auth only |

### 3.2 Buyer Marketplace, Central Store, Orders & Subscriptions (`084`–`086`)
| Table | Key Unique Constraints / Checks | Purpose |
|---|---|---|
| `central_store_inventory_locations`, `central_store_categories`, `central_store_products`, `central_store_stock_movements`, `central_store_audit_events` (`084`) | Central store catalog & stock | DFarm-operated catalog (`DFARM_STORE` seller) |
| `buyer_delivery_addresses` (`085`) | Buyer-scoped addresses | Coordinates, PIN, label (`HOME`/`OFFICE`/`OTHER`) |
| `buyer_seller_delivery_policies` (`086`) | `policy_key UNIQUE`, `chk_bsdp_org_scope` | Fail-closed defaults (`deliveryEnabled: false`, `codEnabled: false`, `onlinePaymentEnabled: false`) |
| `buyer_checkouts` (`086`) | `uq_buyer_checkout_idemp (buyer_membership_id, idempotency_key)` | Parent checkout envelope |
| `buyer_seller_orders` (`086`) | `order_number UNIQUE`, `chk_bso_org_scope` | Split seller orders (`DAIRY` vs `DFARM_STORE`) |
| `buyer_order_items`, `buyer_order_status_history` (`086`) | Linked to `buyer_seller_orders` | Line items & state history |
| `buyer_inventory_reservations` (`086`) | `uq_bir_order_item (seller_order_id, source_type, source_product_id)` | Stock holds |
| `buyer_payment_transactions`, `buyer_payment_allocations`, `buyer_webhook_events`, `buyer_refunds` (`086`) | `idempotency_key UNIQUE`, `uq_bpa_tx_order`, `uq_bwe_provider_event (provider, event_id)` | Payment ledger (ONLINE currently `503` unconfigured!) |
| `buyer_subscriptions`, `buyer_subscription_executions` (`086`) | `subscription_ref UNIQUE`, `uq_bsub_exec_date (subscription_id, scheduled_date)` | COD-only recurring milk deliveries (`DAILY`, `ALTERNATE_DAYS`, `WEEKLY`) |
| `buyer_notification_outbox` (`086`) | `dedupe_key UNIQUE` | `IN_APP_STORED` notifications + durable `COD_CASHBOOK_SYNC` / `COD_CASHBOOK_REVERSAL_SYNC` outbox (unstaged edits!) |

---

## 4. Tenant-Operational Database Entities & Relationships

All tenant tables isolate rows by `organization_id` (`current_app_org_id()` RLS + `service_role` bypass).

| Domain | Tables | Key Unique Constraints / Integrity Notes |
|---|---|---|
| **Core Farmer & Biometrics** | `customers`, `customer_consent_records`, `customer_status_history`, `face_model_versions`, `face_enrollments`, `biometric_retention_records` | `uq_active_customer_face_template (customer_id, model_version_id) WHERE status='ACTIVE'`; code enforces `MAX_ACTIVE_TEMPLATES_PER_CUSTOMER = 3` by silently superseding oldest active |
| **RFID** | `rfid_cards`, `rfid_card_assignments` | `uq_rfid_card_uid_per_org`, `uq_active_card_assignment`, `uq_active_customer_card` |
| **Milk Collection & Devices** | `milk_collections` (039 org idempotency), `devices`, `device_sync_state` | Note: `net_weight` mixes `KG` & `LITERS` across historical ingestion paths — client guards aggregates via `resolveQuantityUnitConsistency()` |
| **Billing, Ledger & Treasury** | `ledger_transactions`, `monthly_bills`, `dairy_cash_bank_entries` (`uq_dairy_cash_bank_entries_org_id`) | Cross-plane link: unstaged `BuyerOrderService` mirrors COD collection/reversal into `dairy_cash_bank_entries` |
| **Advances (`062`/`066`)** | `customer_advances`, `customer_advance_recoveries` | `uidx_customer_advances_org_idem`, `uidx_customer_advances_org_number`, `uq_adv_recovery_org_idem`, `uidx_adv_rec_active_bill_adv` |
| **Annual Bonus (`064`/`070`)** | `annual_bonus_periods`, `annual_bonus_schemes`, `annual_bonus_eligibility_rules`, `annual_bonus_allocations`, `annual_bonus_calculation_snapshots`, `annual_bonus_approvals`, `annual_bonus_posting_failures`, `annual_bonus_idempotency_records`, `annual_bonus_audit_logs` | `uq_bonus_alloc_scheme_cust`, `uq_bonus_alloc_one_ledger_txn`, `uq_bonus_idem_org_op_key` |
| **Mobile Offline Sync (`072`)** | `mobile_offline_outbox_receipts`, `mobile_offline_entity_versions`, `mobile_offline_sync_cursors` | `uq_mobile_offline_outbox_org_idem (organization_id, idempotency_key)`, `uq_mobile_offline_entity_key`, `uq_mobile_offline_sync_cursor` |
| **Dairy Store (`083`)** | `dairy_store_categories`, `dairy_store_products`, `dairy_store_stock_movements` | `uq_dairy_store_categories_org_slug`, `uq_dairy_store_products_org_sku` |
| **Support (`065`/`071`)** | `dairy_support_sla_configs`, `dairy_support_tickets`, `dairy_support_ticket_comments`, `dairy_support_ticket_history`, `dairy_support_ticket_attachments`, `dairy_support_sla_breach_events`, `dairy_support_notifications_log`, `dairy_kb_articles` | `uq_dairy_ticket_org_num`, `uq_sla_breach_org_ticket_type`, `uq_support_notif_org_dedupe` |
| **Notifications** | `customer_notifications` | Minimal REST endpoint returns last 50 rows |

---

## 5. Cross-Plane Consistency & Unstaged Working-Tree Edits

### 5.1 Cross-Plane Discrepancy Found (`SOURCE VERIFIED`)
- **`AccountDeletionService.ts:1288-1318`**: `revokeDevicesIfNoRemainingActiveContexts()` checks only `customer_dairy_memberships` (`APPROVED`/`PENDING_APPROVAL`) and `users` (`ACTIVE`). It **ignores `customer_buyer_memberships`**! Deleting a user's last Farmer account can revoke their personal devices even while they hold an active `MILK_BUYER` account.
- **In-memory Idempotency Stores**: `biometricUpdateIdempotencyStore` (15m TTL, max 1000) and `registrationIdempotencyStore` are **process-memory only** — lost on backend restart/redeploy (`customers.routes.ts`).
- **Dual `/api/v1/auth` mount**: `app.ts:107` and `app.ts:111` layer two separate auth routers.

### 5.2 Unstaged User Modifications Affecting Backend/Customer/Buyer (`git status` — NOT altered!)
9 backend source files have pre-existing unstaged edits (plus compiled `dist/*` and untracked `dairy-admin-final-remediation.test.mjs`):
1. `services/backend/src/app.ts` — Restricts `16mb` JSON parser to 8 routes; default lowered to `1mb` (`DA-SEC-009`).
2. `services/backend/src/application/services/BuyerOrderService.ts` — Mirrors COD collection & reversal to tenant `dairy_cash_bank_entries` via `buyer_notification_outbox` (`COD_CASHBOOK_SYNC` / `COD_CASHBOOK_REVERSAL_SYNC`).
3. `services/backend/src/application/services/BuyerPaymentService.ts` — Mirrors compensating Cash Book `OUTFLOW` on refunded COD Dairy orders (`DA-BUG-015`).
4. `services/backend/src/presentation/routes/dairies.routes.ts` — Blocks `hasOwnShop` changes via `PATCH /dairies/:id/config` (`400 HAS_OWN_SHOP_IMMUTABLE`).
5. `services/backend/src/application/services/AdvanceService.ts` — Dairy-timezone `entry_date` on advance recovery/reversal cashbook inserts.
6. `services/backend/src/application/services/RetailAndBulkMilkSalesService.ts` — Dairy-timezone `entry_date` on retail refund & bulk reversal cashbook inserts.
7. `services/backend/src/modules/employees/payroll.service.ts` — `FOR UPDATE OF ps` lock + dairy-timezone `entry_date`.
8. `services/backend/src/integrations/vision/VisionOcrProvider.ts` — Removes `timer.unref?.()`.
9. `services/backend/src/modules/rates/rate.service.ts` — 93 lines modified (not inspected line-by-line).
