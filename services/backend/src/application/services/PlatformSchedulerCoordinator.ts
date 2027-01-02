import { DEFAULT_DAIRY_TIMEZONE, formatDateInTimeZone } from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { NotificationService } from '../../modules/notifications/services/notification.service.js';
import { logger } from '../../shared/logger/index.js';
import { accountDeletionService } from './AccountDeletionService.js';
import { supportHelpdeskService } from './SupportHelpdeskService.js';
import { buyerSubscriptionService } from './BuyerSubscriptionService.js';
import { buyerOrderService } from './BuyerOrderService.js';
import { buyerStockCompensationService } from './BuyerStockCompensationService.js';
import {
  SCHEDULER_JOB_LOCK_KEYS,
  SchedulerLeaseLostError,
  SchedulerLeaseService,
  schedulerLeaseService as defaultSchedulerLeaseService,
  type KnownSchedulerJobName,
  type SchedulerLeaseContext,
  type SchedulerLockMode,
} from './SchedulerLeaseService.js';

export interface ScheduledJobRunStatus {
  jobName: string;
  lockMode: SchedulerLockMode;
  advisoryLockKey: number;
  lastFencingToken: string | null;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  failureCount: number;
  lastSummary: Record<string, unknown> | null;
}

export interface DairyOperationsSweepSummary {
  dairiesScanned: number;
  centersEvaluated: number;
  lowStockAlertsDetected: number;
  staleOfflineFailuresDetected: number;
  helpdeskSlaWarningsRecorded: number;
  helpdeskSlaBreachesRecorded: number;
  errors: number;
  sampleCenterLocalDates: Array<{ centerId: string; timezone: string; localDate: string }>;
}

const DEFAULT_DELETION_INTERVAL_MS = 15 * 60_000;
const DEFAULT_RETRY_INTERVAL_MS = 60_000;
const DEFAULT_DAIRY_OPS_INTERVAL_MS = 5 * 60_000;
const DEFAULT_BUYER_SUBS_INTERVAL_MS = 15 * 60_000;
const DEFAULT_BUYER_EXPIRY_INTERVAL_MS = 5 * 60_000;
const DEFAULT_BUYER_COMP_INTERVAL_MS = 60_000;

export class PlatformSchedulerCoordinator {
  private deletionTimer: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private opsTimer: NodeJS.Timeout | null = null;
  private buyerSubsTimer: NodeJS.Timeout | null = null;
  private buyerExpiryTimer: NodeJS.Timeout | null = null;
  private buyerCompTimer: NodeJS.Timeout | null = null;

  private readonly activePromises = new Map<string, Promise<unknown>>();
  private readonly leaseService: SchedulerLeaseService;
  private readonly statuses: Map<string, ScheduledJobRunStatus>;

  constructor(options?: { leaseService?: SchedulerLeaseService }) {
    this.leaseService = options?.leaseService ?? defaultSchedulerLeaseService;
    this.statuses = new Map<string, ScheduledJobRunStatus>([
      [
        'accountDeletionOverdue',
        {
          jobName: 'accountDeletionOverdue',
          lockMode: 'LOCAL_SINGLE_FLIGHT',
          advisoryLockKey: SCHEDULER_JOB_LOCK_KEYS.accountDeletionOverdue,
          lastFencingToken: null,
          lastRunAt: null,
          lastSuccessAt: null,
          lastError: null,
          failureCount: 0,
          lastSummary: null,
        },
      ],
      [
        'notificationRetries',
        {
          jobName: 'notificationRetries',
          lockMode: 'LOCAL_SINGLE_FLIGHT',
          advisoryLockKey: SCHEDULER_JOB_LOCK_KEYS.notificationRetries,
          lastFencingToken: null,
          lastRunAt: null,
          lastSuccessAt: null,
          lastError: null,
          failureCount: 0,
          lastSummary: null,
        },
      ],
      [
        'dairyOperationsSweep',
        {
          jobName: 'dairyOperationsSweep',
          lockMode: 'LOCAL_SINGLE_FLIGHT',
          advisoryLockKey: SCHEDULER_JOB_LOCK_KEYS.dairyOperationsSweep,
          lastFencingToken: null,
          lastRunAt: null,
          lastSuccessAt: null,
          lastError: null,
          failureCount: 0,
          lastSummary: null,
        },
      ],
      [
        'buyerSubscriptions',
        {
          jobName: 'buyerSubscriptions',
          lockMode: 'LOCAL_SINGLE_FLIGHT',
          advisoryLockKey: SCHEDULER_JOB_LOCK_KEYS.buyerSubscriptions,
          lastFencingToken: null,
          lastRunAt: null,
          lastSuccessAt: null,
          lastError: null,
          failureCount: 0,
          lastSummary: null,
        },
      ],
      [
        'buyerExpiredReservations',
        {
          jobName: 'buyerExpiredReservations',
          lockMode: 'LOCAL_SINGLE_FLIGHT',
          advisoryLockKey: SCHEDULER_JOB_LOCK_KEYS.buyerExpiredReservations,
          lastFencingToken: null,
          lastRunAt: null,
          lastSuccessAt: null,
          lastError: null,
          failureCount: 0,
          lastSummary: null,
        },
      ],
      [
        'buyerStockCompensations',
        {
          jobName: 'buyerStockCompensations',
          lockMode: 'LOCAL_SINGLE_FLIGHT',
          advisoryLockKey: SCHEDULER_JOB_LOCK_KEYS.buyerStockCompensations,
          lastFencingToken: null,
          lastRunAt: null,
          lastSuccessAt: null,
          lastError: null,
          failureCount: 0,
          lastSummary: null,
        },
      ],
    ]);
  }

