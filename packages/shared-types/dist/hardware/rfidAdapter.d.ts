/**
 * DDFarm Phase 9 (Gate 9.4) — Modular RFID Reader Adapter
 *
 * SECURITY & TENANT ISOLATION INVARIANTS:
 * - Normalizes RFID UIDs uniformly across HID keyboard-wedge, UART/serial, and BLE readers.
 * - RFID lookup requires authorized server verification scoped to active organization and center.
 * - Offline lookup NEVER writes farmer PII into plaintext SQLite/Outbox entities.
 * - Hardware diagnostics redact raw card UIDs to masked hints.
 */
export type RfidInterfaceKind = 'USB_HID_KEYBOARD_WEDGE' | 'SERIAL_UART' | 'BLE_BRIDGE' | 'ANDROID_NFC_INTENT';
export type RfidReaderConnectionState = 'DISCONNECTED' | 'LISTENING' | 'RECONNECTING' | 'ERROR';
export interface RfidReaderMetadata {
    interfaceKind: RfidInterfaceKind;
    verifiedOnPhysicalReader: boolean;
    notes: string;
}
export declare const RFID_INTERFACE_CATALOG: Record<RfidInterfaceKind, RfidReaderMetadata>;
export interface NormalizedRfidScanEvent {
    cardUid: string;
    maskedUid: string;
    rawInput: string;
    interfaceKind: RfidInterfaceKind;
    scannedAtMs: number;
    isDuplicateTap: boolean;
    requiresOnlineServerLookup: true;
    verifiedOnPhysicalHardware: false;
}
export interface RejectedRfidScanEvent {
    reasonCode: 'INVALID_UID_FORMAT' | 'EMPTY_SCAN';
    maskedInput: string;
    scannedAtMs: number;
}
export interface RfidScanReaderResult {
    event: NormalizedRfidScanEvent | null;
    rejected: RejectedRfidScanEvent | null;
}
export declare function normalizeRfidCardUid(raw: string): string | null;
export declare function maskRfidUidForDiagnostics(uid: string): string;
export declare class RfidScanAdapter {
    private readonly interfaceKind;
    private readonly duplicateDebounceMs;
    private connectionState;
    private keyBuffer;
    private lastAcceptedUid;
    private lastAcceptedAtMs;
    constructor(options?: {
        interfaceKind?: RfidInterfaceKind;
        duplicateDebounceMs?: number;
    });
    setConnectionState(state: RfidReaderConnectionState): void;
    getConnectionState(): RfidReaderConnectionState;
    reset(): void;
    /**
     * Processes streamed HID/UART fragments and emits completed UID scans upon CR/LF.
     */
    pushStreamFragment(fragment: string, timestampMs?: number): RfidScanReaderResult[];
    ingestCompleteScan(rawScan: string, timestampMs?: number): RfidScanReaderResult;
}
//# sourceMappingURL=rfidAdapter.d.ts.map