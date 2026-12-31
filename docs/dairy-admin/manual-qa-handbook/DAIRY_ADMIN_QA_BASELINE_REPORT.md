# DFarm Dairy Admin — QA Baseline Report, Integrations & Coverage Audit

**दस्तऐवज क्रमांक:** Document 12 of 12 (Prompt 1 of 5 — DFarm Dairy Admin Industrial QA)  
**Repository:** `Swiftify0099/DFarm`  
**Mode:** Read-Only Discovery (कोणताही code, config, git state किंवा database record बदललेला नाही).

---

## 1. Git & Repository Safety Baseline

| तपासणी (Check) | वास्तविक परिणाम (Exact Output) |
|---|---|
| Current Branch | `fix/category-aware-milk-measurement-parity` |
| Exact HEAD Commit | `726af4e93c7ec515d4cbc057fb9db597d617913f` |
| Staged Changes (`git diff --cached --stat`) | None |
| Unstaged Changes (`git diff --stat`) | None |
| Pre-Existing Untracked Files (अस्पर्शित ठेवलेले) | `docs/super-admin/manual-qa-handbook.zip`, `docs/super-admin/manual-qa-handbook/` |
| Application Frontend Path | `apps/dfarm-dairy-admin/` (Vite dev port `5174`, `i18n`: `en`/`mr`/`kn`) |
| Backend Service Path | `services/backend/src/` (48 mounted routers on `/api/v1`) |
| Shared Packages | `packages/database/`, `packages/shared-types/`, `packages/shared-validation/` |
| Other Apps (Out of Scope; Dependencies Only) | `apps/dfarm-super-admin/`, `apps/dfarm-collection-app/`, `apps/dfarm-customer-app/` |

---

## 2. Exact Discovery Counts & Five Separate Coverage Metrics

> **महत्त्वाची सूचना:** खालील 5 metrics **वेगवेगळे** दिले आहेत; त्यांची एकत्रित करून दिशाभूल करणारी एकच टक्केवारी दिलेली नाही. `MOD-32` (`EMBEDDED_FARMER_PORTAL`, 1 boundary item) मुख्य Dairy Admin counts मधून वेगळा दाखवला आहे.

### Structural Inventory Counts
| Metric | Exact Count |
|---|---|
| Total Modules (`MOD-01`–`MOD-32`) | **32** (**31** Dairy Admin / Public / Shell + **1** Embedded Farmer Portal boundary) |
| Pure `DAIRY_ADMIN_OPS` Modules (`MOD-04`–`MOD-31`) | **28** |
| `App.tsx` `<Route>` Declarations | **46** (6 public paths, 1 layout `/`, 1 `index`, 1 `*`, 5 farmer boundary, 1 shared `/support`, 31 staff) |
| Concrete Non-Farmer URL Routes | **38** (6 public + 1 shared `/support` + 31 staff; Hidden: `/quality/analytics`, `/feed/sales` alias, `/customers/detail/:id`) |
| Distinct UI Screen Labels / States (Non-Farmer) | **66** |
| Total Permanent Functionality IDs (`DA-*`) | **179** (**178** Dairy Admin + Public + Shell; **155** pure `DAIRY_ADMIN_OPS`; **1** `MOD-32`) |
| Frontend API Methods (`apps/dfarm-dairy-admin/src/api/index.ts`) | **323** methods across **34** namespaces (**284** used in UI, **39** unused in UI) |
| Backend Mounted Routers (`/api/v1`) | **48** mounts (**60** route files scanned, **763** route statements) |
| Database Tables | **207** (**51** `CONTROL_PLANE` + **11** `SHARED` + **145** `TENANT_OPERATIONAL`, **0** `UNKNOWN`) |
| Database Migrations (`packages/database/src/catalog.ts`) | **85** (**84** active: `19` ctrl + `10` shared + `55` tenant; **1** quarantined: `031_remove_dairy_admin_7507495615.sql`) |
| Roles (`UserRole`) / `CORE_DAIRY_PERMISSIONS` | **14** roles / **76** permissions |

### Five Separate Coverage Metrics (Denominator = `178` Dairy Admin + Public + Shell)
| Metric | Count | % | Evidence Note |
|---|---|---|---|
| **A. Implementation Coverage (Source Verified)** | **157 / 178** | **88.2%** | `2` `FULLY IMPLEMENTED – SOURCE VERIFIED` + `155` `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` *(Partial/Disabled/Inaccessible धरून स्रोत अस्तित्व: 168/178)* |
| **B. Backend Readiness** | **172 / 178** | **96.6%** | ज्या functionalities ना स्रोत-पडताळणी केलेला Backend/API endpoint उपलब्ध आहे |
| **C. Runtime Verification** | **0 / 178** | **0.0%** | Live browser discovery ब्लॉक झाल्याने runtime testing बाकी |
| **D. End-to-End Verification (UI+API+BE+DB+Downstream)** | **0 / 178** | **0.0%** | Prompt 2 & Prompt 3 साठी बाकी |
| **E. Automated Test File Linkage** | **123 / 178** *(Ops only: `111 / 155` = `71.6%`; All incl. `MOD-32`: `124 / 179`)* | **69.1%** | संबंधित Vitest/Backend test files अस्तित्वात आहेत; या Read-Only टप्प्यात tests चालवलेले नाहीत व **Dairy Admin Playwright E2E = `0` files** |

