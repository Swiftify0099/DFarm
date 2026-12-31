# DFarm Customer Mobile App — Complete Screen, Route, Component & API Matrix

> **Evidence Scope Notice**: Branch `fix/category-aware-milk-measurement-parity`, commit `4e442b222145177eef9f2469b0224e90670b41c0`. Lists **ALL 50 files** under `apps/dfarm-customer-app/src/app/` (**45** screens + **5** layouts) + dynamic staff module expansions (`STAFF_MODULES`, **14**). All facts **`SOURCE VERIFIED`**.

## 1. Root & Public Legal Routes (6 files)

| Route Path | File (`src/app/...`) | Key Components | APIs Called | Guard / Notes |
|---|---|---|---|---|
| Layout | `_layout.tsx` | `QueryClientProvider`, `useOfflineSyncLifecycle`, `hydrateCustomerLocale` | None directly | Root stack |
| `/` | `index.tsx` | `DFarmSplashScreen` | None directly | Redirects by resolved auth destination |
| `/privacy` | `privacy.tsx` | `PublicPrivacyPageView` (`LegalPrivacyDeletionViews.tsx`) | None | Public |
| `/privacy-policy` | `privacy-policy.tsx` | `PublicPrivacyPageView` | None | Public alias |
| `/account-deletion` | `account-deletion.tsx` | `PublicAccountDeletionPageView` | `fetch()` → `/public/account-deletion/*` | Public (bypasses `apiClient`!) |
| `/delete-account` | `delete-account.tsx` | `PublicAccountDeletionPageView` | `fetch()` → `/public/account-deletion/*` | Public alias |

## 2. `(auth)` Routes (9 files)

| Route Path | File (`src/app/(auth)/...`) | Key Components / Hooks | APIs Called | Notes |
|---|---|---|---|---|
| `/(auth)/unified-login` | `unified-login.tsx` | `LanguageSelectorBar`, `useUnifiedAuth` | `POST /auth/unified/otp/request` | Primary entry |
| `/(auth)/unified-verify-otp` | `unified-verify-otp.tsx` | `useUnifiedAuth`, `deviceIdentity` | `POST /auth/unified/otp/verify` | Some hardcoded EN validation strings |
| `/(auth)/account-context` | `account-context.tsx` | `useUnifiedAuth` | `GET /auth/unified/contexts`, `POST /context/select` | Multi-role chooser |
| `/(auth)/staff-dairy-select` | `staff-dairy-select.tsx` | `useUnifiedAuth` | `POST /auth/unified/context/select` | Staff multi-dairy |
| `/(auth)/staff-invite-activate` | `staff-invite-activate.tsx` | Invite form | `GET/POST /staff/invitations/{validate,otp/request,activate}` | Some hardcoded EN error strings |
| `/(auth)/device-recovery` | `device-recovery.tsx` | Recovery form | `POST /auth/unified/devices/recovery/{otp/request,complete}` | **BUG**: missing `MILK_BUYER` redirect! |
| `/(auth)/login` | `login.tsx` | Legacy `useAuth` | `POST /auth/customer/request-otp` | Legacy farmer flow |
| `/(auth)/verify-otp` | `verify-otp.tsx` | Legacy `useAuth` | `POST /auth/customer/verify-otp` | Skips personal device binding |
| `/(auth)/select-dairy` | `select-dairy.tsx` | Legacy `useAuth` | `GET /customers/memberships`, `POST /customers/switch-dairy` | Still targeted by `pending-approval`, `profile`, `DairySwitchModal` |

## 3. `(onboarding)` Routes (4 files)

| Route Path | File (`src/app/(onboarding)/...`) | Key Components / Hooks | APIs Called | Notes |
|---|---|---|---|---|
| `/(onboarding)/dairy-discovery` | `dairy-discovery.tsx` | `useDairyDiscovery`, `location-service` | `GET /dairies/nearby` | GPS + search |
| `/(onboarding)/register` | `register.tsx` | `useRegistration` | Form state → passes to `face-enroll` | Pre-enrollment |
| `/(onboarding)/face-enroll` | `face-enroll.tsx` | `expo-camera`, `faceEnrollmentService` | `GET /identity/face/readiness`, `POST /identity/face/detect-and-embed`, `POST /customers/register` | **BUG**: `faceDetected` stuck `true` |
| `/(onboarding)/pending-approval` | `pending-approval.tsx` | Poll timer (10s) | `GET /customers/:id/status` | **BUG**: `handleReapply` drops route params |

