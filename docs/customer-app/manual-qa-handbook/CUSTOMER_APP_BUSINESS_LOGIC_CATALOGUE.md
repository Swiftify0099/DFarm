# DFarm Customer Mobile App — Business Logic Catalogue

> **Evidence Scope Notice**: Branch `fix/category-aware-milk-measurement-parity`, commit `4e442b222145177eef9f2469b0224e90670b41c0`. Details verified from source code (`SOURCE VERIFIED`); live DB/Android runtime execution is **`NOT VERIFIED`**. Companion docs: `CUSTOMER_APP_FORM_FIELD_INVENTORY.md` (inputs/fields), `CUSTOMER_APP_API_DATABASE_SYNC_MATRIX.md` (API/DB mappings), `CUSTOMER_APP_BUSINESS_WORKFLOW_BLUEPRINT.md` (step-by-step sequences).

---

## Key Business Logic Rules by Domain (`CM-*`)

### 1. Boot, Unified Auth & Multi-Role Isolation (`CM-SPLASH-*`, `CM-AUTH-*`, `CM-LEGACY-AUTH-*`)
- **Business Purpose**: One binary serves Farmers, Milk Buyers, and Dairy Staff while strictly excluding platform-level admins (`SUPER_ADMIN`, `PLATFORM_OPERATOR`).
- **Preconditions**: Verified mobile number; OTP TTL 5 min, resend cooldown 60 s, max 5 tries (`DoveOtpService.ts:80-82`).
- **Core Logic**:
  - `UnifiedAccountResolutionService` queries **all** matching contexts (no `LIMIT 1` on `users`), returning routing decisions (`DIRECT_FARMER_DASHBOARD`, `DIRECT_BUYER_DASHBOARD`, `DIRECT_STAFF_DASHBOARD`, `CONTEXT_CHOOSER`, `STAFF_DAIRY_SELECT`, `CUSTOMER_SELECT_DAIRY`, `CUSTOMER_PENDING_APPROVAL`, `CUSTOMER_MEMBERSHIP_BLOCKED`, `CUSTOMER_DAIRY_DISCOVERY`).
  - Access JWT TTL `24h` (guest `1h`); Refresh JWT TTL `30d`. Refresh is **single-use atomic** via `INSERT INTO revoked_tokens` (`503` fail-closed if DB down).
  - `hasEffectivePermission()` rejects wildcard tokens (`ALL`, `*`) and forbids role-label fallback.
  - Legacy `/auth/customer/verify-otp` skips personal device binding (backward-compat risk).
- **Reversibility**: Session clear preserves device installation ID & locale preference. Logout revokes JTIs server-side.
- **Verification Method**: Automated unit tests + Prompt 2/3 live OTP & dual-account switching tests.

### 2. Personal Device Limit & Recovery (`CM-DEV-001..004`)
- **Business Purpose**: Prevent credential sharing and unauthorized access across unlimited phones.
- **Rule**: **Max 2 active devices (`PRIMARY` + `SECONDARY`)** per verified person across all roles/dairies, enforced by mutex + `FOR UPDATE` + partial unique indexes + DB trigger `enforce_max_two_active_mobile_devices()`.
- **Error Behavior**: 3rd device rejected `409 DEVICE_LIMIT_REACHED`. Direct `PRIMARY` revoke rejected `403 PRIMARY_RECOVERY_REQUIRED`; requires OTP-verified recovery. Revoked devices get `401 MOBILE_DEVICE_REVOKED` → immediate client logout.
- **Reversibility**: Revocation is irreversible for that session version (device must re-link if a slot is free).
- **Verification Method**: Prompt 3/4 3-device conflict, reinstall, and revocation tests.

### 3. Onboarding, Dairy Selection & Biometrics (`CM-DAIRY-001`, `CM-ONB-*`, `CM-FACE-*`)
- **Business Purpose**: Allow farmers to locate their local dairy, self-register with face identity proof, and track admin approval.
- **Rule**: Dairy selection occurs **before** farmer registration. Face enrollment requires **5 samples** (`REQUIRED_FACE_SAMPLES = 5`), server-side YuNet + SFace 128-D L2-normalized embedding. DB enforces 1 active template per `(customer_id, model_version_id)` and code sets `MAX_ACTIVE_TEMPLATES_PER_CUSTOMER = 3` (silently supersedes oldest active — **no 409**).
- **Error Behavior**: `faceEnrollmentService` falls back `/identity/face/readiness` → `/health/live` on 404/403 `UNMAPPED_IDENTITY`. No cross-customer/reinstall duplicate face rejection exists!
- **Downstream Impact**: Pending farmers appear in Staff `FarmersModuleView` and Dairy Admin approval queues.
- **Reversibility**: Staff can Approve, Reject, Suspend, or Reactivate (`customer_status_history`).

### 4. Farmer Milk History, Bills, Ledger, Advances & Bonus (`CM-COL-*`, `CM-BILL-*`, `CM-LEDGER-*`)
- **Business Purpose**: Transparent farmer passbook eliminating manual notebook disputes.
- **Critical Mathematical Rule (`resolveQuantityUnitConsistency`)**: Historical `milk_collections.net_weight` mixes `KG` and `LITERS` ingestion paths without density conversion. Client **fail-closes** aggregate quantity displays when units are mixed or unverified (`isQuantityAggregateSafe: false`) — never displays bogus `KG + L` sums!
- **Advance Request**: Farmer submits request (`POST /ledger/advances/request`); Dairy staff handles approve/reject/disburse/recover.
- **Annual Bonus**: Read-only self-service allocation & PDF download (`GET /bonus/my*`).
- **Reversibility**: Farmer portal is read-only for collections, bills, ledger entries, and bonuses.

