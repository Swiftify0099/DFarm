# DFarm Super Admin — Manual Test Execution Template व Final Coverage Audit

**दस्तऐवज क्रमांक:** Document 9 of 9  
**Branch Analyzed:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**टीप:** हा एक तयार-वापरासाठीचा (ready-to-use) QA Execution Sheet आहे. **येथे कोणतीही चाचणी अजून `PASS` म्हणून नोंदवलेली नाही** — Human Manual Tester प्रत्येक ओळ चालवून प्रत्यक्ष निकाल (`PASS` / `FAIL` / `BLOCKED` / `N/A`) नोंदवेल.

---

## 1. Test Run Metadata

| फील्ड | नोंद (Tester ने भरावे) |
|---|---|
| **Run Marker** | `DFARM_QA_MANUAL_<YYYYMMDD>_<MODULE>_<UNIQUE_ID>` |
| **Environment** | Local QA / Staging / Isolated Preview *(Live Production निषिद्ध!)* |
| **Frontend URL** | `______________________________` |
| **Backend API URL** | `______________________________` |
| **Git Branch & Commit (Runtime)** | `______________________________` |
| **Tester Name** | `______________________________` |
| **Account Role Tested** | `SUPER_ADMIN` / `PLATFORM_OPERATOR` / `DAIRY_ADMIN` / `MILK_BUYER` |
| **Browser & Version / Viewport** | Chrome `___` / Desktop `1440×900` / Tablet / Mobile `390×844` |
| **Start Date / Time (IST)** | `______________________________` |
| **End Date / Time (IST)** | `______________________________` |

---

## 2. Pre-Execution Safety Checklist & Synthetic Test Data Registry

### 2.1 सुरक्षा पडताळणी (प्रत्येक Test Run आधी ✔ करा)
- [ ] मी Production नाही तर **Isolated QA / Staging** वातावरणात चाचणी करत आहे.
- [ ] मी कोणताही खरा Dairy, खरा शेतकरी, खरी ऑर्डर किंवा `DF-PLATFORM` वापरणार नाही.
- [ ] मी स्क्रीनशॉट/लॉगमध्ये पासवर्ड, OTP, JWT, API key किंवा बँक खाते क्रमांक टाकणार नाही.
- [ ] SMS / Email / Razorpay साठी केवळ मंजूर test/sandbox किंवा mock मार्गच वापरला जाईल.
- [ ] सर्व तयार केलेल्या synthetic records ला `DFARM_QA_MANUAL_` prefix असेल.

### 2.2 Synthetic Test Data Registry (फक्त IDs/Codes/SKUs — Secrets नाहीत!)

| प्रकार | Synthetic Identifier (`DFARM_QA_MANUAL_...`) | UUID / System ID (Run दरम्यान भरा) | Created By / Time | Cleanup Status |
|---|---|---|---|---|
| QA Dairy A (`hasOwnShop=YES`) | `DFARM_QA_MANUAL_<DATE>_DM_A` | `________________` | `__________` | `PENDING` / `CLEANED` |
| QA Dairy B (`hasOwnShop=NO`) | `DFARM_QA_MANUAL_<DATE>_DM_B` | `________________` | `__________` | `PENDING` / `CLEANED` |
| QA Primary Admin | `DFARM_QA_MANUAL_<DATE>_ADM_1` (masked phone) | `________________` | `__________` | `PENDING` / `CLEANED` |
| QA Platform Operator | `DFARM_QA_MANUAL_<DATE>_OP_1` (masked phone) | `________________` | `__________` | `PENDING` / `CLEANED` |
| QA Central Store Product | `SKU: QA-CS-<DATE>-01` | `________________` | `__________` | `PENDING` / `CLEANED` |
| QA Central Store Order | `DFARM_QA_MANUAL_<DATE>_CO_01` | `________________` | `__________` | `PENDING` / `CLEANED` |
| QA Hardware Serial | `DFARM_QA_MANUAL_<DATE>_HW_01` | `________________` | `__________` | `PENDING` / `CLEANED` |
| QA AMC Plan / Sub | `DFARM_QA_MANUAL_<DATE>_AMC_01` | `________________` | `__________` | `PENDING` / `CLEANED` |
| QA Rate / FAT-SNF Policy | `QA_RATE_<DATE>_01` / `QA_FS_<DATE>_01` | `________________` | `__________` | `PENDING` / `CLEANED` |