---

## 3. Existing Automated Test Baseline (Inventoried Read-Only — Not Executed)

- **Dairy Admin Frontend Unit/Component Tests (`Vitest`):** **28 files** (`27` under `apps/dfarm-dairy-admin/src/test/` + `apps/dfarm-dairy-admin/src/utils/billing.test.ts`), covering Auth 401 recovery, Bonus 070, Buyers, Dairy Store, Orders, HR/Payroll, Tank Inventory/P&L, Feed, Quality Analytics, EKOMILK BLE/Calibration, Vision OCR retries/errors, Reports printing/i18n, Support 071, Security/i18n.
- **Dairy Admin Playwright E2E Tests:** **0 `.spec.ts` files** *(फक्त 7 pre-existing screenshots `apps/dfarm-dairy-admin/e2e-screenshots/` मध्ये आहेत)*. Contrast: `apps/dfarm-super-admin/e2e/` मध्ये **7** `.spec.ts` files + `playwright.config.ts` आहेत.
- **Backend Tests (`services/backend/tests/`):** **54 test files** (including `unified-auth-and-device-security`, `global-401-auth-regression`, `advances-066-lifecycle-reversal-auth`, etc.).

---

## 4. External Integrations & Background Jobs Register

### External Integrations (`config/env.ts` keys only — NO secret values read or disclosed)
| Integration | Purpose | Service / Route | Env Key Prefixes | Failure Handling / Notes |
|---|---|---|---|---|
| **SMS / OTP (Dove SMS)** | Staff/Farmer/Unified OTP login | `DoveSmsService.ts`, `DoveOtpService.ts` | `DOVE_SMS_*` | 60s cooldown, rollback on SMS failure |
| **Email** | Admin/Staff invitations & transactional email | `EmailService.ts` | `EMAIL_PROVIDER`, `BREVO_*`, `RESEND_*`, `GMAIL_*`, `SMTP_*` | Multi-provider HTTPS + SMTP fallback |
| **WhatsApp Business Cloud API** | Customer alerts & inbound webhook | `/api/v1/webhooks/whatsapp` | `WHATSAPP_*` | Optional (`WHATSAPP_ENABLED=false` default) |
| **Firebase Cloud Messaging (FCM)** | Mobile push notifications | Notification services | `FCM_*` | Retried by `notificationRetries` scheduler |
| **Vision OCR** | Async rate chart extraction (image/PDF) | `OcrExtractionJobService.ts` | `VISION_OCR_*` | Async job table `rate_chart_ocr_jobs`, retry/fallback models |
| **Biometrics (ONNX)** | Face detection (YuNet) & recognition (SFace INT8) | `Aes256GcmBiometricEncryptor.ts` | `DATA_ENCRYPTION_KEY_HEX` | Encrypted templates at rest |
| **Signed File Storage** | Store product images (max 5MB) & support attachments | `ProductImageStorage.ts`, `SupportAttachmentStorage.ts` | HMAC signing | MIME check JPEG/PNG/WEBP |
| **Hardware & BLE / Serial** | EKOMILK Ultra, MILKANA KAM98-2A, ESP32 BLE GATT, Scale | `DeviceCalibrationSecretVault.ts`, `LiveCollectionCounter.tsx` | `CALIBRATION_VAULT_KEY_HEX` | Browser Web Bluetooth API required |
| **Payments / Banking** | Union Bank CAPS/NEFT/RTGS file export; Buyer payment webhook | `UnionBankFileSerializer.ts`, `SbiCmpBankAdapter.ts`, `StandardNeftSerializer.ts`, `/api/v1/webhooks/buyer-payments` | — | Union Bank is **file-export + manual reconcile** (no live SFTP/API) |
| **PostgreSQL / Supabase** | Control plane + per-Dairy physical DBs + RLS | `TenantDatabaseManager.ts`, `PostgresPool.ts` | `DATABASE_URL`, `CENTRAL_DATABASE_URL`, `DATABASE_PROVISIONER_URL`, `SUPABASE_*`, `TENANT_DB_ENCRYPTION_KEY` | Encrypted tenant URIs, fail-closed prod |
| **SSE Realtime Tickets** | Live dashboard/station events | `SseTicketService.ts`, `/api/v1/dairy-admin/events` | — | Single-use tickets (migration `043`) |

### Scheduled Background Jobs (`PlatformSchedulerCoordinator.ts` + `ShiftSessionScheduler.ts`)
| # | Job Name | Default Interval | Lock Mode / PG Advisory Lock | Dairy Admin Impact |
|---|---|---|---|---|
| 1 | `accountDeletionOverdue` | 15 min | `PG_ADVISORY_LOCK` (`770101`–`770105` range) | Overdue deletion compliance requests |
| 2 | `notificationRetries` | 1 min | `PG_ADVISORY_LOCK` | Failed SMS/WhatsApp/FCM retries |
| 3 | `dairyOperationsSweep` | 5 min | `PG_ADVISORY_LOCK` | Low-stock alerts, stale offline failures, Helpdesk SLA warnings/breaches |
| 4 | `buyerSubscriptions` | 15 min | `PG_ADVISORY_LOCK` | Recurring Fresh Milk / Buyer orders |
| 5 | `buyerExpiredReservations` | 5 min | `PG_ADVISORY_LOCK` | Release expired Buyer cart stock reservations |
| + | `ShiftSessionScheduler` | Shift-based | Tenant shift windows | Auto-open/close Morning/Evening sessions |

