# DFarm Super Admin — संपूर्ण Role & Permission Test Guide (RBAC व Authorization)

**दस्तऐवज क्रमांक:** Document 7 of 9  
**Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Evidence Status:** या दस्तऐवजातील सर्व permissions, middleware, role mappings आणि frontend guards **`SOURCE VERIFIED`** आहेत. Runtime/API execution अजून बाकी आहे (**`NOT VERIFIED`** / **`NOT RUN`**).  
**संबंधित स्रोत फाइल्स:**
- `packages/shared-types/src/permissions.ts` (`UNIFIED_ROLE_DEFAULT_PERMISSIONS`, lines 528–743)
- `services/backend/src/application/services/PermissionService.ts` (`LEGACY_ROLE_COMPAT_TOKENS`, `checkEffectivePermission`)
- `services/backend/src/presentation/routes/super-admin.routes.ts` (`requirePlatformStaffRole`, `requireSuperAdminRole`)
- `services/backend/src/presentation/routes/dairies.routes.ts` (`authorizeRoles`, cross-tenant checks)
- `services/backend/src/presentation/routes/tenant-database.routes.ts` (`authorizeRoles`)
- `services/backend/src/presentation/routes/central-store.routes.ts` (`enforceCentralStorePlatformScope`, `authorizePermission`)
- `services/backend/src/presentation/routes/central-orders.routes.ts` (`enforcePlatformOrderScope`, `authorizePermission`)
- `services/backend/src/presentation/routes/auth.routes.ts` (`resolveAdminAuthScope`, `createAdminMeHandler`)
- `apps/dfarm-super-admin/src/App.tsx`, `src/components/layout/ProtectedRoute.tsx`, `src/features/central-store/CentralStoreProductsPage.tsx`, `src/features/central-store/CentralOrdersPage.tsx`

---

## 1. भूमिकांची व्यवसाय जबाबदारी व Default Permissions (`SOURCE VERIFIED`)

DFarm प्लॅटफॉर्ममध्ये **Platform Staff** (`DF-PLATFORM` federation) आणि **Dairy / Tenant Staff & External Actors** यांच्यात कडक विभागणी (portal + role + tenant isolation) आहे.

| Role | Actor Type | व्यवसाय जबाबदारी | Super Admin Portal Login? | Default Platform Permissions (`permissions.ts` + `PermissionService.ts`) |
|---|---|---|---|---|
| `SUPER_ADMIN` | `STAFF` | संपूर्ण प्लॅटफॉर्मचा सर्वोच्च प्रशासक. Dairy निर्मिती, Tenant DB, Global Policies, AMC, Hardware, Central Store, Support Access, Platform Users — सर्व अधिकार. | **होय** (`/auth/super-admin/*`) | `FULL_DAIRY_ADMIN_DEFAULTS` + `platform:admin`, `central_store:read/manage`, `central_orders:read/manage`, `dairies:read/manage`, `admins:manage`, `hardware:read/manage`, `amc:read/manage`, `policies:read/manage`, `monitoring:read`, `alerts:manage`, `support:access`, `reports:platform_read`, `system:monitor`, आणि legacy `*`. `checkEffectivePermission` मध्ये `SUPER_ADMIN` साठी थेट `true`. |
| `PLATFORM_OPERATOR` | `STAFF` | निरीक्षण, अहवाल, अलर्ट हाताळणी, Central Store/Orders पाहणे व Support Tickets हाताळणे. **कोणतेही संरचनात्मक / विनाशकारी / वित्तीय / नीति बदलाचे अधिकार नाहीत.** | **होय** (`/auth/super-admin/*`) | `central_store:read`, `central_orders:read`, `system:monitor`, `monitoring:read`, `dairies:read`, `hardware:read`, `amc:read`, `policies:read`, `alerts:manage`, `reports:platform_read`, `audit:read`, `support:access_readonly` (+ legacy compat: `alerts:read`, `alerts:acknowledge`, `alerts:resolve`, `admins:read`, `policies:rate_read`, `policies:fat_snf_read`). **नाही:** `platform:admin`, `central_store:manage`, `central_orders:manage`, `dairies:manage`, `admins:manage`, `hardware:manage`, `amc:manage`, `policies:manage`, `support:access`. |
| `PRIMARY_DAIRY_ADMIN` / `DAIRY_OWNER` | `STAFF` | एका विशिष्ट Dairy चा मुख्य मालक/प्रशासक. फक्त स्वतःच्या `organizationId` साठी Dairy Admin Portal वापरतो. | **नाही** (`403 PORTAL_ROLE_FORBIDDEN`) | फक्त स्वतःच्या Dairy साठी config, measurement-config, location patch व `GET /dairies/:id` / `entitlement`. |
| `DAIRY_ADMIN` | `STAFF` | Dairy प्रशासक (`MANAGE_RATE_CHART_PERMISSIONS` वगळून इतर सर्व Dairy default permissions). | **नाही** (`403`) | फक्त स्वतःच्या `organizationId` साठी Dairy config, measurement-config, location patch, `GET /dairies/:id`. |
| `CENTER_MANAGER` | `STAFF` | एका संकलन केंद्राचा व्यवस्थापक. | **नाही** (`403`) | Super Admin पोर्टल किंवा API नाहीत (`GET /dairies/:id` फक्त स्वतःच्या Dairy साठी `organizationId` जुळल्यास). |
| `SUPERVISOR` (`SHIFT_SUPERVISOR`) | `STAFF` | शिफ्ट व अपवाद तपासणी. | **नाही** (`403`) | कोणतेही Super Admin अधिकार नाहीत (`403`). |
| `ACCOUNTANT` | `STAFF` | बिलिंग व पेमेंट हिशोब. | **नाही** (`403`) | कोणतेही Super Admin अधिकार नाहीत (`403`). |
| `COLLECTION_OPERATOR` | `STAFF` | कलेक्शन किऑस्कवर दूध संकलन. | **नाही** (`403`) | कोणतेही Super Admin अधिकार नाहीत (`403`). |
| `REGISTRATION_OFFICER` | `STAFF` | शेतकरी नोंदणी तपासणी. | **नाही** (`403`) | कोणतेही Super Admin अधिकार नाहीत (`403`). |
| `INVENTORY_MANAGER` | `STAFF` | खाद्य/स्टॉक व्यवस्थापन. | **नाही** (`403`) | कोणतेही Super Admin अधिकार नाहीत (`403`). |
| `FARMER_CUSTOMER` | `CUSTOMER` | दूध पुरवठा करणारा शेतकरी (Farmer App). | **नाही** (`403`) | कोणतेही Super Admin अधिकार नाहीत (`403`). |
| `GUEST_FARMER` | `GUEST` | नवीन शेतकरी (अद्याप Dairy सदस्य नाही). | **नाही** (`403`) | फक्त Public `/dairies/nearby` व स्व-नोंदणी. |
| `MILK_BUYER` | `BUYER` | दूध/स्टोअर खरेदीदार (Buyer App). | **नाही** (`403`) | `BUYER_PERMISSIONS` मात्र. Super Admin व `/platform/central-store/*` साठी `403`. |
| Unauthenticated | — | लॉगिन नसलेला वापरकर्ता. | **नाही** (`/login` redirect) | फक्त Public endpoints (`/health*`, `/auth/health`, `/auth/super-admin/otp/*`, `/auth/refresh-token`, `/auth/logout`, `/dairies/invitations/*`, `/dairies/nearby`, signed product image URL). |

