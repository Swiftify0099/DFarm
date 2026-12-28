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

export const EKOMILK_KEYPAD_KEYS = ['MODE', 'UP', 'DOWN', 'OK'] as const;
export type EkomilkKeypadKey = (typeof EKOMILK_KEYPAD_KEYS)[number];

export const EKOMILK_KEYPAD_GPIO_MAP: Readonly<Record<EkomilkKeypadKey, number>> = Object.freeze({
  MODE: 25,
  UP: 26,
  DOWN: 27,
  OK: 32,
});

export const EKOMILK_KEYPAD_PULSE_MS = 250 as const;
export const EKOMILK_KEYPAD_COMMAND_TIMEOUT_MS = 3000 as const;
export const EKOMILK_KEYPAD_MAX_COMMAND_ID = 0xffffffff; // uint32 max: 4294967295
export const EKOMILK_KEYPAD_MAX_COMMAND_BYTES = 32 as const;

export const EKOMILK_CALIBRATION_FIRMWARE_VERSION = 'dfarm-ekomilk-kam98-ble-1.1.0' as const;
export const EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION = 'dfarm-ekomilk-kam98-ble-1.2.0' as const;
export const EKOMILK_KEYPAD_CAPABILITY_ID = 'KEYPAD_GPIO_25_26_27_32' as const;
export const EKOMILK_CAL_TICKET_CAPABILITY_ID = 'CAL_TICKET_V1_MBEDTLS_GCM' as const;

export const HARDWARE_SEQUENCE_NOT_VERIFIED_CODE = 'HARDWARE_SEQUENCE_NOT_VERIFIED' as const;

/**
 * Structured, secret-free error codes for the EKOMILK vault & automatic calibration workflow.
 */
export const CALIBRATION_ERROR_CODES = Object.freeze({
  VAULT_NOT_CONFIGURED: 'CALIBRATION_VAULT_NOT_CONFIGURED',
  VAULT_KEY_INVALID: 'CALIBRATION_VAULT_KEY_INVALID',
  SCHEMA_NOT_READY: 'CALIBRATION_SCHEMA_NOT_READY',
  DEVICE_CONTEXT_INVALID: 'CALIBRATION_DEVICE_CONTEXT_INVALID',
  SAVE_FAILED: 'CALIBRATION_SAVE_FAILED',
  PASSCODES_INCOMPLETE: 'CALIBRATION_PASSCODES_INCOMPLETE',
  PROFILE_UNSUPPORTED: 'CALIBRATION_PROFILE_UNSUPPORTED',
  TICKET_KEY_NOT_PROVISIONED: 'DEVICE_TICKET_KEY_NOT_PROVISIONED',
  TICKET_INVALID: 'CALIBRATION_TICKET_INVALID',
  TICKET_EXPIRED: 'CALIBRATION_TICKET_EXPIRED',
  TICKET_REPLAYED: 'CALIBRATION_TICKET_REPLAYED',
  HARDWARE_SEQUENCE_NOT_VERIFIED: HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
} as const);

export type EkomilkCalibrationErrorCode =
  (typeof CALIBRATION_ERROR_CODES)[keyof typeof CALIBRATION_ERROR_CODES];

export type EkomilkCalibrationDirection = '+' | '-';

export const EKOMILK_CAL_TICKET_TTL_SECONDS = 60 as const;
export const EKOMILK_CAL_TICKET_MAX_WIRE_BYTES = 1024 as const;
export const EKOMILK_CAL_TICKET_NONCE_HEX_LEN = 32 as const;
export const EKOMILK_CAL_TICKET_KEY_ID_LEN = 8 as const;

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
  oemVerified: boolean;
  verificationRef: string | null;
}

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

export const EKOMILK_MISSING_PHYSICAL_VERIFICATION_ITEMS: readonly string[] = Object.freeze([
  'Exact EKOMILK Ultra / MILKANA KAM98-2A PCB & hardware revision',
  'Exact analyzer OEM firmware version string',
  'Exact key sequence to enter the calibration / Developer Mode menu',
  'Exact order of Passcode 1, Passcode 2, and Passcode 3 prompts',
  'Exact keypad digit-entry interaction (UP/DOWN cycling vs OK advance vs cancel/back)',
  'Exact menu navigation steps and supported calibration parameter list',
  'Exact physical meaning (step size, unit, and min/max range) of one + or - point per parameter',
  'Exact LCD acceptance/confirmation indicator and pulse-width bench test (250ms vs 550ms)',
]);

/**
 * Registry of machine calibration profiles.
 * SECURITY & HARDWARE SAFETY:
 * No unverified OEM menu options, key counts, delays, passcode orders, or universal 0.10 step
 * assumptions may be added here. `oemSequenceVerified` may only be set to `true` after
 * documented physical bench verification on the exact hardware/firmware revision.
 */
export const EKOMILK_MACHINE_CALIBRATION_PROFILES: readonly EkomilkMachineCalibrationProfile[] = Object.freeze([
  Object.freeze({
    profileId: 'EKOMILK_ULTRA_KAM98_2A_UNVERIFIED',
    model: 'EKOMILK Ultra / MILKANA KAM98-2A',
    hardwareRevision: null,
    supportedFirmwareVersions: Object.freeze([
      EKOMILK_CALIBRATION_FIRMWARE_VERSION,
      EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION,
    ]),
    keypadPulseMs: EKOMILK_KEYPAD_PULSE_MS,
    oemSequenceVerified: false,
    verificationEvidence: null,
    parameters: Object.freeze([]),
    missingVerificationItems: EKOMILK_MISSING_PHYSICAL_VERIFICATION_ITEMS,
  }),
]);

