import { Router, Request, Response, NextFunction } from 'express';
import { tenantDbControlService } from '../../infrastructure/database/TenantDatabaseControlService.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { syncTenantFoundationData } from '../../application/services/TenantFoundationSyncService.js';
import { DomainError } from '../../domain/errors/index.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';

const router = Router({ mergeParams: true });

// Require authenticated platform staff for all direct tenant database endpoints (works even if mounted standalone)
router.use(authenticate, authorizeRoles('SUPER_ADMIN', 'PLATFORM_OPERATOR'));

function getParam(req: Request, name: string): string {
  const raw = req.params[name];
  if (Array.isArray(raw)) return raw[0] || '';
  return raw || '';
}

function getAuditContext(req: Request): {
  userId?: string;
  userRole?: string;
  fullName?: string;
  reason?: string;
  ipAddress?: string;
  correlationId?: string;
} {
  return {
    userId: req.user!.userId,
    userRole: req.user!.role,
    fullName: req.user?.fullName || 'Platform Administrator',
    reason: (req.body?.reason as string) || (req.headers['x-audit-reason'] as string) || 'Super Admin Database Management',
    ipAddress: req.ip,
    correlationId: (req.headers['x-request-id'] as string) || (req.headers['x-correlation-id'] as string),
  };
}

// 1. Database Overview
router.get('/overview', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const dairyId = getParam(req, 'dairyId');
    const overview = await tenantDbControlService.getDatabaseOverview(dairyId);
    res.json({ success: true, data: overview });
  } catch (err) {
    next(err);
  }
});

// 2. All Dynamic Tables Listing
router.get('/tables', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const dairyId = getParam(req, 'dairyId');
    const tables = await tenantDbControlService.listTables(dairyId);
    res.json({ success: true, count: tables.length, data: tables });
  } catch (err) {
    next(err);
  }
});

// 3. Table Schema & Metadata Detail
router.get('/tables/:tableName/schema', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const dairyId = getParam(req, 'dairyId');
    const tableName = getParam(req, 'tableName');
    const schema = await tenantDbControlService.getTableSchema(dairyId, tableName);
    res.json({ success: true, data: schema });
  } catch (err) {
    next(err);
  }
});

router.get('/tables/:tableName', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const dairyId = getParam(req, 'dairyId');
    const tableName = getParam(req, 'tableName');
    const schema = await tenantDbControlService.getTableSchema(dairyId, tableName);
    res.json({ success: true, data: schema });
  } catch (err) {
    next(err);
  }
});

// 4. Paginated Table Records
router.get('/tables/:tableName/records', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const dairyId = getParam(req, 'dairyId');
    const tableName = getParam(req, 'tableName');
    const page = req.query.page ? parseInt(String(req.query.page), 10) : 1;
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 25;
    const search = req.query.search ? String(req.query.search) : undefined;
    const sortBy = req.query.sortBy ? String(req.query.sortBy) : undefined;
    const sortOrder = req.query.sortOrder === 'ASC' ? 'ASC' : 'DESC';
    const filterField = req.query.filterField ? String(req.query.filterField) : undefined;
    const filterValue = req.query.filterValue ? String(req.query.filterValue) : undefined;

    const result = await tenantDbControlService.getTableRecords(dairyId, tableName, {
      page,
      limit,
      search,
      sortBy,
      sortOrder,
      filterField,
      filterValue,
    });

    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

// 5. Single Record Detail
router.get('/tables/:tableName/records/:recordId', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const dairyId = getParam(req, 'dairyId');
    const tableName = getParam(req, 'tableName');
    const recordId = getParam(req, 'recordId');

    const record = await tenantDbControlService.getRecordById(dairyId, tableName, recordId);
    if (!record) {
      res.status(404).json({ success: false, error: `Record '${recordId}' not found in table '${tableName}'.` });
      return;
    }

    res.json({ success: true, data: record });
  } catch (err) {
    next(err);
  }
});

