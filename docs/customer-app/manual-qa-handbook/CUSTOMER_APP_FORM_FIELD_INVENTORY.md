# DFarm Customer Mobile App — Form & Field Inventory

> **Evidence Scope Notice**: Read-only discovery on branch `fix/category-aware-milk-measurement-parity`, commit `4e442b222145177eef9f2469b0224e90670b41c0`, app `apps/dfarm-customer-app`. Only **verified** validation rules from source code are listed (`SOURCE VERIFIED`). Offline validation is currently unavailable for business forms (allowlist lock active).

---

## 1. Authentication, Recovery & Public Legal Forms

| Func ID | Form / Screen | Field Label | Technical Name | Type | Req? | Default | Frontend Validation | Backend Validation | DB Mapping / Notes |
|---|---|---|---|---|---|---|---|---|---|
| `CM-AUTH-001` | Unified Login (`unified-login.tsx`) | Mobile Number | `mobileNumber` / `phone` | phone | Yes | `''` | 10-digit Indian mobile normalization | `otp/request` rate limit (10/min/IP) | `unified_otp_challenges` |
| `CM-AUTH-002` | Unified Verify OTP (`unified-verify-otp.tsx`) | OTP Code | `otp` | numeric | Yes | `''` | 6-digit OTP | 5m TTL, max 5 attempts (`DoveOtpService`) | `unified_otp_challenges`, `global_mobile_app_devices` |
| `CM-LEGACY-AUTH-001` | Legacy Login (`login.tsx`) | Mobile Number | `mobileNumber` | phone | Yes | `''` | 10-digit check | `customer/request-otp` | `customer_otp_challenges` |
| `CM-LEGACY-AUTH-002` | Legacy Verify OTP (`verify-otp.tsx`) | OTP Code | `otp` | numeric | Yes | `''` | 6-digit check | Skips personal device binding! | `customer_otp_challenges` |
| `CM-AUTH-006` | Staff Invite Activate (`staff-invite-activate.tsx`) | Invite Token / Code, Mobile, OTP | `token`, `phone`, `otp` | text / phone / numeric | Yes | `''` | Non-empty / phone / OTP | `staff/invitations/validate|otp/request|activate` | `staff_invitations`, `users` |
| `CM-DEV-003` | Device Recovery (`device-recovery.tsx`) | Mobile, OTP, Device Label | `phone`, `otp`, `deviceName` | phone / num / text | Yes/Opt | `''` | Phone + OTP | Isolated `DEVICE_RECOVERY` OTP; rejects platform admins | `global_mobile_app_devices` |
| `CM-LEGAL-002` | Public Account Deletion (`LegalPrivacyDeletionViews.tsx`) | Mobile, OTP, Scope, Reason, Request ID (`DEL-YYYYMMDD-XXXXXX`) | `phone`, `otp`, `scope`, `reason`, `requestId` | phone/num/select/text | Yes/Opt | `FULL_ACCOUNT` | Basic non-empty | `/public/account-deletion/*` (`12/min/IP`), scopes `FULL_ACCOUNT`/`BIOMETRIC_ONLY` | `account_deletion_requests` (uses raw `fetch()`) |

---

## 2. Onboarding & Biometrics Forms

| Func ID | Form / Screen | Field Label | Technical Name | Type | Req? | Default | Frontend Validation | Backend Validation | DB Mapping / Notes |
|---|---|---|---|---|---|---|---|---|---|
| `CM-DAIRY-001` | Dairy Discovery (`dairy-discovery.tsx`) | Search Query / Radius | `search`, `radiusKm` | text / GPS | No | GPS coords | GPS permission fallback | `GET /dairies/nearby` | `organizations` |
| `CM-ONB-001` | Farmer Registration (`register.tsx`) | Full Name, Mobile, Village/Address, Milk Categories (`COW`/`BUFFALO`), Center (opt), Consent | `fullName`, `mobileNumber`, `village`, `milkCategories`, `centerId`, `consentAccepted` | text / phone / chips / checkbox | Yes (most) | Params from discovery | Non-empty name, category, consent | `POST /customers/register` (`15/min/IP`, in-memory idempKey) | `customers`, `customer_consent_records`, `customer_dairy_memberships` |
| `CM-FACE-001` | Face Enroll (`face-enroll.tsx`) | 5 Camera Captures | `samples[]` (base64 → 128-D vector) | camera | Yes (5) | `0/5` | `REQUIRED_FACE_SAMPLES = 5` (**BUG**: `faceDetected` stuck `true`) | `POST /identity/face/detect-and-embed` | `face_enrollments` (AES-256-GCM) |
| `CM-FACE-002` | Update Face (`profile/update-face.tsx`) | 5 Camera Captures | `samples[]` | camera | Yes (5) | `0/5` | 5 samples, online-only | `POST /customers/:id/biometrics/update` (blocks `MILK_BUYER`) | `face_enrollments` (supersedes oldest > 3) |