> **महत्त्वाची सुरक्षा टीप (`SOURCE VERIFIED`):**  
> `SUPER_ADMIN` आणि `PLATFORM_OPERATOR` हे **Dairy Admin Portal** (`/auth/dairy-admin/otp/*`, `/auth/dairy-admin/me`) वर देखील लॉगिन करू **शकत नाहीत** (`403 PORTAL_ROLE_FORBIDDEN`). तसेच `auth.routes.ts` मधील `createAdminMeHandler` हे दरवेळी DB मधून `users.status === 'ACTIVE'` आणि `organization_id` पडताळूनच सत्र वैध ठरवते.

---

## 2. Frontend Hidden Buttons vs Backend-Enforced Authorization (`SOURCE VERIFIED`)

**QA साठी अत्यंत महत्त्वाचा फरक:** केवळ बटन लपवणे ही सुरक्षा नाही! खरी सुरक्षा Backend middleware ने होते.

| स्तर | प्रत्यक्ष परिस्थिती (स्रोत तपासणीनुसार) |
|---|---|
| **Route Guard (`App.tsx` + `ProtectedRoute.tsx`)** | `ProtectedRoute` मध्ये `requiredPermission` व `requiredPermissions` props समर्थित आहेत, **परंतु `App.tsx` कोणत्याही route ला `requiredPermission` पास करत नाही.** त्यामुळे `PLATFORM_OPERATOR` सर्व 21 authenticated URLs थेट उघडू शकतो. |
| **Frontend वर बटणे लपवणारे एकमेव मॉड्युल्स** | 1) **`CentralStoreProductsPage.tsx`** (`central_store:manage` नसल्यास Add/Edit/Price/Stock/Visibility/Status/Image बटणे लपवते आणि read-only संदेश दाखवते).<br>2) **`CentralOrdersPage.tsx`** (`central_orders:manage` नसल्यास Save Policy, Advance Status, Reject, Confirm COD, Scheduler बटणे लपवते). |
| **Frontend वर बटणे दिसतात पण Backend `403` देते (UI Gap — Bug Candidate)** | `DairyListPage`, `DairyDetailPage`, `AdminListPage`, `TenantDatabaseManagerPage`, `GlobalRatePoliciesPage`, `GlobalFatSnfPoliciesPage`, `HardwareInventoryPage`, `AmcManagementPage`, `SupportAccessPage`, `PlatformAccessPage` — या सर्व पानांवर `PLATFORM_OPERATOR` ला Create/Edit/Suspend/Delete/Publish/Assign/Insert/Revoke बटणे **दिसतात** (`SA-BUG` / UI Authorization Gap). पण क्लिक केल्यास Backend (`requireSuperAdminRole` / `authorizeRoles('SUPER_ADMIN')`) ने **`403 Forbidden`** परत येते. |
| **Audit Immutability Guard** | `POST /api/v1/super-admin/audit` ला अगदी `SUPER_ADMIN` साठी देखील **`403 AUDIT_DIRECT_WRITE_FORBIDDEN`** परत मिळते. |
| **Production Purge Guard** | `DELETE /api/v1/dairies/admin/by-phone/:phone` आणि `DELETE /api/v1/dairies/purge/phone/:phone` हे `NODE_ENV !== 'test'` असल्यास सर्वांना (अगदी `SUPER_ADMIN` ला) **`403 Forbidden`** देतात. |
| **Audit Role Attribution Bug (`SOURCE VERIFIED`)** | `PostgresSuperAdminRepository.logAudit` मध्ये `actorRole: 'SUPER_ADMIN'` hardcoded असल्यामुळे `PLATFORM_OPERATOR` ने alert acknowledge/resolve केल्यावरही `platform_audit_logs` मध्ये चुकीची भूमिका (`SUPER_ADMIN`) नोंदवली जाऊ शकते. Runtime ला `TC-RBAC-002` मध्ये तपासा! |

