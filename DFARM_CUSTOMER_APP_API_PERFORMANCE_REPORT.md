# DFarm Customer App API Performance & Buffering Audit

**Classification:** `SOURCE VERIFIED` | `LIVE LATENCY MEASUREMENT: NOT VERIFIED (No Authorized Staging Backend)`

## Root Causes of Duplicate Refetches / Buffering Identified
1. **`refetchOnMount: 'always'` + Unconditional `useFocusEffect(refetch)` Burst:**
   - `useCollection.ts` (`staleTime: 5000, refetchOnMount: 'always'`), `useLedger.ts` (`staleTime: 5000, refetchOnMount: 'always'`), and `useBills.ts` (`staleTime: 10000, refetchOnMount: 'always'`) forced network hits on every mount.
   - Simultaneously, `(main)/index.tsx`, `(main)/collection.tsx`, `(main)/bills.tsx`, and `(main)/ledger.tsx` all executed unconditional `refetch()` inside `useFocusEffect`.
   - **Impact:** Navigating to Home or switching tabs fired **2x duplicate HTTP requests per endpoint** back-to-back, prolonging loading spinners and increasing Render cold-start/rate-limit pressure.
2. **Broad Cache Invalidation Keys:**
   - `useCollection.ts` invalidated `['collection']` globally; `ledger.tsx` invalidated `['customer-advances']` globally; `profile/index.tsx` omitted `dairyId`/`customerId` from `customer-support-ticket` detail key.
3. **Silent Retry / Error Handling:**
   - `queryLifecycle.ts` (`shouldRetrySafeOnlineQuery`) already correctly caps retries at `2`, disables retries offline, never retries `4xx` errors, and disables retries on mutations (`retry: false`).
   - `api-client.ts` enforces `45s` timeout on general requests (`20s` face readiness, `60s` face inference), single-flight refresh token lock (`refreshPromise`), and structured `BiometricApiDiagnosticEvent` latency ring buffer.

## Fixes Applied in Phase 22
- Removed `refetchOnMount: 'always'` from `useCollection.ts`, `useLedger.ts`, and `useBills.ts`.
- Raised `staleTime` to `30,000ms` (collections, ledger, bills) and `60,000ms` (monthly summary) so rapid tab switching serves fresh memory cache without redundant requests.
- Removed unconditional `useFocusEffect` `refetch()` bursts from `(main)/index.tsx`, `(main)/collection.tsx`, `(main)/bills.tsx`, and `(main)/ledger.tsx` (pull-to-refresh remains instant on every screen).
- Scoped `refetchAll`, `customer-advances`, and `customer-support-ticket` query/invalidation keys strictly by `dairyId` and `customerId`.

## Latency Measurement Status
No authorized staging backend was running in this workspace (live Render/Supabase endpoints are strictly off-limits), so **HTTP response-time percentiles (p50/p95) and live request counts are NOT VERIFIED**. No performance numbers are fabricated.
