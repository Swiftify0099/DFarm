# DFarm Gitleaks Security Root Cause Audit (Phase 1)

**Repository:** `Swiftify0099/DFarm`  
**Audit Scope:** Strict investigation-only root cause audit of the 5 reported `generic-api-key` findings associated with historical commit `dbc3eb1` and `main` commit `16447a1d90dd2dbb43666b0917f6ba1ce8060715`.  
**Audit Date:** `2026-12-06`  
**Audit Mode:** Read-only / non-destructive (no code edits, no credential rotation, no Git history rewrites, no staging or commits).

> [!NOTE]
> Zero secret values or partial secret values are included anywhere in this report. All Gitleaks scans were executed with `--redact=100` (`v8.21.2`), matching `.github/workflows/secret-scan.yml`.

---

## A. Repository State

| Verification Item | Verified State |
|---|---|
| **Repository Root** | `C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init` |
| **Remote Origin** | `https://github.com/Swiftify0099/DFarm.git` (`fetch` and `push`) |
| **Current Checked-Out Branch** | `fix/deep-audit-problems-1-to-4` (tracking `origin/main`) |
| **Current `HEAD` Commit** | `16447a1d90dd2dbb43666b0917f6ba1ce8060715` (`feat: implement core applications, shared packages, and backend services for DFarm platform`) |
| **Working Tree Status (Pre-Report)** | Clean (`nothing to commit, working tree clean`; only this untracked report was added) |
| **Actual `origin/main` Commit** | `16447a1d90dd2dbb43666b0917f6ba1ce8060715` (verified via `git rev-parse origin/main` and read-only `git ls-remote origin refs/heads/main`) |
| **Reported Latest `main` Matches Actual `origin/main`?** | **Yes** (`16447a1d90dd2dbb43666b0917f6ba1ce8060715` matches `origin/main` and current `HEAD`). However, the **local** `main` branch ref is stale at `cdcb3878e05e5d810179ad836545ab3c1f8b8a46` (`[origin/main: behind 29]`). |
| **Historical Commit `dbc3eb1`** | Exists as commit `dbc3eb118fe202316ca8ca7d2d1095a1081ce97a` (`feat(collection-pwa): implement automatic safe PWA updates and IndexedDB data preservation`, `2026-12-05T07:33:04Z`). |
| **`dbc3eb1` Reachability from `main`** | **Reachable from `origin/main` (`HEAD` = `16447a1d`)** via PR #15 merge commit `776382e3` (`git merge-base --is-ancestor dbc3eb1 origin/main` exited `0`). Also reachable from `feat/pwa-safe-auto-update-indexeddb-protection` and `fix/cloudflare-collection-worker-build`. **Not** reachable from stale local `main` (`cdcb3878`, exit `1`). |

### Local Branches vs. Remote Tracking Branches