### 2.3 Cleanup Checklist (Test Run नंतर)
- [ ] ज्या synthetic record ची मालकी 100% खात्रीची आहे तेच बंद/deactivate/deprovision केले.
- [ ] QA Central Store product `HIDDEN` व `isActive=false` केले (orders शिल्लक नसल्याची खात्री करून).
- [ ] QA Central Store delivery policy पूर्वीच्या सुरक्षित मूळ स्थितीवर परत आणली (`deliveryEnabled=false` असल्यास).
- [ ] QA Hardware unassign करून `RETIRED`/`FAULTY` किंवा मान्य स्थितीत ठेवले.
- [ ] QA AMC subscription `CLOSED` केले व active support diagnostic session `REVOKED` केले.
- [ ] QA Dairy `deprovision` करण्यापूर्वी अचूक Dairy Code जुळवला; अनिश्चित असल्यास **हटवले नाही**.

---

## 3. Master Test Execution Sheet — Functional Test Cases (119 Cases: 109 Doc 4 + 10 Doc 7)

**Status मूल्ये:** `NOT RUN` | `PASS` | `FAIL` | `BLOCKED` | `N/A`

| Test ID | Module | Function ID(s) | Priority | Role | Status | Actual Result | Evidence | Defect ID | Remarks |
|---|---|---|---|---|---|---|---|---|---|
| `TC-AUTH-001` | Auth | `SA-AUTH-001` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-AUTH-002` | Auth | `SA-AUTH-002` | P0 | Non-Platform | `NOT RUN` | | | | |
| `TC-AUTH-003` | Auth | `SA-AUTH-003` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-AUTH-004` | Auth | `SA-AUTH-004` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-AUTH-005` | Auth | `SA-AUTH-005` | P2 | Public | `NOT RUN` | | | | |
| `TC-AUTH-006` | Auth | `SA-AUTH-006` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-AUTH-007` | Auth | `SA-AUTH-007` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-AUTH-008` | Activation | `SA-AUTH-008` | P1 | Public | `NOT RUN` | | | | |
| `TC-AUTH-009` | Activation | `SA-AUTH-009` | P0 | Invited Admin | `NOT RUN` | | | | |
| `TC-AUTH-010` | Activation | `SA-AUTH-010` | P1 | Public | `NOT RUN` | | | | |
| `TC-AUTH-011` | Legal | `SA-AUTH-011` | P3 | Public | `NOT RUN` | | | | |
| `TC-AUTH-012` | Realtime SSE | `SA-AUTH-012` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-DSH-001` | Dashboard | `SA-DSH-001` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-DSH-002` | Dashboard | `SA-DSH-004` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-DSH-003` | Dashboard | `SA-DSH-006` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-DSH-004` | Shell | `SA-SHL-001`..`003` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-DSH-005` | Shell | `SA-SHL-005` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-DSH-006` | Shell | `SA-SHL-006` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-DM-001` | Dairy Mgmt | `SA-DM-003` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-DM-002` | Dairy Mgmt | `SA-DM-003` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-DM-003` | Dairy Mgmt | `SA-DM-003` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-DM-004` | Dairy Mgmt | `SA-DM-003` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-DM-005` | Dairy Mgmt | `SA-DM-003` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-DM-006` | Dairy Mgmt | `SA-DM-007` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-DM-007` | Dairy Mgmt | `SA-DM-010` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-DM-008` | Dairy Mgmt | `SA-DM-010` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | Bug check: reason not persisted |
| `TC-DM-009` | Dairy Mgmt | `SA-DM-011` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-DM-010` | Dairy Mgmt | `SA-DM-010`..`012` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | `DF-PLATFORM` guard |
| `TC-DM-011` | Dairy Mgmt | `SA-DM-012` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | Synthetic only! |
| `TC-DM-012` | Dairy Mgmt | `SA-DM-009` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Bug check: dropped fields |
| `TC-DM-013` | Dairy Mgmt | `SA-DM-009` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-DM-014` | Dairy Mgmt | `SA-DM-001`..`002` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-DM-015` | Dairy Mgmt | `SA-ADM-007` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | Disabled (`SA-BUG-015`) |
| `TC-DM-016` | Dairy Mgmt | `SA-DM-003` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | Bug check: modal reset |
| `TC-CS-001` | Central Store | `SA-CS-003` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-CS-002` | Central Store | `SA-CS-006` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-CS-003` | Central Store | `SA-CS-006` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Optimistic lock `409` |
| `TC-CS-004` | Central Store | `SA-CS-003`, `005` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-CS-005` | Central Store | `SA-CS-010` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | SVG / >5MB block |
| `TC-CS-006` | Central Store | `SA-CS-008` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-CS-007` | Central Store | `SA-CS-004` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-CS-008` | Central Store | `SA-CS-003` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | Forged `organizationId` |
| `TC-CS-009` | Central Store | `SA-CS-009` | P1 | `PLATFORM_OPERATOR` | `NOT RUN` | | | | Read-only UI + API |
| `TC-CO-001` | Central Orders | `SA-CO-001`..`002` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | Fail-closed policy |
| `TC-CO-002` | Central Orders | `SA-CO-003`..`005` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | Full lifecycle |
| `TC-CO-003` | Central Orders | `SA-CO-006` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | Reject releases stock |
| `TC-CO-004` | Central Orders | `SA-CO-005` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Invalid state jump |
| `TC-CO-005` | Central Orders | `SA-CO-007` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Idempotent COD |
| `TC-CO-006` | Central Orders | `SA-CO-009`..`010` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Manual schedulers |
| `TC-CO-007` | Central Orders | `SA-CO-003` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | Dairy order isolation |
| `TC-CO-008` | Central Orders | `SA-CO-008` | P1 | `PLATFORM_OPERATOR` | `NOT RUN` | | | | Read-only UI + API |
| `TC-DB-001` | Tenant DB | `SA-DB-001` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Bug check: path param |
| `TC-DB-002` | Tenant DB | `SA-DB-008`..`009`, `012` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Bug check: reconcile no-op |
| `TC-DB-003` | Tenant DB | `SA-DB-005`..`007` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | Cat C immutable |
| `TC-DB-004` | Tenant DB | `SA-DB-004`..`007` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | Cat D masked |
| `TC-DB-005` | Tenant DB | `SA-DB-005`..`007` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Cat A CRUD + audit |
| `TC-DB-006` | Tenant DB | `SA-DB-005`..`006` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | Invalid JSON |
| `TC-DB-007` | Tenant DB | `SA-DB-002` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Unknown table fail-closed |
| `TC-DB-008` | Tenant DB | `SA-DB-004` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | Page-only search check |
| `TC-DB-009` | Tenant DB | `SA-DB-010` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | 37 vs 65 migrations |
| `TC-ADM-001` | Admins | `SA-ADM-001`..`002` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-ADM-002` | Admins | `SA-ADM-003` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-ADM-003` | Admins | `SA-ADM-003` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Duplicate `409` |
| `TC-ADM-004` | Admins | `SA-ADM-004` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | `disabled` filter check |
| `TC-ADM-005` | Admins | `SA-DM-006` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Resend invite |
| `TC-LOC-001` | Locations | `SA-LOC-002` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-LOC-002` | Locations | `SA-LOC-001` | P1 | Public | `NOT RUN` | | | | Suspended excluded |
| `TC-LOC-003` | Locations | `SA-LOC-002` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | Coordinate boundary |
| `TC-LOC-004` | Locations | `SA-LOC-003` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | Maps offline fallback |
| `TC-POL-001` | Rate Policy | `SA-RP-001`..`004` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-POL-002` | Rate Policy | `SA-RP-002` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Bug check: `STATUTORY_MINIMUM` |
| `TC-POL-003` | Rate Policy | `SA-RP-003` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | Date boundary |
| `TC-POL-004` | Rate Policy | `SA-RP-004` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Bug check: re-publish |
| `TC-POL-005` | FAT/SNF Policy | `SA-FS-003` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Overlapping bracket |
| `TC-POL-006` | FAT/SNF Policy | `SA-FS-002`..`004` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | `bonusPerPoint` gap |
| `TC-POL-007` | Policies | `SA-RP-001`, `SA-FS-001` | P1 | `PLATFORM_OPERATOR` | `NOT RUN` | | | | Read-only check |
| `TC-HW-001` | Hardware | `SA-HW-002` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-HW-002` | Hardware | `SA-HW-002` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | Duplicate serial `409` |
| `TC-HW-003` | Hardware | `SA-HW-003` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-HW-004` | Hardware | `SA-HW-004` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-HW-005` | Hardware | `SA-HW-005` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | Status guard gap |
| `TC-HW-006` | Hardware | `SA-HW-001` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | `dairyFilter` UI gap |
| `TC-AMC-001` | AMC | `SA-AMC-002` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-AMC-002` | AMC | `SA-AMC-004` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-AMC-003` | AMC | `SA-AMC-005` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-AMC-004` | AMC | `SA-AMC-006` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | Razorpay HMAC (mock) |
| `TC-AMC-005` | AMC | `SA-AMC-007` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-AMC-006` | AMC | `SA-AMC-008` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Suspend |
| `TC-AMC-007` | AMC | `SA-AMC-008` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Reactivate |
| `TC-AMC-008` | AMC | `SA-AMC-008` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Close |
| `TC-AMC-009` | AMC | `SA-AMC-009`..`010` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Entitlement & audit |
| `TC-MON-001` | Monitoring | `SA-MON-001`..`002` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | Null placeholders check |
| `TC-MON-002` | Alerts | `SA-ALT-001`..`002` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-MON-003` | Alerts | `SA-ALT-003` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Notes dropped bug check |
| `TC-MON-004` | Alerts | `SA-ALT-002` | P1 | `PLATFORM_OPERATOR` | `NOT RUN` | | | | Audit role bug check |
| `TC-SUP-001` | Support Queue | `SA-SUPQ-001`..`002` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-SUP-002` | Support Queue | `SA-SUPQ-003` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-SUP-003` | Support Queue | `SA-SUPQ-004` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-SUP-004` | Support Queue | `SA-SUPQ-005` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-SUP-005` | Support Access | `SA-SUPA-003` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | Bug check: `033` CHECK |
| `TC-SUP-006` | Support Access | `SA-SUPA-004` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-SUP-007` | Support Access | `SA-SUPA-001` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | Active pulse banner |
| `TC-RPT-001` | Reports | `SA-RPT-001`..`002` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | `sync_health` bug check |
| `TC-RPT-002` | Reports | `SA-RPT-003` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | Date ignore bug check |
| `TC-AUD-001` | Audit | `SA-AUD-001`..`003` | P1 | `SUPER_ADMIN` | `NOT RUN` | | | | Empty export & limit 100 |
| `TC-AUD-002` | Audit | `SA-AUD-004` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | Direct POST `403` |
| `TC-PA-001` | Platform Access | `SA-PA-001`..`002` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | |
| `TC-SET-001` | Settings | `SA-SET-001` | P2 | `SUPER_ADMIN` | `NOT RUN` | | | | SMS badge hardcoded check |
| `TC-SET-002` | Settings | `SA-SET-001` | P3 | `SUPER_ADMIN` | `NOT RUN` | | | | Read-only check |
| `TC-RBAC-001` | RBAC | Multi | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | From Doc 7 |
| `TC-RBAC-002` | RBAC | Multi | P0 | `PLATFORM_OPERATOR` | `NOT RUN` | | | | From Doc 7 |
| `TC-RBAC-003` | RBAC | `SA-AUTH-002` | P0 | `DAIRY_ADMIN` | `NOT RUN` | | | | From Doc 7 |
| `TC-RBAC-004` | RBAC | `SA-AUTH-002`, `CS-008` | P0 | `CUSTOMER`/`BUYER` | `NOT RUN` | | | | From Doc 7 |
| `TC-RBAC-005` | RBAC | `SA-AUTH-006`, `SHL-004` | P0 | Unauthenticated | `NOT RUN` | | | | From Doc 7 |
| `TC-RBAC-006` | RBAC | `SA-AUTH-006`..`007` | P0 | `SUPER_ADMIN`/`OP` | `NOT RUN` | | | | From Doc 7 |
| `TC-RBAC-007` | RBAC | `DM-011`, `CS-008`, `CO-007` | P0 | `SUPER_ADMIN`/`DAIRY_ADMIN` | `NOT RUN` | | | | From Doc 7 |
| `TC-RBAC-008` | RBAC | `SA-AUD-004` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | From Doc 7 |
| `TC-RBAC-009` | RBAC | `SA-DM-020` | P0 | `SUPER_ADMIN` | `NOT RUN` | | | | Staging (`NODE_ENV!=test`) |
| `TC-RBAC-010` | RBAC | `SA-DB-001`..`012` | P0 | Multi | `NOT RUN` | | | | Dual mount parity |

