# DFarm — Exposed Activation Token & Chrome CDP Session Revocation Report

- **Repository:** `https://github.com/Swiftify0099/DFarm.git` (`Swiftify0099/DFarm`)
- **Primary Integration Branch:** `fix/cloudflare-pages-production-deploy`
- **Target Release Branch:** `main`
- **Generated On:** `2026-12-01`
- **Security Policy Compliance:** Zero raw tokens, cookie values, local-storage tokens, API key values, or passwords are displayed in this report or any terminal/script output.

---

## 1. Executive Summary

| Exposure Domain | Historical Scope | Production Revocation / Action Status | History Cleanup Status |
|---|---|---|---|
| **Google Maps API Key** (`VITE_GOOGLE_MAPS_API_KEY`, 39 chars) | 2 Gitleaks `gcp-api-key` findings (`c3b1a249`, `110b8997`; single distinct key fingerprint `sha256:54c1a8a67e57...5cfbe997`) | **OWNER-APPROVED RETAINED** — Not revoked, rotated, or modified per Absolute Owner Decision A. Live GCP Console restriction audit requires owner GCP Console check. | **RETAINED IN HISTORY** per Owner Decision A; exact 2 fingerprints allowlisted in `.gitleaksignore` post-rewrite. |
| **Dairy Activation Token (`DF-SAN-2813`)** (64-char hex) | 3 Gitleaks `generic-api-key` findings in `74f2596c` (`DairyActivationModal.tsx:85`, `mockBackend.ts:1088,1100`) + occurrences in `mockBackend.ts:1099`, `activationFlow.test.ts`, `dairyManagement.test.ts` (`9` historical blobs total; single distinct token fingerprint `sha256:c1fef8d79442...361c8a16`) | **EPHEMERAL PG17 REVOCATION VERIFIED; PRODUCTION DB BLOCKED (`.env` / `DATABASE_URL` UNAVAILABLE)** — Built transactional script [revoke-exposed-activation-tokens.mjs](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/revoke-exposed-activation-tokens.mjs); verified `--dry-run`, `--execute` (`REVOKED`), endpoint rejection (`400 INVITATION_REVOKED`), and replay impossibility on isolated PG17. Owner must execute against production DB. | **REMOVED FROM ALL REWRITTEN REFS IN PHASE 5** via `git-filter-repo --replace-text`; `0` token blobs remain across all 66 rewritten commits. |
| **Chrome CDP Browser Artifacts** (`.temp/chrome-cdp/**`) | 11 Gitleaks `generic-api-key` findings in `e638850f` across `1,805` `.temp/` files (`1,931` historical `.temp/` paths across `45aa5ae4`, `5cca96c4`, `e638850f`) | **LOCAL WORKSPACE ARTIFACT REMOVED AFTER ENCRYPTED BACKUP; EXTERNAL SESSION REVOCATION REQUIRES OWNER REVIEW** — SQLite inspection confirmed `0` rows in `Cookies`, `Login Data`, `Login Data For Account`, `Web Data` (`autofill`, `credit_cards`, `token_service`), `Account Web Data`, and `gaia_id_present=False` in `Local State`. Non-empty `History` (`localhost`), `Local Storage` (`localhost:5175`), `Preferences`, `Secure Preferences`, `Sync Data`, `GCM Store`, and extensions remain sensitive; service-by-service checklist provided below. | **REMOVED FROM ALL REWRITTEN REFS IN PHASE 5** via `git-filter-repo --invert-paths --path .temp/`; `0` `.temp/` paths remain across all 66 rewritten commits (`clean_ci=0`, `clean_ci_all=0`). |

---

## 2. Google Maps API Keys — Owner-Approved Retention & Restriction Audit

