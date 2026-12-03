import { formatDateInTimeZone, DEFAULT_DAIRY_TIMEZONE } from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { isMissingSchemaError } from '../../shared/errors/postgres-error.js';
import { logger } from '../../shared/logger/index.js';
const DEFAULT_GRACE_DAYS = 14;
const DEFAULT_WARNING_DAYS = 30;
const DEFAULT_COLLECTION_POLICY = 'ALLOW_WITH_WARNING';
const DEFAULT_ADMIN_POLICY = 'ALLOW_WITH_WARNING';
function diffDaysInclusive(laterYmd, earlierYmd) {
    const a = new Date(`${laterYmd}T00:00:00Z`).getTime();
    const b = new Date(`${earlierYmd}T00:00:00Z`).getTime();
    if (!Number.isFinite(a) || !Number.isFinite(b))
        return 0;
    return Math.round((a - b) / 86400000);
}
function addDaysYmd(ymd, days) {
    const d = new Date(`${ymd}T00:00:00Z`);
    if (Number.isNaN(d.getTime()))
        return ymd;
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}
function normalizeYmd(val, tz) {
    if (!val)
        return null;
    if (val instanceof Date)
        return formatDateInTimeZone(val, tz);
    const str = String(val).trim();
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(str);
    return match ? match[1] : null;
}
export class AmcEntitlementService {
    /**
     * Computes authoritative AMC lifecycle status & access entitlements for a dairy organization.
     * Separated strictly from manual/platform SUSPENDED state:
     * - Normal expiry enters GRACE_PERIOD (within gracePeriodDays) then EXPIRED.
     * - Normal expiry warns clearly without unexpected operational shutdown unless policy is READ_ONLY or BLOCK.
     */
    computeEntitlementFromRow(params) {
        const now = params.now || new Date();
        const tz = params.timezone || DEFAULT_DAIRY_TIMEZONE;
        const todayYmd = formatDateInTimeZone(now, tz);
        const sub = params.subscriptionRow;
        const gracePeriodDays = Number.isFinite(Number(sub?.grace_period_days ?? sub?.plan_grace_period_days))
            ? Math.max(0, Number(sub?.grace_period_days ?? sub?.plan_grace_period_days))
            : DEFAULT_GRACE_DAYS;
        const renewalWarningDays = Number.isFinite(Number(sub?.renewal_warning_days ?? sub?.plan_renewal_warning_days))
            ? Math.max(0, Number(sub?.renewal_warning_days ?? sub?.plan_renewal_warning_days))
            : DEFAULT_WARNING_DAYS;
        const collectionExpiryPolicy = (sub?.collection_expiry_policy ||
            sub?.plan_collection_expiry_policy ||
            DEFAULT_COLLECTION_POLICY);
        const dairyAdminExpiryPolicy = (sub?.dairy_admin_expiry_policy ||
            sub?.plan_dairy_admin_expiry_policy ||
            DEFAULT_ADMIN_POLICY);
        const policy = {
            gracePeriodDays,
            renewalWarningDays,
            collectionExpiryPolicy,
            dairyAdminExpiryPolicy,
        };
        // 1. Explicit organization or subscription SUSPENDED status takes precedence over AMC billing expiry
        const rawOrgStatus = String(params.orgStatus || '').toUpperCase();
        const rawSubStatus = String(sub?.status || '').toUpperCase();
        if (rawOrgStatus === 'SUSPENDED' || rawSubStatus === 'SUSPENDED') {
            const reason = sub?.suspended_reason ||
                params.orgSuspensionReason ||
                'Dairy account has been suspended by Super Admin.';
            return {
                dairyId: params.dairyId,
                subscriptionId: sub?.id || null,
                planId: sub?.plan_id || null,
                planName: sub?.plan_name || null,
                amcStatus: 'SUSPENDED',
                rawStatus: rawSubStatus || rawOrgStatus,
                startDate: normalizeYmd(sub?.start_date, tz),
                expiryDate: normalizeYmd(sub?.expiry_date, tz),
                graceUntilDate: null,
                daysRemaining: null,
                daysInGraceRemaining: null,
                policy,
                collectionAccess: 'BLOCKED',
                dairyAdminAccess: 'BLOCKED',
                warningBanner: `SUSPENDED: ${reason}`,
                suspensionReason: reason,
                serverTime: now.toISOString(),
            };
        }
        // 2. No AMC subscription record found yet
        if (!sub) {
            return {
                dairyId: params.dairyId,
                subscriptionId: null,
                planId: null,
                planName: null,
                amcStatus: 'NONE',
                rawStatus: 'NONE',
                startDate: null,
                expiryDate: null,
                graceUntilDate: null,
                daysRemaining: null,
                daysInGraceRemaining: null,
                policy,
                collectionAccess: 'WARN',
                dairyAdminAccess: 'WARN',
                warningBanner: 'No active AMC subscription configured. Contact platform administrator to activate AMC.',
                suspensionReason: null,
                serverTime: now.toISOString(),
            };
        }
        const startDate = normalizeYmd(sub.start_date, tz);
        const expiryDate = normalizeYmd(sub.expiry_date, tz);
        const graceUntilDate = expiryDate ? addDaysYmd(expiryDate, gracePeriodDays) : null;
        if (rawSubStatus === 'CANCELLED') {
            return {
                dairyId: params.dairyId,
                subscriptionId: sub.id,
                planId: sub.plan_id,
                planName: sub.plan_name || null,
                amcStatus: 'CANCELLED',
                rawStatus: rawSubStatus,
                startDate,
                expiryDate,
                graceUntilDate,
                daysRemaining: expiryDate ? diffDaysInclusive(expiryDate, todayYmd) : null,
                daysInGraceRemaining: 0,
                policy,
                collectionAccess: collectionExpiryPolicy === 'BLOCK' ? 'BLOCKED' : collectionExpiryPolicy === 'READ_ONLY' ? 'READ_ONLY' : 'WARN',
                dairyAdminAccess: dairyAdminExpiryPolicy === 'BLOCK' ? 'BLOCKED' : dairyAdminExpiryPolicy === 'READ_ONLY' ? 'READ_ONLY' : 'WARN',
                warningBanner: `AMC Subscription cancelled (${sub.closure_reason || 'No active AMC'}).`,
                suspensionReason: null,
                serverTime: now.toISOString(),
            };
        }
        if (rawSubStatus === 'PENDING_PAYMENT') {
            return {
                dairyId: params.dairyId,
                subscriptionId: sub.id,
                planId: sub.plan_id,
                planName: sub.plan_name || null,
                amcStatus: 'PENDING_PAYMENT',
                rawStatus: rawSubStatus,
                startDate,
                expiryDate,
                graceUntilDate,
                daysRemaining: expiryDate ? diffDaysInclusive(expiryDate, todayYmd) : null,
                daysInGraceRemaining: gracePeriodDays,
                policy,
                collectionAccess: 'WARN',
                dairyAdminAccess: 'WARN',
                warningBanner: 'AMC payment verification pending. Collection & Admin remain accessible during onboarding/renewal.',
                suspensionReason: null,
                serverTime: now.toISOString(),
            };
        }
        // Active / Reactivated / Renewal / Expired evaluation based on authoritative server date
        const daysRemaining = expiryDate ? diffDaysInclusive(expiryDate, todayYmd) : null;
        let amcStatus = 'ACTIVE';
        let daysInGraceRemaining = null;
        let collectionAccess = 'FULL';
        let dairyAdminAccess = 'FULL';
        let warningBanner = null;
        if (daysRemaining !== null && daysRemaining < 0) {
            const daysPastExpiry = Math.abs(daysRemaining);
            if (daysPastExpiry <= gracePeriodDays) {
                amcStatus = 'GRACE_PERIOD';
                daysInGraceRemaining = Math.max(0, gracePeriodDays - daysPastExpiry);
                collectionAccess = 'WARN';
                dairyAdminAccess = 'WARN';
                warningBanner = `AMC expired on ${expiryDate}. Grace period active (${daysInGraceRemaining} day(s) remaining) — collection continues normally.`;
            }
            else {
                amcStatus = 'EXPIRED';
                daysInGraceRemaining = 0;
                collectionAccess =
                    collectionExpiryPolicy === 'BLOCK'
                        ? 'BLOCKED'
                        : collectionExpiryPolicy === 'READ_ONLY'
                            ? 'READ_ONLY'
                            : 'WARN';
                dairyAdminAccess =
                    dairyAdminExpiryPolicy === 'BLOCK'
                        ? 'BLOCKED'
                        : dairyAdminExpiryPolicy === 'READ_ONLY'
                            ? 'READ_ONLY'
                            : 'WARN';
                warningBanner = `AMC expired on ${expiryDate} (grace period ended). Policy: Collection=${collectionExpiryPolicy}, Admin=${dairyAdminExpiryPolicy}.`;
            }
        }
        else if (daysRemaining !== null && daysRemaining <= renewalWarningDays) {
            amcStatus = 'RENEWAL_DUE';
            collectionAccess = 'WARN';
            dairyAdminAccess = 'WARN';
            warningBanner = `AMC renewal due in ${daysRemaining} day(s) (expires ${expiryDate}).`;
        }
        return {
            dairyId: params.dairyId,
            subscriptionId: sub.id,
            planId: sub.plan_id,
            planName: sub.plan_name || null,
            amcStatus,
            rawStatus: rawSubStatus || 'ACTIVE',
            startDate,
            expiryDate,
            graceUntilDate,
            daysRemaining,
            daysInGraceRemaining,
            policy,
            collectionAccess,
            dairyAdminAccess,
            warningBanner,
            suspensionReason: null,
            serverTime: now.toISOString(),
        };
    }
    async getDairyEntitlement(dairyId) {
        const cleanDairyId = (dairyId || '').trim();
        if (!cleanDairyId || tenantDbManager.isPlatformFederationDairy(cleanDairyId)) {
            return {
                dairyId: cleanDairyId || '00000000-0000-0000-0000-000000000001',
                amcStatus: 'ACTIVE',
                daysRemaining: null,
                daysInGraceRemaining: null,
                policy: {
                    gracePeriodDays: DEFAULT_GRACE_DAYS,
                    renewalWarningDays: DEFAULT_WARNING_DAYS,
                    collectionExpiryPolicy: DEFAULT_COLLECTION_POLICY,
                    dairyAdminExpiryPolicy: DEFAULT_ADMIN_POLICY,
                },
                collectionAccess: 'FULL',
                dairyAdminAccess: 'FULL',
                warningBanner: null,
                suspensionReason: null,
                serverTime: new Date().toISOString(),
            };
        }
        const controlDb = tenantDbManager.getControlPlaneDb();
        const orgRes = await controlDb.query(`SELECT id, status, suspension_reason, timezone
       FROM organizations
       WHERE id::text = $1 OR UPPER(code) = UPPER($1)
       LIMIT 1;`, [cleanDairyId]).catch(async () => controlDb.query(`SELECT id, status FROM organizations WHERE id::text = $1 OR UPPER(code) = UPPER($1) LIMIT 1;`, [cleanDairyId]));
        const orgRow = orgRes.rows[0] || { id: cleanDairyId, status: 'ACTIVE' };
        const resolvedDairyId = String(orgRow.id || cleanDairyId).trim();
        let subRow = null;
        const statusPriorityOrder = `
      ORDER BY
        CASE WHEN s.status IN ('SUSPENDED', 'ACTIVE', 'REACTIVATED', 'RENEWAL_DUE', 'GRACE_PERIOD') THEN 0
             WHEN s.status = 'PENDING_PAYMENT' THEN 1
             ELSE 2 END,
        s.expiry_date DESC NULLS LAST,
        s.created_at DESC
      LIMIT 1
    `;
        try {
            const subRes = await controlDb.query(`SELECT
           s.*,
           p.name AS plan_name,
           p.grace_period_days AS plan_grace_period_days,
           p.renewal_warning_days AS plan_renewal_warning_days,
           p.collection_expiry_policy AS plan_collection_expiry_policy,
           p.dairy_admin_expiry_policy AS plan_dairy_admin_expiry_policy
         FROM amc_subscriptions s
         LEFT JOIN amc_plans p ON p.id = s.plan_id
         WHERE s.dairy_id::text = $1
         ${statusPriorityOrder};`, [resolvedDairyId]);
            subRow = subRes.rows[0] || null;
        }
        catch (primaryErr) {
            if (!isMissingSchemaError(primaryErr)) {
                logger.warn({ dairyId: resolvedDairyId, error: primaryErr?.message }, 'AMC primary entitlement query failed');
                throw primaryErr;
            }
            // Fallback for databases where 052 policy columns are not yet applied
            try {
                const subRes = await controlDb.query(`SELECT s.*, p.name AS plan_name
           FROM amc_subscriptions s
           LEFT JOIN amc_plans p ON p.id = s.plan_id
           WHERE s.dairy_id::text = $1
           ${statusPriorityOrder};`, [resolvedDairyId]);
                subRow = subRes.rows[0] || null;
            }
            catch (fallbackErr) {
                if (fallbackErr?.code === '42P01') {
                    logger.warn({ dairyId: resolvedDairyId, pgCode: fallbackErr?.code }, 'amc_subscriptions table missing in control plane');
                    subRow = null;
                }
                else if (isMissingSchemaError(fallbackErr)) {
                    const bareRes = await controlDb
                        .query(`SELECT s.* FROM amc_subscriptions s WHERE s.dairy_id::text = $1 ${statusPriorityOrder};`, [resolvedDairyId])
                        .catch(() => ({ rows: [] }));
                    subRow = bareRes.rows[0] || null;
                }
                else {
                    logger.warn({ dairyId: resolvedDairyId, error: fallbackErr?.message }, 'AMC fallback entitlement query failed');
                    throw fallbackErr;
                }
            }
        }
        return this.computeEntitlementFromRow({
            dairyId: resolvedDairyId,
            orgStatus: orgRow.status,
            orgSuspensionReason: orgRow.suspension_reason || null,
            timezone: orgRow.timezone || DEFAULT_DAIRY_TIMEZONE,
            subscriptionRow: subRow,
        });
    }
}
export const amcEntitlementService = new AmcEntitlementService();
//# sourceMappingURL=AmcEntitlementService.js.map