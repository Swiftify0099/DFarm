# DFarm Platform (`main`) — Practical Manual & End-to-End Testing Guide

> **Scope:** Manual functional, integration, offline-sync, security-boundary, and build/smoke verification across all DFarm workspaces on `main`:
> `services/backend`, `apps/dfarm-super-admin`, `apps/dfarm-dairy-admin`, `apps/dfarm-collection-app`, and `apps/dfarm-customer-app`.

---

## A. Environment & Prerequisites

### 1. Required Local Toolchain & Runtimes

| Requirement | Verified / Supported Version | Notes |
|---|---|---|
| **Node.js** | `>= 22` (`22.20.0` in CI) | Required for ES modules, `node --test`, Vite 6, Expo |
| **npm** | `>= 10` | Workspaces (`packages/*`, `services/*`, `apps/*`) |
| **PostgreSQL** | PostgreSQL `17` (CI uses `postgres:17-alpine`) or local Supabase PostgreSQL | Never point manual tests at a production DB |
| **Browser (Web Portals & Kiosk)** | Google Chrome or Microsoft Edge | Required for Web Serial API (`ScaleDriver`, `MilkAnalyzerDriver`, `ThermalPrinterDriver`, Serial `RfidReaderDriver`) |
| **Mobile Testing (Optional)** | Android device/emulator + Expo | Needed only for native camera/biometrics & Android APK tests |

### 2. Local Environment Configuration (Non-Sensitive Reference)

Copy each `.env.example` file to a local untracked `.env` only where needed (`.gitignore` excludes `.env` and `.env.*` except `*.env.example`). **Never commit `.env` files and never copy real secrets into tickets, screenshots, or reports.**

1. **Root / Backend (`.env`, derived from `.env.example`):**
   - Core server: `NODE_ENV=development`, `PORT=4000`, `API_BASE_URL=http://localhost:4000/api/v1`, `APP_NAME`, `DEFAULT_CENTER_ID`, `TIMEZONE`
   - Local DB & Supabase (local stack or disposable local PG17): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `DIRECT_URL`, `CENTRAL_DATABASE_URL`, `DATABASE_PROVISIONER_URL`, `DATABASE_TLS_MODE=disable` (for unencrypted local PG only)
   - Pool & crypto (generate fresh local random 64-hex / >=32-byte values; never use known defaults when running in `production` mode): `TENANT_DB_ENCRYPTION_KEY`, `TENANT_POOL_MAX`, `TENANT_POOL_IDLE_TIMEOUT_MS`, `TENANT_POOL_CONNECTION_TIMEOUT_MS`, `JWT_SECRET`, `JWT_EXPIRATION_HOURS`, `JWT_REFRESH_EXPIRATION_DAYS`, `SUPERVISOR_SESSION_TIMEOUT_MINUTES`, `DATA_ENCRYPTION_KEY_HEX`, `IDENTIFICATION_SALT`, plus dedicated `OFFLINE_LEASE_SIGNING_KEY` and `ADMIN_OTP_SECRET` if testing strict/production-like settings
   - OTP / notifications / activation URLs: `OTP_PROVIDER`, `OTP_API_KEY`, `OTP_SENDER_ID`, `OTP_TEMPLATE_ID`, `OTP_EXPIRY_SECONDS`, `PUBLIC_WEB_URL=http://localhost:5173`, `PUBLIC_ACTIVATION_URL=http://localhost:5173/activate`, optional `ALLOW_TEST_PREVIEW_OTP=true` **only in isolated non-production local testing** (must remain `false` in production; `env.ts` blocks `NODE_ENV=production` startup if `true`)
   - Optional integrations (keep disabled/unset unless explicitly testing): `WHATSAPP_*`, `FCM_*`, `SMTP_*`, `PAYMENT_GATEWAY_*`

2. **Super Admin (`apps/dfarm-super-admin/.env`, from `.env.example`):**
   - Variables: `VITE_API_BASE_URL`, `VITE_API_URL`, `VITE_GOOGLE_MAPS_API_KEY`, `VITE_DAIRY_ADMIN_URL`
   - **Note on Google Maps key:** Keep the owner-configured `VITE_GOOGLE_MAPS_API_KEY` intact for live map/location picker verification; never rotate, remove, or expose it in documentation or logs.

