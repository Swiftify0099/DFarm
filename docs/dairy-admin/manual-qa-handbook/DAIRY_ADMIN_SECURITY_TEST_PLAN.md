# DFarm Dairy Admin — Security Test Plan (Mapped to Canonical IDs)

**दस्तऐवज क्रमांक:** Prompt 4 Report 1 of 8 (DFarm Dairy Admin Industrial QA — Security Audit)  
**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Environment:** `LOCAL ISOLATED pg-mem + EXPRESS` (`NODE_ENV=test`, `REQUIRE_REAL_POSTGRES=0`) + Static Code Audit (`295` BE / `71` FE files) + `npm audit --omit=dev`.  
**Live Remote Safety Rule:** `.env` points to `fecxjzwookyirqbptsqg.supabase.co` / `dfarm-backend.onrender.com` — **0 active security tests sent to live remote hosts!**

---

## 1. Security Categories, Planned Tests & Status Matrix

| Category | Planned | Executed | Passed | Failed | Blocked (Live/HW) | Evidence / Ref |
|---|---|---|---|---|---|---|
| 1. Authentication & JWT Lifecycle (`DA-AUTH-001..006`) | 6 | 5 | 4 | 0 | 1 (live SMS OTP) | `SEC-AUTH-01..03`, `global-401-auth-regression`, `unified-auth` |
| 2. OTP Security (`DA-AUTH-001`, `004`) | 4 | 2 | 2 | 0 | 2 (live Dove SMS prod env) | `SEC-OTP-01`, `DoveOtpService.ts` |
| 3. Session & Logout Revocation (`DA-SHELL-008`, `010`) | 4 | 4 | 4 | 0 | 0 | `SEC-AUTH-04`, P2 Playwright `P2_002` |
| 4. RBAC & Backend Permission Enforcement (`DA-STAFF-*`, `DA-DEV-003`) | 8 | 7 | 6 | **1 (`DA-BUG-005`)** | 1 (custom override live FE drift) | `SEC-RBAC-01..07`, `permissions.ts` |
| 5. Multi-Dairy Tenant Isolation & IDOR/BOLA (`MOD-04..MOD-31`) | 6 | 5 | 5 | 0 | 1 (live multi-DB pool) | `SEC-TEN-01..05`, `d1-tenant-isolation`, `phase4-4-2`, `phase4-7` |
| 6. API Security & Super Admin Separation | 3 | 3 | 3 | 0 | 0 | `SEC-API-01`, `dairies.routes.ts:2708-2709` |
| 7. Input Validation & SQL/XSS Injection | 3 | 3 | 3 | 0 | 0 | `SEC-INJ-01`, `static-scan.json` |
| 8. Mass Assignment & `hasOwnShop` / Fresh Milk | 3 | 3 | 2 | **1 (`DA-BUG-006`)** | 0 | `SEC-MASS-01`, `P3-CFG-001`, `P3-BKO-001` |
| 9. Web/Browser Headers, CORS, Storage & CSP | 4 | 3 | 3 | 0 | 1 (live HTTPS HSTS header probe) | `SEC-HDR-01`, `app.ts`, `cors.ts`, `client.ts` |
| 10. Rate Limiting & Abuse Protection | 2 | 1 | 1 | 0 | 1 (live Redis/multi-instance) | `rate-limit.ts` (static audit) |
| 11. External Integrations & Secrets | 2 | 2 | 2 | 0 | 0 | `static-scan.json` (`0` hardcoded secrets) |
| 12. Audit Log Integrity (`DA-AUDIT-001`) | 2 | 1 | 0 | **1 (`DA-BUG-003`)** | 1 (live DB append-only ACL) | P2 crash on null `actorRole` |
| 13. Dependency Security (`npm audit --omit=dev`) | 1 | 1 | 0 | **1 (`15` advisories)** | 0 | `npm-audit.json` (`1 crit, 6 high, 8 mod`) |
| **Total Active Checks (`p4-active-results.json`)** | **21** | **21** | **20** | **1 (`SEC-RBAC-07`)** | *(Live remote tests separate)* | `p4-active-results.json` |

> **Honesty Disclaimer:** Do NOT interpret `20/21` isolated checks as "100% secure." Live production env flags (`ALLOW_TEST_PREVIEW_OTP`, `CORS_ALLOWED_ORIGINS`), multi-instance rate limiting, physical DB least-privilege ACLs, and `15` npm advisories require live/deployment verification and Prompt 5 remediation.
