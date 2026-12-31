import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import {
  CENTRAL_PRODUCT_VISIBILITIES,
  PRODUCT_AVAILABILITY_STATUSES,
  PRODUCT_UNITS,
} from '@dfarm/shared-types';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { centralStoreService } from '../../application/services/CentralStoreService.js';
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
  locationId: z.string().uuid().optional().nullable(),
  sellingPrice: z.number().finite().min(0),
  unit: z.enum(PRODUCT_UNITS),
  packSize: z.string().trim().max(60).optional().nullable(),
  openingStock: z.number().finite().min(0).optional(),
  lowStockThreshold: z.number().finite().min(0).optional(),
  availabilityStatus: z.enum(PRODUCT_AVAILABILITY_STATUSES).optional(),
  visibilityStatus: z.enum(CENTRAL_PRODUCT_VISIBILITIES).optional(),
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

const UpdateVisibilitySchema = z.object({
  visibilityStatus: z.enum(CENTRAL_PRODUCT_VISIBILITIES),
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
 * Signed image serving endpoint for DFarm Central Store products.
 */
router.get('/images/:productId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const img = await centralStoreService.getSignedImageBinary({
      productId: getParam(req, 'productId'),
      token: String(req.query.token || ''),
    });
    res.setHeader('Content-Type', img.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(img.buffer);
  } catch (err) {
    next(err);
  }
});

/**
 * Signed image serving endpoint for Super Admin-managed product categories.
 */
router.get('/category-images/:categoryId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const img = await centralStoreService.getSignedCategoryImageBinary({
      categoryId: getParam(req, 'categoryId'),
      token: String(req.query.token || ''),
    });
    res.setHeader('Content-Type', img.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(img.buffer);
  } catch (err) {
    next(err);
  }
});

/**
 * Strictly restricts DFarm Central Store administration to authorized platform roles
 * and rejects any client-forged organization/dairy ownership fields.
 */
function enforceCentralStorePlatformScope(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  try {
    if (!req.user || req.user.actorType !== 'STAFF') {
      throw new ForbiddenError(
        'Only authorized platform administrators may access DFarm Central Store APIs.',
        'PLATFORM_ROLE_REQUIRED'
      );
    }
    const roleUpper = String(req.user.role || '').trim().toUpperCase();
    if (roleUpper !== 'SUPER_ADMIN' && roleUpper !== 'PLATFORM_OPERATOR') {
      throw new ForbiddenError(
        'Forbidden: DFarm Central Store is restricted to Super Admin / Platform Operator.',
        'PLATFORM_ROLE_REQUIRED'
      );
    }

    if (req.body && typeof req.body === 'object') {
      if (
        (req.body.organizationId !== undefined && req.body.organizationId !== null && String(req.body.organizationId).trim() !== '') ||
        (req.body.dairyId !== undefined && req.body.dairyId !== null && String(req.body.dairyId).trim() !== '')
      ) {
        throw new ForbiddenError(
          'DFarm Central Store products cannot be assigned to a Dairy organizationId.',
          'FORGED_ORGANIZATION_REJECTED'
        );
      }
      if (
        req.body.ownershipType !== undefined &&
        String(req.body.ownershipType).toUpperCase() !== 'DFARM_STORE'
      ) {
        throw new ForbiddenError(
          'Forged product ownershipType rejected.',
          'FORGED_OWNERSHIP_REJECTED'
        );
      }
    }

    next();
  } catch (err) {
    next(err);
  }
}

router.use(authenticate, enforceCentralStorePlatformScope);