3. **Dairy Admin (`apps/dfarm-dairy-admin/.env`, from `.env.example`):**
   - Variable: `VITE_API_BASE_URL` (e.g. `http://localhost:4000/api/v1`)

4. **Milk Collection Kiosk (`apps/dfarm-collection-app/.env`, from `.env.example`):**
   - Variable: `VITE_API_BASE_URL`

5. **Customer App (`apps/dfarm-customer-app/.env`, from `.env.example`):**
   - Variables: `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_API_BASE_URL` (plus root `.env.example` also lists `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_DEFAULT_CENTER_ID`, `EXPO_PUBLIC_FACE_MODEL_VERSION` if needed)

### 3. Build Shared Packages, Validate Migrations & Initialize Safe Local Database

Run from repository root:

```bash
# 1. Install dependencies (if not already installed)
npm ci

# 2. Build @dfarm/shared-types, @dfarm/shared-validation, @dfarm/database, and services/backend
npm run build:backend

# 3. Verify migration manifests and catalog invariants before touching any DB
npm run db:validate
node scripts/migrate.js --validate-only
```

To initialize a **local/disposable** PostgreSQL 17 database (`DATABASE_URL` pointing ONLY to localhost/disposable PG):

```bash
# Control-plane track (mandatory explicit --track; un-scoped execution fails closed)
node scripts/migrate.js --track=control-plane

# Tenant-operational track (once a synthetic dairy UUID exists, or per provisioned tenant DB)
node scripts/migrate.js --track=tenant --dairy-id=<SYNTHETIC_DAIRY_UUID>

# Optional: apply control-plane Super Admin seed SQL (030) to local DATABASE_URL
npm run db:seed-admin
```

---

## B. Startup Commands, URLs, Ports & Health Checks

### 1. Monorepo Startup Commands

| Command | Services Started | Notes |
|---|---|---|
| `npm run dev` (or `npm run dev:all`) | Backend + Dairy Admin + Super Admin + Collection App + Customer Web + Unified Hub | Runs `node scripts/run-all.js all` |
| `npm run dev:web` | Backend + Dairy Admin + Super Admin + Collection App + Unified Hub | Skips Expo Customer Web (`8081`) |
| `npm run start:backend` / `npm run dev:backend` | Backend API only (`node services/backend/dist/server.js`) | Requires `npm run build:backend` after backend TS edits |
| `npm run dev:super-admin` | Super Admin Vite dev server (`apps/dfarm-super-admin`) | Standalone portal UI |
| `npm run dev:dairy-admin` | Dairy Admin Vite dev server (`apps/dfarm-dairy-admin`) | Standalone portal UI |
| `npm run dev:collection` | Milk Collection Kiosk Vite dev server (`apps/dfarm-collection-app`) | Standalone kiosk UI + PWA |
| `npm run dev:customer:web` | Customer Expo Web (`apps/dfarm-customer-app`) | Browser testing on port `8081` |
| `npm run dev:customer:android` | Customer Android (`expo run:android`) | Requires Android SDK/device/emulator |
| `npm run dev:hub` / `npm run start:web` | Unified Platform Hub (`node scripts/dev-server.js`) | Serves built `dist/` bundles & proxies `/api` to `:4000` |

### 2. Service URLs & Ports

| Service | Direct Dev URL | Unified Hub Prefix (`:3000`) |
|---|---|---|
| **Backend REST API** | `http://localhost:4000` (`/api/v1`) | Proxied via `:3000/api/*` |
| **Super Admin Web** | `http://localhost:5173` | `http://localhost:3000/super-admin` |
| **Dairy Admin Web** | `http://localhost:5174` | `http://localhost:3000/dairy-admin` |
| **Milk Collection Terminal** | `http://localhost:5175` | `http://localhost:3000/collection` |
| **Customer Web / Expo** | `http://localhost:8081` | `http://localhost:3000/customer` |
| **Unified Platform Hub** | `http://localhost:3000` | Root switcher |

### 3. API Liveness & Readiness Verification

