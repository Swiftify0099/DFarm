# DFarm Customer Mobile App — API, Database, Sync & External Integration Matrix

> **Evidence Scope Notice**: Read-only discovery on branch `fix/category-aware-milk-measurement-parity`, commit `4e442b222145177eef9f2469b0224e90670b41c0`. All API routes and tables are **`SOURCE VERIFIED`**; live DB/network execution is **`NOT VERIFIED`**.

---

## 1. Frontend-to-API Matrix (Key Routes by Functional Area)

| Func ID | Screen / Component | User Action | Method | API Route (`/api/v1` prefix) | Online/Offline | Status |
|---|---|---|---|---|---|---|
| `CM-AUTH-001` | `unified-login.tsx` | Request OTP | `POST` | `/auth/unified/otp/request` | Online-only | `SOURCE VERIFIED` |
| `CM-AUTH-002` | `unified-verify-otp.tsx` | Verify OTP & resolve | `POST` | `/auth/unified/otp/verify` | Online-only | `SOURCE VERIFIED` |
| `CM-AUTH-003` | `account-context.tsx` / `ContextSwitchModal` | List / select context | `GET` / `POST` | `/auth/unified/contexts`, `/auth/unified/context/select` | Online-only | `SOURCE VERIFIED` |
| `CM-AUTH-005` | `api-client.ts` | Single-flight refresh / logout | `POST` | `/auth/refresh-token`, `/auth/logout` | Online-only | `SOURCE VERIFIED` |
| `CM-AUTH-006` | `staff-invite-activate.tsx` | Validate / OTP / Activate invite | `GET` / `POST` | `/staff/invitations/{validate,otp/request,activate}` | Online-only | `SOURCE VERIFIED` |
| `CM-LEGACY-AUTH-001/002` | `login.tsx`, `verify-otp.tsx` | Legacy OTP (no device bind!) | `POST` | `/auth/customer/{request-otp,verify-otp}` | Online-only | `SOURCE VERIFIED` |
| `CM-LEGACY-AUTH-003` | `select-dairy.tsx`, `DairySwitchModal` | Switch dairy | `GET` / `POST` | `/customers/memberships`, `/customers/switch-dairy` | Online-only | `SOURCE VERIFIED` |
| `CM-DEV-001/002` | `DeviceSecurityView.tsx` | List / Register / Revoke / Alert Read | `GET` / `POST` | `/auth/unified/devices`, `/devices/register`, `/devices/:id/revoke`, `/devices/alerts/:id/read` | Online-only | `SOURCE VERIFIED` |
| `CM-DEV-003` | `device-recovery.tsx` | Primary device OTP recovery | `POST` | `/auth/unified/devices/recovery/{otp/request,complete}` | Online-only | `SOURCE VERIFIED` (routing bug) |
| `CM-DAIRY-001` | `dairy-discovery.tsx` | Nearby dairies | `GET` | `/dairies/nearby` (public) | Online-only | `SOURCE VERIFIED` |
| `CM-ONB-001` | `register.tsx` | Register farmer | `POST` | `/customers/register` | Online-only | `SOURCE VERIFIED` |
| `CM-FACE-001/002` | `face-enroll.tsx`, `update-face.tsx` | Readiness / Embed / Update | `GET` / `POST` | `/identity/face/readiness`, `/identity/face/detect-and-embed`, `/customers/:id/biometrics/update` | Online-only | `SOURCE VERIFIED` |
| `CM-ONB-002` | `pending-approval.tsx` | Poll status (10s) | `GET` | `/customers/:id/status` | Online-only | `SOURCE VERIFIED` |
| `CM-HOME-001` | `(main)/index.tsx` | Farmer profile + SSE | `GET` / `POST` | `/customers/me`, `/customers/events/ticket`, `/customers/events` | Online-only | `SOURCE VERIFIED` |
| `CM-COL-001..003` | `(main)/collection.tsx` | History / Summary / Receipt / PDF | `GET` | `/collections/{history,summary/monthly,transactions/:id/receipt,export/pdf}` | Online-only | `SOURCE VERIFIED` |
| `CM-BILL-001..002` | `(main)/bills.tsx` | List / Detail / PDF | `GET` | `/bills`, `/bills/:billId`, `/bills/:billId/pdf` | Online-only | `SOURCE VERIFIED` |
| `CM-LEDGER-001..003` | `(main)/ledger.tsx` | Account / Entries / Advance Req / Bonus | `GET` / `POST` | `/ledger/{accounts/:id,entries,advances/request}`, `/bonus/my*` | Online-only | `SOURCE VERIFIED` |
| `CM-SUPPORT-001..002` | `(main)/support.tsx` | Tickets CRUD / comments / attachments | `GET` / `POST` / `PATCH` | `/support/tickets*`, `/support/kb` | Online-only | `SOURCE VERIFIED` |
| `CM-NOTIF-001` | Farmer Notifications | List last 50 / Read | `GET` / `POST` | `/notifications`, `/notifications/:id/read` | Online-only | `SOURCE VERIFIED` (no push) |
| `CM-LEGAL-002` | `LegalPrivacyDeletionViews.tsx` | External account deletion (raw `fetch`!) | `GET` / `POST` | `/public/account-deletion/{policy,otp/request,requests,status}` | Online-only | `SOURCE VERIFIED` |
| `CM-BUYER-HOME-001` | `(buyer)/index.tsx`, `explore.tsx`, `product/*` | Catalog & search | `GET` | `/buyer/me`, `/buyer/catalog/{home,milk,dairy-store,central-store,search,products/:type/:id}` | Online-only | `SOURCE VERIFIED` |
| `CM-BUYER-CART-001` | `(buyer)/cart.tsx` | Refresh prices/stock | `POST` | `/buyer/cart/refresh` | Online-only | `SOURCE VERIFIED` |
| `CM-BUYER-ADDR-001..003` | `(buyer)/addresses.tsx` | CRUD + select address | `GET`/`POST`/`PATCH`/`DELETE` | `/buyer/addresses*` | Online-only | `SOURCE VERIFIED` |
| `CM-BUYER-CHK-001..002` | `(buyer)/checkout.tsx` | Quote & place order | `POST` | `/buyer/checkout/{quote,place}` (`ONLINE` → `503`) | Online-only | `SOURCE VERIFIED` |
| `CM-BUYER-ORD-001..003` | `(buyer)/orders.tsx` | Checkouts / detail / cancel | `GET` / `POST` | `/buyer/checkouts*`, `/buyer/orders/:id`, `/buyer/orders/:id/cancel` | Online-only | `SOURCE VERIFIED` |
| `CM-BUYER-SUB-001..003` | `(buyer)/subscriptions.tsx` | CRUD + pause/resume/skip/cancel (COD) | `GET` / `POST` | `/buyer/subscriptions*` | Online-only | `SOURCE VERIFIED` |
| `CM-BUYER-NOTIF-001` | `(buyer)/notifications.tsx` | List / read (in-app only) | `GET` / `POST` | `/buyer/notifications`, `/buyer/notifications/:id/read` | Online-only | `SOURCE VERIFIED` |
| `CM-STAFF-HOME-001` | `(staff)/index.tsx` + `RoleHomeScreens` | Metrics, sessions, SSE, health | `GET` / `POST` | `/dashboard/metrics`, `/collections/sessions*`, `/dairy-admin/events*`, `/health/live`, `/reports/cash-bank-book`, `/payments/batches`, `/ledger/advances/report`, `/feed/{products,financial-summary}`, `/customers/pending` | Online-only | `SOURCE VERIFIED` |
| `CM-STAFF-MOD-001` | `MilkCollectionModuleView` | Intake, preview, adjust, receipt | `GET` / `POST` | `/dairies/:id/measurement-config`, `/rate-charts/preview`, `/collections/{intake,transactions,transactions/:id/adjust,transactions/:id/receipt}`, `/rfid/lookup` | Online-only (locked) | `SOURCE VERIFIED` |
| `CM-STAFF-MOD-002` | `FarmersModuleView` | List, detail, edit, lifecycle | `GET`/`POST`/`PATCH` | `/customers`, `/customers/pending`, `/customers/:id/{approve,reject,suspend,reactivate}` | Online-only | `SOURCE VERIFIED` |
| `CM-STAFF-MOD-004` | `BillingPaymentsModuleView` | Bills, payables, payouts, batches | `GET` / `POST` | `/bills*`, `/payments/{payable-customers,batches,:id/mark-submitted}`, `/payments` | Online-only | `SOURCE VERIFIED` |
| `CM-STAFF-MOD-005` | `AdvancesModuleView` | Report, list, request/workflow | `GET` / `POST` | `/ledger/advances*` | Online-only (locked) | `SOURCE VERIFIED` |
| `CM-STAFF-MOD-006` | `LedgerModuleView` | Cash/bank book, adj, snapshot | `GET` / `POST` | `/reports/cash-bank-book`, `/ledger/{accounts/:id,adjustment}` | Online-only | `SOURCE VERIFIED` |
| `CM-STAFF-MOD-007` | `BonusModuleView` | Periods, summary, schemes workflow | `GET` / `POST` | `/bonus/{periods,summary,schemes*}` | Online-only | `SOURCE VERIFIED` |
| `CM-STAFF-MOD-008` | `StockInventoryModuleView` | 8 feed inventory tabs | `GET` / `POST` | `/feed/{products,categories,movements,sales,stock,suppliers,supplier-payments,purchases,customer-outstanding,repayments,returns,cash-ledger,financial-summary}` | Online-only | `SOURCE VERIFIED` |
| `CM-STAFF-MOD-009` | `DairyStoreMobileView` | Access, offerings, CRUD, image | `GET`/`POST`/`PATCH` | `/dairy-store/{access,milk-offerings,products*}` | Online-only (**no guard!**) | `SOURCE VERIFIED` |
| `CM-STAFF-MOD-010` | `RetailDispatchModuleView` | Retail sales, payments, bulk dispatch | `GET` / `POST` | `/sales/{rates,retail*,bulk-buyers,bulk-dispatch*}` | Online-only (locked) | `SOURCE VERIFIED` |
| `CM-STAFF-MOD-011` | `RateChartsModuleView` | Charts, cells, draft, OCR, approve, activate | `GET`/`POST`/`PUT` | `/rate-charts*` | Online-only | `SOURCE VERIFIED` |
| `CM-STAFF-MOD-012` | `ReportsHubView` / `analytics.tsx` | 19 reports + 8 farmer docs + export | `GET` | `/reports/*`, `/reports/farmer-documents/:docType` | Online-only | `SOURCE VERIFIED` |
| `CM-STAFF-MOD-013` | `BiometricsRfidModuleView` | Face readiness + RFID CRUD | `GET` / `POST` | `/identity/face/readiness`, `/rfid/{,lookup,assign,mark-lost,unassign}` | Online-only | `SOURCE VERIFIED` |
| `CM-HW-001/002` | `HardwareDiagnosticsPanel` + `EkomilkCalibrationSection` | Kiosk register/revoke/diag + calibration | `GET`/`PUT`/`POST` | `/devices*`, `/devices/:id/calibration/*` | Online-only (BLE keypad fires offline!) | `SOURCE VERIFIED` |
| `CM-SYNC-001` | `HttpOutboxSyncTransport` | Outbox batch upload (unwired UI) | `POST` / `GET` | `/sync/outbox/batch`, `/sync/outbox/status` | Sync layer | `SOURCE VERIFIED` |

