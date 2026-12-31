import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import {
  PRODUCT_AVAILABILITY_STATUSES,
  PRODUCT_UNITS,
} from '@dfarm/shared-types';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission, hasPermission } from '../middleware/authorize.js';
import { dairyStoreService } from '../../application/services/DairyStoreService.js';
import { ForbiddenError } from '../../shared/errors/app-error.js';

const router = Router();

const CreateCategorySchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(300).optional().nullable(),
  sortOrder: z.number().int().min(0).max(999).optional(),
});

const UpdateCategorySchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(300).optional().nullable(),
  sortOrder: z.number().int().min(0).max(999).optional(),
  isActive: z.boolean().optional(),
});

const CreateProductSchema = z.object({
  name: z.string().trim().min(2).max(160),
  sku: z.string().trim().min(2).max(64),
  description: z.string().trim().max(1000).optional().nullable(),
  categoryId: z.string().uuid().optional().nullable(),
  sellingPrice: z.number().finite().min(0),
  unit: z.enum(PRODUCT_UNITS),
  packSize: z.string().trim().max(60).optional().nullable(),
  openingStock: z.number().finite().min(0).optional(),
  lowStockThreshold: z.number().finite().min(0).optional(),
  availabilityStatus: z.enum(PRODUCT_AVAILABILITY_STATUSES).optional(),
  isActive: z.boolean().optional(),
});

const UpdateProductSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  categoryId: z.string().uuid().optional().nullable(),
  unit: z.enum(PRODUCT_UNITS).optional(),
  packSize: z.string().trim().max(60).optional().nullable(),
  lowStockThreshold: z.number().finite().min(0).optional(),
  expectedVersion: z.number().int().min(1).optional(),
});

const UpdatePriceSchema = z.object({
  sellingPrice: z.number().finite().min(0),
  expectedVersion: z.number().int().min(1).optional(),
});

const AdjustStockSchema = z.object({
  mode: z.enum(['SET', 'DELTA']),
  quantity: z.number().finite(),
  expectedVersion: z.number().int().min(1),
  reason: z.string().trim().max(250).optional().nullable(),
});

const UpdateAvailabilitySchema = z.object({
  availabilityStatus: z.enum(PRODUCT_AVAILABILITY_STATUSES),
});

const UpdateStatusSchema = z.object({
  isActive: z.boolean(),
});

const UploadImageSchema = z.object({
  filename: z.string().trim().min(1).max(180),
  mimeType: z.string().trim().min(3).max(80),
  contentBase64: z.string().min(10),
});

function getParam(req: Request, name: string): string {
  const val = req.params[name];
  return Array.isArray(val) ? val[0] || '' : val || '';
}

/**
 * Signed image serving endpoint (no Bearer header required for <img>/<Image> tags;
 * strictly verified via HMAC-signed token bound to scope, productId, orgId, keyHash, and TTL).
 */
router.get('/images/:productId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const productId = getParam(req, 'productId');
    const token = String(req.query.token || '');
    const img = await dairyStoreService.getSignedImageBinary({ productId, token });
    res.setHeader('Content-Type', img.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(img.buffer);
  } catch (err) {
    next(err);
  }
});

/**
 * Enforces strict server-authoritative Dairy Store scope:
 * - Only non-platform STAFF actors with an active organizationId may proceed.
 * - Strictly rejects client-forged organizationId, dairyId, hasOwnShop, ownershipType,
 *   sellerType, or central inventory IDs.
 */
