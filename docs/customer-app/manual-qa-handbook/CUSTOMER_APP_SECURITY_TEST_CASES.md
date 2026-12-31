# DFarm Customer Mobile App — Security Test Cases & Execution Summary (Prompt 4)

Full row-by-row spreadsheet: **`CUSTOMER_APP_SECURITY_TEST_EXECUTION_SHEET.csv`** (**40** test cases covering all 18 security domains, 14 required columns).

| Domain | Test Cases | Passed | Failed | Blocked / Not Run / N/A |
|---|---|---:|---:|---:|
| Auth, OTP & Enumeration | `SEC-TC-001..005` | 3 | 1 (`SEC-001`) | 1 (live OTP brute-force `BLOCKED`) |
| Token, Session & Refresh | `SEC-TC-006..009` | 3 | 1 (`SEC-004`) | 0 |
| RBAC & Actor Isolation | `SEC-TC-010..013` | 4 | 0 | 0 |
| Multi-Tenant & Center Isolation | `SEC-TC-014..017` | 3 | 0 | 1 (live dual-tenant Android `BLOCKED`) |
| API Security & Rate Limit | `SEC-TC-018..021` | 2 | 1 (`SEC-012`) | 1 (`SEC-011` `NOT RUN`/needs guest token) |
| SQLite, Backup & Local Data | `SEC-TC-022..025` | 2 | 1 (`SEC-006`) | 1 (Android WAL/backup `BLOCKED`) |
| Offline Outbox & Sync Security | `SEC-TC-026..028` | 2 | 1 (`SEC-009`) | 0 |
| Devices & Account Deletion | `SEC-TC-029..031` | 1 | 2 (`SEC-002`, `SEC-013`) | 0 |
| Face & Biometrics | `SEC-TC-032..034` | 1 | 1 (`SEC-003`) | 1 (real face N/A safety) |
| Android Manifest, TLS & Secrets | `SEC-TC-035..038` | 3 | 1 (`SEC-007`) | 0 |
| Privacy, Business Logic & Supply Chain | `SEC-TC-039..040` | 1 | 1 (`SEC-022`/`023`) | 0 |
| **TOTAL** | **40** | **25** | **10** | **5** (`4 BLOCKED`, `1 N/A`) |