---

## 2. Local Database Matrix (SQLite / IndexedDB)

| Func ID | SQLite Table / Store | Operation | Local ID | Server ID | Outbox Entry? | Current Runtime Status |
|---|---|---|---|---|---|---|
| `CM-OFFLINE-002` | `schema_migrations` | Read/Insert | `version` (1) | N/A | No | Active on init (`ddfarm_customer_offline.db`) |
| `CM-OFFLINE-003` | `local_entities` | Upsert/Read (6 allowlisted types only) | `(org,actorType,actorId,entityType,entityId)` | `server_version` | Optional | **Allowlist-locked** to 6 non-sensitive drafts |
| `CM-OFFLINE-004` | `outbox_events` | Enqueue/Claim/Update | `id` (UUID v4) | `server_record_id` | Yes | **NO business UI enqueues here today** |
| `CM-OFFLINE-005` | `offline_conflicts` | Upsert/List/Resolve | `id` | `outbox_event_id` FK | Linked | No Conflict Review UI screen |
| `CM-OFFLINE-006` | `sync_metadata` | Upsert/Read | `scope_key` | `server_version`/`cursor` | No | Updated by `SyncCoordinator` |
| `CM-I18N-001` | `SecureStore` / `localStorage` | Read/Write | `ddfarm_preferred_locale` | N/A | No | **Active offline** |
| `CM-BUYER-CART-001` | Web `window.localStorage` ONLY | Read/Write | Cart store key | N/A | No | **Web-only** (in-memory on native!) |

