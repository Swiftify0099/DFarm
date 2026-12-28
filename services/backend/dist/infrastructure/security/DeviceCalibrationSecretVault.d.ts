import { type EkomilkCalibrationDirection } from '@dfarm/shared-types';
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
    envelope: string;
    keyReference: string;
}
export interface CalibrationVaultReadiness {
    configured: boolean;
    keySource: 'DEDICATED' | 'SHARED_FALLBACK' | 'NONE';
    errorCode: string | null;
}
export interface GeneratedDeviceTicketKey {
    deviceKeyHex: string;
    keyId: string;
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
export declare class DeviceCalibrationSecretVault {
    private readonly keyReference;
    constructor(keyReference?: string);
    getVaultReadiness(): CalibrationVaultReadiness;
    private resolveKeyRing;
    private buildAad;
    private buildDeviceSecretAad;
    static validatePasscodeInput(rawValue: unknown): string;
    static deriveTicketKeyId(deviceKeyHex: string): string;
    static generateDeviceTicketKey(): GeneratedDeviceTicketKey;
    private encryptWithAad;
    private decryptWithAad;
    encryptPasscode(rawPasscode: string, ctx: CalibrationPasscodeAadContext): EncryptedCalibrationPasscode;
    /**
     * Decrypts a stored passcode strictly for verified server-side execution ticket generation.
     * Never call this to populate API responses, browser payloads, or logs.
     */
    decryptPasscodeInternal(envelope: string, ctx: CalibrationPasscodeAadContext): string;
    encryptDeviceSecret(rawHexSecret: string, ctx: CalibrationDeviceSecretAadContext): EncryptedCalibrationPasscode;
    decryptDeviceSecretInternal(envelope: string, ctx: CalibrationDeviceSecretAadContext): string;
    /**
     * Produces a device-bound, authenticated, AES-256-GCM encrypted execution ticket wire command:
     *   `CAL|<ticketSeq>|<keyId>|<ivHex24>|<tagHex32>|<cipherHex>`
     * Plaintext JSON is zeroed in memory immediately after encryption.
     */
    encryptExecutionTicket(input: CalibrationTicketEncryptInput): string;
    static stripSecretsFromObject(input: Record<string, unknown> | null | undefined): Record<string, unknown>;
}
export declare const deviceCalibrationSecretVault: DeviceCalibrationSecretVault;
//# sourceMappingURL=DeviceCalibrationSecretVault.d.ts.map