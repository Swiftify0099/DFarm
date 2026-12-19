/**
 * DDFarm Expo Mobile & Kiosk Hardware Orchestrator
 *
 * Bridges shared protocol adapters into React Native / Expo UI without
 * mixing firmware logic into business workflows or claiming physical tests
 * when running without attached hardware.
 */
import {
  EkomilkStreamDecoder,
  type EkomilkDecodedFrame,
  type EkomilkRejectedFrame,
} from '../../../../packages/shared-types/src/hardware/ekomilkDecoder';
import {
  ESP32_NORDIC_UART_PROFILE,
  Esp32BridgeClientCoordinator,
  type Esp32BridgeDiagnosticsSnapshot,
  type Esp32BridgeTrustContext,
  type Esp32RegisteredBridgeRecord,
} from '../../../../packages/shared-types/src/hardware/esp32Bridge';
import {
  ScaleStreamAdapter,
  validateScaleUnitCompatibility,
  type ScaleDecodedReading,
  type ScaleMeasurementUnit,
  type ScaleRejectedFrame,
} from '../../../../packages/shared-types/src/hardware/scaleAdapter';
import {
  RfidScanAdapter,
  type NormalizedRfidScanEvent,
} from '../../../../packages/shared-types/src/hardware/rfidAdapter';
import {
  EscPosThermalPrinterAdapter,
  buildEscPosCollectionReceipt,
  type AuthoritativeCollectionReceiptPayload,
  type PrintExecutionResult,
  type ThermalPrinterProfile,
} from '../../../../packages/shared-types/src/hardware/thermalPrinter';
import {
  defaultNativeHardwareTransport,
  type NativeHardwareTransportDriver,
} from './nativeAndroidTransport';

export * from '../../../../packages/shared-types/src/hardware/ekomilkDecoder';
export * from '../../../../packages/shared-types/src/hardware/esp32Bridge';
export * from '../../../../packages/shared-types/src/hardware/scaleAdapter';
export * from '../../../../packages/shared-types/src/hardware/rfidAdapter';
export * from '../../../../packages/shared-types/src/hardware/thermalPrinter';
export * from './nativeAndroidTransport';

export interface NativeHardwareCapabilities {
  bleNativeModuleAvailable: boolean;
  usbSerialNativeModuleAvailable: boolean;
  bluetoothPrinterNativeModuleAvailable: boolean;
  nativeTransportLinked: boolean;
  cameraApiAvailable: boolean;
  faceRecognitionModelAvailable: boolean;
  verifiedPhysicalHardwareCount: 0;
  architectureChain: string;
}

export interface CollectionHardwareSnapshot {
  capabilities: NativeHardwareCapabilities;
  esp32: Esp32BridgeDiagnosticsSnapshot;
  latestAnalyzerFrame: EkomilkDecodedFrame | null;
  lastRejectedAnalyzerFrame: EkomilkRejectedFrame | null;
  latestScaleReading: ScaleDecodedReading | null;
  lastRejectedScaleFrame: ScaleRejectedFrame | null;
  latestRfidScan: NormalizedRfidScanEvent | null;
  printerStatus: ReturnType<EscPosThermalPrinterAdapter['getStatus']>;
}

export function detectExpoHardwareCapabilities(
  transport: NativeHardwareTransportDriver = defaultNativeHardwareTransport
): NativeHardwareCapabilities {
  const hasWebBluetooth =
    typeof navigator !== 'undefined' &&
    Boolean((navigator as unknown as { bluetooth?: unknown }).bluetooth);
  const nativeLinked = transport.isLinked();
  return {
    bleNativeModuleAvailable: nativeLinked || hasWebBluetooth,
    usbSerialNativeModuleAvailable: nativeLinked,
    bluetoothPrinterNativeModuleAvailable: nativeLinked,
    nativeTransportLinked: nativeLinked,
    cameraApiAvailable: true,
    faceRecognitionModelAvailable: false,
    verifiedPhysicalHardwareCount: 0,
    architectureChain: `EKOMILK_RS232 -> MAX3232 -> ESP32 (${ESP32_NORDIC_UART_PROFILE.serviceUuid}) -> BLE -> DDFARM`,
  };
}

