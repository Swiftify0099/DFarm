import { SchedulerLeaseService, type SchedulerLockMode } from './SchedulerLeaseService.js';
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
    sampleCenterLocalDates: Array<{
        centerId: string;
        timezone: string;
        localDate: string;
    }>;
}
export declare class PlatformSchedulerCoordinator {
    private deletionTimer;
    private retryTimer;
    private opsTimer;
    private buyerSubsTimer;
    private buyerExpiryTimer;
    private buyerCompTimer;
    private readonly activePromises;
    private readonly leaseService;
    private readonly statuses;
    constructor(options?: {
        leaseService?: SchedulerLeaseService;
    });
    start(options?: {
        deletionIntervalMs?: number;
        retryIntervalMs?: number;
        opsIntervalMs?: number;
        buyerSubsIntervalMs?: number;
        buyerExpiryIntervalMs?: number;
        buyerCompIntervalMs?: number;
    }): void;
    stop(): void;
    getHealthSnapshot(): Record<string, ScheduledJobRunStatus>;
    private runWithDistributedLock;
    runAccountDeletionSweepOnce(now?: Date): Promise<{
        escalatedCount: number;
        escalatedReferenceCodes: string[];
    }>;
    runNotificationRetrySweepOnce(limit?: number): Promise<{
        processed: number;
        succeeded: number;
        failed: number;
    }>;
    runDairyOperationsSweepOnce(now?: Date): Promise<DairyOperationsSweepSummary>;
    runBuyerSubscriptionsSweepOnce(targetDateIso?: string): Promise<{
        processed: number;
        ordersCreated: number;
        skipped: number;
        failed: number;
    }>;
    runBuyerExpiredReservationsSweepOnce(): Promise<{
        expiredOrders: number;
        skippedOrders: number;
        compensatedCount: number;
        pendingCompensationCount: number;
    }>;
    runBuyerStockCompensationSweepOnce(options?: {
        limit?: number;
        ignoreBackoff?: boolean;
    }): Promise<{
        attempted: number;
        completed: number;
        reconciledAlreadyApplied: number;
        pendingRetry: number;
        permanentFailure: number;
        skippedLocked: number;
    }>;
}
export declare const platformSchedulerCoordinator: PlatformSchedulerCoordinator;
//# sourceMappingURL=PlatformSchedulerCoordinator.d.ts.map