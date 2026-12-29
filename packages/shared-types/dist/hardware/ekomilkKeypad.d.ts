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
import { type Esp32BridgeEnvelopeV1, type Esp32DeviceTrustStatus } from './esp32Bridge.js';
export declare const EKOMILK_KEYPAD_KEYS: readonly ["MODE", "UP", "DOWN", "OK"];
export type EkomilkKeypadKey = (typeof EKOMILK_KEYPAD_KEYS)[number];
export declare const EKOMILK_KEYPAD_GPIO_MAP: Readonly<Record<EkomilkKeypadKey, number>>;
export declare const EKOMILK_KEYPAD_PULSE_MS: 250;
export declare const EKOMILK_KEYPAD_COMMAND_TIMEOUT_MS: 3000;
export declare const EKOMILK_KEYPAD_MAX_COMMAND_ID = 4294967295;
export declare const EKOMILK_KEYPAD_MAX_COMMAND_BYTES: 32;
export declare const EKOMILK_CALIBRATION_FIRMWARE_VERSION: "dfarm-ekomilk-kam98-ble-1.1.0";
export declare const EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION: "dfarm-ekomilk-kam98-ble-1.2.0";
export declare const EKOMILK_KEYPAD_CAPABILITY_ID: "KEYPAD_GPIO_25_26_27_32";
export declare const EKOMILK_CAL_TICKET_CAPABILITY_ID: "CAL_TICKET_V1_MBEDTLS_GCM";
export declare const HARDWARE_SEQUENCE_NOT_VERIFIED_CODE: "HARDWARE_SEQUENCE_NOT_VERIFIED";
/**
 * Structured, secret-free error codes for the EKOMILK vault & automatic calibration workflow.
 */
