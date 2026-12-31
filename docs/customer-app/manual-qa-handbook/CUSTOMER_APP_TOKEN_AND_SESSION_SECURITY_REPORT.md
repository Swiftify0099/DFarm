# DFarm Customer Mobile App — Token, Session & Refresh Security Report (Prompt 4)

| Artifact / Control | Actual Implementation | Status | Evidence |
|---|---|---|---|
| Signing algorithm & TTL | HS256 JWT; access `24h` (guest `1h`), refresh `30d` | `SOURCE VERIFIED` | `HmacJwtTokenService.ts` |
| Single-use refresh rotation | Atomic `INSERT INTO revoked_tokens` (`tryConsumeSingleUseToken`); replays rejected `401 TOKEN_REVOKED`; fails closed `503` if DB down | `SOURCE VERIFIED` + Jest `auth-401-refresh` (2/2 PASS) | `TokenRevocationService.ts:122-147` |
| Device-bound session revocation | Increments `session_version`, revokes `global_mobile_app_sessions` + JTIs; forces `401 MOBILE_DEVICE_REVOKED` immediate client logout | `SECURITY TEST VERIFIED` (`pg-mem` 7/7) | `PersonalDeviceService.ts:928-1193`, `api-client.ts` |
| Native token storage | `expo-secure-store` (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`) | `SOURCE VERIFIED` | `secure-storage.ts` |
| Web token storage | Memory + AES-256-GCM encrypted `sessionStorage` (non-extractable key in IndexedDB `ddfarm_web_keystore_v1`); only `ddfarm_preferred_locale` in plaintext `localStorage` | `SECURITY TEST VERIFIED` (unit) | `phase7-web-storage-security.test.ts` (1/1 PASS) |
| Logout clearing | Clears session tokens, **intentionally preserves** `inst_`/`cred_` & `ddfarm_preferred_locale` | `SOURCE VERIFIED` | `secure-storage.ts:647-668` |
| Offline sync on expired token | `P3-SYNC-008`: `401` sets `PAUSED_AUTH`, preserves outbox without deletion | **`SECURITY TEST VERIFIED`** (`node:sqlite`) | `p3-harness-results.json` |
| Predictable client IDs (`Math.random()`) | Used in 5 non-crypto ID helpers (`checkout.tsx:38`, `queryLifecycle.ts:132`, `faceEnrollmentService.ts:140`, `api-client.ts:194`, `operations.service.ts:130`) | **`FAIL` (`SEC-004`, `MEDIUM`)** | Static scan (keys should use CSPRNG; encryption keys already do!) |
| Hardcoded tokens in source | **0** hits (`eyJ...`, `AKIA...`, `AIza...`, `PRIVATE KEY`, `ghp_`, `sk-`) | `STATICALLY VERIFIED` | Prompt 4 static scan |
| Android Keystore runtime persistence | Not executed on device | **`BLOCKED`** | `BUG-P2-005` |
