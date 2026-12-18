import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import {
  BonusAllocationAdjustSchema,
  BonusApproveSchema,
  BonusCancelSchema,
  BonusPeriodCloseSchema,
  BonusPeriodCreateSchema,
  BonusPeriodReopenSchema,
  BonusPostSchema,
  BonusRejectSchema,
  BonusReverseSchema,
  BonusReviewSchema,
  BonusSchemeCreateSchema,
  BonusSchemeUpdateSchema,
} from '@dfarm/shared-validation';
import { annualBonusService } from '../../application/services/AnnualBonusService.js';

const router = Router();

function resolveBonusOrgId(req: Request, res: Response): string | undefined {
  const actorRole = String(req.user?.role || '').trim().toUpperCase();
  if (actorRole === 'SUPER_ADMIN' || actorRole === 'PLATFORM_OPERATOR') {
    res.status(403).json({
      success: false,
      error: 'Platform roles cannot access dairy bonus approvals or ledger postings.',
    });
    return undefined;
  }

  const requestedOrg =
    (req.headers['x-dairy-tenant-id'] as string) ||
    (req.headers['x-dairy-id'] as string) ||
    (req.query['organizationId'] as string) ||
    (req.body?.organizationId as string);
  if (requestedOrg && req.user?.organizationId && requestedOrg !== req.user.organizationId) {
    res.status(403).json({ success: false, error: 'Cross-dairy bonus access blocked.' });
    return undefined;
  }
  const orgId = req.user?.organizationId;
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

function rejectIfFarmer(req: Request, res: Response, message: string): boolean {
  if (req.user?.role === 'FARMER_CUSTOMER' || req.user?.actorType === 'CUSTOMER') {
    res.status(403).json({ success: false, error: message });
    return true;
  }
  return false;
}

function formatZodIssues(error: { issues: Array<{ path: PropertyKey[]; message: string }> }): string {
  return error.issues.map((i) => `${i.path.map(String).join('.')}: ${i.message}`).join('; ');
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
  '/my/:allocationId',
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
      const row = await annualBonusService.getFarmerBonusStatementById(
        organizationId,
        String(req.params['allocationId']),
        targetCustomer
      );
      res.json({ success: true, data: row });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/my/:allocationId/pdf',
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
      const pdf = await annualBonusService.generateFarmerBonusStatementPdf(
        organizationId,
        String(req.params['allocationId']),
        targetCustomer,
        req.query['locale'] || req.headers['accept-language']
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.send(pdf.buffer);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/periods',
  authenticate,
  authorizePermission('bonus:read', 'bonus:manage', 'reports:dairy_read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (rejectIfFarmer(req, res, 'Farmers cannot inspect dairy bonus periods.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId) return;
      const periods = await annualBonusService.listPeriods(
        organizationId,
        req.query['financialYear'] as string | undefined
      );
      res.json({ success: true, count: periods.length, data: periods });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/periods',
  authenticate,
  authorizePermission('bonus:manage', 'billing:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (rejectIfFarmer(req, res, 'Farmers cannot manage bonus periods.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BonusPeriodCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodIssues(parsed.error) });
        return;
      }
      const created = await annualBonusService.createPeriod(
        organizationId,
        { userId: req.user.userId, role: req.user.role, fullName: req.user.fullName },
        parsed.data
      );
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/periods/:periodId/close',
  authenticate,
  authorizePermission('bonus:approve'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (rejectIfFarmer(req, res, 'Farmers cannot close bonus periods.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BonusPeriodCloseSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodIssues(parsed.error) });
        return;
      }
      const updated = await annualBonusService.closePeriod(
        organizationId,
        String(req.params['periodId']),
        { userId: req.user.userId, role: req.user.role, fullName: req.user.fullName },
        parsed.data
      );
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/periods/:periodId/reopen',
  authenticate,
  authorizePermission('bonus:approve'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (rejectIfFarmer(req, res, 'Farmers cannot reopen bonus periods.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BonusPeriodReopenSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodIssues(parsed.error) });
        return;
      }
      const updated = await annualBonusService.reopenPeriod(
        organizationId,
        String(req.params['periodId']),
        { userId: req.user.userId, role: req.user.role, fullName: req.user.fullName },
        parsed.data.reason
      );
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

async function handleBonusSummaryReport(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (rejectIfFarmer(req, res, 'Farmers cannot inspect dairy-wide bonus reports.')) return;
    const organizationId = resolveBonusOrgId(req, res);
    if (!organizationId) return;
    const report = await annualBonusService.getBonusAnalyticsReport(organizationId, {
      financialYear: req.query['financialYear'] as string | undefined,
      periodId: req.query['periodId'] as string | undefined,
      centerId: req.query['centerId'] as string | undefined,
    });
    res.json({ success: true, data: report });
  } catch (err) {
    next(err);
  }
}

router.get('/summary', authenticate, authorizePermission('bonus:read', 'bonus:manage', 'reports:dairy_read'), handleBonusSummaryReport);
router.get('/reports/summary', authenticate, authorizePermission('bonus:read', 'bonus:manage', 'reports:dairy_read'), handleBonusSummaryReport);

router.get(
  '/failures',
  authenticate,
  authorizePermission('bonus:read', 'bonus:manage', 'bonus:post', 'reports:dairy_read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (rejectIfFarmer(req, res, 'Farmers cannot inspect bonus posting failures.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId) return;
      const schemeId = String(req.query['schemeId'] || '').trim();
      if (schemeId) {
        const list = await annualBonusService.listPostingFailures(organizationId, schemeId);
        res.json({ success: true, count: list.length, data: list });
        return;
      }
      const report = await annualBonusService.getBonusAnalyticsReport(organizationId);
      res.json({ success: true, count: report.postingFailures.length, data: report.postingFailures });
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
      if (rejectIfFarmer(req, res, 'Use GET /api/v1/bonus/my for farmer bonus statements.')) return;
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
      if (rejectIfFarmer(req, res, 'Farmers cannot create bonus schemes.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BonusSchemeCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodIssues(parsed.error) });
        return;
      }
      const created = await annualBonusService.createScheme(
        organizationId,
        {
          userId: req.user.userId,
          role: req.user.role,
          fullName: req.user.fullName,
          centerId: req.user.centerId,
          centerIds: req.user.centerIds,
        },
        parsed.data
      );
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  }
);

const updateSchemeHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (rejectIfFarmer(req, res, 'Farmers cannot edit bonus schemes.')) return;
    const organizationId = resolveBonusOrgId(req, res);
    if (!organizationId || !req.user?.userId) return;
    const parsed = BonusSchemeUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: formatZodIssues(parsed.error) });
      return;
    }
    const updated = await annualBonusService.updateScheme(
      organizationId,
      String(req.params['schemeId']),
      {
        userId: req.user.userId,
        role: req.user.role,
        fullName: req.user.fullName,
        centerId: req.user.centerId,
        centerIds: req.user.centerIds,
      },
      parsed.data
    );
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
};