---

## 3. Backend Database Matrix (Summary of Key Write Endpoints)

| API | Backend Service | DB Plane | Primary Entities (R/W) | Audit / Outbox Event |
|---|---|---|---|---|
| `POST /auth/unified/otp/verify` | `UnifiedAccountResolutionService` + `PersonalDeviceService` | Control-Plane + Tenant | `unified_otp_challenges` (RW), `global_mobile_app_devices` (RW), `global_mobile_app_sessions` (W) | `global_mobile_app_device_events`, `NEW_SECONDARY_DEVICE` alert |
| `POST /customers/register` | `customers.routes.ts` | Control-Plane + Tenant | `global_customer_identities` (RW), `customer_dairy_memberships` (W), `customers` (W), `face_enrollments` (W) | `customer_status_history`, `customer_consent_records` |
| `POST /collections/intake` | `collections.routes.ts` | Tenant | `milk_collections` (W), `rate_charts` (R), `dairy_centers` (R) | SSE event broadcast |
| `POST /bills/generate` | `bills.routes.ts` | Tenant | `monthly_bills` (W), `milk_collections` (R), `customer_advance_recoveries` (RW) | Ledger/Bill refs |
| `POST /payments` | `payments.routes.ts` | Tenant | `ledger_transactions` (W), `dairy_cash_bank_entries` (W) | Payment receipt |
| `POST /bonus/schemes/:id/post` | `bonus.routes.ts` | Tenant | `annual_bonus_allocations` (W), `ledger_transactions` (W) | `annual_bonus_audit_logs` |
| `POST /buyer/checkout/place` | `BuyerOrderService` | Control-Plane (+ Tenant mirror!) | `buyer_checkouts` (W), `buyer_seller_orders` (W), `buyer_inventory_reservations` (W), `dairy_cash_bank_entries` (W on COD confirm via unstaged edit) | `buyer_order_status_history`, `buyer_notification_outbox` |
| `POST /sync/outbox/batch` | `MobileOfflineSyncService` | Control-Plane + Tenant | `global_mobile_app_devices` (R), `mobile_offline_outbox_receipts` (RW), `mobile_offline_entity_versions` (RW), `mobile_offline_sync_cursors` (RW) | Per-event ACK receipt hash |
| `POST /public/account-deletion/requests` | `AccountDeletionService` | Control-Plane | `account_deletion_requests` (W) | `account_deletion_audit_events` |

