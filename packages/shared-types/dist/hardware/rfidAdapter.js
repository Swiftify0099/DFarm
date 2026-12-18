/**
 * DDFarm Phase 9 (Gate 9.4) — Modular RFID Reader Adapter
 *
 * SECURITY & TENANT ISOLATION INVARIANTS:
 * - Normalizes RFID UIDs uniformly across HID keyboard-wedge, UART/serial, and BLE readers.
 * - RFID lookup requires authorized server verification scoped to active organization and center.
 * - Offline lookup NEVER writes farmer PII into plaintext SQLite/Outbox entities.
 * - Hardware diagnostics redact raw card UIDs to masked hints.
 */
export const RFID_INTERFACE_CATALOG = {
    USB_HID_KEYBOARD_WEDGE: {
        interfaceKind: 'USB_HID_KEYBOARD_WEDGE',
        verifiedOnPhysicalReader: false,
        notes: 'Accepts ASCII UID termination (CR/LF) from USB HID readers on kiosk/mobile OTG.',
    },
    SERIAL_UART: {
        interfaceKind: 'SERIAL_UART',
        verifiedOnPhysicalReader: false,
        notes: 'Accepts UART RFID modules (e.g. RDM6300 / RC522 via bridge) over ASCII UID lines.',
    },
    BLE_BRIDGE: {
        interfaceKind: 'BLE_BRIDGE',
        verifiedOnPhysicalReader: false,
        notes: 'Accepts authenticated ESP32 bridge RFID payloads after bridge CRC/registration validation.',
    },
    ANDROID_NFC_INTENT: {
        interfaceKind: 'ANDROID_NFC_INTENT',
        verifiedOnPhysicalReader: false,
        notes: 'Normalizes hex UID tags emitted by native NFC tag discovery when a native NFC module is linked.',
    },
};
export function normalizeRfidCardUid(raw) {
    if (typeof raw !== 'string')
        return null;
    // Strip optional protocol prefixes such as "UID:" / "RFID=" and separators
    const strippedPrefix = raw
        .trim()
        .replace(/^(?:UID|RFID|CARD|TAG)\s*[:=]\s*/i, '');
    const cleaned = strippedPrefix.replace(/[\s:-]/g, '').toUpperCase();
    if (!/^[A-Z0-9]{4,64}$/.test(cleaned)) {
        return null;
    }
    return cleaned;
}
export function maskRfidUidForDiagnostics(uid) {
    const clean = uid.trim();
    if (clean.length <= 4) {
        return `****`;
    }
    return `${clean.slice(0, 2)}***${clean.slice(-2)}`;
}
export class RfidScanAdapter {
    interfaceKind;
    duplicateDebounceMs;
    connectionState = 'DISCONNECTED';
    keyBuffer = '';
    lastAcceptedUid = null;
    lastAcceptedAtMs = -Infinity;
    constructor(options = {}) {
        this.interfaceKind = options.interfaceKind ?? 'USB_HID_KEYBOARD_WEDGE';
        this.duplicateDebounceMs = Math.max(0, options.duplicateDebounceMs ?? 2500);
    }
    setConnectionState(state) {
        this.connectionState = state;
        if (state === 'DISCONNECTED') {
            this.keyBuffer = '';
        }
    }
    getConnectionState() {
        return this.connectionState;
    }
    reset() {
        this.keyBuffer = '';
        this.lastAcceptedUid = null;
        this.lastAcceptedAtMs = -Infinity;
    }
    /**
     * Processes streamed HID/UART fragments and emits completed UID scans upon CR/LF.
     */
    pushStreamFragment(fragment, timestampMs = Date.now()) {
        this.keyBuffer += fragment;
        if (this.keyBuffer.length > 256) {
            this.keyBuffer = '';
            return [
                {
                    event: null,
                    rejected: {
                        reasonCode: 'INVALID_UID_FORMAT',
                        maskedInput: 'OVERFLOW',
                        scannedAtMs: timestampMs,
                    },
                },
            ];
        }
        const lines = this.keyBuffer.split(/\r?\n/);
        this.keyBuffer = lines.pop() ?? '';
        const out = [];
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed)
                continue;
            out.push(this.ingestCompleteScan(trimmed, timestampMs));
        }
        return out;
    }
    ingestCompleteScan(rawScan, timestampMs = Date.now()) {
        const trimmed = rawScan.trim();
        if (!trimmed) {
            return {
                event: null,
                rejected: {
                    reasonCode: 'EMPTY_SCAN',
                    maskedInput: '',
                    scannedAtMs: timestampMs,
                },
            };
        }
        const normalized = normalizeRfidCardUid(trimmed);
        if (!normalized) {
            return {
                event: null,
                rejected: {
                    reasonCode: 'INVALID_UID_FORMAT',
                    maskedInput: maskRfidUidForDiagnostics(trimmed),
                    scannedAtMs: timestampMs,
                },
            };
        }
        const isDuplicateTap = this.lastAcceptedUid === normalized &&
            timestampMs - this.lastAcceptedAtMs <= this.duplicateDebounceMs;
        if (!isDuplicateTap) {
            this.lastAcceptedUid = normalized;
            this.lastAcceptedAtMs = timestampMs;
        }
        return {
            event: {
                cardUid: normalized,
                maskedUid: maskRfidUidForDiagnostics(normalized),
                rawInput: trimmed,
                interfaceKind: this.interfaceKind,
                scannedAtMs: timestampMs,
                isDuplicateTap,
                requiresOnlineServerLookup: true,
                verifiedOnPhysicalHardware: false,
            },
            rejected: null,
        };
    }
}
//# sourceMappingURL=rfidAdapter.js.map