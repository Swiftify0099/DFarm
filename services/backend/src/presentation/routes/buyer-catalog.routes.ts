import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import {
  BUYER_ADDRESS_LABELS,
  BUYER_COORD_SOURCES,
} from '@dfarm/shared-types';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission, authorizeRoles } from '../middleware/authorize.js';
import { buyerMembershipRepository } from '../../infrastructure/repositories/PostgresBuyerMembershipRepository.js';
import { buyerCatalogService } from '../../application/services/BuyerCatalogService.js';
import {
  buyerAddressService,
  type BuyerAddressScope,
} from '../../application/services/BuyerAddressService.js';
import { buyerNotificationService } from '../../application/services/BuyerNotificationService.js';
import { ForbiddenError } from '../../shared/errors/app-error.js';

const router = Router();

const CreateAddressSchema = z.object({
  label: z.enum(BUYER_ADDRESS_LABELS).optional(),
  customLabel: z.string().trim().max(40).optional().nullable(),
  recipientName: z.string().trim().max(120).optional().nullable(),
  houseBuilding: z.string().trim().min(2).max(160),
  streetArea: z.string().trim().min(2).max(200),
  landmark: z.string().trim().max(160).optional().nullable(),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().max(100).optional().nullable(),
  pinCode: z.string().trim().regex(/^[1-9]\d{5}$/, 'PIN code must be a valid 6-digit Indian PIN code.'),
  latitude: z.number().finite().min(-90).max(90).optional().nullable(),
  longitude: z.number().finite().min(-180).max(180).optional().nullable(),
  coordSource: z.enum(BUYER_COORD_SOURCES).optional().nullable(),
  isDefault: z.boolean().optional(),
});

const UpdateAddressSchema = CreateAddressSchema.partial();

const CartRefreshSchema = z.object({
  items: z
    .array(
      z.object({
        ownershipType: z.enum(['DAIRY_MILK', 'DAIRY_STORE', 'DFARM_STORE']),
        productId: z.string().trim().min(1).max(100),
        expectedUnitPrice: z.number().finite().min(0).optional(),
      })
    )
    .max(50),
});

function getParam(req: Request, name: string): string {
  const val = req.params[name];
  return Array.isArray(val) ? val[0] || '' : val || '';
}

/**
 * Strictly verifies MILK_BUYER scope from the authenticated JWT + active membership row.
 * Rejects client-supplied organizationId, dairyId, globalCustomerId, or buyerMembershipId overrides.
 */
async function resolveVerifiedBuyerScope(req: Request): Promise<BuyerAddressScope> {
  const membershipId = req.user?.buyerMembershipId || '';
  const sessionOrgId = String(req.user?.organizationId || '').trim();
  if (!membershipId || !sessionOrgId) {
    throw new ForbiddenError('Active Milk Buyer membership context is required.', 'BUYER_CONTEXT_REQUIRED');
  }

  // Block client attempts to spoof tenant or buyer ownership
  const suppliedOrgs = [
    req.body?.organizationId,
    req.body?.dairyId,
    req.query?.['organizationId'],
    req.query?.['dairyId'],
    req.headers['x-organization-id'],
    req.headers['x-dairy-id'],
    req.headers['x-dairy-tenant-id'],
  ]
    .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
    .map((v) => String(v).trim());
  for (const cand of suppliedOrgs) {
    if (cand.toLowerCase() !== sessionOrgId.toLowerCase()) {
      throw new ForbiddenError('Cross-dairy Buyer access is forbidden.', 'CROSS_DAIRY_FORBIDDEN');
    }
  }

  if (req.body && typeof req.body === 'object') {
    const authGlobalId = String(req.user?.globalCustomerId || '').trim();
    if (
      (req.body.globalCustomerId !== undefined &&
        (!authGlobalId || String(req.body.globalCustomerId).toLowerCase() !== authGlobalId.toLowerCase())) ||
      (req.body.buyerMembershipId !== undefined &&
        String(req.body.buyerMembershipId).toLowerCase() !== membershipId.toLowerCase())
    ) {
      throw new ForbiddenError('Forged Buyer ownership field rejected.', 'FORGED_OWNER_REJECTED');
    }
  }

  const record = await buyerMembershipRepository.findById(membershipId);
  if (!record || record.membershipStatus !== 'ACTIVE') {
    throw new ForbiddenError('Milk Buyer membership is not active.', 'BUYER_INACTIVE');
  }
  if (record.organizationId.toLowerCase() !== sessionOrgId.toLowerCase()) {
    throw new ForbiddenError('Cross-dairy Buyer access is forbidden.', 'CROSS_DAIRY_FORBIDDEN');
  }

  return {
    globalCustomerId: record.globalCustomerId,
    buyerMembershipId: record.id,
    organizationId: record.organizationId,
  };
}