---

## 3. संपूर्ण Module-wise Role & Permission Matrix (`SOURCE VERIFIED`)

**संकेताक्षर:** `V` = View/Read, `C` = Create, `U` = Update, `D` = Delete/Deprovision, `A` = Approve/Publish/Activate/Resolve, `✔` = परवानगी, `✔(own)` = फक्त स्वतःचे `organizationId`, `✖(403)` = Backend `403`, `✖(401)` = `401 Unauthorized`, `N/A` = endpoint अस्तित्वात नाही.

| Module (Route) | `SUPER_ADMIN` | `PLATFORM_OPERATOR` | `PRIMARY_DAIRY_ADMIN` / `DAIRY_OWNER` / `DAIRY_ADMIN` | Other Dairy Staff (`CENTER_MANAGER` .. `INVENTORY_MANAGER`) | `FARMER_CUSTOMER` / `GUEST_FARMER` / `MILK_BUYER` | Unauthenticated | निर्बंध / विशेष अटी |
|---|---|---|---|---|---|---|---|
| **1. Auth & Activation** (`/login`, `/activate`, `/privacy`) | V/C (OTP login, logout, me) | V/C (OTP login, logout, me) | Public activation फक्त valid token ने; SA login `✖(403)` | SA login `✖(403)` | SA login `✖(403)` | Public OTP/activate/privacy | Dairy Staff ला `POST /auth/super-admin/otp/*` `403`; Platform Staff ला `/auth/dairy-admin/*` `403`. |
| **2. Dashboard** (`/`) | V (`metrics`, `analytics`) | V (`metrics`, `analytics`) | `✖(403)` | `✖(403)` | `✖(403)` | `✖(401)` | `requirePlatformStaffRole`. |
| **3. Realtime SSE** (`/events/ticket`, `/events`) | V/C | V/C | `✖(403)` | `✖(403)` | `✖(403)` | `✖(401)` | Short-lived 30s single-use ticket; JWT URL मध्ये नाही. |
| **4. Dairy Management** (`/dairies`, `/dairies/:dairyId`) | V/C/U/D/A (`DF-PLATFORM` delete `403`) | V फक्त (`POST/PATCH/PUT/DELETE` `✖(403)`) | V/U(own) फक्त `GET /:id`, `GET /:id/entitlement`, `GET/PUT /:id/measurement-config`, `PATCH /:id/config`, `PATCH /:id/location` | `GET /:id`, `GET /:id/entitlement`, `GET /:id/measurement-config` फक्त `✔(own)` (config/location `✖(403)`) | `✖(403)` | `✖(401)` | `PLATFORM_OPERATOR` ला `PATCH /:id/config`, `PUT /:id/measurement-config`, `PATCH /:id/location` नाही (`403`). |
| **5. Dairy Onboarding Actions** (`resend`, `activate-admin`, `retry-provisioning`, `sync-foundation`, `suspend`, `reactivate`, `deprovision`) | C/U/D/A | `✖(403)` | `✖(403)` | `✖(403)` | `✖(403)` | `✖(401)` | `authorizeRoles('SUPER_ADMIN')`. Test purge फक्त `NODE_ENV=test`. |
| **6. Dairy Bank Details** (API only: `/super-admin/dairies/:id/bank-details`) | V/C/U | V फक्त (`PUT` `✖(403)`) | `✖(403)` | `✖(403)` | `✖(403)` | `✖(401)` | UI नाही; masked retrieval. |
| **7. DFarm Central Store Products** (`/central-store/products`) | V/C/U/A (`central_store:manage`) | V फक्त (UI buttons लपलेले + API `✖(403)`) | `✖(403)` | `✖(403)` | `✖(403)` | `✖(401)` (signed image token अपवाद) | Forged `organizationId`/`dairyId`/`ownershipType` → `403`. |
| **8. Central Store Orders & Policy** (`/central-store/orders`) | V/C/U/A (`central_orders:manage`) | V फक्त (UI buttons लपलेले + API `✖(403)`) | `✖(403)` | `✖(403)` | `✖(403)` | `✖(401)` | `DFARM_STORE` scope only; Dairy order `orderId` → `404`. |
| **9. Tenant Database Manager** (`/databases`, `/dairies/:id/database`) | V/C/U/D (Cat A मात्र; Cat C/D blocked) + `verify/validate/retry/reconcile` | V + `verify-connection`, `validate-schema`, `migrations` (`POST/PUT/DELETE/retry/reconcile` `✖(403)`) | `✖(403)` | `✖(403)` | `✖(403)` | `✖(401)` | दोन्ही mount paths (`/super-admin/tenants/:dairyId/database` व `/dairies/:dairyId/database`). |
| **10. Admin & Operator Management** (`/admins`, `/platform-access`) | V/C (`POST /users`, `resend`) | V फक्त (`POST /users`, `resend` `✖(403)`) | `✖(403)` | `✖(403)` | `✖(403)` | `✖(401)` | `POST /users` फक्त `SUPER_ADMIN` किंवा `PLATFORM_OPERATOR` role तयार करू शकते. |
| **11. Dairy Locations & Discovery** (`/locations`, `/dairies/nearby`) | V/U | V फक्त (`PATCH /:id/location` `✖(403)`) | `PATCH /:id/location` `✔(own)` | `✖(403)` | `/dairies/nearby` Public V | `/dairies/nearby` Public V | Suspended dairy nearby मधून वगळली जाते. |
| **12. Global Rate Policies** (`/policies/rate`) | V/C/A (draft + publish) | V फक्त (`POST` `✖(403)`) | `✖(403)` | `✖(403)` | `✖(403)` | `✖(401)` | `requireSuperAdminRole` सर्व write/publish वर. |
| **13. Global FAT/SNF Policies** (`/policies/fat-snf`) | V/C/A (draft + publish) | V फक्त (`POST` `✖(403)`) | `✖(403)` | `✖(403)` | `✖(403)` | `✖(401)` | `requireSuperAdminRole` सर्व write/publish वर. |
| **14. Hardware Inventory** (`/hardware`) | V/C/U/A (register, assign, unassign, status) | V फक्त (writes `✖(403)`) | `✖(403)` | `✖(403)` | `✖(403)` | `✖(401)` | `requireSuperAdminRole`. |
| **15. AMC & Service Management** (`/amc`) | V/C/U/A (plans, policy, subs, activate, verify-payment, suspend, reactivate, close) | V फक्त (`GET /plans`, `/subscriptions`, `/audit`; writes `✖(403)`) | स्वतःचे `GET /dairies/:id/entitlement` मात्र | स्वतःचे `GET /dairies/:id/entitlement` मात्र | `✖(403)` | `✖(401)` | `verify-payment` केवळ SaaS/AMC साठी. |
| **16. Platform Monitoring & Alerts** (`/monitoring`, `/alerts`) | V/A (health, list, ack, resolve) | **V/A** (`acknowledge` व `resolve` ला परवानगी!) | `✖(403)` | `✖(403)` | `✖(403)` | `✖(401)` | `PLATFORM_OPERATOR` कडे `alerts:manage` आहे; पण audit मध्ये role `SUPER_ADMIN` नोंदवण्याचा bug! |
| **17. Support Helpdesk Queue** (`/support-queue`) | V/C/U/A (list, detail, reply, escalate, resolve) | **V/C/U/A** (सर्व `/support-tickets/**` फक्त `requirePlatformStaffRole`!) | `✖(403)` (Dairy Portal मध्ये स्वतंत्र route) | `✖(403)` | `✖(403)` | `✖(401)` | Ticket-scoped; financial tables पासून वेगळे. |
| **18. Diagnostic Support Access** (`/support-access`) | V/C/U (request session, revoke) | V फक्त (`POST /support/sessions`, `/revoke` `✖(403)`) | `✖(403)` | `✖(403)` | `✖(403)` | `✖(401)` | `033` CHECK mismatch (`READ_ONLY` vs `read_only_diagnostics`) लक्षात ठेवा. |
| **19. Platform Reports** (`/reports`) | V/C (`POST /reports/generate`) | V/C (`POST /reports/generate`) | `✖(403)` | `✖(403)` | `✖(403)` | `✖(401)` | Read-only aggregation; export client-side. |
| **20. Audit Logs** (`/audit`) | V फक्त (`POST /audit` `✖(403)`) | V फक्त (`POST /audit` `✖(403)`) | `✖(403)` | `✖(403)` | `✖(403)` | `✖(401)` | Append-only system generated logs. |
| **21. Platform Settings** (`/settings`) | V फक्त (read-only) | V फक्त (read-only) | `✖(403)` | `✖(403)` | `✖(403)` | `✖(401)` | Write endpoint नाही. |

