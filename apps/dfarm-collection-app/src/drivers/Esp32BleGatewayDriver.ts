// DFarm Collection App — ESP32 BLE GATT UART Gateway Driver
// Canonical pipeline:
//   EKOMILK KAM98-2A RS232 -> MAX3232 -> ESP32 UART (2400 8N1) -> BLE NUS
//   -> Esp32BridgeEnvelopeV1 -> CRC/sequence/registration verification
//   -> Shared EkomilkStreamDecoder (KAM98_2A_CAPTURED_29_DIGIT_ASCII)
import {
  type AnalyzerModelTarget,
  createRawCaptureRecord,
  type EkomilkCollectionSuitability,
  type EkomilkDecodedFrame,
  type EkomilkKeypadCommandResult,
  type EkomilkKeypadKey,
  type EkomilkKeypadStateSnapshot,
  EkomilkKeypadCommandTracker,
  EkomilkStreamDecoder,
  ESP32_NORDIC_UART_PROFILE,
  type Esp32BleDiscoveredDevice,
  type Esp32BleTransport,
  type Esp32BridgeTrustContext,
  type Esp32BridgeVerificationResult,
  type Esp32DeviceTrustStatus,
  evaluateEkomilkMilkCollectionSuitability,
  isKeypadDiagnosticEnvelope,
  isValidKeypadBleCommand,
  type RawSerialCaptureRecord,
  verifyEsp32BridgeEnvelope,
} from '@dfarm/shared-types'

export const NUS_SERVICE_UUID = ESP32_NORDIC_UART_PROFILE.serviceUuid
export const NUS_RX_CHAR_UUID = ESP32_NORDIC_UART_PROFILE.rxCharacteristicUuid
export const NUS_TX_CHAR_UUID = ESP32_NORDIC_UART_PROFILE.txCharacteristicUuid

export type Esp32GatewayStatus =
  | 'CONNECTED'
  | 'CONNECTING'
  | 'DISCONNECTED'
  | 'RECONNECTING'
  | 'REVOKED'
  | 'ERROR'

export interface Esp32DiagnosticPreview {
  bridgeDeviceId: string
  firmwareVersion: string | null
  trustStatus: Esp32DeviceTrustStatus
  rejectionReason: string | null
  frame: EkomilkDecodedFrame
  suitability: EkomilkCollectionSuitability
  receivedAtMs: number
}

export type Esp32DecoderStatus =
  | 'NONE'
  | 'AWAITING_FRAME'
  | 'DECODED_OK'
  | 'DIAGNOSTIC_ONLY_UNSUITABLE'
  | 'RAW_CAPTURE_UNDECODED'

export type Esp32PipelineStageCode =
  | 'DISCONNECTED'
  | 'BLE_NO_NOTIFICATIONS'
  | 'HEARTBEAT_ONLY_NO_RAW_FRAME'
  | 'INVALID_ENVELOPE_OR_CRC'
  | 'UNREGISTERED_RAW_PREVIEW'
  | 'RAW_CAPTURE_UNDECODED'
  | 'DIAGNOSTIC_WATER_OR_UNSUITABLE'
  | 'DECODED_NOT_APPLIED'
  | 'LIVE_APPLIED'

export interface Esp32PipelineDiagnosis {
  code: Esp32PipelineStageCode
  caseLabel: string
  summary: string
  action: string
  severity: 'ok' | 'info' | 'warning' | 'error'
}

export interface Esp32GatewayDiagnostics {
  status: Esp32GatewayStatus
  deviceId: string | null
  bridgeDeviceId: string | null
  deviceName: string | null
  modelTarget: AnalyzerModelTarget
  firmwareVersion: string | null
  rssiDbm: number | null
  trustStatus: Esp32DeviceTrustStatus
  notificationsSubscribed: boolean
  notificationEventCount: number
  receivedByteCount: number
  heartbeatCount: number
  rawSerialFrameCount: number
  invalidJsonCount: number
  lastReceivedAtMs: number | null
  lastHeartbeatAtMs: number | null
  lastAnalyzerFrameAtMs: number | null
  lastSequence: number
  reconnectAttempts: number
  acceptedPackets: number
  analyzerFramesReceived: number
  rejectedPackets: number
  crcFailureCount: number
  lastEnvelopeJson: string | null
  lastEnvelopeMsgType: string | null
  lastEnvelopeCrcValid: boolean | null
  lastDecoderStatus: Esp32DecoderStatus
  lastRawFrameStatus: string | null
  lastRawFramePayload: string | null
  lastError: string | null
}

const MAX_RX_BUFFER_BYTES = 16384

