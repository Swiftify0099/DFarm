# DFarm — Production Activation Token Zero-Match Investigation Report

- **Repository:** `https://github.com/Swiftify0099/DFarm.git` (`Swiftify0099/DFarm`)
- **Workspace Branch:** `fix/cloudflare-pages-production-deploy`
- **Investigation Date:** `2026-12-01`
- **Investigation Mode:** Strict READ-ONLY (`BEGIN READ ONLY ... ROLLBACK` + CLI `--dry-run`; zero production writes, zero `--execute` runs, zero credential resets, zero migration edits)
- **Security Policy Compliance:** Zero raw tokens, zero passwords, zero complete connection strings, zero full Supabase project references, and zero API key values are printed in this document.

---

## Final Status

### **`A. CORRECT DATABASE — TOKEN ALREADY ABSENT/REVOKED`**

The connected `DIRECT_URL` target **is** the live DFarm production control-plane PostgreSQL database (`postgres` on `fec***sqg.supabase.co`), confirmed to match the live Render production API (`https://dfarm-backend.onrender.com`). Both the application and `scripts/revoke-exposed-activation-tokens.mjs` implement the identical UTF-8 `SHA-256` hex hashing contract. The exposed `DF-SAN-2813` activation token (`sha256:c1fef8d79442...361c8a16`) returns `0` matches because **the token and its prototype dairy (`DF-SAN-2813` / `"Anand Malk's"`, `dairy_san_1794806486149`) were never present in this production database**, which was freshly migrated starting on `2026-11-21` — five days after commit `74f2596c` (`2026-11-16`) embedded the token in `DairyActivationModal.tsx` and `mockBackend.ts`.

---

## 1. Masked Production Database Identity

Inspected `.env` and `services/backend/.env` in memory (both files contain identical `DIRECT_URL`, `DATABASE_URL`, and `SUPABASE_URL` values) and verified live connection metadata via `BEGIN READ ONLY` SQL queries:

| Parameter | Verified Masked Value |
|---|---|
| **Connection Env Var Used** | `DIRECT_URL` (identical across root `.env` and [services/backend/.env](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/.env)) |
| **Masked `DIRECT_URL`** | `postgresql://postgres.fec***sqg:***@aws-1-ap-northeast-2.pooler.supabase.com:5432/postgres` |
| **Masked `DATABASE_URL` (Pooler)** | `postgresql://postgres.fec***sqg:***@aws-1-ap-northeast-2.pooler.supabase.com:6543/postgres` |
| **Masked `SUPABASE_URL`** | `https://fec***sqg.supabase.co/` |
| **TLS Setting (`DATABASE_TLS_MODE`)** | `require` (`ssl: { rejectUnauthorized: false }` active) |
| **Connected Host / Port** | `aws-1-ap-northeast-2.pooler.supabase.com` / port `5432` (direct session endpoint; server IPv6 `2406:da12:f9a:cb00:7270:3a13:500f:7f73/128`) |
| **Database Name (`current_database()`)** | `postgres` (`23,344,819` bytes) |
| **Masked DB Role (`current_user`)** | `pos***res` |
| **PostgreSQL Engine Version** | `PostgreSQL 17.12 on aarch64-unknown-linux-gnu, compiled by gcc (GCC) 15.2.0, 64-bit` |
| **Database Server Clock (`NOW()`)** | `2026-12-01T17:35:10.953Z` |
| **Configured Backend API Origin** | `https://dfarm-backend.onrender.com/api/v1` (identical across `.env`, `services/backend/.env`, and all 4 frontend `apps/*/.env` files) |

---

## 2. Verification of Correct Production Control-Plane Target

Verified across four independent checks that `DIRECT_URL` points to the **actual DFarm production control-plane database** — not a tenant database, not a staging database, and not a local PostgreSQL instance:

1. **Remote Supabase Cluster (Not Local PostgreSQL):**
   - `DIRECT_URL` connects over TLS (`DATABASE_TLS_MODE=require`) to AWS `ap-northeast-2` (`aws-1-ap-northeast-2.pooler.supabase.com:5432`, PostgreSQL 17.12 ARM64), matching `SUPABASE_URL` (`https://fec***sqg.supabase.co/`). It is not `127.0.0.1` or `localhost`.