---

## 4. Authorization व RBAC Manual Test Cases (`TC-RBAC-001` – `TC-RBAC-010`)

> **सुरक्षा नियम:** सर्व चाचण्यांसाठी `DFARM_QA_MANUAL_<DATE>_RBAC_<ID>` असे synthetic accounts वापरा. कधीही खऱ्या OTP/JWT चा स्क्रीनशॉट किंवा लॉग दस्तऐवजात ठेवू नका.

### `TC-RBAC-001` — Authorized `SUPER_ADMIN` Full Read/Write Smoke Check
- **MODULE:** Cross-Module RBAC | **FUNCTION:** `SA-AUTH-001`, `SA-DM-001`, `SA-CS-001`, `SA-CO-001`
- **BUSINESS PURPOSE:** मुख्य `SUPER_ADMIN` ला सर्व मंजूर modules मध्ये प्रवेश व write अधिकार आहेत याची खात्री.
- **RISK:** High | **TEST TYPE:** Positive / Permission | **REQUIRED ROLE:** `SUPER_ADMIN` | **ENVIRONMENT:** Staging / Local QA
- **PRECONDITIONS:** Active `SUPER_ADMIN` QA account.
- **SYNTHETIC TEST DATA:** Run marker `DFARM_QA_MANUAL_<DATE>_RBAC_001`.
- **EXECUTION STEPS:**
  1. `/login` वर `SUPER_ADMIN` OTP ने लॉगिन करा.
  2. `GET /api/v1/auth/super-admin/me` response मध्ये `role: "SUPER_ADMIN"` व `central_store:manage`, `central_orders:manage`, `platform:admin` असल्याची खात्री करा.
  3. `/central-store/products` आणि `/central-store/orders` उघडून write बटणे दिसतात का ते पहा.
  4. `/dairies`, `/databases`, `/policies/rate`, `/amc`, `/hardware`, `/support-access`, `/audit`, `/settings` एकदा लोड करा.