export function classifyEsp32PipelineStage(
  snap: Partial<Esp32GatewaySnapshot> | null | undefined,
  options?: { appliedToMeasurements?: boolean }
): Esp32PipelineDiagnosis {
  if (!snap || snap.status !== 'CONNECTED') {
    if (snap?.status === 'REVOKED' || snap?.trustStatus === 'REVOKED_DEVICE') {
      return {
        code: 'INVALID_ENVELOPE_OR_CRC',
        caseLabel: 'Trust Blocked',
        summary: 'ESP32 bridge device is revoked by the dairy registry.',
        action: 'Register and pair an authorized bridge before collecting milk.',
        severity: 'error',
      }
    }
    return {
      code: 'DISCONNECTED',
      caseLabel: 'Disconnected',
      summary: 'ESP32 BLE bridge (DDFarm-EKOMILK) is not connected.',
      action: 'Click Connect ESP32 BLE in Chrome over HTTPS and select DDFarm-EKOMILK.',
      severity: 'info',
    }
  }

  const events = snap.notificationEventCount ?? 0
  const bytes = snap.receivedByteCount ?? 0
  const hb = snap.heartbeatCount ?? 0
  const rawFrames = snap.rawSerialFrameCount ?? 0
  const accepted = snap.acceptedPackets ?? 0
  const decodedFrames = snap.analyzerFramesReceived ?? 0
  const crcErrors = snap.crcFailureCount ?? 0
  const invalidJson = snap.invalidJsonCount ?? 0

  if (
    events === 0 &&
    bytes === 0 &&
    accepted === 0 &&
    (snap.rejectedPackets ?? 0) === 0
  ) {
    return {
      code: 'BLE_NO_NOTIFICATIONS',
      caseLabel: 'Case 3 — No BLE Notifications',
      summary:
        snap.notificationsSubscribed === false
          ? 'BLE is connected, but TX notifications (6e400003) are not subscribed yet and 0 bytes arrived.'
          : 'BLE is connected, but 0 notification bytes have arrived on TX (6e400003).',
      action:
        'Verify TX Notify subscription (CCCD 0x2902) and confirm ESP32 Serial Monitor shows ble=CONNECTED and increasing sent count.',
      severity: 'warning',
    }
  }

  if (rawFrames === 0 && (crcErrors > 0 || invalidJson > 0)) {
    return {
      code: 'INVALID_ENVELOPE_OR_CRC',
      caseLabel: 'Envelope / CRC Error',
      summary: `Received BLE data with ${invalidJson} invalid JSON and ${crcErrors} CRC errors; no valid RAW_SERIAL_FRAME accepted.`,
      action: 'Inspect Last Envelope JSON below and confirm firmware uses Esp32BridgeEnvelopeV1 with CRC-16/CCITT-FALSE.',
      severity: 'error',
    }
  }

  if (rawFrames === 0 && (hb > 0 || accepted > 0)) {
    return {
      code: 'HEARTBEAT_ONLY_NO_RAW_FRAME',
      caseLabel: 'Cases 1–3 — Heartbeat Only (No Analyzer Frame)',
      summary: `BLE notifications work (${hb} HEARTBEAT), but 0 RAW_SERIAL_FRAME envelopes arrived.`,
      action: 'Compare USB Serial Monitor: bytes=0 → Case 1 (RS232/MAX3232/GPIO16 wiring); bytes>0 & valid=0 → Case 2 (frame format != "(" + 29 digits + ")"); valid>0 → Case 3 (BLE publish/CCCD).',
      severity: 'warning',
    }
  }

  if (snap.lastDecoderStatus === 'RAW_CAPTURE_UNDECODED') {
    return {
      code: 'RAW_CAPTURE_UNDECODED',
      caseLabel: 'Case 4 — RAW_CAPTURE_UNDECODED',
      summary: 'RAW_SERIAL_FRAME received verbatim, but the payload could not be decoded by the 29-digit KAM98-2A profile.',
      action: 'Inspect the exact raw payload below; do not populate fabricated values until the field mapping is verified.',
      severity: 'error',
    }
  }

  if (snap.trustStatus === 'UNREGISTERED_DEVICE' && snap.diagnosticPreview) {
    return {
      code: 'UNREGISTERED_RAW_PREVIEW',
      caseLabel: 'Case 4 — Unregistered Raw Preview',
      summary: `CRC-valid RAW_SERIAL_FRAME received from unregistered bridge ${snap.diagnosticPreview.bridgeDeviceId}.`,
      action: 'Register and pair this bridge in the dairy device registry before measurements can populate Milk Intake Reading.',
      severity: 'warning',
    }
  }

  if (snap.latestFrame && snap.latestSuitability && !snap.latestSuitability.suitableForCollection) {
    return {
      code: 'DIAGNOSTIC_WATER_OR_UNSUITABLE',
      caseLabel: 'Diagnostic Only (Water / Unsuitable)',
      summary: 'Decoded valid frame with measured values (including zero readings preserved), held out of normal milk collection.',
      action: 'Run a valid milk sample on the analyzer for live intake collection.',
      severity: 'warning',
    }
  }

  if (decodedFrames > 0 && snap.latestFrame && snap.trustStatus === 'VERIFIED_REGISTERED') {
    if (options?.appliedToMeasurements === false) {
      return {
        code: 'DECODED_NOT_APPLIED',
        caseLabel: 'Case 5 — Decoded, Not Applied to UI',
        summary: 'Verified analyzer frame decoded, but Milk Intake Reading has not updated to match it.',
        action: 'Check HardwareContext auto-apply state, frame freshness (<=60s), and active measurement configuration.',
        severity: 'warning',
      }
    }
    return {
      code: 'LIVE_APPLIED',
      caseLabel: 'Live Pipeline Active',
      summary: 'Verified EKOMILK RAW_SERIAL_FRAME decoded and linked to Milk Intake Reading.',
      action: 'Compare FAT, SNF, and CLR against the physical analyzer LCD.',
      severity: 'ok',
    }
  }

  return {
    code: 'INVALID_ENVELOPE_OR_CRC',
    caseLabel: 'Case 4 — Frame Blocked',
    summary: `RAW_SERIAL_FRAME received (${rawFrames}), but trust/decode status is ${snap.trustStatus || 'UNKNOWN'} (${snap.lastRawFrameStatus || 'NONE'}).`,
    action: 'Review CRC errors, replay sequence, org/center registration, and Last Envelope JSON below.',
    severity: 'warning',
  }
}

export interface Esp32GatewaySnapshot extends Esp32GatewayDiagnostics {
  isSupported: boolean
  isSecureContext: boolean
  unsupportedReason: string | null
  rxCharacteristicReady: boolean
  keypadState: EkomilkKeypadStateSnapshot
  latestFrame: EkomilkDecodedFrame | null
  latestSuitability: EkomilkCollectionSuitability | null
  diagnosticPreview: Esp32DiagnosticPreview | null
  lastRejectedFrameReason: string | null
}

