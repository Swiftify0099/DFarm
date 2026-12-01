# DFarm — Git History Cleanup Runbook (`DF-003`)

**Repository:** `Swiftify0099/DFarm` (`visibility=public`, `default_branch=main`)  
**Prepared From:** Branch `fix/cloudflare-pages-production-deploy` (base merge commit `25025af033c51e3b76f1953c5ad5e47630c95a89`, latest pushed commit `6e3b9fbbd47be1403ac264cab9d8ad0b4f4d167e`)  
**Status:** **`AWAITING OWNER CREDENTIAL ROTATION & EXPLICIT REWRITE APPROVAL — DO NOT EXECUTE YET`**

> [!CAUTION]
> **Mandatory Pre-Execution Gates:**
> 1. **Never rewrite Git history before rotating/revoking exposed credentials.** Purging blobs from Git history does not invalidate a leaked Google Maps API key, an unconsumed `DF-SAN-2813` invitation token, or an active Google/OAuth session from `.temp/chrome-cdp/`.
> 2. **Do not destroy existing backup branches or local backup directories** until a fresh, verified, encrypted full mirror bundle is created outside the repository and signed off.
> 3. **Never push using `git push --mirror`.** Always push affected branches individually using explicit `--force-with-lease=<ref>:<expected_old_sha>`.

---

## 1. Scope of Historical Exposures to Purge

Full-history `gitleaks v8.21.2` scan across `Swiftify0099/DFarm` identifies **16 active sensitive historical exposures** across 4 direct commits (`6` historical commits including `.temp/` descendants):

| Category | Active Hits | Rule ID | Direct Commit(s) | Paths / Targets Affected |
|---|---:|---|---|---|
| Google Maps API Key (`VITE_GOOGLE_MAPS_API_KEY`) | 2 | `gcp-api-key` | `c3b1a2491666082569d1bf806aec060d0cd626fc`, `110b899711ca68ca94cc75a256fc5f410f412431` | `docs/cleanup/EXTERNAL_INTEGRATION_VERIFICATION.md:47`, `apps/dfarm-super-admin/.env.example:23` |
| `DF-SAN-2813` Dairy Admin Activation Token (64-hex) | 3 | `generic-api-key` | `74f2596c3ec1dc9479c7de53280f5cbd9d941d94` | `apps/dfarm-super-admin/src/features/dairies/DairyActivationModal.tsx:85`, `apps/dfarm-super-admin/src/services/mockBackend.ts:1088,1100` |
| Tracked Chrome CDP Browser Profile, Cache & Extensions | 11 | `generic-api-key` | `e638850f196b758736237b9119a40ee977586a39` *(plus `.temp/*.png` in `5cca96c4` & merge `d3d21891`)* | `.temp/chrome-cdp/**` (`1,805` files in `e638850f`; `1,807` total `.temp/` files in `5cca96c4`/`d3d21891`, including `Network/Cookies`, `Login Data`, `Account Web Data`, `Local Storage`, `Session Storage`, `IndexedDB`, `GCM Store`, `Preferences`, `Secure Preferences`, `Cache_Data`, and extensions) |

*(Note: A 17th historical Gitleaks hit observed on commit `6e3b9fbbd47be1403ac264cab9d8ad0b4f4d167e` in `DFARM_FINAL_PRE_PUSH_READINESS_REPORT.md:127` was verified as a false-positive citation of the public `Aes256GcmBiometricEncryptor` metadata identifier and narrowed via `.gitleaks.toml` FP-38. In addition, `27` synthetic test/doc fingerprints are temporarily listed in `.gitleaksignore` and will require SHA refresh or deterministic replacement after rewrite.)*

---

## 2. Complete Branch, Tag, Worktree & PR Ref Inventory

Verified directly against `git show-ref` and `git ls-remote origin` on `2026-12-01`:

### 2.1 Remote Branches on `origin` (`6` total — `5` affected, `1` unaffected)

