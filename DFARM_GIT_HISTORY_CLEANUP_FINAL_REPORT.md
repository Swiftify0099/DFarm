# DFarm — Git History Cleanup Final Report

- **Repository:** `https://github.com/Swiftify0099/DFarm.git` (`Swiftify0099/DFarm`)
- **Primary Integration Branch:** `fix/cloudflare-pages-production-deploy`
- **Target Release Branch:** `main`
- **Generated On:** `2026-12-01`
- **Remote Safety Gate Status:** Live `origin` on GitHub has **NOT** been modified yet (all remote branch HEADs match `pre-rewrite-origin-refs.txt` byte-for-byte pending explicit owner approval). Rewritten history is staged and verified in `C:\Users\panka\dfarm-history-cleanup-work\dfarm-clean-mirror.git` and `C:\Users\panka\dfarm-history-cleanup-work\dfarm-clean-verify`.

---

## 1. Pre-Rewrite Encrypted Backups & Verification Hashes

Stored inside ACL-restricted directory `C:\Users\panka\.dfarm-secure-backups\2026-12-01` (`DPAPI`-wrapped AES-256-GCM key `backup-aes256.key.dpapi`, plaintext archives securely deleted after round-trip `git bundle verify` + `git fsck --full`):

| Backup Artifact | Plaintext Size (bytes) | Plaintext SHA-256 | Encrypted SHA-256 |
|---|---|---|---|
| `dfarm-origin-complete.bundle.enc` | `121,053,855` | `1974f257e50e50a88ff27bb7e36c54f86cb1de3cf8b5f9e90787dbee96bb6c5e` | `b1248b9a1fa9ddc626b3f22343f773e4f2cc8ea93c6dd6ee1c14a04a8f7b0fe3` |
| `dfarm-local-complete.bundle.enc` | `120,482,503` | `07cb8fc260a531e366325264badb1128d61c768fa8a70f069e694fee4109eab1` | `4ba6fe5b342179820d6c85c76666e15abe8d579142890e17a85852021f5a67cd` |
| `dfarm-temp-forensic.tar.gz.enc` | `62,732,544` | `82dc16ac93fdc95e31e3cd18b32f046e04283ecbded0a35f2d0b0b73c1ab15e3` | `58b81751bb7f9ca6099bb1365bd96f3114855195182a356662daf3633e05c579` |

Supporting immutable reference logs preserved alongside the encrypted bundles:
- `pre-rewrite-origin-refs.txt` (`SHA-256`: `a6a7ab3a6cf190373024e13b25c8b17ab86c00c253475edad459dac29f9d38d5`)
- `pre-rewrite-local-refs.txt` (`SHA-256`: `a7079fa35f537e17621f000557af2e360d41e19088f80409dc45d6ce01f59004`)
- `pre-rewrite-pr-metadata.json` (`SHA-256`: `bad6a2e48a11c406849c26ada682c25210f809db9db5f2f4664b02768a929aa5`)
- `pre-rewrite-worktrees.txt` (`SHA-256`: `5177c94c06b10ae142fe5d7533be922cf4d9748c4f748ede0af0e7d364876f99`)

---

## 2. Rewrite Tooling & Operations Executed

- **Tool:** `git-filter-repo` `2.47.0` (commit `a40bce548d2c`) running on an isolated bare clone (`dfarm-clean-mirror.git`) with read-only `refs/pull/*` stripped locally before rewriting.
- **Exact Rewrite Operations:**
  1. `--invert-paths --path .temp/`: Purged all `1,931` historical `.temp/**` paths (including `1,805` Chrome CDP profile files in `e638850f`, plus `.temp/emulator_screen.png` and `.temp/android_runtime_screen.png` in `45aa5ae4` / `5cca96c4`).
  2. `--replace-text <temporary-in-memory-rules>`: Replaced every representation (lowercase UTF-8, uppercase UTF-8, UTF-8 Base64, decoded-bytes Base64) of the single exposed `DF-SAN-2813` activation token (`sha256:c1fef8d79442...361c8a16`) with redacted placeholders (`REMOVED_EXPOSED_DAIRY_ACTIVATION_TOKEN*`), then overwrote and deleted the temporary replacement rules file.
  3. **Owner Decision A Enforcement (Google Maps API Keys Retained):** Zero `AIza*` substitutions were included; both historical Google Maps findings (`110b8997` -> `1251e2fe7254db1972e746d1991b36a73790bf86` in `apps/dfarm-super-admin/.env.example:23`, and `c3b1a249` -> `b54b0c19907a2c3eee9126acc04e80d86c9ef0dc` in `docs/cleanup/EXTERNAL_INTEGRATION_VERIFICATION.md:47`) remain untouched in Git history and `vite.config.ts` / `DairyLocationPicker.tsx` were untouched.