- **Owner Directive (Absolute Decision A):** Both Google Maps API key historical findings are explicitly approved for retention. Keys were **not** revoked, rotated, replaced, altered in configuration (`apps/dfarm-super-admin/vite.config.ts`, `apps/dfarm-super-admin/src/features/dairies/DairyLocationPicker.tsx`, `docs/super-admin/MAP_API_CONFIGURATION.md`), or purged from Git history.
- **In-Memory Fingerprint Audit:**
  - `c3b1a2491666082569d1bf806aec060d0cd626fc` (`docs/cleanup/EXTERNAL_INTEGRATION_VERIFICATION.md:47`) — length `39`, `sha256:54c1a8a67e57...5cfbe997` (already redacted in `HEAD`).
  - `110b899711ca68ca94cc75a256fc5f410f412431` (`apps/dfarm-super-admin/.env.example:23`) — length `39`, `sha256:54c1a8a67e57...5cfbe997` (already replaced by placeholder in `HEAD`).
- **Consumer & Documented API/HTTP-Referrer Configuration:**
  - `apps/dfarm-super-admin/vite.config.ts` (lines 28–36) reads `VITE_GOOGLE_MAPS_API_KEY` from local/Cloudflare env at Vite build time (`JSON.stringify(env.VITE_GOOGLE_MAPS_API_KEY || '')`).
  - `apps/dfarm-super-admin/src/features/dairies/DairyLocationPicker.tsx` (lines 74–77) uses `@googlemaps/js-api-loader` (`Maps JavaScript API`, `Places API`, `Geocoding API`) with graceful manual coordinate fallback if missing or referrer-blocked.
  - `docs/super-admin/MAP_API_CONFIGURATION.md` specifies API restrictions limited to **Maps JavaScript API**, **Places API**, and **Geocoding API**, and HTTP-referrer restrictions (`http://localhost:5173/*`, `http://localhost:4173/*`, `https://admin.dfarm.com/*`, `https://staging-admin.dfarm.com/*` — plus Cloudflare Pages production domain `https://dfarm-super-admin.pages.dev/*` if hosted there).
- **GCP Restriction Inspection Blocker:** `gcloud` CLI is not installed on this workstation, no GCP project ID or service credentials exist in the repository, and `.env` files are strictly off-limits. **Owner Verification Required:** Confirm in Google Cloud Console (`APIs & Services > Credentials`) that the retained key has **API restrictions** locked solely to those 3 APIs and **HTTP referrer restrictions** locked strictly to authorized DFarm domains and local dev ports.

---

## 3. Dairy Activation Tokens (`DF-SAN-2813`) — Fingerprint Inventory, Schema & Revocation Verification

### 3.1 Masked Token Fingerprint Inventory (Computed In-Memory)

Scanning every blob across all repository commits (raw UTF-8, uppercase hex, UTF-8 Base64, and decoded-bytes Base64) established that all `3` Gitleaks findings and all `9` matching historical blobs contain **one distinct 64-character hexadecimal token** (originally embedded as a prototype fallback for dairy code `DF-SAN-2813`):

| Fingerprint ID | Masked SHA-256 Digest | Pre-Rewrite Historical Blobs & Locations | Status in `HEAD` |
|---|---|---|---|
| `DF-SAN-2813-T1` | `sha256:c1fef8d79442...361c8a16` *(SHA-256 of UTF-8 64-hex token)* | `74f2596c` (and descendants through `8eba954` / `017a6ae`): `DairyActivationModal.tsx:85` (`fallbackToken`), `mockBackend.ts:1088,1099,1100`, `activationFlow.test.ts`, `dairyManagement.test.ts` (`9` blobs total) | **Removed from `HEAD`** (`mockBackend.ts` deleted in `20d4029`; `DairyActivationModal.tsx` fail-closed) |

### 3.2 Database Schema & Application Revocation Logic Inspected

- **Schema ([029_dairy_admin_activation_tokens.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/029_dairy_admin_activation_tokens.sql)):**
  - `dairy_admin_invitations` stores `token_hash VARCHAR(64) NOT NULL` (never plaintext tokens), `status CHECK (status IN ('PENDING', 'DELIVERED', 'CONSUMED', 'EXPIRED', 'REVOKED'))`, `expires_at` (`NOW() + INTERVAL '48 hours'`), `consumed_at`, `revoked_at`, and `revoked_reason`.
