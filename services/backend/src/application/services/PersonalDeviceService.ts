import crypto from 'node:crypto';
import { PhoneNumber } from '../../domain/value-objects/index.js';
import { config } from '../../config/env.js';
import { db } from '../../infrastructure/database/PostgresPool.js';
import { tokenRevocationService } from '../../infrastructure/security/TokenRevocationService.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../shared/errors/app-error.js';

export type MobileDeviceSlot = 'PRIMARY' | 'SECONDARY';
export type MobileDeviceStatus = 'ACTIVE' | 'REVOKED';
export type MobilePlatform = 'ANDROID' | 'IOS' | 'WEB';

export interface DeviceInstallationInput {
  installationId: string;
  deviceCredential: string;
  publicKey?: string;
  deviceName?: string;
  deviceModel?: string;
  platform?: string;
  osVersion?: string;
  appVersion?: string;
}

export interface MaskedMobileDeviceDTO {
  id: string;
  slot: MobileDeviceSlot;
  status: MobileDeviceStatus;
  platform: MobilePlatform;
  deviceName: string;
  deviceModel: string;
  osVersion?: string;
  appVersion?: string;
  maskedInstallationId: string;
  registeredAt: string;
  lastSeenAt: string;
  revokedAt?: string;
  revocationReason?: string;
  isCurrentDevice: boolean;
}

export interface MobileSecurityAlertDTO {
  id: string;
  alertType: string;
  title: string;
  message: string;
  isRead: boolean;
  sourceMobileDeviceId?: string;
  targetMobileDeviceId?: string;
  createdAt: string;
  metadata?: Record<string, unknown>;
}

export interface DeviceRegistrationResult {
  personId: string;
  device: MaskedMobileDeviceDTO;
  slot: MobileDeviceSlot;
  sessionVersion: number;
  isNewRegistration: boolean;
  newlyCreatedSlot?: MobileDeviceSlot;
  activeDevices: MaskedMobileDeviceDTO[];
  unreadAlertsCount: number;
}

export interface VerifiedMobileSessionDevice {
  personId: string;
  mobileDeviceId: string;
  slot: MobileDeviceSlot;
  sessionVersion: number;
}

// Per-person async mutex queue to guarantee deterministic serialization across
// both real PostgreSQL transactions and in-memory pg-mem test pools.
const personLockQueues = new Map<string, Promise<void>>();

async function withPersonDeviceLock<T>(lockKey: string, fn: () => Promise<T>): Promise<T> {
  const prev = personLockQueues.get(lockKey) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.catch(() => {}).then(() => gate);
  personLockQueues.set(lockKey, chained);

  await prev.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
    if (personLockQueues.get(lockKey) === chained) {
      personLockQueues.delete(lockKey);
    }
  }
}

export function normalizeCanonicalPhone(rawPhone: string): { e164: string; clean10: string } {
  const vo = new PhoneNumber(rawPhone);
  return { e164: vo.e164, clean10: vo.e164.replace(/\D/g, '').slice(-10) };
}

export function normalizePlatform(raw?: string): MobilePlatform {
  const upper = String(raw || 'ANDROID').trim().toUpperCase();
  if (upper === 'IOS' || upper === 'IPHONE' || upper === 'IPAD') return 'IOS';
  if (upper === 'WEB') return 'WEB';
  return 'ANDROID';
}

export function maskInstallationId(installationId: string): string {
  const clean = String(installationId || '').trim();
  if (clean.length <= 8) return clean ? `***${clean.slice(-3)}` : '***';
  return `${clean.slice(0, 4)}...${clean.slice(-4)}`;
}

export function hashDeviceCredential(deviceCredential: string): string {
  const secret = process.env['JWT_SECRET'] || config.JWT_SECRET;
  return crypto
    .createHmac('sha256', `ddfarm-device-cred:${secret}`)
    .update(deviceCredential.trim())
    .digest('hex');
}

function toIso(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string' && val.trim()) return val;
  return new Date().toISOString();
}

function mapDeviceRow(row: any, currentDeviceId?: string): MaskedMobileDeviceDTO {
  return {
    id: String(row.id),
    slot: (String(row.slot).toUpperCase() === 'SECONDARY' ? 'SECONDARY' : 'PRIMARY') as MobileDeviceSlot,
    status: (String(row.status).toUpperCase() === 'REVOKED' ? 'REVOKED' : 'ACTIVE') as MobileDeviceStatus,
    platform: normalizePlatform(row.platform),
    deviceName: String(row.device_name || row.device_model || 'Mobile Device'),
    deviceModel: String(row.device_model || row.device_name || 'Unknown Model'),
    osVersion: row.os_version ? String(row.os_version) : undefined,
    appVersion: row.app_version ? String(row.app_version) : undefined,
    maskedInstallationId: maskInstallationId(String(row.installation_id || '')),
    registeredAt: toIso(row.registered_at),
    lastSeenAt: toIso(row.last_seen_at),
    revokedAt: row.revoked_at ? toIso(row.revoked_at) : undefined,
    revocationReason: row.revocation_reason ? String(row.revocation_reason) : undefined,
    isCurrentDevice: Boolean(currentDeviceId && String(row.id) === String(currentDeviceId)),
  };
}

function mapAlertRow(row: any): MobileSecurityAlertDTO {
  let meta: Record<string, unknown> | undefined;
  if (row.metadata && typeof row.metadata === 'object') {
    meta = row.metadata as Record<string, unknown>;
  } else if (typeof row.metadata === 'string') {
    try {
      meta = JSON.parse(row.metadata);
    } catch {
      meta = undefined;
    }
  }
  return {
    id: String(row.id),
    alertType: String(row.alert_type),
    title: String(row.title),
    message: String(row.message),
    isRead: Boolean(row.is_read),
    sourceMobileDeviceId: row.source_mobile_device_id ? String(row.source_mobile_device_id) : undefined,
    targetMobileDeviceId: row.target_mobile_device_id ? String(row.target_mobile_device_id) : undefined,
    createdAt: toIso(row.created_at),
    metadata: meta,
  };
}