- **EXPECTED UI:** सर्व 17 sidebar मेनू दिसतात; Central Store/Orders वर सर्व write बटणे उपलब्ध.
- **EXPECTED API:** सर्व `GET` कॉल `200 OK`.
- **EXPECTED DATABASE:** कोणताही बदल नाही (read smoke).
- **EXPECTED DOWNSTREAM EFFECT:** N/A.
- **EXPECTED AUDIT EVENT:** N/A.
- **ACTUAL RESULT:** `_____________` | **STATUS:** `NOT RUN` | **EVIDENCE:** `_____________` | **DEFECT ID:** `___` | **TESTER REMARKS:** `___`

### `TC-RBAC-002` — `PLATFORM_OPERATOR` Read/Write Split & Alert Attribution Bug Check
- **MODULE:** Cross-Module RBAC | **FUNCTION:** `SA-CS-009`, `SA-CO-008`, `SA-ALT-002`, `SA-SUPQ-003`, `SA-PA-002`
- **BUSINESS PURPOSE:** `PLATFORM_OPERATOR` फक्त monitor/alerts/support-queue/reports/read करू शकतो, पण write/provisioning/policy/DB-edit करू शकत नाही.
- **RISK:** Critical | **TEST TYPE:** Negative / Permission | **REQUIRED ROLE:** `PLATFORM_OPERATOR` | **ENVIRONMENT:** Staging / Local QA
- **PRECONDITIONS:** Synthetic `PLATFORM_OPERATOR` account तयार केलेले (`POST /super-admin/users`).
- **SYNTHETIC TEST DATA:** QA Operator mobile, एक synthetic `OPEN` alert, एक synthetic `PLACED` central order (read).
- **EXECUTION STEPS:**
  1. `PLATFORM_OPERATOR` म्हणून लॉगिन करून `/auth/super-admin/me` तपासा (`central_store:manage` नसावा).
  2. `/central-store/products` व `/central-store/orders` उघडा — write बटणे लपलेली आहेत का ते पहा.
  3. `/dairies`, `/hardware`, `/amc`, `/policies/rate`, `/databases`, `/support-access` उघडा आणि कोणती write बटणे UI वर दिसतात ते नोंदवा.
  4. Browser DevTools मधून खालील forbidden write API कॉल करा (synthetic ID वर): `POST /dairies`, `POST /super-admin/hardware`, `POST /super-admin/policies/rate`, `POST /super-admin/users`, `POST /super-admin/support/sessions`, `POST /platform/central-store/products`, `POST /platform/central-store/orders/:id/status`, `POST /super-admin/tenants/:dairyId/database/actions/reconcile-mapping`.
  5. `/alerts` वर जाऊन एका synthetic `OPEN` alert वर **Acknowledge** क्लिक करा आणि नंतर `/audit` तपासा.
  6. `/support-queue` वर जाऊन एक escalated test ticket उघडा व Reply करा.
- **EXPECTED UI:** Central Store/Orders read-only banner; इतर pages वर UI gap म्हणून write बटणे दिसत असल्यास defect नोंदवा (`UI-RBAC-GAP`), पण कोणताही बदल सेव्ह होऊ नये. Alert व Support Queue कृती यशस्वी.
- **EXPECTED API:** सर्व स्टेप 4 चे कॉल **`403 Forbidden`**; Alert ack व Support reply **`200`/`201`**.
- **EXPECTED DATABASE:** कोणताही forbidden record तयार/बदलू नये; `platform_alerts.status` = `ACKNOWLEDGED`; **`platform_audit_logs` मध्ये `actor_role` तपासा** (Source bug: `SUPER_ADMIN` hardcoded असल्यास defect confirm करा).
- **EXPECTED DOWNSTREAM EFFECT:** Alerts badge कमी होते.
- **EXPECTED AUDIT EVENT:** Alert ack audit तयार होतो (role mismatch तपासा).
- **ACTUAL RESULT:** `_____________` | **STATUS:** `NOT RUN` | **EVIDENCE:** `_____________` | **DEFECT ID:** `___` | **TESTER REMARKS:** `___`

### `TC-RBAC-003` — Dairy Admin / Staff Trying Super Admin Portal Login & APIs
- **MODULE:** Auth & Portal Separation | **FUNCTION:** `SA-AUTH-002`
- **BUSINESS PURPOSE:** एका Dairy चा Admin प्लॅटफॉर्म स्तरावरील इतर Dairy चा डेटा पाहू किंवा बदलू शकत नाही.
- **RISK:** Critical | **TEST TYPE:** Negative / Security | **REQUIRED ROLE:** `PRIMARY_DAIRY_ADMIN` / `DAIRY_ADMIN` | **ENVIRONMENT:** Staging / Local QA
- **PRECONDITIONS:** Active QA Dairy Admin account + त्याचा Dairy Admin JWT.
- **SYNTHETIC TEST DATA:** QA Dairy Admin mobile & token.
- **EXECUTION STEPS:**
  1. Super Admin `/login` वर QA Dairy Admin mobile टाकून OTP मागवा.
  2. Dairy Admin Portal मधून मिळालेला valid JWT घेऊन `GET /api/v1/auth/super-admin/me` कॉल करा.
  3. त्याच JWT ने `GET /api/v1/super-admin/dashboard/metrics`, `GET /api/v1/dairies`, `GET /api/v1/super-admin/tenants/:dairyId/database/overview`, `GET /api/v1/platform/central-store/products`, `GET /api/v1/platform/central-store/orders` कॉल करा.
  4. उलट चाचणी: `SUPER_ADMIN` token ने `GET /api/v1/auth/dairy-admin/me` कॉल करा.
