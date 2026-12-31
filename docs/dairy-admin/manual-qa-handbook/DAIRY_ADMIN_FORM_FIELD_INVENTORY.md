# DFarm Dairy Admin — Complete Form & Field Inventory

**दस्तऐवज क्रमांक:** Document 10 of 12 (Prompt 1 of 5 — DFarm Dairy Admin Industrial QA)  
**Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Evidence Status:** `SOURCE VERIFIED` (UI component JSX attributes व extracted controls मधून घेतलेले; backend Zod schema मधील सर्व server-side rules Prompt 3 मध्ये API fuzzing ने तपासावेत). **No fabricated validation rules.**

---

## 1. Login Form (`DA-AUTH-001`..`006` — `Login.tsx`)
| Field Label | Tech Name / State | Purpose | Req | Type | Frontend Rules / Limits | DB Mapping |
|---|---|---|---|---|---|---|
| Registered Mobile Number | `mobileNumber` | Staff / Farmer / Unified login identifier | Yes | `tel` | `maxLength=10` (10-digit Indian mobile) | `users.mobile_number`, `admin_otp_challenges` |
| 6-Digit OTP Code | `otpCode` | SMS verification code | Yes | `text` | `maxLength=6` | `admin_otp_challenges` / `unified_otp_challenges` |
| Auth Tab | mode (`staff`/`farmer`/`unified`) | Login endpoint निवडणे | Yes | tab | — | Endpoint router selection |

## 2. Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements (`DA-PROFILE-001..005` — `DairyProfile.tsx`)
- **Profile Tab:** Dairy display name, address/contact, timezone selector (IANA timezone persisted to `organizations`).
- **SNF Formula Tab:** CLR/FAT coefficients, constant, temperature correction toggle (`snf_formula_configs`).
- **Sales Rates Tab:** Cow/Buffalo per-liter active sales rates (`dairy_sales_rate_configs`).
- **Measurements Tab:** Measurement mode (`FAT_ONLY` / `FAT_SNF` / `FAT_CLR`), rate-matching axes, Morning/Evening shift windows (`dairy_measurement_configs`, migrations `058`/`061`).
- **Missing Form Fields:** GPS Location (`PATCH /dairies/:id/location`) आणि `hasOwnShop` (`organizations.has_own_shop`) साठी कोणतेही form controls नाहीत.

## 3. Milk Buyer Create & Status Form (`DA-BUYER-002`, `004` — `BuyerManagement.tsx`)
| Field Label | Tech Name | Req | Type | Frontend Constraints | DB Mapping (Central DB) |
|---|---|---|---|---|---|
| Full Name | `fullName` | Yes | `text` | Placeholder: `e.g. Sunita Kulkarni` | `global_customer_identities.full_name` |
| Mobile Number | `mobileNumber` | Yes | `tel` | `maxLength=13` (10-digit Indian mobile) | `global_customer_identities.mobile_number` |
| Reason (Optional) | `statusReason` | No | `text` | Used on Suspend/Reactivate | `customer_buyer_membership_audit_events` |

## 4. Pending Farmer Reconciliation Form (`DA-APPROVAL-005` — `PendingApprovals.tsx`)
| Field Label | Tech Name | Req | Type | Notes | DB Mapping |
|---|---|---|---|---|---|
| Map to Canonical Dairy Customer * | selected customer dropdown | Yes | `select` | Offline provisional record ला existing customer शी जोडतो | `customer_offline_reconciliations`, `customers` |

## 5. RFID Card Assign & Dairy Debit Issue Forms (`DA-RFID-002`, `005` — `RfidManagement.tsx`)
*(Note: Submit/Assign buttons सध्या `MANAGE_RFID` bug मुळे लपतात!)*
| Field Label | Tech Name | Req | Type | Rules | DB Mapping |
|---|---|---|---|---|---|
| RFID Card UID / Serial | `cardUidInput` | Yes | `text` | Label: 4–64 alphanumeric chars | `rfid_cards.uid` |
| Select Farmer | `selectedCustomerId` | Yes | `select` | Registered farmers list | `rfid_card_assignments` |
| Debit Card UID / Serial * | `debitCardUid` | Yes | `text` | Scan/manual UID | `rfid_cards` (`DAIRY_MILK_DEBIT`) |
| Issued Label * | `debitLabel` | Yes | `text` | e.g. Retail Booth Card #1 | `rfid_cards.label` |
| Holder Name (Optional) | `debitHolderName` | No | `text` | Counter distributor name | `rfid_cards` |
| Center Scope (Optional) | center select | No | `select` | Blank = All Centers (Dairy-Wide) | `rfid_card_assignments.center_id` |
| Max Daily Liters Cap (Optional) | `debitMaxDailyLiters` | No | `number` | `step=0.5` | `rfid_cards` |