function validateInstallationInput(input: DeviceInstallationInput): {
  installationId: string;
  credentialHash: string;
  publicKey: string | null;
  deviceName: string;
  deviceModel: string;
  platform: MobilePlatform;
  osVersion: string | null;
  appVersion: string | null;
} {
  const installationId = String(input?.installationId || '').trim();
  const deviceCredential = String(input?.deviceCredential || '').trim();

  if (installationId.length < 8 || installationId.length > 128) {
    throw new BadRequestError(
      'Valid installationId (8-128 characters) is required for personal device binding.',
      'INVALID_INSTALLATION_ID'
    );
  }
  if (deviceCredential.length < 16 || deviceCredential.length > 512) {
    throw new BadRequestError(
      'Valid cryptographic deviceCredential is required for personal device binding.',
      'INVALID_DEVICE_CREDENTIAL'
    );
  }

  const deviceModel = String(input.deviceModel || 'Unknown Device').trim().slice(0, 120) || 'Unknown Device';
  const deviceName = String(input.deviceName || deviceModel).trim().slice(0, 150) || deviceModel;

  return {
    installationId,
    credentialHash: hashDeviceCredential(deviceCredential),
    publicKey: input.publicKey && input.publicKey.trim() ? input.publicKey.trim() : null,
    deviceName,
    deviceModel,
    platform: normalizePlatform(input.platform),
    osVersion: input.osVersion && input.osVersion.trim() ? input.osVersion.trim().slice(0, 60) : null,
    appVersion: input.appVersion && input.appVersion.trim() ? input.appVersion.trim().slice(0, 40) : null,
  };
}

export class PersonalDeviceService {
  /**
   * Resolves or creates the single canonical person identity for an OTP-verified phone.
   * Never duplicates human identity across Farmer & Staff roles or multiple Dairies.
   */
  public async ensurePersonIdentity(params: {
    phone: string;
    globalCustomerId?: string | null;
    markAuthenticated?: boolean;
  }): Promise<{ personId: string; phoneE164: string; clean10: string; globalCustomerId: string | null }> {
    const { e164, clean10 } = normalizeCanonicalPhone(params.phone);
    return withPersonDeviceLock(`phone:${e164}`, async () => {
      const existing = await db.query(
        `SELECT id, normalized_mobile_number, global_customer_identity_id, status
         FROM global_mobile_app_identities
         WHERE normalized_mobile_number = $1 OR normalized_mobile_number = $2
         LIMIT 1;`,
        [e164, clean10]
      );

      if (existing.rows.length > 0) {
        const row = existing.rows[0];
        if (String(row.status || 'ACTIVE').toUpperCase() !== 'ACTIVE') {
          throw new ForbiddenError('Personal mobile identity is suspended.', 'PERSON_IDENTITY_SUSPENDED');
        }

        const linkedCustId = params.globalCustomerId || row.global_customer_identity_id || null;
        const authTimestamp = params.markAuthenticated ? new Date().toISOString() : null;
        if (
          (params.globalCustomerId && !row.global_customer_identity_id) ||
          authTimestamp ||
          row.normalized_mobile_number !== e164
        ) {
          await db.query(
            `UPDATE global_mobile_app_identities
             SET normalized_mobile_number = $1,
                 global_customer_identity_id = COALESCE(global_customer_identity_id, $2),
                 last_authenticated_at = COALESCE($3::timestamptz, last_authenticated_at),
                 updated_at = NOW()
             WHERE id = $4;`,
            [e164, linkedCustId, authTimestamp, row.id]
          );
        }

        return {
          personId: String(row.id),
          phoneE164: e164,
          clean10,
          globalCustomerId: linkedCustId ? String(linkedCustId) : null,
        };
      }

      // Look up existing global_customer_identities if caller didn't pass it
      let resolvedGlobalCustId = params.globalCustomerId || null;
      if (!resolvedGlobalCustId) {
        const custRes = await db.query(
          `SELECT id FROM global_customer_identities
           WHERE normalized_mobile_number = $1 OR normalized_mobile_number = $2
           LIMIT 1;`,
          [e164, clean10]
        );
        if (custRes.rows.length > 0) {
          resolvedGlobalCustId = String(custRes.rows[0].id);
        }
      }

      const insertedId = crypto.randomUUID();
      const authTimestamp = params.markAuthenticated ? new Date().toISOString() : null;
      const insRes = await db.query(
        `INSERT INTO global_mobile_app_identities (
           id, normalized_mobile_number, global_customer_identity_id,
           status, phone_verified_at, last_authenticated_at
         ) VALUES ($1, $2, $3, 'ACTIVE', NOW(), $4::timestamptz)
         ON CONFLICT (normalized_mobile_number) DO UPDATE
         SET global_customer_identity_id = COALESCE(global_mobile_app_identities.global_customer_identity_id, EXCLUDED.global_customer_identity_id),
             last_authenticated_at = COALESCE(EXCLUDED.last_authenticated_at, global_mobile_app_identities.last_authenticated_at),
             updated_at = NOW()
         RETURNING id, global_customer_identity_id;`,
        [insertedId, e164, resolvedGlobalCustId, authTimestamp]
      );

      const row = insRes.rows[0];
      return {
        personId: String(row.id),
        phoneE164: e164,
        clean10,
        globalCustomerId: row.global_customer_identity_id ? String(row.global_customer_identity_id) : null,
      };
    });
  }

