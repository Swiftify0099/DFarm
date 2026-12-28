import crypto from 'node:crypto';
import {
  CALIBRATION_ERROR_CODES,
  buildCalibrationTicketAad,
  isValidCalKeyId,
  isValidCalNonceHex,
  type EkomilkCalibrationDirection,
} from '@dfarm/shared-types';
import { validateKeyEntropyAndByteLength } from '../../config/env.js';
import { AppError } from '../../shared/errors/app-error.js';

export interface CalibrationPasscodeAadContext {
  organizationId: string;
  centerId: string;
  deviceId: string;
  slot: 1 | 2 | 3;
}

export interface CalibrationDeviceSecretAadContext {
  organizationId: string;
  centerId: string;
  deviceId: string;
  purpose: 'TICKET_KEY';
}

export interface EncryptedCalibrationPasscode {
  envelope: string; // v1:<ivHex>:<authTagHex>:<cipherTextHex>
  keyReference: string;
}

export interface CalibrationVaultReadiness {
  configured: boolean;
  keySource: 'DEDICATED' | 'SHARED_FALLBACK' | 'NONE';
  errorCode: string | null;
}

export interface GeneratedDeviceTicketKey {
  deviceKeyHex: string; // 64 hex chars (256-bit CSPRNG key)
  keyId: string; // 8 uppercase hex chars (non-secret SHA-256 fingerprint prefix)
}

export interface CalibrationTicketEncryptInput {
  ticketId: string;
  ticketSeq: number;
  organizationId: string;
  centerId: string;
  deviceIdentifier: string;
  profileId: string;
  parameterId: string;
  direction: EkomilkCalibrationDirection;
  points: number;
  stepValueInt: number;
  scaleDivisor: number;
  issuedAtEpochSec: number;
  expiresAtEpochSec: number;
  nonceHex: string;
  keyId: string;
  deviceKeyHex: string;
  passcodes: [string, string, string];
}

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const ENVELOPE_VERSION = 'v1';

function containsAsciiControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Server-side AES-256-GCM Secret Vault for EKOMILK machine calibration passcodes,
 * per-device ticket keys, and single-use encrypted ESP32 execution tickets.
 *
 * Security invariants:
 * - Uses dedicated 256-bit key (`CALIBRATION_VAULT_KEY_HEX`) or falls back to
 *   `DATA_ENCRYPTION_KEY_HEX`, with rotation support via `*_PREVIOUS_KEYS_HEX`.
 * - Every passcode ciphertext is bound via AAD to `organizationId + centerId + deviceId + slot`.
 * - Every per-device ticket key ciphertext is bound via distinct AAD (`PURPOSE=TICKET_KEY`).
 * - Every execution ticket is encrypted directly with the unique per-device 256-bit key
 *   (NEVER a shared default key) and bound to `bridgeDeviceId + org + center + ticketSeq + keyId + nonce`.
 * - Plaintext buffers are explicitly zeroed after encryption/decryption.
 * - Never logs, prints, or returns plaintext secrets or keys in REST errors/responses.
 */
export class DeviceCalibrationSecretVault {
  private readonly keyReference: string;

  constructor(keyReference = 'calib-vault-aes256gcm-v1') {
    this.keyReference = keyReference;
  }

  public getVaultReadiness(): CalibrationVaultReadiness {
    const dedicated = (process.env['CALIBRATION_VAULT_KEY_HEX'] || '').trim();
    const shared = (process.env['DATA_ENCRYPTION_KEY_HEX'] || '').trim();
    const keySource: CalibrationVaultReadiness['keySource'] = dedicated
      ? 'DEDICATED'
      : shared
        ? 'SHARED_FALLBACK'
        : 'NONE';

    try {
      this.resolveKeyRing();
      return { configured: true, keySource, errorCode: null };
    } catch (err: any) {
      return {
        configured: false,
        keySource,
        errorCode:
          err instanceof AppError
            ? err.code
            : CALIBRATION_ERROR_CODES.VAULT_KEY_INVALID,
      };
    }
  }

