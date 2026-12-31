# DFarm Customer Mobile App — Conflict Handling & Data Consistency Report (Prompt 3)

## 1. Actual Implemented Conflict Strategy (`SOURCE VERIFIED` + `DATABASE VERIFIED`)
DFarm uses **version-based optimistic conflict detection with mandatory human review for sensitive records** — **NO blind last-write-wins (LWW)** on business/financial entities:
- **Safe Non-Sensitive Drafts (6 types)**: `CLIENT_PREFERENCE_LAST_WRITE`.
- **Read Caches (`RATE_CHART`, minimized profiles/balances/stock)**: `SERVER_AUTHORITATIVE_SNAPSHOT`.
- **Provisional Offline Writes (`MILK_COLLECTION`, `RETAIL_SALE`, `ADVANCE`)**: `MANUAL_REVIEW_REQUIRED`.
- **Backend Conflict Codes (`MobileOfflineSyncService.ts`)**: `SERVER_DELETED`, `CONCURRENT_DEVICE_UPDATE`, `STALE_VERSION`, `RATE_OR_MEASUREMENT_CHANGED` (center unit mismatch on `MILK_COLLECTION`), `IDEMPOTENCY_PAYLOAD_MISMATCH`.

## 2. Executed Conflict Tests

| Test ID | Scenario | Result | Exact Evidence |
|---|---|---|---|
| `P3-SYNC-005` | Server returns `409 CONFLICT` & `403 REJECTED_AUTH` | **`PASS`** | Both persisted as reviewable rows (`openConflicts=2`) with server snapshot preserved |
| `P3-SYNC-006` | Attempt auto `KEEP_LOCAL_RETRY` on sensitive `MILK_COLLECTION` conflict with `explicitHumanReviewConfirmed: false` | **`PASS`** | `antiLwwBlocked=true` (`FORBIDDEN_AUTO_LWW_OVERRIDE`) |
| `be-phase5` test 2 | Multi-device stale optimistic version → `409`, server state preserved | **`PASS` (`pg-mem`)** | `be-phase5-offline-outbox-idempotency.test.mjs.out.log` |
| `P3-SYNC-002` | Cross-org / cross-center event isolation | **`PASS`** | Rejected `OrganizationId mismatch` |
| `be-phase5` test 4 | Actor A→B spoofing, Center A→B escalation, revoked device/center, unapproved farmer | **`PASS` (`pg-mem`)** | `be-phase5-offline-outbox-idempotency.test.mjs.out.log` |

## 3. Gaps Identified
- **Zero Conflict Resolution UI Screen** in `apps/dfarm-customer-app` (`BUG-P2-017`) — users cannot view or resolve `offline_conflicts` rows on mobile!
- **Real 2-device Android conflict test**: **`BLOCKED`** (requires 2 test devices/emulators + unlocked business writes).