Before opening UIs, verify the backend is alive and connected to local PostgreSQL:

| Endpoint | Expected HTTP Status & Payload | Failure Condition |
|---|---|---|
| `GET http://localhost:4000/` | `200 OK`, JSON `{ success: true, service: "DFarm Smart Dairy API", status: "UP", health: "/health/live" }` | Connection refused / port `4000` occupied or env validation failure on startup |
| `GET http://localhost:4000/health/live` (or `/api/v1/health/live`) | `200 OK`, `data.status === "UP"` | Process down |
| `GET http://localhost:4000/health/ready` (or `/api/v1/health/ready`) | `200 OK`, `data.status === "READY"`, `checks.postgres === "OK"`, `databaseMode === "PHYSICAL_POSTGRES"` | `503 NOT_READY` if `checks.postgres === "FAILED"` or local DB unreachable; fail/investigate if `TEST_ISOLATED_MEM_DB` appears outside intentional unit testing |

---

## C. App-by-App & End-to-End Manual Test Scenarios

### Suite 1: Super Admin Portal (`http://localhost:5173`)

1. **Restricted OTP Login (`/login` & `/activate`):**
   - **Steps:** Open `http://localhost:5173/login`. Confirm there is no public self-signup flow (`Restricted Gateway`). Request OTP with provisioned Super Admin mobile number and verify OTP (using dev preview hint only when explicitly enabled in isolated local mode).
   - **Expected:** Redirects to `/` Dashboard; unauthenticated access to `/dairies` redirects to `/login`.
   - **Failure Check:** 500 error on OTP request, unauthenticated access allowed, or silent fallback to mock dashboard data.
2. **Dairy Creation, Google Maps Location Picker & Address Parsing (`/dairies` & `/locations`):**
   - **Steps:** Open `/dairies`, initiate new synthetic dairy creation, test `DairyLocationPicker`:
     - *With `VITE_GOOGLE_MAPS_API_KEY` configured:* Search an Indian village/town (e.g., Kolhapur/Pune), select an autocomplete prediction or click/drag map pin, test `Detect GPS Coordinates` (or manual latitude/longitude entry).
     - *Without key / blocked browser geolocation check:* Verify clean fallback to `Interactive Map Offline` and manual coordinate inputs without crashing.
   - **Expected:** Interactive map loads cleanly (`maps.googleapis.com` script loads when key is present), coordinates (`latitude`, `longitude`) and address fields populate and save cleanly, dairy appears in `/dairies` and `/locations`.
   - **Failure Check:** React runtime error (`not a constructor` / blank page), missing map when key IS set, or broken manual coordinate input when offline.
3. **Dairy Detail, Tenant Database Manager & Governance (`/dairies/:dairyId`, `/dairies/:dairyId/database`, `/databases`, `/admins`, `/policies/rate`, `/policies/fat-snf`, `/monitoring`, `/alerts`, `/support-access`, `/reports`, `/audit`, `/settings`):**
   - **Steps:** Inspect provisioned dairy detail, provision/inspect its isolated tenant database entry, issue a synthetic Dairy Admin activation invite link (`/activate?token=...` on Dairy Admin `:5174`), inspect global rate/FAT-SNF policies, alerts, and audit log entries.
   - **Expected:** Real DB state reflects new dairy, tenant DB mapping (`031` control plane), and audit log records. Activation URL points to clean domain/localhost without stale exposed prototype tokens.

---

### Suite 2: Dairy Admin Portal (`http://localhost:5174`)

1. **Dairy Admin Activation & OTP Login (`/activate` -> `/login` -> `/dashboard`):**
   - **Steps:** Open the newly generated synthetic activation URL on `:5174/activate`, complete activation, then sign in at `:5174/login` with 10-digit mobile + 6-digit OTP.
   - **Expected:** Lands on `/dashboard` showing live scoped metrics for *only* that dairy (`0` cross-dairy leakage).
   - **Failure Check:** Data from another synthetic dairy appears, or login fails to set scoped JWT/session.