2. **Control-Plane Database (Not a Tenant Database):**
   - Connected `current_database()` is `postgres`. `pg_database` on the cluster lists `29` non-template databases: `postgres` (the control plane) plus `28` isolated tenant databases named `dfarm_tenant_*` (`7.8 MB`–`16.1 MB`).
   - `public` schema contains `119` control-plane tables, including `dairy_admin_invitations`, `dairy_database_mappings`, `platform_audit_logs`, `amc_plans`, `central_hardware_inventory`, `global_rate_policies`, `global_customer_identities`, and `customer_tenant_lookup`.
   - `public.dairy_database_mappings` (`15` rows) explicitly maps `DF-PLATFORM` (`00000000-0000-0000-0000-000000000001`) to `database_name = 'postgres'` and maps `14` tenant databases (`dfarm_tenant_*`) with encrypted URIs (`has_encrypted_uri = true`).
   - `public.schema_migrations` records `42` applied control-plane migrations (`001` through `044`), including [029_dairy_admin_activation_tokens.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/029_dairy_admin_activation_tokens.sql), [030_super_admin_pankaj_popat_yewale.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/030_super_admin_pankaj_popat_yewale.sql), `031_dairy_database_mappings.sql`, `038_platform_federation_database_mapping.sql`, and [044_revoked_tokens_durable_revocation.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/044_revoked_tokens_durable_revocation.sql).
3. **Production Deployment Parity (Not Staging):**
   - All four frontend app `.env` files (`apps/dfarm-super-admin/.env`, `apps/dfarm-dairy-admin/.env`, `apps/dfarm-collection-app/.env`, `apps/dfarm-customer-app/.env`) and `services/backend/.env` point to `https://dfarm-backend.onrender.com/api/v1`; no staging database URL exists anywhere in the repository or `.env*` files.
   - Live read-only checks against `https://dfarm-backend.onrender.com/health/ready` (`HTTP 200`, `databaseMode: "PHYSICAL_POSTGRES"`, `controlPlane.status: "CONNECTED"`, `checks: { env: "OK", postgres: "OK", supabase: "OK" }`) and `GET https://dfarm-backend.onrender.com/api/v1/dairies/nearby?radiusKm=5000` (`HTTP 200`, `80` non-platform dairies) returned the **exact same dairy UUIDs, codes, and names** stored in `fec***sqg.supabase.co` (`81` rows in `organizations` minus `DF-PLATFORM` = `80`, including `DF-SAN-2395` `Warna Milk's`, `DF-SAN-6120` `Shivshakti Milk's`, `DF-KOL-5291`, `DF-GEN-1218`, `DF-PUN-3490`, and `DF-AHM-2972`).

---

## 3. Token Occurrences & Distinct Fingerprints (Gitleaks + Full History)

Inspected commit `74f2596c3ec1dc9479c7de53280f5cbd9d941d94` (`2026-11-16T20:55:21+05:30`) and all historical revisions across activation-related files in memory without printing raw tokens:

| Metric | Verified Result |
|---|---|
| **Gitleaks Historical Findings (`74f2596c`)** | **3 findings** (`generic-api-key`):<br>1. `apps/dfarm-super-admin/src/features/dairies/DairyActivationModal.tsx:85` (`fallbackToken`)<br>2. `apps/dfarm-super-admin/src/services/mockBackend.ts:1088` (`DF-SAN-2813` fallback match)<br>3. `apps/dfarm-super-admin/src/services/mockBackend.ts:1100` (`rawToken` in `inv_df_san_2813`) |
| **Relationship Among the 3 Findings** | **Three occurrences of the exact same 64-character lowercase hexadecimal raw token** (byte-for-byte identical) |
| **All Occurrences Across Unrewritten Git History** | **27 occurrences** across `DairyActivationModal.tsx` (`74f2596c`, `5cca96c4`), `mockBackend.ts` (`74f2596c`, `c3b1a249`, `e638850f`), `activationFlow.test.ts` (`74f2596c`, `c3b1a249`, `e638850f`), and `dairyManagement.test.ts` (`74f2596c`) — all referencing the same single token |
| **Distinct Activation Token Fingerprints** | **1 distinct activation token fingerprint**: `c1fef8d79442...361c8a16` (`64` lowercase hex chars) |
| **Unrelated 64-Hex Constants Found in `mockBackend.ts`** | `2` static mock policy checksums (`cd372fb85148...dc36f8e6` at L2182 and `da0dec1c790d...f2a8891a` at L2283 in `e638850f`/`82b3feb9`) for `initialRatePolicies` and `initialFatSnfPolicies`; not activation tokens |

