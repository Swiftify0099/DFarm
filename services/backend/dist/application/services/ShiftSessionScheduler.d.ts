export interface ShiftSchedulerSweepSummary {
    dairiesChecked: number;
    sessionsClosed: number;
    sessionsOpened: number;
    errors: number;
}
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