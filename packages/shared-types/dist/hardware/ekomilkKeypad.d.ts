/**
 * DFarm — EKOMILK Ultra / MILKANA KAM98-2A BLE Keypad Control & Calibration Protocol
 *
 * Strictly separate from the read-only RS232 analyzer data stream (GPIO16 RX / GPIO17 TX unused).
 * Keypad presses operate dedicated ESP32 GPIOs (MODE=25, UP=26, DOWN=27, OK=32) with a
 * non-blocking 250ms active-HIGH pulse that automatically returns LOW.
 *
 * OEM PASSCODE / MENU SAFETY:
 * No OEM passcodes or menu sequences are hardcoded or assumed. Automatic passcode /
 * Developer Mode execution remains gated with `HARDWARE_SEQUENCE_NOT_VERIFIED`
 * until physically verified against the target analyzer hardware.
 */
import type { Esp32BridgeEnvelopeV1 } from './esp32Bridge.js';
export declare const EKOMILK_KEYPAD_KEYS: readonly ["MODE", "UP", "DOWN", "OK"];
export type EkomilkKeypadKey = (typeof EKOMILK_KEYPAD_KEYS)[number];
export declare const EKOMILK_KEYPAD_GPIO_MAP: Readonly<Record<EkomilkKeypadKey, number>>;
export declare const EKOMILK_KEYPAD_PULSE_MS: 250;
export declare const EKOMILK_KEYPAD_COMMAND_TIMEOUT_MS: 3000;
export declare const EKOMILK_KEYPAD_MAX_COMMAND_ID = 4294967295;
export declare const EKOMILK_KEYPAD_MAX_COMMAND_BYTES: 32;
export declare const EKOMILK_CALIBRATION_FIRMWARE_VERSION: "dfarm-ekomilk-kam98-ble-1.1.0";
export declare const EKOMILK_KEYPAD_CAPABILITY_ID: "KEYPAD_GPIO_25_26_27_32";
export declare const HARDWARE_SEQUENCE_NOT_VERIFIED_CODE: "HARDWARE_SEQUENCE_NOT_VERIFIED";
export declare const EKOMILK_ALLOWED_ADJUSTMENT_HUNDREDTHS: readonly [10, -10];
export type EkomilkAdjustmentHundredths = (typeof EKOMILK_ALLOWED_ADJUSTMENT_HUNDREDTHS)[number];
export type EkomilkDeveloperModeState = 'UNCONFIRMED' | 'OFF' | 'OPERATOR_CONFIRMED_ON' | 'MACHINE_VERIFIED_ON';
export type EkomilkKeypadCommandStatus = 'IDLE' | 'PENDING' | 'ACK_SUCCESS' | 'TIMEOUT' | 'DISCONNECTED' | 'BUSY' | 'REJECTED' | 'ERROR';
export interface EkomilkKeypadAck {
    commandId: number;
    key: EkomilkKeypadKey;
    status: 'PULSED';
}
export interface EkomilkKeypadErrorAck {
    commandId: number | null;
    key: string | null;
    reason: string;
}
export interface EkomilkKeypadCommandResult {
    ok: boolean;
    status: EkomilkKeypadCommandStatus;
    commandId: number | null;
    key: EkomilkKeypadKey;
    ackAtMs: number | null;
    error: string | null;
}
export interface EkomilkKeypadStateSnapshot {
    status: EkomilkKeypadCommandStatus;
    pending: boolean;
    activeCommandId: number | null;
    activeKey: EkomilkKeypadKey | null;
    lastCommandId: number | null;
    lastKey: EkomilkKeypadKey | null;
    lastAckAtMs: number | null;
    lastError: string | null;
}
export interface EkomilkPasscodeSlotMetadata {
    slot: 1 | 2 | 3;
    configured: boolean;
    maskedDisplay: '••••••••' | null;
    updatedAt: string | null;
    keyReference: string | null;
}
export interface EkomilkCalibrationConfigSummary {
    deviceId: string;
    deviceIdentifier: string;
    organizationId: string;
    centerId: string;
    firmwareVersion: string | null;
    passcodes: [
        EkomilkPasscodeSlotMetadata,
        EkomilkPasscodeSlotMetadata,
        EkomilkPasscodeSlotMetadata
    ];
    developerModeState: EkomilkDeveloperModeState;
    developerModeConfirmedAt: string | null;
    developerModeConfirmedBy: string | null;
    developerModeConfirmationNote: string | null;
    automationStatus: typeof HARDWARE_SEQUENCE_NOT_VERIFIED_CODE;
    oemSequenceVerified: false;
    affectedChannelStatus: 'UNVERIFIED_OEM_CHANNEL';
    lastAdjustmentChannel: string | null;
    lastAdjustmentHundredths: number | null;
    lastAdjustmentFormatted: string | null;
    lastAdjustmentStatus: string | null;
    updatedAt: string | null;
}
export interface EkomilkCalibrationAuditEntry {
    id: string;
    deviceId: string;
    deviceIdentifier?: string;
    actorUserId: string | null;
    actorRole: string | null;
    actorName?: string | null;
    eventType: string;
    channel: string | null;
    deltaHundredths: number | null;
    deltaFormatted: string | null;
    beforeHundredths: number | null;
    beforeFormatted: string | null;
    targetHundredths: number | null;
    targetFormatted: string | null;
    afterHundredths: number | null;
    afterFormatted: string | null;
    keypadCommandId: number | null;
    keypadKey: string | null;
    verificationStatus: string;
    developerModeState: EkomilkDeveloperModeState | null;
    notes: string | null;
    createdAt: string;
}
export declare function isValidKeypadKey(value: unknown): value is EkomilkKeypadKey;
export declare function isValidKeypadCommandId(value: unknown): value is number;
export declare function formatKeypadBleCommand(commandId: number, key: EkomilkKeypadKey): string;
export declare function parseKeypadBleCommand(raw: string): {
    commandId: number;
    key: EkomilkKeypadKey;
} | null;
export declare function isValidKeypadBleCommand(raw: string): boolean;
export declare function formatKeypadAckPayload(commandId: number, key: EkomilkKeypadKey): string;
export declare function parseKeypadAckPayload(payload: string): EkomilkKeypadAck | null;
export declare function parseKeypadErrorPayload(payload: string): EkomilkKeypadErrorAck | null;
export declare function isKeypadDiagnosticEnvelope(env: Pick<Esp32BridgeEnvelopeV1, 'msgType' | 'payload'>): boolean;
/**
 * Validates that a calibration adjustment delta is strictly +10 (+0.10) or -10 (-0.10)
 * in fixed-point integer hundredths. Rejects floating-point numbers and arbitrary steps.
 */
