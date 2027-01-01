import { Router, Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import {
  BUYER_PAYMENT_METHODS,
  BUYER_SUBSCRIPTION_FREQUENCIES,
} from '@dfarm/shared-types';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission, authorizeRoles } from '../middleware/authorize.js';
import { buyerMembershipRepository } from '../../infrastructure/repositories/PostgresBuyerMembershipRepository.js';
import { buyerOrderService } from '../../application/services/BuyerOrderService.js';
import { buyerSubscriptionService } from '../../application/services/BuyerSubscriptionService.js';
import { ForbiddenError } from '../../shared/errors/app-error.js';

const router = Router();

const checkoutLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
});

const CheckoutItemSchema = z.object({
  ownershipType: z.enum(['DAIRY_MILK', 'DAIRY_STORE', 'DFARM_STORE']),
  productId: z.string().trim().min(1).max(100),
  quantity: z.number().finite().positive().max(500),
  expectedUnitPrice: z.number().finite().min(0).optional(),
});

const QuoteSchema = z.object({
  addressId: z.string().uuid(),
  items: z.array(CheckoutItemSchema).min(1).max(50),
  selectedSlots: z.record(z.string(), z.string()).optional(),
});

const PlaceCheckoutSchema = z.object({
  idempotencyKey: z.string().trim().min(4).max(128),
  addressId: z.string().uuid(),
  items: z.array(CheckoutItemSchema).min(1).max(50),
  paymentMethod: z.enum(BUYER_PAYMENT_METHODS),
  selectedSlots: z.record(z.string(), z.string()).optional(),
  confirmPriceChanges: z.boolean().optional(),
});

const CancelOrderSchema = z.object({
  reason: z.string().trim().max(250).optional(),
});

const CreateSubscriptionSchema = z.object({
  sourceType: z.enum(['DAIRY_MILK', 'DAIRY_STORE', 'DFARM_STORE']),
  productId: z.string().trim().min(1).max(100),
  quantity: z.number().finite().positive().max(100),
  frequency: z.enum(BUYER_SUBSCRIPTION_FREQUENCIES),
  addressId: z.string().uuid(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  deliverySlotCode: z.string().trim().max(40).optional().nullable(),
});

const SkipDateSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

function getParam(req: Request, name: string): string {
  const v = req.params[name];
  return Array.isArray(v) ? v[0] || '' : v || '';
}

async function resolveBuyerScope(req: Request) {
  const membershipId = req.user?.buyerMembershipId || '';
  const sessionOrgId = String(req.user?.organizationId || '').trim();
  if (!membershipId || !sessionOrgId) {
    throw new ForbiddenError('Active Milk Buyer membership context is required.', 'BUYER_CONTEXT_REQUIRED');
  }

  // Block client attempts to spoof tenant or buyer ownership via headers, query, or payload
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
    scope: {
      globalCustomerId: record.globalCustomerId,
      buyerMembershipId: record.id,
      organizationId: record.organizationId,
    },
    buyerName: record.displayName,
    buyerPhone: record.phoneNumber,
  };
}

router.use(authenticate, authorizeRoles('MILK_BUYER'));

router.post(
  '/checkout/quote',
  checkoutLimiter,
  authorizePermission('buyer:orders:create'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { scope } = await resolveBuyerScope(req);
      const parsed = QuoteSchema.parse(req.body);
      const data = await buyerOrderService.calculateQuote(scope, parsed);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/checkout/place',
  checkoutLimiter,
  authorizePermission('buyer:orders:create'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { scope, buyerName, buyerPhone } = await resolveBuyerScope(req);
      const parsed = PlaceCheckoutSchema.parse(req.body);
      const data = await buyerOrderService.placeCheckout(scope, {
        ...parsed,
        buyerName,
        buyerPhone,
      });
      res.status(data.isDuplicate ? 200 : 201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/checkouts',
  authorizePermission('buyer:orders:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { scope } = await resolveBuyerScope(req);
      const data = await buyerOrderService.listBuyerCheckouts(scope);
      res.status(200).json({ success: true, count: data.length, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/checkouts/by-idempotency/:idempotencyKey',
  authorizePermission('buyer:orders:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { scope } = await resolveBuyerScope(req);
      const data = await buyerOrderService.getBuyerCheckoutByIdempotencyKey(
        scope,
        getParam(req, 'idempotencyKey')
      );
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/checkouts/:checkoutId',
  authorizePermission('buyer:orders:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { scope } = await resolveBuyerScope(req);
      const data = await buyerOrderService.getBuyerCheckoutDetail(scope, getParam(req, 'checkoutId'));
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/orders/:orderId',
  authorizePermission('buyer:orders:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { scope } = await resolveBuyerScope(req);
      const data = await buyerOrderService.getBuyerOrderDetail(scope, getParam(req, 'orderId'));
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/orders/:orderId/cancel',
  authorizePermission('buyer:orders:create'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { scope } = await resolveBuyerScope(req);
      const parsed = CancelOrderSchema.parse(req.body || {});
      const data = await buyerOrderService.transitionOrderStatus({
        orderId: getParam(req, 'orderId'),
        targetStatus: 'CANCELLED',
        actorType: 'CUSTOMER',
        actorRole: 'MILK_BUYER',
        actorUserId: scope.globalCustomerId,
        sellerScope: 'BUYER',
        buyerMembershipId: scope.buyerMembershipId,
        reason: parsed.reason || 'Cancelled by buyer',
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// ==============================================================================
// BUYER SUBSCRIPTIONS
// ==============================================================================
router.get(
  '/subscriptions',
  authorizePermission('buyer:subscription:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { scope } = await resolveBuyerScope(req);
      const data = await buyerSubscriptionService.listForBuyer(scope);
      res.status(200).json({ success: true, count: data.length, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/subscriptions',
  authorizePermission('buyer:subscription:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { scope } = await resolveBuyerScope(req);
      const parsed = CreateSubscriptionSchema.parse(req.body);
      const data = await buyerSubscriptionService.createSubscription(scope, parsed);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/subscriptions/:id/pause',
  authorizePermission('buyer:subscription:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { scope } = await resolveBuyerScope(req);
      const data = await buyerSubscriptionService.updateStatus(scope, getParam(req, 'id'), 'PAUSED');
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/subscriptions/:id/resume',
  authorizePermission('buyer:subscription:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { scope } = await resolveBuyerScope(req);
      const data = await buyerSubscriptionService.updateStatus(scope, getParam(req, 'id'), 'ACTIVE');
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/subscriptions/:id/skip',
  authorizePermission('buyer:subscription:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { scope } = await resolveBuyerScope(req);
      const parsed = SkipDateSchema.parse(req.body);
      const data = await buyerSubscriptionService.skipDate(scope, getParam(req, 'id'), parsed.date);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/subscriptions/:id/cancel',
  authorizePermission('buyer:subscription:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { scope } = await resolveBuyerScope(req);
      const data = await buyerSubscriptionService.updateStatus(scope, getParam(req, 'id'), 'CANCELLED');
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export const buyerOrdersRoutes = router;
export default router;
