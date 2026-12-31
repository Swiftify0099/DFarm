# DFarm Customer Mobile App — Business Workflow Blueprint

> **Evidence Scope Notice**: Read-only discovery on branch `fix/category-aware-milk-measurement-parity`, commit `4e442b222145177eef9f2469b0224e90670b41c0`, app `apps/dfarm-customer-app`. All flows reflect **actual implemented source behavior** (`SOURCE VERIFIED`); runtime verification on Android is **`NOT VERIFIED`**.

---

## Workflow A: Unified Registration & Onboarding (Farmer)
```text
App Splash (DFarmSplashScreen.tsx)
  → Unified Login (/(auth)/unified-login) — Enter mobile number
  → POST /api/v1/auth/unified/otp/request (DoveOtpService: 5m TTL, 60s resend, max 5 tries)
  → Unified Verify OTP (/(auth)/unified-verify-otp)
  → POST /api/v1/auth/unified/otp/verify (+ deviceInstallation inst_/cred_)
  → UnifiedAccountResolutionService resolves contexts:
       ├── DIRECT_FARMER_DASHBOARD → /(main)
       ├── DIRECT_STAFF_DASHBOARD → /(staff)
       ├── DIRECT_BUYER_DASHBOARD → /(buyer)
       ├── CONTEXT_CHOOSER → /(auth)/account-context
       ├── STAFF_DAIRY_SELECT → /(auth)/staff-dairy-select
       ├── CUSTOMER_SELECT_DAIRY → /(auth)/select-dairy
       ├── CUSTOMER_PENDING_APPROVAL → /(onboarding)/pending-approval
       └── CUSTOMER_DAIRY_DISCOVERY → /(onboarding)/dairy-discovery
  → Dairy Discovery (GET /api/v1/dairies/nearby?lat=&lng=) — Select Dairy BEFORE Registration
  → Farmer Registration Form (/(onboarding)/register)
  → Face Enrollment (/(onboarding)/face-enroll):
       GET /identity/face/readiness → 5× takePictureAsync → POST /identity/face/detect-and-embed
       → average & L2-normalize 128-D vector → POST /api/v1/customers/register (idempotencyKey)
  → Pending Approval (/(onboarding)/pending-approval): polls GET /customers/:id/status every 10s
       ├── APPROVED → Re-auth / Dashboard /(main)
       └── REJECTED → Re-apply (**BUG**: omits dairyId, dairyName, mobileNumber params!)
```
- **Downstream Impact**: Creates `global_customer_identities` + `customer_dairy_memberships` (control-plane), `customers` + `face_enrollments` + `customer_consent_records` (tenant DB), triggers pending queue item in Staff `FarmersModuleView` and Dairy Admin web app.
- **Note**: Dairy selection happens **before** farmer registration. Milk Buyers have **no self-registration** flow — they must be provisioned by Dairy Admin (`/api/v1/customers/buyers`).

---

## Workflow B: Farmer Profile, Device Security & Account Deletion
```text
Farmer Profile (/(main)/profile)
  → View account info, dairy association, language selector (en/mr/kn), app version
  → **GAP**: NO Edit Profile form; updateBankDetails() in useProfile.ts:73 is DEAD/unwired
  → Diagnostics (/(main)/profile/diagnostics): OfflineDatabase status, ring buffer (50 events), ping
  → Update Face (/(main)/profile/update-face): 5× server embed → POST /customers/:id/biometrics/update
  → Device Security (/(main)/security/devices): GET /auth/unified/devices, revoke SECONDARY
  → "Delete Account": does NOT call direct delete API — opens Support Ticket prefilled ACCOUNT_ACCESS + HIGH
  → External Public Deletion (/account-deletion, /delete-account):
       Direct fetch() (bypasses apiClient!) → /public/account-deletion/{otp/request,requests,status}
```
- **Downstream Impact**: Biometric update supersedes oldest active template beyond 3 (no 409 error). Device revocation increments `session_version`, revokes JTIs in `revoked_tokens`, forces `401 MOBILE_DEVICE_REVOKED` logout on revoked phone. Deletion request enters 30-day SLA queue in `account_deletion_requests`.

---

## Workflow C: Farmer Milk History & Receipt
```text
Farmer Home (/(main)) / Collection (/(main)/collection)
  → Active Dairy session (X-Dairy-Id)
  → GET /api/v1/collections/history + /summary/monthly (online-only React Query)
  → Filter by date/shift/category → Tap row for details/receipt (GET /collections/transactions/:id/receipt)
  → Export Milk Diary PDF (GET /collections/export/pdf via report-export.service / milk-diary-export)
  → Realtime updates via SSE GET /customers/events (8s polling fallback)
```
- **Downstream Impact**: Read-only consumer of `milk_collections` written by Staff mobile / Collection kiosk / Dairy Admin. Uses `resolveQuantityUnitConsistency()` so mixed `KG`+`LITERS` totals are never falsely summed.