- **EXPECTED UI:** Step 1 मध्ये error message; लॉगिन अवरोधित.
- **EXPECTED API:** सर्व Super Admin व Central Store APIs वर **`403 Forbidden`** (`PORTAL_ROLE_FORBIDDEN` / `PLATFORM_ROLE_REQUIRED`). Step 4 वरही `403 PORTAL_ROLE_FORBIDDEN`.
- **EXPECTED DATABASE:** कोणताही बदल नाही; कोणताही OTP challenge जारी होऊ नये.
- **EXPECTED DOWNSTREAM EFFECT:** Zero cross-tenant leak.
- **EXPECTED AUDIT EVENT:** N/A (auth rejection).
- **ACTUAL RESULT:** `_____________` | **STATUS:** `NOT RUN` | **EVIDENCE:** `_____________` | **DEFECT ID:** `___` | **TESTER REMARKS:** `___`

### `TC-RBAC-004` — Farmer / Milk Buyer Trying Super Admin & Central Store APIs
- **MODULE:** Auth & Role Isolation | **FUNCTION:** `SA-AUTH-002`, `SA-CS-008`
- **BUSINESS PURPOSE:** सामान्य ग्राहक किंवा खरेदीदार Central Store किंमत, स्टॉक किंवा ऑर्डर हाताळू शकत नाही.
- **RISK:** Critical | **TEST TYPE:** Negative / Security | **REQUIRED ROLE:** `FARMER_CUSTOMER`, `MILK_BUYER` | **ENVIRONMENT:** Staging / Local QA
- **PRECONDITIONS:** Valid QA Customer किंवा Milk Buyer JWT.
- **SYNTHETIC TEST DATA:** QA Buyer / Customer Bearer token.
- **EXECUTION STEPS:**
  1. Buyer/Customer token ने `GET /api/v1/super-admin/health`, `GET /api/v1/dairies`, `GET /api/v1/platform/central-store/products`, `PATCH /api/v1/platform/central-store/products/:id/price`, `GET /api/v1/platform/central-store/orders` कॉल करा.
  2. `GET /api/v1/dairies/nearby` (public) कॉल करा.
- **EXPECTED UI:** N/A (API check).
- **EXPECTED API:** Step 1 मधील सर्व कॉल **`403 Forbidden`**; Step 2 `200 OK` (फक्त active dairies).
- **EXPECTED DATABASE:** कोणताही बदल नाही.
- **EXPECTED DOWNSTREAM EFFECT:** किंमत/स्टॉक सुरक्षित.
- **EXPECTED AUDIT EVENT:** N/A.
- **ACTUAL RESULT:** `_____________` | **STATUS:** `NOT RUN` | **EVIDENCE:** `_____________` | **DEFECT ID:** `___` | **TESTER REMARKS:** `___`

### `TC-RBAC-005` — Unauthenticated Direct URL & API Access
- **MODULE:** Shell / Auth | **FUNCTION:** `SA-AUTH-006`, `SA-SHL-004`
- **BUSINESS PURPOSE:** लॉगिनशिवाय कोणीही Super Admin स्क्रीन किंवा API डेटा पाहू शकत नाही.
- **RISK:** Critical | **TEST TYPE:** Negative / Security | **REQUIRED ROLE:** Unauthenticated | **ENVIRONMENT:** Staging / Local QA
- **PRECONDITIONS:** Incognito browser (clean storage/cookies).
- **SYNTHETIC TEST DATA:** N/A.
- **EXECUTION STEPS:**
  1. थेट `/`, `/dairies`, `/databases`, `/central-store/products`, `/central-store/orders`, `/audit`, `/settings`, `/platform-access` URL उघडा.
  2. Authorization header शिवाय `GET /api/v1/super-admin/dashboard/metrics`, `GET /api/v1/dairies`, `GET /api/v1/super-admin/tenants/:id/database/tables`, `GET /api/v1/platform/central-store/orders`, `POST /api/v1/super-admin/events/ticket` कॉल करा.
- **EXPECTED UI:** प्रत्येक खाजगी URL आपोआप `/login` वर redirect होतो; कोणताही संरक्षित डेटा flash होत नाही.
- **EXPECTED API:** सर्व स्टेप 2 कॉल **`401 Unauthorized`**.
- **EXPECTED DATABASE:** कोणताही बदल नाही.
- **EXPECTED DOWNSTREAM EFFECT:** SSE ticket मिळत नाही.
- **EXPECTED AUDIT EVENT:** N/A.
- **ACTUAL RESULT:** `_____________` | **STATUS:** `NOT RUN` | **EVIDENCE:** `_____________` | **DEFECT ID:** `___` | **TESTER REMARKS:** `___`

