import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { db } from '../../infrastructure/database/PostgresPool.js';
import { buyerMembershipRepository, } from '../../infrastructure/repositories/PostgresBuyerMembershipRepository.js';
import { BadRequestError, ForbiddenError, NotFoundError, } from '../../shared/errors/app-error.js';
const router = Router();
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CreateBuyerSchema = z.object({
    fullName: z.string().trim().min(2, 'Full Name must be at least 2 characters.').max(150),
    mobileNumber: z
        .string()
        .trim()
        .refine((val) => {
        const digits = val.replace(/\D/g, '');
        const ten = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
        return /^[6-9]\d{9}$/.test(ten);
    }, 'Must be a valid 10-digit Indian mobile number starting with 6-9.'),
});
const StatusReasonSchema = z.object({
    reason: z.string().trim().max(250).optional(),
});
function maskMobileNumber(raw) {
    const digits = String(raw || '').replace(/\D/g, '');
    if (digits.length < 4)
        return '******';
    return `+91 ******${digits.slice(-4)}`;
}
function serializeBuyerDto(record) {
    return {
        id: record.id,
        buyerMembershipId: record.id,
        globalCustomerId: record.globalCustomerId,
        organizationId: record.organizationId,
        dairyName: record.dairyName,
        dairyCode: record.dairyCode,
        displayName: record.displayName,
        fullName: record.displayName,
        maskedMobile: maskMobileNumber(record.phoneNumber),
        role: 'MILK_BUYER',
        membershipStatus: record.membershipStatus,
        status: record.membershipStatus,
        statusReason: record.statusReason,
        phoneVerified: Boolean(record.phoneVerifiedAt),
        createdBy: record.createdBy,
        revokedAt: record.revokedAt,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
    };
}
/**
 * Shared guard for Dairy Admin Buyer Management endpoints:
 * - Strictly requires authenticated STAFF actor within an active dairy organization.
 * - Rejects client-supplied organizationId/dairyId mismatches (never overrides session org).
 * - Rejects platform roles and customer/buyer roles.
 */