  public start(options?: {
    deletionIntervalMs?: number;
    retryIntervalMs?: number;
    opsIntervalMs?: number;
    buyerSubsIntervalMs?: number;
    buyerExpiryIntervalMs?: number;
    buyerCompIntervalMs?: number;
  }): void {
    if (process.env['NODE_ENV'] === 'test') {
      return;
    }

    if (!this.deletionTimer) {
      const interval = options?.deletionIntervalMs ?? DEFAULT_DELETION_INTERVAL_MS;
      this.deletionTimer = setInterval(() => {
        void this.runAccountDeletionSweepOnce().catch((err) => {
          logger.warn({ err }, 'Scheduled account deletion overdue sweep failed');
        });
      }, interval);
      this.deletionTimer.unref?.();
    }

    if (!this.retryTimer) {
      const interval = options?.retryIntervalMs ?? DEFAULT_RETRY_INTERVAL_MS;
      this.retryTimer = setInterval(() => {
        void this.runNotificationRetrySweepOnce().catch((err) => {
          logger.warn({ err }, 'Scheduled notification retry sweep failed');
        });
      }, interval);
      this.retryTimer.unref?.();
    }

    if (!this.opsTimer) {
      const interval = options?.opsIntervalMs ?? DEFAULT_DAIRY_OPS_INTERVAL_MS;
      this.opsTimer = setInterval(() => {
        void this.runDairyOperationsSweepOnce().catch((err) => {
          logger.warn({ err }, 'Scheduled dairy operations sweep failed');
        });
      }, interval);
      this.opsTimer.unref?.();
    }

    if (!this.buyerSubsTimer) {
      const interval = options?.buyerSubsIntervalMs ?? DEFAULT_BUYER_SUBS_INTERVAL_MS;
      this.buyerSubsTimer = setInterval(() => {
        void this.runBuyerSubscriptionsSweepOnce().catch((err) => {
          logger.warn({ err }, 'Scheduled buyer subscriptions sweep failed');
        });
      }, interval);
      this.buyerSubsTimer.unref?.();
    }

    if (!this.buyerExpiryTimer) {
      const interval = options?.buyerExpiryIntervalMs ?? DEFAULT_BUYER_EXPIRY_INTERVAL_MS;
      this.buyerExpiryTimer = setInterval(() => {
        void this.runBuyerExpiredReservationsSweepOnce().catch((err) => {
          logger.warn({ err }, 'Scheduled buyer expired reservations sweep failed');
        });
      }, interval);
      this.buyerExpiryTimer.unref?.();
    }

    if (!this.buyerCompTimer) {
      const interval = options?.buyerCompIntervalMs ?? DEFAULT_BUYER_COMP_INTERVAL_MS;
      this.buyerCompTimer = setInterval(() => {
        void this.runBuyerStockCompensationSweepOnce().catch((err) => {
          logger.warn({ err }, 'Scheduled buyer stock compensation recovery sweep failed');
        });
      }, interval);
      this.buyerCompTimer.unref?.();
    }

    logger.info('PlatformSchedulerCoordinator background jobs started');
  }

