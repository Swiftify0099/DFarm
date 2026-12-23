/**
 * DDFarm Phase 9 (Gate 9.2) — ESP32 Communication Bridge Contract & Client Coordinator
 *
 * Expected architecture:
 *   Analyzer/Scale (RS232 + MAX3232 -> TTL UART) -> ESP32 -> BLE -> DDFarm Mobile/Kiosk
 *
 * SECURITY & TRUST BOUNDARY:
 * - Firmware concerns live outside Expo business logic; DDFarm communicates only through
 *   this versioned transport contract.
 * - An unverified ESP32 message is NEVER treated as a trusted measurement until:
 *   1) protocol version matches (v === 1),
 *   2) CRC-16/CCITT-FALSE integrity passes,
 *   3) device registration & org/center ownership pass and device is NOT revoked,
 *   4) sequence is strictly monotonic against replay.
 * - No physical ESP32 BLE connection is claimed without actual live device telemetry.
 */

export const ESP32_BRIDGE_PROTOCOL_VERSION = 1 as const;

export const ESP32_NORDIC_UART_PROFILE = {
  serviceUuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  rxCharacteristicUuid: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
  txCharacteristicUuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
  deviceInformationServiceUuid: '0000180a-0000-1000-8000-00805f9b34fb',
  batteryServiceUuid: '0000180f-0000-1000-8000-00805f9b34fb',
  verifiedOnPhysicalEsp32: false,
} as const;

export type Esp32SourceHardware =
  | 'EKOMILK_RS232_MAX3232'
  | 'WEIGHING_SCALE_RS232'
  | 'RFID_UART'
  | 'PRINTER_BRIDGE'
  | 'UNKNOWN';

export type Esp32BridgeConnectionState =
  | 'DISCONNECTED'
  | 'SCANNING'
  | 'CONNECTING'
  | 'AUTHENTICATING'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'REVOKED'
  | 'ERROR';

export type Esp32BridgeMessageType =
  | 'TELEMETRY_MEASUREMENT'
  | 'RAW_SERIAL_FRAME'
  | 'HEARTBEAT'
  | 'DIAGNOSTICS'
  | 'AUTH_ACK'
  | 'ERROR';

export type Esp32DeviceTrustStatus =
  | 'VERIFIED_REGISTERED'
  | 'UNREGISTERED_DEVICE'
  | 'REVOKED_DEVICE'
  | 'CENTER_MISMATCH'
  | 'ORGANIZATION_MISMATCH'
  | 'CRC_FAILED'
  | 'UNSUPPORTED_VERSION'
  | 'REPLAY_SEQUENCE_REJECTED'
  | 'MALFORMED_ENVELOPE'
  | 'UNVERIFIED';

export interface Esp32RegisteredBridgeRecord {
  deviceId: string;
  organizationId: string;
  centerId: string | null;
  revoked: boolean;
  paired: boolean;
  pairingKeyFingerprint?: string | null;
  firmwareVersion?: string | null;
}

export interface Esp32BridgeEnvelopeV1 {
  v: 1;
  msgType: Esp32BridgeMessageType;
  bridgeDeviceId: string;
  peripheralId?: string;
  organizationId?: string;
  centerId?: string;
  sourceHardware: Esp32SourceHardware;
  sequence: number;
  sentAtMs: number;
  firmwareVersion?: string;
  rssiDbm?: number;
  batteryPct?: number;
  baudRate?: number;
  encoding?: 'UTF8_ASCII' | 'HEX_BYTES' | 'STRUCTURED_JSON';
  payload: string;
  crc16Ccitt?: string;
  pairingKeyFingerprint?: string;
}

export interface Esp32BridgeTrustContext {
  activeOrganizationId: string | null;
  activeCenterId: string | null;
  registeredDevices: Esp32RegisteredBridgeRecord[];
  lastAcceptedSequenceByDevice?: Record<string, number>;
  requireCrc?: boolean;
  requirePairedRegistration?: boolean;
}