### In-Memory Recalculated Digest Variants (Raw Token Never Printed)

| Derivation Variant | Masked Fingerprint | Matches CLI `TARGET_TOKEN_SHA256_HASHES[0]`? | Matches Any DB Row (`dairy_admin_invitations`)? |
|---|---|---|---|
| `SHA-256(utf8(raw))` | `c1fef8d79442...361c8a16` | **Yes (Exact)** | `0` of `5` |
| `SHA-256(utf8(raw.trim()))` | `c1fef8d79442...361c8a16` | **Yes (Exact)** | `0` of `5` |
| `SHA-256(utf8(raw.toLowerCase()))` | `c1fef8d79442...361c8a16` | **Yes (Exact)** | `0` of `5` |
| `SHA-256(utf8(raw.toUpperCase()))` | `0a9e63ecd97d...6178a7e3` | No | `0` of `5` |
| `SHA-256(Buffer.from(raw, 'hex'))` *(32 raw bytes)* | `3b5fdd8afc39...2dc54bee` | No | `0` of `5` |
| `SHA-256(SHA-256(utf8(raw)))` *(double hash)* | `6121cff74290...c36d97d5` | No | `0` of `5` |
| Unhashed raw token (lowercase / uppercase) | *(omitted)* | No | `0` of `5` |

---

## 4. Hashing, Normalization & Schema Contract Comparison

