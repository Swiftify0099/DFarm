# DFARM – PHASE 25A: CUSTOMER APP SSE FALLBACK POLLING FIX (`P24-CUST-002`)

**Priority:** P0  
**File Modified:** `apps/dfarm-customer-app/src/features/realtime/useCustomerRealtimeSync.ts`  
**Tests Added:** `apps/dfarm-customer-app/src/test/phase25-refetch-loop-and-sse-polling.test.tsx`  
**Classification:** **`SOURCE VERIFIED` / `TEST VERIFIED`** (`Android runtime`: **`NOT VERIFIED`**)

---

## 1. Root Cause Analysis

When SSE was not in `'CONNECTED'` state, `useCustomerRealtimeSync.ts` ran a fixed `setInterval(..., 8000)` that invalidated four broad query prefixes (`['collection']`, `['ledger']`, `['bills']`, `['customers', 'profile']`), causing ~6 GET requests every 8 seconds (~45 req/min per disconnected client):

- Created a separate interval timer per hook mount.
- Lacked single-flight coordination between `RESYNC_REQUIRED`, AppState foreground resume, and interval ticks.
- Did not pause while offline.
- Ignored HTTP `429 Retry-After` directives and had no adaptive backoff on repeated failures.

---

## 2. Changes Implemented

- **Module-level per-session fallback coordinator (`sessionFallbackCoordinators`):**
  - Keyed by `${dairyId}|${customerId}` with `refCount` lifecycle management — multiple mounts share **exactly one** coordinator and **one** fallback timer.
  - Cleaned up cleanly when the last mount for that session unmounts; unmounting a secondary mount no longer marks the primary mount disconnected.
- **Controlled adaptive fallback schedule:**
  - `CUSTOMER_SSE_FALLBACK_MIN_INTERVAL_MS = 30_000` (replaces fixed `8_000ms` storm).
  - Exponential backoff on repeated failures: `30s → 60s → 120s → 240s → 300s` (`CUSTOMER_SSE_FALLBACK_MAX_INTERVAL_MS = 300_000`).
  - Repeated SSE ticket/stream failures do **not** reset or starve an already-armed fallback timer (caught and fixed during Phase 25 testing).
- **Single-flight resync & cooldown:**
  - `inFlightResync` prevents overlapping resync cycles across interval ticks, foreground resume, online reconnect, and concurrent `RESYNC_REQUIRED` SSE events.
  - `CUSTOMER_SSE_RESYNC_COOLDOWN_MS = 5_000` deduplicates burst `RESYNC_REQUIRED` / foreground / reconnect triggers.
- **Active-only refetch (preserves eventual consistency without waking inactive modules):**
  - Marks prefixes stale via `invalidateQueries({ queryKey: prefix, refetchType: 'none' })` so inactive tabs refresh on next open (never stale indefinitely).
  - Immediately refetches only mounted/active queries via `refetchQueries({ queryKey: prefix, type: 'active' }, { throwOnError: true, cancelRefetch: false })`.
  - Preserves the complete domain event-to-query invalidation map (`COLLECTION_*`, `LEDGER_UPDATED`, `FEED_SALE_RECORDED`, `PAYMENT_RECORDED`, `BILL_GENERATED`, `CUSTOMER_UPDATED`).
- **Offline, background, and HTTP 429 handling:**
  - Pauses both fallback polling and SSE reconnect timers when `AppState !== 'active'` or `navigator.onLine === false`.
  - Resumes safely on foreground resume and browser `online` events via the single-flight coordinator.
  - Parses HTTP `429 Retry-After` (both seconds and HTTP-date) on web SSE ticket requests, native XHR status `429`, and failed active query refetches, pushing both reconnect and fallback delays forward accordingly.
  - Stops fallback polling immediately when SSE transitions to `'CONNECTED'`.

---

## 3. Out-of-Scope Note

Per Phase 25 boundaries, `P24-CUST-006` (native XHR SSE auth/401 refresh flow) and `P24-CUST-007` (Axios refresh concurrency) were not modified in this phase.

---

## 4. Verification Summary

- `npm run typecheck --prefix apps/dfarm-customer-app`: **PASS** (exit `0`).
- `phase25-refetch-loop-and-sse-polling.test.tsx`: **4/4 PASS** for `P24-CUST-002`:
  - `8s` and `29s` disconnected → `0` polling calls; `30s` → `4` prefix calls; subsequent failure → `0` calls at `+30s`, fires at backoff cap.
  - Connected SSE → `0` fallback polls over 120s; `BILL_GENERATED` event still invalidates `['bills']` and `['ledger']`.
  - HTTP `429 Retry-After: 90` → `0` calls at `89s`, resumes at `90s`; `0` calls while backgrounded or offline; `1` coordinated resync on online reconnect.
  - Multiple mounts share `1` coordinator (`count === 1`, `0` after unmount); 3 concurrent `RESYNC_REQUIRED` events coalesce into `1` cycle (`4` prefix calls).
