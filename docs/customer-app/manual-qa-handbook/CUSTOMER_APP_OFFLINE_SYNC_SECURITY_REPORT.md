# DFarm Customer Mobile App — Offline Outbox & Sync Security Report (Prompt 4)

| Attack / Integrity Check | Executed Result | Status | Evidence |
|---|---|---|---|
| Tampered `organizationId` / `centerId` / `actorId` in outbox | Rejected client-side (`P3-SYNC-002`) AND server-side (`be-phase5` test 4) | **`SECURITY TEST VERIFIED`** | `p3-harness-results.json`, `be-phase5` (5/5) |
| Unsupported aggregate / credential fields in outbox | Rejected `422` (`be-phase5` test 3) + client `FORBIDDEN_CREDENTIAL_KEYS` | **`SECURITY TEST VERIFIED`** | `be-phase5` (5/5) |
| Biometrics / settlements via offline outbox | Permanently blocked (`P3-POL-002`, `BIOMETRIC_OFFLINE_SYNC_PROHIBITED`, `ONLINE_ONLY_OPERATION_PROHIBITED`) | **`SECURITY TEST VERIFIED`** | `p3-harness-results.json` |
| Revoked device / center submitting pending sync | Server rejects (`be-phase5` test 4) | **`SECURITY TEST VERIFIED`** (`pg-mem`) | `be-phase5` (5/5) |
| Expired / revoked session (`401`) during sync | Halts `PAUSED_AUTH`, retains outbox safely (`P3-SYNC-008`) | **`SECURITY TEST VERIFIED`** (`node:sqlite`) | `p3-harness-results.json` |
| Tampered payload reusing existing `idempotencyKey` | Client throws `IDEMPOTENCY_KEY_REUSE_CONFLICT` (`P3-SYNC-001`); server checks SHA-256 `request_hash` (`409`) | **`SECURITY TEST VERIFIED`** | `p3-harness-results.json`, `072` SQL |
| Blind LWW overwrite of sensitive records | Blocked `FORBIDDEN_AUTO_LWW_OVERRIDE` (`P3-SYNC-006`) | **`SECURITY TEST VERIFIED`** (`node:sqlite`) | `p3-harness-results.json` |
| Logout / account switch with pending queue | Outbox preserved & strictly isolated per actor (`P3-SYNC-007`) | **`SECURITY TEST VERIFIED`** (`node:sqlite`) | `p3-harness-results.json` |
| Missing `idempotencyKey` on online Staff writes | `Advances` (5), `Ledger` adj, `Bonus`, `Retail` settle, `Feed` (5) lack keys; `MilkCollection` rotates per keystroke | **`FAIL` (`SEC-009`, `SEC-010`, `MEDIUM`)** | Static audit |
| Live `POST /sync/outbox/batch` unauth probe | Hit global `429` limiter (Prompt 2 `GET /status` returned `401`) | **`API VERIFIED`** | `live-api-readonly-observations.json` |
