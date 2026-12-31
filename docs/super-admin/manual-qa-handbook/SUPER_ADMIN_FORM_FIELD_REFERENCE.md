# DFarm Super Admin — संपूर्ण Form & Field Reference

**दस्तऐवज क्रमांक:** Document 6 of 9  
**Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Evidence Status:** सर्व फील्ड्स, defaults आणि validations थेट frontend `.tsx` व backend `.ts`/`.sql` मधून **`SOURCE VERIFIED`**.

---

## 1. Login Form (`/login`, `LoginPage.tsx`)

| Step | Field Label | Technical Name | Business Purpose | Type | Req/Opt | Default | Allowed / Validation | Error Message | DB Mapping |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Provisioned Mobile Number | `mobile` → API `mobileNumber` | अधिकृत Super Admin / Operator ओळख | `tel` | Required | `""` | किमान 10 digits (`normalizeCanonicalPhone`) | `"Invalid mobile number format. Must contain at least 10 digits."` / `401` | Read `users.phone_number/mobile_number/normalized_mobile_number` |
| 2 | 6-Digit Verification Code | `otp` | 2FA OTP पडताळणी | `text` (digits only) | Required | `""` | `^\d{6}$`, maxLength 6, 5 min TTL, max 5 tries | `"Invalid or expired OTP"` / `"Maximum OTP verification attempts exceeded..."` | Verify HMAC against `admin_otp_challenges.otp_hash` |

- **Dependent Behavior:** `Step 1` यशस्वी झाल्यावरच `Step 2` दिसतो; `devOtpHint` व `Auto-Fill` फक्त `NODE_ENV=test` मध्येच.

## 2. Primary Admin Activation Form (`/activate`, `ActivationPage.tsx`)

| Field Label | Technical Name | Purpose | Type | Req/Opt | Default | Validation | Error Message | DB Mapping |
|---|---|---|---|---|---|---|---|---|
| URL Query `token` (legacy `code`) | `token` | SHA-256 hash ने invitation ओळख | Query string | Required | `""` | Valid, unexpired (48h), unconsumed, unrevoked | `"No activation token found..."` / `EXPIRED` / `CONSUMED` / `REVOKED` / `INVALID` | `dairy_admin_invitations.token_hash` |
| URL Query `dairyCode` | `dairyCode` | Cross-dairy mismatch संरक्षण | Query string | Optional | `""` | असले तर DB `dairy_code` शी जुळलेच पाहिजे | `400 INVITATION_MISMATCH` | `organizations.code` |
| Enter 6-Digit Mobile Verification Code | `otpCode` | Admin मोबाइल खात्री | `text` digits | Required | `""` | `length === 6`, numeric only | `"Please enter the 6-digit verification code sent to your mobile."` | `admin_otp_challenges` |
| Confirmation Checkbox | `confirmed` | Legal/policy स्वीकृती | `checkbox` | Required | `false` | `true` असल्याशिवाय submit disabled | Disabled button | Client-only gate |

## 3. Create New Dairy Wizard (`CreateDairyModal.tsx` — Step 1 & Step 2)

