import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { requirePermission } from '../middleware/authorize.js';
import {
  BulkBuyerType,
} from '@dfarm/shared-types';
import {
  BulkBuyerDeactivateSchema,
  BulkBuyerRateAgreementSchema,
  BulkDispatchCancelSchema,
  BulkDispatchCreateSchema,
  BulkDispatchReceiveSchema,
  BulkDispatchSettlementReverseSchema,
  BulkDispatchSettlementSchema,
  BulkMilkBuyerSchema,
  BulkMilkBuyerUpdateSchema,
  DairyMilkSaleCreateSchema,
  DairySalesRateConfigSchema,
  RetailMilkSaleCancelSchema,
  RetailMilkSaleCorrectSchema,
  RetailMilkSaleCreateSchema,
  RetailMilkSalePaymentSchema,
  RetailMilkSaleReturnSchema,
  SnfFormulaConfigSchema,
} from '@dfarm/shared-validation';
import { dairyMilkSaleService } from '../../application/services/DairyMilkSaleService.js';
import { snfFormulaService } from '../../application/services/SnfFormulaService.js';
import { retailAndBulkMilkSalesService, SalesActorContext } from '../../application/services/RetailAndBulkMilkSalesService.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';

export const dairySalesRoutes = Router();

// 1. Active & historical Dairy Milk Sales Rates (separate from farmer buy rates)
dairySalesRoutes.get(
  '/rates',
  authenticate,
  requirePermission(
    'MANAGE_DAIRY_SALES_RATES',
    'sales:milk_debit',
    'sales:read',
    'collections:intake',
    'collections:read',
    'VIEW_RATE_CHARTS',
    'rate_charts:read',
    'settings:manage',
    'collections:record_dairy_sale',
    'collections:create_milk_intake',
    'sales:manage_rates',
    'rates:view'
  ),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = req.user?.organizationId;
      if (!organizationId) {
        res.status(400).json({ success: false, error: 'organizationId is required.' });
        return;
      }
      const centerId = (req.query['centerId'] as string) || req.user?.centerId || null;
      const includeHistory = req.query['history'] === 'true';
      const activeRates = await dairyMilkSaleService.getActiveSalesRates(organizationId, centerId);
      const history = includeHistory ? await dairyMilkSaleService.listAllSalesRates(organizationId) : undefined;
      res.json({
        success: true,
        data: activeRates,
        ...(history ? { history } : {}),
      });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.post(
  '/rates',
  authenticate,
  requirePermission(
    'MANAGE_DAIRY_SALES_RATES',
    'settings:manage',
    'rate_charts:manage',
    'sales:manage_rates',
    'rates:create'
  ),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = req.user?.organizationId;
      if (!organizationId) {
        res.status(400).json({ success: false, error: 'organizationId is required.' });
        return;
      }
      const parsed = DairySalesRateConfigSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
        });
        return;
      }
      const saved = await dairyMilkSaleService.upsertSalesRate({
        organizationId,
        centerId: parsed.data.centerId || null,
        milkCategory: parsed.data.milkCategory,
        ratePerLiter: parsed.data.ratePerLiter,
        pricingMode: parsed.data.pricingMode,
        fatFactor: parsed.data.fatFactor,
        snfFactor: parsed.data.snfFactor,
        effectiveFrom: parsed.data.effectiveFrom,
        actorId: req.user?.userId,
      });
      res.status(201).json({ success: true, data: saved });
    } catch (err) {
      next(err);
    }
  }
);

