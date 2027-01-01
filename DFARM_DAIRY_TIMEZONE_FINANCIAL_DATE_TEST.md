# DFarm — Dairy Timezone & Financial Date Boundary Test Report

- **Source File**: `services/backend/src/modules/billing/canonical-accounting.service.ts`
- **Configured Test Timezone**: `Asia/Kolkata` (`UTC+05:30`)
- **Verification**: **SOURCE VERIFIED** and **TEST VERIFIED** (`five-farmer-one-day-reconciliation.test.mjs` Suite 2 Test 4; `audit-problems-1-to-4.test.mjs` P9)

## Fixes Implemented

1. Replaced inconsistent SQL `created_at::date` / `($2::date)::timestamptz` comparisons with `resolveDairyTimezone()` (reads `organizations.timezone`, falling back strictly to `Asia/Kolkata`) + `formatDateInTimeZone()`.
2. Milk collections always bucket by `milk_collections.business_date`.
3. Scheduled advance installments always bucket by `customer_advance_installments.due_date`.
4. All period ranges are inclusive: `periodStart <= businessDate <= periodEnd`. A one-day period (`2027-01-01`..`2027-01-01`) includes exactly one Dairy business day.
5. `validateStrictBillingPeriodDates()` rejects missing, malformed, non-existent calendar, or inverted (`periodStart > periodEnd`) dates with HTTP `400` (`INVALID_BILLING_PERIOD_DATES` / `INVALID_DATE_RANGE`). The legacy `'2026-01-01'`/`'2026-12-31'` fallback in `bills.routes.ts` has been removed.
6. `BillingCycleType.DAILY` is aligned across `@dfarm/shared-types`, migration `065`, and migration `088` (`chk_billing_cycle_type`). Creating a `DAILY` period requires `DAIRY_OWNER` or `SUPER_ADMIN` (`BillingService.createPeriod()`).

## Boundary Test Proof (`QA-TZ-01`)

- Feed debit created at UTC **`2026-12-31T19:00:00.000Z`** (`2027-01-01T00:30:00+05:30` IST):
  - `2026-12-31` single-day window: `feedPurchaseDebitsPaise = 0` (did NOT leak into prior day).
  - `2027-01-01` single-day window: `feedPurchaseDebitsPaise = 25000` (`₹250.00`, included on correct IST day).
- Reversed milk collection (`transaction_status = 'REVERSED'`) on `2027-01-01`: excluded (`milkCollectionCreditsPaise = 50000`, not `100000`).
- Missing `periodStart`/`periodEnd` on `POST /api/v1/bills/generate`: HTTP `400`.
- Inverted `2027-01-05` > `2027-01-01`: HTTP `400`.
- Non-owner (`ACCOUNTANT`) creating `DAILY` period: rejected (`DAIRY_OWNER` approval required).
- Owner creating `DAILY` period (`2027-01-01`..`2027-01-01`): succeeded (`cycleType: 'DAILY'`).
