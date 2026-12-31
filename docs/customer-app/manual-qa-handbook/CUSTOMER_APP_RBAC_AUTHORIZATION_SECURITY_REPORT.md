# DFarm Customer Mobile App — RBAC & Function-Level Authorization Security Report (Prompt 4)

## 1. Executed Backend & Client RBAC Proofs

| Check | Suite / Evidence | Result |
|---|---|---|
| Actor isolation (`CUSTOMER` vs `STAFF`, blocks `SUPER_ADMIN`/`PLATFORM_OPERATOR`) | `phase4-2-1-actor-isolation.test.tsx` (7/7), `phase4-5-security-remediation.test.mjs` (**9/9 `pg-mem`**) | **`PASS`** |
| `MILK_BUYER` blocked from `/customers/me`, biometrics, RFID, staff routes | `milk-buyer-identity-and-auth.test.mjs` (**6/6 `pg-mem`**), `milk-buyer-identity-and-routing.test.ts` (5/5) | **`PASS`** |
| Zero client role-label fallback & wildcard (`ALL`/`*`) rejection | `permissions.ts`, `routeGuard.ts` (`CENTER_MANAGER` gets 0 client defaults) | `SOURCE VERIFIED` |
| Center-scoped staff blocked from org-wide endpoints | `phase4-4-1-center-scope-isolation.test.tsx` (6/6), `phase4-4-2-center-isolation.test.mjs` (**8/8 `pg-mem`**) | **`PASS`** |
| Global 401 unauth enforcement across endpoints | `global-401-auth-regression.test.mjs` (**7/7 `pg-mem`**) + 13 live `401` probes | **`PASS`** |
| `phase4-2-shell-and-permissions.test.tsx` | Blocked from compiling by `DairyStoreMobileView.tsx:15` static `ImagePicker` | **`FAIL` (`BUG-P2-001`)** |

## 2. Role → Access Matrix Summary

| Role | Mobile Portal | Allowed Backend Areas | Explicitly Denied |
|---|---|---|---|
| `FARMER_CUSTOMER` | `(main)` | `/customers/me`, `/collections/history`, `/bills`, `/ledger`, `/bonus/my`, `/support`, `/notifications`, `/auth/unified/devices` | `(buyer)`, `(staff)`, `/devices/heartbeat`, other farmers' records, `biometrics` of others |
| `MILK_BUYER` | `(buyer)` | `/buyer/*` (`buyer:*` perms) | `(main)`, `(staff)`, `/customers/me`, `/biometrics/*`, `/identification/*` |
| `STAFF` (7 variants + custom) | `(staff)` | Strictly server-issued `session.permissions` ∩ `dataScope` (org vs assigned centers) | Unpermitted modules, org-wide endpoints when center-scoped, `hasOwnShop` mutation |
| `SUPER_ADMIN` / `PLATFORM_OPERATOR` | **BLOCKED** | Rejected on mobile unified OTP & outbox sync (`PLATFORM_ROLE_FORBIDDEN`) | Zero mobile login/recovery access |

*(No confirmed server-side RBAC bypass was found in tested `pg-mem` suites. Note: `SEC-013` affects post-recovery client routing for `MILK_BUYER`, and `SEC-001` affects legacy Farmer OTP skipping device binding.)*