function enforceDairyStoreStaffScope(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  try {
    if (!req.user || req.user.actorType !== 'STAFF') {
      throw new ForbiddenError(
        'Only authorized Dairy staff may access Dairy Store management APIs.',
        'STAFF_ROLE_REQUIRED'
      );
    }

    const roleUpper = String(req.user.role || '').trim().toUpperCase();
    if (roleUpper === 'SUPER_ADMIN' || roleUpper === 'PLATFORM_OPERATOR') {
      throw new ForbiddenError(
        'Platform roles cannot manage individual Dairy Store products via this tenant endpoint.',
        'DAIRY_ADMIN_ONLY'
      );
    }

    const sessionOrgId = String(req.user.organizationId || '').trim();
    if (!sessionOrgId) {
      throw new ForbiddenError('Active Dairy organization context is required.', 'ORG_MISSING');
    }

    // Reject forged tenant override attempts
    const suppliedOrgCandidates = [
      req.body?.organizationId,
      req.body?.dairyId,
      req.query?.['organizationId'],
      req.query?.['dairyId'],
      req.headers['x-dairy-tenant-id'],
      req.headers['x-dairy-id'],
      req.headers['x-organization-id'],
    ]
      .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
      .map((v) => String(v).trim());

    for (const candidate of suppliedOrgCandidates) {
      if (candidate !== sessionOrgId) {
        throw new ForbiddenError(
          'Cross-tenant Dairy Store access is forbidden.',
          'CROSS_TENANT_FORBIDDEN'
        );
      }
    }

    // Reject client attempts to forge hasOwnShop / product ownership / seller / price authority
    if (req.body && typeof req.body === 'object') {
      if (Object.prototype.hasOwnProperty.call(req.body, 'hasOwnShop')) {
        throw new ForbiddenError(
          'hasOwnShop cannot be supplied or overridden by the client.',
          'FORGED_SHOP_FLAG_REJECTED'
        );
      }
      if (
        req.body.ownershipType !== undefined &&
        String(req.body.ownershipType).toUpperCase() !== 'DAIRY_STORE'
      ) {
        throw new ForbiddenError(
          'Forged product ownershipType rejected.',
          'FORGED_OWNERSHIP_REJECTED'
        );
      }
      if (
        req.body.sellerType !== undefined &&
        String(req.body.sellerType).toUpperCase() !== 'DAIRY'
      ) {
        throw new ForbiddenError(
          'Forged sellerType rejected.',
          'FORGED_SELLER_REJECTED'
        );
      }
      if (Object.prototype.hasOwnProperty.call(req.body, 'centralInventoryId')) {
        throw new ForbiddenError(
          'Dairy Store products cannot reference central inventory IDs.',
          'FORGED_INVENTORY_REJECTED'
        );
      }
    }

    next();
  } catch (err) {
    next(err);
  }
}

router.use(authenticate, enforceDairyStoreStaffScope);

/**
 * Authoritative access check so Dairy Admin Web & Mobile know whether `hasOwnShop` is enabled
 * without changing existing `/auth/*` login response contracts.
 */