---

## 4. Sync Matrix

| Operation | Offline Behavior Today | Outbox Status (Engine) | Retry Behavior | Server Response | Local Update | Duplicate Protection |
|---|---|---|---|---|---|---|
| 6 Allowlisted Drafts (e.g., `CLIENT_NOTE`) | Allowed in engine (no UI wired) | `PENDING` → `SYNCING` → `SYNCED` | Exp backoff `1s→5m` +25% jitter, 8 attempts (unbounded on net/timeout) | `APPLIED` / `DUPLICATE` / `CONFLICT` / `403` / `422` | `retention_until = +7d` | `UNIQUE(org, idempotency_key)` + SHA-256 `request_hash` |
| `MILK_COLLECTION`, `RETAIL_SALE`, `ADVANCE` | **Blocked at runtime** (allowlist lock + unwired) | Would enqueue `PROVISIONAL_OFFLINE` | Same | Server checks center unit + `RateService.calculateRate()` | Would create `offline_conflicts` on mismatch | Same + `server_version` |
| `BILL_PAYMENT`, `PAYMENT`, `BULK_DISPATCH` | Online-only | Prohibited | N/A | `ONLINE_ONLY_OPERATION_PROHIBITED` | N/A | Server idempotency keys |
| `BIOMETRIC_DATA` | Prohibited everywhere | Prohibited | N/A | `BIOMETRIC_OFFLINE_SYNC_PROHIBITED` | N/A | N/A |

