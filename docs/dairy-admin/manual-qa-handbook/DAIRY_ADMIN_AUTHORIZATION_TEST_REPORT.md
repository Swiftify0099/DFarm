# DFarm Dairy Admin — Authorization & RBAC Test Report

**दस्तऐवज क्रमांक:** Prompt 4 Report 3 of 8 | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`

## 1. Isolated Backend RBAC Results (`p4-active-results.json` — `pg-mem`)
| Test ID | Role Tested | Action Attempted | Expected | Actual | Result |
|---|---|---|---|---|---|
| `SEC-RBAC-01` | `COLLECTION_OPERATOR` | `POST /api/v1/staff` (privilege escalation to `DAIRY_ADMIN`) | `403` | **`403`** | **PASS** |
| `SEC-RBAC-02` | `COLLECTION_OPERATOR` | `POST /api/v1/dairy-admin/stations/:id/block` | `403` | **`403`** | **PASS** |
| `SEC-RBAC-03` | `COLLECTION_OPERATOR` | `PATCH /api/v1/dairies/:id/config` | `403` | **`403`** | **PASS** |
| `SEC-RBAC-04` | `ACCOUNTANT` | `POST /api/v1/dairy-admin/stations/:id/block` | `403` | **`403`** | **PASS** |
| `SEC-RBAC-05` | `REGISTRATION_OFFICER` | `GET /api/v1/payments/batches` | `403` | **`403`** | **PASS** |
| `SEC-RBAC-06` | `FARMER_CUSTOMER` | `GET /api/v1/audit` | `403` | **`403`** | **PASS** |
| **`SEC-RBAC-07`** | **`CENTER_MANAGER` (`centerId=null`)** | **`POST /stations/:id/block` & `/unblock` on Center A2** | **`403 / 403`** | **`block=200, unblock=409`** | **FAIL (`DA-SEC-001` / `DA-BUG-005` — CRITICAL!)** |
| `SEC-API-01` | `PRIMARY_DAIRY_ADMIN` | `DELETE /api/v1/dairies/admin/by-phone/9999999999` (Super Admin purge) | `403` | **`403`** | **PASS** |

## 2. Authentication, Session & Portal Separation Results
| Test ID | Scenario | Expected | Actual | Result |
|---|---|---|---|---|
| `SEC-AUTH-01` | Missing Bearer JWT | `401` | `401` | **PASS** |
| `SEC-AUTH-02` | Tampered JWT signature | `401` | `401` | **PASS** |
| `SEC-AUTH-03` | `unified_proof` `proofToken` on operational route | `401` | `401` | **PASS** |
| `SEC-AUTH-04` | Revoked JWT after `POST /auth/logout` | `401 TOKEN_REVOKED` | `401 TOKEN_REVOKED` | **PASS** |
| `SEC-OTP-01` | `loadEnv` with `NODE_ENV=production` & `ALLOW_TEST_PREVIEW_OTP=true` | Throw startup error | `threw=true` | **PASS** |
| Portal Gate (P2) | `SUPER_ADMIN` / `MILK_BUYER` login on Dairy Admin | `403 PORTAL_ROLE_FORBIDDEN` | `403` (both) | **PASS** |
| `CENTER_ACCESS_REVOKED` | `authenticate.ts:94-103` revokes session if center assignment removed | `403` | Verified in source & P2/P3 `phase4-4-2` | **PASS** |