---

## 4. Gorilla & Exploratory Execution Sheet (`GOR-001`–`GOR-022`, `EXP-01`–`EXP-10`)

*(तपशीलवार पायऱ्यांसाठी Doc 5: `SUPER_ADMIN_GORILLA_EXPLORATORY_TEST_PLAN.md` पहा)*

| ID | प्रकार | Target Module | Status | Observed Behavior | Evidence | Defect ID | Remarks |
|---|---|---|---|---|---|---|---|
| `GOR-001` | Gorilla | Dairy / Central Store / AMC | `NOT RUN` | | | | Double-click Save |
| `GOR-002` | Gorilla | Dairy Mgmt / Policies | `NOT RUN` | | | | Save & immediate refresh |
| `GOR-003` | Gorilla | All Modals | `NOT RUN` | | | | Close without saving |
| `GOR-004` | Gorilla | Tenant DB / Dairy Mgmt | `NOT RUN` | | | | Overlapping async requests |
| `GOR-005` | Gorilla | Admins / AMC / Tenant DB | `NOT RUN` | | | | Switch tabs during load |
| `GOR-006` | Gorilla | Dairy / Audit / Hardware | `NOT RUN` | | | | Rapid filter switching |
| `GOR-007` | Gorilla | Tenant DB Records | `NOT RUN` | | | | Search while paginated |
| `GOR-008` | Gorilla | Dairy Mgmt / Central Orders | `NOT RUN` | | | | Update then open detail |
| `GOR-009` | Gorilla | Central Store Stock | `NOT RUN` | | | | Same product in 2 tabs |
| `GOR-010` | Gorilla | Dairy Config | `NOT RUN` | | | | Update tab 1, refresh tab 2 |
| `GOR-011` | Gorilla | Navigation / All | `NOT RUN` | | | | Browser Back / Forward |
| `GOR-012` | Gorilla | Create / Provisioning | `NOT RUN` | | | | Refresh during pending call |
| `GOR-013` | Gorilla | Offline / Network Flake | `NOT RUN` | | | | Temp offline simulation |
| `GOR-014` | Gorilla | Forms | `NOT RUN` | | | | Invalid → fix → resubmit |
| `GOR-015` | Gorilla | Central Orders COD / Retry | `NOT RUN` | | | | Idempotency repeat |
| `GOR-016` | Gorilla | Auth / Session | `NOT RUN` | | | | Expired session mid-action |
| `GOR-017` | Gorilla | Tables | `NOT RUN` | | | | Rapid sort + pagination |
| `GOR-018` | Gorilla | Modals / Drawers | `NOT RUN` | | | | Open/close nested modals |
| `GOR-019` | Gorilla | Responsive UI | `NOT RUN` | | | | Resize while modal open |
| `GOR-020` | Gorilla | Routing | `NOT RUN` | | | | Invalid / direct detail URLs |
| `GOR-021` | Gorilla | Activation | `NOT RUN` | | | | Replay consumed invite link |
| `GOR-022` | Gorilla | Realtime SSE | `NOT RUN` | | | | Multi-tab SSE reconnect |
| `EXP-01` | Exploratory | Dairy Onboarding Charter | `NOT RUN` | | | | |
| `EXP-02` | Exploratory | Central Store Multi-Seller | `NOT RUN` | | | | |
| `EXP-03` | Exploratory | Tenant DB Explorer Charter | `NOT RUN` | | | | |
| `EXP-04` | Exploratory | RBAC UI vs API Charter | `NOT RUN` | | | | |
| `EXP-05` | Exploratory | Policies & Drafts Charter | `NOT RUN` | | | | |
| `EXP-06` | Exploratory | Hardware & AMC Charter | `NOT RUN` | | | | |
| `EXP-07` | Exploratory | Alerts & Support Charter | `NOT RUN` | | | | |
| `EXP-08` | Exploratory | Marathi / Unicode Input | `NOT RUN` | | | | |
| `EXP-09` | Exploratory | Reports & Audit Integrity | `NOT RUN` | | | | |
| `EXP-10` | Exploratory | Responsive & A11y Charter | `NOT RUN` | | | | |