export function resolveEkomilkMachineProfile(
  firmwareVersion?: string | null,
  profiles: readonly EkomilkMachineCalibrationProfile[] = EKOMILK_MACHINE_CALIBRATION_PROFILES
): EkomilkMachineCalibrationProfile | null {
  const clean = typeof firmwareVersion === 'string' ? firmwareVersion.trim() : '';
  if (!clean) return null;
  return profiles.find((p) => p.supportedFirmwareVersions.includes(clean)) ?? null;
}

export interface EkomilkCalibrationBlocker {
  code: string;
  label: string;
  detail: string;
}

export interface EkomilkCalibrationReadiness {
  ready: boolean;
  blockers: EkomilkCalibrationBlocker[];
}

export type EkomilkCalibrationStage =
  | 'IDLE'
  | 'VALIDATING_PRECONDITIONS'
  | 'REQUESTING_NONCE'
  | 'REQUESTING_TICKET'
  | 'TRANSFERRING_TICKET'
  | 'AWAITING_DEVICE_AUTH'
  | 'ENTERING_PASSCODE_1'
  | 'ENTERING_PASSCODE_2'
  | 'ENTERING_PASSCODE_3'
  | 'NAVIGATING_PARAMETER'
  | 'APPLYING_ADJUSTMENT'
  | 'WAITING_MACHINE_ACCEPTANCE'
  | 'CONFIRMING_FINAL_VALUE'
  | 'REPORTING_RESULT'
  | 'COMPLETED'
  | 'FAILED'
  | 'ABORTED';

export const EKOMILK_CALIBRATION_ORDERED_STAGES: readonly EkomilkCalibrationStage[] = Object.freeze([
  'VALIDATING_PRECONDITIONS',
  'REQUESTING_NONCE',
  'REQUESTING_TICKET',
  'TRANSFERRING_TICKET',
  'AWAITING_DEVICE_AUTH',
  'ENTERING_PASSCODE_1',
  'ENTERING_PASSCODE_2',
  'ENTERING_PASSCODE_3',
  'NAVIGATING_PARAMETER',
  'APPLYING_ADJUSTMENT',
  'WAITING_MACHINE_ACCEPTANCE',
  'CONFIRMING_FINAL_VALUE',
  'REPORTING_RESULT',
  'COMPLETED',
]);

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
  history: Array<{ stage: EkomilkCalibrationStage; atMs: number; note: string | null }>;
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
  keyId: string;
  /** One-time 64-hex CSPRNG per-device key shown only for offline ESP32 NVS provisioning. Never stored in browser storage. */
  deviceKeyHex: string;
  nvsNamespace: 'dfarm-sec';
  provisionedAt: string;
}

export const EKOMILK_ALLOWED_ADJUSTMENT_HUNDREDTHS = [10, -10] as const;
export type EkomilkAdjustmentHundredths = (typeof EKOMILK_ALLOWED_ADJUSTMENT_HUNDREDTHS)[number];

export type EkomilkDeveloperModeState =
  | 'UNCONFIRMED'
  | 'OFF'
  | 'OPERATOR_CONFIRMED_ON'
  | 'MACHINE_VERIFIED_ON';

export type EkomilkKeypadCommandStatus =
  | 'IDLE'
  | 'PENDING'
  | 'ACK_SUCCESS'
  | 'TIMEOUT'
  | 'DISCONNECTED'
  | 'BUSY'
  | 'REJECTED'
  | 'ERROR';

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
    EkomilkPasscodeSlotMetadata,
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

const VALID_KEY_SET = new Set<string>(EKOMILK_KEYPAD_KEYS);
const KEYPAD_CMD_EXACT_REGEX = /^KEY\|([1-9][0-9]{0,9})\|(MODE|UP|DOWN|OK)$/;
const KEYPAD_ACK_EXACT_REGEX = /^KEY_ACK\|([1-9][0-9]{0,9})\|(MODE|UP|DOWN|OK)\|PULSED$/;
const KEYPAD_ERR_EXACT_REGEX = /^KEY_ERR\|(0|[1-9][0-9]{0,9})\|(NONE|MODE|UP|DOWN|OK)\|([A-Z0-9_]{1,40})$/;
const FIXED_POINT_HUNDREDTHS_REGEX = /^([+-])?(\d+)(?:\.(\d{1,2}))?$/;

export function isValidKeypadKey(value: unknown): value is EkomilkKeypadKey {
  return typeof value === 'string' && VALID_KEY_SET.has(value);
}

export function isValidKeypadCommandId(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= EKOMILK_KEYPAD_MAX_COMMAND_ID
  );
}

export function formatKeypadBleCommand(commandId: number, key: EkomilkKeypadKey): string {
  if (!isValidKeypadCommandId(commandId)) {
    throw new Error(`INVALID_KEYPAD_COMMAND_ID: Command ID must be an integer between 1 and ${EKOMILK_KEYPAD_MAX_COMMAND_ID}.`);
  }
  if (!isValidKeypadKey(key)) {
    throw new Error(`INVALID_KEYPAD_KEY: Unsupported keypad key '${String(key)}'.`);
  }
  return `KEY|${commandId}|${key}`;
}

export function parseKeypadBleCommand(
  raw: string
): { commandId: number; key: EkomilkKeypadKey } | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > EKOMILK_KEYPAD_MAX_COMMAND_BYTES) {
    return null;
  }
  const match = KEYPAD_CMD_EXACT_REGEX.exec(raw);
  if (!match || !match[1] || !match[2]) return null;
  const cmdId = Number(match[1]);
  if (!isValidKeypadCommandId(cmdId)) return null;
  if (!isValidKeypadKey(match[2])) return null;
  return { commandId: cmdId, key: match[2] };
}

export function isValidKeypadBleCommand(raw: string): boolean {
  return parseKeypadBleCommand(raw) !== null;
}