router.get(
  '/locations',
  authorizePermission('central_store:read', 'central_store:manage'),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await centralStoreService.listLocations();
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/categories',
  authorizePermission('central_store:read', 'central_store:manage'),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await centralStoreService.listCategories();
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/categories',
  authorizePermission('central_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = CreateCategorySchema.parse(req.body);
      const data = await centralStoreService.createCategory({
        name: parsed.name,
        description: parsed.description,
        sortOrder: parsed.sortOrder,
        actorUserId: String(req.user!.userId),
        actorRole: String(req.user!.role || 'SUPER_ADMIN'),
      });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/categories/:categoryId',
  authorizePermission('central_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = UpdateCategorySchema.parse(req.body);
      const data = await centralStoreService.updateCategory({
        categoryId: getParam(req, 'categoryId'),
        name: parsed.name,
        description: parsed.description,
        sortOrder: parsed.sortOrder,
        isActive: parsed.isActive,
        actorUserId: String(req.user!.userId),
        actorRole: String(req.user!.role || 'SUPER_ADMIN'),
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/categories/:categoryId/image',
  authorizePermission('central_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = UploadImageSchema.parse(req.body);
      const data = await centralStoreService.uploadCategoryImage({
        categoryId: getParam(req, 'categoryId'),
        actorUserId: String(req.user!.userId),
        actorRole: String(req.user!.role || 'SUPER_ADMIN'),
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
  '/products',
  authorizePermission('central_store:read', 'central_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const includeInactive =
        req.query.includeInactive === undefined
          ? true
          : String(req.query.includeInactive).toLowerCase() !== 'false';
      const data = await centralStoreService.listProducts({
        search: req.query.search ? String(req.query.search) : undefined,
        categoryId: req.query.categoryId ? String(req.query.categoryId) : undefined,
        availabilityStatus: req.query.availabilityStatus
          ? String(req.query.availabilityStatus)
          : undefined,
        visibilityStatus: req.query.visibilityStatus
          ? String(req.query.visibilityStatus)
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
  authorizePermission('central_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = CreateProductSchema.parse(req.body);
      const data = await centralStoreService.createProduct({
        actorUserId: String(req.user!.userId),
        actorRole: String(req.user!.role || 'SUPER_ADMIN'),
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
  authorizePermission('central_store:read', 'central_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await centralStoreService.getProductById(getParam(req, 'productId'));
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/products/:productId',
  authorizePermission('central_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = UpdateProductSchema.parse(req.body);
      const data = await centralStoreService.updateProduct({
        productId: getParam(req, 'productId'),
        actorUserId: String(req.user!.userId),
        actorRole: String(req.user!.role || 'SUPER_ADMIN'),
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
  authorizePermission('central_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = UpdatePriceSchema.parse(req.body);
      const data = await centralStoreService.updatePrice({
        productId: getParam(req, 'productId'),
        actorUserId: String(req.user!.userId),
        actorRole: String(req.user!.role || 'SUPER_ADMIN'),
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
  authorizePermission('central_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = AdjustStockSchema.parse(req.body);
      const data = await centralStoreService.adjustStock({
        productId: getParam(req, 'productId'),
        actorUserId: String(req.user!.userId),
        actorRole: String(req.user!.role || 'SUPER_ADMIN'),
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
  authorizePermission('central_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = UpdateAvailabilitySchema.parse(req.body);
      const data = await centralStoreService.updateAvailability({
        productId: getParam(req, 'productId'),
        actorUserId: String(req.user!.userId),
        actorRole: String(req.user!.role || 'SUPER_ADMIN'),
        availabilityStatus: parsed.availabilityStatus,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/products/:productId/visibility',
  authorizePermission('central_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = UpdateVisibilitySchema.parse(req.body);
      const data = await centralStoreService.updateVisibility({
        productId: getParam(req, 'productId'),
        actorUserId: String(req.user!.userId),
        actorRole: String(req.user!.role || 'SUPER_ADMIN'),
        visibilityStatus: parsed.visibilityStatus,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/products/:productId/status',
  authorizePermission('central_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = UpdateStatusSchema.parse(req.body);
      const data = await centralStoreService.updateActiveStatus({
        productId: getParam(req, 'productId'),
        actorUserId: String(req.user!.userId),
        actorRole: String(req.user!.role || 'SUPER_ADMIN'),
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
  authorizePermission('central_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = UploadImageSchema.parse(req.body);
      const data = await centralStoreService.uploadProductImage({
        productId: getParam(req, 'productId'),
        actorUserId: String(req.user!.userId),
        actorRole: String(req.user!.role || 'SUPER_ADMIN'),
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
  authorizePermission('central_store:read', 'central_store:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await centralStoreService.listStockMovements(getParam(req, 'productId'));
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export const centralStoreRoutes = router;