| Remote Branch (`origin`) | Current SHA | Contains Exposed Commits? | Post-Rewrite Action |
|---|---|---|---|
| `refs/heads/main` | `d62ba16eb4f8a65f158c089d42e3e78a5d984d50` | **YES** (`74f2596c`, `c3b1a249`, `e638850f`, `5cca96c4`, `d3d21891`, `110b8997`) | Rewrite & `--force-with-lease` |
| `refs/heads/fix/cloudflare-pages-production-deploy` | `6e3b9fbbd47be1403ac264cab9d8ad0b4f4d167e` *(update to pre-rewrite pushed tip)* | **YES** (`74f2596c`, `c3b1a249`, `e638850f`, `5cca96c4`, `d3d21891`, `110b8997`) | Rewrite & `--force-with-lease` |
| `refs/heads/feature/cloudflare-pages-deployment` | `9cd42bc9a43d55e8772af9edd121d8dbb64b05e3` | **YES** (`74f2596c`, `c3b1a249`, `e638850f`, `5cca96c4`, `d3d21891`, `110b8997`) | Rewrite & `--force-with-lease` |
| `refs/heads/dfarm_customer_app_init` | `e638850f196b758736237b9119a40ee977586a39` | **YES** (`74f2596c`, `c3b1a249`, `e638850f`) | Rewrite & `--force-with-lease` |
| `refs/heads/stabilization/dfarm-two-app-stability` | `f6faf199c4f47c9ebf0d237c4b3cdd495de02170` | **YES** (`74f2596c`, `c3b1a249`, `e638850f`, `5cca96c4`, `d3d21891`, `110b8997`) | **Rewrite & `--force-with-lease`** *(newly detected on live origin)* |
| `refs/heads/dfarm_customer_mobile_app` | `6a3b890c619eced44c8f0b2242222737783aff7a` | No (`NONE`) | Do not touch |

### 2.2 Local Branches (`12` total — `7` affected, `5` unaffected)

- **Affected (`7`):** `main`, `fix/cloudflare-pages-production-deploy`, `feature/cloudflare-pages-deployment`, `dfarm_customer_app_init`, `stabilization/dfarm-two-app-stability`, plus local backup branches `backup/fix-before-main-sync-20261201` (`bc3dcd83`) and `backup/main-before-main-sync-20261201` (`d62ba16e`).
- **Unaffected (`5`):** `backup/pre-sdk58-checkpoint` (`2d861ef7`), `dfarm_customer_mobile_app` (`6a3b890c`), `remediation/dfarm-master-2026-11-14` (`2d861ef7`), `swarm-offline-db-38accde7` (`57e594da`), `upgrade/expo-sdk58-migration` (`6a3b890c`).

### 2.3 Tags & Read-Only GitHub PR Refs

- **Tags:** `0` local tags and `0` remote tags (`git tag -l` and `git ls-remote --tags origin` both empty).
- **Read-Only GitHub PR Refs (`8` total — ALL `8` affected):**
  `refs/pull/1/head` (`5cca96c4`), `refs/pull/2/head` (`cbeb426c`), `refs/pull/3/head` (`7fb85d49`), `refs/pull/4/head` (`66ee7d3b`), `refs/pull/5/head` (`b2cdd08f`), `refs/pull/6/head` (`9cd42bc9`), `refs/pull/7/head` (`3fff970b`), `refs/pull/8/head` (`53d23448`).

### 2.4 Active Local Worktrees (`3`)

1. `C:/Users/panka/OneDrive/Desktop/DFarm` (`stabilization/dfarm-two-app-stability` @ `f6faf19`) — **affected branch**
2. `C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init` (`fix/cloudflare-pages-production-deploy`) — **affected branch**
3. `C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_mobile_app` (`dfarm_customer_mobile_app` @ `6a3b890`) — unaffected branch, shares git object store

---

## 3. Topology & Content Preservation Guarantees