router.patch('/schemes/:schemeId', authenticate, authorizePermission('bonus:manage', 'billing:manage'), updateSchemeHandler);
router.put('/schemes/:schemeId', authenticate, authorizePermission('bonus:manage', 'billing:manage'), updateSchemeHandler);

router.get(
  '/schemes/:schemeId/failures',
  authenticate,
  authorizePermission('bonus:read', 'bonus:manage', 'reports:dairy_read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (rejectIfFarmer(req, res, 'Farmers cannot inspect bonus posting failures.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId) return;
      const list = await annualBonusService.listPostingFailures(organizationId, String(req.params['schemeId']));
      res.json({ success: true, count: list.length, data: list });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/schemes/:schemeId/version',
  authenticate,
  authorizePermission('bonus:manage', 'billing:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (rejectIfFarmer(req, res, 'Farmers cannot create new bonus scheme versions.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const created = await annualBonusService.createNewSchemeVersion(
        organizationId,
        String(req.params['schemeId']),
        {
          userId: req.user.userId,
          role: req.user.role,
          fullName: req.user.fullName,
          centerId: req.user.centerId,
          centerIds: req.user.centerIds,
        }
      );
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
      if (rejectIfFarmer(req, res, 'Farmers cannot inspect full dairy bonus rosters.')) return;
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
  '/schemes/:schemeId/calculate',
  authenticate,
  authorizePermission('bonus:manage', 'billing:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (rejectIfFarmer(req, res, 'Farmers cannot calculate bonus schemes.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const detail = await annualBonusService.recalculatePreview(
        organizationId,
        String(req.params['schemeId']),
        { userId: req.user.userId, role: req.user.role, fullName: req.user.fullName },
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined
      );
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
      if (rejectIfFarmer(req, res, 'Farmers cannot recalculate bonus schemes.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const detail = await annualBonusService.recalculatePreview(
        organizationId,
        String(req.params['schemeId']),
        { userId: req.user.userId, role: req.user.role, fullName: req.user.fullName },
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined
      );
      res.json({ success: true, data: detail });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/schemes/:schemeId/allocations/:allocationId/reproduce',
  authenticate,
  authorizePermission('bonus:read', 'bonus:manage', 'reports:dairy_read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (rejectIfFarmer(req, res, 'Farmers cannot inspect full scheme snapshots.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId) return;
      const verification = await annualBonusService.verifyAllocationSnapshot(
        organizationId,
        String(req.params['schemeId']),
        String(req.params['allocationId'])
      );
      res.json({ success: true, data: verification });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/schemes/:schemeId/allocations/:allocationId/reverse',
  authenticate,
  authorizePermission('bonus:approve'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (rejectIfFarmer(req, res, 'Farmers cannot reverse bonus allocations.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BonusReverseSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodIssues(parsed.error) });
        return;
      }
      const detail = await annualBonusService.reverseAllocation(
        organizationId,
        String(req.params['schemeId']),
        String(req.params['allocationId']),
        { userId: req.user.userId, role: req.user.role, fullName: req.user.fullName },
        parsed.data.reason,
        parsed.data.idempotencyKey || (req.headers['x-idempotency-key'] as string | undefined)
      );
      res.json({ success: true, data: detail });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/schemes/:schemeId/snapshots/:allocationId/verify',
  authenticate,
  authorizePermission('bonus:read', 'bonus:manage', 'reports:dairy_read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (rejectIfFarmer(req, res, 'Farmers cannot inspect full scheme snapshots.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId) return;
      const verification = await annualBonusService.verifyAllocationSnapshot(
        organizationId,
        String(req.params['schemeId']),
        String(req.params['allocationId'])
      );
      res.json({ success: true, data: verification });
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
      if (rejectIfFarmer(req, res, 'Farmers cannot adjust bonus allocations.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BonusAllocationAdjustSchema.safeParse({
        adjustedAmount: Number(req.body?.adjustedAmount ?? 0),
        reason: req.body?.reason,
      });
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodIssues(parsed.error) });
        return;
      }
      const detail = await annualBonusService.adjustAllocationAmount(
        organizationId,
        String(req.params['schemeId']),
        String(req.params['allocationId']),
        { userId: req.user.userId, role: req.user.role, fullName: req.user.fullName },
        parsed.data.adjustedAmount,
        parsed.data.reason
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
      if (rejectIfFarmer(req, res, 'Farmers cannot submit bonus schemes.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BonusReviewSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodIssues(parsed.error) });
        return;
      }
      const detail = await annualBonusService.submitScheme(
        organizationId,
        String(req.params['schemeId']),
        { userId: req.user.userId, role: req.user.role, fullName: req.user.fullName },
        parsed.data.reviewNotes
      );
      res.json({ success: true, data: detail });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/schemes/:schemeId/review',
  authenticate,
  authorizePermission('bonus:manage', 'billing:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (rejectIfFarmer(req, res, 'Farmers cannot review bonus schemes.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BonusReviewSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodIssues(parsed.error) });
        return;
      }
      const detail = await annualBonusService.submitScheme(
        organizationId,
        String(req.params['schemeId']),
        { userId: req.user.userId, role: req.user.role, fullName: req.user.fullName },
        parsed.data.reviewNotes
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
  authorizePermission('bonus:approve'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (rejectIfFarmer(req, res, 'Farmers cannot approve bonus schemes.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BonusApproveSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodIssues(parsed.error) });
        return;
      }
      const detail = await annualBonusService.approveScheme(
        organizationId,
        String(req.params['schemeId']),
        { userId: req.user.userId, role: req.user.role, fullName: req.user.fullName },
        parsed.data
      );
      res.json({ success: true, data: detail });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/schemes/:schemeId/reject',
  authenticate,
  authorizePermission('bonus:approve'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (rejectIfFarmer(req, res, 'Farmers cannot reject bonus schemes.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BonusRejectSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodIssues(parsed.error) });
        return;
      }
      const detail = await annualBonusService.rejectScheme(
        organizationId,
        String(req.params['schemeId']),
        { userId: req.user.userId, role: req.user.role, fullName: req.user.fullName },
        parsed.data.reason
      );
      res.json({ success: true, data: detail });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/schemes/:schemeId/cancel',
  authenticate,
  authorizePermission('bonus:manage', 'bonus:approve', 'billing:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (rejectIfFarmer(req, res, 'Farmers cannot cancel bonus schemes.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BonusCancelSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodIssues(parsed.error) });
        return;
      }
      const detail = await annualBonusService.cancelScheme(
        organizationId,
        String(req.params['schemeId']),
        { userId: req.user.userId, role: req.user.role, fullName: req.user.fullName },
        parsed.data.reason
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
  authorizePermission('bonus:post', 'bonus:approve'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (rejectIfFarmer(req, res, 'Farmers cannot post bonus schemes.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BonusPostSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodIssues(parsed.error) });
        return;
      }
      const detail = await annualBonusService.postSchemeToLedger(
        organizationId,
        String(req.params['schemeId']),
        { userId: req.user.userId, role: req.user.role, fullName: req.user.fullName },
        {
          idempotencyKey:
            parsed.data.idempotencyKey || (req.headers['x-idempotency-key'] as string | undefined),
          retryFailedOnly: parsed.data.retryFailedOnly,
        }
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
  authorizePermission('bonus:approve'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (rejectIfFarmer(req, res, 'Farmers cannot reverse bonus schemes.')) return;
      const organizationId = resolveBonusOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BonusReverseSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodIssues(parsed.error) });
        return;
      }
      const detail = await annualBonusService.reverseScheme(
        organizationId,
        String(req.params['schemeId']),
        { userId: req.user.userId, role: req.user.role, fullName: req.user.fullName },
        parsed.data.reason,
        parsed.data.idempotencyKey || (req.headers['x-idempotency-key'] as string | undefined)
      );
      res.json({ success: true, data: detail });
    } catch (err) {
      next(err);
    }
  }
);

export const bonusRoutes = router;