- **Application Validation & Replay Protection ([dairies.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/dairies.routes.ts)):**
  - `sha256Hex(raw)` (lines 113–115) hashes incoming tokens using `SHA-256` hex.
  - `findInvitationByToken` (lines 137–188) queries `WHERE i.token_hash = $1`.
  - `getInvitationStateFailure` (lines 190–226) rejects `CONSUMED` (`ALREADY_CONSUMED`), `REVOKED` (`INVITATION_REVOKED`), `EXPIRED`/past-`expiresAt` (`INVITATION_EXPIRED`), and any non-`PENDING`/`DELIVERED` state (`INVALID_INVITATION_STATE`).
  - `POST /api/v1/dairies/invitations/activate` (lines 509–562) performs an atomic `UPDATE dairy_admin_invitations SET status = 'CONSUMED', consumed_at = NOW() WHERE ... AND status IN ('PENDING', 'DELIVERED') AND expires_at > NOW()` inside `db.withTransaction(...)`, preventing replay/reuse.
  - `POST /api/v1/dairies/invitations/resend` (lines 686–701) atomically revokes prior `PENDING`/`DELIVERED` invitations (`status = 'REVOKED', revoked_at = NOW(), revoked_reason = 'Replaced by fresh invitation resend'`).

### 3.3 Disposable PostgreSQL 17 Verification of Revocation & Replay Rejection

Because `.env` files are strictly off-limits (`Env DATABASE_URL set: False`) and production DB credentials are unavailable in this session, a dedicated **ephemeral PostgreSQL 17 verification** was executed against `dfarm-pg17-verify` (`postgres:17-alpine`, `127.0.0.1:55432`) using [revoke-exposed-activation-tokens.mjs](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/revoke-exposed-activation-tokens.mjs):

1. Applied full `CONTROL_PLANE_MIGRATIONS` (`18` migrations including `029_dairy_admin_activation_tokens.sql`) to an isolated disposable database.
2. Seeded Dairy A (`DF-SAN-2813`) with a `PENDING` invitation matching `sha256:c1fef8d79442...361c8a16`, plus Dairy B (`DF-REL-9999`) with an unrelated `PENDING` invitation.
3. **`--dry-run` Verified:** Returned `matchedCount: 1, activeCount: 1, totalInvitationsInDb: 2` targeting strictly `DF-SAN-2813` (`sha256:c1fef8d79442...361c8a16`).
4. **`--execute` Verified (Transactional):** Updated ONLY the targeted `PENDING` invitation in a single `BEGIN ... COMMIT` transaction to `status = 'REVOKED'` with `revoked_at` and `revoked_reason` populated (`revokedCount: 1`). Unrelated Dairy B remained `PENDING` (`revoked_at = null`).
5. **Real Express Endpoint Rejection & Replay Prevention Verified (`PG17_REVOCATION_E2E_VERIFIED`, Exit `0`):**
   - `GET /api/v1/dairies/invitations/validate?token=...` -> HTTP `400`, `code: "INVITATION_REVOKED"`
   - `POST /api/v1/dairies/invitations/otp/request` -> HTTP `400`, `code: "INVITATION_REVOKED"`
   - `POST /api/v1/dairies/invitations/activate` (attempt 1) -> HTTP `400`, `code: "INVITATION_REVOKED"`
   - `POST /api/v1/dairies/invitations/activate` (replay attempt 2) -> HTTP `400`, `code: "INVITATION_REVOKED"`
   - Unrelated Dairy B `GET /api/v1/dairies/invitations/validate` -> HTTP `200`, `code: "VALID"`
6. Ephemeral test database was cleanly dropped afterward.

### 3.4 Production Database Blocker & Owner-Executable Procedure

- **Exact Production Blocker:** Production `DATABASE_URL` / `DIRECT_URL` is not present in shell environment and `.env` files were strictly not accessed per security rules. Therefore, **production DB state (`ACTIVE` vs `CONSUMED`/`EXPIRED`/`REVOKED`/absent) has NOT been mutated or verified on live production yet.**
- **Owner-Executable Production Commands (Run in Secure Production Shell with `DIRECT_URL` / `DATABASE_URL` Set):**
  ```powershell
  # 1. Masked Dry-Run Inventory (read-only, prints masked fingerprints & counts only)
  node scripts/revoke-exposed-activation-tokens.mjs --dry-run

  # 2. If activeCount > 0, execute transactional revocation (touches ONLY matching SHA-256 hash & preserves audit history)
  node scripts/revoke-exposed-activation-tokens.mjs --execute

  # 3. Re-run dry-run to confirm activeCount === 0
  node scripts/revoke-exposed-activation-tokens.mjs --dry-run
  ```

