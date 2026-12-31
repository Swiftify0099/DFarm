# DFarm Customer Mobile App — OTP Security Report (Prompt 4)

> **Source**: `services/backend/src/infrastructure/otp/DoveOtpService.ts`, `unified-auth.routes.ts`, `publicDeletion.routes.ts`, `src/services/smsService.ts`. Zero OTP values generated/logged/printed.

| OTP Control | Verified Rule | Status | Evidence |
|---|---|---|---|
| Expiry TTL | `OTP_TTL_MS = 5 min` | `SOURCE VERIFIED` | `DoveOtpService.ts:80-82` |
| Resend cooldown | `RESEND_COOLDOWN_MS = 60 s` | `SOURCE VERIFIED` | `DoveOtpService.ts:80-82` |
| Max verification attempts | `MAX_ATTEMPTS = 5` | `SOURCE VERIFIED` | `DoveOtpService.ts:80-82` |
| Purpose isolation | Separate tables: `admin_otp_challenges`, `customer_otp_challenges`, `unified_otp_challenges` (`UNIFIED_AUTH`, `DEVICE_RECOVERY`, `STAFF_INVITATION`), `otp_rate_limits` | `SOURCE VERIFIED` | `DoveOtpService.ts:143-153` |
| Endpoint rate limits | `unifiedOtpRequestLimiter` 10/min/IP prod; verify 20/min/IP prod; `publicDeletionLimiter` 12/min/IP prod | `SOURCE VERIFIED` | `unified-auth.routes.ts:117,137`, `publicDeletion.routes.ts` |
| `previewOtp` restriction | Returned **ONLY** when `DoveOtpService.isStrictTestMode()` is true | `SOURCE VERIFIED` | `auth.routes.ts:40-55` |
| Client SMS dispatch | Disabled stub (`smsService.ts`); server-only OTP | `SOURCE VERIFIED` | `src/services/smsService.ts` |
| OTP logging / analytics leakage | `0` `console.*` matches for `otp`/`token`/`phone` in non-test `src/` | `STATICALLY VERIFIED` | Prompt 4 static scan |
| Live OTP invalidation & replay test | Not executed against real phones | **`BLOCKED`** | Safety rule (live read-only) |
