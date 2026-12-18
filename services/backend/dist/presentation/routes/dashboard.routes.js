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