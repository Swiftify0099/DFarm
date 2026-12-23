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
export const EKOMILK_KEYPAD_CAPABILITY_ID = 'KEYPAD_GPIO_25_26_27_32' as const;

export const HARDWARE_SEQUENCE_NOT_VERIFIED_CODE = 'HARDWARE_SEQUENCE_NOT_VERIFIED' as const;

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
