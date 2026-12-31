# DFarm Dairy Admin — End-to-End Business Workflow Blueprint

**दस्तऐवज क्रमांक:** Document 9 of 12 (Prompt 1 of 5 — DFarm Dairy Admin Industrial QA)  
**Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Language:** सोप्या मराठीत स्पष्टीकरणासह English technical terms | **Evidence Status:** `SOURCE VERIFIED` (Runtime = `0%`).

---

## Workflow A — Dairy Admin Login, Unified Auth & Tenant Resolution (`DA-AUTH-001..006`)

```mermaid
flowchart LR
    U["Staff / Owner / Operator"] --> L["/login (Staff or Unified tab)"]
    L --> OTP["POST /auth/dairy-admin/otp/request\n(Dove SMS)"]
    OTP --> VER["POST /auth/dairy-admin/otp/verify\n(or /unified/otp/verify -> /context/select)"]
    VER --> CHK{"Role ∈ {SUPER_ADMIN,\nPLATFORM_OPERATOR, MILK_BUYER}?"}
    CHK -- Yes --> BLK["403 PORTAL_ROLE_FORBIDDEN"]
    CHK -- No --> JWT["JWT (dairyId, role, centerIds, amcEntitlement)"]
    JWT --> SES["AES-GCM Encrypted sessionStorage"]
    SES --> SSE["POST /dairy-admin/events/ticket -> SSE"]
    SES --> DASH["/dashboard (Tenant DB Resolved)"]
```

- **Trigger:** Staff ने `/login` उघडणे.
- **Actor:** सर्व Dairy Staff/Admin roles.
- **Preconditions:** Control-plane `users` मध्ये सक्रिय खाते; Dove SMS gateway चालू.
- **Chain:** `/login` → `Login.tsx` → `POST /auth/*/otp/request` → `admin_otp_challenges` & `otp_rate_limits` → `POST /auth/*/otp/verify` → `HmacJwtTokenService` → `sessionStorage` (encrypted) → `AuthContext` loads permissions, timezone, `amcEntitlement`, SSE stream → `/dashboard`.
- **Audit / Security:** Token plain `localStorage` मध्ये कधीही ठेवला जात नाही; `revoked_tokens` (migration `044`) logout वेळी revoke करते.

---

## Workflow B — Dairy Configuration & Measurement Rules (`DA-PROFILE-001..008`)

- **Trigger:** Owner/Admin ने `/profile` उघडणे.
- **Chain:** Profile/Timezone (`PATCH /dairies/:id/config`) + SNF Formula (`PUT /settings/snf-formula`) + Dairy Sales Rates (`POST /sales/rates`) + Measurement Axes (`PUT /dairies/:id/measurement-config`) → `organizations`, `snf_formula_configs`, `dairy_sales_rate_configs`, `dairy_measurement_configs`.
- **Downstream:** `LiveCollectionCounter` fields, `RateChartManagement` axes, `MilkSalesAndDispatch` default rate आणि Fresh Milk (`DAIRY_MILK`) buyer price.
- **Known Gaps:** Location edit API (`PATCH /:id/location`) ला UI नाही; Centers CRUD नाही; `hasOwnShop` पोस्ट-क्रिएशन बदलता येत नाही.

---

## Workflow C — Farmer / Producer Lifecycle (`DA-FARMER-*`, `DA-APPROVE-*`, `DA-FACE-*`, `DA-RFID-*`)

```mermaid
flowchart LR
    REG["Offline / Provisional\nRegistration"] --> PEND["/customers/approvals\n(PendingApprovals.tsx)"]
    PEND --> APP["Approve / Reconcile\nPOST /customers/*"]
    APP --> ACT["ACTIVE Farmer\n(customers + customer_dairy_memberships)"]
    ACT --> BIO["Face Enroll\n(/biometrics/face-enrollment)"]
    ACT --> RFID["RFID Card Assign\n(UI BLOCKED: MANAGE_RFID bug!)"]
    ACT --> COL["Eligible for Milk Collection\n(/collection/live & Kiosk)"]
    COL --> HIS["History, Ledger, Bills, Bonus\n(+ Farmer Portal /farmer/*)"]
```

- **Preconditions:** Approver कडे `customers:approve` किंवा `customers:reconcile`.
- **Database:** Central `global_customer_identities` + `customer_dairy_memberships`; Tenant `customers`, `customer_offline_reconciliations`, `customer_status_history`.
- **Reversibility:** Soft-delete / Restore (`CustomerDetail.tsx`); `suspend`/`reactivate`/`updateProfile` APIs उपलब्ध पण UI नाही (`DA-FARMER-006`).

---

## Workflow D — Milk Buyer Lifecycle, Fresh Milk & `hasOwnShop` Separation (`DA-BUYER-*`, `DA-STORE-*`, `DA-ORDER-*`)

