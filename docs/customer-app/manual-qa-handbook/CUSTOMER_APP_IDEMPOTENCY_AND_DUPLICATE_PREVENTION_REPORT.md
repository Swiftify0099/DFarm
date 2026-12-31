# DFarm Customer Mobile App — Idempotency & Duplicate Prevention Report (Prompt 3)

| Layer / Operation | Mechanism | Executed Proof | Gaps / Defects Found |
|---|---|---|---|
| **Local SQLite Outbox (`outbox_events`)** | `UNIQUE (organization_id, idempotency_key)` + canonical JSON payload match | **`P3-SYNC-001` PASS**: same key + same payload → `deduplicated=true`; same key + tampered payload → throws `IDEMPOTENCY_KEY_REUSE_CONFLICT` | None in SQLite layer |
| **Backend Mobile Outbox (`072`)** | `uq_mobile_offline_outbox_org_idem` + SHA-256 `request_hash` + per-key async lock | **`be-phase5-offline-outbox-idempotency` PASS (5/5)**: concurrent identical CREATEs deduplicated without duplicate side effects | `d4-offline-outbox-sync` timed out at 90s |
| **Staff Milk Collection (`MilkCollectionModuleView`)** | `intakeAttemptKey` + `hasSubmittedPacketSignature` | Static verified | **BUG (`BUG-P2-023`)**: `intakeAttemptKey` rotates on **every keystroke**, and duplicate packet signature check is skipped on `MANUAL_OVERRIDE`! |
| **Staff Billing / Ledger / Advances / Bonus / Retail / Feed** | Mixed | Static verified (Prompt 1/2) | **GAPS**: `payIdempKey` & `cbIdempKey` rotate only on amount edit; **NO idempotency keys** on `Advances` (5 mutations), `Ledger` adj, `Bonus`, `Retail` balance payment, `Feed` (5 mutations)! |
| **Registration & Biometrics (`customers.routes.ts`)** | `registrationIdempotencyStore` & `biometricUpdateIdempotencyStore` | Static verified | **GAP**: Both stores are **in-memory only** (15m TTL, max 1000) — lost on backend restart! |
| **Predictable Client Key Generation** | `Math.random()` | Static verified | **`checkout.tsx`**, **`faceEnrollmentService.ts`**, **`queryLifecycle.ts`**, **`api-client.ts`**, **`operations.service.ts`** use `Math.random()` instead of CSPRNG (audit in Prompt 4!) |
| **Face Duplicate Template Prevention** | DB 1 active per `(customer_id, model_version_id)`; code `MAX_ACTIVE_TEMPLATES_PER_CUSTOMER = 3` | Source verified | **GAP (`CM-FACE-005`)**: Zero cross-customer or reinstall embedding dedup; 4th template **silently supersedes** oldest active |
| **Buyer Checkouts (`086`)** | `uq_buyer_checkout_idemp (buyer_membership_id, idempotency_key)` | Verified in `prompt5` backend suite (pending completion) | `checkout.tsx` builds key with `Math.random()` |
