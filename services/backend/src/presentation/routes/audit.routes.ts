import { Router, Request, Response, NextFunction } from 'express';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { getStrictPaymentTenantDb } from '../../modules/payments/tenant-payment-context.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';

const router = Router();

router.get(
  '/',
  authenticate,
  authorizePermission('dairy:read_staff', 'dairy:manage_staff', 'audit:read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const requestedOrg =
        (req.headers['x-dairy-tenant-id'] as string) ||
        (req.headers['x-dairy-id'] as string) ||
        (req.query['organizationId'] as string);
      if (requestedOrg && req.user?.organizationId && requestedOrg !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
        res.status(403).json({ success: false, error: 'Cross-dairy audit query blocked.' });
        return;
      }
      const organizationId = req.user?.role === 'SUPER_ADMIN'
        ? (requestedOrg || req.user?.organizationId)
        : req.user?.organizationId;
      if (!organizationId) {
        res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
        return;
      }
      if (tenantDbManager.isPlatformFederationDairy(organizationId)) {
        res.status(403).json({
          success: false,
          error: 'Dairy operational audit logs require a concrete dairy organization context.',
        });
        return;
      }

      const tenantDb = await getStrictPaymentTenantDb(organizationId);
      const result = await tenantDb.query(
        `SELECT al.id,
                al.action,
                al.entity_type,
                al.entity_id,
                al.old_values,
                al.new_values,
                al.ip_address,
                al.created_at,
                u.full_name AS operator_name,
                u.role AS operator_role
         FROM audit_logs al
         LEFT JOIN users u ON u.id = al.user_id
         WHERE al.organization_id = $1
         ORDER BY al.created_at DESC
         LIMIT 100;`,
        [organizationId]
      );

      const logs = result.rows.map((row: any) => ({
        id: row.id,
        timestamp: row.created_at ? new Date(row.created_at).toISOString() : null,
        action: row.action,
        entityType: row.entity_type,
        entityId: row.entity_id,
        operator: row.operator_name || 'System',
        operatorRole: row.operator_role || null,
        ipAddress: row.ip_address || null,
        details: row.new_values || row.old_values || null,
      }));

      res.json({ success: true, count: logs.length, data: logs });
    } catch (err) {
      next(err);
    }
  }
);

export const auditRoutes = router;