// 6. Controlled Insert Record (Super Admin Only)
router.post('/tables/:tableName/records', authorizeRoles('SUPER_ADMIN'), async (req: Request, res: Response): Promise<void> => {
  try {
    const dairyId = getParam(req, 'dairyId');
    const tableName = getParam(req, 'tableName');
    const data = req.body?.data || req.body;
    const audit = getAuditContext(req);

    const inserted = await tenantDbControlService.insertRecord(dairyId, tableName, data, audit);
    res.status(201).json({ success: true, message: 'Record created successfully', data: inserted });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// 7. Controlled Update Record (Super Admin Only)
router.put('/tables/:tableName/records/:recordId', authorizeRoles('SUPER_ADMIN'), async (req: Request, res: Response): Promise<void> => {
  try {
    const dairyId = getParam(req, 'dairyId');
    const tableName = getParam(req, 'tableName');
    const recordId = getParam(req, 'recordId');
    const updates = req.body?.updates || req.body?.data || req.body;
    const audit = getAuditContext(req);

    const updated = await tenantDbControlService.updateRecord(dairyId, tableName, recordId, updates, audit);
    res.json({ success: true, message: 'Record updated successfully', data: updated });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// 8. Controlled Soft Delete Record (Super Admin Only)
router.delete('/tables/:tableName/records/:recordId', authorizeRoles('SUPER_ADMIN'), async (req: Request, res: Response): Promise<void> => {
  try {
    const dairyId = getParam(req, 'dairyId');
    const tableName = getParam(req, 'tableName');
    const recordId = getParam(req, 'recordId');
    const audit = getAuditContext(req);

    const result = await tenantDbControlService.deleteRecord(dairyId, tableName, recordId, audit);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// 9. Actions: Verify Connection
router.post('/actions/verify-connection', async (req: Request, res: Response): Promise<void> => {
  try {
    const dairyId = getParam(req, 'dairyId');
    const result = await tenantDbControlService.verifyConnection(dairyId);
    res.json({ success: result.success, data: result });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 10. Actions: Validate Schema
router.post('/actions/validate-schema', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const dairyId = getParam(req, 'dairyId');
    const result = await tenantDbControlService.validateSchema(dairyId);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

// 11. Actions: Migration History
router.get('/migrations', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const dairyId = getParam(req, 'dairyId');
    const result = await tenantDbControlService.getMigrationHistory(dairyId);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

// 12. Actions: Retry Provisioning (Super Admin Only)
router.post('/actions/retry-provisioning', authorizeRoles('SUPER_ADMIN'), async (req: Request, res: Response): Promise<void> => {
  try {
    const dairyId = getParam(req, 'dairyId');
    const controlDb = tenantDbManager.getControlPlaneDb();
    const orgRes = await controlDb.query<{ id: string; code: string; name: string }>(
      `SELECT id, code, name FROM organizations WHERE id = $1 LIMIT 1;`,
      [dairyId]
    );
    const dairy = orgRes.rows[0];
    if (!dairy) {
      res.status(404).json({ success: false, code: 'DAIRY_NOT_FOUND', error: `Dairy '${dairyId}' not found.` });
      return;
    }

    const mapping = await tenantDbManager.provisionTenantDatabase({
      dairyId: dairy.id,
      dairyCode: dairy.code,
      dairyName: dairy.name,
      verifyFoundationIfActive: true,
    });
    const foundationSync = await syncTenantFoundationData(dairy.id, {
      trigger: 'RETRY_PROVISIONING',
    });

    res.json({
      success: true,
      message: 'Tenant database provisioning and center synchronization completed.',
      data: mapping,
      foundationSync,
    });
  } catch (err: any) {
    const dairyId = getParam(req, 'dairyId');
    const currentMapping =
      tenantDbManager.getTenantMapping(dairyId) ||
      (await tenantDbManager.resolveTenantMapping(dairyId).catch(() => null));
    const statusCode = err instanceof DomainError ? err.statusCode : 500;
    res.status(statusCode).json({
      success: false,
      code: err instanceof DomainError ? err.code : 'TENANT_PROVISIONING_FAILED',
      error: err?.message || 'Tenant provisioning retry failed.',
      data: currentMapping,
    });
  }
});

// 13. Actions: Reconcile Mapping (Super Admin Only — SA-BUG-011)
router.post('/actions/reconcile-mapping', authorizeRoles('SUPER_ADMIN'), async (req: Request, res: Response): Promise<void> => {
  try {
    const dairyId = getParam(req, 'dairyId');
    const overview = await tenantDbControlService.getDatabaseOverview(dairyId);
    const controlDb = tenantDbManager.getControlPlaneDb();
    const upd = await controlDb.query(
      `UPDATE dairy_database_mappings
       SET last_verified_at = NOW(),
           provisioning_status = CASE WHEN $2 = 'HEALTHY' THEN provisioning_status ELSE provisioning_status END
       WHERE dairy_id = $1
       RETURNING dairy_id, database_name, provisioning_status, schema_version, last_verified_at;`,
      [dairyId, overview.connectionHealth]
    );
    if (upd.rows.length === 0) {
      res.status(404).json({ success: false, code: 'MAPPING_NOT_FOUND', error: 'No tenant database mapping found for this Dairy.' });
      return;
    }
    const drifted = overview.migrationStatus === 'SCHEMA_DRIFT' || overview.connectionHealth !== 'HEALTHY';
    res.json({
      success: true,
      message: drifted
        ? 'Mapping verification completed with drift/health warnings detected.'
        : 'Tenant mapping verified against live database catalog.',
      data: { ...overview, drifted, lastVerifiedAt: upd.rows[0].last_verified_at },
    });
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ success: false, error: err.message });
  }
});

export const tenantDatabaseRoutes = router;
