# DFarm Super Admin — Business Workflow & Module Impact Map

**दस्तऐवज क्रमांक:** Document 3 of 9  
**Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Evidence Status:** सर्व प्रवाहांचा स्रोत **`SOURCE VERIFIED`** (Runtime/DB execution **`NOT VERIFIED`** जोपर्यंत मानवी tester तपासत नाही).

---

## 1. End-to-End Business Workflows

### Workflow A: Dairy Tenant Complete Lifecycle (निर्मिती ते कायमचे बंद)

```mermaid
flowchart TD
    T["TRIGGER: नवीन डेअरी onboarding विनंती"] --> A["SA-DM-002/003: CreateDairyModal<br/>(POST /api/v1/dairies)"]
    A --> B["Validation: name, email, mobile,<br/>hasOwnShop boolean, measurementConfig,<br/>duplicate org/admin check (409)"]
    B --> C["Control-Plane DB Tx (dfarm_central):<br/>organizations (ACTIVE, primary_admin_activated=FALSE)<br/>dairy_centers (C-01 Main Center)<br/>users (PRIMARY_DAIRY_ADMIN, INACTIVE)<br/>user_center_assignments<br/>dairy_admin_invitations (SHA-256 hash, 48h)<br/>dairy_measurement_configs"]
    C --> D["Tenant DB Provisioning:<br/>CREATE DATABASE dfarm_tenant_code_hash<br/>Run 65 Tenant Migrations<br/>Sync Foundation Data (Org + C-01 + Shifts + User)"]
    D -->|SUCCESS: ACTIVE| E["Email Dispatch (Brevo/Gmail/Resend/SMTP)<br/>+ Tenant DB measurementConfig Sync<br/>+ Audit: DAIRY_CREATED<br/>+ SSE: DAIRY_CREATED"]
    D -->|FAILED| F["Email DEFERRED (SA-BUG-018)<br/>Status: FAILED / RETRY_REQUIRED<br/>Admin clicks Retry Provisioning (SA-DM-007)"]
    F --> D
    E --> G["Admin Activation Path 1:<br/>Email Link → /activate → OTP →<br/>POST /dairies/invitations/activate"]
    E --> H["Admin Activation Path 2:<br/>Direct Activate (Root Override)<br/>POST /dairies/:id/activate-admin"]
    G --> I["organizations.primary_admin_activated=TRUE<br/>users.status='ACTIVE' (+ Tenant Mirror)<br/>invitations.status='CONSUMED'<br/>Readiness: 25% → 50%<br/>SSE: DAIRY_ACTIVATED"]
    H --> I
    I --> J["Location & Discovery (SA-LOC-002)<br/>PATCH /dairies/:id/location →<br/>GET /dairies/nearby Eligible!"]
    I --> K["Suspend (SA-DM-008):<br/>organizations.status='SUSPENDED'<br/>Audit: DAIRY_SUSPENDED<br/>Admin Login + Nearby + AMC Blocked"]
    K --> L["Reactivate (SA-DM-009):<br/>organizations.status='ACTIVE'<br/>Audit: DAIRY_REACTIVATED"]
    K --> M["Deprovision (SA-DM-010):<br/>Exact confirmDairyCode required<br/>DROP DATABASE (no active conns)<br/>Delete memberships/mappings/users<br/>Org INACTIVE, code=DEL_hex"]
```

- **PRECONDITIONS:** सक्रिय `SUPER_ADMIN` session, अद्वितीय नाव, mobile आणि email.
- **RELATED RECORDS:** Control DB मध्ये `organizations` → `dairy_centers`, `users`, `user_center_assignments`, `dairy_admin_invitations`, `dairy_database_mappings`, `dairy_measurement_configs`, `dairy_bank_details` (API only), `platform_audit_logs`. Tenant DB मध्ये `organizations`, `dairy_centers`, `users`, `collection_shifts`, `dairy_measurement_configs`.
- **DOWNSTREAM MODULES:**
  - `/dairies` व `/dairies/:id` (readiness 25% → 50%)
  - `/databases` (physical DB inspection)
  - `/admins` (Primary Admin status `pending_verification` → `active`)
  - `/locations` व Customer App `/dairies/nearby` (active + coordinates)
  - Dairy Admin Portal login (`ACTIVE` user व `ACTIVE` org)
  - `/amc` (`SUSPENDED` org ला AMC entitlement `SUSPENDED` → Collection व Admin `BLOCKED`)
  - `/hardware` (फक्त `ACTIVE` डेअरीलाच hardware allocate होते)
  - `/audit` आणि Dashboard KPI cards + SSE live badges.