export declare const CALIBRATION_ERROR_CODES: Readonly<{
    readonly VAULT_NOT_CONFIGURED: "CALIBRATION_VAULT_NOT_CONFIGURED";
    readonly VAULT_KEY_INVALID: "CALIBRATION_VAULT_KEY_INVALID";
    readonly SCHEMA_NOT_READY: "CALIBRATION_SCHEMA_NOT_READY";
    readonly DEVICE_CONTEXT_INVALID: "CALIBRATION_DEVICE_CONTEXT_INVALID";
    readonly SAVE_FAILED: "CALIBRATION_SAVE_FAILED";
    readonly PASSCODES_INCOMPLETE: "CALIBRATION_PASSCODES_INCOMPLETE";
    readonly PROFILE_UNSUPPORTED: "CALIBRATION_PROFILE_UNSUPPORTED";
    readonly TICKET_KEY_NOT_PROVISIONED: "DEVICE_TICKET_KEY_NOT_PROVISIONED";
    readonly SERVER_KEY_NOT_PROVISIONED: "SERVER_KEY_NOT_PROVISIONED";
    readonly SERVER_KEY_REVOKED: "SERVER_KEY_REVOKED";
    readonly DEVICE_KEY_NOT_PROVISIONED: "DEVICE_KEY_NOT_PROVISIONED";
    readonly KEY_ID_MISMATCH: "KEY_ID_MISMATCH";
    readonly FIRMWARE_CAPABILITY_MISSING: "FIRMWARE_CAPABILITY_MISSING";
    readonly BLE_NOT_CONNECTED: "BLE_NOT_CONNECTED";
    readonly BLE_RX_NOT_READY: "BLE_RX_NOT_READY";
    readonly BLE_DEVICE_ID_MISMATCH: "BLE_DEVICE_ID_MISMATCH";
    readonly BLE_TRUST_UNVERIFIED: "BLE_TRUST_UNVERIFIED";
    readonly CURRENT_VALUE_UNAVAILABLE: "CALIBRATION_CURRENT_VALUE_UNAVAILABLE";
    readonly TARGET_OUT_OF_RANGE: "CALIBRATION_TARGET_OUT_OF_RANGE";
    readonly TICKET_INVALID: "CALIBRATION_TICKET_INVALID";
    readonly TICKET_EXPIRED: "CALIBRATION_TICKET_EXPIRED";
    readonly TICKET_REPLAYED: "CALIBRATION_TICKET_REPLAYED";
    readonly HARDWARE_SEQUENCE_NOT_VERIFIED: "HARDWARE_SEQUENCE_NOT_VERIFIED";
}>;
export type EkomilkCalibrationErrorCode = (typeof CALIBRATION_ERROR_CODES)[keyof typeof CALIBRATION_ERROR_CODES];
export type EkomilkTicketKeyVerificationState = 'SERVER_KEY_NOT_PROVISIONED' | 'SERVER_KEY_REVOKED' | 'PENDING_DEVICE_CHECK' | 'DEVICE_KEY_NOT_PROVISIONED' | 'KEY_ID_MISMATCH' | 'FIRMWARE_CAPABILITY_MISSING' | 'DEVICE_KEY_VERIFIED';
export type EkomilkBlockerResolutionType = 'SOFTWARE' | 'PROVISIONING' | 'CONFIGURATION' | 'HARDWARE_VERIFICATION';
export type EkomilkCalibrationDirection = '+' | '-';
export declare const EKOMILK_CAL_TICKET_TTL_SECONDS: 60;
export declare const EKOMILK_CAL_TICKET_MAX_WIRE_BYTES: 1024;
export declare const EKOMILK_CAL_TICKET_NONCE_HEX_LEN: 32;
export declare const EKOMILK_CAL_TICKET_KEY_ID_LEN: 8;
export interface EkomilkCalibrationParameterProfile {
    /** Machine-profile parameter identifier (never invented without physical OEM verification). */
    id: string;
    label: string;
    unit: string;
    /** Exact integer numerator representing one calibration point (e.g. 10 for 0.10 when scaleDivisor=100). */
    stepValueInt: number;
    /** Exact integer denominator (e.g. 100 for hundredths, 1000 for thousandths). */
    scaleDivisor: number;
    minPoints: number;
    maxPoints: number;
    defaultPoints: number;
    /** Optional physically verified absolute parameter value bounds in scaled integer units. */
    minValueInt?: number;
    maxValueInt?: number;
    oemVerified: boolean;
    verificationRef: string | null;
}
export interface EkomilkProfileVerificationChecklistItem {
    id: string;
    order: number;
    title: string;
    evidenceRequired: string;
    status: 'PENDING_PHYSICAL_EVIDENCE' | 'VERIFIED';
}
export declare const EKOMILK_KAM98_2A_VERIFICATION_CHECKLIST: readonly EkomilkProfileVerificationChecklistItem[];
export interface EkomilkMachineCalibrationProfile {
    profileId: string;
    model: string;
    hardwareRevision: string | null;
    supportedFirmwareVersions: readonly string[];
    keypadPulseMs: number;
    oemSequenceVerified: boolean;
    verificationEvidence: string | null;
    /** Empty until physically verified against the exact EKOMILK model/firmware menu. */
    parameters: readonly EkomilkCalibrationParameterProfile[];
    missingVerificationItems: readonly string[];
}
export declare const EKOMILK_MISSING_PHYSICAL_VERIFICATION_ITEMS: readonly string[];
/**
 * Registry of machine calibration profiles.
 * SECURITY & HARDWARE SAFETY:
 * No unverified OEM menu options, key counts, delays, passcode orders, or universal 0.10 step
 * assumptions may be added here. `oemSequenceVerified` may only be set to `true` after
 * documented physical bench verification on the exact hardware/firmware revision.
 */
