import { Router } from 'express';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { getStrictPaymentTenantDb } from '../../modules/payments/tenant-payment-context.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { buildSqlInClause, resolveStaffCenterScope } from '../middleware/centerScope.js';
import { amcEntitlementService } from '../../application/services/AmcEntitlementService.js';
import { getAuthoritativeServerTimeContext } from '../../application/services/DairyTimeService.js';
import { buildStatusPredicate, customerParticipationService, normalizeMilkCategoryFilter, normalizeShiftFilter, } from '../../application/services/CustomerParticipationService.js';
const router = Router();
const getDashboardData = async (req, res, next) => {
    try {
        const tokenOrgId = req.user?.organizationId;
        const queryOrgId = req.query['organizationId'];
        const headerOrgId = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'];
        if (tokenOrgId && (queryOrgId || headerOrgId)) {
            const requestedOrg = queryOrgId || headerOrgId;
            if (requestedOrg !== tokenOrgId && req.user?.role !== 'SUPER_ADMIN') {
                res.status(403).json({
                    success: false,
                    error: 'Cross-dairy dashboard access blocked: Token tenant context does not match requested tenant.',
                });
                return;
            }
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (queryOrgId || headerOrgId || tokenOrgId)
            : tokenOrgId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
        if (tenantDbManager.isPlatformFederationDairy(organizationId)) {
            res.status(403).json({
                success: false,
                error: 'Operational dairy dashboard requires an active dairy organization.',
            });
            return;
        }
        const tenantDb = await getStrictPaymentTenantDb(organizationId);
        // 0. Dairy profile & active AMC subscription from control-plane DB
        const controlDb = tenantDbManager.getControlPlaneDb();
        const orgRes = await controlDb.query(`SELECT id, name, code FROM organizations WHERE id = $1 LIMIT 1;`, [organizationId]);
        if (orgRes.rows.length === 0) {
            res.status(404).json({ success: false, error: 'Dairy organization not found.' });
            return;
        }
        const dairyName = orgRes.rows[0].name;
        const dairyCode = orgRes.rows[0].code;
        const entitlement = await amcEntitlementService.getDairyEntitlement(organizationId);
        const subscriptionName = entitlement.planName || (entitlement.amcStatus !== 'NONE' ? entitlement.amcStatus : null);
        const subscriptionStatus = entitlement.amcStatus;
        const subscriptionExpiryDate = entitlement.expiryDate || null;
        const serverTimeCtx = await getAuthoritativeServerTimeContext({ organizationId });
        const rawCenterId = req.query['centerId']?.trim();
        const requestedAll = String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
            String(req.query['scope'] || '').toUpperCase() === 'ALL';
        const centerScope = await resolveStaffCenterScope(req, {
            organizationId,
            db: tenantDb,
            requestedCenterId: rawCenterId,
            requestedAll,
            requireExplicitCenterForCenterScoped: true,
            allowSuperAdmin: true,
            requiredOrgPermissions: ['reports:dairy_read', 'dairy:read_staff', 'collections:view_all', 'billing:read'],
            requiredCenterPermissions: ['reports:dairy_read', 'dairy:read_staff', 'collections:view_all', 'collections:view_session', 'billing:read'],
        });
        const effectiveCenterId = centerScope.effectiveCenterId;
        const businessDate = (req.query['businessDate'] || '').trim().slice(0, 10) || serverTimeCtx.businessDate;
        const fromDate = (req.query['fromDate'] || '').trim().slice(0, 10) || null;
        const toDate = (req.query['toDate'] || '').trim().slice(0, 10) || null;
        const shift = normalizeShiftFilter(req.query['shift']);
        const milkCategory = normalizeMilkCategoryFilter((req.query['milkCategory'] || req.query['category']));
        const transactionStatus = String(req.query['transactionStatus'] || 'COMPLETED').trim().toUpperCase();
        // 1. Customer metrics from tenant DB (strictly excluding soft-deleted customers)
        const custParams = [organizationId];
        const custCenterClause = !centerScope.isOrganizationWide
            ? `AND ${buildSqlInClause('primary_center_id', centerScope.allowedCenterIds, custParams)}`
            : effectiveCenterId
                ? (() => {
                    custParams.push(effectiveCenterId);
                    return `AND primary_center_id = $${custParams.length}`;
                })()
                : '';
        const custRes = await tenantDb.query(`SELECT 
        COUNT(*) AS total_customers,
        COUNT(CASE WHEN status = 'ACTIVE' AND registration_status = 'APPROVED' THEN 1 END) AS active_customers,
        COUNT(CASE WHEN registration_status = 'PENDING_APPROVAL' THEN 1 END) AS pending_approvals
       FROM customers
       WHERE organization_id = $1
         AND is_deleted = FALSE
         ${custCenterClause};`, custParams);
        const cStats = custRes.rows[0] || {};
        // 2. Collections metrics from tenant DB matching canonical filters & COMPLETED status
        const collParams = [organizationId];
        const collClauses = [];
        if (fromDate && toDate) {
            collParams.push(fromDate);
            collClauses.push(`mc.business_date >= $${collParams.length}::date`);
            collParams.push(toDate);
            collClauses.push(`mc.business_date <= $${collParams.length}::date`);
        }
        else {
            collParams.push(businessDate);
            collClauses.push(`mc.business_date = $${collParams.length}::date`);
        }
        if (!centerScope.isOrganizationWide) {
            collClauses.push(buildSqlInClause('mc.center_id', centerScope.allowedCenterIds, collParams));
        }
        else if (effectiveCenterId) {
            collParams.push(effectiveCenterId);
            collClauses.push(`mc.center_id = $${collParams.length}`);
        }
        if (shift !== 'ALL') {
            collParams.push(shift);
            collClauses.push(`mc.shift_type = $${collParams.length}`);
        }
        if (milkCategory !== 'ALL') {
            collParams.push(milkCategory);
            collClauses.push(`mc.milk_category = $${collParams.length}`);
        }
        const statusPred = buildStatusPredicate('mc.transaction_status', transactionStatus);
        if (statusPred.paramValue) {
            collParams.push(statusPred.paramValue);
            collClauses.push(statusPred.clause.replace('$STATUS', `$${collParams.length}`));
        }
        else {
            collClauses.push(statusPred.clause);
        }
        const todayRes = await tenantDb.query(`SELECT 
        COALESCE(SUM(mc.net_weight), 0) AS total_liters,
        COALESCE(SUM(CASE WHEN mc.milk_category = 'COW' THEN mc.net_weight ELSE 0 END), 0) AS cow_liters,
        COALESCE(SUM(CASE WHEN mc.milk_category = 'BUFFALO' THEN mc.net_weight ELSE 0 END), 0) AS buffalo_liters,
        COUNT(*) AS transaction_count,
        COALESCE(SUM(mc.total_amount), 0) AS total_amount
       FROM milk_collections mc
       JOIN customers c ON c.id = mc.customer_id
       WHERE mc.organization_id = $1
         AND c.organization_id = $1
         ${collClauses.length > 0 ? `AND ${collClauses.join(' AND ')}` : ''};`, collParams);
        const mStats = todayRes.rows[0] || {};
        const participation = await customerParticipationService.getSummary(tenantDb, {
            organizationId,
            centerId: effectiveCenterId,
            allowedCenterIds: centerScope.isOrganizationWide ? undefined : centerScope.allowedCenterIds,
            businessDate,
            fromDate: fromDate || undefined,
            toDate: toDate || undefined,
            shift,
            milkCategory,
            transactionStatus,
            includeCustomers: false,
        });
        // 3. Feed stock & low-stock alerts from tenant DB (strictly center-filtered when scoped)
        const feedParams = [organizationId];
        const feedRes = !centerScope.isOrganizationWide || effectiveCenterId
            ? await (async () => {
                const centerFilterIds = !centerScope.isOrganizationWide
                    ? centerScope.allowedCenterIds
                    : [effectiveCenterId];
                const invCenterClause = buildSqlInClause('cpi.center_id', centerFilterIds, feedParams);
                return tenantDb.query(`SELECT
               COUNT(DISTINCT fp.id) AS count,
               COUNT(DISTINCT CASE WHEN COALESCE(inv.total_stock, 0) <= fp.minimum_stock_level AND fp.status = 'ACTIVE' THEN fp.id END) AS low_stock_count
             FROM feed_products fp
             INNER JOIN (
               SELECT cpi.product_id, SUM(cpi.current_stock) AS total_stock
               FROM center_product_inventory cpi
               WHERE cpi.organization_id = $1
                 AND ${invCenterClause}
               GROUP BY cpi.product_id
             ) inv ON inv.product_id = fp.id
             WHERE fp.organization_id = $1;`, feedParams);
            })()
            : await tenantDb.query(`SELECT
             COUNT(DISTINCT fp.id) AS count,
             COUNT(DISTINCT CASE WHEN COALESCE(inv.total_stock, 0) <= fp.minimum_stock_level AND fp.status = 'ACTIVE' THEN fp.id END) AS low_stock_count
           FROM feed_products fp
           LEFT JOIN (
             SELECT product_id, SUM(current_stock) AS total_stock
             FROM center_product_inventory
             WHERE organization_id = $1
             GROUP BY product_id
           ) inv ON inv.product_id = fp.id
           WHERE fp.organization_id = $1;`, feedParams);
        const feedProductCount = Number(feedRes.rows[0]?.count || 0);
        const feedAlertCount = Number(feedRes.rows[0]?.low_stock_count || 0);
        // 4. Genuine device status counts from tenant DB (strictly center-filtered when scoped)
        const devParams = [organizationId];
        const devCenterClause = !centerScope.isOrganizationWide
            ? `AND ${buildSqlInClause('center_id', centerScope.allowedCenterIds, devParams)}`
            : effectiveCenterId
                ? (() => {
                    devParams.push(effectiveCenterId);
                    return `AND center_id = $${devParams.length}`;
                })()
                : '';
        const devRes = await tenantDb.query(`SELECT
         COUNT(CASE WHEN status = 'ACTIVE' AND last_seen_at IS NOT NULL AND last_seen_at >= NOW() - INTERVAL '15 minutes' THEN 1 END) AS online_count,
         COUNT(CASE WHEN status = 'ACTIVE' THEN 1 END) AS active_count,
         COUNT(CASE WHEN status = 'INACTIVE' OR (status = 'ACTIVE' AND (last_seen_at IS NULL OR last_seen_at < NOW() - INTERVAL '15 minutes')) THEN 1 END) AS inactive_count,
         COUNT(CASE WHEN status IN ('BLOCKED', 'REVOKED') THEN 1 END) AS blocked_count
       FROM devices
       WHERE organization_id = $1
         ${devCenterClause};`, devParams);
        const devStats = devRes.rows[0] || {};
        const connectedDevicesCount = Number(devStats.online_count || 0);
        const activeDevicesCount = Number(devStats.active_count || 0);
        const inactiveDevicesCount = Number(devStats.inactive_count || 0);
        const blockedDevicesCount = Number(devStats.blocked_count || 0);
        // 5. Genuine total customer payable balance from tenant ledger accounts (strictly center-filtered via customer primary_center_id when scoped)
        const payableParams = [organizationId];
        const payableRes = !centerScope.isOrganizationWide || effectiveCenterId
            ? await (async () => {
                const centerFilterIds = !centerScope.isOrganizationWide
                    ? centerScope.allowedCenterIds
                    : [effectiveCenterId];
                const custCenterClause2 = buildSqlInClause('c.primary_center_id', centerFilterIds, payableParams);
                return tenantDb.query(`SELECT COALESCE(SUM(GREATEST(cla.current_balance, 0)), 0) AS total_payables
             FROM customer_ledger_accounts cla
             JOIN customers c ON c.id = cla.customer_id
             WHERE cla.organization_id = $1
               AND c.organization_id = $1
               AND c.is_deleted = FALSE
               AND ${custCenterClause2};`, payableParams);
            })()
            : await tenantDb.query(`SELECT COALESCE(SUM(GREATEST(current_balance, 0)), 0) AS total_payables
           FROM customer_ledger_accounts
           WHERE organization_id = $1;`, payableParams);
        const totalPayables = Number(payableRes.rows[0]?.total_payables || 0);
        // 6. Read-only Operational Summaries (Milk Inventory, Bulk Dispatch, Retail Sales, Feed Today, Billing/Payments)
        // Never replace failed operational queries with fake zeros — record null + unavailableSections[].
        const unavailableSections = [];
        let milkInventorySummary = null;
        try {
            const invParams = [organizationId];
            const invCenterSql = !centerScope.isOrganizationWide
                ? `AND ${buildSqlInClause('center_id', centerScope.allowedCenterIds, invParams)}`
                : effectiveCenterId
                    ? (() => { invParams.push(effectiveCenterId); return `AND center_id = $${invParams.length}`; })()
                    : '';
            const invRes = await tenantDb.query(`SELECT
           COUNT(*) AS total_tanks,
           COALESCE(SUM(CASE WHEN measurement_unit = 'LITERS' THEN current_quantity ELSE 0 END), 0) AS liters_on_hand,
           COALESCE(SUM(CASE WHEN measurement_unit = 'LITERS' THEN held_quantity ELSE 0 END), 0) AS liters_held,
           COALESCE(SUM(CASE WHEN measurement_unit = 'KG' THEN current_quantity ELSE 0 END), 0) AS kg_on_hand,
           COALESCE(SUM(CASE WHEN measurement_unit = 'KG' THEN held_quantity ELSE 0 END), 0) AS kg_held
         FROM milk_tanks
         WHERE organization_id = $1 AND is_active = TRUE ${invCenterSql};`, invParams);
            const ir = invRes.rows[0] || {};
            const litOnHand = Number(ir.liters_on_hand || 0);
            const litHeld = Number(ir.liters_held || 0);
            const kgOnHand = Number(ir.kg_on_hand || 0);
            const kgHeld = Number(ir.kg_held || 0);
            milkInventorySummary = {
                activeTanksCount: Number(ir.total_tanks || 0),
                litersOnHand: litOnHand,
                litersHeld: litHeld,
                litersUsable: Math.max(0, Number((litOnHand - litHeld).toFixed(3))),
                kgOnHand: kgOnHand,
                kgHeld: kgHeld,
                kgUsable: Math.max(0, Number((kgOnHand - kgHeld).toFixed(3))),
            };
        }
        catch {
            unavailableSections.push('milkInventory');
        }
        let bulkDispatchSummary = null;
        try {
            const bbRes = await tenantDb.query(`SELECT COUNT(*) AS active_buyers FROM bulk_milk_buyers WHERE organization_id = $1 AND is_active = TRUE;`, [organizationId]);
            const dispParams = [organizationId];
            const dispDateSql = fromDate && toDate
                ? (() => { dispParams.push(fromDate, toDate); return `AND dispatch_date >= $${dispParams.length - 1}::date AND dispatch_date <= $${dispParams.length}::date`; })()
                : (() => { dispParams.push(businessDate); return `AND dispatch_date = $${dispParams.length}::date`; })();
            const dispCenterSql = !centerScope.isOrganizationWide
                ? `AND ${buildSqlInClause('center_id', centerScope.allowedCenterIds, dispParams)}`
                : effectiveCenterId
                    ? (() => { dispParams.push(effectiveCenterId); return `AND center_id = $${dispParams.length}`; })()
                    : '';
            const dispRes = await tenantDb.query(`SELECT
           COUNT(CASE WHEN status <> 'CANCELLED' THEN 1 END) AS dispatch_count,
           COUNT(CASE WHEN status = 'DISPATCHED' THEN 1 END) AS pending_acceptance_count,
           COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN dispatched_quantity_liters ELSE 0 END), 0) AS dispatched_liters,
           COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN COALESCE(accepted_quantity_liters, 0) ELSE 0 END), 0) AS accepted_liters,
           COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN COALESCE(rejected_quantity_liters, 0) ELSE 0 END), 0) AS rejected_liters,
           COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN COALESCE(shortage_liters, 0) ELSE 0 END), 0) AS shortage_liters
         FROM bulk_milk_dispatches
         WHERE organization_id = $1 ${dispDateSql} ${dispCenterSql};`, dispParams);
            const dr = dispRes.rows[0] || {};
            bulkDispatchSummary = {
                activeBulkBuyersCount: Number(bbRes.rows[0]?.active_buyers || 0),
                dispatchCount: Number(dr.dispatch_count || 0),
                pendingAcceptanceCount: Number(dr.pending_acceptance_count || 0),
                dispatchedLiters: Number(dr.dispatched_liters || 0),
                acceptedLiters: Number(dr.accepted_liters || 0),
                rejectedLiters: Number(dr.rejected_liters || 0),
                shortageLiters: Number(dr.shortage_liters || 0),
            };
        }
        catch {
            unavailableSections.push('bulkDispatch');
        }
        let retailSalesSummary = null;
        try {
            const retParams = [organizationId];
            const retDateSql = fromDate && toDate
                ? (() => { retParams.push(fromDate, toDate); return `AND business_date >= $${retParams.length - 1}::date AND business_date <= $${retParams.length}::date`; })()
                : (() => { retParams.push(businessDate); return `AND business_date = $${retParams.length}::date`; })();
            const retCenterSql = !centerScope.isOrganizationWide
                ? `AND ${buildSqlInClause('center_id', centerScope.allowedCenterIds, retParams)}`
                : effectiveCenterId
                    ? (() => { retParams.push(effectiveCenterId); return `AND center_id = $${retParams.length}`; })()
                    : '';
            const retRes = await tenantDb.query(`SELECT
           COUNT(CASE WHEN status <> 'CANCELLED' THEN 1 END) AS sales_count,
           COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN quantity_liters ELSE 0 END), 0) AS sold_liters,
           COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN gross_amount ELSE 0 END), 0) AS gross_amount,
           COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN net_amount ELSE 0 END), 0) AS net_amount,
           COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN COALESCE(paid_amount, 0) ELSE 0 END), 0) AS receipts_recorded,
           COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN COALESCE(returned_amount, 0) ELSE 0 END), 0) AS refunded_amount
         FROM retail_milk_sales
         WHERE organization_id = $1 ${retDateSql} ${retCenterSql};`, retParams);
            const rr = retRes.rows[0] || {};
            const netVal = Number(rr.net_amount || 0);
            const receipts = Number(rr.receipts_recorded || 0);
            retailSalesSummary = {
                salesCount: Number(rr.sales_count || 0),
                soldLiters: Number(rr.sold_liters || 0),
                grossInvoiceValue: Number(rr.gross_amount || 0),
                netInvoiceValue: netVal,
                actualReceiptsRecorded: receipts,
                pendingAmount: Math.max(0, Number((netVal - receipts).toFixed(2))),
                refundedAmount: Number(rr.refunded_amount || 0),
            };
        }
        catch {
            unavailableSections.push('retailSales');
        }
        let billingAndPaymentsSummary = null;
        try {
            const billParams = [organizationId];
            const billCenterSql = !centerScope.isOrganizationWide
                ? `AND ${buildSqlInClause('center_id', centerScope.allowedCenterIds, billParams)}`
                : effectiveCenterId
                    ? (() => { billParams.push(effectiveCenterId); return `AND center_id = $${billParams.length}`; })()
                    : '';
            const billRes = await tenantDb.query(`SELECT
           COUNT(*) AS bills_generated,
           COUNT(CASE WHEN bill_status IN ('DRAFT', 'PENDING_APPROVAL') THEN 1 END) AS bills_awaiting_approval,
           COALESCE(SUM(COALESCE(remaining_payable, 0)), 0) AS remaining_payable_total
         FROM monthly_bills
         WHERE organization_id = $1 AND bill_status <> 'CANCELLED' ${billCenterSql};`, billParams);
            const batchRes = await tenantDb.query(`SELECT
           COUNT(CASE WHEN status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED') THEN 1 END) AS pending_batches,
           COUNT(CASE WHEN status IN ('SUBMITTED', 'PROCESSING') THEN 1 END) AS submitted_batches
         FROM payment_batches
         WHERE organization_id = $1;`, [organizationId]);
            const payoutRes = await tenantDb.query(`SELECT
           COUNT(CASE WHEN status IN ('SETTLED', 'PAID', 'SUCCESS', 'CONFIRMED') THEN 1 END) AS confirmed_settlements,
           COUNT(CASE WHEN status IN ('FAILED', 'REJECTED', 'BOUNCED') THEN 1 END) AS failed_settlements
         FROM customer_payouts
         WHERE organization_id = $1;`, [organizationId]);
            const br = billRes.rows[0] || {};
            const btr = batchRes.rows[0] || {};
            const pr = payoutRes.rows[0] || {};
            billingAndPaymentsSummary = {
                billsGeneratedCount: Number(br.bills_generated || 0),
                billsAwaitingApprovalCount: Number(br.bills_awaiting_approval || 0),
                pendingPaymentBatchesCount: Number(btr.pending_batches || 0),
                submittedToBankBatchesCount: Number(btr.submitted_batches || 0),
                confirmedSettlementsCount: Number(pr.confirmed_settlements || 0),
                failedSettlementsCount: Number(pr.failed_settlements || 0),
                remainingPayableTotal: Number(br.remaining_payable_total || 0),
            };
        }
        catch {
            unavailableSections.push('billingAndPayments');
        }
        const totalLiters = Number(mStats.total_liters) || 0;
        const cowLiters = Number(mStats.cow_liters) || 0;
        const buffaloLiters = Number(mStats.buffalo_liters) || 0;
        const txnCount = Number(mStats.transaction_count) || 0;
        const totalAmount = Number(mStats.total_amount) || 0;
        const pendingApprovals = Number(cStats.pending_approvals) || 0;
        const activeCustomers = Number(cStats.active_customers) || 0;
        const totalCustomers = Number(cStats.total_customers) || 0;
        res.json({
            success: true,
            data: {
                // Structured contract for apps/dfarm-dairy-admin
                dairyProfile: {
                    name: dairyName,
                    code: dairyCode,
                    subscription: subscriptionName,
                    subscriptionStatus,
                    subscriptionExpiryDate,
                    amcEntitlement: entitlement,
                    serverTime: serverTimeCtx.serverTime,
                    businessDate: serverTimeCtx.businessDate,
                    timezone: serverTimeCtx.timezone,
                },
                todayCollection: {
                    totalLiters,
                    cowLiters,
                    buffaloLiters,
                    transactionCount: txnCount,
                    totalAmount,
                },
                customers: {
                    pendingApprovals,
                    activeCustomers,
                    totalCustomers,
                    totalApprovedCustomers: participation.totalApprovedCustomers,
                    deliveredCount: participation.deliveredCount,
                    notDeliveredCount: participation.notDeliveredCount,
                    cowDeliveringCustomers: participation.cowDeliveringCustomers,
                    buffaloDeliveringCustomers: participation.buffaloDeliveringCustomers,
                },
                systemStatus: {
                    connectedDevicesCount,
                    offlineDevicesCount: inactiveDevicesCount + blockedDevicesCount,
                },
                finance: {
                    pendingCustomerBalances: totalPayables,
                },
                inventory: {
                    totalProducts: feedProductCount,
                    lowStockItemCount: feedAlertCount,
                },
                milkInventory: milkInventorySummary,
                bulkDispatch: bulkDispatchSummary,
                retailSales: retailSalesSummary,
                billingAndPayments: billingAndPaymentsSummary,
                unavailableSections,
                // Flattened legacy aliases for backward compatibility
                activeFarmersCount: activeCustomers,
                activeCustomersCount: activeCustomers,
                todayTotalMilkQtyKg: totalLiters,
                todayCowMilkQtyKg: cowLiters,
                todayBuffaloMilkQtyKg: buffaloLiters,
                todayTotalCollections: txnCount,
                todayTotalMilkValue: totalAmount,
                pendingCustomerRegistrations: pendingApprovals,
                deviceStatus: {
                    active: activeDevicesCount,
                    online: connectedDevicesCount,
                    inactive: inactiveDevicesCount,
                    blocked: blockedDevicesCount,
                },
                totalCustomerPayables: totalPayables,
                feedStockAlerts: feedAlertCount,
            },
        });
    }
    catch (err) {
        next(err);
    }
};
router.get('/metrics', authenticate, authorizePermission('reports:dairy_read', 'dairy:read_staff', 'collections:view_all', 'billing:read'), getDashboardData);
router.get('/summary', authenticate, authorizePermission('reports:dairy_read', 'dairy:read_staff', 'collections:view_all', 'billing:read'), getDashboardData);
export const dashboardRoutes = router;
//# sourceMappingURL=dashboard.routes.js.map