---

## 3. Farmer `(main)` Forms

| Func ID | Form / Screen | Field Label | Technical Name | Type | Req? | Default | Frontend Validation | Backend Validation | DB Mapping / Notes |
|---|---|---|---|---|---|---|---|---|---|
| `CM-COL-001` | Collection History (`collection.tsx`) | Date / Shift / Category Filters | `fromDate`, `toDate`, `shift`, `category` | filter chips / date | No | Recent / All | None strict | `GET /collections/history` | `milk_collections` |
| `CM-LEDGER-002` | Advance Request (`ledger.tsx`) | Amount (`placeholder="e.g. 2500"`), Reason | `amount`, `reason` | decimal / text | Yes | `''` | `> 0`, reason non-empty | `POST /ledger/advances/request` | `customer_advances` |
| `CM-SUPPORT-002` | Farmer Support Ticket (`support.tsx`) | Category (`ACCOUNT_ACCESS`, etc.), Priority (`HIGH`, etc.), Subject, Description, Attachment | `category`, `priority`, `subject`, `description`, `attachment` | select / text / file | Yes/Opt | Prefilled if deletion route | Non-empty subject/desc | `POST /support/tickets`, `/comments`, `/attachments` | `dairy_support_tickets` |
| `CM-PROFILE-002` | **Profile Edit / Bank Details** | **MISSING IN UI** | `updateBankDetails()` dead in `useProfile.ts:73` | — | — | — | — | `PUT /customers/:id/bank-details` exists on backend | **GAP — not wired** |

---

## 4. Buyer `(buyer)` Forms

| Func ID | Form / Screen | Field Label | Technical Name | Type | Req? | Default | Frontend Validation | Backend Validation | DB Mapping / Notes |
|---|---|---|---|---|---|---|---|---|---|
| `CM-BUYER-CAT-001` | Explore Search (`explore.tsx`) | Search Query, Category / Seller Filters | `q`, `source`, `category` | text / chips | No | `''` | None | `GET /buyer/catalog/search` | Central + Dairy Store |
| `CM-BUYER-ADDR-002` | Address Form (`addresses.tsx`) | Label (`Home`/`Office`/`Other`), Custom Label, Recipient, Phone, Address Line 1/2, Landmark, City, State, PIN Code, Lat/Lng (GPS/drag/manual) | `label`, `customLabel`, `recipientName`, `phone`, `line1`, `line2`, `landmark`, `city`, `state`, `pinCode`, `latitude`, `longitude` | chips / text / num / coords | Yes (core) | `Home` | Required text + 6-digit PIN + valid coords (Google Maps key missing!) | `POST/PATCH /buyer/addresses` | `buyer_delivery_addresses` (`085`) |
| `CM-BUYER-CHK-001` | Checkout (`checkout.tsx`) | Address Selection, Payment Method (`COD`/`ONLINE`), Notes | `addressId`, `paymentMethod`, `notes` | radio / text | Yes/Opt | Selected addr, `COD` | Address required, online-only; `idempotencyKey` uses `Math.random()` | `POST /buyer/checkout/quote` & `/place` (`ONLINE` returns `503`!) | `buyer_checkouts`, `buyer_seller_orders` (`086`) |
| `CM-BUYER-ORD-003` | Cancel Order Modal (`orders.tsx`) | Cancel Reason | `reason` | text | No | `''` | Optional (`e.g., Ordered by mistake`) | `POST /buyer/orders/:orderId/cancel` | `buyer_order_status_history` |
| `CM-BUYER-SUB-002` | Create Subscription (`subscriptions.tsx`) | Product (`.slice(0, 12)`!), Frequency (`DAILY`/`ALTERNATE_DAYS`/`WEEKLY`), Qty, Start Date (`YYYY-MM-DD`), End Date (opt), Address | `productId`, `frequency`, `quantity`, `startDate`, `endDate`, `addressId` | picker / text / num | Yes/Opt | `DAILY`, `'1'` | Free-text dates! COD-only | `POST /buyer/subscriptions` (blocks non-COD / unserviceable PIN) | `buyer_subscriptions` (`086`) |