export declare const EKOMILK_MACHINE_CALIBRATION_PROFILES: readonly EkomilkMachineCalibrationProfile[];
export declare function resolveEkomilkMachineProfile(firmwareVersion?: string | null, profiles?: readonly EkomilkMachineCalibrationProfile[]): EkomilkMachineCalibrationProfile | null;
export interface EkomilkCalibrationBlocker {
    code: string;
    label: string;
    detail: string;
    action?: string;
    resolutionType?: EkomilkBlockerResolutionType;
}
export interface EkomilkCalibrationReadiness {
    ready: boolean;
    blockers: EkomilkCalibrationBlocker[];
}
export type EkomilkCalibrationStage = 'IDLE' | 'VALIDATING_PRECONDITIONS' | 'REQUESTING_NONCE' | 'REQUESTING_TICKET' | 'TRANSFERRING_TICKET' | 'TICKET_RECEIVED' | 'AWAITING_DEVICE_AUTH' | 'AUTH_PASSED' | 'PROFILE_VERIFIED' | 'SEQUENCE_STARTED' | 'ENTERING_PASSCODE_1' | 'ENTERING_PASSCODE_2' | 'ENTERING_PASSCODE_3' | 'NAVIGATING_PARAMETER' | 'APPLYING_ADJUSTMENT' | 'KEYPAD_ACTION_COMPLETED' | 'WAITING_MACHINE_ACCEPTANCE' | 'LCD_CONFIRMATION_RECEIVED' | 'CONFIRMING_FINAL_VALUE' | 'REPORTING_RESULT' | 'COMPLETED' | 'FAILED' | 'ABORTED';
export declare const EKOMILK_CALIBRATION_ORDERED_STAGES: readonly EkomilkCalibrationStage[];
export interface EkomilkCalibrationStateSnapshot {
    stage: EkomilkCalibrationStage;
    running: boolean;
    ticketId: string | null;
    ticketSeq: number | null;
    parameterId: string | null;
    direction: EkomilkCalibrationDirection | null;
    points: number | null;
    deltaFormatted: string | null;
    currentValueFormatted: string | null;
    targetValueFormatted: string | null;
    confirmedValueFormatted: string | null;
    keyCommandCount: number;
    failureStage: EkomilkCalibrationStage | null;
    failureCode: string | null;
    message: string | null;
    updatedAtMs: number;
    history: Array<{
        stage: EkomilkCalibrationStage;
        atMs: number;
        note: string | null;
    }>;
}
export interface EkomilkCalNonceResponse {
    nonceHex: string;
    lastCalSeq: number;
    keyId: string | null;
    capabilities: string;
}
export interface EkomilkCalStageEvent {
    ticketSeq: number;
    stage: EkomilkCalibrationStage;
    detail: string;
}
export interface EkomilkCalDoneEvent {
    ticketSeq: number;
    confirmedValueRaw: string | null;
    keyCommandCount: number;
}
export interface EkomilkCalErrEvent {
    ticketSeq: number;
    stage: string;
    reason: string;
}
export interface EkomilkExecutionTicketResponse {
    ticketId: string;
    ticketSeq: number;
    keyId: string;
    nonceHex: string;
    expiresAt: string;
    profileId: string;
    parameterId: string;
    direction: EkomilkCalibrationDirection;
    points: number;
    stepValueInt: number;
    scaleDivisor: number;
    deltaValueInt: number;
    deltaFormatted: string;
    targetValueInt: number | null;
    targetValueFormatted: string | null;
    /** Opaque AES-256-GCM encrypted ticket command (`CAL|<seq>|<keyId>|<iv>|<tag>|<ct>`). Never contains plaintext passcodes. */
    wireCommand: string;
}
export interface EkomilkTicketKeyProvisionResponse {
    deviceId: string;
    deviceIdentifier: string;
    organizationId?: string;
    centerId?: string;
    keyId: string;
    /** One-time 64-hex CSPRNG per-device key shown only for offline ESP32 NVS provisioning. Never stored in browser storage. */
    deviceKeyHex: string;
    nvsNamespace: 'dfarm-sec';
    provisionedAt: string;
}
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
    automationStatus: typeof HARDWARE_SEQUENCE_NOT_VERIFIED_CODE | 'VERIFIED';
    oemSequenceVerified: boolean;
    affectedChannelStatus: 'UNVERIFIED_OEM_CHANNEL' | 'PROFILE_VERIFIED';
    lastAdjustmentChannel: string | null;
    lastAdjustmentHundredths: number | null;
    lastAdjustmentFormatted: string | null;
    lastAdjustmentStatus: string | null;
    updatedAt: string | null;
    /** Optional additive fields for automated calibration readiness (zero secrets). */
    profileId?: string | null;
    machineProfile?: EkomilkMachineCalibrationProfile | null;
    allPasscodesConfigured?: boolean;
    ticketKeyProvisioned?: boolean;
    ticketKeyRevoked?: boolean;
    ticketKeyId?: string | null;
    vaultConfigured?: boolean;
    vaultKeySource?: 'DEDICATED' | 'SHARED_FALLBACK' | 'NONE';
    schemaReady?: boolean;
    ticketSchemaReady?: boolean;
    calibrationReadiness?: EkomilkCalibrationReadiness;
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
export declare function isValidCalibrationDirection(value: unknown): value is EkomilkCalibrationDirection;
export declare function isValidCalibrationPointCount(points: unknown, param: Pick<EkomilkCalibrationParameterProfile, 'minPoints' | 'maxPoints'>): points is number;
/**
 * Computes signed integer delta for a verified calibration parameter strictly using integer math.
 */
