export interface CalibrationPasscodeAadContext {
    organizationId: string;
    centerId: string;
    deviceId: string;
    slot: 1 | 2 | 3;
}
export interface EncryptedCalibrationPasscode {
    envelope: string;
    keyReference: string;
}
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
export declare class DeviceCalibrationSecretVault {
    private readonly keyReference;
    constructor(keyReference?: string);
    private resolveKeyRing;
    private buildAad;
    static validatePasscodeInput(rawValue: unknown): string;
    encryptPasscode(rawPasscode: string, ctx: CalibrationPasscodeAadContext): EncryptedCalibrationPasscode;
    /**
     * Decrypts a stored passcode strictly for future verified server-side workflows.
     * Never call this to populate API responses or logs.
     */
    decryptPasscodeInternal(envelope: string, ctx: CalibrationPasscodeAadContext): string;
    static stripSecretsFromObject(input: Record<string, unknown> | null | undefined): Record<string, unknown>;
}
export declare const deviceCalibrationSecretVault: DeviceCalibrationSecretVault;
//# sourceMappingURL=DeviceCalibrationSecretVault.d.ts.map