## 4. `(main)` Farmer Portal Routes (11 files: 9 screens + 2 layouts)

| Route Path | File (`src/app/(main)/...`) | Key Components / Hooks | APIs Called | Notes |
|---|---|---|---|---|
| Layout | `_layout.tsx` | Bottom tabs + `useCustomerRealtimeSync` | SSE `/customers/events` | `FARMER_CUSTOMER` guard |
| `/(main)` | `index.tsx` | `MemberHeroHeader`, `MemberSponsoredAdSlot`, `DairySwitchModal` | `GET /customers/me`, `/collections/summary/monthly` | 1 hardcoded `"CLR"` |
| `/(main)/collection` | `collection.tsx` | `useCollection`, `milk-diary-export` | `GET /collections/{history,summary/monthly,transactions/:id/receipt,export/pdf}` | Hardcoded `"FAT:"`/`"SNF:"`/`"Rate Chart"` |
| `/(main)/ledger` | `ledger.tsx` | `useLedger`, advance modal | `GET /ledger/{accounts/:id,entries}`, `POST /ledger/advances/request`, `GET /bonus/my*` | Placeholder `"e.g. 2500"` |
| `/(main)/bills` | `bills.tsx` | `useBills`, `report-export.service` | `GET /bills`, `/bills/:id`, `/bills/:id/pdf` | Online-only |
| `/(main)/support` | `support.tsx` | `operations.service` | `/support/{tickets*,kb}` | Ticket + attachments |
| Profile Layout | `profile/_layout.tsx` | Stack layout | None | Does not import `i18n` |
| `/(main)/profile` | `profile/index.tsx` | `LanguageSelectorBar`, `DairySwitchModal` | `GET /customers/me` (note `updateBankDetails` dead!) | Delete → opens Support Ticket |
| `/(main)/profile/diagnostics` | `profile/diagnostics.tsx` | `OfflineDatabase`, ring buffer | `/health/live` ping | Offline status inspect |
| `/(main)/profile/update-face` | `profile/update-face.tsx` | `expo-camera`, `faceEnrollmentService` | `POST /identity/face/detect-and-embed`, `POST /customers/:id/biometrics/update` | 5 samples |
| `/(main)/security/devices` | `security/devices.tsx` | `DeviceSecurityView` | `/auth/unified/devices*` | Max 2 devices UI |

## 5. `(buyer)` Milk Buyer Portal Routes (11 files: 10 screens + 1 layout)

| Route Path | File (`src/app/(buyer)/...`) | Key Components / Hooks | APIs Called | Notes |
|---|---|---|---|---|
| Layout | `_layout.tsx` | `BuyerTabBar` (`i18n=true`) | None | Requires `MILK_BUYER` + `buyer:profile:read` |
| `/(buyer)` | `index.tsx` | `BuyerProductCard`, `buyerCartStore` | `GET /buyer/catalog/home`, `/buyer/me` | Hardcoded EN |
| `/(buyer)/explore` | `explore.tsx` | `BuyerProductCard`, `buyerFormat` | `GET /buyer/catalog/{milk,dairy-store,central-store,search}` | Hardcoded EN |
| `/(buyer)/product/[source]/[id]` | `product/[source]/[id].tsx` | `buyerCartStore`, `buyerFavoritesStore` | `GET /buyer/catalog/products/:type/:id` | Favorites memory-only; EN |
| `/(buyer)/cart` | `cart.tsx` | `buyerCartStore` (Web LS only!) | `POST /buyer/cart/refresh` | Hardcoded EN + Alerts |
| `/(buyer)/checkout` | `checkout.tsx` | `buyerCartStore` | `POST /buyer/checkout/{quote,place}` | `ONLINE` → `503`; `Math.random()` idempKey; EN |
| `/(buyer)/orders` | `orders.tsx` | Cancel modal, `buyerFormat` | `GET /buyer/checkouts*`, `/orders/:id`, `POST /orders/:id/cancel` | Hardcoded EN |
| `/(buyer)/subscriptions` | `subscriptions.tsx` | Create modal | `GET/POST /buyer/subscriptions*` | COD-only, `.slice(0,12)`, EN |
| `/(buyer)/addresses` | `addresses.tsx` | `BuyerAddressMap.dom.tsx`, `PanResponder` | `GET/POST/PATCH/DELETE /buyer/addresses*` | Maps key missing; EN Alert |
| `/(buyer)/notifications` | `notifications.tsx` | List | `GET/POST /buyer/notifications*` | `IN_APP_STORED`; EN |
| `/(buyer)/profile` | `profile.tsx` | `LanguageSelectorBar`, static Help modal | `GET /buyer/me` | Only 2 `t()` keys; no Device Security link |