| Step | Field Label | Technical Name | Purpose | Type | Req/Opt | Default | Allowed / Validation | Error Message | DB Mapping |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Dairy Business Name | `name` | डेअरीचे कायदेशीर नाव | `text` | Required | `""` | 3–80 chars, unique case-insensitive | `"Dairy name must be at least 3 characters"` / `409 already exists` | `organizations.name` |
| 1 | Business Contact Phone | `businessPhone` | कार्यालयीन फोन | `text` | Required | `""` | `^\+?[0-9\s\-()]{6,20}$` | `"Valid business landline/mobile (digits only) is required"` | `organizations.business_phone`, `dairy_centers.contact_phone` |
| 1 | Primary Admin / Business Email | `businessEmail` | Activation लिंक पाठवण्याचा ईमेल | `email` | Required | `""` | Valid email, auto `.trim().toLowerCase()` | `"Primary Admin / Business Email is required..."` | `organizations.business_email`, `users.email`, `dairy_admin_invitations.email` |
| 1 | Map Search / Pin (`DairyLocationPicker`) | `latitude`, `longitude`, `formattedAddress`, `placeId`, `villageLocality` | GPS स्थान व nearby शोध | Map / Number | Optional (default Pune) | `18.5204303, 73.8567437` | Lat `-90..90`, Lng `-180..180` | `"Latitude must be between -90.0 and 90.0."` | `organizations` व `dairy_centers` |
| 1 | Premises / Street Address | `addressLine1` | प्रत्यक्ष पत्ता | `text` | Required | `""` | min 5 chars | `"Address line 1 is required"` | `organizations.address_line1`, `dairy_centers.address_line1` |
| 1 | District | `district` | जिल्हा (Dairy Code चा prefix बनता!) | `text` | Required | `""` | min 2 chars | `"District is required"` | `organizations.district` (`DF-<3 letters>-<4 digits>`) |
| 1 | State | `state` | राज्य | `select` | Required | `'Maharashtra'` | 12 भारतीय राज्ये (AP, KA, MH, TN, TS, MP, GJ, PB, HR, RJ, UP, KL) | `"State is required"` | `organizations.state` |
| 1 | Pincode | `pincode` | पोस्टल पिनकोड | `text` | Required | `""` | `^[1-9][0-9]{5}$` (6 digits) | `"Pincode must be exactly 6 digits"` | `organizations.postal_code` |
| 1 | Dairy Timezone | `dairyTimezone` | Shift/billing साठी प्रमाण वेळ | `select` | Optional | `'Asia/Kolkata'` | IST, GST, SGT, UK, UTC, ET | `400 Invalid IANA timezone` | `organizations.timezone` |
| 1 | Morning Start Hr | `morningShiftStartHour` | सकाळची shift सुरू वेळ | `number` | Optional | `5` | `0..22` (backend `0..23`, `< end`) | Backend `400` | `organizations.morning_shift_start_hour` |
| 1 | Evening Cutover Hr | `morningShiftEndHour` | संध्याकाळच्या shift ची कटओव्हर वेळ | `number` | Optional | `14` *(close नंतर `13` — Bug!)* | `1..23` (`> start`) | Backend `400` | `organizations.morning_shift_end_hour` |
| 1 | Fat % (Locked ON) | `fatEnabled`, `fatRequired`, `fatUsedForRate` | दुधातील Fat टक्केवारी | `checkbox` (disabled) | Locked | `true, true, true` | नेहमी चालू (काढता येत नाही) | — | `dairy_measurement_configs` |
| 1 | SNF % Capture Enabled / Require Input | `snfEnabled`, `snfRequired`, `snfUsedForRate` | SNF वाचन अनिवार्य की ऐच्छिक | `checkbox` | Optional | `true, true` *(close नंतर `true, false` — Bug!)* | `snfEnabled=false` → `snfRequired=false` व `snfUsedForRate=false` | Backend Zod | `dairy_measurement_configs` |
| 1 | Degree (CLR) Capture Enabled / Require Input | `degreeEnabled`, `degreeRequired`, `degreeUsedForRate` | Lactometer CLR वाचन | `checkbox` | Optional | `false, false, false` | `degreeEnabled=false` → `degreeRequired=false` | Backend Zod | `dairy_measurement_configs` |
| 1 | **Does this Dairy have its own shop?** | `hasOwnShop` (`'YES'\|'NO'` → boolean) | **खूप महत्त्वाचा switch!** | `radio` | **Required (No default!)** | `undefined` | `'YES'` किंवा `'NO'` | `"Please select whether this Dairy has its own shop."` / `400 SHOP_CONFIG_REQUIRED` | `organizations.has_own_shop` (`082`) |
| 2 | Primary Dairy Admin Full Name | `primaryAdminName` | मुख्य डेअरी अॅडमिन नाव | `text` | Required | `""` | UI min 3 (backend min 2) | `"Primary Admin full name is required"` | `users.full_name` |
| 2 | Primary Admin Mobile Number | `primaryAdminMobile` | OTP व activation SMS साठी | `tel` | Required | `""` | `^[6-9]\d{9}$`, maxLength 10, unique | `"Must be a valid 10-digit Indian mobile..."` / `409` | `users.phone_number/mobile_number/normalized_mobile_number` |

