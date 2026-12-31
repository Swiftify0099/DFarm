# DFarm Dairy Admin — Playwright Automation Setup Report

**दस्तऐवज क्रमांक:** Prompt 2 Report 1 of 10 (DFarm Dairy Admin Industrial QA — AI Testing & Playwright Automation)  
**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**QA Target:** `local` (`http://localhost:5174`, **Fail-Closed Mock Sandbox**; `DFARM_QA_ALLOW_LIVE=false`, `DFARM_QA_ALLOW_LIVE_WRITES=false`, `DFARM_QA_ALLOW_EXTERNAL_ACTIONS=false`)  
**Safety Notice:** Vite proxy defaults to `https://dfarm-backend.onrender.com` (live production) while local backend port `4000` is down. **ALL** `/api/v1/**` calls were strictly intercepted by Playwright `page.route()` mocks (**0 external leaks across 283 recorded requests**). **Live Backend/DB execution = `BLOCKED`** for Prompt 3.

---
## 1. Existing Infrastructure & Decisions
- **Pre-existing Playwright:** Root `package.json` already ships `playwright@^1.65.1` (zero new npm dependencies added!).
- **Pre-existing E2E Tests for Dairy Admin:** **0 files** (only `apps/dfarm-super-admin/e2e/` existed).
- **Browser Selected:** System Google Chrome `159.0.8154.113` via `channel: 'chrome'` (matching `apps/dfarm-super-admin/playwright.config.ts`). Bundled Playwright `chrome-headless-shell` is not downloaded locally.

## 2. Testing Harness Files Created (No Product Source Files Modified!)
| File | Purpose |
|---|---|
| `apps/dfarm-dairy-admin/playwright.config.ts` | Sequential (`workers: 1`, `retries: 0`), external artifact guard, HTML/JSON/list reporters, trace only in mock sandbox |
| `apps/dfarm-dairy-admin/e2e/helpers/qa-env.ts` | Fail-closed `DFARM_QA_*` validator, repo-escape artifact guard, secret/JWT/OTP/URI sanitizer |
| `apps/dfarm-dairy-admin/e2e/helpers/mock-dairy-api.ts` | Fail-closed `page.route('**/*')` sandbox: aborts all non-localhost URLs, mocks `/api/v1/**` with synthetic `DFARM_QA_2026_*` data, logs sanitized telemetry, supports 10 role personas + `hasOwnShop` toggle |
| `apps/dfarm-dairy-admin/e2e/01-public-and-auth.spec.ts` | 5 tests: Legal/Activation, Login/Logout, Unified Context Picker, Blocked Roles (403), 401 Refresh |
| `apps/dfarm-dairy-admin/e2e/02-modules-smoke-and-bugs.spec.ts` | 2 tests: All 32 authenticated routes walk + CustomerDetail 404 / Header 0-devices / Empty notifications |
| `apps/dfarm-dairy-admin/e2e/03-hasownshop-and-roles.spec.ts` | 3 tests: `hasOwnShop=false`, `hasOwnShop=true`, 7-role sidebar & direct-route matrix |
| `apps/dfarm-dairy-admin/e2e/04-forms-validation-and-responsive.spec.ts` | 2 tests: 18 viewport checks (1440×900, 768×1024, 390×844) + form validation checks |

## 3. Environment & Security Safeguards
- **Target Verified:** `http://localhost:5174/` -> HTTP `200`, Title: `DFarm Dairy Admin`.
- **Backend Port `4000`:** Not listening. Because `vite.config.ts` proxies `/api` to `https://dfarm-backend.onrender.com` by default, **ALL** `/api/v1/**` traffic was intercepted locally via `page.route()`.
- **Zero Secrets Stored:** No OTPs, real JWTs, cookies, passwords, or `.env` secrets stored in repo or artifacts.
- **Artifact Location (Outside Git Repo):** `C:\Users\panka\.gemini\antigravity\brain\7e3c189e-6aee-47fe-9e8d-fd514131a5a8\scratch\dfarm-dairy-qa-prompt2\` (and `-rerun\`).

## 4. Test Execution Command Used
```powershell
$env:DFARM_QA_TARGET="local"; $env:DFARM_QA_BASE_URL="http://localhost:5174"; $env:DFARM_QA_RUN_ID="DFARM_QA_2026_DAIRY_P2_001"; $env:DFARM_QA_ALLOW_LIVE="false"; $env:DFARM_QA_ALLOW_LIVE_WRITES="false"; $env:DFARM_QA_ALLOW_EXTERNAL_ACTIONS="false"; $env:DFARM_QA_MOCK_SANDBOX="true"; $env:DFARM_QA_BROWSER_CHANNEL="chrome"; $env:DFARM_QA_ARTIFACT_DIR="<outside-repo>"; npx playwright test -c apps/dfarm-dairy-admin/playwright.config.ts
```
