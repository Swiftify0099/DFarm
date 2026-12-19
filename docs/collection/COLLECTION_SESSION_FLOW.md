# DFarm Collection Shift Session Lifecycle & Operational Flow

**Modules:**
- Authoritative Backend: `services/backend/src/application/services/ShiftSessionScheduler.ts`, `services/backend/src/application/use-cases/sessions/ShiftSessionUseCases.ts`, `services/backend/src/presentation/routes/collections.routes.ts`
- Collection PWA: `apps/dfarm-collection-app`
- Expo Mobile Staff App: `apps/dfarm-customer-app` (`/(staff)/module/milk-collection`)
- Persistence: `kiosk_shift_sessions` (tenant operational database)

---

## 1. Authoritative Automatic Shift Policy

Milk collection shifts follow the **dairy-configured schedule** resolved in the authoritative dairy/center timezone (`DairyTimeService`):

- **Default Morning Window:** `05:00` – `11:59` (closes automatically at `12:00`)
- **Default Evening Window:** `16:00` – `22:59` (closes automatically at `23:00`)
- **Closed Intervals:** Outside configured windows (default `12:00–15:59` and `23:00–04:59`), collection is **CLOSED** and no active session is created or returned.
- Custom shift hours and custom IANA timezones are read from `dairy_measurement_configs` (center override → organization-wide → `organizations` → platform default). Clients never hardcode shift windows or close sessions using local device clocks.

```mermaid
sequenceDiagram
    autonumber
    participant Sched as ShiftSessionScheduler (Backend)
    participant DB as kiosk_shift_sessions (Tenant DB)
    participant API as GET /collections/sessions/active
    participant SSE as Realtime SSE Stream
    participant Clients as Collection PWA & Expo Mobile

    Sched->>DB: Acquire PG advisory lock (770104)
    Sched->>DB: Discover active OPEN sessions + eligible devices (COUNTER_TERMINAL, MOBILE_COLLECTOR)
    Sched->>DB: Close stale OPEN sessions (past date / shift / closed gap)
    Sched->>DB: Open active scheduled session if window OPEN and none OPEN
    Sched->>SSE: Broadcast SESSION_CLOSED / SESSION_OPENED
    Clients->>API: Refresh on focus, foreground, reconnect, SSE event, or intake completion
    API->>DB: Run reconcileScheduledShiftSession(...)
    API-->>Clients: Authoritative { data: session | null, isCollectionOpen, schedule, autoClosedSessionCode }
```

---

## 2. Device Eligibility & Multi-Instance Safety

- **Eligible automatic station types:** Only active, unblocked, non-revoked rows in tenant `devices` with a non-null `center_id` and `device_type IN ('COUNTER_TERMINAL', 'MOBILE_COLLECTOR')` are automatically reconciled.
- **Excluded devices:**
  - `REGISTRATION_TABLET` devices are excluded.
  - Revoked, blocked, or inactive devices are excluded.
  - Personal mobile installations (stored in control-plane `global_mobile_app_devices`) are isolated from operational collection terminals and never receive automatic station shifts.
- **Concurrency safety:**
  - `ShiftSessionScheduler` acquires PostgreSQL advisory lock `770104` (`pg_try_advisory_lock`) across sibling backend instances (falling back to local single-flight on minimal test doubles without advisory lock support).
  - Partial unique index `uq_kiosk_shift_sessions_active_open` on `(organization_id, center_id, device_identifier) WHERE status = 'OPEN'` prevents duplicate open sessions atomically.
  - `reconcileScheduledShiftSession` handles `SessionConflictError` races by returning the winning concurrent `OPEN` session.

---

## 3. UI Policy Across Applications

- Both **Collection PWA** and **Expo Mobile Staff Milk Collection (`/(staff)/module/milk-collection`)**:
  - Display the authoritative shift status (`OPEN` / `CLOSED`), active session code, shift (`MORNING` / `EVENING`), business date, dairy timezone, scheduled window hours, next scheduled window when closed, and last schedule check timestamp.
  - Surface clear auto-close / auto-transition notices when `autoClosedSessionCode` is returned or session state transitions.
  - Do **not** expose routine manual `Open Shift`, `MORNING/EVENING` picker, `Close Shift`, or `Reopen Shift` controls to regular collection operators.
  - Refresh state on screen focus, app foreground resume, connectivity restore, `SESSION_OPENED` / `SESSION_CLOSED` realtime events, and after milk collection operations.

---

## 4. Manually Closed Sessions & Maintenance APIs

- Backend maintenance endpoints (`POST /collections/sessions/open`, `POST /collections/sessions/:sessionId/close`, `POST /collections/sessions/reopen`) remain server-side permission-protected for authorized administrative/maintenance recovery workflows.
- **Approved rule for manual close during an active scheduled window:** Per `reconcileScheduledShiftSession` (`ShiftSessionUseCases.ts`), closing a session marks that session record `CLOSED` and preserves its finalized totals. Because the authoritative automatic policy keeps collection open throughout an active scheduled window, the next reconciliation sweep or `GET /collections/sessions/active` call inside the active window automatically opens a replacement `OPEN` session with a new unique `session_code`.
- Outside an active scheduled window, `POST /collections/sessions/open` rejects requests with `409 SHIFT_CLOSED`.
- `POST /collections/sessions/open` with a mismatched shift or business date rejects with `409 SHIFT_WINDOW_MISMATCH`.
