import { IShiftSessionRepository } from '../../ports/index.js';
import { KioskShiftSession, ShiftType } from '../../../domain/entities/KioskShiftSession.js';
import { AuthoritativeServerTimeContext } from '../../services/DairyTimeService.js';
export interface ReconciledShiftSessionResult {
    session: KioskShiftSession | null;
    schedule: AuthoritativeServerTimeContext;
    autoClosedSession: KioskShiftSession | null;
    autoOpenedNewSession: boolean;
}
/**
 * Automatically reconciles kiosk shift state against authoritative dairy schedule:
 * - Closes any stale OPEN session (past business date, previous shift, or active window closed).
 * - Never creates a session during closed periods or returns a CLOSED session as active.
 * - Opens/returns the active OPEN session when inside a scheduled shift window, safely handling concurrency.
 */
export declare function reconcileScheduledShiftSession(sessionRepo: IShiftSessionRepository, params: {
    centerId: string;
    organizationId: string;
    operatorId: string;
    operatorName: string;
    deviceIdentifier?: string;
    deviceName?: string;
    timezone?: string;
    now?: Date;
    autoOpenIfWindowActive?: boolean;
}): Promise<ReconciledShiftSessionResult>;
export declare class GetActiveShiftSessionUseCase {
    private readonly sessionRepo;
    constructor(sessionRepo: IShiftSessionRepository);
    resolveState(params: {
        centerId: string;
        organizationId: string;
        operatorId: string;
        operatorName: string;
        deviceIdentifier?: string;
        deviceName?: string;
        timezone?: string;
        now?: Date;
    }): Promise<ReconciledShiftSessionResult>;
    execute(params: {
        centerId: string;
        organizationId: string;
        operatorId: string;
        operatorName: string;
        deviceIdentifier?: string;
        deviceName?: string;
        timezone?: string;
        now?: Date;
    }): Promise<KioskShiftSession | null>;
}
export declare class OpenShiftSessionUseCase {
    private readonly sessionRepo;
    constructor(sessionRepo: IShiftSessionRepository);
    execute(params: {
        centerId: string;
        organizationId: string;
        operatorId: string;
        operatorName: string;
        shift?: ShiftType;
        businessDate?: string;
        deviceIdentifier?: string;
        deviceName?: string;
        timezone?: string;
        now?: Date;
    }): Promise<KioskShiftSession>;
}
export declare class CloseShiftSessionUseCase {
    private readonly sessionRepo;
    constructor(sessionRepo: IShiftSessionRepository);
    execute(params: {
        sessionCode: string;
        operatorId: string;
        operatorName: string;
        organizationId: string;
    }): Promise<KioskShiftSession>;
}
export declare class ReopenShiftSessionUseCase {
    private readonly sessionRepo;
    constructor(sessionRepo: IShiftSessionRepository);
    execute(params: {
        sessionCode: string;
        operatorId?: string;
        operatorName?: string;
        organizationId: string;
    }): Promise<KioskShiftSession>;
}
//# sourceMappingURL=ShiftSessionUseCases.d.ts.map