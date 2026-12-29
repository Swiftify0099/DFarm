import crypto from 'node:crypto';
import { CALIBRATION_ERROR_CODES, EKOMILK_CAL_TICKET_TTL_SECONDS, EKOMILK_MACHINE_CALIBRATION_PROFILES, HARDWARE_SEQUENCE_NOT_VERIFIED_CODE, applyHundredthsDelta, calculateFixedPointDeltaInt, calculateFixedPointTargetInt, evaluateCalibrationReadiness, evaluateTicketKeyProvisioningState, formatFixedPointScaled, formatHundredths, isAllowedAdjustmentDeltaHundredths, isTargetValueInRange, isValidCalNonceHex, isValidCalibrationDirection, isValidCalibrationPointCount, isValidKeypadKey, matchesBridgeDeviceId, resolveEkomilkMachineProfile, } from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { DeviceCalibrationSecretVault, deviceCalibrationSecretVault, } from '../../infrastructure/security/DeviceCalibrationSecretVault.js';
import { AppError, ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors/app-error.js';
import { logger } from '../../shared/logger/index.js';
export const CALIBRATION_AUTHORIZED_ROLES = new Set([
    'SUPER_ADMIN',
    'PRIMARY_DAIRY_ADMIN',
    'DAIRY_OWNER',
    'DAIRY_ADMIN',
]);
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function normalizeRole(role) {
    return String(role || '').trim().toUpperCase();
}
function assertAuthorizedActor(actor) {
    const role = normalizeRole(actor.role);
    if (!CALIBRATION_AUTHORIZED_ROLES.has(role)) {
        throw new ForbiddenError('Only authorized Dairy Owner or Dairy Admin roles may access machine calibration settings or passcodes.', 'CALIBRATION_FORBIDDEN_ROLE');
    }
}
function resolveAuthoritativeOrgId(actor, requestedOrgId) {
    const role = normalizeRole(actor.role);
    const actorOrg = typeof actor.organizationId === 'string' ? actor.organizationId.trim() : '';
    const cleanRequested = typeof requestedOrgId === 'string' ? requestedOrgId.trim() : '';
    if (role === 'SUPER_ADMIN') {
        const target = cleanRequested || actorOrg;
        if (!target || !UUID_REGEX.test(target)) {
            throw new ValidationError('Valid target organizationId is required for calibration operations.');
        }
        return target;
    }
    if (!actorOrg || !UUID_REGEX.test(actorOrg)) {
        throw new ForbiddenError('Authenticated dairy organization context is required for machine calibration.', 'MISSING_ORGANIZATION_ID');
    }
    if (cleanRequested && cleanRequested.toLowerCase() !== actorOrg.toLowerCase()) {
        throw new ForbiddenError('Cross-organization calibration access denied.', 'CROSS_TENANT_ACCESS_DENIED');
    }
    return actorOrg;
}
function buildSlotMetadata(slot, row) {
    const encCol = `passcode_${slot}_enc`;
    const refCol = `passcode_${slot}_key_ref`;
    const updatedCol = `passcode_${slot}_updated_at`;
    const configured = Boolean(row && typeof row[encCol] === 'string' && row[encCol].length > 0);
    const rawUpdated = row ? row[updatedCol] : null;
    return {
        slot,
        configured,
        maskedDisplay: configured ? '••••••••' : null,
        updatedAt: rawUpdated ? new Date(rawUpdated).toISOString() : null,
        keyReference: configured && row[refCol] ? String(row[refCol]) : null,
    };
}
function isSchemaMissingError(err) {
    const code = String(err?.code || '');
    if (code === '42P01' || code === '42703')
        return true;
    const msg = String(err?.message || '').toLowerCase();
    return (msg.includes('relation "device_calibration_configs" does not exist') ||
        msg.includes('relation "device_calibration_audit_logs" does not exist') ||
        msg.includes('relation "device_calibration_execution_tickets" does not exist') ||
        (msg.includes('does not exist') && msg.includes('device_calibration_')));
}
function mapCalibrationFailure(err, stage, meta) {
    if (err instanceof AppError) {
        logger.warn({
            stage,
            code: err.code,
            statusCode: err.statusCode,
            organizationId: meta.organizationId ?? null,
            deviceId: meta.deviceId ?? null,
        }, 'Calibration operation rejected with structured error');
        throw err;
    }
    const pgCode = String(err?.code || '');
    if (isSchemaMissingError(err)) {
        logger.error({
            stage,
            pgCode: pgCode || 'SCHEMA_MISSING',
            organizationId: meta.organizationId ?? null,
            deviceId: meta.deviceId ?? null,
        }, 'Calibration database schema is not ready in tenant operational database');
        throw new AppError('Calibration database tables are not initialized for this dairy. Apply tenant migration 078 (and 080 for automatic execution tickets).', 503, CALIBRATION_ERROR_CODES.SCHEMA_NOT_READY);
    }
    if (pgCode === '23505') {
        logger.warn({
            stage,
            pgCode,
            organizationId: meta.organizationId ?? null,
            deviceId: meta.deviceId ?? null,
        }, 'Calibration ticket replay / duplicate constraint rejected');
        throw new AppError('Calibration nonce or sequence number has already been used (replay rejected).', 409, CALIBRATION_ERROR_CODES.TICKET_REPLAYED);
    }
    if (pgCode === '23503' || pgCode === '22P02') {
        logger.warn({
            stage,
            pgCode,
            organizationId: meta.organizationId ?? null,
            centerId: meta.centerId ?? null,
            deviceId: meta.deviceId ?? null,
        }, 'Calibration device/center/organization context rejected by database constraint');
        throw new AppError('Selected device, center, or dairy organization context is invalid.', 400, CALIBRATION_ERROR_CODES.DEVICE_CONTEXT_INVALID);
    }
    logger.error({
        stage,
        pgCode: pgCode || null,
        errName: err instanceof Error ? err.name : 'UnknownError',
        organizationId: meta.organizationId ?? null,
        deviceId: meta.deviceId ?? null,
    }, 'Calibration operation failed unexpectedly (exception details redacted)');
    throw new AppError('Unable to complete calibration vault operation. Check server logs and vault configuration.', 500, CALIBRATION_ERROR_CODES.SAVE_FAILED);
}
function mapConfigSummary(dev, row, organizationId, options) {
    const lastDelta = row && row.last_adjustment_hundredths !== null && row.last_adjustment_hundredths !== undefined
        ? Number(row.last_adjustment_hundredths)
        : null;
    const passcodes = [
        buildSlotMetadata(1, row),
        buildSlotMetadata(2, row),
        buildSlotMetadata(3, row),
    ];
    const allPasscodesConfigured = passcodes.every((p) => p.configured);
    const ticketKeyRevoked = Boolean(row && row.device_ticket_key_revoked_at);
    const ticketKeyProvisioned = Boolean(row &&
        typeof row.device_ticket_key_enc === 'string' &&
        row.device_ticket_key_enc.length > 0 &&
        !row.device_ticket_key_revoked_at);
    const fw = row?.firmware_version ? String(row.firmware_version) : null;
    const profile = options?.profile ?? resolveEkomilkMachineProfile(fw);
    const oemSequenceVerified = Boolean(profile?.oemSequenceVerified);
    const vault = deviceCalibrationSecretVault.getVaultReadiness();
    return {
        deviceId: String(dev.id),
        deviceIdentifier: String(dev.device_identifier),
        organizationId,
        centerId: String(dev.center_id),
        firmwareVersion: fw,
        passcodes,
        developerModeState: (row?.developer_mode_state || 'UNCONFIRMED'),
        developerModeConfirmedAt: row?.developer_mode_confirmed_at
            ? new Date(row.developer_mode_confirmed_at).toISOString()
            : null,
        developerModeConfirmedBy: row?.developer_mode_confirmed_by ? String(row.developer_mode_confirmed_by) : null,
        developerModeConfirmationNote: row?.developer_mode_confirmation_note
            ? String(row.developer_mode_confirmation_note)
            : null,
        automationStatus: oemSequenceVerified ? 'VERIFIED' : HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
        oemSequenceVerified,
        affectedChannelStatus: oemSequenceVerified ? 'PROFILE_VERIFIED' : 'UNVERIFIED_OEM_CHANNEL',
        lastAdjustmentChannel: row?.last_adjustment_channel ? String(row.last_adjustment_channel) : null,
        lastAdjustmentHundredths: lastDelta,
        lastAdjustmentFormatted: lastDelta !== null && Number.isSafeInteger(lastDelta)
            ? formatHundredths(lastDelta, { signed: true })
            : null,
        lastAdjustmentStatus: row?.last_adjustment_status ? String(row.last_adjustment_status) : null,
        updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
        profileId: profile?.profileId ?? null,
        machineProfile: profile,
        allPasscodesConfigured,
        ticketKeyProvisioned,
        ticketKeyRevoked,
        ticketKeyId: ticketKeyProvisioned && row?.device_ticket_key_id ? String(row.device_ticket_key_id) : null,
        vaultConfigured: vault.configured,
        vaultKeySource: vault.keySource,
        schemaReady: true,
        ticketSchemaReady: options?.ticketSchemaReady ?? true,
        calibrationReadiness: evaluateCalibrationReadiness({
            isAuthorizedOwnerOrAdmin: true,
            hasRegisteredActiveMachine: true,
            deviceRevokedOrBlocked: false,
            machineProfile: profile,
            bleConnected: true,
            bleMatchesSelectedDevice: true,
            allPasscodesConfigured,
            ticketKeyProvisioned,
            ticketKeyRevoked,
            selectedParameterId: null,
            direction: null,
            points: null,
        }),
    };
}
function mapAuditRow(row, deviceIdentifier) {
    const delta = row.delta_hundredths !== null && row.delta_hundredths !== undefined ? Number(row.delta_hundredths) : null;
    const before = row.before_hundredths !== null && row.before_hundredths !== undefined ? Number(row.before_hundredths) : null;
    const target = row.target_hundredths !== null && row.target_hundredths !== undefined ? Number(row.target_hundredths) : null;
    const after = row.after_hundredths !== null && row.after_hundredths !== undefined ? Number(row.after_hundredths) : null;
    return {
        id: String(row.id),
        deviceId: String(row.device_id),
        deviceIdentifier,
        actorUserId: row.actor_user_id ? String(row.actor_user_id) : null,
        actorRole: row.actor_role ? String(row.actor_role) : null,
        actorName: row.actor_name ? String(row.actor_name) : null,
        eventType: String(row.event_type),
        channel: row.channel ? String(row.channel) : null,
        deltaHundredths: delta,
        deltaFormatted: delta !== null && Number.isSafeInteger(delta) ? formatHundredths(delta, { signed: true }) : null,
        beforeHundredths: before,
        beforeFormatted: before !== null && Number.isSafeInteger(before) ? formatHundredths(before) : null,
        targetHundredths: target,
        targetFormatted: target !== null && Number.isSafeInteger(target) ? formatHundredths(target) : null,
        afterHundredths: after,
        afterFormatted: after !== null && Number.isSafeInteger(after) ? formatHundredths(after) : null,
        keypadCommandId: row.keypad_command_id !== null && row.keypad_command_id !== undefined ? Number(row.keypad_command_id) : null,
        keypadKey: row.keypad_key ? String(row.keypad_key) : null,
        verificationStatus: String(row.verification_status),
        developerModeState: row.developer_mode_state ? String(row.developer_mode_state) : null,
        notes: row.notes ? String(row.notes) : null,
        createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    };
}
export class DeviceCalibrationService {
    profiles;
    constructor(options) {
        this.profiles = options?.profiles ?? EKOMILK_MACHINE_CALIBRATION_PROFILES;
    }
    resolveProfile(firmwareVersion) {
        return resolveEkomilkMachineProfile(firmwareVersion, this.profiles);
    }
    async resolveDevice(tenantDb, deviceIdOrIdentifier, organizationId) {
        const cleanId = String(deviceIdOrIdentifier || '').trim();
        if (!cleanId) {
            throw new ValidationError('Device ID or identifier is required.');
        }
        const res = await tenantDb.query(`SELECT id, organization_id, center_id, device_identifier, name, status, is_blocked, revoked_at
       FROM devices
       WHERE (id::text = $1 OR device_identifier = $1)
         AND organization_id = $2
       ORDER BY CASE WHEN id::text = $1 THEN 0 ELSE 1 END
       LIMIT 1;`, [cleanId, organizationId]);
        if (res.rows.length === 0) {
            throw new NotFoundError(`Device '${cleanId}' is not registered in this dairy organization.`);
        }
        const dev = res.rows[0];
        if (dev.status === 'REVOKED' ||
            dev.status === 'DECOMMISSIONED' ||
            dev.revoked_at !== null) {
            throw new ForbiddenError(`Device '${dev.device_identifier}' has been permanently revoked.`, 'DEVICE_REVOKED');
        }
        if (dev.status === 'BLOCKED' || dev.is_blocked === true) {
            throw new ForbiddenError(`Device '${dev.device_identifier}' is blocked.`, 'DEVICE_BLOCKED');
        }
        if (!dev.id ||
            !UUID_REGEX.test(String(dev.id)) ||
            !dev.organization_id ||
            !UUID_REGEX.test(String(dev.organization_id)) ||
            !dev.center_id ||
            !UUID_REGEX.test(String(dev.center_id))) {
            throw new AppError('Selected machine is missing valid organization, center, or device identifiers.', 400, CALIBRATION_ERROR_CODES.DEVICE_CONTEXT_INVALID);
        }
        return dev;
    }
    async resolveAuditUserId(tenantDb, userId) {
        if (!userId || !UUID_REGEX.test(userId))
            return null;
        try {
            const r = await tenantDb.query(`SELECT id FROM users WHERE id = $1 LIMIT 1;`, [userId]);
            return r.rows.length > 0 ? String(r.rows[0].id) : null;
        }
        catch {
            return null;
        }
    }
    async appendAudit(tenantDb, params) {
        const safeActorId = await this.resolveAuditUserId(tenantDb, params.actor.userId);
        const sanitizedMeta = DeviceCalibrationSecretVault.stripSecretsFromObject({
            ...(params.metadata || {}),
            actorName: params.actor.fullName || null,
        });
        const ins = await tenantDb.query(`INSERT INTO device_calibration_audit_logs (
         organization_id, center_id, device_id, actor_user_id, actor_role,
         event_type, channel, delta_hundredths, before_hundredths, target_hundredths,
         after_hundredths, keypad_command_id, keypad_key, verification_status,
         developer_mode_state, notes, metadata
       ) VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8, $9, $10,
         $11, $12, $13, $14,
         $15, $16, $17::jsonb
       ) RETURNING *;`, [
            params.organizationId,
            params.centerId,
            params.deviceId,
            safeActorId,
            normalizeRole(params.actor.role),
            params.eventType,
            params.channel ?? null,
            params.deltaHundredths ?? null,
            params.beforeHundredths ?? null,
            params.targetHundredths ?? null,
            params.afterHundredths ?? null,
            params.keypadCommandId ?? null,
            params.keypadKey ?? null,
            params.verificationStatus,
            params.developerModeState ?? null,
            params.notes ? String(params.notes).slice(0, 500) : null,
            JSON.stringify(sanitizedMeta),
        ]);
        return ins.rows[0];
    }
    async getCalibrationConfig(params) {
        assertAuthorizedActor(params.actor);
        const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);
        try {
            const cfgRes = await tenantDb.query(`SELECT * FROM device_calibration_configs
         WHERE organization_id = $1 AND device_id = $2
         LIMIT 1;`, [organizationId, dev.id]);
            const row = cfgRes.rows[0] || null;
            let ticketSchemaReady = false;
            if (row) {
                ticketSchemaReady = 'device_ticket_key_enc' in row && 'last_cal_seq' in row;
            }
            else {
                try {
                    await tenantDb.query(`SELECT device_ticket_key_enc, last_cal_seq FROM device_calibration_configs LIMIT 0;`);
                    ticketSchemaReady = true;
                }
                catch (probeErr) {
                    if (String(probeErr?.code || '') === '42703') {
                        ticketSchemaReady = false;
                    }
                    else {
                        throw probeErr;
                    }
                }
            }
            await this.appendAudit(tenantDb, {
                organizationId,
                centerId: dev.center_id,
                deviceId: dev.id,
                actor: params.actor,
                eventType: 'PASSCODE_CONFIG_READ',
                verificationStatus: HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
                developerModeState: (row?.developer_mode_state || 'UNCONFIRMED'),
                notes: 'Calibration configuration metadata viewed (no secret values exposed).',
            });
            const fw = row?.firmware_version ? String(row.firmware_version) : null;
            return mapConfigSummary(dev, row, organizationId, {
                profile: this.resolveProfile(fw),
                ticketSchemaReady,
            });
        }
        catch (err) {
            mapCalibrationFailure(err, 'getCalibrationConfig', {
                organizationId,
                centerId: dev.center_id,
                deviceId: dev.id,
            });
        }
    }
    async updatePasscodes(params) {
        assertAuthorizedActor(params.actor);
        const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);
        if (!Array.isArray(params.slots) || params.slots.length === 0 || params.slots.length > 3) {
            throw new ValidationError('Provide between 1 and 3 passcode slot updates.');
        }
        const seenSlots = new Set();
        for (const item of params.slots) {
            if (!item || ![1, 2, 3].includes(item.slot)) {
                throw new ValidationError('Passcode slot must be 1, 2, or 3.');
            }
            if (seenSlots.has(item.slot)) {
                throw new ValidationError(`Duplicate passcode slot ${item.slot} in request.`);
            }
            seenSlots.add(item.slot);
            if (!item.clear) {
                try {
                    DeviceCalibrationSecretVault.validatePasscodeInput(item.value);
                }
                catch (err) {
                    throw new ValidationError(err?.message || `Invalid passcode for slot ${item.slot}.`);
                }
            }
        }
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);
        try {
            return await tenantDb.withTransaction(async (tx) => {
                const existingRes = await tx.query(`SELECT * FROM device_calibration_configs
           WHERE organization_id = $1 AND device_id = $2
           LIMIT 1;`, [organizationId, dev.id]);
                const existing = existingRes.rows[0] || null;
                const safeActorId = await this.resolveAuditUserId(tx, params.actor.userId);
                const updates = {
                    1: {
                        enc: existing?.passcode_1_enc ?? null,
                        ref: existing?.passcode_1_key_ref ?? null,
                        updatedAt: existing?.passcode_1_updated_at ?? null,
                    },
                    2: {
                        enc: existing?.passcode_2_enc ?? null,
                        ref: existing?.passcode_2_key_ref ?? null,
                        updatedAt: existing?.passcode_2_updated_at ?? null,
                    },
                    3: {
                        enc: existing?.passcode_3_enc ?? null,
                        ref: existing?.passcode_3_key_ref ?? null,
                        updatedAt: existing?.passcode_3_updated_at ?? null,
                    },
                };
                const changedSlots = [];
                const clearedSlots = [];
                const nowIso = new Date().toISOString();
                for (const item of params.slots) {
                    const slot = item.slot;
                    if (item.clear) {
                        updates[slot] = { enc: null, ref: null, updatedAt: null };
                        clearedSlots.push(slot);
                    }
                    else {
                        const encrypted = deviceCalibrationSecretVault.encryptPasscode(item.value, {
                            organizationId,
                            centerId: dev.center_id,
                            deviceId: dev.id,
                            slot,
                        });
                        updates[slot] = { enc: encrypted.envelope, ref: encrypted.keyReference, updatedAt: nowIso };
                        changedSlots.push(slot);
                    }
                }
                const fw = typeof params.firmwareVersion === 'string' && params.firmwareVersion.trim()
                    ? params.firmwareVersion.trim().slice(0, 64)
                    : existing?.firmware_version ?? null;
                let savedRow;
                if (existing) {
                    const uRes = await tx.query(`UPDATE device_calibration_configs
             SET passcode_1_enc = $1, passcode_1_key_ref = $2, passcode_1_updated_at = $3,
                 passcode_2_enc = $4, passcode_2_key_ref = $5, passcode_2_updated_at = $6,
                 passcode_3_enc = $7, passcode_3_key_ref = $8, passcode_3_updated_at = $9,
                 firmware_version = $10,
                 updated_by = $11,
                 updated_at = NOW()
             WHERE organization_id = $12 AND device_id = $13
             RETURNING *;`, [
                        updates[1].enc, updates[1].ref, updates[1].updatedAt,
                        updates[2].enc, updates[2].ref, updates[2].updatedAt,
                        updates[3].enc, updates[3].ref, updates[3].updatedAt,
                        fw,
                        safeActorId,
                        organizationId,
                        dev.id,
                    ]);
                    savedRow = uRes.rows[0];
                }
                else {
                    const iRes = await tx.query(`INSERT INTO device_calibration_configs (
               organization_id, center_id, device_id,
               passcode_1_enc, passcode_1_key_ref, passcode_1_updated_at,
               passcode_2_enc, passcode_2_key_ref, passcode_2_updated_at,
               passcode_3_enc, passcode_3_key_ref, passcode_3_updated_at,
               developer_mode_state, automation_status, firmware_version, updated_by
             ) VALUES (
               $1, $2, $3,
               $4, $5, $6,
               $7, $8, $9,
               $10, $11, $12,
               'UNCONFIRMED', 'HARDWARE_SEQUENCE_NOT_VERIFIED', $13, $14
             ) RETURNING *;`, [
                        organizationId,
                        dev.center_id,
                        dev.id,
                        updates[1].enc, updates[1].ref, updates[1].updatedAt,
                        updates[2].enc, updates[2].ref, updates[2].updatedAt,
                        updates[3].enc, updates[3].ref, updates[3].updatedAt,
                        fw,
                        safeActorId,
                    ]);
                    savedRow = iRes.rows[0];
                }
                if (changedSlots.length > 0) {
                    await this.appendAudit(tx, {
                        organizationId,
                        centerId: dev.center_id,
                        deviceId: dev.id,
                        actor: params.actor,
                        eventType: 'PASSCODE_UPDATED',
                        verificationStatus: HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
                        notes: `Encrypted passcode slot(s) [${changedSlots.join(', ')}] updated in vault (values redacted).`,
                        metadata: { slotsUpdated: changedSlots },
                    });
                }
                if (clearedSlots.length > 0) {
                    await this.appendAudit(tx, {
                        organizationId,
                        centerId: dev.center_id,
                        deviceId: dev.id,
                        actor: params.actor,
                        eventType: 'PASSCODE_CLEARED',
                        verificationStatus: 'OPERATOR_CONFIRMED',
                        notes: `Passcode slot(s) [${clearedSlots.join(', ')}] cleared from vault.`,
                        metadata: { slotsCleared: clearedSlots },
                    });
                }
                const savedFw = savedRow?.firmware_version ? String(savedRow.firmware_version) : null;
                return mapConfigSummary(dev, savedRow, organizationId, {
                    profile: this.resolveProfile(savedFw),
                    ticketSchemaReady: Boolean(savedRow && 'device_ticket_key_enc' in savedRow),
                });
            });
        }
        catch (err) {
            mapCalibrationFailure(err, 'updatePasscodes', {
                organizationId,
                centerId: dev.center_id,
                deviceId: dev.id,
            });
        }
    }
    async updateDeveloperModeState(params) {
        assertAuthorizedActor(params.actor);
        const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);
        if (!['CONFIRM_ON', 'CONFIRM_OFF', 'CLEAR_CONFIRMATION'].includes(params.action)) {
            throw new ValidationError('Invalid Developer Mode action.');
        }
        if (params.action === 'CONFIRM_ON' && params.displayConfirmation !== true) {
            throw new ValidationError('Developer Mode cannot be marked ON without explicit operator confirmation from the analyzer display.');
        }
        const nextState = params.action === 'CONFIRM_ON'
            ? 'OPERATOR_CONFIRMED_ON'
            : params.action === 'CONFIRM_OFF'
                ? 'OFF'
                : 'UNCONFIRMED';
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);
        try {
            return await tenantDb.withTransaction(async (tx) => {
                const safeActorId = await this.resolveAuditUserId(tx, params.actor.userId);
                const cleanNote = params.note ? String(params.note).trim().slice(0, 400) : null;
                const confirmedAt = params.action === 'CLEAR_CONFIRMATION' ? null : new Date().toISOString();
                const existingRes = await tx.query(`SELECT id FROM device_calibration_configs WHERE organization_id = $1 AND device_id = $2 LIMIT 1;`, [organizationId, dev.id]);
                let savedRow;
                if (existingRes.rows.length > 0) {
                    const uRes = await tx.query(`UPDATE device_calibration_configs
             SET developer_mode_state = $1,
                 developer_mode_confirmed_at = $2,
                 developer_mode_confirmed_by = $3,
                 developer_mode_confirmation_note = $4,
                 updated_by = $3,
                 updated_at = NOW()
             WHERE organization_id = $5 AND device_id = $6
             RETURNING *;`, [nextState, confirmedAt, safeActorId, cleanNote, organizationId, dev.id]);
                    savedRow = uRes.rows[0];
                }
                else {
                    const iRes = await tx.query(`INSERT INTO device_calibration_configs (
               organization_id, center_id, device_id,
               developer_mode_state, developer_mode_confirmed_at, developer_mode_confirmed_by,
               developer_mode_confirmation_note, automation_status, updated_by
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'HARDWARE_SEQUENCE_NOT_VERIFIED', $6)
             RETURNING *;`, [organizationId, dev.center_id, dev.id, nextState, confirmedAt, safeActorId, cleanNote]);
                    savedRow = iRes.rows[0];
                }
                await this.appendAudit(tx, {
                    organizationId,
                    centerId: dev.center_id,
                    deviceId: dev.id,
                    actor: params.actor,
                    eventType: params.action === 'CLEAR_CONFIRMATION' ? 'DEVELOPER_MODE_CLEARED' : 'DEVELOPER_MODE_CONFIRMED',
                    verificationStatus: 'OPERATOR_CONFIRMED',
                    developerModeState: nextState,
                    notes: cleanNote ||
                        (nextState === 'OPERATOR_CONFIRMED_ON'
                            ? 'Operator attested Developer Mode ON via analyzer display.'
                            : nextState === 'OFF'
                                ? 'Operator attested Developer Mode OFF via analyzer display.'
                                : 'Developer Mode confirmation cleared.'),
                });
                return mapConfigSummary(dev, savedRow, organizationId);
            });
        }
        catch (err) {
            mapCalibrationFailure(err, 'updateDeveloperModeState', {
                organizationId,
                centerId: dev.center_id,
                deviceId: dev.id,
            });
        }
    }
    async requestCalibrationAdjustment(params) {
        assertAuthorizedActor(params.actor);
        const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);
        if (!isAllowedAdjustmentDeltaHundredths(params.deltaHundredths)) {
            throw new ValidationError('Calibration adjustment delta must be exact fixed-point integer +10 (+0.10) or -10 (-0.10) hundredths.');
        }
        const deltaHundredths = params.deltaHundredths;
        let beforeHundredths = null;
        let targetHundredths = null;
        if (params.beforeHundredths !== undefined && params.beforeHundredths !== null) {
            if (typeof params.beforeHundredths !== 'number' || !Number.isSafeInteger(params.beforeHundredths)) {
                throw new ValidationError('beforeHundredths must be a safe integer in hundredths (never a float).');
            }
            beforeHundredths = params.beforeHundredths;
            targetHundredths = applyHundredthsDelta(beforeHundredths, deltaHundredths);
        }
        const safeChannel = typeof params.channel === 'string' && params.channel.trim()
            ? params.channel.trim().replace(/[^A-Za-z0-9_ -]/g, '').slice(0, 40)
            : 'UNVERIFIED_OEM_CHANNEL';
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);
        try {
            return await tenantDb.withTransaction(async (tx) => {
                const cfgRes = await tx.query(`SELECT developer_mode_state FROM device_calibration_configs
           WHERE organization_id = $1 AND device_id = $2 LIMIT 1;`, [organizationId, dev.id]);
                const devModeState = (cfgRes.rows[0]?.developer_mode_state || 'UNCONFIRMED');
                // Never save adjustment as applied until machine-side verification is recorded!
                const auditRow = await this.appendAudit(tx, {
                    organizationId,
                    centerId: dev.center_id,
                    deviceId: dev.id,
                    actor: params.actor,
                    eventType: 'CALIBRATION_ADJUSTMENT_REQUESTED',
                    channel: safeChannel,
                    deltaHundredths,
                    beforeHundredths,
                    targetHundredths,
                    afterHundredths: null,
                    verificationStatus: HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
                    developerModeState: devModeState,
                    notes: params.notes?.trim() ||
                        `Manual adjustment ${formatHundredths(deltaHundredths, { signed: true })} requested; automatic OEM sequence gated (${HARDWARE_SEQUENCE_NOT_VERIFIED_CODE}).`,
                });
                const safeActorId = await this.resolveAuditUserId(tx, params.actor.userId);
                const existing = await tx.query(`SELECT id FROM device_calibration_configs WHERE organization_id = $1 AND device_id = $2 LIMIT 1;`, [organizationId, dev.id]);
                if (existing.rows.length > 0) {
                    await tx.query(`UPDATE device_calibration_configs
             SET last_adjustment_channel = $1,
                 last_adjustment_hundredths = $2,
                 last_adjustment_status = $3,
                 updated_by = $4,
                 updated_at = NOW()
             WHERE organization_id = $5 AND device_id = $6;`, [safeChannel, deltaHundredths, 'PENDING_HARDWARE_VERIFICATION', safeActorId, organizationId, dev.id]);
                }
                else {
                    await tx.query(`INSERT INTO device_calibration_configs (
               organization_id, center_id, device_id,
               last_adjustment_channel, last_adjustment_hundredths, last_adjustment_status,
               developer_mode_state, automation_status, updated_by
             ) VALUES ($1, $2, $3, $4, $5, 'PENDING_HARDWARE_VERIFICATION', 'UNCONFIRMED', 'HARDWARE_SEQUENCE_NOT_VERIFIED', $6);`, [organizationId, dev.center_id, dev.id, safeChannel, deltaHundredths, safeActorId]);
                }
                return {
                    auditEntry: mapAuditRow(auditRow, dev.device_identifier),
                    status: HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
                    savedAsApplied: false,
                };
            });
        }
        catch (err) {
            mapCalibrationFailure(err, 'requestCalibrationAdjustment', {
                organizationId,
                centerId: dev.center_id,
                deviceId: dev.id,
            });
        }
    }
    async confirmCalibrationAdjustment(params) {
        assertAuthorizedActor(params.actor);
        const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);
        if (params.displayConfirmed !== true) {
            throw new ValidationError('Explicit analyzer display confirmation is required to record a verified calibration result.');
        }
        if (typeof params.afterHundredths !== 'number' || !Number.isSafeInteger(params.afterHundredths)) {
            throw new ValidationError('afterHundredths must be a safe integer in hundredths.');
        }
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);
        try {
            return await tenantDb.withTransaction(async (tx) => {
                const origRes = await tx.query(`SELECT * FROM device_calibration_audit_logs
           WHERE id = $1 AND organization_id = $2 AND device_id = $3
             AND event_type = 'CALIBRATION_ADJUSTMENT_REQUESTED'
           LIMIT 1;`, [params.auditId, organizationId, dev.id]);
                if (origRes.rows.length === 0) {
                    throw new NotFoundError('Pending calibration adjustment audit record not found for this device.');
                }
                const orig = origRes.rows[0];
                const auditRow = await this.appendAudit(tx, {
                    organizationId,
                    centerId: dev.center_id,
                    deviceId: dev.id,
                    actor: params.actor,
                    eventType: 'CALIBRATION_ADJUSTMENT_VERIFIED',
                    channel: orig.channel,
                    deltaHundredths: orig.delta_hundredths !== null ? Number(orig.delta_hundredths) : null,
                    beforeHundredths: orig.before_hundredths !== null ? Number(orig.before_hundredths) : null,
                    targetHundredths: orig.target_hundredths !== null ? Number(orig.target_hundredths) : null,
                    afterHundredths: params.afterHundredths,
                    verificationStatus: 'OPERATOR_CONFIRMED',
                    developerModeState: orig.developer_mode_state,
                    notes: params.notes?.trim() || 'Operator confirmed resulting analyzer display value.',
                    metadata: { requestAuditId: params.auditId },
                });
                const safeActorId = await this.resolveAuditUserId(tx, params.actor.userId);
                await tx.query(`UPDATE device_calibration_configs
           SET last_adjustment_status = 'OPERATOR_CONFIRMED',
               updated_by = $1,
               updated_at = NOW()
           WHERE organization_id = $2 AND device_id = $3;`, [safeActorId, organizationId, dev.id]);
                return mapAuditRow(auditRow, dev.device_identifier);
            });
        }
        catch (err) {
            mapCalibrationFailure(err, 'confirmCalibrationAdjustment', {
                organizationId,
                centerId: dev.center_id,
                deviceId: dev.id,
            });
        }
    }
    async rejectAutoSequence(params) {
        assertAuthorizedActor(params.actor);
        const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);
        try {
            await this.appendAudit(tenantDb, {
                organizationId,
                centerId: dev.center_id,
                deviceId: dev.id,
                actor: params.actor,
                eventType: 'AUTO_SEQUENCE_BLOCKED',
                verificationStatus: HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
                notes: 'Automatic passcode / Developer Mode BLE sequence rejected because OEM key sequence is not physically verified.',
            });
        }
        catch (err) {
            mapCalibrationFailure(err, 'rejectAutoSequence', {
                organizationId,
                centerId: dev.center_id,
                deviceId: dev.id,
            });
        }
        throw new AppError('Automatic passcode and Developer Mode sequence execution is disabled until the OEM analyzer key sequence is physically verified.', 409, HARDWARE_SEQUENCE_NOT_VERIFIED_CODE);
    }
    async recordKeypadAudit(params) {
        assertAuthorizedActor(params.actor);
        const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);
        if (!isValidKeypadKey(params.keyName)) {
            throw new ValidationError('keyName must be one of MODE, UP, DOWN, OK.');
        }
        const cleanKeyName = params.keyName;
        const allowedOutcomes = new Set(['PENDING', 'ACK_SUCCESS', 'TIMEOUT', 'DISCONNECTED', 'BUSY', 'REJECTED', 'ERROR']);
        const cleanOutcome = String(params.outcome || '').toUpperCase();
        if (!allowedOutcomes.has(cleanOutcome)) {
            throw new ValidationError('Invalid keypad command outcome.');
        }
        const cmdId = typeof params.commandId === 'number' && Number.isSafeInteger(params.commandId) && params.commandId >= 0
            ? params.commandId
            : null;
        const cleanFirmwareVersion = typeof params.firmwareVersion === 'string' && params.firmwareVersion.trim()
            ? params.firmwareVersion.trim().slice(0, 64)
            : null;
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);
        try {
            return await tenantDb.withTransaction(async (tx) => {
                const auditRow = await this.appendAudit(tx, {
                    organizationId,
                    centerId: dev.center_id,
                    deviceId: dev.id,
                    actor: params.actor,
                    eventType: 'KEYPAD_COMMAND_ATTEMPT',
                    keypadCommandId: cmdId,
                    keypadKey: cleanKeyName,
                    verificationStatus: cleanOutcome,
                    notes: params.note ? String(params.note).slice(0, 300) : null,
                    metadata: {
                        firmwareVersion: cleanFirmwareVersion,
                    },
                });
                if (cleanFirmwareVersion) {
                    const safeActorId = await this.resolveAuditUserId(tx, params.actor.userId);
                    await tx.query(`INSERT INTO device_calibration_configs (
               organization_id, center_id, device_id, firmware_version, updated_by
             ) VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (organization_id, device_id) DO UPDATE SET
               firmware_version = EXCLUDED.firmware_version,
               updated_by = EXCLUDED.updated_by,
               updated_at = NOW();`, [organizationId, dev.center_id, dev.id, cleanFirmwareVersion, safeActorId]);
                }
                return mapAuditRow(auditRow, dev.device_identifier);
            });
        }
        catch (err) {
            mapCalibrationFailure(err, 'recordKeypadAudit', {
                organizationId,
                centerId: dev.center_id,
                deviceId: dev.id,
            });
        }
    }
    async listAuditHistory(params) {
        assertAuthorizedActor(params.actor);
        const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);
        const safeLimit = Math.max(1, Math.min(100, Number(params.limit ?? 50)));
        try {
            const res = await tenantDb.query(`SELECT l.*, u.full_name AS actor_name
         FROM device_calibration_audit_logs l
         LEFT JOIN users u ON u.id = l.actor_user_id
         WHERE l.organization_id = $1 AND l.device_id = $2
         ORDER BY l.created_at DESC
         LIMIT $3;`, [organizationId, dev.id, safeLimit]);
            return res.rows.map((r) => mapAuditRow(r, dev.device_identifier));
        }
        catch (err) {
            mapCalibrationFailure(err, 'listAuditHistory', {
                organizationId,
                centerId: dev.center_id,
                deviceId: dev.id,
            });
        }
    }
    /**
     * Provisions a unique CSPRNG 256-bit execution-ticket key for a single registered ESP32 bridge.
     * Stored encrypted at rest (AES-256-GCM bound to org+center+device+TICKET_KEY).
     * The raw hex key is returned ONE TIME ONLY for offline ESP32 NVS (`dfarm-sec`) provisioning.
     */
    async provisionDeviceTicketKey(params) {
        assertAuthorizedActor(params.actor);
        const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);
        const generated = DeviceCalibrationSecretVault.generateDeviceTicketKey();
        let encryptedEnvelope;
        try {
            encryptedEnvelope = deviceCalibrationSecretVault.encryptDeviceSecret(generated.deviceKeyHex, {
                organizationId,
                centerId: dev.center_id,
                deviceId: dev.id,
                purpose: 'TICKET_KEY',
            }).envelope;
        }
        catch (err) {
            mapCalibrationFailure(err, 'provisionDeviceTicketKey.encrypt', {
                organizationId,
                centerId: dev.center_id,
                deviceId: dev.id,
            });
        }
        try {
            const provisionedAt = new Date().toISOString();
            await tenantDb.withTransaction(async (tx) => {
                const safeActorId = await this.resolveAuditUserId(tx, params.actor.userId);
                const existing = await tx.query(`SELECT id FROM device_calibration_configs WHERE organization_id = $1 AND device_id = $2 LIMIT 1;`, [organizationId, dev.id]);
                if (existing.rows.length > 0) {
                    await tx.query(`UPDATE device_calibration_configs
             SET device_ticket_key_enc = $1,
                 device_ticket_key_id = $2,
                 device_ticket_key_provisioned_at = $3,
                 device_ticket_key_revoked_at = NULL,
                 updated_by = $4,
                 updated_at = NOW()
             WHERE organization_id = $5 AND device_id = $6;`, [encryptedEnvelope, generated.keyId, provisionedAt, safeActorId, organizationId, dev.id]);
                }
                else {
                    await tx.query(`INSERT INTO device_calibration_configs (
               organization_id, center_id, device_id,
               device_ticket_key_enc, device_ticket_key_id, device_ticket_key_provisioned_at,
               developer_mode_state, automation_status, updated_by
             ) VALUES (
               $1, $2, $3,
               $4, $5, $6,
               'UNCONFIRMED', 'HARDWARE_SEQUENCE_NOT_VERIFIED', $7
             );`, [organizationId, dev.center_id, dev.id, encryptedEnvelope, generated.keyId, provisionedAt, safeActorId]);
                }
                await this.appendAudit(tx, {
                    organizationId,
                    centerId: dev.center_id,
                    deviceId: dev.id,
                    actor: params.actor,
                    eventType: 'TICKET_KEY_PROVISIONED',
                    verificationStatus: 'OPERATOR_CONFIRMED',
                    notes: `Unique per-device execution ticket key provisioned (keyId=${generated.keyId}; secret never logged).`,
                    metadata: { keyId: generated.keyId, nvsNamespace: 'dfarm-sec' },
                });
            });
            return {
                deviceId: String(dev.id),
                deviceIdentifier: String(dev.device_identifier),
                organizationId,
                centerId: String(dev.center_id),
                keyId: generated.keyId,
                deviceKeyHex: generated.deviceKeyHex,
                nvsNamespace: 'dfarm-sec',
                provisionedAt,
            };
        }
        catch (err) {
            mapCalibrationFailure(err, 'provisionDeviceTicketKey.save', {
                organizationId,
                centerId: dev.center_id,
                deviceId: dev.id,
            });
        }
    }
    /**
     * Revokes the active per-device execution ticket key without deleting audit history.
     * Subsequent ticket issuance fails closed with SERVER_KEY_REVOKED until rotated & re-flashed.
     */
    async revokeDeviceTicketKey(params) {
        assertAuthorizedActor(params.actor);
        const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);
        const cleanReason = params.reason ? String(params.reason).trim().slice(0, 300) : null;
        try {
            const revokedAt = new Date().toISOString();
            return await tenantDb.withTransaction(async (tx) => {
                const cfgRes = await tx.query(`SELECT device_ticket_key_id FROM device_calibration_configs
           WHERE organization_id = $1 AND device_id = $2 LIMIT 1;`, [organizationId, dev.id]);
                const keyId = cfgRes.rows[0]?.device_ticket_key_id
                    ? String(cfgRes.rows[0].device_ticket_key_id)
                    : null;
                if (!cfgRes.rows.length || !keyId) {
                    throw new AppError('No execution ticket key is currently stored for this device.', 409, CALIBRATION_ERROR_CODES.SERVER_KEY_NOT_PROVISIONED);
                }
                const safeActorId = await this.resolveAuditUserId(tx, params.actor.userId);
                await tx.query(`UPDATE device_calibration_configs
           SET device_ticket_key_revoked_at = $1,
               updated_by = $2,
               updated_at = NOW()
           WHERE organization_id = $3 AND device_id = $4;`, [revokedAt, safeActorId, organizationId, dev.id]);
                await this.appendAudit(tx, {
                    organizationId,
                    centerId: dev.center_id,
                    deviceId: dev.id,
                    actor: params.actor,
                    eventType: 'TICKET_KEY_REVOKED',
                    verificationStatus: 'OPERATOR_CONFIRMED',
                    notes: cleanReason || `Per-device execution ticket key revoked (keyId=${keyId}).`,
                    metadata: { keyId, revokedAt },
                });
                return {
                    deviceId: String(dev.id),
                    deviceIdentifier: String(dev.device_identifier),
                    keyId,
                    revoked: true,
                    revokedAt,
                };
            });
        }
        catch (err) {
            mapCalibrationFailure(err, 'revokeDeviceTicketKey', {
                organizationId,
                centerId: dev.center_id,
                deviceId: dev.id,
            });
        }
    }
    /**
     * Issues a one-time, device-bound, AES-256-GCM encrypted calibration execution ticket.
     * NEVER returns plaintext passcodes to the browser.
     * Strictly blocked with 409 HARDWARE_SEQUENCE_NOT_VERIFIED until a physically verified
     * OEM machine/firmware calibration profile exists.
     * Also requires live ESP32 nonce preflight evidence (`reportedKeyId`, `reportedCapabilities`,
     * `reportedBridgeDeviceId`) so a database flag alone can never authorize ticket issuance.
     */
    async issueExecutionTicket(params) {
        assertAuthorizedActor(params.actor);
        const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);
        const cleanNonce = typeof params.nonceHex === 'string' ? params.nonceHex.trim().toUpperCase() : '';
        if (!isValidCalNonceHex(cleanNonce)) {
            throw new AppError('A valid 32-hex-character single-use BLE nonce from the ESP32 bridge is required.', 400, CALIBRATION_ERROR_CODES.TICKET_INVALID);
        }
        const deviceLastSeq = typeof params.lastCalSeq === 'number' && Number.isInteger(params.lastCalSeq) && params.lastCalSeq >= 0
            ? params.lastCalSeq
            : 0;
        try {
            return await tenantDb.withTransaction(async (tx) => {
                const cfgRes = await tx.query(`SELECT * FROM device_calibration_configs
           WHERE organization_id = $1 AND device_id = $2
           LIMIT 1;`, [organizationId, dev.id]);
                const cfg = cfgRes.rows[0] || null;
                const effectiveFw = typeof params.firmwareVersion === 'string' && params.firmwareVersion.trim()
                    ? params.firmwareVersion.trim().slice(0, 64)
                    : cfg?.firmware_version
                        ? String(cfg.firmware_version)
                        : null;
                const profile = this.resolveProfile(effectiveFw);
                if (!profile) {
                    await this.appendAudit(tx, {
                        organizationId,
                        centerId: dev.center_id,
                        deviceId: dev.id,
                        actor: params.actor,
                        eventType: 'CALIBRATION_TICKET_BLOCKED',
                        verificationStatus: CALIBRATION_ERROR_CODES.PROFILE_UNSUPPORTED,
                        notes: `Rejected execution ticket: unsupported machine/firmware profile (${effectiveFw || 'unknown'}).`,
                    });
                    throw new AppError('Connected machine firmware does not match a supported calibration profile.', 409, CALIBRATION_ERROR_CODES.PROFILE_UNSUPPORTED);
                }
                if (!profile.oemSequenceVerified) {
                    await this.appendAudit(tx, {
                        organizationId,
                        centerId: dev.center_id,
                        deviceId: dev.id,
                        actor: params.actor,
                        eventType: 'CALIBRATION_TICKET_BLOCKED',
                        verificationStatus: HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
                        notes: 'Rejected execution ticket: OEM calibration menu sequence is not physically verified.',
                    });
                    throw new AppError('Automatic calibration is disabled until the exact EKOMILK menu and 3-passcode sequence is physically bench-verified.', 409, HARDWARE_SEQUENCE_NOT_VERIFIED_CODE);
                }
                const paramId = typeof params.parameterId === 'string' ? params.parameterId.trim() : '';
                const paramProfile = profile.parameters.find((p) => p.id === paramId && p.oemVerified);
                if (!paramProfile) {
                    throw new ValidationError('Selected calibration parameter is not supported by the verified machine profile.');
                }
                if (!isValidCalibrationDirection(params.direction)) {
                    throw new ValidationError('Calibration direction must be "+" or "-".');
                }
                const direction = params.direction;
                if (!isValidCalibrationPointCount(params.points, paramProfile)) {
                    throw new ValidationError(`Calibration points must be an integer between ${paramProfile.minPoints} and ${paramProfile.maxPoints}.`);
                }
                const points = params.points;
                let currentValueInt = null;
                let targetValueInt = null;
                if (params.currentValueInt !== undefined && params.currentValueInt !== null) {
                    if (typeof params.currentValueInt !== 'number' || !Number.isSafeInteger(params.currentValueInt)) {
                        throw new ValidationError('currentValueInt must be a safe fixed-point integer.');
                    }
                    currentValueInt = params.currentValueInt;
                    targetValueInt = calculateFixedPointTargetInt(currentValueInt, direction, points, paramProfile.stepValueInt);
                    if (!isTargetValueInRange(targetValueInt, paramProfile)) {
                        throw new AppError('Calculated calibration target value is outside the verified parameter range.', 400, CALIBRATION_ERROR_CODES.TARGET_OUT_OF_RANGE);
                    }
                }
                const deltaValueInt = calculateFixedPointDeltaInt(direction, points, paramProfile.stepValueInt);
                if (!cfg ||
                    !cfg.passcode_1_enc ||
                    !cfg.passcode_2_enc ||
                    !cfg.passcode_3_enc) {
                    throw new AppError('All three encrypted passcode slots must be configured before running automatic calibration.', 409, CALIBRATION_ERROR_CODES.PASSCODES_INCOMPLETE);
                }
                // Enforce selected org, center, and bridge identity binding from live runtime preflight
                if (typeof params.reportedOrganizationId === 'string' &&
                    params.reportedOrganizationId.trim() &&
                    params.reportedOrganizationId.trim().toLowerCase() !== organizationId.toLowerCase()) {
                    throw new ForbiddenError('Organization context mismatch during calibration ticket preflight.', 'ORGANIZATION_MISMATCH');
                }
                if (typeof params.reportedCenterId === 'string' &&
                    params.reportedCenterId.trim() &&
                    params.reportedCenterId.trim().toLowerCase() !== String(dev.center_id).toLowerCase()) {
                    throw new AppError('Center context mismatch during calibration ticket preflight.', 409, 'CENTER_MISMATCH');
                }
                if (typeof params.reportedBridgeDeviceId === 'string' && params.reportedBridgeDeviceId.trim()) {
                    const cleanBridge = params.reportedBridgeDeviceId.trim();
                    if (!matchesBridgeDeviceId(String(dev.device_identifier), cleanBridge)) {
                        throw new AppError(`Connected bridge identity '${cleanBridge}' does not match registered machine '${dev.device_identifier}'.`, 409, CALIBRATION_ERROR_CODES.BLE_DEVICE_ID_MISMATCH);
                    }
                }
                const serverKeyRevoked = Boolean(cfg.device_ticket_key_revoked_at);
                const serverKeyProvisioned = Boolean(cfg.device_ticket_key_enc && cfg.device_ticket_key_id && !serverKeyRevoked);
                const hasNonceEvidence = params.reportedKeyId !== undefined || params.reportedCapabilities !== undefined;
                const preflight = evaluateTicketKeyProvisioningState({
                    serverKeyProvisioned,
                    serverKeyRevoked,
                    serverKeyId: cfg.device_ticket_key_id ? String(cfg.device_ticket_key_id) : null,
                    nonceResponse: hasNonceEvidence
                        ? {
                            keyId: typeof params.reportedKeyId === 'string' && params.reportedKeyId.trim()
                                ? params.reportedKeyId.trim().toUpperCase() === 'NONE'
                                    ? null
                                    : params.reportedKeyId.trim().toUpperCase()
                                : null,
                            capabilities: typeof params.reportedCapabilities === 'string'
                                ? params.reportedCapabilities.trim()
                                : '',
                        }
                        : null,
                });
                if (!preflight.verified) {
                    await this.appendAudit(tx, {
                        organizationId,
                        centerId: dev.center_id,
                        deviceId: dev.id,
                        actor: params.actor,
                        eventType: 'CALIBRATION_TICKET_BLOCKED',
                        verificationStatus: preflight.blockerCode || preflight.state,
                        notes: `Rejected execution ticket preflight (${preflight.state}): ${preflight.detail}`.slice(0, 500),
                    });
                    throw new AppError(preflight.detail, 409, preflight.blockerCode || CALIBRATION_ERROR_CODES.TICKET_KEY_NOT_PROVISIONED);
                }
                // Explicit nonce replay guard (in addition to DB UNIQUE constraint)
                const dupNonce = await tx.query(`SELECT id FROM device_calibration_execution_tickets
           WHERE device_id = $1 AND nonce_hex = $2
           LIMIT 1;`, [dev.id, cleanNonce]);
                if (dupNonce.rows.length > 0) {
                    throw new AppError('This BLE calibration nonce was already used to issue a ticket (replay rejected).', 409, CALIBRATION_ERROR_CODES.TICKET_REPLAYED);
                }
                const p1 = deviceCalibrationSecretVault.decryptPasscodeInternal(String(cfg.passcode_1_enc), {
                    organizationId,
                    centerId: dev.center_id,
                    deviceId: dev.id,
                    slot: 1,
                });
                const p2 = deviceCalibrationSecretVault.decryptPasscodeInternal(String(cfg.passcode_2_enc), {
                    organizationId,
                    centerId: dev.center_id,
                    deviceId: dev.id,
                    slot: 2,
                });
                const p3 = deviceCalibrationSecretVault.decryptPasscodeInternal(String(cfg.passcode_3_enc), {
                    organizationId,
                    centerId: dev.center_id,
                    deviceId: dev.id,
                    slot: 3,
                });
                const deviceKeyHex = deviceCalibrationSecretVault.decryptDeviceSecretInternal(String(cfg.device_ticket_key_enc), {
                    organizationId,
                    centerId: dev.center_id,
                    deviceId: dev.id,
                    purpose: 'TICKET_KEY',
                });
                const prevServerSeq = Number(cfg.last_cal_seq || 0);
                const ticketSeq = Math.max(prevServerSeq, deviceLastSeq) + 1;
                const issuedAtSec = Math.floor(Date.now() / 1000);
                const expiresAtSec = issuedAtSec + EKOMILK_CAL_TICKET_TTL_SECONDS;
                const ticketId = crypto.randomUUID();
                const wireCommand = deviceCalibrationSecretVault.encryptExecutionTicket({
                    ticketId,
                    ticketSeq,
                    organizationId,
                    centerId: dev.center_id,
                    deviceIdentifier: dev.device_identifier,
                    profileId: profile.profileId,
                    parameterId: paramProfile.id,
                    direction,
                    points,
                    stepValueInt: paramProfile.stepValueInt,
                    scaleDivisor: paramProfile.scaleDivisor,
                    issuedAtEpochSec: issuedAtSec,
                    expiresAtEpochSec: expiresAtSec,
                    nonceHex: cleanNonce,
                    keyId: String(cfg.device_ticket_key_id),
                    deviceKeyHex,
                    passcodes: [p1, p2, p3],
                });
                await tx.query(`UPDATE device_calibration_configs
           SET last_cal_seq = $1, machine_profile_id = $2, updated_at = NOW()
           WHERE organization_id = $3 AND device_id = $4;`, [ticketSeq, profile.profileId, organizationId, dev.id]);
                const safeActorId = await this.resolveAuditUserId(tx, params.actor.userId);
                await tx.query(`INSERT INTO device_calibration_execution_tickets (
             id, organization_id, center_id, device_id, actor_user_id, actor_role,
             ticket_seq, nonce_hex, key_id, profile_id, firmware_version,
             parameter_id, direction, points, step_value_int, scale_divisor,
             delta_value_int, current_value_int, target_value_int, status,
             issued_at, expires_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10, $11,
             $12, $13, $14, $15, $16,
             $17, $18, $19, 'ISSUED',
             $20, $21
           );`, [
                    ticketId,
                    organizationId,
                    dev.center_id,
                    dev.id,
                    safeActorId,
                    normalizeRole(params.actor.role),
                    ticketSeq,
                    cleanNonce,
                    String(cfg.device_ticket_key_id),
                    profile.profileId,
                    effectiveFw,
                    paramProfile.id,
                    direction,
                    points,
                    paramProfile.stepValueInt,
                    paramProfile.scaleDivisor,
                    deltaValueInt,
                    currentValueInt,
                    targetValueInt,
                    new Date(issuedAtSec * 1000).toISOString(),
                    new Date(expiresAtSec * 1000).toISOString(),
                ]);
                const deltaFormatted = formatFixedPointScaled(deltaValueInt, paramProfile.scaleDivisor, { signed: true });
                const targetValueFormatted = targetValueInt !== null ? formatFixedPointScaled(targetValueInt, paramProfile.scaleDivisor) : null;
                await this.appendAudit(tx, {
                    organizationId,
                    centerId: dev.center_id,
                    deviceId: dev.id,
                    actor: params.actor,
                    eventType: 'CALIBRATION_TICKET_ISSUED',
                    channel: paramProfile.id,
                    verificationStatus: 'TICKET_ISSUED',
                    notes: `Encrypted execution ticket #${ticketSeq} issued for ${paramProfile.id} ${direction}${points}pt (${deltaFormatted}).`,
                    metadata: {
                        ticketId,
                        ticketSeq,
                        keyId: String(cfg.device_ticket_key_id),
                        profileId: profile.profileId,
                        firmwareVersion: effectiveFw,
                        direction,
                        points,
                        deltaFormatted,
                        targetValueFormatted,
                    },
                });
                return {
                    ticketId,
                    ticketSeq,
                    keyId: String(cfg.device_ticket_key_id),
                    nonceHex: cleanNonce,
                    expiresAt: new Date(expiresAtSec * 1000).toISOString(),
                    profileId: profile.profileId,
                    parameterId: paramProfile.id,
                    direction,
                    points,
                    stepValueInt: paramProfile.stepValueInt,
                    scaleDivisor: paramProfile.scaleDivisor,
                    deltaValueInt,
                    deltaFormatted,
                    targetValueInt,
                    targetValueFormatted,
                    wireCommand,
                };
            });
        }
        catch (err) {
            mapCalibrationFailure(err, 'issueExecutionTicket', {
                organizationId,
                centerId: dev.center_id,
                deviceId: dev.id,
            });
        }
    }
    /**
     * Records the final verified/failed/aborted outcome of an issued calibration ticket.
     * Never marks COMPLETED without confirmed physical final-value evidence.
     * Never writes passcodes, encryption keys, or ciphertext.
     */
    async recordExecutionResult(params) {
        assertAuthorizedActor(params.actor);
        const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);
        const allowedStatuses = new Set(['COMPLETED', 'FAILED', 'ABORTED', 'EXPIRED', 'REJECTED']);
        const cleanStatus = String(params.status || '').trim().toUpperCase();
        if (!allowedStatuses.has(cleanStatus)) {
            throw new ValidationError('Invalid execution ticket completion status.');
        }
        if (cleanStatus === 'COMPLETED' &&
            (!params.confirmedValueRaw || String(params.confirmedValueRaw).trim() === '' || String(params.confirmedValueRaw).trim().toUpperCase() === 'UNVERIFIED')) {
            throw new ValidationError('A calibration ticket cannot be recorded as COMPLETED without confirmed final display value evidence.');
        }
        const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
        const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);
        try {
            return await tenantDb.withTransaction(async (tx) => {
                const ticketRes = await tx.query(`SELECT * FROM device_calibration_execution_tickets
           WHERE id = $1 AND organization_id = $2 AND device_id = $3
           LIMIT 1;`, [params.ticketId, organizationId, dev.id]);
                if (ticketRes.rows.length === 0) {
                    throw new NotFoundError('Calibration execution ticket not found for this device.');
                }
                const ticket = ticketRes.rows[0];
                const terminalStatuses = new Set(['COMPLETED', 'FAILED', 'ABORTED', 'EXPIRED', 'REJECTED']);
                if (terminalStatuses.has(String(ticket.status || '').toUpperCase())) {
                    throw new AppError(`Calibration ticket is already finalized with status '${ticket.status}'.`, 409, CALIBRATION_ERROR_CODES.TICKET_INVALID);
                }
                const safeCmdCount = typeof params.keyCommandCount === 'number' && Number.isInteger(params.keyCommandCount) && params.keyCommandCount >= 0
                    ? params.keyCommandCount
                    : 0;
                const safeCmdIds = Array.isArray(params.keyCommandIds)
                    ? params.keyCommandIds.filter((x) => typeof x === 'number' && Number.isInteger(x)).slice(0, 128)
                    : [];
                const safeHistory = Array.isArray(params.stageHistory)
                    ? params.stageHistory
                        .slice(0, 64)
                        .map((entry) => DeviceCalibrationSecretVault.stripSecretsFromObject(entry && typeof entry === 'object' ? entry : {}))
                    : [];
                const safeConfirmed = params.confirmedValueRaw
                    ? String(params.confirmedValueRaw).trim().slice(0, 32)
                    : null;
                const safeFailureStage = params.failureStage ? String(params.failureStage).trim().slice(0, 48) : null;
                const safeFailureCode = params.failureCode ? String(params.failureCode).trim().slice(0, 64) : null;
                const safeFailureReason = params.failureReason ? String(params.failureReason).trim().slice(0, 300) : null;
                await tx.query(`UPDATE device_calibration_execution_tickets
           SET status = $1,
               confirmed_value_raw = $2,
               failure_stage = $3,
               failure_code = $4,
               failure_reason = $5,
               key_command_count = $6,
               key_command_ids = $7::jsonb,
               stage_history = $8::jsonb,
               completed_at = NOW(),
               updated_at = NOW()
           WHERE id = $9 AND organization_id = $10 AND device_id = $11;`, [
                    cleanStatus,
                    safeConfirmed,
                    safeFailureStage,
                    safeFailureCode,
                    safeFailureReason,
                    safeCmdCount,
                    JSON.stringify(safeCmdIds),
                    JSON.stringify(safeHistory),
                    params.ticketId,
                    organizationId,
                    dev.id,
                ]);
                const verificationStatus = cleanStatus === 'COMPLETED' ? 'MACHINE_VERIFIED' : cleanStatus;
                await this.appendAudit(tx, {
                    organizationId,
                    centerId: dev.center_id,
                    deviceId: dev.id,
                    actor: params.actor,
                    eventType: `CALIBRATION_EXECUTION_${cleanStatus}`,
                    channel: String(ticket.parameter_id),
                    verificationStatus,
                    notes: cleanStatus === 'COMPLETED'
                        ? `Ticket #${ticket.ticket_seq} completed and confirmed at ${safeConfirmed} (${safeCmdCount} key commands).`
                        : `Ticket #${ticket.ticket_seq} ended with ${cleanStatus} at ${safeFailureStage || 'UNKNOWN'} (${safeFailureCode || 'UNSPECIFIED'}).`,
                    metadata: {
                        ticketId: params.ticketId,
                        ticketSeq: Number(ticket.ticket_seq),
                        parameterId: ticket.parameter_id,
                        direction: ticket.direction,
                        points: Number(ticket.points),
                        confirmedValueRaw: safeConfirmed,
                        failureStage: safeFailureStage,
                        failureCode: safeFailureCode,
                        keyCommandCount: safeCmdCount,
                    },
                });
                return {
                    ticketId: params.ticketId,
                    status: cleanStatus,
                    verificationStatus,
                };
            });
        }
        catch (err) {
            mapCalibrationFailure(err, 'recordExecutionResult', {
                organizationId,
                centerId: dev.center_id,
                deviceId: dev.id,
            });
        }
    }
}
export const deviceCalibrationService = new DeviceCalibrationService();
//# sourceMappingURL=DeviceCalibrationService.js.map