## 6. Live Collection & Hardware Diagnostics Forms (`DA-LIVECOL-001..006` — `LiveCollectionCounter.tsx`)
| Field Label | Tech Name | Req | Type | Rules / Notes | DB Mapping |
|---|---|---|---|---|---|
| Quick Search Farmer | `searchCode` | No | `text` | Code / Name / Mobile / RFID (*bug: `idMethod` reset होत नाही*) | Lookup API |
| Select Verified Farmer | `customerId` | Yes | `select` | Must be active farmer | `milk_collections.customer_id` |
| Qty (Liters/KG) | `weight` | Yes | `number` | `step=0.01`, `min=0.1` | `milk_collections.quantity_liters` |
| FAT % | `fat` | Yes | `number` | `step=0.1`, `min=1.5`, `max=15` | `milk_collections.fat_percent` |
| SNF % (Optional for FAT-only) | `snf` | Cond | `number` | `step=0.1` (mode-dependent) | `milk_collections.snf_percent` |
| CLR / Degree | `clr` | Cond | `number` | `step=0.1` | `milk_collections.clr_reading` |
| Analyzer Model Target | `analyzerModel` | No | `select` | EKOMILK Ultra / MILKANA KAM98-2A | Client diagnostic only |
| Test Baud Rate | `baudRate` | No | `number` | Serial baud test | Client diagnostic only |
| Test / Captured Raw Frame | `sampleFrameInput` | No | `text` | Raw UART/BLE frame parser | Client diagnostic only |
| Tare Weight (KG/L) | `tareWeight` | No | `number` | `step=0.01` | Client scale parser |
| Scale Raw Frame | `scaleSampleInput` | No | `text` | Stability guard test | Client scale parser |
| App FAT/SNF Software Offset (%) | `fatOffset`, `snfOffset` | No | `number` | `step=0.05` (**Gap:** Preview मध्ये लागू होत नाही; persist होत नाही) | Submit payload only |

## 7. Rate Chart Builder & Matrix Forms (`DA-RATE-001..008` — `RateChartManagement.tsx`, 41 Inputs)
- **Axis & Grid Generator:** `Effective Date`, `Min Fat %`, `Max Fat %`, `Fat Step`, `Min SNF %`, `Max SNF %`, `SNF Step`, `Min CLR Degree`, `Max CLR Degree`, `Degree Step`.
- **Formula Parameters:** `Base Rate (₹/L)`, `Base Fat %`, `Base SNF %`, `Base CLR`, `Fat Factor (₹ per +1% Fat)`, `SNF Factor (₹ per +1% SNF)`, `Degree Factor (₹ per +1 CLR)`, `Helper Base ₹`, `Fat Step ₹`, `SNF Step ₹`.
- **Chart Metadata & OCR:** `Chart Title`, `Effective Date`, file upload (image/PDF for async Vision OCR extraction job `rate_chart_ocr_jobs`).
- **DB Mapping:** `rate_charts`, `rate_chart_versions`, `rate_chart_cells`, `rate_chart_ocr_jobs`.

## 8. Retail Milk Sales, Return & Bulk Dispatch Forms (`DA-SALE-*` — `MilkSalesAndDispatch.tsx`, 27 Controls)
- **Retail Sale:** `Milk Category` (`rCategory`), `Quantity (Liters)` (`rQty`, `step=0.01`, `min=0.1`), `Rate / Liter` (pre-filled from active `dairy_sales_rate_configs`), `Payment Mode` (`rMode`), `Farmer Account` (`rCustomerId`, conditional on farmer credit), `Buyer Name` (`rBuyerName`), `Payment Reference` (`rRef`, optional), `Source Tank` (`rTankId`, optional inventory deduction).
- **Retail Return:** `Return Quantity (Liters)` (`retQty`, `step=0.01`), `Reason` (`retReason`).
- **Bulk Buyer Create:** `Organization / Plant Name` (`bName`), `Buyer Type` (`bType`), `Phone Number` (`bPhone`), `Default Cow Rate (₹/L)` (`bCowRate`, `step=0.01`), Buffalo rate.
- **Bulk Dispatch & Settlement:** `Plant / Union Buyer` (`dBuyerId`), `Category` (`dCategory`), `Dispatched L` (`dQty`, `step=0.1`), source tank, acceptance fat/snf/qty, settlement reference.
- **DB Mapping:** `retail_milk_sales`, `retail_milk_sale_items`, `retail_milk_sale_payments`, `retail_milk_sale_returns`, `bulk_milk_buyers`, `bulk_milk_dispatches`, `bulk_dispatch_settlements`, `milk_inventory_movements`.

