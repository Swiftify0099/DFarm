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
export declare const ESP32_BRIDGE_PROTOCOL_VERSION: 1;
export declare const ESP32_NORDIC_UART_PROFILE: {
    readonly serviceUuid: "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
    readonly rxCharacteristicUuid: "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
    readonly txCharacteristicUuid: "6e400003-b5a3-f393-e0a9-e50e24dcca9e";
    readonly deviceInformationServiceUuid: "0000180a-0000-1000-8000-00805f9b34fb";
    readonly batteryServiceUuid: "0000180f-0000-1000-8000-00805f9b34fb";
    readonly verifiedOnPhysicalEsp32: false;
};
export type Esp32SourceHardware = 'EKOMILK_RS232_MAX3232' | 'WEIGHING_SCALE_RS232' | 'RFID_UART' | 'PRINTER_BRIDGE' | 'UNKNOWN';
export type Esp32BridgeConnectionState = 'DISCONNECTED' | 'SCANNING' | 'CONNECTING' | 'AUTHENTICATING' | 'CONNECTED' | 'RECONNECTING' | 'REVOKED' | 'ERROR';
export type Esp32BridgeMessageType = 'TELEMETRY_MEASUREMENT' | 'RAW_SERIAL_FRAME' | 'HEARTBEAT' | 'DIAGNOSTICS' | 'AUTH_ACK' | 'ERROR';
export type Esp32DeviceTrustStatus = 'VERIFIED_REGISTERED' | 'UNREGISTERED_DEVICE' | 'REVOKED_DEVICE' | 'CENTER_MISMATCH' | 'ORGANIZATION_MISMATCH' | 'CRC_FAILED' | 'UNSUPPORTED_VERSION' | 'REPLAY_SEQUENCE_REJECTED' | 'MALFORMED_ENVELOPE' | 'UNVERIFIED';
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
    notificationsSubscribed: boolean;
    bridgeDeviceId: string | null;
    firmwareVersion: string | null;
    rssiDbm: number | null;
    batteryPct: number | null;
    lastHeartbeatAtMs: number | null;
    lastAnalyzerFrameAtMs: number | null;
    lastMessageAtMs: number | null;
    lastAcceptedSequence: number;
    lastRawFramePayload: string | null;
    analyzerFramesReceived: number;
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
    subscribeNotifications(deviceId: string, onChunk: (chunk: Uint8Array | string) => void, onDisconnect?: (reason?: string) => void): () => void;
}
/**
 * Computes standard CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) across bytes or UTF-8 string.
 */
export declare function computeCrc16Ccitt(input: string | Uint8Array): string;
export declare function buildCanonicalBridgeCrcInput(env: Omit<Esp32BridgeEnvelopeV1, 'crc16Ccitt'>): string;
export declare function signEsp32BridgeEnvelope(envelope: Omit<Esp32BridgeEnvelopeV1, 'crc16Ccitt'>): Esp32BridgeEnvelopeV1;
export declare function sanitizeBridgeTelemetryMetadata(raw: Record<string, unknown>): Record<string, unknown>;
export declare function computeReconnectDelayMs(attempt: number, options?: {
    baseMs?: number;
    maxMs?: number;
    jitterRatio?: number;
    randomSeed?: number;
}): number;
/**
 * Matches an ESP32 bridge identifier against a registered registry record.
 * Firmware-derived `DFARM-ESP32-<MAC>` IDs are matched case-insensitively so
 * legacy lowercase registrations reconcile cleanly with uppercase firmware IDs;
 * all other device identifiers remain exact-match.
 */
export declare function matchesBridgeDeviceId(registeredId: string, candidateId: string): boolean;
export declare function normalizeEsp32BridgeId(deviceId: string): string;
export declare function verifyEsp32BridgeEnvelope(rawInput: unknown, trustContext: Esp32BridgeTrustContext): Esp32BridgeVerificationResult;
export declare class Esp32BridgeClientCoordinator {
    private connectionState;
    private trustStatus;
    private notificationsSubscribed;
    private bridgeDeviceId;
    private transportDeviceId;
    private firmwareVersion;
    private rssiDbm;
    private batteryPct;
    private lastHeartbeatAtMs;
    private lastAnalyzerFrameAtMs;
    private lastMessageAtMs;
    private lastRawFramePayload;
    private analyzerFramesReceived;
    private reconnectAttempts;
    private nextReconnectDelayMs;
    private acceptedPackets;
    private rejectedPackets;
    private crcFailureCount;
    private lastErrorCode;
    private lastErrorDetail;
    private rxLineBuffer;
    private utf8Decoder;
    private lastSequenceByDevice;
    private trustContext;
    private transport;
    private unsubscribeFn;
    private resetRxBuffer;
    private decodeChunkToText;
    constructor(trustContext: Esp32BridgeTrustContext, transport?: Esp32BleTransport | null);
    isTransportAttached(): boolean;
    setTransport(transport: Esp32BleTransport | null): void;
    scanForBridges(timeoutMs?: number): Promise<Esp32BleDiscoveredDevice[]>;
    updateTrustContext(next: Partial<Esp32BridgeTrustContext>): void;
    getDiagnostics(): Esp32BridgeDiagnosticsSnapshot;
    connectToBridge(deviceId: string, onVerifiedEnvelope?: (result: Esp32BridgeVerificationResult) => void, onRejectedEnvelope?: (result: Esp32BridgeVerificationResult) => void, onConnectionLost?: (reason: string) => void): Promise<void>;
    disconnect(): Promise<void>;
    markConnectionLost(reason: string): number;
    handleRevoked(reason: string): void;
    pushBleChunk(chunk: string | Uint8Array, nowMs?: number): Esp32BridgeVerificationResult[];
}
//# sourceMappingURL=esp32Bridge.d.ts.map