// 2. Record a single Dairy Milk Sale / Debit via DAIRY_MILK_DEBIT RFID card
dairySalesRoutes.post(
  '/',
  authenticate,
  requirePermission(
    'sales:milk_debit',
    'collections:intake',
    'collections:record_dairy_sale',
    'collections:create_milk_intake'
  ),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = req.user?.organizationId;
      if (!organizationId) {
        res.status(400).json({ success: false, error: 'organizationId is required.' });
        return;
      }
      const parsed = DairyMilkSaleCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          code: 'VALIDATION_ERROR',
          error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
        });
        return;
      }
      const d = parsed.data;
      const result = await dairyMilkSaleService.recordSale({
        organizationId,
        centerId: d.centerId || req.user?.centerId,
        sessionId: d.sessionId,
        cardUid: d.cardUid,
        milkCategory: d.milkCategory,
        quantityLiters: d.quantityLiters,
        fatPercentage: d.fatPercentage,
        snfPercentage: d.snfPercentage,
        clrDensity: d.clrDensity,
        appliedRatePerLiter: d.appliedRatePerLiter,
        totalAmount: d.totalAmount,
        businessDate: d.businessDate,
        shift: d.shift,
        deviceCapturedAt: d.deviceCapturedAt,
        deviceId: d.deviceId,
        weightSource: d.weightSource,
        fatSource: d.fatSource,
        snfSource: d.snfSource,
        clrSource: d.clrSource,
        rawScaleFrame: d.rawScaleFrame,
        rawAnalyzerFrame: d.rawAnalyzerFrame,
        clientSaleUuid: d.clientSaleUuid,
        idempotencyKey: d.idempotencyKey,
        actorId: req.user?.userId,
        actorName: req.user?.fullName,
      });
      res.status(result.isIdempotentReplay ? 200 : 201).json({
        success: true,
        isIdempotentReplay: result.isIdempotentReplay,
        data: result.sale,
      });
    } catch (err) {
      next(err);
    }
  }
);

// 3. Bulk Idempotent Offline Dairy Milk Sales Sync
dairySalesRoutes.post(
  '/sync/bulk',
  authenticate,
  requirePermission(
    'sales:milk_debit',
    'collections:intake',
    'collections:record_dairy_sale',
    'collections:create_milk_intake',
    'collections:sync_offline_batch'
  ),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = req.user?.organizationId;
      if (!organizationId) {
        res.status(400).json({ success: false, error: 'organizationId is required.' });
        return;
      }
      const items = Array.isArray(req.body?.transactions)
        ? req.body.transactions
        : Array.isArray(req.body?.sales)
        ? req.body.sales
        : [];
      if (items.length === 0) {
        res.status(400).json({ success: false, error: 'sales/transactions array must be non-empty.' });
        return;
      }

      const results: any[] = [];
      let accepted = 0;
      let replayed = 0;
      let rejected = 0;

      for (const rawItem of items) {
        const parsed = DairyMilkSaleCreateSchema.safeParse(rawItem);
        if (!parsed.success) {
          rejected++;
          results.push({
            idempotencyKey: rawItem?.idempotencyKey || 'UNKNOWN',
            clientSaleUuid: rawItem?.clientSaleUuid,
            status: 'REJECTED',
            error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
          });
          continue;
        }
        try {
          const d = parsed.data;
          const out = await dairyMilkSaleService.recordSale({
            organizationId,
            centerId: d.centerId || req.user?.centerId,
            sessionId: d.sessionId,
            cardUid: d.cardUid,
            milkCategory: d.milkCategory,
            quantityLiters: d.quantityLiters,
            fatPercentage: d.fatPercentage,
            snfPercentage: d.snfPercentage,
            clrDensity: d.clrDensity,
            appliedRatePerLiter: d.appliedRatePerLiter,
            totalAmount: d.totalAmount,
            businessDate: d.businessDate,
            shift: d.shift,
            deviceCapturedAt: d.deviceCapturedAt,
            deviceId: d.deviceId,
            weightSource: d.weightSource,
            fatSource: d.fatSource,
            snfSource: d.snfSource,
            clrSource: d.clrSource,
            rawScaleFrame: d.rawScaleFrame,
            rawAnalyzerFrame: d.rawAnalyzerFrame,
            clientSaleUuid: d.clientSaleUuid,
            idempotencyKey: d.idempotencyKey,
            actorId: req.user?.userId,
            actorName: req.user?.fullName,
          });
          if (out.isIdempotentReplay) {
            replayed++;
          } else {
            accepted++;
          }
          results.push({
            idempotencyKey: d.idempotencyKey,
            clientSaleUuid: d.clientSaleUuid || out.sale.id,
            status: out.isIdempotentReplay ? 'REPLAYED' : 'ACCEPTED',
            isIdempotentReplay: out.isIdempotentReplay,
            serverSaleId: out.sale.id,
            saleCode: out.sale.saleCode,
            totalAmount: out.sale.totalAmount,
          });
        } catch (err: any) {
          rejected++;
          results.push({
            idempotencyKey: rawItem?.idempotencyKey || 'UNKNOWN',
            clientSaleUuid: rawItem?.clientSaleUuid,
            status: 'REJECTED',
            errorCode: err?.code || 'SALE_SYNC_ERROR',
            error: err?.message || 'Failed to sync dairy milk sale',
          });
        }
      }

      res.json({
        success: true,
        accepted,
        replayed,
        rejected,
        results,
      });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.get(
  '/summary',
  authenticate,
  requirePermission(
    'sales:read',
    'collections:read',
    'reports:dairy_read',
    'sales:milk_debit',
    'collections:record_dairy_sale',
    'dashboard:view'
  ),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = req.user?.organizationId;
      if (!organizationId) {
        res.status(400).json({ success: false, error: 'organizationId is required.' });
        return;
      }
      const centerId = (req.query['centerId'] as string) || req.user?.centerId;
      const date = req.query['date'] as string | undefined;
      const summary = await dairyMilkSaleService.getSalesSummary({ organizationId, centerId, date });
      res.json({ success: true, data: summary });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.get(
  '/',
  authenticate,
  requirePermission(
    'sales:read',
    'collections:read',
    'reports:dairy_read',
    'sales:milk_debit',
    'collections:record_dairy_sale',
    'dashboard:view'
  ),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = req.user?.organizationId;
      if (!organizationId) {
        res.status(400).json({ success: false, error: 'organizationId is required.' });
        return;
      }
      const rows = await dairyMilkSaleService.listSales({
        organizationId,
        centerId: (req.query['centerId'] as string) || req.user?.centerId,
        date: req.query['date'] as string | undefined,
        cardUid: req.query['cardUid'] as string | undefined,
        limit: req.query['limit'] ? Number(req.query['limit']) : 100,
      });
      res.json({ success: true, count: rows.length, data: rows });
    } catch (err) {
      next(err);
    }
  }
);