---

## 5. External Integration Matrix

| Integration | Purpose | Trigger | Data Flow | Failure Behavior | Required Permission |
|---|---|---|---|---|---|
| **Google Maps JS API (`BuyerAddressMap.dom.tsx`)** | Interactive pin drop map for Buyer delivery address | Open Addresses screen | Browser `<script src="maps.googleapis.com/maps/api/js?key=...">` | **`EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` missing in `.env`** → shows dashed blocker card + manual coords | `INTERNET`, `ACCESS_FINE_LOCATION` |
| **Dove OTP / SMS (`DoveOtpService`)** | Server-side OTP delivery | Login / recovery / deletion | Backend → SMS gateway (`smsService.ts` stub on client) | `previewOtp` only in strict test mode; 5m TTL, 60s resend | None on client |
| **Backend Vision OCR (`VisionOcrProvider`)** | Extract rate chart cells from image/PDF | Rate Charts OCR tab | Base64 image/PDF → `POST /rate-charts/ocr-extract` | Editable review grid (never auto-published) | `CAMERA`, `READ_EXTERNAL_STORAGE` |
| **Backend Face Inference (YuNet + SFace)** | Detect + embed 5 face photos | Onboarding / Update Face | `takePictureAsync` → `POST /identity/face/detect-and-embed` | Error banner; 5 samples required | `CAMERA` |
| **Buyer Payment Gateway** | Online checkout payments | Select `ONLINE` at checkout | **Unconfigured** (`BUYER_PAYMENT_PROVIDER` / webhook secret absent) | Returns `503 PAYMENT_PROVIDER_NOT_CONFIGURED` | N/A |
| **ESP32 BLE / EKOMILK KAM98-2A** | Live milk fat/SNF/CLR + keypad | Staff Milk Collection / Calibration | BLE GATT NUS (`6e400001-...`) | 3 auto-reconnects; manual override fallback | `BLUETOOTH_SCAN`, `BLUETOOTH_CONNECT`, `LOCATION` |
| **ESC/POS Thermal Printer** | Receipt printing | Print / Reprint slip | Bluetooth SPP (`00001101-...`) | Fallback local snapshot on receipt GET error | `BLUETOOTH_CONNECT` |
| **USB HID RFID Reader** | Farmer card lookup | Scan / Collection RFID input | Keyboard wedge (2.5s debounce) → `/rfid/lookup` | Manual search fallback | None |
| **FCM / Push Notifications** | Mobile push alerts | **Not wired** | `modules/notifications/routes/*` unmounted! | In-app only (`IN_APP_STORED` / last 50 poll) | None |