export function formatKeypadAckPayload(commandId: number, key: EkomilkKeypadKey): string {
  if (!isValidKeypadCommandId(commandId)) {
    throw new Error('INVALID_KEYPAD_COMMAND_ID');
  }
  if (!isValidKeypadKey(key)) {
    throw new Error('INVALID_KEYPAD_KEY');
  }
  return `KEY_ACK|${commandId}|${key}|PULSED`;
}

export function parseKeypadAckPayload(payload: string): EkomilkKeypadAck | null {
  if (typeof payload !== 'string' || payload.length === 0 || payload.length > 64) {
    return null;
  }
  const match = KEYPAD_ACK_EXACT_REGEX.exec(payload.trim());
  if (!match || !match[1] || !match[2]) return null;
  const commandId = Number(match[1]);
  if (!isValidKeypadCommandId(commandId) || !isValidKeypadKey(match[2])) return null;
  return {
    commandId,
    key: match[2],
    status: 'PULSED',
  };
}

export function parseKeypadErrorPayload(payload: string): EkomilkKeypadErrorAck | null {
  if (typeof payload !== 'string' || payload.length === 0 || payload.length > 96) {
    return null;
  }
  const match = KEYPAD_ERR_EXACT_REGEX.exec(payload.trim());
  if (!match || !match[1] || !match[2] || !match[3]) return null;
  const parsedId = Number(match[1]);
  return {
    commandId: parsedId >= 1 && isValidKeypadCommandId(parsedId) ? parsedId : null,
    key: match[2] === 'NONE' ? null : match[2],
    reason: match[3],
  };
}

export function isKeypadDiagnosticEnvelope(env: Pick<Esp32BridgeEnvelopeV1, 'msgType' | 'payload'>): boolean {
  return (
    env.msgType === 'DIAGNOSTICS' &&
    typeof env.payload === 'string' &&
    (env.payload.startsWith('KEY_ACK|') || env.payload.startsWith('KEY_ERR|'))
  );
}

/**
 * Validates that a calibration adjustment delta is strictly +10 (+0.10) or -10 (-0.10)
 * in fixed-point integer hundredths. Rejects floating-point numbers and arbitrary steps.
 */
export function isAllowedAdjustmentDeltaHundredths(
  value: unknown
): value is EkomilkAdjustmentHundredths {
  return typeof value === 'number' && Number.isInteger(value) && (value === 10 || value === -10);
}

/**
 * Parses a decimal string with up to 2 fractional digits into integer hundredths
 * purely with string & integer operations (no floating-point accumulation).
 */
export function parseFixedPointHundredths(input: string | number): number | null {
  if (typeof input === 'number') {
    if (!Number.isSafeInteger(input)) return null;
    return input;
  }
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  const match = FIXED_POINT_HUNDREDTHS_REGEX.exec(trimmed);
  if (!match || !match[2]) return null;
  const sign = match[1] === '-' ? -1 : 1;
  const whole = Number.parseInt(match[2], 10);
  const fracStr = (match[3] ?? '').padEnd(2, '0');
  const frac = Number.parseInt(fracStr, 10);
  const result = sign * (whole * 100 + frac);
  if (!Number.isSafeInteger(result)) return null;
  return result === 0 ? 0 : result;
}

/**
 * Exact integer addition in hundredths (e.g. 450 + 10 = 460; 450 + (-10) = 440).
 */
export function applyHundredthsDelta(
  beforeHundredths: number,
  deltaHundredths: EkomilkAdjustmentHundredths
): number {
  if (!Number.isSafeInteger(beforeHundredths)) {
    throw new Error('INVALID_FIXED_POINT_VALUE: beforeHundredths must be a safe integer.');
  }
  if (!isAllowedAdjustmentDeltaHundredths(deltaHundredths)) {
    throw new Error('INVALID_ADJUSTMENT_DELTA: Only +10 (+0.10) or -10 (-0.10) hundredths are permitted.');
  }
  const target = beforeHundredths + deltaHundredths;
  if (!Number.isSafeInteger(target)) {
    throw new Error('FIXED_POINT_OVERFLOW');
  }
  return target;
}

/**
 * Formats integer hundredths strictly without floating-point division.
 * Example: 10 -> "+0.10", -10 -> "-0.10", 450 -> "4.50".
 */
export function formatHundredths(value: number, options?: { signed?: boolean }): string {
  if (!Number.isSafeInteger(value)) {
    throw new Error('INVALID_FIXED_POINT_VALUE');
  }
  const negative = value < 0;
  const abs = Math.abs(value);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  const sign = negative ? '-' : options?.signed && value > 0 ? '+' : '';
  return `${sign}${whole}.${frac}`;
}

export function createInitialKeypadState(): EkomilkKeypadStateSnapshot {
  return {
    status: 'IDLE',
    pending: false,
    activeCommandId: null,
    activeKey: null,
    lastCommandId: null,
    lastKey: null,
    lastAckAtMs: null,
    lastError: null,
  };
}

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
export class EkomilkKeypadCommandTracker {
  private state: EkomilkKeypadStateSnapshot = createInitialKeypadState();
  private lastGeneratedId = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pendingResolve: ((result: EkomilkKeypadCommandResult) => void) | null = null;
  private onStateChange?: (snap: EkomilkKeypadStateSnapshot) => void;

  constructor(onStateChange?: (snap: EkomilkKeypadStateSnapshot) => void) {
    this.onStateChange = onStateChange;
  }

  public getState(): EkomilkKeypadStateSnapshot {
    return { ...this.state };
  }

  public isPending(): boolean {
    return this.state.pending;
  }

