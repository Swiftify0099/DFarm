# DFarm Offline Entity Policy & Synchronization Architecture (D4)

> **Source of truth:** [offlineDataPolicy.ts](file:///apps/dfarm-customer-app/src/offline/offlineDataPolicy.ts), [security.ts](file:///apps/dfarm-customer-app/src/offline/security.ts), [OfflineBusinessOperations.ts](file:///apps/dfarm-customer-app/src/offline/OfflineBusinessOperations.ts), [MobileOfflineSyncService.ts](file:///services/backend/src/application/services/MobileOfflineSyncService.ts)

## 1. Purpose
Previously, Phase 5/6 offline security blocked 14 business entity types on unencrypted storage and unverified storage adapters. D4 replaces blanket opacity with an explicit 5-tier classification enforced symmetrically across mobile/PWA storage guards and `POST /api/v1/sync/outbox/batch`.

---

## 2. Five-Tier Entity Classification Matrix

| Tier | Entities | Encrypted-at-Rest Required | Offline Read Cache | Offline Write Allowed | Conflict & Approval Rule |
|---|---|---|---|---|---|
| **1. `SAFE_ENCRYPTED_STORAGE`** | `RATE_CHART`, `STAFF_SHIFT_CHECKLIST_DRAFT`, `SCALE_READING_LOG_DRAFT`, `HARDWARE_ADAPTER_DIAGNOSTIC_LOG`, `LOCAL_SHIFT_NOTE_DRAFT`, `CUSTOMER_SUPPORT_DRAFT`, `UI_PREFERENCE_SNAPSHOT` | Business rates require SQLCipher / AES-GCM; non-PII operational drafts permitted on SQLite | Yes (rates 24h TTL; non-PII operational drafts) | Non-PII operational drafts & read-only synced caches | Auto-server or manual review per entity; `RATE_CHART` uses `SERVER_WINS` |
| **2. `LIMITED_MINIMIZED_CACHE`** | `CUSTOMER_PROFILE`, `STAFF_PROFILE`, `STOCK`, `INVENTORY` | Yes (mandatory SQLCipher / WebCrypto AES-GCM) | Yes (24h max retention; strictly allowlisted keys only; e.g. `customerId`, `farmerCode`, `maskedDisplayName`, `centerId`, `status`) | No (`READ_CACHE` only) | `SERVER_WINS` (read-only snapshot) |
| **3. `PROVISIONAL_OFFLINE_WRITE`** | `MILK_COLLECTION`, `RETAIL_SALE`, `ADVANCE` | Yes (mandatory SQLCipher / WebCrypto AES-GCM) | Only pending provisional local state | Yes (staff-only; explicit `KG` / `LITERS` unit; `CASH` / `CREDIT_LEDGER` only for retail; never externally confirmed) | `MANUAL_REVIEW` (`REQUIRES_REVIEW`); blind Last-Write-Wins (`FORBIDDEN_AUTO_LWW_OVERRIDE`) rejected without `explicitHumanReviewConfirmed: true`; server measurement drift flags `RATE_OR_MEASUREMENT_CHANGED` |
| **4. `ONLINE_ONLY`** | `FARMER_LEDGER`, `BILL_PAYMENT`, `PAYMENT`, `BONUS`, `BULK_DISPATCH` | N/A | No authoritative offline persistence | No (`OFFLINE_ONLINE_ONLY_ENTITY_BLOCKED`) | Requires live online server & payment/ledger locks |
| **5. `PROHIBITED_LOCAL_PERSISTENCE`** | `BIOMETRIC_DATA` | N/A | Never (`SECURITY_BIOMETRIC_LOCAL_PERSISTENCE_PROHIBITED`) | Never (`BIOMETRIC_OFFLINE_SYNC_PROHIBITED`) | Raw facial embeddings/templates must never persist locally or flow through outbox sync |

---

## 3. Security & Storage Invariants

1. **Encrypted Storage Boundary:** Verified Android `expo-sqlite` SQLCipher (`SecureStore` keys) and Web IndexedDB (`ddfarm_customer_offline_v1`) WebCrypto AES-GCM encryption protect business entities. Any unencrypted backend (`isEncryptedAtRest = false`) or strict legacy allowlist lock (`strictNonSensitiveAllowlistEnforced = true`) fails closed on business caches/provisional writes.
2. **External Bank / UPI Prohibition:** Offline provisional writes asserting `externallyConfirmed: true`, `bankVerified: true`, or `paymentMode: 'UPI' | 'ONLINE' | 'BANK_TRANSFER'` are rejected both client-side (`OFFLINE_EXTERNAL_PAYMENT_CONFIRMATION_PROHIBITED`) and server-side (`MobileOfflineSyncService`).
3. **Measurement Unit Fidelity:** Offline `MILK_COLLECTION` events must explicitly include `'KG'` or `'LITERS'`. During sync, `MobileOfflineSyncService` cross-checks `center_settings.weight_measurement_unit`; any mismatch records a `CONFLICT` (`RATE_OR_MEASUREMENT_CHANGED`) for supervisor review instead of corrupting stock/ledger ledgers.
4. **Session Expiry, Device Revocation & Logout:** On HTTP `401` (`PAUSED_AUTH`), HTTP `403` (`REJECTED_AUTH`), tenant change, or logout, `SyncCoordinator` pauses active transfers without deleting pending outbox records. Outbox rows are strictly keyed by `(organizationId, actorType, actorId, deviceId)`.
5. **Collection PWA IndexedDB Preservation:** `apps/dfarm-collection-app` preserves `DFARM_INDEXEDDB_NAME = 'dfarm_collection_local_db'` at schema version `4` without renaming, downgrading, or clearing operator offline captures.