### 5. Buyer Fresh Milk & Storefront (`CM-BUYER-*`)
- **Business Purpose**: Enable consumers (`MILK_BUYER`) to order fresh dairy milk, Dairy Store SKUs (`has_own_shop = TRUE`), and DFarm Central Store products.
- **Core Logic**:
  - Delivery policy (`buyer_seller_delivery_policies`) is **fail-closed by default** (`deliveryEnabled`, `codEnabled`, `onlinePaymentEnabled` = `false`) and PIN-code scoped (completely independent of Dairy discovery GPS radius!).
  - Mixed cart checkout splits atomically into separate `DAIRY` and `DFARM_STORE` `buyer_seller_orders` with `buyer_inventory_reservations`.
  - Subscriptions (`DAILY`/`ALTERNATE_DAYS`/`WEEKLY`) are strictly **COD per delivery**.
  - Online payments return `503 PAYMENT_PROVIDER_NOT_CONFIGURED` (no gateway SDK installed).
  - Notifications stored in `buyer_notification_outbox` as `IN_APP_STORED` only.
- **Unstaged Backend Rule**: `BuyerOrderService` & `BuyerPaymentService` mirror COD collections/reversals/refunds into tenant `dairy_cash_bank_entries`.
- **Reversibility**: Orders can be cancelled via `/buyer/orders/:id/cancel` (creates status history + reverses reservations/COD mirror where applicable).

### 6. Staff Operational Modules (`CM-STAFF-MOD-001..014`)
- **Milk Collection (`MOD-001`)**: Requires open server shift (`/collections/sessions/active`), center measurement config (`COW` vs `BUFFALO`, `snfEnabled`, `degreeEnabled`), and active rate chart. Machine readings require fresh verified BLE frames; `MANUAL_OVERRIDE` demands `overrideReason >= 3` chars. Live rate preview debounced 350ms (`AbortController`). Receipt prints via ESC/POS with local fallback snapshot.
- **Farmers (`MOD-002`)**: Directory, detail edit, approve/reject/suspend/reactivate. No new-farmer creation form here.
- **Billing & Payments (`MOD-004`)**: Bill generation (optional advance recovery), cancellation, payout posting (`BANK_TRANSFER`/`CASH`/`UPI`), batch submission (`mark-submitted`). Online-only (Tier 4).
- **Advances (`MOD-005`)**: Full lifecycle Request → Approve (supports solo-owner `makerCheckerOverrideReason >= 5`) / Reject → Disburse (`CASH` hardcoded) → Recover (`MANUAL_CASH` hardcoded).
- **Ledger (`MOD-006`)**: Cash/Bank inflow/outflow entries (`idempotencyKey`), farmer balance snapshot, manual credit/debit adjustments.
- **Bonus (`MOD-007`)**: Create period → Calculate → Submit → Approve → Post to Ledger.
- **Stock & Feed Inventory (`MOD-008`)**: 8-tab SKU ledger strictly preserving each SKU's `baseUnit` (never sums bags + kg + liters!).
- **Dairy Store (`MOD-009`)**: Gated by `has_own_shop = TRUE` & `dairy_store:manage`; product CRUD, price, atomic `ADD`/`SUB`/`SET` stock, availability cycle, image upload.
- **Retail & Bulk Dispatch (`MOD-010`)**: Retail counter milk sales (`CASH`/`UPI`/`ONLINE`) + balance payments; Bulk tanker dispatch → receive → settle (Tier 4 online-only).
- **Rate Charts (`MOD-011`)**: 6-tab authoring (`FAT_ONLY`/`FAT_SNF`/`FAT_SNF_DEGREE`) + Vision OCR draft import (never auto-published; requires Submit → Approve → Activate).
- **Reports Hub (`MOD-012`)**: 19 owner/operations reports + 8 farmer document types; 4 reports strictly require org-wide scope. Exports PDF/Excel/CSV/Print.
- **Biometrics & RFID (`MOD-013`)**: Metadata-only face readiness + RFID lookup/assign/mark-lost/unassign (unique active card per customer/org).
- **Settings (`MOD-014`)**: Read-only config, staff roster, offline encryption status, and embedded hardware diagnostics.

### 7. Hardware & Calibration (`CM-HW-001..007`)
- **EKOMILK BLE Transport**: Strictly gates BLE RX writes to keypad regex `^KEY\|[1-9][0-9]{0,9}\|(MODE|UP|DOWN|OK)$` to prevent arbitrary commands.
- **Calibration Safety**: Owner/Admin-only (`CALIBRATION_OWNER_ADMIN_ROLES`). Developer Mode requires visual LCD confirmation checkbox; Auto Sequence intentionally blocked (`HARDWARE_SEQUENCE_NOT_VERIFIED_CODE`); adjustments use fixed-point ±0.10 marked `UNVERIFIED_OEM_CHANNEL` and require manual confirmation with observed after-value.

### 8. Offline Policy, Sync & Localization (`CM-OFFLINE-*`, `CM-SYNC-*`, `CM-I18N-*`)
- **Fail-Closed Offline Rule**: While `strictNonSensitiveAllowlistEnforced === true`, **zero** PII/financial/business entities may enter SQLite/IndexedDB. Sensitive conflicts forbid blind LWW (`FORBIDDEN_AUTO_LWW_OVERRIDE`). `BIOMETRIC_DATA`, `BILL_PAYMENT`, `PAYMENT`, and `BULK_DISPATCH` are permanently banned from offline queues.
- **Localization Rule**: `formatLocalizedNumber` uses `en-IN` grouping uniformly across `en`/`mr`/`kn` so Indian lakh/crore notation matches across scripts; milk units never auto-convert between `KG` and `LITERS`.