  public nextCommandId(nowMs: number = Date.now()): number {
    // Anchor on unix seconds so IDs stay strictly monotonic across browser/app reloads
    // while fitting comfortably within uint32 until year 2106.
    const epochSeconds = Math.floor(Math.max(1000, nowMs) / 1000);
    const next = Math.max(this.lastGeneratedId + 1, Math.min(epochSeconds, EKOMILK_KEYPAD_MAX_COMMAND_ID - 1));
    if (next > EKOMILK_KEYPAD_MAX_COMMAND_ID) {
      throw new Error('KEYPAD_COMMAND_ID_EXHAUSTED');
    }
    this.lastGeneratedId = next;
    return next;
  }

  public async execute(params: {
    key: EkomilkKeypadKey;
    isConnected: boolean;
    writeCommand: (commandText: string, commandId: number) => Promise<void>;
    timeoutMs?: number;
    nowMs?: number;
  }): Promise<EkomilkKeypadCommandResult> {
    if (!isValidKeypadKey(params.key)) {
      const result: EkomilkKeypadCommandResult = {
        ok: false,
        status: 'REJECTED',
        commandId: null,
        key: params.key,
        ackAtMs: null,
        error: `Invalid keypad key: ${String(params.key)}`,
      };
      this.updateState({
        ...this.state,
        status: 'REJECTED',
        lastError: result.error,
      });
      return result;
    }

    if (!params.isConnected) {
      const result: EkomilkKeypadCommandResult = {
        ok: false,
        status: 'DISCONNECTED',
        commandId: null,
        key: params.key,
        ackAtMs: null,
        error: 'ESP32 BLE bridge is not connected.',
      };
      this.updateState({
        ...this.state,
        status: 'DISCONNECTED',
        pending: false,
        activeCommandId: null,
        activeKey: null,
        lastError: result.error,
      });
      return result;
    }

    if (this.state.pending) {
      return {
        ok: false,
        status: 'BUSY',
        commandId: null,
        key: params.key,
        ackAtMs: null,
        error: `Another keypad command (${this.state.activeKey} #${this.state.activeCommandId}) is already in progress.`,
      };
    }

    const commandId = this.nextCommandId(params.nowMs);
    const wireCommand = formatKeypadBleCommand(commandId, params.key);
    const timeoutMs = Math.max(500, Math.min(10000, params.timeoutMs ?? EKOMILK_KEYPAD_COMMAND_TIMEOUT_MS));

    let resolveFn!: (result: EkomilkKeypadCommandResult) => void;
    const waitPromise = new Promise<EkomilkKeypadCommandResult>((resolve) => {
      resolveFn = resolve;
    });

    this.pendingResolve = resolveFn;
    this.updateState({
      ...this.state,
      status: 'PENDING',
      pending: true,
      activeCommandId: commandId,
      activeKey: params.key,
      lastCommandId: commandId,
      lastKey: params.key,
      lastError: null,
    });

    this.timer = setTimeout(() => {
      this.settlePending({
        ok: false,
        status: 'TIMEOUT',
        commandId,
        key: params.key,
        ackAtMs: null,
        error: `Timed out waiting for KEY_ACK for ${params.key} (#${commandId}) after ${timeoutMs}ms.`,
      });
    }, timeoutMs);

    try {
      await params.writeCommand(wireCommand, commandId);
    } catch (err: any) {
      const msg = err?.message || 'Failed writing keypad command to BLE NUS RX characteristic.';
      const status: EkomilkKeypadCommandStatus = /disconnect|not connected|gatt.*closed/i.test(msg)
        ? 'DISCONNECTED'
        : /busy/i.test(msg)
          ? 'BUSY'
          : /reject|invalid|read_only/i.test(msg)
            ? 'REJECTED'
            : 'ERROR';
      this.settlePending({
        ok: false,
        status,
        commandId,
        key: params.key,
        ackAtMs: null,
        error: msg,
      });
    }

    return waitPromise;
  }

  /**
   * Processes a CRC-verified, trusted `DIAGNOSTICS` envelope payload.
   * Returns true if the payload was a keypad control acknowledgement or error message.
   */
  public handleDiagnosticPayload(payload: string, nowMs: number = Date.now()): boolean {
    const ack = parseKeypadAckPayload(payload);
    if (ack) {
      if (
        this.state.pending &&
        this.state.activeCommandId === ack.commandId &&
        this.state.activeKey === ack.key
      ) {
        this.settlePending({
          ok: true,
          status: 'ACK_SUCCESS',
          commandId: ack.commandId,
          key: ack.key,
          ackAtMs: nowMs,
          error: null,
        });
      }
      return true;
    }

    const errAck = parseKeypadErrorPayload(payload);
    if (errAck) {
      if (
        this.state.pending &&
        (errAck.commandId === null || errAck.commandId === this.state.activeCommandId)
      ) {
        const status: EkomilkKeypadCommandStatus =
          errAck.reason === 'BUSY' ? 'BUSY' : 'REJECTED';
        this.settlePending({
          ok: false,
          status,
          commandId: this.state.activeCommandId,
          key: this.state.activeKey ?? 'MODE',
          ackAtMs: null,
          error: `Device rejected keypad command (${errAck.reason}).`,
        });
      }
      return true;
    }

    return false;
  }

  public cancelPending(
    status: 'DISCONNECTED' | 'TIMEOUT' | 'REJECTED' = 'DISCONNECTED',
    reason = 'BLE connection closed before keypad ACK was received.'
  ): void {
    if (!this.state.pending) {
      if (status === 'DISCONNECTED' && this.state.status === 'PENDING') {
        this.updateState({
          ...this.state,
          status: 'DISCONNECTED',
          pending: false,
          activeCommandId: null,
          activeKey: null,
          lastError: reason,
        });
      }
      return;
    }
    this.settlePending({
      ok: false,
      status,
      commandId: this.state.activeCommandId,
      key: this.state.activeKey ?? 'MODE',
      ackAtMs: null,
      error: reason,
    });
  }

  public reset(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pendingResolve = null;
    this.updateState(createInitialKeypadState());
  }

