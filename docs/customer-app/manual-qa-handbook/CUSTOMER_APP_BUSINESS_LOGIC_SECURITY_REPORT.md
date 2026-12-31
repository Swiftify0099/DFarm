# DFarm Customer Mobile App — Business Logic Security Report (Prompt 4)

| Business Security Boundary | Verified Result | Status | Finding ID |
|---|---|---|---|
| **Fresh Milk & `hasOwnShop` immutability** | `dairies.routes.ts:1309-1320` blocks Dairy Admin changing `hasOwnShop` (`400 HAS_OWN_SHOP_IMMUTABLE`); `hasOwnShop=false` hides only `DAIRY_STORE` add-ons, Fresh Milk stays open | **`SECURITY TEST VERIFIED`** (`be-prompt2` 4/4, `be-prompt3` 3/3) | — |
| **Collection ownership & center scope** | Server verifies actor/center/device scope (`be-phase5` 5/5, `be-phase4-4-2` 8/8) | **`SECURITY TEST VERIFIED`** | — |
| **Double-tap / missing idempotency on financial ops** | `Advances` (5), `Ledger` adj, `Bonus`, `Retail` settle, `Feed` (5) lack `idempotencyKey`; `MilkCollection` rotates key per keystroke & skips dup guard on `MANUAL_OVERRIDE` | **`FAIL` (`SEC-009`, `SEC-010`)** | `SEC-009`, `SEC-010` |
| **No client-side fake payment completion** | Offline `RETAIL_SALE` blocks `UPI`/`ONLINE`/`BANK_TRANSFER`; Buyer `ONLINE` returns `503` (zero fake success) | **`SOURCE VERIFIED`** | — |
| **Order ownership & server pricing** | `buyer_checkouts` unique `(buyer_membership_id, idempotency_key)`; server computes totals & splits `DAIRY`/`DFARM_STORE` (`be-prompt5` 3/3 PASS) | **`SECURITY TEST VERIFIED`** (`pg-mem`) | — |
| **Mixed-unit `KG`/`LITERS` financial distortion** | `resolveQuantityUnitConsistency()` fail-closes aggregate quantities (`be-phase8` 4/4 PASS) | **`SECURITY TEST VERIFIED`** | — |
| **Account Deletion vs active Buyer context** | `AccountDeletionService.ts:1288-1318` ignores `customer_buyer_memberships` | **`FAIL` (`SEC-002`, `HIGH`)** | `SEC-002` |
| **Duplicate face identity across customers** | Zero embedding deduplication (`BiometricService`) | **`FAIL` (`SEC-003`, `HIGH`)** | `SEC-003` |
