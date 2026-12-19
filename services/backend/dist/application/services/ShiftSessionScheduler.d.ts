export interface ShiftSchedulerSweepSummary {
    dairiesChecked: number;
    sessionsClosed: number;
    sessionsOpened: number;
    errors: number;
    lockMode?: 'PG_ADVISORY_LOCK' | 'LOCAL_SINGLE_FLIGHT' | 'SKIPPED_LOCKED';
    skippedDevices?: number;
}
export declare const COLLECTION_ELIGIBLE_DEVICE_TYPES: readonly ["COUNTER_TERMINAL", "MOBILE_COLLECTOR"];
export declare const SHIFT_SCHEDULER_ADVISORY_LOCK_KEY = 770104;
export declare class ShiftSessionScheduler {
    private timer;
    private activeSweep;
    private readonly sessionRepo;
    start(intervalMs?: number): void;
    stop(): void;
    reconcileAllTenantsOnce(now?: Date): Promise<ShiftSchedulerSweepSummary>;
    private executeSweep;
}
export declare const shiftSessionScheduler: ShiftSessionScheduler;
//# sourceMappingURL=ShiftSessionScheduler.d.ts.map