---

## Workflow D: Farmer Bills, Ledger, Advances & Annual Bonus
```text
Bills (/(main)/bills)
  → GET /api/v1/bills → Bill detail (GET /bills/:billId) → Download PDF (GET /bills/:billId/pdf)
Ledger (/(main)/ledger)
  → GET /api/v1/ledger/accounts/:id + /entries → Outstanding balance & debit/credit history
  → Advance Request (POST /ledger/advances/request) → enters Staff AdvancesModuleView queue
  → Annual Bonus view (GET /bonus/my, /bonus/my/:allocationId, /pdf)
```
- **Downstream Impact**: Payments are NOT initiated by Farmer in mobile app; Farmer views settlements posted by Dairy Admin/Staff (`monthly_bills`, `ledger_transactions`, `customer_advances`, `annual_bonus_allocations`).

---

## Workflow E: Staff Milk Collection (Online-Only Today)
```text
Staff Home / Scan / Module (/(staff)/module/milk-collection)
  → Verify center scope + active server shift (/collections/sessions/active)
  → Load measurement config (/dairies/:id/measurement-config) + active rate charts (/rate-charts)
  → Search Farmer (/customers) OR Lookup RFID (/rfid/lookup)
  → Optional BLE EKOMILK KAM98-2A stream (auto-fills verified fresh reading) OR Manual Override (reason >= 3 chars)
  → Debounced 350ms live rate preview (POST /rate-charts/preview)
  → Submit intake (POST /collections/intake + idempotencyKey + provenance)
  → Committed receipt card → Print/Reprint ESC/POS thermal receipt (fallback local snapshot if GET receipt fails)
  → Inline adjustment (POST /collections/transactions/:id/adjust; note default reason defect)
```
- **Downstream Impact**: Writes tenant `milk_collections`, updates shift totals, broadcasts SSE event to Farmer `(main)` & Staff `(staff)` dashboards, feeds Bills, Ledger, Reports, Bonus calculations.

---

## Workflow F: Offline Collection (DESIGNED vs ACTUAL TODAY)
- **Intended Flow** (`OfflineBusinessOperations.ts` + `SyncCoordinator.ts` + `MobileOfflineSyncService.ts`):
  Local Entry → SQLCipher SQLite (`local_entities` + `outbox_events`) → `PROVISIONAL_OFFLINE` indicator → Reconnect → `POST /api/v1/sync/outbox/batch` → Server validates device/scope/rate/idempotency → `mobile_offline_outbox_receipts` → ACK (`APPLIED`/`DUPLICATE`/`CONFLICT`) → Update local status / human review in `offline_conflicts`.
- **ACTUAL FLOW TODAY (`SOURCE VERIFIED`)**: **NOT ACTIVE.** Hardcoded `strictNonSensitiveAllowlistEnforced = true` blocks all 14 business entities (`SECURITY_PHASE6_ALLOWLIST_LOCK`), and `OfflineBusinessOperations` is never imported by any UI screen. Offline Staff collection is blocked by `OfflineSensitiveNoticeBanner`.

---

## Workflow G: Buyer Fresh Milk & Store Shopping (`(buyer)`)
```text
Buyer Login (Unified OTP → MILK_BUYER + buyer:profile:read) → /(buyer)
  → GET /buyer/catalog/home (milk, dairy-store if has_own_shop=TRUE, central-store)
  → Browse / Search (/(buyer)/explore) → GET /buyer/catalog/{milk,dairy-store,central-store,search}
  → Product Detail (/(buyer)/product/[source]/[id]) → Add to Cart (buyerCartStore — Web localStorage only!)
  → Delivery Addresses (/(buyer)/addresses): GPS / manual / Google Maps DOM (API key missing!)
       → GET/POST/PATCH/DELETE /buyer/addresses + /select
  → Cart (/(buyer)/cart) → POST /buyer/cart/refresh
  → Checkout (/(buyer)/checkout): POST /buyer/checkout/quote
       → Select payment (COD; ONLINE returns 503 PAYMENT_PROVIDER_NOT_CONFIGURED!)
       → POST /buyer/checkout/place (+ idempotencyKey)
       → Backend splits mixed cart into DAIRY & DFARM_STORE buyer_seller_orders + inventory reservations
  → Orders (/(buyer)/orders): GET /buyer/checkouts, /orders/:id, cancel (/orders/:id/cancel)
  → Subscriptions (/(buyer)/subscriptions): COD-only recurring (DAILY/ALTERNATE_DAYS/WEEKLY)
       → pause / resume / skip / cancel
```
- **Downstream Impact**: Creates control-plane `buyer_checkouts`, `buyer_seller_orders`, `buyer_inventory_reservations`, `buyer_notification_outbox` (`IN_APP_STORED`). **Unstaged backend edit**: `BuyerOrderService` & `BuyerPaymentService` mirror COD collection/reversal/refund into tenant `dairy_cash_bank_entries`!