export interface Esp32BridgeVerificationResult {
  trusted: boolean;
  trustStatus: Esp32DeviceTrustStatus;
  verifiedOnPhysicalHardware: false;
  envelope: Esp32BridgeEnvelopeV1 | null;
  rejectionReason: string | null;
  sanitizedDiagnostics: {
    bridgeDeviceId: string | null;
    sourceHardware: Esp32SourceHardware;
    sequence: number | null;
    rssiDbm: number | null;
    batteryPct: number | null;
    firmwareVersion: string | null;
  };
}

export interface Esp32BridgeDiagnosticsSnapshot {
  connectionState: Esp32BridgeConnectionState;
  trustStatus: Esp32DeviceTrustStatus;
  verifiedOnPhysicalHardware: false;
  bridgeDeviceId: string | null;
  firmwareVersion: string | null;
  rssiDbm: number | null;
  batteryPct: number | null;
  lastHeartbeatAtMs: number | null;
  lastMessageAtMs: number | null;
  lastAcceptedSequence: number;
  reconnectAttempts: number;
  nextReconnectDelayMs: number | null;
  acceptedPackets: number;
  rejectedPackets: number;
  crcFailureCount: number;
  lastErrorCode: string | null;
  lastErrorDetail: string | null;
}

export interface Esp32BleDiscoveredDevice {
  deviceId: string;
  name: string | null;
  rssiDbm: number | null;
  serviceUuids: string[];
}

export interface Esp32BleTransport {
  scanForBridges(timeoutMs?: number): Promise<Esp32BleDiscoveredDevice[]>;
  connect(deviceId: string): Promise<void>;
  disconnect(deviceId: string): Promise<void>;
  sendCommand(deviceId: string, commandText: string): Promise<void>;
  subscribeNotifications(
    deviceId: string,
    onChunk: (chunk: Uint8Array | string) => void,
    onDisconnect?: (reason?: string) => void
  ): () => void;
}

const VALID_MSG_TYPES = new Set<Esp32BridgeMessageType>([
  'TELEMETRY_MEASUREMENT',
  'RAW_SERIAL_FRAME',
  'HEARTBEAT',
  'DIAGNOSTICS',
  'AUTH_ACK',
  'ERROR',
]);

const VALID_SOURCE_HW = new Set<Esp32SourceHardware>([
  'EKOMILK_RS232_MAX3232',
  'WEIGHING_SCALE_RS232',
  'RFID_UART',
  'PRINTER_BRIDGE',
  'UNKNOWN',
]);

const ALLOWED_DIAGNOSTIC_KEYS = new Set([
  'bridgeDeviceId',
  'sourceHardware',
  'sequence',
  'rssiDbm',
  'batteryPct',
  'firmwareVersion',
  'baudRate',
  'encoding',
]);

function utf8Bytes(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const arr = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    arr[i] = str.charCodeAt(i) & 0xff;
  }
  return arr;
}

/**
 * Computes standard CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) across bytes or UTF-8 string.
 */
export function computeCrc16Ccitt(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? utf8Bytes(input) : input;
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= (bytes[i] ?? 0) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function buildCanonicalBridgeCrcInput(
  env: Omit<Esp32BridgeEnvelopeV1, 'crc16Ccitt'>
): string {
  return [
    String(env.v),
    env.msgType,
    env.bridgeDeviceId,
    env.sourceHardware,
    String(env.sequence),
    String(env.sentAtMs),
    env.encoding ?? 'UTF8_ASCII',
    env.payload,
  ].join('|');
}

export function signEsp32BridgeEnvelope(
  envelope: Omit<Esp32BridgeEnvelopeV1, 'crc16Ccitt'>
): Esp32BridgeEnvelopeV1 {
  const crc16Ccitt = computeCrc16Ccitt(buildCanonicalBridgeCrcInput(envelope));
  return {
    ...envelope,
    crc16Ccitt,
  };
}

export function sanitizeBridgeTelemetryMetadata(
  raw: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(raw)) {
    if (ALLOWED_DIAGNOSTIC_KEYS.has(key)) {
      out[key] = raw[key];
    }
  }
  return out;
}