### `TC-RBAC-006` — Expired / Revoked JWT & Suspended Operator Session
- **MODULE:** Session & Revocation | **FUNCTION:** `SA-AUTH-006`, `SA-AUTH-007`
- **BUSINESS PURPOSE:** Sign Out केल्यानंतर किंवा token कालबाह्य झाल्यावर जुने JWT पुन्हा वापरता येऊ नये.
- **RISK:** Critical | **TEST TYPE:** Negative / Security | **REQUIRED ROLE:** `SUPER_ADMIN` / `PLATFORM_OPERATOR` | **ENVIRONMENT:** Staging / Local QA
- **PRECONDITIONS:** वैध QA सत्र; Sign Out करण्याआधी access token कॉपी करून तात्पुरते चाचणीत वापरा (जतन/शेअर करू नका).
- **SYNTHETIC TEST DATA:** Test session token (temporary memory only).
- **EXECUTION STEPS:**
  1. लॉगिन करा, नंतर **Sign Out** क्लिक करा (`POST /auth/logout`).
  2. जुन्या access token ने `GET /api/v1/super-admin/dashboard/metrics` व `GET /api/v1/auth/super-admin/me` कॉल करा.
  3. जुन्या refresh token ने `POST /api/v1/auth/refresh-token` कॉल करा.
  4. QA DB team च्या मदतीने एका synthetic `PLATFORM_OPERATOR` ला inactive/suspended करून (केवळ isolated QA मध्ये) त्याची सध्याची session `/auth/super-admin/me` व `GET /super-admin/health` वर तपासा.
- **EXPECTED UI:** Storage स्वच्छ; Sign Out नंतर `/login` दिसतो; refresh अयशस्वी झाल्यास पुन्हा `/login`.
- **EXPECTED API:** Steps 2–4 **`401 Unauthorized`** (revoked/invalid) किंवा Step 4 मध्ये **`403`** (`Administrator account is suspended or inactive`).
- **EXPECTED DATABASE:** Revoked token DB table मध्ये नोंदवला जातो (`REVOCATION_DB_UNAVAILABLE` नाही).
- **EXPECTED DOWNSTREAM EFFECT:** SSE stream बंद होतो.
- **EXPECTED AUDIT EVENT:** N/A.
- **ACTUAL RESULT:** `_____________` | **STATUS:** `NOT RUN` | **EVIDENCE:** `_____________` | **DEFECT ID:** `___` | **TESTER REMARKS:** `___`

### `TC-RBAC-007` — Cross-Tenant Isolation (`DF-PLATFORM`, Forged `organizationId`, Dairy Order Leak)
- **MODULE:** Multi-Tenant Isolation | **FUNCTION:** `SA-DM-011`, `SA-CS-008`, `SA-CO-007`
- **BUSINESS PURPOSE:** Tenant आणि Platform डेटा कधीही एकमेकांत मिसळू नये.
- **RISK:** Critical | **TEST TYPE:** Security / Isolation | **REQUIRED ROLE:** `SUPER_ADMIN` + `DAIRY_ADMIN` (for Dairy B check) | **ENVIRONMENT:** Staging / Local QA
- **PRECONDITIONS:** दोन synthetic dairies (Dairy A, Dairy B) आणि एक Dairy-owned buyer order.
- **SYNTHETIC TEST DATA:** `DF-PLATFORM` ID (`00000000-0000-0000-0000-000000000001`), Dairy A & B IDs, Dairy-owned `orderId`.
- **EXECUTION STEPS:**
  1. `SUPER_ADMIN` ने `POST /platform/central-store/products` मध्ये `organizationId: <DairyA_ID>` किंवा `ownershipType: "DAIRY_STORE"` पाठवा.
  2. `SUPER_ADMIN` ने `GET /platform/central-store/orders/:dairyOwnedOrderId` कॉल करा.
  3. `SUPER_ADMIN` ने `DF-PLATFORM` साठी `POST /dairies/00000000-0000-0000-0000-000000000001/suspend` व `DELETE .../deprovision` कॉल करा.
  4. `DAIRY_ADMIN` (Dairy A) ने `PATCH /dairies/<DairyB_ID>/config`, `PUT /dairies/<DairyB_ID>/measurement-config`, व `PATCH /dairies/<DairyB_ID>/location` कॉल करा.
- **EXPECTED UI:** कोणताही cross-tenant डेटा किंवा `DF-PLATFORM` हटवण्याचे पर्याय दिसत नाहीत.
- **EXPECTED API:** Step 1: **`403 FORGED_ORGANIZATION_REJECTED`** / **`FORGED_OWNERSHIP_REJECTED`**; Step 2: **`404 Not Found`**; Step 3: **`403 Forbidden`**; Step 4: **`403 Forbidden`**.
- **EXPECTED DATABASE:** कोणतीही पंक्ती बदलत नाही.
- **EXPECTED DOWNSTREAM EFFECT:** Tenant isolation अबाधित.
- **EXPECTED AUDIT EVENT:** कोणताही mutation audit तयार होत नाही.
- **ACTUAL RESULT:** `_____________` | **STATUS:** `NOT RUN` | **EVIDENCE:** `_____________` | **DEFECT ID:** `___` | **TESTER REMARKS:** `___`

