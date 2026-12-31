import crypto from 'node:crypto';
import { Router } from 'express';
import { toScaledInt } from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { getStrictPaymentTenantDb } from '../../modules/payments/tenant-payment-context.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { buildSqlInClause, resolveStaffCenterScope, } from '../middleware/centerScope.js';
import { customerParticipationService } from '../../application/services/CustomerParticipationService.js';
import { computeFeedFinancialSummary, round2 } from '../../application/services/FeedAccountingService.js';
import { advanceService } from '../../application/services/AdvanceService.js';
import { retailAndBulkMilkSalesService } from '../../application/services/RetailAndBulkMilkSalesService.js';
import { annualBonusService } from '../../application/services/AnnualBonusService.js';
import { maskPhoneNumber, normalizeReportLocale, tr, } from '../../application/services/reporting/ReportLocalization.js';
import { FARMER_DOCUMENT_TYPES, buildFarmerDocument, parseFarmerDocumentType, recordReportAuditEvent, sendCanonicalExportResponse, } from '../../application/services/reporting/FarmerDocumentService.js';
import { buildAuditHistoryReport, buildBillingObligationsReport, buildCenterPerformanceReport, buildFarmerCollectionReport, buildPendingApprovalsReport, buildPeriodCollectionReport, buildRateChartsReport, buildRegistrationDirectoryReport, buildShiftSummaryReport, resolveReportContext, } from '../../application/services/reporting/ReportingService.js';
import { adaptAdvancesToDocument, adaptBonusToDocument, adaptCashBankToDocument, adaptCollectionsToDocument, adaptDeviceHealthToDocument, adaptFeedToDocument, adaptMilkSalesToDocument, adaptOutstandingToDocument, adaptProfitLossToDocument, adaptStaffActivityToDocument, } from '../../application/services/reporting/ReportDocumentAdapters.js';
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function fromPaiseBigInt(paise) {
    const neg = paise < 0n;
    const abs = neg ? -paise : paise;
    const whole = abs / 100n;
    const frac = (abs % 100n).toString().padStart(2, '0');
    return Number(`${neg ? '-' : ''}${whole}.${frac}`);
}
const ALLOWED_EXPENSE_CATEGORIES = new Set([
    'ELECTRICITY', 'RENT', 'SALARY_WAGES', 'MAINTENANCE',
    'TRANSPORT', 'PACKAGING', 'CHEMICALS_LAB', 'OTHER',
]);
const ALLOWED_EXPENSE_MODES = new Set(['CASH', 'BANK_TRANSFER', 'UPI', 'CHEQUE', 'ONLINE']);
function toDateOnly(v) {
    if (!v)
        return '';
    if (v instanceof Date)
        return v.toISOString().slice(0, 10);
    const s = String(v).trim();
    return s.length >= 10 ? s.slice(0, 10) : s;
}
function resolveExportFormat(raw) {
    const s = String(raw || 'json').trim().toLowerCase();
    if (s === 'csv' || s === 'xlsx' || s === 'pdf')
        return s;
    if (s === 'excel')
        return 'xlsx';
    return 'json';
}
function makeReportContextFromScope(req, organizationId, client, centerScope, fromDate = null, toDate = null) {
    const locale = normalizeReportLocale(req.query['locale'] || req.headers['accept-language']);
    const generatedAtIso = new Date().toISOString();
    return {
        organizationId,
        tenantDb: client,
        centerScope,
        dairyName: 'DDFarm Dairy',
        centerLabel: centerScope.isOrganizationWide ? tr(locale, 'allAuthorizedCenters') : tr(locale, 'authorizedCenter'),
        locale,
        fromDate,
        toDate,
        periodLabel: fromDate && toDate ? `${fromDate} – ${toDate}` : fromDate || toDate || generatedAtIso.slice(0, 10),
        generatedAtIso,
    };
}
const router = Router();
function resolveAuthorizedOrgId(req, res) {
    const actorRole = String(req.user?.role || '').trim().toUpperCase();
    if (actorRole === 'SUPER_ADMIN' || actorRole === 'PLATFORM_OPERATOR') {
        res.status(403).json({
            success: false,
            error: 'Platform roles cannot access dairy operational, ledger, or customer financial reports directly.',
        });
        return undefined;
    }
    if (actorRole === 'FARMER_CUSTOMER' || req.user?.actorType === 'CUSTOMER') {
        res.status(403).json({ success: false, error: 'Dairy-wide operational reports are restricted to authorized staff.' });
        return undefined;
    }
    const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
        req.headers['x-dairy-id'] ||
        req.headers['x-organization-id'] ||
        req.query['organizationId'];
    if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId) {
        res.status(403).json({ success: false, error: 'Cross-dairy reports query blocked.' });
        return undefined;
    }
    const orgId = req.user?.organizationId;
    if (!orgId) {
        res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
        return undefined;
    }
    if (tenantDbManager.isPlatformFederationDairy(orgId)) {
        res.status(403).json({
            success: false,
            error: 'Operational reports are strictly isolated to individual dairy tenant databases.',
        });
        return undefined;
    }
    return orgId;
}
/**
 * Authorizes a report request and resolves authoritative DB-backed staff center scope.
 * Fails closed on invalid/revoked assignments, cross-center spoofing, or DB failures.
 */
