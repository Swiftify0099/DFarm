import { Router } from 'express';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { getStrictPaymentTenantDb } from '../../modules/payments/tenant-payment-context.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { amcEntitlementService } from '../../application/services/AmcEntitlementService.js';
import { getAuthoritativeServerTimeContext } from '../../application/services/DairyTimeService.js';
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
        // 1. Customer metrics from tenant DB
        const custRes = await tenantDb.query(`SELECT 
        COUNT(*) AS total_customers,
        COUNT(CASE WHEN status = 'ACTIVE' AND is_deleted = FALSE THEN 1 END) AS active_customers,
        COUNT(CASE WHEN registration_status = 'PENDING_APPROVAL' THEN 1 END) AS pending_approvals
       FROM customers
       WHERE organization_id = $1;`, [organizationId]);
        const cStats = custRes.rows[0] || {};
        // 2. Today's collections metrics from tenant DB using authoritative dairy timezone businessDate
        const todayRes = await tenantDb.query(`SELECT 
        COALESCE(SUM(mc.net_weight), 0) AS total_liters,
        COALESCE(SUM(CASE WHEN mc.milk_category = 'COW' THEN mc.net_weight ELSE 0 END), 0) AS cow_liters,
        COALESCE(SUM(CASE WHEN mc.milk_category = 'BUFFALO' THEN mc.net_weight ELSE 0 END), 0) AS buffalo_liters,
        COUNT(*) AS transaction_count,
        COALESCE(SUM(mc.total_amount), 0) AS total_amount
       FROM milk_collections mc
       JOIN customers c ON c.id = mc.customer_id
       WHERE c.organization_id = $1
         AND COALESCE(mc.transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')
         AND mc.business_date = $2::date;`, [organizationId, serverTimeCtx.businessDate]);
        const mStats = todayRes.rows[0] || {};
        // 3. Feed stock & low-stock alerts from tenant DB
        const feedRes = await tenantDb.query(`SELECT
         COUNT(DISTINCT fp.id) AS count,
         COUNT(DISTINCT CASE WHEN COALESCE(inv.total_stock, 0) <= fp.minimum_stock_level AND fp.status = 'ACTIVE' THEN fp.id END) AS low_stock_count
       FROM feed_products fp
       LEFT JOIN (
         SELECT product_id, SUM(current_stock) AS total_stock
         FROM center_product_inventory
         WHERE organization_id = $1
         GROUP BY product_id
       ) inv ON inv.product_id = fp.id
       WHERE fp.organization_id = $1;`, [organizationId]);
        const feedProductCount = Number(feedRes.rows[0]?.count || 0);
        const feedAlertCount = Number(feedRes.rows[0]?.low_stock_count || 0);
        // 4. Genuine device status counts from tenant DB
        const devRes = await tenantDb.query(`SELECT
         COUNT(CASE WHEN status = 'ACTIVE' AND last_seen_at IS NOT NULL AND last_seen_at >= NOW() - INTERVAL '15 minutes' THEN 1 END) AS online_count,
         COUNT(CASE WHEN status = 'ACTIVE' THEN 1 END) AS active_count,
         COUNT(CASE WHEN status = 'INACTIVE' OR (status = 'ACTIVE' AND (last_seen_at IS NULL OR last_seen_at < NOW() - INTERVAL '15 minutes')) THEN 1 END) AS inactive_count,
         COUNT(CASE WHEN status IN ('BLOCKED', 'REVOKED') THEN 1 END) AS blocked_count
       FROM devices
       WHERE organization_id = $1;`, [organizationId]);
        const devStats = devRes.rows[0] || {};
        const connectedDevicesCount = Number(devStats.online_count || 0);
        const activeDevicesCount = Number(devStats.active_count || 0);
        const inactiveDevicesCount = Number(devStats.inactive_count || 0);
        const blockedDevicesCount = Number(devStats.blocked_count || 0);
        // 5. Genuine total customer payable balance from tenant ledger accounts
        const payableRes = await tenantDb.query(`SELECT COALESCE(SUM(GREATEST(current_balance, 0)), 0) AS total_payables
       FROM customer_ledger_accounts
       WHERE organization_id = $1;`, [organizationId]);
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