| Local Branch | Local Tip | Upstream Tracking Ref | Divergence Status |
|---|---|---|---|
| `fix/deep-audit-problems-1-to-4` *(HEAD)* | `16447a1d` | `origin/main` | Up to date |
| `main` | `cdcb3878` | `origin/main` | `[behind 29]` |
| `dfarm_customer_mobile_app` | `6a3b890c` | `origin/dfarm_customer_mobile_app` | Up to date |
| `feat/collection-workspace-responsive-redesign` | `333e7052` | `origin/feat/collection-workspace-responsive-redesign` | Up to date |
| `feat/pwa-safe-auto-update-indexeddb-protection` | `dbc3eb11` | `origin/feat/pwa-safe-auto-update-indexeddb-protection` | Up to date |
| `fix/customer-registration-centre-and-face-api-reliability` | `697e332d` | `origin/fix/customer-registration-centre-and-face-api-reliability` | Up to date |
| `fix/dfarm-offline-sync-registration-rfid-feed-accounting` | `a1c5a4a1` | `origin/fix/dfarm-offline-sync-registration-rfid-feed-accounting` | Up to date |
| `fix/superadmin-central-database-unavailable` | `2f2bf8a3` | `origin/fix/superadmin-central-database-unavailable` | Up to date |
| `dfarm_customer_app_init` | `e638850f` | `origin/dfarm_customer_app_init` | `[ahead 3, behind 3]` |
| `feature/cloudflare-pages-deployment` | `9cd42bc9` | `origin/feature/cloudflare-pages-deployment` | `[ahead 20, behind 20]` |
| `fix/cloudflare-pages-production-deploy` | `40ebf536` | `origin/fix/cloudflare-pages-production-deploy` | `[ahead 73, behind 75]` |
| `stabilization/dfarm-two-app-stability` | `f6faf199` | `origin/stabilization/dfarm-two-app-stability` | `[ahead 70, behind 69]` |
| `fix/cloudflare-collection-worker-build` | `20a30607` | `origin/main` | `[behind 1]` |
| `fix/collection-offline-device-auth-sync` | `c8889099` | `origin/main` | `[behind 9]` |
| `fix/dfarm-offline-collection-business-flow` | `af36529e` | `origin/main` | `[behind 24]` |
| `backup/main-before-main-sync-20261201` | `d62ba16e` | `origin/main` | `[ahead 33, behind 105]` |
| `upgrade/expo-sdk58-migration` | `6a3b890c` | `origin/upgrade/expo-sdk58-migration` | `[gone]` |
| `backup/fix-before-main-sync-20261201` | `bc3dcd83` | *(none)* | Local only |
| `backup/pre-sdk58-checkpoint` | `2d861ef7` | *(none)* | Local only |
| `remediation/dfarm-master-2026-11-14` | `2d861ef7` | *(none)* | Local only |
| `swarm-offline-db-38accde7` | `57e594da` | *(none)* | Local only |

*(Note on prior history cleanup: `origin/main` (`16447a1d`, `93` commits) contains the post-rewrite baseline commits `28c5524e`, `349209de`, `1251e2fe`, `34cf72cf`, `b54b0c19`, `4cccb1c4`, `57777593`, and `6a3b890c` listed in `.gitleaksignore`, while un-rewritten commits `e638850f`, `e0428359`, `74f2596c`, `2a57b0de`, `c3b1a249`, `c67dbb94`, `110b8997`, and `40ebf536` are **not** ancestors of `origin/main` or local `main`, remaining only on separate non-`main` branches such as `fix/cloudflare-pages-production-deploy` and `dfarm_customer_app_init`.)*

---

## B. Findings Summary

Running `gitleaks detect --source . --config .gitleaks.toml --log-opts="HEAD" --verbose --redact=100` (matching CI on `origin/main`) and `gitleaks detect --source . --config .gitleaks.toml --log-opts="dbc3eb1~1..dbc3eb1" --verbose --redact=100` reproduced **exact 5 `generic-api-key` findings**, all introduced in `dbc3eb118fe202316ca8ca7d2d1095a1081ce97a` (`dbc3eb1`).