- **Global Safety on Deprovision:** `global_customer_identities` आणि इतर डेअरींचे `customer_dairy_memberships` कधीही delete होत नाहीत.

---

### Workflow B: Admin & Platform Operator Lifecycle

```text
TRIGGER: नवीन Platform Operator किंवा Primary Dairy Admin
→ PRECONDITIONS: SUPER_ADMIN session (PLATFORM_OPERATOR ला 403)
→ USER ACTION:
   • Platform Operator: /admins → Staff Tab → Provision Operator (SA-ADM-007)
   • Primary Admin Resend: /admins किंवा /dairies/:id → Resend Email (SA-ADM-002/016)
   • Logout / Revoke: Sidebar Sign Out (SA-AUTH-007)
→ API: POST /super-admin/users | POST /dairies/invitations/resend | POST /auth/logout
→ BACKEND:
   • Operator: users मध्ये role=user_role=('SUPER_ADMIN'|'PLATFORM_OPERATOR'), organization_id=NULL, status='ACTIVE'
   • Resend: जुनी PENDING/DELIVERED आमंत्रणे REVOKED → नवीन SHA-256 token 48h → email dispatch
   • Logout: access+refresh JWT jti → revoked_tokens
→ AUDIT: PLATFORM_USER_CREATED (operator); Resend ला platform_audit_logs नोंद नाही! (Gap)
→ DOWNSTREAM:
   • Operator /login वर OTP मागू शकतो (SMS config असल्यास).
   • जुनी activation link उघडल्यास /activate वर 'INVITATION_REVOKED' दिसते.
   • Logout नंतर जुन्या JWT ने कोणतीही API → 401 TOKEN_REVOKED.
   • Note: Primary Admin Ownership Transfer (SA-DM-020) NOT IMPLEMENTED.
```

---

### Workflow C: DFarm Central Store (Product → Multi-Seller Order → Fulfilment)

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAYMENT: Online Checkout (stock RESERVED)
    [*] --> PLACED: COD Checkout (stock RESERVED)
    PENDING_PAYMENT --> PLACED: Payment Webhook Verified
    PENDING_PAYMENT --> CANCELLED: Expired Sweep / Buyer Cancel (stock RELEASED)
    PLACED --> ACCEPTED: Super Admin Accept
    PLACED --> REJECTED: Super Admin Reject + Reason (stock RELEASED)
    PLACED --> CANCELLED: API/Buyer Cancel (stock RELEASED)
    ACCEPTED --> PREPARING: Super Admin Prepare
    PREPARING --> READY_FOR_DISPATCH: Super Admin Ready
    ACCEPTED --> CANCELLED: API/Buyer Cancel (stock RELEASED)
    PREPARING --> CANCELLED: API/Buyer Cancel (stock RELEASED)
    READY_FOR_DISPATCH --> OUT_FOR_DELIVERY: Super Admin Dispatch
    OUT_FOR_DELIVERY --> DELIVERED: Super Admin Deliver
    DELIVERED --> [*]
    CANCELLED --> [*]
    REJECTED --> [*]
