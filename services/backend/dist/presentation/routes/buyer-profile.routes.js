import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission, authorizeRoles } from '../middleware/authorize.js';
import { buyerMembershipRepository } from '../../infrastructure/repositories/PostgresBuyerMembershipRepository.js';
import { ForbiddenError, NotFoundError } from '../../shared/errors/app-error.js';
import { getDefaultPermissionsForRole } from '@dfarm/shared-types';
const router = Router();
/**
 * GET /api/v1/buyer/me
 * Authorization-foundation endpoint for authenticated MILK_BUYER sessions only.
 * Returns solely the caller's own verified Milk Buyer membership profile and dairy scope.
 * Never returns Farmer collections, ledger, bank, biometric, RFID, or Staff operational data.
 */
router.get('/me', authenticate, authorizeRoles('MILK_BUYER'), authorizePermission('buyer:profile:read'), async (req, res, next) => {
    try {
        const buyerMembershipId = req.user?.buyerMembershipId || req.user?.userId;
        if (!buyerMembershipId) {
            throw new ForbiddenError('Valid Milk Buyer membership claim is required.', 'BUYER_CONTEXT_REQUIRED');
        }
        const record = await buyerMembershipRepository.findById(buyerMembershipId);
        if (!record) {
            throw new NotFoundError('Milk Buyer profile not found.', 'BUYER_NOT_FOUND');
        }
        if (req.user?.organizationId &&
            record.organizationId.toLowerCase() !== req.user.organizationId.toLowerCase()) {
            throw new ForbiddenError('Cross-dairy buyer profile access blocked.', 'CROSS_DAIRY_FORBIDDEN');
        }
        const permissions = getDefaultPermissionsForRole('MILK_BUYER');
        res.json({
            success: true,
            data: {
                id: record.id,
                buyerMembershipId: record.id,
                globalCustomerId: record.globalCustomerId,
                organizationId: record.organizationId,
                dairyId: record.organizationId,
                dairyName: record.dairyName,
                dairyCode: record.dairyCode,
                displayName: record.displayName,
                mobileNumber: record.phoneNumber,
                membershipStatus: record.membershipStatus,
                actorType: 'CUSTOMER',
                role: 'MILK_BUYER',
                permissions,
                createdAt: record.createdAt,
                updatedAt: record.updatedAt,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
export const buyerProfileRoutes = router;
export default router;
//# sourceMappingURL=buyer-profile.routes.js.map