  private settlePending(result: EkomilkKeypadCommandResult): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const resolve = this.pendingResolve;
    this.pendingResolve = null;
    this.updateState({
      status: result.status,
      pending: false,
      activeCommandId: null,
      activeKey: null,
      lastCommandId: result.commandId ?? this.state.lastCommandId,
      lastKey: result.key ?? this.state.lastKey,
      lastAckAtMs: result.ok ? result.ackAtMs : this.state.lastAckAtMs,
      lastError: result.error,
    });
    resolve?.(result);
  }

  private updateState(next: EkomilkKeypadStateSnapshot): void {
    this.state = next;
    this.onStateChange?.({ ...this.state });
  }
}

// ============================================================================
// Fixed-Point Calibration Math (Zero Floating-Point Accumulation)
// ============================================================================

export function isValidCalibrationDirection(value: unknown): value is EkomilkCalibrationDirection {
  return value === '+' || value === '-';
}

export function isValidCalibrationPointCount(
  points: unknown,
  param: Pick<EkomilkCalibrationParameterProfile, 'minPoints' | 'maxPoints'>
): points is number {
  return (
    typeof points === 'number' &&
    Number.isInteger(points) &&
    points >= param.minPoints &&
    points <= param.maxPoints
  );
}

/**
 * Computes signed integer delta for a verified calibration parameter strictly using integer math.
 */
export function calculateFixedPointDeltaInt(
  direction: EkomilkCalibrationDirection,
  points: number,
  stepValueInt: number
): number {
  if (!isValidCalibrationDirection(direction)) {
    throw new Error('INVALID_CALIBRATION_DIRECTION');
  }
  if (!Number.isSafeInteger(points) || points <= 0) {
    throw new Error('INVALID_CALIBRATION_POINTS');
  }
  if (!Number.isSafeInteger(stepValueInt) || stepValueInt <= 0) {
    throw new Error('INVALID_PARAMETER_STEP');
  }
  const magnitude = points * stepValueInt;
  if (!Number.isSafeInteger(magnitude)) {
    throw new Error('FIXED_POINT_OVERFLOW');
  }
  return direction === '+' ? magnitude : -magnitude;
}

/**
 * Computes target integer value using pure integer addition (no floats).
 */
export function calculateFixedPointTargetInt(
  currentValueInt: number,
  direction: EkomilkCalibrationDirection,
  points: number,
  stepValueInt: number
): number {
  if (!Number.isSafeInteger(currentValueInt)) {
    throw new Error('INVALID_CURRENT_VALUE');
  }
  const delta = calculateFixedPointDeltaInt(direction, points, stepValueInt);
  const target = currentValueInt + delta;
  if (!Number.isSafeInteger(target)) {
    throw new Error('FIXED_POINT_OVERFLOW');
  }
  return target;
}

/**
 * Formats an integer scaled by a power-of-10 divisor (e.g. 10, 100, 1000) without floating point.
 */
export function formatFixedPointScaled(
  valueInt: number,
  scaleDivisor: number,
  options?: { signed?: boolean }
): string {
  if (!Number.isSafeInteger(valueInt)) {
    throw new Error('INVALID_FIXED_POINT_VALUE');
  }
  if (!Number.isSafeInteger(scaleDivisor) || scaleDivisor <= 0) {
    throw new Error('INVALID_SCALE_DIVISOR');
  }
  const negative = valueInt < 0;
  const abs = Math.abs(valueInt);
  const sign = negative ? '-' : options?.signed && valueInt > 0 ? '+' : '';
  if (scaleDivisor === 1) {
    return `${sign}${abs}`;
  }
  const decimals = Math.round(Math.log10(scaleDivisor));
  if (Math.pow(10, decimals) !== scaleDivisor) {
    throw new Error('UNSUPPORTED_NON_DECIMAL_SCALE_DIVISOR');
  }
  const whole = Math.floor(abs / scaleDivisor);
  const frac = String(abs % scaleDivisor).padStart(decimals, '0');
  return `${sign}${whole}.${frac}`;
}

/**
 * Parses a decimal string into exact integer units scaled by a power-of-10 divisor.
 */
export function parseFixedPointScaled(input: string, scaleDivisor: number): number | null {
  if (typeof input !== 'string' || !Number.isSafeInteger(scaleDivisor) || scaleDivisor <= 0) {
    return null;
  }
  const decimals = scaleDivisor === 1 ? 0 : Math.round(Math.log10(scaleDivisor));
  if (scaleDivisor > 1 && Math.pow(10, decimals) !== scaleDivisor) return null;
  const trimmed = input.trim();
  const pattern =
    decimals === 0
      ? /^([+-])?(\d+)$/
      : new RegExp(`^([+-])?(\\d+)(?:\\.(\\d{1,${decimals}}))?$`);
  const match = pattern.exec(trimmed);
  if (!match || !match[2]) return null;
  const sign = match[1] === '-' ? -1 : 1;
  const whole = Number.parseInt(match[2], 10);
  const frac = decimals === 0 ? 0 : Number.parseInt((match[3] ?? '').padEnd(decimals, '0'), 10);
  const result = sign * (whole * scaleDivisor + frac);
  if (!Number.isSafeInteger(result)) return null;
  return result === 0 ? 0 : result;
}

// ============================================================================
// Device-Bound Encrypted Calibration Ticket Wire Helpers (Zero Secrets Logged)
// ============================================================================