export class ExpoHardwareSessionOrchestrator {
  public readonly analyzerDecoder: EkomilkStreamDecoder;
  public readonly esp32Bridge: Esp32BridgeClientCoordinator;
  public readonly scaleAdapter: ScaleStreamAdapter;
  public readonly rfidAdapter: RfidScanAdapter;
  public readonly printerAdapter: EscPosThermalPrinterAdapter;

  private latestAnalyzerFrame: EkomilkDecodedFrame | null = null;
  private lastRejectedAnalyzerFrame: EkomilkRejectedFrame | null = null;
  private latestScaleReading: ScaleDecodedReading | null = null;
  private lastRejectedScaleFrame: ScaleRejectedFrame | null = null;
  private latestRfidScan: NormalizedRfidScanEvent | null = null;
  private readonly submittedSignatures = new Set<string>();

  constructor(options: {
    registeredBridges?: Esp32RegisteredBridgeRecord[];
    organizationId?: string | null;
    centerId?: string | null;
  } = {}) {
    const trustContext: Esp32BridgeTrustContext = {
      activeOrganizationId: options.organizationId ?? null,
      activeCenterId: options.centerId ?? null,
      registeredDevices: options.registeredBridges ?? [],
      requireCrc: true,
      requirePairedRegistration: true,
    };

    this.analyzerDecoder = new EkomilkStreamDecoder({
      profile: 'DOCUMENTED_KEY_VALUE_ASCII',
      checksumMode: 'AUTO_WHEN_PRESENT',
      stabilityRequiredCount: 2,
    });
    this.esp32Bridge = new Esp32BridgeClientCoordinator(trustContext);
    this.scaleAdapter = new ScaleStreamAdapter({
      profile: 'GENERIC_ASCII_KEY_VALUE',
      requireExplicitUnit: false,
    });
    this.rfidAdapter = new RfidScanAdapter({
      interfaceKind: 'USB_HID_KEYBOARD_WEDGE',
      duplicateDebounceMs: 2500,
    });
    this.printerAdapter = new EscPosThermalPrinterAdapter(null);
  }

  public syncTenantContext(params: {
    organizationId: string | null;
    centerId: string | null;
    registeredBridges?: Esp32RegisteredBridgeRecord[];
  }): void {
    this.esp32Bridge.updateTrustContext({
      activeOrganizationId: params.organizationId,
      activeCenterId: params.centerId,
      ...(params.registeredBridges ? { registeredDevices: params.registeredBridges } : {}),
    });
  }

  public ingestAnalyzerSerialChunk(chunk: string | Uint8Array): {
    frames: EkomilkDecodedFrame[];
    rejected: EkomilkRejectedFrame[];
  } {
    const res = this.analyzerDecoder.push(chunk);
    if (res.frames.length > 0) {
      this.latestAnalyzerFrame = res.frames[res.frames.length - 1] ?? null;
    }
    if (res.rejected.length > 0) {
      this.lastRejectedAnalyzerFrame = res.rejected[res.rejected.length - 1] ?? null;
    }
    return {
      frames: res.frames,
      rejected: res.rejected,
    };
  }

  public ingestScaleChunk(
    chunk: string | Uint8Array,
    expectedUnit?: 'KG' | 'LITERS'
  ): {
    readings: ScaleDecodedReading[];
    rejected: ScaleRejectedFrame[];
    unitMismatchError: string | null;
  } {
    const res = this.scaleAdapter.push(chunk);
    let unitMismatchError: string | null = null;
    if (res.readings.length > 0) {
      const latest = res.readings[res.readings.length - 1]!;
      this.latestScaleReading = latest;
      if (expectedUnit) {
        const compat = validateScaleUnitCompatibility(
          latest.unit as ScaleMeasurementUnit,
          expectedUnit
        );
        if (!compat.compatible) {
          unitMismatchError = compat.message;
        }
      }
    }
    if (res.rejected.length > 0) {
      this.lastRejectedScaleFrame = res.rejected[res.rejected.length - 1] ?? null;
    }
    return {
      readings: res.readings,
      rejected: res.rejected,
      unitMismatchError,
    };
  }