- **Logical `25025af` Merge Preservation:** Original merge `25025af033c51e3b76f1953c5ad5e47630c95a89` is preserved intact as `f4be2bdaa34c700f3a1fabf5a33f75d4a77662c1` with parents `51818e84e57b9a4dab1f36272d4516e64ba84f25` (`fix` side) and `8397250cb14eb14b9f5b00cade74b94cddd1527c` (`main` side).
- **Tree Parity Check:** Verified `git rev-parse <branch>^{tree}` matches byte-for-byte between pre-rewrite and post-rewrite for `fix/cloudflare-pages-production-deploy` (`8bb71cde^{tree}` == `17c65c61^{tree}`), `stabilization/dfarm-two-app-stability`, and `dfarm_customer_mobile_app`. Branches `main`, `feature/cloudflare-pages-deployment`, and `dfarm_customer_app_init` differ only in the purged `.temp/` paths and redacted historical `DF-SAN-2813` lines.

---

## 3. Pre-Rewrite vs. Post-Rewrite SHA Mapping (Base Rewritten History)

| Branch Name | Pre-Rewrite SHA | Post-Rewrite Base SHA *(66 commits total)* | Status vs Exposure |
|---|---|---|---|
| `fix/cloudflare-pages-production-deploy` | `17c65c61e073ffc779645c9f07613d7b771fff92` | `8bb71cdee734ef6cc00bdecc92f679e9ebc01f64` *(before final post-rewrite `.gitleaksignore` & report commit)* | Cleaned (`0` tokens, `0` CDP) |
| `main` | `d62ba16eb4f8a65f158c089d42e3e78a5d984d50` | `8397250cb14eb14b9f5b00cade74b94cddd1527c` | Cleaned |
| `stabilization/dfarm-two-app-stability` | `f6faf199c4f47c9ebf0d237c4b3cdd495de02170` | `3b754bd5c89b0ac53162cbe0215d459f0375ff38` | Cleaned |
| `feature/cloudflare-pages-deployment` | `9cd42bc9a43d55e8772af9edd121d8dbb64b05e3` | `a9120c5d80b4ef7ebb935c439163e14109acae45` | Cleaned |
| `dfarm_customer_app_init` | `e638850f196b758736237b9119a40ee977586a39` | `34cf72cf6f78e350b9e0297b26552ccdf2801dae` | Cleaned |
| `dfarm_customer_mobile_app` | `6a3b890c619eced44c8f0b2242222737783aff7a` | `6a3b890c619eced44c8f0b2242222737783aff7a` | Unchanged (Clean) |

*Note:* The `16` rewritten synthetic fixture fingerprints in `.gitleaksignore` and the `2` exact post-rewrite Google Maps fingerprints (`1251e2fe7254db1972e746d1991b36a73790bf86:apps/dfarm-super-admin/.env.example:gcp-api-key:23` and `b54b0c19907a2c3eee9126acc04e80d86c9ef0dc:docs/cleanup/EXTERNAL_INTEGRATION_VERIFICATION.md:gcp-api-key:47`) were added cleanly in `.gitleaksignore` on `fix/cloudflare-pages-production-deploy` (plus any final documentation commit recorded after report generation).

---

## 4. Gitleaks Verification & Exact Findings Breakdown (`zricethezav/gitleaks:v8.21.2`)

Distinguishing raw scans, owner-approved retained findings, actionable unapproved findings, and removed findings across the repository history:

