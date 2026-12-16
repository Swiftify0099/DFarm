import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { resolveStaffCenterScope } from '../middleware/centerScope.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import {
  SupportKbCreateSchema,
  SupportSlaUpdateSchema,
  SupportTicketAttachmentUploadSchema,
  SupportTicketCloseSchema,
  SupportTicketCreateSchema,
  SupportTicketReopenSchema,
  SupportTicketReplySchema,
  SupportTicketWorkflowSchema,
} from '@dfarm/shared-validation';
import type { SupportTicketCategory, SupportTicketPriority } from '@dfarm/shared-types';
import { supportHelpdeskService, type SupportActorContext } from '../../application/services/SupportHelpdeskService.js';

const router = Router();

function formatZodError(error: { issues: Array<{ path: PropertyKey[]; message: string }> }): string {
  return error.issues.map((i) => `${i.path.map(String).join('.')}: ${i.message}`).join('; ');
}

function buildSupportActor(req: Request): SupportActorContext {
  return {
    userId: req.user!.userId,
    customerId: req.user?.globalCustomerId || req.user!.userId,
    role: req.user?.role,
    actorType: req.user?.actorType === 'CUSTOMER' ? 'CUSTOMER' : 'STAFF',
    fullName: req.user?.fullName,
    centerId: req.user?.centerId,
    centerIds: req.user?.centerIds,
    permissions: req.user?.permissions,
  };
}

function resolveSupportOrgId(req: Request, res: Response): string | undefined {
  const actorRole = String(req.user?.role || '').trim().toUpperCase();
  if (actorRole === 'SUPER_ADMIN' || actorRole === 'PLATFORM_OPERATOR') {
    res.status(403).json({
      success: false,
      error: 'Platform roles must use /api/v1/super-admin/support-tickets and cannot access tenant dairy helpdesk endpoints.',
    });
    return undefined;
  }

  const requestedOrg =
    (req.headers['x-dairy-tenant-id'] as string) ||
    (req.headers['x-dairy-id'] as string) ||
    (req.query['organizationId'] as string) ||
    (req.body?.organizationId as string);
  if (requestedOrg && req.user?.organizationId && requestedOrg !== req.user.organizationId) {
    res.status(403).json({ success: false, error: 'Cross-dairy helpdesk access blocked.' });
    return undefined;
  }
  const orgId = req.user?.organizationId;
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
      const articles = await supportHelpdeskService.listKbArticles(
        organizationId,
        req.query['category'] as string | undefined,
        req.query['search'] as string | undefined
      );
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
      if (req.user?.role === 'FARMER_CUSTOMER' || req.user?.actorType === 'CUSTOMER') {
        res.status(403).json({ success: false, error: 'Farmers cannot publish KB articles.' });
        return;
      }
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = SupportKbCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodError(parsed.error) });
        return;
      }
      const article = await supportHelpdeskService.createKbArticle(organizationId, req.user.userId, parsed.data);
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
      if (req.user?.role === 'FARMER_CUSTOMER' || req.user?.actorType === 'CUSTOMER') {
        res.status(403).json({ success: false, error: 'Farmers cannot modify SLA configurations.' });
        return;
      }
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = SupportSlaUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodError(parsed.error) });
        return;
      }
      const updated = await supportHelpdeskService.upsertSlaConfig(organizationId, req.user.userId, parsed.data);
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/sla/evaluate',
  authenticate,
  authorizePermission('helpdesk:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (req.user?.role === 'FARMER_CUSTOMER' || req.user?.actorType === 'CUSTOMER') {
        res.status(403).json({ success: false, error: 'SLA evaluation is restricted to dairy staff.' });
        return;
      }
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId) return;

      const requestedCenterId =
        (typeof req.body?.centerId === 'string' ? req.body.centerId : undefined) ||
        (req.query['centerId'] as string | undefined);
      const requestedAll =
        String(req.query['allCenters'] || '').trim().toLowerCase() === 'true' ||
        String(req.query['scope'] || '').trim().toUpperCase() === 'ALL';

      const evalScope = await resolveStaffCenterScope(req, {
        requestedCenterId,
        requestedAll,
        organizationId,
        requireOrganizationWide: true,
        requiredOrgPermissions: ['helpdesk:manage'],
        allowSuperAdmin: false,
      });

      const nowMs =
        typeof req.body?.nowIso === 'string' && !Number.isNaN(Date.parse(req.body.nowIso))
          ? Date.parse(req.body.nowIso)
          : undefined;
      const outcome = await supportHelpdeskService.evaluateSlaBreaches(organizationId, nowMs, {
        actor: buildSupportActor(req),
        centerId: evalScope.requestedCenterId ?? undefined,
      });
      res.json({ success: true, data: outcome });
    } catch (err) {
      next(err);
    }
  }
);

const slaReportHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (req.user?.role === 'FARMER_CUSTOMER' || req.user?.actorType === 'CUSTOMER') {
      res.status(403).json({ success: false, error: 'Support analytics are restricted to dairy staff.' });
      return;
    }
    const organizationId = resolveSupportOrgId(req, res);
    if (!organizationId) return;

    const analyticsPermissions = ['helpdesk:manage', 'reports:dairy_read'] as const;
    const requestedCenterId = req.query['centerId'] as string | undefined;
    const requestedAll =
      String(req.query['allCenters'] || '').trim().toLowerCase() === 'true' ||
      String(req.query['scope'] || '').trim().toUpperCase() === 'ALL';

    const centerScope = await resolveStaffCenterScope(req, {
      requestedCenterId,
      requestedAll,
      organizationId,
      requiredOrgPermissions: analyticsPermissions,
      requiredCenterPermissions: analyticsPermissions,
      allowSuperAdmin: false,
    });

    const data = await supportHelpdeskService.getAnalytics(organizationId, {
      centerId: centerScope.requestedCenterId ?? undefined,
      requestedAll,
      fromDate: req.query['fromDate'] as string | undefined,
      toDate: req.query['toDate'] as string | undefined,
      actor: buildSupportActor(req),
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

router.get('/analytics', authenticate, authorizePermission('helpdesk:manage', 'reports:dairy_read'), slaReportHandler);
router.get('/reports/sla', authenticate, authorizePermission('helpdesk:manage', 'reports:dairy_read'), slaReportHandler);

router.get(
  '/notifications',
  authenticate,
  authorizePermission('helpdesk:read', 'helpdesk:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId) return;
      if (req.user?.role === 'FARMER_CUSTOMER' || req.user?.actorType === 'CUSTOMER') {
        res.status(403).json({ success: false, error: 'Use /api/v1/notifications for farmer notifications.' });
        return;
      }
      const data = await supportHelpdeskService.listStaffNotifications(organizationId, req.user?.userId);
      res.json({ success: true, count: data.length, data });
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
      const actor = buildSupportActor(req);
      const data = await supportHelpdeskService.listTickets(organizationId, {
        status: req.query['status'] as string | undefined,
        category: req.query['category'] as string | undefined,
        priority: req.query['priority'] as string | undefined,
        centerId: req.query['centerId'] as string | undefined,
        assignedToMe: String(req.query['assignedToMe'] || '').toLowerCase() === 'true',
        unassigned: String(req.query['unassigned'] || '').toLowerCase() === 'true',
        escalated: String(req.query['escalated'] || '').toLowerCase() === 'true',
        slaBreached: String(req.query['slaBreached'] || '').toLowerCase() === 'true',
        search: req.query['search'] as string | undefined,
        restrictToCustomerOrUserId: isFarmer ? req.user?.userId : undefined,
        actor,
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
          error: formatZodError(parsed.error),
        });
        return;
      }
      const ticket = await supportHelpdeskService.createTicket(
        organizationId,
        buildSupportActor(req),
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
        req.user?.userId,
        buildSupportActor(req)
      );
      res.json({ success: true, data: detail });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/tickets/:ticketId/history',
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
        req.user?.userId,
        buildSupportActor(req)
      );
      res.json({ success: true, count: detail.history.length, data: detail.history });
    } catch (err) {
      next(err);
    }
  }
);

const replyHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const organizationId = resolveSupportOrgId(req, res);
    if (!organizationId || !req.user?.userId) return;
    const parsed = SupportTicketReplySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: formatZodError(parsed.error) });
      return;
    }
    const comment = await supportHelpdeskService.addComment(
      organizationId,
      String(req.params['ticketId']),
      buildSupportActor(req),
      {
        ...parsed.data,
        idempotencyKey: req.headers['x-idempotency-key'] as string | undefined,
      }
    );
    res.status(201).json({ success: true, data: comment });
  } catch (err) {
    next(err);
  }
};

router.post(
  '/tickets/:ticketId/comments',
  authenticate,
  authorizePermission('helpdesk:create', 'helpdesk:manage', 'ledger:read'),
  replyHandler
);