  public ingestRfidUidScan(rawUid: string) {
    const res = this.rfidAdapter.ingestCompleteScan(rawUid);
    if (res.event && !res.event.isDuplicateTap) {
      this.latestRfidScan = res.event;
    }
    return res;
  }

  /**
   * Builds a composite packet signature so repeated hardware frames or ESP32 reconnect
   * replays cannot submit duplicate milk collections for the same measurement cycle.
   */
  public buildCollectionPacketSignature(params: {
    customerId: string;
    shift: string;
    scaleSignature?: string | null;
    analyzerSignature?: string | null;
  }): string | null {
    if (!params.scaleSignature && !params.analyzerSignature) return null;
    return [
      params.customerId,
      params.shift,
      params.scaleSignature ?? 'MANUAL_WT',
      params.analyzerSignature ?? 'MANUAL_QLTY',
    ].join('::');
  }

  public hasSubmittedPacketSignature(signature: string | null): boolean {
    if (!signature) return false;
    return this.submittedSignatures.has(signature);
  }

  public markSubmittedPacketSignature(signature: string | null): void {
    if (signature) {
      this.submittedSignatures.add(signature);
    }
  }

  /**
   * Clears active per-attempt sensor readings so stale measurements from a previous
   * farmer can never cross into a new farmer's collection attempt.
   */
  public clearAttemptReadings(): void {
    this.latestAnalyzerFrame = null;
    this.lastRejectedAnalyzerFrame = null;
    this.latestScaleReading = null;
    this.lastRejectedScaleFrame = null;
    this.latestRfidScan = null;
  }

  /**
   * Returns the latest scale reading ONLY if it was received within `maxAgeMs`.
   */
  public getFreshScaleReading(
    maxAgeMs = 60_000,
    nowMs = Date.now()
  ): ScaleDecodedReading | null {
    const r = this.latestScaleReading;
    if (!r || !Number.isFinite(r.receivedAtMs)) return null;
    if (nowMs - r.receivedAtMs > maxAgeMs) return null;
    return r;
  }

  /**
   * Returns the latest analyzer frame ONLY if it was received within `maxAgeMs`.
   */
  public getFreshAnalyzerFrame(
    maxAgeMs = 60_000,
    nowMs = Date.now()
  ): EkomilkDecodedFrame | null {
    const f = this.latestAnalyzerFrame;
    if (!f || !Number.isFinite(f.receivedAtMs)) return null;
    if (nowMs - f.receivedAtMs > maxAgeMs) return null;
    return f;
  }

  public async printCommittedCollectionReceipt(
    receipt: AuthoritativeCollectionReceiptPayload,
    fallbackProfile?: ThermalPrinterProfile
  ): Promise<{
    result: PrintExecutionResult;
    builtReceiptPreview: string | null;
  }> {
    const status = this.printerAdapter.getStatus();
    if (!status.activeProfile) {
      const previewProfile: ThermalPrinterProfile = fallbackProfile ?? {
        printerId: 'UNPAIRED_PREVIEW',
        displayName: 'Unpaired ESC/POS Preview',
        paperWidthMm: 58,
        supportsCutter: false,
        unicodeCapability: 'ASCII_ONLY',
        verifiedOnPhysicalPrinter: false,
      };
      const built = buildEscPosCollectionReceipt(receipt, previewProfile, {
        isReprint: false,
      });
      return {
        result: {
          success: false,
          status: 'PRINTER_DISCONNECTED',
          collectionId: receipt.collectionId,
          receiptNumber: receipt.receiptNumber,
          attemptNumber: 1,
          isReprint: false,
          usedAsciiFallback: built.usedAsciiFallback,
          warning: built.warning,
          errorDetail: 'No physical ESC/POS thermal printer is connected.',
          verifiedOnPhysicalHardware: false,
        },
        builtReceiptPreview: built.textPreview,
      };
    }

    const result = await this.printerAdapter.printCommittedReceipt(receipt);
    const built = buildEscPosCollectionReceipt(receipt, status.activeProfile, {
      isReprint: result.isReprint,
    });
    return {
      result,
      builtReceiptPreview: built.textPreview,
    };
  }