  private async logAuditEvent(params: {
    personId: string;
    mobileDeviceId?: string | null;
    actorMobileDeviceId?: string | null;
    eventType:
      | 'DEVICE_REGISTERED_PRIMARY'
      | 'DEVICE_REGISTERED_SECONDARY'
      | 'DEVICE_LIMIT_REJECTED'
      | 'DEVICE_PROOF_REJECTED'
      | 'DEVICE_REVOKED_SECONDARY'
      | 'DEVICE_REVOKED_PRIMARY_RECOVERY'
      | 'SECONDARY_PROMOTED_TO_PRIMARY'
      | 'NEW_DEVICE_ALERT_CREATED';
    slot?: MobileDeviceSlot | null;
    reason?: string | null;
    ipAddress?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    await db.query(
      `INSERT INTO global_mobile_app_device_events (
         id, person_id, mobile_device_id, actor_mobile_device_id,
         event_type, slot, reason, ip_address, metadata
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);`,
      [
        crypto.randomUUID(),
        params.personId,
        params.mobileDeviceId || null,
        params.actorMobileDeviceId || null,
        params.eventType,
        params.slot || null,
        params.reason || null,
        params.ipAddress || null,
        JSON.stringify(params.metadata || {}),
      ]
    );
  }

  private async invalidateDeviceTokens(
    client: any,
    mobileDeviceId: string,
    reason: string
  ): Promise<void> {
    await client.query(
      `UPDATE global_mobile_app_devices
       SET session_version = session_version + 1,
           updated_at = NOW()
       WHERE id = $1;`,
      [mobileDeviceId]
    );

    const revokedSessions = await client.query(
      `UPDATE global_mobile_app_sessions
       SET revoked_at = NOW()
       WHERE mobile_device_id = $1 AND revoked_at IS NULL
       RETURNING jti, expires_at;`,
      [mobileDeviceId]
    );

    for (const s of revokedSessions.rows) {
      const expSec = s.expires_at ? Math.floor(new Date(s.expires_at).getTime() / 1000) : undefined;
      await tokenRevocationService.revokeAsync({
        jti: String(s.jti),
        expiresAtSeconds: expSec,
        reason,
      });
    }
  }

  /**
   * Registers or verifies a personal mobile app installation under an atomic two-device cap:
   * - Same installation + matching credential -> idempotent refresh of active slot.
   * - Slot 1 -> PRIMARY
   * - Slot 2 -> SECONDARY (+ creates security alert targeting PRIMARY)
   * - Slot 3 -> 409 DEVICE_LIMIT_REACHED + masked active devices + audit event (no 3rd row inserted).
   */
  public async registerOrVerifyPersonalDevice(params: {
    phone: string;
    globalCustomerId?: string | null;
    installation: DeviceInstallationInput;
    ipAddress?: string;
    forcedPrimaryRecovery?: boolean;
  }): Promise<DeviceRegistrationResult> {
    const validated = validateInstallationInput(params.installation);
    const identity = await this.ensurePersonIdentity({
      phone: params.phone,
      globalCustomerId: params.globalCustomerId,
      markAuthenticated: true,
    });

    return withPersonDeviceLock(identity.personId, async () => {
      type TxOutcome =
        | {
            status: 'OK';
            deviceRow: any;
            activeRows: any[];
            isNewRegistration: boolean;
            newlyCreatedSlot?: MobileDeviceSlot;
            primaryDeviceIdForAlert?: string;
          }
        | {
            status: 'PROOF_REJECTED';
            reason: string;
            conflictDeviceId?: string;
          }
        | {
            status: 'LIMIT_REACHED';
            activeRows: any[];
          };

      let txOutcome: TxOutcome;

      try {
        txOutcome = await db.withTransaction<TxOutcome>(async (client) => {
          // Serialize concurrent registrations for the same person identity
          await client.query(
            `SELECT id FROM global_mobile_app_identities WHERE id = $1 FOR UPDATE;`,
            [identity.personId]
          );

          // Check global active installation/credential uniqueness across all persons
          const conflictRes = await client.query(
            `SELECT id, person_id, installation_id, credential_hash, public_key, slot
             FROM global_mobile_app_devices
             WHERE status = 'ACTIVE'
               AND (
                 installation_id = $1
                 OR credential_hash = $2
                 OR ($3::text IS NOT NULL AND public_key = $3)
               );`,
            [validated.installationId, validated.credentialHash, validated.publicKey]
          );

          for (const row of conflictRes.rows) {
            const samePerson = String(row.person_id) === identity.personId;
            const sameInstall = String(row.installation_id) === validated.installationId;
            const sameCred = String(row.credential_hash) === validated.credentialHash;
            const samePub =
              !row.public_key || !validated.publicKey || String(row.public_key) === validated.publicKey;

            if (!samePerson) {
              return {
                status: 'PROOF_REJECTED',
                reason: 'Installation proof is already bound to another verified person account.',
                conflictDeviceId: String(row.id),
              };
            }

            if (sameInstall && (!sameCred || !samePub)) {
              return {
                status: 'PROOF_REJECTED',
                reason: 'Installation identifier does not match stored cryptographic credential.',
                conflictDeviceId: String(row.id),
              };
            }

            if (!sameInstall && (sameCred || (validated.publicKey && row.public_key === validated.publicKey))) {
              return {
                status: 'PROOF_REJECTED',
                reason: 'Duplicate device credential or public key reused with a different installation ID.',
                conflictDeviceId: String(row.id),
              };
            }
          }

          const activeRes = await client.query(
            `SELECT *
             FROM global_mobile_app_devices
             WHERE person_id = $1 AND status = 'ACTIVE'
             ORDER BY registered_at ASC;`,
            [identity.personId]
          );
          const activeRows = activeRes.rows as any[];

          const exactMatch = activeRows.find(
            (r) =>
              String(r.installation_id) === validated.installationId &&
              String(r.credential_hash) === validated.credentialHash
          );

          if (exactMatch) {
            const shouldSetPubKey = Boolean(validated.publicKey && !exactMatch.public_key);
            const updRes = await client.query(
              shouldSetPubKey
                ? `UPDATE global_mobile_app_devices
                   SET device_name = COALESCE($1, device_name),
                       device_model = COALESCE($2, device_model),
                       platform = $3,
                       os_version = COALESCE($4, os_version),
                       app_version = COALESCE($5, app_version),
                       public_key = $6,
                       last_seen_at = NOW(),
                       updated_at = NOW()
                   WHERE id = $7
                   RETURNING *;`
                : `UPDATE global_mobile_app_devices
                   SET device_name = COALESCE($1, device_name),
                       device_model = COALESCE($2, device_model),
                       platform = $3,
                       os_version = COALESCE($4, os_version),
                       app_version = COALESCE($5, app_version),
                       last_seen_at = NOW(),
                       updated_at = NOW()
                   WHERE id = $6
                   RETURNING *;`,
              shouldSetPubKey
                ? [
                    validated.deviceName,
                    validated.deviceModel,
                    validated.platform,
                    validated.osVersion,
                    validated.appVersion,
                    validated.publicKey,
                    exactMatch.id,
                  ]
                : [
                    validated.deviceName,
                    validated.deviceModel,
                    validated.platform,
                    validated.osVersion,
                    validated.appVersion,
                    exactMatch.id,
                  ]
            );
            const updated = updRes.rows[0] || exactMatch;
            const mergedActive = activeRows.map((r) => (String(r.id) === String(updated.id) ? updated : r));
            return {
              status: 'OK',
              deviceRow: updated,
              activeRows: mergedActive,
              isNewRegistration: false,
            };
          }

          const hasPrimary = activeRows.some((r) => String(r.slot).toUpperCase() === 'PRIMARY');
          const hasSecondary = activeRows.some((r) => String(r.slot).toUpperCase() === 'SECONDARY');

          if (activeRows.length >= 2 || (hasPrimary && hasSecondary)) {
            return {
              status: 'LIMIT_REACHED',
              activeRows,
            };
          }

          const assignedSlot: MobileDeviceSlot = !hasPrimary ? 'PRIMARY' : 'SECONDARY';
          const newDeviceId = crypto.randomUUID();
          const insertRes = await client.query(
            `INSERT INTO global_mobile_app_devices (
               id, person_id, installation_id, slot, status,
               credential_hash, public_key, device_name, device_model,
               platform, os_version, app_version, session_version,
               registered_at, last_seen_at
             ) VALUES ($1, $2, $3, $4, 'ACTIVE', $5, $6, $7, $8, $9, $10, $11, 1, NOW(), NOW())
             RETURNING *;`,
            [
              newDeviceId,
              identity.personId,
              validated.installationId,
              assignedSlot,
              validated.credentialHash,
              validated.publicKey,
              validated.deviceName,
              validated.deviceModel,
              validated.platform,
              validated.osVersion,
              validated.appVersion,
            ]
          );

          const insertedRow = insertRes.rows[0];
          const primaryRow = activeRows.find((r) => String(r.slot).toUpperCase() === 'PRIMARY');

          return {
            status: 'OK',
            deviceRow: insertedRow,
            activeRows: [...activeRows, insertedRow],
            isNewRegistration: true,
            newlyCreatedSlot: assignedSlot,
            primaryDeviceIdForAlert:
              assignedSlot === 'SECONDARY' && primaryRow ? String(primaryRow.id) : undefined,
          };
        });
      } catch (err: any) {
        // Real PostgreSQL atomic trigger / partial index race safeguard
        const pgCode = err?.code;
        const msg = String(err?.message || '');
        if (pgCode === 'P0001' || msg.includes('DEVICE_LIMIT_REACHED')) {
          const currentActive = await this.fetchActiveDeviceRows(identity.personId);
          txOutcome = { status: 'LIMIT_REACHED', activeRows: currentActive };
        } else if (pgCode === '23505') {
          if (msg.includes('uq_mobile_device_active_primary') || msg.includes('uq_mobile_device_active_secondary')) {
            const currentActive = await this.fetchActiveDeviceRows(identity.personId);
            txOutcome = { status: 'LIMIT_REACHED', activeRows: currentActive };
          } else {
            txOutcome = {
              status: 'PROOF_REJECTED',
              reason:
                process.env['NODE_ENV'] === 'test'
                  ? `Conflicting active installation or credential detected (${msg}).`
                  : 'Conflicting active installation or credential detected.',
            };
          }
        } else {
          throw err;
        }
      }

      if (txOutcome.status === 'PROOF_REJECTED') {
        await this.logAuditEvent({
          personId: identity.personId,
          mobileDeviceId: txOutcome.conflictDeviceId || null,
          eventType: 'DEVICE_PROOF_REJECTED',
          reason: txOutcome.reason,
          ipAddress: params.ipAddress,
          metadata: { maskedInstallationId: maskInstallationId(validated.installationId) },
        }).catch(() => {});

        throw new ForbiddenError(txOutcome.reason, 'DEVICE_PROOF_REJECTED');
      }

      if (txOutcome.status === 'LIMIT_REACHED') {
        const maskedActive = txOutcome.activeRows.map((r) => mapDeviceRow(r));
        await this.logAuditEvent({
          personId: identity.personId,
          eventType: 'DEVICE_LIMIT_REJECTED',
          reason: 'Maximum of 2 active personal mobile devices already registered.',
          ipAddress: params.ipAddress,
          metadata: {
            attemptedInstallation: maskInstallationId(validated.installationId),
            attemptedModel: validated.deviceModel,
            activeDeviceCount: maskedActive.length,
          },
        }).catch(() => {});

        throw new ConflictError(
          'Maximum of 2 active personal mobile devices allowed per account. Revoke an existing device or use Primary Device Recovery.',
          'DEVICE_LIMIT_REACHED',
          {
            maxDevices: 2,
            activeDevices: maskedActive,
          }
        );
      }

      const currentDeviceId = String(txOutcome.deviceRow.id);

      if (txOutcome.isNewRegistration && txOutcome.newlyCreatedSlot) {
        const eventType =
          txOutcome.newlyCreatedSlot === 'PRIMARY'
            ? 'DEVICE_REGISTERED_PRIMARY'
            : 'DEVICE_REGISTERED_SECONDARY';

        await this.logAuditEvent({
          personId: identity.personId,
          mobileDeviceId: currentDeviceId,
          actorMobileDeviceId: currentDeviceId,
          eventType,
          slot: txOutcome.newlyCreatedSlot,
          reason: params.forcedPrimaryRecovery
            ? 'Registered via verified Primary Device Recovery'
            : `Registered as ${txOutcome.newlyCreatedSlot} mobile installation`,
          ipAddress: params.ipAddress,
          metadata: {
            deviceModel: validated.deviceModel,
            platform: validated.platform,
            maskedInstallationId: maskInstallationId(validated.installationId),
          },
        });

        if (txOutcome.newlyCreatedSlot === 'SECONDARY' && txOutcome.primaryDeviceIdForAlert) {
          await db.query(
            `INSERT INTO global_mobile_app_security_alerts (
               id, person_id, target_mobile_device_id, source_mobile_device_id,
               alert_type, title, message, is_read, metadata
             ) VALUES ($1, $2, $3, $4, 'NEW_SECONDARY_DEVICE', $5, $6, FALSE, $7);`,
            [
              crypto.randomUUID(),
              identity.personId,
              txOutcome.primaryDeviceIdForAlert,
              currentDeviceId,
              'New Secondary Device Linked',
              `${validated.deviceName} (${validated.platform}) signed in as your SECONDARY DDFarm mobile device.`,
              JSON.stringify({
                deviceName: validated.deviceName,
                deviceModel: validated.deviceModel,
                platform: validated.platform,
                registeredAt: new Date().toISOString(),
              }),
            ]
          );

          await this.logAuditEvent({
            personId: identity.personId,
            mobileDeviceId: txOutcome.primaryDeviceIdForAlert,
            actorMobileDeviceId: currentDeviceId,
            eventType: 'NEW_DEVICE_ALERT_CREATED',
            slot: 'SECONDARY',
            ipAddress: params.ipAddress,
            metadata: { sourceMobileDeviceId: currentDeviceId, deviceModel: validated.deviceModel },
          });
        }
      }

      const unreadRes = await db.query(
        `SELECT COUNT(*)::INTEGER AS cnt
         FROM global_mobile_app_security_alerts
         WHERE person_id = $1 AND is_read = FALSE;`,
        [identity.personId]
      );

      const mappedCurrent = mapDeviceRow(txOutcome.deviceRow, currentDeviceId);
      const mappedAll = txOutcome.activeRows.map((r) => mapDeviceRow(r, currentDeviceId));

      return {
        personId: identity.personId,
        device: mappedCurrent,
        slot: mappedCurrent.slot,
        sessionVersion: Number(txOutcome.deviceRow.session_version || 1),
        isNewRegistration: txOutcome.isNewRegistration,
        newlyCreatedSlot: txOutcome.newlyCreatedSlot,
        activeDevices: mappedAll,
        unreadAlertsCount: Number(unreadRes.rows[0]?.cnt || 0),
      };
    });
  }

  private async fetchActiveDeviceRows(personId: string): Promise<any[]> {
    const res = await db.query(
      `SELECT *
       FROM global_mobile_app_devices
       WHERE person_id = $1 AND status = 'ACTIVE'
       ORDER BY registered_at ASC;`,
      [personId]
    );
    return res.rows as any[];
  }

  /**
   * Authoritative middleware / refresh verification for tokens bound to a personal mobile device.
   * Immediately blocks revoked devices or stale session versions with 401 MOBILE_DEVICE_REVOKED.
   */
  public async verifyActiveMobileDeviceSession(params: {
    mobileDeviceId: string;
    personId?: string;
    mobileSessionVersion?: number;
    jti?: string;
    tokenType?: 'access' | 'refresh';
  }): Promise<VerifiedMobileSessionDevice> {
    const res = await db.query(
      `SELECT d.id, d.person_id, d.slot, d.status, d.revoked_at, d.session_version,
              i.status AS identity_status
       FROM global_mobile_app_devices d
       JOIN global_mobile_app_identities i ON i.id = d.person_id
       WHERE d.id::text = $1
       LIMIT 1;`,
      [params.mobileDeviceId]
    );

    if (res.rows.length === 0) {
      throw new UnauthorizedError(
        'Registered personal mobile device not found.',
        'MOBILE_DEVICE_REVOKED'
      );
    }

    const row = res.rows[0];
    if (params.personId && String(row.person_id) !== String(params.personId)) {
      throw new UnauthorizedError(
        'Mobile device ownership mismatch.',
        'MOBILE_DEVICE_MISMATCH'
      );
    }
    if (String(row.identity_status || 'ACTIVE').toUpperCase() !== 'ACTIVE') {
      throw new UnauthorizedError(
        'Personal mobile identity is suspended.',
        'PERSON_IDENTITY_SUSPENDED'
      );
    }
    if (String(row.status || '').toUpperCase() !== 'ACTIVE' || row.revoked_at != null) {
      throw new UnauthorizedError(
        'This mobile device has been revoked. Please sign in again on an authorized device.',
        'MOBILE_DEVICE_REVOKED'
      );
    }
    if (
      params.mobileSessionVersion !== undefined &&
      Number(row.session_version || 1) !== Number(params.mobileSessionVersion)
    ) {
      throw new UnauthorizedError(
        'Mobile device session has been invalidated. Please sign in again.',
        'MOBILE_DEVICE_REVOKED'
      );
    }

    if (params.jti) {
      const sessRes = await db.query(
        `SELECT revoked_at FROM global_mobile_app_sessions WHERE jti::text = $1 LIMIT 1;`,
        [params.jti]
      );
      if (sessRes.rows.length > 0 && sessRes.rows[0].revoked_at != null) {
        throw new UnauthorizedError(
          'Session token for this mobile device has been revoked.',
          'MOBILE_DEVICE_REVOKED'
        );
      }
    }

    return {
      personId: String(row.person_id),
      mobileDeviceId: String(row.id),
      slot: (String(row.slot).toUpperCase() === 'SECONDARY' ? 'SECONDARY' : 'PRIMARY') as MobileDeviceSlot,
      sessionVersion: Number(row.session_version || 1),
    };
  }

  public async recordIssuedMobileSessionTokens(params: {
    personId: string;
    mobileDeviceId: string;
    actorType: 'CUSTOMER' | 'STAFF';
    organizationId?: string | null;
    role: string;
    tokens: Array<{
      jti?: string;
      tokenType: 'access' | 'refresh';
      exp?: number;
    }>;
  }): Promise<void> {
    for (const item of params.tokens) {
      if (!item.jti) continue;
      const expiresAt = item.exp
        ? new Date(item.exp * 1000).toISOString()
        : new Date(Date.now() + (item.tokenType === 'refresh' ? 30 * 86400 : 86400) * 1000).toISOString();
      await db.query(
        `INSERT INTO global_mobile_app_sessions (
           jti, person_id, mobile_device_id, token_type, actor_type,
           organization_id, role, expires_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (jti) DO NOTHING;`,
        [
          item.jti,
          params.personId,
          params.mobileDeviceId,
          item.tokenType,
          params.actorType,
          params.organizationId || null,
          params.role,
          expiresAt,
        ]
      );
    }
  }

  public async touchDeviceLastSeen(mobileDeviceId?: string): Promise<void> {
    if (!mobileDeviceId) return;
    await db
      .query(
        `UPDATE global_mobile_app_devices
         SET last_seen_at = NOW(), updated_at = NOW()
         WHERE id = $1 AND status = 'ACTIVE';`,
        [mobileDeviceId]
      )
      .catch(() => {});
  }

  public async listPersonDevicesAndAlerts(params: {
    personId?: string;
    phone?: string;
    currentMobileDeviceId?: string;
  }): Promise<{
    personId: string;
    maxDevices: number;
    activeDevices: MaskedMobileDeviceDTO[];
    revokedDevices: MaskedMobileDeviceDTO[];
    alerts: MobileSecurityAlertDTO[];
    unreadAlertsCount: number;
  }> {
    let resolvedPersonId = params.personId;
    if (!resolvedPersonId && params.phone) {
      const identity = await this.ensurePersonIdentity({ phone: params.phone });
      resolvedPersonId = identity.personId;
    }
    if (!resolvedPersonId) {
      throw new BadRequestError('Person identity could not be resolved.', 'PERSON_IDENTITY_REQUIRED');
    }

    const devicesRes = await db.query(
      `SELECT *
       FROM global_mobile_app_devices
       WHERE person_id = $1
       ORDER BY
         CASE WHEN status = 'ACTIVE' THEN 0 ELSE 1 END,
         CASE WHEN slot = 'PRIMARY' THEN 0 ELSE 1 END,
         registered_at DESC;`,
      [resolvedPersonId]
    );

    const alertsRes = await db.query(
      `SELECT *
       FROM global_mobile_app_security_alerts
       WHERE person_id = $1
       ORDER BY created_at DESC
       LIMIT 25;`,
      [resolvedPersonId]
    );

    const mapped = (devicesRes.rows as any[]).map((r) => mapDeviceRow(r, params.currentMobileDeviceId));
    const activeDevices = mapped.filter((d) => d.status === 'ACTIVE');
    const revokedDevices = mapped.filter((d) => d.status === 'REVOKED').slice(0, 10);
    const alerts = (alertsRes.rows as any[]).map(mapAlertRow);
    const unreadAlertsCount = alerts.filter((a) => !a.isRead).length;

    return {
      personId: resolvedPersonId,
      maxDevices: 2,
      activeDevices,
      revokedDevices,
      alerts,
      unreadAlertsCount,
    };
  }

  public async markSecurityAlertRead(params: {
    personId: string;
    alertId: string;
  }): Promise<void> {
    const res = await db.query(
      `UPDATE global_mobile_app_security_alerts
       SET is_read = TRUE, read_at = NOW()
       WHERE id = $1 AND person_id = $2
       RETURNING id;`,
      [params.alertId, params.personId]
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Security alert not found.', 'ALERT_NOT_FOUND');
    }
  }

  /**
   * Revokes a SECONDARY personal mobile device without altering customer/staff/financial data.
   * Rejects attempts to revoke PRIMARY directly (must use OTP-verified Primary Device Recovery).
   */
  public async revokeSecondaryDevice(params: {
    personId: string;
    targetDeviceId: string;
    actorMobileDeviceId?: string;
    reason?: string;
    ipAddress?: string;
  }): Promise<{ revokedDevice: MaskedMobileDeviceDTO; activeDevices: MaskedMobileDeviceDTO[] }> {
    const cleanReason = String(params.reason || 'Revoked by account holder from DDFarm Account Security')
      .trim()
      .slice(0, 250);

    return withPersonDeviceLock(params.personId, async () => {
      const result = await db.withTransaction(async (client) => {
        await client.query(
          `SELECT id FROM global_mobile_app_identities WHERE id = $1 FOR UPDATE;`,
          [params.personId]
        );

        const targetRes = await client.query(
          `SELECT *
           FROM global_mobile_app_devices
           WHERE id = $1 AND person_id = $2
           LIMIT 1;`,
          [params.targetDeviceId, params.personId]
        );

        if (targetRes.rows.length === 0) {
          throw new NotFoundError('Registered personal mobile device not found.', 'DEVICE_NOT_FOUND');
        }

        const target = targetRes.rows[0];
        if (String(target.status).toUpperCase() !== 'ACTIVE') {
          throw new ConflictError('Device is already revoked.', 'DEVICE_ALREADY_REVOKED');
        }

        if (String(target.slot).toUpperCase() === 'PRIMARY') {
          throw new ForbiddenError(
            'PRIMARY device cannot be revoked directly. Use OTP-verified Primary Device Recovery.',
            'PRIMARY_RECOVERY_REQUIRED'
          );
        }

        const updRes = await client.query(
          `UPDATE global_mobile_app_devices
           SET status = 'REVOKED',
               revoked_at = NOW(),
               revoked_by_device_id = $1,
               revocation_reason = $2,
               updated_at = NOW()
           WHERE id = $3
           RETURNING *;`,
          [params.actorMobileDeviceId || null, cleanReason, target.id]
        );

        await this.invalidateDeviceTokens(client, String(target.id), 'SECONDARY_DEVICE_REVOKED');

        const activeRes = await client.query(
          `SELECT *
           FROM global_mobile_app_devices
           WHERE person_id = $1 AND status = 'ACTIVE'
           ORDER BY registered_at ASC;`,
          [params.personId]
        );

        return {
          revokedRow: updRes.rows[0],
          activeRows: activeRes.rows as any[],
        };
      });

      await this.logAuditEvent({
        personId: params.personId,
        mobileDeviceId: String(result.revokedRow.id),
        actorMobileDeviceId: params.actorMobileDeviceId || null,
        eventType: 'DEVICE_REVOKED_SECONDARY',
        slot: 'SECONDARY',
        reason: cleanReason,
        ipAddress: params.ipAddress,
        metadata: { deviceModel: result.revokedRow.device_model },
      });

      return {
        revokedDevice: mapDeviceRow(result.revokedRow, params.actorMobileDeviceId),
        activeDevices: result.activeRows.map((r) => mapDeviceRow(r, params.actorMobileDeviceId)),
      };
    });
  }

  /**
   * OTP-verified Primary Device Recovery (e.g., lost or stolen primary phone).
   * - Atomically revokes active PRIMARY and invalidates all its tokens.
   * - If called from existing active SECONDARY without replacing hardware, promotes SECONDARY -> PRIMARY.
   * - If a replacement installation is supplied, binds replacement as PRIMARY while preserving max-2 cap.
   */
  public async recoverPrimaryDevice(params: {
    phone: string;
    reason: string;
    newDeviceInstallation?: DeviceInstallationInput;
    actorMobileDeviceId?: string;
    ipAddress?: string;
  }): Promise<{
    personId: string;
    revokedPrimaryDevice: MaskedMobileDeviceDTO | null;
    promotedDevice: MaskedMobileDeviceDTO | null;
    registeredPrimaryDevice: MaskedMobileDeviceDTO | null;
    activeDevices: MaskedMobileDeviceDTO[];
  }> {
    const cleanReason = String(params.reason || 'Lost or replaced Primary mobile device')
      .trim()
      .slice(0, 300);
    if (cleanReason.length < 3) {
      throw new BadRequestError('Recovery reason is required.', 'RECOVERY_REASON_REQUIRED');
    }

    const identity = await this.ensurePersonIdentity({ phone: params.phone, markAuthenticated: true });
    const validatedNew = params.newDeviceInstallation
      ? validateInstallationInput(params.newDeviceInstallation)
      : null;

    return withPersonDeviceLock(identity.personId, async () => {
      const txResult = await db.withTransaction(async (client) => {
        await client.query(
          `SELECT id FROM global_mobile_app_identities WHERE id = $1 FOR UPDATE;`,
          [identity.personId]
        );

        const activeRes = await client.query(
          `SELECT *
           FROM global_mobile_app_devices
           WHERE person_id = $1 AND status = 'ACTIVE'
           ORDER BY registered_at ASC;`,
          [identity.personId]
        );
        const activeRows = activeRes.rows as any[];
        const currentPrimary = activeRows.find((r) => String(r.slot).toUpperCase() === 'PRIMARY') || null;
        const currentSecondary = activeRows.find((r) => String(r.slot).toUpperCase() === 'SECONDARY') || null;

        let revokedPrimaryRow: any = null;
        if (currentPrimary) {
          const updPrimary = await client.query(
            `UPDATE global_mobile_app_devices
             SET status = 'REVOKED',
                 revoked_at = NOW(),
                 revoked_by_device_id = $1,
                 revocation_reason = $2,
                 updated_at = NOW()
             WHERE id = $3
             RETURNING *;`,
            [params.actorMobileDeviceId || null, cleanReason, currentPrimary.id]
          );
          revokedPrimaryRow = updPrimary.rows[0];
          await this.invalidateDeviceTokens(client, String(currentPrimary.id), 'PRIMARY_DEVICE_RECOVERY');
        }

        let promotedRow: any = null;
        let registeredPrimaryRow: any = null;

        if (validatedNew) {
          // Verify no cross-person active conflict on replacement device
          const conflictRes = await client.query(
            `SELECT id, person_id, installation_id, credential_hash, public_key
             FROM global_mobile_app_devices
             WHERE status = 'ACTIVE'
               AND id <> $1
               AND (
                 installation_id = $2
                 OR credential_hash = $3
                 OR ($4::text IS NOT NULL AND public_key = $4)
               );`,
            [
              currentSecondary ? currentSecondary.id : '00000000-0000-0000-0000-000000000000',
              validatedNew.installationId,
              validatedNew.credentialHash,
              validatedNew.publicKey,
            ]
          );

          if (conflictRes.rows.length > 0) {
            throw new ForbiddenError(
              'Replacement device installation proof conflicts with another active installation.',
              'DEVICE_PROOF_REJECTED'
            );
          }

          if (
            currentSecondary &&
            String(currentSecondary.installation_id) === validatedNew.installationId
          ) {
            if (String(currentSecondary.credential_hash) !== validatedNew.credentialHash) {
              throw new ForbiddenError(
                'Secondary installation proof verification failed during recovery.',
                'DEVICE_PROOF_REJECTED'
              );
            }
            const promoRes = await client.query(
              `UPDATE global_mobile_app_devices
               SET slot = 'PRIMARY',
                   device_name = COALESCE($1, device_name),
                   device_model = COALESCE($2, device_model),
                   os_version = COALESCE($3, os_version),
                   app_version = COALESCE($4, app_version),
                   last_seen_at = NOW(),
                   updated_at = NOW()
               WHERE id = $5
               RETURNING *;`,
              [
                validatedNew.deviceName,
                validatedNew.deviceModel,
                validatedNew.osVersion,
                validatedNew.appVersion,
                currentSecondary.id,
              ]
            );
            promotedRow = promoRes.rows[0];
          } else {
            const replacementId = crypto.randomUUID();
            const insPrimary = await client.query(
              `INSERT INTO global_mobile_app_devices (
                 id, person_id, installation_id, slot, status,
                 credential_hash, public_key, device_name, device_model,
                 platform, os_version, app_version, session_version,
                 registered_at, last_seen_at
               ) VALUES ($1, $2, $3, 'PRIMARY', 'ACTIVE', $4, $5, $6, $7, $8, $9, $10, 1, NOW(), NOW())
               RETURNING *;`,
              [
                replacementId,
                identity.personId,
                validatedNew.installationId,
                validatedNew.credentialHash,
                validatedNew.publicKey,
                validatedNew.deviceName,
                validatedNew.deviceModel,
                validatedNew.platform,
                validatedNew.osVersion,
                validatedNew.appVersion,
              ]
            );
            registeredPrimaryRow = insPrimary.rows[0];
          }
        } else if (currentSecondary) {
          // Promote surviving SECONDARY to PRIMARY so the person never has an orphan secondary-only state
          const promoRes = await client.query(
            `UPDATE global_mobile_app_devices
             SET slot = 'PRIMARY',
                 updated_at = NOW()
             WHERE id = $1
             RETURNING *;`,
            [currentSecondary.id]
          );
          promotedRow = promoRes.rows[0];
        }

        const remainingActiveRes = await client.query(
          `SELECT *
           FROM global_mobile_app_devices
           WHERE person_id = $1 AND status = 'ACTIVE'
           ORDER BY CASE WHEN slot = 'PRIMARY' THEN 0 ELSE 1 END, registered_at ASC;`,
          [identity.personId]
        );

        return {
          revokedPrimaryRow,
          promotedRow,
          registeredPrimaryRow,
          activeRows: remainingActiveRes.rows as any[],
        };
      });

      if (txResult.revokedPrimaryRow) {
        await this.logAuditEvent({
          personId: identity.personId,
          mobileDeviceId: String(txResult.revokedPrimaryRow.id),
          actorMobileDeviceId: params.actorMobileDeviceId || null,
          eventType: 'DEVICE_REVOKED_PRIMARY_RECOVERY',
          slot: 'PRIMARY',
          reason: cleanReason,
          ipAddress: params.ipAddress,
          metadata: { deviceModel: txResult.revokedPrimaryRow.device_model },
        });
      }

      if (txResult.promotedRow) {
        await this.logAuditEvent({
          personId: identity.personId,
          mobileDeviceId: String(txResult.promotedRow.id),
          actorMobileDeviceId: params.actorMobileDeviceId || String(txResult.promotedRow.id),
          eventType: 'SECONDARY_PROMOTED_TO_PRIMARY',
          slot: 'PRIMARY',
          reason: 'Secondary device promoted to PRIMARY after primary recovery',
          ipAddress: params.ipAddress,
        });
      }

      if (txResult.registeredPrimaryRow) {
        await this.logAuditEvent({
          personId: identity.personId,
          mobileDeviceId: String(txResult.registeredPrimaryRow.id),
          actorMobileDeviceId: String(txResult.registeredPrimaryRow.id),
          eventType: 'DEVICE_REGISTERED_PRIMARY',
          slot: 'PRIMARY',
          reason: 'Replacement PRIMARY registered via OTP-verified recovery',
          ipAddress: params.ipAddress,
        });
      }

      const activeId =
        txResult.registeredPrimaryRow?.id ||
        txResult.promotedRow?.id ||
        params.actorMobileDeviceId;

      return {
        personId: identity.personId,
        revokedPrimaryDevice: txResult.revokedPrimaryRow
          ? mapDeviceRow(txResult.revokedPrimaryRow, activeId)
          : null,
        promotedDevice: txResult.promotedRow ? mapDeviceRow(txResult.promotedRow, activeId) : null,
        registeredPrimaryDevice: txResult.registeredPrimaryRow
          ? mapDeviceRow(txResult.registeredPrimaryRow, activeId)
          : null,
        activeDevices: txResult.activeRows.map((r) => mapDeviceRow(r, activeId)),
      };
    });
  }

  /**
   * Revokes every active personal mobile device and active session token bound to an OTP/verified phone
   * when full account deletion completes cleanly (keeping multi-device audit history intact).
   */
  public async revokeAllDevicesForAccountDeletion(params: {
    phone: string;
    reason: string;
    ipAddress?: string;
  }): Promise<{ revokedCount: number; personId: string | null }> {
    const { e164, clean10 } = normalizeCanonicalPhone(params.phone);
    const identRes = await db.query(
      `SELECT id
       FROM global_mobile_app_identities
       WHERE normalized_mobile_number = $1 OR normalized_mobile_number = $2
       LIMIT 1;`,
      [e164, clean10]
    );
    if (identRes.rows.length === 0) {
      return { revokedCount: 0, personId: null };
    }
    const personId = String(identRes.rows[0].id);

    return withPersonDeviceLock(personId, async () => {
      const revokedRows = await db.withTransaction(async (client) => {
        const revRes = await client.query(
          `UPDATE global_mobile_app_devices
           SET status = 'REVOKED',
               revoked_at = NOW(),
               revocation_reason = $2,
               updated_at = NOW()
           WHERE person_id = $1 AND status = 'ACTIVE'
           RETURNING id, slot, device_model, platform;`,
          [personId, params.reason]
        );
        for (const row of revRes.rows) {
          await this.invalidateDeviceTokens(client, String(row.id), params.reason);
        }
        return revRes.rows;
      });

      for (const row of revokedRows) {
        const slot = (String(row.slot).toUpperCase() === 'SECONDARY' ? 'SECONDARY' : 'PRIMARY') as MobileDeviceSlot;
        await this.logAuditEvent({
          personId,
          mobileDeviceId: String(row.id),
          eventType: slot === 'SECONDARY' ? 'DEVICE_REVOKED_SECONDARY' : 'DEVICE_REVOKED_PRIMARY_RECOVERY',
          slot,
          reason: params.reason,
          ipAddress: params.ipAddress,
          metadata: { source: 'ACCOUNT_DELETION', deviceModel: row.device_model, platform: row.platform },
        }).catch(() => {});
      }

      return { revokedCount: revokedRows.length, personId };
    });
  }
}

export const personalDeviceService = new PersonalDeviceService();