- **Merge Commit `25025af` Preservation:** `git filter-repo` replays every commit and merge commit in topological order. Merge commit `25025af033c51e3b76f1953c5ad5e47630c95a89` (merging `backup/fix-before-main-sync-20261201` and `origin/main`) is preserved logically as a 2-parent merge commit `<25025af'>` joining the rewritten parents `<bc3dcd83'>` and `<d62ba16e'>`, with all application code, migrations, and commit messages intact.
- **Zero Content Loss Verification:** Because `.temp/` is already removed from `HEAD`, the Maps key in `.env.example`/`EXTERNAL_INTEGRATION_VERIFICATION.md` is already redacted in `HEAD`, and the `DF-SAN-2813` token is already removed from `HEAD`, the post-rewrite tree at every branch tip (excluding any historical `.temp/` in old tip `dfarm_customer_app_init`) will match the pre-rewrite `HEAD` tree byte-for-byte.

---

## 4. Step-by-Step Execution Runbook (Run ONLY After Explicit Owner Approval)

### Phase A — Pre-Flight & Repository Freeze

1. Confirm all 9 operator credential actions in `DFARM_FINAL_BLOCKER_REMEDIATION_REPORT.md` are **completed and verified** (GCP Maps key revoked/replaced, Google/OAuth sessions reviewed, `DF-SAN-2813` invitation verified/revoked if active).
2. Ensure all desired remediation commits on `fix/cloudflare-pages-production-deploy` are pushed to `origin` and **no uncommitted tracked work remains**.
3. **Freeze pushes** across `Swiftify0099/DFarm` (announce maintenance freeze to all collaborators and disable automated deploy triggers temporarily if needed).
4. Install required tools outside the repository:
   ```powershell
   python -m pip install --user git-filter-repo
   git filter-repo --version
   ```

### Phase B — Verified Full Repository Mirror & Encrypted Backup (Outside Repo)

Create a fresh mirror directly from `origin` (NEVER reuse the stale `FIX-02.2` mirror/bundle from `c84ab216`):

```powershell
$cleanupDir = "$HOME\dfarm-history-cleanup-final"
New-Item -ItemType Directory -Force -Path $cleanupDir | Out-Null
Set-Location $cleanupDir

# 1. Clone full bare mirror of origin
git clone --mirror https://github.com/Swiftify0099/DFarm.git dfarm-mirror.git

# 2. Record exact pre-rewrite remote SHAs for --force-with-lease verification
git -C dfarm-mirror.git show-ref > pre-rewrite-refs.txt

# 3. Create and verify full offline backup bundle BEFORE modifying anything
git -C dfarm-mirror.git bundle create dfarm-pre-rewrite-backup.bundle --all
git bundle verify dfarm-pre-rewrite-backup.bundle
git -C dfarm-mirror.git fsck --full
```

Encrypt `dfarm-pre-rewrite-backup.bundle` into an access-restricted / AES-256 encrypted archive (e.g., 7-Zip `-mhe=on` or BitLocker-protected volume) before proceeding, and **never place the backup inside any repository folder**.

### Phase C — Prepare Targeted Replacement Map (Never Commit or Log)

Create `$cleanupDir\replace-secrets.txt` locally by extracting ONLY the two historical literals directly into the local temporary file (without printing them to terminal or saving them inside the repo):

```powershell
@'
import pathlib, re, subprocess

cleanup_dir = pathlib.Path.home() / "dfarm-history-cleanup-final"
mirror = cleanup_dir / "dfarm-mirror.git"

def git_show(spec):
    return subprocess.check_output(["git", "-C", str(mirror), "show", spec], text=True, encoding="utf-8")

env_ex = git_show("110b899711ca68ca94cc75a256fc5f410f412431:apps/dfarm-super-admin/.env.example")
maps_match = re.search(r"VITE_GOOGLE_MAPS_API_KEY=(AIza[0-9A-Za-z_-]{35})", env_ex)
if not maps_match:
    raise RuntimeError("Could not extract historical Maps API key")

modal_tsx = git_show("74f2596c3ec1dc9479c7de53280f5cbd9d941d94:apps/dfarm-super-admin/src/features/dairies/DairyActivationModal.tsx")
token_match = re.search(r"([0-9a-f]{64})", modal_tsx)
if not token_match:
    raise RuntimeError("Could not extract historical DF-SAN-2813 token")

lines = [
    f"{maps_match.group(1)}==>AIzaSyYourActualGoogleMapsApiKeyPlaceholder",
    f"{token_match.group(1)}==>placeholder_df_san_2813_offline_mock_activation_token",
]
out = cleanup_dir / "replace-secrets.txt"
out.write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"Wrote {len(lines)} replacement rules to {out} (values masked).")
'@ | python -
```

