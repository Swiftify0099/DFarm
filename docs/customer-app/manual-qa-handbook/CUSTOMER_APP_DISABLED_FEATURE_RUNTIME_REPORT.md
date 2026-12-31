# DFarm Customer Mobile App — Disabled, Placeholder & Incomplete Feature Runtime Report

> **Run ID**: `P2-CUSTOMER-20261231-1930` | Tracks every disabled, incomplete, mock/placeholder, backend-only, frontend-only, or broken functionality from Prompt 1 with Prompt 2 verification results.

| Func ID | Feature | Prompt 1 Status | Prompt 2 Check / Evidence | Runtime Reachability / Impact |
|---|---|---|---|---|
| `CM-STAFF-MOD-009` | Dairy Store Mobile (`DairyStoreMobileView.tsx`) | `PARTIALLY IMPLEMENTED` | **Executed Jest `FAIL` (`BUG-P2-001`)** — static `ImagePicker` breaks 4 suites! + 0 offline guard + 3 modals missing `onRequestClose` + missing `categoryId` picker | Major regression gate break & modal back bug |
| `CM-STAFF-MOD-004..007,010` | Billing, Advances, Ledger, Bonus, Retail | `BROKEN` (5 hooks bugs) | Blocked inside failed `phase6` Jest suite (`BUG-P2-001`); Maestro flow `03` created (**BLOCKED**) | Crash risk on scope re-render (`BUG-P2-008..012`) |
| `CM-DEV-003` | Primary Device Recovery | `BROKEN` | Static verified `device-recovery.tsx:100-104` missing `MILK_BUYER` → `/(buyer)` (`BUG-P2-013`) | Single-context buyer lands in wrong portal |
| `CM-ONB-003` | Rejected Farmer Re-Apply | `BROKEN` | Static verified `pending-approval.tsx:68` drops route params (`BUG-P2-014`) | Loses dairy/mobile context |
| `CM-OFFLINE-009` | Provisional Offline Business Ops | `DISABLED INTENTIONALLY` | `d4-offline` (3/3 PASS) confirms allowlist lock active; `phase6` failed compile (`BUG-P2-001`) | Intentional fail-closed lock until SQLCipher runtime verified |
| `CM-FACE-003` | On-Device YuNet + SFace ONNX | `DISABLED INTENTIONALLY` | Metro shims `ort-shim.ts`; `faceRecognitionModelAvailable: false` | Server-side inference active instead |
| `CM-SMS-001` | Client SMS Dispatch | `DISABLED INTENTIONALLY` | `smsService.ts` stub | Intended server-only OTP |
| `CM-UPD-001` | Expo OTA Updates | `DISABLED INTENTIONALLY` | `expo.modules.updates.ENABLED=false` | Intended manual APK/store updates |
| `CM-BUYER-ADDR-003` | Google Maps Pin Drop | `DISABLED UNINTENTIONALLY` | `buyer-map-config.test.ts` (2/2 PASS); `.env` lacks `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` | Shows dashed blocker card + manual coords |
| `CM-BUYER-CHK-002` | Buyer `ONLINE` Payment Gateway | `NOT IMPLEMENTED` | Backend returns `503 PAYMENT_PROVIDER_NOT_CONFIGURED` | COD-only today |
| `CM-BUYER-CAT-002` | Buyer Self-Registration | `NOT IMPLEMENTED` | Admin-provisioned only | Needs business confirmation |
| `CM-PUSH-001` | Push Notifications / FCM | `NOT IMPLEMENTED` | Backend routes unmounted + `app-release.apk` lacks `POST_NOTIFICATIONS` (`BUG-P2-004`) | In-app only |
| `CM-FACE-005` | Cross-Customer / Reinstall Face Dedup | `NOT IMPLEMENTED` | Confirmed absent in backend biometric service | Re-enroll bypass risk |
| `CM-HOME-003` | Member Sponsored Ads | `NOT IMPLEMENTED` | `member-home-collection-redesign` (8/8 PASS — renders `null`) | Clean placeholder |
| `CM-PROFILE-002` | Farmer Edit Profile / Bank Details | `BACKEND ONLY` | `useProfile.ts:73` dead hook | No UI form |
| `CM-BUYER-PROD-002` | Buyer Favorites / Wishlist | `FRONTEND ONLY` | Memory-only store (`BUG-P2-019`) | Lost on restart |
| `CM-BUYER-PROF-002` | Buyer Help & Support Modal | `UI PLACEHOLDER / MOCK DATA` | Static modal inside `(buyer)/profile.tsx` (`BUG-P2-026`) | No ticket API |
| `CM-HW-005` | USB OTG Serial Read/Write | `PARTIALLY IMPLEMENTED` | `listUsbSerialDevices` enum only | No read/write streams |
