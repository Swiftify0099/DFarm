# Production Release Blockers & External Dependencies Inventory

This document separates verified **external/operational release prerequisites** from software-scope code in `Swiftify0099/DFarm`. None of these external artifacts are fabricated or bypassed in code.

## 1. Critical Deployment Blockers

| # | Blocker | Current Repository Evidence | Required Operator / External Action |
|---|---|---|---|
| 1 | **Android Release / Upload Keystore** | `apps/dfarm-customer-app/android/app/build.gradle` strictly enforces `validateReleaseSigning` and blocks debug-key fallback; `signing.properties` / keystore not present in workspace | Generate/supply production upload keystore + `DFARM_UPLOAD_STORE_FILE` / `MYAPP_UPLOAD_*` credentials and configure Play App Signing |
| 2 | **Live PostgreSQL 17 Migration & RLS Execution** | Automated test suite uses `pg-mem`; `scripts/migrate.js --validate-only` validates static SQL checksums across 76 files | Provision live PG17 control-plane + tenant databases, execute migrations `001`–`077`, verify RLS roles & trigger behavior under real PG17 |
| 3 | **Database Backup & Restore Drill** | No live cloud DB backups accessible in local dev workspace | Execute point-in-time snapshot backup & restore verification across control + tenant DBs |
| 4 | **Production HTTPS URLs & Secrets** | Local `.env` / test harnesses use localhost/test secrets | Configure production TLS endpoints (`API_BASE_URL` HTTPS), JWT keys, biometric encryption keys, and Cloudflare/hosting origins |
| 5 | **Live SMS, WhatsApp, Push & Email Credentials** | `SmsNotificationProvider`, `WhatsAppBusinessProvider`, `EmailService` fail closed (`BLOCKED` / `STANDBY_GATEWAY`) when real secrets are absent | Supply verified Dove SMS DLT key, Meta WhatsApp Cloud tokens, FCM service account, and Brevo/Resend/SMTP credentials and verify live test delivery |
| 6 | **Physical AMCU / Analyzer / Scale / RFID / Printer Hardware** | Only synthetic/protocol software simulators exist (`verifiedOnPhysicalHardware: false`); no ESP32 `.ino`/`.cpp` firmware in repo | Supply physical EKOMILK RS232, MAX3232, flashed ESP32 BLE bridge, weighing scale, RFID reader & thermal printer; record site baud & serial frame captures |
| 7 | **MBER Stakeholder Definition** | `MBER_REQUIREMENTS_AND_DECISION.md` marks MBER `BLOCKED_REQUIREMENT` after repo-wide audit found zero formula/schema | Obtain product/finance sign-off on exact MBER domain meaning, schema ownership, formulas, and permissions |
| 8 | **Play Console Policies & App Review** | Data deletion URLs & `AccountDeletionService` software exist | Complete Play Console Data Safety declarations, store listing, privacy links, and internal/production track review |
| 9 | **365-Day Human Support Staffing** | `SupportHelpdeskService` SLA & escalation software is implemented | Establish 365-day support shift roster, on-call contacts, and published SLA commitments |
