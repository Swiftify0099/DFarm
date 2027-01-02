import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { BUYER_ORDER_STATUSES } from '@dfarm/shared-types';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { db } from '../../infrastructure/database/PostgresPool.js';
import { buyerOrderService } from '../../application/services/BuyerOrderService.js';
import { buyerDeliveryPolicyService } from '../../application/services/BuyerDeliveryPolicyService.js';
import { buyerPaymentService } from '../../application/services/BuyerPaymentService.js';
import { buyerNotificationService } from '../../application/services/BuyerNotificationService.js';
import { buyerStockCompensationService } from '../../application/services/BuyerStockCompensationService.js';
import { ForbiddenError } from '../../shared/errors/app-error.js';

const router = Router();

const DeliveryPolicySchema = z.object({
  deliveryEnabled: z.boolean(),
  serviceablePinCodes: z.array(z.string().trim()).max(500),
  codEnabled: z.boolean(),
  onlinePaymentEnabled: z.boolean(),
  deliveryCharge: z.number().finite().min(0).optional(),
  freeDeliveryMinOrder: z.number().finite().min(0).nullable().optional(),
  taxRatePercent: z.number().finite().min(0).max(100).optional(),
  subscriptionsEnabled: z.boolean().optional(),
  cartExpiryMinutes: z.number().int().min(1).max(43200).nullable().optional(),
  slots: z
    .array(
      z.object({
        code: z.string().trim().min(2).max(40),
        label: z.string().trim().min(2).max(120),
        startTime: z.string().trim().min(2).max(16),
        endTime: z.string().trim().min(2).max(16),
        isActive: z.boolean().optional(),
      })
    )
    .max(20)
    .optional(),
});

const StatusTransitionSchema = z.object({
  status: z.enum(BUYER_ORDER_STATUSES),
  reason: z.string().trim().max(250).optional().nullable(),
  deliveryAssigneeName: z.string().trim().max(120).optional().nullable(),
});

const RefundSchema = z.object({
  amount: z.number().finite().positive(),
  reason: z.string().trim().min(3).max(250),
  idempotencyKey: z.string().trim().min(4).max(128),
});

function getParam(req: Request, name: string): string {
  const v = req.params[name];
  return Array.isArray(v) ? v[0] || '' : v || '';
}

function enforceDairyOrderScope(req: Request, _res: Response, next: NextFunction): void {
  try {
    if (!req.user || req.user.actorType !== 'STAFF') {
      throw new ForbiddenError('Only authorized Dairy staff may manage Dairy orders.', 'STAFF_ROLE_REQUIRED');
    }
    const roleUpper = String(req.user.role || '').trim().toUpperCase();
    if (roleUpper === 'SUPER_ADMIN' || roleUpper === 'PLATFORM_OPERATOR') {
      throw new ForbiddenError('Platform roles cannot access Dairy tenant orders via this endpoint.', 'DAIRY_ADMIN_ONLY');
    }
    const sessionOrgId = String(req.user.organizationId || '').trim();
    if (!sessionOrgId) {
      throw new ForbiddenError('Active Dairy organization context is required.', 'ORG_MISSING');
    }
    const supplied = [
      req.body?.organizationId,
      req.query?.['organizationId'],
      req.headers['x-organization-id'],
      req.headers['x-dairy-id'],
    ]
      .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
      .map((v) => String(v).trim());
    for (const c of supplied) {
      if (c !== sessionOrgId) {
        throw new ForbiddenError('Cross-tenant order access is forbidden.', 'CROSS_TENANT_FORBIDDEN');
      }
    }
    next();
  } catch (err) {
    next(err);
  }
}

router.use(authenticate, enforceDairyOrderScope);

router.get(
  '/delivery-policy',
  authorizePermission('dairy_orders:read', 'dairy_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = String(req.user!.organizationId);
      const org = await db.query(`SELECT name FROM organizations WHERE id = $1 LIMIT 1;`, [orgId]);
      const data = await buyerDeliveryPolicyService.getPolicy('DAIRY', orgId, org.rows[0]?.name || 'Dairy');
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/delivery-policy',
  authorizePermission('dairy_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = String(req.user!.organizationId);
      const parsed = DeliveryPolicySchema.parse(req.body);
      const org = await db.query(`SELECT name FROM organizations WHERE id = $1 LIMIT 1;`, [orgId]);
      const data = await buyerDeliveryPolicyService.upsertPolicy({
        sellerType: 'DAIRY',
        organizationId: orgId,
        sellerName: org.rows[0]?.name || 'Dairy',
        actorUserId: String(req.user!.userId),
        ...parsed,
        slots: parsed.slots?.map((s) => ({ ...s, isActive: s.isActive !== false })),
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/orders',
  authorizePermission('dairy_orders:read', 'dairy_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await buyerOrderService.listDairyOrders(
        String(req.user!.organizationId),
        req.query.status ? String(req.query.status) : undefined
      );
      res.status(200).json({ success: true, count: data.length, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/orders/:orderId',
  authorizePermission('dairy_orders:read', 'dairy_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await buyerOrderService.getDairyOrderDetail(
        String(req.user!.organizationId),
        getParam(req, 'orderId')
      );
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/orders/:orderId/status',
  authorizePermission('dairy_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = StatusTransitionSchema.parse(req.body);
      const data = await buyerOrderService.transitionOrderStatus({
        orderId: getParam(req, 'orderId'),
        targetStatus: parsed.status,
        actorType: 'STAFF',
        actorRole: String(req.user!.role || 'DAIRY_ADMIN'),
        actorUserId: String(req.user!.userId),
        sellerScope: 'DAIRY',
        organizationId: String(req.user!.organizationId),
        reason: parsed.reason,
        deliveryAssigneeName: parsed.deliveryAssigneeName,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/orders/:orderId/cod-collected',
  authorizePermission('dairy_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await buyerOrderService.confirmCodCollection({
        orderId: getParam(req, 'orderId'),
        sellerScope: 'DAIRY',
        organizationId: String(req.user!.organizationId),
        actorUserId: String(req.user!.userId),
        actorRole: String(req.user!.role || 'DAIRY_ADMIN'),
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/orders/:orderId/refund',
  authorizePermission('dairy_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = RefundSchema.parse(req.body);
      const data = await buyerPaymentService.initiateRefund({
        sellerOrderId: getParam(req, 'orderId'),
        amount: parsed.amount,
        reason: parsed.reason,
        idempotencyKey: parsed.idempotencyKey,
        actorUserId: String(req.user!.userId),
        organizationId: String(req.user!.organizationId),
        sellerTypeScope: 'DAIRY',
      });
      res.status(data.isDuplicate ? 200 : 201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/notifications',
  authorizePermission('dairy_orders:read', 'dairy_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await buyerNotificationService.listForDairy(String(req.user!.organizationId));
      res.status(200).json({ success: true, count: data.length, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/stock-compensations',
  authorizePermission('dairy_orders:read', 'dairy_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const unresolvedOnly = String(req.query.unresolvedOnly || '').toLowerCase() === 'true';
      const status = req.query.status ? String(req.query.status) : undefined;
      const data = await buyerStockCompensationService.listCompensationJobs({
        organizationId: String(req.user!.organizationId),
        status,
        unresolvedOnly,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export const dairyOrdersRoutes = router;
export default router;