2. **Rate Chart & Biometric / RFID Setup (`/rate-charts`, `/biometrics/face-enrollment`, `/rfid/cards`):**
   - **Steps:** Create and publish a COW / BUFFALO rate chart version under `/rate-charts`. Issue a synthetic RFID card under `/rfid/cards` after a customer is approved.
   - **Expected:** Published rate chart becomes active for collection pricing; single-active RFID card invariant enforced cleanly.
3. **Customer Approval Workflow (`/customers/approvals`, `/customers/directory`, `/customers/detail/:id`):**
   - **Steps:** Review a pending customer registration submitted from the Customer App (Suite 4), test rejecting one test request (verify audit reason is saved) and approving the target synthetic farmer (`Approve`).
   - **Expected:** Farmer is assigned a `customerCode`, appears in `/customers/directory` and `/customers/detail/:id`, and is removed from pending list.
4. **Collection Verification, Double-Entry Ledger, Billing, Payments & Feed (`/collection/sessions`, `/collection/register`, `/quality/analytics`, `/ledger`, `/billing`, `/payments`, `/feed/inventory`, `/feed/sales`, `/devices`, `/staff`, `/reports`, `/audit`, `/profile`):**
   - **Steps:** Inspect collections synced from Collection Kiosk (Suite 3), verify customer running balance in `/ledger`, generate a billing cycle in `/billing`, record a synthetic payment settlement in `/payments`, record a feed sale/deduction in `/feed/inventory`, check `/audit` and `/reports`.
   - **Expected:** Ledger credits/debits reconcile exactly (`NUMERIC` precision, no floating-point drift), double-entry balances remain consistent, feed advance/sale reflects in ledger & bills.

---

### Suite 3: Milk Collection Terminal & PWA (`http://localhost:5175`)

1. **Operator Login & Keyboard Kiosk Ergonomics (`/login` -> `/collection`):**
   - **Steps:** Log in at `:5175/login` using an operator/admin mobile + OTP for the test dairy. Test hotkeys inside the kiosk shell: `F1` (focus `#farmer-code-input`), `F2` (Customers overlay `/customers`), `F3` (Sessions `/sessions`), `F4` (Device Diagnostics `/devices`), `F5` (Offline Sync Queue `/sync`), `F6` (Settings `/settings`), `Esc` (close active overlay & return focus to `#farmer-code-input`).
   - **Expected:** Fast zero-mouse navigation across all kiosk views; overlays open/close cleanly.
2. **Shift Session Open & Hardware vs Manual Intake (`/sessions` & `/collection`):**
   - **Steps:** Press `F3` and open a shift session (Morning/Evening). Return (`F1`/`Esc`) and test farmer identification + intake:
     - *Hardware Available (Chrome/Edge + Physical Peripherals):* Connect `ScaleDriver` (Web Serial 4800 baud), `MilkAnalyzerDriver` (Web Serial), `RfidReaderDriver` (USB HID keyboard wedge or Web Serial 9600 baud), `ThermalPrinterDriver`, and camera YuNet+SFace face match under `F4` Device Diagnostics. Verify conflict safeguard: trigger mismatch between face identity and RFID card -> confirm `IDENTIFICATION CONFLICT` banner locks automated intake until Supervisor Override (`F2`).
     - *Manual Fallback (No Serial/RFID Hardware):* Enter farmer code manually (`#farmer-code-input`), enter weight/FAT/SNF manually, verify automatic rate calculation and collection submission.
   - **Expected:** Transaction saves with server acknowledgment (`Synced`), receipt displays accurate quantity, FAT, SNF, rate, and total amount. Live hardware errors surface visibly; **never assume or fabricate hardware readings if no hardware is attached.**
3. **Offline Queue (IndexedDB), Network Loss & Reconnect Replay (`F5 /sync` + DevTools Offline):**
   - **Steps:**
     1. Ensure local service worker / manifest registers properly (if testing production build via `npm run build --workspace=apps/dfarm-collection-app` + preview/hub, inspect DevTools Application -> Service Workers & Manifest).
     2. In Chrome DevTools -> Network -> toggle **Offline**.
     3. Submit 2–3 synthetic milk collections in `/collection`. Confirm they appear in `F5` Offline Queue (`PENDING`) backed by IndexedDB. Refresh the tab while still Offline and confirm queued transactions persist.
     4. Toggle DevTools Network back to **Online** (and verify Sync button / automatic `SyncEngine` flush).
   - **Expected:** All offline transactions sync exactly once (`/api/v1/sync` with idempotency keys), queue drains cleanly without duplicates, and collections immediately appear in Dairy Admin `/collection/register` and Customer App.
   - **Failure Check:** Data lost on offline reload, duplicate ledger credits on replay, or uncaught promise rejections in Console.

