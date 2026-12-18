/**
 * DDFarm Phase 9 (Gate 9.4) — Modular RFID Reader Adapter
 *
 * SECURITY & TENANT ISOLATION INVARIANTS:
 * - Normalizes RFID UIDs uniformly across HID keyboard-wedge, UART/serial, and BLE readers.
 * - RFID lookup requires authorized server verification scoped to active organization and center.
 * - Offline lookup NEVER writes farmer PII into plaintext SQLite/Outbox entities.
 * - Hardware diagnostics redact raw card UIDs to masked hints.
 */

export type RfidInterfaceKind =
  | 'USB_HID_KEYBOARD_WEDGE'
  | 'SERIAL_UART'
  | 'BLE_BRIDGE'
  | 'ANDROID_NFC_INTENT';

export type RfidReaderConnectionState =
  | 'DISCONNECTED'
  | 'LISTENING'
  | 'RECONNECTING'
  | 'ERROR';

export interface RfidReaderMetadata {
  interfaceKind: RfidInterfaceKind;
  verifiedOnPhysicalReader: boolean;
  notes: string;
}

export const RFID_INTERFACE_CATALOG: Record<
  RfidInterfaceKind,
  RfidReaderMetadata
> = {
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

export function normalizeRfidCardUid(raw: string): string | null {
  if (typeof raw !== 'string') return null;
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

export function maskRfidUidForDiagnostics(uid: string): string {
  const clean = uid.trim();
  if (clean.length <= 4) {
    return `****`;
  }
  return `${clean.slice(0, 2)}***${clean.slice(-2)}`;
}

export class RfidScanAdapter {
  private readonly interfaceKind: RfidInterfaceKind;
  private readonly duplicateDebounceMs: number;
  private connectionState: RfidReaderConnectionState = 'DISCONNECTED';
  private keyBuffer = '';
  private lastAcceptedUid: string | null = null;
  private lastAcceptedAtMs = -Infinity;

  constructor(options: {
    interfaceKind?: RfidInterfaceKind;
    duplicateDebounceMs?: number;
  } = {}) {
    this.interfaceKind = options.interfaceKind ?? 'USB_HID_KEYBOARD_WEDGE';
    this.duplicateDebounceMs = Math.max(0, options.duplicateDebounceMs ?? 2500);
  }

  public setConnectionState(state: RfidReaderConnectionState): void {
    this.connectionState = state;
    if (state === 'DISCONNECTED') {
      this.keyBuffer = '';
    }
  }

  public getConnectionState(): RfidReaderConnectionState {
    return this.connectionState;
  }

  public reset(): void {
    this.keyBuffer = '';
    this.lastAcceptedUid = null;
    this.lastAcceptedAtMs = -Infinity;
  }

  /**
   * Processes streamed HID/UART fragments and emits completed UID scans upon CR/LF.
   */
  public pushStreamFragment(
    fragment: string,
    timestampMs: number = Date.now()
  ): RfidScanReaderResult[] {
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

    const out: RfidScanReaderResult[] = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      out.push(this.ingestCompleteScan(trimmed, timestampMs));
    }
    return out;
  }

  public ingestCompleteScan(
    rawScan: string,
    timestampMs: number = Date.now()
  ): RfidScanReaderResult {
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

    const isDuplicateTap =
      this.lastAcceptedUid === normalized &&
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
