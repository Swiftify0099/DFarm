import crypto from 'node:crypto';
import { validateKeyEntropyAndByteLength } from '../../config/env.js';

export interface CalibrationPasscodeAadContext {
  organizationId: string;
  centerId: string;
  deviceId: string;
  slot: 1 | 2 | 3;
}

export interface EncryptedCalibrationPasscode {
  envelope: string; // v1:<ivHex>:<authTagHex>:<cipherTextHex>
  keyReference: string;
}

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const ENVELOPE_VERSION = 'v1';

/**
 * Server-side AES-256-GCM Secret Vault for EKOMILK machine calibration passcodes.
 *
 * Security invariants:
 * - Uses dedicated 256-bit key (`CALIBRATION_VAULT_KEY_HEX` or `DATA_ENCRYPTION_KEY_HEX`),
 *   with rotation support via `DATA_ENCRYPTION_PREVIOUS_KEYS_HEX`.
 * - Every ciphertext is bound via Additional Authenticated Data (AAD) to:
 *     `organizationId + centerId + deviceId + slot`
 *   so moving a ciphertext across machines, centers, orgs, or slots fails decryption.
 * - Never logs, prints, or returns plaintext passcodes in REST responses or audit logs.
 */
export class DeviceCalibrationSecretVault {
  private readonly keyReference: string;

  constructor(keyReference = 'calib-vault-aes256gcm-v1') {
    this.keyReference = keyReference;
  }

  private resolveKeyRing(): { activeKey: Buffer; previousKeys: Buffer[]; keyReference: string } {
    const dedicated = (process.env['CALIBRATION_VAULT_KEY_HEX'] || '').trim();
    const shared = (process.env['DATA_ENCRYPTION_KEY_HEX'] || '').trim();
    const rawKeyHex = dedicated || shared;
    const keyName = dedicated ? 'CALIBRATION_VAULT_KEY_HEX' : 'DATA_ENCRYPTION_KEY_HEX';

    if (!rawKeyHex || !/^[0-9a-fA-F]{64}$/.test(rawKeyHex)) {
      throw new Error(
        `CRITICAL: ${keyName} must be configured as a valid 64-character hex string (256-bit AES key) to store or read machine calibration passcodes.`
      );
    }

    const isProd = process.env['NODE_ENV'] === 'production';
    if (isProd) {
      validateKeyEntropyAndByteLength(rawKeyHex, keyName);
    }

    const activeKey = Buffer.from(rawKeyHex, 'hex');
    if (activeKey.length !== 32) {
      throw new Error(`CRITICAL: ${keyName} must decode to exactly 32 bytes.`);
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
      throw new Error('INVALID_CALIBRATION_VAULT_AAD: organizationId, centerId, deviceId, and slot (1..3) are required.');
    }
    return Buffer.from(
      `DFARM:EKOMILK_CALIB:ORG=${ctx.organizationId}:CENTER=${ctx.centerId}:DEVICE=${ctx.deviceId}:SLOT=${ctx.slot}`,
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
    // Disallow ASCII control characters and newlines.
    if (/[\x00-\x1F\x7F]/.test(trimmed)) {
      throw new Error('INVALID_PASSCODE: Passcode cannot contain control characters.');
    }
    return trimmed;
  }

  public encryptPasscode(
    rawPasscode: string,
    ctx: CalibrationPasscodeAadContext
  ): EncryptedCalibrationPasscode {
    const clean = DeviceCalibrationSecretVault.validatePasscodeInput(rawPasscode);
    const { activeKey, keyReference } = this.resolveKeyRing();
    const iv = crypto.randomBytes(IV_LENGTH_BYTES);
    const aad = this.buildAad(ctx);

    const cipher = crypto.createCipheriv(ALGORITHM, activeKey, iv, {
      authTagLength: AUTH_TAG_LENGTH_BYTES,
    });
    cipher.setAAD(aad);

    const ciphertext = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return {
      envelope: `${ENVELOPE_VERSION}:${iv.toString('hex')}:${authTag.toString('hex')}:${ciphertext.toString('hex')}`,
      keyReference,
    };
  }

  /**
   * Decrypts a stored passcode strictly for future verified server-side workflows.
   * Never call this to populate API responses or logs.
   */
  public decryptPasscodeInternal(
    envelope: string,
    ctx: CalibrationPasscodeAadContext
  ): string {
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

    const aad = this.buildAad(ctx);
    const { activeKey, previousKeys } = this.resolveKeyRing();

    for (const key of [activeKey, ...previousKeys]) {
      try {
        const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
          authTagLength: AUTH_TAG_LENGTH_BYTES,
        });
        decipher.setAAD(aad);
        decipher.setAuthTag(authTag);
        const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
        return plain.toString('utf8');
      } catch {
        // Attempt next rotated key if configured
      }
    }

    throw new Error('CALIBRATION_VAULT_DECRYPTION_FAILED: Ciphertext integrity or AAD scope mismatch.');
  }

  public static stripSecretsFromObject(input: Record<string, unknown> | null | undefined): Record<string, unknown> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      if (/passcode|secret|password|pin|token|enc$|ciphertext/i.test(key)) {
        continue;
      }
      out[key] = value;
    }
    return out;
  }
}

export const deviceCalibrationSecretVault = new DeviceCalibrationSecretVault();