---

### Suite 4: Customer Mobile & Web App (`http://localhost:8081` Web / Android)

1. **OTP Login & Indian Mobile Validation (`(auth)/login` -> `verify-otp`):**
   - **Steps:** Open `http://localhost:8081` (or Android build). Enter an invalid leading digit (e.g. `1234567890`) to confirm client validation rejects non-`[6-9]` start, then enter a valid synthetic 10-digit `[6-9]XXXXXXXXX` number and complete OTP verification.
   - **Expected:** New user routes to onboarding (`dairy-discovery` / `register`); existing multi-dairy user sees `(auth)/select-dairy`.
2. **Dairy Discovery, Farmer Registration, Face Enrollment & Pending Approval (`(onboarding)/dairy-discovery`, `register`, `face-enroll`, `pending-approval`):**
   - **Steps:** Discover the test dairy created in Suite 1, complete farmer registration (`register`), test `face-enroll` camera diagnostics/capture (or verify clean fallback/guidance if no camera is attached on Web), and land on `pending-approval`.
   - **Expected:** Request appears in Dairy Admin `:5174/customers/approvals` (Suite 2 Step 3). Once approved by Dairy Admin, Customer App unlocks `(main)` tabs.
3. **Farmer Dashboard, Collections, Bills, Ledger & Profile (`(main)/index`, `collection`, `bills`, `ledger`, `profile`, `profile/diagnostics`, `profile/update-face`):**
   - **Steps:** Open each tab after saving collections (Suite 3) and billing/payment entries (Suite 2). Check `(main)/profile/diagnostics` and `(main)/profile/update-face`.
   - **Expected:** Liter totals, quality metrics (FAT/SNF), running balance, monthly bill breakdown, and profile details match Dairy Admin & Collection records exactly.

---

### Suite 5: Multi-Tenant Security & CI Smoke Checks

1. **Two-Dairy Cross-Tenant Isolation Check:**
   - **Steps:** Provision two synthetic dairies (Dairy A & Dairy B) locally, approve Customer A under Dairy A and Customer B under Dairy B, and attempt to query or look up Customer B while logged into Dairy A Admin (`:5174`) or Kiosk (`:5175`).
   - **Expected:** Zero cross-tenant records visible; cross-tenant API access rejected (`403`/`404`).
2. **Local Non-Destructive Automated Smoke Check:**
   - Before cutting a release or after manual config changes, run offline regressions and workspace builds/tests (without connecting to production):
     - `node scripts/ci-run-offline-regression-suites.js`
     - `npm run build` / `npm test` per workspace

---

## D. Safety & Test Data Rules

1. **Test Data Only:** Create clearly synthetic dairy names (`TEST SANITY DAIRY A`), synthetic center codes, synthetic farmer names (`Test Farmer 01`), and disposable non-production phone numbers. Never import real customer PII, real bank accounts, or production exports into local test DBs.
2. **Never Connect Tests to Production:** Confirm `DATABASE_URL`, `CENTRAL_DATABASE_URL`, `DATABASE_PROVISIONER_URL`, and `SUPABASE_URL` point ONLY to `127.0.0.1` / `localhost` or an isolated non-production staging instance before running migrations (`scripts/migrate.js`), seeding (`npm run db:seed-admin`), or manual API actions.
3. **Never Run Token Mutation Scripts:** Do **NOT** execute `scripts/revoke-exposed-activation-tokens.mjs --execute` against production or staging databases. Do **NOT** reintroduce historical revoked/mock tokens in tests, notes, or manual invite links.
4. **Secret Hygiene:** Do not copy `.env` secrets, OTP codes, JWTs, service-role keys, or the preserved Google Maps keys into screenshots, terminal pastes, commit messages, or bug reports.
5. **No Fabricated Results:** If a physical serial scale, milk analyzer, RFID hardware reader, thermal printer, WhatsApp Cloud webhook, or native Android camera is unavailable during testing, record that step as **`Blocked (Hardware/Service Not Connected)`** — never fabricate a **`Pass`**.