export class Esp32BleGatewayDriver {
  private device: any = null
  private txChar: any = null
  private rxChar: any = null
  private rxLineBuffer = ''
  private utf8Decoder = new TextDecoder('utf-8', { fatal: false })
  private status: Esp32GatewayStatus = 'DISCONNECTED'
  private trustStatus: Esp32DeviceTrustStatus = 'UNVERIFIED'
  private notificationsSubscribed = false
  private notificationEventCount = 0
  private receivedByteCount = 0
  private heartbeatCount = 0
  private rawSerialFrameCount = 0
  private invalidJsonCount = 0
  private lastReceivedAtMs: number | null = null
  private modelTarget: AnalyzerModelTarget = 'MILKANA_KAM98_2A'
  private bridgeDeviceId: string | null = null
  private firmwareVersion: string | null = null
  private rssiDbm: number | null = null
  private lastHeartbeatAtMs: number | null = null
  private lastAnalyzerFrameAtMs: number | null = null
  private lastSequence = -1
  private lastEnvelopeJson: string | null = null
  private lastEnvelopeMsgType: string | null = null
  private lastEnvelopeCrcValid: boolean | null = null
  private lastDecoderStatus: Esp32DecoderStatus = 'NONE'
  private lastRawFramePayload: string | null = null
  private reconnectAttempts = 0
  private acceptedPackets = 0
  private analyzerFramesReceived = 0
  private rejectedPackets = 0
  private crcFailureCount = 0
  private lastRawFrameStatus: string | null = null
  private lastRejectedFrameReason: string | null = null
  private lastError: string | null = null
  private rawCaptures: RawSerialCaptureRecord[] = []
  private latestFrame: EkomilkDecodedFrame | null = null
  private latestSuitability: EkomilkCollectionSuitability | null = null
  private diagnosticPreview: Esp32DiagnosticPreview | null = null
  private lastSequenceByDevice: Record<string, number> = {}
  private lastDiagnosticSeqByDevice: Record<string, number> = {}
  private manualDisconnect = false
  private isRevoked = false
  private connectionGeneration = 0
  private resetRxBuffer(): void {
    this.rxLineBuffer = ''
    this.utf8Decoder = new TextDecoder('utf-8', { fatal: false })
  }

  private resetSessionDiagnostics(): void {
    this.notificationEventCount = 0
    this.receivedByteCount = 0
    this.heartbeatCount = 0
    this.rawSerialFrameCount = 0
    this.invalidJsonCount = 0
    this.lastReceivedAtMs = null
    this.acceptedPackets = 0
    this.analyzerFramesReceived = 0
    this.rejectedPackets = 0
    this.crcFailureCount = 0
    this.lastHeartbeatAtMs = null
    this.lastAnalyzerFrameAtMs = null
    this.lastSequence = -1
    this.lastEnvelopeJson = null
    this.lastEnvelopeMsgType = null
    this.lastEnvelopeCrcValid = null
    this.lastDecoderStatus = 'NONE'
    this.lastRawFramePayload = null
    this.lastRawFrameStatus = null
    this.lastRejectedFrameReason = null
  }

  private normalizeDeviceSeqKey(deviceId: string): string {
    const trimmed = deviceId.trim()
    return /^dfarm-esp32-/i.test(trimmed) ? trimmed.toUpperCase() : trimmed
  }
  private readonly keypadTracker = new EkomilkKeypadCommandTracker(() => {
    this.emitAll()
  })

  private trustContext: Esp32BridgeTrustContext = {
    activeOrganizationId: null,
    activeCenterId: null,
    registeredDevices: [],
    requireCrc: true,
    requirePairedRegistration: true,
  }

  private readonly kam98Decoder = new EkomilkStreamDecoder({
    profile: 'KAM98_2A_CAPTURED_29_DIGIT_ASCII',
    checksumMode: 'NONE',
    framingMode: 'PARENTHESES',
    stabilityRequiredCount: 2,
  })

  private readonly captureListeners = new Set<(capture: RawSerialCaptureRecord) => void>()
  private readonly statusListeners = new Set<(diag: Esp32GatewayDiagnostics) => void>()
  private readonly snapshotListeners = new Set<(snap: Esp32GatewaySnapshot) => void>()
  private readonly frameListeners = new Set<
    (event: {
      frame: EkomilkDecodedFrame
      suitability: EkomilkCollectionSuitability
      bridgeDeviceId: string
      firmwareVersion: string | null
    }) => void
  >()

  public isSecureContext(): boolean {
    if (typeof window === 'undefined') return true
    return Boolean(window.isSecureContext)
  }