---

## 5. Defect Log Template (Source-Identified Candidates — Runtime मध्ये Confirm करावेत)

> खालील नोंदी **Source Code विश्लेषणातून आढळलेल्या (`SOURCE VERIFIED`) संशयित त्रुटी/तफावती** आहेत. Runtime स्थिती **`NOT VERIFIED`** आहे — Human Tester ने चाचणी करून `CONFIRMED` / `NOT REPRODUCED` / `FIXED` नोंदवावे.

| Defect ID | Severity | Module | आढळलेली समस्या (`SOURCE VERIFIED`) | Related TC | Runtime Status | Evidence | Assigned To |
|---|---|---|---|---|---|---|---|
| `DEF-SRC-001` | P0/P1 | Support Access | UI `authorizedScope` (`read_only_diagnostics` इ.) vs DB `033` CHECK (`READ_ONLY`, `OPERATIONAL_DIAGNOSTIC`, `EMERGENCY_SUPPORT`) जुळत नाही | `TC-SUP-005` | `NOT VERIFIED` | | |
| `DEF-SRC-002` | P1 | Global Rate Policies | UI `STATUTORY_MINIMUM` देतो; DB `033` CHECK फक्त 4 प्रकारांना परवानगी देते | `TC-POL-002` | `NOT VERIFIED` | | |
| `DEF-SRC-003` | P1 | Tenant DB Manager | `/dairies/:dairyId/database` path param दुर्लक्षित; `searchParams.get('dairyId')` वापरते | `TC-DB-001` | `NOT VERIFIED` | | |
| `DEF-SRC-004` | P1 | Dairy Config | `PATCH /dairies/:id/config` मध्ये `locale`, `allowSelfRegistration`, `offlineSyncGracePeriodHours` व 3 feature flags drop होतात; audit नाही | `TC-DM-012` | `NOT VERIFIED` | | |
| `DEF-SRC-005` | P1 | Dairy Suspend | `suspension_reason` व `suspended_at` `organizations` वर जतन होत नाहीत (फक्त audit मध्ये) | `TC-DM-008` | `NOT VERIFIED` | | |
| `DEF-SRC-006` | P2 | Tenant DB Control | Category B (`LIFECYCLE_ACTION_ONLY`) tables वर direct CRUD block नाही | `TC-DB-005` | `NOT VERIFIED` | | |
| `DEF-SRC-007` | P2 | Global Policies | `publish` मध्ये `AND status='DRAFT'` guard नाही — पुन्हा publish करता येते | `TC-POL-004` | `NOT VERIFIED` | | |
| `DEF-SRC-008` | P2 | RBAC UI Gap | `PLATFORM_OPERATOR` ला Central Store वगळता इतर पानांवर write बटणे दिसतात (Backend `403` देते) | `TC-RBAC-002` | `NOT VERIFIED` | | |
| `DEF-SRC-009` | P2 | Audit Attribution | `logAudit` मध्ये `actorRole: 'SUPER_ADMIN'` hardcoded (`PLATFORM_OPERATOR` साठीही) | `TC-MON-004` | `NOT VERIFIED` | | |
| `DEF-SRC-010` | P2 | Alerts Resolve | `resolutionNotes` `platform_alerts` table वर जतन होत नाहीत (refresh नंतर गायब) | `TC-MON-003` | `NOT VERIFIED` | | |
| `DEF-SRC-011` | P2 | Create Dairy Modal | Close + reopen केल्यावर `morningShiftEndHour` `14 → 13` व `snfRequired` `true → false` होते | `TC-DM-016` | `NOT VERIFIED` | | |
| `DEF-SRC-012` | P2 | Dairy Activation Modal | `rawToken` `''` असल्यामुळे 1-Click/OTP इन-कन्सोल पर्याय अयशस्वी; फक्त Direct Override चालतो | `TC-DM-006` | `NOT VERIFIED` | | |
| `DEF-SRC-013` | P2 | Tenant DB UI | Hardcoded `"37 Versioned Migrations"` (वास्तविक 65); `reconcile-mapping` no-op; page-only search | `TC-DB-002`, `008`, `009` | `NOT VERIFIED` | | |
| `DEF-SRC-014` | P2 | Reports | `sync_health` fallthrough Primary Admins देतो; काही reports date filter दुर्लक्षित करतात | `TC-RPT-001`..`002` | `NOT VERIFIED` | | |
| `DEF-SRC-015` | P2 | Dashboard/Sidebar | Sidebar badge `draft_onboarding` मोजतो; `POST /dairies` `ACTIVE` सेट करतो. Active AMC expiry तपासत नाही | `TC-DSH-001` | `NOT VERIFIED` | | |
| `DEF-SRC-016` | P3 | Multiple Minor Gaps | `Transfer Admin` disabled, `Hardware dairyFilter` dropdown नाही, `SNF bonusPerPoint` editor गहाळ, `SMS` badge hardcoded, `Audit` empty export & limit 100, `Central Orders` Cancel/Refund/Slots UI नाही, `Create Category` modal नाही | `TC-DM-015`, `HW-006`, `POL-006`, `SET-001`, `AUD-001`, `CO-002` | `NOT VERIFIED` | | |