### Phase D — Execute Isolated `git-filter-repo` Rewrite on Mirror

Note: Do NOT pass `--refs` filtering out PR refs until reviewing `refs/pull/*` inside the mirror — `git-filter-repo` only rewrites standard refs; remove read-only `refs/pull/*` from the mirror before pushing (`git for-each-ref --format='delete %(refname)' refs/pull | git update-ref --stdin`) so push commands only target `refs/heads/*`.

```powershell
Set-Location "$HOME\dfarm-history-cleanup-final\dfarm-mirror.git"

# Strip read-only PR refs from local mirror copy (they cannot be pushed; GitHub Support purges them on origin)
git for-each-ref --format="delete %(refname)" refs/pull | git update-ref --stdin

# Rewrite history: purge .temp/ completely and replace the 2 historical secrets across all blobs
git filter-repo `
  --invert-paths `
  --path .temp/ `
  --replace-text "$HOME\dfarm-history-cleanup-final\replace-secrets.txt" `
  --force

# Record rewritten branch SHAs
git show-ref > ..\post-rewrite-refs.txt
```

### Phase E — Verify Rewritten Mirror Integrity, Tree Parity & Gitleaks Cleanliness

```powershell
Set-Location "$HOME\dfarm-history-cleanup-final"

# 1. Verify object graph integrity
git -C dfarm-mirror.git fsck --full --no-dangling

# 2. Verify ZERO .temp/ or chrome-cdp objects remain anywhere in rewritten history
git -C dfarm-mirror.git rev-list --objects --all | Select-String -Pattern "(^|/)\.temp(/|$)|chrome-cdp"

# 3. Verify tree parity of HEAD vs rewritten fix/cloudflare-pages-production-deploy (must output nothing)
git clone --no-hardlinks .\dfarm-mirror.git .\dfarm-rewritten-verify
git -C .\dfarm-rewritten-verify checkout fix/cloudflare-pages-production-deploy
git -C .\dfarm-rewritten-verify diff --stat "C:\Users\panka\.gemini\antigravity\worktrees\DFarm\dfarm_customer_app_init" fix/cloudflare-pages-production-deploy

# 4. Update .gitleaksignore SHAs if needed (see Section 4.1 below), then run full-history Gitleaks v8.21.2
docker run --rm -v "${PWD}\dfarm-rewritten-verify:/repo:ro" zricethezav/gitleaks:v8.21.2 detect --source /repo --config /repo/.gitleaks.toml --verbose --redact=100
```

#### Post-Rewrite `.gitleaksignore` Note (`27` Synthetic Historical Fingerprints)
Rewriting `74f2596c`, `c3b1a249`, and `e638850f` changes the commit SHAs of descendant commits (`c67dbb94`, `e0428359`, `e638850f`, and `2a57b0de`) referenced in `.gitleaksignore`. After running `git filter-repo` in the mirror:
- Inspect `git -C dfarm-rewritten-verify log` or run `gitleaks detect` on `dfarm-rewritten-verify` to obtain the new rewritten commit SHAs for those synthetic fixtures (or replace them in `replace-secrets.txt` during the same rewrite pass if preferred).
- Commit the updated `.gitleaksignore` on the rewritten `fix/cloudflare-pages-production-deploy` branch so `gitleaks detect` returns **0 findings (`EXIT=0`)**.

### Phase F — Explicit Branch-Only Force-Push (`--force-with-lease`)