| Component | Implementation Inspected | Normalization & Algorithm | Compatibility Result |
|---|---|---|---|
| **Database Schema** ([029_dairy_admin_activation_tokens.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/029_dairy_admin_activation_tokens.sql#L7-L33)) | `dairy_admin_invitations.token_hash VARCHAR(64) NOT NULL` | Stores 64-char hex SHA-256 hash; never plaintext token | **Aligned** |
| **Token Generation** ([dairies.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/dairies.routes.ts#L677-L678), [L1126-L1127](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/dairies.routes.ts#L1126-L1127)) | `crypto.randomBytes(32).toString('hex')` -> `sha256Hex(rawToken)` | Lowercase 64-hex token; UTF-8 input to `crypto.createHash('sha256').update(raw).digest('hex')` -> 64-char lowercase hex | **Aligned** |
| **Token Verification** ([dairies.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/dairies.routes.ts#L113-L155)) | `findInvitationByToken(rawToken)` (`(rawToken \|\| '').trim()`, `sha256Hex(token)`, `WHERE i.token_hash = $1`) | Trims whitespace, preserves case, UTF-8 `SHA-256` lowercase hex lookup across `/validate`, `/otp/request`, `/activate` | **Aligned** |
| **Revocation CLI** ([revoke-exposed-activation-tokens.mjs](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/revoke-exposed-activation-tokens.mjs#L26-L116)) | `TARGET_TOKEN_SHA256_HASHES` + `WHERE LOWER(i.token_hash) = ANY($1::text[])` | Target hash `c1fef8d79442...361c8a16` matches `sha256Hex(raw.trim())`; case-insensitive `LOWER(i.token_hash)` comparison | **Exact Match** *(Zero hashing/normalization mismatch)* |

Verified additionally in `74f2596c:services/backend/src/presentation/routes/dairies.routes.ts` (lines 42, 466, 905) that the application has used `crypto.createHash('sha256').update(token).digest('hex')` consistently since `029_dairy_admin_activation_tokens.sql` was introduced.

---

## 5. Production `dairy_admin_invitations` Status & Masked Inventory (`5` Rows)

Reproduced `node scripts/revoke-exposed-activation-tokens.mjs --dry-run` against `DIRECT_URL` (`totalInvitationsInDb: 5`, `matchedCount: 0`, `activeCount: 0`, `revokedCount: 0`, `inventory: []`) and audited all `5` rows in `BEGIN READ ONLY` mode at `2026-12-01T17:35:10.953Z`:

### Invitation Status Counts

| Classification | Count | Notes |
|---|---:|---|
| **Total rows in `dairy_admin_invitations`** | **5** | Every `token_hash` is a valid 64-char lowercase hex SHA-256 digest (`5/5` distinct) |
| **Active (`PENDING` / `DELIVERED` and `expires_at > NOW()`)** | **0** | Zero usable/unexpired invitations remain in production |
| **Expired (`PENDING` with `expires_at <= NOW()`)** | **4** | DB `status = 'PENDING'`, all past `expires_at` (`getInvitationStateFailure` rejects with `400 INVITATION_EXPIRED`) |
| **Used (`CONSUMED`)** | **1** | `DF-KOL-5291` consumed at `2026-11-26T04:11:16.163Z` (`400 ALREADY_CONSUMED`) |
| **Revoked (`REVOKED`)** | **0** | None explicitly marked `REVOKED` |
| **Matches to Exposed `DF-SAN-2813` Token (All Variants)** | **0** | `0` exact matches and `0` encoding/case/double-hash matches |

### Masked Row-by-Row Inventory

| # | Invitation ID | Dairy Code & Name | Admin Masked Mobile / Email | Masked `token_hash` | DB Status | Effective State (`NOW()` = `2026-12-01T17:35Z`) | Delivery Status | Created At | Expires At | Consumed / Revoked At |
|---:|---|---|---|---|---|---|---|---|---|---|
| 1 | `e0b35dbd-0d18-4e6b-91d8-911b1b516f01` | `DF-SAN-6120` (`Shivshakti Milk's`) | `***5615` / `p***6@gmail.com` | `ec87ec572a16...78a37327` | `PENDING` | **`EXPIRED`** | `FAILED` (SMTP) | `2026-11-21T15:29:53Z` | `2026-11-23T15:27:53Z` | `null` |
| 2 | `cf038191-4de8-49e4-aa6c-b67f807c1b53` | `DF-KOL-5291` (`Sahyadri Cooperative 1795666179471`) | `***4455` / `p***5@dfarm.in` | `6fb8d3dbccf8...eabd2fd4` | `CONSUMED` | **`ALREADY_CONSUMED`** | `ACCEPTED` (SMTP) | `2026-11-26T04:09:47Z` | `2026-11-28T04:09:43Z` | Consumed `2026-11-26T04:11:16Z` |
| 3 | `ee74bfbb-543e-43ba-a895-a465f4fc91ba` | `DF-GEN-1218` (`Pending Dairy For Resend 1795666276495`) | `***8877` / `p***5@dfarm.in` | `6cb9397275bd...6755c56d` | `PENDING` | **`EXPIRED`** | `ACCEPTED` (SMTP) | `2026-11-26T04:11:21Z` | `2026-11-28T04:11:16Z` | `null` |
| 4 | `1418f9bb-79b1-493c-a4bc-e31d556dc8bd` | `DF-PUN-3490` (`Baramati Sahakari Dairy 310608`) | `***4477` / `a***8@baramatidairy.in` | `77587c73c9b8...ae924a46` | `PENDING` | **`EXPIRED`** | `ACCEPTED` (SMTP) | `2026-11-26T04:28:35Z` | `2026-11-28T04:28:30Z` | `null` |
| 5 | `023de011-f368-44f3-afab-de8b0251f084` | `DF-AHM-2972` (`Sangamner Sahakari Dudh 763818`) | `***8588` / `a***8@sangamnerdairy.in` | `e765c24397c6...6882114f` | `PENDING` | **`EXPIRED`** | `ACCEPTED` (SMTP) | `2026-11-29T09:32:46Z` | `2026-12-01T09:32:46Z` | `null` |

---

## 6. Exact Reason for Zero Matches (Forensic Timeline Proof)

The exposed fingerprint `c1fef8d79442...361c8a16` produces `0` matches in the production control-plane database for one clear, verifiable reason: **the exposed token was never stored in this production database.**

1. **Prototype Origin (`2026-11-16`, Commit `74f2596c`):**
   - Commit `74f2596c3ec1dc9479c7de53280f5cbd9d941d94` (`2026-11-16T20:55:21+05:30`) introduced the hardcoded token in `DairyActivationModal.tsx:85` and `mockBackend.ts:1088,1099,1100` under mock-engine IDs (`id: 'inv_df_san_2813'`, `dairyId: 'dairy_san_1794806486149'`, `adminId: 'admin_san_1794806486149'`, `dairyCode: 'DF-SAN-2813'`, `dairyName: "Anand Malk's"`).
   - Decoding the embedded `mockBackend` timestamp `1794806486149` yields `2026-11-16T05:21:26.149Z` — matching the exact creation date of `74f2596c`.
   - Furthermore, `74f2596c` contained `031_remove_dairy_admin_7507495615.sql` (quarantined before `2026-11-21` in commit `e638850f` on `2026-11-19` so it was never run on the `2026-11-21` production DB).
2. **Production Control-Plane Provisioning Date (`2026-11-21`):**
   - `public.schema_migrations` confirms migrations `001` through `029` (`029_dairy_admin_activation_tokens.sql`) were applied to `fec***sqg.supabase.co` on **`2026-11-21T05:50:49.767Z`–`05:52:43.487Z`** (`030`–`037` on `2026-11-21T06:09:01Z`–`06:09:31Z`) — **5 days after** commit `74f2596c`.
   - Earliest `organizations` and `public.users` timestamps are `2026-11-21T06:09:00.313Z`; earliest `dairy_admin_invitations` row is `2026-11-21T15:29:53.125Z`.
3. **Zero Trace of `DF-SAN-2813` / `"Anand Malk's"` & Distinct Subsequent Record:**
   - Full read-only searches across `organizations`, `dairy_centers`, `dairy_database_mappings`, `pg_database`, `dairy_admin_invitations`, `platform_audit_logs`, and `audit_logs` confirm **`0` records** for `DF-SAN-2813` or `"Anand Malk's"`.
   - When the same operator mobile/email (`***5615` / `p***6@gmail.com`) was later onboarded on `2026-11-21T15:29:53.125Z` for `DF-SAN-6120` (`"Shivshakti Milk's"`), the live backend generated a completely separate 256-bit token (`token_hash: ec87ec572a16...78a37327`, SMTP delivery `FAILED`, now `EXPIRED`).
   - Thus, the exposed token either existed solely in `mockBackend` / local prototype testing on `2026-11-16` or in a discarded pre-`2026-11-21` development database, and **never existed in the live `fec***sqg.supabase.co` production database**.

---

## 7. Whether Owner Action Is Still Required

### Production Database Token Revocation (`--execute`): **NO ACTION REQUIRED**
- **Do NOT run `node scripts/revoke-exposed-activation-tokens.mjs --execute`.**
- The exposed `DF-SAN-2813` token fingerprint (`c1fef8d79442...361c8a16`) does not exist in `dairy_admin_invitations` (`0` matches), and `0` active invitations of any kind exist in production (`1` `CONSUMED`, `4` `EXPIRED`).
- The 4 unrelated expired `PENDING` rows must **not** be mutated or revoked by this security remediation.
- **Google Maps API Keys:** Retained untouched per Owner Decision A.

### Remaining Non-Database Release & Cleanup Actions (Proceed Per Runbook)
While **zero production database action remains for the exposed activation token**, the non-database repository cleanup items documented in [DFARM_GIT_HISTORY_CLEANUP_FINAL_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_GIT_HISTORY_CLEANUP_FINAL_REPORT.md) and [DFARM_EXPOSED_TOKEN_AND_CDP_REVOCATION_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_EXPOSED_TOKEN_AND_CDP_REVOCATION_REPORT.md) can now proceed with this database verification on record:
1. Approve and execute the branch-by-branch `--force-with-lease` push from the verified rewritten mirror (`C:\Users\panka\dfarm-history-cleanup-work\dfarm-clean-mirror.git`) to scrub `.temp/` and the historical `DF-SAN-2813` string from public Git branches (retaining Google Maps API keys unchanged).
2. Submit the GitHub Support cache / read-only PR-ref purge request covering `refs/pull/1..8/head`.
3. Complete the manual Google Account session/device audit (`myaccount.google.com/device-activity` and `/permissions`) for `.temp/chrome-cdp/` if not already completed.
