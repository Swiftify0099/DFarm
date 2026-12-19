# Schedulers, Reliable Notifications & Support Operations (D7)

> **Source of truth:** [PlatformSchedulerCoordinator.ts](file:///services/backend/src/application/services/PlatformSchedulerCoordinator.ts), [ShiftSessionScheduler.ts](file:///services/backend/src/application/services/ShiftSessionScheduler.ts), [AccountDeletionService.ts](file:///services/backend/src/application/services/AccountDeletionService.ts), [notification.service.ts](file:///services/backend/src/modules/notifications/services/notification.service.ts), [sms.provider.ts](file:///services/backend/src/modules/notifications/providers/sms.provider.ts), [SupportHelpdeskService.ts](file:///services/backend/src/application/services/SupportHelpdeskService.ts), [server.ts](file:///services/backend/src/server.ts)

## 1. Automated Recurring Schedulers

`server.ts` starts `shiftSessionScheduler` and `platformSchedulerCoordinator` automatically once `tenantDbManager.initialize()` completes (suppressed when `NODE_ENV=test` to avoid dangling timers during unit tests):

- **Distributed Lock & Concurrency Safety:** Every job runs inside `runWithDistributedLock`, attempting PostgreSQL advisory locks (`pg_try_advisory_lock`) with safe `LOCAL_SINGLE_FLIGHT` mutex fallback when testing under `pg-mem`.
- **D7.1 Account Deletion Overdue Sweep (`accountDeletionOverdue`, default 15 min):** Evaluates eligible requests (`VERIFIED_PENDING_REVIEW`, `IN_PROGRESS`, `FAILED`) past `sla_due_at`, flags `overdue_escalated_at`, escalates linked support tickets, and logs `OVERDUE_ESCALATED` idempotently. Future, completed, or rejected requests are untouched.
- **D7.2 Notification Retry Sweep (`notificationRetries`, default 1 min):** Executes `NotificationService.processRetries(20)` using exponential backoff (`10s`, `20s`, `40s`) across active tenant DBs.
- **D7.3 Dairy Operations Sweep (`dairyOperationsSweep`, default 5 min):** Resolves each center's configured `center_settings.business_timezone` / `dairy_centers.timezone` (`Asia/Kolkata` fallback, never hardcoded UTC), detects low-stock inventory (`current_stock <= reorder_threshold`), counts stuck offline outbox failures, and invokes `supportHelpdeskService.evaluateSlaBreaches`.
- **Observability:** `getHealthSnapshot()` exposes `lastRunAt`, `lastSuccessAt`, `lastError`, `failureCount`, and `lastSummary` per job.

## 2. Reliable Notification Delivery & Secret Safety

- Supported channels: `IN_APP` (internal inbox -> `DELIVERED`), `PUSH` (FCM), `SMS` ([SmsNotificationProvider](file:///services/backend/src/modules/notifications/providers/sms.provider.ts) -> `DoveSmsService`), `WHATSAPP` (`WhatsAppBusinessProvider`), plus transactional `EmailService`.
- Unconfigured external gateways (`DOVE_SMS_AUTHKEY`, WhatsApp tokens, FCM) return `BLOCKED` cleanly — **never marking queued messages as `DELIVERED`**. Logs mask mobile numbers (`maskPhoneNumber`) and omit API keys/secrets.

## 3. 365-Day Support Boundary (D7.4)

- Software capabilities (ticket intake, priority SLA policies, `pauseOnWaitingCustomer`, automated SLA breach detection, platform team escalation, audit trails, KB articles, and analytics) are implemented in [SupportHelpdeskService.ts](file:///services/backend/src/application/services/SupportHelpdeskService.ts).
- **24x7 / 365-day human support availability** is an operational staffing and SLA commitment outside repository code scope.