export function computeReconnectDelayMs(
  attempt: number,
  options: { baseMs?: number; maxMs?: number; jitterRatio?: number; randomSeed?: number } = {}
): number {
  const baseMs = Math.max(250, options.baseMs ?? 1000);
  const maxMs = Math.max(baseMs, options.maxMs ?? 30000);
  const exp = Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt - 1)));
  const jitterRatio = Math.max(0, Math.min(0.5, options.jitterRatio ?? 0.2));
  const seed = options.randomSeed ?? 0.5;
  const jitter = Math.round(exp * jitterRatio * (seed * 2 - 1));
  return Math.max(250, Math.min(maxMs, exp + jitter));
}

export function verifyEsp32BridgeEnvelope(
  rawInput: unknown,
  trustContext: Esp32BridgeTrustContext
): Esp32BridgeVerificationResult {
  const emptyDiag = {
    bridgeDeviceId: null,
    sourceHardware: 'UNKNOWN' as Esp32SourceHardware,
    sequence: null,
    rssiDbm: null,
    batteryPct: null,
    firmwareVersion: null,
  };

  let parsed: Record<string, unknown> | null = null;
  if (typeof rawInput === 'string') {
    try {
      const candidate = JSON.parse(rawInput) as unknown;
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        parsed = candidate as Record<string, unknown>;
      }
    } catch {
      return {
        trusted: false,
        trustStatus: 'MALFORMED_ENVELOPE',
        verifiedOnPhysicalHardware: false,
        envelope: null,
        rejectionReason: 'Bridge message is not valid JSON.',
        sanitizedDiagnostics: emptyDiag,
      };
    }
  } else if (rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)) {
    parsed = rawInput as Record<string, unknown>;
  }

  if (!parsed) {
    return {
      trusted: false,
      trustStatus: 'MALFORMED_ENVELOPE',
      verifiedOnPhysicalHardware: false,
      envelope: null,
      rejectionReason: 'Empty or non-object ESP32 bridge message.',
      sanitizedDiagnostics: emptyDiag,
    };
  }

  const version = parsed.v;
  const msgType = parsed.msgType as Esp32BridgeMessageType;
  const bridgeDeviceId =
    typeof parsed.bridgeDeviceId === 'string' ? parsed.bridgeDeviceId.trim() : '';
  const sourceHardware: Esp32SourceHardware = VALID_SOURCE_HW.has(
    parsed.sourceHardware as Esp32SourceHardware
  )
    ? (parsed.sourceHardware as Esp32SourceHardware)
    : 'UNKNOWN';
  const sequence = typeof parsed.sequence === 'number' ? parsed.sequence : NaN;
  const sentAtMs = typeof parsed.sentAtMs === 'number' ? parsed.sentAtMs : NaN;
  const payload = typeof parsed.payload === 'string' ? parsed.payload : '';
  const rssiDbm =
    typeof parsed.rssiDbm === 'number' && Number.isFinite(parsed.rssiDbm)
      ? parsed.rssiDbm
      : null;
  const batteryPct =
    typeof parsed.batteryPct === 'number' && Number.isFinite(parsed.batteryPct)
      ? Math.max(0, Math.min(100, parsed.batteryPct))
      : null;
  const firmwareVersion =
    typeof parsed.firmwareVersion === 'string' && parsed.firmwareVersion.trim().length > 0
      ? parsed.firmwareVersion.trim()
      : null;

  const diag = {
    bridgeDeviceId: bridgeDeviceId || null,
    sourceHardware,
    sequence: Number.isInteger(sequence) ? sequence : null,
    rssiDbm,
    batteryPct,
    firmwareVersion,
  };

  if (version !== ESP32_BRIDGE_PROTOCOL_VERSION) {
    return {
      trusted: false,
      trustStatus: 'UNSUPPORTED_VERSION',
      verifiedOnPhysicalHardware: false,
      envelope: null,
      rejectionReason: `Unsupported ESP32 bridge protocol version: ${String(version)}.`,
      sanitizedDiagnostics: diag,
    };
  }

  if (
    !VALID_MSG_TYPES.has(msgType) ||
    !bridgeDeviceId ||
    !Number.isInteger(sequence) ||
    sequence < 0 ||
    !Number.isFinite(sentAtMs) ||
    typeof parsed.payload !== 'string'
  ) {
    return {
      trusted: false,
      trustStatus: 'MALFORMED_ENVELOPE',
      verifiedOnPhysicalHardware: false,
      envelope: null,
      rejectionReason: 'Missing or invalid mandatory ESP32 bridge envelope fields.',
      sanitizedDiagnostics: diag,
    };
  }

  const envelope: Esp32BridgeEnvelopeV1 = {
    v: 1,
    msgType,
    bridgeDeviceId,
    peripheralId: typeof parsed.peripheralId === 'string' ? parsed.peripheralId : undefined,
    organizationId:
      typeof parsed.organizationId === 'string' ? parsed.organizationId : undefined,
    centerId: typeof parsed.centerId === 'string' ? parsed.centerId : undefined,
    sourceHardware,
    sequence,
    sentAtMs,
    firmwareVersion: firmwareVersion ?? undefined,
    rssiDbm: rssiDbm ?? undefined,
    batteryPct: batteryPct ?? undefined,
    baudRate: typeof parsed.baudRate === 'number' ? parsed.baudRate : undefined,
    encoding:
      parsed.encoding === 'HEX_BYTES' ||
      parsed.encoding === 'STRUCTURED_JSON' ||
      parsed.encoding === 'UTF8_ASCII'
        ? parsed.encoding
        : 'UTF8_ASCII',
    payload,
    crc16Ccitt:
      typeof parsed.crc16Ccitt === 'string' ? parsed.crc16Ccitt.toUpperCase() : undefined,
    pairingKeyFingerprint:
      typeof parsed.pairingKeyFingerprint === 'string'
        ? parsed.pairingKeyFingerprint
        : undefined,
  };

  const requireCrc = trustContext.requireCrc ?? true;
  if (requireCrc || envelope.crc16Ccitt !== undefined) {
    const expectedCrc = computeCrc16Ccitt(buildCanonicalBridgeCrcInput(envelope));
    if (!envelope.crc16Ccitt || envelope.crc16Ccitt !== expectedCrc) {
      return {
        trusted: false,
        trustStatus: 'CRC_FAILED',
        verifiedOnPhysicalHardware: false,
        envelope,
        rejectionReason: `CRC16 mismatch on ESP32 envelope (expected ${expectedCrc}, got ${envelope.crc16Ccitt ?? 'NONE'}).`,
        sanitizedDiagnostics: diag,
      };
    }
  }

  const requirePaired = trustContext.requirePairedRegistration ?? true;
  const reg = trustContext.registeredDevices.find(
    (d) => d.deviceId === envelope.bridgeDeviceId
  );

  if (requirePaired && !reg) {
    return {
      trusted: false,
      trustStatus: 'UNREGISTERED_DEVICE',
      verifiedOnPhysicalHardware: false,
      envelope,
      rejectionReason: `Bridge device ${envelope.bridgeDeviceId} is not registered for this dairy.`,
      sanitizedDiagnostics: diag,
    };
  }

  if (reg?.revoked) {
    return {
      trusted: false,
      trustStatus: 'REVOKED_DEVICE',
      verifiedOnPhysicalHardware: false,
      envelope,
      rejectionReason: `Bridge device ${envelope.bridgeDeviceId} is revoked and must not be trusted.`,
      sanitizedDiagnostics: diag,
    };
  }

  if (
    reg &&
    trustContext.activeOrganizationId &&
    reg.organizationId !== trustContext.activeOrganizationId
  ) {
    return {
      trusted: false,
      trustStatus: 'ORGANIZATION_MISMATCH',
      verifiedOnPhysicalHardware: false,
      envelope,
      rejectionReason: 'Bridge device belongs to a different dairy organization.',
      sanitizedDiagnostics: diag,
    };
  }

  if (
    reg &&
    trustContext.activeCenterId &&
    reg.centerId &&
    reg.centerId !== trustContext.activeCenterId
  ) {
    return {
      trusted: false,
      trustStatus: 'CENTER_MISMATCH',
      verifiedOnPhysicalHardware: false,
      envelope,
      rejectionReason: 'Bridge device is assigned to another collection center.',
      sanitizedDiagnostics: diag,
    };
  }

  if (reg && !reg.paired) {
    return {
      trusted: false,
      trustStatus: 'UNVERIFIED',
      verifiedOnPhysicalHardware: false,
      envelope,
      rejectionReason: 'Bridge device pairing has not been confirmed.',
      sanitizedDiagnostics: diag,
    };
  }

  if (
    reg?.pairingKeyFingerprint &&
    envelope.pairingKeyFingerprint &&
    reg.pairingKeyFingerprint !== envelope.pairingKeyFingerprint
  ) {
    return {
      trusted: false,
      trustStatus: 'UNVERIFIED',
      verifiedOnPhysicalHardware: false,
      envelope,
      rejectionReason: 'Bridge pairing key fingerprint does not match registered device.',
      sanitizedDiagnostics: diag,
    };
  }

  const prevSeq = trustContext.lastAcceptedSequenceByDevice?.[envelope.bridgeDeviceId] ?? -1;
  if (envelope.sequence <= prevSeq) {
    return {
      trusted: false,
      trustStatus: 'REPLAY_SEQUENCE_REJECTED',
      verifiedOnPhysicalHardware: false,
      envelope,
      rejectionReason: `Stale or replayed ESP32 message sequence ${envelope.sequence} <= ${prevSeq}.`,
      sanitizedDiagnostics: diag,
    };
  }

  return {
    trusted: Boolean(reg) && reg!.paired && !reg!.revoked,
    trustStatus: reg ? 'VERIFIED_REGISTERED' : 'UNVERIFIED',
    verifiedOnPhysicalHardware: false,
    envelope,
    rejectionReason: null,
    sanitizedDiagnostics: diag,
  };
}

