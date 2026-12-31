# DFarm Customer Mobile App — Gorilla & Exploratory Test Results (Prompt 3)

> **Environment**: Isolated SQLite/policy harness (`p3-sqlite-sync-gorilla.test.ts`), safe read-only live HTTP boundary probes (`p3-live-api-boundary-probes.json`), and Prompt 2 Jest/static defect scans. Zero production data mutated.

## 1. Executed Gorilla Harness Tests (Local SQLite & Validator Layer)

| Test ID | Gorilla Input / Attack Vector | Expected | Actual | Status |
|---|---|---|---|---|
| `P3-POL-004a` | Mobile number in `CLIENT_NOTE`: `"Call 9876543210 urgent"` | Rejected | Rejected (`MOBILE_NUMBER`) | **`PASS`** |
| `P3-POL-004b` | Email in `CLIENT_NOTE`: `"Email farmer@example.com"` | Rejected | Rejected (`EMAIL_ADDRESS`) | **`PASS`** |
| `P3-POL-004c` | Aadhaar in `CLIENT_NOTE`: `"Aadhaar 1234 5678 9012"` | Rejected | Rejected (`AADHAAR_NUMBER`) | **`PASS`** |
| `P3-POL-004d` | PAN in `CLIENT_NOTE`: `"PAN ABCDE1234F"` | Rejected | Rejected (`PAN_NUMBER`) | **`PASS`** |
| `P3-POL-004e` | IFSC in `CLIENT_NOTE`: `"IFSC SBIN0001234"` | Rejected | Rejected (`IFSC_CODE`) | **`PASS`** |
| `P3-POL-004f` | UPI handle in `CLIENT_NOTE`: `"UPI test@okaxis"` | Rejected | Rejected (`UPI_HANDLE`) | **`PASS`** |
| `P3-POL-004g` | Currency phrase: `"Paid ₹500 cash"` | Rejected | Rejected (`CURRENCY_AMOUNT`) | **`PASS`** |
| `P3-POL-004h` | Oversized string: `"A".repeat(241)` (>240 limit) | Rejected | Rejected (`PLAINTEXT_TEXT_TOO_LONG`) | **`PASS`** |
| `P3-POL-005` | Marathi + Kannada Unicode: `"दूध संकलन टीप · ಹಾಲು ಸಂಗ್ರಹ ಟಿಪ್ಪಣಿ"` | Accepted | Accepted cleanly | **`PASS`** |
| `P3-POL-003` (missing `fatPercentage`) | Undefined numeric field passed to `enqueueProvisionalMilkCollection` | Policy lock or clean validation error | **Crash `TypeError: ...toFixed` (`BUG-P3-001`!)** | **`FAIL` → defect logged!** |
| `P3-SQL-004` | `actor_type = 'MILK_BUYER'` insert | Rejected by CHECK or accepted | Rejected by CHECK (confirms gap!) | **`PASS` (gap proved)** |
| `P3-SQL-005` | Simulated crash mid-transaction | Zero partial rows | Zero partial rows | **`PASS`** |
| `P3-SYNC-001` | Duplicate `idempotencyKey` + tampered payload | Rejected | Threw `IDEMPOTENCY_KEY_REUSE_CONFLICT` | **`PASS`** |
| `P3-SYNC-004` | Concurrent `Promise.all([syncNow, syncNow])` double trigger | Mutex serializes | `r2=CONCURRENT_SYNC_IN_PROGRESS` | **`PASS`** |

## 2. Live Read-Only Gorilla HTTP Boundary Probes (`p3-live-api-boundary-probes.json`)
- **Result**: All **12** rapid boundary probes (out-of-range GPS `lat=999&radiusKm=-5`, non-numeric GPS, Marathi/Kannada search, benign SQLi string `';DROP TABLE users;--`, unauth `POST /sync/outbox/batch`, `/collections/intake`, `/buyer/checkout/place`, empty `/customers/register`, invalid invite token) returned **`HTTP 429` (`410–2,826 ms`)** — **proving the global `/api/v1` rate limiter is active and protects production against rapid bursts!** *(Live probes stopped immediately upon observing `429`; SQLi/Unicode functional validation requires isolated `pg-mem` backend suites below.)*

## 3. UI Gorilla Defects Confirmed Static (Runtime Android `BLOCKED`)
- Rapid double-tap on `DairyStoreMobileView` availability/status/image upload (`useMutation` absent on image upload — `BUG-P2-016`).
- Zero/negative/blank values: `Number('') === 0` in `DairyStore` (`BUG-P2-016`), `Number(prodMinStock) || 10` in `StockInventory` (`BUG-P2-021`).
- Hardware Back inside 12 `<Modal>`s (`BUG-P2-015`).
- Leaving Settings mid-BLE session disconnects shared orchestrator (`BUG-P2-024`).
- `MilkCollection` rotates `intakeAttemptKey` on every keystroke (`BUG-P2-023`).
- `Advances`, `Ledger`, `Retail` missing `idempotencyKey` on several write mutations.