  private resolveKeyRing(): { activeKey: Buffer; previousKeys: Buffer[]; keyReference: string } {
    const dedicated = (process.env['CALIBRATION_VAULT_KEY_HEX'] || '').trim();
    const shared = (process.env['DATA_ENCRYPTION_KEY_HEX'] || '').trim();
    const rawKeyHex = dedicated || shared;
    const keyName = dedicated ? 'CALIBRATION_VAULT_KEY_HEX' : 'DATA_ENCRYPTION_KEY_HEX';

    if (!rawKeyHex) {
      throw new AppError(
        'Calibration vault encryption key is not configured on the server.',
        503,
        CALIBRATION_ERROR_CODES.VAULT_NOT_CONFIGURED
      );
    }

    if (!/^[0-9a-fA-F]{64}$/.test(rawKeyHex)) {
      throw new AppError(
        'Calibration vault encryption key configuration is invalid (expected 64 hexadecimal characters / 32 bytes).',
        503,
        CALIBRATION_ERROR_CODES.VAULT_KEY_INVALID
      );
    }

    const isProd = process.env['NODE_ENV'] === 'production';
    if (isProd) {
      try {
        validateKeyEntropyAndByteLength(rawKeyHex, keyName);
      } catch {
        throw new AppError(
          'Calibration vault encryption key failed production security entropy validation.',
          503,
          CALIBRATION_ERROR_CODES.VAULT_KEY_INVALID
        );
      }
    }

    const activeKey = Buffer.from(rawKeyHex, 'hex');
    if (activeKey.length !== 32) {
      throw new AppError(
        'Calibration vault encryption key must decode to exactly 32 bytes.',
        503,
        CALIBRATION_ERROR_CODES.VAULT_KEY_INVALID
      );
    }

    const prevEnv = (
      process.env['CALIBRATION_VAULT_PREVIOUS_KEYS_HEX'] ||
      process.env['DATA_ENCRYPTION_PREVIOUS_KEYS_HEX'] ||
      ''
    ).trim();

    const previousKeys = prevEnv
      .split(',')
      .map((s) => s.trim())
      .filter((hex) => /^[0-9a-fA-F]{64}$/.test(hex))
      .map((hex) => Buffer.from(hex, 'hex'))
      .filter((buf) => buf.length === 32);

    return {
      activeKey,
      previousKeys,
      keyReference: dedicated ? 'calib-vault-dedicated-v1' : this.keyReference,
    };
  }

  private buildAad(ctx: CalibrationPasscodeAadContext): Buffer {
    if (!ctx.organizationId || !ctx.centerId || !ctx.deviceId || ![1, 2, 3].includes(ctx.slot)) {
      throw new AppError(
        'Valid organization, center, device, and passcode slot context are required.',
        400,
        CALIBRATION_ERROR_CODES.DEVICE_CONTEXT_INVALID
      );
    }
    return Buffer.from(
      `DFARM:EKOMILK_CALIB:ORG=${ctx.organizationId}:CENTER=${ctx.centerId}:DEVICE=${ctx.deviceId}:SLOT=${ctx.slot}`,
      'utf8'
    );
  }

  private buildDeviceSecretAad(ctx: CalibrationDeviceSecretAadContext): Buffer {
    if (!ctx.organizationId || !ctx.centerId || !ctx.deviceId || ctx.purpose !== 'TICKET_KEY') {
      throw new AppError(
        'Valid organization, center, device, and secret purpose context are required.',
        400,
        CALIBRATION_ERROR_CODES.DEVICE_CONTEXT_INVALID
      );
    }
    return Buffer.from(
      `DFARM:EKOMILK_DEV_SECRET:ORG=${ctx.organizationId}:CENTER=${ctx.centerId}:DEVICE=${ctx.deviceId}:PURPOSE=${ctx.purpose}`,
      'utf8'
    );
  }

  public static validatePasscodeInput(rawValue: unknown): string {
    if (typeof rawValue !== 'string') {
      throw new Error('INVALID_PASSCODE: Passcode must be a non-empty string.');
    }
    const trimmed = rawValue.trim();
    if (trimmed.length === 0 || trimmed.length > 32) {
      throw new Error('INVALID_PASSCODE: Passcode length must be between 1 and 32 characters.');
    }
    if (containsAsciiControlChar(trimmed)) {
      throw new Error('INVALID_PASSCODE: Passcode cannot contain control characters.');
    }
    return trimmed;
  }

