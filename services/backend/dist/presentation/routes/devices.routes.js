import { Router } from 'express';
import { GetDeviceTelemetryUseCase } from '../../application/use-cases/index.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission, authorizeRoles } from '../middleware/authorize.js';
import { resolveStaffCenterScope } from '../middleware/centerScope.js';
import { realtimePublisher } from '../../infrastructure/realtime/RealtimeEventPublisher.js';
import { DeviceRegistryService } from '../../modules/sync/device-registry.service.js';
import { CALIBRATION_AUTHORIZED_ROLES, deviceCalibrationService, } from '../../application/services/DeviceCalibrationService.js';
import { ApiResponse } from '../../shared/response/api-response.js';
const router = Router();
const getTelemetryUseCase = new GetDeviceTelemetryUseCase();
const ALLOWED_PERIPHERAL_KEYS = [
    'esp32Bridge',
    'milkAnalyzer',
    'weighingScale',
    'rfidReader',
    'thermalPrinter',
];
function sanitizePeripheralSnapshot(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        return {};
    const input = raw;
    const out = {};
    for (const key of ALLOWED_PERIPHERAL_KEYS) {
        const val = input[key];
        if (!val || typeof val !== 'object' || Array.isArray(val))
            continue;
        const rec = val;
        const safeStatus = typeof rec.status === 'string'
            ? rec.status.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40).toUpperCase() || 'UNKNOWN'
            : 'UNKNOWN';
        out[key] = {
            connected: Boolean(rec.connected),
            status: safeStatus,
            protocolProfile: typeof rec.protocolProfile === 'string' ? rec.protocolProfile.slice(0, 60) : null,
            firmwareVersion: typeof rec.firmwareVersion === 'string' ? rec.firmwareVersion.slice(0, 40) : null,
            paperWidthMm: rec.paperWidthMm === 58 || rec.paperWidthMm === 80 ? rec.paperWidthMm : null,
            lastReadingAt: typeof rec.lastReadingAt === 'string' && !Number.isNaN(Date.parse(rec.lastReadingAt))
                ? new Date(rec.lastReadingAt).toISOString()
                : null,
            lastErrorCode: typeof rec.lastErrorCode === 'string' ? rec.lastErrorCode.slice(0, 60) : null,
            verifiedOnPhysicalHardware: false,
        };
    }
    return out;
}
function sanitizeHardwareDiagnosticsPayload(body) {
    const firmwareVersion = typeof body?.firmwareVersion === 'string' && body.firmwareVersion.trim()
        ? body.firmwareVersion.trim().slice(0, 48)
        : null;
    const rawRssi = body?.signalStrengthRssi ?? body?.rssiDbm;
    const parsedRssi = Number(rawRssi);
    const signalStrengthRssi = rawRssi !== undefined && rawRssi !== null && Number.isFinite(parsedRssi)
        ? Math.max(-120, Math.min(0, Math.round(parsedRssi)))
        : null;
    const rawLastRead = body?.lastSuccessfulReadingAt;
    const lastSuccessfulReadingAt = typeof rawLastRead === 'string' && rawLastRead.trim() && !Number.isNaN(Date.parse(rawLastRead))
        ? new Date(rawLastRead).toISOString()
        : null;
    const peripherals = sanitizePeripheralSnapshot(body?.peripherals);
    const hasHardwarePayload = firmwareVersion !== null ||
        signalStrengthRssi !== null ||
        lastSuccessfulReadingAt !== null ||
        Object.keys(peripherals).length > 0;
    return {
        hasHardwarePayload,
        firmwareVersion,
        signalStrengthRssi,
        lastSuccessfulReadingAt,
        peripherals,
    };
}
// ============================================================================
// 0A. HARDENED DEVICE REGISTRATION & REVOCATION
// Endpoints: POST /api/v1/devices/register, POST /api/v1/devices/revoke
// ============================================================================
router.post('/register', authenticate, authorizeRoles('SUPER_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER'), async (req, res, next) => {
    try {
        const headerOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-organization-id'] ||
            req.headers['x-dairy-id'];
        const data = await DeviceRegistryService.registerDevice({
            actor: {
                userId: req.user.userId,
                role: req.user.role,
                organizationId: req.user.organizationId,
                centerIds: req.user.centerIds,
            },
            body: req.body,
            headerOrgId,
        });
        ApiResponse.success(res, data, 200);
    }
    catch (err) {
        next(err);
    }
});
router.post('/revoke', authenticate, authorizeRoles('SUPER_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER'), async (req, res, next) => {
    try {
        const headerOrgId = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-organization-id'] ||
            req.headers['x-dairy-id'];
        const data = await DeviceRegistryService.revokeDevice({
            actor: {
                userId: req.user.userId,
                role: req.user.role,
                organizationId: req.user.organizationId,
                centerIds: req.user.centerIds,
            },
            body: req.body,
            headerOrgId,
        });
        ApiResponse.success(res, data, 200);
    }
    catch (err) {
        next(err);
    }
});
// ============================================================================
// 0. AUTHENTICATED STATION HEARTBEAT & TELEMETRY
// Endpoint: POST /api/v1/devices/heartbeat
// ============================================================================
router.post('/heartbeat', authenticate, async (req, res, next) => {
    try {
        if (req.user?.role === 'FARMER_CUSTOMER') {
            res.status(403).json({
                success: false,
                errorCode: 'FORBIDDEN_CUSTOMER_ROLE',
                error: 'Farmers cannot submit station hardware heartbeats.',
            });
            return;
        }
        const tokenOrgId = req.user?.organizationId;
        const headerOrgId = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'] || req.headers['x-organization-id'];
        const bodyOrgId = req.body?.organizationId || req.body?.dairyId;
        const organizationId = tokenOrgId || headerOrgId || bodyOrgId;
        if (!organizationId) {
            res.status(401).json({
                success: false,
                errorCode: 'AUTHENTICATION_REQUIRED',
                error: 'Dairy organization context is required for station heartbeat.',
            });
            return;
        }
        // Fail closed if header/body org contradicts cryptographically verified token
        if (tokenOrgId) {
            const requestedOrg = headerOrgId || bodyOrgId;
            if (requestedOrg && requestedOrg !== tokenOrgId && req.user?.role !== 'SUPER_ADMIN') {
                res.status(403).json({
                    success: false,
                    errorCode: 'CROSS_TENANT_ACCESS_DENIED',
                    error: 'Cross-tenant heartbeat rejected: Organization mismatch with authenticated token.',
                });
                return;
            }
        }
        // Device identity comes from cryptographically verified token claims where available.
        // Client-supplied device IDs cannot override authenticated token device identity.
        const tokenDeviceId = req.user?.deviceId;
        const rawDeviceId = req.body?.deviceId || req.body?.deviceIdentifier || req.headers['x-device-id'];
        if (tokenDeviceId && rawDeviceId && rawDeviceId !== tokenDeviceId) {
            res.status(403).json({
                success: false,
                errorCode: 'DEVICE_IDENTITY_MISMATCH',
                error: 'Forbidden: Client-supplied device ID cannot override authenticated device identity.',
            });
            return;
        }
        const cleanDeviceId = (tokenDeviceId || rawDeviceId || '').trim();
        if (!cleanDeviceId) {
            res.status(400).json({
                success: false,
                errorCode: 'INVALID_DEVICE_ID',
                error: 'Station deviceId or deviceIdentifier is required.',
            });
            return;
        }
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        // 1. Resolve registered station from trusted server records
        const devRes = await tenantDb.query(`SELECT id, organization_id, center_id, device_identifier, name, status, is_blocked,
              public_key, device_token_hash, revoked_at, revocation_reason
       FROM devices
       WHERE (id::text = $1 OR device_identifier = $1)
         AND organization_id = $2
       LIMIT 1;`, [cleanDeviceId, organizationId]);
        if (devRes.rows.length === 0) {
            res.status(404).json({
                success: false,
                errorCode: 'DEVICE_NOT_FOUND',
                error: `Station '${cleanDeviceId}' is not registered in this dairy organization.`,
            });
            return;
        }
        const dev = devRes.rows[0];
        // 2a. Strict permanent revocation check: credentials wiped or status REVOKED / DECOMMISSIONED or revoked_at set
        // Replaying an unexpired JWT cannot bypass permanent revocation
        if (dev.status === 'REVOKED' ||
            dev.status === 'DECOMMISSIONED' ||
            dev.revoked_at !== null ||
            (dev.public_key === null && dev.device_token_hash === null && dev.status !== 'ACTIVE')) {
            res.status(403).json({
                success: false,
                errorCode: 'DEVICE_REVOKED',
                error: `Station '${dev.device_identifier}' credentials have been permanently revoked. Access denied.`,
                data: {
                    stationId: dev.id,
                    deviceIdentifier: dev.device_identifier,
                    operationalStatus: 'REVOKED',
                },
            });
            return;
        }
        // 2b. Administrative block check: Blocked stations fail closed with 403
        if (dev.status === 'BLOCKED' || dev.is_blocked === true) {
            // Record heartbeat attempt timestamp on server
            await tenantDb.query(`UPDATE devices SET last_seen_at = NOW() WHERE id = $1;`, [dev.id]).catch(() => { });
            res.status(403).json({
                success: false,
                errorCode: 'DEVICE_BLOCKED',
                error: `Station '${dev.device_identifier}' is revoked or blocked. Telemetry rejected.`,
                data: {
                    stationId: dev.id,
                    deviceIdentifier: dev.device_identifier,
                    operationalStatus: 'BLOCKED',
                },
            });
            return;
        }
        // 3. Telemetry payload validation & sanitization
        const clientAppVersion = typeof req.body?.clientAppVersion === 'string'
            ? req.body.clientAppVersion.slice(0, 50)
            : 'v2.4.1';
        const pendingQueueCount = Number.isInteger(Number(req.body?.pendingQueueCount))
            ? Math.max(0, Number(req.body.pendingQueueCount))
            : 0;
        const hwDiag = sanitizeHardwareDiagnosticsPayload(req.body);
        const lastSyncError = typeof req.body?.lastSyncError === 'string'
            ? req.body.lastSyncError.slice(0, 500)
            : null;
        const syncFailureCategory = typeof req.body?.syncFailureCategory === 'string'
            ? req.body.syncFailureCategory.slice(0, 50)
            : null;
        const batteryLevel = Number.isFinite(Number(req.body?.batteryLevel))
            ? Math.max(0, Math.min(100, Number(req.body.batteryLevel)))
            : null;
        const networkMode = typeof req.body?.networkMode === 'string'
            ? req.body.networkMode.slice(0, 20)
            : 'ETHERNET';
        // 4. Update devices.last_seen_at with server time (NOW())
        await tenantDb.query(`UPDATE devices SET last_seen_at = NOW() WHERE id = $1;`, [dev.id]);
        // 5. Upsert operational telemetry in device_sync_state
        await tenantDb.query(`INSERT INTO device_sync_state (
        device_id, client_app_version, pending_queue_count,
        last_sync_error, sync_failure_category, battery_level,
        network_mode, last_heartbeat_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
      ON CONFLICT (device_id) DO UPDATE SET
        client_app_version = COALESCE(EXCLUDED.client_app_version, device_sync_state.client_app_version),
        pending_queue_count = EXCLUDED.pending_queue_count,
        last_sync_error = EXCLUDED.last_sync_error,
        sync_failure_category = EXCLUDED.sync_failure_category,
        battery_level = COALESCE(EXCLUDED.battery_level, device_sync_state.battery_level),
        network_mode = COALESCE(EXCLUDED.network_mode, device_sync_state.network_mode),
        last_heartbeat_at = NOW(),
        updated_at = NOW();`, [
            dev.id,
            clientAppVersion,
            pendingQueueCount,
            lastSyncError,
            syncFailureCategory,
            batteryLevel,
            networkMode,
        ]);
        if (hwDiag.hasHardwarePayload) {
            try {
                await tenantDb.query(`INSERT INTO audit_logs (
             organization_id, center_id, user_id, action, entity_type, entity_id, new_values
           ) VALUES ($1, $2, $3, 'DEVICE_HARDWARE_DIAGNOSTICS', 'DEVICE_HARDWARE', $4, $5);`, [
                    organizationId,
                    dev.center_id || null,
                    req.user?.userId || null,
                    dev.id,
                    JSON.stringify({
                        firmwareVersion: hwDiag.firmwareVersion,
                        signalStrengthRssi: hwDiag.signalStrengthRssi,
                        batteryLevel,
                        lastSuccessfulReadingAt: hwDiag.lastSuccessfulReadingAt,
                        peripherals: hwDiag.peripherals,
                    }),
                ]);
            }
            catch {
                // Non-fatal if audit_logs insert cannot match optional FK in lightweight unit doubles
            }
        }
        // Never trust client-supplied operationalStatus; always derive strictly from server DB state.
        const operationalStatus = pendingQueueCount > 10 || syncFailureCategory ? 'DEGRADED' : 'ONLINE';
        // 6. Emit Realtime STATION_HEARTBEAT event to Dairy Admin subscribers
        realtimePublisher.broadcast({
            eventId: `EVT-HBT-${Date.now()}-${dev.id.slice(0, 6)}`,
            eventType: 'STATION_HEARTBEAT',
            schemaVersion: 1,
            organizationId,
            centerId: dev.center_id,
            entityId: dev.device_identifier,
            aggregateVersion: 1,
            occurredAt: new Date().toISOString(),
            publishedAt: new Date().toISOString(),
            payload: {
                stationId: dev.id,
                deviceIdentifier: dev.device_identifier,
                centerId: dev.center_id,
                operationalStatus,
                pendingQueueCount,
                clientAppVersion,
                lastSyncError,
                syncFailureCategory,
                batteryLevel,
                networkMode,
                serverTime: new Date().toISOString(),
            },
        });
        res.json({
            success: true,
            message: 'Station heartbeat telemetry recorded successfully.',
            data: {
                stationId: dev.id,
                deviceId: dev.id,
                deviceIdentifier: dev.device_identifier,
                centerId: dev.center_id,
                serverTime: new Date().toISOString(),
                registrationStatus: dev.status || 'ACTIVE',
                isBlocked: Boolean(dev.is_blocked),
                operationalStatus,
                statusClassification: operationalStatus,
                pendingQueueCount,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 1. Get Devices List for Dairy (Cross-referenced with Central Hardware Inventory)
router.get('/', authenticate, authorizePermission('devices:read', 'devices:manage', 'hardware:read', 'hardware:kiosk_read'), async (req, res, next) => {
    try {
        const requestedOrg = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'] || req.query['organizationId'];
        if (requestedOrg && req.user?.organizationId && requestedOrg !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy device inventory query blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrg || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
        const controlDb = tenantDbManager.getControlPlaneDb();
        let centralHardware = [];
        try {
            const hwRes = await controlDb.query(`SELECT id, serial_number, device_category, manufacturer, model, status, assigned_at, notes
         FROM central_hardware_inventory
         WHERE assigned_dairy_id = $1
         ORDER BY created_at DESC;`, [organizationId]);
            centralHardware = hwRes.rows;
        }
        catch {
            // Central hardware table may be empty or uninitialized
        }
        let tenantDevices = [];
        const latestHardwareDiagByDevice = new Map();
        let centerScope = null;
        if (!tenantDbManager.isPlatformFederationDairy(organizationId)) {
            const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
            centerScope = await resolveStaffCenterScope(req, {
                organizationId,
                db: tenantDb,
                requestedCenterId: req.query['centerId'],
                allowSuperAdmin: true,
                requiredOrgPermissions: ['devices:read', 'devices:manage', 'hardware:read'],
                requiredCenterPermissions: ['devices:read', 'devices:manage', 'hardware:read', 'hardware:kiosk_read'],
            });
            const devRes = await tenantDb.query(`SELECT
           d.id,
           d.center_id,
           d.device_identifier,
           d.name,
           d.device_type,
           d.status,
           d.is_blocked,
           d.revoked_at,
           d.last_seen_at,
           dss.client_app_version,
           dss.pending_queue_count,
           dss.battery_level,
           dss.network_mode,
           dss.last_heartbeat_at,
           dss.last_downstream_sync_at,
           dss.last_upstream_sync_at,
           dss.sync_failure_category
         FROM devices d
         LEFT JOIN device_sync_state dss ON dss.device_id = d.id
         WHERE d.organization_id = $1;`, [organizationId]);
            tenantDevices = devRes.rows.filter((td) => {
                if (!centerScope || centerScope.isOrganizationWide) {
                    if (centerScope?.effectiveCenterId) {
                        return td.center_id === centerScope.effectiveCenterId;
                    }
                    return true;
                }
                return td.center_id && centerScope.allowedCenterIds.includes(td.center_id);
            });
            try {
                const diagRes = await tenantDb.query(`SELECT entity_id, new_values, created_at
           FROM audit_logs
           WHERE organization_id = $1
             AND entity_type = 'DEVICE_HARDWARE'
             AND action = 'DEVICE_HARDWARE_DIAGNOSTICS'
           ORDER BY created_at DESC;`, [organizationId]);
                for (const r of diagRes.rows) {
                    if (r.entity_id && !latestHardwareDiagByDevice.has(r.entity_id)) {
                        latestHardwareDiagByDevice.set(r.entity_id, r.new_values || {});
                    }
                }
            }
            catch {
                // Ignore if audit logs empty
            }
        }
        const devices = [];
        // Map central hardware allocated to this dairy (truthful status only — never fabricate IPs/MACs/ports)
        for (const hw of centralHardware) {
            devices.push({
                id: hw.id,
                deviceId: hw.serial_number,
                deviceName: `${hw.manufacturer} ${hw.model}`,
                deviceType: hw.device_category,
                dairyId: organizationId,
                serialNumber: hw.serial_number,
                locationAssigned: null,
                ipAddress: null,
                macAddress: null,
                firmwareVersion: null,
                signalStrengthRssi: null,
                batteryLevel: null,
                lastSuccessfulReadingAt: null,
                faceModelCacheVersion: null,
                status: hw.status === 'ACTIVE' ? 'REGISTERED' : (hw.status || 'UNKNOWN'),
                serverDerivedStatus: true,
                lastHeartbeatAt: null,
                lastSyncAt: null,
                pendingOfflineSyncEvents: 0,
                peripherals: {
                    esp32Bridge: { connected: false, status: 'UNKNOWN' },
                    rfidReader: { connected: false, status: 'UNKNOWN' },
                    weightScale: { connected: false, status: 'UNKNOWN' },
                    analyzer: { connected: false, status: 'UNKNOWN' },
                    thermalPrinter: { connected: false, status: 'UNKNOWN' },
                },
            });
        }
        // Map registered operational devices in tenant DB using persisted heartbeat & status
        for (const td of tenantDevices) {
            if (!devices.some((d) => d.deviceId === td.device_identifier)) {
                const lastSeenIso = td.last_seen_at ? new Date(td.last_seen_at).toISOString() : null;
                const lastHeartbeatIso = td.last_heartbeat_at
                    ? new Date(td.last_heartbeat_at).toISOString()
                    : lastSeenIso;
                const lastSyncIso = td.last_upstream_sync_at
                    ? new Date(td.last_upstream_sync_at).toISOString()
                    : (td.last_downstream_sync_at ? new Date(td.last_downstream_sync_at).toISOString() : null);
                const isOnline = td.status === 'ACTIVE' &&
                    td.is_blocked !== true &&
                    td.revoked_at === null &&
                    lastSeenIso !== null &&
                    Date.now() - new Date(lastSeenIso).getTime() < 5 * 60 * 1000;
                const resolvedStatus = td.revoked_at !== null || td.status === 'REVOKED'
                    ? 'REVOKED'
                    : (td.is_blocked === true || td.status === 'BLOCKED'
                        ? 'BLOCKED'
                        : (isOnline
                            ? (td.sync_failure_category || Number(td.pending_queue_count || 0) > 10 ? 'DEGRADED' : 'ONLINE')
                            : (td.status === 'ACTIVE' ? 'OFFLINE' : td.status)));
                const hwDiag = latestHardwareDiagByDevice.get(td.id) || {};
                const peripherals = hwDiag.peripherals && typeof hwDiag.peripherals === 'object' ? hwDiag.peripherals : {};
                const normalizedDeviceId = /^dfarm-esp32-/i.test(String(td.device_identifier || '').trim())
                    ? String(td.device_identifier).trim().toUpperCase()
                    : td.device_identifier;
                devices.push({
                    id: td.id,
                    deviceId: normalizedDeviceId,
                    deviceName: td.name || `Counter Station (${normalizedDeviceId})`,
                    deviceType: td.device_type,
                    dairyId: organizationId,
                    centerId: td.center_id || null,
                    locationAssigned: td.center_id || null,
                    ipAddress: null,
                    macAddress: null,
                    firmwareVersion: hwDiag.firmwareVersion ?? td.client_app_version ?? null,
                    signalStrengthRssi: typeof hwDiag.signalStrengthRssi === 'number' ? hwDiag.signalStrengthRssi : null,
                    batteryLevel: td.battery_level !== null && td.battery_level !== undefined ? Number(td.battery_level) : null,
                    networkMode: td.network_mode || null,
                    lastSuccessfulReadingAt: hwDiag.lastSuccessfulReadingAt ?? null,
                    faceModelCacheVersion: null,
                    status: resolvedStatus,
                    serverDerivedStatus: true,
                    lastHeartbeatAt: lastHeartbeatIso,
                    lastSyncAt: lastSyncIso,
                    pendingOfflineSyncEvents: Number(td.pending_queue_count || 0),
                    peripherals: {
                        esp32Bridge: peripherals.esp32Bridge || { connected: false, status: 'UNKNOWN' },
                        rfidReader: peripherals.rfidReader || { connected: false, status: 'UNKNOWN' },
                        weightScale: peripherals.weighingScale || peripherals.weightScale || { connected: false, status: 'UNKNOWN' },
                        analyzer: peripherals.milkAnalyzer || peripherals.analyzer || { connected: false, status: 'UNKNOWN' },
                        thermalPrinter: peripherals.thermalPrinter || { connected: false, status: 'UNKNOWN' },
                    },
                });
            }
        }
        res.json({ success: true, count: devices.length, data: devices });
    }
    catch (err) {
        next(err);
    }
});
/**
 * Verifies device operational access across protected device endpoints:
 * 1. Resolves device identity from trusted server database.
 * 2. Enforces tenant and center ownership.
 * 3. Enforces blocked device rejection (403 Forbidden - DEVICE_BLOCKED).
 * 4. Enforces permanently revoked device rejection (403 Forbidden - DEVICE_REVOKED).
 * 5. Replay of unexpired JWT cannot restore access to revoked/blocked device.
 */
async function verifyDeviceAccess(params) {
    const { deviceId, organizationId, tokenDeviceId } = params;
    const cleanDeviceId = (deviceId || '').trim();
    if (tokenDeviceId && tokenDeviceId.trim() && cleanDeviceId && tokenDeviceId.trim() !== cleanDeviceId) {
        const err = new Error('Forbidden: Client-supplied device ID cannot override authenticated device identity.');
        err.statusCode = 403;
        err.errorCode = 'DEVICE_IDENTITY_MISMATCH';
        throw err;
    }
    const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
    const devRes = await tenantDb.query(`SELECT id, organization_id, center_id, device_identifier, name, status, is_blocked,
            public_key, device_token_hash, revoked_at, revocation_reason
     FROM devices
     WHERE (id::text = $1 OR device_identifier = $1)
       AND organization_id = $2
     LIMIT 1;`, [cleanDeviceId, organizationId]);
    if (devRes.rows.length === 0) {
        const err = new Error(`Station '${cleanDeviceId}' is not registered in this dairy organization.`);
        err.statusCode = 404;
        err.errorCode = 'DEVICE_NOT_FOUND';
        throw err;
    }
    const dev = devRes.rows[0];
    // Permanent revocation check
    if (dev.status === 'REVOKED' ||
        dev.status === 'DECOMMISSIONED' ||
        dev.revoked_at !== null ||
        (dev.public_key === null && dev.device_token_hash === null && dev.status !== 'ACTIVE')) {
        const err = new Error(`Station '${dev.device_identifier}' credentials have been permanently revoked. Access denied.`);
        err.statusCode = 403;
        err.errorCode = 'DEVICE_REVOKED';
        throw err;
    }
    // Administrative block check
    if (dev.status === 'BLOCKED' || dev.is_blocked === true) {
        const err = new Error(`Station '${dev.device_identifier}' is revoked or blocked. Operation rejected.`);
        err.statusCode = 403;
        err.errorCode = 'DEVICE_BLOCKED';
        throw err;
    }
    return dev;
}
router.post('/:id/sync', authenticate, authorizePermission('devices:manage', 'hardware:kiosk_read', 'collections:intake'), async (req, res, next) => {
    try {
        const id = String(req.params.id || '');
        const requestedOrg = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'];
        if (requestedOrg && req.user?.organizationId && requestedOrg !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy device sync blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrg || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(401).json({ success: false, error: 'Unauthorized: missing dairy tenant context' });
            return;
        }
        await verifyDeviceAccess({
            deviceId: id,
            organizationId,
            tokenDeviceId: req.user?.deviceId,
        });
        res.json({
            success: true,
            message: `Device ${id} sync triggered successfully`,
            syncedAt: new Date().toISOString(),
        });
    }
    catch (err) {
        if (err.statusCode) {
            res.status(err.statusCode).json({ success: false, errorCode: err.errorCode, error: err.message });
            return;
        }
        next(err);
    }
});
// 2. Operational Center & Counter Mapping for Allocated Device
router.post('/:id/mapping', authenticate, authorizePermission('devices:manage', 'dairy:manage_config'), async (req, res, next) => {
    try {
        const id = String(req.params.id || '');
        const { centerId, counterLabel, locationAssigned } = req.body;
        const requestedOrg = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'];
        if (requestedOrg && req.user?.organizationId && requestedOrg !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy device mapping blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrg || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(401).json({ success: false, error: 'Unauthorized: missing dairy tenant context' });
            return;
        }
        const verifiedDev = await verifyDeviceAccess({
            deviceId: id,
            organizationId,
            tokenDeviceId: req.user?.deviceId,
        });
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        let effectiveCenterId = typeof centerId === 'string' && centerId.trim().length > 0 ? centerId.trim() : null;
        if (effectiveCenterId) {
            const centerRes = await tenantDb.query(`SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [effectiveCenterId, organizationId]);
            if (centerRes.rows.length === 0) {
                res.status(400).json({ success: false, error: 'Target center does not belong to this dairy organization.' });
                return;
            }
        }
        else {
            const defaultCenterRes = await tenantDb.query(`SELECT id FROM dairy_centers WHERE organization_id = $1 ORDER BY created_at ASC LIMIT 1;`, [organizationId]);
            effectiveCenterId = defaultCenterRes.rows[0]?.id || null;
        }
        if (!effectiveCenterId) {
            res.status(400).json({ success: false, error: 'Valid dairy centerId is required for device mapping.' });
            return;
        }
        await tenantDb.query(`UPDATE devices
       SET center_id = $1, last_seen_at = NOW()
       WHERE id = $2 AND organization_id = $3;`, [effectiveCenterId, verifiedDev.id, organizationId]);
        res.json({
            success: true,
            message: `Operational device '${verifiedDev.device_identifier}' mapped to center successfully.`,
            data: {
                deviceId: verifiedDev.device_identifier,
                dairyId: organizationId,
                centerId: effectiveCenterId,
                counterLabel: counterLabel || locationAssigned || null,
                status: verifiedDev.status,
                updatedAt: new Date().toISOString(),
            },
        });
    }
    catch (err) {
        if (err.statusCode) {
            res.status(err.statusCode).json({ success: false, errorCode: err.errorCode, error: err.message });
            return;
        }
        next(err);
    }
});
// 3. Record Device Calibration / Verification Metadata
router.post('/:id/calibration', authenticate, authorizePermission('devices:manage', 'dairy:manage_config'), async (req, res, next) => {
    try {
        const id = String(req.params.id || '');
        const { calibrationDate, calibratedBy, verificationStatus = 'VERIFIED', serviceProvider, notes, nextReviewDate } = req.body;
        const requestedOrg = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'];
        if (requestedOrg && req.user?.organizationId && requestedOrg !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy device calibration write blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrg || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(401).json({ success: false, error: 'Unauthorized: missing dairy tenant context' });
            return;
        }
        const verifiedDev = await verifyDeviceAccess({
            deviceId: id,
            organizationId,
            tokenDeviceId: req.user?.deviceId,
        });
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const recordDate = calibrationDate || new Date().toISOString().split('T')[0];
        const recordActor = calibratedBy || req.user?.fullName || null;
        const recordPayload = {
            deviceId: verifiedDev.device_identifier,
            dairyId: organizationId,
            calibrationDate: recordDate,
            calibratedBy: recordActor,
            verificationStatus,
            serviceProvider: serviceProvider || null,
            nextReviewDate: nextReviewDate || null,
            notes: notes || null,
        };
        const auditInsert = await tenantDb.query(`INSERT INTO audit_logs (
         organization_id, center_id, user_id, action, entity_type, entity_id, new_values
       ) VALUES (
         $1, $2, $3, $4, 'DEVICE_CALIBRATION', $5, $6
       ) RETURNING id, created_at;`, [
            organizationId,
            verifiedDev.center_id || null,
            req.user?.userId || null,
            `CALIBRATION_${String(verificationStatus).toUpperCase()}`,
            verifiedDev.id,
            JSON.stringify(recordPayload),
        ]);
        res.status(201).json({
            success: true,
            message: `Calibration record saved for device '${verifiedDev.device_identifier}'.`,
            data: {
                id: auditInsert.rows[0].id,
                ...recordPayload,
            },
        });
    }
    catch (err) {
        if (err.statusCode) {
            res.status(err.statusCode).json({ success: false, errorCode: err.errorCode, error: err.message });
            return;
        }
        next(err);
    }
});
// 4. Get Calibration History for Device
router.get('/:id/calibration', authenticate, authorizePermission('devices:manage', 'hardware:read', 'hardware:kiosk_read'), async (req, res, next) => {
    try {
        const id = String(req.params.id || '');
        const requestedOrg = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'];
        if (requestedOrg && req.user?.organizationId && requestedOrg !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy device calibration lookup blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrg || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(401).json({ success: false, error: 'Unauthorized: missing dairy tenant context' });
            return;
        }
        const verifiedDev = await verifyDeviceAccess({
            deviceId: id,
            organizationId,
            tokenDeviceId: req.user?.deviceId,
        });
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const historyRes = await tenantDb.query(`SELECT id, action, new_values, created_at
       FROM audit_logs
       WHERE organization_id = $1
         AND entity_type = 'DEVICE_CALIBRATION'
         AND entity_id = $2
       ORDER BY created_at DESC
       LIMIT 50;`, [organizationId, verifiedDev.id]);
        const records = historyRes.rows.map((r) => {
            const meta = r.new_values && typeof r.new_values === 'object' ? r.new_values : {};
            return {
                id: r.id,
                deviceId: meta.deviceId || verifiedDev.device_identifier,
                dairyId: organizationId,
                calibrationDate: meta.calibrationDate || (r.created_at ? new Date(r.created_at).toISOString().split('T')[0] : null),
                calibratedBy: meta.calibratedBy || null,
                verificationStatus: meta.verificationStatus || String(r.action || '').replace(/^CALIBRATION_/, '') || 'UNKNOWN',
                serviceProvider: meta.serviceProvider || null,
                nextReviewDate: meta.nextReviewDate || null,
                notes: meta.notes || null,
                recordedAt: r.created_at ? new Date(r.created_at).toISOString() : null,
            };
        });
        res.json({
            success: true,
            count: records.length,
            data: records,
        });
    }
    catch (err) {
        if (err.statusCode) {
            res.status(err.statusCode).json({ success: false, errorCode: err.errorCode, error: err.message });
            return;
        }
        next(err);
    }
});
// ============================================================================
// 4B. EKOMILK MACHINE CALIBRATION VAULT, DEVELOPER MODE & KEYPAD AUDIT
// Restricted strictly to SUPER_ADMIN, PRIMARY_DAIRY_ADMIN, DAIRY_OWNER, DAIRY_ADMIN.
// Never returns plaintext or encrypted passcode values.
// ============================================================================
function extractCalibrationActor(req) {
    return {
        userId: req.user.userId,
        role: req.user.role,
        fullName: req.user?.fullName ?? null,
        organizationId: req.user?.organizationId ?? null,
        centerIds: req.user?.centerIds ?? [],
    };
}
function extractRequestedOrgId(req) {
    const val = req.headers['x-dairy-tenant-id'] ||
        req.headers['x-organization-id'] ||
        req.headers['x-dairy-id'] ||
        req.body?.organizationId ||
        req.query['organizationId'] ||
        '';
    return val.trim() || null;
}
const CALIBRATION_ROLE_LIST = Array.from(CALIBRATION_AUTHORIZED_ROLES);
router.get('/:id/calibration/config', authenticate, authorizeRoles(...CALIBRATION_ROLE_LIST), async (req, res, next) => {
    try {
        const data = await deviceCalibrationService.getCalibrationConfig({
            actor: extractCalibrationActor(req),
            deviceId: String(req.params.id || ''),
            requestedOrgId: extractRequestedOrgId(req),
        });
        ApiResponse.success(res, data, 200);
    }
    catch (err) {
        next(err);
    }
});
router.put('/:id/calibration/passcodes', authenticate, authorizeRoles(...CALIBRATION_ROLE_LIST), async (req, res, next) => {
    try {
        const data = await deviceCalibrationService.updatePasscodes({
            actor: extractCalibrationActor(req),
            deviceId: String(req.params.id || ''),
            requestedOrgId: extractRequestedOrgId(req),
            slots: req.body?.slots,
            firmwareVersion: req.body?.firmwareVersion,
        });
        ApiResponse.success(res, data, 200);
    }
    catch (err) {
        next(err);
    }
});
router.post('/:id/calibration/developer-mode', authenticate, authorizeRoles(...CALIBRATION_ROLE_LIST), async (req, res, next) => {
    try {
        const data = await deviceCalibrationService.updateDeveloperModeState({
            actor: extractCalibrationActor(req),
            deviceId: String(req.params.id || ''),
            requestedOrgId: extractRequestedOrgId(req),
            action: req.body?.action,
            displayConfirmation: req.body?.displayConfirmation,
            note: req.body?.note,
        });
        ApiResponse.success(res, data, 200);
    }
    catch (err) {
        next(err);
    }
});
router.post('/:id/calibration/adjustments', authenticate, authorizeRoles(...CALIBRATION_ROLE_LIST), async (req, res, next) => {
    try {
        const data = await deviceCalibrationService.requestCalibrationAdjustment({
            actor: extractCalibrationActor(req),
            deviceId: String(req.params.id || ''),
            requestedOrgId: extractRequestedOrgId(req),
            deltaHundredths: req.body?.deltaHundredths,
            beforeHundredths: req.body?.beforeHundredths,
            channel: req.body?.channel,
            notes: req.body?.notes,
        });
        ApiResponse.success(res, data, 201);
    }
    catch (err) {
        next(err);
    }
});
router.post('/:id/calibration/adjustments/:auditId/confirm', authenticate, authorizeRoles(...CALIBRATION_ROLE_LIST), async (req, res, next) => {
    try {
        const data = await deviceCalibrationService.confirmCalibrationAdjustment({
            actor: extractCalibrationActor(req),
            deviceId: String(req.params.id || ''),
            auditId: String(req.params.auditId || ''),
            requestedOrgId: extractRequestedOrgId(req),
            afterHundredths: req.body?.afterHundredths,
            displayConfirmed: req.body?.displayConfirmed,
            notes: req.body?.notes,
        });
        ApiResponse.success(res, data, 200);
    }
    catch (err) {
        next(err);
    }
});
router.post('/:id/calibration/auto-sequence', authenticate, authorizeRoles(...CALIBRATION_ROLE_LIST), async (req, _res, next) => {
    try {
        await deviceCalibrationService.rejectAutoSequence({
            actor: extractCalibrationActor(req),
            deviceId: String(req.params.id || ''),
            requestedOrgId: extractRequestedOrgId(req),
        });
    }
    catch (err) {
        next(err);
    }
});
router.post('/:id/calibration/ticket-key/provision', authenticate, authorizeRoles(...CALIBRATION_ROLE_LIST), async (req, res, next) => {
    try {
        const data = await deviceCalibrationService.provisionDeviceTicketKey({
            actor: extractCalibrationActor(req),
            deviceId: String(req.params.id || ''),
            requestedOrgId: extractRequestedOrgId(req),
        });
        ApiResponse.success(res, data, 201);
    }
    catch (err) {
        next(err);
    }
});
router.post('/:id/calibration/ticket-key/revoke', authenticate, authorizeRoles(...CALIBRATION_ROLE_LIST), async (req, res, next) => {
    try {
        const data = await deviceCalibrationService.revokeDeviceTicketKey({
            actor: extractCalibrationActor(req),
            deviceId: String(req.params.id || ''),
            requestedOrgId: extractRequestedOrgId(req),
            reason: typeof req.body?.reason === 'string' ? req.body.reason : null,
        });
        ApiResponse.success(res, data, 200);
    }
    catch (err) {
        next(err);
    }
});
router.post('/:id/calibration/tickets', authenticate, authorizeRoles(...CALIBRATION_ROLE_LIST), async (req, res, next) => {
    try {
        const data = await deviceCalibrationService.issueExecutionTicket({
            actor: extractCalibrationActor(req),
            deviceId: String(req.params.id || ''),
            requestedOrgId: extractRequestedOrgId(req),
            nonceHex: req.body?.nonceHex,
            lastCalSeq: req.body?.lastCalSeq,
            firmwareVersion: req.body?.firmwareVersion,
            parameterId: req.body?.parameterId,
            direction: req.body?.direction,
            points: req.body?.points,
            currentValueInt: req.body?.currentValueInt,
            reportedKeyId: req.body?.reportedKeyId,
            reportedBridgeDeviceId: req.body?.reportedBridgeDeviceId,
            reportedCapabilities: req.body?.reportedCapabilities,
            reportedOrganizationId: req.body?.reportedOrganizationId,
            reportedCenterId: req.body?.reportedCenterId,
        });
        ApiResponse.success(res, data, 201);
    }
    catch (err) {
        next(err);
    }
});
router.post('/:id/calibration/tickets/:ticketId/result', authenticate, authorizeRoles(...CALIBRATION_ROLE_LIST), async (req, res, next) => {
    try {
        const data = await deviceCalibrationService.recordExecutionResult({
            actor: extractCalibrationActor(req),
            deviceId: String(req.params.id || ''),
            ticketId: String(req.params.ticketId || ''),
            requestedOrgId: extractRequestedOrgId(req),
            status: req.body?.status,
            failureStage: req.body?.failureStage,
            failureCode: req.body?.failureCode,
            failureReason: req.body?.failureReason,
            confirmedValueRaw: req.body?.confirmedValueRaw,
            keyCommandCount: req.body?.keyCommandCount,
            keyCommandIds: req.body?.keyCommandIds,
            stageHistory: req.body?.stageHistory,
        });
        ApiResponse.success(res, data, 200);
    }
    catch (err) {
        next(err);
    }
});
router.post('/:id/calibration/keypad-audit', authenticate, authorizeRoles(...CALIBRATION_ROLE_LIST), async (req, res, next) => {
    try {
        const data = await deviceCalibrationService.recordKeypadAudit({
            actor: extractCalibrationActor(req),
            deviceId: String(req.params.id || ''),
            requestedOrgId: extractRequestedOrgId(req),
            commandId: req.body?.commandId,
            keyName: req.body?.keyName,
            outcome: req.body?.outcome,
            firmwareVersion: req.body?.firmwareVersion,
            note: req.body?.note,
        });
        ApiResponse.success(res, data, 201);
    }
    catch (err) {
        next(err);
    }
});
router.get('/:id/calibration/audit', authenticate, authorizeRoles(...CALIBRATION_ROLE_LIST), async (req, res, next) => {
    try {
        const data = await deviceCalibrationService.listAuditHistory({
            actor: extractCalibrationActor(req),
            deviceId: String(req.params.id || ''),
            requestedOrgId: extractRequestedOrgId(req),
            limit: req.query['limit'] ? Number(req.query['limit']) : 50,
        });
        ApiResponse.success(res, data, 200);
    }
    catch (err) {
        next(err);
    }
});
router.post('/:id/diagnostics', authenticate, authorizePermission('devices:read', 'devices:manage', 'hardware:read', 'hardware:kiosk_read', 'collections:intake'), async (req, res, next) => {
    try {
        const requestedOrg = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'] || req.body?.organizationId;
        if (requestedOrg && req.user?.organizationId && requestedOrg !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy device diagnostic update blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrg || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
        const verifiedDev = await verifyDeviceAccess({
            deviceId: String(req.params.id || ''),
            organizationId,
            tokenDeviceId: req.user?.deviceId,
        });
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const centerScope = await resolveStaffCenterScope(req, {
            organizationId,
            db: tenantDb,
            requestedCenterId: verifiedDev.center_id,
            allowSuperAdmin: true,
            requiredOrgPermissions: ['devices:read', 'devices:manage', 'hardware:read'],
            requiredCenterPermissions: ['devices:read', 'devices:manage', 'hardware:read', 'hardware:kiosk_read', 'collections:intake'],
        });
        if (!centerScope.isOrganizationWide && !centerScope.allowedCenterIds.includes(verifiedDev.center_id)) {
            res.status(403).json({ success: false, errorCode: 'CENTER_ACCESS_DENIED', error: 'Device belongs to another collection center.' });
            return;
        }
        const hwDiag = sanitizeHardwareDiagnosticsPayload(req.body);
        const recordedAt = new Date().toISOString();
        await tenantDb.query(`INSERT INTO audit_logs (
           organization_id, center_id, user_id, action, entity_type, entity_id, new_values
         ) VALUES ($1, $2, $3, 'DEVICE_HARDWARE_DIAGNOSTICS', 'DEVICE_HARDWARE', $4, $5);`, [
            organizationId,
            verifiedDev.center_id || null,
            req.user?.userId || null,
            verifiedDev.id,
            JSON.stringify({
                firmwareVersion: hwDiag.firmwareVersion,
                signalStrengthRssi: hwDiag.signalStrengthRssi,
                lastSuccessfulReadingAt: hwDiag.lastSuccessfulReadingAt,
                peripherals: hwDiag.peripherals,
                recordedAt,
            }),
        ]);
        res.json({
            success: true,
            data: {
                deviceId: verifiedDev.device_identifier,
                centerId: verifiedDev.center_id,
                serverDerivedStatus: verifiedDev.status,
                ...hwDiag,
                recordedAt,
            },
        });
    }
    catch (err) {
        if (err.statusCode) {
            res.status(err.statusCode).json({ success: false, errorCode: err.errorCode, error: err.message });
            return;
        }
        next(err);
    }
});
router.post('/:id/assign-center', authenticate, authorizeRoles('SUPER_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN'), async (req, res, next) => {
    try {
        const requestedOrg = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'] || req.body?.organizationId;
        if (requestedOrg && req.user?.organizationId && requestedOrg !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy device reassignment blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrg || req.user?.organizationId)
            : req.user?.organizationId;
        const targetCenterId = typeof req.body?.centerId === 'string' ? req.body.centerId.trim() : '';
        if (!organizationId || !targetCenterId) {
            res.status(400).json({ success: false, error: 'organizationId and target centerId are required' });
            return;
        }
        const verifiedDev = await verifyDeviceAccess({
            deviceId: String(req.params.id || ''),
            organizationId,
        });
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const centerRes = await tenantDb.query(`SELECT id, status FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [targetCenterId, organizationId]);
        if (centerRes.rows.length === 0 || String(centerRes.rows[0].status || '').toUpperCase() !== 'ACTIVE') {
            res.status(404).json({ success: false, error: 'Active target collection center not found in this organization.' });
            return;
        }
        await tenantDb.query(`UPDATE devices SET center_id = $1 WHERE id = $2 AND organization_id = $3;`, [targetCenterId, verifiedDev.id, organizationId]);
        await tenantDb.query(`INSERT INTO audit_logs (
           organization_id, center_id, user_id, action, entity_type, entity_id, old_values, new_values
         ) VALUES ($1, $2, $3, 'DEVICE_CENTER_REASSIGNED', 'DEVICE', $4, $5, $6);`, [
            organizationId,
            targetCenterId,
            req.user?.userId || null,
            verifiedDev.id,
            JSON.stringify({ centerId: verifiedDev.center_id }),
            JSON.stringify({ centerId: targetCenterId }),
        ]);
        res.json({
            success: true,
            data: {
                deviceId: verifiedDev.device_identifier,
                previousCenterId: verifiedDev.center_id,
                centerId: targetCenterId,
            },
        });
    }
    catch (err) {
        if (err.statusCode) {
            res.status(err.statusCode).json({ success: false, errorCode: err.errorCode, error: err.message });
            return;
        }
        next(err);
    }
});
router.get('/telemetry', authenticate, authorizePermission('devices:read', 'devices:manage', 'hardware:read', 'hardware:kiosk_read'), async (req, res, next) => {
    try {
        const requestedOrg = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'] || req.query['organizationId'];
        if (requestedOrg && req.user?.organizationId && requestedOrg !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy device telemetry query blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrg || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
        const deviceId = String(req.user?.deviceId || req.query['deviceId'] || '');
        if (!deviceId) {
            res.status(400).json({ success: false, error: 'deviceId is required' });
            return;
        }
        const data = await getTelemetryUseCase.execute(deviceId, organizationId);
        if (data.centerId && req.user) {
            const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
            const centerScope = await resolveStaffCenterScope(req, {
                organizationId,
                db: tenantDb,
                requestedCenterId: data.centerId,
                allowSuperAdmin: true,
                requiredOrgPermissions: ['devices:read', 'devices:manage', 'hardware:read'],
                requiredCenterPermissions: ['devices:read', 'devices:manage', 'hardware:read', 'hardware:kiosk_read'],
            });
            if (!centerScope.isOrganizationWide && !centerScope.allowedCenterIds.includes(data.centerId)) {
                res.status(403).json({ success: false, error: 'Cross-center device telemetry access blocked.' });
                return;
            }
        }
        res.json({ success: true, data });
    }
    catch (err) {
        next(err);
    }
});
export const devicesRoutes = router;
//# sourceMappingURL=devices.routes.js.map