  public isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator && Boolean((navigator as any).bluetooth)
  }

  public getUnsupportedReason(): string | null {
    if (!this.isSecureContext()) {
      return 'Web Bluetooth requires a secure HTTPS context (or localhost). Use Chrome/Edge over HTTPS, or continue with Web Serial / manual entry.'
    }
    if (!this.isSupported()) {
      return 'Web Bluetooth API is not supported in this browser/webview. Use Chrome or Edge on desktop/Android, or continue with Web Serial / manual entry.'
    }
    return null
  }

  public setModelTarget(modelTarget: AnalyzerModelTarget): void {
    this.modelTarget = modelTarget
    this.emitAll()
  }

  public updateTrustContext(next: Partial<Esp32BridgeTrustContext>): void {
    this.trustContext = { ...this.trustContext, ...next }
    if (this.bridgeDeviceId) {
      const targetId = this.bridgeDeviceId
      const targetIsEsp32 = /^dfarm-esp32-/i.test(targetId)
      const reg = this.trustContext.registeredDevices.find((d) => {
        const regId = d.deviceId.trim()
        if (targetIsEsp32 && /^dfarm-esp32-/i.test(regId)) {
          return regId.toUpperCase() === targetId.trim().toUpperCase()
        }
        return regId === targetId
      })
      if (reg?.revoked) {
        this.isRevoked = true
        this.status = 'REVOKED'
        this.trustStatus = 'REVOKED_DEVICE'
        this.lastError = `Bridge device ${this.bridgeDeviceId} has been revoked by the dairy registry.`
        this.keypadTracker.cancelPending('REJECTED', this.lastError)
        this.clearLatestFrame()
      } else if (
        reg &&
        reg.paired &&
        (!this.trustContext.activeOrganizationId ||
          reg.organizationId === this.trustContext.activeOrganizationId) &&
        (!this.trustContext.activeCenterId ||
          !reg.centerId ||
          reg.centerId === this.trustContext.activeCenterId)
      ) {
        // Re-check registry transitions cleanly (e.g. after clicking "Check Registry"),
        // without promoting an earlier untrusted preview frame into a trusted reading.
        if (
          this.trustStatus === 'UNREGISTERED_DEVICE' ||
          this.trustStatus === 'CENTER_MISMATCH' ||
          this.trustStatus === 'ORGANIZATION_MISMATCH' ||
          this.trustStatus === 'UNVERIFIED'
        ) {
          this.trustStatus = 'VERIFIED_REGISTERED'
          this.lastError = null
          this.diagnosticPreview = null
          this.lastRawFrameStatus = 'REGISTERED_AWAITING_FRESH_FRAME'
        }
      } else if (this.trustStatus === 'VERIFIED_REGISTERED' && !reg) {
        this.trustStatus = 'UNREGISTERED_DEVICE'
        this.clearLatestFrame()
      } else if (
        this.trustStatus === 'VERIFIED_REGISTERED' &&
        reg &&
        this.trustContext.activeOrganizationId &&
        reg.organizationId !== this.trustContext.activeOrganizationId
      ) {
        this.trustStatus = 'ORGANIZATION_MISMATCH'
        this.clearLatestFrame()
      } else if (
        this.trustStatus === 'VERIFIED_REGISTERED' &&
        reg &&
        this.trustContext.activeCenterId &&
        reg.centerId &&
        reg.centerId !== this.trustContext.activeCenterId
      ) {
        this.trustStatus = 'CENTER_MISMATCH'
        this.clearLatestFrame()
      }
    }
    this.emitAll()
  }

  public clearLatestFrame(): void {
    this.latestFrame = null
    this.latestSuitability = null
    this.diagnosticPreview = null
    this.lastRejectedFrameReason = null
    this.kam98Decoder.reset()
    this.emitAll()
  }

  public getDiagnostics(): Esp32GatewayDiagnostics {
    return {
      status: this.status,
      deviceId: this.device?.id ?? null,
      bridgeDeviceId: this.bridgeDeviceId,
      deviceName: this.device?.name ?? null,
      modelTarget: this.modelTarget,
      firmwareVersion: this.firmwareVersion,
      rssiDbm: this.rssiDbm,
      trustStatus: this.trustStatus,
      notificationsSubscribed: this.notificationsSubscribed,
      notificationEventCount: this.notificationEventCount,
      receivedByteCount: this.receivedByteCount,
      heartbeatCount: this.heartbeatCount,
      rawSerialFrameCount: this.rawSerialFrameCount,
      invalidJsonCount: this.invalidJsonCount,
      lastReceivedAtMs: this.lastReceivedAtMs,
      lastHeartbeatAtMs: this.lastHeartbeatAtMs,
      lastAnalyzerFrameAtMs: this.lastAnalyzerFrameAtMs,
      lastSequence: this.lastSequence,
      reconnectAttempts: this.reconnectAttempts,
      acceptedPackets: this.acceptedPackets,
      analyzerFramesReceived: this.analyzerFramesReceived,
      rejectedPackets: this.rejectedPackets,
      crcFailureCount: this.crcFailureCount,
      lastEnvelopeJson: this.lastEnvelopeJson,
      lastEnvelopeMsgType: this.lastEnvelopeMsgType,
      lastEnvelopeCrcValid: this.lastEnvelopeCrcValid,
      lastDecoderStatus: this.lastDecoderStatus,
      lastRawFrameStatus: this.lastRawFrameStatus,
      lastRawFramePayload: this.lastRawFramePayload,
      lastError: this.lastError,
    }
  }

  public getSnapshot(): Esp32GatewaySnapshot {
    return {
      ...this.getDiagnostics(),
      isSupported: this.isSupported(),
      isSecureContext: this.isSecureContext(),
      unsupportedReason: this.getUnsupportedReason(),
      rxCharacteristicReady: Boolean(this.rxChar),
      keypadState: this.keypadTracker.getState(),
      latestFrame: this.latestFrame,
      latestSuitability: this.latestSuitability,
      diagnosticPreview: this.diagnosticPreview,
      lastRejectedFrameReason: this.lastRejectedFrameReason,
    }
  }

  public getFreshFrame(maxAgeMs = 60_000, nowMs = Date.now()): EkomilkDecodedFrame | null {
    if (!this.latestFrame || this.trustStatus !== 'VERIFIED_REGISTERED') return null
    if (nowMs - this.latestFrame.receivedAtMs > maxAgeMs) return null
    return this.latestFrame
  }

  public getRawCaptures(): RawSerialCaptureRecord[] {
    return [...this.rawCaptures]
  }

  public clearRawCaptures(): void {
    this.rawCaptures = []
  }

  public async connect(): Promise<boolean> {
    const unsupported = this.getUnsupportedReason()
    if (unsupported) {
      this.lastError = unsupported
      this.status = 'ERROR'
      this.emitAll()
      return false
    }

    this.manualDisconnect = false
    this.isRevoked = false
    this.notificationsSubscribed = false
    this.connectionGeneration += 1
    const gen = this.connectionGeneration
    this.status = 'CONNECTING'
    this.lastError = null
    this.resetRxBuffer()
    this.resetSessionDiagnostics()
    this.lastDecoderStatus = 'AWAITING_FRAME'
    this.latestFrame = null
    this.latestSuitability = null
    this.diagnosticPreview = null
    this.kam98Decoder.reset()
    this.emitAll()

    try {
      this.device = await (navigator as any).bluetooth.requestDevice({
        filters: [{ services: [NUS_SERVICE_UUID] }],
        optionalServices: [NUS_SERVICE_UUID],
      })
      if (gen !== this.connectionGeneration) return false
      this.device.removeEventListener?.('gattserverdisconnected', this.handleDisconnect)
      this.device.addEventListener?.('gattserverdisconnected', this.handleDisconnect)
      await this.attachGattNotifications()
      if (gen !== this.connectionGeneration) return false
      this.reconnectAttempts = 0
      this.lastError = null
      this.status = 'CONNECTED'
      this.notificationsSubscribed = true
      this.emitAll()
      return true
    } catch (err: any) {
      this.notificationsSubscribed = false
      this.lastError = err?.message || 'Failed to pair ESP32 BLE GATT gateway.'
      this.status = 'ERROR'
      this.emitAll()
      return false
    }
  }

  private async attachGattNotifications(): Promise<void> {
    if (!this.device?.gatt) throw new Error('BLE GATT server unavailable on selected device.')
    const server = await this.device.gatt.connect()
    const service = await server.getPrimaryService(NUS_SERVICE_UUID)
    const txChar = await service.getCharacteristic(NUS_TX_CHAR_UUID)
    let rxChar: any = null
    try {
      rxChar = await service.getCharacteristic(NUS_RX_CHAR_UUID)
    } catch {
      // Allow read-only analyzer streaming on older peripherals lacking RX characteristic.
      rxChar = null
    }
    this.txChar = txChar
    this.rxChar = rxChar
    // Register notification listener BEFORE startNotifications() so initial HEARTBEAT/DIAGNOSTICS are never missed.
    txChar.removeEventListener?.('characteristicvaluechanged', this.handleNotification)
    txChar.addEventListener?.('characteristicvaluechanged', this.handleNotification)
    try {
      await txChar.startNotifications()
      this.notificationsSubscribed = true
    } catch (err) {
      txChar.removeEventListener?.('characteristicvaluechanged', this.handleNotification)
      this.txChar = null
      this.rxChar = null
      this.notificationsSubscribed = false
      throw err
    }
  }

  private async writeKeypadRxCommand(commandText: string): Promise<void> {
    if (!isValidKeypadBleCommand(commandText)) {
      throw new Error(
        'REJECTED: Only documented KEY|<commandId>|<MODE|UP|DOWN|OK> keypad commands may be written to BLE NUS RX.'
      )
    }
    if (!this.rxChar) {
      throw new Error('DISCONNECTED: BLE NUS RX characteristic (6e400002) is unavailable.')
    }
    const bytes = new TextEncoder().encode(commandText)
    if (typeof this.rxChar.writeValueWithResponse === 'function') {
      await this.rxChar.writeValueWithResponse(bytes)
    } else if (typeof this.rxChar.writeValue === 'function') {
      await this.rxChar.writeValue(bytes)
    } else if (typeof this.rxChar.writeValueWithoutResponse === 'function') {
      await this.rxChar.writeValueWithoutResponse(bytes)
    } else {
      throw new Error('UNSUPPORTED: Web Bluetooth characteristic lacks a supported write API.')
    }
  }

  public async sendKeypadCommand(
    key: EkomilkKeypadKey,
    options?: { timeoutMs?: number; nowMs?: number }
  ): Promise<EkomilkKeypadCommandResult> {
    const isConnected = this.status === 'CONNECTED' && Boolean(this.rxChar) && !this.isRevoked
    if (this.status === 'REVOKED' || this.isRevoked) {
      return {
        ok: false,
        status: 'REJECTED',
        commandId: null,
        key,
        ackAtMs: null,
        error: 'Bridge device is revoked; keypad control blocked.',
      }
    }
    if (this.status === 'CONNECTED' && !this.rxChar) {
      return {
        ok: false,
        status: 'DISCONNECTED',
        commandId: null,
        key,
        ackAtMs: null,
        error: 'Connected BLE peripheral does not expose writable NUS RX characteristic (6e400002).',
      }
    }
    return this.keypadTracker.execute({
      key,
      isConnected,
      timeoutMs: options?.timeoutMs,
      nowMs: options?.nowMs,
      writeCommand: (wireCmd) => this.writeKeypadRxCommand(wireCmd),
    })
  }

  public cancelPendingKeypadCommand(reason = 'Keypad command cancelled.'): void {
    this.keypadTracker.cancelPending('DISCONNECTED', reason)
  }

  private handleDisconnect = async (): Promise<void> => {
    const gen = this.connectionGeneration
    const disconnectedDevice = this.device
    this.resetRxBuffer()
    this.notificationsSubscribed = false
    this.rxChar = null
    this.txChar = null
    this.keypadTracker.cancelPending('DISCONNECTED', 'BLE GATT disconnected before keypad ACK was received.')
    this.clearLatestFrame()
    if (this.manualDisconnect || this.isRevoked || this.status === 'REVOKED') {
      if (!this.isRevoked && this.status !== 'REVOKED') {
        this.status = 'DISCONNECTED'
      }
      this.emitAll()
      return
    }
    this.status = 'RECONNECTING'
    this.emitAll()
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      if (
        this.manualDisconnect ||
        this.isRevoked ||
        gen !== this.connectionGeneration ||
        this.device !== disconnectedDevice
      ) {
        return
      }
      this.reconnectAttempts = attempt
      this.emitAll()
      await new Promise((r) => setTimeout(r, attempt * 1000))
      if (
        this.manualDisconnect ||
        this.isRevoked ||
        gen !== this.connectionGeneration ||
        this.device !== disconnectedDevice
      ) {
        return
      }
      try {
        await this.attachGattNotifications()
        if (gen !== this.connectionGeneration || this.device !== disconnectedDevice) {
          return
        }
        this.status = 'CONNECTED'
        this.notificationsSubscribed = true
        this.lastError = null
        this.reconnectAttempts = 0
        this.emitAll()
        return
      } catch (err: any) {
        this.lastError = err?.message || 'BLE reconnect failed.'
      }
    }
    if (gen === this.connectionGeneration) {
      this.status = 'DISCONNECTED'
      this.emitAll()
    }
  }

  private handleNotification = (event: any): void => {
    if (this.txChar && event?.target && event.target !== this.txChar) return
    const view: DataView | undefined = event?.target?.value
    if (!view) return
    // Slice strictly by byteOffset/byteLength so pooled buffers never leak extra bytes.
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
    this.notificationEventCount += 1
    this.ingestChunk(bytes)
  }

  public ingestChunk(chunk: string | Uint8Array, nowMs: number = Date.now()): void {
    const chunkByteLength =
      typeof chunk === 'string'
        ? new TextEncoder().encode(chunk).byteLength
        : chunk.byteLength
    this.receivedByteCount += chunkByteLength
    this.lastReceivedAtMs = nowMs

    const textChunk =
      typeof chunk === 'string'
        ? chunk
        : this.utf8Decoder.decode(chunk, { stream: true })

    const combined = this.rxLineBuffer + textChunk
    const hasNewline = combined.includes('\n') || combined.includes('\r')
    if (!hasNewline && combined.length > MAX_RX_BUFFER_BYTES) {
      this.resetRxBuffer()
      this.rejectedPackets += 1
      this.lastRawFrameStatus = 'RX_BUFFER_OVERFLOW'
      this.lastError = 'BLE bridge buffer overflowed before newline delimiter.'
      this.emitAll()
      return
    }

    const lines = combined.split(/\r?\n/)
    const trailingRemainder = lines.pop() ?? ''
    if (trailingRemainder.length > MAX_RX_BUFFER_BYTES) {
      this.resetRxBuffer()
      this.rejectedPackets += 1
      this.lastRawFrameStatus = 'RX_BUFFER_OVERFLOW'
      this.lastError = 'BLE bridge trailing buffer overflowed before newline delimiter.'
    } else {
      this.rxLineBuffer = trailingRemainder
    }

    for (const rawLine of lines) {
      if (rawLine.length > MAX_RX_BUFFER_BYTES) {
        this.rejectedPackets += 1
        this.lastRawFrameStatus = 'RX_BUFFER_OVERFLOW'
        this.lastError = 'BLE bridge envelope exceeded maximum safe size before parsing.'
        this.emitAll()
        continue
      }

      const trimmed = rawLine.trim()
      if (!trimmed) continue

      const capture = createRawCaptureRecord({
        deviceType: 'ESP32_BLE',
        modelTarget: this.modelTarget,
        rawAscii: trimmed,
        protocolSettings: {
          baudRate: 2400,
          dataBits: 8,
          stopBits: 1,
          parity: 'none',
          configurationSource: 'MODEL_PROFILE',
        },
        verifiedOnPhysicalHardware: false,
      })
      this.rawCaptures = [capture, ...this.rawCaptures].slice(0, 100)
      for (const listener of this.captureListeners) listener(capture)

      const verification = verifyEsp32BridgeEnvelope(trimmed, {
        ...this.trustContext,
        lastAcceptedSequenceByDevice: this.lastSequenceByDevice,
      })
      this.handleVerificationResult(verification, nowMs, trimmed)
    }

    if (lines.length === 0) {
      // Emit progress for partial BLE notification chunks so byte/event counters stay live.
      this.emitAll()
    }
  }

  private handleVerificationResult(
    verification: Esp32BridgeVerificationResult,
    nowMs: number,
    rawLine?: string
  ): void {
    this.lastReceivedAtMs = nowMs
    if (rawLine !== undefined) {
      this.lastEnvelopeJson = rawLine
    }
    this.lastEnvelopeMsgType = verification.envelope?.msgType ?? null

    if (verification.sanitizedDiagnostics.bridgeDeviceId) {
      this.bridgeDeviceId = verification.sanitizedDiagnostics.bridgeDeviceId
    }
    if (verification.sanitizedDiagnostics.firmwareVersion) {
      this.firmwareVersion = verification.sanitizedDiagnostics.firmwareVersion
    }
    if (verification.sanitizedDiagnostics.rssiDbm !== null) {
      this.rssiDbm = verification.sanitizedDiagnostics.rssiDbm
    }

    if (verification.trusted && verification.envelope) {
      const env = verification.envelope
      const seqKey = this.normalizeDeviceSeqKey(env.bridgeDeviceId)
      this.acceptedPackets += 1
      this.lastEnvelopeCrcValid = true
      this.trustStatus = verification.trustStatus
      this.lastSequenceByDevice[seqKey] = env.sequence
      this.lastSequence = env.sequence
      this.lastError = null
      if (this.status !== 'REVOKED') {
        this.status = 'CONNECTED'
      }

      if (env.msgType === 'HEARTBEAT') {
        this.heartbeatCount += 1
        this.lastHeartbeatAtMs = nowMs
        this.emitAll()
        return
      }

      // Strictly isolate KEY_ACK / KEY_ERR keypad diagnostics from milk readings.
      if (isKeypadDiagnosticEnvelope(env)) {
        this.keypadTracker.handleDiagnosticPayload(env.payload, nowMs)
        this.emitAll()
        return
      }

      if (env.sourceHardware === 'EKOMILK_RS232_MAX3232' && env.msgType === 'RAW_SERIAL_FRAME') {
        this.rawSerialFrameCount += 1
        this.lastAnalyzerFrameAtMs = nowMs
        this.lastRawFramePayload = env.payload
        const decoded = this.kam98Decoder.decodeExactPayload(env.payload, nowMs)
        if (decoded.frames.length > 0) {
          const frame = decoded.frames[decoded.frames.length - 1]!
          const suitability = evaluateEkomilkMilkCollectionSuitability(frame)
          this.analyzerFramesReceived += 1
          this.latestFrame = frame
          this.latestSuitability = suitability
          this.diagnosticPreview = null
          this.lastRejectedFrameReason = null
          this.lastDecoderStatus = suitability.suitableForCollection
            ? 'DECODED_OK'
            : 'DIAGNOSTIC_ONLY_UNSUITABLE'
          this.lastRawFrameStatus = suitability.suitableForCollection
            ? 'DECODED_OK'
            : 'DIAGNOSTIC_ONLY_UNSUITABLE'
          for (const listener of this.frameListeners) {
            listener({
              frame,
              suitability,
              bridgeDeviceId: env.bridgeDeviceId,
              firmwareVersion: env.firmwareVersion ?? null,
            })
          }
        }
        if (decoded.rejected.length > 0) {
          const rej = decoded.rejected[decoded.rejected.length - 1]!
          this.lastRejectedFrameReason = `${rej.reasonCode}: ${rej.detail}`
          this.lastDecoderStatus = 'RAW_CAPTURE_UNDECODED'
          this.lastRawFrameStatus = 'RAW_CAPTURE_UNDECODED'
        }
      }
      this.emitAll()
      return
    }

    this.rejectedPackets += 1
    this.trustStatus = verification.trustStatus
    this.lastError = verification.rejectionReason
    this.lastRawFrameStatus = verification.trustStatus
    if (verification.trustStatus === 'CRC_FAILED') {
      this.crcFailureCount += 1
      this.lastEnvelopeCrcValid = false
    } else if (
      verification.trustStatus === 'MALFORMED_ENVELOPE' &&
      verification.rejectionReason === 'Bridge message is not valid JSON.'
    ) {
      this.invalidJsonCount += 1
      this.lastEnvelopeCrcValid = null
    } else if (verification.envelope) {
      this.lastEnvelopeCrcValid = true
    } else {
      this.lastEnvelopeCrcValid = null
    }

    // Permit read-only diagnostic preview ONLY when CRC passed and only registration is missing.
    const env = verification.envelope
    if (
      env &&
      verification.trustStatus === 'UNREGISTERED_DEVICE' &&
      env.sourceHardware === 'EKOMILK_RS232_MAX3232'
    ) {
      if (env.msgType === 'HEARTBEAT') {
        this.heartbeatCount += 1
        this.lastHeartbeatAtMs = nowMs
      } else if (env.msgType === 'RAW_SERIAL_FRAME') {
        this.rawSerialFrameCount += 1
        this.lastAnalyzerFrameAtMs = nowMs
        this.lastRawFramePayload = env.payload
        const diagSeqKey = this.normalizeDeviceSeqKey(env.bridgeDeviceId)
        const prevDiagSeq = this.lastDiagnosticSeqByDevice[diagSeqKey] ?? -1
        if (env.sequence > prevDiagSeq) {
          this.lastDiagnosticSeqByDevice[diagSeqKey] = env.sequence
          const decoded = this.kam98Decoder.decodeExactPayload(env.payload, nowMs)
          if (decoded.frames.length > 0) {
            const frame = decoded.frames[decoded.frames.length - 1]!
            const suitability = evaluateEkomilkMilkCollectionSuitability(frame)
            this.diagnosticPreview = {
              bridgeDeviceId: env.bridgeDeviceId,
              firmwareVersion: env.firmwareVersion ?? null,
              trustStatus: verification.trustStatus,
              rejectionReason: verification.rejectionReason,
              frame,
              suitability,
              receivedAtMs: frame.receivedAtMs,
            }
            this.lastDecoderStatus = suitability.suitableForCollection
              ? 'DECODED_OK'
              : 'DIAGNOSTIC_ONLY_UNSUITABLE'
            this.lastRawFrameStatus = 'PREVIEW_UNREGISTERED_DEVICE'
          }
          if (decoded.rejected.length > 0) {
            const rej = decoded.rejected[decoded.rejected.length - 1]!
            this.lastRejectedFrameReason = `${rej.reasonCode}: ${rej.detail}`
            this.lastDecoderStatus = 'RAW_CAPTURE_UNDECODED'
            this.lastRawFrameStatus = 'RAW_CAPTURE_UNDECODED'
          }
        }
      }
    } else if (
      verification.trustStatus === 'REVOKED_DEVICE' ||
      verification.trustStatus === 'ORGANIZATION_MISMATCH' ||
      verification.trustStatus === 'CENTER_MISMATCH'
    ) {
      this.latestFrame = null
      this.latestSuitability = null
      this.diagnosticPreview = null
      this.keypadTracker.cancelPending('REJECTED', verification.rejectionReason ?? 'Trust boundary rejected device.')
      if (verification.trustStatus === 'REVOKED_DEVICE') {
        this.isRevoked = true
        this.status = 'REVOKED'
      }
    }

    this.emitAll()
  }

  public async disconnect(): Promise<void> {
    this.manualDisconnect = true
    this.connectionGeneration += 1
    this.resetRxBuffer()
    this.notificationsSubscribed = false
    this.keypadTracker.cancelPending('DISCONNECTED', 'BLE disconnected manually.')
    try {
      this.txChar?.removeEventListener?.('characteristicvaluechanged', this.handleNotification)
      this.device?.removeEventListener?.('gattserverdisconnected', this.handleDisconnect)
      if (this.device?.gatt?.connected) {
        this.device.gatt.disconnect()
      }
    } catch {
      // ignore disconnect cleanup errors
    }
    this.txChar = null
    this.rxChar = null
    this.device = null
    this.isRevoked = false
    this.status = 'DISCONNECTED'
    this.resetSessionDiagnostics()
    this.bridgeDeviceId = null
    this.firmwareVersion = null
    this.rssiDbm = null
    this.clearLatestFrame()
  }

  public onDecodedFrame(
    fn: (event: {
      frame: EkomilkDecodedFrame
      suitability: EkomilkCollectionSuitability
      bridgeDeviceId: string
      firmwareVersion: string | null
    }) => void
  ): () => void {
    this.frameListeners.add(fn)
    return () => this.frameListeners.delete(fn)
  }

  public onRawCapture(fn: (capture: RawSerialCaptureRecord) => void): () => void {
    this.captureListeners.add(fn)
    return () => this.captureListeners.delete(fn)
  }

  public onStatus(fn: (diag: Esp32GatewayDiagnostics) => void): () => void {
    this.statusListeners.add(fn)
    return () => this.statusListeners.delete(fn)
  }

  public onSnapshot(fn: (snap: Esp32GatewaySnapshot) => void): () => void {
    this.snapshotListeners.add(fn)
    return () => this.snapshotListeners.delete(fn)
  }

  private emitAll(): void {
    const diag = this.getDiagnostics()
    const snap = this.getSnapshot()
    for (const listener of this.statusListeners) listener(diag)
    for (const listener of this.snapshotListeners) listener(snap)
  }
}