export class Esp32BridgeClientCoordinator {
  private connectionState: Esp32BridgeConnectionState = 'DISCONNECTED';
  private trustStatus: Esp32DeviceTrustStatus = 'UNVERIFIED';
  private bridgeDeviceId: string | null = null;
  private firmwareVersion: string | null = null;
  private rssiDbm: number | null = null;
  private batteryPct: number | null = null;
  private lastHeartbeatAtMs: number | null = null;
  private lastMessageAtMs: number | null = null;
  private reconnectAttempts = 0;
  private nextReconnectDelayMs: number | null = null;
  private acceptedPackets = 0;
  private rejectedPackets = 0;
  private crcFailureCount = 0;
  private lastErrorCode: string | null = null;
  private lastErrorDetail: string | null = null;

  private rxLineBuffer = '';
  private lastSequenceByDevice: Record<string, number> = {};
  private trustContext: Esp32BridgeTrustContext;
  private transport: Esp32BleTransport | null;
  private unsubscribeFn: (() => void) | null = null;

  constructor(
    trustContext: Esp32BridgeTrustContext,
    transport: Esp32BleTransport | null = null
  ) {
    this.trustContext = { ...trustContext };
    this.transport = transport;
  }

  public isTransportAttached(): boolean {
    return this.transport !== null;
  }

