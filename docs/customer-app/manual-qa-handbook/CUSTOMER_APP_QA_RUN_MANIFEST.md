# DFarm Customer Mobile App — Prompt 2 QA Run Manifest

> **Run ID**: `P2-CUSTOMER-20261231-1930`  
> **Execution Timestamp**: `2026-12-31T19:30+05:30` (IST)  
> **Repository**: `Swiftify0099/DFarm`  
> **Target App Path**: `apps/dfarm-customer-app`  
> **Branch**: `fix/category-aware-milk-measurement-parity`  
> **Exact HEAD Commit**: `4e442b222145177eef9f2469b0224e90670b41c0`

---

## 1. Explicit QA Environment Variables & Safety Guards

| Variable | Effective Value | Notes |
|---|---|---|
| `DFARM_QA_TARGET` | `live` (read-only probes) / `local` (Maestro scaffold) | No local backend running on port `4000` |
| `DFARM_QA_BASE_URL` | `N/A` (native mobile app) | Metro port `8081` not listening |
| `DFARM_QA_API_BASE_URL` | `https://dfarm-backend.onrender.com/api/v1` | Parsed host only from `.env` `EXPO_PUBLIC_API_URL` (no secrets printed) |
| `DFARM_QA_RUN_ID` | `P2-CUSTOMER-20261231-1930` | Unique run identifier |
| `DFARM_QA_ALLOW_LIVE` | `true` (strictly read-only GET probes) | Zero OTP requests, zero writes |
| `DFARM_QA_ALLOW_LIVE_WRITES` | **`false`** | Enforced throughout Prompt 2 |
| `DFARM_QA_ALLOW_EXTERNAL_ACTIONS` | **`false`** | No SMS, email, payments, or device revocation |

---

## 2. Pre-Test Environment Verification (Prompt Section 2 Checklist)

| # | Check | Verified Value | Status |
|---|---|---|---|
| 1 | Branch & Commit | `fix/category-aware-milk-measurement-parity` @ `4e442b222145177eef9f2469b0224e90670b41c0` | Verified |
| 2 | Mobile App Path | `apps/dfarm-customer-app` (`0` product source modifications) | Verified |
| 3 | Android Package / App ID | `com.dfarm.customer` (`aapt dump badging`) | Verified |
| 4 | Built App Version | `versionName='1.0.0'`, `versionCode='1'`, `minSdkVersion=24`, `targetSdkVersion=36`, `compileSdkVersion=37` | Verified |
| 5 | Expo / RN Versions | Expo `~58.0.0`, React `19.3.0`, RN `0.88.1`, `expo-router ~58.0.31` | Verified |
| 6 | Backend API URL (`.env`) | `https://dfarm-backend.onrender.com` (live host!) | Verified (host only) |
| 7 | Auth Environment | No synthetic tokens/OTPs configured in env — unauth read-only only | Blocked for auth writes |
| 8 | Active User Role | Unauthenticated / Jest synthetic mocks | Read-only |
| 9 | Active Dairy / Tenant | None bound (no live writes permitted) | Safe |
| 10 | Database Target | Live DB not queried directly (`node:sqlite` used inside Jest only) | Safe |
| 11 | Device / Emulator Identity | **0 physical devices**; AVD `Pixel_9_Pro_XL_API_Baklava` (`hw.ramSize=15552 MB`) **NOT booted** (`FREE_RAM_GB=0.82–1.09` of `7.35 GB` total) | **BLOCKED** |
| 12 | Network Connectivity | Host internet reachable (`dfarm-backend.onrender.com` responded after cold-start wake-up) | Verified |

---

## 3. Git Safety Snapshot

- **Staged Files**: `0`
- **Pre-existing Unstaged Modified Files**: `60` (all outside `apps/dfarm-customer-app` — in `apps/dfarm-dairy-admin/` and `services/backend/`) — **untouched**
- **Pre-existing Untracked Files**: `6` (dairy-admin & backend reports/tests) — **untouched**
- **Product Source Changes in `apps/dfarm-customer-app`**: **`0`**
- **Prompt 2 Outputs**: 14 reports in `docs/customer-app/manual-qa-handbook/` + Maestro flows in `automation/maestro/` + raw sanitized logs in `evidence/prompt2/`

---

## 4. Actual Execution Summary

| Execution Stream | Total | PASS | FAIL | BLOCKED / NOT RUN | Evidence File |
|---|---:|---:|---:|---:|---|
| TypeScript (`tsc --noEmit`) | 1 | **1** | 0 | 0 | `evidence/prompt2/tsc-typecheck.log` |
| Jest Suites (`src/test/`) | 41 | **37** | **4** | 0 | `evidence/prompt2/jest-results.json` |
| Jest Assertions (inside 37 runnable suites) | 180 | **180** | 0 | (4 suites did not compile) | `evidence/prompt2/jest-run.log` |
| Live Read-Only HTTP Probes | 26 | **22** (expected 200/400/401/404) | **3** (cold-start `HTTP 0` timeouts) | 1 note (`404` envelope mismatch) | `evidence/prompt2/live-api-readonly-observations.json` |
| Maestro Native Android E2E Flows | 5 | 0 | 0 | **5 BLOCKED** (no device, Maestro absent, RAM) | `automation/maestro/flows/` |

*(Note: 100% of Prompt 1's 16 reports remain preserved untouched.)*