---

## 4. Chrome CDP Browser Artifacts — Inspection, Cleanup & Session Revocation Checklist

### 4.1 Historical Path & Relocation Audit

- **Git History Paths Found:** `1,931` historical paths under `.temp/` across `3` commits (`45aa5ae4` adding `.temp/emulator_screen.png`, `5cca96c4` adding `.temp/android_runtime_screen.png`, and `e638850f` adding `1,805` files under `.temp/chrome-cdp/` — merged via `d3d21891`).
- **Relocated Copy Check:** Cross-checked blob OIDs of `Preferences`, `Secure Preferences`, `Network/Cookies`, `History`, `Cache_Data/f_000003`, `Login Data`, and `Login Data For Account` against all paths in all commits (`rev-list --objects --all`). Confirmed **zero** relocated or renamed copies exist outside `.temp/`.
- **Gitleaks Hits (`11` total in `e638850f`):**
  - `1x` `.temp/chrome-cdp/Default/Cache/Cache_Data/f_000003:943` (`wsToken`)
  - `1x` `.temp/chrome-cdp/Default/Preferences:1` (`ime_ohttp_key`)
  - `2x` `.temp/chrome-cdp/Default/Secure Preferences:1` (`_recovery_token` & extension metadata)
  - `4x` `.temp/chrome-cdp/Default/Extensions/efaidnbmnnnibpcajpcglclefindmkaj/26.11.1.0_0/...` (Adobe Acrobat Chrome extension)
  - `3x` `.temp/chrome-cdp/Default/Extensions/fheoggkfdfchfphceeifdbepaooicaho/8.2.0.1650_0/background.js:23` (McAfee WebAdvisor extension)

### 4.2 Metadata & Service Hostname Inspection (Zero Cookies/Tokens Exposed)

| SQLite / Profile Store (`e638850f` & Local `.temp/chrome-cdp`) | Observed Record Counts / State | Observed Service Hostnames / Origins |
|---|---|---|
| `Default/Network/Cookies` | `0` rows (`cookies` table empty in both `e638850f` and local) | None (`[]`) |
| `Default/Login Data` & `Login Data For Account` | `0` saved passwords (`logins` table empty) | None (`[]`) |
| `Default/Web Data` & `Account Web Data` | `0` rows in `credit_cards`, `autofill`, `token_service` | `gemini.google` string reference in `Web Data` metadata |
| `Local State` (`profile.info_cache.Default`) | `gaia_id_present=False`, `user_name_present=False`, `is_consented_primary_account=False` | Unlinked Chrome profile `"Your Chrome"` |
| `Default/History` (`urls`) | `1` distinct hostname in both `e638850f` and local | `localhost` |
| `Default/Local Storage/leveldb` (local workspace) | `2` files in `e638850f`; local extracted origins | `localhost:5175` (local Vite dev server) |
| `Default/shared_proto_db` | `4` files in `e638850f`; local extracted host | `optimizationguide-pa.googleapis.com` |
| `Default/Preferences`, `Secure Preferences`, `Network Persistent State`, `Sync Data`, `ScriptCache`, `Cache_Data` | Contains Chrome OHTTP/recovery metadata (`Preferences`/`Secure Preferences`), `wsToken` in `Cache_Data/f_000003`, `GCM Store` (`3` files), `IndexedDB` (`4` files), `Session Storage` (`2` files), plus `9` extensions (incl. Adobe Acrobat & McAfee WebAdvisor whose bundled scripts reference `mail.google.com`, `gemini.google.com`, `accounts.google.com`, `github.com`, `cloudflare`, `adobe.com`, `mcafee.com`) | Historical non-extension matches: `accounts.google`, `mail.google`, `gemini.google`, `github` (in `Cache_Data`); Local non-extension matches also include `dash.cloudflare.com`, `github.com`, `gist.github.com` |