### `TC-RBAC-008` — Direct Audit Write Forbidden (`POST /super-admin/audit`)
- **MODULE:** Audit Logs | **FUNCTION:** `SA-AUD-004`
- **BUSINESS PURPOSE:** स्वतः `SUPER_ADMIN` देखील बनावट audit नोंद टाकू शकत नाही (non-repudiation).
- **RISK:** High | **TEST TYPE:** Security / Negative | **REQUIRED ROLE:** `SUPER_ADMIN` | **ENVIRONMENT:** Staging / Local QA
- **PRECONDITIONS:** Active `SUPER_ADMIN` JWT.
- **SYNTHETIC TEST DATA:** `{ "action": "FAKE_ACTION", "entityType": "DAIRY" }`.
- **EXECUTION STEPS:**
  1. `POST /api/v1/super-admin/audit` ला वरील payload सह `SUPER_ADMIN` Bearer token वापरून कॉल करा.
  2. `GET /api/v1/super-admin/audit?action=FAKE_ACTION` कॉल करा.
- **EXPECTED UI:** `/audit` वर कोणतीही Create/Edit/Delete बटणे नाहीत.
- **EXPECTED API:** Step 1: **`403 Forbidden`** with `code: "AUDIT_DIRECT_WRITE_FORBIDDEN"`. Step 2: 0 records.
- **EXPECTED DATABASE:** `platform_audit_logs` अपरिवर्तित.
- **EXPECTED DOWNSTREAM EFFECT:** N/A.
- **EXPECTED AUDIT EVENT:** N/A.
- **ACTUAL RESULT:** `_____________` | **STATUS:** `NOT RUN` | **EVIDENCE:** `_____________` | **DEFECT ID:** `___` | **TESTER REMARKS:** `___`

### `TC-RBAC-009` — Test-Only Purge Endpoints Disabled Outside `NODE_ENV=test`
- **MODULE:** Dairy Management / Security | **FUNCTION:** `SA-DM-020`
- **BUSINESS PURPOSE:** Production/Staging वर एका फोन नंबरने admin किंवा dairy कायमचे उडवण्याचा endpoint कधीही चालू असू नये.
- **RISK:** Critical | **TEST TYPE:** Security / Negative | **REQUIRED ROLE:** `SUPER_ADMIN` | **ENVIRONMENT:** Staging (जेथे `NODE_ENV !== 'test'`)
- **PRECONDITIONS:** Staging environment मध्ये `NODE_ENV !== 'test'` असल्याची खात्री करा. (Live data वर कधीही करू नका!)
- **SYNTHETIC TEST DATA:** Synthetic non-existent phone `9999900001`.
- **EXECUTION STEPS:**
  1. `DELETE /api/v1/dairies/admin/by-phone/9999900001` कॉल करा.
  2. `DELETE /api/v1/dairies/purge/phone/9999900001` कॉल करा.
- **EXPECTED UI:** UI वर हे endpoint कुठेही जोडलेले नाहीत (client method फक्त test helper म्हणून आहे).
- **EXPECTED API:** दोन्ही कॉल **`403 Forbidden`** (`permanently disabled in production`).
- **EXPECTED DATABASE:** कोणताही बदल नाही.
- **EXPECTED DOWNSTREAM EFFECT:** N/A.
- **EXPECTED AUDIT EVENT:** N/A.
- **ACTUAL RESULT:** `_____________` | **STATUS:** `NOT RUN` | **EVIDENCE:** `_____________` | **DEFECT ID:** `___` | **TESTER REMARKS:** `___`

### `TC-RBAC-010` — Dual-Mounted Tenant DB Endpoints Authorization & `SUPER_ADMIN` Write Gate
- **MODULE:** Tenant Database Manager | **FUNCTION:** `SA-DB-001`..`SA-DB-012`
- **BUSINESS PURPOSE:** `/super-admin/tenants/:dairyId/database/*` आणि `/dairies/:dairyId/database/*` या दोन्ही mount paths वर समान RBAC सुरक्षा असावी.
- **RISK:** High | **TEST TYPE:** Security / Permission | **REQUIRED ROLE:** `PLATFORM_OPERATOR`, `DAIRY_ADMIN`, `SUPER_ADMIN` | **ENVIRONMENT:** Staging / Local QA
- **PRECONDITIONS:** Active QA Dairy ID व तिन्ही भूमिकांचे JWT.
- **SYNTHETIC TEST DATA:** Synthetic QA `dairyId`.
- **EXECUTION STEPS:**
  1. `DAIRY_ADMIN` ने `GET /api/v1/dairies/<dairyId>/database/overview` आणि `GET /api/v1/super-admin/tenants/<dairyId>/database/overview` कॉल करा.
  2. `PLATFORM_OPERATOR` ने दोन्ही paths वर `GET .../tables` आणि `POST .../actions/verify-connection` कॉल करा.
  3. `PLATFORM_OPERATOR` ने दोन्ही paths वर `POST .../tables/customers/records`, `POST .../actions/retry-provisioning`, `POST .../actions/reconcile-mapping` कॉल करा.
- **EXPECTED UI:** N/A (API parity check).
- **EXPECTED API:** Step 1: दोन्ही `403`. Step 2: दोन्ही `200 OK`. Step 3: दोन्ही `403`.
- **EXPECTED DATABASE:** कोणताही बदल नाही.
- **EXPECTED DOWNSTREAM EFFECT:** Dual mount bypass नाही.
- **EXPECTED AUDIT EVENT:** N/A.
- **ACTUAL RESULT:** `_____________` | **STATUS:** `NOT RUN` | **EVIDENCE:** `_____________` | **DEFECT ID:** `___` | **TESTER REMARKS:** `___`