router.post(
  '/tickets/:ticketId/messages',
  authenticate,
  authorizePermission('helpdesk:create', 'helpdesk:manage', 'ledger:read'),
  replyHandler
);

router.post(
  '/tickets/:ticketId/attachments',
  authenticate,
  authorizePermission('helpdesk:create', 'helpdesk:manage', 'ledger:read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = SupportTicketAttachmentUploadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodError(parsed.error) });
        return;
      }
      const created = await supportHelpdeskService.uploadAttachment(
        organizationId,
        String(req.params['ticketId']),
        buildSupportActor(req),
        parsed.data
      );
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/tickets/:ticketId/attachments/:attachmentId/signed-url',
  authenticate,
  authorizePermission('helpdesk:read', 'helpdesk:manage', 'ledger:read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const urlInfo = await supportHelpdeskService.createSignedAttachmentUrl(
        organizationId,
        String(req.params['ticketId']),
        String(req.params['attachmentId']),
        buildSupportActor(req)
      );
      res.json({ success: true, data: urlInfo });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/tickets/:ticketId/attachments/:attachmentId/download',
  authenticate,
  authorizePermission('helpdesk:read', 'helpdesk:manage', 'ledger:read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const signedToken = req.query['token'] as string | undefined;
      const file = await supportHelpdeskService.getAuthorizedAttachmentDownload(
        organizationId,
        String(req.params['ticketId']),
        String(req.params['attachmentId']),
        buildSupportActor(req),
        signedToken
      );
      res.setHeader('Content-Type', file.metadata.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${file.metadata.originalFilename.replace(/"/g, '')}"`
      );
      res.send(file.buffer);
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
      const parsed = SupportTicketWorkflowSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodError(parsed.error) });
        return;
      }
      const updated = await supportHelpdeskService.updateTicketWorkflow(
        organizationId,
        String(req.params['ticketId']),
        buildSupportActor(req),
        {
          ...parsed.data,
          idempotencyKey: req.headers['x-idempotency-key'] as string | undefined,
        }
      );
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/tickets/:ticketId/assign',
  authenticate,
  authorizePermission('helpdesk:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = SupportTicketWorkflowSchema.safeParse({
        assignedToUserId: req.body?.assignedToUserId ?? null,
        assignedToName: req.body?.assignedToName ?? null,
        reason: req.body?.reason,
      });
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodError(parsed.error) });
        return;
      }
      const updated = await supportHelpdeskService.updateTicketWorkflow(
        organizationId,
        String(req.params['ticketId']),
        buildSupportActor(req),
        parsed.data
      );
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/tickets/:ticketId/escalate',
  authenticate,
  authorizePermission('helpdesk:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = SupportTicketWorkflowSchema.safeParse({
        escalate: true,
        escalationTarget: req.body?.escalationTarget || 'INTERNAL',
        escalationReason: req.body?.escalationReason || req.body?.reason,
      });
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodError(parsed.error) });
        return;
      }
      const updated = await supportHelpdeskService.updateTicketWorkflow(
        organizationId,
        String(req.params['ticketId']),
        buildSupportActor(req),
        parsed.data
      );
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/tickets/:ticketId/resolve',
  authenticate,
  authorizePermission('helpdesk:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = SupportTicketWorkflowSchema.safeParse({
        status: 'RESOLVED',
        resolutionSummary: req.body?.resolutionSummary || req.body?.reason,
      });
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodError(parsed.error) });
        return;
      }
      const updated = await supportHelpdeskService.updateTicketWorkflow(
        organizationId,
        String(req.params['ticketId']),
        buildSupportActor(req),
        parsed.data
      );
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/tickets/:ticketId/close',
  authenticate,
  authorizePermission('helpdesk:create', 'helpdesk:manage', 'ledger:read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = SupportTicketCloseSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodError(parsed.error) });
        return;
      }
      const updated = await supportHelpdeskService.closeTicketByActor(
        organizationId,
        String(req.params['ticketId']),
        buildSupportActor(req),
        parsed.data.reason
      );
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/tickets/:ticketId/reopen',
  authenticate,
  authorizePermission('helpdesk:create', 'helpdesk:manage', 'ledger:read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSupportOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = SupportTicketReopenSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: formatZodError(parsed.error) });
        return;
      }
      const updated = await supportHelpdeskService.reopenTicket(
        organizationId,
        String(req.params['ticketId']),
        buildSupportActor(req),
        parsed.data.reason
      );
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

export const supportRoutes = router;
