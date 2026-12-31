# DFarm Customer Mobile App — Executive Security Audit Report (Prompt 4 of 5)

> **Date**: `2026-12-31` | **Branch**: `fix/category-aware-milk-measurement-parity` | **Commit**: `4e442b222145177eef9f2469b0224e90670b41c0`  
> **App**: `apps/dfarm-customer-app` (`0` source modifications) | **Mode**: Read-only audit + isolated `pg-mem`/SQLite security tests + APK binary/manifest check + read-only `npm audit`.

## 1. Domain-by-Domain Executive Scorecard (All 18 Domains)

| # | Security Domain | Verdict | Key Evidence / Findings |
|---:|---|---|---|
| 1 | Authentication & OTP | **`PARTIAL / ACTION REQ`** | Unified auth strong (`pg-mem` 7/7); **`SEC-001` (`HIGH`)** legacy OTP skips device binding + dual mount |
| 2 | Authorization & RBAC | **`PASS` (tested scope)** | Zero role-label fallback; `phase4-5` 9/9, `milk-buyer` 6/6, `phase4-4-2` 8/8, `phase8` 4/4 |
| 3 | Account Isolation (Farmer/Buyer/Staff) | **`PASS` (tested scope)** | Strict actor separation verified (`pg-mem` + `node:sqlite`) |
| 4 | Dairy & Tenant Isolation | **`PASS` (tested scope)** | `d1` 3/3, `phase4-4-2` 8/8, `phase5-outbox` 5/5, `P3-SYNC-002` PASS |
| 5 | API Security | **`PARTIAL`** | `13/13` live `401`, `12/12` live `429`; **`SEC-005`**, **`SEC-012`**, **`SEC-021`** |
| 6 | Session & Token Management | **`PARTIAL`** | Atomic refresh rotation + `SecureStore` / Web AES-GCM; **`SEC-004`** (`Math.random()`) |
| 7 | Device Registration & 2-Device Limit | **`PARTIAL / ACTION REQ`** | Trigger + `pg-mem` 7/7 enforced; **`SEC-002` (`HIGH`)** deletion ignores buyer; **`SEC-013`** routing bug |
| 8 | SQLite & Offline Data Protection | **`PARTIAL`** | SQLCipher linked in APK (`159/171`), allowlist lock active, 8/8 PII regex PASS; **`SEC-006`** Auto-Backup omits `database/` |
| 9 | Sensitive Info Storage | **`PASS` (minor LOW)** | Zero secrets/tokens in plaintext prefs; `SEC-016` Web cart, `SEC-020` locale |
| 10 | Android App Security | **`PARTIAL`** | `debuggable=false`, `cleartext=false`, `validateReleaseSigning`, 2 guarded exported comps; **`SEC-007`**, **`SEC-008`**, **`SEC-015`** |
| 11 | Network & TLS Security | **`PASS` (static)** | HTTPS enforced in release; zero trust-all; **`SEC-012`** raw `fetch()`; **`SEC-019`** no pinning |
| 12 | Face Recognition & Biometrics | **`ACTION REQ`** | 0 `.onnx` in APK, Tier 5 offline ban; **`SEC-003` (`HIGH`)** no cross-customer/reinstall dedup; **`SEC-011` (`SUSPECTED`)** |
| 13 | BLE & Hardware Security | **`PARTIAL`** | Strict keypad regex + CRC-16; **`SEC-018`** offline keypad + residual passcodes; physical HW `BLOCKED` |
| 14 | Third-Party Dependencies | **`ACTION REQ`** | `npm audit`: **`39`** total (`1 CRIT` transitive `cross-spawn`, **`6 HIGH` incl. direct `zod` `SEC-022`**, `32 MOD`) |
| 15 | Secrets & Configuration | **`PASS`** | `0` hardcoded secrets in `src/`; `0` `.env`/keystores tracked in Git |
| 16 | Logging, Privacy & Audit Trails | **`PASS`** | 8 benign `console.*`, `0` sensitive hits; `phase8` CSV/PII masking 4/4; `account-deletion` 9/9 |
| 17 | Business Logic Abuse | **`PARTIAL`** | `hasOwnShop` immutable + Fresh Milk open; **`SEC-009`**, **`SEC-010`** missing/rotating idempKeys |
| 18 | Security Regression Risks | **`ACTION REQ`** | **4 broken Jest suites (`BUG-P2-001`)** blind permission/security screen regressions |

## 2. Exact Totals
- **Security Test Cases (`CUSTOMER_APP_SECURITY_TEST_EXECUTION_SHEET.csv`)**: **`40`** (`25 PASS`, `10 FAIL`, `4 BLOCKED`, `1 NOT APPLICABLE`).
- **Deduplicated Security Findings (`CUSTOMER_APP_SECURITY_FINDINGS_REGISTER.md`)**: **`23`** (`0` app-runtime `CRITICAL` [1 transitive `cross-spawn` `CRITICAL` advisory grouped in `SEC-023`], **`4 HIGH`**, **`11 MEDIUM`**, **`5 LOW`**, **`3 INFORMATIONAL`**; **`22 CONFIRMED`**, **`1 SUSPECTED`**).
- **Android Runtime & Live Active Pentest**: **`BLOCKED`** (`BUG-P2-005` host RAM / 0 USB devices; live writes prohibited).