const CAL_NONCE_HEX_REGEX = /^[0-9A-Fa-f]{32}$/;
const CAL_KEY_ID_REGEX = /^[0-9A-Fa-f]{8}$/;
const CAL_NONCE_PAYLOAD_REGEX = /^CAL_NONCE\|([0-9A-Fa-f]{32})\|(0|[1-9][0-9]{0,9})\|(NONE|[0-9A-Fa-f]{8})\|([A-Za-z0-9_,.-]{0,80})$/;
const CAL_STAGE_PAYLOAD_REGEX = /^CAL_STAGE\|([1-9][0-9]{0,9})\|([A-Z0-9_]{1,36})\|([A-Za-z0-9_.+-]{0,40})$/;
const CAL_DONE_PAYLOAD_REGEX = /^CAL_DONE\|([1-9][0-9]{0,9})\|(UNVERIFIED|[+-]?\d+(?:\.\d{1,4})?)\|(\d{1,6})$/;
const CAL_ERR_PAYLOAD_REGEX = /^CAL_ERR\|(0|[1-9][0-9]{0,9})\|([A-Z0-9_]{1,36})\|([A-Z0-9_]{1,48})$/;
const CAL_WIRE_CMD_REGEX = /^CAL\|([1-9][0-9]{0,9})\|([0-9A-Fa-f]{8})\|([0-9A-Fa-f]{24})\|([0-9A-Fa-f]{32})\|([0-9A-Fa-f]+)$/;
const CAL_ALLOWED_BLE_CMD_REGEX =
  /^(CAL_NONCE|CAL_ABORT\|(0|[1-9][0-9]{0,9})|CAL_COMMIT\|([1-9][0-9]{0,9})|CAL_BEGIN\|([1-9][0-9]{0,9})\|([1-9][0-9]{0,4})\|([0-9A-Fa-f]{4})|CAL_DATA\|([1-9][0-9]{0,9})\|(0|[1-9][0-9]{0,4})\|([0-9A-Fa-fA-Z|]+))$/;

const VALID_CALIB_STAGES = new Set<string>([
  'IDLE',
  'VALIDATING_PRECONDITIONS',
  'REQUESTING_NONCE',
  'REQUESTING_TICKET',
  'TRANSFERRING_TICKET',
  'AWAITING_DEVICE_AUTH',
  'ENTERING_PASSCODE_1',
  'ENTERING_PASSCODE_2',
  'ENTERING_PASSCODE_3',
  'NAVIGATING_PARAMETER',
  'APPLYING_ADJUSTMENT',
  'WAITING_MACHINE_ACCEPTANCE',
  'CONFIRMING_FINAL_VALUE',
  'REPORTING_RESULT',
  'COMPLETED',
  'FAILED',
  'ABORTED',
]);

export function isValidCalNonceHex(value: unknown): value is string {
  return typeof value === 'string' && CAL_NONCE_HEX_REGEX.test(value);
}

export function isValidCalKeyId(value: unknown): value is string {
  return typeof value === 'string' && CAL_KEY_ID_REGEX.test(value);
}

export function isValidCalibrationWireCommand(wireCommand: string): boolean {
  return (
    typeof wireCommand === 'string' &&
    wireCommand.length > 0 &&
    wireCommand.length <= EKOMILK_CAL_TICKET_MAX_WIRE_BYTES &&
    CAL_WIRE_CMD_REGEX.test(wireCommand)
  );
}

export function isAllowedCalibrationBleCommand(cmd: string): boolean {
  return (
    typeof cmd === 'string' &&
    cmd.length > 0 &&
    cmd.length <= 240 &&
    CAL_ALLOWED_BLE_CMD_REGEX.test(cmd)
  );
}

export function buildCalibrationTicketAad(params: {
  bridgeDeviceId: string;
  organizationId: string;
  centerId: string;
  ticketSeq: number;
  keyId: string;
  nonceHex: string;
}): string {
  return [
    'DFARM_CAL_V1',
    params.bridgeDeviceId,
    params.organizationId,
    params.centerId,
    String(params.ticketSeq),
    params.keyId.toUpperCase(),
    params.nonceHex.toUpperCase(),
  ].join('|');
}

export function parseCalNoncePayload(payload: string): EkomilkCalNonceResponse | null {
  if (typeof payload !== 'string' || payload.length > 160) return null;
  const match = CAL_NONCE_PAYLOAD_REGEX.exec(payload.trim());
  if (!match || !match[1] || !match[2] || !match[3]) return null;
  const seq = Number(match[2]);
  if (!Number.isInteger(seq) || seq < 0 || seq > EKOMILK_KEYPAD_MAX_COMMAND_ID) return null;
  return {
    nonceHex: match[1].toUpperCase(),
    lastCalSeq: seq,
    keyId: match[3] === 'NONE' ? null : match[3].toUpperCase(),
    capabilities: match[4] ?? '',
  };
}

export function parseCalStagePayload(payload: string): EkomilkCalStageEvent | null {
  if (typeof payload !== 'string' || payload.length > 120) return null;
  const match = CAL_STAGE_PAYLOAD_REGEX.exec(payload.trim());
  if (!match || !match[1] || !match[2]) return null;
  const ticketSeq = Number(match[1]);
  if (!isValidKeypadCommandId(ticketSeq) || !VALID_CALIB_STAGES.has(match[2])) return null;
  return {
    ticketSeq,
    stage: match[2] as EkomilkCalibrationStage,
    detail: match[3] ?? '',
  };
}

export function parseCalDonePayload(payload: string): EkomilkCalDoneEvent | null {
  if (typeof payload !== 'string' || payload.length > 96) return null;
  const match = CAL_DONE_PAYLOAD_REGEX.exec(payload.trim());
  if (!match || !match[1] || !match[2] || !match[3]) return null;
  const ticketSeq = Number(match[1]);
  const keyCommandCount = Number(match[3]);
  if (!isValidKeypadCommandId(ticketSeq) || !Number.isInteger(keyCommandCount)) return null;
  return {
    ticketSeq,
    confirmedValueRaw: match[2] === 'UNVERIFIED' ? null : match[2],
    keyCommandCount,
  };
}