router.use(authenticate, authorizeRoles('MILK_BUYER'));

// ==============================================================================
// READ-ONLY BUYER CATALOGUE (STRICTLY SOURCE-SEPARATED; NO POS OR STOCK MUTATION)
// ==============================================================================
router.get(
  '/catalog/home',
  authorizePermission('buyer:catalog:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const scope = await resolveVerifiedBuyerScope(req);
      const data = await buyerCatalogService.getHomeCatalog(scope.organizationId);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/catalog/milk',
  authorizePermission('buyer:catalog:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const scope = await resolveVerifiedBuyerScope(req);
      const data = await buyerCatalogService.listDairyMilkItems(scope.organizationId);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/catalog/dairy-store',
  authorizePermission('buyer:catalog:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const scope = await resolveVerifiedBuyerScope(req);
      const data = await buyerCatalogService.listDairyStoreSection(scope.organizationId, {
        requireEnabled: true,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/catalog/central-store',
  authorizePermission('buyer:catalog:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await resolveVerifiedBuyerScope(req);
      const data = await buyerCatalogService.listCentralStoreSection();
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/catalog/search',
  authorizePermission('buyer:catalog:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const scope = await resolveVerifiedBuyerScope(req);
      const data = await buyerCatalogService.searchCatalog({
        organizationId: scope.organizationId,
        query: req.query.q ? String(req.query.q) : undefined,
        store: req.query.store ? String(req.query.store) : undefined,
        category: req.query.category ? String(req.query.category) : undefined,
        milkCategory: req.query.milkCategory ? String(req.query.milkCategory) : undefined,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/catalog/products/:ownershipType/:productId',
  authorizePermission('buyer:catalog:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const scope = await resolveVerifiedBuyerScope(req);
      const data = await buyerCatalogService.getProductDetail({
        organizationId: scope.organizationId,
        ownershipType: getParam(req, 'ownershipType'),
        productId: getParam(req, 'productId'),
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Read-only cart price & availability check (NEVER creates orders or mutates stock).
 */
router.post(
  '/cart/refresh',
  authorizePermission('buyer:catalog:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const scope = await resolveVerifiedBuyerScope(req);
      const parsed = CartRefreshSchema.parse(req.body);
      const data = await buyerCatalogService.refreshCartItems({
        organizationId: scope.organizationId,
        items: parsed.items,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// ==============================================================================
// BUYER DELIVERY ADDRESSES (OWNERSHIP-SCOPED; NEVER IMPLIES DELIVERY COVERAGE)
// ==============================================================================
router.get(
  '/addresses',
  authorizePermission('buyer:address:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const scope = await resolveVerifiedBuyerScope(req);
      const data = await buyerAddressService.list(scope);
      res.status(200).json({ success: true, count: data.length, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/addresses',
  authorizePermission('buyer:address:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const scope = await resolveVerifiedBuyerScope(req);
      const parsed = CreateAddressSchema.parse(req.body);
      const data = await buyerAddressService.create(scope, parsed);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/addresses/:addressId',
  authorizePermission('buyer:address:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const scope = await resolveVerifiedBuyerScope(req);
      const parsed = UpdateAddressSchema.parse(req.body);
      const data = await buyerAddressService.update(scope, getParam(req, 'addressId'), parsed);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/addresses/:addressId',
  authorizePermission('buyer:address:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const scope = await resolveVerifiedBuyerScope(req);
      const data = await buyerAddressService.remove(scope, getParam(req, 'addressId'));
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/addresses/:addressId/select',
  authorizePermission('buyer:address:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const scope = await resolveVerifiedBuyerScope(req);
      const data = await buyerAddressService.selectDefault(scope, getParam(req, 'addressId'));
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// ==============================================================================
// BUYER NOTIFICATIONS (REAL DURABLE OUTBOX ROWS; ZERO FAKE ALERTS)
// ==============================================================================
router.get(
  '/notifications',
  authorizePermission('buyer:profile:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const scope = await resolveVerifiedBuyerScope(req);
      const data = await buyerNotificationService.listForBuyer(scope.buyerMembershipId);
      const unreadCount = data.filter((n: any) => !n.read).length;
      res.status(200).json({
        success: true,
        count: data.length,
        unreadCount,
        supported: true,
        data,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/notifications/:id/read',
  authorizePermission('buyer:profile:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const scope = await resolveVerifiedBuyerScope(req);
      await buyerNotificationService.markReadForBuyer(scope.buyerMembershipId, getParam(req, 'id'));
      res.status(200).json({ success: true });
    } catch (err) {
      next(err);
    }
  }
);

export const buyerCatalogRoutes = router;
export default router;
