import type { Request } from 'express';
export type OfflineOutboxOperationType = 'CREATE' | 'UPDATE' | 'UPSERT' | 'DELETE';
export interface IncomingOutboxEventInput {
    eventId: string;
    idempotencyKey: string;
    aggregateType: string;
    aggregateId: string;
    operationType: OfflineOutboxOperationType;
    sequenceNumber: number;
    payload: Record<string, unknown>;
    expectedServerVersion?: number | null;
    actorType: 'CUSTOMER' | 'STAFF';
    actorId: string;
    organizationId: string;
    dairyId?: string | null;
    centerId?: string | null;
    deviceId: string;
}
export interface MobileOutboxAckResult {
    eventId: string;
    idempotencyKey: string;
    status: 'APPLIED' | 'DUPLICATE' | 'CONFLICT' | 'REJECTED_AUTH' | 'REJECTED_VALIDATION' | 'RATE_LIMITED';
    serverRecordId?: string | null;
    serverVersion?: number | null;
    serverSnapshot?: Record<string, unknown> | null;
    conflictType?: 'STALE_VERSION' | 'SERVER_DELETED' | 'CONCURRENT_DEVICE_UPDATE' | 'RATE_OR_MEASUREMENT_CHANGED' | 'DUPLICATE_CONFLICT' | 'CONTEXT_MISMATCH' | null;
    errorCode?: string | null;
    errorMessage?: string | null;
}
export declare class MobileOfflineSyncService {
    /**
     * Serializes concurrent processing of identical `(organizationId, idempotencyKey)` pairs
     * across async PostgreSQL / pg-mem execution so repeated simultaneous submissions
     * cannot run side effects twice.
     */
    private readonly keyLocks;
    private withIdempotencyKeyLock;
    private assertCallerAllowed;
    private validateEventAuthorization;
    private validateEventPayload;
    processBatch(req: Request, events: IncomingOutboxEventInput[]): Promise<{
        httpStatus: number;
        results: MobileOutboxAckResult[];
        errorCode?: string;
        errorMessage?: string;
    }>;
    private applySingleEventWithIdempotency;
    getActorSyncStatus(req: Request, deviceId?: string): Promise<{
        organizationId: string;
        actorType: string;
        actorId: string;
        receiptCounts: Record<string, number>;
        cursors: Array<Record<string, unknown>>;
    }>;
}
export declare const mobileOfflineSyncService: MobileOfflineSyncService;
//# sourceMappingURL=MobileOfflineSyncService.d.ts.map