  public setTransport(transport: Esp32BleTransport | null): void {
    this.transport = transport;
  }

  public async scanForBridges(timeoutMs?: number): Promise<Esp32BleDiscoveredDevice[]> {
    if (!this.transport) {
      this.connectionState = 'ERROR';
      this.lastErrorCode = 'BLE_TRANSPORT_UNAVAILABLE';
      this.lastErrorDetail =
        'No physical BLE transport module is installed on this build.';
      throw new Error(this.lastErrorDetail);
    }
    this.connectionState = 'SCANNING';
    this.lastErrorCode = null;
    this.lastErrorDetail = null;
    try {
      const devices = await this.transport.scanForBridges(timeoutMs);
      if (this.connectionState === 'SCANNING') {
        this.connectionState = 'DISCONNECTED';
      }
      return devices;
    } catch (err: any) {
      this.connectionState = 'ERROR';
      this.lastErrorCode = 'BLE_SCAN_FAILED';
      this.lastErrorDetail = err?.message || 'BLE scan failed.';
      throw err;
    }
  }

  public updateTrustContext(next: Partial<Esp32BridgeTrustContext>): void {
    this.trustContext = { ...this.trustContext, ...next };
    if (this.bridgeDeviceId) {
      const reg = this.trustContext.registeredDevices.find(
        (d) => d.deviceId === this.bridgeDeviceId
      );
      if (reg?.revoked) {
        this.handleRevoked('Bridge device revoked by backend registry.');
      }
    }
  }