---

## 5. Staff `(staff)` Module Forms (All 14 `src/components/modules/*` Verified)

| Func ID | Module / Form | Key Fields | Required / Frontend Validation | Notable Validation Defects (`SOURCE VERIFIED`) | API Target |
|---|---|---|---|---|---|
| `CM-STAFF-MOD-001` | `MilkCollectionModuleView` — Intake | `farmerSearch`, `rfidUid`, `category` (`COW`/`BUFFALO`), `qty`, `fat`, `snf` (if enabled), `degree` (if enabled), `overrideReason` (if `MANUAL_OVERRIDE`) | `validateMeasurementInputsAgainstConfig`; `overrideReason.length >= 3`; online-only | `intakeAttemptKey` rotates on every keystroke; duplicate packet guard skipped on `MANUAL_OVERRIDE` | `POST /collections/intake` |
| `CM-STAFF-MOD-001` | `MilkCollectionModuleView` — Adjust | `adjustWeightText`, `adjustReason` | `weight > 0` | Blank reason silently defaults to `'Weight correction'`; stale reason kept on row switch | `POST /collections/transactions/:id/adjust` |
| `CM-STAFF-MOD-002` | `FarmersModuleView` — Approve/Edit/Status | `customCode`, `actionReason`, `editName`, `editVillage`, `COW`/`BUFFALO` toggles | Reject reason `>= 3` chars | Empty milk category toggles silently push `'COW'`; blank suspend reason defaults `'Suspended by dairy staff'`; no validation on `customCode`/`editName`; no confirm modal on Edit | `POST /customers/:id/{approve,reject,suspend,reactivate}`, `PATCH /customers/:id` |
| `CM-STAFF-MOD-004` | `BillingPaymentsModuleView` — Bill / Payout / Cancel | `periodStart`, `periodEnd`, `cycleName`, `applyAdvRecovery`, `payMethod`, `payAmount`, `payRef`, `cancelReason` | `payAmount > 0` | No `YYYY-MM-DD` / `start <= end` validation; `payIdempKey` rotates only on `payAmount` edit; hidden `selectedPayeeId \|\| billCustomer?.id` coupling; no confirm modal on Generate/Pay/Submit | `POST /bills/generate`, `/bills/:id/cancel`, `/payments`, `/payments/batches/:id/mark-submitted` |
| `CM-STAFF-MOD-005` | `AdvancesModuleView` — Request / Workflow | `reqAmount`, `reqReason`, `actionAmount`, `actionReason` (doubles as override >= 5 chars), `actionRef` | `reqAmount > 0`, `reqReason >= 3`, recover `> 0` | No `idempotencyKey`; `recoveryType`/`CASH`/`MANUAL_CASH` hardcoded; no confirm modal on Disburse/Recover; stale `actionReason`/`actionRef` on row switch | `POST /ledger/advances/{request,:id/approve,:id/reject,:id/disburse,:id/recover}` |
| `CM-STAFF-MOD-006` | `LedgerModuleView` — Cash/Bank & Adjustment | `direction`, `channel`, `cbAmount`, `cbRef`, `cbDesc`, `adjType`, `adjAmount`, `adjReason` | `amount > 0`, `desc/reason >= 3` | `cbIdempKey` rotates only on `cbAmount`; `adjMutation` has no `idempotencyKey`; button stays enabled when empty | `POST /reports/cash-bank-book`, `POST /ledger/adjustment` |
| `CM-STAFF-MOD-007` | `BonusModuleView` — Create Period | `periodName`, `financialYear`, `startDate`, `endDate` | `periodName >= 3` | Hardcoded defaults `'2025-26'`, `'2025-04-01'`, `'2026-03-31'`; no date/FY validation; no `idempotencyKey` | `POST /bonus/periods`, `/bonus/schemes/:id/{calculate,submit,approve,post}` |
| `CM-STAFF-MOD-008` | `StockInventoryModuleView` — 8 Tabs | `SALE` (`saleQty`, `saleRef`, mode), `STOCK_IN` (`stockQty`, `stockUnitCost`, `stockRef`), `PRODUCTS` (`prodName`, `prodCode`, `unit`, prices, `minStock`, `initialStock`), `PURCHASES`, `SUPPLIERS`, `REPAYMENTS`, `CASH_LEDGER`, `RETURNS` | `qty > 0`, prices `> 0`, `supPhone >= 8`, `cashEntryDesc >= 3` | `Number(prodMinStock) \|\| 10` turns `0` into `10`! No negative/NaN checks on `initialStock`/`discount`/`paid`/`tax`; no `saleQty <= currentStock` or `retQty <= sale.qty`; no confirm modal on Return; no idempKeys on 5 mutations | `POST /feed/{sales,stock,products,purchases,suppliers,supplier-payments,repayments,cash-ledger/entry,returns}` |
| `CM-STAFF-MOD-009` | `DairyStoreMobileView` — 3 Modals | Add/Edit (`name`, `sku`, `price`, `openingStock`, `unit`, `packSize`, `lowThreshold`, `description`, photo), Price (`newPrice`), Stock (`stockMode`, `stockQty`, `stockReason`) | `name >= 2`, `price >= 0` | Missing `categoryId` picker! Empty `sku` allowed; `Number('') === 0` passes `>= 0`; no negative/NaN check on `openingStock`/`lowThreshold`; **NO offline guard**; **NO `onRequestClose`** on 3 modals | `/dairy-store/products*` |
| `CM-STAFF-MOD-010` | `RetailDispatchModuleView` — Retail / Bulk / Settle | `buyerName`, `category`, `retailQty`, `retailRate`, mode, `retailRef`, `retailSettleAmt`, `bulkBuyer`, `bulkQty`, `bulkRate`, `tankerNo`, `settleAmt`, `settleRef`, channel | `qty > 0`, `settleRef >= 2` | Optional rates lack `isFinite`/`> 0`; idempKeys don't reset on edit; `payRetailMutation` lacks confirm modal & idempKey | `POST /sales/retail*`, `/sales/bulk-dispatch*` |
| `CM-STAFF-MOD-011` | `RateChartsModuleView` — 6 Tabs | `CALCULATOR`, `FORMULA` (title, axes, base/factors/floor/date/notes), `MANUAL` (min/max/step, editable grid), `AUTO`, `OCR` (image/PDF/camera, editable rows) | `title >= 3`, `baseRate > 0`, `revalidateEditableRateRows` | `MANUAL` slices editable grid to **40 rows**; `FORMULA` missing `isFinite` on factors; `AUTO` omits `mcBoundsOverride`; no file size cap before OCR base64 | `/rate-charts/{draft,:id,ocr-extract,:id/submit,:id/approve,:id/activate,:id/deactivate,preview}` |
| `CM-STAFF-MOD-012` | `ReportsHubView` — Filter Bar | `group`, `reportId`/`docType`, `farmerSearch`, `fromDate`, `toDate`, `shiftFilter`, `granularity` | None strict | No `YYYY-MM-DD` / `fromDate <= toDate` validation | `GET /reports/*`, `/reports/farmer-documents/:docType` |
| `CM-STAFF-MOD-013` | `BiometricsRfidModuleView` — RFID | `cardUid`, `farmerSearch`, `cardActionReason` | `cardUid >= 2`, `reason >= 3` | No confirm modal for `Mark Lost` / `Unassign`; `cardUid` not uppercased while typing | `/rfid/{lookup,assign,mark-lost,unassign}` |
| `CM-HW-001` | `HardwareDiagnosticsPanel` — Register/Revoke | `registerDeviceId`, `registerAppVersion`, `deviceType`, `centerId`, `revokeReason` | `deviceId` length 3–100 | No confirm modal for `Revoke` | `POST /devices/{register,revoke,:id/diagnostics}` |
| `CM-HW-002` | `EkomilkCalibrationSection` — Passcodes / DevMode / Adjust | `passcodes[1..3]`, `devModeDisplayConfirmed`, `devModeNote`, `beforeValueText`, `adjustNote`, `confirmAfterByAuditId` | DevMode requires checkbox; `>= 1` passcode non-empty | No passcode length/format validation; `After Value` omits `decimal-pad`; passcodes not cleared on error/unmount | `/devices/:id/calibration/*` |
| `CM-STAFF-SCAN-001` | Staff Scan (`(staff)/scan.tsx`) | Manual RFID UID (`placeholder="RFID-00412"`) | Non-empty | Online-only | `/rfid/lookup` |