| Metric Category | Pre-Rewrite (`origin` Snapshot) | Post-Rewrite (Clean Clone `dfarm-clean-verify` / Bare Mirror) | Delta / Disposition |
|---|---|---|---|
| **1. Raw Default-Rules Scan (No `.gitleaks.toml` Allowlists, No `.gitleaksignore`)** | *(Not separately captured without `.gitleaksignore`; default rules + pre-rewrite ignore yielded `38`)* | **`51` findings** (`66` commits scanned in bare mirror `clean_truly_raw_bare.json`) | Comprises **`22`** `.gitleaks.toml` allowlisted placeholder docs/strings + **`27`** synthetic `.gitleaksignore` test baselines + **`2`** owner-approved Google Maps findings + **`0`** tokens + **`0`** CDP |
| **2. Default-Rules Scan with `.gitleaksignore` Applied (`--ignore-gitleaks-allow`)** | `38` findings (`raw_default.json`) | **`22` findings** (`clean_raw_all.json`, `22` `.gitleaks.toml`-covered placeholders) | **`-16` removed (`-3` tokens, `-11` CDP, `-2` Maps newly moved to `.gitleaksignore`)** |
| **3. Repo CI Config Scan Before Updating `.gitleaksignore` (`--log-opts="--all"`)** | `16` findings (`filtered.json`) | `18` findings (`clean_pre_ignore.json`: `16` rehashed synthetic baseline entries + `2` Maps) | `3` tokens (`74f2596c`) + `11` CDP (`e638850f`) = **`14` removed** (`+16` rehashed synthetic lines awaiting `.gitleaksignore` SHA update) |
| **4. Owner-Approved Retained Google Maps Findings** | `2` (`110b8997`, `c3b1a249`) | **`2` retained** (`1251e2fe7254...:23`, `b54b0c19907a...:47`) | Exact 2 fingerprints explicitly allowlisted in `.gitleaksignore` per Owner Decision A (zero broad rules) |
| **5. Actionable Unapproved Historical Findings** | **`14` findings** (`3` `DF-SAN-2813` token + `11` Chrome CDP) | **`0` findings** | **All `14` removed from rewritten history** |
| **6. Repo CI Policy Scans (`--config .gitleaks.toml`, Default & `--all`)** | Failed (`16` leaks, Exit `1`) | **PASSED: `0` leaks (`CI_EXIT=0`, `CI_ALL_EXIT=0`)** | Rewritten repo satisfies `.github/workflows/secret-scan.yml` cleanly |
| **7. Zero CDP / Activation Token Independent Verification** | `1,931` historical `.temp/` paths; `9` historical token blobs | **`0` `.temp/` paths; `0` token blobs; `git fsck --full` clean** | Independently verified via `git log --all --stat` and byte/Base64 blob scan |

---

## 5. Historical GitHub PR Cache (`refs/pull/1..8/head`) Handling

Because GitHub retains immutable hidden refs (`refs/pull/<n>/head`, `refs/pull/<n>/merge`) for closed PRs `#1` through `#8` (including `refs/pull/1/head` @ `5cca96c4` and descendants of `74f2596c` / `e638850f`) that repository maintainers cannot push-delete directly:
- **Action Required After Owner-Approved Force-Push:** Contact GitHub Support (`https://support.github.com/contact`) requesting cache garbage collection and removal of stale unreferenced objects and cached views for closed PRs `#1`–`#8` on `Swiftify0099/DFarm` (`https://github.com/Swiftify0099/DFarm.git`), referencing this history rewrite after the force-push completes.

---

## 6. Post-Push Worktree & Fresh-Clone Re-Alignment Commands (For Owner Execution After Push Approval)

Because force-pushing rewrites branch SHAs on `origin`, every local developer clone/worktree must realign onto the new history (preserving any local `.env*` files and `.vscode/settings.json`):

```powershell
# Recommended clean fresh clone after remote force-push:
git clone https://github.com/Swiftify0099/DFarm.git DFarm-clean
cd DFarm-clean
git switch fix/cloudflare-pages-production-deploy
npm ci

# Existing worktree alignment (ONLY after confirming zero unsaved changes & backups verified):
git fetch origin --prune
git switch main && git reset --hard origin/main
git switch fix/cloudflare-pages-production-deploy && git reset --hard origin/fix/cloudflare-pages-production-deploy
```
