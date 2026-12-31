# DFarm Customer Mobile App — Functionality Status Register (`CM-*` Permanent IDs)

> **Evidence Scope Notice**: Branch `fix/category-aware-milk-measurement-parity`, commit `4e442b222145177eef9f2469b0224e90670b41c0`, app `apps/dfarm-customer-app`.  
> **Runtime Disclaimer**: `adb devices -l` = **0 devices attached**. Therefore **Runtime = `NOT VERIFIED`** for all Android checks, and **Security = `Pending P4`** (audited in Prompt 4). Automated test status reflects exact imports inside the **41** `src/test/*.test.{ts,tsx}` files (`SOURCE VERIFIED` — tests were **not** executed during read-only Prompt 1).

## Summary Rollup (Exact Total = **111** Individual Functionalities)

| Primary Implementation Status | Count |
|---|---:|
| `FULLY IMPLEMENTED – SOURCE VERIFIED` | **8** |
| `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | **46** |
| `PARTIALLY IMPLEMENTED` | **37** |
| `FRONTEND ONLY` | **1** |
| `BACKEND ONLY` | **1** |
| `UI PLACEHOLDER / MOCK DATA` | **1** |
| `DISABLED INTENTIONALLY` | **4** |
| `DISABLED UNINTENTIONALLY` | **1** |
| `NOT IMPLEMENTED` | **5** |
| `BROKEN` | **7** |
| **TOTAL** | **111** |

*(Statuses with 0 items: `HIDDEN BY PERMISSION`, `FEATURE FLAG DISABLED`, `INACCESSIBLE`, `NOT VERIFIED`, `NEEDS BUSINESS CONFIRMATION` — role/permission gating is noted per row where applicable.)*

---

## Complete Functionality Register (`M01`–`M18`)

Columns: `ID` | `Module` | `Functionality` | `Primary Status` | `UI` | `API` | `BE` | `SQLite` | `Offline` | `Sync` | `Runtime` | `Auto Test`

| ID | Mod | Functionality | Primary Status | UI | API | BE | SQLite | Offline | Sync | Runtime | Auto Test |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `CM-SPLASH-001` | M01 | Splash video & branding animation | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | N/A | N/A | No | Local asset | N/A | NOT VER | Present (`splash-screen-video`) |
| `CM-SPLASH-002` | M01 | Cold-start auth hydration & initial redirect | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Session check | N/A | NOT VER | Partial (`phase4-2`) |
| `CM-SPLASH-003` | M01 | Cold-start locale hydration (non-blocking) | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | N/A | N/A | SecureStore | Full | N/A | NOT VER | Present (`phase4-6`) |
| `CM-AUTH-001` | M02 | Unified mobile OTP request | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`unified-auth`) |
| `CM-AUTH-002` | M02 | Unified OTP verify & multi-role resolution | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`unified-auth`) |
| `CM-AUTH-003` | M02 | Multi-role account context chooser | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`phase4-2`) |
| `CM-AUTH-004` | M02 | Staff multi-dairy selector | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`phase4-2`) |
| `CM-AUTH-005` | M02 | Single-flight JWT 401 refresh & logout | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`auth-401-refresh`) |
| `CM-AUTH-006` | M02 | Staff invite validate, OTP & activation | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`api-error-extraction`) |
| `CM-AUTH-007` | M02 | Fail-closed route guard & permission engine | `FULLY IMPLEMENTED – SOURCE VERIFIED` | N/A | N/A | Yes | No | Local logic | N/A | NOT VER | Present (`phase4-2`, `phase4-4-1`) |
| `CM-LEGACY-AUTH-001` | M03 | Legacy Farmer login OTP request | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Partial (`normalizers-and-auth`) |
| `CM-LEGACY-AUTH-002` | M03 | Legacy Farmer OTP verify (skips device bind) | `PARTIALLY IMPLEMENTED` | Ready | Yes | Gap | No | Online-only | N/A | NOT VER | No |
| `CM-LEGACY-AUTH-003` | M03 | Farmer dairy switch (`select-dairy` / modal) | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Partial (`normalizers-and-auth`) |
| `CM-DEV-001` | M04 | View active devices & security alerts | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`unified-auth`) |
| `CM-DEV-002` | M04 | Revoke `SECONDARY` device & session kill | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`unified-auth`) |
| `CM-DEV-003` | M04 | Primary device OTP recovery (`MILK_BUYER` bug) | `BROKEN` | Bug | Yes | Yes | No | Online-only | N/A | NOT VER | No |
| `CM-DEV-004` | M04 | Persistent installation ID & credential | `FULLY IMPLEMENTED – SOURCE VERIFIED` | N/A | N/A | Yes | SecureStore | Local | N/A | NOT VER | Present (`unified-auth`, `phase7`) |
| `CM-DAIRY-001` | M05 | Public nearby dairy discovery (GPS/search) | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | No |
| `CM-ONB-001` | M05 | Farmer self-registration form | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`phase4-2-1-1`) |
| `CM-ONB-002` | M05 | Pending approval status poll (10s) | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Partial |
| `CM-ONB-003` | M05 | Rejected re-apply navigation (drops params) | `BROKEN` | Bug | N/A | N/A | No | Online-only | N/A | NOT VER | No |
| `CM-FACE-001` | M06 | Onboarding 5-sample server face enroll | `PARTIALLY IMPLEMENTED` | Bug | Yes | Yes | Blocked | Online-only | Blocked | NOT VER | Partial |
| `CM-FACE-002` | M06 | Update face (silent >3 supersede, mem idemp) | `PARTIALLY IMPLEMENTED` | Ready | Yes | Gap | Blocked | Online-only | Blocked | NOT VER | No |
| `CM-FACE-003` | M06 | On-device YuNet + SFace ONNX inference | `DISABLED INTENTIONALLY` | N/A | N/A | N/A | No | Shimmed | N/A | NOT VER | No |
| `CM-FACE-004` | M06 | Face diagnostics (`src/face-ai/diagnostics.ts`) | `PARTIALLY IMPLEMENTED` | Dev | Yes | Yes | No | Shimmed | N/A | NOT VER | No |
| `CM-FACE-005` | M06 | Cross-customer / reinstall face dedup | `NOT IMPLEMENTED` | No | No | No | No | N/A | N/A | NOT VER | No |
| `CM-HOME-001` | M07 | Farmer home KPIs & mixed-unit guard | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Mem cache | N/A | NOT VER | Present (`member-home-collection`) |
| `CM-HOME-002` | M07 | Farmer SSE realtime sync (8s poll) | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | SSE | NOT VER | No |
| `CM-HOME-003` | M07 | Member sponsored ad slot | `NOT IMPLEMENTED` | Null | No | No | No | N/A | N/A | NOT VER | Present (`member-home-collection`) |
| `CM-COL-001` | M08 | Collection history list & filters | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Mem cache | N/A | NOT VER | Present (`member-home-collection`) |
| `CM-COL-002` | M08 | Collection detail & receipt modal | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`cross-app-collection-rate`) |
| `CM-COL-003` | M08 | Milk diary PDF export | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`phase4-6-screens`) |
| `CM-BILL-001` | M09 | Monthly bills list & detail | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`normalizers-and-auth`) |
| `CM-BILL-002` | M09 | Bill PDF download | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Partial |
| `CM-LEDGER-001` | M09 | Ledger balance & debit/credit entries | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`normalizers-and-auth`) |
| `CM-LEDGER-002` | M09 | Farmer advance request form | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`customer-operations`) |
| `CM-LEDGER-003` | M09 | Annual bonus view & PDF | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Partial |
| `CM-PROFILE-001` | M10 | View Farmer profile & app metadata | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`phase4-6-screens`) |
| `CM-PROFILE-002` | M10 | Edit profile / bank details (`useProfile:73`) | `BACKEND ONLY` | Missing | Yes | Yes | No | Online-only | N/A | NOT VER | No |
| `CM-PROFILE-003` | M10 | In-app Delete Account (opens ticket) | `PARTIALLY IMPLEMENTED` | Ticket | Ticket | Yes | No | Online-only | N/A | NOT VER | No |
| `CM-PROFILE-004` | M10 | App diagnostics & 50-event ring buffer | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Ping | N/A | Status | Offline read | N/A | NOT VER | No |
| `CM-NOTIF-001` | M10 | Farmer notifications (last 50 in-app) | `PARTIALLY IMPLEMENTED` | Ready | Min | Min | No | Online-only | Poll | NOT VER | No |
| `CM-SUPPORT-001` | M10 | Farmer view support tickets & KB | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`support-071-operations`) |
| `CM-SUPPORT-002` | M10 | Farmer create ticket & attachment | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`support-071-operations`) |
| `CM-LEGAL-001` | M11 | Public Privacy Policy routes | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | N/A | HTML | No | Static | N/A | NOT VER | Present (`account-deletion-compliance`) |
| `CM-LEGAL-002` | M11 | Public Account Deletion request & status | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | fetch | Yes | No | Online-only | N/A | NOT VER | Present (`account-deletion-compliance`) |
| `CM-BUYER-HOME-001` | M12 | Buyer home storefront (EN only) | `PARTIALLY IMPLEMENTED` | EN-only | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`prompt4-buyer-app`) |
| `CM-BUYER-CAT-001` | M12 | Buyer explore/search/filter (EN only) | `PARTIALLY IMPLEMENTED` | EN-only | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`buyer-ui-rules`) |
| `CM-BUYER-CAT-002` | M12 | Buyer self-registration | `NOT IMPLEMENTED` | No | No | Staff | No | N/A | N/A | NOT VER | No |
| `CM-BUYER-PROD-001` | M12 | Product detail view (EN only) | `PARTIALLY IMPLEMENTED` | EN-only | Yes | Yes | No | Online-only | N/A | NOT VER | Partial |
| `CM-BUYER-PROD-002` | M12 | Buyer favorites / wishlist (memory only) | `FRONTEND ONLY` | EN-only | No | No | No | Mem only | N/A | NOT VER | No |
| `CM-BUYER-CART-001` | M13 | Mixed-seller cart (Web `localStorage` only) | `PARTIALLY IMPLEMENTED` | EN-only | N/A | N/A | Web LS | Web only | N/A | NOT VER | Present (`prompt4-buyer-app`) |
| `CM-BUYER-CART-002` | M13 | Cart live price/stock refresh | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Partial |
| `CM-BUYER-ADDR-001` | M13 | View & select delivery addresses | `PARTIALLY IMPLEMENTED` | EN-only | Yes | Yes | No | Online-only | N/A | NOT VER | Partial |
| `CM-BUYER-ADDR-002` | M13 | Address CRUD + GPS + manual entry | `PARTIALLY IMPLEMENTED` | EN-only | Yes | Yes | No | Online-only | N/A | NOT VER | Partial |
| `CM-BUYER-ADDR-003` | M13 | Google Maps interactive pin drop | `DISABLED UNINTENTIONALLY` | Blocked | Key 0 | N/A | No | Online-only | N/A | NOT VER | Present (`buyer-map-config`) |
| `CM-BUYER-CHK-001` | M13 | Checkout quote & COD place order | `PARTIALLY IMPLEMENTED` | EN-only | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`prompt5-buyer-orders`) |
| `CM-BUYER-CHK-002` | M13 | Buyer ONLINE payment gateway | `NOT IMPLEMENTED` | Off | 503 | 503 | No | Online-only | N/A | NOT VER | No |
| `CM-BUYER-ORD-001` | M14 | Buyer orders list & filters (EN only) | `PARTIALLY IMPLEMENTED` | EN-only | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`prompt5-buyer-orders`) |
| `CM-BUYER-ORD-002` | M14 | Buyer order detail view (EN only) | `PARTIALLY IMPLEMENTED` | EN-only | Yes | Yes | No | Online-only | N/A | NOT VER | Partial |
| `CM-BUYER-ORD-003` | M14 | Cancel buyer order modal (EN only) | `PARTIALLY IMPLEMENTED` | EN-only | Yes | Yes | No | Online-only | N/A | NOT VER | Partial |
| `CM-BUYER-SUB-001` | M14 | View subscriptions & runs (EN only) | `PARTIALLY IMPLEMENTED` | EN-only | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`prompt5-buyer-orders`) |
| `CM-BUYER-SUB-002` | M14 | Create COD subscription (12-item cap) | `PARTIALLY IMPLEMENTED` | EN-only | Yes | Yes | No | Online-only | N/A | NOT VER | Partial |
| `CM-BUYER-SUB-003` | M14 | Pause/resume/skip/cancel subscription | `PARTIALLY IMPLEMENTED` | EN-only | Yes | Yes | No | Online-only | N/A | NOT VER | Partial |
| `CM-BUYER-NOTIF-001` | M14 | Buyer in-app notifications (no push/SMS) | `PARTIALLY IMPLEMENTED` | EN-only | Yes | Min | No | Online-only | Poll | NOT VER | No |
| `CM-BUYER-PROF-001` | M14 | Buyer profile & language (no Device Sec) | `PARTIALLY IMPLEMENTED` | EN-mix | Yes | Yes | No | Online-only | N/A | NOT VER | Partial |
| `CM-BUYER-PROF-002` | M14 | Buyer Help & Support static modal | `UI PLACEHOLDER / MOCK DATA` | Static | No | No | No | Static | N/A | NOT VER | No |
| `CM-STAFF-HOME-001` | M15 | Staff 7-variant role dashboards | `PARTIALLY IMPLEMENTED` | Bugs | Yes | Yes | No | Mem cache | N/A | NOT VER | Present (`phase4-3`, `phase4-4`) |
| `CM-STAFF-HOME-002` | M15 | Staff SSE realtime sync (30s poll) | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | SSE | NOT VER | No |
| `CM-STAFF-HOME-003` | M15 | Staff connectivity health pill (`/health/live`) | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online chk | N/A | NOT VER | Partial |
| `CM-STAFF-ANALYT-001` | M15 | Staff Analytics & Charts (EN leftovers) | `PARTIALLY IMPLEMENTED` | EN-mix | Yes | Yes | No | Online-only | N/A | NOT VER | Partial |
| `CM-STAFF-SCAN-001` | M15 | Staff Scan / RFID lookup workspace | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Partial |
| `CM-STAFF-NOTIF-001` | M15 | Staff notifications & SLA alerts | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | Poll | NOT VER | Present (`phase4-7`) |
| `CM-STAFF-PROF-001` | M15 | Staff More / Profile / Language / Ticket | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`staff-header-and-profile`) |
| `CM-STAFF-SEC-001` | M15 | Staff Device Security view | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Partial |
| `CM-STAFF-SUP-001` | M15 | Staff Support Helpdesk Inbox | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | Ready | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`support-071`) |
| `CM-STAFF-MOD-001` | M16 | Milk Collection intake/adjust/receipt | `PARTIALLY IMPLEMENTED` | EN-mix | Yes | Yes | Locked | Online-only | Locked | NOT VER | Present (`mobile-category-parity`) |
| `CM-STAFF-MOD-002` | M16 | Farmers directory, edit & approval | `PARTIALLY IMPLEMENTED` | Bugs | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`phase6`) |
| `CM-STAFF-MOD-003` | M16 | Biometrics & RFID module (RFID only) | `PARTIALLY IMPLEMENTED` | Gaps | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`phase6`) |
| `CM-STAFF-MOD-004` | M16 | Billing & Payments (**Hooks violation L105**) | `BROKEN` | Hooks | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`phase6`) |
| `CM-STAFF-MOD-005` | M16 | Advances & Loans (**Hooks violation L92**) | `BROKEN` | Hooks | Yes | Yes | Locked | Online-only | Locked | NOT VER | Present (`phase6`) |
| `CM-STAFF-MOD-006` | M16 | Ledger & Cash/Bank (**Hooks violation L88**) | `BROKEN` | Hooks | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`phase6`) |
| `CM-STAFF-MOD-007` | M16 | Annual Bonus (**Hooks violation L78**) | `BROKEN` | Hooks | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`phase6`) |
| `CM-STAFF-MOD-008` | M16 | Stock & Feed Inventory (8 tabs, 9 no-err) | `PARTIALLY IMPLEMENTED` | EN-mix | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`phase6`) |
| `CM-STAFF-MOD-009` | M16 | Dairy Store mobile (no offline/back/cat) | `PARTIALLY IMPLEMENTED` | Bugs | Yes | Yes | No | No guard! | N/A | NOT VER | Present (`dairy-store-mobile`) |
| `CM-STAFF-MOD-010` | M16 | Retail & Bulk Dispatch (**Hooks viol L112**) | `BROKEN` | Hooks | Yes | Yes | Locked | Online-only | Locked | NOT VER | Present (`phase6`) |
| `CM-STAFF-MOD-011` | M16 | Rate Charts & Vision OCR (40-row cap) | `PARTIALLY IMPLEMENTED` | EN-mix | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`cross-app-collection`) |
| `CM-STAFF-MOD-012` | M16 | Reports Hub (19 reports + 8 docs + export) | `PARTIALLY IMPLEMENTED` | EN-mix | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`phase8-mobile-reports`) |
| `CM-STAFF-MOD-013` | M16 | `module/reports` → `/analytics` redirect | `FULLY IMPLEMENTED – SOURCE VERIFIED` | N/A | N/A | N/A | N/A | Local route | N/A | NOT VER | Present (`phase4-2`) |
| `CM-STAFF-MOD-014` | M16 | Settings read-only config & roster | `PARTIALLY IMPLEMENTED` | EN-mix | Yes | Yes | Status | Partial | N/A | NOT VER | Present (`phase4-5`) |
| `CM-HW-001` | M17 | Hardware Diagnostics & Kiosk Registry | `PARTIALLY IMPLEMENTED` | Gaps | Yes | Yes | No | Online-only | N/A | NOT VER | Present (`phase9-hardware`) |
| `CM-HW-002` | M17 | EKOMILK Calibration & Passcode Vault | `PARTIALLY IMPLEMENTED` | Gaps | Yes | Yes | No | BLE keypad | Audit | NOT VER | Present (`ekomilk-calibration`) |
| `CM-HW-003` | M17 | Android BLE GATT NUS Transport | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | N/A | N/A | N/A | No | HW | N/A | NOT VER | Present (`phase9-ekomilk-ble`) |
| `CM-HW-004` | M17 | Bluetooth SPP ESC/POS Thermal Printer | `PARTIALLY IMPLEMENTED` | N/A | N/A | N/A | No | HW | N/A | NOT VER | Present (`d6-native-hardware`) |
| `CM-HW-005` | M17 | USB OTG Serial (enumeration only) | `PARTIALLY IMPLEMENTED` | N/A | N/A | N/A | No | HW | N/A | NOT VER | Present (`d6-native-hardware`) |
| `CM-HW-006` | M17 | USB HID Wedge RFID Adapter (2.5s debounce) | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | N/A | N/A | N/A | No | HW | N/A | NOT VER | Present (`phase9-hardware`) |
| `CM-HW-007` | M17 | Weighing Scale Stream Adapter | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | N/A | N/A | N/A | No | HW | N/A | NOT VER | Present (`phase9-hardware`) |
| `CM-OFFLINE-001` | M18 | Native SQLite/SQLCipher initialization | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | N/A | N/A | N/A | SQLite | Engine | N/A | NOT VER | **NO** (0 imports) |
| `CM-OFFLINE-002` | M18 | Schema v1 additive migrations | `FULLY IMPLEMENTED – SOURCE VERIFIED` | N/A | N/A | N/A | SQLite | Engine | N/A | NOT VER | Present (`node:sqlite` only) |
| `CM-OFFLINE-003` | M18 | 5-tier policy & 6-entity allowlist lock | `FULLY IMPLEMENTED – SOURCE VERIFIED` | N/A | N/A | Yes | SQLite | Locked | N/A | NOT VER | Present (`d4-offline`) |
| `CM-OFFLINE-004` | M18 | Transactional Outbox Queue | `FULLY IMPLEMENTED – SOURCE VERIFIED` | N/A | N/A | Yes | SQLite | Unwired | Engine | NOT VER | Present (`phase5-sqlite`) |
| `CM-OFFLINE-005` | M18 | Conflict Repository (no Review UI!) | `PARTIALLY IMPLEMENTED` | Missing | N/A | Yes | SQLite | Engine | Engine | NOT VER | Present (`phase5-sync`) |
| `CM-OFFLINE-006` | M18 | Sync Metadata & Cursors | `FULLY IMPLEMENTED – SOURCE VERIFIED` | N/A | N/A | Yes | SQLite | Engine | Engine | NOT VER | Present (`phase5-sqlite`) |
| `CM-OFFLINE-007` | M18 | SQLCipher migration & key rotation | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | N/A | N/A | N/A | SQLite | Engine | N/A | NOT VER | Simulated XOR only |
| `CM-OFFLINE-008` | M18 | Web IndexedDB v2 AES-256-GCM | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | N/A | N/A | N/A | IDB v2 | Engine | N/A | NOT VER | Metadata only |
| `CM-OFFLINE-009` | M18 | Provisional offline business ops | `DISABLED INTENTIONALLY` | N/A | N/A | Yes | Locked | Blocked | Blocked | NOT VER | Present (`phase6`) |
| `CM-SYNC-001` | M18 | `SyncCoordinator` + HTTP batch transport | `PARTIALLY IMPLEMENTED` | No btn | Yes | Yes | SQLite | No NetInfo | Engine | NOT VER | Mock transport only |
| `CM-I18N-001` | M18 | Trilingual `en`/`mr`/`kn` (1,313 keys) | `FULLY IMPLEMENTED – SOURCE VERIFIED` | Partial | N/A | N/A | SecStore | Full | N/A | NOT VER | Present (`phase4-6-loc`) |
| `CM-SMS-001` | M18 | Client SMS dispatch stub | `DISABLED INTENTIONALLY` | N/A | N/A | Server | No | N/A | N/A | N/A | N/A |
| `CM-UPD-001` | M18 | OTA App Updates (`ENABLED=false`) | `DISABLED INTENTIONALLY` | N/A | N/A | N/A | No | N/A | N/A | N/A | N/A |
| `CM-PUSH-001` | M18 | Push Notifications / FCM tokens | `NOT IMPLEMENTED` | No | Unmnt | Unmnt | No | N/A | N/A | NOT VER | No |
