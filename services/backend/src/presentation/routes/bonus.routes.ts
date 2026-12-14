import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { BonusSchemeCreateSchema } from '@dfarm/shared-validation';
import { annualBonusService } from '../../application/services/AnnualBonusService.js';

const router = Router();

function resolveBonusOrgId(req: Request, res: Response): string | undefined {
  const requestedOrg =
    (req.headers['x-dairy-tenant-id'] as string) ||
    (req.headers['x-dairy-id'] as string) ||
    (req.query['organizationId'] as string) ||
    (req.body?.organizationId as string);
  if (
    requestedOrg &&
    req.user?.organizationId &&
    requestedOrg !== req.user.organizationId &&
    req.user?.role !== 'SUPER_ADMIN'
  ) {
    res.status(403).json({ success: false, error: 'Cross-dairy bonus access blocked.' });
    return undefined;
  }
  const orgId =
    req.user?.role === 'SUPER_ADMIN'
      ? requestedOrg || req.user?.organizationId
      : req.user?.organizationId;
  if (!orgId) {
    res.status(400).json({ success: false, error: 'organizationId is required.' });
    return undefined;
  }
  if (tenantDbManager.isPlatformFederationDairy(orgId)) {
    res.status(403).json({ success: false, error: 'Bonus schemes require an isolated dairy tenant.' });
    return undefined;
  }
  return orgId;
}

router.get(
  '/my',
  authenticate,
  authorizePermission('bonus:read', 'ledger:read', 'billing:read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId) return;
      const targetCustomer =
        req.user?.role === 'FARMER_CUSTOMER' || req.user?.actorType === 'CUSTOMER'
          ? req.user.globalCustomerId || req.user.userId
          : (req.query['customerId'] as string) || req.user?.userId;
      if (!targetCustomer) {
        res.status(400).json({ success: false, error: 'customerId is required.' });
        return;
      }
      const rows = await annualBonusService.listFarmerBonusStatements(organizationId, targetCustomer);
      res.json({ success: true, count: rows.length, data: rows });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/schemes',
  authenticate,
  authorizePermission('bonus:read', 'bonus:manage', 'reports:dairy_read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (req.user?.role === 'FARMER_CUSTOMER' || req.user?.actorType === 'CUSTOMER') {
        res.status(403).json({ success: false, error: 'Use GET /api/v1/bonus/my for farmer bonus statements.' });
        return;
      }
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId) return;
      const list = await annualBonusService.listSchemes(
        organizationId,
        req.query['financialYear'] as string | undefined
      );
      res.json({ success: true, count: list.length, data: list });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/schemes',
  authenticate,
  authorizePermission('bonus:manage', 'billing:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BonusSchemeCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
        });
        return;
      }
      const created = await annualBonusService.createScheme(organizationId, req.user.userId, parsed.data);
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/schemes/:schemeId',
  authenticate,
  authorizePermission('bonus:read', 'bonus:manage', 'reports:dairy_read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (req.user?.role === 'FARMER_CUSTOMER' || req.user?.actorType === 'CUSTOMER') {
        res.status(403).json({ success: false, error: 'Farmers cannot inspect full dairy bonus rosters.' });
        return;
      }
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId) return;
      const detail = await annualBonusService.getSchemeDetail(organizationId, String(req.params['schemeId']));
      res.json({ success: true, data: detail });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/schemes/:schemeId/recalculate',
  authenticate,
  authorizePermission('bonus:manage', 'billing:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const detail = await annualBonusService.recalculatePreview(
        organizationId,
        String(req.params['schemeId']),
        req.user.userId
      );
      res.json({ success: true, data: detail });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/schemes/:schemeId/allocations/:allocationId',
  authenticate,
  authorizePermission('bonus:manage', 'billing:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const adjustedAmount = Number(req.body?.adjustedAmount ?? 0);
      if (!Number.isFinite(adjustedAmount)) {
        res.status(400).json({ success: false, error: 'Valid adjustedAmount number is required.' });
        return;
      }
      const detail = await annualBonusService.adjustAllocationAmount(
        organizationId,
        String(req.params['schemeId']),
        String(req.params['allocationId']),
        req.user.userId,
        adjustedAmount,
        req.body?.reason
      );
      res.json({ success: true, data: detail });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/schemes/:schemeId/submit',
  authenticate,
  authorizePermission('bonus:manage', 'billing:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const detail = await annualBonusService.submitScheme(
        organizationId,
        String(req.params['schemeId']),
        req.user.userId
      );
      res.json({ success: true, data: detail });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/schemes/:schemeId/approve',
  authenticate,
  authorizePermission('bonus:approve', 'payouts:approve'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const detail = await annualBonusService.approveScheme(
        organizationId,
        String(req.params['schemeId']),
        { userId: req.user.userId, role: req.user.role }
      );
      res.json({ success: true, data: detail });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/schemes/:schemeId/post',
  authenticate,
  authorizePermission('bonus:post', 'bonus:approve', 'payouts:approve'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const detail = await annualBonusService.postSchemeToLedger(
        organizationId,
        String(req.params['schemeId']),
        req.user.userId
      );
      res.json({ success: true, data: detail });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/schemes/:schemeId/reverse',
  authenticate,
  authorizePermission('bonus:approve', 'payouts:approve'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const detail = await annualBonusService.reverseScheme(
        organizationId,
        String(req.params['schemeId']),
        req.user.userId,
        String(req.body?.reason || '')
      );
      res.json({ success: true, data: detail });
    } catch (err) {
      next(err);
    }
  }
);

export const bonusRoutes = router;