  public stop(): void {
    if (this.deletionTimer) {
      clearInterval(this.deletionTimer);
      this.deletionTimer = null;
    }
    if (this.retryTimer) {
      clearInterval(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.opsTimer) {
      clearInterval(this.opsTimer);
      this.opsTimer = null;
    }
    if (this.buyerSubsTimer) {
      clearInterval(this.buyerSubsTimer);
      this.buyerSubsTimer = null;
    }
    if (this.buyerExpiryTimer) {
      clearInterval(this.buyerExpiryTimer);
      this.buyerExpiryTimer = null;
    }
    if (this.buyerCompTimer) {
      clearInterval(this.buyerCompTimer);
      this.buyerCompTimer = null;
    }
    this.leaseService.abortActiveLeases('PlatformSchedulerCoordinator stopped');
  }

  public getHealthSnapshot(): Record<string, ScheduledJobRunStatus> {
    return Object.fromEntries(Array.from(this.statuses.entries()).map(([k, v]) => [k, { ...v }]));
  }

  private async runWithDistributedLock<T>(
    jobName: Exclude<KnownSchedulerJobName, 'shiftSessionReconciliation'>,
    fn: (leaseCtx: SchedulerLeaseContext) => Promise<T>
  ): Promise<T> {
    const existing = this.activePromises.get(jobName) as Promise<T> | undefined;
    if (existing) {
      return existing;
    }

    const advisoryLockKey = SCHEDULER_JOB_LOCK_KEYS[jobName];
    const work = (async (): Promise<T> => {
      const status = this.statuses.get(jobName)!;
      status.lastRunAt = new Date().toISOString();

      try {
        const leaseResult = await this.leaseService.withDistributedLease(
          { jobName, advisoryLockKey },
          async (leaseCtx) => {
            status.lockMode = leaseCtx.lockMode;
            status.lastFencingToken = leaseCtx.fencingToken;
            return await fn(leaseCtx);
          }
        );

        status.lockMode = leaseResult.lockMode;
        if (!leaseResult.executed) {
          return status.lastSummary as T;
        }

        const result = leaseResult.result as T;
        status.lastSuccessAt = new Date().toISOString();
        status.lastError = null;
        status.lastSummary = (
          result && typeof result === 'object' ? result : { value: result }
        ) as Record<string, unknown>;
        return result;
      } catch (err: any) {
        if (err instanceof SchedulerLeaseLostError) {
          status.lastError = err.message.slice(0, 300);
          return status.lastSummary as T;
        }
        status.failureCount += 1;
        status.lastError = String(err?.message || 'Unknown scheduler failure').slice(0, 300);
        throw err;
      }
    })().finally(() => {
      if (this.activePromises.get(jobName) === work) {
        this.activePromises.delete(jobName);
      }
    });

    this.activePromises.set(jobName, work);
    return work;
  }

  public async runAccountDeletionSweepOnce(now?: Date) {
    return this.runWithDistributedLock('accountDeletionOverdue', () =>
      accountDeletionService.evaluateOverdueDeletionRequests({
        actorRole: 'SYSTEM_ESCALATOR',
        actorUserId: '00000000-0000-0000-0000-000000000001',
        now,
      })
    );
  }

  public async runNotificationRetrySweepOnce(limit = 20) {
    return this.runWithDistributedLock('notificationRetries', () =>
      NotificationService.processRetries(limit)
    );
  }

  public async runDairyOperationsSweepOnce(now?: Date): Promise<DairyOperationsSweepSummary> {
    return this.runWithDistributedLock('dairyOperationsSweep', async (leaseCtx) => {
      const refNow = now ?? new Date();
      const summary: DairyOperationsSweepSummary = {
        dairiesScanned: 0,
        centersEvaluated: 0,
        lowStockAlertsDetected: 0,
        staleOfflineFailuresDetected: 0,
        helpdeskSlaWarningsRecorded: 0,
        helpdeskSlaBreachesRecorded: 0,
        errors: 0,
        sampleCenterLocalDates: [],
      };

      const orgIds = await tenantDbManager.listActiveTenantOrganizationIds();
      for (const orgId of orgIds) {
        if (leaseCtx.isOwnershipLost()) {
          logger.warn({ jobName: leaseCtx.jobName }, 'Stopping dairyOperationsSweep early after lease loss');
          break;
        }
        if (leaseCtx.lockMode === 'DB_LEASE') {
          const stillOwned = await leaseCtx.renewNow();
          if (!stillOwned) {
            break;
          }
        }
        if (!orgId || tenantDbManager.isPlatformFederationDairy(orgId)) continue;
        summary.dairiesScanned += 1;

        try {
          const tenantDb = await tenantDbManager.getStrictTenantDb(orgId);

          // 1. Evaluate center local operating dates using configured center timezones (never hardcode UTC)
          const centersRes = await tenantDb.query<{
            id: string;
            timezone: string | null;
            business_timezone: string | null;
          }>(
            `SELECT dc.id, dc.timezone, cs.business_timezone
             FROM dairy_centers dc
             LEFT JOIN center_settings cs ON cs.center_id = dc.id
             WHERE dc.organization_id = $1 AND dc.status = 'ACTIVE';`,
            [orgId]
          );

          for (const c of centersRes.rows) {
            summary.centersEvaluated += 1;
            const tz = String(c.business_timezone || c.timezone || DEFAULT_DAIRY_TIMEZONE);
            const localDate = formatDateInTimeZone(refNow, tz);
            if (summary.sampleCenterLocalDates.length < 10) {
              summary.sampleCenterLocalDates.push({ centerId: c.id, timezone: tz, localDate });
            }
          }

          // 2. Detect low feed/inventory stock items against configured reorder thresholds
          const lowStockRes = await tenantDb.query<{ cnt: number }>(
            `SELECT COUNT(*)::int AS cnt
             FROM center_product_inventory
             WHERE organization_id = $1
               AND reorder_threshold > 0
               AND current_stock <= reorder_threshold;`,
            [orgId]
          );
          summary.lowStockAlertsDetected += Number(lowStockRes.rows[0]?.cnt || 0);

          // 3. Detect offline sync conflict/auth failures needing operator attention
          const offlineFailRes = await tenantDb.query<{ cnt: number }>(
            `SELECT COUNT(*)::int AS cnt
             FROM mobile_offline_outbox_receipts
             WHERE organization_id = $1
               AND status IN ('CONFLICT', 'REJECTED_AUTH');`,
            [orgId]
          ).catch(() => ({ rows: [{ cnt: 0 }] }));
          summary.staleOfflineFailuresDetected += Number(offlineFailRes.rows[0]?.cnt || 0);

          // 4. Evaluate Helpdesk SLA warnings & breaches safely
          const slaRes = await supportHelpdeskService
            .evaluateSlaBreaches(orgId, refNow.getTime())
            .catch(() => ({ warningsRecorded: 0, breachesRecorded: 0 }));
          summary.helpdeskSlaWarningsRecorded += Number(slaRes.warningsRecorded || 0);
          summary.helpdeskSlaBreachesRecorded += Number(slaRes.breachesRecorded || 0);
        } catch (err) {
          summary.errors += 1;
          logger.warn({ orgId, err }, 'Dairy operational sweep encountered tenant error');
        }
      }

      return summary;
    });
  }

  public async runBuyerSubscriptionsSweepOnce(targetDateIso?: string) {
    return this.runWithDistributedLock('buyerSubscriptions', () =>
      buyerSubscriptionService.runDueSubscriptionsOnce(targetDateIso)
    );
  }

  public async runBuyerExpiredReservationsSweepOnce() {
    return this.runWithDistributedLock('buyerExpiredReservations', () =>
      buyerOrderService.releaseExpiredReservationsOnce()
    );
  }

  public async runBuyerStockCompensationSweepOnce(options?: { limit?: number; ignoreBackoff?: boolean }) {
    return this.runWithDistributedLock('buyerStockCompensations', () =>
      buyerStockCompensationService.reconcilePendingJobs(options)
    );
  }
}

export const platformSchedulerCoordinator = new PlatformSchedulerCoordinator();