---

## E. Manual Acceptance Sign-Off Checklist

| ID | Portal / Scope | Scenario Summary | Expected Outcome | Status (`Pass` / `Fail` / `Blocked`) | Notes / Blocker |
|---|---|---|---|---|---|
| **M-01** | Infra / Health | `npm run build:backend`, `npm run db:validate`, `/health/live`, `/health/ready` | `200 UP`, `READY`, `PHYSICAL_POSTGRES`, `checks.postgres === OK` | `[ ] Pass  [ ] Fail  [ ] Blocked` | |
| **M-02** | Super Admin (`:5173`) | Restricted OTP `/login` & Dashboard `/` | Provisioned operator logs in; no public signup | `[ ] Pass  [ ] Fail  [ ] Blocked` | |
| **M-03** | Super Admin (`:5173`) | Create Dairy + `DairyLocationPicker` Google Maps & manual fallback | Map search/pin works with key; clean offline coordinate fallback without key | `[ ] Pass  [ ] Fail  [ ] Blocked` | |
| **M-04** | Super Admin -> Dairy Admin | Tenant DB provisioning & Dairy Admin `/activate` link | Isolated tenant DB mapped; Dairy Admin activates cleanly | `[ ] Pass  [ ] Fail  [ ] Blocked` | |
| **M-05** | Customer App (`:8081` / Android) | Phone `[6-9]` OTP login, Dairy Discovery, Register, Pending Approval | Submitted request reaches Dairy Admin `/customers/approvals` | `[ ] Pass  [ ] Fail  [ ] Blocked` | |
| **M-06** | Customer App Biometrics | `face-enroll`, `profile/diagnostics`, `profile/update-face` | Camera & YuNet/SFace pipeline runs (or `Blocked` if no webcam/device) | `[ ] Pass  [ ] Fail  [ ] Blocked` | |
| **M-07** | Dairy Admin (`:5174`) | Customer Approval/Reject & Rate Chart publish | Farmer code assigned cleanly; rate chart active | `[ ] Pass  [ ] Fail  [ ] Blocked` | |
| **M-08** | Collection App (`:5175`) | Kiosk OTP login, Shift open (`F3`), Hotkeys (`F1`–`F6`, `Esc`) | All kiosk views accessible via keyboard without crash | `[ ] Pass  [ ] Fail  [ ] Blocked` | |
| **M-09** | Collection App (Online Intake) | Farmer lookup + weight/FAT/SNF entry & collection commit | Rate computed accurately; synced receipt rendered | `[ ] Pass  [ ] Fail  [ ] Blocked` | |
| **M-10** | Collection App (Hardware) | Web Serial Scale/Analyzer/Printer + RFID HID/Serial + Face conflict lock | Live readings parsed or conflict alert locked until Supervisor Override | `[ ] Pass  [ ] Fail  [ ] Blocked` | |
| **M-11** | Collection App (Offline PWA) | Offline intake -> IndexedDB queue (`F5`) -> Reload -> Online auto-sync | Queued entries persist across reload & sync once on reconnect | `[ ] Pass  [ ] Fail  [ ] Blocked` | |
| **M-12** | Dairy Admin <-> Customer Sync | Register -> Ledger -> Billing -> Payments -> Feed -> Customer tabs | Balances match identically across Dairy Admin and Customer App | `[ ] Pass  [ ] Fail  [ ] Blocked` | |
| **M-13** | Multi-Tenant Security | Query Tenant B customer/ledger from Tenant A session | `0` cross-tenant rows; unauthorized calls rejected (`403`/`404`) | `[ ] Pass  [ ] Fail  [ ] Blocked` | |
| **M-14** | Repository & Secret Guard | Clean `git status`, `0` `.env` tracked, CI & Gitleaks green on `main` | Clean tree; no unintended diffs or secrets committed | `[ ] Pass  [ ] Fail  [ ] Blocked` | |
