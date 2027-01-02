import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { BUYER_ORDER_STATUSES } from '@dfarm/shared-types';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { buyerOrderService } from '../../application/services/BuyerOrderService.js';
import { buyerDeliveryPolicyService } from '../../application/services/BuyerDeliveryPolicyService.js';
import { buyerPaymentService } from '../../application/services/BuyerPaymentService.js';
import { buyerNotificationService } from '../../application/services/BuyerNotificationService.js';
import { buyerStockCompensationService } from '../../application/services/BuyerStockCompensationService.js';
import { platformSchedulerCoordinator } from '../../application/services/PlatformSchedulerCoordinator.js';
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

function enforcePlatformOrderScope(req: Request, _res: Response, next: NextFunction): void {
  try {
    if (!req.user || req.user.actorType !== 'STAFF') {
      throw new ForbiddenError('Platform authorization required.', 'PLATFORM_ROLE_REQUIRED');
    }
    const roleUpper = String(req.user.role || '').trim().toUpperCase();
    if (roleUpper !== 'SUPER_ADMIN' && roleUpper !== 'PLATFORM_OPERATOR') {
      throw new ForbiddenError('DFarm Central Store orders are restricted to platform administrators.', 'PLATFORM_ROLE_REQUIRED');
    }
    next();
  } catch (err) {
    next(err);
  }
}

router.use(authenticate, enforcePlatformOrderScope);

router.get(
  '/delivery-policy',
  authorizePermission('central_orders:read', 'central_orders:manage'),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await buyerDeliveryPolicyService.getPolicy('DFARM_STORE', null, 'DFarm Central Store');
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/delivery-policy',
  authorizePermission('central_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = DeliveryPolicySchema.parse(req.body);
      const data = await buyerDeliveryPolicyService.upsertPolicy({
        sellerType: 'DFARM_STORE',
        organizationId: null,
        sellerName: 'DFarm Central Store',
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
  authorizePermission('central_orders:read', 'central_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await buyerOrderService.listCentralOrders(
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
  authorizePermission('central_orders:read', 'central_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await buyerOrderService.getCentralOrderDetail(getParam(req, 'orderId'));
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/orders/:orderId/status',
  authorizePermission('central_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = StatusTransitionSchema.parse(req.body);
      const data = await buyerOrderService.transitionOrderStatus({
        orderId: getParam(req, 'orderId'),
        targetStatus: parsed.status,
        actorType: 'STAFF',
        actorRole: String(req.user!.role || 'SUPER_ADMIN'),
        actorUserId: String(req.user!.userId),
        sellerScope: 'DFARM_STORE',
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
  authorizePermission('central_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await buyerOrderService.confirmCodCollection({
        orderId: getParam(req, 'orderId'),
        sellerScope: 'DFARM_STORE',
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
  '/orders/:orderId/refund',
  authorizePermission('central_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = RefundSchema.parse(req.body);
      const data = await buyerPaymentService.initiateRefund({
        sellerOrderId: getParam(req, 'orderId'),
        amount: parsed.amount,
        reason: parsed.reason,
        idempotencyKey: parsed.idempotencyKey,
        actorUserId: String(req.user!.userId),
        sellerTypeScope: 'DFARM_STORE',
      });
      res.status(data.isDuplicate ? 200 : 201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/notifications',
  authorizePermission('central_orders:read', 'central_orders:manage'),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await buyerNotificationService.listForPlatform();
      res.status(200).json({ success: true, count: data.length, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/scheduler/run-subscriptions',
  authorizePermission('central_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const targetDate = req.body?.date ? String(req.body.date) : undefined;
      const data = await platformSchedulerCoordinator.runBuyerSubscriptionsSweepOnce(targetDate);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/scheduler/release-expired',
  authorizePermission('central_orders:manage'),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await platformSchedulerCoordinator.runBuyerExpiredReservationsSweepOnce();
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/stock-compensations',
  authorizePermission('central_orders:read', 'central_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const unresolvedOnly = String(req.query.unresolvedOnly || '').toLowerCase() === 'true';
      const status = req.query.status ? String(req.query.status) : undefined;
      const orgId = req.query.organizationId ? String(req.query.organizationId) : undefined;
      const data = await buyerStockCompensationService.listCompensationJobs({
        organizationId: orgId || null,
        status,
        unresolvedOnly,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/stock-compensations/retry',
  authorizePermission('central_orders:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ignoreBackoff = req.body?.ignoreBackoff === true;
      const data = await platformSchedulerCoordinator.runBuyerStockCompensationSweepOnce({
        ignoreBackoff,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/scheduler/status',
  authorizePermission('central_orders:read', 'central_orders:manage'),
  async (_req: Request, res: Response) => {
    const snap = platformSchedulerCoordinator.getHealthSnapshot();
    res.status(200).json({
      success: true,
      data: {
        buyerSubscriptions: snap.buyerSubscriptions,
        buyerExpiredReservations: snap.buyerExpiredReservations,
        buyerStockCompensations: snap.buyerStockCompensations,
      },
    });
  }
);

export const centralOrdersRoutes = router;
export default router;