async function authorizeCenterScopedReportRequest(req, res, requiredPermissions) {
    const organizationId = resolveAuthorizedOrgId(req, res);
    if (!organizationId)
        return null;
    const client = await getStrictPaymentTenantDb(organizationId);
    const rawRequestedCenterId = req.query['centerId'] ||
        req.headers['x-center-id'];
    const requestedAll = String(req.query['allCenters'] || '').trim().toLowerCase() === 'true' ||
        String(req.query['scope'] || '').trim().toUpperCase() === 'ALL';
    const centerScope = await resolveStaffCenterScope(req, {
        requestedCenterId: rawRequestedCenterId,
        requestedAll,
        organizationId,
        db: client,
        allowSuperAdmin: false,
        requiredOrgPermissions: requiredPermissions,
        requiredCenterPermissions: requiredPermissions,
        verifyDbAssignments: true,
    });
    return { organizationId, client, centerScope };
}
// 1. Daily & Shift Collection Report (Strict SQL Center Scope + KG vs LITERS Separation)
router.get('/collections', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'billing:read', 'collections:view_all', 'collections:view_session'), async (req, res, next) => {
    try {
        const authScope = await authorizeCenterScopedReportRequest(req, res, [
            'reports:dairy_read',
            'reports:read',
            'billing:read',
            'collections:view_all',
            'collections:view_session',
        ]);
        if (!authScope)
            return;
        const { organizationId, client, centerScope } = authScope;
        const { date, shift, category, fromDate, toDate } = req.query;
        const format = resolveExportFormat(req.query['format']);
        const params = [organizationId];
        const filters = [];
        if (!centerScope.isOrganizationWide) {
            filters.push(buildSqlInClause('mc.center_id::text', centerScope.allowedCenterIds, params));
        }
        else if (centerScope.effectiveCenterId) {
            params.push(centerScope.effectiveCenterId);
            filters.push(`mc.center_id = $${params.length}`);
        }
        if (typeof date === 'string' && ISO_DATE_RE.test(date.trim())) {
            params.push(date.trim());
            filters.push(`mc.business_date = $${params.length}::date`);
        }
        if (typeof fromDate === 'string' && ISO_DATE_RE.test(fromDate.trim())) {
            params.push(fromDate.trim());
            filters.push(`mc.business_date >= $${params.length}::date`);
        }
        if (typeof toDate === 'string' && ISO_DATE_RE.test(toDate.trim())) {
            params.push(toDate.trim());
            filters.push(`mc.business_date <= $${params.length}::date`);
        }
        if (typeof shift === 'string' && shift.trim().length > 0 && shift.trim().toUpperCase() !== 'ALL') {
            params.push(shift.trim().toUpperCase());
            filters.push(`mc.shift_type = $${params.length}`);
        }
        if (typeof category === 'string' && category.trim().length > 0 && category.trim().toUpperCase() !== 'ALL') {
            params.push(category.trim().toUpperCase());
            filters.push(`mc.milk_category = $${params.length}`);
        }
        const extraWhere = filters.length > 0 ? `AND ${filters.join(' AND ')}` : '';
        const query = `
      SELECT 
        mc.id,
        mc.business_date AS collection_date,
        mc.shift_type AS shift,
        mc.milk_category,
        UPPER(COALESCE(mc.measurement_unit, 'UNKNOWN')) AS measurement_unit,
        mc.net_weight AS quantity,
        mc.fat_percentage,
        mc.snf_percentage,
        mc.clr_density,
        mc.applied_rate_per_unit AS rate_per_unit,
        mc.total_amount,
        mc.transaction_status AS status,
        c.farmer_code,
        c.full_name AS customer_name,
        dc.name AS center_name
      FROM milk_collections mc
      JOIN customers c ON c.id = mc.customer_id
      JOIN dairy_centers dc ON dc.id = mc.center_id
      WHERE dc.organization_id = $1
        AND c.organization_id = $1
        AND COALESCE(mc.transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')
        ${extraWhere}
      ORDER BY mc.business_date DESC, mc.created_at DESC
      LIMIT ${format === 'json' ? 500 : 3000};
    `;
        const result = await client.query(query, params);
        const rows = result.rows;
        let totalKg = 0;
        let totalLiters = 0;
        let unknownUnitCount = 0;
        let unknownUnitQuantity = 0;
        let totalPaise = 0;
        let fatSum = 0;
        let fatCount = 0;
        let snfSum = 0;
        let snfCount = 0;
        const mappedRows = rows.map((r) => {
            const unit = String(r.measurement_unit || 'UNKNOWN').toUpperCase();
            const wt = Number(r.quantity || 0);
            if (unit === 'KG')
                totalKg += wt;
            else if (unit === 'LITERS')
                totalLiters += wt;
            else {
                unknownUnitCount++;
                unknownUnitQuantity += wt;
            }
            totalPaise += Math.round((Number(r.total_amount || 0) + Number.EPSILON) * 100);
            if (r.fat_percentage != null) {
                fatSum += Number(r.fat_percentage);
                fatCount++;
            }
            if (r.snf_percentage != null) {
                snfSum += Number(r.snf_percentage);
                snfCount++;
            }
            return {
                id: r.id,
                date: toDateOnly(r.collection_date),
                shift: r.shift,
                centerName: r.center_name || 'Main',
                farmerCode: r.farmer_code,
                customerName: r.customer_name,
                milkCategory: r.milk_category,
                measurementUnit: unit,
                quantity: wt,
                quantityKg: unit === 'KG' ? wt : 0,
                quantityLiters: unit === 'LITERS' ? wt : 0,
                fatPercentage: r.fat_percentage != null ? Number(r.fat_percentage) : null,
                snfPercentage: r.snf_percentage != null ? Number(r.snf_percentage) : null,
                clrDensity: r.clr_density != null ? Number(r.clr_density) : null,
                ratePerUnit: Number(r.rate_per_unit || 0),
                ratePerLiter: Number(r.rate_per_unit || 0),
                totalAmount: Number(r.total_amount || 0),
                status: r.status,
            };
        });
        const summary = {
            totalRecords: mappedRows.length,
            totalKg: Math.round(totalKg * 1000) / 1000,
            totalLiters: Math.round(totalLiters * 1000) / 1000,
            unknownUnitCount,
            unknownUnitQuantity: Math.round(unknownUnitQuantity * 1000) / 1000,
            mixedUnitsDetected: totalKg > 0 && totalLiters > 0,
            totalAmount: totalPaise / 100,
            averageFat: fatCount > 0 ? Math.round((fatSum / fatCount) * 100) / 100 : 0,
            averageSnf: snfCount > 0 ? Math.round((snfSum / snfCount) * 100) / 100 : 0,
        };
        if (format !== 'json') {
            const ctx = await resolveReportContext(req, ['reports:dairy_read', 'reports:read', 'billing:read', 'collections:view_all'], ['reports:dairy_read', 'reports:read', 'billing:read', 'collections:view_all', 'collections:view_session']);
            const doc = adaptCollectionsToDocument(ctx, summary, mappedRows);
            await recordReportAuditEvent(client, {
                organizationId,
                centerId: centerScope.effectiveCenterId,
                userId: req.user?.userId,
                action: 'REPORT_EXPORTED',
                entityType: 'REPORT',
                metadata: { reportType: 'COLLECTIONS_REGISTER', format, locale: ctx.locale, rowCount: mappedRows.length },
            });
            await sendCanonicalExportResponse(res, doc, format, `dfarm-collections-${Date.now()}`);
            return;
        }
        res.json({
            success: true,
            reportType: 'COLLECTIONS_REGISTER',
            generatedAt: new Date().toISOString(),
            summary,
            data: mappedRows,
        });
    }
    catch (err) {
        next(err);
    }
});
// 1c. Date-wise Milk Collection Trends (Strict SQL Center Scope + KG/LITERS Separation)
router.get('/collection-trends', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'collections:view_all', 'collections:view_session', 'billing:read'), async (req, res, next) => {
    try {
        const authScope = await authorizeCenterScopedReportRequest(req, res, [
            'reports:dairy_read',
            'reports:read',
            'collections:view_all',
            'collections:view_session',
            'billing:read',
        ]);
        if (!authScope)
            return;
        const { organizationId, client, centerScope } = authScope;
        const days = Math.min(90, Math.max(1, Number(req.query['days'] || 14) || 14));
        const fromDate = typeof req.query['fromDate'] === 'string' && ISO_DATE_RE.test(req.query['fromDate'].trim())
            ? req.query['fromDate'].trim()
            : new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);
        const toDate = typeof req.query['toDate'] === 'string' && ISO_DATE_RE.test(req.query['toDate'].trim())
            ? req.query['toDate'].trim()
            : new Date().toISOString().slice(0, 10);
        const params = [organizationId, fromDate, toDate];
        let centerFilter = '';
        if (!centerScope.isOrganizationWide) {
            centerFilter = `AND ${buildSqlInClause('mc.center_id::text', centerScope.allowedCenterIds, params)}`;
        }
        else if (centerScope.effectiveCenterId) {
            params.push(centerScope.effectiveCenterId);
            centerFilter = `AND mc.center_id = $${params.length}`;
        }
        const result = await client.query(`SELECT
         mc.business_date AS trend_date,
         COALESCE(SUM(CASE WHEN mc.milk_category = 'COW' AND UPPER(mc.measurement_unit) = 'LITERS' THEN mc.net_weight ELSE 0 END), 0) AS cow_liters,
         COALESCE(SUM(CASE WHEN mc.milk_category = 'BUFFALO' AND UPPER(mc.measurement_unit) = 'LITERS' THEN mc.net_weight ELSE 0 END), 0) AS buffalo_liters,
         COALESCE(SUM(CASE WHEN UPPER(mc.measurement_unit) = 'LITERS' THEN mc.net_weight ELSE 0 END), 0) AS total_liters,
         COALESCE(SUM(CASE WHEN mc.milk_category = 'COW' AND UPPER(mc.measurement_unit) = 'KG' THEN mc.net_weight ELSE 0 END), 0) AS cow_kg,
         COALESCE(SUM(CASE WHEN mc.milk_category = 'BUFFALO' AND UPPER(mc.measurement_unit) = 'KG' THEN mc.net_weight ELSE 0 END), 0) AS buffalo_kg,
         COALESCE(SUM(CASE WHEN UPPER(mc.measurement_unit) = 'KG' THEN mc.net_weight ELSE 0 END), 0) AS total_kg,
         COUNT(CASE WHEN UPPER(COALESCE(mc.measurement_unit, '')) NOT IN ('KG', 'LITERS') THEN 1 END)::int AS unknown_unit_count,
         COALESCE(SUM(mc.total_amount), 0) AS total_amount,
         COUNT(*)::int AS collection_count
       FROM milk_collections mc
       JOIN dairy_centers dc ON dc.id = mc.center_id
       WHERE dc.organization_id = $1
         AND mc.business_date BETWEEN $2::date AND $3::date
         AND COALESCE(mc.transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')
         ${centerFilter}
       GROUP BY mc.business_date
       ORDER BY mc.business_date ASC;`, params);
        const points = result.rows.map((r) => ({
            date: toDateOnly(r.trend_date),
            cowLiters: round2(Number(r.cow_liters || 0)),
            buffaloLiters: round2(Number(r.buffalo_liters || 0)),
            totalLiters: round2(Number(r.total_liters || 0)),
            cowKg: round2(Number(r.cow_kg || 0)),
            buffaloKg: round2(Number(r.buffalo_kg || 0)),
            totalKg: round2(Number(r.total_kg || 0)),
            unknownUnitCount: Number(r.unknown_unit_count || 0),
            totalAmount: round2(Number(r.total_amount || 0)),
            collectionCount: Number(r.collection_count || 0),
        }));
        res.json({
            success: true,
            reportType: 'COLLECTION_TRENDS',
            fromDate,
            toDate,
            data: points,
        });
    }
    catch (err) {
        next(err);
    }
});
// 1b. Customer Participation Breakdown Report (Strict SQL Center Scope)
router.get('/participation', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'collections:view_all', 'collections:view_session', 'billing:read'), async (req, res, next) => {
    try {
        const authScope = await authorizeCenterScopedReportRequest(req, res, [
            'reports:dairy_read',
            'reports:read',
            'collections:view_all',
            'collections:view_session',
            'billing:read',
        ]);
        if (!authScope)
            return;
        const { organizationId, client, centerScope } = authScope;
        const summary = await customerParticipationService.getSummary(client, {
            organizationId,
            centerId: !centerScope.isOrganizationWide
                ? (centerScope.effectiveCenterId || centerScope.allowedCenterIds[0] || null)
                : (centerScope.effectiveCenterId || null),
            businessDate: req.query['businessDate'] || req.query['date'] || undefined,
            fromDate: req.query['fromDate'] || undefined,
            toDate: req.query['toDate'] || undefined,
            shift: req.query['shift'] || 'ALL',
            milkCategory: (req.query['milkCategory'] || req.query['category']) || 'ALL',
            includeCustomers: req.query['includeCustomers'] !== 'false',
        });
        res.json({ success: true, reportType: 'CUSTOMER_PARTICIPATION', data: summary });
    }
    catch (err) {
        next(err);
    }
});
// 2. Feed Stock, Sales, COGS & Profit Report (Strict SQL Center Scope + CSV/XLSX/PDF Export)
router.get('/feed', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'feed:read', 'feed:manage'), async (req, res, next) => {
    try {
        const authScope = await authorizeCenterScopedReportRequest(req, res, [
            'reports:dairy_read',
            'reports:read',
            'feed:read',
            'feed:manage',
        ]);
        if (!authScope)
            return;
        const { organizationId, client, centerScope } = authScope;
        const fromDate = (req.query['fromDate'] || '').trim().slice(0, 10) || null;
        const toDate = (req.query['toDate'] || '').trim().slice(0, 10) || null;
        const format = resolveExportFormat(req.query['format']);
        const scopedSingleCenterId = centerScope.effectiveCenterId
            || (!centerScope.isOrganizationWide ? centerScope.allowedCenterIds[0] || null : null);
        const prodParams = [organizationId];
        let invJoinFilter = '';
        if (!centerScope.isOrganizationWide) {
            invJoinFilter = `AND ${buildSqlInClause('cpi.center_id::text', centerScope.allowedCenterIds, prodParams)}`;
        }
        else if (centerScope.effectiveCenterId) {
            prodParams.push(centerScope.effectiveCenterId);
            invJoinFilter = `AND cpi.center_id = $${prodParams.length}`;
        }
        const prodRes = await client.query(`SELECT fp.id, fp.code, fp.name, fp.selling_price, fp.default_purchase_price,
              fp.weighted_avg_cost, COALESCE(fp.cost_basis_known, TRUE) AS cost_basis_known,
              COALESCE(SUM(cpi.current_stock), 0) AS current_stock
       FROM feed_products fp
       LEFT JOIN center_product_inventory cpi
         ON cpi.product_id = fp.id
        ${invJoinFilter}
       WHERE fp.organization_id = $1
       GROUP BY fp.id, fp.code, fp.name, fp.selling_price, fp.default_purchase_price, fp.weighted_avg_cost, fp.cost_basis_known;`, prodParams);
        const products = prodRes.rows;
        const salesParams = [organizationId];
        const salesFilters = [];
        if (!centerScope.isOrganizationWide) {
            salesFilters.push(buildSqlInClause('fs.center_id::text', centerScope.allowedCenterIds, salesParams));
        }
        else if (centerScope.effectiveCenterId) {
            salesParams.push(centerScope.effectiveCenterId);
            salesFilters.push(`fs.center_id = $${salesParams.length}`);
        }
        if (fromDate && ISO_DATE_RE.test(fromDate)) {
            salesParams.push(fromDate);
            salesFilters.push(`fs.created_at::date >= $${salesParams.length}::date`);
        }
        if (toDate && ISO_DATE_RE.test(toDate)) {
            salesParams.push(toDate);
            salesFilters.push(`fs.created_at::date <= $${salesParams.length}::date`);
        }
        const salesRes = await client.query(`SELECT fs.id, fs.invoice_number AS sale_number, fs.total_amount, fs.payment_mode,
              COALESCE(fs.payment_channel, fs.payment_mode) AS payment_channel,
              COALESCE(fs.total_cogs, 0) AS total_cogs,
              COALESCE(fs.gross_profit, 0) AS gross_profit,
              COALESCE(fs.cost_basis_complete, TRUE) AS cost_basis_complete,
              fs.status,
              fs.created_at, c.farmer_code, c.full_name,
              fp.name AS product_name,
              COALESCE(fsi.quantity, 1) AS quantity,
              COALESCE(fsi.unit, fp.base_unit, 'BAG') AS unit
       FROM feed_sales fs
       JOIN customers c ON c.id = fs.customer_id
       LEFT JOIN feed_sale_items fsi ON fsi.sale_id = fs.id
       LEFT JOIN feed_products fp ON fp.id = fsi.product_id
       WHERE fs.organization_id = $1
         ${salesFilters.length > 0 ? `AND ${salesFilters.join(' AND ')}` : ''}
       ORDER BY fs.created_at DESC LIMIT ${format === 'json' ? 200 : 2000};`, salesParams);
        const sales = salesRes.rows;
        const summary = await computeFeedFinancialSummary(client, {
            organizationId,
            centerId: scopedSingleCenterId,
            fromDate: fromDate && ISO_DATE_RE.test(fromDate) ? fromDate : null,
            toDate: toDate && ISO_DATE_RE.test(toDate) ? toDate : null,
        });
        const mappedInventory = products.map((p) => {
            const wac = Number(p.weighted_avg_cost || 0) > 0 ? Number(p.weighted_avg_cost) : Number(p.default_purchase_price || 0);
            const stock = Number(p.current_stock || 0);
            const costKnown = Boolean(p.cost_basis_known);
            return {
                id: p.id,
                code: p.code,
                name: p.name,
                sellingPrice: Number(p.selling_price),
                weightedAvgCost: wac,
                costBasisKnown: costKnown,
                currentStock: stock,
                valuationAtCost: costKnown ? Math.round((stock * wac + Number.EPSILON) * 100) / 100 : null,
                retailValue: Math.round((stock * Number(p.selling_price) + Number.EPSILON) * 100) / 100,
            };
        });
        if (format !== 'json') {
            const ctx = makeReportContextFromScope(req, organizationId, client, centerScope, fromDate, toDate);
            const doc = adaptFeedToDocument(ctx, summary, mappedInventory, sales);
            await recordReportAuditEvent(client, {
                organizationId,
                centerId: centerScope.effectiveCenterId,
                userId: req.user?.userId,
                action: 'REPORT_EXPORTED',
                entityType: 'REPORT',
                metadata: { reportType: 'FEED_OPERATIONS', format, locale: ctx.locale, rowCount: sales.length },
            });
            await sendCanonicalExportResponse(res, doc, format, `dfarm-feed-${Date.now()}`);
            return;
        }
        res.json({
            success: true,
            reportType: 'FEED_OPERATIONS',
            generatedAt: new Date().toISOString(),
            summary,
            inventory: mappedInventory,
            recentSales: {
                totalSalesCount: sales.length,
                totalSalesAmount: summary.grossSalesRevenue,
                netSalesAmount: summary.netSalesRevenue,
                totalCogs: summary.totalCogs,
                grossProfit: summary.grossProfit,
                records: sales.map((s) => ({
                    id: s.id,
                    saleNumber: s.sale_number,
                    farmerCode: s.farmer_code,
                    farmerName: s.full_name,
                    productName: s.product_name || 'Feed Product',
                    quantity: Number(s.quantity || 1),
                    unit: s.unit || 'BAG',
                    amount: Number(s.total_amount),
                    totalCogs: Number(s.total_cogs || 0),
                    grossProfit: Number(s.gross_profit || 0),
                    costBasisComplete: Boolean(s.cost_basis_complete),
                    paymentMode: s.payment_mode === 'CREDIT' ? 'LEDGER_DEBIT' : (s.payment_channel || s.payment_mode),
                    status: s.status || 'COMPLETED',
                    date: s.created_at,
                })),
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 3. Customer Ledger Summary Report (Strict SQL Center Scope)
router.get('/ledger', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'billing:read', 'billing:manage', 'ledger:read'), async (req, res, next) => {
    try {
        const authScope = await authorizeCenterScopedReportRequest(req, res, [
            'reports:dairy_read',
            'reports:read',
            'billing:read',
            'billing:manage',
            'ledger:read',
        ]);
        if (!authScope)
            return;
        const { organizationId, client, centerScope } = authScope;
        const params = [organizationId];
        let centerSql = '';
        if (!centerScope.isOrganizationWide) {
            centerSql = `AND ${buildSqlInClause('c.primary_center_id::text', centerScope.allowedCenterIds, params)}`;
        }
        else if (centerScope.effectiveCenterId) {
            params.push(centerScope.effectiveCenterId);
            centerSql = `AND c.primary_center_id = $${params.length}`;
        }
        const result = await client.query(`SELECT 
         la.id,
         la.customer_id,
         la.current_balance,
         c.farmer_code,
         c.full_name,
         c.status
       FROM customer_ledger_accounts la
       JOIN customers c ON c.id = la.customer_id
       WHERE la.organization_id = $1
         AND c.organization_id = $1
         AND COALESCE(c.is_deleted, FALSE) = FALSE
         ${centerSql}
       ORDER BY c.farmer_code ASC LIMIT 500;`, params);
        const accounts = result.rows;
        const totalPayablePaise = accounts.reduce((sum, a) => sum + Math.max(0, Math.round((Number(a.current_balance || 0) + Number.EPSILON) * 100)), 0);
        const mapped = accounts.map((a) => ({
            accountId: a.id,
            customerId: a.customer_id,
            farmerCode: a.farmer_code,
            customerName: a.full_name,
            status: a.status,
            currentBalance: Number(a.current_balance || 0),
        }));
        const format = resolveExportFormat(req.query['format']);
        if (format !== 'json') {
            const ctx = makeReportContextFromScope(req, organizationId, client, centerScope);
            const doc = adaptOutstandingToDocument(ctx, {
                totalDairyPayablesToFarmers: totalPayablePaise / 100,
                totalFarmerReceivablesFromDebtors: 0,
                totalActiveAdvances: 0,
                totalUnpaidBills: 0,
            }, mapped.map((m) => ({
                farmerCode: m.farmerCode,
                fullName: m.customerName,
                phoneNumber: '',
                centerName: ctx.centerLabel,
                ledgerBalance: m.currentBalance,
                activeAdvanceOutstanding: 0,
                unpaidBillsAmount: 0,
            })));
            await sendCanonicalExportResponse(res, doc, format, `dfarm-ledger-${Date.now()}`);
            return;
        }
        res.json({
            success: true,
            reportType: 'LEDGER_SUMMARY',
            generatedAt: new Date().toISOString(),
            summary: {
                totalAccounts: accounts.length,
                totalPayableDues: totalPayablePaise / 100,
            },
            data: mapped,
        });
    }
    catch (err) {
        next(err);
    }
});
// 3b. Operating Expenses Register & Recording (Strict SQL Center Scope)
router.get('/operating-expenses', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'billing:read', 'billing:manage'), async (req, res, next) => {
    try {
        const authScope = await authorizeCenterScopedReportRequest(req, res, [
            'reports:dairy_read',
            'reports:read',
            'billing:read',
            'billing:manage',
        ]);
        if (!authScope)
            return;
        const { organizationId, client, centerScope } = authScope;
        const fromDate = typeof req.query['fromDate'] === 'string' && ISO_DATE_RE.test(req.query['fromDate'].trim()) ? req.query['fromDate'].trim() : null;
        const toDate = typeof req.query['toDate'] === 'string' && ISO_DATE_RE.test(req.query['toDate'].trim()) ? req.query['toDate'].trim() : null;
        const category = typeof req.query['category'] === 'string' && req.query['category'].trim() ? req.query['category'].trim().toUpperCase() : null;
        const params = [organizationId];
        const filters = [`status = 'POSTED'`];
        if (!centerScope.isOrganizationWide) {
            filters.push(buildSqlInClause('center_id::text', centerScope.allowedCenterIds, params));
        }
        else if (centerScope.effectiveCenterId) {
            params.push(centerScope.effectiveCenterId);
            filters.push(`center_id = $${params.length}`);
        }
        if (fromDate) {
            params.push(fromDate);
            filters.push(`expense_date >= $${params.length}::date`);
        }
        if (toDate) {
            params.push(toDate);
            filters.push(`expense_date <= $${params.length}::date`);
        }
        if (category) {
            params.push(category);
            filters.push(`category = $${params.length}`);
        }
        const resRows = await client.query(`SELECT id, organization_id, center_id, expense_date, category, description,
              amount, payment_mode, payment_reference, status, created_at
       FROM dairy_operating_expenses
       WHERE organization_id = $1
         AND ${filters.join(' AND ')}
       ORDER BY expense_date DESC, created_at DESC
       LIMIT 200;`, params);
        const totalExpenses = round2(resRows.rows.reduce((sum, r) => sum + Number(r.amount || 0), 0));
        res.json({
            success: true,
            summary: {
                count: resRows.rows.length,
                totalOperatingExpenses: totalExpenses,
            },
            data: resRows.rows.map((r) => ({
                id: r.id,
                centerId: r.center_id ?? null,
                expenseDate: toDateOnly(r.expense_date),
                category: r.category,
                description: r.description,
                amount: round2(Number(r.amount || 0)),
                paymentMode: r.payment_mode,
                paymentReference: r.payment_reference ?? null,
                status: r.status,
                createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
            })),
        });
    }
    catch (err) {
        next(err);
    }
});
router.post('/operating-expenses', authenticate, authorizePermission('billing:manage', 'reports:dairy_read', 'settings:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveAuthorizedOrgId(req, res);
        if (!organizationId)
            return;
        const { expenseDate, category, description, amount, paymentMode = 'CASH', paymentReference = null, centerId = null, idempotencyKey, } = req.body || {};
        const cleanDate = typeof expenseDate === 'string' && ISO_DATE_RE.test(expenseDate.trim())
            ? expenseDate.trim()
            : new Date().toISOString().slice(0, 10);
        const cleanCategory = String(category || '').trim().toUpperCase();
        const cleanMode = String(paymentMode || 'CASH').trim().toUpperCase();
        const numericAmount = round2(Number(amount));
        const cleanDesc = typeof description === 'string' ? description.trim() : '';
        if (!ALLOWED_EXPENSE_CATEGORIES.has(cleanCategory)) {
            res.status(400).json({ success: false, error: `Invalid category. Allowed: ${Array.from(ALLOWED_EXPENSE_CATEGORIES).join(', ')}` });
            return;
        }
        if (!ALLOWED_EXPENSE_MODES.has(cleanMode)) {
            res.status(400).json({ success: false, error: `Invalid paymentMode. Allowed: ${Array.from(ALLOWED_EXPENSE_MODES).join(', ')}` });
            return;
        }
        if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
            res.status(400).json({ success: false, error: 'Expense amount must be greater than 0.' });
            return;
        }
        if (!cleanDesc) {
            res.status(400).json({ success: false, error: 'Expense description is required.' });
            return;
        }
        const client = await getStrictPaymentTenantDb(organizationId);
        const expScope = await resolveStaffCenterScope(req, {
            organizationId,
            requestedCenterId: centerId,
            allowSuperAdmin: false,
            db: client,
            verifyDbAssignments: true,
            requiredOrgPermissions: ['billing:manage', 'reports:dairy_read', 'settings:manage'],
            requiredCenterPermissions: ['billing:manage', 'reports:dairy_read', 'settings:manage'],
        });
        const effectiveExpenseCenterId = expScope.isOrganizationWide
            ? (expScope.effectiveCenterId || centerId || null)
            : (expScope.effectiveCenterId || expScope.allowedCenterIds[0] || null);
        const key = typeof idempotencyKey === 'string' && idempotencyKey.trim()
            ? idempotencyKey.trim().slice(0, 128)
            : `OPEX-${organizationId.slice(0, 8)}-${crypto.randomUUID()}`;
        const existing = await client.query(`SELECT * FROM dairy_operating_expenses WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`, [organizationId, key]);
        if (existing.rows.length > 0) {
            const row = existing.rows[0];
            res.status(200).json({
                success: true,
                idempotentReplay: true,
                data: {
                    id: row.id,
                    expenseDate: toDateOnly(row.expense_date),
                    category: row.category,
                    description: row.description,
                    amount: round2(Number(row.amount || 0)),
                    paymentMode: row.payment_mode,
                    paymentReference: row.payment_reference ?? null,
                    status: row.status,
                },
            });
            return;
        }
        const ins = await client.query(`INSERT INTO dairy_operating_expenses (
        organization_id, center_id, expense_date, category, description,
        amount, payment_mode, payment_reference, status, idempotency_key, created_by
      ) VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8, 'POSTED', $9, $10)
      RETURNING *;`, [
            organizationId,
            effectiveExpenseCenterId,
            cleanDate,
            cleanCategory,
            cleanDesc,
            numericAmount,
            cleanMode,
            paymentReference || null,
            key,
            req.user?.userId || null,
        ]);
        const row = ins.rows[0];
        res.status(201).json({
            success: true,
            data: {
                id: row.id,
                centerId: row.center_id ?? null,
                expenseDate: toDateOnly(row.expense_date),
                category: row.category,
                description: row.description,
                amount: round2(Number(row.amount || 0)),
                paymentMode: row.payment_mode,
                paymentReference: row.payment_reference ?? null,
                status: row.status,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
router.post('/operating-expenses/:id/reverse', authenticate, authorizePermission('billing:manage', 'settings:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveAuthorizedOrgId(req, res);
        if (!organizationId)
            return;
        const expenseId = String(req.params['id'] || '');
        if (!UUID_RE.test(expenseId)) {
            res.status(400).json({ success: false, error: 'Invalid expense id.' });
            return;
        }
        const client = await getStrictPaymentTenantDb(organizationId);
        const upd = await client.query(`UPDATE dairy_operating_expenses
       SET status = 'REVERSED', updated_at = NOW()
       WHERE id = $1 AND organization_id = $2 AND status = 'POSTED'
       RETURNING *;`, [expenseId, organizationId]);
        if (upd.rows.length === 0) {
            res.status(404).json({ success: false, error: 'Posted operating expense not found or already reversed.' });
            return;
        }
        res.json({ success: true, data: { id: upd.rows[0].id, status: upd.rows[0].status } });
    }
    catch (err) {
        next(err);
    }
});
// 3c. Complete Dairy Profit & Loss Statement (Strict SQL Center Scope + Zero Payout Double-Counting)
const profitLossHandler = async (req, res, next) => {
    try {
        const authScope = await authorizeCenterScopedReportRequest(req, res, [
            'reports:dairy_read',
            'reports:read',
            'billing:read',
            'billing:manage',
        ]);
        if (!authScope)
            return;
        const { organizationId, client, centerScope } = authScope;
        const fromDate = typeof req.query['fromDate'] === 'string' && ISO_DATE_RE.test(req.query['fromDate'].trim())
            ? req.query['fromDate'].trim()
            : null;
        const toDate = typeof req.query['toDate'] === 'string' && ISO_DATE_RE.test(req.query['toDate'].trim())
            ? req.query['toDate'].trim()
            : null;
        const centerId = centerScope.effectiveCenterId
            || (!centerScope.isOrganizationWide ? centerScope.allowedCenterIds[0] || null : null);
        const pnl = await buildDairyProfitLossReport(client, {
            organizationId,
            centerId,
            allowedCenterIds: !centerScope.isOrganizationWide ? centerScope.allowedCenterIds : undefined,
            fromDate,
            toDate,
        });
        const format = resolveExportFormat(req.query['format']);
        if (format !== 'json') {
            const ctx = makeReportContextFromScope(req, organizationId, client, centerScope, fromDate, toDate);
            const doc = adaptProfitLossToDocument(ctx, pnl);
            await recordReportAuditEvent(client, {
                organizationId,
                centerId: centerScope.effectiveCenterId,
                userId: req.user?.userId,
                action: 'REPORT_EXPORTED',
                entityType: 'REPORT',
                metadata: { reportType: 'DAIRY_PROFIT_LOSS', format, locale: ctx.locale },
            });
            await sendCanonicalExportResponse(res, doc, format, `dfarm-profit-loss-${Date.now()}`);
            return;
        }
        res.json({
            success: true,
            reportType: 'DAIRY_PROFIT_LOSS',
            generatedAt: new Date().toISOString(),
            data: pnl,
        });
    }
    catch (err) {
        next(err);
    }
};
router.get('/profit-loss', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'billing:read', 'billing:manage'), profitLossHandler);
router.get('/pnl', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'billing:read', 'billing:manage'), profitLossHandler);
// 4. Unified Center-Scoped Multi-Format Export (JSON / CSV / XLSX / PDF in EN / MR / KN)
router.get('/export', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'billing:read', 'billing:manage', 'advances:read', 'bonus:read', 'sales:read', 'feed:read', 'audit:read', 'devices:read', 'rate_charts:read', 'customers:read'), async (req, res, next) => {
    try {
        const type = (req.query['type'] || 'collections').trim().toLowerCase();
        const format = resolveExportFormat(req.query['format']);
        const fromDate = typeof (req.query['fromDate'] || req.query['startDate']) === 'string'
            ? String(req.query['fromDate'] || req.query['startDate']).trim().slice(0, 10)
            : '';
        const toDate = typeof (req.query['toDate'] || req.query['endDate']) === 'string'
            ? String(req.query['toDate'] || req.query['endDate']).trim().slice(0, 10)
            : '';
        const cleanFrom = ISO_DATE_RE.test(fromDate) ? fromDate : null;
        const cleanTo = ISO_DATE_RE.test(toDate) ? toDate : null;
        if (type === 'collections') {
            const authScope = await authorizeCenterScopedReportRequest(req, res, ['reports:dairy_read', 'reports:read', 'billing:manage', 'billing:read', 'collections:view_all', 'collections:view_session']);
            if (!authScope)
                return;
            const { organizationId, client, centerScope } = authScope;
            const shift = typeof req.query['shift'] === 'string' && req.query['shift'].trim()
                ? req.query['shift'].trim().toUpperCase()
                : null;
            const milkCategory = typeof (req.query['milkCategory'] || req.query['category']) === 'string'
                ? String(req.query['milkCategory'] || req.query['category']).trim().toUpperCase()
                : null;
            const params = [organizationId];
            const filters = [];
            if (!centerScope.isOrganizationWide) {
                filters.push(buildSqlInClause('mc.center_id::text', centerScope.allowedCenterIds, params));
            }
            else if (centerScope.effectiveCenterId) {
                params.push(centerScope.effectiveCenterId);
                filters.push(`mc.center_id = $${params.length}`);
            }
            if (cleanFrom) {
                params.push(cleanFrom);
                filters.push(`mc.business_date >= $${params.length}::date`);
            }
            if (cleanTo) {
                params.push(cleanTo);
                filters.push(`mc.business_date <= $${params.length}::date`);
            }
            if (shift && (shift === 'MORNING' || shift === 'EVENING')) {
                params.push(shift);
                filters.push(`mc.shift_type = $${params.length}`);
            }
            if (milkCategory && (milkCategory === 'COW' || milkCategory === 'BUFFALO' || milkCategory === 'MIXED')) {
                params.push(milkCategory);
                filters.push(`mc.milk_category = $${params.length}`);
            }
            const extraWhere = filters.length > 0 ? `AND ${filters.join(' AND ')}` : '';
            const result = await client.query(`SELECT mc.business_date AS collection_date,
                mc.shift_type AS shift,
                c.farmer_code,
                c.full_name,
                mc.milk_category,
                UPPER(COALESCE(mc.measurement_unit, 'UNKNOWN')) AS measurement_unit,
                mc.net_weight AS quantity,
                mc.fat_percentage,
                mc.snf_percentage,
                mc.clr_density AS degree_percentage,
                mc.applied_rate_per_unit AS rate_per_unit,
                mc.total_amount,
                mc.transaction_status AS status
         FROM milk_collections mc
         JOIN customers c ON c.id = mc.customer_id
         JOIN dairy_centers dc ON dc.id = mc.center_id
         WHERE dc.organization_id = $1
           AND c.organization_id = $1
           AND COALESCE(mc.transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')
           ${extraWhere}
         ORDER BY mc.business_date DESC, mc.created_at DESC LIMIT 3000;`, params);
            const rows = result.rows;
            let totalKg = 0;
            let totalLiters = 0;
            let unknownUnitCount = 0;
            let totalAmt = 0;
            let fatSum = 0;
            let fatCnt = 0;
            let snfSum = 0;
            let snfCnt = 0;
            const mapped = rows.map((r) => {
                const unit = String(r.measurement_unit || 'UNKNOWN');
                const wt = Number(r.quantity ?? 0);
                if (unit === 'KG')
                    totalKg += wt;
                else if (unit === 'LITERS')
                    totalLiters += wt;
                else
                    unknownUnitCount++;
                totalAmt += Number(r.total_amount ?? 0);
                if (r.fat_percentage != null) {
                    fatSum += Number(r.fat_percentage);
                    fatCnt++;
                }
                if (r.snf_percentage != null) {
                    snfSum += Number(r.snf_percentage);
                    snfCnt++;
                }
                return {
                    date: toDateOnly(r.collection_date),
                    shift: r.shift,
                    farmerCode: r.farmer_code,
                    customerName: r.full_name,
                    milkCategory: r.milk_category,
                    measurementUnit: unit,
                    quantity: wt,
                    fatPercentage: r.fat_percentage != null ? Number(r.fat_percentage) : null,
                    snfPercentage: r.snf_percentage != null ? Number(r.snf_percentage) : null,
                    clrDensity: r.degree_percentage != null ? Number(r.degree_percentage) : null,
                    ratePerUnit: Number(r.rate_per_unit ?? 0),
                    totalAmount: Number(r.total_amount ?? 0),
                    status: r.status || 'COMPLETED',
                };
            });
            if (format === 'xlsx' || format === 'pdf' || format === 'csv') {
                const ctx = await resolveReportContext(req, ['reports:dairy_read', 'reports:read', 'billing:manage', 'billing:read', 'collections:view_all'], ['reports:dairy_read', 'reports:read', 'billing:read', 'collections:view_all', 'collections:view_session']);
                const doc = adaptCollectionsToDocument(ctx, {
                    totalRecords: mapped.length,
                    totalKg: round2(totalKg),
                    totalLiters: round2(totalLiters),
                    unknownUnitCount,
                    totalAmount: round2(totalAmt),
                    averageFat: fatCnt > 0 ? round2(fatSum / fatCnt) : 0,
                    averageSnf: snfCnt > 0 ? round2(snfSum / snfCnt) : 0,
                }, mapped);
                await recordReportAuditEvent(client, {
                    organizationId,
                    centerId: centerScope.effectiveCenterId,
                    userId: req.user?.userId,
                    action: 'REPORT_EXPORTED',
                    entityType: 'REPORT',
                    metadata: { reportType: 'collections', format, locale: ctx.locale, rowCount: mapped.length },
                });
                await sendCanonicalExportResponse(res, doc, format, `dfarm-collections-${Date.now()}`);
                return;
            }
            res.json({ success: true, count: mapped.length, data: mapped });
            return;
        }
        if (type === 'profit-loss' || type === 'pnl') {
            const authScope = await authorizeCenterScopedReportRequest(req, res, ['reports:dairy_read', 'reports:read', 'billing:read', 'billing:manage']);
            if (!authScope)
                return;
            const { organizationId, client, centerScope } = authScope;
            const centerId = centerScope.effectiveCenterId
                || (!centerScope.isOrganizationWide ? centerScope.allowedCenterIds[0] || null : null);
            const pnl = await buildDairyProfitLossReport(client, {
                organizationId,
                centerId,
                allowedCenterIds: !centerScope.isOrganizationWide ? centerScope.allowedCenterIds : undefined,
                fromDate: cleanFrom,
                toDate: cleanTo,
            });
            if (format === 'xlsx' || format === 'pdf' || format === 'csv') {
                const ctx = makeReportContextFromScope(req, organizationId, client, centerScope, cleanFrom, cleanTo);
                const doc = adaptProfitLossToDocument(ctx, pnl);
                await recordReportAuditEvent(client, {
                    organizationId,
                    centerId: centerScope.effectiveCenterId,
                    userId: req.user?.userId,
                    action: 'REPORT_EXPORTED',
                    entityType: 'REPORT',
                    metadata: { reportType: 'profit-loss', format, locale: ctx.locale },
                });
                await sendCanonicalExportResponse(res, doc, format, `dfarm-profit-loss-${Date.now()}`);
                return;
            }
            res.json({ success: true, data: pnl });
            return;
        }
        // Unified export dispatch for Phase 8 report types
        const ctx = await resolveReportContext(req, ['reports:dairy_read', 'reports:read', 'billing:read', 'billing:manage', 'collections:view_all', 'advances:read', 'bonus:read', 'sales:read', 'feed:read', 'audit:read', 'devices:read', 'rate_charts:read', 'customers:read'], ['reports:dairy_read', 'reports:read', 'billing:read', 'collections:view_all', 'collections:view_session', 'advances:read', 'sales:read', 'feed:read', 'audit:read', 'devices:read', 'rate_charts:read', 'customers:read'], { requireOrganizationWide: type === 'cash-bank-book' });
        let canonicalRes = null;
        if (type === 'shift-summary')
            canonicalRes = await buildShiftSummaryReport(ctx, req.query['shift'] || undefined);
        else if (type === 'period-collection') {
            const g = String(req.query['granularity'] || 'daily').toLowerCase();
            const granularity = g === 'monthly' || g === 'yearly' ? g : 'daily';
            canonicalRes = await buildPeriodCollectionReport(ctx, granularity);
        }
        else if (type === 'center-performance')
            canonicalRes = await buildCenterPerformanceReport(ctx);
        else if (type === 'farmer-collection')
            canonicalRes = await buildFarmerCollectionReport(ctx);
        else if (type === 'billing-obligations')
            canonicalRes = await buildBillingObligationsReport(ctx);
        else if (type === 'pending-approvals')
            canonicalRes = await buildPendingApprovalsReport(ctx);
        else if (type === 'rate-charts')
            canonicalRes = await buildRateChartsReport(ctx);
        else if (type === 'registration-directory')
            canonicalRes = await buildRegistrationDirectoryReport(ctx);
        else if (type === 'audit-history')
            canonicalRes = await buildAuditHistoryReport(ctx);
        if (canonicalRes) {
            await recordReportAuditEvent(ctx.tenantDb, {
                organizationId: ctx.organizationId,
                centerId: ctx.centerScope.effectiveCenterId,
                userId: req.user?.userId,
                action: 'REPORT_EXPORTED',
                entityType: 'REPORT',
                metadata: { reportType: type, format, locale: ctx.locale },
            });
            if (format === 'json') {
                res.json({ success: true, ...canonicalRes });
            }
            else {
                await sendCanonicalExportResponse(res, canonicalRes.document, format, `dfarm-${type}-${Date.now()}`);
            }
            return;
        }
        res.status(400).json({ success: false, error: `Unsupported export type: ${type}` });
    }
    catch (err) {
        next(err);
    }
});
router.get('/advances', authenticate, authorizePermission('reports:dairy_read', 'advances:read', 'billing:read'), async (req, res, next) => {
    try {
        const authScope = await authorizeCenterScopedReportRequest(req, res, [
            'reports:dairy_read',
            'advances:read',
            'billing:read',
        ]);
        if (!authScope)
            return;
        const { organizationId, client, centerScope } = authScope;
        const scopedCenterId = centerScope.effectiveCenterId
            || (!centerScope.isOrganizationWide && centerScope.allowedCenterIds.length === 1 ? centerScope.allowedCenterIds[0] : null);
        const report = await advanceService.getOutstandingReport(organizationId, scopedCenterId);
        if (!centerScope.isOrganizationWide && centerScope.allowedCenterIds.length > 0) {
            const allowedSet = new Set(centerScope.allowedCenterIds);
            report.activeAdvances = (report.activeAdvances || []).filter((a) => !a.centerId || allowedSet.has(String(a.centerId)));
        }
        const format = resolveExportFormat(req.query['format']);
        if (format !== 'json') {
            const ctx = makeReportContextFromScope(req, organizationId, client, centerScope);
            const doc = adaptAdvancesToDocument(ctx, report);
            await recordReportAuditEvent(client, {
                organizationId,
                centerId: centerScope.effectiveCenterId,
                userId: req.user?.userId,
                action: 'REPORT_EXPORTED',
                entityType: 'REPORT',
                metadata: { reportType: 'ADVANCES_REGISTER', format, locale: ctx.locale },
            });
            await sendCanonicalExportResponse(res, doc, format, `dfarm-advances-${Date.now()}`);
            return;
        }
        res.json({ success: true, data: report });
    }
    catch (err) {
        next(err);
    }
});
router.get('/bonus', authenticate, authorizePermission('reports:dairy_read', 'bonus:read', 'billing:read'), async (req, res, next) => {
    try {
        const authScope = await authorizeCenterScopedReportRequest(req, res, [
            'reports:dairy_read',
            'bonus:read',
            'billing:read',
        ]);
        if (!authScope)
            return;
        const { organizationId, client, centerScope } = authScope;
        const financialYear = req.query['financialYear'];
        const periodId = req.query['periodId'];
        const centerId = centerScope.effectiveCenterId
            || (!centerScope.isOrganizationWide ? centerScope.allowedCenterIds[0] : undefined);
        const report = await annualBonusService.getBonusAnalyticsReport(organizationId, {
            financialYear,
            periodId,
            centerId,
        });
        const format = resolveExportFormat(req.query['format']);
        if (format !== 'json') {
            const ctx = makeReportContextFromScope(req, organizationId, client, centerScope);
            const doc = adaptBonusToDocument(ctx, report);
            await recordReportAuditEvent(client, {
                organizationId,
                centerId: centerScope.effectiveCenterId,
                userId: req.user?.userId,
                action: 'REPORT_EXPORTED',
                entityType: 'REPORT',
                metadata: { reportType: 'ANNUAL_BONUS', format, locale: ctx.locale },
            });
            await sendCanonicalExportResponse(res, doc, format, `dfarm-bonus-${Date.now()}`);
            return;
        }
        res.json({
            success: true,
            data: report,
        });
    }
    catch (err) {
        next(err);
    }
});
router.get('/milk-sales', authenticate, authorizePermission('reports:dairy_read', 'sales:read', 'dispatch:read'), async (req, res, next) => {
    try {
        const authScope = await authorizeCenterScopedReportRequest(req, res, [
            'reports:dairy_read',
            'sales:read',
            'dispatch:read',
        ]);
        if (!authScope)
            return;
        const { organizationId, client, centerScope } = authScope;
        const fromDate = typeof req.query['fromDate'] === 'string' && ISO_DATE_RE.test(req.query['fromDate']) ? req.query['fromDate'] : undefined;
        const toDate = typeof req.query['toDate'] === 'string' && ISO_DATE_RE.test(req.query['toDate']) ? req.query['toDate'] : undefined;
        const scopedCenterIds = !centerScope.isOrganizationWide ? centerScope.allowedCenterIds : undefined;
        const retailSales = await retailAndBulkMilkSalesService.listRetailSales(organizationId, {
            ...(scopedCenterIds !== undefined ? { centerIds: scopedCenterIds } : {}),
            fromDate,
            toDate,
            limit: 250,
        });
        const bulkDispatches = await retailAndBulkMilkSalesService.listBulkDispatches(organizationId, {
            ...(scopedCenterIds !== undefined ? { centerIds: scopedCenterIds } : {}),
            fromDate,
            toDate,
            limit: 250,
        });
        const filteredRetail = retailSales.filter((s) => {
            if (fromDate && s.businessDate < fromDate)
                return false;
            if (toDate && s.businessDate > toDate)
                return false;
            return true;
        });
        const rfidParams = [organizationId];
        const rfidFilters = [
            'organization_id = $1',
            `COALESCE(transaction_status, 'COMPLETED') = 'COMPLETED'`,
        ];
        if (!centerScope.isOrganizationWide) {
            rfidFilters.push(buildSqlInClause('center_id::text', centerScope.allowedCenterIds, rfidParams));
        }
        if (fromDate) {
            rfidParams.push(fromDate);
            rfidFilters.push(`business_date >= $${rfidParams.length}::date`);
        }
        if (toDate) {
            rfidParams.push(toDate);
            rfidFilters.push(`business_date <= $${rfidParams.length}::date`);
        }
        const rfidRes = await client.query(`SELECT COUNT(*)::int AS cnt, COALESCE(SUM(quantity_liters), 0) AS liters, COALESCE(SUM(total_amount), 0) AS revenue
         FROM dairy_milk_sales
         WHERE ${rfidFilters.join(' AND ')};`, rfidParams);
        const retailNetRevenue = round2(filteredRetail.filter((s) => s.status !== 'CANCELLED').reduce((acc, s) => acc + s.netAmount, 0));
        const retailLiters = round2(filteredRetail.filter((s) => s.status !== 'CANCELLED').reduce((acc, s) => acc + (s.quantityLiters - s.returnedQuantityLiters), 0));
        const bulkDispatchedLiters = round2(bulkDispatches.filter((d) => d.status !== 'CANCELLED').reduce((acc, d) => acc + d.dispatchedQuantityLiters, 0));
        const bulkAcceptedLiters = round2(bulkDispatches.filter((d) => ['PARTIALLY_ACCEPTED', 'ACCEPTED', 'SETTLED'].includes(d.status)).reduce((acc, d) => acc + Number(d.acceptedQuantityLiters ?? 0), 0));
        const bulkNetReceivable = round2(bulkDispatches.filter((d) => ['PARTIALLY_ACCEPTED', 'ACCEPTED', 'SETTLED'].includes(d.status)).reduce((acc, d) => acc + d.netReceivableAmount, 0));
        const bulkSettled = round2(bulkDispatches.reduce((acc, d) => acc + d.settledAmount, 0));
        const milkSalesSummary = {
            rfidDebitCount: Number(rfidRes.rows[0]?.cnt || 0),
            rfidDebitLiters: round2(Number(rfidRes.rows[0]?.liters || 0)),
            rfidDebitRevenue: round2(Number(rfidRes.rows[0]?.revenue || 0)),
            retailCount: filteredRetail.length,
            retailLiters,
            retailNetRevenue,
            bulkDispatchCount: bulkDispatches.length,
            bulkDispatchedLiters,
            bulkAcceptedLiters,
            bulkNetReceivable,
            bulkSettled,
            bulkOutstanding: round2(Math.max(0, bulkNetReceivable - bulkSettled)),
        };
        const format = resolveExportFormat(req.query['format']);
        if (format !== 'json') {
            const ctx = makeReportContextFromScope(req, organizationId, client, centerScope, fromDate || null, toDate || null);
            const doc = adaptMilkSalesToDocument(ctx, milkSalesSummary, filteredRetail, bulkDispatches);
            await recordReportAuditEvent(client, {
                organizationId,
                centerId: centerScope.effectiveCenterId,
                userId: req.user?.userId,
                action: 'REPORT_EXPORTED',
                entityType: 'REPORT',
                metadata: { reportType: 'MILK_SALES_AND_DISPATCH', format, locale: ctx.locale },
            });
            await sendCanonicalExportResponse(res, doc, format, `dfarm-milk-sales-${Date.now()}`);
            return;
        }
        res.json({
            success: true,
            data: {
                summary: milkSalesSummary,
                retailSales: filteredRetail,
                bulkDispatches,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
router.get('/cash-bank-book', authenticate, authorizePermission('reports:dairy_read', 'accounts:cashbook_read', 'billing:read'), async (req, res, next) => {
    try {
        const organizationId = resolveAuthorizedOrgId(req, res);
        if (!organizationId)
            return;
        const cashScope = await resolveStaffCenterScope(req, {
            organizationId,
            requestedCenterId: req.query['centerId'],
            requestedAll: String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
                String(req.query['scope'] || '').toUpperCase() === 'ALL',
            requireOrganizationWide: true,
            allowSuperAdmin: false,
            requiredOrgPermissions: ['reports:dairy_read', 'accounts:cashbook_read', 'billing:read'],
        });
        const client = await getStrictPaymentTenantDb(organizationId);
        const fromDate = typeof req.query['fromDate'] === 'string' && ISO_DATE_RE.test(req.query['fromDate']) ? req.query['fromDate'] : null;
        const toDate = typeof req.query['toDate'] === 'string' && ISO_DATE_RE.test(req.query['toDate']) ? req.query['toDate'] : null;
        const entries = [];
        const dcParams = [organizationId];
        let dcWhere = '';
        if (fromDate) {
            dcParams.push(fromDate);
            dcWhere += ` AND entry_date >= $${dcParams.length}::date`;
        }
        if (toDate) {
            dcParams.push(toDate);
            dcWhere += ` AND entry_date <= $${dcParams.length}::date`;
        }
        const dairyCashRes = await client.query(`SELECT id, entry_date, entry_type, payment_channel, direction, amount,
                payment_reference, counterparty_name, description, occurred_at
         FROM dairy_cash_bank_entries
         WHERE organization_id = $1 ${dcWhere}
         ORDER BY occurred_at DESC LIMIT 500;`, dcParams);
        for (const r of dairyCashRes.rows) {
            entries.push({
                id: r.id,
                source: 'DAIRY_TREASURY',
                entryDate: toDateOnly(r.entry_date),
                entryType: r.entry_type,
                paymentChannel: r.payment_channel,
                direction: r.direction,
                amount: round2(Number(r.amount)),
                paymentReference: r.payment_reference ?? null,
                counterparty: r.counterparty_name ?? null,
                description: r.description,
                occurredAt: r.occurred_at ? new Date(r.occurred_at).toISOString() : new Date().toISOString(),
            });
        }
        const fcParams = [organizationId];
        let fcWhere = '';
        if (fromDate) {
            fcParams.push(fromDate);
            fcWhere += ` AND occurred_at::date >= $${fcParams.length}::date`;
        }
        if (toDate) {
            fcParams.push(toDate);
            fcWhere += ` AND occurred_at::date <= $${fcParams.length}::date`;
        }
        const feedCashRes = await client.query(`SELECT id, occurred_at::date AS entry_date, entry_type, payment_channel, direction, amount,
                payment_reference, description, occurred_at
         FROM feed_cash_bank_ledger
         WHERE organization_id = $1 ${fcWhere}
         ORDER BY occurred_at DESC LIMIT 400;`, fcParams);
        for (const r of feedCashRes.rows) {
            entries.push({
                id: r.id,
                source: 'FEED_STORE',
                entryDate: toDateOnly(r.entry_date),
                entryType: r.entry_type,
                paymentChannel: r.payment_channel,
                direction: r.direction,
                amount: round2(Number(r.amount)),
                paymentReference: r.payment_reference ?? null,
                counterparty: null,
                description: r.description,
                occurredAt: r.occurred_at ? new Date(r.occurred_at).toISOString() : new Date().toISOString(),
            });
        }
        const expParamsCb = [organizationId];
        let expWhereCb = '';
        if (fromDate) {
            expParamsCb.push(fromDate);
            expWhereCb += ` AND expense_date >= $${expParamsCb.length}::date`;
        }
        if (toDate) {
            expParamsCb.push(toDate);
            expWhereCb += ` AND expense_date <= $${expParamsCb.length}::date`;
        }
        const expRes = await client.query(`SELECT id, expense_date, category, payment_mode, amount, payment_reference, description, created_at
         FROM dairy_operating_expenses
         WHERE organization_id = $1 AND status = 'POSTED' ${expWhereCb}
         ORDER BY expense_date DESC LIMIT 400;`, expParamsCb);
        for (const r of expRes.rows) {
            entries.push({
                id: r.id,
                source: 'OPERATING_EXPENSE',
                entryDate: toDateOnly(r.expense_date),
                entryType: `EXPENSE_${r.category}`,
                paymentChannel: r.payment_mode,
                direction: 'OUTFLOW',
                amount: round2(Number(r.amount)),
                paymentReference: r.payment_reference ?? null,
                counterparty: null,
                description: r.description,
                occurredAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
            });
        }
        const payCbParams = [organizationId];
        let payCbWhere = '';
        if (fromDate) {
            payCbParams.push(fromDate);
            payCbWhere += ` AND COALESCE(cp.settled_at, cp.created_at)::date >= $${payCbParams.length}::date`;
        }
        if (toDate) {
            payCbParams.push(toDate);
            payCbWhere += ` AND COALESCE(cp.settled_at, cp.created_at)::date <= $${payCbParams.length}::date`;
        }
        const payoutRes = await client.query(`SELECT cp.id, COALESCE(cp.settled_at, cp.created_at)::date AS entry_date, cp.payment_method, cp.amount,
                cp.reference_number, c.full_name, cp.notes, cp.settled_at, cp.created_at
         FROM customer_payouts cp
         JOIN customers c ON c.id = cp.customer_id
         WHERE cp.organization_id = $1
           AND cp.status IN ('SETTLED', 'DISBURSED', 'PAID')
           ${payCbWhere}
         ORDER BY COALESCE(cp.settled_at, cp.created_at) DESC LIMIT 400;`, payCbParams);
        for (const r of payoutRes.rows) {
            entries.push({
                id: r.id,
                source: 'FARMER_PAYOUT',
                entryDate: toDateOnly(r.entry_date),
                entryType: 'FARMER_MILK_PAYOUT',
                paymentChannel: r.payment_method,
                direction: 'OUTFLOW',
                amount: round2(Number(r.amount)),
                paymentReference: r.reference_number ?? null,
                counterparty: r.full_name,
                description: r.notes || `Farmer payout to ${r.full_name}`,
                occurredAt: (r.settled_at || r.created_at) ? new Date(r.settled_at || r.created_at).toISOString() : new Date().toISOString(),
            });
        }
        entries.sort((a, b) => (b.occurredAt || '').localeCompare(a.occurredAt || ''));
        let totalCashIn = 0;
        let totalCashOut = 0;
        let totalBankIn = 0;
        let totalBankOut = 0;
        for (const e of entries) {
            const isCash = e.paymentChannel === 'CASH';
            if (e.direction === 'INFLOW') {
                if (isCash)
                    totalCashIn = round2(totalCashIn + e.amount);
                else
                    totalBankIn = round2(totalBankIn + e.amount);
            }
            else {
                if (isCash)
                    totalCashOut = round2(totalCashOut + e.amount);
                else
                    totalBankOut = round2(totalBankOut + e.amount);
            }
        }
        const cbSummary = {
            totalCashIn,
            totalCashOut,
            netCashBalance: round2(totalCashIn - totalCashOut),
            totalBankIn,
            totalBankOut,
            netBankBalance: round2(totalBankIn - totalBankOut),
            netCombinedCashAndBank: round2(totalCashIn + totalBankIn - totalCashOut - totalBankOut),
            totalInflow: round2(totalCashIn + totalBankIn),
            totalOutflow: round2(totalCashOut + totalBankOut),
            cashBalance: round2(totalCashIn - totalCashOut),
            bankAndOnlineBalance: round2(totalBankIn - totalBankOut),
            netBalance: round2(totalCashIn + totalBankIn - totalCashOut - totalBankOut),
        };
        const format = resolveExportFormat(req.query['format']);
        if (format !== 'json') {
            const ctx = makeReportContextFromScope(req, organizationId, client, cashScope, fromDate, toDate);
            const doc = adaptCashBankToDocument(ctx, cbSummary, entries);
            await recordReportAuditEvent(client, {
                organizationId,
                userId: req.user?.userId,
                action: 'REPORT_EXPORTED',
                entityType: 'REPORT',
                metadata: { reportType: 'CASH_BANK_BOOK', format, locale: ctx.locale, rowCount: entries.length },
            });
            await sendCanonicalExportResponse(res, doc, format, `dfarm-cash-bank-book-${Date.now()}`);
            return;
        }
        res.json({
            success: true,
            data: {
                summary: cbSummary,
                entries,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
router.post('/cash-bank-book', authenticate, authorizePermission('accounts:cashbook_manage', 'expenses:manage', 'billing:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveAuthorizedOrgId(req, res);
        if (!organizationId || !req.user?.userId)
            return;
        const { entryDate, entryType, paymentChannel = 'CASH', direction, amount, paymentReference, counterpartyName, description, centerId, idempotencyKey, } = req.body || {};
        const amt = round2(Number(amount));
        if (!(amt > 0)) {
            res.status(400).json({ success: false, error: 'Positive amount is required.' });
            return;
        }
        if (!['INFLOW', 'OUTFLOW'].includes(String(direction).toUpperCase())) {
            res.status(400).json({ success: false, error: 'direction must be INFLOW or OUTFLOW.' });
            return;
        }
        if (!description || String(description).trim().length < 3) {
            res.status(400).json({ success: false, error: 'Description (min 3 characters) is required.' });
            return;
        }
        const client = await getStrictPaymentTenantDb(organizationId);
        const centerScope = await resolveStaffCenterScope(req, {
            organizationId,
            requestedCenterId: centerId,
            allowSuperAdmin: false,
            db: client,
            requiredOrgPermissions: ['accounts:cashbook_manage', 'expenses:manage', 'billing:manage'],
            requiredCenterPermissions: ['accounts:cashbook_manage', 'expenses:manage', 'billing:manage'],
        });
        const resolvedCenterId = centerScope.isOrganizationWide
            ? (centerScope.requestedCenterId || centerScope.effectiveCenterId || null)
            : (centerScope.effectiveCenterId || centerScope.allowedCenterIds[0] || null);
        if (!centerScope.isOrganizationWide && !resolvedCenterId) {
            res.status(403).json({
                success: false,
                code: 'CENTER_SCOPE_REQUIRED',
                error: 'Valid active collection center assignment is required to post cash/bank book entries.',
            });
            return;
        }
        const idem = String(idempotencyKey || `CASHBOOK-${organizationId}-${crypto.randomUUID()}`);
        const ins = await client.query(`INSERT INTO dairy_cash_bank_entries (
          organization_id, center_id, entry_date, entry_type, payment_channel, direction,
          amount, payment_reference, counterparty_name, description, idempotency_key, actor_id, occurred_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9, $10, $11, $12, NOW()
        )
        ON CONFLICT (organization_id, idempotency_key) DO NOTHING
        RETURNING *;`, [
            organizationId,
            resolvedCenterId,
            entryDate && ISO_DATE_RE.test(entryDate) ? entryDate : new Date().toISOString().slice(0, 10),
            String(entryType || 'MANUAL_CASH_ENTRY').slice(0, 50),
            ['CASH', 'ONLINE', 'BANK_TRANSFER', 'UPI', 'CHEQUE'].includes(String(paymentChannel).toUpperCase())
                ? String(paymentChannel).toUpperCase()
                : 'CASH',
            String(direction).toUpperCase(),
            amt,
            paymentReference || null,
            counterpartyName || null,
            String(description).trim(),
            idem,
            req.user.userId,
        ]);
        res.status(201).json({ success: true, data: ins.rows[0] || { idempotencyKey: idem } });
    }
    catch (err) {
        next(err);
    }
});
router.get('/farmer-outstanding', authenticate, authorizePermission('reports:dairy_read', 'billing:read', 'ledger:read'), async (req, res, next) => {
    try {
        const authScope = await authorizeCenterScopedReportRequest(req, res, [
            'reports:dairy_read',
            'billing:read',
            'ledger:read',
        ]);
        if (!authScope)
            return;
        const { organizationId, client, centerScope } = authScope;
        const custParams = [organizationId];
        let custCenterFilter = '';
        if (!centerScope.isOrganizationWide) {
            custCenterFilter = `AND ${buildSqlInClause('c.primary_center_id::text', centerScope.allowedCenterIds, custParams)}`;
        }
        const rows = await client.query(`SELECT c.id, c.farmer_code, c.full_name, c.normalized_mobile_number AS phone_number, dc.name AS center_name,
                COALESCE(cla.current_balance, 0) AS ledger_balance
         FROM customers c
         LEFT JOIN customer_ledger_accounts cla ON cla.customer_id = c.id
         LEFT JOIN dairy_centers dc ON dc.id = c.primary_center_id
         WHERE c.organization_id = $1 AND COALESCE(c.is_deleted, FALSE) = FALSE
           ${custCenterFilter}
         ORDER BY c.farmer_code ASC, c.full_name ASC;`, custParams);
        const advParams = [organizationId];
        let advCenterJoin = '';
        let advCenterFilter = '';
        if (!centerScope.isOrganizationWide) {
            advCenterJoin =
                'JOIN customers c ON c.id = ca.customer_id AND c.organization_id = $1 AND COALESCE(c.is_deleted, FALSE) = FALSE';
            advCenterFilter = `AND ${buildSqlInClause('ca.center_id::text', centerScope.allowedCenterIds, advParams)} AND ${buildSqlInClause('c.primary_center_id::text', centerScope.allowedCenterIds, advParams)}`;
        }
        const advRes = await client.query(`SELECT ca.customer_id, COALESCE(SUM(ca.outstanding_amount), 0) AS adv_outstanding
         FROM customer_advances ca
         ${advCenterJoin}
         WHERE ca.organization_id = $1 AND ca.status = 'ACTIVE' AND ca.outstanding_amount > 0
           ${advCenterFilter}
         GROUP BY ca.customer_id;`, advParams);
        const advMap = new Map();
        for (const a of advRes.rows) {
            advMap.set(a.customer_id, round2(Number(a.adv_outstanding || 0)));
        }
        const billParams = [organizationId];
        let billCenterJoin = '';
        let billCenterFilter = '';
        if (!centerScope.isOrganizationWide) {
            billCenterJoin =
                'JOIN customers c ON c.id = mb.customer_id AND c.organization_id = $1 AND COALESCE(c.is_deleted, FALSE) = FALSE';
            billCenterFilter = `AND ${buildSqlInClause('mb.center_id::text', centerScope.allowedCenterIds, billParams)} AND ${buildSqlInClause('c.primary_center_id::text', centerScope.allowedCenterIds, billParams)}`;
        }
        const billRes = await client.query(`SELECT mb.customer_id, COALESCE(SUM(mb.remaining_payable), 0) AS unpaid_bills
         FROM monthly_bills mb
         ${billCenterJoin}
         WHERE mb.organization_id = $1 AND mb.bill_status <> 'CANCELLED' AND mb.payment_status IN ('UNPAID', 'PARTIALLY_PAID')
           ${billCenterFilter}
         GROUP BY mb.customer_id;`, billParams);
        const billMap = new Map();
        for (const b of billRes.rows) {
            billMap.set(b.customer_id, round2(Number(b.unpaid_bills || 0)));
        }
        const items = rows.rows.map((r) => ({
            customerId: r.id,
            farmerCode: r.farmer_code,
            fullName: r.full_name,
            phoneNumber: r.phone_number,
            centerName: r.center_name,
            ledgerBalance: round2(Number(r.ledger_balance || 0)),
            activeAdvanceOutstanding: advMap.get(r.id) || 0,
            unpaidBillsAmount: billMap.get(r.id) || 0,
        }));
        const totalDairyPayablesToFarmers = round2(items.filter((i) => i.ledgerBalance > 0).reduce((s, i) => s + i.ledgerBalance, 0));
        const totalFarmerReceivablesFromDebtors = round2(items.filter((i) => i.ledgerBalance < 0).reduce((s, i) => s + Math.abs(i.ledgerBalance), 0));
        const outstandingSummary = {
            farmersCount: items.length,
            totalDairyPayablesToFarmers,
            totalFarmerReceivablesFromDebtors,
            totalActiveAdvances: round2(items.reduce((s, i) => s + i.activeAdvanceOutstanding, 0)),
            totalUnpaidBills: round2(items.reduce((s, i) => s + i.unpaidBillsAmount, 0)),
        };
        const format = resolveExportFormat(req.query['format']);
        if (format !== 'json') {
            const ctx = makeReportContextFromScope(req, organizationId, client, centerScope);
            const doc = adaptOutstandingToDocument(ctx, outstandingSummary, items);
            await recordReportAuditEvent(client, {
                organizationId,
                centerId: centerScope.effectiveCenterId,
                userId: req.user?.userId,
                action: 'REPORT_EXPORTED',
                entityType: 'REPORT',
                metadata: { reportType: 'FARMER_OUTSTANDING', format, locale: ctx.locale, rowCount: items.length },
            });
            await sendCanonicalExportResponse(res, doc, format, `dfarm-farmer-outstanding-${Date.now()}`);
            return;
        }
        res.json({
            success: true,
            data: {
                summary: outstandingSummary,
                farmers: items.map((i) => ({ ...i, phoneNumber: maskPhoneNumber(i.phoneNumber) })),
            },
        });
    }
    catch (err) {
        next(err);
    }
});
router.get('/staff-activity', authenticate, authorizePermission('reports:dairy_read', 'audit:read', 'dairy:read_staff'), async (req, res, next) => {
    try {
        const authScope = await authorizeCenterScopedReportRequest(req, res, [
            'reports:dairy_read',
            'audit:read',
            'dairy:read_staff',
        ]);
        if (!authScope)
            return;
        const { organizationId, client, centerScope } = authScope;
        const logParams = [organizationId];
        let logCenterFilter = '';
        if (!centerScope.isOrganizationWide) {
            logCenterFilter = `AND ${buildSqlInClause('a.center_id::text', centerScope.allowedCenterIds, logParams)}`;
        }
        const logsRes = await client.query(`SELECT a.id, a.action, a.entity_type, a.entity_id, a.created_at,
                u.full_name AS user_name, u.role AS user_role
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.user_id
         WHERE a.organization_id = $1
           ${logCenterFilter}
         ORDER BY a.created_at DESC
         LIMIT 150;`, logParams);
        const collParams = [organizationId];
        let collCenterFilter = '';
        if (!centerScope.isOrganizationWide) {
            collCenterFilter = `AND ${buildSqlInClause('mc.center_id::text', centerScope.allowedCenterIds, collParams)}`;
        }
        const collRes = await client.query(`SELECT COALESCE(u.full_name, mc.device_id, 'Counter Operator') AS staff_name,
                COUNT(*)::int AS collection_count,
                COALESCE(SUM(CASE WHEN UPPER(mc.measurement_unit) = 'LITERS' THEN mc.net_weight ELSE 0 END), 0) AS total_liters_only,
                COALESCE(SUM(CASE WHEN UPPER(mc.measurement_unit) = 'KG' THEN mc.net_weight ELSE 0 END), 0) AS total_kg_only,
                COALESCE(SUM(CASE WHEN UPPER(mc.measurement_unit) = 'LITERS' THEN mc.net_weight ELSE 0 END), 0) AS total_liters
         FROM milk_collections mc
         JOIN dairy_centers dc ON dc.id = mc.center_id
         LEFT JOIN kiosk_shift_sessions kss ON kss.id = mc.kiosk_shift_session_id
         LEFT JOIN users u ON u.id = kss.opening_operator_id
         WHERE dc.organization_id = $1
           ${collCenterFilter}
         GROUP BY COALESCE(u.full_name, mc.device_id, 'Counter Operator');`, collParams);
        const format = resolveExportFormat(req.query['format']);
        if (format !== 'json') {
            const ctx = makeReportContextFromScope(req, organizationId, client, centerScope);
            const doc = adaptStaffActivityToDocument(ctx, collRes.rows, logsRes.rows);
            await recordReportAuditEvent(client, {
                organizationId,
                centerId: centerScope.effectiveCenterId,
                userId: req.user?.userId,
                action: 'REPORT_EXPORTED',
                entityType: 'REPORT',
                metadata: { reportType: 'STAFF_ACTIVITY', format, locale: ctx.locale },
            });
            await sendCanonicalExportResponse(res, doc, format, `dfarm-staff-activity-${Date.now()}`);
            return;
        }
        res.json({
            success: true,
            data: {
                operatorCollections: collRes.rows,
                recentAuditEvents: logsRes.rows,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
router.get('/device-health', authenticate, authorizePermission('reports:dairy_read', 'devices:read'), async (req, res, next) => {
    try {
        const authScope = await authorizeCenterScopedReportRequest(req, res, [
            'reports:dairy_read',
            'devices:read',
        ]);
        if (!authScope)
            return;
        const { organizationId, client, centerScope } = authScope;
        const devParams = [organizationId];
        let devCenterFilter = '';
        if (!centerScope.isOrganizationWide) {
            devCenterFilter = `AND ${buildSqlInClause('d.center_id::text', centerScope.allowedCenterIds, devParams)}`;
        }
        const devsRes = await client.query(`SELECT d.id, d.device_identifier, d.device_type, d.status, d.last_seen_at,
                dc.name AS center_name,
                dss.last_upstream_sync_at, dss.last_downstream_sync_at, dss.client_app_version
         FROM devices d
         LEFT JOIN dairy_centers dc ON dc.id = d.center_id
         LEFT JOIN device_sync_state dss ON dss.device_id = d.id
         WHERE d.organization_id = $1
           ${devCenterFilter}
         ORDER BY d.last_seen_at DESC NULLS LAST;`, devParams);
        const conflictParams = [organizationId];
        let conflictCenterFilter = '';
        if (!centerScope.isOrganizationWide) {
            conflictCenterFilter = `AND ${buildSqlInClause('d.center_id::text', centerScope.allowedCenterIds, conflictParams)}`;
        }
        const conflictsRes = await client.query(`SELECT scr.id, scr.entity_type, scr.conflict_reason, scr.recorded_at, scr.resolved_by
         FROM sync_conflict_records scr
         JOIN devices d ON d.id = scr.device_id
         WHERE d.organization_id = $1
           ${conflictCenterFilter}
         ORDER BY scr.recorded_at DESC LIMIT 50;`, conflictParams);
        const format = resolveExportFormat(req.query['format']);
        if (format !== 'json') {
            const ctx = makeReportContextFromScope(req, organizationId, client, centerScope);
            const doc = adaptDeviceHealthToDocument(ctx, devsRes.rows, conflictsRes.rows);
            await recordReportAuditEvent(client, {
                organizationId,
                centerId: centerScope.effectiveCenterId,
                userId: req.user?.userId,
                action: 'REPORT_EXPORTED',
                entityType: 'REPORT',
                metadata: { reportType: 'DEVICE_HEALTH', format, locale: ctx.locale },
            });
            await sendCanonicalExportResponse(res, doc, format, `dfarm-device-health-${Date.now()}`);
            return;
        }
        res.json({
            success: true,
            data: {
                devices: devsRes.rows,
                activeCount: devsRes.rows.filter((d) => d.status === 'ACTIVE').length,
                unresolvedConflicts: conflictsRes.rows.filter((c) => !c.resolved_by).length,
                syncConflicts: conflictsRes.rows,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// ============================================================================
// GATE 8.1 & 8.2 — PHASE 8 COMPREHENSIVE OWNER & STAFF REPORTS
// ============================================================================
async function handleCanonicalReportRoute(req, res, next, orgPerms, centerPerms, filenamePrefix, builder) {
    try {
        const ctx = await resolveReportContext(req, orgPerms, centerPerms);
        const payload = await builder(ctx);
        const format = resolveExportFormat(req.query['format']);
        if (format !== 'json') {
            await recordReportAuditEvent(ctx.tenantDb, {
                organizationId: ctx.organizationId,
                centerId: ctx.centerScope.effectiveCenterId,
                userId: req.user?.userId,
                action: 'REPORT_EXPORTED',
                entityType: 'REPORT',
                metadata: { reportType: payload.reportType || filenamePrefix, format, locale: ctx.locale },
            });
            await sendCanonicalExportResponse(res, payload.document, format, `${filenamePrefix}-${Date.now()}`);
            return;
        }
        const { document: _doc, ...rest } = payload;
        res.json({ success: true, document: _doc, ...rest });
    }
    catch (err) {
        next(err);
    }
}
router.get('/shift-summary', authenticate, (req, res, next) => handleCanonicalReportRoute(req, res, next, ['reports:dairy_read', 'collections:view_all', 'collections:view_session', 'billing:read'], ['reports:dairy_read', 'collections:view_all', 'collections:view_session'], 'dfarm-shift-summary', (ctx) => buildShiftSummaryReport(ctx, req.query['shift'] || undefined)));
router.get('/period-collection', authenticate, (req, res, next) => {
    const g = String(req.query['granularity'] || 'daily').toLowerCase();
    const granularity = g === 'monthly' || g === 'yearly' ? g : 'daily';
    return handleCanonicalReportRoute(req, res, next, ['reports:dairy_read', 'collections:view_all', 'billing:read'], ['reports:dairy_read', 'collections:view_all', 'collections:view_session'], `dfarm-collection-${granularity}`, (ctx) => buildPeriodCollectionReport(ctx, granularity));
});
router.get('/center-performance', authenticate, (req, res, next) => handleCanonicalReportRoute(req, res, next, ['reports:dairy_read', 'collections:view_all', 'dairy:read_staff'], ['reports:dairy_read', 'collections:view_all'], 'dfarm-center-performance', buildCenterPerformanceReport));
router.get('/farmer-collection', authenticate, (req, res, next) => handleCanonicalReportRoute(req, res, next, ['reports:dairy_read', 'collections:view_all', 'billing:read'], ['reports:dairy_read', 'collections:view_all', 'collections:view_session'], 'dfarm-farmer-collection', buildFarmerCollectionReport));
router.get('/billing-obligations', authenticate, (req, res, next) => handleCanonicalReportRoute(req, res, next, ['reports:dairy_read', 'billing:read', 'payments:read'], ['reports:dairy_read', 'billing:read', 'payments:read'], 'dfarm-billing-obligations', buildBillingObligationsReport));
router.get('/pending-approvals', authenticate, (req, res, next) => handleCanonicalReportRoute(req, res, next, ['reports:dairy_read', 'customers:approve', 'advances:approve', 'rate_charts:approve', 'rate_charts:manage', 'dairy:read_staff'], ['reports:dairy_read', 'customers:approve', 'customers:register', 'advances:approve', 'collections:view_all'], 'dfarm-pending-approvals', buildPendingApprovalsReport));
router.get('/rate-charts', authenticate, (req, res, next) => handleCanonicalReportRoute(req, res, next, ['reports:dairy_read', 'rate_charts:read', 'VIEW_RATE_CHARTS', 'rates:view', 'collections:view_all'], ['reports:dairy_read', 'rate_charts:read', 'VIEW_RATE_CHARTS', 'rates:view', 'collections:view_session', 'collections:view_all'], 'dfarm-rate-charts', buildRateChartsReport));
router.get('/registration-directory', authenticate, (req, res, next) => handleCanonicalReportRoute(req, res, next, ['reports:dairy_read', 'customers:read', 'customers:register', 'customers:approve', 'dairy:read_staff'], ['reports:dairy_read', 'customers:read', 'customers:register', 'customers:approve'], 'dfarm-registration-directory', buildRegistrationDirectoryReport));
router.get('/audit-history', authenticate, (req, res, next) => handleCanonicalReportRoute(req, res, next, ['reports:dairy_read', 'audit:read', 'dairy:read_staff'], ['reports:dairy_read', 'audit:read'], 'dfarm-audit-history', buildAuditHistoryReport));
// ============================================================================
// GATE 8.3 — UNIFIED FARMER STATEMENTS & DOCUMENTS (8 AUTHORITATIVE DOC TYPES)
// ============================================================================
router.get('/farmer-documents', authenticate, (_req, res) => {
    res.json({
        success: true,
        documentTypes: FARMER_DOCUMENT_TYPES,
    });
});
router.get('/farmer-documents/:docType', authenticate, async (req, res, next) => {
    try {
        const docType = parseFarmerDocumentType(req.params['docType']);
        if (!docType) {
            res.status(400).json({
                success: false,
                error: `Unsupported farmer document type '${req.params['docType']}'. Supported: ${FARMER_DOCUMENT_TYPES.join(', ')}`,
            });
            return;
        }
        const tokenOrgId = req.user?.organizationId;
        const requestedOrgId = req.query['organizationId'] ||
            req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            '';
        if (requestedOrgId && tokenOrgId && requestedOrgId !== tokenOrgId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy farmer document access blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || tokenOrgId)
            : tokenOrgId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy organization context is required.' });
            return;
        }
        const locale = normalizeReportLocale(req.query['locale'] || req.headers['accept-language']);
        const result = await buildFarmerDocument(req, {
            organizationId,
            customerId: typeof req.query['customerId'] === 'string' ? req.query['customerId'] : undefined,
            docType,
            fromDate: typeof req.query['fromDate'] === 'string' ? req.query['fromDate'] : undefined,
            toDate: typeof req.query['toDate'] === 'string' ? req.query['toDate'] : undefined,
            recordId: typeof req.query['recordId'] === 'string' ? req.query['recordId'] : undefined,
            locale,
        });
        const format = resolveExportFormat(req.query['format']);
        if (format !== 'json') {
            const tenantDb = await getStrictPaymentTenantDb(organizationId);
            const isFarmerActor = req.user?.actorType === 'CUSTOMER' || req.user?.role === 'FARMER_CUSTOMER';
            await recordReportAuditEvent(tenantDb, {
                organizationId,
                centerId: result.centerId,
                userId: isFarmerActor ? null : req.user?.userId || null,
                action: 'FARMER_DOCUMENT_EXPORTED',
                entityType: 'FARMER_DOCUMENT',
                entityId: result.customerId,
                metadata: {
                    docType,
                    format,
                    locale,
                    actorRole: req.user?.role || 'UNKNOWN',
                    referenceNumber: result.document.referenceNumber,
                },
            });
            await sendCanonicalExportResponse(res, result.document, format, `dfarm-${docType.toLowerCase()}-${result.document.referenceNumber}`, { summary: result.summary });
            return;
        }
        res.json({
            success: true,
            docType,
            summary: result.summary,
            document: result.document,
        });
    }
    catch (err) {
        next(err);
    }
});
async function buildDairyProfitLossReport(client, opts) {
    const { organizationId, centerId = null, allowedCenterIds, fromDate = null, toDate = null } = opts;
    const appendScope = (colExpr, params, filters) => {
        if (allowedCenterIds && allowedCenterIds.length > 0) {
            filters.push(buildSqlInClause(`${colExpr}::text`, allowedCenterIds, params));
        }
        else if (centerId) {
            params.push(centerId);
            filters.push(`${colExpr} = $${params.length}`);
        }
    };
    // 1. Milk Procurement Cost (Farmer intake accrued liabilities) with KG vs LITERS separation
    const collParams = [organizationId];
    const collFilters = [];
    appendScope('mc.center_id', collParams, collFilters);
    if (fromDate) {
        collParams.push(fromDate);
        collFilters.push(`mc.business_date >= $${collParams.length}::date`);
    }
    if (toDate) {
        collParams.push(toDate);
        collFilters.push(`mc.business_date <= $${collParams.length}::date`);
    }
    const milkProcRes = await client.query(`SELECT
       COUNT(*)::int AS collection_count,
       COALESCE(SUM(CASE WHEN UPPER(mc.measurement_unit) = 'LITERS' THEN mc.net_weight ELSE 0 END), 0) AS total_liters_only,
       COALESCE(SUM(CASE WHEN UPPER(mc.measurement_unit) = 'KG' THEN mc.net_weight ELSE 0 END), 0) AS total_kg_only,
       COALESCE(SUM(mc.net_weight), 0) AS total_liters,
       COALESCE(SUM(mc.total_amount), 0) AS total_procurement_cost
     FROM milk_collections mc
     JOIN dairy_centers dc ON dc.id = mc.center_id
     WHERE dc.organization_id = $1
       AND COALESCE(mc.transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')
       ${collFilters.length > 0 ? `AND ${collFilters.join(' AND ')}` : ''};`, collParams);
    const mp = milkProcRes.rows[0] || {};
    // 2. Dairy Milk Sales Revenue (RFID debit + Retail POS + Bulk Plant/Union Dispatches)
    const mSalesParams = [organizationId];
    const mSalesFilters = [];
    appendScope('dms.center_id', mSalesParams, mSalesFilters);
    if (fromDate) {
        mSalesParams.push(fromDate);
        mSalesFilters.push(`dms.business_date >= $${mSalesParams.length}::date`);
    }
    if (toDate) {
        mSalesParams.push(toDate);
        mSalesFilters.push(`dms.business_date <= $${mSalesParams.length}::date`);
    }
    const milkSalesRes = await client.query(`SELECT
       COUNT(*)::int AS sale_count,
       COALESCE(SUM(dms.quantity_liters), 0) AS total_liters,
       COALESCE(SUM(dms.total_amount), 0) AS total_revenue
     FROM dairy_milk_sales dms
     WHERE dms.organization_id = $1
       AND COALESCE(dms.transaction_status, 'COMPLETED') = 'COMPLETED'
       ${mSalesFilters.length > 0 ? `AND ${mSalesFilters.join(' AND ')}` : ''};`, mSalesParams);
    const ms = milkSalesRes.rows[0] || {};
    const retParams = [organizationId];
    const retFilters = [];
    appendScope('rms.center_id', retParams, retFilters);
    if (fromDate) {
        retParams.push(fromDate);
        retFilters.push(`rms.business_date >= $${retParams.length}::date`);
    }
    if (toDate) {
        retParams.push(toDate);
        retFilters.push(`rms.business_date <= $${retParams.length}::date`);
    }
    const retailRes = await client.query(`SELECT
       COUNT(*)::int AS sale_count,
       COALESCE(SUM(rms.quantity_liters - COALESCE(rms.returned_quantity_liters, 0)), 0) AS net_liters,
       COALESCE(SUM(rms.net_amount), 0) AS net_revenue
     FROM retail_milk_sales rms
     WHERE rms.organization_id = $1
       AND rms.status <> 'CANCELLED'
       ${retFilters.length > 0 ? `AND ${retFilters.join(' AND ')}` : ''};`, retParams);
    const rmsRow = retailRes.rows[0] || {};
    const bulkParams = [organizationId];
    const bulkFilters = [];
    appendScope('bmd.center_id', bulkParams, bulkFilters);
    if (fromDate) {
        bulkParams.push(fromDate);
        bulkFilters.push(`bmd.dispatch_date >= $${bulkParams.length}::date`);
    }
    if (toDate) {
        bulkParams.push(toDate);
        bulkFilters.push(`bmd.dispatch_date <= $${bulkParams.length}::date`);
    }
    const bulkRes = await client.query(`SELECT
       COUNT(*)::int AS dispatch_count,
       COALESCE(SUM(COALESCE(bmd.accepted_quantity_liters, bmd.dispatched_quantity_liters)), 0) AS total_liters,
       COALESCE(SUM(bmd.net_receivable_amount), 0) AS total_revenue
     FROM bulk_milk_dispatches bmd
     WHERE bmd.organization_id = $1
       AND bmd.status IN ('PARTIALLY_ACCEPTED', 'ACCEPTED', 'SETTLED')
       ${bulkFilters.length > 0 ? `AND ${bulkFilters.join(' AND ')}` : ''};`, bulkParams);
    const bmdRow = bulkRes.rows[0] || {};
    const bonusParams = [organizationId];
    const bonusFilters = [];
    if (allowedCenterIds && allowedCenterIds.length > 0) {
        bonusFilters.push(buildSqlInClause('COALESCE(a.center_id, s.center_id)::text', allowedCenterIds, bonusParams));
    }
    else if (centerId) {
        bonusParams.push(centerId);
        bonusFilters.push(`COALESCE(a.center_id, s.center_id) = $${bonusParams.length}`);
    }
    if (fromDate) {
        bonusParams.push(fromDate);
        bonusFilters.push(`COALESCE(a.posted_at, s.posted_at)::date >= $${bonusParams.length}::date`);
    }
    if (toDate) {
        bonusParams.push(toDate);
        bonusFilters.push(`COALESCE(a.posted_at, s.posted_at)::date <= $${bonusParams.length}::date`);
    }
    const bonusRes = await client.query(`SELECT COUNT(DISTINCT s.id)::int AS scheme_count, COALESCE(SUM(a.final_bonus_amount), 0) AS total_bonus
     FROM annual_bonus_allocations a
     JOIN annual_bonus_schemes s ON s.id = a.scheme_id AND s.organization_id = a.organization_id
     WHERE a.organization_id = $1
       AND a.payout_status = 'POSTED'
       ${bonusFilters.length > 0 ? `AND ${bonusFilters.join(' AND ')}` : ''};`, bonusParams);
    const bonusExpense = round2(Number(bonusRes.rows[0]?.total_bonus || 0));
    // 3. Feed Financial Summary (Net Revenue, WAC COGS, Wastage, Completeness)
    const feedSummary = await computeFeedFinancialSummary(client, {
        organizationId,
        centerId,
        centerIds: allowedCenterIds,
        fromDate,
        toDate,
    });
    // 3b. Milk Inventory Wastage Cost in Period (guard optional table from migration 077)
    let milkWastageLiters = 0;
    let milkWastageKg = 0;
    let milkWastageCost = 0;
    let milkWastageUnknownCostCount = 0;
    let milkInventoryTableAvailable = true;
    const milkWasteTableCheck = await client.query(`SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = 'milk_inventory_movements'
     ) AS exists;`);
    if (milkWasteTableCheck.rows[0]?.exists) {
        const milkWasteParams = [organizationId];
        const milkWasteFilters = [
            `movement_type = 'WASTAGE_LOSS'`,
            `COALESCE(is_reversed, FALSE) = FALSE`,
        ];
        appendScope('center_id', milkWasteParams, milkWasteFilters);
        if (fromDate) {
            milkWasteParams.push(fromDate);
            milkWasteFilters.push(`occurred_at::date >= $${milkWasteParams.length}::date`);
        }
        if (toDate) {
            milkWasteParams.push(toDate);
            milkWasteFilters.push(`occurred_at::date <= $${milkWasteParams.length}::date`);
        }
        const milkWasteRes = await client.query(`SELECT
         COALESCE(SUM(CASE WHEN UPPER(measurement_unit) = 'LITERS' THEN quantity ELSE 0 END), 0) AS waste_liters,
         COALESCE(SUM(CASE WHEN UPPER(measurement_unit) = 'KG' THEN quantity ELSE 0 END), 0) AS waste_kg,
         COALESCE(SUM(total_cost_value), 0) AS waste_cost,
         COALESCE(SUM(CASE WHEN cost_basis_known = FALSE THEN 1 ELSE 0 END), 0) AS unknown_waste_cost_count
       FROM milk_inventory_movements
       WHERE organization_id = $1
         AND ${milkWasteFilters.join(' AND ')};`, milkWasteParams);
        const mwRow = milkWasteRes.rows[0] || {};
        milkWastageLiters = round2(Number(mwRow.waste_liters || 0));
        milkWastageKg = round2(Number(mwRow.waste_kg || 0));
        milkWastageCost = round2(Number(mwRow.waste_cost || 0));
        milkWastageUnknownCostCount = Number(mwRow.unknown_waste_cost_count || 0);
    }
    else {
        milkInventoryTableAvailable = false;
    }
    // 4. Operating Expenses + Finalized/Paid Payroll Runs (Zero Double-Counting)
    const expParams = [organizationId];
    const expFilters = [`status = 'POSTED'`];
    appendScope('center_id', expParams, expFilters);
    if (fromDate) {
        expParams.push(fromDate);
        expFilters.push(`expense_date >= $${expParams.length}::date`);
    }
    if (toDate) {
        expParams.push(toDate);
        expFilters.push(`expense_date <= $${expParams.length}::date`);
    }
    const expRes = await client.query(`SELECT category, COUNT(*)::int AS entry_count, COALESCE(SUM(amount), 0) AS category_total
     FROM dairy_operating_expenses
     WHERE organization_id = $1
       AND ${expFilters.join(' AND ')}
     GROUP BY category
     ORDER BY category ASC;`, expParams);
    const byCategory = {};
    let opExPaise = 0n;
    let expenseCount = 0;
    for (const r of expRes.rows) {
        const valPaise = toScaledInt(Number(r.category_total || 0), 2);
        byCategory[r.category] = fromPaiseBigInt(valPaise);
        opExPaise += valPaise;
        expenseCount += Number(r.entry_count || 0);
    }
    // Finalized / Paid Employee Payroll Runs in period (guard table existence)
    let payrollRunCount = 0;
    let payrollPaise = 0n;
    let payrollExpense = 0;
    const payrollTableCheck = await client.query(`SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = 'payroll_runs'
     ) AS exists;`);
    if (payrollTableCheck.rows[0]?.exists) {
        const payRunParams = [organizationId];
        const payRunFilters = [`status IN ('FINALIZED', 'PAID')`];
        if (allowedCenterIds && allowedCenterIds.length > 0) {
            const scopedPay = buildSqlInClause('center_id::text', allowedCenterIds, payRunParams);
            payRunFilters.push(`(${scopedPay} OR center_id IS NULL)`);
        }
        else if (centerId) {
            payRunParams.push(centerId);
            payRunFilters.push(`(center_id = $${payRunParams.length} OR center_id IS NULL)`);
        }
        if (fromDate) {
            payRunParams.push(fromDate);
            payRunFilters.push(`period_end >= $${payRunParams.length}::date`);
        }
        if (toDate) {
            payRunParams.push(toDate);
            payRunFilters.push(`period_start <= $${payRunParams.length}::date`);
        }
        const payrollRes = await client.query(`SELECT COUNT(*)::int AS run_count, COALESCE(SUM(total_gross_salary), 0) AS payroll_gross
       FROM payroll_runs
       WHERE organization_id = $1
         AND ${payRunFilters.join(' AND ')};`, payRunParams);
        payrollRunCount = Number(payrollRes.rows[0]?.run_count || 0);
        payrollPaise = toScaledInt(Number(payrollRes.rows[0]?.payroll_gross || 0), 2);
        payrollExpense = fromPaiseBigInt(payrollPaise);
        if (payrollPaise > 0n) {
            byCategory['EMPLOYEE_PAYROLL'] = payrollExpense;
            opExPaise += payrollPaise;
        }
    }
    const totalOperatingExpenses = fromPaiseBigInt(opExPaise);
    // 5. Farmer Payout Settlements & Payables (Balance Sheet / Cashflow Only)
    const payoutParams = [organizationId];
    const payoutFilters = [];
    appendScope('center_id', payoutParams, payoutFilters);
    if (fromDate) {
        payoutParams.push(fromDate);
        payoutFilters.push(`created_at::date >= $${payoutParams.length}::date`);
    }
    if (toDate) {
        payoutParams.push(toDate);
        payoutFilters.push(`created_at::date <= $${payoutParams.length}::date`);
    }
    const payRes = await client.query(`SELECT COALESCE(SUM(CASE WHEN status IN ('SETTLED', 'DISBURSED', 'PAID') OR (status = 'APPROVED' AND ledger_transaction_id IS NOT NULL) THEN amount ELSE 0 END), 0) AS settled_total,
            COALESCE(SUM(CASE WHEN status IN ('DRAFT', 'PENDING_APPROVAL', 'EXPORTED', 'SUBMITTED') OR (status = 'APPROVED' AND ledger_transaction_id IS NULL) THEN amount ELSE 0 END), 0) AS in_flight_total
     FROM customer_payouts
     WHERE organization_id = $1
       ${payoutFilters.length > 0 ? `AND ${payoutFilters.join(' AND ')}` : ''};`, payoutParams);
    const balParams = [organizationId];
    let balCenterSql = '';
    if (allowedCenterIds && allowedCenterIds.length > 0) {
        balCenterSql = `AND ${buildSqlInClause('c.primary_center_id::text', allowedCenterIds, balParams)}`;
    }
    else if (centerId) {
        balParams.push(centerId);
        balCenterSql = `AND c.primary_center_id = $${balParams.length}`;
    }
    const balRes = await client.query(`SELECT COALESCE(SUM(CASE WHEN la.current_balance > 0 THEN la.current_balance ELSE 0 END), 0) AS outstanding_payables
     FROM customer_ledger_accounts la
     JOIN customers c ON c.id = la.customer_id
     WHERE la.organization_id = $1 AND c.organization_id = $1 ${balCenterSql};`, balParams);
    const rfidMilkSalesRevenue = round2(Number(ms.total_revenue || 0));
    const rfidMilkSalesLiters = round2(Number(ms.total_liters || 0));
    const rfidMilkSaleCount = Number(ms.sale_count || 0);
    const retailMilkSalesRevenue = round2(Number(rmsRow.net_revenue || 0));
    const retailMilkSalesLiters = round2(Number(rmsRow.net_liters || 0));
    const retailMilkSaleCount = Number(rmsRow.sale_count || 0);
    const bulkDispatchRevenue = round2(Number(bmdRow.total_revenue || 0));
    const bulkDispatchLiters = round2(Number(bmdRow.total_liters || 0));
    const bulkDispatchCount = Number(bmdRow.dispatch_count || 0);
    const milkSalesRevenue = round2(rfidMilkSalesRevenue + retailMilkSalesRevenue);
    const milkSalesLiters = round2(rfidMilkSalesLiters + retailMilkSalesLiters);
    const milkSaleCount = rfidMilkSaleCount + retailMilkSaleCount;
    const milkProcurementCost = round2(Number(mp.total_procurement_cost || 0));
    const milkProcurementLitersOnly = round2(Number(mp.total_liters_only || 0));
    const milkProcurementKgOnly = round2(Number(mp.total_kg_only || 0));
    const milkProcurementLiters = milkProcurementLitersOnly;
    const milkCollectionCount = Number(mp.collection_count || 0);
    const revenuePaise = toScaledInt(milkSalesRevenue, 2) +
        toScaledInt(bulkDispatchRevenue, 2) +
        toScaledInt(feedSummary.netSalesRevenue, 2);
    const directCostsPaise = toScaledInt(milkProcurementCost, 2) +
        toScaledInt(feedSummary.totalCogs, 2) +
        toScaledInt(feedSummary.totalWastageCost, 2) +
        toScaledInt(milkWastageCost, 2) +
        toScaledInt(bonusExpense, 2);
    const grossProfitPaise = revenuePaise - directCostsPaise;
    const netProfitLossPaise = grossProfitPaise - opExPaise;
    const totalOperatingRevenue = fromPaiseBigInt(revenuePaise);
    const totalDirectCosts = fromPaiseBigInt(directCostsPaise);
    const grossProfit = fromPaiseBigInt(grossProfitPaise);
    const netProfitLoss = fromPaiseBigInt(netProfitLossPaise);
    const incompleteReasons = [];
    if (!feedSummary.costBasisComplete) {
        incompleteReasons.push('Feed weighted average cost (WAC) basis is incomplete for one or more products or sales.');
    }
    if (!milkInventoryTableAvailable) {
        incompleteReasons.push('Milk tank/batch wastage ledger is not yet initialized for this database.');
    }
    if (milkWastageUnknownCostCount > 0) {
        incompleteReasons.push('One or more recorded milk wastage events lack an identifiable batch/tank cost basis.');
    }
    if (milkCollectionCount > 0 && milkSaleCount === 0 && bulkDispatchCount === 0) {
        incompleteReasons.push('No retail milk sales or accepted bulk plant dispatches recorded for selected period.');
    }
    if (expenseCount === 0 && payrollRunCount === 0) {
        incompleteReasons.push('No operating overhead expenses or finalized payroll runs have been posted for the selected period.');
    }
    return {
        period: { fromDate, toDate, centerId },
        isComplete: incompleteReasons.length === 0,
        completenessStatus: incompleteReasons.length === 0 ? 'COMPLETE' : 'PARTIAL',
        incompleteReasons,
        revenue: {
            milkSalesRevenue,
            rfidMilkSalesRevenue,
            retailMilkSalesRevenue,
            milkSalesLiters,
            milkSaleCount,
            bulkDispatchRevenue,
            bulkDispatchLiters,
            bulkDispatchCount,
            feedGrossSalesRevenue: feedSummary.grossSalesRevenue,
            feedReturnsAmount: feedSummary.totalReturnsAmount,
            feedNetSalesRevenue: feedSummary.netSalesRevenue,
            totalOperatingRevenue,
        },
        directCosts: {
            milkProcurementCost,
            milkProcurementLiters,
            milkProcurementLitersOnly,
            milkProcurementKgOnly,
            milkCollectionCount,
            milkWastageLiters,
            milkWastageKg,
            milkWastageCost,
            feedCogs: feedSummary.totalCogs,
            feedWastageCost: feedSummary.totalWastageCost,
            annualBonusExpense: bonusExpense,
            feedCostBasisComplete: feedSummary.costBasisComplete,
            totalDirectCosts,
        },
        bonusExpense,
        grossProfit,
        operatingExpenses: {
            totalOperatingExpenses,
            expenseCount,
            payrollRunCount,
            payrollExpense,
            byCategory,
        },
        netProfitLoss,
        settlements: {
            farmerPayoutsSettled: round2(Number(payRes.rows[0]?.settled_total || 0)),
            farmerPayoutsInFlight: round2(Number(payRes.rows[0]?.in_flight_total || 0)),
            farmerPayablesOutstanding: round2(Number(balRes.rows[0]?.outstanding_payables || 0)),
            note: 'Farmer payouts settle ledger liabilities accrued from milk procurement and are excluded from P&L expenses to prevent double-counting.',
        },
    };
}
export const reportsRoutes = router;
//# sourceMappingURL=reports.routes.js.map