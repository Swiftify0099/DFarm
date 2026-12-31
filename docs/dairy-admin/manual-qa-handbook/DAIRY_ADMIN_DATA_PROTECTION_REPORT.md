# DFarm Dairy Admin — Data Protection, Secrets & Dependency Security Report

**दस्तऐवज क्रमांक:** Prompt 4 Report 6 of 8 | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`

## 1. Encryption at Rest, Token Storage & Secret Scanning
- **Hardcoded Secrets Scan (`295` BE + `71` FE files):** **0 hits** for AWS keys (`AKIA...`), PEM private keys, live `sk-` API keys, or Google `AIza...` keys.
- **Production Startup Guard (`env.ts:286`, `SEC-OTP-01`):** **PASS** — refuses startup if `NODE_ENV=production` and `ALLOW_TEST_PREVIEW_OTP=true`; enforces key entropy/length checks (`KNOWN_INSECURE_SECRETS`). Local dev `.env` has `ALLOW_TEST_PREVIEW_OTP=true` (`DA-SEC-013` — confirm `false` in Render prod).
- **Frontend Token Storage (`client.ts:337-477`):** Active JWT & refresh tokens stored in **AES-GCM encrypted `sessionStorage` (`dfarm_admin_sec_session_v1`)** with IndexedDB keystore; `localStorage` lines `337-340` are solely one-time legacy migration + `scrubLegacyLocalStorageAuth()`. Only `I18nContext` language preference uses `localStorage`.
- **Frontend XSS / Console / Source Maps:** **0** `dangerouslySetInnerHTML`/`innerHTML`/`eval` hits across `71` FE files; **0** `console.log(token|otp|password|secret)` hits; `vite.config.ts` does **NOT** enable `sourcemap: true`.
- **Encrypted Sensitive DB Fields (Source Verified):** `dairy_database_mappings` URI (AES-256-GCM), `customers.bank_account_number` (AES-256-GCM + masked column), `face_enrollments` templates (AES-256-GCM), `device_calibration_configs` passcodes (vaulted).
- **Audit Log Protection:** Append-only tables (`ledger_entries`, `annual_bonus_audit_logs`, `dairy_support_ticket_history`, `account_deletion_audit_events`, `customer_buyer_membership_audit_events`), **HOWEVER** `AuditLogViewer` crashes on null `actorRole` (`DA-SEC-004` / `DA-BUG-003`).

## 2. Dependency Security Scan (`npm audit --omit=dev`)
**Total Production-Tree Advisories:** **`15`** (**CRITICAL: `1`**, **HIGH: `6`**, **MODERATE: `8`**, **LOW: `0`** — `DA-SEC-002`):
| Package | Severity | Direct? | Summary |
|---|---|---|---|
| `cross-spawn` | **CRITICAL** | No | Command/argument injection on Windows when spawning batch files |
| `zod` | **HIGH** | **Yes** | Memory exhaustion while validating oversized constrained collections |
| `ws` | **HIGH** | No | Memory exhaustion DoS via retained backing buffers |
| `node-forge` | **HIGH** | No | RSA multi-prime & certificate encoding flaws |
| `js-yaml` | **HIGH** | No | Uncontrolled resource consumption |
| `domutils` / `css-select` | **HIGH** | No | Excessive CPU / quadratic parsing on deeply nested docs |
| `axios` | **MODERATE** | **Yes** | `allowAbsoluteUrls` bypass with slash-only `baseURL` |
| `expo`, `@expo/fingerprint`, `react-native-svg`, `minimatch`, `css-what`, `terser`, `ua-parser-js` | **MODERATE** | Mixed | Mobile/build transitive advisories (Expo workspace) |
