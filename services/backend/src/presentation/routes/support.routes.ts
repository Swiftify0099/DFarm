import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { SupportTicketCreateSchema } from '@dfarm/shared-validation';
import type { SupportTicketCategory, SupportTicketPriority } from '@dfarm/shared-types';
import { supportHelpdeskService } from '../../application/services/SupportHelpdeskService.js';

const router = Router();

function resolveSupportOrgId(req: Request, res: Response): string | undefined {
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
    res.status(403).json({ success: false, error: 'Cross-dairy helpdesk access blocked.' });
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
    res.status(403).json({
      success: false,
      error: 'Dairy Helpdesk tickets are strictly isolated per dairy tenant, separate from Super Admin diagnostic sessions.',
    });
    return undefined;
  }
  return orgId;
}

router.get(
  '/kb',
  authenticate,
  authorizePermission('helpdesk:read', 'helpdesk:create', 'collections:read', 'ledger:read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId) return;
      const articles = await supportHelpdeskService.listKbArticles(organizationId);
      res.json({ success: true, count: articles.length, data: articles });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/kb',
  authenticate,
  authorizePermission('helpdesk:manage', 'settings:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const article = await supportHelpdeskService.createKbArticle(organizationId, req.user.userId, req.body);
      res.status(201).json({ success: true, data: article });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/sla',
  authenticate,
  authorizePermission('helpdesk:read', 'helpdesk:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId) return;
      const slas = await supportHelpdeskService.getSlaConfigs(organizationId);
      res.json({ success: true, data: slas });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/sla',
  authenticate,
  authorizePermission('helpdesk:manage', 'settings:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const updated = await supportHelpdeskService.upsertSlaConfig(organizationId, req.user.userId, req.body);
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/analytics',
  authenticate,
  authorizePermission('helpdesk:manage', 'reports:dairy_read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (req.user?.role === 'FARMER_CUSTOMER' || req.user?.actorType === 'CUSTOMER') {
        res.status(403).json({ success: false, error: 'Support analytics are restricted to dairy staff.' });
        return;
      }
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId) return;
      const data = await supportHelpdeskService.getAnalytics(organizationId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/tickets',
  authenticate,
  authorizePermission('helpdesk:read', 'helpdesk:create', 'helpdesk:manage', 'ledger:read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId) return;
      const isFarmer = req.user?.role === 'FARMER_CUSTOMER' || req.user?.actorType === 'CUSTOMER';
      const data = await supportHelpdeskService.listTickets(organizationId, {
        status: req.query['status'] as string | undefined,
        category: req.query['category'] as string | undefined,
        priority: req.query['priority'] as string | undefined,
        restrictToCustomerOrUserId: isFarmer
          ? req.user?.userId
          : undefined,
      });
      res.json({ success: true, count: data.length, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/tickets',
  authenticate,
  authorizePermission('helpdesk:create', 'helpdesk:manage', 'ledger:read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = SupportTicketCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
        });
        return;
      }
      const ticket = await supportHelpdeskService.createTicket(
        organizationId,
        {
          userId: req.user.userId,
          customerId: req.user.userId,
          actorType: req.user.actorType,
          fullName: req.user.fullName,
          centerId: req.user.centerId,
        },
        {
          ...parsed.data,
          category: parsed.data.category as SupportTicketCategory,
          priority: parsed.data.priority as SupportTicketPriority,
        }
      );
      res.status(201).json({ success: true, data: ticket });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/tickets/:ticketId',
  authenticate,
  authorizePermission('helpdesk:read', 'helpdesk:manage', 'ledger:read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId) return;
      const isFarmer = req.user?.role === 'FARMER_CUSTOMER' || req.user?.actorType === 'CUSTOMER';
      const detail = await supportHelpdeskService.getTicketDetail(
        organizationId,
        String(req.params['ticketId']),
        isFarmer,
        req.user?.userId
      );
      res.json({ success: true, data: detail });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/tickets/:ticketId/comments',
  authenticate,
  authorizePermission('helpdesk:create', 'helpdesk:manage', 'ledger:read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const comment = await supportHelpdeskService.addComment(
        organizationId,
        String(req.params['ticketId']),
        {
          userId: req.user.userId,
          customerId: req.user.userId,
          role: req.user.role,
          actorType: req.user.actorType,
          fullName: req.user.fullName,
        },
        req.body
      );
      res.status(201).json({ success: true, data: comment });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/tickets/:ticketId',
  authenticate,
  authorizePermission('helpdesk:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const updated = await supportHelpdeskService.updateTicketWorkflow(
        organizationId,
        String(req.params['ticketId']),
        req.user.userId,
        req.body
      );
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

export const supportRoutes = router;