export const esp32BleGatewayDriver = new Esp32BleGatewayDriver()

/**
 * Shared `Esp32BleTransport` adapter for Chrome Web Bluetooth (Desktop & Mobile Chrome).
 * Uses the exact same Nordic UART Service UUIDs, DataView byteOffset/byteLength slicing,
 * listener-before-startNotifications ordering, and strict keypad command guardrails
 * as the Android native transport adapter.
 */
export function createWebBluetoothEsp32Transport(options?: {
  bluetooth?: any
}): Esp32BleTransport {
  let activeDevice: any = null
  let activeTxChar: any = null
  let activeRxChar: any = null
  let activeNotifyListener: ((ev: any) => void) | null = null
  let activeDisconnectListener: (() => void) | null = null

  const getBt = () =>
    options?.bluetooth !== undefined
      ? options.bluetooth
      : typeof navigator !== 'undefined'
        ? (navigator as any).bluetooth
        : null

  const cleanupListeners = () => {
    try {
      if (activeTxChar && activeNotifyListener) {
        activeTxChar.removeEventListener?.('characteristicvaluechanged', activeNotifyListener)
      }
      if (activeDevice && activeDisconnectListener) {
        activeDevice.removeEventListener?.('gattserverdisconnected', activeDisconnectListener)
      }
    } catch {
      // ignore listener removal failures
    }
    activeNotifyListener = null
    activeDisconnectListener = null
  }

  return {
    async scanForBridges(): Promise<Esp32BleDiscoveredDevice[]> {
      const bt = getBt()
      if (!bt || typeof bt.requestDevice !== 'function') {
        throw new Error('WEB_BLUETOOTH_UNSUPPORTED: Web Bluetooth API is unavailable in this browser.')
      }
      if (typeof window !== 'undefined' && !window.isSecureContext) {
        throw new Error('WEB_BLUETOOTH_INSECURE_CONTEXT: Web Bluetooth requires HTTPS or localhost.')
      }
      const device = await bt.requestDevice({
        filters: [{ services: [NUS_SERVICE_UUID] }],
        optionalServices: [NUS_SERVICE_UUID],
      })
      activeDevice = device
      return [
        {
          deviceId: String(device.id || 'web-ble-device'),
          name: device.name ?? null,
          rssiDbm: null,
          serviceUuids: [NUS_SERVICE_UUID],
        },
      ]
    },

    async connect(deviceId: string): Promise<void> {
      if (!activeDevice || (activeDevice.id && String(activeDevice.id) !== deviceId)) {
        await this.scanForBridges()
      }
      if (!activeDevice?.gatt) {
        throw new Error('BLE_GATT_UNAVAILABLE: Selected Web Bluetooth device has no GATT server.')
      }
      const server = await activeDevice.gatt.connect()
      const service = await server.getPrimaryService(NUS_SERVICE_UUID)
      const txChar = await service.getCharacteristic(NUS_TX_CHAR_UUID)
      let rxChar: any = null
      try {
        rxChar = await service.getCharacteristic(NUS_RX_CHAR_UUID)
      } catch {
        rxChar = null
      }
      activeTxChar = txChar
      activeRxChar = rxChar

      // Attach listener BEFORE enabling notifications so initial HEARTBEAT/DIAGNOSTICS are not dropped.
      if (activeNotifyListener) {
        txChar.removeEventListener?.('characteristicvaluechanged', activeNotifyListener)
        txChar.addEventListener?.('characteristicvaluechanged', activeNotifyListener)
      }
      if (activeDisconnectListener) {
        activeDevice.removeEventListener?.('gattserverdisconnected', activeDisconnectListener)
        activeDevice.addEventListener?.('gattserverdisconnected', activeDisconnectListener)
      }
      try {
        await txChar.startNotifications()
      } catch (err) {
        if (activeNotifyListener) {
          txChar.removeEventListener?.('characteristicvaluechanged', activeNotifyListener)
        }
        activeTxChar = null
        activeRxChar = null
        throw err
      }
    },

    async disconnect(): Promise<void> {
      cleanupListeners()
      try {
        if (activeDevice?.gatt?.connected) {
          activeDevice.gatt.disconnect()
        }
      } catch {
        // ignore disconnect cleanup error
      }
      activeTxChar = null
      activeRxChar = null
      activeDevice = null
    },

    async sendCommand(_deviceId: string, commandText: string): Promise<void> {
      if (!isValidKeypadBleCommand(commandText)) {
        throw new Error(
          'BLE_READ_ONLY_ANALYZER_UART: Only documented KEY|<commandId>|<MODE|UP|DOWN|OK> keypad commands may be sent over BLE RX.'
        )
      }
      if (!activeRxChar) {
        throw new Error('DISCONNECTED: BLE NUS RX characteristic (6e400002) is unavailable.')
      }
      const bytes = new TextEncoder().encode(commandText)
      if (typeof activeRxChar.writeValueWithResponse === 'function') {
        await activeRxChar.writeValueWithResponse(bytes)
      } else if (typeof activeRxChar.writeValue === 'function') {
        await activeRxChar.writeValue(bytes)
      } else if (typeof activeRxChar.writeValueWithoutResponse === 'function') {
        await activeRxChar.writeValueWithoutResponse(bytes)
      } else {
        throw new Error('UNSUPPORTED: Web Bluetooth characteristic lacks a supported write API.')
      }
    },

    subscribeNotifications(
      _deviceId: string,
      onChunk: (chunk: Uint8Array | string) => void,
      onDisconnect?: (reason?: string) => void
    ): () => void {
      cleanupListeners()
      let released = false
      const notifyHandler = (event: any) => {
        if (released) return
        const view: DataView | undefined = event?.target?.value
        if (!view) return
        const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
        onChunk(bytes)
      }
      const disconnectHandler = () => {
        if (released) return
        onDisconnect?.('Web Bluetooth GATT disconnected')
      }
      activeNotifyListener = notifyHandler
      activeDisconnectListener = disconnectHandler
      if (activeTxChar) {
        activeTxChar.addEventListener?.('characteristicvaluechanged', notifyHandler)
      }
      if (activeDevice) {
        activeDevice.addEventListener?.('gattserverdisconnected', disconnectHandler)
      }
      return () => {
        released = true
        cleanupListeners()
      }
    },
  }
}