  public getDiagnostics(): Esp32BridgeDiagnosticsSnapshot {
    const seq = this.bridgeDeviceId ? (this.lastSequenceByDevice[this.bridgeDeviceId] ?? -1) : -1;
    return {
      connectionState: this.connectionState,
      trustStatus: this.trustStatus,
      verifiedOnPhysicalHardware: false,
      bridgeDeviceId: this.bridgeDeviceId,
      firmwareVersion: this.firmwareVersion,
      rssiDbm: this.rssiDbm,
      batteryPct: this.batteryPct,
      lastHeartbeatAtMs: this.lastHeartbeatAtMs,
      lastMessageAtMs: this.lastMessageAtMs,
      lastAcceptedSequence: seq,
      reconnectAttempts: this.reconnectAttempts,
      nextReconnectDelayMs: this.nextReconnectDelayMs,
      acceptedPackets: this.acceptedPackets,
      rejectedPackets: this.rejectedPackets,
      crcFailureCount: this.crcFailureCount,
      lastErrorCode: this.lastErrorCode,
      lastErrorDetail: this.lastErrorDetail,
    };
  }

  public async connectToBridge(
    deviceId: string,
    onVerifiedEnvelope?: (result: Esp32BridgeVerificationResult) => void,
    onRejectedEnvelope?: (result: Esp32BridgeVerificationResult) => void,
    onConnectionLost?: (reason: string) => void
  ): Promise<void> {
    if (!this.transport) {
      this.connectionState = 'ERROR';
      this.lastErrorCode = 'BLE_TRANSPORT_UNAVAILABLE';
      this.lastErrorDetail =
        'No physical BLE transport module is installed on this build.';
      throw new Error(this.lastErrorDetail);
    }

    const reg = this.trustContext.registeredDevices.find((d) => d.deviceId === deviceId);
    if (reg?.revoked) {
      this.handleRevoked('Cannot connect to a revoked ESP32 bridge.');
      throw new Error(this.lastErrorDetail ?? 'Bridge device revoked.');
    }

    this.bridgeDeviceId = deviceId;
    this.connectionState = 'CONNECTING';
    this.lastErrorCode = null;
    this.lastErrorDetail = null;

    await this.transport.connect(deviceId);
    this.connectionState = 'CONNECTED';
    this.reconnectAttempts = 0;
    this.nextReconnectDelayMs = null;

    if (this.unsubscribeFn) {
      this.unsubscribeFn();
      this.unsubscribeFn = null;
    }

    this.unsubscribeFn = this.transport.subscribeNotifications(
      deviceId,
      (chunk) => {
        const results = this.pushBleChunk(chunk);
        for (const r of results) {
          if (r.trusted) {
            onVerifiedEnvelope?.(r);
          } else {
            onRejectedEnvelope?.(r);
          }
        }
      },
      (reason) => {
        const msg = reason ?? 'BLE link dropped';
        this.markConnectionLost(msg);
        onConnectionLost?.(msg);
      }
    );
  }

  public async disconnect(): Promise<void> {
    if (this.unsubscribeFn) {
      this.unsubscribeFn();
      this.unsubscribeFn = null;
    }
    if (this.transport && this.bridgeDeviceId) {
      await this.transport.disconnect(this.bridgeDeviceId);
    }
    this.rxLineBuffer = '';
    if (this.connectionState !== 'REVOKED') {
      this.connectionState = 'DISCONNECTED';
    }
  }