---

## Workflow H: Device Recovery & Face/Hardware Operations
```text
Lost PRIMARY Phone → Device Recovery (/(auth)/device-recovery)
  → POST /auth/unified/devices/recovery/otp/request (isolated DEVICE_RECOVERY OTP)
  → POST /auth/unified/devices/recovery/complete (revokes old PRIMARY, binds replacement or promotes SECONDARY)
  → Redirect (**BUG**: missing MILK_BUYER → /(buyer) branch!)

EKOMILK Calibration (Settings → HardwareDiagnosticsPanel → EkomilkCalibrationSection; Owner/Admin only)
  → Connect ESP32 BLE bridge (NUS GATT) → Isolated GPIO Keypad (MODE/UP/DOWN/OK regex)
  → Visual LCD confirm Dev Mode → Encrypted 3-passcode vault → ±0.10 fixed-point adjustments + audit confirm
```

---

## Workflow I: Notifications & Support Helpdesk
- **Farmer Notifications**: Minimal `GET /api/v1/notifications` (last 50 `customer_notifications`) + `POST /:id/read`. **No FCM push tokens** (notification module routes unmounted!).
- **Buyer Notifications**: `GET /buyer/notifications` + `POST /:id/read` (`IN_APP_STORED` only; no SMS/push).
- **Staff Notifications**: Security alerts from `GET /auth/unified/devices` + Support notifications (`GET /support/notifications`, SLA analytics gated).
- **Support Tickets (Farmer & Staff)**: `GET/POST /support/tickets`, comments, attachments, assign/escalate/resolve/close/reopen (`dairy_support_tickets`). **Buyer** has static Help modal only (no ticket API).

---

## Cross-Module Impact Matrix

| Source Functionality | Immediate UI Effect | Local DB / Storage | Backend API | Server DB Effect | Downstream Module(s) Affected | Final User Result |
|---|---|---|---|---|---|---|
| Staff Milk Intake (`CM-STAFF-MOD-001`) | Receipt card + cleared inputs | None (online-only) | `POST /collections/intake` | `milk_collections` | Farmer History/Home, Bills, Ledger, Bonus, Reports, SSE | Recorded milk slip + thermal print |
| Farmer Registration + Face (`CM-ONB-002/003`) | Pending approval polling | None | `POST /customers/register` | `customers`, `face_enrollments`, `customer_dairy_memberships` | Staff Farmers pending queue, Dairy Admin web | Awaits admin approval |
| Staff Approve Farmer (`CM-STAFF-MOD-002`) | Row moves to Approved | None | `POST /customers/:id/approve` | `customers.status`, `customer_status_history` | Farmer Login unlocks `(main)`, Collection picker | Farmer can log in & deliver milk |
| Staff Generate Bill (`CM-STAFF-MOD-004`) | Bill card listed | None | `POST /bills/generate` | `monthly_bills`, `customer_advance_recoveries` | Farmer Bills, Payables, Ledger | Official settlement bill + PDF |
| Staff Record Payout (`CM-STAFF-MOD-004`) | Payable reduced | None | `POST /payments` | `payment_batches`, `ledger_transactions`, `dairy_cash_bank_entries` | Farmer Ledger/Balance, Cash Book, Reports | Payout recorded |
| Staff Post Bonus (`CM-STAFF-MOD-007`) | Scheme status `POSTED` | None | `POST /bonus/schemes/:id/post` | `annual_bonus_allocations`, `ledger_transactions` | Farmer Bonus view, Ledger | Annual bonus credited |
| Buyer Place COD Order (`CM-BUYER-CHK-002`) | Confirmation + empty cart | Clears Web `localStorage` cart | `POST /buyer/checkout/place` | `buyer_checkouts`, `buyer_seller_orders`, `buyer_inventory_reservations`, `buyer_notification_outbox` | Dairy/Central Store Orders, Stock, Cash Book (unstaged COD mirror) | Order ID(s) created |
| Device Revoke (`CM-DEV-002`) | Device marked revoked | Clears session if self | `POST /auth/unified/devices/:id/revoke` | `global_mobile_app_devices`, `global_mobile_app_sessions`, `revoked_tokens` | Revoked phone forced to login (`401`) | Frees `SECONDARY` slot |
| Locale Switch (`CM-I18N-001`) | Immediate rerender | `SecureStore` / `localStorage` | None | None | Auth/Onboarding/Farmer/Staff UI (**NOT** most Buyer screens!) | Language persists across logout |
