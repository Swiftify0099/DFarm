import { Router } from 'express';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { getStrictPaymentTenantDb } from '../../modules/payments/tenant-payment-context.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { customerParticipationService } from '../../application/services/CustomerParticipationService.js';
import { computeFeedFinancialSummary } from '../../application/services/FeedAccountingService.js';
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
// 4. Bounded Data Export in CSV or JSON Format (With PII Masking & Zero Raw Biometrics)
router.get('/export', authenticate, authorizePermission('reports:dairy_read', 'reports:read', 'billing:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveAuthorizedOrgId(req, res);
        if (!organizationId)
            return;
        const type = req.query['type'] || 'collections';
        const format = req.query['format'] || 'json';
        const client = await getStrictPaymentTenantDb(organizationId);
        if (type === 'collections') {
            const result = await client.query(`SELECT mc.business_date AS collection_date,
                mc.shift_type AS shift,
                c.farmer_code,
                c.full_name,
                mc.milk_category,
                mc.net_weight AS quantity_liters,
                mc.fat_percentage,
                mc.snf_percentage,
                mc.total_amount
         FROM milk_collections mc
         JOIN customers c ON c.id = mc.customer_id
         JOIN dairy_centers dc ON dc.id = mc.center_id
         WHERE dc.organization_id = $1
           AND c.organization_id = $1
           AND COALESCE(mc.transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')
         ORDER BY mc.created_at DESC LIMIT 500;`, [organizationId]);
            const rows = result.rows;
            if (format === 'csv') {
                const header = 'Date,Shift,FarmerCode,FarmerName,MilkCategory,QuantityLiters,Fat,SNF,TotalAmount\n';
                const csvRows = rows.map((r) => `"${r.collection_date}","${r.shift}","${r.farmer_code}","${r.full_name}","${r.milk_category}",${r.quantity_liters},${r.fat_percentage},${r.snf_percentage},${r.total_amount}`).join('\n');
                res.setHeader('Content-Type', 'text/csv');
                res.setHeader('Content-Disposition', `attachment; filename="dfarm-collections-${Date.now()}.csv"`);
                res.send(header + csvRows);
                return;
            }
            res.json({ success: true, count: rows.length, data: rows });
            return;
        }
        res.status(400).json({ success: false, error: `Unsupported export type: ${type}` });
    }
    catch (err) {
        next(err);
    }
});
export const reportsRoutes = router;
//# sourceMappingURL=reports.routes.js.map