  public markConnectionLost(reason: string): number {
    if (this.connectionState === 'REVOKED') {
      return 0;
    }
    this.reconnectAttempts += 1;
    const delayMs = computeReconnectDelayMs(this.reconnectAttempts);
    this.nextReconnectDelayMs = delayMs;
    this.connectionState = 'RECONNECTING';
    this.lastErrorCode = 'BLE_LINK_LOST';
    this.lastErrorDetail = reason;
    return delayMs;
  }

  public handleRevoked(reason: string): void {
    this.connectionState = 'REVOKED';
    this.trustStatus = 'REVOKED_DEVICE';
    this.lastErrorCode = 'DEVICE_REVOKED';
    this.lastErrorDetail = reason;
    if (this.unsubscribeFn) {
      this.unsubscribeFn();
      this.unsubscribeFn = null;
    }
  }

  public pushBleChunk(
    chunk: string | Uint8Array,
    nowMs: number = Date.now()
  ): Esp32BridgeVerificationResult[] {
    const textChunk =
      typeof chunk === 'string'
        ? chunk
        : typeof TextDecoder !== 'undefined'
          ? new TextDecoder('utf-8', { fatal: false }).decode(chunk)
          : String.fromCharCode(...Array.from(chunk));

    this.rxLineBuffer += textChunk;
    if (this.rxLineBuffer.length > 16384) {
      this.rxLineBuffer = '';
      this.rejectedPackets += 1;
      this.lastErrorCode = 'RX_BUFFER_OVERFLOW';
      this.lastErrorDetail = 'BLE bridge buffer overflowed before newline delimiter.';
      return [];
    }

    const results: Esp32BridgeVerificationResult[] = [];
    const lines = this.rxLineBuffer.split(/\r?\n/);
    this.rxLineBuffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;

      const verification = verifyEsp32BridgeEnvelope(trimmed, {
        ...this.trustContext,
        lastAcceptedSequenceByDevice: this.lastSequenceByDevice,
      });

      if (verification.sanitizedDiagnostics.bridgeDeviceId && !this.bridgeDeviceId) {
        this.bridgeDeviceId = verification.sanitizedDiagnostics.bridgeDeviceId;
      }
      if (verification.sanitizedDiagnostics.rssiDbm !== null) {
        this.rssiDbm = verification.sanitizedDiagnostics.rssiDbm;
      }
      if (verification.sanitizedDiagnostics.batteryPct !== null) {
        this.batteryPct = verification.sanitizedDiagnostics.batteryPct;
      }
      if (verification.sanitizedDiagnostics.firmwareVersion) {
        this.firmwareVersion = verification.sanitizedDiagnostics.firmwareVersion;
      }

      if (verification.trusted && verification.envelope) {
        this.acceptedPackets += 1;
        this.lastMessageAtMs = nowMs;
        this.trustStatus = verification.trustStatus;
        this.lastSequenceByDevice[verification.envelope.bridgeDeviceId] =
          verification.envelope.sequence;
        if (verification.envelope.msgType === 'HEARTBEAT') {
          this.lastHeartbeatAtMs = nowMs;
        }
        if (this.connectionState !== 'REVOKED') {
          this.connectionState = 'CONNECTED';
          this.reconnectAttempts = 0;
          this.nextReconnectDelayMs = null;
        }
      } else {
        this.rejectedPackets += 1;
        this.trustStatus = verification.trustStatus;
        if (verification.trustStatus === 'CRC_FAILED') {
          this.crcFailureCount += 1;
        }
        if (verification.trustStatus === 'REVOKED_DEVICE') {
          this.handleRevoked(verification.rejectionReason ?? 'Bridge revoked');
        }
        this.lastErrorCode = verification.trustStatus;
        this.lastErrorDetail = verification.rejectionReason;
      }

      results.push(verification);
    }

    return results;
  }
}