  public static deriveTicketKeyId(deviceKeyHex: string): string {
    if (!/^[0-9a-fA-F]{64}$/.test(deviceKeyHex)) {
      throw new AppError(
        'Device ticket key must be 64 hexadecimal characters (32 bytes).',
        500,
        CALIBRATION_ERROR_CODES.TICKET_INVALID
      );
    }
    const keyBuf = Buffer.from(deviceKeyHex, 'hex');
    try {
      return crypto.createHash('sha256').update(keyBuf).digest('hex').slice(0, 8).toUpperCase();
    } finally {
      keyBuf.fill(0);
    }
  }

  public static generateDeviceTicketKey(): GeneratedDeviceTicketKey {
    const raw = crypto.randomBytes(32);
    const deviceKeyHex = raw.toString('hex').toUpperCase();
    raw.fill(0);
    return {
      deviceKeyHex,
      keyId: DeviceCalibrationSecretVault.deriveTicketKeyId(deviceKeyHex),
    };
  }

  private encryptWithAad(plaintext: string, aad: Buffer): EncryptedCalibrationPasscode {
    const { activeKey, previousKeys, keyReference } = this.resolveKeyRing();
    const iv = crypto.randomBytes(IV_LENGTH_BYTES);
    const plainBuf = Buffer.from(plaintext, 'utf8');
    try {
      const cipher = crypto.createCipheriv(ALGORITHM, activeKey, iv, {
        authTagLength: AUTH_TAG_LENGTH_BYTES,
      });
      cipher.setAAD(aad);
      const ciphertext = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
      const authTag = cipher.getAuthTag();
      return {
        envelope: `${ENVELOPE_VERSION}:${iv.toString('hex')}:${authTag.toString('hex')}:${ciphertext.toString('hex')}`,
        keyReference,
      };
    } finally {
      plainBuf.fill(0);
      activeKey.fill(0);
      for (const prev of previousKeys) prev.fill(0);
    }
  }

  private decryptWithAad(envelope: string, aad: Buffer): string {
    if (!envelope || typeof envelope !== 'string') {
      throw new Error('INVALID_VAULT_ENVELOPE');
    }
    const parts = envelope.split(':');
    if (parts.length !== 4 || parts[0] !== ENVELOPE_VERSION || !parts[1] || !parts[2] || !parts[3]) {
      throw new Error('INVALID_VAULT_ENVELOPE_FORMAT');
    }
    const iv = Buffer.from(parts[1], 'hex');
    const authTag = Buffer.from(parts[2], 'hex');
    const ciphertext = Buffer.from(parts[3], 'hex');
    if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_LENGTH_BYTES) {
      throw new Error('INVALID_VAULT_ENVELOPE_LENGTH');
    }

