import crypto from 'node:crypto';
import { Router } from 'express';
import { GetActiveShiftSessionUseCase, OpenShiftSessionUseCase, CloseShiftSessionUseCase, ReopenShiftSessionUseCase, ProcessMilkIntakeUseCase, BulkCollectionSyncUseCase, GetCustomerCollectionHistoryUseCase, GetMonthlyMilkSummaryUseCase, } from '../../application/use-cases/index.js';
import { PostgresCustomerRepository, PostgresCustomerMembershipRepository, PostgresShiftSessionRepository, PostgresCollectionTransactionRepository, PostgresRateChartRepository, PostgresLedgerRepository, } from '../../infrastructure/index.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { ensureStaffActorInTenantDb, resolveAuthoritativeTenantCenterId, } from '../../infrastructure/database/tenant-mirror.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { buildSqlInClause, resolveStaffCenterScope } from '../middleware/centerScope.js';
import { offlineSessionAuthService } from '../../infrastructure/security/OfflineSessionAuthorizationService.js';
import { realtimePublisher } from '../../infrastructure/realtime/RealtimeEventPublisher.js';
import { MilkDiaryPdfGenerator } from '../../modules/collections/milk-diary-pdf.generator.js';
import { ensureAuthorizedSuperAdminInTenantDb, getStrictPaymentTenantDb, } from '../../modules/payments/tenant-payment-context.js';
import { customerParticipationService } from '../../application/services/CustomerParticipationService.js';
const router = Router();
const customerRepo = new PostgresCustomerRepository();
const membershipRepo = new PostgresCustomerMembershipRepository();
const sessionRepo = new PostgresShiftSessionRepository();
const transactionRepo = new PostgresCollectionTransactionRepository();
const rateChartRepo = new PostgresRateChartRepository();
const ledgerRepo = new PostgresLedgerRepository();
const getActiveSessionUseCase = new GetActiveShiftSessionUseCase(sessionRepo);
const openSessionUseCase = new OpenShiftSessionUseCase(sessionRepo);
const closeSessionUseCase = new CloseShiftSessionUseCase(sessionRepo);
const reopenSessionUseCase = new ReopenShiftSessionUseCase(sessionRepo);
const processMilkIntakeUseCase = new ProcessMilkIntakeUseCase(customerRepo, sessionRepo, transactionRepo, rateChartRepo, ledgerRepo);
const bulkCollectionSyncUseCase = new BulkCollectionSyncUseCase(customerRepo, sessionRepo, transactionRepo);
const getHistoryUseCase = new GetCustomerCollectionHistoryUseCase(transactionRepo);
const getSummaryUseCase = new GetMonthlyMilkSummaryUseCase(transactionRepo);
// 1. Get all shift sessions for dairy
router.get('/sessions', authenticate, authorizePermission('collections:view_all', 'collections:view_session', 'sessions:active', 'sessions:read', 'sessions:manage'), async (req, res, next) => {
    try {
        const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.headers['x-organization-id'] ||
            req.query['organizationId'] ||
            req.query['dairyId'];
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy session query blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const requestedCenterId = req.query['centerId']?.trim();
        const requestedAll = String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
            String(req.query['scope'] || '').toUpperCase() === 'ALL';
        const centerScope = await resolveStaffCenterScope(req, {
            organizationId,
            db: tenantDb,
            requestedCenterId,
            requestedAll,
            allowSuperAdmin: true,
            requiredOrgPermissions: ['collections:view_all'],
            requiredCenterPermissions: [
                'collections:view_all',
                'collections:view_session',
                'sessions:active',
                'sessions:read',
                'sessions:manage',
            ],
        });
        const queryParams = [organizationId];
        let centerFilterClause = '';
        if (!centerScope.isOrganizationWide) {
            centerFilterClause = ` AND ${buildSqlInClause('s.center_id', centerScope.allowedCenterIds, queryParams)}`;
        }
        else if (centerScope.effectiveCenterId) {
            queryParams.push(centerScope.effectiveCenterId);
            centerFilterClause = ` AND s.center_id = $${queryParams.length}`;
        }
        const query = `
      SELECT 
        s.id,
        s.session_code,
        s.organization_id,
        s.center_id,
        s.business_date,
        s.shift,
        s.status,
        s.opened_at,
        s.closed_at,
        s.opening_operator_id,
        s.closing_operator_id,
        s.device_identifier,
        s.device_name,
        s.total_liters,
        s.cow_liters,
        s.buffalo_liters,
        s.transaction_count,
        s.total_amount,
        s.average_fat,
        s.average_snf
      FROM kiosk_shift_sessions s
      WHERE s.organization_id = $1
        ${centerFilterClause}
      ORDER BY s.opened_at DESC;
    `;
        const result = await tenantDb.query(query, queryParams);
        const sessions = result.rows.map((s) => ({
            id: s.id,
            sessionId: s.session_code,
            dairyId: s.organization_id,
            centerId: s.center_id,
            date: s.business_date instanceof Date ? s.business_date.toISOString().split('T')[0] : String(s.business_date),
            shift: s.shift,
            status: s.status,
            openedAt: s.opened_at ? new Date(s.opened_at).toISOString() : new Date().toISOString(),
            closedAt: s.closed_at ? new Date(s.closed_at).toISOString() : undefined,
            openingOperatorId: s.opening_operator_id,
            openingOperatorName: 'Counter Operator',
            closingOperatorId: s.closing_operator_id,
            closingOperatorName: s.closing_operator_id ? 'Counter Operator' : undefined,
            deviceId: s.device_identifier,
            deviceName: s.device_name || 'Counter Kiosk',
            totals: {
                transactionCount: Number(s.transaction_count) || 0,
                totalLiters: Number(s.total_liters) || 0,
                cowLiters: Number(s.cow_liters) || 0,
                buffaloLiters: Number(s.buffalo_liters) || 0,
                averageFat: Number(s.average_fat) || 0,
                averageSnf: Number(s.average_snf) || 0,
                totalAmount: Number(s.total_amount) || 0,
            },
            syncStatus: 'SYNCED',
        }));
        res.json({ success: true, count: sessions.length, data: sessions });
    }
    catch (err) {
        next(err);
    }
});
// 1b. Get active shift session
router.get('/sessions/active', authenticate, authorizePermission('sessions:active', 'sessions:open', 'collections:view_session', 'collections:view_all'), async (req, res, next) => {
    try {
        const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.headers['x-organization-id'] ||
            req.query['organizationId'] ||
            req.query['dairyId'];
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy active session lookup blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        const operatorId = req.user?.userId;
        if (!organizationId || !operatorId) {
            res.status(400).json({ success: false, error: 'Authenticated dairy organization and operator context are required.' });
            return;
        }
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const requestedCenterId = req.query['centerId'] ||
            req.headers['x-center-id'];
        const requestedAll = String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
            String(req.query['scope'] || '').toUpperCase() === 'ALL';
        const centerScope = await resolveStaffCenterScope(req, {
            organizationId,
            db: tenantDb,
            requestedCenterId,
            requestedAll,
            allowSuperAdmin: true,
            requiredOrgPermissions: ['sessions:active', 'sessions:open', 'collections:view_session', 'collections:view_all'],
            requiredCenterPermissions: ['sessions:active', 'sessions:open', 'collections:view_session', 'collections:view_all'],
        });
        if (!centerScope.isOrganizationWide && !centerScope.effectiveCenterId) {
            res.status(403).json({
                success: false,
                errorCode: 'CENTER_SCOPE_REQUIRED',
                error: 'Explicit authorized collection centerId is required for multi-center staff active session lookup.',
            });
            return;
        }
        const preferredCenterId = centerScope.isOrganizationWide
            ? centerScope.effectiveCenterId || req.user?.centerId
            : centerScope.effectiveCenterId;
        const centerId = await resolveAuthoritativeTenantCenterId(tenantDb, organizationId, preferredCenterId, { allowOrgFirstFallback: centerScope.isOrganizationWide });
        if (!centerId ||
            (!centerScope.isOrganizationWide &&
                !centerScope.allowedCenterIds.some((id) => id.toLowerCase() === centerId.toLowerCase()))) {
            res.status(centerScope.isOrganizationWide ? 400 : 403).json({
                success: false,
                error: centerScope.isOrganizationWide
                    ? 'Collection center ID (centerId) is required.'
                    : 'Assigned collection center could not be verified.',
            });
            return;
        }
        await ensureStaffActorInTenantDb(tenantDb, organizationId, operatorId);
        const deviceId = req.user?.deviceId || req.query['deviceId'] || req.headers['x-device-id'] || 'KIOSK_MAIN';
        const timezone = req.headers['x-timezone'] || req.query['timezone'] || undefined;
        const result = await getActiveSessionUseCase.resolveState({
            centerId,
            organizationId,
            operatorId,
            operatorName: req.user?.fullName || 'Counter Operator',
            deviceIdentifier: deviceId,
            timezone,
        });
        if (result.autoClosedSession) {
            try {
                const closed = result.autoClosedSession;
                realtimePublisher.broadcast({
                    eventId: `EVT-SESS-AUTOCLOSE-${closed.id}`,
                    eventType: 'SESSION_CLOSED',
                    schemaVersion: 1,
                    organizationId: closed.organizationId,
                    centerId: closed.centerId,
                    entityId: closed.id,
                    aggregateVersion: 1,
                    occurredAt: closed.closedAt || new Date().toISOString(),
                    publishedAt: new Date().toISOString(),
                    payload: {
                        sessionId: closed.id,
                        sessionCode: closed.sessionCode,
                        shift: closed.shift,
                        businessDate: closed.businessDate,
                        totalLiters: closed.totals.totalLiters,
                        transactionCount: closed.totals.transactionCount,
                        totalAmount: closed.totals.totalAmount,
                        autoClosed: true,
                    },
                });
            }
            catch { }
        }
        const session = result.session;
        if (!session) {
            res.json({
                success: true,
                data: null,
                session: null,
                centerId,
                isCollectionOpen: false,
                schedule: result.schedule,
                autoClosedSessionCode: result.autoClosedSession?.sessionCode || null,
                message: result.schedule.nextWindowLabel,
            });
            return;
        }
        if (req.user?.organizationId && session.organizationId !== req.user.organizationId) {
            res.status(404).json({
                success: false,
                error: 'Active session not found for caller organization',
            });
            return;
        }
        const sessionData = session.toJSON();
        if (session.isOpen) {
            const offlineAuth = offlineSessionAuthService.generateAuthorization({
                organizationId: session.organizationId,
                centerId: session.centerId,
                sessionId: session.id,
                sessionCode: session.sessionCode,
                businessDate: session.businessDate,
                shift: session.shift,
                deviceIdentifier: session.deviceIdentifier,
                operatorId: session.openingOperatorId || operatorId,
                operatorName: session.openingOperatorName,
                timezone: session.timezone,
                validFrom: session.openedAt,
            });
            sessionData.offlineAuthorization = offlineAuth;
        }
        if (result.autoOpenedNewSession) {
            try {
                realtimePublisher.broadcast({
                    eventId: `EVT-SESS-OPEN-${session.id}`,
                    eventType: 'SESSION_OPENED',
                    schemaVersion: 1,
                    organizationId: session.organizationId,
                    centerId: session.centerId,
                    entityId: session.id,
                    aggregateVersion: 1,
                    occurredAt: session.openedAt,
                    publishedAt: new Date().toISOString(),
                    payload: {
                        sessionId: session.id,
                        sessionCode: session.sessionCode,
                        shift: session.shift,
                        businessDate: session.businessDate,
                        operatorName: session.openingOperatorName,
                        deviceIdentifier: session.deviceIdentifier,
                    },
                });
            }
            catch { }
        }
        res.json({
            success: true,
            data: sessionData,
            centerId: session.centerId || centerId,
            isCollectionOpen: result.schedule.isCollectionOpen,
            schedule: result.schedule,
            autoClosedSessionCode: result.autoClosedSession?.sessionCode || null,
        });
    }
    catch (err) {
        next(err);
    }
});
// 2. Open new shift session
const handleOpenSession = async (req, res, next) => {
    try {
        const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.headers['x-organization-id'] ||
            req.body?.organizationId ||
            req.body?.dairyId;
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy shift session open blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        const operatorId = req.user?.userId;
        if (!organizationId || !operatorId) {
            res.status(400).json({ success: false, error: 'Authenticated dairy organization and operator context are required.' });
            return;
        }
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const requestedCenterId = req.body?.centerId ||
            req.headers['x-center-id'];
        const centerScope = await resolveStaffCenterScope(req, {
            organizationId,
            db: tenantDb,
            requestedCenterId,
            allowSuperAdmin: true,
        });
        if (!centerScope.isOrganizationWide && !centerScope.effectiveCenterId) {
            res.status(403).json({
                success: false,
                errorCode: 'CENTER_SCOPE_REQUIRED',
                error: 'Explicit authorized collection centerId is required for multi-center shift session open.',
            });
            return;
        }
        const preferredCenterId = centerScope.isOrganizationWide
            ? centerScope.effectiveCenterId || req.user?.centerId
            : centerScope.effectiveCenterId;
        const centerId = await resolveAuthoritativeTenantCenterId(tenantDb, organizationId, preferredCenterId, { allowOrgFirstFallback: centerScope.isOrganizationWide });
        if (!centerId ||
            (!centerScope.isOrganizationWide &&
                !centerScope.allowedCenterIds.some((id) => id.toLowerCase() === centerId.toLowerCase()))) {
            res.status(centerScope.isOrganizationWide ? 400 : 403).json({
                success: false,
                error: centerScope.isOrganizationWide
                    ? 'Collection center ID (centerId) is required.'
                    : 'Assigned collection center could not be verified.',
            });
            return;
        }
        await ensureStaffActorInTenantDb(tenantDb, organizationId, operatorId);
        const deviceId = req.user?.deviceId || req.body?.deviceId || 'KIOSK_MAIN';
        const rawShift = typeof req.body?.shift === 'string' ? req.body.shift.trim().toUpperCase() : '';
        const shift = rawShift === 'MORNING' || rawShift === 'EVENING' ? rawShift : undefined;
        const timezone = req.body?.timezone || req.headers['x-timezone'] || undefined;
        const session = await openSessionUseCase.execute({
            centerId,
            organizationId,
            operatorId,
            operatorName: req.body?.operatorName || req.user?.fullName || 'Counter Operator',
            shift,
            businessDate: req.body?.businessDate,
            deviceIdentifier: deviceId,
            timezone,
        });
        const sessionData = session.toJSON();
        if (session.isOpen) {
            const offlineAuth = offlineSessionAuthService.generateAuthorization({
                organizationId: session.organizationId,
                centerId: session.centerId,
                sessionId: session.id,
                sessionCode: session.sessionCode,
                businessDate: session.businessDate,
                shift: session.shift,
                deviceIdentifier: session.deviceIdentifier,
                operatorId: session.openingOperatorId || operatorId,
                operatorName: session.openingOperatorName,
                timezone: session.timezone,
                validFrom: session.openedAt,
            });
            sessionData.offlineAuthorization = offlineAuth;
        }
        try {
            realtimePublisher.broadcast({
                eventId: `EVT-SESS-OPEN-${session.id}`,
                eventType: 'SESSION_OPENED',
                schemaVersion: 1,
                organizationId: session.organizationId,
                centerId: session.centerId,
                entityId: session.id,
                aggregateVersion: 1,
                occurredAt: session.openedAt,
                publishedAt: new Date().toISOString(),
                payload: {
                    sessionId: session.id,
                    sessionCode: session.sessionCode,
                    shift: session.shift,
                    businessDate: session.businessDate,
                    operatorName: session.openingOperatorName,
                    deviceIdentifier: session.deviceIdentifier,
                },
            });
        }
        catch { }
        res.status(201).json({
            success: true,
            message: `Shift session ${session.sessionCode} opened successfully.`,
            data: sessionData,
        });
    }
    catch (err) {
        next(err);
    }
};
router.post('/sessions/open', authenticate, authorizePermission('sessions:open', 'sessions:manage'), handleOpenSession);
router.post('/sessions', authenticate, authorizePermission('sessions:open', 'sessions:manage'), handleOpenSession);
router.patch('/sessions/:sessionId/open', authenticate, authorizePermission('sessions:open', 'sessions:manage'), handleOpenSession);
// 3. Close active shift session
const handleCloseSession = async (req, res, next) => {
    try {
        const rawSessionCode = req.params.sessionId || req.body?.sessionCode || req.body?.sessionId;
        const sessionCode = Array.isArray(rawSessionCode) ? rawSessionCode[0] : rawSessionCode;
        const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.headers['x-organization-id'] ||
            req.body?.organizationId ||
            req.body?.dairyId;
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy shift session close blocked.' });
            return;
        }
        const operatorId = req.user?.userId;
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        if (!operatorId || !organizationId) {
            res.status(400).json({ success: false, error: 'Authenticated dairy organization and operator context are required.' });
            return;
        }
        const session = await closeSessionUseCase.execute({
            sessionCode,
            operatorId,
            operatorName: req.body?.operatorName || req.user?.fullName || 'Counter Operator',
            organizationId,
        });
        try {
            realtimePublisher.broadcast({
                eventId: `EVT-SESS-CLOSE-${session.id}`,
                eventType: 'SESSION_CLOSED',
                schemaVersion: 1,
                organizationId: session.organizationId,
                centerId: session.centerId,
                entityId: session.id,
                aggregateVersion: 1,
                occurredAt: session.closedAt || new Date().toISOString(),
                publishedAt: new Date().toISOString(),
                payload: {
                    sessionId: session.id,
                    sessionCode: session.sessionCode,
                    shift: session.shift,
                    businessDate: session.businessDate,
                    totalLiters: session.totals.totalLiters,
                    transactionCount: session.totals.transactionCount,
                    totalAmount: session.totals.totalAmount,
                },
            });
        }
        catch { }
        res.json({
            success: true,
            message: `Shift session ${sessionCode} closed successfully.`,
            data: session.toJSON(),
        });
    }
    catch (err) {
        next(err);
    }
};
router.post('/sessions/:sessionId/close', authenticate, authorizePermission('sessions:close', 'sessions:manage'), handleCloseSession);
router.patch('/sessions/:sessionId/close', authenticate, authorizePermission('sessions:close', 'sessions:manage'), handleCloseSession);
router.post('/sessions/close', authenticate, authorizePermission('sessions:close', 'sessions:manage'), handleCloseSession);
router.patch('/sessions/close', authenticate, authorizePermission('sessions:close', 'sessions:manage'), handleCloseSession);
// 3. Reopen Concluded Shift Session
const handleReopenSession = async (req, res, next) => {
    try {
        const rawCode = req.params['sessionCode'] || req.params['sessionId'] || req.body?.sessionCode || req.body?.sessionId;
        const sessionCode = Array.isArray(rawCode) ? rawCode[0] : rawCode;
        const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.headers['x-organization-id'] ||
            req.body?.organizationId ||
            req.body?.dairyId;
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy shift session reopen blocked.' });
            return;
        }
        const orgId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        const operatorId = req.user?.userId;
        if (!sessionCode || !orgId || !operatorId) {
            res.status(400).json({ success: false, error: 'Session code, organizationId, and operatorId are required to reopen shift session' });
            return;
        }
        const session = await reopenSessionUseCase.execute({
            sessionCode,
            operatorId,
            operatorName: req.body?.operatorName || req.user?.fullName || 'Counter Operator',
            organizationId: orgId,
        });
        res.json({
            success: true,
            message: `Shift session ${sessionCode} reopened successfully.`,
            data: session.toJSON(),
        });
    }
    catch (err) {
        next(err);
    }
};
router.post('/sessions/:sessionCode/reopen', authenticate, authorizePermission('sessions:audit', 'dairy:manage_config'), handleReopenSession);
router.patch('/sessions/:sessionCode/reopen', authenticate, authorizePermission('sessions:audit', 'dairy:manage_config'), handleReopenSession);
router.post('/sessions/reopen', authenticate, authorizePermission('sessions:audit', 'dairy:manage_config'), handleReopenSession);
// 4. Atomic Milk Intake Transaction
const handleIntakeTransaction = async (req, res, next) => {
    try {
        const body = req.body;
        const operatorId = req.user?.userId;
        if (!operatorId) {
            res.status(401).json({ success: false, error: 'Authenticated operator ID is required' });
            return;
        }
        const requestedOrgId = req.body?.organizationId ||
            req.body?.dairyId ||
            req.headers['x-organization-id'] ||
            req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'];
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy collection blocked: Organization mismatch' });
            return;
        }
        const resolvedOrgId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        if (!resolvedOrgId) {
            res.status(400).json({ success: false, error: 'Authenticated organization context is required for milk collection' });
            return;
        }
        const customer = await customerRepo.findById(body.customerId, resolvedOrgId);
        if (!customer) {
            res.status(404).json({ success: false, error: `Customer ${body.customerId} not found` });
            return;
        }
        // Strict multi-dairy isolation: verify customer belongs to operator's dairy
        if (customer.organizationId !== resolvedOrgId) {
            res.status(403).json({
                success: false,
                error: 'Cross-dairy collection blocked: Customer does not belong to authorized dairy.',
            });
            return;
        }
        const provenanceInput = body.provenance || {
            weightSource: body.weightSource || 'MANUAL',
            fatSource: body.fatSource || 'MANUAL',
            snfSource: body.snfSource || 'MANUAL',
            clrSource: body.clrSource || 'MANUAL',
            manualOverride: Boolean(body.manualOverride),
            overrideReason: body.overrideReason || null,
            rawScaleFrame: body.rawScaleFrame || null,
            rawAnalyzerFrame: body.rawAnalyzerFrame || null,
            scaleDeviceId: body.scaleDeviceId || null,
            analyzerDeviceId: body.analyzerDeviceId || null,
            snfFormulaVersion: body.snfFormulaVersion ?? null,
            snfFormulaExpression: body.snfFormulaExpression || null,
        };
        const intakeTenantDb = await tenantDbManager.getStrictTenantDb(resolvedOrgId);
        const intakeScope = await resolveStaffCenterScope(req, {
            organizationId: resolvedOrgId,
            db: intakeTenantDb,
            requestedCenterId: body.centerId || customer.centerId || undefined,
            allowSuperAdmin: true,
            requiredOrgPermissions: ['collections:view_all', 'collections:intake'],
            requiredCenterPermissions: ['collections:intake', 'collections:view_all'],
        });
        if (!intakeScope.isOrganizationWide &&
            customer.centerId &&
            !intakeScope.allowedCenterIds.some((c) => c.toLowerCase() === customer.centerId.toLowerCase())) {
            res.status(403).json({
                success: false,
                code: 'CROSS_CENTER_ACCESS_DENIED',
                error: 'Cross-center milk collection blocked: Customer belongs to another collection center.',
            });
            return;
        }
        await ensureStaffActorInTenantDb(intakeTenantDb, resolvedOrgId, operatorId);
        const rawWeight = body.weightLiters ?? body.netWeight ?? body.quantity;
        const rawFat = body.fatPercentage ?? body.fat;
        const rawSnf = body.snfPercentage !== undefined ? body.snfPercentage : body.snf;
        const hasExplicitDegree = body.degreeValue !== undefined && body.degreeValue !== null && body.degreeValue !== '';
        const hasClrDensity = body.clrDensity !== undefined && body.clrDensity !== null && body.clrDensity !== '';
        const result = await processMilkIntakeUseCase.execute({
            organizationId: resolvedOrgId,
            sessionId: body.sessionId,
            sessionCode: body.sessionCode,
            customerId: customer.id,
            milkCategory: body.milkCategory || body.category,
            weightLiters: Number(rawWeight),
            measurementUnit: String(body.measurementUnit || '').toUpperCase() === 'KG' ? 'KG' : 'LITERS',
            fatPercentage: Number(rawFat),
            snfPercentage: rawSnf !== undefined && rawSnf !== null && rawSnf !== '' ? Number(rawSnf) : null,
            clrDensity: hasClrDensity ? Number(body.clrDensity) : null,
            degreeValue: hasExplicitDegree ? Number(body.degreeValue) : null,
            temperatureC: body.temperatureC !== undefined && body.temperatureC !== null ? Number(body.temperatureC) : null,
            identificationMethod: body.identificationMethod || 'MANUAL_SEARCH',
            deviceId: body.deviceId || 'KIOSK_MAIN',
            operatorId,
            operatorName: req.user?.fullName || 'Counter Operator',
            idempotencyKey: body.idempotencyKey || req.headers['idempotency-key'],
            deviceCapturedAt: body.deviceCapturedAt || body.collectionTimestamp || undefined,
            provenance: provenanceInput,
        });
        if (!result.isIdempotentReplay) {
            try {
                const txnJson = result.transaction.toJSON();
                realtimePublisher.broadcast({
                    eventId: `EVT-COLL-${result.transaction.id}`,
                    eventType: 'COLLECTION_ACCEPTED',
                    schemaVersion: 1,
                    organizationId: resolvedOrgId,
                    centerId: txnJson.centerId || customer.centerId || null,
                    entityId: result.transaction.id,
                    aggregateVersion: 1,
                    occurredAt: txnJson.deviceCapturedAt || txnJson.timestamp || new Date().toISOString(),
                    publishedAt: new Date().toISOString(),
                    payload: {
                        collectionId: result.transaction.id,
                        customerId: customer.id,
                        transactionCode: txnJson.transactionCode,
                        receiptNumber: result.receiptNumber,
                        centerId: txnJson.centerId || customer.centerId || null,
                        sessionId: txnJson.sessionId,
                        shift: txnJson.shift,
                        milkCategory: txnJson.milkCategory,
                        quantityLiters: txnJson.weightLiters,
                        fatPercentage: txnJson.fatPercentage,
                        snfPercentage: txnJson.snfPercentage,
                        appliedRate: txnJson.appliedRatePerLiter,
                        totalAmount: txnJson.totalAmount,
                        farmerCode: customer.farmerCode,
                        farmerMaskedName: customer.fullName ? `${customer.fullName.charAt(0)}***` : 'Farmer',
                        customerBalanceAfter: result.customerBalanceAfter,
                        status: 'ACCEPTED',
                    },
                });
            }
            catch { }
        }
        res.status(201).json({
            success: true,
            data: result.transaction.toJSON(),
            receiptNumber: result.receiptNumber,
            customerId: customer.id,
            farmerId: customer.id,
            farmerCode: customer.farmerCode,
            farmerName: customer.fullName,
            customerBalanceAfter: result.customerBalanceAfter,
            isIdempotentReplay: result.isIdempotentReplay,
        });
    }
    catch (err) {
        next(err);
    }
};
router.post('/transactions', authenticate, authorizePermission('collections:intake'), handleIntakeTransaction);
router.post('/intake', authenticate, authorizePermission('collections:intake'), handleIntakeTransaction);
// 4c. Bulk Offline Collection Synchronization Gateway (Prompt 4)
const handleBulkSync = async (req, res, next) => {
    try {
        const orgId = req.user?.organizationId;
        const operatorId = req.user?.userId;
        if (!orgId || !operatorId) {
            res.status(401).json({ success: false, error: 'Authenticated organization and operator context is required for bulk sync' });
            return;
        }
        const requestedOrgId = req.headers['x-organization-id'] ||
            req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.body?.organizationId ||
            req.body?.dairyId;
        if (requestedOrgId && requestedOrgId !== orgId) {
            res.status(403).json({ success: false, error: 'Cross-tenant bulk sync blocked: Organization ID mismatch' });
            return;
        }
        const operatorName = req.user?.fullName || 'Counter Operator';
        const authenticatedDeviceId = req.user?.deviceId;
        const requestId = req.headers['x-request-id'] || `req-${Date.now().toString(36)}`;
        const { batchId, schemaVersion, deviceId, transactions } = req.body;
        if (!Array.isArray(transactions)) {
            res.status(400).json({ success: false, error: 'Invalid batch: transactions must be an array' });
            return;
        }
        const result = await bulkCollectionSyncUseCase.execute({
            organizationId: orgId,
            operatorId,
            operatorName,
            authenticatedDeviceId,
            requestId,
            batch: {
                batchId: batchId || `batch-${Date.now().toString(36)}`,
                schemaVersion: schemaVersion || 1,
                deviceId: deviceId || 'KIOSK_MAIN',
                transactions,
            },
        });
        res.status(200).json({
            success: true,
            ...result,
        });
    }
    catch (err) {
        if (err.statusCode === 413 || err.code === 'BATCH_SIZE_EXCEEDED') {
            res.status(413).json({ success: false, error: err.message });
            return;
        }
        next(err);
    }
};
router.post('/sync/bulk', authenticate, authorizePermission('collections:intake'), handleBulkSync);
router.post('/bulk', authenticate, authorizePermission('collections:intake'), handleBulkSync);
// 4b. All Dairy-Scoped Transactions (Dairy Admin & Kiosk Register)
const handleGetTransactions = async (req, res, next) => {
    try {
        const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.headers['x-organization-id'] ||
            req.query['organizationId'] ||
            req.query['dairyId'];
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy transaction query blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
        const { date, sessionId } = req.query;
        let effectiveCustomerId = req.query['customerId'];
        const isCustomerCaller = req.user?.actorType === 'CUSTOMER' ||
            req.user?.role === 'FARMER_CUSTOMER' ||
            req.user?.role === 'GUEST_FARMER';
        if (isCustomerCaller) {
            if (effectiveCustomerId && effectiveCustomerId !== req.user?.userId) {
                res.status(403).json({
                    success: false,
                    error: 'Cross-customer query blocked: customer can only view their own transactions.',
                });
                return;
            }
            effectiveCustomerId = req.user?.userId;
        }
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const txnCenterScope = isCustomerCaller
            ? null
            : await resolveStaffCenterScope(req, {
                organizationId,
                db: tenantDb,
                requestedCenterId: req.query['centerId'],
                requestedAll: String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
                    String(req.query['scope'] || '').toUpperCase() === 'ALL',
                allowSuperAdmin: true,
            });
        let query = `
      SELECT 
        mc.id,
        mc.session_id,
        mc.kiosk_shift_session_id,
        mc.customer_id,
        mc.business_date,
        mc.shift_type,
        mc.milk_category,
        mc.net_weight,
        mc.measurement_unit,
        mc.fat_percentage,
        mc.snf_percentage,
        mc.clr_density,
        mc.temperature_c,
        mc.rate_chart_version_id,
        rcv.version_number AS rate_chart_version,
        mc.applied_rate_snapshot,
        mc.applied_rate_per_unit,
        mc.total_amount,
        mc.transaction_status,
        mc.client_intake_uuid,
        mc.weight_source,
        mc.fat_source,
        mc.snf_source,
        mc.clr_source,
        mc.manual_override,
        mc.override_reason,
        mc.raw_scale_frame,
        mc.raw_analyzer_frame,
        mc.device_id,
        mc.scale_device_id,
        mc.analyzer_device_id,
        mc.snf_formula_version,
        mc.snf_formula_expression,
        mc.device_captured_at,
        mc.server_received_at,
        mc.synced_at,
        mc.created_at,
        c.farmer_code,
        c.full_name,
        cs.identification_method,
        u.full_name AS operator_name
      FROM milk_collections mc
      JOIN customers c ON c.id = mc.customer_id
      LEFT JOIN collection_sessions cs ON cs.id = mc.session_id
      LEFT JOIN users u ON u.id = cs.operator_id
      LEFT JOIN rate_chart_versions rcv ON rcv.id = mc.rate_chart_version_id
      WHERE c.organization_id = $1
    `;
        const params = [organizationId];
        if (txnCenterScope && !txnCenterScope.isOrganizationWide) {
            query += ` AND ${buildSqlInClause('mc.center_id', txnCenterScope.allowedCenterIds, params)}`;
        }
        else if (txnCenterScope?.effectiveCenterId) {
            params.push(txnCenterScope.effectiveCenterId);
            query += ` AND mc.center_id = $${params.length}`;
        }
        if (effectiveCustomerId) {
            params.push(effectiveCustomerId);
            query += ` AND (mc.customer_id = $${params.length} OR c.global_customer_id = $${params.length})`;
        }
        if (date) {
            params.push(date);
            query += ` AND mc.business_date = $${params.length}`;
        }
        if (sessionId) {
            params.push(sessionId);
            const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(sessionId));
            if (isUuid) {
                query += ` AND (
          mc.kiosk_shift_session_id = $${params.length}
          OR mc.session_id = $${params.length}
          OR (
            mc.center_id = (SELECT center_id FROM kiosk_shift_sessions WHERE id = $${params.length} LIMIT 1)
            AND mc.business_date = (SELECT business_date FROM kiosk_shift_sessions WHERE id = $${params.length} LIMIT 1)
            AND mc.shift_type = (SELECT shift FROM kiosk_shift_sessions WHERE id = $${params.length} LIMIT 1)
          )
        )`;
            }
            else {
                query += ` AND (
          mc.center_id = (SELECT center_id FROM kiosk_shift_sessions WHERE session_code = $${params.length} LIMIT 1)
          AND mc.business_date = (SELECT business_date FROM kiosk_shift_sessions WHERE session_code = $${params.length} LIMIT 1)
          AND mc.shift_type = (SELECT shift FROM kiosk_shift_sessions WHERE session_code = $${params.length} LIMIT 1)
        )`;
            }
        }
        query += ` ORDER BY COALESCE(mc.device_captured_at, mc.created_at) DESC LIMIT 200;`;
        const result = await tenantDb.query(query, params);
        const txns = result.rows.map((t) => {
            const capturedAt = (t.device_captured_at || t.created_at)
                ? new Date(t.device_captured_at || t.created_at).toISOString()
                : new Date().toISOString();
            const serverReceivedAt = (t.server_received_at || t.synced_at || t.created_at)
                ? new Date(t.server_received_at || t.synced_at || t.created_at).toISOString()
                : capturedAt;
            return {
                id: t.id,
                transactionId: t.client_intake_uuid ? `TXN-${String(t.client_intake_uuid).slice(0, 8)}` : `TXN-${t.id.slice(0, 8)}`,
                transactionCode: t.client_intake_uuid ? `TXN-${String(t.client_intake_uuid).slice(0, 8)}` : `TXN-${t.id.slice(0, 8)}`,
                dairyId: organizationId,
                sessionId: t.kiosk_shift_session_id || t.session_id,
                customerId: t.customer_id,
                customerCode: t.farmer_code || null,
                customerName: t.full_name || null,
                timestamp: capturedAt,
                deviceCapturedAt: capturedAt,
                serverReceivedAt,
                syncedAt: t.synced_at ? new Date(t.synced_at).toISOString() : serverReceivedAt,
                date: t.business_date instanceof Date ? t.business_date.toISOString().split('T')[0] : String(t.business_date),
                shift: t.shift_type,
                milkCategory: t.milk_category,
                weightLiters: Number(t.net_weight),
                measurementUnit: String(t.measurement_unit || 'LITERS').toUpperCase() === 'KG' ? 'KG' : 'LITERS',
                fatPercentage: Number(t.fat_percentage),
                snfPercentage: t.snf_percentage !== null && t.snf_percentage !== undefined ? Number(t.snf_percentage) : null,
                clrDensity: t.clr_density != null ? Number(t.clr_density) : null,
                temperatureC: t.temperature_c != null ? Number(t.temperature_c) : null,
                appliedRatePerLiter: Number(t.applied_rate_per_unit),
                rateChartVersion: t.rate_chart_version != null ? Number(t.rate_chart_version) : 1,
                rateChartVersionId: t.rate_chart_version_id || null,
                axesMode: t.applied_rate_snapshot?.axesMode || null,
                rateChartId: t.rate_chart_version_id || null,
                totalAmount: Number(t.total_amount),
                deviceId: t.device_id || null,
                operatorId: req.user?.userId || t.operator_id || undefined,
                operatorName: t.operator_name || null,
                identificationMethod: t.identification_method === 'FACE'
                    ? 'FACE_YUNET_SFACE'
                    : t.identification_method === 'RFID'
                        ? 'RFID_TAG'
                        : 'MANUAL_SEARCH',
                provenance: {
                    weightSource: t.weight_source || 'MANUAL',
                    fatSource: t.fat_source || 'MANUAL',
                    snfSource: t.snf_source || 'MANUAL',
                    clrSource: t.clr_source || 'MANUAL',
                    manualOverride: Boolean(t.manual_override),
                    overrideReason: t.override_reason || null,
                    rawScaleFrame: t.raw_scale_frame || null,
                    rawAnalyzerFrame: t.raw_analyzer_frame || null,
                    scaleDeviceId: t.scale_device_id || null,
                    analyzerDeviceId: t.analyzer_device_id || null,
                    snfFormulaVersion: t.snf_formula_version != null ? Number(t.snf_formula_version) : null,
                    snfFormulaExpression: t.snf_formula_expression || null,
                },
                status: t.transaction_status === 'COMPLETED' ? 'CONFIRMED' : t.transaction_status,
                syncState: 'SYNCED',
            };
        });
        res.json({ success: true, count: txns.length, data: txns });
    }
    catch (err) {
        next(err);
    }
};
router.get('/transactions', authenticate, authorizePermission('collections:view_all', 'collections:view_session', 'passbook:view_own'), handleGetTransactions);
router.get('/transactions/recent', authenticate, authorizePermission('collections:view_all', 'collections:view_session', 'passbook:view_own'), handleGetTransactions);
// 4b-bis. Customer Participation Summary & Customer-Wise Breakdown (Delivered vs Not Delivered)
router.get('/participation', authenticate, authorizePermission('collections:view_all', 'collections:view_session', 'reports:dairy_read', 'reports:read'), async (req, res, next) => {
    try {
        if (req.user?.actorType === 'CUSTOMER' || req.user?.role === 'FARMER_CUSTOMER' || req.user?.role === 'GUEST_FARMER') {
            res.status(403).json({
                success: false,
                error: 'Forbidden: Customer participation summary is restricted to dairy staff.',
            });
            return;
        }
        const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.headers['x-organization-id'] ||
            req.query['organizationId'] ||
            req.query['dairyId'];
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy participation access blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required.' });
            return;
        }
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const requestedCenter = req.query['centerId']?.trim();
        const requestedAll = String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
            String(req.query['scope'] || '').toUpperCase() === 'ALL';
        const centerScope = await resolveStaffCenterScope(req, {
            organizationId,
            db: tenantDb,
            requestedCenterId: requestedCenter,
            requestedAll,
            allowSuperAdmin: true,
            requiredOrgPermissions: ['collections:view_all', 'reports:dairy_read', 'reports:read'],
            requiredCenterPermissions: ['collections:view_all', 'collections:view_session', 'reports:dairy_read', 'reports:read'],
        });
        if (!centerScope.isOrganizationWide && !centerScope.effectiveCenterId) {
            res.status(403).json({
                success: false,
                errorCode: 'CENTER_SCOPE_REQUIRED',
                error: 'Explicit authorized centerId is required for multi-center participation lookup.',
            });
            return;
        }
        const effectiveCenterId = centerScope.effectiveCenterId;
        const businessDate = req.query['businessDate'] || req.query['date'] || undefined;
        const fromDate = req.query['fromDate'] || undefined;
        const toDate = req.query['toDate'] || undefined;
        const shift = req.query['shift'] || 'ALL';
        const milkCategory = req.query['milkCategory'] || req.query['category'] || 'ALL';
        const includeCustomers = req.query['includeCustomers'] !== 'false';
        const summary = await customerParticipationService.getSummary(tenantDb, {
            organizationId,
            centerId: effectiveCenterId,
            businessDate,
            fromDate,
            toDate,
            shift,
            milkCategory,
            includeCustomers,
        });
        res.json({ success: true, data: summary });
    }
    catch (err) {
        next(err);
    }
});
// 4c. Non-Destructive Weight/Amount Adjustment with Ledger Diff
router.post('/transactions/:id/adjust', authenticate, authorizePermission('collections:review_exceptions', 'sessions:manage', 'billing:manage'), async (req, res, next) => {
    try {
        const { id } = req.params;
        const { newWeight, reason, operatorName } = req.body;
        const parsedWeight = Number(newWeight);
        if (!parsedWeight || parsedWeight <= 0) {
            res.status(400).json({ success: false, error: 'A valid positive new weight is required' });
            return;
        }
        const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.headers['x-organization-id'] ||
            req.body?.organizationId;
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy transaction adjustment blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
        const tenantDb = await getStrictPaymentTenantDb(organizationId);
        const collectionId = typeof id === 'string' ? id : String(id);
        const callerIdempotencyKey = typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim().length > 0
            ? req.body.idempotencyKey.trim()
            : null;
        const effectiveIdempotencyKey = callerIdempotencyKey || `COLL-ADJ-${collectionId}-${crypto.randomUUID()}`;
        const adjustmentReason = typeof reason === 'string' && reason.trim().length > 0 ? reason.trim() : 'Correction';
        const outcome = await tenantDb.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            if (callerIdempotencyKey) {
                const existingAdj = await tx.query(`SELECT lt.id AS ledger_transaction_id, lt.balance_after, mc.net_weight, mc.total_amount, mc.transaction_status
             FROM ledger_transactions lt
             JOIN milk_collections mc ON mc.id = lt.reference_id
             WHERE lt.idempotency_key = $1
               AND lt.organization_id = $2
               AND lt.reference_id = $3
             LIMIT 1;`, [callerIdempotencyKey, organizationId, collectionId]);
                if (existingAdj.rows.length > 0) {
                    const existing = existingAdj.rows[0];
                    return {
                        ok: true,
                        isReplay: true,
                        weightLiters: Number(existing.net_weight),
                        totalAmount: Number(existing.total_amount),
                        status: existing.transaction_status,
                        ledgerTransactionId: existing.ledger_transaction_id,
                        balanceAfter: Number(existing.balance_after),
                    };
                }
            }
            const txnRes = await tx.query(`SELECT mc.*, c.organization_id AS cust_org_id, c.primary_center_id
           FROM milk_collections mc
           JOIN customers c ON c.id = mc.customer_id
           WHERE mc.id = $1 AND c.organization_id = $2
           FOR UPDATE OF mc;`, [collectionId, organizationId]);
            if (txnRes.rows.length === 0) {
                return { ok: false, errorStatus: 404, error: 'Collection transaction not found' };
            }
            const txn = txnRes.rows[0];
            if (txn.cust_org_id !== organizationId) {
                return { ok: false, errorStatus: 403, error: 'Cross-dairy transaction adjustment blocked.' };
            }
            if (txn.transaction_status === 'REVERSED' || txn.transaction_status === 'CANCELLED') {
                return {
                    ok: false,
                    errorStatus: 400,
                    error: `Cannot adjust collection in terminal status '${txn.transaction_status}'.`,
                };
            }
            const oldWeight = Number(txn.net_weight);
            const rate = Number(txn.applied_rate_per_unit);
            const oldAmountPaise = Math.round((Number(txn.total_amount) + Number.EPSILON) * 100);
            const newAmountPaise = Math.round((parsedWeight * rate + Number.EPSILON) * 100);
            const newAmount = newAmountPaise / 100;
            const diffPaise = newAmountPaise - oldAmountPaise;
            const diffAmount = diffPaise / 100;
            await tx.query(`UPDATE milk_collections
           SET net_weight = $1, total_amount = $2, transaction_status = 'ADJUSTED'
           WHERE id = $3;`, [parsedWeight, newAmount, collectionId]);
            await tx.query(`INSERT INTO collection_adjustments (
             collection_id, original_weight, new_weight, original_fat, new_fat,
             original_snf, new_snf, original_amount, new_amount,
             adjustment_difference, reason, adjusted_by
           ) VALUES (
             $1, $2, $3, $4, $4,
             $5, $5, $6, $7,
             $8, $9, $10
           );`, [
                collectionId,
                oldWeight,
                parsedWeight,
                Number(txn.fat_percentage),
                Number(txn.snf_percentage),
                oldAmountPaise / 100,
                newAmount,
                diffAmount,
                adjustmentReason,
                req.user.userId,
            ]);
            let ledgerTransactionId = null;
            let balanceAfter = null;
            if (diffPaise !== 0) {
                const isCredit = diffPaise > 0;
                const absDiff = Math.abs(diffPaise) / 100;
                const effectiveCenterId = (txn.center_id || txn.primary_center_id || req.user?.centerId);
                let accRes = await tx.query(`SELECT id, current_balance
             FROM customer_ledger_accounts
             WHERE customer_id = $1 AND organization_id = $2
             FOR UPDATE;`, [txn.customer_id, organizationId]);
                if (accRes.rows.length === 0) {
                    accRes = await tx.query(`INSERT INTO customer_ledger_accounts (id, customer_id, organization_id, current_balance)
               VALUES (gen_random_uuid(), $1, $2, 0.00)
               ON CONFLICT (customer_id) DO UPDATE SET updated_at = NOW()
               RETURNING id, current_balance;`, [txn.customer_id, organizationId]);
                }
                const accountId = accRes.rows[0].id;
                const oldBalancePaise = Math.round((Number(accRes.rows[0].current_balance || 0) + Number.EPSILON) * 100);
                balanceAfter = (oldBalancePaise + diffPaise) / 100;
                ledgerTransactionId = crypto.randomUUID();
                await tx.query(`INSERT INTO ledger_transactions (
               id, organization_id, center_id, customer_id, transaction_type,
               direction, amount, balance_after, reference_entity, reference_id,
               description, idempotency_key, created_by
             ) VALUES (
               $1, $2, $3, $4, $5,
               $6, $7, $8, 'MILK_COLLECTION', $9,
               $10, $11, $12
             );`, [
                    ledgerTransactionId,
                    organizationId,
                    effectiveCenterId,
                    txn.customer_id,
                    isCredit ? 'LEDGER_ADJUSTMENT_CREDIT' : 'LEDGER_ADJUSTMENT_DEBIT',
                    isCredit ? 'CREDIT' : 'DEBIT',
                    absDiff,
                    balanceAfter,
                    collectionId,
                    `Weight adjusted from ${oldWeight}L to ${parsedWeight}L by ${operatorName || req.user?.fullName || 'Admin'}: ${adjustmentReason}`,
                    effectiveIdempotencyKey,
                    req.user.userId,
                ]);
                await tx.query(`INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
             VALUES ($1, $2, 'CUSTOMER_PAYABLE', $3, $5),
                    ($1, $4, 'MILK_PURCHASE_EXPENSE', $6, $5);`, [
                    ledgerTransactionId,
                    accountId,
                    isCredit ? 'CREDIT' : 'DEBIT',
                    effectiveCenterId,
                    absDiff,
                    isCredit ? 'DEBIT' : 'CREDIT',
                ]);
                await tx.query(`UPDATE customer_ledger_accounts
             SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW()
             WHERE id = $2 AND organization_id = $3;`, [balanceAfter, accountId, organizationId]);
            }
            return {
                ok: true,
                isReplay: false,
                customerId: txn.customer_id,
                centerId: (txn.center_id || txn.primary_center_id || null),
                weightLiters: parsedWeight,
                totalAmount: newAmount,
                status: 'ADJUSTED',
                ledgerTransactionId,
                balanceAfter,
            };
        });
        if (!outcome.ok) {
            res.status(outcome.errorStatus).json({ success: false, error: outcome.error });
            return;
        }
        if (!outcome.isReplay) {
            try {
                realtimePublisher.broadcast({
                    eventId: `EVT-COLL-ADJ-${collectionId}-${Date.now()}`,
                    eventType: 'COLLECTION_ADJUSTED',
                    schemaVersion: 1,
                    organizationId,
                    centerId: outcome.centerId || null,
                    entityId: collectionId,
                    aggregateVersion: 1,
                    occurredAt: new Date().toISOString(),
                    publishedAt: new Date().toISOString(),
                    payload: {
                        collectionId,
                        customerId: outcome.customerId,
                        weightLiters: outcome.weightLiters,
                        totalAmount: outcome.totalAmount,
                        ledgerTransactionId: outcome.ledgerTransactionId,
                        balanceAfter: outcome.balanceAfter,
                        status: outcome.status,
                    },
                });
            }
            catch { }
        }
        res.json({
            success: true,
            message: outcome.isReplay
                ? `Transaction ${collectionId} adjustment already applied (idempotent replay).`
                : `Transaction ${collectionId} adjusted to ${outcome.weightLiters}L (₹${outcome.totalAmount}) successfully.`,
            data: {
                id: collectionId,
                weightLiters: outcome.weightLiters,
                totalAmount: outcome.totalAmount,
                status: outcome.status,
                ledgerTransactionId: outcome.ledgerTransactionId,
                balanceAfter: outcome.balanceAfter,
                isIdempotentReplay: outcome.isReplay,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 4d. Dairy Quality Readings Register
router.get('/quality/readings', authenticate, authorizePermission('collections:view_all', 'collections:view_session', 'hardware:kiosk_read'), async (req, res, next) => {
    try {
        const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.headers['x-organization-id'] ||
            req.query['organizationId'] ||
            req.query['dairyId'];
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy quality reading lookup blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
        const query = `
      SELECT 
        mc.id,
        mc.created_at,
        mc.business_date,
        mc.shift_type,
        mc.milk_category,
        mc.fat_percentage,
        mc.snf_percentage,
        mc.clr_density,
        mc.net_weight,
        c.farmer_code,
        c.full_name
      FROM milk_collections mc
      JOIN customers c ON c.id = mc.customer_id
      WHERE c.organization_id = $1
      ORDER BY mc.created_at DESC
      LIMIT 100;
    `;
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const result = await tenantDb.query(query, [organizationId]);
        const readings = result.rows.map((r) => ({
            id: r.id,
            timestamp: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
            customerId: r.farmer_code || null,
            customerName: r.full_name || null,
            shift: r.shift_type,
            milkCategory: r.milk_category,
            fatPercentage: Number(r.fat_percentage),
            snfPercentage: r.snf_percentage !== null && r.snf_percentage !== undefined ? Number(r.snf_percentage) : null,
            clrDensity: r.clr_density !== null && r.clr_density !== undefined ? Number(r.clr_density) : null,
            weightLiters: Number(r.net_weight),
            validationStatus: 'VALID',
            readingSource: 'HARDWARE_INTERFACE',
        }));
        res.json({ success: true, count: readings.length, data: readings });
    }
    catch (err) {
        next(err);
    }
});
function parseCustomerCollectionFilters(query) {
    const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;
    const rawStart = typeof query['startDate'] === 'string' ? query['startDate'].trim() : '';
    const rawEnd = typeof query['endDate'] === 'string' ? query['endDate'].trim() : '';
    const rawShift = typeof query['shift'] === 'string' ? query['shift'].trim().toUpperCase() : '';
    const rawAnimal = String(query['animalType'] || query['milkCategory'] || '').trim().toUpperCase();
    const preset = typeof query['preset'] === 'string' ? query['preset'].trim().toLowerCase() : '';
    const filters = {};
    if (isoDateRe.test(rawStart)) {
        filters.startDate = rawStart;
    }
    if (isoDateRe.test(rawEnd)) {
        filters.endDate = rawEnd;
    }
    if (rawShift === 'MORNING' || rawShift === 'EVENING') {
        filters.shift = rawShift;
    }
    if (rawAnimal === 'COW' || rawAnimal === 'BUFFALO') {
        filters.milkCategory = rawAnimal;
    }
    let rangeLabel = 'All Records';
    if (preset === '7d') {
        rangeLabel = 'Last 7 Days';
    }
    else if (preset === '30d') {
        rangeLabel = 'Last 30 Days';
    }
    else if (filters.startDate && filters.endDate) {
        rangeLabel = `${filters.startDate} to ${filters.endDate}`;
    }
    else if (filters.startDate) {
        rangeLabel = `From ${filters.startDate}`;
    }
    else if (filters.endDate) {
        rangeLabel = `Up to ${filters.endDate}`;
    }
    return { filters, rangeLabel };
}
// 5. Customer Delivery History (Farmer App)
router.get('/history', authenticate, authorizePermission('passbook:view_own', 'collections:view_all', 'collections:view_session'), async (req, res, next) => {
    try {
        let customerId = req.user?.userId;
        if (req.user?.role === 'FARMER_CUSTOMER') {
            const queryId = req.query['customerId'];
            if (queryId && queryId !== req.user.userId && (!req.user.globalCustomerId || queryId !== req.user.globalCustomerId)) {
                res.status(403).json({
                    success: false,
                    error: 'Cross-customer query blocked: customer can only view their own delivery history.',
                });
                return;
            }
        }
        else {
            customerId = req.query['customerId'] || req.user?.userId;
        }
        const page = Math.max(1, Number(req.query['page'] || 1));
        const limit = Math.min(1000, Math.max(1, Number(req.query['limit'] || req.query['pageSize'] || 50)));
        const offset = req.query['offset'] !== undefined ? Number(req.query['offset']) : (page - 1) * limit;
        const scope = String(req.query['scope'] || '').toLowerCase();
        const { filters } = parseCustomerCollectionFilters(req.query);
        // Explicit consolidated multi-dairy history via authoritative central membership index only
        if (scope === 'consolidated' && req.user?.role === 'FARMER_CUSTOMER') {
            if (!req.user.globalCustomerId) {
                res.status(400).json({
                    success: false,
                    code: 'MISSING_GLOBAL_IDENTITY',
                    error: 'Global customer identity is required for consolidated multi-dairy history.',
                });
                return;
            }
            const memberships = await membershipRepo.listMembershipsByGlobalId(req.user.globalCustomerId);
            const authorizedMemberships = memberships
                .filter((m) => m.membershipStatus === 'APPROVED')
                .map((m) => ({
                organizationId: m.organizationId,
                tenantCustomerId: m.tenantCustomerId,
                dairyName: m.dairyName ?? undefined,
            }));
            const consolidated = await transactionRepo.listConsolidatedForMemberships({
                memberships: authorizedMemberships,
                limit,
                offset,
                filters,
            });
            res.json({
                success: true,
                partial: consolidated.partial,
                unavailableDairies: consolidated.unavailableDairies,
                data: consolidated.transactions.map((r) => r.toJSON()),
            });
            return;
        }
        const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.headers['x-organization-id'] ||
            req.query['organizationId'] ||
            req.query['dairyId'];
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy collection history query blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
        const data = await getHistoryUseCase.execute(customerId, limit, offset, organizationId, filters);
        res.json({ success: true, data });
    }
    catch (err) {
        next(err);
    }
});
// 5b. Export Filtered Customer Milk Collection Dairy Book as PDF
router.get('/export/pdf', authenticate, authorizePermission('passbook:view_own', 'collections:view_all', 'collections:view_session'), async (req, res, next) => {
    try {
        let customerId = req.user?.userId;
        if (req.user?.role === 'FARMER_CUSTOMER') {
            const queryId = req.query['customerId'];
            if (queryId && queryId !== req.user.userId && (!req.user.globalCustomerId || queryId !== req.user.globalCustomerId)) {
                res.status(403).json({
                    success: false,
                    error: 'Cross-customer export blocked: customer can only export their own milk diary.',
                });
                return;
            }
        }
        else {
            customerId = req.query['customerId'] || req.user?.userId;
        }
        const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.headers['x-organization-id'] ||
            req.query['organizationId'] ||
            req.query['dairyId'];
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy PDF export blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId || !customerId) {
            res.status(400).json({ success: false, error: 'Dairy organization and customer context are required.' });
            return;
        }
        const { filters, rangeLabel } = parseCustomerCollectionFilters(req.query);
        const records = await getHistoryUseCase.execute(customerId, 1000, 0, organizationId, filters);
        // Fetch farmer & dairy metadata safely
        let customerName = req.user?.fullName || 'DFarm Producer';
        let farmerCode = null;
        let maskedMobile = null;
        let centerName = null;
        let dairyName = 'DFarm Dairy Cooperative';
        let dairyCode = null;
        try {
            const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
            const custRes = await tenantDb.query(`SELECT c.full_name, c.farmer_code, c.mobile_number, dc.name AS center_name
           FROM customers c
           LEFT JOIN dairy_centers dc ON dc.id = c.primary_center_id
           WHERE (c.id = $1 OR c.global_customer_id = $1) AND c.organization_id = $2
           LIMIT 1;`, [customerId, organizationId]);
            if (custRes.rows.length > 0) {
                const c = custRes.rows[0];
                customerName = c.full_name || customerName;
                farmerCode = c.farmer_code || null;
                centerName = c.center_name || null;
                if (c.mobile_number) {
                    const mob = String(c.mobile_number);
                    maskedMobile = mob.length >= 4 ? `XXXXXX${mob.slice(-4)}` : mob;
                }
            }
        }
        catch { }
        try {
            const controlDb = tenantDbManager.getControlPlaneDb();
            const orgRes = await controlDb.query(`SELECT name, code FROM organizations WHERE id = $1 LIMIT 1;`, [organizationId]);
            if (orgRes.rows.length > 0) {
                dairyName = orgRes.rows[0].name || dairyName;
                dairyCode = orgRes.rows[0].code || null;
            }
        }
        catch { }
        const entries = records.map((r) => {
            const ts = String(r.deviceCapturedAt || r.timestamp || '');
            const timePart = ts.includes('T') ? ts.split('T')[1]?.slice(0, 5) || '' : '';
            return {
                collectionDate: String(r.date || ''),
                collectionTime: timePart || (r.shift === 'EVENING' ? '18:00' : '07:00'),
                shift: (r.shift === 'EVENING' ? 'EVENING' : 'MORNING'),
                animalType: (r.milkCategory === 'BUFFALO' ? 'BUFFALO' : 'COW'),
                measurementUnit: (String(r.measurementUnit || 'LITERS').toUpperCase() === 'KG' ? 'KG' : 'LITERS'),
                quantityLiters: Number(r.weightLiters || 0),
                fatPercentage: Number(r.fatPercentage || 0),
                snfPercentage: Number(r.snfPercentage || 0),
                ratePerLiter: Number(r.appliedRatePerLiter || 0),
                totalAmount: Number(r.totalAmount || 0),
                receiptNumber: String(r.transactionCode || `TXN-${String(r.id || '').slice(0, 8)}`),
                operatorName: r.operatorName || undefined,
            };
        });
        const pdfBuffer = await MilkDiaryPdfGenerator.generate({
            dairyName,
            dairyCode,
            centerName,
            customerName,
            farmerCode,
            maskedMobile,
            locale: req.query['locale'] || req.headers['accept-language'] || 'en',
            filterSummary: {
                rangeLabel,
                startDate: filters.startDate,
                endDate: filters.endDate,
                shift: filters.shift || 'ALL',
                animalType: filters.milkCategory || 'ALL',
            },
            entries,
        });
        const safeCode = (farmerCode || 'farmer').replace(/[^a-zA-Z0-9_-]/g, '');
        const dateStamp = new Date().toISOString().split('T')[0];
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="dfarm-milk-diary-${safeCode}-${dateStamp}.pdf"`);
        res.setHeader('Cache-Control', 'no-store');
        res.send(pdfBuffer);
    }
    catch (err) {
        next(err);
    }
});
// 5c. Authoritative Single-Collection Receipt Snapshot (Read-Only for Thermal Print / Retry)
router.get('/transactions/:id/receipt', authenticate, authorizePermission('collections:intake', 'collections:view_all', 'collections:view_session', 'passbook:view_own'), async (req, res, next) => {
    try {
        const collectionId = String(req.params.id || '').trim();
        if (!collectionId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(collectionId)) {
            res.status(400).json({ success: false, error: 'A valid collection transaction UUID is required.' });
            return;
        }
        const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.headers['x-organization-id'] ||
            req.query['organizationId'] ||
            req.query['dairyId'];
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy receipt lookup blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId || tenantDbManager.isPlatformFederationDairy(organizationId)) {
            res.status(400).json({ success: false, error: 'Operational dairy context (organizationId) is required.' });
            return;
        }
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const txnRes = await tenantDb.query(`SELECT
           mc.id,
           mc.organization_id,
           mc.center_id,
           mc.customer_id,
           mc.business_date,
           mc.shift_type,
           mc.milk_category,
           mc.net_weight,
           mc.measurement_unit,
           mc.fat_percentage,
           mc.snf_percentage,
           mc.clr_density,
           mc.applied_rate_per_unit,
           mc.total_amount,
           mc.rate_chart_version_id,
           rcv.version_number AS rate_chart_version,
           mc.applied_rate_snapshot,
           mc.transaction_status,
           mc.created_at,
           c.farmer_code,
           c.full_name AS farmer_name,
           o.name AS dairy_name,
           dc.name AS center_name,
           cs.identification_method,
           kss.session_code
         FROM milk_collections mc
         JOIN customers c ON c.id = mc.customer_id AND c.organization_id = mc.organization_id
         LEFT JOIN organizations o ON o.id = mc.organization_id
         LEFT JOIN dairy_centers dc ON dc.id = mc.center_id
         LEFT JOIN collection_sessions cs ON cs.id = mc.session_id
         LEFT JOIN kiosk_shift_sessions kss ON kss.id = mc.kiosk_shift_session_id
         LEFT JOIN rate_chart_versions rcv ON rcv.id = mc.rate_chart_version_id
         WHERE mc.id = $1 AND mc.organization_id = $2
         LIMIT 1;`, [collectionId, organizationId]);
        if (txnRes.rows.length === 0) {
            res.status(404).json({ success: false, error: 'Collection transaction receipt not found.' });
            return;
        }
        const row = txnRes.rows[0];
        if (req.user?.role === 'FARMER_CUSTOMER') {
            const isOwnCustomer = row.customer_id === req.user.userId ||
                (req.user.globalCustomerId && row.customer_id === req.user.globalCustomerId);
            if (!isOwnCustomer) {
                res.status(403).json({ success: false, error: 'Cross-customer receipt access blocked.' });
                return;
            }
        }
        else {
            const centerScope = await resolveStaffCenterScope(req, {
                organizationId,
                db: tenantDb,
                requestedCenterId: row.center_id,
                allowSuperAdmin: true,
                requiredOrgPermissions: ['collections:view_all'],
                requiredCenterPermissions: ['collections:intake', 'collections:view_all', 'collections:view_session'],
            });
            if (!centerScope.isOrganizationWide && !centerScope.allowedCenterIds.includes(row.center_id)) {
                res.status(403).json({ success: false, error: 'Cross-center receipt access blocked.' });
                return;
            }
        }
        const receiptNumber = `RCP-${String(row.id).substring(0, 8).toUpperCase()}`;
        const measurementUnit = String(row.measurement_unit || '').toUpperCase() === 'KG' ? 'KG' : 'LITERS';
        const collectedAtIso = row.created_at
            ? (row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at))
            : new Date().toISOString();
        res.json({
            success: true,
            data: {
                collectionId: row.id,
                receiptNumber,
                transactionCode: row.session_code || receiptNumber,
                organizationId: row.organization_id,
                centerId: row.center_id,
                dairyName: row.dairy_name || 'DDFarm Dairy',
                centerName: row.center_name || 'Collection Center',
                customerId: row.customer_id,
                farmerCode: row.farmer_code,
                farmerName: row.farmer_name,
                milkType: row.milk_category,
                shift: row.shift_type,
                quantity: Number(row.net_weight),
                measurementUnit,
                fatPercentage: Number(row.fat_percentage),
                snfPercentage: row.snf_percentage !== null && row.snf_percentage !== undefined ? Number(row.snf_percentage) : null,
                degreeClr: row.clr_density !== null && row.clr_density !== undefined ? Number(row.clr_density) : null,
                ratePerUnit: Number(row.applied_rate_per_unit),
                totalAmount: Number(row.total_amount),
                rateChartVersionId: row.rate_chart_version_id || null,
                rateChartVersion: row.rate_chart_version != null ? Number(row.rate_chart_version) : null,
                axesMode: row.applied_rate_snapshot?.axesMode || null,
                transactionStatus: row.transaction_status,
                identificationMethod: row.identification_method || 'MANUAL_SEARCH',
                collectedAtIso,
                serverRecorded: true,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 6. Monthly Milk Summary (Farmer App)
router.get('/summary/monthly', authenticate, authorizePermission('passbook:view_own', 'collections:view_all', 'collections:view_session'), async (req, res, next) => {
    try {
        let customerId = req.user?.userId;
        if (req.user?.role === 'FARMER_CUSTOMER') {
            const queryId = req.query['customerId'];
            if (queryId && queryId !== req.user.userId && (!req.user.globalCustomerId || queryId !== req.user.globalCustomerId)) {
                res.status(403).json({
                    success: false,
                    error: 'Cross-customer query blocked: customer can only view their own summary.',
                });
                return;
            }
        }
        else {
            customerId = req.query['customerId'] || req.user?.userId;
        }
        const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.headers['x-organization-id'] ||
            req.query['organizationId'] ||
            req.query['dairyId'];
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy monthly summary query blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
        const monthYear = req.query['monthYear'];
        const data = await getSummaryUseCase.execute(customerId, monthYear, organizationId);
        res.json({ success: true, data });
    }
    catch (err) {
        next(err);
    }
});
export const collectionRoutes = router;
//# sourceMappingURL=collections.routes.js.map