## 6. `(staff)` Dairy Staff Portal Routes (9 files: 8 screens + 1 layout + 14 Dynamic Modules)

| Route Path | File (`src/app/(staff)/...`) | Key Components / Hooks | APIs Called | Notes |
|---|---|---|---|---|
| Layout | `_layout.tsx` | `ConnectedStaffShellHeader`, `useStaffRealtimeSync` | SSE `/dairy-admin/events` | `STAFF` guard |
| `/(staff)` | `index.tsx` | `RoleHomeScreenRouter` (`RoleHomeScreens.tsx`, 7 variants), `StaffHomeSharedSections.tsx` | `useRoleHomeData`, `useStaffDashboard` | Supervisor mixed-unit banner bug |
| `/(staff)/analytics` | `analytics.tsx` | `AnalyticsCharts.tsx` | `/reports/*`, `/dashboard/metrics` | 18 hardcoded EN JSX strings |
| `/(staff)/scan` | `scan.tsx` | Manual RFID input | `GET /rfid/lookup` | Placeholder `"RFID-00412"` |
| `/(staff)/notifications` | `notifications.tsx` | `useMobileDevices`, support alerts | `/auth/unified/devices`, `/support/notifications` | SLA gated |
| `/(staff)/more` | `more.tsx` | Profile, `LanguageSelectorBar`, Config link | `/collections/sessions/active` | Delete → Support Ticket |
| `/(staff)/security` | `security.tsx` | `DeviceSecurityView` | `/auth/unified/devices*` | Max 2 devices |
| `/(staff)/support` | `support.tsx` | Support inbox | `/support/*` | Helpdesk |
| `/(staff)/module/[moduleId]` | `module/[moduleId].tsx` | `StaffModuleShells.tsx` → 12 views in `src/components/modules/*` | See table below | 2 specs redirect (`reports`, `support`) |

### Dynamic `STAFF_MODULES` Expansion (14 Module Specs)
1. `milk-collection` → `MilkCollectionModuleView.tsx` (2262 L)
2. `farmers` → `FarmersModuleView.tsx` (477 L)
3. `biometrics-rfid` → `BiometricsRfidModuleView` (`BiometricsRfidSettingsModuleViews.tsx`, 752 L)
4. `billing-payments` → `BillingPaymentsModuleView.tsx` (558 L) — **Rules of Hooks bug**
5. `advances` → `AdvancesModuleView.tsx` (447 L) — **Rules of Hooks bug**
6. `ledger` → `LedgerModuleView.tsx` (410 L) — **Rules of Hooks bug**
7. `bonus-incentives` → `BonusModuleView.tsx` (357 L) — **Rules of Hooks bug**
8. `stock-inventory` → `StockInventoryModuleView.tsx` (1477 L) — 8 tabs
9. `dairy-store` → `DairyStoreMobileView.tsx` (801 L) — 3 modals, direct `apiClient`
10. `retail-dispatch` → `RetailDispatchModuleView.tsx` (662 L) — **Rules of Hooks bug**
11. `rate-charts` → `RateChartsModuleView.tsx` (1911 L) — 6 tabs incl. Vision OCR
12. `reports` → Redirects to `/(staff)/analytics` (hosts `ReportsHubView.tsx`, 1006 L)
13. `support` → Redirects to `/(staff)/support`
14. `settings` → `SettingsModuleView` (`BiometricsRfidSettingsModuleViews.tsx`) + `HardwareDiagnosticsPanel.tsx` (471 L) + `EkomilkCalibrationSection.tsx` (627 L)
