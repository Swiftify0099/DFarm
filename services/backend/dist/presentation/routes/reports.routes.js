import crypto from 'node:crypto';
import PDFDocument from 'pdfkit';
import { Router } from 'express';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { getStrictPaymentTenantDb } from '../../modules/payments/tenant-payment-context.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { buildSqlInClause, resolveStaffCenterScope } from '../middleware/centerScope.js';
import { customerParticipationService } from '../../application/services/CustomerParticipationService.js';
import { computeFeedFinancialSummary, round2 } from '../../application/services/FeedAccountingService.js';
import { advanceService } from '../../application/services/AdvanceService.js';
import { retailAndBulkMilkSalesService } from '../../application/services/RetailAndBulkMilkSalesService.js';
import { annualBonusService } from '../../application/services/AnnualBonusService.js';
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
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
function escapeCsvCell(v) {
    const s = String(v ?? '');
    return `"${s.replace(/"/g, '""')}"`;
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
// 1. Daily & Shift Collection Report
router.get('/collections', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'billing:read', 'collections:view_all'), async (req, res, next) => {
    try {
        const organizationId = resolveAuthorizedOrgId(req, res);
        if (!organizationId)
            return;
        const { date, shift, category } = req.query;
        const client = await getStrictPaymentTenantDb(organizationId);
        const params = [organizationId];
        const filters = [];
        if (typeof date === 'string' && date.trim().length > 0) {
            params.push(date.trim().slice(0, 10));
            filters.push(`mc.business_date = $${params.length}`);
        }
        if (typeof shift === 'string' && shift.trim().length > 0) {
            params.push(shift.trim().toUpperCase());
            filters.push(`mc.shift_type = $${params.length}`);
        }
        if (typeof category === 'string' && category.trim().length > 0) {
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
        mc.net_weight AS quantity_liters,
        mc.fat_percentage,
        mc.snf_percentage,
        mc.applied_rate_per_unit AS rate_per_liter,
        mc.total_amount,
        mc.transaction_status AS status,
        c.farmer_code,
        c.full_name AS customer_name
      FROM milk_collections mc
      JOIN customers c ON c.id = mc.customer_id
      JOIN dairy_centers dc ON dc.id = mc.center_id
      WHERE dc.organization_id = $1
        AND c.organization_id = $1
        AND COALESCE(mc.transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')
        ${extraWhere}
      ORDER BY mc.created_at DESC
      LIMIT 200;
    `;
        const result = await client.query(query, params);
        const rows = result.rows;
        const totalQuantity = rows.reduce((sum, r) => sum + Number(r.quantity_liters || 0), 0);
        const totalPaise = rows.reduce((sum, r) => sum + Math.round((Number(r.total_amount || 0) + Number.EPSILON) * 100), 0);
        const avgFat = rows.length > 0 ? rows.reduce((sum, r) => sum + Number(r.fat_percentage || 0), 0) / rows.length : 0;
        const avgSnf = rows.length > 0 ? rows.reduce((sum, r) => sum + Number(r.snf_percentage || 0), 0) / rows.length : 0;
        res.json({
            success: true,
            reportType: 'COLLECTIONS_REGISTER',
            generatedAt: new Date().toISOString(),
            summary: {
                totalRecords: rows.length,
                totalQuantityLiters: Math.round(totalQuantity * 100) / 100,
                totalAmount: totalPaise / 100,
                averageFat: Math.round(avgFat * 10) / 10,
                averageSnf: Math.round(avgSnf * 10) / 10,
            },
            data: rows.map((r) => ({
                id: r.id,
                date: r.collection_date,
                shift: r.shift,
                farmerCode: r.farmer_code,
                customerName: r.customer_name,
                milkCategory: r.milk_category,
                quantityLiters: Number(r.quantity_liters),
                fatPercentage: Number(r.fat_percentage),
                snfPercentage: Number(r.snf_percentage),
                ratePerLiter: Number(r.rate_per_liter),
                totalAmount: Number(r.total_amount),
                status: r.status,
            })),
        });
    }
    catch (err) {
        next(err);
    }
});
// 1c. Date-wise Milk Collection Trends (for Dashboard & Analytics Charts)
router.get('/collection-trends', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'collections:view_all', 'billing:read'), async (req, res, next) => {
    try {
        const organizationId = resolveAuthorizedOrgId(req, res);
        if (!organizationId)
            return;
        const days = Math.min(90, Math.max(1, Number(req.query['days'] || 14) || 14));
        const fromDate = typeof req.query['fromDate'] === 'string' && ISO_DATE_RE.test(req.query['fromDate'].trim())
            ? req.query['fromDate'].trim()
            : new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);
        const toDate = typeof req.query['toDate'] === 'string' && ISO_DATE_RE.test(req.query['toDate'].trim())
            ? req.query['toDate'].trim()
            : new Date().toISOString().slice(0, 10);
        const centerId = typeof req.query['centerId'] === 'string' && req.query['centerId'].trim()
            ? req.query['centerId'].trim()
            : null;
        const client = await getStrictPaymentTenantDb(organizationId);
        const params = [organizationId, fromDate, toDate];
        let centerFilter = '';
        if (centerId) {
            params.push(centerId);
            centerFilter = `AND mc.center_id = $${params.length}`;
        }
        const result = await client.query(`SELECT
         mc.business_date AS trend_date,
         COALESCE(SUM(CASE WHEN mc.milk_category = 'COW' THEN mc.net_weight ELSE 0 END), 0) AS cow_liters,
         COALESCE(SUM(CASE WHEN mc.milk_category = 'BUFFALO' THEN mc.net_weight ELSE 0 END), 0) AS buffalo_liters,
         COALESCE(SUM(mc.net_weight), 0) AS total_liters,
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
// 1b. Customer Participation Breakdown Report (Delivered vs Not Delivered)
router.get('/participation', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'collections:view_all', 'billing:read'), async (req, res, next) => {
    try {
        const organizationId = resolveAuthorizedOrgId(req, res);
        if (!organizationId)
            return;
        const client = await getStrictPaymentTenantDb(organizationId);
        const summary = await customerParticipationService.getSummary(client, {
            organizationId,
            centerId: req.query['centerId'] || null,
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
// 2. Feed Stock, Sales, COGS & Profit Report
router.get('/feed', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'feed:read', 'feed:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveAuthorizedOrgId(req, res);
        if (!organizationId)
            return;
        const fromDate = (req.query['fromDate'] || '').trim().slice(0, 10) || null;
        const toDate = (req.query['toDate'] || '').trim().slice(0, 10) || null;
        const centerId = (req.query['centerId'] || '').trim() || null;
        const client = await getStrictPaymentTenantDb(organizationId);
        const prodRes = await client.query(`SELECT fp.id, fp.code, fp.name, fp.selling_price, fp.default_purchase_price,
              fp.weighted_avg_cost, COALESCE(fp.cost_basis_known, TRUE) AS cost_basis_known,
              COALESCE(SUM(cpi.current_stock), 0) AS current_stock
       FROM feed_products fp
       LEFT JOIN center_product_inventory cpi
         ON cpi.product_id = fp.id
        AND ($2::uuid IS NULL OR cpi.center_id = $2)
       WHERE fp.organization_id = $1
       GROUP BY fp.id, fp.code, fp.name, fp.selling_price, fp.default_purchase_price, fp.weighted_avg_cost, fp.cost_basis_known;`, [organizationId, centerId]);
        const products = prodRes.rows;
        const salesParams = [organizationId];
        const salesFilters = [];
        if (centerId) {
            salesParams.push(centerId);
            salesFilters.push(`fs.center_id = $${salesParams.length}`);
        }
        if (fromDate) {
            salesParams.push(fromDate);
            salesFilters.push(`fs.created_at::date >= $${salesParams.length}::date`);
        }
        if (toDate) {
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
       ORDER BY fs.created_at DESC LIMIT 200;`, salesParams);
        const sales = salesRes.rows;
        const summary = await computeFeedFinancialSummary(client, {
            organizationId,
            centerId,
            fromDate,
            toDate,
        });
        res.json({
            success: true,
            reportType: 'FEED_OPERATIONS',
            generatedAt: new Date().toISOString(),
            summary,
            inventory: products.map((p) => {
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
            }),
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
// 3. Customer Ledger Summary Report
router.get('/ledger', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'billing:read', 'billing:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveAuthorizedOrgId(req, res);
        if (!organizationId)
            return;
        const client = await getStrictPaymentTenantDb(organizationId);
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
       ORDER BY c.farmer_code ASC LIMIT 100;`, [organizationId]);
        const accounts = result.rows;
        const totalPayablePaise = accounts.reduce((sum, a) => sum + Math.max(0, Math.round((Number(a.current_balance || 0) + Number.EPSILON) * 100)), 0);
        res.json({
            success: true,
            reportType: 'LEDGER_SUMMARY',
            generatedAt: new Date().toISOString(),
            summary: {
                totalAccounts: accounts.length,
                totalPayableDues: totalPayablePaise / 100,
            },
            data: accounts.map((a) => ({
                accountId: a.id,
                customerId: a.customer_id,
                farmerCode: a.farmer_code,
                customerName: a.full_name,
                status: a.status,
                currentBalance: Number(a.current_balance || 0),
            })),
        });
    }
    catch (err) {
        next(err);
    }
});
// 3b. Operating Expenses Register & Recording
router.get('/operating-expenses', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'billing:read', 'billing:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveAuthorizedOrgId(req, res);
        if (!organizationId)
            return;
        const fromDate = typeof req.query['fromDate'] === 'string' && ISO_DATE_RE.test(req.query['fromDate'].trim()) ? req.query['fromDate'].trim() : null;
        const toDate = typeof req.query['toDate'] === 'string' && ISO_DATE_RE.test(req.query['toDate'].trim()) ? req.query['toDate'].trim() : null;
        const centerId = typeof req.query['centerId'] === 'string' && req.query['centerId'].trim() ? req.query['centerId'].trim() : null;
        const category = typeof req.query['category'] === 'string' && req.query['category'].trim() ? req.query['category'].trim().toUpperCase() : null;
        const client = await getStrictPaymentTenantDb(organizationId);
        const params = [organizationId];
        const filters = [`status = 'POSTED'`];
        if (fromDate) {
            params.push(fromDate);
            filters.push(`expense_date >= $${params.length}::date`);
        }
        if (toDate) {
            params.push(toDate);
            filters.push(`expense_date <= $${params.length}::date`);
        }
        if (centerId) {
            params.push(centerId);
            filters.push(`center_id = $${params.length}`);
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
            centerId || null,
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
// 3c. Complete Dairy Profit & Loss Statement (With Explicit Completeness Flags & Zero Payout Double-Counting)
const profitLossHandler = async (req, res, next) => {
    try {
        const organizationId = resolveAuthorizedOrgId(req, res);
        if (!organizationId)
            return;
        const fromDate = typeof req.query['fromDate'] === 'string' && ISO_DATE_RE.test(req.query['fromDate'].trim())
            ? req.query['fromDate'].trim()
            : null;
        const toDate = typeof req.query['toDate'] === 'string' && ISO_DATE_RE.test(req.query['toDate'].trim())
            ? req.query['toDate'].trim()
            : null;
        const centerId = typeof req.query['centerId'] === 'string' && req.query['centerId'].trim()
            ? req.query['centerId'].trim()
            : null;
        const client = await getStrictPaymentTenantDb(organizationId);
        const pnl = await buildDairyProfitLossReport(client, { organizationId, centerId, fromDate, toDate });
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
// 4. Bounded Data Export in CSV or JSON Format (With PII Masking & Zero Raw Biometrics)
router.get('/export', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'billing:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveAuthorizedOrgId(req, res);
        if (!organizationId)
            return;
        const type = (req.query['type'] || 'collections').trim().toLowerCase();
        const format = (req.query['format'] || 'json').trim().toLowerCase();
        const fromDate = typeof (req.query['fromDate'] || req.query['startDate']) === 'string'
            ? String(req.query['fromDate'] || req.query['startDate']).trim().slice(0, 10)
            : '';
        const toDate = typeof (req.query['toDate'] || req.query['endDate']) === 'string'
            ? String(req.query['toDate'] || req.query['endDate']).trim().slice(0, 10)
            : '';
        const shift = typeof req.query['shift'] === 'string' && req.query['shift'].trim()
            ? req.query['shift'].trim().toUpperCase()
            : null;
        const milkCategory = typeof (req.query['milkCategory'] || req.query['category']) === 'string'
            ? String(req.query['milkCategory'] || req.query['category']).trim().toUpperCase()
            : null;
        const client = await getStrictPaymentTenantDb(organizationId);
        if (type === 'collections') {
            const params = [organizationId];
            const filters = [];
            if (fromDate && ISO_DATE_RE.test(fromDate)) {
                params.push(fromDate);
                filters.push(`mc.business_date >= $${params.length}::date`);
            }
            if (toDate && ISO_DATE_RE.test(toDate)) {
                params.push(toDate);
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
                mc.net_weight AS quantity_liters,
                mc.fat_percentage,
                mc.snf_percentage,
                mc.clr_density AS degree_percentage,
                mc.applied_rate_per_unit AS rate_per_unit,
                mc.total_amount
         FROM milk_collections mc
         JOIN customers c ON c.id = mc.customer_id
         JOIN dairy_centers dc ON dc.id = mc.center_id
         WHERE dc.organization_id = $1
           AND c.organization_id = $1
           AND COALESCE(mc.transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')
           ${extraWhere}
         ORDER BY mc.business_date DESC, mc.created_at DESC LIMIT 2000;`, params);
            const rows = result.rows;
            if (format === 'csv') {
                const header = 'Date,Shift,FarmerCode,FarmerName,MilkCategory,QuantityLiters,Fat,SNF,Degree,RatePerUnit,TotalAmount\n';
                const csvRows = rows.map((r) => [
                    escapeCsvCell(toDateOnly(r.collection_date)),
                    escapeCsvCell(r.shift),
                    escapeCsvCell(r.farmer_code),
                    escapeCsvCell(r.full_name),
                    escapeCsvCell(r.milk_category),
                    Number(r.quantity_liters ?? 0).toFixed(2),
                    r.fat_percentage != null ? Number(r.fat_percentage).toFixed(2) : '',
                    r.snf_percentage != null ? Number(r.snf_percentage).toFixed(2) : '',
                    r.degree_percentage != null ? Number(r.degree_percentage).toFixed(2) : '',
                    Number(r.rate_per_unit ?? 0).toFixed(2),
                    Number(r.total_amount ?? 0).toFixed(2),
                ].join(',')).join('\n');
                res.setHeader('Content-Type', 'text/csv');
                res.setHeader('Content-Disposition', `attachment; filename="dfarm-collections-${Date.now()}.csv"`);
                res.send(header + csvRows);
                return;
            }
            res.json({ success: true, count: rows.length, data: rows });
            return;
        }
        if (type === 'profit-loss' || type === 'pnl') {
            const pnl = await buildDairyProfitLossReport(client, {
                organizationId,
                centerId: typeof req.query['centerId'] === 'string' && req.query['centerId'].trim() ? req.query['centerId'].trim() : null,
                fromDate: fromDate && ISO_DATE_RE.test(fromDate) ? fromDate : null,
                toDate: toDate && ISO_DATE_RE.test(toDate) ? toDate : null,
            });
            if (format === 'csv') {
                const lines = [
                    'Section,Metric,Amount,Notes',
                    `${escapeCsvCell('Revenue')},${escapeCsvCell('Dairy Milk Sales Revenue')},${pnl.revenue.milkSalesRevenue.toFixed(2)},${escapeCsvCell(`${pnl.revenue.milkSalesLiters.toFixed(2)} L`)}`,
                    `${escapeCsvCell('Revenue')},${escapeCsvCell('Feed Net Sales Revenue')},${pnl.revenue.feedNetSalesRevenue.toFixed(2)},${escapeCsvCell(`Gross ${pnl.revenue.feedGrossSalesRevenue.toFixed(2)} - Returns ${pnl.revenue.feedReturnsAmount.toFixed(2)}`)}`,
                    `${escapeCsvCell('Revenue')},${escapeCsvCell('Total Operating Revenue')},${pnl.revenue.totalOperatingRevenue.toFixed(2)},""`,
                    `${escapeCsvCell('Direct Cost')},${escapeCsvCell('Milk Procurement Cost')},${pnl.directCosts.milkProcurementCost.toFixed(2)},${escapeCsvCell(`${pnl.directCosts.milkProcurementLiters.toFixed(2)} L`)}`,
                    `${escapeCsvCell('Direct Cost')},${escapeCsvCell('Feed COGS (WAC)')},${pnl.directCosts.feedCogs.toFixed(2)},${escapeCsvCell(pnl.directCosts.feedCostBasisComplete ? 'WAC Complete' : 'WAC Incomplete')}`,
                    `${escapeCsvCell('Direct Cost')},${escapeCsvCell('Total Direct Costs')},${pnl.directCosts.totalDirectCosts.toFixed(2)},""`,
                    `${escapeCsvCell('Gross Margin')},${escapeCsvCell('Gross Profit')},${pnl.grossProfit.toFixed(2)},""`,
                    `${escapeCsvCell('Operating Expenses')},${escapeCsvCell('Total Operating Expenses')},${pnl.operatingExpenses.totalOperatingExpenses.toFixed(2)},${escapeCsvCell(`${pnl.operatingExpenses.expenseCount} posted entries`)}`,
                    `${escapeCsvCell('Net Result')},${escapeCsvCell('Net Operating Profit / Loss')},${pnl.netProfitLoss.toFixed(2)},${escapeCsvCell(`Completeness: ${pnl.completenessStatus}`)}`,
                    `${escapeCsvCell('Settlements (Balance Sheet)')},${escapeCsvCell('Farmer Payouts Settled')},${pnl.settlements.farmerPayoutsSettled.toFixed(2)},${escapeCsvCell('Excluded from P&L expenses to prevent double-counting')}`,
                ].join('\n');
                res.setHeader('Content-Type', 'text/csv');
                res.setHeader('Content-Disposition', `attachment; filename="dfarm-profit-loss-${Date.now()}.csv"`);
                res.send(lines + '\n');
                return;
            }
            res.json({ success: true, data: pnl });
            return;
        }
        res.status(400).json({ success: false, error: `Unsupported export type: ${type}` });
    }
    catch (err) {
        next(err);
    }
});
async function streamSimpleReportPdf(res, title, subtitle, lines) {
    const doc = new PDFDocument({ size: 'A4', margin: 36 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    await new Promise((resolve, reject) => {
        doc.on('end', () => resolve());
        doc.on('error', (err) => reject(err));
        doc.rect(36, 36, 523, 52).fill('#0f766e');
        doc.fillColor('#ffffff').fontSize(14).font('Helvetica-Bold').text(title, 48, 46);
        doc.fontSize(9).font('Helvetica').text(subtitle, 48, 66);
        let y = 104;
        doc.fillColor('#1e293b').fontSize(9).font('Helvetica');
        for (const line of lines) {
            if (y > 760) {
                doc.addPage();
                y = 48;
            }
            doc.text(line, 36, y, { width: 523 });
            y += 15;
        }
        doc.end();
    });
    const pdfBuf = Buffer.concat(chunks);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="dfarm-report-${Date.now()}.pdf"`);
    res.send(pdfBuf);
}
router.get('/advances', authenticate, authorizePermission('reports:dairy_read', 'advances:read', 'billing:read'), async (req, res, next) => {
    try {
        const organizationId = resolveAuthorizedOrgId(req, res);
        if (!organizationId)
            return;
        const centerId = req.query['centerId'] || null;
        const report = await advanceService.getOutstandingReport(organizationId, centerId);
        const format = String(req.query['format'] || 'json').toLowerCase();
        if (format === 'csv') {
            const header = 'AdvanceNumber,AdvanceDate,FarmerCode,FarmerName,Center,Principal,Recovered,Outstanding,Status\n';
            const rows = report.activeAdvances.map((a) => [
                escapeCsvCell(a.advanceNumber),
                escapeCsvCell(a.advanceDate),
                escapeCsvCell(a.farmerCode || ''),
                escapeCsvCell(a.customerName || ''),
                escapeCsvCell(a.centerName || ''),
                a.principalAmount.toFixed(2),
                a.totalRecoveredAmount.toFixed(2),
                a.outstandingAmount.toFixed(2),
                escapeCsvCell(a.status),
            ].join(',')).join('\n');
            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', `attachment; filename="dfarm-advances-${Date.now()}.csv"`);
            res.send(header + rows + '\n');
            return;
        }
        if (format === 'pdf') {
            await streamSimpleReportPdf(res, 'FARMER ADVANCES & RECOVERY REPORT', `Total Active Outstanding: INR ${report.summary.totalActiveOutstanding.toFixed(2)} | Total Recovered: INR ${report.summary.totalRecovered.toFixed(2)}`, report.activeAdvances.map((a) => `${a.advanceDate} | ${a.advanceNumber} | ${a.customerName || ''} (${a.farmerCode || '-'}) | Principal INR ${a.principalAmount.toFixed(2)} | Recovered INR ${a.totalRecoveredAmount.toFixed(2)} | Outstanding INR ${a.outstandingAmount.toFixed(2)} [${a.status}]`));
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
        const organizationId = resolveAuthorizedOrgId(req, res);
        if (!organizationId)
            return;
        const financialYear = req.query['financialYear'];
        const periodId = req.query['periodId'];
        const centerId = req.query['centerId'];
        const report = await annualBonusService.getBonusAnalyticsReport(organizationId, {
            financialYear,
            periodId,
            centerId,
        });
        const format = String(req.query['format'] || 'json').toLowerCase();
        if (format === 'csv') {
            const header = 'SchemeCode,Name,FY,PeriodType,StartDate,EndDate,Model,Status,EligibleFarmers,EstimatedPayout,PostedAmount,PostedCount,FailedCount\n';
            const rows = report.schemes.map((s) => [
                escapeCsvCell(s.schemeCode),
                escapeCsvCell(s.name),
                escapeCsvCell(s.financialYear),
                escapeCsvCell(s.periodType),
                escapeCsvCell(s.startDate),
                escapeCsvCell(s.endDate),
                escapeCsvCell(s.calculationModel),
                escapeCsvCell(s.status),
                s.eligibleFarmersCount,
                s.totalEstimatedPayout.toFixed(2),
                s.totalPostedAmount.toFixed(2),
                s.postedAllocationsCount,
                s.failedAllocationsCount,
            ].join(',')).join('\n');
            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', `attachment; filename="dfarm-bonus-${Date.now()}.csv"`);
            res.send(header + rows + '\n');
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
        const format = String(req.query['format'] || 'json').toLowerCase();
        if (format === 'csv') {
            const header = 'Channel,Code,Date,Counterparty,Category,Liters,NetValue,Status\n';
            const rLines = filteredRetail.map((s) => [
                escapeCsvCell(`RETAIL_${s.paymentMode}`),
                escapeCsvCell(s.saleCode),
                escapeCsvCell(s.businessDate),
                escapeCsvCell(s.buyerName),
                escapeCsvCell(s.milkCategory),
                (s.quantityLiters - s.returnedQuantityLiters).toFixed(2),
                s.netAmount.toFixed(2),
                escapeCsvCell(s.status),
            ].join(','));
            const bLines = bulkDispatches.map((d) => [
                escapeCsvCell('BULK_DISPATCH'),
                escapeCsvCell(d.challanNumber),
                escapeCsvCell(d.dispatchDate),
                escapeCsvCell(d.buyerName || ''),
                escapeCsvCell(d.milkCategory),
                Number(d.acceptedQuantityLiters ?? d.dispatchedQuantityLiters).toFixed(2),
                d.netReceivableAmount.toFixed(2),
                escapeCsvCell(d.status),
            ].join(','));
            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', `attachment; filename="dfarm-milk-sales-${Date.now()}.csv"`);
            res.send(header + [...rLines, ...bLines].join('\n') + '\n');
            return;
        }
        res.json({
            success: true,
            data: {
                summary: {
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
                },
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
        await resolveStaffCenterScope(req, {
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
        const dairyCashRes = await client.query(`SELECT id, entry_date, entry_type, payment_channel, direction, amount,
                payment_reference, counterparty_name, description, occurred_at
         FROM dairy_cash_bank_entries
         WHERE organization_id = $1
           ${fromDate ? `AND entry_date >= '${fromDate}'::date` : ''}
           ${toDate ? `AND entry_date <= '${toDate}'::date` : ''}
         ORDER BY occurred_at DESC LIMIT 300;`, [organizationId]);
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
        const feedCashRes = await client.query(`SELECT id, occurred_at::date AS entry_date, entry_type, payment_channel, direction, amount,
                payment_reference, description, occurred_at
         FROM feed_cash_bank_ledger
         WHERE organization_id = $1
           ${fromDate ? `AND occurred_at::date >= '${fromDate}'::date` : ''}
           ${toDate ? `AND occurred_at::date <= '${toDate}'::date` : ''}
         ORDER BY occurred_at DESC LIMIT 200;`, [organizationId]);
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
        const expRes = await client.query(`SELECT id, expense_date, category, payment_mode, amount, payment_reference, description, created_at
         FROM dairy_operating_expenses
         WHERE organization_id = $1 AND status = 'POSTED'
           ${fromDate ? `AND expense_date >= '${fromDate}'::date` : ''}
           ${toDate ? `AND expense_date <= '${toDate}'::date` : ''}
         ORDER BY expense_date DESC LIMIT 200;`, [organizationId]);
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
        const payoutRes = await client.query(`SELECT cp.id, COALESCE(cp.settled_at, cp.created_at)::date AS entry_date, cp.payment_method, cp.amount,
                cp.reference_number, c.full_name, cp.notes, cp.settled_at, cp.created_at
         FROM customer_payouts cp
         JOIN customers c ON c.id = cp.customer_id
         WHERE cp.organization_id = $1
           AND cp.status IN ('SETTLED', 'DISBURSED', 'PAID')
           ${fromDate ? `AND COALESCE(cp.settled_at, cp.created_at)::date >= '${fromDate}'::date` : ''}
           ${toDate ? `AND COALESCE(cp.settled_at, cp.created_at)::date <= '${toDate}'::date` : ''}
         ORDER BY COALESCE(cp.settled_at, cp.created_at) DESC LIMIT 200;`, [organizationId]);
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
        if (String(req.query['format'] || '').toLowerCase() === 'csv') {
            const header = 'Date,Source,Type,Channel,Direction,Amount,Counterparty,Reference,Description\n';
            const rows = entries.map((e) => [
                escapeCsvCell(e.entryDate),
                escapeCsvCell(e.source),
                escapeCsvCell(e.entryType),
                escapeCsvCell(e.paymentChannel),
                escapeCsvCell(e.direction),
                e.amount.toFixed(2),
                escapeCsvCell(e.counterparty || ''),
                escapeCsvCell(e.paymentReference || ''),
                escapeCsvCell(e.description),
            ].join(',')).join('\n');
            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', `attachment; filename="dfarm-cash-bank-book-${Date.now()}.csv"`);
            res.send(header + rows + '\n');
            return;
        }
        res.json({
            success: true,
            data: {
                summary: {
                    totalCashIn,
                    totalCashOut,
                    netCashBalance: round2(totalCashIn - totalCashOut),
                    totalBankIn,
                    totalBankOut,
                    netBankBalance: round2(totalBankIn - totalBankOut),
                    netCombinedCashAndBank: round2(totalCashIn + totalBankIn - totalCashOut - totalBankOut),
                },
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
        res.json({
            success: true,
            data: {
                summary: {
                    farmersCount: items.length,
                    totalDairyPayablesToFarmers,
                    totalFarmerReceivablesFromDebtors,
                    totalActiveAdvances: round2(items.reduce((s, i) => s + i.activeAdvanceOutstanding, 0)),
                    totalUnpaidBills: round2(items.reduce((s, i) => s + i.unpaidBillsAmount, 0)),
                },
                farmers: items,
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
                COALESCE(SUM(mc.net_weight), 0) AS total_liters
         FROM milk_collections mc
         JOIN dairy_centers dc ON dc.id = mc.center_id
         LEFT JOIN kiosk_shift_sessions kss ON kss.id = mc.kiosk_shift_session_id
         LEFT JOIN users u ON u.id = kss.opening_operator_id
         WHERE dc.organization_id = $1
           ${collCenterFilter}
         GROUP BY COALESCE(u.full_name, mc.device_id, 'Counter Operator');`, collParams);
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
async function buildDairyProfitLossReport(client, opts) {
    const { organizationId, centerId = null, fromDate = null, toDate = null } = opts;
    // 1. Milk Procurement Cost (Farmer intake accrued liabilities)
    const collParams = [organizationId];
    const collFilters = [];
    if (centerId) {
        collParams.push(centerId);
        collFilters.push(`mc.center_id = $${collParams.length}`);
    }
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
    if (centerId) {
        mSalesParams.push(centerId);
        mSalesFilters.push(`dms.center_id = $${mSalesParams.length}`);
    }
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
    if (centerId) {
        retParams.push(centerId);
        retFilters.push(`rms.center_id = $${retParams.length}`);
    }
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
    if (centerId) {
        bulkParams.push(centerId);
        bulkFilters.push(`bmd.center_id = $${bulkParams.length}`);
    }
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
    if (centerId) {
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
    // 3. Feed Financial Summary (Net Revenue, WAC COGS, Completeness)
    const feedSummary = await computeFeedFinancialSummary(client, {
        organizationId,
        centerId,
        fromDate,
        toDate,
    });
    // 4. Operating Expenses
    const expParams = [organizationId];
    const expFilters = [`status = 'POSTED'`];
    if (centerId) {
        expParams.push(centerId);
        expFilters.push(`center_id = $${expParams.length}`);
    }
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
    let totalOperatingExpenses = 0;
    let expenseCount = 0;
    for (const r of expRes.rows) {
        const val = round2(Number(r.category_total || 0));
        byCategory[r.category] = val;
        totalOperatingExpenses = round2(totalOperatingExpenses + val);
        expenseCount += Number(r.entry_count || 0);
    }
    // 5. Farmer Payout Settlements & Payables (Balance Sheet / Cashflow Only)
    const payoutParams = [organizationId];
    const payoutFilters = [];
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
    const balRes = await client.query(`SELECT COALESCE(SUM(CASE WHEN current_balance > 0 THEN current_balance ELSE 0 END), 0) AS outstanding_payables
     FROM customer_ledger_accounts
     WHERE organization_id = $1;`, [organizationId]);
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
    const milkProcurementLiters = round2(Number(mp.total_liters || 0));
    const milkCollectionCount = Number(mp.collection_count || 0);
    const totalOperatingRevenue = round2(milkSalesRevenue + bulkDispatchRevenue + feedSummary.netSalesRevenue);
    const totalDirectCosts = round2(milkProcurementCost + feedSummary.totalCogs + bonusExpense);
    const grossProfit = round2(totalOperatingRevenue - totalDirectCosts);
    const netProfitLoss = round2(grossProfit - totalOperatingExpenses);
    const incompleteReasons = [];
    if (!feedSummary.costBasisComplete) {
        incompleteReasons.push('Feed weighted average cost (WAC) basis is incomplete for one or more products or sales.');
    }
    if (milkCollectionCount > 0 && milkSaleCount === 0 && bulkDispatchCount === 0) {
        incompleteReasons.push('No retail milk sales or accepted bulk plant dispatches recorded for selected period.');
    }
    if (expenseCount === 0) {
        incompleteReasons.push('No operating overhead expenses have been posted for the selected period.');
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
            milkCollectionCount,
            feedCogs: feedSummary.totalCogs,
            annualBonusExpense: bonusExpense,
            feedCostBasisComplete: feedSummary.costBasisComplete,
            totalDirectCosts,
        },
        bonusExpense,
        grossProfit,
        operatingExpenses: {
            totalOperatingExpenses,
            expenseCount,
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