## 9. Farmer Advances Forms (`DA-ADV-002..006` — `AdvancesManagement.tsx`)
- **Request:** `customerId`, `requestedAmount` (`>=1`), `recoveryType` (`MONTHLY_BILL_DEDUCTION` / `INSTALLMENTS` / `MANUAL`), `reason` (required).
- **Approve:** `disburseImmediately` (bool), `disbursementChannel`, `makerCheckerOverrideReason` (required `>=5 chars` on self-approval).
- **Reject:** `reason` (`>=3 chars` — **UX gap:** native `window.prompt()`!).
- **Disburse:** `disbursementChannel` (`CASH`/`BANK_TRANSFER`/`UPI`/`CHEQUE`), `disbursementReference` (optional).
- **Recover:** `amount` (`<= outstanding`), `recoveryMode` (`MANUAL_CASH`/`MANUAL_ONLINE`), `referenceNumber` (`recoverRef`).

## 10. Annual Bonus Forms (`DA-BONUS-001..006` — `AnnualBonusManagement.tsx`, 24 Inputs)
- **Cycle Period Modal:** `Cycle Name`, `Cycle Code (optional)`, `Financial Year`, `Start Date`, `End Date`.
- **Bonus Scheme Modal:** `Financial Year`, `Start Date`, `End Date`, Eligibility (`Min Liters`, `Min Days`, `Min Pours`, `Min Avg FAT %`, `Min Avg SNF %`), Payout Rules (`Fixed Amount / Farmer ₹`, `Max Bonus Cap / Farmer ₹`, `Base Rate / Liter ₹`, `Quality Bonus / Liter ₹`, `Milk Value Bonus %`, `Cow Rate/L ₹`, `Buffalo Rate/L ₹`, `Cow Qual/L ₹`, `Buffalo Qual/L ₹`, `Cow Min FAT %`, `Buffalo Min FAT %`).
- **DB Mapping:** `annual_bonus_periods`, `annual_bonus_schemes`, `annual_bonus_eligibility_rules`.

## 11. Billing & Cancellation Form (`DA-BILL-002..004` — `BillingManagement.tsx`)
| Field Label | Tech Name | Req | Type | Default / Notes | DB Mapping |
|---|---|---|---|---|---|
| Select Farmer | customer select | Yes | `select` | Single farmer only (no bulk bill run) | `monthly_bills.customer_id` |
| Cycle Start Date | `periodStart` | Yes | `date` | **Hardcoded default `2026-11-01`** | `billing_periods.start_date` |
| Cycle End Date | `periodEnd` | Yes | `date` | **Hardcoded default `2026-11-15`** | `billing_periods.end_date` |
| Billing Cycle Name | `cycleName` | Yes | `text` | e.g. Fortnightly Cycle #22 | `billing_periods.name` |
| Apply Advance Recovery | `applyAdvanceRecovery` | No | `checkbox` | Triggers auto-deduction | `customer_advance_recoveries` |
| Mandatory Audit Reason | `cancelReason` | Yes (cancel) | `text` | Required for non-destructive cancellation | `monthly_bills` reversal trail |

## 12. Feed Inventory & Accounting Forms (`DA-FEED-001..006` — `FeedInventory.tsx`, 19+ Inputs)
- **Add Feed Product / Restock / Feed Sale:** Product fields, qty, unit cost/price, customer credit toggle.
- **Supplier Invoice:** `Supplier Invoice No.`, `Purchase Date`, `Qty`, `Unit Cost (₹)`, `Tax (%)`, `Discount (₹)`, `Paid Now (₹)`.
- **Add Supplier:** `Supplier Name`, `Phone Number`, `Code (Optional)`, `GSTIN (Optional)`.
- **Pay Supplier / Customer Repayment:** `Payment Amount (₹)` / `Amount Repaid (₹)`, `Reference (Optional)`.
- **Return & Treasury Entry:** `Return Quantity`, `Return Reason`, `Amount (₹)`, `Description`.

