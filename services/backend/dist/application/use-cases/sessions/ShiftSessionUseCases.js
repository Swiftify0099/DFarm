import crypto from 'node:crypto';
import { KioskShiftSession } from '../../../domain/entities/KioskShiftSession.js';
import { DomainValidationError, SessionConflictError } from '../../../domain/errors/index.js';
import { getAuthoritativeServerTimeContext, } from '../../services/DairyTimeService.js';
import { getServerNow } from '../../../shared/time/serverClock.js';
function assertRequiredContext(params) {
    if (!params.organizationId || !params.organizationId.trim()) {
        throw new DomainValidationError('Authenticated organization ID is required.', 'MISSING_ORGANIZATION_ID');
    }
    return {
        organizationId: params.organizationId.trim(),
        centerId: params.centerId?.trim(),
        operatorId: params.operatorId?.trim(),
    };
}
async function allocateUniqueSessionCode(sessionRepo, organizationId, businessDate, shift, deviceId) {
    const datePart = businessDate.replace(/-/g, '');
    const baseCode = `SH-${datePart}-${shift[0]}-${deviceId.substring(0, 4).toUpperCase()}`;
    let sessionCode = baseCode;
    let counter = 2;
    while (counter <= 99) {
        const existingWithCode = await sessionRepo.findByCode(sessionCode, organizationId);
        if (!existingWithCode) {
            return sessionCode;
        }
        sessionCode = `${baseCode}-${String(counter).padStart(2, '0')}`;
        counter++;
    }
    return `${baseCode}-${Date.now().toString().slice(-4)}`;
}
/**
 * Automatically reconciles kiosk shift state against authoritative dairy schedule:
 * - Closes any stale OPEN session (past business date, previous shift, or active window closed).
 * - Never creates a session during closed periods or returns a CLOSED session as active.
 * - Opens/returns the active OPEN session when inside a scheduled shift window, safely handling concurrency.
 */
export async function reconcileScheduledShiftSession(sessionRepo, params) {
    const ctx = assertRequiredContext(params);
    if (!ctx.centerId) {
        throw new DomainValidationError('Collection center ID is required.', 'MISSING_CENTER_ID');
    }
    if (!ctx.operatorId) {
        throw new DomainValidationError('Authenticated operator ID is required.', 'MISSING_OPERATOR_ID');
    }
    const deviceId = (params.deviceIdentifier || 'KIOSK_MAIN').trim();
    const schedule = await getAuthoritativeServerTimeContext({
        organizationId: ctx.organizationId,
        centerId: ctx.centerId,
        requestedTimezone: params.timezone,
        now: params.now,
    });
    let autoClosedSession = null;
    const existing = await sessionRepo.findActiveSession(ctx.centerId, deviceId, ctx.organizationId);
    if (existing && existing.isOpen) {
        const matchesCurrentWindow = schedule.isCollectionOpen &&
            schedule.shift !== null &&
            existing.businessDate === schedule.businessDate &&
            existing.shift === schedule.shift;
        if (matchesCurrentWindow) {
            return {
                session: existing,
                schedule,
                autoClosedSession: null,
                autoOpenedNewSession: false,
            };
        }
        // Stale open session (prior date, prior shift, or we entered a closed gap) -> auto-close atomically
        existing.close(ctx.operatorId || existing.openingOperatorId, 'Auto Shift Scheduler');
        await sessionRepo.save(existing);
        autoClosedSession = existing;
    }
    // Outside active scheduled windows (12:00-15:59 or 23:00-04:59): do NOT create or fabricate an active session
    if (!schedule.isCollectionOpen || !schedule.shift) {
        return {
            session: null,
            schedule,
            autoClosedSession,
            autoOpenedNewSession: false,
        };
    }
    if (params.autoOpenIfWindowActive === false) {
        return {
            session: null,
            schedule,
            autoClosedSession,
            autoOpenedNewSession: false,
        };
    }
    const targetShift = schedule.shift;
    const openedAt = getServerNow(params.now).toISOString();
    const sessionCode = await allocateUniqueSessionCode(sessionRepo, ctx.organizationId, schedule.businessDate, targetShift, deviceId);
    const newSession = new KioskShiftSession({
        id: crypto.randomUUID(),
        sessionCode,
        organizationId: ctx.organizationId,
        centerId: ctx.centerId,
        businessDate: schedule.businessDate,
        shift: targetShift,
        status: 'OPEN',
        openedAt,
        closedAt: null,
        openingOperatorId: ctx.operatorId,
        openingOperatorName: params.operatorName,
        deviceIdentifier: deviceId,
        deviceName: params.deviceName || 'Counter Kiosk',
        totalLiters: 0.0,
        cowLiters: 0.0,
        buffaloLiters: 0.0,
        transactionCount: 0,
        totalAmount: 0.0,
        averageFat: 0.0,
        averageSnf: 0.0,
        timezone: schedule.timezone,
    });
    try {
        await sessionRepo.save(newSession);
        return {
            session: newSession,
            schedule,
            autoClosedSession,
            autoOpenedNewSession: true,
        };
    }
    catch (err) {
        if (err instanceof SessionConflictError) {
            const concurrentWinner = await sessionRepo.findActiveSession(ctx.centerId, deviceId, ctx.organizationId);
            if (concurrentWinner &&
                concurrentWinner.isOpen &&
                concurrentWinner.businessDate === schedule.businessDate &&
                concurrentWinner.shift === targetShift) {
                return {
                    session: concurrentWinner,
                    schedule,
                    autoClosedSession,
                    autoOpenedNewSession: false,
                };
            }
        }
        throw err;
    }
}
export class GetActiveShiftSessionUseCase {
    sessionRepo;
    constructor(sessionRepo) {
        this.sessionRepo = sessionRepo;
    }
    async resolveState(params) {
        return reconcileScheduledShiftSession(this.sessionRepo, {
            ...params,
            autoOpenIfWindowActive: true,
        });
    }
    async execute(params) {
        const result = await this.resolveState(params);
        return result.session;
    }
}
export class OpenShiftSessionUseCase {
    sessionRepo;
    constructor(sessionRepo) {
        this.sessionRepo = sessionRepo;
    }
    async execute(params) {
        const ctx = assertRequiredContext(params);
        if (!ctx.centerId) {
            throw new DomainValidationError('Collection center ID is required.', 'MISSING_CENTER_ID');
        }
        if (!ctx.operatorId) {
            throw new DomainValidationError('Authenticated operator ID is required.', 'MISSING_OPERATOR_ID');
        }
        const schedule = await getAuthoritativeServerTimeContext({
            organizationId: ctx.organizationId,
            centerId: ctx.centerId,
            requestedTimezone: params.timezone,
            now: params.now,
        });
        if (!schedule.isCollectionOpen || !schedule.shift) {
            throw new SessionConflictError(`Milk collection is closed outside scheduled shift hours. ${schedule.nextWindowLabel}.`, 'SHIFT_CLOSED', {
                serverBusinessDate: schedule.businessDate,
                nextShift: schedule.nextShift,
                nextWindowLabel: schedule.nextWindowLabel,
                nextWindowStartIso: schedule.nextWindowStartIso,
            });
        }
        const targetShift = schedule.shift;
        const targetDate = schedule.businessDate;
        if ((params.shift && params.shift !== targetShift) ||
            (params.businessDate && params.businessDate !== targetDate)) {
            throw new SessionConflictError(`Only the active scheduled shift (${targetDate} ${targetShift}) can be open right now.`, 'SHIFT_WINDOW_MISMATCH', {
                requestedBusinessDate: params.businessDate || targetDate,
                requestedShift: params.shift || targetShift,
                serverBusinessDate: targetDate,
                serverShift: targetShift,
            });
        }
        const resolved = await reconcileScheduledShiftSession(this.sessionRepo, {
            ...params,
            centerId: ctx.centerId,
            organizationId: ctx.organizationId,
            operatorId: ctx.operatorId,
            autoOpenIfWindowActive: true,
        });
        if (!resolved.session) {
            throw new SessionConflictError(`Milk collection is closed outside scheduled shift hours. ${schedule.nextWindowLabel}.`, 'SHIFT_CLOSED', { nextWindowLabel: schedule.nextWindowLabel, nextWindowStartIso: schedule.nextWindowStartIso });
        }
        return resolved.session;
    }
}
export class CloseShiftSessionUseCase {
    sessionRepo;
    constructor(sessionRepo) {
        this.sessionRepo = sessionRepo;
    }
    async execute(params) {
        const ctx = assertRequiredContext({ organizationId: params.organizationId, operatorId: params.operatorId });
        if (!params.sessionCode || !params.sessionCode.trim()) {
            throw new DomainValidationError('Session code is required.', 'INVALID_SESSION_CODE');
        }
        const cleanCodeOrId = params.sessionCode.trim();
        let session = await this.sessionRepo.findByCode(cleanCodeOrId, ctx.organizationId);
        if (!session && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanCodeOrId)) {
            session = await this.sessionRepo.findById(cleanCodeOrId, ctx.organizationId);
        }
        if (!session) {
            throw new DomainValidationError(`Shift session ${params.sessionCode} was not found.`, 'SESSION_NOT_FOUND');
        }
        session.close(params.operatorId, params.operatorName);
        await this.sessionRepo.save(session);
        return session;
    }
}
export class ReopenShiftSessionUseCase {
    sessionRepo;
    constructor(sessionRepo) {
        this.sessionRepo = sessionRepo;
    }
    async execute(params) {
        const ctx = assertRequiredContext({ organizationId: params.organizationId });
        if (!params.sessionCode || !params.sessionCode.trim()) {
            throw new DomainValidationError('Session code is required.', 'INVALID_SESSION_CODE');
        }
        const cleanCodeOrId = params.sessionCode.trim();
        let session = await this.sessionRepo.findByCode(cleanCodeOrId, ctx.organizationId);
        if (!session && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanCodeOrId)) {
            session = await this.sessionRepo.findById(cleanCodeOrId, ctx.organizationId);
        }
        if (!session) {
            throw new DomainValidationError(`Shift session ${params.sessionCode} was not found.`, 'SESSION_NOT_FOUND');
        }
        session.reopen(params.operatorId, params.operatorName);
        await this.sessionRepo.save(session);
        return session;
    }
}
//# sourceMappingURL=ShiftSessionUseCases.js.map