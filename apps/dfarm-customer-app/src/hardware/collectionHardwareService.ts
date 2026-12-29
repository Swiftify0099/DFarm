/**
 * DDFarm Expo Mobile & Kiosk Hardware Orchestrator
 *
 * Bridges shared protocol adapters into React Native / Expo UI without
 * mixing firmware logic into business workflows or claiming physical tests
 * when running without attached hardware.
 */
import {
  EkomilkStreamDecoder,
  evaluateEkomilkMilkCollectionSuitability,
  type EkomilkCollectionSuitability,
  type EkomilkDecodedFrame,
  type EkomilkDecoderProfileId,
  type EkomilkRejectedFrame,
} from '../../../../packages/shared-types/src/hardware/ekomilkDecoder';
import {
  EkomilkKeypadCommandTracker,
  isKeypadDiagnosticEnvelope,
  type EkomilkKeypadCommandResult,
  type EkomilkKeypadKey,
  type EkomilkKeypadStateSnapshot,
} from '../../../../packages/shared-types/src/hardware/ekomilkKeypad';
import {
  ESP32_NORDIC_UART_PROFILE,
  Esp32BridgeClientCoordinator,
  type Esp32BleDiscoveredDevice,
  type Esp32BridgeDiagnosticsSnapshot,
  type Esp32BridgeEnvelopeV1,
  type Esp32BridgeTrustContext,
  type Esp32BridgeVerificationResult,
  type Esp32DeviceTrustStatus,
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
  createAndroidEsp32BleTransport,
  defaultNativeHardwareTransport,
  type NativeHardwareTransportDriver,
} from './nativeAndroidTransport';

export * from '../../../../packages/shared-types/src/hardware/ekomilkDecoder';
export * from '../../../../packages/shared-types/src/hardware/ekomilkKeypad';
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

export interface DiagnosticAnalyzerPreview {
  bridgeDeviceId: string;
  firmwareVersion: string | null;
  trustStatus: Esp32DeviceTrustStatus;
  rejectionReason: string | null;
  frame: EkomilkDecodedFrame;
  suitability: EkomilkCollectionSuitability;
  receivedAtMs: number;
}

export interface CollectionHardwareSnapshot {
  capabilities: NativeHardwareCapabilities;
  esp32: Esp32BridgeDiagnosticsSnapshot;
  keypad: EkomilkKeypadStateSnapshot;
  activeBleDeviceName: string | null;
  canReconnectBle: boolean;
  discoveredBridges: Esp32BleDiscoveredDevice[];
  isScanningBle: boolean;
  isConnectingBle: boolean;
  bleError: string | null;
  latestAnalyzerFrame: EkomilkDecodedFrame | null;
  latestAnalyzerSuitability: EkomilkCollectionSuitability | null;
  latestDiagnosticPreview: DiagnosticAnalyzerPreview | null;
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
  public readonly kam98Decoder: EkomilkStreamDecoder;
  public readonly esp32Bridge: Esp32BridgeClientCoordinator;
  public readonly scaleAdapter: ScaleStreamAdapter;
  public readonly rfidAdapter: RfidScanAdapter;
  public readonly printerAdapter: EscPosThermalPrinterAdapter;

  private readonly nativeTransport: NativeHardwareTransportDriver;
  private readonly bleTransport;
  private readonly keypadTracker: EkomilkKeypadCommandTracker;
  private readonly listeners = new Set<() => void>();

  private activeOrganizationId: string | null = null;
  private activeCenterId: string | null = null;
  private activeBleDeviceName: string | null = null;
  private lastBleDeviceTarget: { deviceId: string; deviceName: string | null } | null = null;
  private manualBleDisconnect = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private autoReconnectAttemptCount = 0;
  private readonly maxAutoReconnectAttempts = 3;
  private discoveredBridges: Esp32BleDiscoveredDevice[] = [];
  private isScanningBle = false;
  private isConnectingBle = false;
  private bleError: string | null = null;
  private lastDiagnosticSeqByDevice: Record<string, number> = {};

