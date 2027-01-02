# DFARM – PHASE 25A: CUSTOMER APP MILK COLLECTION REFETCH LOOP FIX (`P24-CUST-001`)

**Priority:** P0  
**File Modified:** `apps/dfarm-customer-app/src/components/modules/MilkCollectionModuleView.tsx`  
**Tests Added:** `apps/dfarm-customer-app/src/test/phase25-refetch-loop-and-sse-polling.test.tsx`  
**Regression Test Verified:** `apps/dfarm-customer-app/src/test/mobile-category-measurement-parity.test.tsx` (incl. Test 18)  
**Classification:** **`SOURCE VERIFIED` / `TEST VERIFIED`** (`Android runtime`: **`NOT VERIFIED`** — no device/emulator attached)

---

## 1. Root Cause Analysis

Before Phase 25A, `MilkCollectionModuleView.tsx` had four reactive effects depending directly on complete React Query result objects (`activeSessionQuery`, `transactionsQuery`, `measurementConfigQuery`, `activeRateChartsQuery`):

1. `useSafeFocusEffect(...)` listed all four full query result objects in its `useCallback` dependencies. Every query lifecycle transition (`isFetching` / `isRefetching` / `dataUpdatedAt`) produced a new object identity, recreating the callback and re-firing focus refetches in an unbounded loop while focused.
2. `AppState.addEventListener('change', ...)` tore down and re-registered on every query object change.
3. The offline-to-online reconnect `useEffect` depended on all four full query result objects.
4. The scheduled shift-window boundary `setTimeout` depended on the full `activeSessionQuery` object instead of a stable refetch ref and primitive `nextWindowStartIso`.
5. `measurementConfigQuery` and `activeRateChartsQuery` also set `refetchOnWindowFocus: true` / `refetchOnReconnect: true`, creating duplicate triggers alongside explicit focus/foreground/reconnect effects.

---

## 2. Changes Implemented

- **Stable ref decoupling:** Stored the latest `.refetch` callbacks (`activeSessionRefetchRef`, `transactionsRefetchRef`, `measurementConfigRefetchRef`, `activeRateChartsRefetchRef`), `dataUpdatedAt` timestamps, and scope/gate policy (`refreshPolicyRef`) in refs.
- **Single-flight coordinated refresh (`runCoordinatedRefresh`):**
  - Stable `useCallback(..., [])` identity — never recreates on query state changes.
  - Enforces a single in-flight promise guard (`refreshInFlightRef`) so simultaneous focus, foreground, and reconnect events share one logical refresh.
  - Enforces `MIN_COORDINATED_REFRESH_INTERVAL_MS = 2_000` cooldown within the same dairy/center scope.
  - Resets cooldown cleanly on dairy/center switch (`refreshScopeKey`).
  - Guards offline state, auth token/dairy presence, module gate, and scope validity.
  - Skips duplicating the initial mount focus fetch via `isInitialMountFocusRef`.
- **Static config freshness preservation:**
  - `measurementConfigQuery` and `activeRateChartsQuery` use `staleTime: 30_000`, `refetchOnReconnect: false`, and `refetchOnWindowFocus: false` so focus/reconnect events do not force-refetch fresh static config (`< 30s` old).
  - App foreground resume (`reason === 'foreground'`) still revalidates config and rate charts (subject to the 2s cooldown and single-flight guard) so Dairy Admin changes made while the app was backgrounded are picked up immediately (preserving Test 18 of `mobile-category-measurement-parity.test.tsx`).
- **Shift-boundary timer decoupled:** Depends strictly on `[activeData?.nextWindowStartIso, gates.canQueryActiveSession, isOffline]` and invokes `activeSessionRefetchRef.current()`.

---

## 3. Business Invariants Preserved

- Active shift session freshness on screen focus, foreground resume, reconnect, and scheduled window boundary is preserved.
- Dairy/center isolation and `requestCenterResolution.isValid` fail-closed guards are untouched.
- Measurement requirements, rate chart selection, intake submission, and hardware reading ingestion are untouched.

---

## 4. Verification Summary

- `npm run typecheck --prefix apps/dfarm-customer-app`: **PASS** (exit `0`).
- `phase25-refetch-loop-and-sse-polling.test.tsx`: **PASS** — 10 consecutive rerenders with new query object identities produced **0** loop refetches; focus callback identity stayed constant (`1`); explicit focus fired **1** bounded refresh without force-refetching fresh config/charts; immediate foreground + offline→online reconnect inside 2s were deduplicated to **1** refresh; stale config/charts (`>= 30s`) refreshed on subsequent focus; shift boundary timer fired **1** refresh.
- `mobile-category-measurement-parity.test.tsx` (incl. Test 18 foreground resume): **PASS**.
- **Remaining:** Physical Android/emulator runtime capture (`NOT VERIFIED`).
