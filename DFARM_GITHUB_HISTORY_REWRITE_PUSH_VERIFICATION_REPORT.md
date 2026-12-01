# DFarm — GitHub History Rewrite Push & Gitleaks CI Verification Report

- **Repository:** `Swiftify0099/DFarm` (`https://github.com/Swiftify0099/DFarm.git`, `visibility=public`, `default_branch=main`)
- **Primary Integration Branch:** `fix/cloudflare-pages-production-deploy`
- **Target Release Branch:** `main`
- **Clean Rewritten Bare Mirror:** `C:\Users\panka\dfarm-history-cleanup-work\dfarm-clean-mirror.git`
- **Clean Verification Checkout:** `C:\Users\panka\dfarm-history-cleanup-work\dfarm-clean-verify`
- **Encrypted Backup Directory:** `C:\Users\panka\.dfarm-secure-backups\2026-12-01`
- **Report Timestamp:** `2026-12-01T23:20:00+05:30`
- **Remote Push Execution Status:** **NOT EXECUTED** *(stopped at Mandatory Phase 7 Owner Approval Gate)*

---

## Final Status

### **`READY FOR OWNER-APPROVED REMOTE HISTORY REWRITE`**

All Phase 1–6 verification checks passed against the clean rewritten mirror (`6e07dabd96e92187c67e6a777989578672ff9e85`) and refreshed live `origin` remote SHAs (`af5252e7448df0ea638ab81ea5888319c0078b78` reconciled). No remote `--force-with-lease` push has been executed yet. Execution is **strictly waiting for explicit owner approval**, followed by post-push GitHub Actions verification (Phase 9), GitHub Support PR cache removal (`#1`–`#8`), pre-existing monorepo CI workflow fixes, and final single PR review into `main` (Phase 10).

---

## 1. Owner Decisions Verification

| Owner Decision | Verification Result | Evidence |
|---|---|---|
| **Google Maps API Keys (Owner Decision A)** | **Preserved intact** | Both historical Google Maps blobs (`110b8997` -> `1251e2fe7254db1972e746d1991b36a73790bf86` in `apps/dfarm-super-admin/.env.example:23`, blob `35c530fcfdbacae9ef33e514de62b223f66e085f`; and `c3b1a249` -> `b54b0c19907a2c3eee9126acc04e80d86c9ef0dc` in `docs/cleanup/EXTERNAL_INTEGRATION_VERIFICATION.md:47`, blob `e99a81304a24ad9cf55029a21ba5fd372eee640a`) are **byte-for-byte identical** in rewritten history. Application integration in [vite.config.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/vite.config.ts) and [DairyLocationPicker.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/features/dairies/DairyLocationPicker.tsx) is untouched. Only their **2 exact fingerprints** are allowlisted in rewritten `.gitleaksignore`; zero broad Google Maps exclusions were created. |
| **Activation Tokens (`DF-SAN-2813`)** | **Purged from rewritten history; app hashing intact; production DB read-only forensic report added** | All exposed `DF-SAN-2813` token material is absent from `dfarm-clean-mirror.git` (`0` Gitleaks hits; `0` SHA-256 matches across all `6,464` blobs `< 2 MB`; `DairyActivationModal.tsx:85` replaced with `placeholder_df_san_2813_offline_mock_activation_token`). Backend `sha256Hex`, `findInvitationByToken`, and `INVITATION_REVOKED` checks in [dairies.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/dairies.routes.ts) remain intact. Note on production DB: `.env` was not read in this verification session and `--execute` was NOT run; earlier dry-run returned `matchedCount=0`, and [DFARM_PRODUCTION_TOKEN_ZERO_MATCH_INVESTIGATION.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_PRODUCTION_TOKEN_ZERO_MATCH_INVESTIGATION.md) (`2026-12-01`) documents a read-only forensic check of `fec***sqg.supabase.co` showing `DF-SAN-2813` was never present in production (`0` matches, `0` active rows, `1` `CONSUMED`, `4` unrelated `EXPIRED` rows preserved). |
| **Chrome CDP Artifacts (`.temp/chrome-cdp/`)** | **Purged from rewritten history; normal Chrome profile untouched** | `0` `.temp/` or `chrome-cdp` paths exist anywhere in `dfarm-clean-mirror.git` (`0` tracked files in `6e07dabd`, `0` Gitleaks findings). Local `.temp/chrome-cdp` was previously removed after encrypted backup; user's personal Chrome profile (`C:\Users\panka\AppData\Local\Google\Chrome\User Data`) was not modified or deleted. |

