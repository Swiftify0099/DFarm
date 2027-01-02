# DFARM – PHASE 25A: COLLECTION APP FACE MATCH API THROTTLE (`P24-COL-001`)

**Priority:** P0  
**Files Modified:**
- `apps/dfarm-collection-app/src/hooks/useCamera.ts`
- `apps/dfarm-collection-app/src/api/client.ts` (added optional `AbortSignal` support + safe combined timeout/external cancellation)

**Tests Added:** `apps/dfarm-collection-app/src/test/phase25-face-throttle-and-sync-retry.test.tsx`  
**Classification:** **`SOURCE VERIFIED` / `TEST VERIFIED`** (`Android / physical camera runtime`: **`NOT VERIFIED`**)

---

## 1. Root Cause Analysis

`useCamera.ts` ran `identityApi.matchFace()` inside the same `600ms` local inference loop whenever local matching failed and was not security-blocked. A single unrecognized face standing in front of the kiosk could generate continuous `POST /api/v1/identity/face/match` requests (~100 POST/min), stalling the local bounding-box loop while awaiting network responses, with no cancellation on camera shutdown, unmount, or dairy/center switches.

---

## 2. Changes Implemented

- **Decoupled cadences with documented constants:**
  - `LOCAL_FACE_INFERENCE_INTERVAL_MS = 600` (local YuNet/SFace recognition remains responsive).
  - `ONLINE_FACE_MATCH_COOLDOWN_MS = 8_000` (tunable per-face cooldown in the 5–10s range).
  - `ONLINE_FACE_DEDUPE_SIMILARITY_THRESHOLD = 0.65` (uses existing `computeCosineSimilarity` from `@/face-ai/preprocessor`; catches repeated frames of the same unknown face while letting genuinely different faces through immediately).
  - `MAX_RECENT_UNKNOWN_FACE_ATTEMPTS = 8` (bounded ephemeral in-memory ring buffer — **never persisted**, **never logs 128-D embeddings**).
- **Single in-flight guard & non-blocking async execution:**
  - `onlineMatchInFlightRef` guarantees at most one online `POST /identity/face/match` request at a time without stalling local detection or UI rendering.
  - `lastMatchTimeRef.current = Date.now()` updates immediately after local matching completes rather than after an awaited network call.
- **Cancellation & stale-response protection:**
  - Added optional `options?: { signal?: AbortSignal }` to `identityApi.matchFace(...)`.
  - Updated `executeApiRequest(...)` in `apps/dfarm-collection-app/src/api/client.ts` to combine caller `signal` with request timeout properly without misclassifying intentional aborts as `REQUEST_TIMEOUT`.
  - In-flight online requests are aborted and sequence-invalidated (`onlineMatchSeqRef`) on camera stop, unmount, `resetMatch`, dairy switch, center switch, or when local matching succeeds.
  - Added `activeCenterId` to the frame-loop `useEffect` dependencies (fixing stale center closure).
  - Online responses re-verify `abortController.signal.aborted`, sequence ID, mount/camera active status, recognition lock, scope match (`dairyId|centerId`), `matchedCustomer.dairyId`, `centerId`, and `status === 'ACTIVE'`.
- **Unchanged security gates:**
  - Still skips online fallback when recognition is locked, camera is stopped, no active dairy exists, offline, local match succeeded, or local rejection reason is `AMBIGUOUS_SEPARATION_BELOW_MARGIN`, `CROSS_DAIRY_BLOCKED`, `CENTER_MISMATCH`, or `CUSTOMER_NOT_ACTIVE`.

---

## 3. Verification Summary

- `npm run build --prefix apps/dfarm-collection-app`: **PASS** (`tsc -b && vite build`, exit `0`).
- `phase25-face-throttle-and-sync-retry.test.tsx` (`P24-COL-001` tests): **4/4 PASS**:
  - Same unknown face visible for 30s → bounded to `<= 4` online POSTs (vs ~50 previously at 600ms); `AbortSignal` passed.
  - Same embedding repeated within cooldown → deduplicated; orthogonal different unknown face → allowed immediately.
  - Local match, `AMBIGUOUS_SEPARATION_BELOW_MARGIN`, `CROSS_DAIRY_BLOCKED`, `CENTER_MISMATCH`, and offline → `0` online POSTs.
  - Overlapping request blocked by single in-flight guard; dairy switch aborts in-flight signal and discards stale match response; camera stop cleans up cleanly.
- **Note:** Real browser webcam / Android camera / physical lighting accuracy verification remains **`NOT VERIFIED`**.
