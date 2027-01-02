import pg from 'pg';
export type SchedulerLockMode = 'DB_LEASE' | 'PINNED_PG_ADVISORY_LOCK' | 'LOCAL_SINGLE_FLIGHT' | 'SKIPPED_LOCKED';
/**
 * Unique, collision-free job definitions and legacy advisory lock keys.
 * Key 770104 belongs exclusively to `buyerSubscriptions`; `shiftSessionReconciliation`
 * uses 770107 so no two scheduled jobs ever share a lock identity.
 */
export declare const SCHEDULER_JOB_LOCK_KEYS: {
    readonly accountDeletionOverdue: 770101;
    readonly notificationRetries: 770102;
    readonly dairyOperationsSweep: 770103;
    readonly buyerSubscriptions: 770104;
    readonly buyerExpiredReservations: 770105;
    readonly buyerStockCompensations: 770106;
    readonly shiftSessionReconciliation: 770107;
};
export type KnownSchedulerJobName = keyof typeof SCHEDULER_JOB_LOCK_KEYS;
export declare class SchedulerLeaseLostError extends Error {
    readonly jobName: string;
    readonly ownerToken: string;
    readonly fencingToken: string;
    constructor(jobName: string, ownerToken: string, fencingToken: string, reason?: string);
}
export interface SchedulerLeaseContext {
    jobName: string;
    ownerToken: string;
    fencingToken: string;
    lockMode: Exclude<SchedulerLockMode, 'SKIPPED_LOCKED'>;
    signal: AbortSignal;
    isOwnershipLost: () => boolean;
    assertOwnership: () => void;
    renewNow: () => Promise<boolean>;
}
export interface SchedulerLeaseRunResult<T> {
    executed: boolean;
    lockMode: SchedulerLockMode;
    fencingToken?: string;
    ownerToken?: string;
    ownershipLost?: boolean;
    result?: T;
}
export interface LeaseQueryable {
    query<T extends pg.QueryResultRow = any>(text: string, params?: any[]): Promise<pg.QueryResult<T>>;
}
export interface SchedulerLeaseServiceOptions {
    db?: LeaseQueryable;
    instanceId?: string;
    leaseDurationMs?: number;
    heartbeatIntervalMs?: number;
    directSessionUrl?: string | null;
    allowLocalFallbackWhenLeaseTableMissing?: boolean;
}
/**
 * Checks whether a PostgreSQL connection URL appears to be a transaction-mode
 * pooler (e.g., Supabase PgBouncer port 6543 or `pgbouncer=true`).
 * Never logs or returns the URL itself.
 */
export declare function isTransactionPoolerUrl(rawUrl?: string | null): boolean;
/**
 * Returns a verified non-transaction-pooled session URL if available (for fallback
 * pinned-client advisory locks only when migration 091 has not been applied yet).
 * Never exposes URL credentials.
 */
export declare function resolveSessionCapablePostgresUrl(explicitDirectUrl?: string | null): string | null;
/**
 * PgBouncer-safe distributed job lease service.
 *
 * Primary strategy: Atomic PostgreSQL lease table (`scheduler_job_leases`) with:
 * - Single-statement `INSERT ... ON CONFLICT ... DO UPDATE ... WHERE lease_expires_at <= NOW()`
 * - Monotonically increasing `fencing_token`
 * - Periodic heartbeat renewal while work executes
 * - Owner- & fencing-checked release (preserves row so fencing_token never regresses)
 * - Immediate ownership-loss signaling via AbortSignal & `assertOwnership()`
 *
 * Fallback strategy (when migration 091 table is missing, e.g. PG error 42P01):
 * - If a verified non-transaction-pooled session URL is available, pins a single dedicated
 *   `pg.Client` and acquires/releases `pg_try_advisory_lock`/`pg_advisory_unlock` strictly
 *   on that exact same client. NEVER runs session advisory locks over pooled `db.query()`.
 * - In test/pg-mem environments without the table, falls back to `LOCAL_SINGLE_FLIGHT`.
 */
export declare class SchedulerLeaseService {
    private readonly queryDb;
    private readonly instanceId;
    private readonly defaultLeaseDurationMs;
    private readonly defaultHeartbeatIntervalMs?;
    private readonly explicitDirectUrl?;
    private readonly allowLocalFallbackWhenMissing;
    private readonly activeAbortControllers;
    private missingTableWarned;
    constructor(options?: SchedulerLeaseServiceOptions);
    abortActiveLeases(reason?: string): void;
    withDistributedLease<T>(params: {
        jobName: string;
        advisoryLockKey: number;
        leaseDurationMs?: number;
        heartbeatIntervalMs?: number;
    }, work: (ctx: SchedulerLeaseContext) => Promise<T>): Promise<SchedulerLeaseRunResult<T>>;
    private tryAcquireDbLease;
    private renewDbLease;
    private releaseDbLease;
    /**
     * Verified session-pinned advisory lock fallback (ONLY used when migration 091 table
     * has not been applied yet AND a non-transaction-pooled PostgreSQL URL is configured).
     * Acquires, holds, and releases on the exact same dedicated pg.Client connection.
     */
    private runWithPinnedSessionAdvisoryLock;
}
export declare const schedulerLeaseService: SchedulerLeaseService;
//# sourceMappingURL=SchedulerLeaseService.d.ts.map