async function enforceDairyAdminBuyerScope(req, _res, next) {
    try {
        if (!req.user || req.user.actorType !== 'STAFF') {
            throw new ForbiddenError('Only authorized Dairy staff may manage Milk Buyers.', 'STAFF_ROLE_REQUIRED');
        }
        const roleUpper = String(req.user.role || '').trim().toUpperCase();
        if (roleUpper === 'SUPER_ADMIN' || roleUpper === 'PLATFORM_OPERATOR') {
            throw new ForbiddenError('Platform roles cannot register Milk Buyers into arbitrary dairies through this Dairy Admin endpoint.', 'DAIRY_ADMIN_ONLY');
        }
        const sessionOrgId = String(req.user.organizationId || '').trim();
        if (!sessionOrgId) {
            throw new ForbiddenError('Active Dairy organization context is required.', 'ORG_MISSING');
        }
        const suppliedOrgCandidates = [
            req.body?.organizationId,
            req.body?.dairyId,
            req.query?.['organizationId'],
            req.query?.['dairyId'],
            req.headers['x-dairy-tenant-id'],
            req.headers['x-dairy-id'],
            req.headers['x-organization-id'],
        ]
            .filter((v) => typeof v === 'string' && v.trim().length > 0)
            .map((v) => v.trim());
        for (const candidate of suppliedOrgCandidates) {
            if (candidate.toLowerCase() !== sessionOrgId.toLowerCase()) {
                throw new ForbiddenError('Cross-dairy Buyer operation blocked: client organizationId cannot override authenticated Dairy.', 'CROSS_DAIRY_FORBIDDEN');
            }
        }
        if (req.body && typeof req.body === 'object' && 'role' in req.body) {
            const requestedRole = String(req.body.role || '').trim().toUpperCase();
            if (requestedRole && requestedRole !== 'MILK_BUYER') {
                throw new ForbiddenError('Role injection blocked: this endpoint assigns MILK_BUYER only.', 'ROLE_INJECTION_FORBIDDEN');
            }
        }
        const orgRes = await db.query(`SELECT id, status FROM organizations WHERE id = $1 LIMIT 1;`, [sessionOrgId]);
        if (orgRes.rows.length === 0) {
            throw new NotFoundError('Dairy organization not found.', 'ORGANIZATION_NOT_FOUND');
        }
        if (String(orgRes.rows[0].status || '').trim().toUpperCase() !== 'ACTIVE') {
            throw new ForbiddenError('Your Dairy organization is inactive or suspended.', 'ORG_SUSPENDED');
        }
        next();
    }
    catch (err) {
        next(err);
    }
}
router.use(authenticate, enforceDairyAdminBuyerScope);
// 1. Register Milk Buyer for authenticated Dairy (idempotent per Dairy)
router.post('/', authorizePermission('customers:buyer_manage'), async (req, res, next) => {
    try {
        const parsed = CreateBuyerSchema.safeParse(req.body);
        if (!parsed.success) {
            throw new BadRequestError(parsed.error.issues.map((i) => i.message).join('; '), 'VALIDATION_ERROR');
        }
        const result = await buyerMembershipRepository.createOrEnsureBuyerMembership({
            phone: parsed.data.mobileNumber,
            organizationId: req.user.organizationId,
            displayName: parsed.data.fullName,
            membershipStatus: 'ACTIVE',
            createdBy: req.user.userId,
            actorRole: req.user.role,
            auditEventType: 'BUYER_CREATED',
            auditMetadata: {
                source: 'DAIRY_ADMIN_BUYER_MANAGEMENT',
                createdByRole: req.user.role,
            },
        });
        const dto = serializeBuyerDto(result.membership);
        if (result.isDuplicate) {
            res.status(200).json({
                success: true,
                isDuplicate: true,
                message: 'Buyer is already registered with this Dairy.',
                data: dto,
            });
            return;
        }
        res.status(201).json({
            success: true,
            isDuplicate: false,
            action: 'BUYER_CREATED',
            message: 'Milk Buyer registered successfully.',
            data: dto,
        });
    }
    catch (err) {
        next(err);
    }
});
// 2. List Buyers strictly for authenticated Dairy
router.get('/', authorizePermission('customers:buyer_read', 'customers:buyer_manage'), async (req, res, next) => {
    try {
        const rows = await buyerMembershipRepository.listByOrganization({
            organizationId: req.user.organizationId,
            search: typeof req.query['search'] === 'string' ? req.query['search'] : undefined,
            status: typeof req.query['status'] === 'string' ? req.query['status'] : undefined,
            limit: req.query['limit'] ? Number(req.query['limit']) : 100,
            offset: req.query['offset'] ? Number(req.query['offset']) : 0,
        });
        const data = rows.map(serializeBuyerDto);
        res.json({
            success: true,
            count: data.length,
            data,
        });
    }
    catch (err) {
        next(err);
    }
});
// 3. Get single Buyer membership detail within authenticated Dairy scope
router.get('/:buyerMembershipId', authorizePermission('customers:buyer_read', 'customers:buyer_manage'), async (req, res, next) => {
    try {
        const buyerMembershipId = String(req.params['buyerMembershipId'] || '').trim();
        if (!UUID_REGEX.test(buyerMembershipId)) {
            throw new BadRequestError('Valid buyerMembershipId UUID is required.', 'INVALID_ID');
        }
        const record = await buyerMembershipRepository.findById(buyerMembershipId);
        if (!record) {
            throw new NotFoundError('Buyer membership not found.', 'BUYER_MEMBERSHIP_NOT_FOUND');
        }
        if (record.organizationId.toLowerCase() !== req.user.organizationId.toLowerCase()) {
            throw new ForbiddenError('Cross-dairy Buyer lookup is strictly forbidden.', 'CROSS_DAIRY_FORBIDDEN');
        }
        const auditEvents = await buyerMembershipRepository.listAuditEvents(record.id, req.user.organizationId);
        res.json({
            success: true,
            data: {
                ...serializeBuyerDto(record),
                auditEvents,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 4. Suspend Buyer membership (non-destructive)
router.post('/:buyerMembershipId/suspend', authorizePermission('customers:buyer_manage'), async (req, res, next) => {
    try {
        const buyerMembershipId = String(req.params['buyerMembershipId'] || '').trim();
        if (!UUID_REGEX.test(buyerMembershipId)) {
            throw new BadRequestError('Valid buyerMembershipId UUID is required.', 'INVALID_ID');
        }
        const parsed = StatusReasonSchema.safeParse(req.body || {});
        if (!parsed.success) {
            throw new BadRequestError('Invalid suspension reason.', 'VALIDATION_ERROR');
        }
        const existing = await buyerMembershipRepository.findById(buyerMembershipId);
        if (!existing) {
            throw new NotFoundError('Buyer membership not found.', 'BUYER_MEMBERSHIP_NOT_FOUND');
        }
        if (existing.organizationId.toLowerCase() !== req.user.organizationId.toLowerCase()) {
            throw new ForbiddenError('Cross-dairy Buyer suspension is strictly forbidden.', 'CROSS_DAIRY_FORBIDDEN');
        }
        const updated = await buyerMembershipRepository.updateStatus({
            buyerMembershipId,
            organizationId: req.user.organizationId,
            status: 'SUSPENDED',
            reason: parsed.data.reason || 'Suspended by Dairy Administrator',
            actorUserId: req.user.userId,
            actorRole: req.user.role,
            eventType: 'BUYER_SUSPENDED',
        });
        res.json({
            success: true,
            message: 'Milk Buyer suspended successfully.',
            data: serializeBuyerDto(updated),
        });
    }
    catch (err) {
        next(err);
    }
});
// 5. Reactivate Buyer membership
router.post('/:buyerMembershipId/reactivate', authorizePermission('customers:buyer_manage'), async (req, res, next) => {
    try {
        const buyerMembershipId = String(req.params['buyerMembershipId'] || '').trim();
        if (!UUID_REGEX.test(buyerMembershipId)) {
            throw new BadRequestError('Valid buyerMembershipId UUID is required.', 'INVALID_ID');
        }
        const parsed = StatusReasonSchema.safeParse(req.body || {});
        if (!parsed.success) {
            throw new BadRequestError('Invalid reactivation reason.', 'VALIDATION_ERROR');
        }
        const existing = await buyerMembershipRepository.findById(buyerMembershipId);
        if (!existing) {
            throw new NotFoundError('Buyer membership not found.', 'BUYER_MEMBERSHIP_NOT_FOUND');
        }
        if (existing.organizationId.toLowerCase() !== req.user.organizationId.toLowerCase()) {
            throw new ForbiddenError('Cross-dairy Buyer reactivation is strictly forbidden.', 'CROSS_DAIRY_FORBIDDEN');
        }
        const updated = await buyerMembershipRepository.updateStatus({
            buyerMembershipId,
            organizationId: req.user.organizationId,
            status: 'ACTIVE',
            reason: parsed.data.reason || 'Reactivated by Dairy Administrator',
            actorUserId: req.user.userId,
            actorRole: req.user.role,
            eventType: 'BUYER_REACTIVATED',
        });
        res.json({
            success: true,
            message: 'Milk Buyer reactivated successfully.',
            data: serializeBuyerDto(updated),
        });
    }
    catch (err) {
        next(err);
    }
});
export const dairyBuyersRoutes = router;
export default router;
//# sourceMappingURL=dairy-buyers.routes.js.map