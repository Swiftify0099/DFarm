# DFarm Customer Mobile App — Device Registration & Session Security Report (Prompt 4)

| Policy Requirement | Actual Implementation | Verification Status | Finding ID |
|---|---|---|---|
| **Maximum 2 active devices (`PRIMARY` + `SECONDARY`)** | Per-person mutex + `FOR UPDATE` + partial unique indexes + DB trigger `enforce_max_two_active_mobile_devices()`; 3rd returns `409 DEVICE_LIMIT_REACHED` | **`SECURITY TEST VERIFIED`** (`pg-mem` `unified-auth` 7/7) | — |
| **Device proof & anti-spoofing** | HMAC-SHA256 hashed `deviceCredential` + global active uniqueness indexes (`installationId`, `credential`, `pubkey`) | **`SOURCE VERIFIED`** + `pg-mem` | — |
| **Explicit revocation invalidates session** | Direct `PRIMARY` revoke blocked (`403 PRIMARY_RECOVERY_REQUIRED`); `SECONDARY` revoke increments `session_version` + revokes JTIs → `401 MOBILE_DEVICE_REVOKED` | **`SECURITY TEST VERIFIED`** (`pg-mem`) | — |
| **Reinstall behavior** | Preserved creds = idempotent; wiped storage = consumes `SECONDARY` (alert to `PRIMARY`) or hits `409` | **`SOURCE VERIFIED`** | — |
| **Account deletion buyer-membership bug** | `AccountDeletionService.ts:1288-1318` checks `customer_dairy_memberships` + `users`, **ignores `customer_buyer_memberships`**! | **`FAIL` (`SEC-002`, `HIGH`)** | **`SEC-002`** / `BUG-P2-020` |
| **Legacy auth bypasses device binding** | `/api/v1/auth/customer/verify-otp` issues JWT without `mobileDeviceId` | **`FAIL` (`SEC-001`, `HIGH`)** | **`SEC-001`** |
| **Device recovery routing bug** | `device-recovery.tsx:100-104` missing `MILK_BUYER` → `/(buyer)` branch | **`FAIL` (`SEC-013`, `MEDIUM`)** | **`SEC-013`** / `BUG-P2-013` |
| **Buyer Device Security UI** | `(buyer)/profile.tsx` has no link to manage/revoke devices | **`GAP`** | `BUG-P2-026` |
| **Real 3-device Android test** | Never run against real owner devices | **`BLOCKED`** | Safety rule |