### `hasOwnShop` ची सविस्तर व्यवसाय व्याख्या (`SOURCE VERIFIED` — `082`, `CreateDairyModal.tsx`, `dairies.routes.ts`)
- **काय अर्थ आहे:** डेअरी दही, पनीर, तूप, लोणी यांसारखी **अतिरिक्त दुग्धजन्य उत्पादने** स्वतःच्या दुकानातून (`Dairy Store`) विकणार आहे का?
- **कोण ठरवतो:** फक्त `SUPER_ADMIN` डेअरी **तयार करताना** (`POST /api/v1/dairies`). सध्या Edit UI नाही!
- **काय नियंत्रित करतो:** `true` → Dairy Admin Portal मध्ये Dairy Store चालू राहते; `false` → अतिरिक्त शॉप उत्पादने `DFarm Central Store` मधून उपलब्ध होतात.
- **कशावर परिणाम करत नाही:** **Cow व Buffalo दुधाची विक्री**, Retail POS, Milk Inventory, Farmer Memberships, Billing, Accounting नेहमी सुरूच राहतात!
- **DB:** `organizations.has_own_shop` (`BOOLEAN NOT NULL DEFAULT FALSE` — जुन्या डेअरींसाठी safe default `FALSE`).

---

## 4. Dairy Lifecycle Modals & Detail Configuration

### 4.1 `SuspendDairyModal` (`POST /dairies/:id/suspend`)
| Field Label | Technical Name | Type | Req | Validation | Error | DB Mapping |
|---|---|---|---|---|---|---|
| Mandatory Reason for Suspension | `reason` | `textarea` | Required | `trim().length >= 10` | `"A detailed operational reason (minimum 10 characters) is required."` / `400 SUSPENSION_REASON_REQUIRED` | `platform_audit_logs.details.reason` (**Bug:** `organizations.suspension_reason` नाही!) |

### 4.2 `ReactivateDairyModal` (`POST /dairies/:id/reactivate`)
| Field Label | Technical Name | Type | Req | Default | DB Mapping |
|---|---|---|---|---|---|
| Reactivation Note / Compliance Audit Ref | `note` → `reason` | `text` | Optional | `'Super Admin operational review cleared tenant for active service'` | `platform_audit_logs.details.reason` |

### 4.3 `DeleteDairyModal` (`DELETE /dairies/:id/deprovision`)
| Field Label | Technical Name | Type | Req | Validation | Error | DB Mapping |
|---|---|---|---|---|---|---|
| Type Dairy Code to confirm | `typedCode` → `confirmDairyCode` | `text` | Required | Exact match `dairy.code` (case-insensitive) | `400 CONFIRMATION_CODE_REQUIRED` / `CONFIRMATION_CODE_MISMATCH` | Gate only (checks `organizations.code`) |
| Operational Deletion Reason | `reason` | `textarea` | Optional | Default text | — | **Gap:** backend सध्या साठवत नाही |

### 4.4 `DairyDetailPage` — Tenant Configuration Tab (`PATCH /dairies/:id/config`)
| Field Label | Technical Name | Default | Actually Persisted in Backend? | DB Mapping |
|---|---|---|---|---|
| Tenant Operational Timezone | `timezone` | `Asia/Kolkata` | **हो (`YES`)** | `organizations.timezone` (+ tenant mirror) |
| Default In-App Locale | `locale` | `en-IN` | **नाही (`NO` — Bug!)** | `apiClient.updateDairyConfig` पाठवत नाही! |
| Morning Shift Start Hour | `morningShiftStartHour` | `5` | **हो (`YES`)** | `organizations.morning_shift_start_hour` |
| Evening Shift Cutover Hour | `morningShiftEndHour` | `14` | **हो (`YES`)** | `organizations.morning_shift_end_hour` |
| SNF % / Degree (CLR) Toggles | `measurementConfig` | Active config | **हो (`YES`)** | `dairy_measurement_configs` (versioned) |
| Offline Ingestion Grace Period (Hours) | `offlineSyncGracePeriodHours` | `48` | **नाही (`NO` — Bug!)** | Hardcoded `48` |
| Feature Flag Checkboxes (3) | `automaticFatTestingIntegration`, `smsAlertsEnabled`, `chillingCenterSync` | `true, true, false` | **नाही (`NO` — Bug!)** | Hardcoded defaults |