## 13. Dairy Store Product Forms (`DA-STORE-002..005` — `DairyStoreProducts.tsx`, 20 Controls)
*(Active only when `organizations.has_own_shop === true`)*
| Field Label | Tech Name | Req | Type | Frontend Rules | DB Mapping (Tenant DB) |
|---|---|---|---|---|---|
| Product Name | `form.name` | Yes | `text` | `required` | `dairy_store_products.name` |
| SKU | `form.sku` | Yes | `text` | `required`; disabled on edit | `dairy_store_products.sku` |
| Category | `form.categoryId` | No | `select` | Default categories only (`createCategory` has no UI) | `dairy_store_products.category_id` |
| Unit | `form.unit` | Yes | `select` | — | `dairy_store_products.unit` |
| Selling Price (₹) | `form.sellingPrice` / `newPrice` | Yes | `number` | `step=0.01`, `min=0`, `required` | `dairy_store_products.selling_price` |
| Pack Size (Optional) | `form.packSize` | No | `text` | — | `dairy_store_products.pack_size` |
| Low Stock Alert | `form.lowStockThreshold` | No | `number` | `step=0.001`, `min=0` | `dairy_store_products.low_stock_threshold` |
| Opening Stock | `form.openingStock` | No | `number` | `step=0.001`, `min=0` | `dairy_store_products.stock_qty` |
| Availability | `form.availabilityStatus` | Yes | `select` | Inline change supported | `dairy_store_products.availability_status` |
| Description (Optional) | `form.description` | No | `text` | — | `dairy_store_products.description` |
| Product Image | file input | No | `file` | `accept="image/jpeg,image/png,image/webp"` (BE max 5MB) | `ProductImageStorage` HMAC URL |
| Stock Adjustment | `stockMode`, `stockQty` | Yes | `select`/`number` | `step=0.001`, `min=0` | `dairy_store_stock_movements` |

## 14. Buyer Orders & Delivery Policy Forms (`DA-ORDER-002..005` — `DairyOrdersPage.tsx`, 9 Controls)
- **Order Action Modal:** `Reason (Required)` (`reasonText`). *(Gap: `assigneeName` state exists at line 52 but has NO input field!)*
- **Delivery Policy Modal:** `deliveryEnabled` (checkbox), `Serviceable 6-Digit PIN Codes (comma-separated)` (`pinsText`), `codEnabled` (checkbox), `onlineEnabled` (checkbox), `subsEnabled` (checkbox), `Delivery Charge (₹)` (`min=0`), `Tax Rate (%)` (`min=0`, `max=100`). *(Gap: omits `slots` and `freeDeliveryMinOrder`.)*

## 15. Staff & Permission Override Forms (`DA-STAFF-002..003` — `StaffManagement.tsx`, 10 Controls)
- **Create Staff:** `fullName` (`text`), `mobileNumber` (`tel`), `Role Assignment *` (`select`), `Assigned Center *` (`select`), `counterName` (`text`, e.g. `Counter 1`), `email` (`email`).
- **Grant/Revoke Permission:** `Permission Capability` (`selectedPermKey`), `Action Type` (`GRANT`/`REVOKE`), `Mandatory Audit Reason *` (`permReason`), `Optional Expiry (Local Time)` (`datetime-local`).

## 16. Device Provisioning & EKOMILK Calibration (`DA-DEV-004..005` — `DeviceManagement.tsx`, `EkomilkCalibrationPanel.tsx`)
- **Provision Device:** `Device Identifier / ESP32 Bridge ID`, `Assigned Collection Center`, `Device Type`, `Firmware / App Version (Optional)`. Returns one-time read-only `deviceIdentifier` + `password` token field.
- **Calibration Panel:** Machine passcode vault setup, execution tickets, adjustment metadata (`device_calibration_configs`, `device_calibration_execution_tickets`).

## 17. Support Helpdesk, HR & Reports Forms
- **Support Helpdesk (`SupportHelpdesk.tsx`):** Raise Ticket (`Issue Subcategory`, `Subject`, `Description`), KB Article (`Category`, `Article Title`, `Article Content`), SLA Policy (`First Response Target (Minutes)`, `Resolution Target (Minutes)`, `Auto-Escalation Threshold (Minutes)`).
- **HR (`EmployeesDirectory`, `AttendanceManagement`, `PayrollManagement`):** Create/Edit/Archive Employee, Daily Attendance (`From Date`, `To Date`), Authorized Attendance Correction, Create Work Shift, Submit Leave Request, Initiate Payroll Period, Disburse Employee Salary.
- **Reports (`ReportsHub.tsx`):** Record Operating Expense modal + date/report filters.
`,Overwrite:true,Path: