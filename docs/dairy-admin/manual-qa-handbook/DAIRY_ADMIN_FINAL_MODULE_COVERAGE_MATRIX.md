# DFarm Dairy Admin — Final Module Coverage Matrix (32 Modules)

**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Actual HEAD:** `4e442b222145177eef9f2469b0224e90670b41c0` (+ uncommitted local fixes)  
**Scope:** **DFarm Dairy Admin Only** (`apps/dfarm-dairy-admin`; `MOD-32` embedded Farmer Portal boundary noted).

---
| Code | Module | Total IDs | Fixed (P5 + Final) | Open Bugs | Not Impl / By Design | Impl % | Manual TC % | Manual Status |
|---|---|---:|---:|---:|---:|---:|---:|---|
| `MOD-01` | Public Auth, Activation & Unified Login | 11 | 1 (`DA-BUG-013`) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-02` | Public Legal & Compliance Pages | 2 | 1 (`DA-BUG-009`) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-03` | App Shell, Navigation, Notifications & Session | 10 | 4 (`002/010/017/019`) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-04` | Dairy Dashboard & Realtime Monitoring | 8 | 1 (`DA-BUG-018`) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-05` | Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements | 8 | 1 (`DA-BUG-006`) | 0 | 1 (`DA-PROFILE-007`) | 88% | 100% | `NOT RUN` |
| `MOD-06` | Farmer / Customer Directory & Dossier | 6 | 2 (`007/031`, `032` FP) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-07` | Pending Approvals & Offline Reconciliation | 5 | 0 | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-08` | Milk Buyer Management | 5 | 0 | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-09` | Face Biometrics Lifecycle | 4 | 0 | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-10` | RFID Card Registry & Dairy Debit Cards | 7 | 4 (`DA-BUG-001`) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-11` | Live Collection Counter, Hardware/BLE & Calibration | 6 | 3 (`014/020/028`) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-12` | Collection Sessions | 4 | 0 | 0 | 1 (`DA-BUG-022`) | 75% | 100% | `NOT RUN` |
| `MOD-13` | Milk Collection & Dairy Sales Register | 4 | 0 | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-14` | Quality Analytics | 1 | 1 (`DA-BUG-008`) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-15` | Milk Rate Charts, Matrix, Vision OCR & Auto Builder | 8 | 3 (`025/029/030`) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-16` | Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory | 14 | 0 *(incl. `CURRENT_DATE` fix)* | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-17` | Farmer Advances & Loan Recovery | 7 | 1 (`DA-BUG-016`) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-18` | Annual Bonus & Incentives | 6 | 0 | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-19` | Customer Account Ledger (Khata) | 2 | 0 | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-20` | Milk Bills & Settlement Statements | 4 | 1 (`DA-BUG-023`) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-21` | Payment Register, Settlement Batches & Union Bank Payout | 6 | 0 *(incl. `getServerNow()` fix)* | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-22` | Cash & Bank Book | 3 | 1 (`DA-BUG-027`) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-23` | Feed & Stock Inventory (incl. `/feed/sales` alias) | 7 | 1 (`DA-BUG-004`) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-24` | Dairy Store Products (`hasOwnShop` Gated) | 7 | 1 (`DA-BUG-012`) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-25` | Buyer Orders & Delivery Policy | 6 | 2 (`011/015`) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-26` | Devices, Station Monitoring & EKOMILK Panel | 5 | 1 (`DA-BUG-005`) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-27` | Reports Hub & Operating Expenses | 5 | 0 *(canonical guards updated)* | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-28` | Staff & Granular Permissions | 5 | 0 | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-29` | HR: Employees, Attendance & Payroll | 6 | 1 (`DA-BUG-026`) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-30` | Audit Trail & Governance Log | 2 | 2 (`003/024`) | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-31` | Support & Helpdesk | 4 | 0 | 0 | 0 | 100% | 100% | `NOT RUN` |
| `MOD-32` | Embedded Farmer Self-Service Portal (Boundary) | 1 | 0 | 0 | 0 | 100% | 100% | `NOT RUN` |

> Note: Cross-module automated coverage & a11y debt remains tracked under `DA-BUG-021` (`OPEN – CONFIRMED`) in `DAIRY_ADMIN_REMAINING_TEST_COVERAGE_REPORT.md`.