    const { activeKey, previousKeys } = this.resolveKeyRing();
    try {
      for (const key of [activeKey, ...previousKeys]) {
        try {
          const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
            authTagLength: AUTH_TAG_LENGTH_BYTES,
          });
          decipher.setAAD(aad);
          decipher.setAuthTag(authTag);
          const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
          const str = plain.toString('utf8');
          plain.fill(0);
          return str;
        } catch {
          // Attempt next rotated key if configured
        }
      }
    } finally {
      activeKey.fill(0);
      for (const prev of previousKeys) prev.fill(0);
    }

    throw new Error('CALIBRATION_VAULT_DECRYPTION_FAILED: Ciphertext integrity or AAD scope mismatch.');
  }

  public encryptPasscode(
    rawPasscode: string,
    ctx: CalibrationPasscodeAadContext
  ): EncryptedCalibrationPasscode {
    const clean = DeviceCalibrationSecretVault.validatePasscodeInput(rawPasscode);
    const aad = this.buildAad(ctx);
    return this.encryptWithAad(clean, aad);
  }

  /**
   * Decrypts a stored passcode strictly for verified server-side execution ticket generation.
   * Never call this to populate API responses, browser payloads, or logs.
   */
  public decryptPasscodeInternal(
    envelope: string,
    ctx: CalibrationPasscodeAadContext
  ): string {
    const aad = this.buildAad(ctx);
    return this.decryptWithAad(envelope, aad);
  }

  public encryptDeviceSecret(
    rawHexSecret: string,
    ctx: CalibrationDeviceSecretAadContext
  ): EncryptedCalibrationPasscode {
    if (!/^[0-9a-fA-F]{64}$/.test(rawHexSecret)) {
      throw new AppError(
        'Device ticket key must be 64 hexadecimal characters (32 bytes).',
        400,
        CALIBRATION_ERROR_CODES.TICKET_INVALID
      );
    }
    const aad = this.buildDeviceSecretAad(ctx);
    return this.encryptWithAad(rawHexSecret.toUpperCase(), aad);
  }

  public decryptDeviceSecretInternal(
    envelope: string,
    ctx: CalibrationDeviceSecretAadContext
  ): string {
    const aad = this.buildDeviceSecretAad(ctx);
    return this.decryptWithAad(envelope, aad);
  }

  /**
   * Produces a device-bound, authenticated, AES-256-GCM encrypted execution ticket wire command:
   *   `CAL|<ticketSeq>|<keyId>|<ivHex24>|<tagHex32>|<cipherHex>`
   * Plaintext JSON is zeroed in memory immediately after encryption.
   */
  public encryptExecutionTicket(input: CalibrationTicketEncryptInput): string {
    if (!/^[0-9a-fA-F]{64}$/.test(input.deviceKeyHex)) {
      throw new AppError(
        'Invalid per-device ticket key.',
        503,
        CALIBRATION_ERROR_CODES.TICKET_KEY_NOT_PROVISIONED
      );
    }
    if (!isValidCalKeyId(input.keyId)) {
      throw new AppError('Invalid device ticket key identifier.', 400, CALIBRATION_ERROR_CODES.TICKET_INVALID);
    }
    if (!isValidCalNonceHex(input.nonceHex)) {
      throw new AppError('Invalid single-use BLE nonce.', 400, CALIBRATION_ERROR_CODES.TICKET_INVALID);
    }

    const derivedKeyId = DeviceCalibrationSecretVault.deriveTicketKeyId(input.deviceKeyHex);
    if (derivedKeyId !== input.keyId.toUpperCase()) {
      throw new AppError('Device ticket key fingerprint mismatch.', 400, CALIBRATION_ERROR_CODES.TICKET_INVALID);
    }

    const keyBuf = Buffer.from(input.deviceKeyHex, 'hex');
    const iv = crypto.randomBytes(IV_LENGTH_BYTES);
    const aadStr = buildCalibrationTicketAad({
      bridgeDeviceId: input.deviceIdentifier,
      organizationId: input.organizationId,
      centerId: input.centerId,
      ticketSeq: input.ticketSeq,
      keyId: input.keyId,
      nonceHex: input.nonceHex,
    });
    const aad = Buffer.from(aadStr, 'utf8');
    const payloadJson = JSON.stringify({
      v: 1,
      tid: input.ticketId,
      seq: input.ticketSeq,
      org: input.organizationId,
      ctr: input.centerId,
      dev: input.deviceIdentifier,
      prof: input.profileId,
      param: input.parameterId,
      dir: input.direction,
      pts: input.points,
      step: input.stepValueInt,
      div: input.scaleDivisor,
      iat: input.issuedAtEpochSec,
      exp: input.expiresAtEpochSec,
      p: input.passcodes,
    });
    const plainBuf = Buffer.from(payloadJson, 'utf8');

    try {
      const cipher = crypto.createCipheriv(ALGORITHM, keyBuf, iv, {
        authTagLength: AUTH_TAG_LENGTH_BYTES,
      });
      cipher.setAAD(aad);
      const ciphertext = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
      const authTag = cipher.getAuthTag();
      return `CAL|${input.ticketSeq}|${input.keyId.toUpperCase()}|${iv.toString('hex').toUpperCase()}|${authTag.toString('hex').toUpperCase()}|${ciphertext.toString('hex').toUpperCase()}`;
    } finally {
      plainBuf.fill(0);
      keyBuf.fill(0);
    }
  }

  public static stripSecretsFromObject(input: Record<string, unknown> | null | undefined): Record<string, unknown> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      if (/passcode|secret|password|pin|token|enc$|ciphertext|devicekey|wirecommand|ticketbody/i.test(key)) {
        continue;
      }
      out[key] = value;
    }
    return out;
  }
}

export const deviceCalibrationSecretVault = new DeviceCalibrationSecretVault();
