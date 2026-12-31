# DFarm Customer Mobile App — Dynamic Security Test Report (Prompt 4)

## Executed Dynamic Tests (Isolated `pg-mem` + Disk `node:sqlite` + Safe Live Read-Only)

| Suite / Test | Environment | Result | Security Controls Dynamically Verified |
|---|---|---|---|
| `d1-tenant-isolation-regression.test.mjs` | Express + `pg-mem` | **`PASS` (`3/3`)** | Cross-tenant isolation (`DAIRY-A` vs `DAIRY-B`) |
| `phase4-5-security-remediation.test.mjs` | Express + `pg-mem` | **`PASS` (`9/9`)** | RBAC, permission denial, privilege escalation blocks |
| `global-401-auth-regression.test.mjs` | Express + `pg-mem` | **`PASS` (`7/7`)** | Missing/invalid/expired tokens rejected `401` |
| `phase4-4-2-center-isolation.test.mjs` | Express + `pg-mem` | **`PASS` (`8/8`)** | Center-scoped staff blocked from other centers |
| `phase8-reports-exports-security.test.mjs` | Express + `pg-mem` | **`PASS` (`4/4`)** | Report RBAC, revoked assignment denial, PII masking, formula-safe CSV |
| `phase5-offline-outbox-idempotency.test.mjs` | Express + `pg-mem` | **`PASS` (`5/5`)** | Outbox spoofing/center escalation/secret payload/revoked device |
| `unified-auth-and-device-security.test.mjs` | Express + `pg-mem` | **`PASS` (`7/7`)** | 2-device limit, 3rd device `409`, revoke invalidation |
| `milk-buyer-identity-and-auth.test.mjs` | Express + `pg-mem` | **`PASS` (`6/6`)** | `MILK_BUYER` isolation from Farmer/Biometrics |
| `account-deletion-compliance.test.mjs` | Express + `pg-mem` | **`PASS` (`9/9`)** | Enumeration defense, multi-dairy concurrency, RLS immutability |
| `p3-sqlite-sync-gorilla.test.ts` | Disk `node:sqlite` | **`PASS` (`18/18`)** | PII regex, cross-org reject, anti-LWW, tampered idempKey, `401 PAUSED_AUTH` |
| Live unauth protected probes | Live Render (read-only) | **`PASS` (`13/13` `401`)** | No unauth data leaks |
| Live Gorilla rate-limit burst | Live Render (read-only) | **`PASS` (`12/12` `429`)** | Active global `/api/v1` rate limiting |

**Dynamic Tests `BLOCKED` (Safety / Env)**: Native Android runtime attacks (session restore after kill, Keystore/Auto-Backup restore, airplane-mode sync tamper, BLE sniffing, TLS interception), live OTP brute-force, live cross-tenant manipulation, live device revocation.