  public getDiagnosticsSnapshot(): CollectionHardwareSnapshot {
    return {
      capabilities: detectExpoHardwareCapabilities(),
      esp32: this.esp32Bridge.getDiagnostics(),
      latestAnalyzerFrame: this.latestAnalyzerFrame,
      lastRejectedAnalyzerFrame: this.lastRejectedAnalyzerFrame,
      latestScaleReading: this.latestScaleReading,
      lastRejectedScaleFrame: this.lastRejectedScaleFrame,
      latestRfidScan: this.latestRfidScan,
      printerStatus: this.printerAdapter.getStatus(),
    };
  }

  /**
   * Produces a strictly sanitized non-PII hardware telemetry payload for /api/v1/devices/:id/diagnostics.
   */
  public toSanitizedBackendDiagnosticsPayload() {
    const snap = this.getDiagnosticsSnapshot();
    const lastReadIso =
      snap.latestAnalyzerFrame?.receivedAtMs || snap.latestScaleReading?.receivedAtMs
        ? new Date(
            Math.max(
              snap.latestAnalyzerFrame?.receivedAtMs ?? 0,
              snap.latestScaleReading?.receivedAtMs ?? 0
            )
          ).toISOString()
        : null;
    return {
      firmwareVersion: snap.esp32.firmwareVersion,
      signalStrengthRssi: snap.esp32.rssiDbm,
      batteryLevel: snap.esp32.batteryPct,
      lastSuccessfulReadingAt: lastReadIso,
      peripherals: {
        esp32Bridge: {
          connected: snap.esp32.connectionState === 'CONNECTED',
          status: snap.esp32.connectionState,
          firmwareVersion: snap.esp32.firmwareVersion,
          lastErrorCode: snap.esp32.lastErrorCode,
        },
        milkAnalyzer: {
          connected: Boolean(snap.latestAnalyzerFrame),
          status: snap.latestAnalyzerFrame
            ? snap.latestAnalyzerFrame.isStable
              ? 'STABLE'
              : 'UNSTABLE'
            : 'UNKNOWN',
          protocolProfile: snap.latestAnalyzerFrame?.protocolProfile ?? 'DOCUMENTED_KEY_VALUE_ASCII',
          lastReadingAt: snap.latestAnalyzerFrame
            ? new Date(snap.latestAnalyzerFrame.receivedAtMs).toISOString()
            : null,
        },
        weighingScale: {
          connected: Boolean(snap.latestScaleReading),
          status: snap.latestScaleReading?.stability ?? 'UNKNOWN',
          protocolProfile: snap.latestScaleReading?.protocolProfile ?? 'GENERIC_ASCII_KEY_VALUE',
          lastReadingAt: snap.latestScaleReading
            ? new Date(snap.latestScaleReading.receivedAtMs).toISOString()
            : null,
        },
        rfidReader: {
          connected: this.rfidAdapter.getConnectionState() === 'LISTENING',
          status: this.rfidAdapter.getConnectionState(),
        },
        thermalPrinter: {
          connected: snap.printerStatus.connectionState === 'CONNECTED',
          status: snap.printerStatus.connectionState,
          paperWidthMm: snap.printerStatus.activeProfile?.paperWidthMm ?? null,
        },
      },
    };
  }
}

export const sharedCollectionHardwareOrchestrator = new ExpoHardwareSessionOrchestrator();