---

## 5. DFarm Central Store Product Forms (`CentralStoreProductsPage.tsx`)

### 5.1 Add / Edit Central Product Modal (`POST` / `PATCH /platform/central-store/products`)
| Field Label | Technical Name | Type | Req | Default | Validation / Allowed | Edit Mode? | DB Mapping |
|---|---|---|---|---|---|---|---|
| Product Name | `name` | `text` | Required | `""` | 2–160 chars | Editable | `central_store_products.name` |
| Central SKU | `sku` | `text` | Required | `""` | 2–64 chars, auto uppercase, unique | **Disabled** | `central_store_products.sku` |
| Category | `categoryId` | `select` | Optional | `""` | UUID of `central_store_categories` | Editable | `category_id` |
| Unit | `unit` | `select` | Required | `'JAR'` | `PACK`, `PIECE`, `LITRE`, `ML`, `KG`, `GRAM`, `JAR`, `BOTTLE` | Editable | `unit` |
| Central Warehouse Location | `locationId` | `select` | Optional | Default warehouse | Active `central_store_inventory_locations` | Create only | `location_id` |
| Buyer Visibility | `visibilityStatus` | `select` | Optional | `'VISIBLE'` | `VISIBLE`, `HIDDEN` | Create only (inline toggle) | `visibility_status` |
| Selling Price (₹) | `sellingPrice` | `number` | Required | `""` | Finite ≥ 0 | Create only (Price modal) | `selling_price` |
| Pack Size (Optional) | `packSize` | `text` | Optional | `""` | Max 60 chars | Editable | `pack_size` |
| Low Stock Alert | `lowStockThreshold` | `number` | Optional | `'10'` (DB default `5`) | Finite ≥ 0 | Editable | `low_stock_threshold` |
| Opening Stock | `openingStock` | `number` | Optional | `'0'` | Finite ≥ 0 (`0`+`AVAILABLE` → auto `OUT_OF_STOCK`) | Create only (Stock modal) | `stock_quantity` |
| Availability | `availabilityStatus` | `select` | Optional | `'AVAILABLE'` | `AVAILABLE`, `OUT_OF_STOCK`, `UNAVAILABLE` | Create only (inline dropdown) | `availability_status` |
| Description | `description` | `text` | Optional | `""` | Max 1000 chars | Editable | `description` |
| Product Image | `pendingFile` | `file` | Optional | `null` | `image/jpeg`, `image/png`, `image/webp` ≤ 5 MB + magic bytes | Editable | `image_storage_key`, `image_sha256` |

### 5.2 Price / Stock / Image Modals
- **Price Modal:** `newPrice` (`sellingPrice ≥ 0`) + hidden `expectedVersion`.
- **Stock Modal:** `stockMode` (`DELTA_ADD`, `DELTA_SUB`, `SET`), `stockQty` (`≥ 0`), `stockReason` (optional, max 250) + hidden `expectedVersion`.
- **Image Modal:** `uploadFile` (`JPEG/PNG/WEBP`, ≤ 5 MB).

---

## 6. Central Store Orders & Delivery Policy (`CentralOrdersPage.tsx`)