function resolveSalesOrgId(req: Request, res: Response): string | undefined {
  const actorRole = String(req.user?.role || '').trim().toUpperCase();
  const actorUserRole = String((req.user as any)?.userRole || '').trim().toUpperCase();
  const actorType = String((req.user as any)?.actorType || '').trim().toUpperCase();
  if (
    actorRole === 'SUPER_ADMIN' ||
    actorRole === 'PLATFORM_OPERATOR' ||
    actorUserRole === 'SUPER_ADMIN' ||
    actorUserRole === 'PLATFORM_OPERATOR' ||
    actorRole === 'FARMER_CUSTOMER' ||
    actorUserRole === 'FARMER_CUSTOMER' ||
    actorType === 'CUSTOMER'
  ) {
    res.status(403).json({
      success: false,
      error: {
        code: 'CROSS_TENANT_ACCESS_DENIED',
        message: 'Platform or customer roles cannot access dairy operational sales.',
      },
    });
    return undefined;
  }

  const requestedOrg =
    (req.headers['x-dairy-tenant-id'] as string) ||
    (req.headers['x-dairy-id'] as string) ||
    (req.query['organizationId'] as string) ||
    (req.body?.organizationId as string);
  if (requestedOrg && req.user?.organizationId && requestedOrg !== req.user.organizationId) {
    res.status(403).json({
      success: false,
      error: {
        code: 'CROSS_TENANT_ACCESS_DENIED',
        message: 'Cross-dairy sales access blocked.',
      },
    });
    return undefined;
  }
  const orgId = req.user?.organizationId;
  if (!orgId) {
    res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_SALE',
        message: 'organizationId is required.',
      },
    });
    return undefined;
  }
  if (tenantDbManager.isPlatformFederationDairy(orgId)) {
    res.status(403).json({
      success: false,
      error: {
        code: 'CROSS_TENANT_ACCESS_DENIED',
        message: 'Operational sales are isolated to tenant dairy databases.',
      },
    });
    return undefined;
  }
  return orgId;
}

function buildSalesActor(req: Request): SalesActorContext {
  return {
    userId: String(req.user?.userId || ''),
    role: req.user?.role ?? null,
    userRole: (req.user as any)?.userRole ?? null,
    actorType: (req.user as any)?.actorType ?? null,
    centerId: req.user?.centerId ?? null,
    centerIds: (req.user as any)?.centerIds ?? undefined,
  };
}