export declare function calculateFixedPointDeltaInt(direction: EkomilkCalibrationDirection, points: number, stepValueInt: number): number;
/**
 * Computes target integer value using pure integer addition (no floats).
 */
export declare function calculateFixedPointTargetInt(currentValueInt: number, direction: EkomilkCalibrationDirection, points: number, stepValueInt: number): number;
/**
 * Formats an integer scaled by a power-of-10 divisor (e.g. 10, 100, 1000) without floating point.
 */
export declare function formatFixedPointScaled(valueInt: number, scaleDivisor: number, options?: {
    signed?: boolean;
}): string;
/**
 * Parses a decimal string into exact integer units scaled by a power-of-10 divisor.
 */
export declare function parseFixedPointScaled(input: string, scaleDivisor: number): number | null;
export declare const EKOMILK_REQUIRED_TICKET_CAPABILITIES: readonly string[];
export declare function hasRequiredCalibrationCapability(capabilities: string | null | undefined): boolean;
export declare function parseCapDiagnosticPayload(payload: string): {
    capabilities: string;
    keypadBuild: string | null;
} | null;
export declare function isTargetValueInRange(targetValueInt: number, param: Pick<EkomilkCalibrationParameterProfile, 'minValueInt' | 'maxValueInt'>): boolean;
export interface EkomilkTicketKeyPreflightResult {
    state: EkomilkTicketKeyVerificationState;
    verified: boolean;
    blockerCode: string | null;
    label: string;
    detail: string;
    action: string | null;
    resolutionType: EkomilkBlockerResolutionType | null;
}
/**
 * Evaluates end-to-end server + ESP32 device ticket key provisioning strictly from
 * live nonce evidence. A backend `ticketKeyProvisioned` DB flag alone never yields
 * `DEVICE_KEY_VERIFIED`.
 */