export function parseCalErrPayload(payload: string): EkomilkCalErrEvent | null {
  if (typeof payload !== 'string' || payload.length > 120) return null;
  const match = CAL_ERR_PAYLOAD_REGEX.exec(payload.trim());
  if (!match || !match[1] || !match[2] || !match[3]) return null;
  const ticketSeq = Number(match[1]);
  if (!Number.isInteger(ticketSeq) || ticketSeq < 0 || ticketSeq > EKOMILK_KEYPAD_MAX_COMMAND_ID) {
    return null;
  }
  return {
    ticketSeq,
    stage: match[2],
    reason: match[3],
  };
}

export function isCalibrationDiagnosticEnvelope(
  env: Pick<Esp32BridgeEnvelopeV1, 'msgType' | 'payload'>
): boolean {
  return (
    env.msgType === 'DIAGNOSTICS' &&
    typeof env.payload === 'string' &&
    (env.payload.startsWith('CAL_NONCE|') ||
      env.payload.startsWith('CAL_STAGE|') ||
      env.payload.startsWith('CAL_DONE|') ||
      env.payload.startsWith('CAL_ERR|'))
  );
}

/**
 * Splits an opaque encrypted `CAL|...` wire command into BLE-MTU-safe framed commands:
 *   CAL_BEGIN|<seq>|<totalLen>|<crc16Hex4>
 *   CAL_DATA|<seq>|<offset>|<chunk>
 *   CAL_COMMIT|<seq>
 */
export function chunkCalibrationTicketCommand(
  wireCommand: string,
  ticketSeq: number,
  computeCrc16Hex: (input: string) => string,
  maxDataChunkBytes = 96
): string[] {
  if (!isValidCalibrationWireCommand(wireCommand)) {
    throw new Error(CALIBRATION_ERROR_CODES.TICKET_INVALID);
  }
  if (!isValidKeypadCommandId(ticketSeq)) {
    throw new Error('INVALID_TICKET_SEQUENCE');
  }
  const safeChunk = Math.max(16, Math.min(140, Math.floor(maxDataChunkBytes)));
  const crc = computeCrc16Hex(wireCommand).toUpperCase().padStart(4, '0');
  const frames: string[] = [`CAL_BEGIN|${ticketSeq}|${wireCommand.length}|${crc}`];
  for (let offset = 0; offset < wireCommand.length; offset += safeChunk) {
    frames.push(`CAL_DATA|${ticketSeq}|${offset}|${wireCommand.slice(offset, offset + safeChunk)}`);
  }
  frames.push(`CAL_COMMIT|${ticketSeq}`);
  return frames;
}

// ============================================================================
// Precondition Gate Evaluator & Observable Calibration State Machine
// ============================================================================

export function evaluateCalibrationReadiness(input: {
  isAuthorizedOwnerOrAdmin: boolean;
  hasRegisteredActiveMachine: boolean;
  deviceRevokedOrBlocked: boolean;
  machineProfile: EkomilkMachineCalibrationProfile | null;
  bleConnected: boolean;
  bleMatchesSelectedDevice: boolean;
  allPasscodesConfigured: boolean;
  ticketKeyProvisioned: boolean;
  selectedParameterId: string | null;
  direction: EkomilkCalibrationDirection | null;
  points: number | null;
}): EkomilkCalibrationReadiness {
  const blockers: EkomilkCalibrationBlocker[] = [];

  if (!input.isAuthorizedOwnerOrAdmin) {
    blockers.push({
      code: 'CALIBRATION_FORBIDDEN_ROLE',
      label: 'Owner/Admin Session',
      detail: 'Sign in with an authorized Dairy Owner or Dairy Admin role.',
    });
  }
  if (!input.hasRegisteredActiveMachine || input.deviceRevokedOrBlocked) {
    blockers.push({
      code: 'DEVICE_NOT_ACTIVE',
      label: 'Registered Active Machine',
      detail: 'Select a registered, active, non-revoked EKOMILK machine.',
    });
  }
  if (!input.machineProfile) {
    blockers.push({
      code: CALIBRATION_ERROR_CODES.PROFILE_UNSUPPORTED,
      label: 'Verified Machine Profile',
      detail: 'Connected machine/firmware does not match a registered calibration profile.',
    });
  }
  if (!input.bleConnected || !input.bleMatchesSelectedDevice) {
    blockers.push({
      code: 'BLE_NOT_CONNECTED',
      label: 'BLE Connection',
      detail: 'Connect the selected ESP32 bridge over BLE before running calibration.',
    });
  }
  if (!input.allPasscodesConfigured) {
    blockers.push({
      code: CALIBRATION_ERROR_CODES.PASSCODES_INCOMPLETE,
      label: 'Three Passcodes Configured',
      detail: 'Save all three encrypted passcode slots (Passcode 1, 2, and 3) in the vault.',
    });
  }
  if (!input.ticketKeyProvisioned) {
    blockers.push({
      code: CALIBRATION_ERROR_CODES.TICKET_KEY_NOT_PROVISIONED,
      label: 'Device-Bound Ticket Key',
      detail: 'Provision a unique per-device execution ticket key for this ESP32 bridge.',
    });
  }
  if (!input.machineProfile || !input.machineProfile.oemSequenceVerified) {
    blockers.push({
      code: HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
      label: 'Verified OEM Menu Sequence',
      detail:
        'Automatic calibration is blocked until the exact OEM menu/passcode sequence is physically bench-verified.',
    });
  }

  const param =
    input.machineProfile && input.selectedParameterId
      ? input.machineProfile.parameters.find((p) => p.id === input.selectedParameterId && p.oemVerified) ?? null
      : null;

  if (!param) {
    blockers.push({
      code: 'CALIBRATION_PARAMETER_REQUIRED',
      label: 'Verified Parameter',
      detail: 'Select a physically verified calibration parameter supported by this machine profile.',
    });
  } else if (
    !isValidCalibrationDirection(input.direction) ||
    !isValidCalibrationPointCount(input.points, param)
  ) {
    blockers.push({
      code: 'CALIBRATION_RANGE_INVALID',
      label: 'Direction & Point Range',
      detail: `Select + or - direction and points between ${param.minPoints} and ${param.maxPoints}.`,
    });
  }

  return {
    ready: blockers.length === 0,
    blockers,
  };
}

