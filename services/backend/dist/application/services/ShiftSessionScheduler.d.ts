import { SchedulerLeaseService, type SchedulerLockMode } from './SchedulerLeaseService.js';
export interface ShiftSchedulerSweepSummary {
    dairiesChecked: number;
    sessionsClosed: number;
    sessionsOpened: number;
    errors: number;
    lockMode?: SchedulerLockMode;
    skippedDevices?: number;
}
export declare const COLLECTION_ELIGIBLE_DEVICE_TYPES: readonly ["COUNTER_TERMINAL", "MOBILE_COLLECTOR"];
export declare const SHIFT_SCHEDULER_JOB_NAME = "shiftSessionReconciliation";
/** Distinct from buyerSubscriptions (770104) to eliminate the Phase 24 lock key collision. */
export declare const SHIFT_SCHEDULER_ADVISORY_LOCK_KEY: 770107;
export declare class ShiftSessionScheduler {
    private timer;
    private activeSweep;
    private readonly sessionRepo;
    private readonly leaseService;
    constructor(options?: {
        leaseService?: SchedulerLeaseService;
    });
    start(intervalMs?: number): void;
    stop(): void;
    reconcileAllTenantsOnce(now?: Date): Promise<ShiftSchedulerSweepSummary>;
    private executeSweep;
}
export declare const shiftSessionScheduler: ShiftSessionScheduler;
//# sourceMappingURL=ShiftSessionScheduler.d.ts.map