```mermaid
flowchart TD
    ADM["Dairy Admin: /customers/buyers"] --> BMEM["Central DB: customer_buyer_memberships\n(Audit: customer_buyer_membership_audit_events)"]
    BMEM --> APP["Buyer Mobile App"]
    SRC["Tenant DB: dairy_sales_rate_configs + milk_tanks"] --> FM["Fresh Milk (DAIRY_MILK)\nALWAYS AVAILABLE"]
    FLAG{"organizations.has_own_shop"} -- "TRUE" --> SHOP["/dairy-store/products\n(dairy_store_products — Tenant DB)"]
    FLAG -- "FALSE" --> HIDE["Shop Products Hidden & API Blocked\n(Fresh Milk UNAFFECTED!)"]
    FM --> APP
    SHOP --> APP
    APP --> ORD["Central DB: buyer_seller_orders\n+ buyer_inventory_reservations"]
    ORD --> FUL["Dairy Admin: /dairy-store/orders\n(Accept -> Prepare -> Dispatch -> Deliver / COD)"]
```

- **Critical Rule:** `hasOwnShop=false` फक्त अतिरिक्त दुकान उत्पादने बंद करतो; Fresh Milk (`DAIRY_MILK`), Buyers (`/customers/buyers`) आणि Buyer Orders (`/dairy-store/orders`) नेहमी चालू राहतात.
- **Unverified Cross-DB Check:** COD confirm (`POST /dairy-store/orders/:id/cod-collected`) Tenant `dairy_cash_bank_entries` मध्ये mirror होते का हे Prompt 3 मध्ये तपासणे आवश्यक आहे.

---

## Workflow E — Staff Lifecycle & Granular Permissions (`DA-STAFF-001..005`)

- **Chain:** `/staff` → Create Staff (`POST /staff`) → Assign Role & Center → Optional Granular GRANT/REVOKE (`POST /staff/:id/permissions` with mandatory audit reason & optional expiry) → `users`, `user_center_assignments`, `staff_permission_grants`, `staff_permission_audit_logs` → Suspend/Activate (`PATCH /staff/:id/status`).
- **Downstream:** Sidebar menus, `App.tsx` route guards, Backend `authorizePermission`, Audit Trail.
- **Gap:** Email/OTP invitation endpoints (`staff.routes.ts:646-859`) backend-only आहेत.

---

## Workflow F — Milk Collection & Tank Allocation (`DA-LIVECOL-*`, `DA-SESSION-*`, `DA-REG-*`)

```mermaid
flowchart LR
    ID["Farmer Lookup\n(Code / Name / Mobile / RFID)"] --> MEAS["Qty + FAT + SNF/CLR\n(Manual or BLE/Scale)"]
    MEAS --> PREV["Rate Preview API\n(Active PUBLISHED Rate Chart)"]
    PREV --> SUB["Submit Collection\n(Idempotency Key)"]
    SUB --> DB1["milk_collections +\ncollection_quality_readings"]
    SUB --> DB2["ledger_entries\n(MILK_COLLECTION_CREDIT)"]
    SUB --> DB3["milk_inventory_movements\n(Tank Allocation)"]
    SUB --> EVT["dashboard_events_outbox -> SSE"]
    EVT --> DOWN["Dashboard / Sessions / Register /\nBills / Bonus / Reports"]
```

- **Failure / Bug Note:** `fatOffset`/`snfOffset` software offsets Preview (`DA-LIVECOL-002`) मध्ये लागू होत नाहीत — फक्त Submit (`DA-LIVECOL-003`) वर लागू होतात!
- **Adjustment:** मूळ नोंद न पुसता `DA-COLLREG-003` ने non-destructive `collection_adjustments` + Ledger delta नोंद होते.

---

## Workflow G — Rate Configuration & Vision OCR (`DA-RATE-001..008`)

- **Chain:** Choose Mode (Cow/Buffalo; `FAT_ONLY` / `FAT_SNF` / `FAT_CLR`) → Create Draft via **Manual Matrix**, **Auto Builder**, किंवा **Vision OCR** (async job via `rate_chart_ocr_jobs`) → `SUBMIT` → `APPROVE` (strict Maker-Checker: `created_by !== approved_by`) → `PUBLISH` → Collection App sync व `LiveCollectionCounter` मध्ये त्वरित लागू.

---

## Workflow H — Retail Milk Sales, Bulk Dispatch & Tank Inventory (`DA-SALE-*`)

- **Retail POS:** Category + Qty + Rate (default from `dairy_sales_rate_configs`) + Payment Mode (`CASH`/`UPI`/`BANK`/`FARMER_CREDIT`) + Source Tank → `retail_milk_sales`, `milk_inventory_movements` (OUT), `dairy_cash_bank_entries` किंवा `ledger_entries` (farmer credit). Returns ने stock व पैसे उलट नोंदवले जातात.
- **Bulk Dispatch:** Plant/Union buyer → Dispatch challan → Transit → Plant Acceptance/Rejection (fat/snf/qty variance) → Settlement (`bulk_dispatch_settlements`). Strict quantity conservation & state machine (migration `068`).