### 4.3 Local Cleanup & Process Check

- **Running Process Verification:** Checked all running `chrome.exe` processes via WMI (`Win32_Process`) — all active Chrome instances use `C:\Users\panka\AppData\Local\Google\Chrome\User Data` (`Profile 2`), and **zero** processes use `.temp/chrome-cdp/`.
- **Encrypted Forensic Preservation:** Created AES-256-GCM encrypted archive `dfarm-temp-forensic.tar.gz.enc` (`SHA-256: 58b81751bb7f9ca6099bb1365bd96f3114855195182a356662daf3633e05c579`, DPAPI-wrapped key) inside `C:\Users\panka\.dfarm-secure-backups\2026-12-01` prior to workspace cleanup.
- **Local Removal & `.gitignore` Protection:** Removed `c:\Users\panka\.gemini\antigravity\worktrees\DFarm\dfarm_customer_app_init\.temp\chrome-cdp` cleanly while preserving the user's personal Chrome profile and all `.env*` files. Confirmed `.gitignore` lines `140`–`166` (`**/.temp/`, `**/chrome-cdp/`, `**/Default/Network/Cookies*`, etc.) actively ignore browser/CDP artifacts (`git check-ignore -v` verified).

### 4.4 Service-by-Service Session Revocation Checklist (Owner Action Status)

Because automated third-party OAuth/cloud account credentials are not stored in the repository (and personal Chrome sessions cannot be programmatically revoked without user sign-in), external session revocation status is **OWNER ACTION REQUIRED** where any account was signed into the automation browser:

| Service / Hostname Observed | Source Artifact | Risk Assessment | Official Session Revocation Mechanism & Status |
|---|---|---|---|
| **Google Accounts / Gmail / Gemini** (`accounts.google.com`, `mail.google.com`, `gemini.google.com`) | `Preferences`, `Secure Preferences`, `Network Persistent State`, `Sync Data/LevelDB`, `ScriptCache`, `Web Data` (`gaia_id_present=False`, `Cookies=0`) | Low-to-Moderate (profile metadata & Chrome sync/GCM state exposed even though `Cookies` & `Login Data` had `0` rows) | **MANUAL OWNER ACTION REQUIRED:** Visit `https://myaccount.google.com/device-activity` -> review unrecognized/automation Chrome sessions -> **Sign out**; check `https://myaccount.google.com/permissions` for third-party app tokens. |
| **GitHub** (`github.com`, `gist.github.com`) | `Cache_Data/f_00000{4,8,9,b,14}` (`Cookies=0`, `Login Data=0`) | Low (cached public/browsing fetches; `Cookies=0`, `gh` CLI unauthenticated) | **MANUAL OWNER ACTION RECOMMENDED:** Review `https://github.com/settings/sessions` and revoke any unknown web sessions. |
| **Cloudflare Dashboard** (`dash.cloudflare.com`) | Local non-cache CDP metadata (`Cookies=0`; not in `e638850f` `Cookies`) | Low (local-only reference, never committed in `Cookies`) | **MANUAL OWNER ACTION (PRECAUTIONARY):** Review `https://dash.cloudflare.com/profile/sessions` if the automation browser ever accessed Cloudflare. |
| **DFarm Local Dev / App Origins** (`localhost`, `localhost:5175`) | `History`, local `Local Storage/leveldb` | Low (local dev server only; no production tokens stored in `e638850f`) | **LOW RISK / NO ACTION NEEDED** unless production backend URLs shared JWT signing keys with local dev (`JWT_SECRET` rotation recommended separately if reused). |
| **Adobe Acrobat & McAfee WebAdvisor Extensions** (`adobe.com`, `mcafee.com`, `efaidnbmnnnibpcajpcglclefindmkaj`, `fheoggkfdfchfphceeifdbepaooicaho`) | Bundled Chrome extension scripts + `Secure Preferences` | Low (extension package assets & local telemetry IDs; `Cookies=0`) | **NO SESSION ACTION REQUIRED** unless an Adobe/McAfee account was manually signed into the automation profile. |
