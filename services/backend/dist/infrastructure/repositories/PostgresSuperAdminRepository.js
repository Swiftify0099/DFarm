import crypto from 'node:crypto';
import { db } from '../database/PostgresPool.js';
import { CredentialEncryption } from '../security/CredentialEncryption.js';
import { logger } from '../../shared/logger/index.js';
import { AppError } from '../../shared/errors/app-error.js';
import { DomainError } from '../../domain/errors/index.js';
import { classifyPostgresError, isMissingSchemaError, isPostgresConnectionError } from '../../shared/errors/postgres-error.js';
import { amcEntitlementService } from '../../application/services/AmcEntitlementService.js';
import { getCombinedRoleDefaults } from '../../application/services/PermissionService.js';
import { superAdminRealtimePublisher } from '../realtime/SuperAdminRealtimePublisher.js';
import { emailService } from '../email/EmailService.js';
export class PostgresSuperAdminRepository {
    throwDashboardDbError(err, operation) {
        if (err instanceof DomainError) {
            throw err;
        }
        const message = err instanceof Error ? err.message : String(err);
        const classified = classifyPostgresError(err, operation);
        logger.error({
            operation,
            category: classified.category,
            pgCode: classified.pgCode,
            pgErrorName: classified.pgErrorName,
            detail: classified.detail,
            hint: classified.hint,
            error: message,
        }, 'Control-plane database failure during super admin operation');
        throw new DomainError(classified.userMessage, 'DATABASE_UNAVAILABLE', 503, {
            operation,
            category: classified.category,
            ...(classified.pgCode ? { pgCode: classified.pgCode } : {}),
        });
    }
    async runDashboardQuery(operation, sql, fallbackRows) {
        try {
            return await db.query(sql);
        }
        catch (err) {
            if (fallbackRows && isMissingSchemaError(err) && !isPostgresConnectionError(err)) {
                logger.warn({ operation, pgCode: err?.code, error: err?.message }, 'Optional dashboard table/column missing; returning empty metric slice');
                return { rows: fallbackRows };
            }
            this.throwDashboardDbError(err, operation);
        }
    }
    // ============================================================================
    // 1. Platform Dashboard KPI Metrics & Analytics
    // ============================================================================
    async getDashboardMetrics() {
        // 1. Authoritative Dairy Counts (exclude platform federation org)
        const dairyRes = await this.runDashboardQuery('dashboard dairy counts', `
      SELECT 
        COUNT(*) AS total_dairies,
        COUNT(CASE WHEN status = 'ACTIVE' THEN 1 END) AS active_dairies,
        COUNT(CASE WHEN status = 'SUSPENDED' THEN 1 END) AS suspended_dairies,
        COUNT(CASE WHEN status IN ('PENDING', 'DRAFT_ONBOARDING', 'PROVISIONING') OR (status = 'ACTIVE' AND COALESCE(primary_admin_activated, FALSE) = FALSE) THEN 1 END) AS pending_dairies
      FROM organizations
      WHERE id != '00000000-0000-0000-0000-000000000001'
        AND NOT (UPPER(COALESCE(status, '')) = 'INACTIVE' AND SUBSTRING(UPPER(COALESCE(code, '')) FROM 1 FOR 4) = 'DEL_');
    `);
        const dStats = dairyRes.rows[0] || {};
        // 2. Primary Admins Counts
        const adminRes = await this.runDashboardQuery('dashboard primary admin counts', `
      SELECT 
        COUNT(*) AS total_admins,
        COUNT(CASE WHEN status = 'ACTIVE' OR user_role = 'PRIMARY_DAIRY_ADMIN' THEN 1 END) AS active_admins
      FROM users
      WHERE role = 'PRIMARY_DAIRY_ADMIN' OR user_role = 'PRIMARY_DAIRY_ADMIN';
    `);
        const aStats = adminRes.rows[0] || {};
        // 3. Pending Invitations Count
        const invRes = await this.runDashboardQuery('dashboard pending invitations count', `
      SELECT COUNT(*) AS pending_invites 
      FROM dairy_admin_invitations 
      WHERE status = 'PENDING' AND expires_at > NOW();
    `, [{}]);
        const invStats = invRes.rows[0] || {};
        // 4. Hardware Inventory Units
        const hwRes = await this.runDashboardQuery('dashboard hardware inventory counts', `
      SELECT 
        COUNT(*) AS total_hw,
        COUNT(CASE WHEN status = 'ASSIGNED' THEN 1 END) AS allocated_hw,
        COUNT(CASE WHEN status = 'AVAILABLE' THEN 1 END) AS unallocated_hw
      FROM central_hardware_inventory 
      WHERE status != 'RETIRED';
    `, [{ total_hw: 0, allocated_hw: 0, unallocated_hw: 0 }]);
        const hwStats = hwRes.rows[0] || {};
        // 5. AMC Subscriptions Counts
        const amcRes = await this.runDashboardQuery('dashboard AMC subscription counts', `
      SELECT 
        COUNT(CASE WHEN status = 'ACTIVE' THEN 1 END) AS active_amc,
        COUNT(CASE WHEN status = 'ACTIVE' AND expiry_date <= (CURRENT_DATE + INTERVAL '30 days') THEN 1 END) AS expiring_amc,
        COUNT(CASE WHEN status = 'EXPIRED' OR expiry_date < CURRENT_DATE THEN 1 END) AS expired_amc
      FROM amc_subscriptions;
    `, [{ active_amc: 0, expiring_amc: 0, expired_amc: 0 }]);
        const amcStats = amcRes.rows[0] || {};
        // 6. Global Policy & Version Counts
        const polRes = await this.runDashboardQuery('dashboard global policy counts', `
      SELECT 
        (SELECT COUNT(*) FROM global_rate_policies) AS rate_policies,
        (SELECT COUNT(*) FROM global_fat_snf_adjustment_policies) AS fat_snf_policies,
        (SELECT COUNT(*) FROM global_rate_policy_versions WHERE status = 'PUBLISHED') AS published_rate_versions,
        (SELECT COUNT(*) FROM global_fat_snf_adjustment_policy_versions WHERE status = 'PUBLISHED') AS published_fat_snf_versions;
    `, [{ rate_policies: 0, fat_snf_policies: 0, published_rate_versions: 0, published_fat_snf_versions: 0 }]);
        const polStats = polRes.rows[0] || {};
        // 7. Active Support Sessions Count
        const supRes = await this.runDashboardQuery('dashboard support sessions count', `
      SELECT COUNT(*) AS active_support
      FROM support_diagnostic_sessions
      WHERE is_revoked = FALSE AND expires_at > NOW();
    `, [{ active_support: 0 }]);
        const supStats = supRes.rows[0] || {};
        // 8. Real Platform Alerts
        const alertRes = await this.runDashboardQuery('dashboard alert counts', `
      SELECT 
        COUNT(CASE WHEN status = 'OPEN' THEN 1 END) AS open_alerts,
        COUNT(CASE WHEN status = 'OPEN' AND severity = 'CRITICAL' THEN 1 END) AS critical_alerts
      FROM platform_alerts;
    `, [{ open_alerts: 0, critical_alerts: 0 }]);
        const alStats = alertRes.rows[0] || {};
        const criticalCount = Number(alStats.critical_alerts || 0);
        const openCount = Number(alStats.open_alerts || 0);
        const healthStatus = criticalCount > 0 ? 'degraded' : openCount > 5 ? 'degraded' : 'healthy';
        return {
            totalDairies: Number(dStats.total_dairies || 0),
            activeDairies: Number(dStats.active_dairies || 0),
            suspendedDairies: Number(dStats.suspended_dairies || 0),
            pendingOnboardingDairies: Number(dStats.pending_dairies || 0),
            totalPrimaryAdmins: Number(aStats.total_admins || 0),
            adminsAwaitingActivation: Number(invStats.pending_invites || 0),
            totalRegisteredHardwareUnits: Number(hwStats.total_hw || 0),
            allocatedHardwareUnits: Number(hwStats.allocated_hw || 0),
            unallocatedHardwareUnits: Number(hwStats.unallocated_hw || 0),
            activeAmcSubscriptions: Number(amcStats.active_amc || 0),
            expiringAmcSubscriptions: Number(amcStats.expiring_amc || 0),
            expiredAmcSubscriptions: Number(amcStats.expired_amc || 0),
            globalRatePoliciesCount: Number(polStats.rate_policies || 0),
            globalFatSnfPoliciesCount: Number(polStats.fat_snf_policies || 0),
            publishedRateVersionsCount: Number(polStats.published_rate_versions || 0),
            publishedFatSnfVersionsCount: Number(polStats.published_fat_snf_versions || 0),
            activeSupportSessionsCount: Number(supStats.active_support || 0),
            platformSyncHealthStatus: healthStatus,
            openAlertsCount: openCount,
            criticalAlertsCount: criticalCount,
        };
    }
    async getGlobalAnalytics() {
        // 1. Monthly Onboarding Trend (exclude platform federation org)
        const trendRes = await this.runDashboardQuery('dashboard onboarding trend', `
      SELECT 
        to_char(created_at, 'Mon YYYY') AS month_label,
        to_char(created_at, 'YYYY-MM') AS month_sort,
        COUNT(*) AS new_dairies,
        COUNT(CASE WHEN status = 'ACTIVE' THEN 1 END) AS activated_dairies
      FROM organizations
      WHERE id != '00000000-0000-0000-0000-000000000001'
        AND NOT (UPPER(COALESCE(status, '')) = 'INACTIVE' AND SUBSTRING(UPPER(COALESCE(code, '')) FROM 1 FOR 4) = 'DEL_')
      GROUP BY month_label, month_sort
      ORDER BY month_sort ASC
      LIMIT 12;
    `);
        const monthlyTrend = trendRes.rows.map((r) => ({
            month: r.month_label || 'Current',
            newDairies: Number(r.new_dairies || 0),
            activatedDairies: Number(r.activated_dairies || 0),
        }));
        // 2. Geographic Distribution by State (truthful DB counts; never fabricated defaults)
        const geoRes = await this.runDashboardQuery('dashboard geographic distribution', `
      SELECT 
        COALESCE(NULLIF(TRIM(state), ''), 'UNSPECIFIED') AS state,
        COUNT(*) AS count,
        COUNT(CASE WHEN status = 'ACTIVE' THEN 1 END) AS active_count
      FROM organizations
      WHERE id != '00000000-0000-0000-0000-000000000001'
        AND NOT (UPPER(COALESCE(status, '')) = 'INACTIVE' AND SUBSTRING(UPPER(COALESCE(code, '')) FROM 1 FOR 4) = 'DEL_')
      GROUP BY COALESCE(NULLIF(TRIM(state), ''), 'UNSPECIFIED')
      ORDER BY count DESC;
    `);
        const geoDistribution = geoRes.rows.map((r) => ({
            state: r.state,
            count: Number(r.count || 0),
            activeCount: Number(r.active_count || 0),
        }));
        // 3. Sync Latency Trend (populated from actual stored telemetry when collected; never synthetic numbers)
        const syncLatency = [];
        return {
            monthlyOnboardingTrend: monthlyTrend,
            geographicDistribution: geoDistribution,
            syncLatencyTrend: syncLatency,
        };
    }
    // ============================================================================
    // 2. Platform Audit Logging
    // ============================================================================
    async logAudit(params) {
        try {
            await db.query(`
        INSERT INTO platform_audit_logs (
          id, actor_id, actor_role, actor_name, action,
          entity_type, entity_id, details, ip_address, status, created_at
        ) VALUES (
          gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, NOW()
        );
      `, [
                params.actorId,
                params.actorRole,
                params.actorName || 'Super Administrator',
                params.action,
                params.entityType,
                params.entityId,
                JSON.stringify(params.details || {}),
                params.ipAddress || '127.0.0.1',
                params.status || 'SUCCESS',
            ]);
        }
        catch (err) {
            logger.error({ error: err.message, action: params.action }, 'Failed to record platform audit log');
        }
    }
    async getAuditLogs(params) {
        const limit = Math.min(params?.limit || 50, 100);
        const offset = params?.offset || 0;
        const conditions = [];
        const values = [];
        let idx = 1;
        if (params?.action) {
            conditions.push(`action = $${idx++}`);
            values.push(params.action);
        }
        if (params?.entityType) {
            conditions.push(`entity_type = $${idx++}`);
            values.push(params.entityType);
        }
        if (params?.dairyId) {
            conditions.push(`(entity_id = $${idx} OR details->>'dairyId' = $${idx})`);
            values.push(params.dairyId);
            idx++;
        }
        if (params?.search && params.search.trim()) {
            const term = `%${params.search.trim()}%`;
            conditions.push(`(action ILIKE $${idx} OR COALESCE(actor_name,'') ILIKE $${idx} OR entity_id ILIKE $${idx} OR COALESCE(details->>'dairyName','') ILIKE $${idx})`);
            values.push(term);
            idx++;
        }
        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        values.push(limit, offset);
        const query = `
      SELECT 
        id, actor_id, actor_role, actor_name, action,
        entity_type, entity_id, details, ip_address, status, created_at
      FROM platform_audit_logs
      ${whereClause}
      ORDER BY created_at DESC
      LIMIT $${idx++} OFFSET $${idx++};
    `;
        const res = await db.query(query, values).catch((err) => this.throwDashboardDbError(err, 'platform audit logs'));
        return res.rows.map((r) => ({
            id: r.id,
            timestamp: r.created_at?.toISOString?.() || r.created_at,
            action: r.action,
            actorId: r.actor_id,
            actorName: r.actor_name,
            actorRole: r.actor_role,
            entityType: r.entity_type,
            entityId: r.entity_id,
            details: r.details,
            ipAddress: r.ip_address,
            status: r.status,
        }));
    }
    // ============================================================================
    // 3. Central Hardware Inventory
    // ============================================================================
    async registerHardware(params, actorId) {
        const existing = await db.query('SELECT id, serial_number FROM central_hardware_inventory WHERE serial_number = $1 LIMIT 1;', [params.serialNumber.trim()]).catch(() => ({ rows: [] }));
        if (existing.rows.length > 0) {
            throw new Error(`Device with serial number "${params.serialNumber}" is already registered.`);
        }
        const id = crypto.randomUUID();
        const query = `
      INSERT INTO central_hardware_inventory (
        id, serial_number, device_category, manufacturer, model,
        status, warranty_until, notes, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, 'AVAILABLE', $6, $7, NOW(), NOW())
      RETURNING *;
    `;
        const res = await db.query(query, [
            id,
            params.serialNumber.trim(),
            params.deviceCategory,
            params.manufacturer.trim(),
            params.model.trim(),
            params.warrantyUntil ? new Date(params.warrantyUntil) : null,
            params.notes || null,
        ]);
        await this.logAudit({
            actorId: actorId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'HARDWARE_REGISTERED',
            entityType: 'HARDWARE',
            entityId: id,
            details: { serialNumber: params.serialNumber, category: params.deviceCategory },
        });
        const row = res.rows[0];
        return {
            id: row.id,
            serialNumber: row.serial_number,
            deviceCategory: row.device_category,
            manufacturer: row.manufacturer,
            model: row.model,
            status: row.status,
            assignedDairyId: row.assigned_dairy_id,
            warrantyUntil: row.warranty_until?.toISOString?.() || row.warranty_until,
            notes: row.notes,
            createdAt: row.created_at?.toISOString?.() || row.created_at,
        };
    }
    async listHardware(params) {
        const conditions = [];
        const values = [];
        let idx = 1;
        if (params?.status) {
            conditions.push(`h.status = $${idx++}`);
            values.push(params.status);
        }
        if (params?.category) {
            conditions.push(`h.device_category = $${idx++}`);
            values.push(params.category);
        }
        if (params?.dairyId) {
            conditions.push(`h.assigned_dairy_id = $${idx++}`);
            values.push(params.dairyId);
        }
        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const query = `
      SELECT 
        h.id, h.serial_number, h.device_category, h.manufacturer, h.model,
        h.status, h.assigned_dairy_id, h.assigned_at, h.warranty_until, h.notes,
        h.created_at, h.updated_at,
        o.name AS assigned_dairy_name, o.code AS assigned_dairy_code
      FROM central_hardware_inventory h
      LEFT JOIN organizations o ON o.id = h.assigned_dairy_id
      ${whereClause}
      ORDER BY h.created_at DESC;
    `;
        const res = await db.query(query, values).catch((err) => this.throwDashboardDbError(err, 'central hardware inventory'));
        return res.rows.map((r) => ({
            id: r.id,
            serialNumber: r.serial_number,
            deviceCategory: r.device_category,
            manufacturer: r.manufacturer,
            model: r.model,
            status: r.status,
            assignedDairyId: r.assigned_dairy_id,
            assignedDairyName: r.assigned_dairy_name,
            assignedDairyCode: r.assigned_dairy_code,
            assignedAt: r.assigned_at?.toISOString?.() || r.assigned_at,
            warrantyUntil: r.warranty_until?.toISOString?.() || r.warranty_until,
            notes: r.notes,
            createdAt: r.created_at?.toISOString?.() || r.created_at,
        }));
    }
    async assignHardware(deviceId, dairyId, actorId, notes) {
        // 1. Verify dairy exists and is active
        const dairyRes = await db.query('SELECT id, name, code, status FROM organizations WHERE id = $1 LIMIT 1;', [dairyId]);
        if (dairyRes.rows.length === 0) {
            throw new Error(`Target Dairy with ID "${dairyId}" does not exist.`);
        }
        const dairy = dairyRes.rows[0];
        if (dairy.status !== 'ACTIVE') {
            throw new Error(`Cannot assign hardware to dairy "${dairy.name}" because it is ${dairy.status}.`);
        }
        // 2. Verify device is AVAILABLE
        const devRes = await db.query('SELECT * FROM central_hardware_inventory WHERE id = $1 LIMIT 1;', [deviceId]);
        if (devRes.rows.length === 0) {
            throw new Error(`Device with ID "${deviceId}" not found.`);
        }
        const device = devRes.rows[0];
        if (device.status === 'ASSIGNED') {
            throw new Error(`Device "${device.serial_number}" is already assigned to a dairy.`);
        }
        if (device.status === 'MAINTENANCE' || device.status === 'FAULTY' || device.status === 'RETIRED') {
            throw new Error(`Cannot assign device "${device.serial_number}" while in ${device.status} status.`);
        }
        // 3. Update device status
        await db.query(`
      UPDATE central_hardware_inventory
      SET status = 'ASSIGNED', assigned_dairy_id = $1, assigned_at = NOW(), updated_at = NOW()
      WHERE id = $2;
    `, [dairyId, deviceId]);
        // 4. Record history
        await db.query(`
      INSERT INTO hardware_assignment_history (id, device_id, dairy_id, action, actor_id, notes, created_at)
      VALUES (gen_random_uuid(), $1, $2, 'ASSIGNED', $3, $4, NOW());
    `, [deviceId, dairyId, actorId || null, notes || null]);
        // 5. Audit Log
        await this.logAudit({
            actorId: actorId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'HARDWARE_ASSIGNED',
            entityType: 'HARDWARE',
            entityId: deviceId,
            details: { dairyId, dairyName: dairy.name, serialNumber: device.serial_number },
        });
        return {
            success: true,
            deviceId,
            dairyId,
            status: 'ASSIGNED',
            serialNumber: device.serial_number,
            assignedAt: new Date().toISOString(),
        };
    }
    async unassignHardware(deviceId, actorId, notes) {
        const devRes = await db.query('SELECT * FROM central_hardware_inventory WHERE id = $1 LIMIT 1;', [deviceId]);
        if (devRes.rows.length === 0) {
            throw new Error(`Device with ID "${deviceId}" not found.`);
        }
        const device = devRes.rows[0];
        const prevDairyId = device.assigned_dairy_id;
        await db.query(`
      UPDATE central_hardware_inventory
      SET status = 'AVAILABLE', assigned_dairy_id = NULL, assigned_at = NULL, updated_at = NOW()
      WHERE id = $1;
    `, [deviceId]);
        if (prevDairyId) {
            await db.query(`
        INSERT INTO hardware_assignment_history (id, device_id, dairy_id, action, actor_id, notes, created_at)
        VALUES (gen_random_uuid(), $1, $2, 'UNASSIGNED', $3, $4, NOW());
      `, [deviceId, prevDairyId, actorId || null, notes || null]);
        }
        await this.logAudit({
            actorId: actorId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'HARDWARE_UNASSIGNED',
            entityType: 'HARDWARE',
            entityId: deviceId,
            details: { prevDairyId, serialNumber: device.serial_number },
        });
        return { success: true, deviceId, status: 'AVAILABLE' };
    }
    async updateHardwareStatus(deviceId, status, actorId, notes) {
        const validStatuses = ['AVAILABLE', 'ASSIGNED', 'MAINTENANCE', 'FAULTY', 'RETIRED'];
        if (!validStatuses.includes(status)) {
            throw new Error(`Invalid hardware status "${status}". Allowed: ${validStatuses.join(', ')}`);
        }
        const devRes = await db.query('SELECT * FROM central_hardware_inventory WHERE id = $1 LIMIT 1;', [deviceId]);
        if (devRes.rows.length === 0) {
            throw new Error(`Device with ID "${deviceId}" not found.`);
        }
        const device = devRes.rows[0];
        await db.query(`
      UPDATE central_hardware_inventory
      SET status = $1, updated_at = NOW()
      WHERE id = $2;
    `, [status, deviceId]);
        if (device.assigned_dairy_id) {
            await db.query(`
        INSERT INTO hardware_assignment_history (id, device_id, dairy_id, action, actor_id, notes, created_at)
        VALUES (gen_random_uuid(), $1, $2, 'STATUS_CHANGE', $3, $4, NOW());
      `, [deviceId, device.assigned_dairy_id, actorId || null, notes || `Status changed to ${status}`]);
        }
        await this.logAudit({
            actorId: actorId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'HARDWARE_STATUS_UPDATED',
            entityType: 'HARDWARE',
            entityId: deviceId,
            details: { previousStatus: device.status, newStatus: status },
        });
        return { success: true, deviceId, status };
    }
    // ============================================================================
    // 4. Central AMC & Subscription Management
    // ============================================================================
    async logAmcAudit(params) {
        try {
            await db.query(`INSERT INTO amc_policy_audit_logs (
           subscription_id, plan_id, dairy_id, action, previous_status,
           new_status, policy_snapshot, actor_id, actor_role, reason
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10);`, [
                params.subscriptionId || null,
                params.planId || null,
                params.dairyId || null,
                params.action,
                params.previousStatus || null,
                params.newStatus || null,
                JSON.stringify(params.policySnapshot || {}),
                params.actorId || null,
                params.actorRole || 'SUPER_ADMIN',
                params.reason || null,
            ]);
        }
        catch (err) {
            logger.warn({ err: err?.message }, 'AMC policy audit log insert skipped');
        }
    }
    async listAmcPlans() {
        const fallbackSql = `
      SELECT id, name, duration_months, price_inr, description, is_active, created_at
      FROM amc_plans
      WHERE is_active = TRUE
      ORDER BY price_inr ASC;
    `;
        let res;
        try {
            res = await db.query(`
        SELECT id, name, duration_months, price_inr, description, is_active,
               grace_period_days, renewal_warning_days, collection_expiry_policy, dairy_admin_expiry_policy,
               created_at, updated_at
        FROM amc_plans
        WHERE is_active = TRUE
        ORDER BY price_inr ASC;
      `);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            res = await db.query(fallbackSql);
        }
        return res.rows.map((r) => ({
            id: r.id,
            name: r.name,
            durationMonths: Number(r.duration_months),
            priceInr: Number(r.price_inr),
            description: r.description,
            isActive: r.is_active,
            gracePeriodDays: Number(r.grace_period_days ?? 14),
            renewalWarningDays: Number(r.renewal_warning_days ?? 30),
            collectionExpiryPolicy: r.collection_expiry_policy || 'ALLOW_WITH_WARNING',
            dairyAdminExpiryPolicy: r.dairy_admin_expiry_policy || 'ALLOW_WITH_WARNING',
        }));
    }
    async findAmcPlanByNormalizedName(normalizedName) {
        const res = await db.query(`SELECT id, name, is_active
       FROM amc_plans
       WHERE LOWER(TRIM(CAST(name AS TEXT))) = LOWER($1)
       ORDER BY is_active DESC, created_at ASC
       LIMIT 1;`, [normalizedName]);
        return res.rows[0] || null;
    }
    isAmcPlanUniqueViolation(err) {
        if (!err)
            return false;
        if (err.code === '23505')
            return true;
        const msg = String(err.message || '').toLowerCase();
        return msg.includes('amc_plans_name_key') || (msg.includes('duplicate') && msg.includes('amc_plans'));
    }
    throwAmcPlanNameExistsError(existing) {
        const details = existing
            ? {
                existingPlanId: existing.id,
                existingPlanName: existing.name,
                isActive: Boolean(existing.is_active),
                status: existing.is_active ? 'ACTIVE' : 'INACTIVE',
            }
            : undefined;
        throw new AppError('An AMC plan with this name already exists. Choose another name or inspect the existing plan.', 409, 'AMC_PLAN_NAME_EXISTS', details);
    }
    async createAmcPlan(params, actorId) {
        const normalizedName = String(params.name || '').trim();
        if (!normalizedName) {
            throw new AppError('AMC plan name is required.', 400, 'VALIDATION_ERROR');
        }
        const existing = await this.findAmcPlanByNormalizedName(normalizedName);
        if (existing) {
            this.throwAmcPlanNameExistsError(existing);
        }
        const id = crypto.randomUUID();
        const gracePeriodDays = params.gracePeriodDays ?? 14;
        const renewalWarningDays = params.renewalWarningDays ?? 30;
        const collectionExpiryPolicy = params.collectionExpiryPolicy || 'ALLOW_WITH_WARNING';
        const dairyAdminExpiryPolicy = params.dairyAdminExpiryPolicy || 'ALLOW_WITH_WARNING';
        let res;
        try {
            res = await db.query(`
        INSERT INTO amc_plans (
          id, name, duration_months, price_inr, description, is_active,
          grace_period_days, renewal_warning_days, collection_expiry_policy, dairy_admin_expiry_policy,
          created_at, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, TRUE, $6, $7, $8, $9, NOW(), NOW())
        RETURNING *;
      `, [
                id,
                normalizedName,
                params.durationMonths,
                params.priceInr,
                params.description || null,
                gracePeriodDays,
                renewalWarningDays,
                collectionExpiryPolicy,
                dairyAdminExpiryPolicy,
            ]);
        }
        catch (err) {
            if (this.isAmcPlanUniqueViolation(err)) {
                const conflicted = await this.findAmcPlanByNormalizedName(normalizedName).catch(() => null);
                this.throwAmcPlanNameExistsError(conflicted);
            }
            if (!isMissingSchemaError(err))
                throw err;
            try {
                res = await db.query(`
          INSERT INTO amc_plans (
            id, name, duration_months, price_inr, description, is_active, created_at
          )
          VALUES ($1, $2, $3, $4, $5, TRUE, NOW())
          RETURNING *;
        `, [
                    id,
                    normalizedName,
                    params.durationMonths,
                    params.priceInr,
                    params.description || null,
                ]);
            }
            catch (fallbackErr) {
                if (this.isAmcPlanUniqueViolation(fallbackErr)) {
                    const conflicted = await this.findAmcPlanByNormalizedName(normalizedName).catch(() => null);
                    this.throwAmcPlanNameExistsError(conflicted);
                }
                throw fallbackErr;
            }
        }
        await this.logAudit({
            actorId: actorId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'AMC_PLAN_CREATED',
            entityType: 'AMC_PLAN',
            entityId: id,
            details: {
                name: normalizedName,
                price: params.priceInr,
                duration: params.durationMonths,
                gracePeriodDays,
                renewalWarningDays,
                collectionExpiryPolicy,
                dairyAdminExpiryPolicy,
            },
        });
        await this.logAmcAudit({
            planId: id,
            action: 'AMC_PLAN_CREATED',
            newStatus: 'ACTIVE',
            policySnapshot: { gracePeriodDays, renewalWarningDays, collectionExpiryPolicy, dairyAdminExpiryPolicy },
            actorId,
        });
        const row = res.rows[0];
        return {
            id: row.id,
            name: row.name,
            durationMonths: Number(row.duration_months),
            priceInr: Number(row.price_inr),
            description: row.description,
            isActive: row.is_active,
            gracePeriodDays: Number(row.grace_period_days ?? gracePeriodDays),
            renewalWarningDays: Number(row.renewal_warning_days ?? renewalWarningDays),
            collectionExpiryPolicy: row.collection_expiry_policy || collectionExpiryPolicy,
            dairyAdminExpiryPolicy: row.dairy_admin_expiry_policy || dairyAdminExpiryPolicy,
            createdAt: row.created_at?.toISOString?.() || row.created_at,
        };
    }
    async updateAmcPlanPolicy(planId, policy, actorId) {
        const res = await db.query(`UPDATE amc_plans
       SET grace_period_days = COALESCE($1, grace_period_days),
           renewal_warning_days = COALESCE($2, renewal_warning_days),
           collection_expiry_policy = COALESCE($3, collection_expiry_policy),
           dairy_admin_expiry_policy = COALESCE($4, dairy_admin_expiry_policy),
           updated_at = NOW()
       WHERE id = $5
       RETURNING *;`, [
            policy.gracePeriodDays ?? null,
            policy.renewalWarningDays ?? null,
            policy.collectionExpiryPolicy || null,
            policy.dairyAdminExpiryPolicy || null,
            planId,
        ]);
        if (res.rows.length === 0) {
            throw new AppError(`AMC plan "${planId}" not found.`, 404, 'AMC_PLAN_NOT_FOUND');
        }
        const r = res.rows[0];
        await this.logAmcAudit({
            planId,
            action: 'AMC_PLAN_POLICY_UPDATED',
            policySnapshot: {
                gracePeriodDays: Number(r.grace_period_days),
                renewalWarningDays: Number(r.renewal_warning_days),
                collectionExpiryPolicy: r.collection_expiry_policy,
                dairyAdminExpiryPolicy: r.dairy_admin_expiry_policy,
            },
            actorId,
            reason: policy.reason || 'Updated plan expiry policy',
        });
        return {
            id: r.id,
            name: r.name,
            durationMonths: Number(r.duration_months),
            priceInr: Number(r.price_inr),
            description: r.description,
            isActive: r.is_active,
            gracePeriodDays: Number(r.grace_period_days ?? 14),
            renewalWarningDays: Number(r.renewal_warning_days ?? 30),
            collectionExpiryPolicy: r.collection_expiry_policy || 'ALLOW_WITH_WARNING',
            dairyAdminExpiryPolicy: r.dairy_admin_expiry_policy || 'ALLOW_WITH_WARNING',
        };
    }
    async listAmcSubscriptions(dairyId) {
        const conditions = [];
        const values = [];
        let idx = 1;
        if (dairyId) {
            conditions.push(`s.dairy_id = $${idx++}`);
            values.push(dairyId);
        }
        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const query = `
      SELECT 
        s.id, s.dairy_id, s.plan_id, s.start_date, s.expiry_date,
        s.status, s.payment_status, s.razorpay_order_id, s.razorpay_payment_id,
        s.amount_paid, s.activated_at, s.created_at,
        s.grace_period_days, s.renewal_warning_days,
        s.collection_expiry_policy, s.dairy_admin_expiry_policy,
        s.suspended_at, s.suspended_reason, s.closed_at, s.closure_reason, s.notes,
        p.name AS plan_name, p.duration_months, p.price_inr AS plan_price,
        p.grace_period_days AS plan_grace_period_days,
        p.renewal_warning_days AS plan_renewal_warning_days,
        p.collection_expiry_policy AS plan_collection_expiry_policy,
        p.dairy_admin_expiry_policy AS plan_dairy_admin_expiry_policy,
        o.name AS dairy_name, o.code AS dairy_code,
        o.status AS org_status, o.timezone AS org_timezone
      FROM amc_subscriptions s
      JOIN amc_plans p ON p.id = s.plan_id
      JOIN organizations o ON o.id = s.dairy_id
      ${whereClause}
      ORDER BY s.expiry_date DESC;
    `;
        const fallbackQuery = `
      SELECT 
        s.id, s.dairy_id, s.plan_id, s.start_date, s.expiry_date,
        s.status, s.payment_status, s.razorpay_order_id, s.razorpay_payment_id,
        s.amount_paid, s.activated_at, s.created_at,
        p.name AS plan_name, p.duration_months, p.price_inr AS plan_price,
        o.name AS dairy_name, o.code AS dairy_code,
        o.status AS org_status
      FROM amc_subscriptions s
      JOIN amc_plans p ON p.id = s.plan_id
      JOIN organizations o ON o.id = s.dairy_id
      ${whereClause}
      ORDER BY s.expiry_date DESC;
    `;
        let res;
        try {
            res = await db.query(query, values);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            res = await db.query(fallbackQuery, values);
        }
        return res.rows.map((r) => {
            const entitlement = amcEntitlementService.computeEntitlementFromRow({
                dairyId: r.dairy_id,
                orgStatus: r.org_status,
                timezone: r.org_timezone,
                subscriptionRow: r,
            });
            const resolvedAmount = Number(r.amount_paid || r.plan_price || 0);
            return {
                id: r.id,
                dairyId: r.dairy_id,
                dairyName: r.dairy_name,
                dairyCode: r.dairy_code,
                planId: r.plan_id,
                planName: r.plan_name,
                durationMonths: Number(r.duration_months),
                amount: resolvedAmount,
                amountPaid: resolvedAmount,
                startDate: entitlement.startDate || r.start_date?.toISOString?.().slice(0, 10) || r.start_date,
                expiryDate: entitlement.expiryDate || r.expiry_date?.toISOString?.().slice(0, 10) || r.expiry_date,
                graceUntilDate: entitlement.graceUntilDate,
                daysRemaining: entitlement.daysRemaining,
                daysInGraceRemaining: entitlement.daysInGraceRemaining,
                status: entitlement.amcStatus,
                rawStatus: r.status,
                paymentStatus: r.payment_status,
                razorpayOrderId: r.razorpay_order_id,
                razorpayPaymentId: r.razorpay_payment_id,
                activatedAt: r.activated_at?.toISOString?.() || r.activated_at,
                suspendedAt: r.suspended_at?.toISOString?.() || null,
                suspendedReason: r.suspended_reason || null,
                closedAt: r.closed_at?.toISOString?.() || null,
                closureReason: r.closure_reason || null,
                policy: entitlement.policy,
                collectionAccess: entitlement.collectionAccess,
                dairyAdminAccess: entitlement.dairyAdminAccess,
                warningBanner: entitlement.warningBanner,
            };
        });
    }
    async createAmcSubscription(params, actorId) {
        const planRes = await db.query('SELECT * FROM amc_plans WHERE id = $1 LIMIT 1;', [params.planId]);
        if (planRes.rows.length === 0) {
            throw new Error(`AMC plan "${params.planId}" not found.`);
        }
        const plan = planRes.rows[0];
        const dairyRes = await db.query('SELECT id, name, code, status FROM organizations WHERE id = $1 LIMIT 1;', [params.dairyId]);
        if (dairyRes.rows.length === 0) {
            throw new Error(`Dairy "${params.dairyId}" not found.`);
        }
        const dairy = dairyRes.rows[0];
        const startDate = params.startDate ? new Date(params.startDate) : new Date();
        const expiryDate = new Date(startDate);
        expiryDate.setMonth(expiryDate.getMonth() + plan.duration_months);
        const subId = crypto.randomUUID();
        const razorpayOrderId = `order_amc_${crypto.randomBytes(8).toString('hex')}`;
        const graceDays = params.gracePeriodDays ?? plan.grace_period_days ?? 14;
        const warnDays = params.renewalWarningDays ?? plan.renewal_warning_days ?? 30;
        const collPolicy = params.collectionExpiryPolicy || plan.collection_expiry_policy || 'ALLOW_WITH_WARNING';
        const adminPolicy = params.dairyAdminExpiryPolicy || plan.dairy_admin_expiry_policy || 'ALLOW_WITH_WARNING';
        const shouldActivate = params.activateImmediately === true;
        const subStatus = shouldActivate ? 'ACTIVE' : 'PENDING_PAYMENT';
        const paymentStatus = shouldActivate ? 'PAID' : 'UNPAID';
        const paymentRef = shouldActivate
            ? (params.paymentReference?.trim() || `MANUAL_SA_${crypto.randomBytes(4).toString('hex').toUpperCase()}`)
            : null;
        try {
            await db.query(`
        INSERT INTO amc_subscriptions (
          id, dairy_id, plan_id, start_date, expiry_date,
          status, payment_status, razorpay_order_id, razorpay_payment_id, amount_paid,
          activated_at, grace_period_days, renewal_warning_days, collection_expiry_policy, dairy_admin_expiry_policy,
          notes, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW(), NOW());
      `, [
                subId,
                params.dairyId,
                params.planId,
                startDate.toISOString().slice(0, 10),
                expiryDate.toISOString().slice(0, 10),
                subStatus,
                paymentStatus,
                razorpayOrderId,
                paymentRef,
                plan.price_inr,
                shouldActivate ? new Date().toISOString() : null,
                graceDays,
                warnDays,
                collPolicy,
                adminPolicy,
                params.activationNotes?.trim() || null,
            ]);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            await db.query(`
        INSERT INTO amc_subscriptions (
          id, dairy_id, plan_id, start_date, expiry_date,
          status, payment_status, razorpay_order_id, razorpay_payment_id, amount_paid,
          activated_at, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW());
      `, [
                subId,
                params.dairyId,
                params.planId,
                startDate.toISOString().slice(0, 10),
                expiryDate.toISOString().slice(0, 10),
                subStatus,
                paymentStatus,
                razorpayOrderId,
                paymentRef,
                plan.price_inr,
                shouldActivate ? new Date().toISOString() : null,
            ]);
        }
        await this.logAudit({
            actorId: actorId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: shouldActivate ? 'AMC_SUBSCRIPTION_ACTIVATED' : 'AMC_SUBSCRIPTION_CREATED',
            entityType: 'AMC_SUBSCRIPTION',
            entityId: subId,
            details: {
                dairyName: dairy.name,
                planName: plan.name,
                amount: plan.price_inr,
                status: subStatus,
                paymentStatus,
                paymentRef,
                graceDays,
                collPolicy,
                adminPolicy,
            },
        });
        await this.logAmcAudit({
            subscriptionId: subId,
            planId: params.planId,
            dairyId: params.dairyId,
            action: shouldActivate ? 'AMC_SUBSCRIPTION_ACTIVATED' : 'AMC_SUBSCRIPTION_CREATED',
            newStatus: subStatus,
            policySnapshot: { gracePeriodDays: graceDays, renewalWarningDays: warnDays, collectionExpiryPolicy: collPolicy, dairyAdminExpiryPolicy: adminPolicy },
            actorId,
            reason: params.activationNotes?.trim() || (shouldActivate ? 'Assigned and activated directly by Super Admin' : undefined),
        });
        return {
            id: subId,
            dairyId: params.dairyId,
            dairyName: dairy.name,
            planId: params.planId,
            planName: plan.name,
            amount: Number(plan.price_inr),
            amountPaid: Number(plan.price_inr),
            currency: 'INR',
            razorpayOrderId,
            razorpayPaymentId: paymentRef,
            status: subStatus,
            paymentStatus,
            startDate: startDate.toISOString().slice(0, 10),
            expiryDate: expiryDate.toISOString().slice(0, 10),
            activatedAt: shouldActivate ? new Date().toISOString() : null,
            policy: {
                gracePeriodDays: graceDays,
                renewalWarningDays: warnDays,
                collectionExpiryPolicy: collPolicy,
                dairyAdminExpiryPolicy: adminPolicy,
            },
        };
    }
    async activateAmcSubscriptionManually(subscriptionId, params, actorId) {
        const priorRes = await db.query('SELECT * FROM amc_subscriptions WHERE id = $1 LIMIT 1;', [subscriptionId]);
        if (priorRes.rows.length === 0) {
            throw new AppError(`AMC subscription "${subscriptionId}" not found.`, 404, 'AMC_SUBSCRIPTION_NOT_FOUND');
        }
        const prior = priorRes.rows[0];
        const paymentRef = params.paymentReference?.trim() ||
            prior.razorpay_payment_id ||
            `MANUAL_SA_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        try {
            await db.query(`UPDATE amc_subscriptions
         SET status = 'ACTIVE',
             payment_status = 'PAID',
             razorpay_payment_id = $1,
             activated_at = COALESCE(activated_at, NOW()),
             start_date = COALESCE($2::date, start_date),
             expiry_date = COALESCE($3::date, expiry_date),
             suspended_at = NULL,
             suspended_reason = NULL,
             closed_at = NULL,
             closure_reason = NULL,
             notes = COALESCE($4, notes),
             updated_at = NOW()
         WHERE id = $5;`, [
                paymentRef,
                params.startDate || null,
                params.expiryDate || null,
                params.reason?.trim() || null,
                subscriptionId,
            ]);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            await db.query(`UPDATE amc_subscriptions
         SET status = 'ACTIVE',
             payment_status = 'PAID',
             razorpay_payment_id = $1,
             activated_at = COALESCE(activated_at, NOW()),
             start_date = COALESCE($2::date, start_date),
             expiry_date = COALESCE($3::date, expiry_date),
             updated_at = NOW()
         WHERE id = $4;`, [paymentRef, params.startDate || null, params.expiryDate || null, subscriptionId]);
        }
        await this.logAudit({
            actorId: actorId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'AMC_SUBSCRIPTION_ACTIVATED',
            entityType: 'AMC_SUBSCRIPTION',
            entityId: subscriptionId,
            details: { dairyId: prior.dairy_id, paymentRef, reason: params.reason || 'Manual Super Admin activation' },
        });
        await this.logAmcAudit({
            subscriptionId,
            planId: prior.plan_id,
            dairyId: prior.dairy_id,
            action: 'AMC_SUBSCRIPTION_ACTIVATED',
            previousStatus: prior.status,
            newStatus: 'ACTIVE',
            actorId,
            reason: params.reason?.trim() || `Manually activated by Super Admin (${paymentRef})`,
        });
        const list = await this.listAmcSubscriptions(prior.dairy_id);
        return list.find((s) => s.id === subscriptionId);
    }
    async verifyAmcPayment(subscriptionId, razorpayPaymentId, razorpaySignature, actorId) {
        if (!razorpayPaymentId?.trim() || !razorpaySignature?.trim()) {
            throw new AppError('razorpayPaymentId and razorpaySignature are required to verify AMC payment.', 400, 'RAZORPAY_PAYMENT_PARAMS_REQUIRED');
        }
        const subRes = await db.query('SELECT * FROM amc_subscriptions WHERE id = $1 LIMIT 1;', [subscriptionId]);
        if (subRes.rows.length === 0) {
            throw new AppError(`AMC subscription "${subscriptionId}" not found.`, 404, 'AMC_SUBSCRIPTION_NOT_FOUND');
        }
        const sub = subRes.rows[0];
        const keySecret = process.env['RAZORPAY_KEY_SECRET']?.trim();
        const allowMockPayments = process.env['NODE_ENV'] === 'test' && process.env['ALLOW_TEST_MOCK_PAYMENTS'] === 'true';
        if (!keySecret && !allowMockPayments) {
            throw new AppError('RAZORPAY_KEY_SECRET must be configured to verify AMC subscription payments.', 503, 'RAZORPAY_CONFIG_MISSING');
        }
        if (keySecret) {
            if (!sub.razorpay_order_id) {
                throw new AppError('AMC subscription is missing an authoritative razorpay_order_id for HMAC verification.', 400, 'RAZORPAY_ORDER_MISSING');
            }
            const expectedSignature = crypto
                .createHmac('sha256', keySecret)
                .update(`${sub.razorpay_order_id}|${razorpayPaymentId.trim()}`)
                .digest('hex');
            const expectedBuf = Buffer.from(expectedSignature, 'utf8');
            const suppliedBuf = Buffer.from(razorpaySignature.trim(), 'utf8');
            if (expectedBuf.length !== suppliedBuf.length || !crypto.timingSafeEqual(expectedBuf, suppliedBuf)) {
                throw new AppError('Razorpay signature verification failed. Payment cannot be verified.', 400, 'RAZORPAY_SIGNATURE_INVALID');
            }
        }
        await db.query(`
      UPDATE amc_subscriptions
      SET status = 'ACTIVE',
          payment_status = 'PAID',
          razorpay_payment_id = $1,
          activated_at = NOW(),
          suspended_at = NULL,
          suspended_reason = NULL,
          updated_at = NOW()
      WHERE id = $2;
    `, [razorpayPaymentId.trim(), subscriptionId]);
        await this.logAudit({
            actorId: actorId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'AMC_PAYMENT_VERIFIED',
            entityType: 'AMC_SUBSCRIPTION',
            entityId: subscriptionId,
            details: { razorpayPaymentId, status: 'ACTIVE' },
        });
        await this.logAmcAudit({
            subscriptionId,
            planId: sub.plan_id,
            dairyId: sub.dairy_id,
            action: 'AMC_PAYMENT_VERIFIED',
            previousStatus: sub.status,
            newStatus: 'ACTIVE',
            actorId,
            reason: `Payment verified (${razorpayPaymentId.trim()})`,
        });
        return {
            success: true,
            subscriptionId,
            status: 'ACTIVE',
            paymentStatus: 'PAID',
            razorpayPaymentId,
            activatedAt: new Date().toISOString(),
        };
    }
    async updateAmcSubscriptionPolicy(subscriptionId, params, actorId) {
        const priorRes = await db.query('SELECT * FROM amc_subscriptions WHERE id = $1 LIMIT 1;', [subscriptionId]);
        if (priorRes.rows.length === 0) {
            throw new AppError(`AMC subscription "${subscriptionId}" not found.`, 404, 'AMC_SUBSCRIPTION_NOT_FOUND');
        }
        const prior = priorRes.rows[0];
        const upd = await db.query(`UPDATE amc_subscriptions
       SET grace_period_days = COALESCE($1, grace_period_days),
           renewal_warning_days = COALESCE($2, renewal_warning_days),
           collection_expiry_policy = COALESCE($3, collection_expiry_policy),
           dairy_admin_expiry_policy = COALESCE($4, dairy_admin_expiry_policy),
           expiry_date = COALESCE($5::date, expiry_date),
           updated_at = NOW()
       WHERE id = $6
       RETURNING *;`, [
            params.gracePeriodDays ?? null,
            params.renewalWarningDays ?? null,
            params.collectionExpiryPolicy || null,
            params.dairyAdminExpiryPolicy || null,
            params.expiryDate || null,
            subscriptionId,
        ]);
        const updated = upd.rows[0];
        await this.logAmcAudit({
            subscriptionId,
            planId: updated.plan_id,
            dairyId: updated.dairy_id,
            action: 'AMC_SUBSCRIPTION_POLICY_UPDATED',
            previousStatus: prior.status,
            newStatus: updated.status,
            policySnapshot: {
                gracePeriodDays: updated.grace_period_days,
                renewalWarningDays: updated.renewal_warning_days,
                collectionExpiryPolicy: updated.collection_expiry_policy,
                dairyAdminExpiryPolicy: updated.dairy_admin_expiry_policy,
                expiryDate: updated.expiry_date,
            },
            actorId,
            reason: params.reason || 'Updated AMC subscription grace/expiry policy',
        });
        const list = await this.listAmcSubscriptions(updated.dairy_id);
        return list.find((s) => s.id === subscriptionId) || updated;
    }
    async suspendAmcSubscription(subscriptionId, reason, actorId) {
        const priorRes = await db.query('SELECT * FROM amc_subscriptions WHERE id = $1 LIMIT 1;', [subscriptionId]);
        if (priorRes.rows.length === 0) {
            throw new AppError(`AMC subscription "${subscriptionId}" not found.`, 404, 'AMC_SUBSCRIPTION_NOT_FOUND');
        }
        const prior = priorRes.rows[0];
        await db.query(`UPDATE amc_subscriptions
       SET status = 'SUSPENDED',
           suspended_at = NOW(),
           suspended_reason = $1,
           suspended_by = $2,
           updated_at = NOW()
       WHERE id = $3;`, [reason, actorId || null, subscriptionId]);
        await this.logAmcAudit({
            subscriptionId,
            planId: prior.plan_id,
            dairyId: prior.dairy_id,
            action: 'AMC_SUBSCRIPTION_SUSPENDED',
            previousStatus: prior.status,
            newStatus: 'SUSPENDED',
            actorId,
            reason,
        });
        const list = await this.listAmcSubscriptions(prior.dairy_id);
        return list.find((s) => s.id === subscriptionId);
    }
    async reactivateAmcSubscription(subscriptionId, params, actorId) {
        const priorRes = await db.query('SELECT * FROM amc_subscriptions WHERE id = $1 LIMIT 1;', [subscriptionId]);
        if (priorRes.rows.length === 0) {
            throw new AppError(`AMC subscription "${subscriptionId}" not found.`, 404, 'AMC_SUBSCRIPTION_NOT_FOUND');
        }
        const prior = priorRes.rows[0];
        await db.query(`UPDATE amc_subscriptions
       SET status = 'ACTIVE',
           suspended_at = NULL,
           suspended_reason = NULL,
           expiry_date = COALESCE($1::date, expiry_date),
           updated_at = NOW()
       WHERE id = $2;`, [params.extendExpiryDate || null, subscriptionId]);
        await this.logAmcAudit({
            subscriptionId,
            planId: prior.plan_id,
            dairyId: prior.dairy_id,
            action: 'AMC_SUBSCRIPTION_REACTIVATED',
            previousStatus: prior.status,
            newStatus: 'ACTIVE',
            actorId,
            reason: params.reason || 'Subscription reactivated by Super Admin',
        });
        const list = await this.listAmcSubscriptions(prior.dairy_id);
        return list.find((s) => s.id === subscriptionId);
    }
    async closeAmcSubscription(subscriptionId, reason, actorId) {
        const priorRes = await db.query('SELECT * FROM amc_subscriptions WHERE id = $1 LIMIT 1;', [subscriptionId]);
        if (priorRes.rows.length === 0) {
            throw new AppError(`AMC subscription "${subscriptionId}" not found.`, 404, 'AMC_SUBSCRIPTION_NOT_FOUND');
        }
        const prior = priorRes.rows[0];
        await db.query(`UPDATE amc_subscriptions
       SET status = 'CANCELLED',
           closed_at = NOW(),
           closed_by = $1,
           closure_reason = $2,
           updated_at = NOW()
       WHERE id = $3;`, [actorId || null, reason, subscriptionId]);
        await this.logAmcAudit({
            subscriptionId,
            planId: prior.plan_id,
            dairyId: prior.dairy_id,
            action: 'AMC_SUBSCRIPTION_CLOSED',
            previousStatus: prior.status,
            newStatus: 'CANCELLED',
            actorId,
            reason,
        });
        const list = await this.listAmcSubscriptions(prior.dairy_id);
        return list.find((s) => s.id === subscriptionId);
    }
    async listAmcAuditLogs(dairyId) {
        const params = [];
        let whereClause = '';
        if (dairyId) {
            params.push(dairyId);
            whereClause = `WHERE a.dairy_id = $1`;
        }
        let res;
        try {
            res = await db.query(`SELECT a.*, o.name AS dairy_name, o.code AS dairy_code
         FROM amc_policy_audit_logs a
         LEFT JOIN organizations o ON o.id = a.dairy_id
         ${whereClause}
         ORDER BY a.created_at DESC
         LIMIT 200;`, params);
        }
        catch (err) {
            if (isMissingSchemaError(err))
                return [];
            throw err;
        }
        return res.rows.map((r) => ({
            id: r.id,
            subscriptionId: r.subscription_id,
            planId: r.plan_id,
            dairyId: r.dairy_id,
            dairyName: r.dairy_name || null,
            dairyCode: r.dairy_code || null,
            action: r.action,
            previousStatus: r.previous_status,
            newStatus: r.new_status,
            policySnapshot: r.policy_snapshot || {},
            actorId: r.actor_id,
            actorRole: r.actor_role,
            reason: r.reason,
            createdAt: r.created_at?.toISOString?.() || r.created_at,
        }));
    }
    // ============================================================================
    // 5. Platform Alerts
    // ============================================================================
    async listAlerts(params) {
        const conditions = [];
        const values = [];
        let idx = 1;
        if (params?.status) {
            conditions.push(`a.status = $${idx++}`);
            values.push(params.status.toUpperCase());
        }
        if (params?.severity) {
            conditions.push(`a.severity = $${idx++}`);
            values.push(params.severity.toUpperCase());
        }
        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const query = `
      SELECT 
        a.id, a.severity, a.title, a.description, a.source,
        a.dairy_id, a.status, a.acknowledged_at, a.resolved_at, a.created_at,
        o.name AS dairy_name, o.code AS dairy_code
      FROM platform_alerts a
      LEFT JOIN organizations o ON o.id = a.dairy_id
      ${whereClause}
      ORDER BY a.created_at DESC;
    `;
        const res = await db.query(query, values).catch((err) => this.throwDashboardDbError(err, 'platform alerts'));
        return res.rows.map((r) => ({
            id: r.id,
            severity: r.severity.toLowerCase(),
            title: r.title,
            description: r.description,
            source: r.source,
            dairyId: r.dairy_id,
            dairyName: r.dairy_name,
            dairyCode: r.dairy_code,
            status: r.status.toLowerCase(),
            acknowledgedAt: r.acknowledged_at?.toISOString?.() || r.acknowledged_at,
            resolvedAt: r.resolved_at?.toISOString?.() || r.resolved_at,
            createdAt: r.created_at?.toISOString?.() || r.created_at,
        }));
    }
    async acknowledgeAlert(alertId, actorId) {
        const res = await db.query(`
      UPDATE platform_alerts
      SET status = 'ACKNOWLEDGED', acknowledged_at = NOW(), acknowledged_by = $1
      WHERE id = $2
      RETURNING id;
    `, [actorId || null, alertId]);
        if (res.rowCount === 0) {
            throw new AppError(`Alert "${alertId}" not found.`, 404, 'ALERT_NOT_FOUND');
        }
        await this.logAudit({
            actorId: actorId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'ALERT_ACKNOWLEDGED',
            entityType: 'PLATFORM_ALERT',
            entityId: alertId,
            details: {},
        });
        superAdminRealtimePublisher.broadcast({
            eventType: 'ALERT_ACKNOWLEDGED',
            entityId: alertId,
            payload: { alertId, status: 'acknowledged' },
        });
        return { success: true, alertId, status: 'acknowledged' };
    }
    async resolveAlert(alertId, actorId, resolutionNotes) {
        const res = await db.query(`
      UPDATE platform_alerts
      SET status = 'RESOLVED', resolved_at = NOW(), resolved_by = $1
      WHERE id = $2
      RETURNING id;
    `, [actorId || null, alertId]);
        if (res.rowCount === 0) {
            throw new AppError(`Alert "${alertId}" not found.`, 404, 'ALERT_NOT_FOUND');
        }
        await this.logAudit({
            actorId: actorId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'ALERT_RESOLVED',
            entityType: 'PLATFORM_ALERT',
            entityId: alertId,
            details: { resolutionNotes: resolutionNotes || null },
        });
        superAdminRealtimePublisher.broadcast({
            eventType: 'ALERT_RESOLVED',
            entityId: alertId,
            payload: { alertId, status: 'resolved', resolutionNotes: resolutionNotes || null },
        });
        return { success: true, alertId, status: 'resolved', resolutionNotes: resolutionNotes || null };
    }
    // ============================================================================
    // 6. Dairy Bank Details (Encrypted for Bulk Payout Preparation)
    // ============================================================================
    async saveDairyBankDetails(params, actorId) {
        const cleanAccount = params.accountNumber.replace(/\D/g, '');
        if (cleanAccount.length < 8) {
            throw new Error('Invalid bank account number: must be at least 8 digits.');
        }
        const encryptedAccount = CredentialEncryption.encrypt(cleanAccount);
        const maskedAccount = `XXXX-XXXX-${cleanAccount.slice(-4)}`;
        await db.query(`
      INSERT INTO dairy_bank_details (
        id, organization_id, bank_name, account_number_encrypted, account_number_masked,
        ifsc_code, account_holder_name, is_verified, created_at, updated_at
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4, $5, $6, TRUE, NOW(), NOW()
      )
      ON CONFLICT (organization_id) DO UPDATE SET
        bank_name = EXCLUDED.bank_name,
        account_number_encrypted = EXCLUDED.account_number_encrypted,
        account_number_masked = EXCLUDED.account_number_masked,
        ifsc_code = EXCLUDED.ifsc_code,
        account_holder_name = EXCLUDED.account_holder_name,
        updated_at = NOW();
    `, [
            params.organizationId,
            params.bankName.trim(),
            encryptedAccount,
            maskedAccount,
            params.ifscCode.trim().toUpperCase(),
            params.accountHolderName.trim(),
        ]);
        await this.logAudit({
            actorId: actorId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'DAIRY_BANK_DETAILS_SAVED',
            entityType: 'DAIRY',
            entityId: params.organizationId,
            details: { bankName: params.bankName, maskedAccount, ifscCode: params.ifscCode },
        });
        return {
            organizationId: params.organizationId,
            bankName: params.bankName,
            maskedAccountNumber: maskedAccount,
            ifscCode: params.ifscCode,
            accountHolderName: params.accountHolderName,
            isVerified: true,
        };
    }
    async getDairyBankDetails(organizationId) {
        const res = await db.query(`
      SELECT organization_id, bank_name, account_number_masked, ifsc_code, account_holder_name, is_verified, updated_at
      FROM dairy_bank_details
      WHERE organization_id = $1 LIMIT 1;
    `, [organizationId]).catch(() => ({ rows: [] }));
        if (res.rows.length === 0)
            return null;
        const r = res.rows[0];
        return {
            organizationId: r.organization_id,
            bankName: r.bank_name,
            maskedAccountNumber: r.account_number_masked,
            ifscCode: r.ifsc_code,
            accountHolderName: r.account_holder_name,
            isVerified: r.is_verified,
            updatedAt: r.updated_at,
        };
    }
    // ============================================================================
    // 7. Dairy Admins Directory (Super Admin View)
    // ============================================================================
    async getAllDairyAdmins(params) {
        const conditions = ["(u.role = 'DAIRY_ADMIN' OR u.user_role = 'DAIRY_ADMIN' OR u.role = 'PRIMARY_DAIRY_ADMIN' OR u.user_role = 'PRIMARY_DAIRY_ADMIN')"];
        const values = [];
        let idx = 1;
        if (params?.dairyId) {
            conditions.push(`u.organization_id = $${idx++}`);
            values.push(params.dairyId);
        }
        if (params?.status) {
            conditions.push(`LOWER(u.status) = LOWER($${idx++})`);
            values.push(params.status);
        }
        if (params?.search) {
            conditions.push(`(u.full_name ILIKE $${idx} OR u.email ILIKE $${idx} OR u.mobile_number ILIKE $${idx} OR o.name ILIKE $${idx})`);
            values.push(`%${params.search}%`);
            idx++;
        }
        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const res = await this.queryUsersWithOptionalLastLogin((includeLastLogin) => `
      SELECT 
        u.id, u.organization_id, u.full_name, u.email, COALESCE(u.mobile_number, u.phone_number) AS mobile,
        u.status, u.created_at, u.activated_at, ${includeLastLogin ? 'u.last_login_at' : 'NULL::timestamptz AS last_login_at'},
        o.name AS dairy_name, o.code AS dairy_code,
        i.created_at AS invitation_sent_at, i.expires_at AS invitation_expires_at,
        i.delivery_provider AS invitation_channel
      FROM users u
      LEFT JOIN organizations o ON o.id = u.organization_id
      LEFT JOIN dairy_admin_invitations i ON i.id = (
        SELECT inv.id 
        FROM dairy_admin_invitations inv 
        WHERE inv.admin_id = u.id OR inv.dairy_id = u.organization_id 
        ORDER BY inv.created_at DESC 
        LIMIT 1
      )
      ${whereClause}
      ORDER BY u.created_at DESC;
    `, values);
        return res.rows.map((r) => {
            const isActive = (r.status || '').toUpperCase() === 'ACTIVE';
            return {
                id: r.id,
                dairyId: r.organization_id || '',
                dairyName: r.dairy_name ?? null,
                dairyCode: r.dairy_code ?? null,
                fullName: r.full_name,
                mobile: r.mobile || '',
                email: r.email || undefined,
                status: isActive ? 'active' : 'pending_verification',
                verificationStatus: isActive ? 'verified' : 'unverified',
                createdAt: r.created_at?.toISOString?.() || r.created_at,
                activatedAt: r.activated_at?.toISOString?.() || r.activated_at,
                lastLoginAt: r.last_login_at?.toISOString?.() || r.last_login_at,
                invitationSentAt: r.invitation_sent_at?.toISOString?.() || r.invitation_sent_at,
                invitationExpiresAt: r.invitation_expires_at?.toISOString?.() || r.invitation_expires_at,
                invitationChannel: r.invitation_channel ?? null,
            };
        });
    }
    // ============================================================================
    // 8. System & Infrastructure Health
    // ============================================================================
    async getSystemHealth() {
        let dbConnected = true;
        let dbLatency = null;
        try {
            const qStart = Date.now();
            await db.query('SELECT 1;');
            dbLatency = Date.now() - qStart;
        }
        catch {
            dbConnected = false;
        }
        const dStats = dbConnected
            ? await db.query("SELECT COUNT(*) AS total FROM organizations WHERE status = 'ACTIVE' AND id != '00000000-0000-0000-0000-000000000001';").catch(() => ({ rows: [{ total: 0 }] }))
            : { rows: [{ total: 0 }] };
        const activeCount = Number(dStats.rows[0]?.total || 0);
        const hwStats = dbConnected
            ? await db.query(`SELECT
             COUNT(*) AS total_hw,
             COUNT(CASE WHEN status = 'ASSIGNED' THEN 1 END) AS assigned_hw,
             COUNT(CASE WHEN status IN ('AVAILABLE', 'MAINTENANCE') THEN 1 END) AS unassigned_or_maint,
             COUNT(CASE WHEN status = 'ASSIGNED' AND device_category = 'ANALYZER' THEN 1 END) AS assigned_analyzers,
             COUNT(CASE WHEN status = 'ASSIGNED' AND device_category = 'WEIGHING_SCALE' THEN 1 END) AS assigned_scales
           FROM central_hardware_inventory
           WHERE status != 'RETIRED';`).catch(() => ({ rows: [{}] }))
            : { rows: [{}] };
        const hwRow = hwStats.rows[0] || {};
        const totalHw = Number(hwRow.total_hw || 0);
        const assignedHw = Number(hwRow.assigned_hw || 0);
        const smsConfigured = Boolean(process.env['DOVE_SMS_AUTHKEY'] &&
            process.env['DOVE_SMS_AUTHKEY'].trim().length > 0 &&
            !process.env['DOVE_SMS_AUTHKEY'].toLowerCase().includes('placeholder'));
        const emailStatus = emailService.getProviderStatus();
        return {
            overallStatus: dbConnected ? 'operational' : 'outage',
            systemVersion: '2.4.0-prod',
            deploymentRegion: 'ap-south-1 (Mumbai)',
            lastHealthCheck: new Date().toISOString(),
            components: [
                {
                    name: 'Managed PostgreSQL Control-Plane (dfarm_central)',
                    status: dbConnected ? 'operational' : 'outage',
                    uptime24h: null,
                    responseTimeMs: dbLatency,
                    lastCheckedAt: new Date().toISOString(),
                    details: dbConnected ? 'Connection pool healthy. Read/write operational.' : 'Database connection pool failed.',
                },
                {
                    name: 'Tenant Database Provisioning Engine',
                    status: dbConnected ? 'operational' : 'outage',
                    uptime24h: null,
                    responseTimeMs: null,
                    lastCheckedAt: new Date().toISOString(),
                    details: `${activeCount} operational dairy organization(s) registered.`,
                },
                {
                    name: 'Clean Architecture REST API Gateway',
                    status: 'operational',
                    uptime24h: null,
                    responseTimeMs: null,
                    lastCheckedAt: new Date().toISOString(),
                    details: 'Express/TypeScript routing active with strict tenant context enforcement.',
                },
                {
                    name: 'Dove / ExpertSkill SMS & OTP Provider',
                    status: smsConfigured ? 'configured' : 'standby',
                    uptime24h: null,
                    responseTimeMs: null,
                    lastCheckedAt: new Date().toISOString(),
                    details: smsConfigured ? 'SMS gateway credentials configured.' : 'SMS gateway credentials not configured.',
                },
                {
                    name: 'Transactional Email Delivery Dispatcher',
                    status: emailStatus.statusLabel === 'DEGRADED'
                        ? 'degraded'
                        : emailStatus.isConfigured
                            ? 'configured'
                            : 'standby',
                    uptime24h: null,
                    responseTimeMs: null,
                    lastCheckedAt: new Date().toISOString(),
                    details: emailStatus.details,
                },
            ],
            syncMetrics: {
                totalSyncedEventsToday: null,
                pendingQueueDepth: null,
                avgSyncLatencyMs: null,
                failedEvents24h: null,
                activeDairyNodesOnline: null,
                telemetryStatus: 'UNKNOWN',
            },
            deviceMetrics: {
                totalRegisteredHardwareUnits: totalHw,
                assignedHardwareUnits: assignedHw,
                onlineHardwareUnits: null,
                offlineHardwareUnits: null,
                bluetoothMilkAnalyzersConnected: null,
                digitalScalesConnected: null,
                telemetryStatus: 'UNKNOWN',
            },
            activeIncidents: [],
        };
    }
    // ============================================================================
    // 9. Platform Operators & Users
    // ============================================================================
    async queryUsersWithOptionalLastLogin(buildSql, params = []) {
        try {
            return await db.query(buildSql(true), params);
        }
        catch (err) {
            if (err?.code === '42703' || /last_login_at/i.test(err?.message || '')) {
                return db.query(buildSql(false), params);
            }
            throw err;
        }
    }
    buildPlatformUserPermissions(role) {
        if (role === 'SUPER_ADMIN') {
            return Array.from(new Set([
                ...getCombinedRoleDefaults('SUPER_ADMIN'),
                '*',
                'dairies:read', 'dairies:create', 'dairies:manage', 'dairies:suspend',
                'dairies:reactivate', 'admins:read', 'admins:manage', 'admins:transfer',
                'audit:read', 'system:monitor', 'monitoring:read', 'alerts:manage',
                'reports:read', 'reports:platform_read', 'support:access', 'platform:admin',
                'policies:read', 'policies:manage', 'hardware:read', 'hardware:manage',
                'amc:read', 'amc:manage',
            ]));
        }
        return Array.from(new Set([
            ...getCombinedRoleDefaults('PLATFORM_OPERATOR'),
            'system:monitor', 'alerts:read', 'alerts:acknowledge', 'alerts:resolve',
            'hardware:read', 'audit:read', 'reports:read', 'dairies:read', 'admins:read',
            'policies:rate_read', 'policies:fat_snf_read', 'support:access_readonly',
        ]));
    }
    async getPlatformUsers() {
        const res = await this.queryUsersWithOptionalLastLogin((includeLastLogin) => `
      SELECT id, full_name, email, COALESCE(mobile_number, phone_number) AS mobile, role, user_role, status, created_at, ${includeLastLogin ? 'last_login_at' : 'NULL::timestamptz AS last_login_at'}
      FROM users
      WHERE role IN ('SUPER_ADMIN', 'PLATFORM_OPERATOR', 'ADMIN') OR user_role IN ('SUPER_ADMIN', 'PLATFORM_OPERATOR')
      ORDER BY created_at ASC;
    `);
        if (res.rows.length === 0) {
            return [];
        }
        return res.rows.map((r) => {
            const effectiveRole = String(r.user_role || r.role || '').toUpperCase();
            return {
                id: r.id,
                fullName: r.full_name,
                mobile: r.mobile || '',
                email: r.email || '',
                role: effectiveRole,
                roleTitle: effectiveRole === 'SUPER_ADMIN' ? 'Chief Platform Administrator' : 'Platform Operations Engineer',
                permissions: this.buildPlatformUserPermissions(effectiveRole),
                status: (r.status || 'ACTIVE').toLowerCase(),
                createdAt: r.created_at?.toISOString?.() || r.created_at,
                lastLoginAt: r.last_login_at?.toISOString?.() || r.last_login_at || null,
            };
        });
    }
    async createPlatformUser(params, actorId) {
        const cleanDigits = params.mobile.replace(/\D/g, '').slice(-10);
        const userId = crypto.randomUUID();
        const normalizedMobile = `+91${cleanDigits}`;
        const username = `platform_${cleanDigits}_${userId.slice(0, 6)}`;
        const permissions = this.buildPlatformUserPermissions(params.role);
        await db.query(`INSERT INTO users (id, username, full_name, email, phone_number, normalized_mobile_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ACTIVE', NOW(), NOW());`, [userId, username, params.fullName, params.email, normalizedMobile, normalizedMobile, params.role, params.role]);
        await this.logAudit({
            actorId: actorId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'PLATFORM_USER_CREATED',
            entityType: 'USER',
            entityId: userId,
            details: { role: params.role, email: params.email, mobile: normalizedMobile },
            status: 'SUCCESS',
        });
        return {
            id: userId,
            fullName: params.fullName,
            email: params.email,
            mobile: normalizedMobile,
            role: params.role,
            roleTitle: params.role === 'SUPER_ADMIN' ? 'Chief Platform Administrator' : 'Platform Operations Engineer',
            permissions,
            status: 'active',
            createdAt: new Date().toISOString(),
        };
    }
    // ============================================================================
    // 10. Platform Reports (Authoritative Queries against Real Data)
    // ============================================================================
    async generateReport(filter, actorName) {
        const reportType = filter.reportType;
        let title = 'Platform Report';
        let rows = [];
        let summaryMetrics = {};
        if (reportType === 'dairy_growth' || reportType === 'dairy_lifecycle') {
            title = reportType === 'dairy_growth' ? 'Platform Dairy Onboarding & Growth Report' : 'Tenant Dairy Lifecycle Audit Report';
            const conds = [
                `o.id != '00000000-0000-0000-0000-000000000001'`,
                `NOT (UPPER(COALESCE(o.status, '')) = 'INACTIVE' AND SUBSTRING(UPPER(COALESCE(o.code, '')) FROM 1 FOR 4) = 'DEL_')`,
            ];
            const vals = [];
            let pIdx = 1;
            if (filter.startDate) {
                conds.push(`o.created_at >= $${pIdx++}::date`);
                vals.push(filter.startDate);
            }
            if (filter.endDate) {
                conds.push(`o.created_at < ($${pIdx++}::date + INTERVAL '1 day')`);
                vals.push(filter.endDate);
            }
            if (filter.dairyId) {
                conds.push(`o.id = $${pIdx++}`);
                vals.push(filter.dairyId);
            }
            if (filter.statusFilter && filter.statusFilter !== 'all') {
                conds.push(`UPPER(o.status) = UPPER($${pIdx++})`);
                vals.push(filter.statusFilter);
            }
            const sql = `
        SELECT 
          o.id, o.code, o.name, o.status, o.state, o.district, o.created_at,
          u.full_name AS primary_admin_name
        FROM organizations o
        LEFT JOIN users u ON u.organization_id = o.id AND u.user_role IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_ADMIN')
        WHERE ${conds.join(' AND ')}
        ORDER BY o.created_at DESC;
      `;
            const res = await db.query(sql, vals);
            rows = res.rows.map((r) => ({
                id: r.id,
                date: r.created_at?.toISOString?.().slice(0, 10) ?? null,
                dairyCode: r.code,
                dairyName: r.name,
                metricOrEvent: `Tenant Status: ${r.status}`,
                stateOrRegion: `${r.district}, ${r.state}`,
                status: (r.status || 'ACTIVE').toLowerCase(),
                value: 1,
                notes: `Admin: ${r.primary_admin_name || 'Unassigned'}`,
            }));
            const totalCount = rows.length;
            const activeCount = rows.filter((r) => r.status === 'active').length;
            summaryMetrics = {
                'Total Registered Tenants': totalCount,
                'Active Operational Tenants': activeCount,
                'Suspended Tenants': rows.filter((r) => r.status === 'suspended').length,
                'Active Ratio': totalCount > 0 ? `${Math.round((activeCount / totalCount) * 100)}%` : '0%',
            };
        }
        else if (reportType === 'audit_trail') {
            title = 'Immutable Administrative Audit Trail Report';
            const auditLogs = await this.getAuditLogs({ limit: 100 });
            rows = auditLogs.map((log) => ({
                id: log.id,
                date: log.timestamp?.slice(0, 10) ?? null,
                metricOrEvent: log.action,
                stateOrRegion: log.ipAddress,
                status: log.status?.toLowerCase() || 'success',
                value: log.entityType,
                notes: `Actor: ${log.actorName} (${log.actorRole}) - Target: ${log.entityId}`,
            }));
            summaryMetrics = {
                'Total Audit Entries': rows.length,
                'Success Events': rows.filter((r) => r.status === 'success').length,
                'Security Scope': '100% Cryptographically Bound',
            };
        }
        else {
            // Default / sync health / admin compliance
            title = 'Platform Operational Compliance Report';
            const admins = await this.getAllDairyAdmins();
            rows = admins.map((a) => ({
                id: a.id,
                date: a.createdAt?.slice(0, 10) ?? null,
                dairyCode: a.dairyCode,
                dairyName: a.dairyName,
                metricOrEvent: `Admin: ${a.fullName}`,
                stateOrRegion: a.mobile,
                status: a.status,
                value: a.verificationStatus,
                notes: `Email: ${a.email || 'N/A'}`,
            }));
            summaryMetrics = {
                'Total Primary Admins': rows.length,
                'Verified Admins': rows.filter((r) => r.value === 'verified').length,
                'Compliance Rate': rows.length > 0 ? `${Math.round((rows.filter((r) => r.value === 'verified').length / rows.length) * 100)}%` : '0%',
            };
        }
        return {
            reportType,
            title,
            generatedAt: new Date().toISOString(),
            generatedBy: actorName || 'Super Administrator',
            totalRecords: rows.length,
            summaryMetrics,
            rows,
        };
    }
    // ============================================================================
    // 11. Controlled Diagnostic Support Access Sessions
    // ============================================================================
    activeSupportSessions = new Map();
    async requestSupportSession(params, actor) {
        const dairyRes = await db.query('SELECT id, name, code FROM organizations WHERE id = $1 LIMIT 1;', [params.dairyId]);
        const dairy = dairyRes.rows[0];
        const sessionId = crypto.randomUUID();
        const now = new Date();
        const expiresAt = new Date(now.getTime() + params.durationMinutes * 60 * 1000);
        const session = {
            id: sessionId,
            dairyId: dairy?.id ?? params.dairyId,
            dairyName: dairy?.name ?? null,
            dairyCode: dairy?.code ?? null,
            requestedBy: actor.fullName || 'Chief Platform Administrator',
            requestedByMobile: actor.mobile ?? null,
            justificationReason: params.justificationReason,
            supportTicketRef: params.supportTicketRef,
            authorizedScope: params.authorizedScope,
            startedAt: now.toISOString(),
            expiresAt: expiresAt.toISOString(),
            status: 'active',
        };
        // Durable PostgreSQL persistence — fail closed on DB errors instead of writing fake in-memory state (SA-BUG-003 / SA-BUG-048).
        const sessionTokenHash = crypto.createHash('sha256').update(sessionId).digest('hex');
        try {
            await db.query(`INSERT INTO support_diagnostic_sessions (
           id, dairy_id, session_token_hash, justification_reason, support_ticket_ref,
           authorized_scope, duration_minutes, expires_at, created_by, created_by_name, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW());`, [
                sessionId,
                dairy?.id ?? params.dairyId,
                sessionTokenHash,
                params.justificationReason,
                params.supportTicketRef || null,
                params.authorizedScope || 'READ_ONLY',
                params.durationMinutes,
                expiresAt.toISOString(),
                actor.userId || null,
                actor.fullName || 'Super Administrator',
            ]);
        }
        catch (err) {
            throw this.throwDashboardDbError(err, 'diagnostic support session creation');
        }
        this.activeSupportSessions.set(sessionId, session);
        await this.logAudit({
            actorId: actor.userId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'SUPPORT_SESSION_AUTHORIZED',
            entityType: 'SUPPORT_SESSION',
            entityId: sessionId,
            details: {
                dairyId: dairy?.id ?? params.dairyId,
                dairyName: dairy?.name ?? null,
                scope: params.authorizedScope,
                durationMinutes: params.durationMinutes,
                reason: params.justificationReason,
                ticket: params.supportTicketRef,
            },
        });
        superAdminRealtimePublisher.broadcast({
            eventType: 'SUPPORT_SESSION_CREATED',
            entityId: sessionId,
            payload: {
                sessionId,
                dairyId: session.dairyId,
                dairyName: session.dairyName,
                status: 'active',
                expiresAt: session.expiresAt,
            },
        });
        superAdminRealtimePublisher.scheduleSupportSessionExpiry(sessionId, session.expiresAt, session.dairyId);
        return session;
    }
    async getActiveSupportSession() {
        const now = Date.now();
        // Try database first
        try {
            const res = await db.query(`SELECT s.*, o.name AS dairy_name, o.code AS dairy_code
         FROM support_diagnostic_sessions s
         JOIN organizations o ON o.id = s.dairy_id
         WHERE s.is_revoked = FALSE AND s.expires_at > NOW()
         ORDER BY s.created_at DESC LIMIT 1;`);
            if (res.rows.length > 0) {
                const row = res.rows[0];
                return {
                    id: row.id,
                    dairyId: row.dairy_id,
                    dairyName: row.dairy_name,
                    dairyCode: row.dairy_code,
                    requestedBy: row.created_by_name || 'Chief Platform Administrator',
                    justificationReason: row.justification_reason,
                    supportTicketRef: row.support_ticket_ref,
                    authorizedScope: row.authorized_scope,
                    startedAt: row.created_at?.toISOString?.() || row.created_at,
                    expiresAt: row.expires_at?.toISOString?.() || row.expires_at,
                    status: 'active',
                };
            }
        }
        catch { }
        for (const session of this.activeSupportSessions.values()) {
            if (session.status === 'active' && new Date(session.expiresAt).getTime() > now) {
                return session;
            }
        }
        return null;
    }
    async getAllSupportSessions() {
        try {
            const res = await db.query(`SELECT s.*, o.name AS dairy_name, o.code AS dairy_code
         FROM support_diagnostic_sessions s
         JOIN organizations o ON o.id = s.dairy_id
         ORDER BY s.created_at DESC;`);
            if (res.rows.length > 0) {
                return res.rows.map((row) => ({
                    id: row.id,
                    dairyId: row.dairy_id,
                    dairyName: row.dairy_name,
                    dairyCode: row.dairy_code,
                    requestedBy: row.created_by_name || 'Chief Platform Administrator',
                    justificationReason: row.justification_reason,
                    supportTicketRef: row.support_ticket_ref,
                    authorizedScope: row.authorized_scope,
                    startedAt: row.created_at?.toISOString?.() || row.created_at,
                    expiresAt: row.expires_at?.toISOString?.() || row.expires_at,
                    status: row.is_revoked ? 'revoked' : (new Date(row.expires_at).getTime() > Date.now() ? 'active' : 'expired'),
                }));
            }
        }
        catch { }
        return Array.from(this.activeSupportSessions.values()).sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
    }
    async revokeSupportSession(sessionId, reason, actorId, actorName) {
        let updRes;
        try {
            updRes = await db.query(`UPDATE support_diagnostic_sessions
         SET is_revoked = TRUE, revoked_at = NOW(), revoked_by = $2, revocation_reason = $3
         WHERE id = $1
         RETURNING id;`, [sessionId, actorId || null, reason]);
        }
        catch (err) {
            throw this.throwDashboardDbError(err, 'diagnostic support session revocation');
        }
        if (updRes.rowCount === 0) {
            throw new AppError(`Support session "${sessionId}" not found.`, 404, 'SUPPORT_SESSION_NOT_FOUND');
        }
        const session = this.activeSupportSessions.get(sessionId);
        if (session) {
            session.status = 'revoked';
            session.revokedAt = new Date().toISOString();
            session.revokedBy = actorName || 'Super Administrator';
            session.revocationReason = reason;
        }
        await this.logAudit({
            actorId: actorId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'SUPPORT_SESSION_REVOKED',
            entityType: 'SUPPORT_SESSION',
            entityId: sessionId,
            details: { reason },
        });
        superAdminRealtimePublisher.clearSupportSessionExpiry(sessionId);
        superAdminRealtimePublisher.broadcast({
            eventType: 'SUPPORT_SESSION_REVOKED',
            entityId: sessionId,
            payload: { sessionId, status: 'revoked' },
        });
        return session || { id: sessionId, status: 'revoked', reason };
    }
    // ============================================================================
    // 12. Central Global Rate Policy Engine
    // ============================================================================
    async listGlobalRatePolicies() {
        const res = await db
            .query(`SELECT p.*, 
                (SELECT json_agg(v ORDER BY v.version_number DESC) 
                 FROM global_rate_policy_versions v 
                 WHERE v.policy_id = p.id) AS versions
         FROM global_rate_policies p
         ORDER BY p.created_at DESC;`)
            .catch((err) => this.throwDashboardDbError(err, 'global rate policies'));
        return res.rows.map((row) => ({
            id: row.id,
            policyCode: row.policy_code,
            name: row.name,
            description: row.description,
            policyType: row.policy_type,
            isActive: row.is_active,
            createdAt: row.created_at?.toISOString?.() || row.created_at,
            versions: (row.versions || []).map((v) => ({
                id: v.id,
                versionNumber: v.version_number,
                status: v.status,
                effectiveFrom: v.effective_from,
                effectiveTo: v.effective_to,
                parameters: v.parameters,
                checksum: v.checksum,
                changeSummary: v.change_summary,
                publishedAt: v.published_at,
                publishedBy: v.published_by_name,
            })),
        }));
    }
    async createGlobalRatePolicy(params, actorId) {
        const policyId = crypto.randomUUID();
        const policyType = params.policyType || 'STANDARD_BASE';
        const res = await db
            .query(`INSERT INTO global_rate_policies (id, policy_code, name, description, policy_type, is_active, created_by, created_at)
         VALUES ($1, $2, $3, $4, $5, TRUE, $6, NOW())
         RETURNING *;`, [policyId, params.policyCode, params.name, params.description || null, policyType, actorId || null])
            .catch((err) => this.throwDashboardDbError(err, 'global rate policy creation'));
        const row = res.rows[0];
        const policy = {
            id: row.id,
            policyCode: row.policy_code,
            name: row.name,
            description: row.description,
            policyType: row.policy_type,
            isActive: row.is_active,
            createdAt: row.created_at?.toISOString?.() || new Date().toISOString(),
            versions: [],
        };
        await this.logAudit({
            actorId: actorId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'GLOBAL_RATE_POLICY_CREATED',
            entityType: 'GLOBAL_RATE_POLICY',
            entityId: policyId,
            details: { policyCode: params.policyCode, policyType },
        });
        return policy;
    }
    async createGlobalRatePolicyVersion(policyId, params, actor = {}) {
        const versionId = crypto.randomUUID();
        const created = await db
            .withTransaction(async (tx) => {
            const policyExists = await tx.query('SELECT id FROM global_rate_policies WHERE id = $1 LIMIT 1;', [policyId]);
            if (policyExists.rows.length === 0) {
                throw new AppError(`Global rate policy "${policyId}" not found.`, 404, 'RATE_POLICY_NOT_FOUND');
            }
            const verRes = await tx.query('SELECT COALESCE(MAX(version_number), 0)::int + 1 AS next_version FROM global_rate_policy_versions WHERE policy_id = $1;', [policyId]);
            const versionNumber = Number(verRes.rows[0]?.next_version || 1);
            const checksum = crypto
                .createHash('sha256')
                .update(JSON.stringify(params.parameters || {}) + versionNumber + params.effectiveFrom)
                .digest('hex');
            const ins = await tx.query(`INSERT INTO global_rate_policy_versions (
             id, policy_id, version_number, status, effective_from, effective_to,
             parameters, checksum, change_summary, created_by, created_by_name, created_at
           ) VALUES ($1, $2, $3, 'DRAFT', $4, $5, $6, $7, $8, $9, $10, NOW())
           RETURNING *;`, [
                versionId, policyId, versionNumber, params.effectiveFrom, params.effectiveTo || null,
                JSON.stringify(params.parameters || {}), checksum, params.changeSummary || null,
                actor?.userId || null, actor?.fullName || 'Super Administrator',
            ]);
            return { row: ins.rows[0], versionNumber, checksum };
        })
            .catch((err) => {
            if (err instanceof AppError)
                throw err;
            return this.throwDashboardDbError(err, 'global rate policy version creation');
        });
        await this.logAudit({
            actorId: actor?.userId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'GLOBAL_RATE_POLICY_VERSION_DRAFTED',
            entityType: 'GLOBAL_RATE_POLICY_VERSION',
            entityId: versionId,
            details: { policyId, versionNumber: created.versionNumber, checksum: created.checksum },
        });
        return {
            id: created.row.id,
            policyId,
            versionNumber: created.versionNumber,
            status: 'DRAFT',
            effectiveFrom: created.row.effective_from,
            effectiveTo: created.row.effective_to,
            parameters: created.row.parameters,
            checksum: created.checksum,
            changeSummary: created.row.change_summary || `Version ${created.versionNumber} draft`,
            createdBy: actor?.fullName || 'Super Administrator',
            createdAt: created.row.created_at?.toISOString?.() || new Date().toISOString(),
        };
    }
    async publishGlobalRatePolicyVersion(policyId, versionId, actor) {
        const res = await db
            .query(`UPDATE global_rate_policy_versions
         SET status = 'PUBLISHED', published_by = $3, published_by_name = $4, published_at = NOW()
         WHERE id = $1 AND policy_id = $2
         RETURNING *;`, [versionId, policyId, actor.userId || null, actor.fullName || 'Super Administrator'])
            .catch((err) => this.throwDashboardDbError(err, 'global rate policy publication'));
        if (res.rowCount === 0) {
            throw new AppError(`Global rate policy version "${versionId}" not found under policy "${policyId}".`, 404, 'RATE_POLICY_VERSION_NOT_FOUND');
        }
        const row = res.rows[0];
        const publishedAt = row.published_at?.toISOString?.() || new Date().toISOString();
        await this.logAudit({
            actorId: actor.userId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'GLOBAL_RATE_POLICY_VERSION_PUBLISHED',
            entityType: 'GLOBAL_RATE_POLICY_VERSION',
            entityId: versionId,
            details: { policyId, publishedAt },
        });
        return {
            id: row.id,
            policyId: row.policy_id,
            versionNumber: row.version_number,
            status: 'PUBLISHED',
            publishedAt,
            publishedBy: row.published_by_name,
        };
    }
    // ============================================================================
    // 13. Central Global FAT/SNF Adjustment Policy Engine
    // ============================================================================
    async listGlobalFatSnfPolicies() {
        const res = await db
            .query(`SELECT p.*, 
                (SELECT json_agg(v ORDER BY v.version_number DESC) 
                 FROM global_fat_snf_adjustment_policy_versions v 
                 WHERE v.policy_id = p.id) AS versions
         FROM global_fat_snf_adjustment_policies p
         ORDER BY p.created_at DESC;`)
            .catch((err) => this.throwDashboardDbError(err, 'global FAT/SNF policies'));
        return res.rows.map((row) => ({
            id: row.id,
            policyCode: row.policy_code,
            name: row.name,
            description: row.description,
            isActive: row.is_active,
            createdAt: row.created_at?.toISOString?.() || row.created_at,
            versions: (row.versions || []).map((v) => ({
                id: v.id,
                versionNumber: v.version_number,
                status: v.status,
                effectiveFrom: v.effective_from,
                effectiveTo: v.effective_to,
                milkCategory: v.milk_category,
                fatAdjustmentRules: v.fat_adjustment_rules,
                snfAdjustmentRules: v.snf_adjustment_rules,
                roundingPolicy: v.rounding_policy,
                checksum: v.checksum,
                publishedAt: v.published_at,
                publishedBy: v.published_by_name,
            })),
        }));
    }
    async createGlobalFatSnfPolicy(params, actorId) {
        const policyId = crypto.randomUUID();
        const res = await db
            .query(`INSERT INTO global_fat_snf_adjustment_policies (id, policy_code, name, description, is_active, created_by, created_at)
         VALUES ($1, $2, $3, $4, TRUE, $5, NOW())
         RETURNING *;`, [policyId, params.policyCode, params.name, params.description || null, actorId || null])
            .catch((err) => this.throwDashboardDbError(err, 'global FAT/SNF policy creation'));
        const row = res.rows[0];
        const policy = {
            id: row.id,
            policyCode: row.policy_code,
            name: row.name,
            description: row.description,
            isActive: row.is_active,
            createdAt: row.created_at?.toISOString?.() || new Date().toISOString(),
            versions: [],
        };
        await this.logAudit({
            actorId: actorId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'GLOBAL_FAT_SNF_POLICY_CREATED',
            entityType: 'GLOBAL_FAT_SNF_POLICY',
            entityId: policyId,
            details: { policyCode: params.policyCode },
        });
        return policy;
    }
    async createGlobalFatSnfPolicyVersion(policyId, params, actor = {}) {
        const versionId = crypto.randomUUID();
        const milkCategory = params.milkCategory || 'BOTH';
        const roundingPolicy = params.roundingPolicy || 'NEAREST_TWO_DECIMALS';
        const created = await db
            .withTransaction(async (tx) => {
            const policyExists = await tx.query('SELECT id FROM global_fat_snf_adjustment_policies WHERE id = $1 LIMIT 1;', [policyId]);
            if (policyExists.rows.length === 0) {
                throw new AppError(`Global FAT/SNF policy "${policyId}" not found.`, 404, 'FAT_SNF_POLICY_NOT_FOUND');
            }
            const verRes = await tx.query('SELECT COALESCE(MAX(version_number), 0)::int + 1 AS next_version FROM global_fat_snf_adjustment_policy_versions WHERE policy_id = $1;', [policyId]);
            const versionNumber = Number(verRes.rows[0]?.next_version || 1);
            const rulesData = {
                fat: params.fatAdjustmentRules || [],
                snf: params.snfAdjustmentRules || [],
                milkCategory,
            };
            const checksum = crypto
                .createHash('sha256')
                .update(JSON.stringify(rulesData) + versionNumber + params.effectiveFrom)
                .digest('hex');
            const ins = await tx.query(`INSERT INTO global_fat_snf_adjustment_policy_versions (
             id, policy_id, version_number, status, effective_from, effective_to,
             milk_category, fat_adjustment_rules, snf_adjustment_rules, rounding_policy,
             checksum, change_summary, created_by, created_by_name, created_at
           ) VALUES ($1, $2, $3, 'DRAFT', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())
           RETURNING *;`, [
                versionId, policyId, versionNumber, params.effectiveFrom, params.effectiveTo || null,
                milkCategory, JSON.stringify(params.fatAdjustmentRules || []),
                JSON.stringify(params.snfAdjustmentRules || []), roundingPolicy, checksum,
                params.changeSummary || null, actor?.userId || null, actor?.fullName || 'Super Administrator',
            ]);
            return { row: ins.rows[0], versionNumber, checksum };
        })
            .catch((err) => {
            if (err instanceof AppError)
                throw err;
            return this.throwDashboardDbError(err, 'global FAT/SNF policy version creation');
        });
        await this.logAudit({
            actorId: actor?.userId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'GLOBAL_FAT_SNF_POLICY_VERSION_DRAFTED',
            entityType: 'GLOBAL_FAT_SNF_POLICY_VERSION',
            entityId: versionId,
            details: { policyId, versionNumber: created.versionNumber, milkCategory, checksum: created.checksum },
        });
        return {
            id: created.row.id,
            policyId,
            versionNumber: created.versionNumber,
            status: 'DRAFT',
            effectiveFrom: created.row.effective_from,
            effectiveTo: created.row.effective_to,
            milkCategory,
            fatAdjustmentRules: params.fatAdjustmentRules || [],
            snfAdjustmentRules: params.snfAdjustmentRules || [],
            roundingPolicy,
            checksum: created.checksum,
            changeSummary: params.changeSummary || `Version ${created.versionNumber} draft`,
            createdBy: actor?.fullName || 'Super Administrator',
            createdAt: created.row.created_at?.toISOString?.() || new Date().toISOString(),
        };
    }
    async publishGlobalFatSnfPolicyVersion(policyId, versionId, actor) {
        const res = await db
            .query(`UPDATE global_fat_snf_adjustment_policy_versions
         SET status = 'PUBLISHED', published_by = $3, published_by_name = $4, published_at = NOW()
         WHERE id = $1 AND policy_id = $2
         RETURNING *;`, [versionId, policyId, actor.userId || null, actor.fullName || 'Super Administrator'])
            .catch((err) => this.throwDashboardDbError(err, 'global FAT/SNF policy publication'));
        if (res.rowCount === 0) {
            throw new AppError(`Global FAT/SNF policy version "${versionId}" not found under policy "${policyId}".`, 404, 'FAT_SNF_POLICY_VERSION_NOT_FOUND');
        }
        const row = res.rows[0];
        const publishedAt = row.published_at?.toISOString?.() || new Date().toISOString();
        await this.logAudit({
            actorId: actor.userId || '00000000-0000-0000-0000-000000000099',
            actorRole: 'SUPER_ADMIN',
            action: 'GLOBAL_FAT_SNF_POLICY_VERSION_PUBLISHED',
            entityType: 'GLOBAL_FAT_SNF_POLICY_VERSION',
            entityId: versionId,
            details: { policyId, publishedAt },
        });
        return {
            id: row.id,
            policyId: row.policy_id,
            versionNumber: row.version_number,
            status: 'PUBLISHED',
            publishedAt,
            publishedBy: row.published_by_name,
        };
    }
    // ============================================================================
    // 14. Platform Settings & Integration Status
    // ============================================================================
    async getPlatformSettings() {
        let dbConnected = true;
        try {
            await db.query('SELECT 1;');
        }
        catch {
            dbConnected = false;
        }
        return {
            platformName: 'DFarm Central Federation',
            platformVersion: '2.4.0-prod',
            deploymentRegion: 'ap-south-1 (Mumbai)',
            timezone: 'Asia/Kolkata (IST)',
            currency: 'INR (₹)',
            supportedLanguages: ['en-IN (English)', 'mr-IN (Marathi)', 'hi-IN (Hindi)'],
            databaseCluster: {
                controlPlane: dbConnected ? 'dfarm_central (Reachable)' : 'dfarm_central (Unreachable)',
                status: dbConnected ? 'OPERATIONAL' : 'OUTAGE',
                isolationModel: 'Physical Isolated PostgreSQL Database per Dairy Tenant',
                tlsMode: process.env['DATABASE_TLS_MODE'] || 'prefer',
                poolSize: db.getHealth().poolSize,
            },
            smsGateway: {
                provider: 'Dove SMS / ExpertSkill (Mobicomm API)',
                status: process.env['DOVE_SMS_AUTHKEY']?.trim() ? 'CONFIGURED' : 'NOT_CONFIGURED',
                senderId: process.env['DOVE_SMS_SENDER_ID'] || 'EXTSKL',
                template: 'Your Verification Code for login is {OTP}. - Expertskill Technology.',
            },
            emailService: (() => {
                const status = emailService.getProviderStatus();
                return {
                    provider: status.providerLabel,
                    host: status.hostOrEndpoint,
                    from: status.from,
                    status: status.statusLabel,
                };
            })(),
            whatsappService: {
                provider: 'Meta WhatsApp Business Cloud API',
                status: process.env['WHATSAPP_ENABLED'] === 'true' ? 'CONFIGURED' : 'STANDBY / OPTIONAL',
            },
            fcmNotification: {
                provider: 'Firebase Cloud Messaging (FCM)',
                status: process.env['FCM_SERVICE_ACCOUNT_JSON']?.trim() ? 'CONFIGURED' : 'STANDBY / OPTIONAL',
            },
            razorpaySaaS: {
                scope: 'Platform SaaS Subscriptions & AMC Invoicing Only',
                status: process.env['RAZORPAY_KEY_SECRET']?.trim() ? 'CONFIGURED' : 'NOT_CONFIGURED',
                farmerPayoutBoundary: 'Enforced (Razorpay strictly disallowed for milk procurement payouts)',
            },
            securityPolicies: {
                rateLimit: '100 requests per 60 seconds',
                sessionTtl: '24 hours',
                tokenAlgorithm: 'HMAC-SHA256 with cryptographically verified claims',
                credentialStorage: 'AES-256-GCM / PBKDF2',
                leastPrivilege: 'Platform Operator default-deny with immutable audit logging',
            },
        };
    }
}
export const superAdminRepo = new PostgresSuperAdminRepository();
//# sourceMappingURL=PostgresSuperAdminRepository.js.map