export declare function evaluateTicketKeyProvisioningState(input: {
    serverKeyProvisioned: boolean;
    serverKeyRevoked?: boolean;
    serverKeyId?: string | null;
    nonceResponse?: Pick<EkomilkCalNonceResponse, 'keyId' | 'capabilities'> | null;
    reportedCapabilities?: string | null;
}): EkomilkTicketKeyPreflightResult;
export declare function isValidCalNonceHex(value: unknown): value is string;
export declare function isValidCalKeyId(value: unknown): value is string;
export declare function isValidCalibrationWireCommand(wireCommand: string): boolean;
export declare function isAllowedCalibrationBleCommand(cmd: string): boolean;
export declare function buildCalibrationTicketAad(params: {
    bridgeDeviceId: string;
    organizationId: string;
    centerId: string;
    ticketSeq: number;
    keyId: string;
    nonceHex: string;
}): string;
export declare function parseCalNoncePayload(payload: string): EkomilkCalNonceResponse | null;
export declare function parseCalStagePayload(payload: string): EkomilkCalStageEvent | null;
export declare function parseCalDonePayload(payload: string): EkomilkCalDoneEvent | null;
export declare function parseCalErrPayload(payload: string): EkomilkCalErrEvent | null;
export declare function isCalibrationDiagnosticEnvelope(env: Pick<Esp32BridgeEnvelopeV1, 'msgType' | 'payload'>): boolean;
/**
 * Splits an opaque encrypted `CAL|...` wire command into BLE-MTU-safe framed commands:
 *   CAL_BEGIN|<seq>|<totalLen>|<crc16Hex4>
 *   CAL_DATA|<seq>|<offset>|<chunk>
 *   CAL_COMMIT|<seq>
 */
export declare function chunkCalibrationTicketCommand(wireCommand: string, ticketSeq: number, computeCrc16Hex: (input: string) => string, maxDataChunkBytes?: number): string[];
export declare function evaluateCalibrationReadiness(input: {
    isAuthorizedOwnerOrAdmin: boolean;
    hasRegisteredActiveMachine: boolean;
    deviceRevokedOrBlocked: boolean;
    machineProfile: EkomilkMachineCalibrationProfile | null;
    bleConnected: boolean;
    bleMatchesSelectedDevice: boolean;
    /** Granular BLE diagnostics (optional for backwards compatibility with legacy callers). */
    bleGattConnected?: boolean;
    bleTxReady?: boolean;
    bleRxReady?: boolean;
    bleTrustStatus?: Esp32DeviceTrustStatus | string | null;
    bleTrustRejectionReason?: string | null;
    bleBridgeDeviceId?: string | null;
    selectedStationIdentifier?: string | null;
    selectedDeviceId?: string | null;
    allPasscodesConfigured: boolean;
    ticketKeyProvisioned: boolean;
    ticketKeyRevoked?: boolean;
    /** When supplied (or when requireLiveDeviceKeyVerification=true), DB flag alone never passes. */
    ticketKeyVerificationState?: EkomilkTicketKeyVerificationState | null;
    ticketKeyVerificationDetail?: string | null;
    requireLiveDeviceKeyVerification?: boolean;
    firmwareCapabilities?: string | null;
    selectedParameterId: string | null;
    direction: EkomilkCalibrationDirection | null;
    points: number | null;
    /** Optional current readback validation. */
    currentValueInt?: number | null;
    requireCurrentValue?: boolean;
}): EkomilkCalibrationReadiness;
export declare function createInitialCalibrationState(nowMs?: number): EkomilkCalibrationStateSnapshot;
/**
 * Observable automatic calibration state machine.
 * Enforces single execution, ordered stage transitions, strict failure/abort semantics,
 * and never claims COMPLETED without explicit verified final-value confirmation.
 */
export declare class EkomilkCalibrationStateMachine {
    private state;
    private onChange?;
    constructor(onChange?: (snap: EkomilkCalibrationStateSnapshot) => void);
    getState(): EkomilkCalibrationStateSnapshot;
    start(params: {
        parameterId: string;
        direction: EkomilkCalibrationDirection;
        points: number;
        deltaFormatted: string;
        currentValueFormatted?: string | null;
        targetValueFormatted?: string | null;
    }, nowMs?: number): void;
    bindTicket(ticketId: string, ticketSeq: number, nowMs?: number): void;
    transition(stage: EkomilkCalibrationStage, message?: string | null, nowMs?: number): void;
    complete(params: {
        confirmedValueFormatted: string;
        keyCommandCount: number;
        message?: string;
    }, nowMs?: number): void;
    fail(terminalStage: 'FAILED' | 'ABORTED', failureCode: string, message: string, nowMs?: number): void;
    reset(nowMs?: number): void;
    private emit;
}
//# sourceMappingURL=ekomilkKeypad.d.ts.map