| Finding | Rule | File | Introduced Commit | Classification | Current Exposure |
|---:|---|---|---|---|---|
| 1 | `generic-api-key` | [`apps/dfarm-collection-app/src/services/pwa-service.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/services/pwa-service.ts#L20) (L20) | `dbc3eb118fe202316ca8ca7d2d1095a1081ce97a` | `CONFIRMED_FALSE_POSITIVE` | Present in `origin/main` (`16447a1d`) tracked source tree and reachable history |
| 2 | `generic-api-key` | [`apps/dfarm-collection-app/src/services/pwa-service.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/services/pwa-service.ts#L21) (L21) | `dbc3eb118fe202316ca8ca7d2d1095a1081ce97a` | `CONFIRMED_FALSE_POSITIVE` | Present in `origin/main` (`16447a1d`) tracked source tree and reachable history |
| 3 | `generic-api-key` | [`apps/dfarm-collection-app/src/test/pwa-safe-auto-update.test.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/test/pwa-safe-auto-update.test.ts#L358) (L358) | `dbc3eb118fe202316ca8ca7d2d1095a1081ce97a` | `CONFIRMED_FALSE_POSITIVE` | Present in `origin/main` (`16447a1d`) tracked source tree and reachable history *(same literal as Finding 1)* |
| 4 | `generic-api-key` | [`apps/dfarm-collection-app/scripts/verify-pwa-auto-update-e2e.mjs`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/scripts/verify-pwa-auto-update-e2e.mjs#L602) (L602) | `dbc3eb118fe202316ca8ca7d2d1095a1081ce97a` | `CONFIRMED_FALSE_POSITIVE` | Present in `origin/main` (`16447a1d`) tracked source tree and reachable history |
| 5 | `generic-api-key` | [`apps/dfarm-collection-app/scripts/verify-pwa-auto-update-e2e.mjs`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/scripts/verify-pwa-auto-update-e2e.mjs#L650) (L650) | `dbc3eb118fe202316ca8ca7d2d1095a1081ce97a` | `CONFIRMED_FALSE_POSITIVE` | Present in `origin/main` (`16447a1d`) tracked source tree and reachable history |

---

## C. Individual Root Cause Analysis

### Finding 1 — `BUSY_TABS_STORAGE_KEY` Constant in `pwa-service.ts`

- **Exact Source Location:** [`apps/dfarm-collection-app/src/services/pwa-service.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/services/pwa-service.ts#L20), Line `20`.  
  Gitleaks fingerprint: `dbc3eb118fe202316ca8ca7d2d1095a1081ce97a:apps/dfarm-collection-app/src/services/pwa-service.ts:generic-api-key:20`.
- **Code Context (Safe Description):** Module-level `const BUSY_TABS_STORAGE_KEY` string constant (22 characters, lowercase ASCII letters, digits, and underscores) grouped with five sibling browser storage/channel name constants (`LAST_SUCCESSFUL_UPDATE_KEY`, `LAST_KNOWN_BUILD_VERSION_KEY`, `APPLY_LEASE_STORAGE_KEY`, `RELOAD_GUARD_SESSION_KEY`, `PENDING_TARGET_SESSION_KEY`).
- **Why Gitleaks Detected It:** The default `generic-api-key` rule matches the assignment pattern `...S_STORAGE_KEY = '...'` paired with a 22-character string whose measured Shannon entropy (`3.697846`) exceeds the rule threshold (`3.5`).
- **Actual Usage Analysis:** Not an API key, token, password, or cryptographic key. It is a static `localStorage` item key name used by `PwaManager` (`publishTabBusyState`, `clearOwnTabBusyState`, `getBusyOtherTabInfo`, `onStorage`, `resetForTesting`) to read and write a non-sensitive JSON map of open browser tab busy states so an automatic PWA reload does not interrupt another active milk-collection tab.
- **Historical vs. Current Exposure:** Introduced in `dbc3eb118fe202316ca8ca7d2d1095a1081ce97a` (absent from parent `dbc3eb11~1` / `a1c5a4a1`). Unmodified between `dbc3eb11` and `HEAD` (`16447a1d`). The identical string also appears in Finding 3 (`pwa-safe-auto-update.test.ts`), in `verify-pwa-auto-update-e2e.mjs` line 924 (`localStorage.getItem(...)`, not flagged there), and in documentation `DFARM_PWA_SAFE_AUTO_UPDATE_IMPLEMENTATION_REPORT.md` line 66; `git log --all -S` confirms it does not exist prior to `dbc3eb11`.
- **Classification & Confidence:** `CONFIRMED_FALSE_POSITIVE` (High confidence).
- **Recommended Next Action:** No rotation or history rewrite. In Phase 2 (after owner approval), add a narrow `condition = "AND"` `[[rules.allowlists]]` entry in `.gitleaks.toml` scoped to this file path and exact constant assignment, consistent with the existing `generic-api-key` allowlist blocks.

---

### Finding 2 — `APPLY_LEASE_STORAGE_KEY` Constant in `pwa-service.ts`

- **Exact Source Location:** [`apps/dfarm-collection-app/src/services/pwa-service.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/services/pwa-service.ts#L21), Line `21`.  
  Gitleaks fingerprint: `dbc3eb118fe202316ca8ca7d2d1095a1081ce97a:apps/dfarm-collection-app/src/services/pwa-service.ts:generic-api-key:21`.
- **Code Context (Safe Description):** Module-level `const APPLY_LEASE_STORAGE_KEY` string constant (24 characters, lowercase ASCII letters, digits, and underscores) immediately following `BUSY_TABS_STORAGE_KEY`.
- **Why Gitleaks Detected It:** The `generic-api-key` rule matches `...E_STORAGE_KEY = '...'` paired with a 24-character string whose measured Shannon entropy (`3.553509`) exceeds `3.5`.
- **Actual Usage Analysis:** Not a credential or cryptographic lease signing key. It is a static browser `localStorage` item key name used by `PwaManager.tryAcquireLocalApplyLease()`, `releaseLocalApplyLease()`, and `resetForTesting()` to coordinate a short-lived (`10_000` ms) `{ tabId, expiresAt }` lock in `localStorage` preventing concurrent `SKIP_WAITING` races across browser tabs.
- **Historical vs. Current Exposure:** Introduced in `dbc3eb118fe202316ca8ca7d2d1095a1081ce97a` (absent from `dbc3eb11~1`). Unmodified between `dbc3eb11` and `HEAD` (`16447a1d`). Also referenced via `localStorage.getItem(...)` in `verify-pwa-auto-update-e2e.mjs` line 925 and documented in `DFARM_PWA_SAFE_AUTO_UPDATE_IMPLEMENTATION_REPORT.md` line 68; `git log --all -S` confirms it exists only from `dbc3eb11` onward.
- **Classification & Confidence:** `CONFIRMED_FALSE_POSITIVE` (High confidence).
- **Recommended Next Action:** No rotation or history rewrite. In Phase 2 (after owner approval), add a narrow `condition = "AND"` `[[rules.allowlists]]` entry in `.gitleaks.toml` scoped to `pwa-service.ts` and this exact constant assignment.

---

### Finding 3 — `StorageEvent` `key` Parameter in `pwa-safe-auto-update.test.ts`

- **Exact Source Location:** [`apps/dfarm-collection-app/src/test/pwa-safe-auto-update.test.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/test/pwa-safe-auto-update.test.ts#L358), Line `358`.  
  Gitleaks fingerprint: `dbc3eb118fe202316ca8ca7d2d1095a1081ce97a:apps/dfarm-collection-app/src/test/pwa-safe-auto-update.test.ts:generic-api-key:358`.
- **Code Context (Safe Description):** Inside Vitest unit test `'prevents activation while a sibling tab reports active collection in localStorage coordination registry'`, line 358 dispatches `window.dispatchEvent(new StorageEvent('storage', { key: ... }))` immediately after `localStorage.setItem(..., JSON.stringify({}))` on line 357.
- **Why Gitleaks Detected It:** The `generic-api-key` rule matches `key: '...'` with the exact same 22-character string and identical Shannon entropy (`3.697846`) as Finding 1.
- **Actual Usage Analysis:** Not a credential; it is a synthetic browser `StorageEvent` property passing the exact same non-secret `localStorage` key name as `BUSY_TABS_STORAGE_KEY` (Finding 1) to simulate a sibling tab clearing its busy status in JSDOM/Vitest.
- **Historical vs. Current Exposure:** Introduced when `pwa-safe-auto-update.test.ts` was created in `dbc3eb118fe202316ca8ca7d2d1095a1081ce97a`. Unmodified between `dbc3eb11` and `HEAD` (`16447a1d`). Repeated occurrence of the exact same non-secret string as Finding 1.
- **Classification & Confidence:** `CONFIRMED_FALSE_POSITIVE` (High confidence).
- **Recommended Next Action:** No rotation or history rewrite. In Phase 2 (after owner approval), cover via a narrow `condition = "AND"` `[[rules.allowlists]]` entry in `.gitleaks.toml` (or import/export `BUSY_TABS_STORAGE_KEY` instead of repeating the literal if preferred, paired with the allowlist on `pwa-service.ts`).

---

### Finding 4 — Synthetic Transaction `idempotencyKey` in `verify-pwa-auto-update-e2e.mjs`

- **Exact Source Location:** [`apps/dfarm-collection-app/scripts/verify-pwa-auto-update-e2e.mjs`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/scripts/verify-pwa-auto-update-e2e.mjs#L602), Line `602`.  
  Gitleaks fingerprint: `dbc3eb118fe202316ca8ca7d2d1095a1081ce97a:apps/dfarm-collection-app/scripts/verify-pwa-auto-update-e2e.mjs:generic-api-key:602`.
- **Code Context (Safe Description):** Inside an offline IndexedDB seeding helper in the Playwright E2E verification script (`completed_transactions` object store record `v3Txn`), `idempotencyKey` is set to a 23-character descriptive test identifier (`INTAKE-...`, ASCII letters, digits, and hyphens) corresponding to `clientIntakeUuid` on line 569.
- **Why Gitleaks Detected It:** The `generic-api-key` rule matches `idempotencyKey: '...'` (identifier containing `Key`) paired with a 23-character string whose measured Shannon entropy (`4.001823`) exceeds `3.5`. This is the exact same false-positive pattern already allowlisted for five documentation examples (`FP-31`, `FP-32`, `FP-39`, `FP-45`, `FP-47`) in `.gitleaks.toml`.
- **Actual Usage Analysis:** Not an authentication credential or secret. It is a synthetic E2E fixture string used locally in browser IndexedDB to verify that queued offline milk-intake records survive a Service Worker auto-update across reloads.
- **Historical vs. Current Exposure:** Introduced when `verify-pwa-auto-update-e2e.mjs` was added in `dbc3eb118fe202316ca8ca7d2d1095a1081ce97a`. Unmodified between `dbc3eb11` and `HEAD` (`16447a1d`). Unique to this test script; `git log --all -S` confirms it appears nowhere prior to `dbc3eb11`.
- **Classification & Confidence:** `CONFIRMED_FALSE_POSITIVE` (High confidence).
- **Recommended Next Action:** No rotation or history rewrite. In Phase 2 (after owner approval), add a narrow `condition = "AND"` `[[rules.allowlists]]` rule in `.gitleaks.toml` matching `.gitleaks.toml`'s established `idempotencyKey` false-positive pattern.

---

### Finding 5 — Synthetic Registration `idempotencyKey` in `verify-pwa-auto-update-e2e.mjs`

- **Exact Source Location:** [`apps/dfarm-collection-app/scripts/verify-pwa-auto-update-e2e.mjs`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/scripts/verify-pwa-auto-update-e2e.mjs#L650), Line `650`.  
  Gitleaks fingerprint: `dbc3eb118fe202316ca8ca7d2d1095a1081ce97a:apps/dfarm-collection-app/scripts/verify-pwa-auto-update-e2e.mjs:generic-api-key:650`.
- **Code Context (Safe Description):** Inside the same IndexedDB seeding block (`pending_customer_registrations` object store record for mock farmer `'Provisional Farmer V3'`), `idempotencyKey` is set to an 18-character descriptive test identifier (`PROV-REG-...`, ASCII letters, digits, and hyphens) derived from `provisionalClientUuid` on line 649.
- **Why Gitleaks Detected It:** Same `generic-api-key` pattern matching `idempotencyKey: '...'` with an 18-character string and measured Shannon entropy (`3.503258`) slightly above `3.5`.
- **Actual Usage Analysis:** Not an authentication credential or secret. It is a synthetic E2E fixture identifier used locally in browser IndexedDB to test preservation of pending provisional farmer registrations during a PWA Service Worker update.
- **Historical vs. Current Exposure:** Introduced in `dbc3eb118fe202316ca8ca7d2d1095a1081ce97a`. Unmodified between `dbc3eb11` and `HEAD` (`16447a1d`). Unique to this test script; `git log --all -S` confirms it appears nowhere prior to `dbc3eb11`.
- **Classification & Confidence:** `CONFIRMED_FALSE_POSITIVE` (High confidence).
- **Recommended Next Action:** No rotation or history rewrite. In Phase 2 (after owner approval), add a narrow `condition = "AND"` `[[rules.allowlists]]` rule in `.gitleaks.toml` scoped to `verify-pwa-auto-update-e2e.mjs` and this exact `idempotencyKey` literal.

---

## D. Overall Security Assessment

1. **Are all five findings true secrets or false positives?**  
   All five findings are **`CONFIRMED_FALSE_POSITIVE`**. None are API keys, access tokens, passwords, private keys, or authentication credentials. Findings 1–3 are browser `localStorage` key names for multi-tab PWA coordination (`BUSY_TABS_STORAGE_KEY` and `APPLY_LEASE_STORAGE_KEY`), and Findings 4–5 are synthetic E2E test-fixture `idempotencyKey` strings for IndexedDB preservation tests.

2. **How many unique credentials are involved?**  
   **`0` unique credentials** are involved across the five findings (`4` distinct non-secret identifier strings: Finding 1 and Finding 3 share the same `BUSY_TABS_STORAGE_KEY` literal; Finding 2 is `APPLY_LEASE_STORAGE_KEY`; Findings 4 and 5 are two synthetic E2E `idempotencyKey` strings).

3. **Are any credentials present in the latest source tree?**  
   - **Tracked `HEAD` source tree (`16447a1d`):** A clean `git archive` export scanned with `gitleaks detect --no-git --config .gitleaks.toml --redact=100` returned **only these 5 false positives** and **`0` other findings**. All five tracked `.env.example` templates (`.env.example`, `apps/dfarm-collection-app/.env.example`, `apps/dfarm-customer-app/.env.example`, `apps/dfarm-dairy-admin/.env.example`, `apps/dfarm-super-admin/.env.example`) were inspected and contain only explicit placeholders. The CI `git ls-files` guard for `.temp/` / Chrome profile artifacts returned **`0` matches**.
   - **Local untracked workspace files (informational):** Running `--no-git` directly on the local working directory also flagged gitignored local `.env` files (`.env`, `services/backend/.env`, `apps/dfarm-super-admin/.env`), gitignored local build output (`apps/dfarm-super-admin/dist/assets/DairyLocationPicker-RcWjIt7F.js`), and `node_modules/` dependencies (`63` total redacted hits). None of these are tracked by Git (`git ls-files` = false).

4. **Are any credentials still exposed in reachable Git history?**  
   - **Reachable history of `origin/main` (`16447a1d`, `93` commits scanned with `.gitleaks.toml` + `.gitleaksignore`):** **Only the 5 `dbc3eb1` false positives** are flagged (`EXIT=1`, `5` findings). Zero other unignored findings exist in `origin/main`'s reachable history. Note that `.gitleaksignore` intentionally documents two owner-approved historical `gcp-api-key` findings (`1251e2fe`:`apps/dfarm-super-admin/.env.example:23` and `b54b0c19`:`docs/cleanup/EXTERNAL_INTEGRATION_VERIFICATION.md:47`, already replaced/redacted in `HEAD`) as retained historical fingerprints.
   - **Reachable history of local `main` (`cdcb3878`, `71` commits):** **`0` findings** (`EXIT=0`), because local `main` is 29 commits behind `origin/main` and does not yet include PR #15 (`dbc3eb1`).
   - **Repository-wide scan across all local branches (`155` commits without `--log-opts`):** Reports `38` findings (`5` from `dbc3eb1` plus `33` from pre-rewrite commits `e638850f`, `e0428359`, `74f2596c`, `2a57b0de`, `c3b1a249`, `c67dbb94`, `110b8997`, `40ebf536`). Those `33` findings are **not** reachable from `origin/main` or local `main`; they remain only on stale/un-rewritten non-`main` branches (e.g., `fix/cloudflare-pages-production-deploy`, `dfarm_customer_app_init`, `feature/cloudflare-pages-deployment`, `stabilization/dfarm-two-app-stability`, `backup/*`).

5. **Does the evidence indicate that credential rotation is required?**  
   **No.** Zero real credentials are present in the five `dbc3eb1` findings, so no credential rotation or revocation is needed for them. *(Outside the 5 `dbc3eb1` findings, repository owners should independently ensure any prior rotation decisions for the older `.gitleaksignore` Google Maps key or stale un-rewritten branches remain tracked per prior audit reports.)*

6. **Is Git history cleanup actually necessary, or would that be premature?**  
   **Unnecessary and premature** for these 5 findings. All 5 findings are confirmed non-secret false positives that still reside verbatim in `HEAD` (`16447a1d`). Rewriting Git history would be risky, unnecessary, and ineffective at clearing current-tree Gitleaks checks as long as those lines remain un-allowlisted in `HEAD`.

7. **What is the safest next step?**  
   Wait for owner review and approval of this Phase 1 audit. Once approved for Phase 2:
   1. Add five narrow `condition = "AND"` `[[rules.allowlists]]` blocks under `[[rules]] id = "generic-api-key"` in `.gitleaks.toml` (matching exact file path + exact non-secret literal, following the established pattern for `keyReference` and `idempotencyKey` false positives) — or refactor `pwa-safe-auto-update.test.ts` to import `BUSY_TABS_STORAGE_KEY` and use non-key-like E2E `idempotencyKey` test strings if preferred alongside the `.gitleaks.toml` allowlists for `pwa-service.ts`.
   2. Verify `gitleaks detect --source . --config .gitleaks.toml --log-opts="HEAD" --verbose --redact=100` and tracked-tree `--no-git` scans both exit `0` with `0` findings.
   3. Separately, fast-forward local `main` to `origin/main` and decide whether stale un-rewritten non-`main` branches should be pruned or updated.

---

## E. Evidence and Limitations

### Tools & Environment Observed
- `git` (`C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init`)
- `gitleaks` `v8.21.2` (`C:\Users\panka\.gemini\antigravity\brain\f693ff10-064f-4250-a912-0ab7276152f5\scratch\gitleaks.exe`, exact version specified in `.github/workflows/secret-scan.yml`)
- `gh` `v2.106.0` (`C:\Program Files\GitHub CLI\gh.exe`)

### Commands and Checks Performed
1. Repository state & branch ancestry checks:
   - `git rev-parse --show-toplevel`, `git branch -a -vv`, `git rev-parse HEAD`, `git status`, `git ls-remote origin refs/heads/main`, `git for-each-ref --format=... refs/heads`
   - `git merge-base --is-ancestor dbc3eb1 main` (exit `1`) and `git merge-base --is-ancestor dbc3eb1 origin/main` (exit `0`)
   - `git diff dbc3eb1..HEAD -- ...` (empty diff on the 3 affected files), `git show dbc3eb1~1:apps/dfarm-collection-app/src/services/pwa-service.ts`, `git log --all --oneline -S ...`
2. Redacted Gitleaks v8.21.2 scans (all with `--redact=100 --no-color`):
   - `gitleaks detect --source . --config .gitleaks.toml --verbose --redact=100 --no-color` -> `155 commits scanned`, `38` findings (`EXIT=1`; `5` in `dbc3eb1`, `33` on non-`main` branches)
   - `gitleaks detect --source . --config .gitleaks.toml --log-opts="dbc3eb1~1..dbc3eb1" --verbose --redact=100 --no-color` -> `1 commits scanned`, **`5` findings (`EXIT=1`)**
   - `gitleaks detect --source . --config .gitleaks.toml --log-opts="HEAD" --verbose --redact=100 --no-color` -> `93 commits scanned`, **`5` findings (`EXIT=1`)**
   - `gitleaks detect --source . --config .gitleaks.toml --log-opts="main" --verbose --redact=100 --no-color` -> `71 commits scanned`, **`0` findings (`EXIT=0`)**
   - `gitleaks detect --source <git-archive-HEAD-dir> --no-git --config <dir>/.gitleaks.toml --verbose --redact=100 --no-color` -> **`5` findings (`EXIT=1`)** (tracked `HEAD` files only)
   - `gitleaks detect --source . --no-git --config .gitleaks.toml --verbose --redact=100 --no-color` -> `63` findings (`EXIT=1`; includes untracked `.env`, untracked `dist/`, and `node_modules/`)
3. Tracked file & configuration verification:
   - `git ls-files` check for `.temp/`, `chrome-cdp`, `chrome-profile`, `Default/Network/Cookies`, `Default/Login Data` -> `0` matches
   - Inspected `.github/workflows/secret-scan.yml`, `.gitleaks.toml`, `.gitleaksignore`, all 5 `.env.example` templates, and relevant source/test context in `pwa-service.ts`, `pwa-safe-auto-update.test.ts`, and `verify-pwa-auto-update-e2e.mjs`.

### Limitations / Checks Not Possible
- **GitHub API Secret Scanning & CI Run Logs (`gh` CLI unauthenticated):** `gh auth status` reported `You are not logged into any GitHub hosts`. Consequently, live GitHub Secret Scanning alerts (`/repos/Swiftify0099/DFarm/secret-scanning/alerts`) and private/auth-gated GitHub Actions run logs for `16447a1d` could not be fetched directly. This gap was mitigated by reproducing the exact `.github/workflows/secret-scan.yml` Gitleaks `v8.21.2` configuration locally against `HEAD` (`16447a1d`) and `dbc3eb1`.
- **Live External Credential Testing:** Not performed, in strict compliance with audit safety rules prohibiting authentication requests or external service probing.