export function createInitialCalibrationState(nowMs = Date.now()): EkomilkCalibrationStateSnapshot {
  return {
    stage: 'IDLE',
    running: false,
    ticketId: null,
    ticketSeq: null,
    parameterId: null,
    direction: null,
    points: null,
    deltaFormatted: null,
    currentValueFormatted: null,
    targetValueFormatted: null,
    confirmedValueFormatted: null,
    keyCommandCount: 0,
    failureStage: null,
    failureCode: null,
    message: null,
    updatedAtMs: nowMs,
    history: [],
  };
}

const TERMINAL_CALIB_STAGES = new Set<EkomilkCalibrationStage>(['COMPLETED', 'FAILED', 'ABORTED']);

/**
 * Observable automatic calibration state machine.
 * Enforces single execution, ordered stage transitions, strict failure/abort semantics,
 * and never claims COMPLETED without explicit verified final-value confirmation.
 */
export class EkomilkCalibrationStateMachine {
  private state: EkomilkCalibrationStateSnapshot;
  private onChange?: (snap: EkomilkCalibrationStateSnapshot) => void;

  constructor(onChange?: (snap: EkomilkCalibrationStateSnapshot) => void) {
    this.state = createInitialCalibrationState();
    this.onChange = onChange;
  }

  public getState(): EkomilkCalibrationStateSnapshot {
    return {
      ...this.state,
      history: this.state.history.map((h) => ({ ...h })),
    };
  }

  public start(
    params: {
      parameterId: string;
      direction: EkomilkCalibrationDirection;
      points: number;
      deltaFormatted: string;
      currentValueFormatted?: string | null;
      targetValueFormatted?: string | null;
    },
    nowMs = Date.now()
  ): void {
    if (this.state.running) {
      throw new Error('CALIBRATION_ALREADY_RUNNING');
    }
    this.state = {
      stage: 'VALIDATING_PRECONDITIONS',
      running: true,
      ticketId: null,
      ticketSeq: null,
      parameterId: params.parameterId,
      direction: params.direction,
      points: params.points,
      deltaFormatted: params.deltaFormatted,
      currentValueFormatted: params.currentValueFormatted ?? null,
      targetValueFormatted: params.targetValueFormatted ?? null,
      confirmedValueFormatted: null,
      keyCommandCount: 0,
      failureStage: null,
      failureCode: null,
      message: 'Validating calibration prerequisites...',
      updatedAtMs: nowMs,
      history: [{ stage: 'VALIDATING_PRECONDITIONS', atMs: nowMs, note: 'Started calibration workflow.' }],
    };
    this.emit();
  }

  public bindTicket(ticketId: string, ticketSeq: number, nowMs = Date.now()): void {
    this.state.ticketId = ticketId;
    this.state.ticketSeq = ticketSeq;
    this.state.updatedAtMs = nowMs;
    this.emit();
  }

  public transition(stage: EkomilkCalibrationStage, message: string | null = null, nowMs = Date.now()): void {
    if (TERMINAL_CALIB_STAGES.has(this.state.stage)) {
      return;
    }
    if (stage === 'COMPLETED') {
      throw new Error('Use complete() with verified final value evidence instead of transition(COMPLETED).');
    }
    if (stage === 'FAILED' || stage === 'ABORTED') {
      this.fail(stage, 'SEQUENCE_TERMINATED', message ?? 'Calibration terminated.', nowMs);
      return;
    }
    this.state = {
      ...this.state,
      stage,
      running: true,
      message,
      updatedAtMs: nowMs,
      history: [...this.state.history, { stage, atMs: nowMs, note: message }],
    };
    this.emit();
  }

  public complete(
    params: { confirmedValueFormatted: string; keyCommandCount: number; message?: string },
    nowMs = Date.now()
  ): void {
    if (!this.state.running) return;
    if (!params.confirmedValueFormatted || params.confirmedValueFormatted === 'UNVERIFIED') {
      this.fail(
        'FAILED',
        'FINAL_VALUE_NOT_CONFIRMED',
        'Calibration stopped without verified final LCD value evidence; NOT marked applied.',
        nowMs
      );
      return;
    }
    const msg = params.message ?? `Calibration verified at ${params.confirmedValueFormatted}.`;
    this.state = {
      ...this.state,
      stage: 'COMPLETED',
      running: false,
      confirmedValueFormatted: params.confirmedValueFormatted,
      keyCommandCount: params.keyCommandCount,
      message: msg,
      updatedAtMs: nowMs,
      history: [...this.state.history, { stage: 'COMPLETED', atMs: nowMs, note: msg }],
    };
    this.emit();
  }

  public fail(
    terminalStage: 'FAILED' | 'ABORTED',
    failureCode: string,
    message: string,
    nowMs = Date.now()
  ): void {
    if (TERMINAL_CALIB_STAGES.has(this.state.stage)) {
      return;
    }
    const failedAt = this.state.stage;
    this.state = {
      ...this.state,
      stage: terminalStage,
      running: false,
      failureStage: failedAt,
      failureCode,
      message,
      updatedAtMs: nowMs,
      history: [...this.state.history, { stage: terminalStage, atMs: nowMs, note: `${failureCode}: ${message}` }],
    };
    this.emit();
  }

  public reset(nowMs = Date.now()): void {
    this.state = createInitialCalibrationState(nowMs);
    this.emit();
  }

  private emit(): void {
    this.onChange?.(this.getState());
  }
}