---

## Workflow I — Cattle Feed Store & Credit Sales (`DA-FEED-001..007`)

- **Chain:** Supplier → Purchase Invoice (`feed_purchases`, payable वाढते) → Supplier Payment (`feed_supplier_payments`, `feed_cash_bank_ledger`) → Customer Feed Sale (`feed_sales`; credit असल्यास Farmer Ledger debit) → Return (`feed_returns`) / Direct Repayment (`feed_customer_repayments`).
- **Downstream:** Farmer billing मध्ये credit feed sale वजावट होते; Feed Treasury व P&L अपडेट होते.

---

## Workflow J — Advances & Loans (`DA-ADV-001..007`)

- **Chain:** Request (`PENDING_APPROVAL`, ledger untouched) → Approve (Maker-Checker; solo owner needs override reason `>=5 chars`) → Disburse (`ACTIVE`, idempotency `ADV-DISB-${id}`, Ledger debit + Cash/Bank outflow) → Recovery (Auto via Monthly Bill `applyAdvanceRecovery=true` OR Manual Cash/Online repayment) → `FULLY_RECOVERED`.
- **Reversal Note:** Bill cancel केल्यावर बिलातील advance recovery पुन्हा उलट (restored) होते (`066`).

---

## Workflow K — Bills, Ledgers, Payouts & Union Bank Settlement (`DA-LEDGER-*`, `DA-BILL-*`, `DA-PAY-*`, `DA-CASH-*`)

```mermaid
flowchart LR
    COL["Milk Collections (+)"] --> BILL["Generate Bill\n(/billing — DRAFT)"]
    ADV["Advance Recovery (-)"] --> BILL
    FEED["Credit Feed Sales (-)"] --> BILL
    BON["Annual Bonus (+)"] --> BILL
    BILL --> FIN["Finalize Bill\n(FINALIZED)"]
    FIN --> PAYABLE["/payments Tab 2:\nPayable Customers"]
    PAYABLE --> BATCH["Create Payment Batch\n(payouts:maker)"]
    BATCH --> APP["Approve Batch\n(payouts:approve)"]
    APP --> EXP["Export Union Bank CAPS/NEFT File\n-> Mark Submitted"]
    EXP --> REC["Paste / Reconcile UTR Statement\n(PAID / FAILED / REVERSED)"]
    REC --> LED["Ledger + Bill Status +\nCash/Bank Book Updated"]
```

- **Note:** Live bank API/SFTP नाही — file export + manual statement reconciliation वापरले जाते (`DA-PAY-005`).

---

## Workflow L — Annual Bonus & Incentives (`DA-BONUS-001..006`)

- **Chain:** Create Bonus Cycle Period → Create Scheme & Eligibility Rules (min liters/days/pours/FAT/SNF; fixed/per-liter/value-%/category-wise) → Preview Snapshot (`annual_bonus_calculation_snapshots`) → Submit → Maker-Checker Approve → Post to Farmer Ledgers (`annual_bonus_allocations`, failure tracking in `annual_bonus_posting_failures`) → Period Close (or audited Reopen) → Visible in Farmer Portal (`/farmer/bonus`).

---

## Workflow M — Hardware, AMCU, EKOMILK Calibration & Monitoring (`DA-DEV-*`, `DA-LIVECOL-004..006`)

- **Chain:** Device Register / Provision (token once, `devices`) → Station Monitoring (`/devices` & Dashboard health) → Block/Unblock (`POST /dairy-admin/stations/:id/block` — hardcoded roles gap!) → EKOMILK Calibration Panel (vaulted passcode `device_calibration_configs`, execution ticket `device_calibration_execution_tickets`, secret-free `device_calibration_audit_logs`) → BLE GATT / Digital Scale diagnostics (`/collection/live` Hardware tab).
- **AMC Dependency:** AMC entitlement Super Admin कडून `amc_subscriptions` मधून Login token मध्ये येते.

---

## Workflow N — Support Helpdesk, SLA & Reports/Exports (`DA-SUP-*`, `DA-RPT-*`, `DA-AUDIT-*`)

- **Support:** Raise Ticket (Staff किंवा Farmer) → Assign / Reply (public/internal) / Attachment → SLA Pause/Resume & Auto-Escalation (5-min `dairyOperationsSweep` scheduler records warnings/breaches) → Escalate to Super Admin `/support-queue`.
- **Reports & Expenses:** Operations / Owner P&L / Farmer Documents (PDF/CSV exports) + Operating Expenses (`dairy_operating_expenses`). Audit Trail (`/audit`) सर्व governance events दाखवते (note: filter dropdown ला फक्त 8 hardcoded action पर्याय आहेत).
`,Overwrite:true,Path: