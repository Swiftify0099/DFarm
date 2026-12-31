# DFarm Customer Mobile App — API Security Audit Report (Prompt 4)

## 1. Executed API Security Checks
- **Unauthenticated Protection**: `13/13` protected live endpoints returned **`HTTP 401 UNAUTHORIZED`** (`global-401-auth-regression.test.mjs` **7/7 `pg-mem` PASS**).
- **Rate Limiting**: `12/12` rapid Gorilla probes on live `/api/v1` returned **`HTTP 429`**.
- **BOLA / IDOR / RBAC / Center Isolation (`pg-mem`)**: `d1-tenant-isolation-regression` (**3/3**), `phase4-4-2-center-isolation` (**8/8**), `phase4-5-security-remediation` (**9/9**), `phase8-reports-exports-security` (**4/4** — incl. formula-safe CSVs & PII masking), `phase5-offline-outbox-idempotency` (**5/5**).
- **SQL Injection / Input Handling**: Zero raw client SQL concat; backend uses parameterized queries (`$1..$N`). Internal helper `nativeSqlcipherMigration.ts:146` uses `${tbl}` from `sqlite_master` (`SEC-014`, `LOW`).
- **JSON Payload Limit**: Unstaged backend edit in `app.ts:32-52` lowers default JSON body limit to **`1mb`** (16mb restricted to 8 routes).

## 2. API Security Findings
| Finding ID | Sev | Area | Summary |
|---|---|---|---|
| `SEC-001` | **HIGH** | Auth / Device | Legacy `POST /api/v1/auth/customer/verify-otp` skips device binding; `/api/v1/auth` dual-mounted |
| `SEC-002` | **HIGH** | Account Deletion | `AccountDeletionService` ignores `customer_buyer_memberships` on device revoke |
| `SEC-003` | **HIGH** | Biometrics | No cross-customer/reinstall duplicate face dedup |
| `SEC-005` | **MEDIUM** | Idempotency | `biometricUpdateIdempotencyStore` & `registrationIdempotencyStore` are memory-only |
| `SEC-009` | **MEDIUM** | Financial Integrity | Missing `idempotencyKey` on `Advances`, `Ledger` adj, `Bonus`, `Retail` settle, `Feed` |
| `SEC-011` | **MEDIUM** (`SUSPECTED`) | Onboarding | `/identity/face/readiness` returns `401` unauth; client fallback ignores `401` |
| `SEC-012` | **MEDIUM** | Transport | `LegalPrivacyDeletionViews.tsx:150,169,205` uses raw `fetch()` bypassing `apiClient` |
| `SEC-021` | **INFO** | Error Handling | `404` returns `{success, error, meta}` vs `400`/`401` `{success, code, error}` |