router.get('/access', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = String(req.user!.organizationId);
    const role = req.user!.role;
    const perms = req.user!.permissions;
    const canManagePerm = hasPermission(role, 'dairy_store:manage', perms);
    const canReadPerm = hasPermission(role, 'dairy_store:read', perms) || canManagePerm;
    const data = await dairyStoreService.getAccess({
      organizationId: orgId,
      canReadPermission: canReadPerm,
      canManagePermission: canManagePerm,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

/**
 * Read-only Dairy Milk offering projection (`DAIRY_MILK`).
 * Explicitly available for BOTH `hasOwnShop = true` AND `hasOwnShop = false` dairies.
 */
router.get(
  '/milk-offerings',
  authorizePermission('dairy_store:read', 'dairy_store:manage', 'sales:read', 'sales:retail', 'sales:milk_debit'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = String(req.user!.organizationId);
      const data = await dairyStoreService.listMilkOfferings(orgId);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/categories',
  authorizePermission('dairy_store:read', 'dairy_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await dairyStoreService.listCategories(String(req.user!.organizationId));
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/categories',
  authorizePermission('dairy_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = CreateCategorySchema.parse(req.body);
      const data = await dairyStoreService.createCategory({
        organizationId: String(req.user!.organizationId),
        name: parsed.name,
        description: parsed.description,
        sortOrder: parsed.sortOrder,
      });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/categories/:categoryId',
  authorizePermission('dairy_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = UpdateCategorySchema.parse(req.body);
      const data = await dairyStoreService.updateCategory({
        organizationId: String(req.user!.organizationId),
        categoryId: getParam(req, 'categoryId'),
        name: parsed.name,
        description: parsed.description,
        sortOrder: parsed.sortOrder,
        isActive: parsed.isActive,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/products',
  authorizePermission('dairy_store:read', 'dairy_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const includeInactive =
        req.query.includeInactive === undefined
          ? true
          : String(req.query.includeInactive).toLowerCase() !== 'false';
      const data = await dairyStoreService.listProducts({
        organizationId: String(req.user!.organizationId),
        search: req.query.search ? String(req.query.search) : undefined,
        categoryId: req.query.categoryId ? String(req.query.categoryId) : undefined,
        availabilityStatus: req.query.availabilityStatus
          ? String(req.query.availabilityStatus)
          : undefined,
        includeInactive,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/products',
  authorizePermission('dairy_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = CreateProductSchema.parse(req.body);
      const data = await dairyStoreService.createProduct({
        organizationId: String(req.user!.organizationId),
        actorUserId: String(req.user!.userId),
        ...parsed,
      });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/products/:productId',
  authorizePermission('dairy_store:read', 'dairy_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await dairyStoreService.getProductById(
        String(req.user!.organizationId),
        getParam(req, 'productId')
      );
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/products/:productId',
  authorizePermission('dairy_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = UpdateProductSchema.parse(req.body);
      const data = await dairyStoreService.updateProduct({
        organizationId: String(req.user!.organizationId),
        productId: getParam(req, 'productId'),
        actorUserId: String(req.user!.userId),
        ...parsed,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/products/:productId/price',
  authorizePermission('dairy_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = UpdatePriceSchema.parse(req.body);
      const data = await dairyStoreService.updatePrice({
        organizationId: String(req.user!.organizationId),
        productId: getParam(req, 'productId'),
        actorUserId: String(req.user!.userId),
        sellingPrice: parsed.sellingPrice,
        expectedVersion: parsed.expectedVersion,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/products/:productId/stock',
  authorizePermission('dairy_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = AdjustStockSchema.parse(req.body);
      const data = await dairyStoreService.adjustStock({
        organizationId: String(req.user!.organizationId),
        productId: getParam(req, 'productId'),
        actorUserId: String(req.user!.userId),
        mode: parsed.mode,
        quantity: parsed.quantity,
        expectedVersion: parsed.expectedVersion,
        reason: parsed.reason,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/products/:productId/availability',
  authorizePermission('dairy_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = UpdateAvailabilitySchema.parse(req.body);
      const data = await dairyStoreService.updateAvailability({
        organizationId: String(req.user!.organizationId),
        productId: getParam(req, 'productId'),
        actorUserId: String(req.user!.userId),
        availabilityStatus: parsed.availabilityStatus,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/products/:productId/status',
  authorizePermission('dairy_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = UpdateStatusSchema.parse(req.body);
      const data = await dairyStoreService.updateActiveStatus({
        organizationId: String(req.user!.organizationId),
        productId: getParam(req, 'productId'),
        actorUserId: String(req.user!.userId),
        isActive: parsed.isActive,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/products/:productId/image',
  authorizePermission('dairy_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = UploadImageSchema.parse(req.body);
      const data = await dairyStoreService.uploadProductImage({
        organizationId: String(req.user!.organizationId),
        productId: getParam(req, 'productId'),
        actorUserId: String(req.user!.userId),
        filename: parsed.filename,
        mimeType: parsed.mimeType,
        contentBase64: parsed.contentBase64,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/products/:productId/movements',
  authorizePermission('dairy_store:read', 'dairy_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await dairyStoreService.listStockMovements(
        String(req.user!.organizationId),
        getParam(req, 'productId')
      );
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export const dairyStoreRoutes = router;