| Form | Field Label | Technical Name | Type | Req | Default | Validation / Allowed | DB Mapping |
|---|---|---|---|---|---|---|---|
| Reject Modal | Reason | `reasonText` | `text` | Required | `""` | `trim().length >= 3` (max 250) | `buyer_seller_orders.rejection_reason`, `buyer_order_status_history.reason` |
| Coverage Policy | Enable Central Store Delivery | `deliveryEnabled` | `checkbox` | Required | `false` | Boolean (fail-closed) | `buyer_seller_delivery_policies.delivery_enabled` |
| Coverage Policy | Serviceable PIN Codes | `pinsText` → `serviceablePinCodes[]` | `text` (CSV) | Optional | `""` | Each `^[1-9]\d{5}$`, max 500 | `serviceable_pin_codes` (JSONB) |
| Coverage Policy | Allow COD | `codEnabled` | `checkbox` | Required | `true` (UI) / `false` (DB default) | Boolean | `cod_enabled` |
| Coverage Policy | Allow Online Payment | `onlinePaymentEnabled` | `checkbox` | Required | `false` | Boolean | `online_payment_enabled` |
| Coverage Policy | Delivery Charge (₹) | `deliveryCharge` | `number` | Optional | `'0'` | ≥ 0 | `delivery_charge` |
| Coverage Policy | Tax Rate (%) | `taxRatePercent` | `number` | Optional | `'0'` | `0..100` | `tax_rate_percent` |

*(UI मध्ये नसलेले पण Backend `PUT /delivery-policy` मधले fields: `freeDeliveryMinOrder`, `subscriptionsEnabled`, `slots[]`.)*

---

## 7. Tenant Database Manager Controlled CRUD Forms (`TenantDatabaseManagerPage.tsx`)

| Modal | Fields | Required / Validation | DB / Audit |
|---|---|---|---|
| Controlled Insert | `Record Payload (JSON)` (`insertData`), `Audit Justification / Reason *` (`insertReason`) | Valid JSON; `insertReason.trim()` mandatory; C/D tables blocked | Target tenant table + `platform_audit_logs` (`CONTROLLED_RECORD_INSERT`) |
| Controlled Update | `Updated Attributes (JSON)` (`editUpdates`), `Audit Justification / Reason *` (`editReason`) | Valid JSON; `editReason.trim()` mandatory; PK/`created_at` ignored; C/D blocked | Target tenant table + `platform_audit_logs` (`before`/`after` masked) |
| Confirm Deletion | `Audit Justification / Reason *` (`deleteReason`) | `deleteReason.trim()` mandatory; C/D blocked | Soft delete (`is_deleted`/`status='INACTIVE'`) किंवा Cat A hard `DELETE` + audit |

---

## 8. Platform Operator, Policies, Hardware, AMC, Alerts & Support Forms

### 8.1 Provision Platform Operator (`CreateOperatorModal.tsx`)
| Field Label | Technical Name | Req | Validation | Allowed | DB Mapping |
|---|---|---|---|---|---|
| Full Legal Name * | `fullName` | Required | `trim().length >= 3` | Text | `users.full_name` |
| Corporate Email Address * | `email` | Required | Valid email regex, lowercase, unique | Email | `users.email` |
| Mobile Number (for SMS OTP) * | `mobile` | Required | `^[6-9]\d{9}$`, unique | 10 digits | `users.phone_number/normalized_mobile_number` |
| Administrative Role * | `role` | Required | Enum | `PLATFORM_OPERATOR`, `SUPER_ADMIN` | `users.role`, `users.user_role` |

### 8.2 Global Rate Policy & Draft Version (`GlobalRatePoliciesPage.tsx`)
- **Create Policy:** `policyCode` (upper, unique), `name`, `policyType` (`STANDARD_BASE`, `STATUTORY_MINIMUM` ⚠️ *DB CHECK bug!*, `SEASONAL_INCENTIVE`, `QUALITY_PREMIUM`, `INTER_DAIRY_BENCHMARK`), `description`.
- **Draft Version:** `effectiveFrom` (date, req), `effectiveTo` (date ≥ from, opt), Cow/Buffalo `baseFat` (3.5/6.0), `baseSnf` (8.5/9.0), `baseRate` (38.00/58.00) — सर्व ≥ 0, `changeSummary` (opt).