```

- **TRIGGER:** Super Admin central product तयार करतो (`SA-CS-003`) आणि coverage policy चालू करतो (`SA-CO-007`).
- **ISOLATION GUARANTEE:** `ownership_type='DFARM_STORE'` व `organization_id IS NULL`. Tenant Dairy Stores (`dairy_store_products`) व Dairy Milk sales पासून पूर्णपणे स्वतंत्र!
- **STOCK EFFECTS:** Buyer checkout वेळी `central_store_products.stock_quantity` atomic update होऊन `buyer_inventory_reservations` (`RESERVED`) तयार होते व `central_store_stock_movements` लिहिले जाते. Order `REJECTED`/`CANCELLED` किंवा `release-expired` झाल्यावर stock idempotently परत मिळतो.
- **PARENT CHECKOUT EFFECT:** एकाच checkout मध्ये Dairy + DFarm Store दोन्ही असतील तर फक्त संबंधित order बदलल्यावर `buyer_checkouts.checkout_status` स्मार्ट पद्धतीने recompute होतो (`PLACED` / `PARTIALLY_CANCELLED` / `CANCELLED` / `COMPLETED`) — दुसऱ्या seller च्या ऑर्डरवर परिणाम होत नाही!
- **NOTIFICATIONS:** प्रत्येक status बदलावर `buyer_notification_outbox` मध्ये `ORDER_<STATUS>` (`dedupe_key` सह) नोंद जाते.

---

### Workflow D: Tenant Database Operations & Health

```text
TRIGGER: DB आरोग्य तपासणी किंवा Category A/B नियंत्रित दुरुस्ती (/databases?dairyId=...)
→ PRECONDITIONS: Provisioned tenant DB mapping (dairy_database_mappings)
→ ACTIONS:
   1. Verify Connection (SELECT 1)
   2. Validate Schema (18 core tables check)
   3. Reconcile Mapping (updates last_verified_at ONLY — no-op on status)
   4. Browse Catalog (Category A/B/C/D; unknown tables fail-closed READ_ONLY)
   5. View Record (Category D / sensitive fields redacted)
   6. Insert / Update / Soft-Delete (SUPER_ADMIN only; C & D hard-blocked)
→ AUDIT: platform_audit_logs मध्ये CONTROLLED_RECORD_INSERT / UPDATE / SOFT_DELETE / DELETE (before + after masked + reason)
→ DOWNSTREAM: थेट tenant DB मध्ये बदल केल्याने त्या डेअरीच्या Dairy Admin / Collection App ला तो डेटा दिसेल! (म्हणूनच Category C immutable व Category B साठी काळजी घेणे अत्यावश्यक.)
```

---

### Workflow E: Dairy Locations & Customer App Discovery

```text
TRIGGER: नवीन डेअरी नोंदणी किंवा पिन दुरुस्ती (/locations किंवा /dairies/:id)
→ USER ACTION: Places Search / Pin Drag / GPS / Manual Lat-Lng → Save Pin Location
→ API: PATCH /api/v1/dairies/:id/location
→ DB: control DB organizations + dairy_centers अपडेट → Tenant DB dairy_centers (best-effort)
→ SSE: DAIRY_UPDATED
→ AUDIT: platform_audit_logs मध्ये नोंद नाही (Source Verified Gap!)
→ DOWNSTREAM: Customer App GET /api/v1/dairies/nearby मध्ये जर status='ACTIVE' आणि lat/lng असतील तरच डेअरी दिसते.
```

---

### Workflow F: Global Policies (Rate & FAT/SNF)

```text
TRIGGER: फेडरेशन दर किंवा गुणवत्ता नियम बदलणे
→ ACTION: Create Policy → Draft Version (DRAFT) → Publish Version (PUBLISHED + SHA-256 checksum)
→ DB: global_rate_policies / global_rate_policy_versions | global_fat_snf_adjustment_policies / _versions
→ AUDIT: *_CREATED, *_VERSION_DRAFTED, *_VERSION_PUBLISHED
→ DOWNSTREAM: Dashboard 'Global Policies' KPI संख्या वाढते. (टीप: डेअरीच्या प्रत्यक्ष tenant rate_charts वर थेट auto-override होत नाही — 'INFERRED / NEEDS BUSINESS CONFIRMATION'.)
→ KNOWN DEFECTS: Rate Policy 'STATUTORY_MINIMUM' CHECK constraint मुळे fail; publish पुन्हा कॉल केल्यास published_at overwrite होते.
```

---

### Workflow G: Hardware Inventory & AMC Lifecycle

```text
Hardware:
  Register (AVAILABLE) → Assign to ACTIVE Dairy (ASSIGNED) → Maintenance / Faulty / Retired
                      ← Unassign (AVAILABLE, assigned_dairy_id=NULL)
  DB: central_hardware_inventory + hardware_assignment_history + platform_audit_logs
  Downstream: Dashboard Hardware KPIs, Monitoring total/assigned counts (Dairy Detail Hardware tab अजून 0/0 दाखवतो!).

