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
export const ESP32_BRIDGE_PROTOCOL_VERSION = 1;
export const ESP32_NORDIC_UART_PROFILE = {
    serviceUuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
    rxCharacteristicUuid: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
    txCharacteristicUuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
    deviceInformationServiceUuid: '0000180a-0000-1000-8000-00805f9b34fb',
    batteryServiceUuid: '0000180f-0000-1000-8000-00805f9b34fb',
    verifiedOnPhysicalEsp32: false,
};
const VALID_MSG_TYPES = new Set([
    'TELEMETRY_MEASUREMENT',
    'RAW_SERIAL_FRAME',
    'HEARTBEAT',
    'DIAGNOSTICS',
    'AUTH_ACK',
    'ERROR',
]);
const VALID_SOURCE_HW = new Set([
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
function utf8Bytes(str) {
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
export function computeCrc16Ccitt(input) {
    const bytes = typeof input === 'string' ? utf8Bytes(input) : input;
    let crc = 0xffff;
    for (let i = 0; i < bytes.length; i++) {
        crc ^= (bytes[i] ?? 0) << 8;
        for (let bit = 0; bit < 8; bit++) {
            if ((crc & 0x8000) !== 0) {
                crc = ((crc << 1) ^ 0x1021) & 0xffff;
            }
            else {
                crc = (crc << 1) & 0xffff;
            }
        }
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
}
export function buildCanonicalBridgeCrcInput(env) {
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
export function signEsp32BridgeEnvelope(envelope) {
    const crc16Ccitt = computeCrc16Ccitt(buildCanonicalBridgeCrcInput(envelope));
    return {
        ...envelope,
        crc16Ccitt,
    };
}
export function sanitizeBridgeTelemetryMetadata(raw) {
    const out = {};
    for (const key of Object.keys(raw)) {
        if (ALLOWED_DIAGNOSTIC_KEYS.has(key)) {
            out[key] = raw[key];
        }
    }
    return out;
}
export function computeReconnectDelayMs(attempt, options = {}) {
    const baseMs = Math.max(250, options.baseMs ?? 1000);
    const maxMs = Math.max(baseMs, options.maxMs ?? 30000);
    const exp = Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt - 1)));
    const jitterRatio = Math.max(0, Math.min(0.5, options.jitterRatio ?? 0.2));
    const seed = options.randomSeed ?? 0.5;
    const jitter = Math.round(exp * jitterRatio * (seed * 2 - 1));
    return Math.max(250, Math.min(maxMs, exp + jitter));
}
export function verifyEsp32BridgeEnvelope(rawInput, trustContext) {
    const emptyDiag = {
        bridgeDeviceId: null,
        sourceHardware: 'UNKNOWN',
        sequence: null,
        rssiDbm: null,
        batteryPct: null,
        firmwareVersion: null,
    };
    let parsed = null;
    if (typeof rawInput === 'string') {
        try {
            const candidate = JSON.parse(rawInput);
            if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
                parsed = candidate;
            }
        }
        catch {
            return {
                trusted: false,
                trustStatus: 'MALFORMED_ENVELOPE',
                verifiedOnPhysicalHardware: false,
                envelope: null,
                rejectionReason: 'Bridge message is not valid JSON.',
                sanitizedDiagnostics: emptyDiag,
            };
        }
    }
    else if (rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)) {
        parsed = rawInput;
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
    const msgType = parsed.msgType;
    const bridgeDeviceId = typeof parsed.bridgeDeviceId === 'string' ? parsed.bridgeDeviceId.trim() : '';
    const sourceHardware = VALID_SOURCE_HW.has(parsed.sourceHardware)
        ? parsed.sourceHardware
        : 'UNKNOWN';
    const sequence = typeof parsed.sequence === 'number' ? parsed.sequence : NaN;
    const sentAtMs = typeof parsed.sentAtMs === 'number' ? parsed.sentAtMs : NaN;
    const payload = typeof parsed.payload === 'string' ? parsed.payload : '';
    const rssiDbm = typeof parsed.rssiDbm === 'number' && Number.isFinite(parsed.rssiDbm)
        ? parsed.rssiDbm
        : null;
    const batteryPct = typeof parsed.batteryPct === 'number' && Number.isFinite(parsed.batteryPct)
        ? Math.max(0, Math.min(100, parsed.batteryPct))
        : null;
    const firmwareVersion = typeof parsed.firmwareVersion === 'string' && parsed.firmwareVersion.trim().length > 0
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
    if (!VALID_MSG_TYPES.has(msgType) ||
        !bridgeDeviceId ||
        !Number.isInteger(sequence) ||
        sequence < 0 ||
        !Number.isFinite(sentAtMs) ||
        typeof parsed.payload !== 'string') {
        return {
            trusted: false,
            trustStatus: 'MALFORMED_ENVELOPE',
            verifiedOnPhysicalHardware: false,
            envelope: null,
            rejectionReason: 'Missing or invalid mandatory ESP32 bridge envelope fields.',
            sanitizedDiagnostics: diag,
        };
    }
    const envelope = {
        v: 1,
        msgType,
        bridgeDeviceId,
        peripheralId: typeof parsed.peripheralId === 'string' ? parsed.peripheralId : undefined,
        organizationId: typeof parsed.organizationId === 'string' ? parsed.organizationId : undefined,
        centerId: typeof parsed.centerId === 'string' ? parsed.centerId : undefined,
        sourceHardware,
        sequence,
        sentAtMs,
        firmwareVersion: firmwareVersion ?? undefined,
        rssiDbm: rssiDbm ?? undefined,
        batteryPct: batteryPct ?? undefined,
        baudRate: typeof parsed.baudRate === 'number' ? parsed.baudRate : undefined,
        encoding: parsed.encoding === 'HEX_BYTES' ||
            parsed.encoding === 'STRUCTURED_JSON' ||
            parsed.encoding === 'UTF8_ASCII'
            ? parsed.encoding
            : 'UTF8_ASCII',
        payload,
        crc16Ccitt: typeof parsed.crc16Ccitt === 'string' ? parsed.crc16Ccitt.toUpperCase() : undefined,
        pairingKeyFingerprint: typeof parsed.pairingKeyFingerprint === 'string'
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
    const reg = trustContext.registeredDevices.find((d) => d.deviceId === envelope.bridgeDeviceId);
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
    if (reg &&
        trustContext.activeOrganizationId &&
        reg.organizationId !== trustContext.activeOrganizationId) {
        return {
            trusted: false,
            trustStatus: 'ORGANIZATION_MISMATCH',
            verifiedOnPhysicalHardware: false,
            envelope,
            rejectionReason: 'Bridge device belongs to a different dairy organization.',
            sanitizedDiagnostics: diag,
        };
    }
    if (reg &&
        trustContext.activeCenterId &&
        reg.centerId &&
        reg.centerId !== trustContext.activeCenterId) {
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
    if (reg?.pairingKeyFingerprint &&
        envelope.pairingKeyFingerprint &&
        reg.pairingKeyFingerprint !== envelope.pairingKeyFingerprint) {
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
        trusted: Boolean(reg) && reg.paired && !reg.revoked,
        trustStatus: reg ? 'VERIFIED_REGISTERED' : 'UNVERIFIED',
        verifiedOnPhysicalHardware: false,
        envelope,
        rejectionReason: null,
        sanitizedDiagnostics: diag,
    };
}
export class Esp32BridgeClientCoordinator {
    connectionState = 'DISCONNECTED';
    trustStatus = 'UNVERIFIED';
    bridgeDeviceId = null;
    firmwareVersion = null;
    rssiDbm = null;
    batteryPct = null;
    lastHeartbeatAtMs = null;
    lastMessageAtMs = null;
    reconnectAttempts = 0;
    nextReconnectDelayMs = null;
    acceptedPackets = 0;
    rejectedPackets = 0;
    crcFailureCount = 0;
    lastErrorCode = null;
    lastErrorDetail = null;
    rxLineBuffer = '';
    lastSequenceByDevice = {};
    trustContext;
    transport;
    unsubscribeFn = null;
    constructor(trustContext, transport = null) {
        this.trustContext = { ...trustContext };
        this.transport = transport;
    }
    isTransportAttached() {
        return this.transport !== null;
    }
    setTransport(transport) {
        this.transport = transport;
    }
    async scanForBridges(timeoutMs) {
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
        }
        catch (err) {
            this.connectionState = 'ERROR';
            this.lastErrorCode = 'BLE_SCAN_FAILED';
            this.lastErrorDetail = err?.message || 'BLE scan failed.';
            throw err;
        }
    }
    updateTrustContext(next) {
        this.trustContext = { ...this.trustContext, ...next };
        if (this.bridgeDeviceId) {
            const reg = this.trustContext.registeredDevices.find((d) => d.deviceId === this.bridgeDeviceId);
            if (reg?.revoked) {
                this.handleRevoked('Bridge device revoked by backend registry.');
            }
        }
    }
    getDiagnostics() {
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
    async connectToBridge(deviceId, onVerifiedEnvelope, onRejectedEnvelope, onConnectionLost) {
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
        this.unsubscribeFn = this.transport.subscribeNotifications(deviceId, (chunk) => {
            const results = this.pushBleChunk(chunk);
            for (const r of results) {
                if (r.trusted) {
                    onVerifiedEnvelope?.(r);
                }
                else {
                    onRejectedEnvelope?.(r);
                }
            }
        }, (reason) => {
            const msg = reason ?? 'BLE link dropped';
            this.markConnectionLost(msg);
            onConnectionLost?.(msg);
        });
    }
    async disconnect() {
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
    markConnectionLost(reason) {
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
    handleRevoked(reason) {
        this.connectionState = 'REVOKED';
        this.trustStatus = 'REVOKED_DEVICE';
        this.lastErrorCode = 'DEVICE_REVOKED';
        this.lastErrorDetail = reason;
        if (this.unsubscribeFn) {
            this.unsubscribeFn();
            this.unsubscribeFn = null;
        }
    }
    pushBleChunk(chunk, nowMs = Date.now()) {
        const textChunk = typeof chunk === 'string'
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
        const results = [];
        const lines = this.rxLineBuffer.split(/\r?\n/);
        this.rxLineBuffer = lines.pop() ?? '';
        for (const rawLine of lines) {
            const trimmed = rawLine.trim();
            if (!trimmed)
                continue;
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
            }
            else {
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
//# sourceMappingURL=esp32Bridge.js.map