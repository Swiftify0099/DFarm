import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { GetCustomerByIdUseCase, RegisterCustomerUseCase, GetCustomerStatusUseCase, GetPendingCustomerRegistrationsUseCase, ApproveCustomerRegistrationUseCase, RejectCustomerRegistrationUseCase, UpdateCustomerBiometricsUseCase, SuspendCustomerUseCase, ReactivateCustomerUseCase, UpdateCustomerProfileUseCase, GetCustomerMembershipsUseCase, SelectDairyMembershipUseCase, ReconcileProvisionalCustomerUseCase, } from '../../application/use-cases/index.js';
import { PostgresCustomerRepository, PostgresCustomerMembershipRepository, Aes256GcmBiometricEncryptor, HmacJwtTokenService, } from '../../infrastructure/index.js';
import { tenantDbManager, TenantDatabaseUnavailableError } from '../../infrastructure/database/TenantDatabaseManager.js';
import { repairTenantCentersForRegistration, syncTenantFoundationData, TenantFoundationSyncError, } from '../../application/services/TenantFoundationSyncService.js';
import { authenticate, authenticateCustomerSseStream, optionalAuthenticate } from '../middleware/authenticate.js';
import { authorizePermission, hasPermission, requirePermission } from '../middleware/authorize.js';
import { buildSqlInClause, hasEffectiveStaffPermission, resolveStaffCenterScope, } from '../middleware/centerScope.js';
import { sseTicketService } from '../../infrastructure/security/SseTicketService.js';
import { realtimePublisher } from '../../infrastructure/realtime/RealtimeEventPublisher.js';
import { isOriginAllowed } from '../../config/cors.js';
import { ProvisionalCustomerReconcileSchema } from '@dfarm/shared-validation';
import { personalDeviceService } from '../../application/services/PersonalDeviceService.js';
import { getAuthoritativeServerTimeContext } from '../../application/services/DairyTimeService.js';
import { CustomerNotFoundError } from '../../domain/errors/index.js';
import { PhoneNumber } from '../../domain/value-objects/index.js';
import { doveOtpService } from '../../infrastructure/otp/DoveOtpService.js';
import { getDefaultPermissionsForRole } from '@dfarm/shared-types';
import { logger } from '../../shared/logger/index.js';
import { encryptBeneficiaryBankAccount, resolveBeneficiaryBankMask } from '../../modules/payments/beneficiary-bank-account.js';
import { accountDeletionService } from '../../application/services/AccountDeletionService.js';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const registrationLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: () => (process.env['NODE_ENV'] === 'test' ? 500 : 15),
    message: {
        success: false,
        code: 'TOO_MANY_REQUESTS',
        error: 'Too many registration requests from this IP. Please try again in a minute.',
    },
    standardHeaders: true,
    legacyHeaders: false,
});
class RouteIdempotencyCache {
    ttlMs;
    maxEntries;
    completed = new Map();
    inFlight = new Map();
    constructor(ttlMs = 15 * 60 * 1000, maxEntries = 1000) {
        this.ttlMs = ttlMs;
        this.maxEntries = maxEntries;
    }
    getCached(key) {
        const entry = this.completed.get(key);
        if (!entry)
            return null;
        if (Date.now() > entry.expiresAt) {
            this.completed.delete(key);
            return null;
        }
        return entry;
    }
    setCached(key, value) {
        if (this.completed.size >= this.maxEntries) {
            const oldestKey = this.completed.keys().next().value;
            if (oldestKey)
                this.completed.delete(oldestKey);
        }
        this.completed.set(key, {
            status: value.status,
            body: value.body,
            expiresAt: Date.now() + this.ttlMs,
        });
    }
    getInFlight(key) {
        return this.inFlight.get(key);
    }
    setInFlight(key, promise) {
        this.inFlight.set(key, promise);
    }
    clearInFlight(key) {
        this.inFlight.delete(key);
    }
}
const registrationIdempotencyStore = new RouteIdempotencyCache();
const biometricUpdateIdempotencyStore = new RouteIdempotencyCache();
const router = Router();
const customerRepo = new PostgresCustomerRepository();
const membershipRepo = new PostgresCustomerMembershipRepository();
const tokenService = new HmacJwtTokenService();
const biometricEncryptor = new Aes256GcmBiometricEncryptor();
const getCustomerByIdUseCase = new GetCustomerByIdUseCase(customerRepo);
const registerCustomerUseCase = new RegisterCustomerUseCase(customerRepo, membershipRepo);
const getCustomerStatusUseCase = new GetCustomerStatusUseCase(customerRepo);
const getPendingRegistrationsUseCase = new GetPendingCustomerRegistrationsUseCase(customerRepo);
const approveRegistrationUseCase = new ApproveCustomerRegistrationUseCase(customerRepo, membershipRepo);
const rejectRegistrationUseCase = new RejectCustomerRegistrationUseCase(customerRepo, membershipRepo);
const updateBiometricsUseCase = new UpdateCustomerBiometricsUseCase(customerRepo, biometricEncryptor);
const suspendCustomerUseCase = new SuspendCustomerUseCase(customerRepo, membershipRepo);
const reactivateCustomerUseCase = new ReactivateCustomerUseCase(customerRepo, membershipRepo);
const updateProfileUseCase = new UpdateCustomerProfileUseCase(customerRepo);
const getMembershipsUseCase = new GetCustomerMembershipsUseCase(membershipRepo, customerRepo);
const selectDairyMembershipUseCase = new SelectDairyMembershipUseCase(membershipRepo, tokenService, customerRepo);
const reconcileProvisionalCustomerUseCase = new ReconcileProvisionalCustomerUseCase(customerRepo, biometricEncryptor, membershipRepo);
async function isCustomerSelfOrMember(req, targetCustomerId) {
    if (!req.user)
        return false;
    if (targetCustomerId === req.user.userId)
        return true;
    if (req.user.globalCustomerId && targetCustomerId === req.user.globalCustomerId)
        return true;
    if (req.user.globalCustomerId) {
        const memberships = await membershipRepo.listMembershipsByGlobalId(req.user.globalCustomerId).catch(() => []);
        return memberships.some((m) => m.tenantCustomerId === targetCustomerId);
    }
    return false;
}
// 1. List / Search Customers (Kiosk and Admin)
router.get('/', authenticate, authorizePermission('customers:read', 'customers:identify_face', 'customers:identify_rfid', 'customers:identify_manual'), async (req, res, next) => {
    try {
        let organizationId = req.user.organizationId;
        const headerOrgId = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'];
        const queryOrgId = req.query['organizationId'];
        if (req.user?.role !== 'SUPER_ADMIN') {
            if ((queryOrgId && queryOrgId !== organizationId) || (headerOrgId && headerOrgId !== organizationId)) {
                res.status(403).json({
                    success: false,
                    error: 'Cross-dairy query blocked: Cannot query customer data of another dairy.',
                });
                return;
            }
        }
        else {
            organizationId = queryOrgId || headerOrgId || organizationId;
        }
        if (!organizationId) {
            res.status(400).json({
                success: false,
                error: 'Dairy context (organizationId) is required.',
            });
            return;
        }
        const requestedAll = String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
            String(req.query['scope'] || '').toUpperCase() === 'ALL';
        const centerScope = await resolveStaffCenterScope(req, {
            organizationId,
            requestedCenterId: req.query['centerId'],
            requestedAll,
            allowSuperAdmin: true,
            requiredOrgPermissions: [
                'customers:read',
                'customers:identify_face',
                'customers:identify_rfid',
                'customers:identify_manual',
            ],
            requiredCenterPermissions: [
                'customers:read',
                'customers:identify_face',
                'customers:identify_rfid',
                'customers:identify_manual',
            ],
        });
        const centerId = centerScope.effectiveCenterId || undefined;
        const search = req.query['search'];
        const category = req.query['category'];
        const limit = req.query['limit'] ? Number(req.query['limit']) : 100;
        const offset = req.query['offset'] ? Number(req.query['offset']) : 0;
        const includeSoftDeleted = req.query['includeSoftDeleted'] === 'true' || req.query['showDeleted'] === 'true';
        const paged = await customerRepo.listPaginatedCustomers({
            organizationId,
            centerId,
            centerIds: centerScope.isOrganizationWide ? undefined : centerScope.allowedCenterIds,
            search,
            category,
            limit,
            offset,
            includeSoftDeleted,
        });
        const data = paged.items.map((c) => c.toJSON());
        const serverTime = await getAuthoritativeServerTimeContext({ organizationId, centerId }).catch(() => null);
        res.json({
            success: true,
            count: data.length,
            data,
            total: paged.total,
            limit: paged.limit,
            offset: paged.offset,
            hasMore: paged.hasMore,
            nextOffset: paged.nextOffset,
            serverTime: serverTime?.serverTime || new Date().toISOString(),
            serverVersion: new Date().toISOString(),
        });
    }
    catch (err) {
        next(err);
    }
});
// 2. Authenticated Customer Profile (Farmer App)
router.get('/me', authenticate, async (req, res, next) => {
    try {
        const customerId = req.user.userId;
        const data = await getCustomerByIdUseCase.execute(customerId, req.user?.organizationId);
        // Safely mask bank account number without slicing encrypted ciphertext
        const maskedData = { ...data };
        if (maskedData.bankDetails && maskedData.bankDetails.accountNumber) {
            const safeMask = resolveBeneficiaryBankMask({
                storedMask: maskedData.bankDetails.accountNumberMask,
                storedAccount: String(maskedData.bankDetails.accountNumber),
                allowDecryptFallback: true,
            }) || 'XXXX';
            maskedData.bankDetails = {
                ...maskedData.bankDetails,
                accountNumberMask: safeMask,
                accountNumber: safeMask,
            };
        }
        // Map dairy details for customer mobile app schema compatibility
        maskedData.dairyId = maskedData.organizationId;
        maskedData.milkSupplyType = Array.isArray(maskedData.categories)
            ? (maskedData.categories.includes('COW') && maskedData.categories.includes('BUFFALO') ? 'BOTH' : (maskedData.categories[0] || 'COW'))
            : (maskedData.category || 'COW');
        maskedData.isBiometricEnrolled = Boolean(maskedData.faceTemplateEnrolled);
        maskedData.biometricStatus = {
            isEnrolled: Boolean(maskedData.faceTemplateEnrolled),
            status: maskedData.faceTemplateEnrolled ? 'ENROLLED' : (maskedData.faceEnrollmentStatus || 'NOT_ENROLLED'),
            version: 'sface_int8_2021dec',
        };
        if (maskedData.organizationId) {
            const controlDb = tenantDbManager.getControlPlaneDb();
            const orgRes = await controlDb.query('SELECT name, code FROM organizations WHERE id = $1 LIMIT 1;', [maskedData.organizationId]);
            if (orgRes.rows.length > 0) {
                maskedData.dairyName = orgRes.rows[0].name || maskedData.dairyName || null;
                maskedData.dairyCode = orgRes.rows[0].code || maskedData.dairyCode || null;
            }
        }
        maskedData.dairyName = maskedData.dairyName || null;
        maskedData.dairyCode = maskedData.dairyCode || null;
        maskedData.membershipStatus = maskedData.registrationStatus || (maskedData.status === 'ACTIVE' ? 'APPROVED' : 'PENDING_APPROVAL');
        maskedData.actorType = 'CUSTOMER';
        maskedData.role = 'FARMER_CUSTOMER';
        maskedData.permissions =
            maskedData.membershipStatus === 'APPROVED' && String(maskedData.status || '').toUpperCase() === 'ACTIVE'
                ? getDefaultPermissionsForRole('FARMER_CUSTOMER')
                : [];
        res.json({ success: true, data: maskedData, ...maskedData });
    }
    catch (err) {
        next(err);
    }
});
// 2.0 Verified Account & Biometric Deletion Queue / Execution / SLA Escalation (mounted strictly before /:id)
router.post('/deletion-requests/self', authenticate, async (req, res, next) => {
    try {
        if (!req.user?.userId) {
            res.status(401).json({ success: false, error: 'Authentication required' });
            return;
        }
        const actorType = req.user.actorType === 'CUSTOMER' ? 'CUSTOMER' : 'STAFF';
        const data = await accountDeletionService.submitAuthenticatedDeletionRequest({
            userId: req.user.userId,
            actorType,
            organizationId: req.user.organizationId || null,
            phoneNumber: req.user.phoneNumber || null,
            scope: typeof req.body?.scope === 'string' ? req.body.scope : 'FULL_ACCOUNT',
            reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
            ipAddress: req.ip,
        });
        res.status(data.publicSummary.isDuplicate ? 200 : 201).json({
            success: true,
            data: data.publicSummary,
            referenceCode: data.referenceCode,
            linkedTenantsCount: data.linkedTenantsCount,
        });
    }
    catch (err) {
        next(err);
    }
});
router.get('/deletion-requests', authenticate, authorizePermission('customers:delete'), async (req, res, next) => {
    try {
        const organizationId = req.user?.organizationId || null;
        const isPlatform = ['SUPER_ADMIN', 'PLATFORM_OPERATOR'].includes(String(req.user?.role || '').toUpperCase());
        const centerScope = !isPlatform && organizationId
            ? await resolveStaffCenterScope(req, { organizationId, allowSuperAdmin: true })
            : { isOrganizationWide: true, allowedCenterIds: [] };
        const items = await accountDeletionService.listDeletionRequestsForActor({
            actorRole: req.user.role,
            actorOrganizationId: organizationId,
            actorCenterIds: centerScope.allowedCenterIds,
            isOrgWideActor: centerScope.isOrganizationWide,
            statusFilter: typeof req.query['status'] === 'string' ? req.query['status'] : undefined,
        });
        res.json({ success: true, data: items });
    }
    catch (err) {
        next(err);
    }
});
router.post('/deletion-requests/evaluate-overdue', authenticate, authorizePermission('customers:delete'), async (req, res, next) => {
    try {
        const result = await accountDeletionService.evaluateOverdueDeletionRequests({
            actorRole: req.user.role,
            actorUserId: req.user.userId,
            actorOrganizationId: req.user?.organizationId || null,
        });
        res.json({ success: true, data: result });
    }
    catch (err) {
        next(err);
    }
});
router.get('/deletion-requests/:requestId', authenticate, authorizePermission('customers:delete'), async (req, res, next) => {
    try {
        const requestId = (Array.isArray(req.params.requestId) ? req.params.requestId[0] : req.params.requestId) || '';
        if (!UUID_REGEX.test(requestId)) {
            res.status(400).json({ success: false, error: 'Valid deletion request UUID is required.' });
            return;
        }
        const organizationId = req.user?.organizationId || null;
        const isPlatform = ['SUPER_ADMIN', 'PLATFORM_OPERATOR'].includes(String(req.user?.role || '').toUpperCase());
        const centerScope = !isPlatform && organizationId
            ? await resolveStaffCenterScope(req, { organizationId, allowSuperAdmin: true })
            : { isOrganizationWide: true, allowedCenterIds: [] };
        const detail = await accountDeletionService.getDeletionRequestDetailForActor({
            requestId,
            actorRole: req.user.role,
            actorOrganizationId: organizationId,
            actorCenterIds: centerScope.allowedCenterIds,
            isOrgWideActor: centerScope.isOrganizationWide,
        });
        res.json({ success: true, data: detail });
    }
    catch (err) {
        next(err);
    }
});
router.post('/deletion-requests/:requestId/complete', authenticate, authorizePermission('customers:delete'), async (req, res, next) => {
    try {
        const requestId = (Array.isArray(req.params.requestId) ? req.params.requestId[0] : req.params.requestId) || '';
        if (!UUID_REGEX.test(requestId)) {
            res.status(400).json({ success: false, error: 'Valid deletion request UUID is required.' });
            return;
        }
        const organizationId = req.user?.organizationId || null;
        const isPlatform = ['SUPER_ADMIN', 'PLATFORM_OPERATOR'].includes(String(req.user?.role || '').toUpperCase());
        const centerScope = !isPlatform && organizationId
            ? await resolveStaffCenterScope(req, { organizationId, allowSuperAdmin: true })
            : { isOrganizationWide: true, allowedCenterIds: [] };
        const result = await accountDeletionService.completeDeletionRequest({
            requestId,
            actorUserId: req.user.userId,
            actorRole: req.user.role,
            actorOrganizationId: organizationId,
            actorCenterIds: centerScope.allowedCenterIds,
            isOrgWideActor: centerScope.isOrganizationWide,
            completionNotes: typeof req.body?.notes === 'string' ? req.body.notes : undefined,
            ipAddress: req.ip,
            simulateTransientFailure: Boolean(req.body?.simulateTransientFailure),
        });
        res.json({ success: true, data: result });
    }
    catch (err) {
        next(err);
    }
});
// 2a. Customer App Realtime SSE Ticket & Event Stream
router.post('/events/ticket', authenticate, async (req, res) => {
    const role = String(req.user?.role || '').toUpperCase();
    if (!req.user || (role !== 'FARMER_CUSTOMER' && role !== 'GUEST_FARMER')) {
        res.status(403).json({
            success: false,
            errorCode: 'ROLE_UNAUTHORIZED',
            error: 'Only authenticated customer accounts can obtain a customer SSE streaming ticket.',
        });
        return;
    }
    const organizationId = req.user.organizationId ||
        req.headers['x-dairy-tenant-id'] ||
        req.headers['x-dairy-id'] ||
        req.headers['x-organization-id'];
    if (!organizationId || !UUID_REGEX.test(organizationId)) {
        res.status(400).json({
            success: false,
            errorCode: 'MISSING_ORGANIZATION_ID',
            error: 'Active dairy organization context is required for customer realtime updates.',
        });
        return;
    }
    const ticket = sseTicketService.issueTicket({ ...req.user, organizationId }, 30, 'customer-sse');
    res.json({
        success: true,
        ticket,
        expiresInSeconds: 30,
        organizationId,
        data: {
            ticket,
            expiresInSeconds: 30,
            organizationId,
        },
    });
});
router.get('/events', authenticateCustomerSseStream, async (req, res) => {
    const requestOrigin = req.headers.origin;
    if (requestOrigin && !isOriginAllowed(requestOrigin)) {
        res.status(403).json({
            success: false,
            errorCode: 'CORS_ORIGIN_FORBIDDEN',
            error: 'Origin is not allowed by CORS policy',
        });
        return;
    }
    const requestedOrgId = req.query['organizationId'] ||
        req.headers['x-dairy-tenant-id'] ||
        req.headers['x-dairy-id'] ||
        req.headers['x-organization-id'];
    const organizationId = req.user?.organizationId || requestedOrgId;
    if (!organizationId || !UUID_REGEX.test(organizationId)) {
        res.status(400).json({
            success: false,
            errorCode: 'MISSING_ORGANIZATION_ID',
            error: 'Dairy organization context is required for customer SSE stream.',
        });
        return;
    }
    if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId) {
        res.status(403).json({
            success: false,
            errorCode: 'CROSS_TENANT_ACCESS_DENIED',
            error: 'Cross-dairy customer SSE stream access blocked.',
        });
        return;
    }
    try {
        await tenantDbManager.getStrictTenantDb(organizationId);
    }
    catch (err) {
        res.status(503).json({
            success: false,
            errorCode: err?.code || 'TENANT_DATABASE_UNAVAILABLE',
            error: err?.message || 'Tenant database is unavailable.',
        });
        return;
    }
    const sseHeaders = {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
    };
    if (requestOrigin) {
        sseHeaders['Access-Control-Allow-Origin'] = requestOrigin;
        sseHeaders['Access-Control-Allow-Credentials'] = 'true';
        sseHeaders['Vary'] = 'Origin';
    }
    res.writeHead(200, sseHeaders);
    res.flushHeaders?.();
    const lastEventId = req.headers['last-event-id'] || req.query['lastEventId'];
    const { unregister } = realtimePublisher.registerClient({
        organizationId,
        customerId: req.user.userId,
        globalCustomerId: req.user?.globalCustomerId || null,
        res,
        lastEventId,
    });
    req.on('close', () => {
        unregister();
    });
});
// 2b. Multi-Dairy Customer Memberships Discovery
router.get('/memberships', authenticate, async (req, res, next) => {
    try {
        const isStaff = req.user?.actorType === 'STAFF';
        const tokenPhone = req.user?.userId?.startsWith('unregistered:')
            ? req.user.userId.replace('unregistered:', '')
            : req.user?.phoneNumber;
        const requestedGlobalId = req.query['globalCustomerId'];
        const requestedPhone = req.query['phone'] || req.query['mobileNumber'];
        if (!isStaff) {
            if (requestedGlobalId && (!req.user?.globalCustomerId || requestedGlobalId !== req.user.globalCustomerId)) {
                res.status(403).json({ success: false, error: 'Cross-customer membership lookup blocked.' });
                return;
            }
            if (requestedPhone) {
                let normalizedReqPhone = requestedPhone.trim();
                let normalizedTokPhone = (tokenPhone || '').trim();
                try {
                    normalizedReqPhone = new PhoneNumber(requestedPhone).e164;
                }
                catch { }
                if (normalizedTokPhone) {
                    try {
                        normalizedTokPhone = new PhoneNumber(normalizedTokPhone).e164;
                    }
                    catch { }
                }
                if (!normalizedTokPhone || normalizedReqPhone !== normalizedTokPhone) {
                    res.status(403).json({ success: false, error: 'Cross-customer phone membership lookup blocked.' });
                    return;
                }
            }
        }
        else if (req.user?.role !== 'SUPER_ADMIN' &&
            !hasPermission(req.user?.role || '', 'customers:read')) {
            res.status(403).json({ success: false, error: 'Forbidden: Staff role lacks customer read permission.' });
            return;
        }
        const userPhone = isStaff ? (requestedPhone || tokenPhone) : tokenPhone;
        const globalCustomerId = isStaff
            ? (requestedGlobalId || req.user?.globalCustomerId)
            : req.user?.globalCustomerId;
        const result = await getMembershipsUseCase.execute({
            globalCustomerId,
            phone: userPhone,
            customerId: isStaff ? undefined : req.user?.userId,
            organizationId: req.user?.organizationId,
        });
        res.json({
            success: true,
            count: result.memberships.length,
            globalCustomerId: result.globalCustomerId,
            data: result.memberships,
            memberships: result.memberships,
        });
    }
    catch (err) {
        next(err);
    }
});
// 2c. Dairy Switching (Issue tenant-isolated session)
router.post('/switch-dairy', authenticate, async (req, res, next) => {
    try {
        const dairyId = req.body.dairyId || req.body.organizationId;
        if (!dairyId) {
            res.status(400).json({ success: false, error: 'dairyId (or organizationId) is required to switch dairy.' });
            return;
        }
        const isCustomer = req.user?.actorType === 'CUSTOMER' || req.user?.role === 'FARMER_CUSTOMER' || req.user?.role === 'GUEST_FARMER';
        if (isCustomer) {
            if (req.body.globalCustomerId && (!req.user?.globalCustomerId || req.body.globalCustomerId !== req.user.globalCustomerId)) {
                res.status(403).json({ success: false, error: 'Cross-customer dairy switch blocked.' });
                return;
            }
            if (req.body.tenantCustomerId && req.body.tenantCustomerId !== req.user?.userId) {
                res.status(403).json({ success: false, error: 'Cross-customer dairy switch blocked.' });
                return;
            }
            if (req.body.phone && req.user?.phoneNumber && req.body.phone !== req.user.phoneNumber) {
                res.status(403).json({ success: false, error: 'Cross-customer phone dairy switch blocked.' });
                return;
            }
        }
        const result = await selectDairyMembershipUseCase.execute({
            globalCustomerId: isCustomer ? req.user?.globalCustomerId : (req.user?.globalCustomerId || req.body.globalCustomerId),
            dairyId,
            tenantCustomerId: isCustomer ? req.user?.userId : (req.user?.userId || req.body.tenantCustomerId),
            phone: isCustomer ? req.user?.phoneNumber : (req.user?.phoneNumber || req.body.phone),
            personId: req.user?.personId,
            mobileDeviceId: req.user?.mobileDeviceId,
            mobileDeviceSlot: req.user?.mobileDeviceSlot,
            mobileSessionVersion: req.user?.mobileSessionVersion,
        });
        res.json({
            success: true,
            message: `Switched active dairy to ${result.selectedDairy.dairyName}`,
            ...result,
        });
    }
    catch (err) {
        next(err);
    }
});
// 3. Register Customer (Self-registration with mandatory identity proof or authorized staff onboarding)
router.post('/register', registrationLimiter, optionalAuthenticate, async (req, res, next) => {
    try {
        const body = req.body;
        const userPhone = req.user?.userId?.startsWith('unregistered:')
            ? req.user.userId.replace('unregistered:', '')
            : req.user?.phoneNumber;
        const rawPhone = body.mobileNumber || body.phone || userPhone;
        if (!rawPhone) {
            res.status(400).json({
                success: false,
                code: 'MISSING_PHONE',
                error: 'Mobile number is mandatory for producer registration.',
            });
            return;
        }
        let phoneE164;
        try {
            phoneE164 = new PhoneNumber(rawPhone).e164;
        }
        catch (phoneErr) {
            res.status(400).json({
                success: false,
                code: 'INVALID_PHONE',
                error: phoneErr?.message || 'Invalid mobile number format.',
            });
            return;
        }
        const targetOrgId = (body.organizationId || body.dairyId || body.selectedDairyId);
        if (!targetOrgId) {
            res.status(400).json({
                success: false,
                code: 'MISSING_ORGANIZATION',
                error: 'Dairy selection (organizationId) is required for customer registration.',
            });
            return;
        }
        if (!UUID_REGEX.test(targetOrgId)) {
            res.status(400).json({
                success: false,
                code: 'INVALID_ORGANIZATION_ID',
                error: 'Invalid dairy organization identifier.',
            });
            return;
        }
        // Phase 4A: Verify caller identity proof before creating or updating any customer record
        if (req.user?.actorType === 'STAFF') {
            if (!hasPermission(req.user.role, 'customers:update') &&
                !hasPermission(req.user.role, 'customers:approve') &&
                req.user.role !== 'SUPER_ADMIN') {
                res.status(403).json({ success: false, error: 'Forbidden: Staff role lacks customer registration permission.' });
                return;
            }
            if (req.user.role !== 'SUPER_ADMIN' && req.user.organizationId && targetOrgId.toLowerCase() !== req.user.organizationId.toLowerCase()) {
                res.status(403).json({ success: false, error: 'Cross-dairy customer registration blocked.' });
                return;
            }
        }
        else if (req.user?.actorType === 'CUSTOMER') {
            if (!userPhone) {
                res.status(401).json({
                    success: false,
                    code: 'REGISTRATION_PROOF_REQUIRED',
                    error: 'Verified phone registration session is required.',
                });
                return;
            }
            let tokenPhoneE164;
            try {
                tokenPhoneE164 = new PhoneNumber(userPhone).e164;
            }
            catch {
                res.status(401).json({
                    success: false,
                    code: 'REGISTRATION_PROOF_REQUIRED',
                    error: 'Verified phone registration session is invalid.',
                });
                return;
            }
            if (tokenPhoneE164 !== phoneE164) {
                res.status(403).json({
                    success: false,
                    code: 'PHONE_MISMATCH',
                    error: 'Authenticated phone number does not match registration mobile number.',
                });
                return;
            }
        }
        else {
            // Unauthenticated caller must present a valid OTP proof bound to the normalized phone number
            const inlineOtp = typeof body.otp === 'string' ? body.otp.trim() : '';
            if (!inlineOtp) {
                res.status(401).json({
                    success: false,
                    code: 'REGISTRATION_PROOF_REQUIRED',
                    error: 'Phone verification proof (OTP or verified registration token) is required before registration.',
                });
                return;
            }
            try {
                const otpValid = await doveOtpService.verifyOtp(phoneE164, inlineOtp, 'CUSTOMER_AUTH');
                if (!otpValid) {
                    res.status(401).json({
                        success: false,
                        code: 'INVALID_REGISTRATION_OTP',
                        error: 'Invalid or expired registration OTP.',
                    });
                    return;
                }
            }
            catch (otpErr) {
                res.status(otpErr?.statusCode || 401).json({
                    success: false,
                    code: otpErr?.code || 'INVALID_REGISTRATION_OTP',
                    error: otpErr?.message || 'Registration OTP verification failed.',
                });
                return;
            }
        }
        // Phase 4D: Validate biometric payload and explicit consent upfront before mutating DB
        if (body.faceTemplate !== undefined && body.faceTemplate !== null) {
            if (body.biometricConsent !== true) {
                res.status(400).json({
                    success: false,
                    code: 'BIOMETRIC_CONSENT_REQUIRED',
                    error: 'Explicit biometricConsent: true is required to enroll facial biometrics during registration.',
                });
                return;
            }
            const emb = body.faceTemplate?.embedding;
            if (!Array.isArray(emb) ||
                emb.length !== 128 ||
                emb.some((v) => typeof v !== 'number' || !Number.isFinite(v))) {
                res.status(400).json({
                    success: false,
                    code: 'INVALID_BIOMETRIC_PAYLOAD',
                    error: 'Face template embedding must be a finite 128-dimensional vector.',
                });
                return;
            }
            const sqNorm = emb.reduce((acc, v) => acc + v * v, 0);
            if (sqNorm < 0.01) {
                res.status(400).json({
                    success: false,
                    code: 'INVALID_BIOMETRIC_PAYLOAD',
                    error: 'Face template embedding has insufficient signal energy.',
                });
                return;
            }
            if (body.faceTemplate.confidence !== undefined &&
                (typeof body.faceTemplate.confidence !== 'number' || body.faceTemplate.confidence < 0.5)) {
                res.status(400).json({
                    success: false,
                    code: 'LOW_BIOMETRIC_QUALITY',
                    error: 'Face biometric quality confidence is below the minimum acceptance threshold.',
                });
                return;
            }
        }
        // Phase 4B & DF-017: Validate authoritative organization in control plane AND active tenant mapping
        let orgStatusRow = null;
        try {
            const controlDb = tenantDbManager.getControlPlaneDb();
            const orgRes = await controlDb.query(`SELECT id, status FROM organizations WHERE id = $1 LIMIT 1;`, [targetOrgId]);
            if (orgRes.rows.length > 0) {
                orgStatusRow = orgRes.rows[0];
            }
        }
        catch {
            res.status(503).json({
                success: false,
                code: 'ORGANIZATION_DB_UNAVAILABLE',
                error: 'Dairy organization verification database is unavailable. Please retry.',
            });
            return;
        }
        if (!orgStatusRow) {
            res.status(400).json({
                success: false,
                code: 'INVALID_ORGANIZATION',
                error: 'Selected dairy organization does not exist.',
            });
            return;
        }
        if (String(orgStatusRow.status || '').toUpperCase() !== 'ACTIVE') {
            res.status(403).json({
                success: false,
                code: 'ORGANIZATION_INACTIVE',
                error: 'Selected dairy organization is suspended or inactive and cannot accept registrations.',
            });
            return;
        }
        let tenantMapping;
        let tenantDb;
        try {
            tenantMapping = await tenantDbManager.resolveTenantMapping(targetOrgId);
            if (!tenantMapping) {
                res.status(503).json({
                    success: false,
                    code: 'TENANT_MAPPING_MISSING',
                    error: 'Selected dairy tenant database mapping is missing. Customer registration cannot proceed until database provisioning completes.',
                });
                return;
            }
            if (tenantMapping.provisioningStatus !== 'ACTIVE') {
                res.status(503).json({
                    success: false,
                    code: 'TENANT_DATABASE_UNAVAILABLE',
                    error: `Selected dairy tenant database (${tenantMapping.dairyCode}) is unavailable (provisioning status: ${tenantMapping.provisioningStatus}). Customer registration cannot proceed until database provisioning is resolved.`,
                    data: {
                        dairyId: targetOrgId,
                        dairyCode: tenantMapping.dairyCode,
                        provisioningStatus: tenantMapping.provisioningStatus,
                        provisioningError: tenantMapping.provisioningError,
                    },
                });
                return;
            }
            tenantDb = await tenantDbManager.getStrictTenantDb(targetOrgId);
        }
        catch (tenantErr) {
            res.status(503).json({
                success: false,
                code: tenantErr?.code || 'TENANT_DATABASE_UNAVAILABLE',
                error: tenantErr?.message || 'Selected dairy tenant database is unavailable. Please retry.',
            });
            return;
        }
        // Phase 4: Resolve center EXCLUSIVELY from the selected dairy's authoritative tenant database,
        // using controlled active-tenant repair from central control plane only when missing.
        let centerId = body.centerId;
        if (centerId) {
            centerId = centerId.trim();
            if (!UUID_REGEX.test(centerId)) {
                res.status(400).json({
                    success: false,
                    code: 'INVALID_CENTER',
                    error: 'Invalid collection center identifier.',
                });
                return;
            }
            let centerRow = null;
            try {
                const tcRes = await tenantDb.query(`SELECT id, organization_id, status FROM dairy_centers WHERE id = $1 LIMIT 1;`, [centerId]);
                if (tcRes.rows.length > 0) {
                    centerRow = tcRes.rows[0];
                }
            }
            catch {
                res.status(503).json({
                    success: false,
                    code: 'CENTER_DB_UNAVAILABLE',
                    error: 'Registration center lookup database is unavailable. Please retry.',
                });
                return;
            }
            if (!centerRow) {
                // Read-only diagnostic check on central directory strictly to return accurate 403 CROSS_TENANT_CENTER error code
                // when caller explicitly submits a center belonging to another dairy. Never accepts central-only centers.
                try {
                    const controlDb = tenantDbManager.getControlPlaneDb();
                    const crossCheck = await controlDb.query(`SELECT organization_id FROM dairy_centers WHERE id = $1 LIMIT 1;`, [centerId]);
                    if (crossCheck.rows.length > 0 &&
                        crossCheck.rows[0].organization_id &&
                        String(crossCheck.rows[0].organization_id).toLowerCase() !== targetOrgId.toLowerCase()) {
                        res.status(403).json({
                            success: false,
                            code: 'CROSS_TENANT_CENTER',
                            error: 'Selected collection center does not belong to the chosen dairy organization.',
                        });
                        return;
                    }
                }
                catch {
                    // Proceed with strict INVALID_CENTER rejection below
                }
                res.status(400).json({
                    success: false,
                    code: 'INVALID_CENTER',
                    error: 'Selected collection center does not exist in the selected dairy.',
                });
                return;
            }
            if (String(centerRow.organization_id || '').toLowerCase() !== targetOrgId.toLowerCase()) {
                res.status(403).json({
                    success: false,
                    code: 'CROSS_TENANT_CENTER',
                    error: 'Selected collection center does not belong to the chosen dairy organization.',
                });
                return;
            }
            if (String(centerRow.status || '').toUpperCase() !== 'ACTIVE') {
                res.status(400).json({
                    success: false,
                    code: 'INACTIVE_CENTER',
                    error: 'Selected collection center is inactive.',
                });
                return;
            }
        }
        else {
            let centerRes;
            try {
                centerRes = await tenantDb.query(`SELECT id, organization_id, status
           FROM dairy_centers
           WHERE organization_id = $1 AND status = 'ACTIVE'
           ORDER BY CASE WHEN UPPER(code) = 'C-01' THEN 0 ELSE 1 END, created_at ASC, id ASC
           LIMIT 1;`, [targetOrgId]);
            }
            catch {
                res.status(503).json({
                    success: false,
                    code: 'CENTER_DB_UNAVAILABLE',
                    error: 'Registration center lookup database is unavailable. Please retry.',
                });
                return;
            }
            if (centerRes.rows.length === 0) {
                // Phase 3: Controlled repair for an ACTIVE tenant whose default center was not yet mirrored
                try {
                    const repairResult = await repairTenantCentersForRegistration(targetOrgId);
                    centerId = repairResult.centerId;
                }
                catch (repairErr) {
                    if (repairErr instanceof TenantDatabaseUnavailableError) {
                        res.status(503).json({
                            success: false,
                            code: 'TENANT_DATABASE_UNAVAILABLE',
                            error: repairErr.message || 'Selected dairy tenant database is unavailable. Please retry.',
                        });
                        return;
                    }
                    if (repairErr instanceof TenantFoundationSyncError &&
                        (repairErr.code === 'CENTRAL_NO_ACTIVE_CENTER' || repairErr.code === 'TENANT_NO_ACTIVE_CENTER')) {
                        res.status(422).json({
                            success: false,
                            code: 'NO_ACTIVE_CENTER',
                            detailCode: repairErr.code,
                            error: 'No active collection center is configured for the selected dairy. Please ask the dairy administrator or Super Admin to configure an active collection center.',
                        });
                        return;
                    }
                    res.status(503).json({
                        success: false,
                        code: 'CENTER_DB_UNAVAILABLE',
                        error: repairErr?.message || 'Collection center synchronization failed. Please retry.',
                    });
                    return;
                }
            }
            else {
                const verifiedDefault = centerRes.rows[0];
                if (!verifiedDefault?.id ||
                    String(verifiedDefault.organization_id || '').toLowerCase() !== targetOrgId.toLowerCase() ||
                    String(verifiedDefault.status || '').toUpperCase() !== 'ACTIVE') {
                    res.status(422).json({
                        success: false,
                        code: 'NO_ACTIVE_CENTER',
                        error: 'No active collection center found for the selected dairy.',
                    });
                    return;
                }
                centerId = verifiedDefault.id;
            }
        }
        if (!centerId || !UUID_REGEX.test(centerId)) {
            res.status(422).json({
                success: false,
                code: 'NO_ACTIVE_CENTER',
                error: 'Unable to resolve a valid active collection center for customer registration.',
            });
            return;
        }
        // Ensure tenant DB also has mirrored organization staff/admin user for milk category & biometric attribution
        try {
            const userCheck = await tenantDb.query(`SELECT id
         FROM users
         WHERE organization_id = $1
           AND role IN (
             'DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER',
             'CENTER_MANAGER', 'REGISTRATION_OFFICER', 'SUPERVISOR',
             'COLLECTION_OPERATOR', 'ACCOUNTANT', 'INVENTORY_MANAGER', 'SUPER_ADMIN'
           )
         LIMIT 1;`, [targetOrgId]);
            if (userCheck.rows.length === 0) {
                await syncTenantFoundationData(targetOrgId, {
                    tenantDb,
                    syncUsers: true,
                    ensureOperationalDefaults: true,
                    requireActiveCenter: true,
                    trigger: 'REGISTRATION_REPAIR',
                });
            }
        }
        catch (userSyncErr) {
            logger.warn({ organizationId: targetOrgId, error: userSyncErr?.message }, 'Pre-registration tenant staff user sync check encountered an error');
        }
        const resolvedFullName = typeof (body.fullName ?? body.name) === 'string'
            ? String(body.fullName ?? body.name).trim()
            : '';
        if (!resolvedFullName) {
            res.status(400).json({
                success: false,
                code: 'MISSING_FULL_NAME',
                error: 'Customer full name is required for registration.',
            });
            return;
        }
        const categories = body.categories || (body.milkSupplyType ? (body.milkSupplyType === 'BOTH' ? ['COW', 'BUFFALO'] : [body.milkSupplyType]) : (body.category ? [body.category] : ['COW']));
        const headerIdemKey = req.headers['x-idempotency-key'];
        const rawIdemKey = typeof headerIdemKey === 'string' && headerIdemKey.trim().length > 0
            ? headerIdemKey.trim()
            : typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim().length > 0
                ? body.idempotencyKey.trim()
                : '';
        const idemScopeKey = rawIdemKey
            ? `reg:${req.user?.userId || phoneE164}:${targetOrgId}:${rawIdemKey}`
            : '';
        if (idemScopeKey) {
            const cached = registrationIdempotencyStore.getCached(idemScopeKey);
            if (cached) {
                res.status(cached.status).json({ ...cached.body, idempotentReplay: true });
                return;
            }
            const inFlight = registrationIdempotencyStore.getInFlight(idemScopeKey);
            if (inFlight) {
                const result = await inFlight;
                res.status(result.status).json({ ...result.body, idempotentReplay: true });
                return;
            }
        }
        const executeRegistration = async () => {
            const data = await registerCustomerUseCase.execute({
                fullName: resolvedFullName,
                mobileNumber: phoneE164,
                organizationId: targetOrgId,
                centerId,
                village: body.village,
                categories,
                bankDetails: body.bankDetails,
                actorId: req.user?.actorType === 'STAFF' ? req.user.userId : undefined,
            });
            let biometricEnrolled = Boolean(data.faceTemplateEnrolled);
            // If face biometric embedding is submitted, encrypt and save after registration succeeds
            if (body.faceTemplate?.embedding && Array.isArray(body.faceTemplate.embedding)) {
                try {
                    await updateBiometricsUseCase.execute({
                        customerId: data.id,
                        organizationId: targetOrgId,
                        embedding: body.faceTemplate.embedding,
                        modelVersion: body.faceTemplate.modelVersion || 'sface_int8_2021dec',
                        qualityScore: typeof body.faceTemplate.confidence === 'number'
                            ? body.faceTemplate.confidence
                            : undefined,
                        sampleCount: typeof body.faceTemplate.sampleCount === 'number'
                            ? body.faceTemplate.sampleCount
                            : undefined,
                        deviceId: typeof body.deviceId === 'string' && body.deviceId.trim()
                            ? body.deviceId.trim()
                            : typeof req.headers['x-device-id'] === 'string' && req.headers['x-device-id'].trim()
                                ? req.headers['x-device-id'].trim()
                                : 'CUSTOMER_APP',
                        authorizedBy: req.user?.actorType === 'STAFF' ? req.user.userId : undefined,
                    });
                    biometricEnrolled = true;
                }
                catch (bioErr) {
                    logger.warn({ customerId: data.id, err: bioErr?.message }, 'Biometric enrollment failed during /register after pending customer creation');
                    return {
                        status: 201,
                        cacheable: false,
                        body: {
                            success: true,
                            partialSuccess: true,
                            customerCreated: true,
                            biometricEnrolled: false,
                            code: 'BIOMETRIC_ENROLLMENT_PARTIAL_FAILURE',
                            warning: bioErr?.message || 'Customer registered as pending approval, but biometric enrollment failed. Please retry face enrollment.',
                            biometricError: {
                                code: bioErr?.code || 'BIOMETRIC_ENROLLMENT_FAILED',
                                message: bioErr?.message || 'Biometric enrollment failed.',
                            },
                            data: {
                                ...data,
                                faceTemplateEnrolled: false,
                                isBiometricEnrolled: false,
                            },
                            customerUuid: data.id,
                            status: data.registrationStatus,
                            submissionTimestamp: new Date().toISOString(),
                        },
                    };
                }
            }
            let issuedTokens;
            if (req.user?.actorType !== 'STAFF' && data.id) {
                const deviceClaims = req.user?.personId && req.user?.mobileDeviceId
                    ? {
                        personId: req.user.personId,
                        phoneNumber: data.mobileNumber || req.user.phoneNumber,
                        fullName: data.fullName,
                        mobileDeviceId: req.user.mobileDeviceId,
                        mobileDeviceSlot: req.user.mobileDeviceSlot,
                        mobileSessionVersion: req.user.mobileSessionVersion,
                    }
                    : {};
                const accessToken = tokenService.signToken({
                    userId: data.id,
                    organizationId: targetOrgId,
                    centerId: data.centerId || centerId,
                    globalCustomerId: data.globalCustomerId || req.user?.globalCustomerId,
                    role: 'FARMER_CUSTOMER',
                    actorType: 'CUSTOMER',
                    tokenType: 'access',
                    ...deviceClaims,
                });
                const refreshToken = tokenService.signToken({
                    userId: data.id,
                    organizationId: targetOrgId,
                    centerId: data.centerId || centerId,
                    globalCustomerId: data.globalCustomerId || req.user?.globalCustomerId,
                    role: 'FARMER_CUSTOMER',
                    actorType: 'CUSTOMER',
                    tokenType: 'refresh',
                    ...deviceClaims,
                }, 30 * 86400);
                issuedTokens = { accessToken, refreshToken, expiresIn: 86400 };
                if (req.user?.personId && req.user?.mobileDeviceId) {
                    const accClaims = tokenService.verifyToken(accessToken);
                    const refClaims = tokenService.verifyToken(refreshToken);
                    await personalDeviceService.recordIssuedMobileSessionTokens({
                        personId: req.user.personId,
                        mobileDeviceId: req.user.mobileDeviceId,
                        actorType: 'CUSTOMER',
                        organizationId: targetOrgId,
                        role: 'FARMER_CUSTOMER',
                        tokens: [
                            { jti: accClaims.jti, tokenType: 'access', exp: accClaims.exp },
                            { jti: refClaims.jti, tokenType: 'refresh', exp: refClaims.exp },
                        ],
                    });
                }
            }
            return {
                status: 201,
                cacheable: true,
                body: {
                    success: true,
                    partialSuccess: false,
                    customerCreated: true,
                    biometricEnrolled,
                    ...(issuedTokens || {}),
                    data: {
                        ...data,
                        faceTemplateEnrolled: biometricEnrolled,
                        isBiometricEnrolled: biometricEnrolled,
                    },
                    customerUuid: data.id,
                    status: data.registrationStatus,
                    submissionTimestamp: new Date().toISOString(),
                },
            };
        };
        const resultPromise = executeRegistration();
        if (idemScopeKey) {
            registrationIdempotencyStore.setInFlight(idemScopeKey, resultPromise);
        }
        try {
            const result = await resultPromise;
            if (idemScopeKey && result.cacheable) {
                registrationIdempotencyStore.setCached(idemScopeKey, {
                    status: result.status,
                    body: result.body,
                });
            }
            res.status(result.status).json(result.body);
        }
        finally {
            if (idemScopeKey) {
                registrationIdempotencyStore.clearInFlight(idemScopeKey);
            }
        }
    }
    catch (err) {
        if (err?.name === 'TenantDatabaseUnavailableError' || err?.message?.includes('Tenant database') || err?.message?.includes('No active persistent database')) {
            res.status(503).json({
                success: false,
                code: 'TENANT_DATABASE_UNAVAILABLE',
                error: err.message || 'The selected dairy tenant database is unavailable.',
            });
            return;
        }
        next(err);
    }
});
// 4. List Pending Customer Registrations (Dairy Admin Approvals Queue)
router.get('/pending', authenticate, authorizePermission('customers:read', 'customers:approve'), async (req, res, next) => {
    try {
        let orgId = req.user.organizationId;
        const queryOrgId = req.query['organizationId'];
        const headerOrgId = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'];
        if (req.user?.role !== 'SUPER_ADMIN') {
            if ((queryOrgId && queryOrgId !== orgId) || (headerOrgId && headerOrgId !== orgId)) {
                res.status(403).json({
                    success: false,
                    error: 'Cross-dairy query blocked: Cannot view pending registrations of another dairy.',
                });
                return;
            }
        }
        else {
            orgId = queryOrgId || headerOrgId || orgId;
        }
        const requestedAll = String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
            String(req.query['scope'] || '').toUpperCase() === 'ALL';
        const centerScope = await resolveStaffCenterScope(req, {
            organizationId: orgId,
            requestedCenterId: req.query['centerId'],
            requestedAll,
            allowSuperAdmin: true,
            requiredOrgPermissions: ['customers:read', 'customers:approve'],
            requiredCenterPermissions: ['customers:read', 'customers:approve'],
        });
        const data = await getPendingRegistrationsUseCase.execute(orgId, centerScope.isOrganizationWide
            ? centerScope.effectiveCenterId
                ? { centerId: centerScope.effectiveCenterId }
                : undefined
            : { centerIds: centerScope.allowedCenterIds });
        res.json({ success: true, count: data.length, data });
    }
    catch (err) {
        next(err);
    }
});
// 5. Get Customer Registration Status
router.get('/:id/status', authenticate, async (req, res, next) => {
    try {
        const id = req.params.id;
        let customerId = (Array.isArray(id) ? id[0] : id) || '';
        if (customerId === 'me') {
            customerId = req.user.userId;
        }
        if (req.user?.actorType === 'CUSTOMER' &&
            !(await isCustomerSelfOrMember(req, customerId))) {
            res.status(403).json({
                success: false,
                error: 'Cross-customer access blocked: customer can only check their own status.',
            });
            return;
        }
        if (req.user?.actorType === 'STAFF' &&
            !hasEffectiveStaffPermission(req.user, [
                'customers:read',
                'customers:identify_manual',
                'customers:identify_face',
                'customers:identify_rfid',
            ])) {
            res.status(403).json({ success: false, error: 'Forbidden: Missing customer read permission.' });
            return;
        }
        const orgId = req.user?.role === 'SUPER_ADMIN'
            ? (req.query['organizationId'] ||
                req.query['dairyId'] ||
                req.headers['x-dairy-tenant-id'] ||
                req.headers['x-dairy-id'] ||
                req.user?.organizationId)
            : req.user?.organizationId;
        const data = await getCustomerStatusUseCase.execute(customerId, orgId);
        let assignedDairyName = null;
        if (data.organizationId) {
            const controlDb = tenantDbManager.getControlPlaneDb();
            const orgRes = await controlDb.query(`SELECT name FROM organizations WHERE id = $1 LIMIT 1;`, [data.organizationId]);
            if (orgRes.rows.length > 0 && orgRes.rows[0].name) {
                assignedDairyName = orgRes.rows[0].name;
            }
        }
        res.json({
            success: true,
            data,
            status: data.registrationStatus,
            registrationStatus: data.registrationStatus,
            reason: data.rejectionReason,
            rejectionReason: data.rejectionReason,
            assignedDairyName,
            customerCode: data.farmerCode,
            fullName: data.fullName,
        });
    }
    catch (err) {
        next(err);
    }
});
// 6. Approve Pending Customer Registration (Administrative Activation)
const handleApprove = async (req, res, next) => {
    try {
        const id = req.params.id;
        const customerId = (Array.isArray(id) ? id[0] : id) || '';
        const operatorName = req.body?.operatorName || req.user?.fullName || 'Dairy Administrator';
        const customCode = req.body?.customerCode || req.body?.farmerCode;
        const organizationId = req.user?.organizationId || req.headers['x-dairy-id'] || req.query['organizationId'];
        if (req.user?.actorType === 'STAFF' && organizationId) {
            const approveScope = await resolveStaffCenterScope(req, {
                organizationId,
                allowSuperAdmin: true,
                requiredOrgPermissions: ['customers:approve'],
                requiredCenterPermissions: ['customers:approve'],
            });
            if (!approveScope.isOrganizationWide) {
                const target = await customerRepo.findById(customerId, organizationId);
                if (target &&
                    (!target.centerId ||
                        !approveScope.allowedCenterIds.some((id) => id.toLowerCase() === target.centerId.toLowerCase()))) {
                    res.status(403).json({
                        success: false,
                        error: 'Cross-center approval blocked: Customer does not belong to your assigned center.',
                    });
                    return;
                }
            }
        }
        const data = await approveRegistrationUseCase.execute(customerId, operatorName, customCode, organizationId, req.user?.userId);
        if (organizationId) {
            try {
                realtimePublisher.broadcast({
                    eventId: `EVT-CUST-APP-${customerId}-${Date.now()}`,
                    eventType: 'CUSTOMER_UPDATED',
                    schemaVersion: 1,
                    organizationId,
                    entityId: customerId,
                    aggregateVersion: 1,
                    occurredAt: new Date().toISOString(),
                    publishedAt: new Date().toISOString(),
                    payload: {
                        customerId: data.id || customerId,
                        globalCustomerId: data.globalCustomerId || null,
                        status: data.status,
                        action: 'APPROVED',
                    },
                });
            }
            catch { }
        }
        res.json({
            success: true,
            status: data.status,
            customerCode: data.farmerCode || data.customerCode,
            farmerCode: data.farmerCode || data.customerCode,
            message: `Successfully approved farmer registration for ${data.fullName} (Assigned Code: ${data.farmerCode || data.customerCode}).`,
            data,
        });
    }
    catch (err) {
        if (err.name === 'DomainValidationError' && err.message.includes('already approved')) {
            res.status(400).json({ success: false, error: err.message });
            return;
        }
        next(err);
    }
};
router.post('/:id/approve', authenticate, authorizePermission('customers:approve'), handleApprove);
router.patch('/:id/approve', authenticate, authorizePermission('customers:approve'), handleApprove);
// 7. Reject Pending Customer Registration with Mandatory Detailed Reason
const handleReject = async (req, res, next) => {
    try {
        const id = req.params.id;
        const customerId = (Array.isArray(id) ? id[0] : id) || '';
        const reason = req.body?.reason;
        const operatorName = req.body?.operatorName || req.user?.fullName || 'Dairy Administrator';
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (req.user?.organizationId || req.headers['x-dairy-id'] || req.query['organizationId'])
            : req.user?.organizationId;
        if (req.user?.actorType === 'STAFF' && organizationId) {
            const rejectScope = await resolveStaffCenterScope(req, {
                organizationId,
                allowSuperAdmin: true,
                requiredOrgPermissions: ['customers:approve', 'customers:reject'],
                requiredCenterPermissions: ['customers:approve', 'customers:reject'],
            });
            if (!rejectScope.isOrganizationWide) {
                const target = await customerRepo.findById(customerId, organizationId);
                if (target &&
                    (!target.centerId ||
                        !rejectScope.allowedCenterIds.some((id) => id.toLowerCase() === target.centerId.toLowerCase()))) {
                    res.status(403).json({
                        success: false,
                        error: 'Cross-center rejection blocked: Customer does not belong to your assigned center.',
                    });
                    return;
                }
            }
        }
        const data = await rejectRegistrationUseCase.execute(customerId, reason, operatorName, organizationId, req.user?.userId);
        if (organizationId) {
            try {
                realtimePublisher.broadcast({
                    eventId: `EVT-CUST-REJ-${customerId}-${Date.now()}`,
                    eventType: 'CUSTOMER_UPDATED',
                    schemaVersion: 1,
                    organizationId,
                    entityId: customerId,
                    aggregateVersion: 1,
                    occurredAt: new Date().toISOString(),
                    publishedAt: new Date().toISOString(),
                    payload: {
                        customerId: data.id || customerId,
                        globalCustomerId: data.globalCustomerId || null,
                        status: data.status,
                        action: 'REJECTED',
                    },
                });
            }
            catch { }
        }
        res.json({
            success: true,
            message: 'Registration request successfully rejected with audit reason.',
            data,
        });
    }
    catch (err) {
        if (err.name === 'DomainValidationError') {
            res.status(400).json({ success: false, error: err.message });
            return;
        }
        next(err);
    }
};
router.post('/:id/reject', authenticate, authorizePermission('customers:approve', 'customers:reject'), handleReject);
router.patch('/:id/reject', authenticate, authorizePermission('customers:approve', 'customers:reject'), handleReject);
// 8. Suspend Customer
router.post('/:id/suspend', authenticate, authorizePermission('customers:update'), async (req, res, next) => {
    try {
        const id = req.params.id;
        const customerId = (Array.isArray(id) ? id[0] : id) || '';
        const reason = req.body?.reason || 'Suspended by dairy administration';
        const operatorName = req.body?.operatorName || req.user?.fullName || 'Dairy Administrator';
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (req.user?.organizationId || req.headers['x-dairy-id'])
            : req.user?.organizationId;
        const data = await suspendCustomerUseCase.execute(customerId, reason, operatorName, organizationId, req.user?.userId);
        if (organizationId) {
            try {
                realtimePublisher.broadcast({
                    eventId: `EVT-CUST-SUSP-${customerId}-${Date.now()}`,
                    eventType: 'CUSTOMER_UPDATED',
                    schemaVersion: 1,
                    organizationId,
                    entityId: customerId,
                    aggregateVersion: 1,
                    occurredAt: new Date().toISOString(),
                    publishedAt: new Date().toISOString(),
                    payload: {
                        customerId: data.id || customerId,
                        globalCustomerId: data.globalCustomerId || null,
                        status: data.status,
                        action: 'SUSPENDED',
                    },
                });
            }
            catch { }
        }
        res.json({
            success: true,
            message: `Customer ${data.fullName} (${data.farmerCode}) suspended successfully.`,
            data,
        });
    }
    catch (err) {
        if (err.name === 'DomainValidationError') {
            res.status(400).json({ success: false, error: err.message });
            return;
        }
        next(err);
    }
});
// 9. Reactivate Customer
router.post('/:id/reactivate', authenticate, authorizePermission('customers:update'), async (req, res, next) => {
    try {
        const id = req.params.id;
        const customerId = (Array.isArray(id) ? id[0] : id) || '';
        const operatorName = req.body?.operatorName || req.user?.fullName || 'Dairy Administrator';
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (req.user?.organizationId || req.headers['x-dairy-id'])
            : req.user?.organizationId;
        const data = await reactivateCustomerUseCase.execute(customerId, operatorName, organizationId, req.user?.userId);
        if (organizationId) {
            try {
                realtimePublisher.broadcast({
                    eventId: `EVT-CUST-REACT-${customerId}-${Date.now()}`,
                    eventType: 'CUSTOMER_UPDATED',
                    schemaVersion: 1,
                    organizationId,
                    entityId: customerId,
                    aggregateVersion: 1,
                    occurredAt: new Date().toISOString(),
                    publishedAt: new Date().toISOString(),
                    payload: {
                        customerId: data.id || customerId,
                        globalCustomerId: data.globalCustomerId || null,
                        status: data.status,
                        action: 'REACTIVATED',
                    },
                });
            }
            catch { }
        }
        res.json({
            success: true,
            message: `Customer ${data.fullName} (${data.farmerCode}) reactivated successfully.`,
            data,
        });
    }
    catch (err) {
        if (err.name === 'DomainValidationError') {
            res.status(400).json({ success: false, error: err.message });
            return;
        }
        next(err);
    }
});
// 10. Update Customer Profile Details
router.patch('/:id', authenticate, authorizePermission('customers:update'), async (req, res, next) => {
    try {
        // Security Gate: Generic profile updates cannot mutate bank account details
        if (req.body?.bankAccountNumber || req.body?.bankIfscCode || req.body?.bankName || req.body?.bankDetails) {
            res.status(403).json({
                success: false,
                error: 'Bank beneficiary modifications are restricted and must use the dedicated Customer App beneficiary workflow.',
            });
            return;
        }
        const id = req.params.id;
        const customerId = (Array.isArray(id) ? id[0] : id) || '';
        const { fullName, village, permittedCategories, mobileNumber } = req.body;
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (req.user?.organizationId || req.headers['x-dairy-id'])
            : req.user?.organizationId;
        const data = await updateProfileUseCase.execute(customerId, { fullName, village, permittedCategories, mobileNumber }, organizationId, req.user?.actorType === 'STAFF' ? req.user.userId : undefined);
        res.json({
            success: true,
            message: 'Customer profile updated successfully.',
            data,
        });
    }
    catch (err) {
        if (err.name === 'DomainValidationError') {
            res.status(400).json({ success: false, error: err.message });
            return;
        }
        next(err);
    }
});
// 11. Soft Delete Customer (with biometric erasure, consent/RFID revocation, device revocation & ledger preservation)
const handleSoftDeleteCustomer = async (req, res, next) => {
    try {
        const id = req.params.id;
        const customerId = (Array.isArray(id) ? id[0] : id) || '';
        const reason = req.body?.reason || 'Soft-deleted by administrator';
        const customer = await customerRepo.findById(customerId, req.user?.organizationId);
        if (!customer) {
            res.status(404).json({ success: false, error: 'Customer not found' });
            return;
        }
        if (req.user?.organizationId && customer.organizationId !== req.user.organizationId && req.user.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy modification blocked' });
            return;
        }
        const centerScope = req.user?.actorType === 'STAFF'
            ? await resolveStaffCenterScope(req, {
                organizationId: customer.organizationId,
                allowSuperAdmin: true,
            })
            : { isOrganizationWide: true, allowedCenterIds: [] };
        const result = await accountDeletionService.executeCustomerSoftDeletionInTenant({
            customerId,
            organizationId: customer.organizationId,
            actorUserId: req.user.userId,
            actorRole: req.user.role,
            actorCenterIds: centerScope.allowedCenterIds,
            isOrgWideActor: centerScope.isOrganizationWide,
            reason,
            scope: 'FULL_ACCOUNT',
            ipAddress: req.ip,
        });
        res.json({
            success: true,
            message: 'Customer account marked as soft-deleted in audit records.',
            data: result,
        });
    }
    catch (err) {
        next(err);
    }
};
router.post('/:id/soft-delete', authenticate, authorizePermission('customers:delete', 'customers:update'), handleSoftDeleteCustomer);
router.delete('/:id', authenticate, authorizePermission('customers:delete', 'customers:update'), handleSoftDeleteCustomer);
// 12. Restore Soft Deleted Customer
router.post('/:id/restore', authenticate, authorizePermission('customers:update'), async (req, res, next) => {
    try {
        const id = req.params.id;
        const customerId = (Array.isArray(id) ? id[0] : id) || '';
        const customer = await customerRepo.findById(customerId, req.user?.organizationId, true);
        if (!customer) {
            res.status(404).json({ success: false, error: 'Customer not found' });
            return;
        }
        if (req.user?.organizationId && customer.organizationId !== req.user.organizationId && req.user.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy modification blocked' });
            return;
        }
        const tenantDb = await tenantDbManager.getStrictTenantDb(customer.organizationId);
        await tenantDb.query(`UPDATE customers SET is_deleted = FALSE, deletion_reason = NULL, updated_at = NOW() WHERE id = $1 AND organization_id = $2;`, [customerId, customer.organizationId]);
        res.json({ success: true, message: 'Customer account successfully restored to active status.' });
    }
    catch (err) {
        next(err);
    }
});
// 10. Update Biometric Face Enrollment (128-dim vector) & RFID Assignment
const handleBiometricsUpdate = async (req, res, next) => {
    try {
        const rawId = req.params.id;
        const explicitParamId = Boolean(rawId && rawId !== 'me' && rawId !== 'null' && rawId !== 'undefined');
        const bodyOrQueryCustomerId = (req.body?.customerId || req.query?.['customerId'] || '').trim();
        const explicitBodyOrQueryId = Boolean(bodyOrQueryCustomerId &&
            bodyOrQueryCustomerId !== 'me' &&
            bodyOrQueryCustomerId !== 'null' &&
            bodyOrQueryCustomerId !== 'undefined');
        const isExplicitId = explicitParamId || explicitBodyOrQueryId;
        let customerId = (Array.isArray(rawId) ? rawId[0] : rawId) || '';
        if (!customerId ||
            customerId === 'me' ||
            customerId === 'null' ||
            customerId === 'undefined') {
            customerId =
                bodyOrQueryCustomerId ||
                    req.user?.userId ||
                    req.user?.globalCustomerId ||
                    '';
        }
        if (!req.user) {
            res.status(401).json({
                success: false,
                error: {
                    code: 'UNAUTHORIZED',
                    message: 'Authentication is required to update biometrics.',
                },
            });
            return;
        }
        if (req.user.actorType === 'STAFF' &&
            !hasPermission(req.user.role, 'biometrics:manage') &&
            !hasPermission(req.user.role, 'customers:update') &&
            req.user.role !== 'SUPER_ADMIN') {
            res.status(403).json({
                success: false,
                error: 'Forbidden: Staff role lacks permission to modify customer biometrics.',
            });
            return;
        }
        const { embedding, modelVersion, rfidCardUid, cardUid } = req.body;
        const targetUid = rfidCardUid || cardUid;
        const headerOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.headers['x-organization-id'];
        const requestedOrgId = req.body?.organizationId ||
            req.body?.dairyId ||
            req.query?.['organizationId'] ||
            headerOrgId;
        const orgId = req.user?.organizationId || requestedOrgId;
        if (isExplicitId &&
            req.user?.role === 'FARMER_CUSTOMER' &&
            customerId !== req.user.userId &&
            (!req.user.globalCustomerId || customerId !== req.user.globalCustomerId)) {
            res.status(403).json({
                success: false,
                error: 'Cross-customer modification blocked: customer can only update their own biometrics.',
            });
            return;
        }
        // Resolve canonical customer record strictly in tenant DB context
        let customer = await customerRepo.findById(customerId, orgId);
        // Fallback lookup only allowed when caller did not target an explicit customer ID
        if (!isExplicitId) {
            if (!customer && req.user?.globalCustomerId && req.user.globalCustomerId !== customerId) {
                customer = await customerRepo.findById(req.user.globalCustomerId, orgId);
            }
            if (!customer && req.user?.userId && req.user.userId !== customerId && !req.user.userId.startsWith('unregistered:')) {
                customer = await customerRepo.findById(req.user.userId, orgId);
            }
            const cleanPhone = req.user?.mobileNumber ||
                req.user?.phoneNumber ||
                (req.user?.userId?.startsWith('unregistered:') ? req.user.userId.replace('unregistered:', '') : null) ||
                req.body?.phone ||
                req.body?.mobileNumber;
            if (!customer && cleanPhone && orgId) {
                customer = await customerRepo.findByPhone(cleanPhone, orgId);
            }
        }
        if (!customer) {
            // If customer was explicitly requested but not in this orgId, check central registry to distinguish 403 vs 404
            const customerInAnyDairy = isExplicitId ? await customerRepo.findById(customerId) : null;
            if (customerInAnyDairy && orgId && customerInAnyDairy.organizationId !== orgId) {
                res.status(403).json({
                    success: false,
                    error: 'Cross-dairy modification blocked: Customer belongs to a different dairy organization.',
                });
                return;
            }
            throw new CustomerNotFoundError(customerId || 'Customer');
        }
        // Role-based access control and tenant isolation
        if (req.user?.role === 'FARMER_CUSTOMER' &&
            req.user.userId !== customer.id &&
            req.user.userId !== customer.globalCustomerId &&
            (!req.user.globalCustomerId || req.user.globalCustomerId !== customer.globalCustomerId)) {
            res.status(403).json({
                success: false,
                error: 'Cross-customer modification blocked: customer can only update their own biometrics.',
            });
            return;
        }
        if (req.user?.role === 'GUEST_FARMER' &&
            req.user.globalCustomerId &&
            customer.globalCustomerId &&
            req.user.globalCustomerId !== customer.globalCustomerId) {
            res.status(403).json({
                success: false,
                error: 'Cross-customer modification blocked: guest farmer can only update their own biometrics.',
            });
            return;
        }
        if (req.user?.organizationId &&
            customer.organizationId !== req.user.organizationId &&
            req.user.role !== 'SUPER_ADMIN') {
            res.status(403).json({
                success: false,
                error: 'Cross-dairy modification blocked: Customer does not belong to authorized dairy.',
            });
            return;
        }
        if (requestedOrgId &&
            requestedOrgId !== customer.organizationId &&
            req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({
                success: false,
                error: 'Cross-dairy modification blocked: Customer does not belong to requested dairy organization.',
            });
            return;
        }
        const bioHeaderIdemKey = req.headers['x-idempotency-key'];
        const rawBioIdemKey = typeof bioHeaderIdemKey === 'string' && bioHeaderIdemKey.trim().length > 0
            ? bioHeaderIdemKey.trim()
            : typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim().length > 0
                ? req.body.idempotencyKey.trim()
                : '';
        const bioIdemScopeKey = rawBioIdemKey
            ? `bio:${req.user?.userId || customer.id}:${customer.organizationId}:${customer.id}:${rawBioIdemKey}`
            : '';
        if (bioIdemScopeKey) {
            const cached = biometricUpdateIdempotencyStore.getCached(bioIdemScopeKey);
            if (cached) {
                res.status(cached.status).json({ ...cached.body, idempotentReplay: true });
                return;
            }
            const inFlight = biometricUpdateIdempotencyStore.getInFlight(bioIdemScopeKey);
            if (inFlight) {
                const result = await inFlight;
                res.status(result.status).json({ ...result.body, idempotentReplay: true });
                return;
            }
        }
        const executeBiometricUpdate = async () => {
            if (targetUid) {
                await customerRepo.assignRfidCard(customer.id, targetUid, customer.organizationId);
            }
            let data = { success: true };
            if (embedding && Array.isArray(embedding)) {
                const rawConfidence = typeof req.body?.confidence === 'number'
                    ? req.body.confidence
                    : typeof req.body?.qualityScore === 'number'
                        ? req.body.qualityScore
                        : typeof req.body?.faceTemplate?.confidence === 'number'
                            ? req.body.faceTemplate.confidence
                            : undefined;
                data = await updateBiometricsUseCase.execute({
                    customerId: customer.id,
                    organizationId: customer.organizationId,
                    embedding,
                    modelVersion,
                    qualityScore: rawConfidence,
                    deviceId: typeof req.body?.deviceId === 'string' && req.body.deviceId.trim()
                        ? req.body.deviceId.trim()
                        : typeof req.headers['x-device-id'] === 'string' && req.headers['x-device-id'].trim()
                            ? req.headers['x-device-id'].trim()
                            : undefined,
                    authorizedBy: req.user?.actorType === 'STAFF' ? req.user.userId : undefined,
                });
            }
            const effectiveCustomerId = data?.customerId || customer.id;
            const updatedCustomer = await customerRepo.findById(effectiveCustomerId, customer.organizationId).catch(() => null);
            return {
                status: 200,
                body: {
                    success: true,
                    isBiometricEnrolled: Boolean(updatedCustomer?.isBiometricEnrolled ?? true),
                    message: 'Biometrics and identification credentials updated successfully.',
                    data: updatedCustomer ? updatedCustomer.toJSON() : (data || { id: effectiveCustomerId }),
                    customerId: effectiveCustomerId,
                    status: 'ENROLLED',
                    rfidCardUid: targetUid || updatedCustomer?.rfidCardUid,
                    biometricStatus: {
                        isEnrolled: Boolean(updatedCustomer?.isBiometricEnrolled ?? true),
                        status: 'ENROLLED',
                        version: modelVersion || 'sface_int8_2021dec',
                        enrolledAt: data?.enrolledAt || new Date().toISOString(),
                    },
                },
            };
        };
        const bioPromise = executeBiometricUpdate();
        if (bioIdemScopeKey) {
            biometricUpdateIdempotencyStore.setInFlight(bioIdemScopeKey, bioPromise);
        }
        try {
            const result = await bioPromise;
            if (bioIdemScopeKey) {
                biometricUpdateIdempotencyStore.setCached(bioIdemScopeKey, result);
            }
            res.status(result.status).json(result.body);
        }
        finally {
            if (bioIdemScopeKey) {
                biometricUpdateIdempotencyStore.clearInFlight(bioIdemScopeKey);
            }
        }
    }
    catch (err) {
        next(err);
    }
};
// 10.1 Biometrics routes without :id (resolved via token claims / body)
router.post('/biometrics/update', authenticate, handleBiometricsUpdate);
router.put('/biometrics/update', authenticate, handleBiometricsUpdate);
router.patch('/biometrics/update', authenticate, handleBiometricsUpdate);
router.post('/biometrics', authenticate, handleBiometricsUpdate);
router.put('/biometrics', authenticate, handleBiometricsUpdate);
router.patch('/biometrics', authenticate, handleBiometricsUpdate);
// 10.2 Biometrics routes with explicit "me" alias
router.post('/me/biometrics/update', authenticate, handleBiometricsUpdate);
router.put('/me/biometrics/update', authenticate, handleBiometricsUpdate);
router.patch('/me/biometrics/update', authenticate, handleBiometricsUpdate);
router.post('/me/biometrics', authenticate, handleBiometricsUpdate);
router.put('/me/biometrics', authenticate, handleBiometricsUpdate);
router.patch('/me/biometrics', authenticate, handleBiometricsUpdate);
// 10.3 Parameterized :id routes
router.put('/:id/biometrics/update', authenticate, handleBiometricsUpdate);
router.post('/:id/biometrics/update', authenticate, handleBiometricsUpdate);
router.patch('/:id/biometrics/update', authenticate, handleBiometricsUpdate);
router.patch('/:id/biometrics', authenticate, handleBiometricsUpdate);
router.post('/:id/biometrics', authenticate, handleBiometricsUpdate);
router.put('/:id/biometrics', authenticate, handleBiometricsUpdate);
// 10.4 Paginated Authoritative Offline Customer Directory Sync + Tombstones
router.get('/directory-sync', authenticate, authorizePermission('customers:read', 'customers:identify_face', 'customers:identify_rfid', 'customers:identify_manual'), async (req, res, next) => {
    try {
        let organizationId = req.user.organizationId;
        const queryOrgId = req.query['organizationId'];
        const headerOrgId = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'];
        if (req.user?.role !== 'SUPER_ADMIN') {
            if ((queryOrgId && queryOrgId !== organizationId) || (headerOrgId && headerOrgId !== organizationId)) {
                res.status(403).json({
                    success: false,
                    error: 'Cross-dairy customer directory sync blocked.',
                });
                return;
            }
        }
        else {
            organizationId = queryOrgId || headerOrgId || organizationId;
        }
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'organizationId is required.' });
            return;
        }
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const requestedCenterId = req.query['centerId'];
        const requestedAll = String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
            String(req.query['scope'] || '').toUpperCase() === 'ALL';
        const syncScope = await resolveStaffCenterScope(req, {
            organizationId,
            db: tenantDb,
            requestedCenterId,
            requestedAll,
            allowSuperAdmin: true,
        });
        const effectiveCenterId = syncScope.effectiveCenterId || undefined;
        const limit = Math.min(500, Math.max(1, Number(req.query['limit'] || 250)));
        const offset = Math.max(0, Number(req.query['offset'] || 0));
        const sinceRaw = typeof req.query['since'] === 'string' ? req.query['since'].trim() : '';
        const paged = await customerRepo.listPaginatedCustomers({
            organizationId,
            centerId: effectiveCenterId,
            centerIds: syncScope.isOrganizationWide ? undefined : syncScope.allowedCenterIds,
            limit,
            offset,
            includeSoftDeleted: false,
        });
        const tombstoneParams = [organizationId];
        let tombstoneWhere = `
        organization_id = $1
        AND (
          is_deleted = TRUE
          OR status IN ('SUSPENDED', 'SOFT_DELETED', 'INACTIVE')
          OR registration_status IN ('REJECTED')
        )
      `;
        if (!syncScope.isOrganizationWide) {
            tombstoneWhere += ` AND ${buildSqlInClause('primary_center_id', syncScope.allowedCenterIds, tombstoneParams)}`;
        }
        else if (effectiveCenterId) {
            tombstoneParams.push(effectiveCenterId);
            tombstoneWhere += ` AND primary_center_id = $${tombstoneParams.length}`;
        }
        if (sinceRaw && !Number.isNaN(Date.parse(sinceRaw))) {
            tombstoneWhere += ` AND updated_at >= $${tombstoneParams.length + 1}::timestamptz`;
            tombstoneParams.push(sinceRaw);
        }
        const tombRes = offset === 0
            ? await tenantDb.query(`SELECT id, primary_center_id, farmer_code, status, registration_status, is_deleted, deleted_at, updated_at
               FROM customers
               WHERE ${tombstoneWhere}
               ORDER BY updated_at DESC
               LIMIT 1000;`, tombstoneParams)
            : { rows: [] };
        const serverTimeCtx = await getAuthoritativeServerTimeContext({
            organizationId,
            centerId: effectiveCenterId,
        }).catch(() => null);
        const serverVersionRes = await tenantDb.query(`SELECT COALESCE(MAX(updated_at), NOW())::timestamptz AS latest_updated_at FROM customers WHERE organization_id = $1;`, [organizationId]);
        const serverVersion = serverVersionRes.rows[0]?.latest_updated_at?.toISOString?.() || new Date().toISOString();
        res.json({
            success: true,
            organizationId,
            centerId: effectiveCenterId || null,
            serverVersion,
            serverTime: serverTimeCtx?.serverTime || new Date().toISOString(),
            total: paged.total,
            limit: paged.limit,
            offset: paged.offset,
            hasMore: paged.hasMore,
            nextOffset: paged.nextOffset,
            customers: paged.items.map((c) => c.toJSON()),
            tombstones: tombRes.rows.map((r) => ({
                customerId: r.id,
                farmerCode: r.farmer_code,
                reason: r.is_deleted
                    ? 'DELETED'
                    : r.status === 'SUSPENDED'
                        ? 'SUSPENDED'
                        : r.registration_status === 'REJECTED'
                            ? 'REVOKED'
                            : effectiveCenterId && r.primary_center_id !== effectiveCenterId
                                ? 'REASSIGNED_CENTER'
                                : 'REVOKED',
                updatedAt: r.deleted_at?.toISOString?.() || r.updated_at?.toISOString?.() || new Date().toISOString(),
            })),
        });
    }
    catch (err) {
        next(err);
    }
});
// 10.5 Idempotent Offline Provisional Customer Reconciliation
router.post('/reconcile-provisional', authenticate, requirePermission('customers:register_provisional', 'customers:reconcile', 'customers:approve', 'collections:intake', 'customers:create', 'collections:create_milk_intake'), async (req, res, next) => {
    try {
        const parsed = ProvisionalCustomerReconcileSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({
                success: false,
                code: 'VALIDATION_ERROR',
                error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
            });
            return;
        }
        const payload = parsed.data;
        const organizationId = req.user.organizationId || payload.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy organizationId context is required.' });
            return;
        }
        if (payload.organizationId && payload.organizationId !== organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy provisional customer reconciliation blocked.' });
            return;
        }
        if (req.user?.centerId &&
            payload.centerId !== req.user.centerId &&
            req.user.role !== 'SUPER_ADMIN' &&
            req.user.role !== 'PRIMARY_DAIRY_ADMIN' &&
            req.user.role !== 'DAIRY_ADMIN') {
            res.status(403).json({
                success: false,
                error: 'Cross-center provisional customer reconciliation blocked.',
            });
            return;
        }
        const outcome = await reconcileProvisionalCustomerUseCase.execute({
            ...payload,
            organizationId,
            actorId: req.user?.userId,
        });
        const statusCode = outcome.reconciliationStatus === 'CONFLICT_REVIEW_REQUIRED'
            ? 409
            : outcome.reconciliationStatus === 'CREATED_NEW' && !outcome.idempotentReplay
                ? 201
                : 200;
        res.status(statusCode).json({
            success: outcome.reconciliationStatus !== 'CONFLICT_REVIEW_REQUIRED',
            data: outcome,
        });
    }
    catch (err) {
        next(err);
    }
});
router.get('/reconciliations/conflicts', authenticate, requirePermission('customers:read', 'customers:reconcile', 'customers:approve', 'customers:update', 'customers:create'), async (req, res, next) => {
    try {
        const organizationId = req.user.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'organizationId is required.' });
            return;
        }
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const requestedAll = String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
            String(req.query['scope'] || '').toUpperCase() === 'ALL';
        const conflictScope = await resolveStaffCenterScope(req, {
            organizationId,
            db: tenantDb,
            requestedCenterId: req.query['centerId'],
            requestedAll,
            allowSuperAdmin: true,
        });
        const statusFilter = req.query['status'] || 'CONFLICT_REVIEW_REQUIRED';
        const params = [organizationId, statusFilter];
        let sql = `
        SELECT id, center_id, provisional_client_uuid, resolved_customer_id, reconciliation_status,
               normalized_mobile_number, conflict_reason, submitted_payload, idempotency_key,
               device_id, operator_id, created_at, reconciled_at
        FROM customer_offline_reconciliations
        WHERE organization_id = $1 AND reconciliation_status = $2
      `;
        if (!conflictScope.isOrganizationWide) {
            sql += ` AND ${buildSqlInClause('center_id', conflictScope.allowedCenterIds, params)}`;
        }
        else if (conflictScope.effectiveCenterId) {
            sql += ` AND center_id = $${params.length + 1}`;
            params.push(conflictScope.effectiveCenterId);
        }
        sql += ` ORDER BY created_at DESC LIMIT 200;`;
        const result = await tenantDb.query(sql, params);
        res.json({ success: true, count: result.rows.length, data: result.rows });
    }
    catch (err) {
        next(err);
    }
});
router.post('/reconciliations/:id/resolve', authenticate, requirePermission('customers:update', 'customers:approve'), async (req, res, next) => {
    try {
        const organizationId = req.user.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'organizationId is required.' });
            return;
        }
        const recId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
        const { resolvedCustomerId } = req.body || {};
        if (!resolvedCustomerId || !UUID_REGEX.test(String(resolvedCustomerId))) {
            res.status(400).json({ success: false, error: 'Valid resolvedCustomerId UUID is required.' });
            return;
        }
        const targetCustomer = await customerRepo.findById(resolvedCustomerId, organizationId);
        if (!targetCustomer || targetCustomer.organizationId !== organizationId) {
            res.status(404).json({ success: false, error: 'Target canonical customer not found in this dairy.' });
            return;
        }
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const upd = await tenantDb.query(`UPDATE customer_offline_reconciliations
         SET resolved_customer_id = $1,
             reconciliation_status = 'RECONCILED_EXISTING',
             conflict_reason = NULL,
             reconciled_at = NOW()
         WHERE id = $2 AND organization_id = $3
         RETURNING *;`, [resolvedCustomerId, recId, organizationId]);
        if (upd.rows.length === 0) {
            res.status(404).json({ success: false, error: 'Offline reconciliation record not found.' });
            return;
        }
        res.json({
            success: true,
            data: {
                ...upd.rows[0],
                customer: targetCustomer.toJSON(),
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 11. Get Customer By ID
router.get('/:id', authenticate, async (req, res, next) => {
    try {
        const id = req.params.id;
        let customerId = (Array.isArray(id) ? id[0] : id) || '';
        // If "me" is requested, resolve from authenticated user context
        if (customerId === 'me' || !customerId) {
            customerId = req.user?.userId || '';
            if (!customerId) {
                res.status(401).json({ success: false, error: 'Unauthorized: missing authentication context' });
                return;
            }
        }
        if (customerId.startsWith('unregistered:')) {
            const cleanPhone = customerId.replace('unregistered:', '');
            const cust = await customerRepo.findByPhone(cleanPhone, req.user?.organizationId);
            if (cust) {
                customerId = cust.id;
            }
        }
        // Farmer customer / guest can only view their own profile
        if ((req.user?.actorType === 'CUSTOMER' || req.user?.role === 'FARMER_CUSTOMER' || req.user?.role === 'GUEST_FARMER') &&
            !(await isCustomerSelfOrMember(req, customerId))) {
            res.status(403).json({
                success: false,
                error: 'Cross-customer access blocked: customer can only access their own profile.',
            });
            return;
        }
        if (req.user?.actorType === 'STAFF' &&
            !hasEffectiveStaffPermission(req.user, [
                'customers:read',
                'customers:identify_manual',
                'customers:identify_face',
                'customers:identify_rfid',
            ])) {
            res.status(403).json({ success: false, error: 'Forbidden: Role lacks customer read permission.' });
            return;
        }
        const data = await getCustomerByIdUseCase.execute(customerId, req.user?.organizationId);
        // Multi-dairy isolation check
        if (req.user?.organizationId && data.organizationId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({
                success: false,
                error: 'Cross-dairy access blocked: Customer does not belong to authorized dairy.',
            });
            return;
        }
        // Center-level isolation check for staff callers
        if (req.user?.actorType === 'STAFF') {
            const detailScope = await resolveStaffCenterScope(req, {
                organizationId: req.user.organizationId || data.organizationId,
                allowSuperAdmin: true,
            });
            if (!detailScope.isOrganizationWide &&
                (!data.centerId ||
                    !detailScope.allowedCenterIds.some((id) => id.toLowerCase() === String(data.centerId).toLowerCase()))) {
                res.status(403).json({
                    success: false,
                    error: 'Cross-center access blocked: Customer does not belong to your assigned center.',
                });
                return;
            }
        }
        // Safely mask bank account number in general response without slicing encrypted ciphertext
        const maskedData = { ...data };
        if (maskedData.bankDetails && maskedData.bankDetails.accountNumber) {
            const safeMask = resolveBeneficiaryBankMask({
                storedMask: maskedData.bankDetails.accountNumberMask,
                storedAccount: String(maskedData.bankDetails.accountNumber),
                allowDecryptFallback: true,
            }) || 'XXXX';
            maskedData.bankDetails = {
                ...maskedData.bankDetails,
                accountNumberMask: safeMask,
                accountNumber: safeMask,
            };
        }
        // Map dairy details for customer mobile app schema compatibility
        maskedData.dairyId = maskedData.organizationId;
        maskedData.milkSupplyType = Array.isArray(maskedData.categories)
            ? (maskedData.categories.includes('COW') && maskedData.categories.includes('BUFFALO') ? 'BOTH' : (maskedData.categories[0] || 'COW'))
            : (maskedData.category || 'COW');
        maskedData.isBiometricEnrolled = Boolean(maskedData.faceTemplateEnrolled);
        maskedData.biometricStatus = {
            isEnrolled: Boolean(maskedData.faceTemplateEnrolled),
            status: maskedData.faceTemplateEnrolled ? 'ENROLLED' : (maskedData.faceEnrollmentStatus || 'NOT_ENROLLED'),
            version: 'sface_int8_2021dec',
        };
        if (maskedData.organizationId) {
            const controlDb = tenantDbManager.getControlPlaneDb();
            const orgRes = await controlDb.query('SELECT name, code FROM organizations WHERE id = $1 LIMIT 1;', [maskedData.organizationId]);
            if (orgRes.rows.length > 0) {
                maskedData.dairyName = orgRes.rows[0].name || maskedData.dairyName || null;
                maskedData.dairyCode = orgRes.rows[0].code || maskedData.dairyCode || null;
            }
        }
        maskedData.dairyName = maskedData.dairyName || null;
        maskedData.dairyCode = maskedData.dairyCode || null;
        maskedData.membershipStatus = maskedData.registrationStatus || (maskedData.status === 'ACTIVE' ? 'APPROVED' : 'PENDING_APPROVAL');
        maskedData.actorType = 'CUSTOMER';
        maskedData.role = 'FARMER_CUSTOMER';
        maskedData.permissions =
            maskedData.membershipStatus === 'APPROVED' && String(maskedData.status || '').toUpperCase() === 'ACTIVE'
                ? getDefaultPermissionsForRole('FARMER_CUSTOMER')
                : [];
        res.json({ success: true, data: maskedData, ...maskedData });
    }
    catch (err) {
        next(err);
    }
});
// 2.0 Verified Account & Biometric Deletion Queue / Execution / SLA Escalation (mounted strictly before /:id)
router.post('/deletion-requests/self', authenticate, async (req, res, next) => {
    try {
        if (!req.user?.userId) {
            res.status(401).json({ success: false, error: 'Authentication required' });
            return;
        }
        const actorType = req.user.actorType === 'CUSTOMER' ? 'CUSTOMER' : 'STAFF';
        const data = await accountDeletionService.submitAuthenticatedDeletionRequest({
            userId: req.user.userId,
            actorType,
            organizationId: req.user.organizationId || null,
            phoneNumber: req.user.phoneNumber || null,
            scope: typeof req.body?.scope === 'string' ? req.body.scope : 'FULL_ACCOUNT',
            reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
            ipAddress: req.ip,
        });
        res.status(data.publicSummary.isDuplicate ? 200 : 201).json({
            success: true,
            data: data.publicSummary,
            referenceCode: data.referenceCode,
            linkedTenantsCount: data.linkedTenantsCount,
        });
    }
    catch (err) {
        next(err);
    }
});
router.get('/deletion-requests', authenticate, authorizePermission('customers:delete'), async (req, res, next) => {
    try {
        const organizationId = req.user?.organizationId || null;
        const isPlatform = ['SUPER_ADMIN', 'PLATFORM_OPERATOR'].includes(String(req.user?.role || '').toUpperCase());
        const centerScope = !isPlatform && organizationId
            ? await resolveStaffCenterScope(req, { organizationId, allowSuperAdmin: true })
            : { isOrganizationWide: true, allowedCenterIds: [] };
        const items = await accountDeletionService.listDeletionRequestsForActor({
            actorRole: req.user.role,
            actorOrganizationId: organizationId,
            actorCenterIds: centerScope.allowedCenterIds,
            isOrgWideActor: centerScope.isOrganizationWide,
            statusFilter: typeof req.query['status'] === 'string' ? req.query['status'] : undefined,
        });
        res.json({ success: true, data: items });
    }
    catch (err) {
        next(err);
    }
});
router.post('/deletion-requests/evaluate-overdue', authenticate, authorizePermission('customers:delete'), async (req, res, next) => {
    try {
        const result = await accountDeletionService.evaluateOverdueDeletionRequests({
            actorRole: req.user.role,
            actorUserId: req.user.userId,
            actorOrganizationId: req.user?.organizationId || null,
        });
        res.json({ success: true, data: result });
    }
    catch (err) {
        next(err);
    }
});
router.get('/deletion-requests/:requestId', authenticate, authorizePermission('customers:delete'), async (req, res, next) => {
    try {
        const requestId = (Array.isArray(req.params.requestId) ? req.params.requestId[0] : req.params.requestId) || '';
        if (!UUID_REGEX.test(requestId)) {
            res.status(400).json({ success: false, error: 'Valid deletion request UUID is required.' });
            return;
        }
        const organizationId = req.user?.organizationId || null;
        const isPlatform = ['SUPER_ADMIN', 'PLATFORM_OPERATOR'].includes(String(req.user?.role || '').toUpperCase());
        const centerScope = !isPlatform && organizationId
            ? await resolveStaffCenterScope(req, { organizationId, allowSuperAdmin: true })
            : { isOrganizationWide: true, allowedCenterIds: [] };
        const detail = await accountDeletionService.getDeletionRequestDetailForActor({
            requestId,
            actorRole: req.user.role,
            actorOrganizationId: organizationId,
            actorCenterIds: centerScope.allowedCenterIds,
            isOrgWideActor: centerScope.isOrganizationWide,
        });
        res.json({ success: true, data: detail });
    }
    catch (err) {
        next(err);
    }
});
router.post('/deletion-requests/:requestId/complete', authenticate, authorizePermission('customers:delete'), async (req, res, next) => {
    try {
        const requestId = (Array.isArray(req.params.requestId) ? req.params.requestId[0] : req.params.requestId) || '';
        if (!UUID_REGEX.test(requestId)) {
            res.status(400).json({ success: false, error: 'Valid deletion request UUID is required.' });
            return;
        }
        const organizationId = req.user?.organizationId || null;
        const isPlatform = ['SUPER_ADMIN', 'PLATFORM_OPERATOR'].includes(String(req.user?.role || '').toUpperCase());
        const centerScope = !isPlatform && organizationId
            ? await resolveStaffCenterScope(req, { organizationId, allowSuperAdmin: true })
            : { isOrganizationWide: true, allowedCenterIds: [] };
        const result = await accountDeletionService.completeDeletionRequest({
            requestId,
            actorUserId: req.user.userId,
            actorRole: req.user.role,
            actorOrganizationId: organizationId,
            actorCenterIds: centerScope.allowedCenterIds,
            isOrgWideActor: centerScope.isOrganizationWide,
            completionNotes: typeof req.body?.notes === 'string' ? req.body.notes : undefined,
            ipAddress: req.ip,
            simulateTransientFailure: Boolean(req.body?.simulateTransientFailure),
        });
        res.json({ success: true, data: result });
    }
    catch (err) {
        next(err);
    }
});
// 12. Update Bank Beneficiary Details (Customer App & Dairy Admin)
router.put('/:id/bank-details', authenticate, async (req, res, next) => {
    try {
        const rawId = req.params.id;
        let customerId = (Array.isArray(rawId) ? rawId[0] : rawId) || '';
        if (customerId === 'me' || !customerId) {
            customerId = req.user?.userId || '';
        }
        if (req.user?.role === 'FARMER_CUSTOMER' && customerId !== req.user.userId) {
            res.status(403).json({
                success: false,
                error: 'Cross-customer access blocked: customer can only update their own bank details.',
            });
            return;
        }
        const { bankName, accountNumber, ifscCode, accountHolderName } = req.body;
        if (!bankName || !accountNumber || !ifscCode) {
            res.status(400).json({
                success: false,
                error: 'bankName, accountNumber, and ifscCode are mandatory fields.',
            });
            return;
        }
        const cleanAcc = String(accountNumber).trim();
        const cleanIfsc = String(ifscCode).trim().toUpperCase();
        if (cleanAcc.length < 6 || cleanAcc.length > 30) {
            res.status(400).json({
                success: false,
                error: 'Invalid bank account number length (must be between 6 and 30 characters).',
            });
            return;
        }
        if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
            res.status(400).json({
                success: false,
                error: 'Invalid IFSC code format (expected 11 alphanumeric characters, e.g., SBIN0001234).',
            });
            return;
        }
        // Enforce actor & tenant authorization on bank details mutation (DF-015)
        if (req.user?.actorType === 'STAFF' &&
            !hasPermission(req.user.role, 'customers:update') &&
            req.user.role !== 'SUPER_ADMIN') {
            res.status(403).json({
                success: false,
                error: 'Forbidden: Staff role lacks permission to update customer bank details.',
            });
            return;
        }
        // Resolve tenant client with strict tenant isolation
        const customer = await getCustomerByIdUseCase.execute(customerId, req.user?.organizationId);
        if (req.user?.organizationId &&
            customer.organizationId !== req.user.organizationId &&
            req.user.role !== 'SUPER_ADMIN') {
            res.status(403).json({
                success: false,
                error: 'Cross-dairy modification blocked: Customer belongs to a different dairy organization.',
            });
            return;
        }
        const orgId = customer.organizationId || req.user?.organizationId;
        if (!orgId) {
            res.status(400).json({ success: false, error: 'Dairy organization context is required.' });
            return;
        }
        const client = await tenantDbManager.getStrictTenantDb(orgId);
        const holder = accountHolderName || customer.fullName;
        const encryptedAcc = encryptBeneficiaryBankAccount(cleanAcc, holder);
        await client.query(`UPDATE customers 
       SET bank_name = $1, 
           bank_account_number = $2, 
           bank_account_mask = $3,
           bank_ifsc_code = $4, 
           bank_account_holder_name = $5,
           updated_at = NOW()
       WHERE id = $6 AND organization_id = $7;`, [bankName, encryptedAcc.encryptedAccount, encryptedAcc.mask, cleanIfsc, holder, customerId, orgId]);
        res.json({
            success: true,
            message: 'Bank beneficiary details updated successfully.',
            data: {
                bankName,
                accountNumberMask: encryptedAcc.mask,
                ifscCode: cleanIfsc,
                accountHolderName: holder,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
export const customerRoutes = router;
//# sourceMappingURL=customers.routes.js.map