AMC:
  Create Plan → Assign Subscription (PENDING_PAYMENT किंवा ACTIVE+PAID)
              → Activate Now / Verify Razorpay HMAC (ACTIVE + PAID)
              → Expiry जवळ → RENEWAL_DUE → Expiry नंतर Grace (GRACE_PERIOD) → EXPIRED
              → Policy Override / Suspend (SUSPENDED) / Reactivate (ACTIVE) / Close (CANCELLED)
  DB: amc_plans, amc_subscriptions, amc_policy_audit_logs (+ Create/Activate/Verify → platform_audit_logs)
  Downstream: GET /dairies/:id/entitlement, Dairy Detail AMC badge, Dashboard AMC KPIs, Collection App & Dairy Admin access gates (ALLOW_WITH_WARNING / READ_ONLY / BLOCK).
```

---

### Workflow H: Monitoring, Alerts, Helpdesk Queue & Diagnostic Support

```text
Monitoring/Alerts:
  /monitoring polls GET /super-admin/health (10s)
  /alerts: OPEN → ACKNOWLEDGED → RESOLVED
  Audit: ALERT_ACKNOWLEDGED, ALERT_RESOLVED (resolutionNotes फक्त audit + SSE मध्ये!)
  SSE: ALERT_ACKNOWLEDGED / ALERT_RESOLVED → Topbar Bell Badge व Dashboard Alert Card ताबडतोब अपडेट होतात.

Helpdesk Queue (071):
  Dairy escalates ticket (escalation_target='PLATFORM')
  → /support-queue (redacted farmer info, internal dairy notes hidden)
  → Reply (PUBLIC किंवा PLATFORM_SHARED; INFO_REQUESTED) / Escalate Team (L1→L2→L3) / Resolve
  → Tenant DB dairy_support_tickets, _comments, _history, notifications (deduped)

Diagnostic Support Access (033):
  /support-access → Request Session (15/30/60 min, justification ≥ 15 chars)
  → support_diagnostic_sessions + AUDIT SUPPORT_SESSION_AUTHORIZED + SSE SUPPORT_SESSION_CREATED
  → Topbar लाल pulsing banner दिसतो
  → Expiry timer (SUPPORT_SESSION_EXPIRED) किंवा Manual Revoke (SUPPORT_SESSION_REVOKED)
  → *** CRITICAL BUG: UI scopes vs DB CHECK mismatch! ***
```

---

### Workflow I: Platform Reports & Audit Trail

```text
Reports (/reports):
  POST /super-admin/reports/generate → dairy_growth | dairy_lifecycle | admin_compliance | sync_health | audit_trail
  → Client CSV (formula-injection safe) / JSON export
Audit (/audit):
  GET /super-admin/audit (limit default 50, max 100) → Payload Inspector Modal → JSON export
  POST /super-admin/audit → 403 AUDIT_DIRECT_WRITE_FORBIDDEN
