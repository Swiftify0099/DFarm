import crypto from 'node:crypto';
import { Router } from 'express';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { getStrictPaymentTenantDb } from '../../modules/payments/tenant-payment-context.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { customerParticipationService } from '../../application/services/CustomerParticipationService.js';
import { computeFeedFinancialSummary, round2 } from '../../application/services/FeedAccountingService.js';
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
    const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
        req.headers['x-dairy-id'] ||
        req.headers['x-organization-id'] ||
        req.query['organizationId'];
    if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
        res.status(403).json({ success: false, error: 'Cross-dairy reports query blocked.' });
        return undefined;
    }
    const orgId = req.user?.role === 'SUPER_ADMIN'
        ? (requestedOrgId || req.user?.organizationId)
        : req.user?.organizationId;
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
router.get('/profit-loss', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'billing:read', 'billing:manage'), async (req, res, next) => {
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
});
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
    // 2. Dairy Milk Sales Revenue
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
    const milkSalesRevenue = round2(Number(ms.total_revenue || 0));
    const milkSalesLiters = round2(Number(ms.total_liters || 0));
    const milkSaleCount = Number(ms.sale_count || 0);
    const milkProcurementCost = round2(Number(mp.total_procurement_cost || 0));
    const milkProcurementLiters = round2(Number(mp.total_liters || 0));
    const milkCollectionCount = Number(mp.collection_count || 0);
    const totalOperatingRevenue = round2(milkSalesRevenue + feedSummary.netSalesRevenue);
    const totalDirectCosts = round2(milkProcurementCost + feedSummary.totalCogs);
    const grossProfit = round2(totalOperatingRevenue - totalDirectCosts);
    const netProfitLoss = round2(grossProfit - totalOperatingExpenses);
    const incompleteReasons = [];
    if (!feedSummary.costBasisComplete) {
        incompleteReasons.push('Feed weighted average cost (WAC) basis is incomplete for one or more products or sales.');
    }
    if (milkCollectionCount > 0 && milkSaleCount === 0) {
        incompleteReasons.push('No retail dairy milk sales recorded for period; bulk union/plant milk dispatch revenue is not tracked.');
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
            milkSalesLiters,
            milkSaleCount,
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
            feedCostBasisComplete: feedSummary.costBasisComplete,
            totalDirectCosts,
        },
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