Wait until Phase E passes **100%** with **`0` Gitleaks findings** and verified tree parity! Then re-add `origin` and push **ONLY the 5 affected branches** pinned to their exact pre-rewrite SHAs from `pre-rewrite-refs.txt`:

```powershell
Set-Location "$HOME\dfarm-history-cleanup-final\dfarm-mirror.git"
git remote add origin https://github.com/Swiftify0099/DFarm.git

# Verify no remote branch moved since pre-rewrite-refs.txt before pushing!
git ls-remote --heads origin

$preRefs = @{}
Get-Content ..\pre-rewrite-refs.txt | ForEach-Object {
  $sha, $ref = ($_ -split '\s+', 2)
  if ($sha -and $ref) { $preRefs[$ref] = $sha }
}

$branchesToPush = @(
  'refs/heads/main',
  'refs/heads/fix/cloudflare-pages-production-deploy',
  'refs/heads/feature/cloudflare-pages-deployment',
  'refs/heads/dfarm_customer_app_init',
  'refs/heads/stabilization/dfarm-two-app-stability'
)

foreach ($ref in $branchesToPush) {
  $expectedOldSha = $preRefs[$ref]
  if (-not $expectedOldSha) { throw "Missing expected pre-rewrite SHA for $ref" }
  git push origin "--force-with-lease=${ref}:${expectedOldSha}" "${ref}:${ref}"
}
```

### Phase G — GitHub Support Cache & PR Ref Purge + Collaborator Re-Cloning

1. **GitHub Sensitive-Data & PR Ref Purge:**
   - GitHub retains read-only pull request refs (`refs/pull/1/head` through `refs/pull/8/head`) and cached commit/blob web views even after branches are force-pushed.
   - Submit a GitHub Support ticket at `https://support.github.com/contact` requesting cache invalidation and removal of cached sensitive commit views and read-only PR head refs (`refs/pull/1..8/head`) for public repository `Swiftify0099/DFarm` (`74f2596c`, `c3b1a249`, `e638850f`, `5cca96c4`, `d3d21891`, `110b8997`).
   - Also check whether any public GitHub forks (`https://github.com/Swiftify0099/DFarm/forks`) exist; forks are independent repositories and retain old commits unless deleted or cleaned by fork owners.
2. **Collaborator & Local Worktree Re-Clone Protocol (Mandatory — NEVER `git pull` or `git merge`):**
   - Every developer, CI cache, and local worktree must **re-clone fresh** (do NOT merge old pre-rewrite branches into rewritten history, or all purged secrets will be reintroduced!):
     ```powershell
     # Preserve any untracked local .env / .vscode/settings.json safely, then fresh clone:
     git clone https://github.com/Swiftify0099/DFarm.git DFarm-clean
     cd DFarm-clean
     git checkout fix/cloudflare-pages-production-deploy
     npm ci
     ```
   - On this workstation, re-align or recreate the three worktrees (`OneDrive/Desktop/DFarm`, `dfarm_customer_app_init`, `dfarm_customer_mobile_app`) from the fresh rewritten clone, preserve `.vscode/settings.json` and rotated `.env` files, and remove the unrewritten local `backup/fix-before-main-sync-20261201` and `backup/main-before-main-sync-20261201` refs only **after** verifying the encrypted offline backup bundle and rewritten remote.
3. **Secure Cleanup of Temporary Rewrite Artifacts:**
   - Securely delete `$HOME\dfarm-history-cleanup-final\replace-secrets.txt` and `dfarm-rewritten-verify` immediately after verification.
   - Retain the encrypted `dfarm-pre-rewrite-backup.bundle` offline only for the owner's recovery window, then destroy securely.
4. **Final Post-Cleanup Gitleaks Verification:**
   - Run `gitleaks detect --source . --config .gitleaks.toml --verbose --redact=100` against the fresh clone (`EXIT=0`, `0` leaks) and confirm the GitHub Actions **Secret Scanning (Gitleaks)** workflow passes green on `fix/cloudflare-pages-production-deploy` and `main`.
