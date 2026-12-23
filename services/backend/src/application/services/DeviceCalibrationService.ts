import {
  HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
  applyHundredthsDelta,
  formatHundredths,
  isAllowedAdjustmentDeltaHundredths,
  isValidKeypadKey,
  type EkomilkCalibrationAuditEntry,
  type EkomilkCalibrationConfigSummary,
  type EkomilkDeveloperModeState,
  type EkomilkPasscodeSlotMetadata,
} from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import {
  DeviceCalibrationSecretVault,
  deviceCalibrationSecretVault,
} from '../../infrastructure/security/DeviceCalibrationSecretVault.js';
import { AppError, ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors/app-error.js';

export const CALIBRATION_AUTHORIZED_ROLES = new Set([
  'SUPER_ADMIN',
  'PRIMARY_DAIRY_ADMIN',
  'DAIRY_OWNER',
  'DAIRY_ADMIN',
]);

export interface CalibrationActorContext {
  userId: string;
  role: string;
  fullName?: string | null;
  organizationId?: string | null;
  centerIds?: string[];
}

export interface PasscodeSlotUpdateInput {
  slot: 1 | 2 | 3;
  value?: string;
  clear?: boolean;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeRole(role?: string | null): string {
  return String(role || '').trim().toUpperCase();
}

function assertAuthorizedActor(actor: CalibrationActorContext): void {
  const role = normalizeRole(actor.role);
  if (!CALIBRATION_AUTHORIZED_ROLES.has(role)) {
    throw new ForbiddenError(
      'Only authorized Dairy Owner or Dairy Admin roles may access machine calibration settings or passcodes.',
      'CALIBRATION_FORBIDDEN_ROLE'
    );
  }
}

function resolveAuthoritativeOrgId(
  actor: CalibrationActorContext,
  requestedOrgId?: string | null
): string {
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
    throw new ForbiddenError(
      'Authenticated dairy organization context is required for machine calibration.',
      'MISSING_ORGANIZATION_ID'
    );
  }

  if (cleanRequested && cleanRequested.toLowerCase() !== actorOrg.toLowerCase()) {
    throw new ForbiddenError(
      'Cross-organization calibration access denied.',
      'CROSS_TENANT_ACCESS_DENIED'
    );
  }

  return actorOrg;
}

function buildSlotMetadata(
  slot: 1 | 2 | 3,
  row: any | null
): EkomilkPasscodeSlotMetadata {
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

function mapConfigSummary(dev: any, row: any | null, organizationId: string): EkomilkCalibrationConfigSummary {
  const lastDelta =
    row && row.last_adjustment_hundredths !== null && row.last_adjustment_hundredths !== undefined
      ? Number(row.last_adjustment_hundredths)
      : null;

  return {
    deviceId: String(dev.id),
    deviceIdentifier: String(dev.device_identifier),
    organizationId,
    centerId: String(dev.center_id),
    firmwareVersion: row?.firmware_version ? String(row.firmware_version) : null,
    passcodes: [
      buildSlotMetadata(1, row),
      buildSlotMetadata(2, row),
      buildSlotMetadata(3, row),
    ],
    developerModeState: (row?.developer_mode_state || 'UNCONFIRMED') as EkomilkDeveloperModeState,
    developerModeConfirmedAt: row?.developer_mode_confirmed_at
      ? new Date(row.developer_mode_confirmed_at).toISOString()
      : null,
    developerModeConfirmedBy: row?.developer_mode_confirmed_by ? String(row.developer_mode_confirmed_by) : null,
    developerModeConfirmationNote: row?.developer_mode_confirmation_note
      ? String(row.developer_mode_confirmation_note)
      : null,
    automationStatus: HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
    oemSequenceVerified: false,
    affectedChannelStatus: 'UNVERIFIED_OEM_CHANNEL',
    lastAdjustmentChannel: row?.last_adjustment_channel ? String(row.last_adjustment_channel) : null,
    lastAdjustmentHundredths: lastDelta,
    lastAdjustmentFormatted:
      lastDelta !== null && Number.isSafeInteger(lastDelta)
        ? formatHundredths(lastDelta, { signed: true })
        : null,
    lastAdjustmentStatus: row?.last_adjustment_status ? String(row.last_adjustment_status) : null,
    updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

function mapAuditRow(row: any, deviceIdentifier?: string): EkomilkCalibrationAuditEntry {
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
    developerModeState: row.developer_mode_state ? (String(row.developer_mode_state) as EkomilkDeveloperModeState) : null,
    notes: row.notes ? String(row.notes) : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
  };
}

export class DeviceCalibrationService {
  private async resolveDevice(
    tenantDb: any,
    deviceIdOrIdentifier: string,
    organizationId: string
  ): Promise<any> {
    const cleanId = String(deviceIdOrIdentifier || '').trim();
    if (!cleanId) {
      throw new ValidationError('Device ID or identifier is required.');
    }

    const res = await tenantDb.query(
      `SELECT id, organization_id, center_id, device_identifier, name, status, is_blocked, revoked_at
       FROM devices
       WHERE (id::text = $1 OR device_identifier = $1)
         AND organization_id = $2
       LIMIT 1;`,
      [cleanId, organizationId]
    );

    if (res.rows.length === 0) {
      throw new NotFoundError(`Device '${cleanId}' is not registered in this dairy organization.`);
    }

    const dev = res.rows[0];
    if (
      dev.status === 'REVOKED' ||
      dev.status === 'DECOMMISSIONED' ||
      dev.revoked_at !== null
    ) {
      throw new ForbiddenError(`Device '${dev.device_identifier}' has been permanently revoked.`, 'DEVICE_REVOKED');
    }
    if (dev.status === 'BLOCKED' || dev.is_blocked === true) {
      throw new ForbiddenError(`Device '${dev.device_identifier}' is blocked.`, 'DEVICE_BLOCKED');
    }
    return dev;
  }

  private async resolveAuditUserId(tenantDb: any, userId?: string | null): Promise<string | null> {
    if (!userId || !UUID_REGEX.test(userId)) return null;
    try {
      const r = await tenantDb.query(`SELECT id FROM users WHERE id = $1 LIMIT 1;`, [userId]);
      return r.rows.length > 0 ? String(r.rows[0].id) : null;
    } catch {
      return null;
    }
  }

  private async appendAudit(
    tenantDb: any,
    params: {
      organizationId: string;
      centerId: string;
      deviceId: string;
      actor: CalibrationActorContext;
      eventType: string;
      verificationStatus: string;
      channel?: string | null;
      deltaHundredths?: number | null;
      beforeHundredths?: number | null;
      targetHundredths?: number | null;
      afterHundredths?: number | null;
      keypadCommandId?: number | null;
      keypadKey?: string | null;
      developerModeState?: EkomilkDeveloperModeState | null;
      notes?: string | null;
      metadata?: Record<string, unknown>;
    }
  ): Promise<any> {
    const safeActorId = await this.resolveAuditUserId(tenantDb, params.actor.userId);
    const sanitizedMeta = DeviceCalibrationSecretVault.stripSecretsFromObject({
      ...(params.metadata || {}),
      actorName: params.actor.fullName || null,
    });
    const ins = await tenantDb.query(
      `INSERT INTO device_calibration_audit_logs (
         organization_id, center_id, device_id, actor_user_id, actor_role,
         event_type, channel, delta_hundredths, before_hundredths, target_hundredths,
         after_hundredths, keypad_command_id, keypad_key, verification_status,
         developer_mode_state, notes, metadata
       ) VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8, $9, $10,
         $11, $12, $13, $14,
         $15, $16, $17::jsonb
       ) RETURNING *;`,
      [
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
      ]
    );
    return ins.rows[0];
  }

  public async getCalibrationConfig(params: {
    actor: CalibrationActorContext;
    deviceId: string;
    requestedOrgId?: string | null;
  }): Promise<EkomilkCalibrationConfigSummary> {
    assertAuthorizedActor(params.actor);
    const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);
    const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
    const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);

    const cfgRes = await tenantDb.query(
      `SELECT * FROM device_calibration_configs
       WHERE organization_id = $1 AND device_id = $2
       LIMIT 1;`,
      [organizationId, dev.id]
    );
    const row = cfgRes.rows[0] || null;

    await this.appendAudit(tenantDb, {
      organizationId,
      centerId: dev.center_id,
      deviceId: dev.id,
      actor: params.actor,
      eventType: 'PASSCODE_CONFIG_READ',
      verificationStatus: HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
      developerModeState: (row?.developer_mode_state || 'UNCONFIRMED') as EkomilkDeveloperModeState,
      notes: 'Calibration configuration metadata viewed (no secret values exposed).',
    });

    return mapConfigSummary(dev, row, organizationId);
  }

  public async updatePasscodes(params: {
    actor: CalibrationActorContext;
    deviceId: string;
    requestedOrgId?: string | null;
    slots: PasscodeSlotUpdateInput[];
    firmwareVersion?: string | null;
  }): Promise<EkomilkCalibrationConfigSummary> {
    assertAuthorizedActor(params.actor);
    const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);

    if (!Array.isArray(params.slots) || params.slots.length === 0 || params.slots.length > 3) {
      throw new ValidationError('Provide between 1 and 3 passcode slot updates.');
    }

    const seenSlots = new Set<number>();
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
        } catch (err: any) {
          throw new ValidationError(err?.message || `Invalid passcode for slot ${item.slot}.`);
        }
      }
    }

    const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
    const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);

    return tenantDb.withTransaction(async (tx) => {
      const existingRes = await tx.query(
        `SELECT * FROM device_calibration_configs
         WHERE organization_id = $1 AND device_id = $2
         LIMIT 1;`,
        [organizationId, dev.id]
      );
      const existing = existingRes.rows[0] || null;
      const safeActorId = await this.resolveAuditUserId(tx, params.actor.userId);

      const updates: Record<1 | 2 | 3, { enc: string | null; ref: string | null; updatedAt: string | null }> = {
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

      const changedSlots: number[] = [];
      const clearedSlots: number[] = [];
      const nowIso = new Date().toISOString();

      for (const item of params.slots) {
        const slot = item.slot as 1 | 2 | 3;
        if (item.clear) {
          updates[slot] = { enc: null, ref: null, updatedAt: null };
          clearedSlots.push(slot);
        } else {
          const encrypted = deviceCalibrationSecretVault.encryptPasscode(item.value!, {
            organizationId,
            centerId: dev.center_id,
            deviceId: dev.id,
            slot,
          });
          updates[slot] = { enc: encrypted.envelope, ref: encrypted.keyReference, updatedAt: nowIso };
          changedSlots.push(slot);
        }
      }

      const fw =
        typeof params.firmwareVersion === 'string' && params.firmwareVersion.trim()
          ? params.firmwareVersion.trim().slice(0, 64)
          : existing?.firmware_version ?? null;

      let savedRow: any;
      if (existing) {
        const uRes = await tx.query(
          `UPDATE device_calibration_configs
           SET passcode_1_enc = $1, passcode_1_key_ref = $2, passcode_1_updated_at = $3,
               passcode_2_enc = $4, passcode_2_key_ref = $5, passcode_2_updated_at = $6,
               passcode_3_enc = $7, passcode_3_key_ref = $8, passcode_3_updated_at = $9,
               firmware_version = $10,
               updated_by = $11,
               updated_at = NOW()
           WHERE organization_id = $12 AND device_id = $13
           RETURNING *;`,
          [
            updates[1].enc, updates[1].ref, updates[1].updatedAt,
            updates[2].enc, updates[2].ref, updates[2].updatedAt,
            updates[3].enc, updates[3].ref, updates[3].updatedAt,
            fw,
            safeActorId,
            organizationId,
            dev.id,
          ]
        );
        savedRow = uRes.rows[0];
      } else {
        const iRes = await tx.query(
          `INSERT INTO device_calibration_configs (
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
           ) RETURNING *;`,
          [
            organizationId,
            dev.center_id,
            dev.id,
            updates[1].enc, updates[1].ref, updates[1].updatedAt,
            updates[2].enc, updates[2].ref, updates[2].updatedAt,
            updates[3].enc, updates[3].ref, updates[3].updatedAt,
            fw,
            safeActorId,
          ]
        );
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

      return mapConfigSummary(dev, savedRow, organizationId);
    });
  }

  public async updateDeveloperModeState(params: {
    actor: CalibrationActorContext;
    deviceId: string;
    requestedOrgId?: string | null;
    action: 'CONFIRM_ON' | 'CONFIRM_OFF' | 'CLEAR_CONFIRMATION';
    displayConfirmation?: boolean;
    note?: string | null;
  }): Promise<EkomilkCalibrationConfigSummary> {
    assertAuthorizedActor(params.actor);
    const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);

    if (!['CONFIRM_ON', 'CONFIRM_OFF', 'CLEAR_CONFIRMATION'].includes(params.action)) {
      throw new ValidationError('Invalid Developer Mode action.');
    }
    if (params.action === 'CONFIRM_ON' && params.displayConfirmation !== true) {
      throw new ValidationError(
        'Developer Mode cannot be marked ON without explicit operator confirmation from the analyzer display.'
      );
    }

    const nextState: EkomilkDeveloperModeState =
      params.action === 'CONFIRM_ON'
        ? 'OPERATOR_CONFIRMED_ON'
        : params.action === 'CONFIRM_OFF'
          ? 'OFF'
          : 'UNCONFIRMED';

    const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
    const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);

    return tenantDb.withTransaction(async (tx) => {
      const safeActorId = await this.resolveAuditUserId(tx, params.actor.userId);
      const cleanNote = params.note ? String(params.note).trim().slice(0, 400) : null;
      const confirmedAt = params.action === 'CLEAR_CONFIRMATION' ? null : new Date().toISOString();

      const existingRes = await tx.query(
        `SELECT id FROM device_calibration_configs WHERE organization_id = $1 AND device_id = $2 LIMIT 1;`,
        [organizationId, dev.id]
      );
      let savedRow: any;
      if (existingRes.rows.length > 0) {
        const uRes = await tx.query(
          `UPDATE device_calibration_configs
           SET developer_mode_state = $1,
               developer_mode_confirmed_at = $2,
               developer_mode_confirmed_by = $3,
               developer_mode_confirmation_note = $4,
               updated_by = $3,
               updated_at = NOW()
           WHERE organization_id = $5 AND device_id = $6
           RETURNING *;`,
          [nextState, confirmedAt, safeActorId, cleanNote, organizationId, dev.id]
        );
        savedRow = uRes.rows[0];
      } else {
        const iRes = await tx.query(
          `INSERT INTO device_calibration_configs (
             organization_id, center_id, device_id,
             developer_mode_state, developer_mode_confirmed_at, developer_mode_confirmed_by,
             developer_mode_confirmation_note, automation_status, updated_by
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'HARDWARE_SEQUENCE_NOT_VERIFIED', $6)
           RETURNING *;`,
          [organizationId, dev.center_id, dev.id, nextState, confirmedAt, safeActorId, cleanNote]
        );
        savedRow = iRes.rows[0];
      }

      await this.appendAudit(tx, {
        organizationId,
        centerId: dev.center_id,
        deviceId: dev.id,
        actor: params.actor,
        eventType:
          params.action === 'CLEAR_CONFIRMATION' ? 'DEVELOPER_MODE_CLEARED' : 'DEVELOPER_MODE_CONFIRMED',
        verificationStatus: 'OPERATOR_CONFIRMED',
        developerModeState: nextState,
        notes:
          cleanNote ||
          (nextState === 'OPERATOR_CONFIRMED_ON'
            ? 'Operator attested Developer Mode ON via analyzer display.'
            : nextState === 'OFF'
              ? 'Operator attested Developer Mode OFF via analyzer display.'
              : 'Developer Mode confirmation cleared.'),
      });

      return mapConfigSummary(dev, savedRow, organizationId);
    });
  }

  public async requestCalibrationAdjustment(params: {
    actor: CalibrationActorContext;
    deviceId: string;
    requestedOrgId?: string | null;
    deltaHundredths: unknown;
    beforeHundredths?: unknown;
    channel?: string | null;
    notes?: string | null;
  }): Promise<{
    auditEntry: EkomilkCalibrationAuditEntry;
    status: typeof HARDWARE_SEQUENCE_NOT_VERIFIED_CODE;
    savedAsApplied: false;
  }> {
    assertAuthorizedActor(params.actor);
    const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);

    if (!isAllowedAdjustmentDeltaHundredths(params.deltaHundredths)) {
      throw new ValidationError(
        'Calibration adjustment delta must be exact fixed-point integer +10 (+0.10) or -10 (-0.10) hundredths.'
      );
    }
    const deltaHundredths: 10 | -10 = params.deltaHundredths;

    let beforeHundredths: number | null = null;
    let targetHundredths: number | null = null;
    if (params.beforeHundredths !== undefined && params.beforeHundredths !== null) {
      if (typeof params.beforeHundredths !== 'number' || !Number.isSafeInteger(params.beforeHundredths)) {
        throw new ValidationError('beforeHundredths must be a safe integer in hundredths (never a float).');
      }
      beforeHundredths = params.beforeHundredths;
      targetHundredths = applyHundredthsDelta(beforeHundredths, deltaHundredths);
    }

    const safeChannel =
      typeof params.channel === 'string' && params.channel.trim()
        ? params.channel.trim().replace(/[^A-Za-z0-9_ -]/g, '').slice(0, 40)
        : 'UNVERIFIED_OEM_CHANNEL';

    const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
    const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);

    return tenantDb.withTransaction(async (tx) => {
      const cfgRes = await tx.query(
        `SELECT developer_mode_state FROM device_calibration_configs
         WHERE organization_id = $1 AND device_id = $2 LIMIT 1;`,
        [organizationId, dev.id]
      );
      const devModeState = (cfgRes.rows[0]?.developer_mode_state || 'UNCONFIRMED') as EkomilkDeveloperModeState;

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
        notes:
          params.notes?.trim() ||
          `Manual adjustment ${formatHundredths(deltaHundredths, { signed: true })} requested; automatic OEM sequence gated (${HARDWARE_SEQUENCE_NOT_VERIFIED_CODE}).`,
      });

      const safeActorId = await this.resolveAuditUserId(tx, params.actor.userId);
      const existing = await tx.query(
        `SELECT id FROM device_calibration_configs WHERE organization_id = $1 AND device_id = $2 LIMIT 1;`,
        [organizationId, dev.id]
      );
      if (existing.rows.length > 0) {
        await tx.query(
          `UPDATE device_calibration_configs
           SET last_adjustment_channel = $1,
               last_adjustment_hundredths = $2,
               last_adjustment_status = $3,
               updated_by = $4,
               updated_at = NOW()
           WHERE organization_id = $5 AND device_id = $6;`,
          [safeChannel, deltaHundredths, 'PENDING_HARDWARE_VERIFICATION', safeActorId, organizationId, dev.id]
        );
      } else {
        await tx.query(
          `INSERT INTO device_calibration_configs (
             organization_id, center_id, device_id,
             last_adjustment_channel, last_adjustment_hundredths, last_adjustment_status,
             developer_mode_state, automation_status, updated_by
           ) VALUES ($1, $2, $3, $4, $5, 'PENDING_HARDWARE_VERIFICATION', 'UNCONFIRMED', 'HARDWARE_SEQUENCE_NOT_VERIFIED', $6);`,
          [organizationId, dev.center_id, dev.id, safeChannel, deltaHundredths, safeActorId]
        );
      }

      return {
        auditEntry: mapAuditRow(auditRow, dev.device_identifier),
        status: HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
        savedAsApplied: false,
      };
    });
  }

  public async confirmCalibrationAdjustment(params: {
    actor: CalibrationActorContext;
    deviceId: string;
    auditId: string;
    requestedOrgId?: string | null;
    afterHundredths: unknown;
    displayConfirmed: unknown;
    notes?: string | null;
  }): Promise<EkomilkCalibrationAuditEntry> {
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

    return tenantDb.withTransaction(async (tx) => {
      const origRes = await tx.query(
        `SELECT * FROM device_calibration_audit_logs
         WHERE id = $1 AND organization_id = $2 AND device_id = $3
           AND event_type = 'CALIBRATION_ADJUSTMENT_REQUESTED'
         LIMIT 1;`,
        [params.auditId, organizationId, dev.id]
      );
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
        afterHundredths: params.afterHundredths as number,
        verificationStatus: 'OPERATOR_CONFIRMED',
        developerModeState: orig.developer_mode_state,
        notes: params.notes?.trim() || 'Operator confirmed resulting analyzer display value.',
        metadata: { requestAuditId: params.auditId },
      });

      const safeActorId = await this.resolveAuditUserId(tx, params.actor.userId);
      await tx.query(
        `UPDATE device_calibration_configs
         SET last_adjustment_status = 'OPERATOR_CONFIRMED',
             updated_by = $1,
             updated_at = NOW()
         WHERE organization_id = $2 AND device_id = $3;`,
        [safeActorId, organizationId, dev.id]
      );

      return mapAuditRow(auditRow, dev.device_identifier);
    });
  }

  public async rejectAutoSequence(params: {
    actor: CalibrationActorContext;
    deviceId: string;
    requestedOrgId?: string | null;
  }): Promise<never> {
    assertAuthorizedActor(params.actor);
    const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);
    const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
    const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);

    await this.appendAudit(tenantDb, {
      organizationId,
      centerId: dev.center_id,
      deviceId: dev.id,
      actor: params.actor,
      eventType: 'AUTO_SEQUENCE_BLOCKED',
      verificationStatus: HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
      notes: 'Automatic passcode / Developer Mode BLE sequence rejected because OEM key sequence is not physically verified.',
    });

    throw new AppError(
      'Automatic passcode and Developer Mode sequence execution is disabled until the OEM analyzer key sequence is physically verified.',
      409,
      HARDWARE_SEQUENCE_NOT_VERIFIED_CODE
    );
  }

  public async recordKeypadAudit(params: {
    actor: CalibrationActorContext;
    deviceId: string;
    requestedOrgId?: string | null;
    commandId: unknown;
    keyName: unknown;
    outcome: unknown;
    firmwareVersion?: string | null;
    note?: string | null;
  }): Promise<EkomilkCalibrationAuditEntry> {
    assertAuthorizedActor(params.actor);
    const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);

    if (!isValidKeypadKey(params.keyName)) {
      throw new ValidationError('keyName must be one of MODE, UP, DOWN, OK.');
    }
    const allowedOutcomes = new Set(['PENDING', 'ACK_SUCCESS', 'TIMEOUT', 'DISCONNECTED', 'BUSY', 'REJECTED', 'ERROR']);
    const cleanOutcome = String(params.outcome || '').toUpperCase();
    if (!allowedOutcomes.has(cleanOutcome)) {
      throw new ValidationError('Invalid keypad command outcome.');
    }
    const cmdId =
      typeof params.commandId === 'number' && Number.isInteger(params.commandId) && params.commandId >= 0
        ? params.commandId
        : null;

    const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
    const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);

    const auditRow = await this.appendAudit(tenantDb, {
      organizationId,
      centerId: dev.center_id,
      deviceId: dev.id,
      actor: params.actor,
      eventType: 'KEYPAD_COMMAND_ATTEMPT',
      keypadCommandId: cmdId,
      keypadKey: params.keyName,
      verificationStatus: cleanOutcome,
      notes: params.note ? String(params.note).slice(0, 300) : null,
      metadata: {
        firmwareVersion: params.firmwareVersion ? String(params.firmwareVersion).slice(0, 64) : null,
      },
    });

    if (params.firmwareVersion && params.firmwareVersion.trim()) {
      const safeActorId = await this.resolveAuditUserId(tenantDb, params.actor.userId);
      await tenantDb.query(
        `INSERT INTO device_calibration_configs (
           organization_id, center_id, device_id, firmware_version, updated_by
         ) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (organization_id, device_id) DO UPDATE SET
           firmware_version = EXCLUDED.firmware_version,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW();`,
        [organizationId, dev.center_id, dev.id, params.firmwareVersion.trim().slice(0, 64), safeActorId]
      );
    }

    return mapAuditRow(auditRow, dev.device_identifier);
  }

  public async listAuditHistory(params: {
    actor: CalibrationActorContext;
    deviceId: string;
    requestedOrgId?: string | null;
    limit?: number;
  }): Promise<EkomilkCalibrationAuditEntry[]> {
    assertAuthorizedActor(params.actor);
    const organizationId = resolveAuthoritativeOrgId(params.actor, params.requestedOrgId);
    const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
    const dev = await this.resolveDevice(tenantDb, params.deviceId, organizationId);
    const safeLimit = Math.max(1, Math.min(100, Number(params.limit ?? 50)));

    const res = await tenantDb.query(
      `SELECT l.*, u.full_name AS actor_name
       FROM device_calibration_audit_logs l
       LEFT JOIN users u ON u.id = l.actor_user_id
       WHERE l.organization_id = $1 AND l.device_id = $2
       ORDER BY l.created_at DESC
       LIMIT $3;`,
      [organizationId, dev.id, safeLimit]
    );
    return res.rows.map((r: any) => mapAuditRow(r, dev.device_identifier));
  }
}

export const deviceCalibrationService = new DeviceCalibrationService();