export declare function isAllowedAdjustmentDeltaHundredths(value: unknown): value is EkomilkAdjustmentHundredths;
/**
 * Parses a decimal string with up to 2 fractional digits into integer hundredths
 * purely with string & integer operations (no floating-point accumulation).
 */
export declare function parseFixedPointHundredths(input: string | number): number | null;
/**
 * Exact integer addition in hundredths (e.g. 450 + 10 = 460; 450 + (-10) = 440).
 */
export declare function applyHundredthsDelta(beforeHundredths: number, deltaHundredths: EkomilkAdjustmentHundredths): number;
/**
 * Formats integer hundredths strictly without floating-point division.
 * Example: 10 -> "+0.10", -10 -> "-0.10", 450 -> "4.50".
 */
export declare function formatHundredths(value: number, options?: {
    signed?: boolean;
}): string;
export declare function createInitialKeypadState(): EkomilkKeypadStateSnapshot;
/**
 * Shared single-in-flight keypad command tracker reused by both Collection Web
 * (`Esp32BleGatewayDriver`) and Expo Android (`ExpoHardwareSessionOrchestrator`).
 *
 * Guarantees:
 * - Strictly monotonic uint32 command IDs across clicks & reloads
 * - Single outstanding command (subsequent presses return BUSY while pending)
 * - Success resolved ONLY upon receiving matching CRC-verified `KEY_ACK|<id>|<key>|PULSED`
 * - Clean timeout and disconnect settlement
 */
export declare class EkomilkKeypadCommandTracker {
    private state;
    private lastGeneratedId;
    private timer;
    private pendingResolve;
    private onStateChange?;
    constructor(onStateChange?: (snap: EkomilkKeypadStateSnapshot) => void);
    getState(): EkomilkKeypadStateSnapshot;
    isPending(): boolean;
    nextCommandId(nowMs?: number): number;
    execute(params: {
        key: EkomilkKeypadKey;
        isConnected: boolean;
        writeCommand: (commandText: string, commandId: number) => Promise<void>;
        timeoutMs?: number;
        nowMs?: number;
    }): Promise<EkomilkKeypadCommandResult>;
    /**
     * Processes a CRC-verified, trusted `DIAGNOSTICS` envelope payload.
     * Returns true if the payload was a keypad control acknowledgement or error message.
     */
    handleDiagnosticPayload(payload: string, nowMs?: number): boolean;
    cancelPending(status?: 'DISCONNECTED' | 'TIMEOUT' | 'REJECTED', reason?: string): void;
    reset(): void;
    private settlePending;
    private updateState;
}
//# sourceMappingURL=ekomilkKeypad.d.ts.map