---

## 6. Final Coverage Audit Matrix (Documentation vs Runtime)

| क्षेत्र | मोजलेली व्याप्ती | Source Documentation Status | Runtime / DB Verification Status | उर्वरित तफावती (Gaps) |
|---|---|---|---|---|
| **Sidebar Menus** | 17/17 मेनू | `SOURCE VERIFIED` | `NOT VERIFIED` | Runtime responsive / mobile drawer तपासणी बाकी |
| **Public & Hidden/Nested Routes** | 4 public (`/login`, `/activate`, `/privacy`, `/privacy-policy`) + 4 hidden/nested (`/dairies/:dairyId`, `/dairies/:dairyId/database`, `/alerts`, `/platform-access`) + `* → /` | `SOURCE VERIFIED` | `NOT VERIFIED` | — |
| **Functionalities (`SA-*` IDs)** | **138** अद्वितीय कार्यक्षमता (+ 5 `SA-BUG-*` नोंदणी tags) | `SOURCE VERIFIED` | `NOT VERIFIED` | काही backend-only APIs (`bank-details`, `sync-foundation`, `tenant-databases`, `createCategory`, `refund`, `notifications`, `scheduler/status`, `amc/plans/:id/policy`) ला UI नाही |
| **Forms & Fields** | Doc 6 मधील 9 विभागांचे सर्व मुख्य forms (Login, Activation, CreateDairy incl. `hasOwnShop`, Lifecycle, Config, Store, Orders, Tenant DB JSON, Operator/Policies/HW/AMC/Alerts/Support/Reports) | `SOURCE VERIFIED` | `NOT VERIFIED` | — |
| **End-to-End Workflows** | 9 workflows (A–I) + Central DB ER diagram + Impact Matrix | `SOURCE VERIFIED` | `NOT VERIFIED` | 4 व्यवसाय नियम `NEEDS BUSINESS CONFIRMATION` (Doc 3 §4) |
| **Manual Test Cases** | **119** (`109` Doc 4 + `10` Doc 7 RBAC) | `SOURCE VERIFIED` (specification ready) | **`NOT RUN` (0 executed)** | Doc 4 मधील §§7, 10–14 काहीसं संक्षिप्त स्वरूपात आहेत; execution आधी अतिरिक्त test data भरावा |
| **Gorilla & Exploratory** | **32** (`22` Gorilla + `10` Exploratory charters) | `SOURCE VERIFIED` (plan ready) | **`NOT RUN` (0 executed)** | — |
| **RBAC & Security** | 14 roles/tiers × 21 areas + frontend vs backend distinction | `SOURCE VERIFIED` | `NOT VERIFIED` | `PLATFORM_OPERATOR` UI hiding gap |
| **API / DB / Integrations** | सर्व Super Admin/Dairies/Tenant-DB/Central-Store/Central-Orders/Auth routes + 7 external integrations | `SOURCE VERIFIED` | `NOT VERIFIED` | Live Dove SMS / Email / Razorpay / Maps sandbox चाचणी बाकी |

---

## 7. Final QA Sign-Off Block

| भूमिका | नाव | निर्णय (`GO` / `NO-GO` / `CONDITIONAL`) | तारीख | स्वाक्षरी / टिप्पणी |
|---|---|---|---|---|
| **Manual QA Tester** | `________________` | `NOT DECIDED` | `________` | एकूण PASS: `__` / FAIL: `__` / BLOCKED: `__` / N/A: `__` |
| **QA Lead** | `________________` | `NOT DECIDED` | `________` | Open P0/P1 defects: `____` |
| **Engineering Lead** | `________________` | `NOT DECIDED` | `________` | Source-identified defects reviewed? `[ ]` |
| **Product / Business Owner** | `________________` | `NOT DECIDED` | `________` | Doc 3 §4 business confirmations resolved? `[ ]` |