---

## 2. Phase 1 — Failed GitHub Workflow Verification

Inspected GitHub Actions workflow run [46700878149](https://github.com/Swiftify0099/DFarm/actions/runs/46700878149) and job [142833733204](https://github.com/Swiftify0099/DFarm/actions/runs/46700878149/job/142833733204) via GitHub REST API (`/repos/Swiftify0099/DFarm/actions/runs/46700878149` and `/jobs`):

- **Workflow Name:** `Secret Scanning (Gitleaks)` ([.github/workflows/secret-scan.yml](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/.github/workflows/secret-scan.yml)), Run `#34`, Event: `push`
- **Branch & Commit:** `fix/cloudflare-pages-production-deploy` at SHA `af5252e7448df0ea638ab81ea5888319c0078b78` (`2026-12-01T17:14:54Z` to `2026-12-01T17:16:10Z`)
- **Conclusion:** `failure`
  - Step 1 (`Set up job`): `success`
  - Step 2 (`Checkout repository with full history`, `fetch-depth: 0`): `success`
  - Step 3 (`Install and run Gitleaks`, v`8.21.2`, `--config .gitleaks.toml --verbose --redact`): `failure` (previously observed: `67` commits scanned, `16` findings, exit code `1`; note raw job logs API returned `403 Forbidden` without `gh` auth)
  - Step 4 (`Guard against tracked browser profile or temp artifacts`): `skipped`
- **Root Cause Confirmed — Scanned Old Pre-Rewrite History:**
  - Commit `af5252e7448df0ea638ab81ea5888319c0078b78` (`2026-12-01 22:44:42 +0530`) was committed **on top of the unrewritten pre-rewrite branch** (`17c65c61e073ffc779645c9f07613d7b771fff92`, `79` total commits / `67` non-merge commits) and pushed to `origin` after `dfarm-clean-mirror.git` (`6e07dabd`) had already been created (`22:37:37 +0530`).
  - Therefore, run `46700878149` scanned the **old pre-rewrite history** with the pre-rewrite `.gitleaksignore` (which intentionally left `2` Google Maps + `3` `DF-SAN-2813` activation token + `11` `.temp/chrome-cdp/` = `16` findings unignored).
  - **Blob-for-Blob Reconciliation (`af5252e7` vs `6e07dabd`):** All `6` files added in `af5252e7` (`DFARM_ALL_BRANCH_FEATURE_COVERAGE_REPORT.md`, `DFARM_EXPOSED_TOKEN_AND_CDP_REVOCATION_REPORT.md`, `DFARM_FINAL_MAIN_PR_READINESS_REPORT.md`, `DFARM_GIT_HISTORY_CLEANUP_FINAL_REPORT.md`, `DFARM_MAIN_FEATURE_COMPLETENESS_MATRIX.md`, `scripts/revoke-exposed-activation-tokens.mjs`) have **100% identical Git blob SHA-1 hashes** inside `6e07dabd96e92187c67e6a777989578672ff9e85`. The **sole tree difference** between `af5252e7` (`blob aa3d2f73...`) and `6e07dabd` (`blob ca392f39...`) is `.gitleaksignore` (updated in `6e07dabd` to rewritten SHAs plus the 2 owner-approved Google Maps fingerprints).
  - The failed workflow was **not** rerun against the unrewritten remote branch.

*(Concurrent runs on `af5252e7`: PG17 workflows `RESTART-03` [46700877839], `RESTART-04` [46700877668], `RESTART-05` [46700877669], `RESTART-09` [46700878007], and `RESTART-10` [46700877929] all completed `success`; `DFarm Monorepo Frontend, Offline & Database CI Gates` [46700877670] completed `cancelled`, whereas prior run [46676070106] on `17c65c61` failed `frontend-apps-ci` and `backend-offline-regressions` due to 3 pre-existing workflow configuration issues documented in Section 7.)*

---

## 3. Phase 2 — Clean Rewritten Mirror & Backup Verification

### 3.1 Mirror Integrity (`C:\Users\panka\dfarm-history-cleanup-work\dfarm-clean-mirror.git`)

| Verification Check | Result |
|---|---|
| Bare mirror validity (`core.bare=true`) | **PASS** |
| `git fsck --full --no-dangling` | **PASS** (Exit `0`, zero corrupt/missing/dangling objects) |
| Ref inventory (`git for-each-ref`) | **PASS** — exactly `6` `refs/heads/*` refs only; `0` `refs/pull/*`, `0` `refs/tags/*`, `0` `refs/remotes/*`, `0` unexpected refs |
| `fix/cloudflare-pages-production-deploy` head | `6e07dabd96e92187c67e6a777989578672ff9e85` (`78` total commits / `66` non-merge commits; empty `.temp`-only commit `45aa5ae4` pruned cleanly; `8bb71cde` -> `6e07dabd` has all remediation/report commits) |
| `main` head | `8397250cb14eb14b9f5b00cade74b94cddd1527c` (`git merge-base --is-ancestor 8397250c 6e07dabd` = Exit `0`) |
| Logical merge `25025af` preservation | Preserved as `f4be2bdaa34c700f3a1fabf5a33f75d4a77662c1` with parents `51818e84e57b9a4dab1f36272d4516e64ba84f25` (`fix` side) and `8397250cb14eb14b9f5b00cade74b94cddd1527c` (`main` side) |
| `.temp/` / `chrome-cdp` path scan across all mirror commits | **`0` paths** (`0` tracked in `6e07dabd`, `0` in `rev-list --all`) |
| `DF-SAN-2813` SHA-256 blob scan across all `6,464` blobs (`< 2 MB`) | **`0` matches** (remaining `5` blobs `>= 2 MB` are `.wasm` / `.onnx` face-AI models) |
| Non-`.temp/` tree diff on `main`, `feature`, `dfarm_customer_app_init` | Strictly confined to the 4 `DF-SAN-2813` redacted files (`DairyActivationModal.tsx`, `mockBackend.ts`, `activationFlow.test.ts`, `dairyManagement.test.ts`); `stabilization/dfarm-two-app-stability` (`treeMatch=True`) and `dfarm_customer_mobile_app` (`treeMatch=True`) unchanged |

### 3.2 Gitleaks `v8.21.2` Verification Breakdown (`zricethezav/gitleaks:v8.21.2`)

| Scan Mode | Target & Command | Commits Scanned | Finding Count | Exit Code | Breakdown |
|---|---|---:|---:|---:|---|
| **Exact GitHub Actions CI Config (`HEAD`)** | `dfarm-clean-verify` (`6e07dabd`) with `--config .gitleaks.toml --verbose --redact` | **67** | **0** | **0** | `0` unapproved active findings; `29` `.gitleaksignore` + `22` `.gitleaks.toml` allowlisted cleanly |
| **Exact GitHub Actions CI Config (`--all`)** | `dfarm-clean-mirror.git` with `--config .gitleaks.toml --log-opts="--all" --verbose --redact` | **67** | **0** | **0** | `0` unapproved active findings across all 6 branches |
| **Raw Default-Rules Scan (No `.gitleaks.toml` Allowlist, No `.gitleaksignore`)** | `dfarm-clean-mirror.git` with `default_only.toml --ignore-gitleaks-allow --log-opts="--all" --redact` | **67** | **51** | `1` *(expected raw)* | - **2** owner-approved Google Maps (`1251e2fe` `.env.example:23`, `b54b0c19` `EXTERNAL_INTEGRATION_VERIFICATION.md:47`)<br>- **27** remediated synthetic test/doc baselines in `.gitleaksignore` (all `29` `.gitleaksignore` commit SHAs validated in clean mirror)<br>- **22** narrow non-secret allowlist hits covered by `.gitleaks.toml`<br>- **0** `DF-SAN-2813` activation-token findings<br>- **0** `.temp/chrome-cdp/` findings<br>- **0** other unapproved active findings |

### 3.3 Backup Integrity Verification (`C:\Users\panka\.dfarm-secure-backups\2026-12-01`)

- Directory ACL (`icacls`): restricted strictly to `PANKAJ-PC\panka:(OI)(CI)(F)`.
- All `9` artifacts in `backup-hashes.sha256` passed live `Get-FileHash -Algorithm SHA256` verification (`dfarm-origin-complete.bundle.enc`, `dfarm-local-complete.bundle.enc`, `dfarm-temp-forensic.tar.gz.enc`, `backup-aes256.key.dpapi`, `backup-manifest.json`, and all 4 pre-rewrite ref/PR/worktree logs).
- *Timing Note:* The encrypted `dfarm-origin-complete.bundle.enc` was captured at `21:16` (when `origin/fix/cloudflare-pages-production-deploy` was at `17c65c61`), prior to `af5252e7` (`22:44:42`). Every file added in `af5252e7` is identically present in `6e07dabd`, and `backup-hashes.sha256` remains intact.

---

## 4. Phase 3 & 4 — Refreshed Live Remote Inventory & Branch Mapping

Freshly retrieved via `git ls-remote origin` and `https://api.github.com/repos/Swiftify0099/DFarm/branches` and `/pulls`:

### 4.1 Writable Branch Mapping (`6` Remote Branches)

| Branch | Current Live Remote SHA (Lease) | New Rewritten SHA (Clean Mirror) | Tree / Lease Verification | Decision |
|---|---|---|---|---|
| `main` | `d62ba16eb4f8a65f158c089d42e3e78a5d984d50` | `8397250cb14eb14b9f5b00cade74b94cddd1527c` | Fresh live SHA verified; only `.temp/` and `DF-SAN-2813` removed | **PUSH (`--force-with-lease`)** |
| `fix/cloudflare-pages-production-deploy` | `af5252e7448df0ea638ab81ea5888319c0078b78` *(updated from stale `17c65c61`)* | `6e07dabd96e92187c67e6a777989578672ff9e85` | Fresh live SHA reconciled (`6/6` added files identical; only `.gitleaksignore` updated + clean history) | **PUSH (`--force-with-lease`)** |
| `stabilization/dfarm-two-app-stability` | `f6faf199c4f47c9ebf0d237c4b3cdd495de02170` | `3b754bd5c89b0ac53162cbe0215d459f0375ff38` | `treeMatch=True` (`4b5d2f32...`); clean ancestor graph | **PUSH (`--force-with-lease`)** |
| `feature/cloudflare-pages-deployment` | `9cd42bc9a43d55e8772af9edd121d8dbb64b05e3` | `a9120c5d80b4ef7ebb935c439163e14109acae45` | Fresh live SHA verified; only `.temp/` and `DF-SAN-2813` removed | **PUSH (`--force-with-lease`)** |
| `dfarm_customer_app_init` | `e638850f196b758736237b9119a40ee977586a39` | `34cf72cf6f78e350b9e0297b26552ccdf2801dae` | Fresh live SHA verified; `.temp/` and `DF-SAN-2813` removed | **PUSH (`--force-with-lease`)** |
| `dfarm_customer_mobile_app` | `6a3b890c619eced44c8f0b2242222737783aff7a` | `6a3b890c619eced44c8f0b2242222737783aff7a` | Unaffected (`treeMatch=True`, SHA unchanged) | **DO NOT PUSH** |

### 4.2 Tags & Pull Request Inventory

- **Tags:** `0` remote tags (`git ls-remote --tags origin` empty), `0` local tags.
- **Open PRs:** `0` open PRs.
- **Closed PRs (`#1`–`#8`, merged into `main` on `2026-11-21`):**
  - `refs/pull/1/head` (`5cca96c4a614e264fca777ec4153b0486a4d4f9a`), `refs/pull/2/head` (`cbeb426c4b88032637275d535ec2e99c2d4364b8`), `refs/pull/3/head` (`7fb85d497c8b0afe637a6e120d4898aa271a52cc`), `refs/pull/4/head` (`66ee7d3b975e1c24ebe6e5955827a371923f0c93`), `refs/pull/5/head` (`b2cdd08f8be9d9c02fbe1d4d81cf5971a4bbe0db`), `refs/pull/6/head` (`9cd42bc9a43d55e8772af9edd121d8dbb64b05e3`), `refs/pull/7/head` (`3fff970b372dcae74ddafd2bc3e60614142762de`), `refs/pull/8/head` (`53d23448b5cd835e22d32b420a74f509b889c608`).
  - **Action:** Do **not** push `refs/pull/*`. Request GitHub Support removal of cached objects and views for PRs `#1`–`#8` immediately after the authorized force-push.

---

## 5. Phase 5 — GitHub Branch Protection & Rulesets

- **Branch Protection (`GET /repos/Swiftify0099/DFarm/branches/<branch>`):** `"protected": false` across all `6` branches (`main`, `fix/cloudflare-pages-production-deploy`, `stabilization/dfarm-two-app-stability`, `feature/cloudflare-pages-deployment`, `dfarm_customer_app_init`, `dfarm_customer_mobile_app`).
- **Repository Rulesets (`GET /repos/Swiftify0099/DFarm/rulesets` & `/rules/branches/*`):** `HTTP 200 OK`, empty `[]` — zero rulesets or branch rules active.
- **Auth Visibility Note:** `gh auth status` is currently unauthenticated (`You are not logged into any GitHub hosts`), so `/branches/<branch>/protection` returned `401 Unauthorized` unauthenticated; however, GitHub's `/branches/<branch>` `protected: false` and `/rulesets: []` confirm no protection rules block an authorized push. Git push authentication is backed by Windows Credential Manager (`LegacyGeneric:target=git:https://github.com`).

---

## 6. Phase 6 — Exact `--force-with-lease` Push Commands (NOT EXECUTED)

**Execution Status:** **NOT EXECUTED** (awaiting explicit owner authorization).

Because `git-filter-repo` intentionally removed `origin` from `dfarm-clean-mirror.git`, the exact Phase 8 commands run from `C:\Users\panka\dfarm-history-cleanup-work\dfarm-clean-mirror.git` after adding `origin` (never using `--force`, `--mirror`, `--all`, or wildcard refspecs):

```powershell
Set-Location C:\Users\panka\dfarm-history-cleanup-work\dfarm-clean-mirror.git

# Ensure origin remote exists in bare mirror (removed by git-filter-repo)
if (-not (git remote | Where-Object { $_ -eq 'origin' })) {
  git remote add origin https://github.com/Swiftify0099/DFarm.git
}

# Re-verify remote SHAs have not changed right before executing
git ls-remote origin refs/heads/main refs/heads/fix/cloudflare-pages-production-deploy refs/heads/stabilization/dfarm-two-app-stability refs/heads/feature/cloudflare-pages-deployment refs/heads/dfarm_customer_app_init

# 1. main
$mainLease = "d62ba16eb4f8a65f158c089d42e3e78a5d984d50"
git push origin --force-with-lease="main:$mainLease" refs/heads/main:refs/heads/main

# 2. fix/cloudflare-pages-production-deploy
$fixLease = "af5252e7448df0ea638ab81ea5888319c0078b78"
git push origin --force-with-lease="fix/cloudflare-pages-production-deploy:$fixLease" refs/heads/fix/cloudflare-pages-production-deploy:refs/heads/fix/cloudflare-pages-production-deploy

# 3. stabilization/dfarm-two-app-stability
$stabLease = "f6faf199c4f47c9ebf0d237c4b3cdd495de02170"
git push origin --force-with-lease="stabilization/dfarm-two-app-stability:$stabLease" refs/heads/stabilization/dfarm-two-app-stability:refs/heads/stabilization/dfarm-two-app-stability

# 4. feature/cloudflare-pages-deployment
$featLease = "9cd42bc9a43d55e8772af9edd121d8dbb64b05e3"
git push origin --force-with-lease="feature/cloudflare-pages-deployment:$featLease" refs/heads/feature/cloudflare-pages-deployment:refs/heads/feature/cloudflare-pages-deployment

# 5. dfarm_customer_app_init
$initLease = "e638850f196b758736237b9119a40ee977586a39"
git push origin --force-with-lease="dfarm_customer_app_init:$initLease" refs/heads/dfarm_customer_app_init:refs/heads/dfarm_customer_app_init
```

---

## 7. Expected GitHub Actions Impact, Post-Push Gate Status & Remaining Blockers

### Expected GitHub Actions Impact Upon Pushing `6e07dabd`

1. **`Secret Scanning (Gitleaks)` (`.github/workflows/secret-scan.yml`):** Expected to trigger on `push` to `main` and `fix/cloudflare-pages-production-deploy` and **PASS (`0` leaks, exit `0`)**, including passing step 4 (`Guard against tracked browser profile or temp artifacts`).
2. **PostgreSQL 17 RESTART Gates (`RESTART-03`, `RESTART-04`, `RESTART-05`, `RESTART-09`, `RESTART-10`):** Expected to **PASS** (already succeeded on `af5252e7`, and `6e07dabd` has identical workflow/application/test code).
3. **`DFarm Monorepo Frontend, Offline & Database CI Gates` (`.github/workflows/dfarm-ci-monorepo-gates.yml`):** Contains **3 pre-existing workflow configuration issues** (unchanged between `af5252e7` and `6e07dabd`, which caused prior run [46676070106](https://github.com/Swiftify0099/DFarm/actions/runs/46676070106) to fail `frontend-apps-ci` and `backend-offline-regressions`):
   - Line 31 sets `VITE_GOOGLE_MAPS_API_KEY: ""`, causing `apps/dfarm-super-admin` `dairyLocationPicker.test.tsx` to fail (`49/50`) without a synthetic test placeholder.
   - Lines 88–89 run `npm test --workspace=apps/dfarm-collection-app` before `npm run build`, causing `pwa-manifest-sw.test.ts` to fail (`4/163`) until `dist/` exists.
   - Lines 104–112 omit `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` placeholders, causing `clean-architecture.test.js` (`1/17`) to fail (`219/220`).

### Tracking Checklist & Status

- **New GitHub Gitleaks Run URL & Outcome:** **Pending** — not yet triggered because remote history rewrite push is awaiting owner authorization (Phase 7 gate).
- **GitHub Support Cache Purge Request (PRs `#1`–`#8`):** **Pending** — must be submitted after Phase 8 remote force-push completes.
- **Remaining Blockers Before Final Single PR Merge into `main` (Phase 10):**
  1. Explicit owner authorization to execute the 5 `--force-with-lease` pushes (Phase 8), followed by Phase 9 verification of the live GitHub Gitleaks CI run.
  2. GitHub Support submission to purge cached objects/views for closed PRs `#1`–`#8`.
  3. Owner confirmation/sign-off on [DFARM_PRODUCTION_TOKEN_ZERO_MATCH_INVESTIGATION.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_PRODUCTION_TOKEN_ZERO_MATCH_INVESTIGATION.md) (`0` matches in `fec***sqg.supabase.co`; `--execute` not required), plus manual GCP Console Google Maps API/referrer restriction verification and Google/GitHub/Cloudflare session review for `.temp/chrome-cdp/`.
  4. Fixing the 3 pre-existing `.github/workflows/dfarm-ci-monorepo-gates.yml` config issues in a clean post-rewrite commit on `fix/cloudflare-pages-production-deploy` (plus carrying over `DFARM_PRODUCTION_TOKEN_ZERO_MATCH_INVESTIGATION.md` and this verification report with parameterized lease variables in Section 6 so `cloudflare-api-key` is not triggered without needing `.gitleaks.toml` suppression). Note tracked legacy `REQ-14` `services/backend/src/modules/employees/*` remains documented in [DFARM_ALL_BRANCH_FEATURE_COVERAGE_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_ALL_BRANCH_FEATURE_COVERAGE_REPORT.md).
- **Final Single-PR Readiness:** Rewritten `fix/cloudflare-pages-production-deploy` (`6e07dabd`) preserves full feature completeness (`4` apps, `3` shared packages, `52` SQL migrations, PG17/backend verification) and clean history, and is **READY FOR OWNER-APPROVED REMOTE HISTORY REWRITE** (not yet ready to merge into `main` until Phases 8–10 clear).
