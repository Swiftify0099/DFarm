# DFarm Customer Mobile App — Prompt 5 Security & Bug Remediation Priority Plan

> **DO NOT IMPLEMENT IN PROMPT 4.** Ordered remediation backlog for Prompt 5.

## P0 — Immediate Stability & High-Risk Security Blockers
| Order | ID(s) | File Path(s) | Proposed Fix | Backend? | Native? | Migration? |
|---:|---|---|---|---|---|---|
| 1 | `BUG-P2-001` | `src/components/modules/DairyStoreMobileView.tsx:15`, `jest.config.cjs` | Lazy `require('expo-image-picker')` + Jest mock to restore 4 broken Jest suites | No | No | No |
| 2 | `BUG-P2-008..012` | `BillingPayments`, `Advances`, `Ledger`, `Bonus`, `RetailDispatch` module views | Move all hooks above early `if (!isOrganizationWide)` returns | No | No | No |
| 3 | **`SEC-001`** | `services/backend/src/app.ts:107,111`, `CustomerAuthUseCases.ts` | Retire or bind personal device on legacy `/auth/customer/verify-otp`; deduplicate dual `/api/v1/auth` mount | **Yes** | No | No |
| 4 | **`SEC-002`** / `BUG-P2-020` | `AccountDeletionService.ts:1288-1318` | Include active `customer_buyer_memberships` inside `revokeDevicesIfNoRemainingActiveContexts()` | **Yes** | No | No |
| 5 | **`SEC-013`** / `BUG-P2-013` | `src/app/(auth)/device-recovery.tsx:100-104` | Add `MILK_BUYER` → `/(buyer)` redirect branch | No | No | No |
| 6 | `BUG-P2-014` | `src/app/(onboarding)/pending-approval.tsx:68` | Pass `dairyId`, `dairyName`, `mobileNumber` on rejected re-apply | No | No | No |

## P1 — High-Risk Security, Data Integrity & Core UX Defects
| Order | ID(s) | File Path(s) | Proposed Fix | Backend? | Native? | Migration? |
|---:|---|---|---|---|---|---|
| 7 | **`SEC-003`** | `BiometricRepository.ts:309-334`, `BiometricService` | Implement server-side cosine dedup check across customers/reinstalls + clarify max-3 policy | **Yes** | No | Optional |
| 8 | **`SEC-022`** | `apps/dfarm-customer-app/package.json` | Upgrade direct `zod` to patched release resolving memory-exhaustion advisory | Check monorepo | No | No |
| 9 | `BUG-P2-015` | 6 files (12 `<Modal>`s) | Add `onRequestClose` to every modal (`addresses`, `explore`, `orders`, `profile`, `subscriptions`, `DairyStoreMobileView`) | No | No | No |
| 10 | `BUG-P2-016` | `DairyStoreMobileView.tsx` | Add `OfflineSensitiveNoticeBanner`, `isOffline` guards, `categoryId` picker, empty-field validation, `useMutation` for image upload | No | No | No |
| 11 | **`SEC-011`** / `BUG-P2-027` | `faceEnrollmentService.ts:308-332` | Confirm guest token flow vs `/identity/face/readiness` `401` handling | Maybe | No | No |
| 12 | `BUG-P2-018` & `BUG-P2-019` | `src/app/(buyer)/*`, `buyerFormat.ts`, `buyerCartStore.ts` | Localize `(buyer)` screens/alerts/formatter (`en`/`mr`/`kn`); persist native cart via `SecureStore`/SQLite | No | No | Optional |
| 13 | `BUG-P2-002` | `SyncCoordinator.ts`, hosting tier | Increase cold-start tolerance / wake-up retry or upgrade backend hosting tier | Infra | No | No |

## P2 — Medium-Risk Hardening & Offline Engine Fixes
| Order | ID(s) | Summary | Backend? | Native? | Migration? |
|---:|---|---|---|---|---|
| 14 | **`SEC-004`** | Replace `Math.random()` in 5 key generators with `crypto.randomUUID()` / CSPRNG | No | No | No |
| 15 | **`SEC-005`** | Move `biometricUpdateIdempotencyStore` & `registrationIdempotencyStore` from memory to DB table | **Yes** | No | **Yes** |
| 16 | **`SEC-006`** / `BUG-P2-030` | Custom backup XML excluding `domain="database"` (`ddfarm_customer_offline.db`) | No | **Yes** | No |
| 17 | **`SEC-007`** / **`SEC-008`** | Remove unused `USE_BIOMETRIC`/`USE_FINGERPRINT`; add `POST_NOTIFICATIONS` only when mounting push routes | **Yes** (push) | **Yes** | No |
| 18 | **`SEC-009`** / **`SEC-010`** | Add stable `idempotencyKey` to `Advances`/`Ledger`/`Bonus`/`Retail`/`Feed`; stop keystroke rotation in `MilkCollection` | Check | No | No |
| 19 | **`SEC-012`** | Route `LegalPrivacyDeletionViews.tsx` through `apiClient` | No | No | No |
| 20 | `BUG-P3-001` | Validate finite `fatPercentage` before `.toFixed()` in `OfflineBusinessOperations` | No | No | No |
| 21 | **`SEC-023`** | Remediate transitive `cross-spawn` (CRIT dev tool), `ws`, `node-forge`, `js-yaml`, `domutils`, `css-select` + 32 MOD | Dev/CI | No | No |
| 22 | `BUG-P2-017`, `021`, `022`, `024`, `028` | Add `NetInfo`, manual Sync + Conflict Review UI, fix `StockInventory`/`RateCharts`/`EkomilkCalibration` unmount, investigate `d4` 90s timeout | Maybe | **Yes** (`NetInfo`) | Optional |

## P3 — Low-Risk Hardening & Informational
- `SEC-014` (quote internal `${tbl}`), `SEC-015` (confirm `EX_DEV_CLIENT_NETWORK_INSPECTOR` stripped in release), `SEC-016` (clear Web cart on logout?), `SEC-017` (unify 128-D vs 512-D biometric encryptor), `SEC-018` (clear calibration passcodes on error/unmount & gate offline keypad), `BUG-P2-025`/`026` (a11y labels, `RefreshControl`, Buyer Device Security link), `BUG-P2-029` (locale hydration flash).