*(Note: `PlatformSchedulerCoordinator.ts` line 46 initializes status with `lockMode: 'LOCAL_SINGLE_FLIGHT'` before lock acquisition during runtime; production does not run jobs when `NODE_ENV === 'test'`.)*

---

## 5. Verification Limitations (Honest Reporting)
1. **Read-Only Browser Discovery Attempted (`Section 16`):** Ports `5174` आणि `8081` listening दिसले होते; `browser` subagent ला `http://localhost:5174` उघडण्यासाठी पाठवले असता Chrome remote debugging उपलब्ध नव्हते (`ENOENT: C:\Users\panka\AppData\Local\Google\Chrome\User Data\DevToolsActivePort`). पॉलिसीनुसार ताबडतोब थांबलो; म्हणून **कोणताही live browser, live API, live DB किंवा responsive UI check झालेला नाही**.
2. **Existing Tests Not Executed:** Prompt 1 read-only असल्यामुळे Vitest/Node test suites चालवलेले नाहीत.
3. **Backend Zod Schema Line-by-Line Extraction:** Form fields आणि frontend constraints पूर्ण extract केले आहेत (Doc 10); प्रत्येक backend Zod validator चे min/max/regex limits Prompt 3 च्या API/gorilla testing मध्ये runtime verify करावे लागतील.

---

## 6. Section 19 Final Coverage Audit Matrix

| Audit Category | Covered? | Documentation Reference | Remaining Gap |
|---|---|---|---|
| Every sidebar item, nested route, detail page, hidden route | **YES** | Doc 1 (`DAIRY_ADMIN_COMPLETE_MODULE_INVENTORY.md`) | Live visual sidebar check pending (`0%` runtime) |
| Every actionable button, form, dropdown, modal/drawer, state transition | **YES (Source)** | Docs 1, 3, 10 | Full backend Zod field limits for some large sub-modals to verify in Prompt 3 |
| Business purpose (Why, Who, Pre, Steps, Immediate, Downstream, Fail, Reverse) | **YES (Marathi A–M)** | Doc 3 (`DAIRY_ADMIN_BUSINESS_LOGIC_CATALOGUE.md`) | — |
| Frontend → API → Backend → DB → Tenant → Audit → Integrations | **YES** | Docs 4, 5, 12 | COD confirm → Tenant Cash Book & Payroll → Cash Book cross-checks pending Prompt 3 |
| Implementation status (All 15 categories tracked) | **YES** | Docs 2, 7 | Live status confirmation pending Prompt 2 |
| Role & Permission matrix + FE vs BE gap analysis | **YES** | Doc 8 (`DAIRY_ADMIN_ROLE_PERMISSION_MATRIX.md`) | Endpoint-by-endpoint IDOR/auth pentest pending Prompt 4 |
| End-to-End Business Workflows + Mermaid diagrams | **YES (A–N)** | Doc 9 (`DAIRY_ADMIN_BUSINESS_WORKFLOW_BLUEPRINT.md`) | Live workflow run pending Prompt 2/3 |
| Manual QA Test Blueprint mapped to every `DA-*` ID | **YES (179 cards)** | Doc 11 (`DAIRY_ADMIN_MANUAL_TEST_BLUEPRINT.md`) | Execution = `PENDING` |

---

## 7. Prompt 2 Handoff Plan (AI Testing, Playwright Automation & Bug Discovery)
1. **Setup Playwright E2E Suite for `apps/dfarm-dairy-admin`** (सध्या `0` files आहेत!).
2. **Confirm `P0` Source Bugs at Runtime:** `MANAGE_RFID` (`DA-RFID-002..005`), `hasOwnShop` toggle gap (`DA-PROFILE-008`), `/quality/analytics` hidden route & chart filter/CLR clipping (`DA-QUAL-001`), static `/account-deletion` SPA (`DA-LEGAL-002`), `LiveCollectionCounter` offset preview vs submit mismatch (`DA-LIVECOL-006`).
3. **Run Existing Tests First:** 28 Dairy Admin Vitest files + 54 Backend tests.
4. **Automate Core Happy + Negative Flows:** Login/Unified OTP -> Rate Chart -> Collection -> Tank -> Retail/Bulk -> Advances -> Billing -> Union Bank Export/Reconcile -> Bonus -> Dairy Store (`hasOwnShop=true/false`) -> Buyer Orders -> Staff/Permissions -> Support.
5. **Cross-DB Verification Prep for Prompt 3:** COD confirm & Payroll disburse mirroring to `dairy_cash_bank_entries`.
`,Overwrite:true,Path: