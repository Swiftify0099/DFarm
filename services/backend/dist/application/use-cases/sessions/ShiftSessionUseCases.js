import crypto from 'node:crypto';
import { KioskShiftSession } from '../../../domain/entities/KioskShiftSession.js';
import { DomainValidationError, SessionConflictError } from '../../../domain/errors/index.js';
import { getAuthoritativeServerTimeContext } from '../../services/DairyTimeService.js';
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
export class GetActiveShiftSessionUseCase {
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
        const deviceId = (params.deviceIdentifier || 'KIOSK_MAIN').trim();
        const timeCtx = await getAuthoritativeServerTimeContext({
            organizationId: ctx.organizationId,
            centerId: ctx.centerId,
            requestedTimezone: params.timezone,
        });
        const tz = timeCtx.timezone;
        const businessDate = timeCtx.businessDate;
        const shift = timeCtx.shift;
        const existing = await this.sessionRepo.findActiveSession(ctx.centerId, deviceId, ctx.organizationId);
        if (existing) {
            if (existing.businessDate < businessDate ||
                (existing.businessDate === businessDate && existing.shift !== shift)) {
                throw new SessionConflictError(`Previous open shift session ${existing.sessionCode} (${existing.businessDate} ${existing.shift}) must be closed before continuing on ${businessDate} ${shift}.`, 'STALE_OPEN_SESSION_CLOSURE_REQUIRED', {
                    staleSessionId: existing.id,
                    staleSessionCode: existing.sessionCode,
                    staleBusinessDate: existing.businessDate,
                    staleShift: existing.shift,
                    serverBusinessDate: businessDate,
                    serverShift: shift,
                });
            }
            return existing;
        }
        const now = new Date();
        const datePart = businessDate.replace(/-/g, '');
        const baseCode = `SH-${datePart}-${shift[0]}-${deviceId.substring(0, 4).toUpperCase()}`;
        // Check if session for today & shift already exists in database
        const existingWithCode = await this.sessionRepo.findByCode(baseCode, ctx.organizationId);
        if (existingWithCode) {
            // If it exists in the database (even if CLOSED), return it so UI accurately displays session state
            return existingWithCode;
        }
        const newSession = new KioskShiftSession({
            id: crypto.randomUUID(),
            sessionCode: baseCode,
            organizationId: ctx.organizationId,
            centerId: ctx.centerId,
            businessDate,
            shift,
            status: 'OPEN',
            openedAt: now.toISOString(),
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
            timezone: tz,
        });
        try {
            await this.sessionRepo.save(newSession);
            return newSession;
        }
        catch (err) {
            if (err instanceof SessionConflictError) {
                const concurrentWinner = await this.sessionRepo.findActiveSession(ctx.centerId, deviceId, ctx.organizationId);
                if (concurrentWinner) {
                    return concurrentWinner;
                }
            }
            throw err;
        }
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
        const deviceId = (params.deviceIdentifier || 'KIOSK_MAIN').trim();
        const timeCtx = await getAuthoritativeServerTimeContext({
            organizationId: ctx.organizationId,
            centerId: ctx.centerId,
            requestedTimezone: params.timezone,
        });
        const tz = timeCtx.timezone;
        const shift = params.shift || timeCtx.shift;
        const businessDate = params.businessDate || timeCtx.businessDate;
        const existing = await this.sessionRepo.findActiveSession(ctx.centerId, deviceId, ctx.organizationId);
        if (existing) {
            if (existing.businessDate !== businessDate || existing.shift !== shift) {
                throw new SessionConflictError(`Previous open shift session ${existing.sessionCode} (${existing.businessDate} ${existing.shift}) must be closed before opening ${businessDate} ${shift}.`, 'STALE_OPEN_SESSION_CLOSURE_REQUIRED', {
                    staleSessionId: existing.id,
                    staleSessionCode: existing.sessionCode,
                    staleBusinessDate: existing.businessDate,
                    staleShift: existing.shift,
                    requestedBusinessDate: businessDate,
                    requestedShift: shift,
                });
            }
            return existing;
        }
        const now = new Date();
        const datePart = businessDate.replace(/-/g, '');
        const baseCode = `SH-${datePart}-${shift[0]}-${deviceId.substring(0, 4).toUpperCase()}`;
        // Find a unique, unconflicted session code (e.g. baseCode or baseCode-02 if previous session was concluded)
        let sessionCode = baseCode;
        let existingWithCode = await this.sessionRepo.findByCode(sessionCode, ctx.organizationId);
        let counter = 2;
        while (existingWithCode) {
            if (existingWithCode.isOpen && existingWithCode.centerId === ctx.centerId && existingWithCode.deviceIdentifier === deviceId) {
                return existingWithCode;
            }
            sessionCode = `${baseCode}-${String(counter).padStart(2, '0')}`;
            existingWithCode = await this.sessionRepo.findByCode(sessionCode, ctx.organizationId);
            counter++;
            if (counter > 99)
                break;
        }
        const newSession = new KioskShiftSession({
            id: crypto.randomUUID(),
            sessionCode,
            organizationId: ctx.organizationId,
            centerId: ctx.centerId,
            businessDate,
            shift,
            status: 'OPEN',
            openedAt: now.toISOString(),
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
            timezone: tz,
        });
        try {
            await this.sessionRepo.save(newSession);
            return newSession;
        }
        catch (err) {
            if (err instanceof SessionConflictError) {
                const concurrentWinner = await this.sessionRepo.findActiveSession(ctx.centerId, deviceId, ctx.organizationId);
                if (concurrentWinner) {
                    return concurrentWinner;
                }
            }
            throw err;
        }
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