```

---

## 2. Database Relationship Diagram (Central Control Plane)

```mermaid
erDiagram
    organizations ||--o{ dairy_centers : "has"
    organizations ||--o{ users : "employs (nullable for platform staff)"
    organizations ||--|| dairy_database_mappings : "maps to physical DB"
    organizations ||--o{ dairy_admin_invitations : "onboarding invites"
    organizations ||--o| dairy_bank_details : "encrypted payout bank"
    organizations ||--o{ amc_subscriptions : "subscribes"
    organizations ||--o{ central_hardware_inventory : "allocated devices"
    organizations ||--o{ hardware_assignment_history : "history"
    organizations ||--o{ platform_alerts : "related alerts"
    organizations ||--o{ support_diagnostic_sessions : "diagnostic access"
    organizations ||--o{ buyer_seller_orders : "DAIRY orders (NULL for DFARM_STORE)"
    amc_plans ||--o{ amc_subscriptions : "defines defaults"
    amc_subscriptions ||--o{ amc_policy_audit_logs : "audit trail"
    central_hardware_inventory ||--o{ hardware_assignment_history : "tracks moves"
    global_rate_policies ||--o{ global_rate_policy_versions : "versioned SHA-256"
    global_fat_snf_adjustment_policies ||--o{ global_fat_snf_adjustment_policy_versions : "versioned SHA-256"
    central_store_inventory_locations ||--o{ central_store_products : "holds"
    central_store_categories ||--o{ central_store_products : "categorizes"
    central_store_products ||--o{ central_store_stock_movements : "append-only moves"
    buyer_checkouts ||--o{ buyer_seller_orders : "splits per seller"
    buyer_seller_orders ||--o{ buyer_order_items : "line items"
    buyer_seller_orders ||--o{ buyer_order_status_history : "timeline"
    buyer_seller_orders ||--o{ buyer_inventory_reservations : "locks stock"
    buyer_payment_transactions ||--o{ buyer_payment_allocations : "splits payment"
```

---

## 3. Module-to-Module Impact Matrix (संपूर्ण प्रभाव तक्ता)

| Source Module | Action (Function ID) | Immediate Effect | Database Effect | Downstream Module | Expected Impact | Verification Method | Evidence Status |
|---|---|---|---|---|---|---|---|
| Dairy Mgmt | Create Dairy (`SA-DM-003`) | Step 3 दाखवते; नवीन डेअरी यादीत | Control DB: org/center/user/inv/mc/mapping; Tenant DB तयार + 65 migrations | `/dairies`, `/admins`, `/databases`, `/locations`, `/audit`, Dashboard | Primary Admin `pending`, Readiness `25%`, Dashboard Onboarding Pipeline +1, SSE `DAIRY_CREATED` | सर्व 5 पाने + `GET /dairies/:id` तपासा | `SOURCE VERIFIED` |
| Dairy Mgmt | Retry Provisioning (`SA-DM-007`) | Success/Error banner | `dairy_database_mappings` → `ACTIVE`, Tenant DB foundation sync | `/databases`, `/dairies/:id` | Failed setup आता Operational; center `C-01` तयार | `/databases?dairyId=...` Overview & Tables पहा | `SOURCE VERIFIED` |
| Dairy Mgmt | Direct Activate Admin (`SA-DM-014`) | Modal मध्ये `Active` badge | `users=ACTIVE`, `org.primary_admin_activated=TRUE`, `inv=CONSUMED` + Tenant user mirror | `/admins`, `/dairies/:id`, Dairy Admin Portal, Dashboard, `/audit` | Readiness `25%→50%`, Dairy Admin लॉगिन करू शकतो, SSE `DAIRY_ACTIVATED` | `/admins` verified, `/audit` event, Dairy Admin login | `SOURCE VERIFIED` |
| Dairy Mgmt | Resend Invite (`SA-DM-016`) | नवीन email dispatch संदेश | जुनी invite `REVOKED`, नवीन 48h `PENDING` | `/activate` (जुनी लिंक), `/admins` | जुन्या लिंकवर `Superseded Invitation Link` दिसेल | जुनी लिंक `/activate` मध्ये उघडून खात्री करा | `SOURCE VERIFIED` |
| Dairy Mgmt | Suspend Dairy (`SA-DM-008`) | `Suspended` badge | `organizations.status='SUSPENDED'`, audit `DAIRY_SUSPENDED` | Dairy Admin login, `/dairies/nearby`, `/amc` entitlement, Dashboard, `/audit` | Login blocked, nearby मधून गायब, AMC entitlement `SUSPENDED` (`BLOCKED`), SSE `DAIRY_SUSPENDED` | `/locations` (`Hidden`), `/dairies/:id/entitlement`, audit, Dairy Admin login | `SOURCE VERIFIED` *(reason banner bug)* |
| Dairy Mgmt | Reactivate Dairy (`SA-DM-009`) | `Active` badge | `organizations.status='ACTIVE'`, audit `DAIRY_REACTIVATED` | Dairy Admin login, `/dairies/nearby`, `/amc` entitlement, Dashboard | प्रवेश पूर्ववत (जर AMC स्वतः suspended नसेल) | `/locations`, `/dairies/:id/entitlement`, audit | `SOURCE VERIFIED` |
| Dairy Mgmt | Deprovision Dairy (`SA-DM-010`) | डेअरी यादीतून गायब (`INACTIVE`) | Physical DB dropped, memberships/mappings/users deleted, org `code=DEL_...` | `/dairies`, `/admins`, `/databases`, `/locations`, Dashboard | त्या डेअरीचा डेटा नाहीसा; **इतर डेअरींचे व global farmer identities सुरक्षित** | `/dairies`, `/admins`, दुसरी डेअरी उघडून खात्री | `SOURCE VERIFIED` |
| Dairy Mgmt | Edit Location (`SA-DM-012`, `SA-LOC-002`) | नवीन lat/lng दिसतात | Control `organizations`+`dairy_centers` + Tenant `dairy_centers` | `/locations`, `/dairies/:id`, Customer App `/dairies/nearby` | Discovery Eligible count बदलतो; nearby मध्ये नवीन स्थान | `/locations` व `GET /dairies/nearby?lat=&lng=` | `SOURCE VERIFIED` *(no audit log)* |
| Dairy Mgmt | Save Config (`SA-DM-018`) | `"updated and audited"` toast | फक्त `timezone`, shift hours, `dairy_measurement_configs` | Collection App shift windows & capture toggles | **Locale/Feature Flags save होत नाहीत; audit नाही!** | `F5` करून जुने/नवीन मूल्ये तुलना करा | `SOURCE VERIFIED` *(partial bug)* |
| Central Store | Create/Edit/Price/Stock (`SA-CS-003`–`009`) | Table row व KPIs बदलतात | `central_store_products`, `_stock_movements`, `_audit_events` | Buyer Catalogue, Checkout Quotes, `/central-store/orders` | `ACTIVE+VISIBLE+AVAILABLE` उत्पादन buyers ना दिसते; Dairy Store ला काहीही बदल नाही | Buyer catalogue व Movements modal तपासा | `SOURCE VERIFIED` |
| Central Orders | Reject/Cancel/Expire (`SA-CO-005`, `008`) | Order `REJECTED`/`CANCELLED` | `buyer_inventory_reservations='RELEASED'`, stock परत, `buyer_checkouts` recompute | `/central-store/products`, `buyer_notification_outbox` | Stock संख्या वाढते + `STOCK_IN`/restore movement; दुसऱ्या seller वर परिणाम नाही | Products मध्ये stock व movements modal पहा | `SOURCE VERIFIED` |
| Central Orders | Save Coverage Policy (`SA-CO-007`) | Coverage banner बदलतो | `buyer_seller_delivery_policies` (`DFARM_STORE`) | Buyer Checkout Quote | फक्त listed PIN codes वर delivery व COD उपलब्ध | Refresh + policy summary तपासा | `SOURCE VERIFIED` |
| Central Orders | Confirm COD (`SA-CO-006`) | Payment `COD_COLLECTED` | `buyer_seller_orders`, `buyer_payment_allocations='PAID'`, timeline | Buyer order view | COD pending मधून collected | Detail modal timeline + refresh | `SOURCE VERIFIED` |
| Tenant DB | Controlled Insert/Update/Delete (`SA-DB-009`–`011`) | Grid row बदलते | Target tenant physical table + `platform_audit_logs` | संबंधित डेअरीची apps (`/dairies`, Dairy Admin, Collection) | Operational डेटा बदलतो; Financial (C) व Security (D) ब्लॉक | Tenant table refresh + `/audit` before/after | `SOURCE VERIFIED` *(Cat B gap)* |
| Admins | Create Operator (`SA-ADM-007`) | Staff tab मध्ये नवीन row | `users` (`organization_id=NULL`), audit `PLATFORM_USER_CREATED` | `/platform-access`, `/login`, `/audit` | नवीन operator OTP लॉगिन करू शकतो (least privilege जर `PLATFORM_OPERATOR`) | `/platform-access` व `/audit` | `SOURCE VERIFIED` |
| Rate/FAT-SNF | Publish Version (`SA-RP-004`, `SA-FS-004`) | `Active Immutable` + SHA-256 | `global_*_policy_versions.status='PUBLISHED'`, audit | Dashboard 'Global Policies' KPI, `/audit` | Published versions count +1 | Dashboard KPI व `/audit` | `SOURCE VERIFIED` *(dairy auto-apply NOT confirmed)* |
| Hardware | Allocate / Unassign (`SA-HW-003`–`004`) | Row status व dairy बदलतात | `central_hardware_inventory`, `hardware_assignment_history`, audit | Dashboard Hardware KPIs, `/monitoring`, `/audit` | Allocated/Stock counts बदलतात (**Dairy Detail tab अजून 0/0 दाखवतो!**) | Dashboard + `/monitoring` + `/audit` | `SOURCE VERIFIED` |
| AMC | Assign/Activate/Suspend/Close (`SA-AMC-003`–`009`) | Status/Policy बदलते | `amc_subscriptions`, `amc_policy_audit_logs` (+ काहींना `platform_audit_logs`) | `/dairies/:id` AMC row, Dashboard AMC KPIs, Collection/Admin access | `SUSPENDED` / `EXPIRED` नुसार `BLOCK`/`READ_ONLY`/`WARN` | `/dairies/:id`, `GET /dairies/:id/entitlement`, AMC Audit modal | `SOURCE VERIFIED` |
| Alerts | Ack / Resolve (`SA-ALT-002`–`003`) | Status बदलते | `platform_alerts`, audit (`ALERT_*`), SSE | Topbar Bell Badge, Dashboard Sync Health Card | Open alerts count कमी होतो; critical शून्य झाल्यास `HEALTHY` | Topbar + Dashboard + `/audit` | `SOURCE VERIFIED` *(notes persistence bug)* |
| Support Queue | Reply / Escalate / Resolve (`SA-SUPQ-003`–`005`) | Ticket queue status बदलतो | Tenant DB `dairy_support_tickets`, `_comments`, `_history`, notification | Dairy Admin Helpdesk & Farmer App | Farmer ला `PUBLIC` उत्तर व Resolve notification दिसते; `PLATFORM_SHARED` फक्त Dairy staff ला | Dairy Admin Helpdesk मध्ये तिकिट पहा | `SOURCE VERIFIED` |
| Support Access | Request / Revoke (`SA-SUPA-002`–`003`) | Active Session Card + Topbar pulse | `support_diagnostic_sessions`, audit, SSE | Topbar, Dashboard `Diagnostic Support` KPI, `/audit` | Active count +1 / -1; expiry नंतर आपोआप निघून जातो | Topbar + Dashboard + History + `/audit` | `SOURCE VERIFIED` *(CHECK constraint bug!)* |
| Auth | Logout / Role Change (`SA-AUTH-007`) | `/login` वर redirect | `revoked_tokens` मध्ये jti | सर्व protected APIs & SSE | जुना JWT → `401 TOKEN_REVOKED`, SSE बंद | जुन्या token सह API कॉल करा | `SOURCE VERIFIED` |

---

## 4. कोणते डाउनस्ट्रीम परिणाम "अजून पुष्टी आवश्यक" (`NEEDS BUSINESS CONFIRMATION`) आहेत?

1. **Global Rate / FAT-SNF Policies → Tenant Rate Charts:** सध्या source मध्ये `global_rate_policy_versions` व `global_fat_snf_adjustment_policy_versions` tenant `rate_charts` वर आपोआप लागू करणारा sync/enforcement दिसत नाही — हे संदर्भ धोरण (advisory floor) आहे की hard constraint हे व्यवसायाने निश्चित करावे.
2. **Hardware Allocation → Tenant `devices` table:** Central `central_hardware_inventory` ला डेअरीशी जोडल्यावर tenant DB मधील `devices` टेबलमध्ये auto-sync होत नाही (`DairyDetailPage` Hardware tab अजूनही `0/0` दाखवतो).
3. **Dairy `Suspend` → Active JWT Sessions:** डेअरी सस्पेंड केल्यावर नवीन login व `/me` बंद होते (`org_status !== 'ACTIVE'`), तसेच `amcEntitlement` `SUSPENDED` होते — परंतु आधीच चालू असलेल्या Collection App offline sync वर तात्काळ कोणता व्यवहार हवा हे runtime वर तपासावे.
4. **Category B (`LIFECYCLE_ACTION_ONLY`) Direct CRUD:** `TenantDatabaseControlService` मध्ये Category B साठी direct insert/update/delete चालू ठेवायचे की फक्त workflow APIs पुरते बंद करायचे हे स्पष्ट करावे.