function sendValidationError(
  res: Response,
  code: 'INVALID_SALE' | 'INVALID_DISPATCH',
  issues: Array<{ path: (string | number)[]; message: string }>
) {
  res.status(400).json({
    success: false,
    error: {
      code,
      message: issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
    },
  });
}

// ==============================================================================
// 4. Retail Milk Sales Routes (/api/v1/sales/retail*)
// ==============================================================================
dairySalesRoutes.get(
  '/retail',
  authenticate,
  requirePermission('sales:retail', 'sales:read', 'reports:dairy_read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId) return;
      const sales = await retailAndBulkMilkSalesService.listRetailSales(organizationId, {
        centerId: req.query['centerId'] as string | undefined,
        businessDate: req.query['date'] as string | undefined,
        fromDate: req.query['fromDate'] as string | undefined,
        toDate: req.query['toDate'] as string | undefined,
        paymentMode: req.query['paymentMode'] as string | undefined,
        paymentStatus: req.query['paymentStatus'] as string | undefined,
        status: req.query['status'] as string | undefined,
        customerId: req.query['customerId'] as string | undefined,
        walkInOnly: req.query['walkInOnly'] === 'true',
        limit: req.query['limit'] ? Number(req.query['limit']) : 100,
      });
      res.json({ success: true, count: sales.length, data: sales });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.get(
  '/retail/summary',
  authenticate,
  requirePermission('sales:retail', 'sales:read', 'reports:dairy_read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId) return;
      const summary = await retailAndBulkMilkSalesService.getRetailDailySummary(organizationId, {
        centerId: req.query['centerId'] as string | undefined,
        businessDate: req.query['date'] as string | undefined,
        fromDate: req.query['fromDate'] as string | undefined,
        toDate: req.query['toDate'] as string | undefined,
      });
      res.json({ success: true, data: summary });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.get(
  '/retail/outstanding/:customerId',
  authenticate,
  requirePermission('sales:retail', 'sales:read', 'billing:read', 'reports:dairy_read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId) return;
      const data = await retailAndBulkMilkSalesService.getCustomerRetailOutstanding(
        organizationId,
        String(req.params['customerId'])
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.get(
  '/retail/:saleId',
  authenticate,
  requirePermission('sales:retail', 'sales:read', 'reports:dairy_read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId) return;
      const detail = await retailAndBulkMilkSalesService.getRetailSaleDetail(
        organizationId,
        String(req.params['saleId']),
        buildSalesActor(req)
      );
      res.json({ success: true, data: detail });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.post(
  '/retail',
  authenticate,
  requirePermission('sales:retail', 'sales:milk_debit', 'billing:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = RetailMilkSaleCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, 'INVALID_SALE', parsed.error.issues);
        return;
      }
      const outcome = await retailAndBulkMilkSalesService.createRetailSale(
        organizationId,
        buildSalesActor(req),
        parsed.data
      );
      res.status(outcome.isReplay ? 200 : 201).json({
        success: true,
        isIdempotentReplay: outcome.isReplay,
        data: outcome.sale,
      });
    } catch (err) {
      next(err);
    }
  }
);

const handleRetailPayment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const organizationId = resolveSalesOrgId(req, res);
    if (!organizationId || !req.user?.userId) return;
    const parsed = RetailMilkSalePaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, 'INVALID_SALE', parsed.error.issues);
      return;
    }
    const outcome = await retailAndBulkMilkSalesService.recordRetailSalePayment(
      organizationId,
      String(req.params['saleId']),
      buildSalesActor(req),
      parsed.data
    );
    res.status(outcome.isReplay ? 200 : 201).json({
      success: true,
      isIdempotentReplay: outcome.isReplay,
      data: outcome.sale,
      payment: outcome.payment,
    });
  } catch (err) {
    next(err);
  }
};

dairySalesRoutes.post(
  '/retail/:saleId/payments',
  authenticate,
  requirePermission('sales:retail', 'billing:manage', 'accounts:cashbook_manage'),
  handleRetailPayment
);

dairySalesRoutes.post(
  '/retail/:saleId/pay',
  authenticate,
  requirePermission('sales:retail', 'billing:manage', 'accounts:cashbook_manage'),
  handleRetailPayment
);

dairySalesRoutes.post(
  '/retail/:saleId/return',
  authenticate,
  requirePermission('sales:return', 'sales:retail', 'billing:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = RetailMilkSaleReturnSchema.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, 'INVALID_SALE', parsed.error.issues);
        return;
      }
      const outcome = await retailAndBulkMilkSalesService.returnRetailSale(
        organizationId,
        String(req.params['saleId']),
        buildSalesActor(req),
        parsed.data
      );
      res.json({
        success: true,
        isIdempotentReplay: outcome.isReplay,
        data: outcome.sale,
        returnRecord: outcome.returnRecord,
      });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.post(
  '/retail/:saleId/cancel',
  authenticate,
  requirePermission('sales:return', 'sales:retail', 'billing:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = RetailMilkSaleCancelSchema.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, 'INVALID_SALE', parsed.error.issues);
        return;
      }
      const outcome = await retailAndBulkMilkSalesService.cancelRetailSale(
        organizationId,
        String(req.params['saleId']),
        buildSalesActor(req),
        parsed.data
      );
      res.json({
        success: true,
        isIdempotentReplay: outcome.isReplay,
        data: outcome.sale,
      });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.post(
  '/retail/:saleId/correct',
  authenticate,
  requirePermission('sales:return', 'sales:retail', 'billing:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = RetailMilkSaleCorrectSchema.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, 'INVALID_SALE', parsed.error.issues);
        return;
      }
      const outcome = await retailAndBulkMilkSalesService.correctRetailSale(
        organizationId,
        String(req.params['saleId']),
        buildSalesActor(req),
        parsed.data
      );
      res.json({
        success: true,
        isIdempotentReplay: outcome.isReplay,
        cancelledSale: outcome.cancelledSale,
        replacementSale: outcome.replacementSale,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ==============================================================================
// 5. Bulk Buyers Routes (/api/v1/sales/bulk-buyers*)
// ==============================================================================
dairySalesRoutes.get(
  '/bulk-buyers',
  authenticate,
  requirePermission('dispatch:read', 'dispatch:manage', 'sales:read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId) return;
      const includeInactive = req.query['includeInactive'] !== 'false';
      const buyers = await retailAndBulkMilkSalesService.listBulkBuyers(organizationId, { includeInactive });
      res.json({ success: true, count: buyers.length, data: buyers });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.get(
  '/bulk-buyers/:buyerId',
  authenticate,
  requirePermission('dispatch:read', 'dispatch:manage', 'sales:read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId) return;
      const buyer = await retailAndBulkMilkSalesService.getBulkBuyerDetail(
        organizationId,
        String(req.params['buyerId'])
      );
      res.json({ success: true, data: buyer });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.get(
  '/bulk-buyers/:buyerId/ledger',
  authenticate,
  requirePermission('dispatch:read', 'dispatch:manage', 'sales:read', 'reports:dairy_read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId) return;
      const ledger = await retailAndBulkMilkSalesService.getBulkBuyerLedger(
        organizationId,
        String(req.params['buyerId'])
      );
      res.json({ success: true, data: ledger });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.get(
  '/bulk-buyers/:buyerId/rates',
  authenticate,
  requirePermission('dispatch:read', 'dispatch:manage', 'sales:read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId) return;
      const rates = await retailAndBulkMilkSalesService.listBulkBuyerRateAgreements(
        organizationId,
        String(req.params['buyerId'])
      );
      res.json({ success: true, count: rates.length, data: rates });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.post(
  '/bulk-buyers/:buyerId/rates',
  authenticate,
  requirePermission('dispatch:manage', 'settings:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BulkBuyerRateAgreementSchema.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, 'INVALID_DISPATCH', parsed.error.issues);
        return;
      }
      const created = await retailAndBulkMilkSalesService.addBulkBuyerRateAgreement(
        organizationId,
        String(req.params['buyerId']),
        buildSalesActor(req),
        parsed.data
      );
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.post(
  '/bulk-buyers',
  authenticate,
  requirePermission('dispatch:manage', 'settings:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BulkMilkBuyerSchema.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, 'INVALID_DISPATCH', parsed.error.issues);
        return;
      }
      const created = await retailAndBulkMilkSalesService.createBulkBuyer(
        organizationId,
        buildSalesActor(req),
        {
          ...parsed.data,
          buyerType: parsed.data.buyerType as BulkBuyerType,
        }
      );
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.patch(
  '/bulk-buyers/:buyerId',
  authenticate,
  requirePermission('dispatch:manage', 'settings:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BulkMilkBuyerUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, 'INVALID_DISPATCH', parsed.error.issues);
        return;
      }
      const updated = await retailAndBulkMilkSalesService.updateBulkBuyer(
        organizationId,
        String(req.params['buyerId']),
        buildSalesActor(req),
        {
          ...parsed.data,
          buyerType: parsed.data.buyerType as BulkBuyerType | undefined,
        }
      );
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.post(
  '/bulk-buyers/:buyerId/deactivate',
  authenticate,
  requirePermission('dispatch:manage', 'settings:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BulkBuyerDeactivateSchema.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, 'INVALID_DISPATCH', parsed.error.issues);
        return;
      }
      const updated = await retailAndBulkMilkSalesService.deactivateBulkBuyer(
        organizationId,
        String(req.params['buyerId']),
        buildSalesActor(req),
        parsed.data
      );
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

// ==============================================================================
// 6. Bulk Milk Dispatch & Settlement Routes (/api/v1/sales/bulk-dispatch*)
// ==============================================================================
dairySalesRoutes.get(
  '/bulk-dispatch',
  authenticate,
  requirePermission('dispatch:read', 'dispatch:manage', 'sales:read', 'reports:dairy_read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId) return;
      const list = await retailAndBulkMilkSalesService.listBulkDispatches(organizationId, {
        buyerId: req.query['buyerId'] as string | undefined,
        centerId: req.query['centerId'] as string | undefined,
        status: req.query['status'] as string | undefined,
        fromDate: req.query['fromDate'] as string | undefined,
        toDate: req.query['toDate'] as string | undefined,
        limit: req.query['limit'] ? Number(req.query['limit']) : 100,
      });
      res.json({ success: true, count: list.length, data: list });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.get(
  '/bulk-dispatch/summary',
  authenticate,
  requirePermission('dispatch:read', 'dispatch:manage', 'sales:read', 'reports:dairy_read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId) return;
      const summary = await retailAndBulkMilkSalesService.getBulkDispatchSummary(organizationId, {
        buyerId: req.query['buyerId'] as string | undefined,
        centerId: req.query['centerId'] as string | undefined,
        fromDate: req.query['fromDate'] as string | undefined,
        toDate: req.query['toDate'] as string | undefined,
      });
      res.json({ success: true, data: summary });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.get(
  '/bulk-dispatch/:dispatchId',
  authenticate,
  requirePermission('dispatch:read', 'dispatch:manage', 'sales:read'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId) return;
      const detail = await retailAndBulkMilkSalesService.getBulkDispatchDetail(
        organizationId,
        String(req.params['dispatchId']),
        buildSalesActor(req)
      );
      res.json({ success: true, data: detail });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.post(
  '/bulk-dispatch',
  authenticate,
  requirePermission('dispatch:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BulkDispatchCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, 'INVALID_DISPATCH', parsed.error.issues);
        return;
      }
      const outcome = await retailAndBulkMilkSalesService.createBulkDispatch(
        organizationId,
        buildSalesActor(req),
        parsed.data
      );
      res.status(outcome.isReplay ? 200 : 201).json({
        success: true,
        isIdempotentReplay: outcome.isReplay,
        data: outcome.dispatch,
      });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.post(
  '/bulk-dispatch/:dispatchId/dispatch',
  authenticate,
  requirePermission('dispatch:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const updated = await retailAndBulkMilkSalesService.issueBulkDispatch(
        organizationId,
        String(req.params['dispatchId']),
        buildSalesActor(req)
      );
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.post(
  '/bulk-dispatch/:dispatchId/receive',
  authenticate,
  requirePermission('dispatch:manage', 'dispatch:settle'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BulkDispatchReceiveSchema.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, 'INVALID_DISPATCH', parsed.error.issues);
        return;
      }
      const updated = await retailAndBulkMilkSalesService.recordBulkDispatchAcceptance(
        organizationId,
        String(req.params['dispatchId']),
        buildSalesActor(req),
        parsed.data
      );
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.post(
  '/bulk-dispatch/:dispatchId/settle',
  authenticate,
  requirePermission('dispatch:settle', 'dispatch:manage', 'accounts:cashbook_manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BulkDispatchSettlementSchema.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, 'INVALID_DISPATCH', parsed.error.issues);
        return;
      }
      const outcome = await retailAndBulkMilkSalesService.settleBulkDispatch(
        organizationId,
        String(req.params['dispatchId']),
        buildSalesActor(req),
        parsed.data
      );
      res.json({
        success: true,
        isIdempotentReplay: outcome.isReplay,
        data: outcome.dispatch,
        settlement: outcome.settlement,
      });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.post(
  '/bulk-dispatch/:dispatchId/cancel',
  authenticate,
  requirePermission('dispatch:manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BulkDispatchCancelSchema.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, 'INVALID_DISPATCH', parsed.error.issues);
        return;
      }
      const outcome = await retailAndBulkMilkSalesService.cancelBulkDispatch(
        organizationId,
        String(req.params['dispatchId']),
        buildSalesActor(req),
        parsed.data
      );
      res.json({
        success: true,
        isIdempotentReplay: outcome.isReplay,
        data: outcome.dispatch,
      });
    } catch (err) {
      next(err);
    }
  }
);

dairySalesRoutes.post(
  '/bulk-dispatch/:dispatchId/settlements/:settlementId/reverse',
  authenticate,
  requirePermission('dispatch:settle', 'dispatch:manage', 'accounts:cashbook_manage'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = resolveSalesOrgId(req, res);
      if (!organizationId || !req.user?.userId) return;
      const parsed = BulkDispatchSettlementReverseSchema.safeParse(req.body);
      if (!parsed.success) {
        sendValidationError(res, 'INVALID_DISPATCH', parsed.error.issues);
        return;
      }
      const outcome = await retailAndBulkMilkSalesService.reverseBulkDispatchSettlement(
        organizationId,
        String(req.params['dispatchId']),
        String(req.params['settlementId']),
        buildSalesActor(req),
        parsed.data
      );
      res.json({
        success: true,
        isIdempotentReplay: outcome.isReplay,
        data: outcome.dispatch,
        settlement: outcome.settlement,
      });
    } catch (err) {
      next(err);
    }
  }
);

export const snfFormulaRoutes = Router();

snfFormulaRoutes.get(
  '/',
  authenticate,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = req.user?.organizationId;
      if (!organizationId) {
        res.status(400).json({ success: false, error: 'organizationId is required.' });
        return;
      }
      const centerId = (req.query['centerId'] as string) || req.user?.centerId || null;
      const active = await snfFormulaService.getActiveFormula(organizationId, centerId);
      const history = req.query['history'] === 'true'
        ? await snfFormulaService.listFormulaHistory(organizationId, centerId)
        : undefined;
      res.json({ success: true, data: active, ...(history ? { history } : {}) });
    } catch (err) {
      next(err);
    }
  }
);

snfFormulaRoutes.put(
  '/',
  authenticate,
  requirePermission(
    'MANAGE_SNF_FORMULA',
    'settings:manage',
    'rate_charts:manage',
    'settings:manage_snf_formula',
    'settings:update_dairy_profile',
    'rates:create'
  ),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = req.user?.organizationId;
      if (!organizationId) {
        res.status(400).json({ success: false, error: 'organizationId is required.' });
        return;
      }
      const parsed = SnfFormulaConfigSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
        });
        return;
      }
      const saved = await snfFormulaService.upsertFormula({
        organizationId,
        centerId: parsed.data.centerId || null,
        formulaName: parsed.data.formulaName,
        clrDivisor: parsed.data.clrDivisor,
        fatCoefficient: parsed.data.fatCoefficient,
        constantOffset: parsed.data.constantOffset,
        referenceTempC: parsed.data.referenceTempC,
        tempCorrectionPerC: parsed.data.tempCorrectionPerC,
        enableTempCorrection: parsed.data.enableTempCorrection,
        minValidClr: parsed.data.minValidClr,
        maxValidClr: parsed.data.maxValidClr,
        updatedBy: req.user?.userId || null,
      });
      res.json({ success: true, data: saved });
    } catch (err) {
      next(err);
    }
  }
);