### 8.3 Global FAT/SNF Policy & Draft Version (`GlobalFatSnfPoliciesPage.tsx`)
- **Create Policy:** `policyCode`, `name`, `description`.
- **Draft Version:** `effectiveFrom` (req), `milkCategory` (`BOTH`/`COW`/`BUFFALO`), `fatAdjustmentRules[]` (`minFat`, `maxFat`, `deductionPerPoint`, `bonusPerPoint`), `snfAdjustmentRules[]` (`minSnf`, `maxSnf`, `deductionPerPoint` — *`bonusPerPoint` input UI मध्ये नाही!*), `roundingPolicy` (`NEAREST_TWO_DECIMALS`, `ROUND_DOWN`, `ROUND_UP`), `changeSummary`. Validation: `0 ≤ min < max ≤ 100`, non-negative, no overlap.

### 8.4 Hardware Inventory (`HardwareInventoryPage.tsx`)
- **Register:** `serialNumber` (upper, unique, req), `deviceCategory` (`ANALYZER`, `WEIGHING_SCALE`, `RFID_READER`, `COLLECTION_KIOSK`, `PRINTER`, `CAMERA`), `manufacturer` (req), `model` (req), `warrantyUntil` (date, opt), `notes` (opt).
- **Allocate:** `selectedDairyId` (ACTIVE dairy, req), `assignNotes` (opt).
- **Unassign:** `unassignNotes` (opt).
- **Status:** `newStatus` (`AVAILABLE`, `ASSIGNED`, `MAINTENANCE`, `FAULTY`, `RETIRED`), `statusNotes` (opt).

### 8.5 AMC Management (`AmcManagementPage.tsx`)
- **Create Plan:** `planName` (unique case-insensitive incl. inactive, req), `durationMonths` (>0, default `12`), `priceInr` (≥0, default `49999`), `description` (opt), `gracePeriodDays` (0–365, UI default `7` / DB default `14`), `renewalWarningDays` (0–365, default `30`), `collectionExpiryPolicy` (`ALLOW_WITH_WARNING`), `dairyAdminExpiryPolicy` (`READ_ONLY`).
- **Assign Subscription:** `subDairyId` (req), `subPlanId` (req), `subStartDate` (IST today), `subActivateImmediately` (default `true`), `subPaymentReference` (opt, visible only when immediate activation checked).
- **Verify Payment:** `razorpayPaymentId` (req for HMAC; opt for manual), `razorpaySignature` (req for HMAC).
- **Policy Override:** `editGraceDays`, `editWarningDays`, `editCollectionPolicy`, `editAdminPolicy`, `editExpiryDate`, `actionReason`.
- **Suspend / Close:** `actionReason` (mandatory ≥ 3 chars).
- **Reactivate:** `reactivateExpiry` (opt), `actionReason` (opt).

### 8.6 Alerts Resolve (`AlertsPage.tsx`)
- **Resolve Alert:** `resolutionNotes` (`textarea`, required, min 5 chars). *(Bug: `platform_alerts` टेबलमध्ये जतन होत नाही!)*

### 8.7 Platform Support Queue (`PlatformSupportQueuePage.tsx`)
- **Reply:** `replyMessage` (req), `shareWithDairyOnly` (checkbox, default `false` → `PLATFORM_SHARED`), `requestAdditionalInfo` (checkbox, default `false` → `INFO_REQUESTED`).
- **Escalate Team:** `platformTeam` (`L1_SUPPORT`, `L2_HARDWARE`, `L2_BILLING_SYNC`, `L3_ENGINEERING`), `escalationReason` (min 5 chars).
- **Resolve:** `resolutionNote` (min 5 chars).

### 8.8 Diagnostic Support Access (`SupportAccessPage.tsx`)
- **Request Session:** `selectedDairyId` (req), `supportTicketRef` (opt), `authorizedScope` (`read_only_diagnostics`, `sync_repair`, `config_audit` ⚠️ *DB `033` CHECK mismatch: expects `'READ_ONLY'`, `'OPERATIONAL_DIAGNOSTIC'`, `'EMERGENCY_SUPPORT'`!*), `durationMinutes` (`15`, `30`, `60`, default `30`), `justificationReason` (req, min 15 chars).

### 8.9 Platform Reports (`ReportsPage.tsx`)
- `reportType` (`dairy_growth`, `dairy_lifecycle`, `admin_compliance`, `sync_health`, `audit_trail`), `startDate` (default `'2026-01-01'`), `endDate` (default today).
