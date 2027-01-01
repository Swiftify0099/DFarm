export type StockCompensationType = 'CHECKOUT_ROLLBACK' | 'RESERVATION_RELEASE';
export type StockCompensationSourceType = 'DAIRY_STORE' | 'DFARM_STORE';
export type StockCompensationStatus = 'PENDING' | 'RETRYING' | 'COMPLETED' | 'PERMANENT_FAILURE';
export type StockCompensationEventType = 'INTENT_CREATED' | 'ATTEMPT_STARTED' | 'VERSION_CONFLICT_RETRY' | 'RETRY_SCHEDULED' | 'COMPLETED' | 'RECONCILED_ALREADY_APPLIED' | 'PERMANENT_FAILURE';
export interface StockCompensationJobInput {
    idempotencyKey: string;
    compensationType: StockCompensationType;
    sourceType: StockCompensationSourceType;
    organizationId: string | null;
    productId: string;
    quantity: string | number;
    sellerOrderId?: string | null;
    reservationId?: string | null;
    checkoutIdempotencyKey?: string | null;
    reason: string;
    maxAttempts?: number;
}
export interface StockCompensationExecutionResult {
    jobId: string;
    idempotencyKey: string;
    status: StockCompensationStatus | 'LOCKED_BY_OTHER' | 'NOT_FOUND';
    executed: boolean;
    alreadyApplied: boolean;
    movementId: string | null;
    versionConflicts: number;
    errorClass?: string | null;
    errorCode?: string | null;
    errorMessage?: string | null;
}
export interface StockCompensationSummary {
    pending: number;
    retrying: number;
    permanentFailure: number;
    completed: number;
    unresolved: number;
}
/**
 * Exact fixed-point conversion to integer milli-units (NUMERIC(12,3) -> 1 unit = 1000 milli-units).
 * Avoids IEEE-754 floating-point drift across stock deductions, restorations, and reconciliation.
 */
export declare function toMilliUnits(raw: string | number | bigint | null | undefined): bigint;
export declare function fromMilliUnits(milli: bigint): string;
export declare function parsePositiveMilliUnits(raw: string | number | bigint): bigint;
export declare class StockVersionConflictError extends Error {
    readonly code = "STOCK_VERSION_CONFLICT";
    constructor(message: string);
}
export declare function classifyCompensationError(err: any): {
    errorClass: string;
    errorCode: string;
    errorMessage: string;
    retryable: boolean;
};
export declare class BuyerStockCompensationService {
    private readonly workerId;
    private recordEvent;
    /**
     * Durably persists a stock compensation intent (idempotent on `idempotencyKey`).
     * May participate in an existing control-plane transaction client (for atomic
     * reservation release + intent staging) or execute directly on the pool (for
     * checkout rollback after a control-plane transaction error).
     */
    stageCompensationIntent(input: StockCompensationJobInput, executor?: {
        query: (sql: string, params?: any[]) => Promise<any>;
    }): Promise<{
        job: any;
        created: boolean;
    }>;
    /**
     * Restores DFARM_STORE stock on the caller's open control-plane transaction client.
     * Uses SAVEPOINT rollback on duplicate movement conflict, optimistic locking
     * (`AND version = $3`), exact milli-unit arithmetic, and bounded version retries.
     * NEVER touches any tenant DB.
     */
    restoreCentralStoreStockWithClient(client: {
        query: (sql: string, params?: any[]) => Promise<any>;
    }, params: {
        idempotencyKey: string;
        productId: string;
        quantity: string | number | bigint;
        reason: string;
        actorUserId?: string | null;
        maxVersionRetries?: number;
    }): Promise<{
        movementId: string;
        alreadyApplied: boolean;
        versionConflicts: number;
    }>;
    /**
     * Atomically restores DAIRY_STORE stock inside the strict tenant database transaction.
     * Uses optimistic locking (`AND version = $4`), exact milli-unit arithmetic,
     * unique `(organization_id, idempotency_key)` protection, and bounded version retries.
     * NEVER issues tenant stock SQL against the control-plane DB.
     */
    restoreDairyStoreStockAtomic(params: {
        organizationId: string;
        idempotencyKey: string;
        productId: string;
        quantity: string | number | bigint;
        reason: string;
        actorUserId?: string | null;
        maxVersionRetries?: number;
    }): Promise<{
        movementId: string;
        alreadyApplied: boolean;
        versionConflicts: number;
    }>;
    /**
     * Marks a compensation job COMPLETED inside an existing control-plane transaction
     * (used when DFARM_STORE restoration commits atomically alongside reservation release).
     */
    markJobCompletedWithClient(client: {
        query: (sql: string, params?: any[]) => Promise<any>;
    }, params: {
        jobId: string;
        idempotencyKey: string;
        movementId: string;
        alreadyApplied: boolean;
        versionConflicts: number;
        attemptNumber?: number;
    }): Promise<void>;
    /**
     * Claims and executes a single durable compensation job with strict ordering:
     * NEVER marks COMPLETED before the underlying stock restoration transaction commits.
     * NEVER silently swallows errors.
     */
    executeCompensationJob(jobId: string, options?: {
        ignoreBackoff?: boolean;
        maxVersionRetries?: number;
    }): Promise<StockCompensationExecutionResult>;
    /**
     * Controlled recovery sweep for PENDING and stale-locked RETRYING compensation jobs.
     */
    reconcilePendingJobs(options?: {
        limit?: number;
        ignoreBackoff?: boolean;
        organizationId?: string;
        maxVersionRetries?: number;
    }): Promise<{
        attempted: number;
        completed: number;
        reconciledAlreadyApplied: number;
        pendingRetry: number;
        permanentFailure: number;
        skippedLocked: number;
    }>;
    getSummary(organizationId?: string | null): Promise<StockCompensationSummary>;
    listCompensationJobs(params?: {
        organizationId?: string | null;
        status?: string;
        unresolvedOnly?: boolean;
        limit?: number;
    }): Promise<{
        summary: StockCompensationSummary;
        jobs: {
            id: any;
            idempotencyKey: any;
            compensationType: any;
            sourceType: any;
            organizationId: any;
            productId: any;
            quantity: string;
            sellerOrderId: any;
            reservationId: any;
            checkoutIdempotencyKey: any;
            reason: any;
            status: StockCompensationStatus;
            attemptCount: number;
            maxAttempts: number;
            nextRetryAt: string | null;
            lockedAt: string | null;
            lockedBy: any;
            lastErrorClass: any;
            lastErrorCode: any;
            lastErrorMessage: any;
            completedAt: string | null;
            completedMovementId: any;
            createdAt: string | null;
            updatedAt: string | null;
            events: {
                id: any;
                eventType: any;
                attemptNumber: number;
                errorClass: any;
                errorCode: any;
                errorMessage: any;
                movementId: any;
                details: any;
                createdAt: string | null;
            }[];
        }[];
    }>;
}
export declare const buyerStockCompensationService: BuyerStockCompensationService;
//# sourceMappingURL=BuyerStockCompensationService.d.ts.map