  private latestAnalyzerFrame: EkomilkDecodedFrame | null = null;
  private latestDiagnosticPreview: DiagnosticAnalyzerPreview | null = null;
  private lastRejectedAnalyzerFrame: EkomilkRejectedFrame | null = null;
  private latestScaleReading: ScaleDecodedReading | null = null;
  private lastRejectedScaleFrame: ScaleRejectedFrame | null = null;
  private latestRfidScan: NormalizedRfidScanEvent | null = null;
  private readonly submittedSignatures = new Set<string>();

  constructor(options: {
    registeredBridges?: Esp32RegisteredBridgeRecord[];
    organizationId?: string | null;
    centerId?: string | null;
    nativeTransport?: NativeHardwareTransportDriver;
    analyzerProfile?: EkomilkDecoderProfileId;
  } = {}) {
    this.nativeTransport = options.nativeTransport ?? defaultNativeHardwareTransport;
    this.activeOrganizationId = options.organizationId ?? null;
    this.activeCenterId = options.centerId ?? null;

    const trustContext: Esp32BridgeTrustContext = {
      activeOrganizationId: this.activeOrganizationId,
      activeCenterId: this.activeCenterId,
      registeredDevices: options.registeredBridges ?? [],
      requireCrc: true,
      requirePairedRegistration: true,
    };

    this.analyzerDecoder = new EkomilkStreamDecoder({
      profile: options.analyzerProfile ?? 'DOCUMENTED_KEY_VALUE_ASCII',
      checksumMode: 'AUTO_WHEN_PRESENT',
      stabilityRequiredCount: 2,
    });
    this.kam98Decoder = new EkomilkStreamDecoder({
      profile: 'KAM98_2A_CAPTURED_29_DIGIT_ASCII',
      checksumMode: 'NONE',
      framingMode: 'PARENTHESES',
      stabilityRequiredCount: 2,
    });

    this.bleTransport = createAndroidEsp32BleTransport(this.nativeTransport);
    this.esp32Bridge = new Esp32BridgeClientCoordinator(trustContext, this.bleTransport);
    this.keypadTracker = new EkomilkKeypadCommandTracker(() => this.emitChange());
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

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitChange(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // isolate UI listener failures
      }
    }
  }

  public syncTenantContext(params: {
    organizationId: string | null;
    centerId: string | null;
    registeredBridges?: Esp32RegisteredBridgeRecord[];
  }): void {
    const scopeChanged =
      this.activeOrganizationId !== params.organizationId ||
      this.activeCenterId !== params.centerId;
    this.activeOrganizationId = params.organizationId;
    this.activeCenterId = params.centerId;

    const prevTrustStatus = this.esp32Bridge.getDiagnostics().trustStatus;
    this.esp32Bridge.updateTrustContext({
      activeOrganizationId: params.organizationId,
      activeCenterId: params.centerId,
      ...(params.registeredBridges ? { registeredDevices: params.registeredBridges } : {}),
    });
    const nextTrustStatus = this.esp32Bridge.getDiagnostics().trustStatus;

    if (prevTrustStatus !== nextTrustStatus) {
      if (nextTrustStatus === 'VERIFIED_REGISTERED') {
        // Clear stale unregistered preview without promoting it to a trusted reading.
        this.latestDiagnosticPreview = null;
        this.bleError = null;
      } else if (
        nextTrustStatus === 'REVOKED_DEVICE' ||
        nextTrustStatus === 'UNREGISTERED_DEVICE' ||
        nextTrustStatus === 'ORGANIZATION_MISMATCH' ||
        nextTrustStatus === 'CENTER_MISMATCH'
      ) {
        this.latestAnalyzerFrame = null;
        this.latestDiagnosticPreview = null;
        this.kam98Decoder.reset();
        this.keypadTracker.cancelPending(
          'REJECTED',
          this.esp32Bridge.getDiagnostics().lastErrorDetail ?? 'Bridge trust state changed.'
        );
      }
    }

    if (scopeChanged) {
      this.clearAttemptReadings();
    } else {
      this.emitChange();
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleBoundedReconnect(): void {
    if (
      this.manualBleDisconnect ||
      !this.lastBleDeviceTarget ||
      this.autoReconnectAttemptCount >= this.maxAutoReconnectAttempts
    ) {
      return;
    }
    const snap = this.esp32Bridge.getDiagnostics();
    if (snap.connectionState === 'REVOKED' || snap.trustStatus === 'REVOKED_DEVICE') {
      return;
    }
    this.clearReconnectTimer();
    this.autoReconnectAttemptCount += 1;
    const delayMs = snap.nextReconnectDelayMs ?? 1000 * Math.pow(2, this.autoReconnectAttemptCount - 1);
    const target = this.lastBleDeviceTarget;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.manualBleDisconnect || this.isConnectingBle) return;
      const cur = this.esp32Bridge.getDiagnostics();
      if (cur.connectionState === 'CONNECTED' || cur.connectionState === 'REVOKED') return;
      void this.connectEkomilkBridge(target.deviceId, target.deviceName, {
        isAutoReconnect: true,
      }).catch(() => {
        if (this.autoReconnectAttemptCount < this.maxAutoReconnectAttempts) {
          this.scheduleBoundedReconnect();
        }
      });
    }, Math.max(250, Math.min(30000, delayMs)));
  }

  public async scanForEkomilkBridges(timeoutMs = 6000): Promise<Esp32BleDiscoveredDevice[]> {
    this.isScanningBle = true;
    this.bleError = null;
    this.emitChange();
    try {
      if (typeof this.nativeTransport.requestBlePermissions === 'function') {
        const perm = await this.nativeTransport.requestBlePermissions();
        if (!perm.granted) {
          throw new Error(
            perm.error || 'PERMISSION_DENIED: Bluetooth scan permission is required.'
          );
        }
      }
      const found = await this.esp32Bridge.scanForBridges(timeoutMs);
      this.discoveredBridges = found;
      return found;
    } catch (err: any) {
      this.bleError = err?.message || 'BLE scan failed.';
      throw err;
    } finally {
      this.isScanningBle = false;
      this.emitChange();
    }
  }

  public async connectEkomilkBridge(
    deviceId: string,
    deviceName?: string | null,
    options?: { isAutoReconnect?: boolean }
  ): Promise<void> {
    if (this.isConnectingBle) {
      throw new Error('BLE_CONNECT_IN_PROGRESS: A Bluetooth connection attempt is already active.');
    }
    this.clearReconnectTimer();
    this.manualBleDisconnect = false;
    if (!options?.isAutoReconnect) {
      this.autoReconnectAttemptCount = 0;
    }
    this.lastBleDeviceTarget = { deviceId, deviceName: deviceName ?? deviceId };
    this.isConnectingBle = true;
    this.bleError = null;
    this.activeBleDeviceName = deviceName ?? deviceId;
    this.kam98Decoder.reset();
    this.latestAnalyzerFrame = null;
    this.latestDiagnosticPreview = null;
    this.lastRejectedAnalyzerFrame = null;
    this.emitChange();

    try {
      if (typeof this.nativeTransport.requestBlePermissions === 'function') {
        const perm = await this.nativeTransport.requestBlePermissions();
        if (!perm.granted) {
          throw new Error(
            perm.error || 'PERMISSION_DENIED: Bluetooth connect permission is required.'
          );
        }
      }
      await this.esp32Bridge.connectToBridge(
        deviceId,
        (verified) => this.handleVerifiedBridgeEnvelope(verified),
        (rejected) => this.handleRejectedBridgeEnvelope(rejected),
        (reason) => {
          this.keypadTracker.cancelPending('DISCONNECTED', reason);
          this.kam98Decoder.reset();
          this.latestAnalyzerFrame = null;
          this.latestDiagnosticPreview = null;
          this.bleError = reason;
          this.emitChange();
          this.scheduleBoundedReconnect();
        }
      );
      this.autoReconnectAttemptCount = 0;
      this.bleError = null;
    } catch (err: any) {
      this.keypadTracker.cancelPending('DISCONNECTED', err?.message || 'BLE connection failed.');
      this.bleError = err?.message || 'Failed to connect to ESP32 BLE analyzer.';
      throw err;
    } finally {
      this.isConnectingBle = false;
      this.emitChange();
    }
  }

  public async reconnectEkomilkBridge(): Promise<void> {
    if (!this.lastBleDeviceTarget) {
      throw new Error('NO_PREVIOUS_BLE_DEVICE: Scan and select an ESP32 bridge first.');
    }
    await this.connectEkomilkBridge(
      this.lastBleDeviceTarget.deviceId,
      this.lastBleDeviceTarget.deviceName
    );
  }

  public async disconnectEkomilkBridge(): Promise<void> {
    this.manualBleDisconnect = true;
    this.clearReconnectTimer();
    this.autoReconnectAttemptCount = 0;
    this.keypadTracker.cancelPending('DISCONNECTED', 'BLE bridge disconnected.');
    try {
      await this.esp32Bridge.disconnect();
    } finally {
      this.activeBleDeviceName = null;
      this.kam98Decoder.reset();
      this.latestAnalyzerFrame = null;
      this.latestDiagnosticPreview = null;
      this.lastRejectedAnalyzerFrame = null;
      this.emitChange();
    }
  }

  public async sendEkomilkKeypadCommand(
    key: EkomilkKeypadKey,
    options?: { timeoutMs?: number; nowMs?: number }
  ): Promise<EkomilkKeypadCommandResult> {
    const snap = this.esp32Bridge.getDiagnostics();
    if (snap.connectionState === 'REVOKED' || snap.trustStatus === 'REVOKED_DEVICE') {
      return {
        ok: false,
        status: 'REJECTED',
        commandId: null,
        key,
        ackAtMs: null,
        error: 'Bridge device is revoked; keypad control blocked.',
      };
    }
    const targetDeviceId = snap.bridgeDeviceId ?? this.lastBleDeviceTarget?.deviceId ?? '';
    const isConnected = snap.connectionState === 'CONNECTED' && Boolean(targetDeviceId);
    return this.keypadTracker.execute({
      key,
      isConnected,
      timeoutMs: options?.timeoutMs,
      nowMs: options?.nowMs,
      writeCommand: (wireCommand) => this.bleTransport.sendCommand(targetDeviceId, wireCommand),
    });
  }

  public handleAppBackground(): void {
    this.clearReconnectTimer();
    this.keypadTracker.cancelPending(
      'DISCONNECTED',
      'Pending keypad command cleared because app moved to background.'
    );
  }

  private handleVerifiedBridgeEnvelope(result: Esp32BridgeVerificationResult): void {
    const env = result.envelope;
    if (!env) {
      this.emitChange();
      return;
    }
    // Strictly isolate KEY_ACK / KEY_ERR keypad diagnostics from milk readings.
    if (isKeypadDiagnosticEnvelope(env)) {
      this.keypadTracker.handleDiagnosticPayload(env.payload, Date.now());
      this.emitChange();
      return;
    }
    if (env.sourceHardware !== 'EKOMILK_RS232_MAX3232') {
      this.emitChange();
      return;
    }
    if (env.msgType !== 'RAW_SERIAL_FRAME' && env.msgType !== 'TELEMETRY_MEASUREMENT') {
      this.emitChange();
      return;
    }

    const decoded =
      env.msgType === 'RAW_SERIAL_FRAME'
        ? this.kam98Decoder.decodeExactPayload(env.payload, Date.now())
        : this.analyzerDecoder.push(`${env.payload}\n`, Date.now());

    if (decoded.frames.length > 0) {
      this.latestAnalyzerFrame = decoded.frames[decoded.frames.length - 1] ?? null;
      this.latestDiagnosticPreview = null;
      this.lastRejectedAnalyzerFrame = null;
    }
    if (decoded.rejected.length > 0) {
      this.lastRejectedAnalyzerFrame = decoded.rejected[decoded.rejected.length - 1] ?? null;
    }
    this.emitChange();
  }

  private handleRejectedBridgeEnvelope(result: Esp32BridgeVerificationResult): void {
    const env = result.envelope;
    this.bleError = result.rejectionReason;

    // Allow read-only diagnostic preview ONLY when CRC-16 passed and only registration is missing.
    // Revoked, CRC-failed, malformed, or wrong-tenant/center frames are NEVER previewed as live readings.
    if (
      env &&
      result.trustStatus === 'UNREGISTERED_DEVICE' &&
      env.sourceHardware === 'EKOMILK_RS232_MAX3232' &&
      env.msgType === 'RAW_SERIAL_FRAME'
    ) {
      const prevDiagSeq = this.lastDiagnosticSeqByDevice[env.bridgeDeviceId] ?? -1;
      if (env.sequence > prevDiagSeq) {
        this.lastDiagnosticSeqByDevice[env.bridgeDeviceId] = env.sequence;
        const decoded = this.kam98Decoder.decodeExactPayload(env.payload, Date.now());
        if (decoded.frames.length > 0) {
          const frame = decoded.frames[decoded.frames.length - 1]!;
          this.latestDiagnosticPreview = {
            bridgeDeviceId: env.bridgeDeviceId,
            firmwareVersion: env.firmwareVersion ?? null,
            trustStatus: result.trustStatus,
            rejectionReason: result.rejectionReason,
            frame,
            suitability: evaluateEkomilkMilkCollectionSuitability(frame),
            receivedAtMs: frame.receivedAtMs,
          };
        }
        if (decoded.rejected.length > 0) {
          this.lastRejectedAnalyzerFrame = decoded.rejected[decoded.rejected.length - 1] ?? null;
        }
      }
    } else if (
      result.trustStatus === 'REVOKED_DEVICE' ||
      result.trustStatus === 'ORGANIZATION_MISMATCH' ||
      result.trustStatus === 'CENTER_MISMATCH'
    ) {
      this.keypadTracker.cancelPending('REJECTED', result.rejectionReason ?? 'Trust boundary rejected device.');
      this.latestAnalyzerFrame = null;
      this.latestDiagnosticPreview = null;
    }

    this.emitChange();
  }

  /**
   * Convenience method for direct unit/integration testing of a verified bridge envelope payload.
   */
  public ingestVerifiedBridgeEnvelope(envelope: Esp32BridgeEnvelopeV1): {
    frames: EkomilkDecodedFrame[];
    rejected: EkomilkRejectedFrame[];
  } {
    const decoded = this.kam98Decoder.decodeExactPayload(envelope.payload, Date.now());
    if (decoded.frames.length > 0) {
      this.latestAnalyzerFrame = decoded.frames[decoded.frames.length - 1] ?? null;
      this.latestDiagnosticPreview = null;
    }
    if (decoded.rejected.length > 0) {
      this.lastRejectedAnalyzerFrame = decoded.rejected[decoded.rejected.length - 1] ?? null;
    }
    this.emitChange();
    return { frames: decoded.frames, rejected: decoded.rejected };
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
    this.emitChange();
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
    this.emitChange();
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
      this.emitChange();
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
    this.latestDiagnosticPreview = null;
    this.lastRejectedAnalyzerFrame = null;
    this.latestScaleReading = null;
    this.lastRejectedScaleFrame = null;
    this.latestRfidScan = null;
    this.kam98Decoder.reset();
    this.emitChange();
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
   * Returns the latest TRUSTED analyzer frame ONLY if it was received within `maxAgeMs`.
   * Unregistered or revoked diagnostic previews are NEVER returned here.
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
      capabilities: detectExpoHardwareCapabilities(this.nativeTransport),
      esp32: this.esp32Bridge.getDiagnostics(),
      keypad: this.keypadTracker.getState(),
      activeBleDeviceName: this.activeBleDeviceName,
      canReconnectBle: Boolean(this.lastBleDeviceTarget),
      discoveredBridges: [...this.discoveredBridges],
      isScanningBle: this.isScanningBle,
      isConnectingBle: this.isConnectingBle,
      bleError: this.bleError,
      latestAnalyzerFrame: this.latestAnalyzerFrame,
      latestAnalyzerSuitability: this.latestAnalyzerFrame
        ? evaluateEkomilkMilkCollectionSuitability(this.latestAnalyzerFrame)
        : null,
      latestDiagnosticPreview: this.latestDiagnosticPreview,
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
          protocolProfile:
            snap.latestAnalyzerFrame?.protocolProfile ?? 'KAM98_2A_CAPTURED_29_DIGIT_ASCII',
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
