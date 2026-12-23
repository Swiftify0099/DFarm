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

export interface Esp32GatewayDiagnostics {
  status: Esp32GatewayStatus
  deviceId: string | null
  bridgeDeviceId: string | null
  deviceName: string | null
  modelTarget: AnalyzerModelTarget
  firmwareVersion: string | null
  rssiDbm: number | null
  trustStatus: Esp32DeviceTrustStatus
  reconnectAttempts: number
  acceptedPackets: number
  rejectedPackets: number
  crcFailureCount: number
  lastRawFrameStatus: string | null
  lastError: string | null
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
  private status: Esp32GatewayStatus = 'DISCONNECTED'
  private trustStatus: Esp32DeviceTrustStatus = 'UNVERIFIED'
  private modelTarget: AnalyzerModelTarget = 'MILKANA_KAM98_2A'
  private bridgeDeviceId: string | null = null
  private firmwareVersion: string | null = null
  private rssiDbm: number | null = null
  private reconnectAttempts = 0
  private acceptedPackets = 0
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
      const reg = this.trustContext.registeredDevices.find(
        (d) => d.deviceId === this.bridgeDeviceId
      )
      if (reg?.revoked) {
        this.isRevoked = true
        this.status = 'REVOKED'
        this.trustStatus = 'REVOKED_DEVICE'
        this.lastError = `Bridge device ${this.bridgeDeviceId} has been revoked by the dairy registry.`
        this.keypadTracker.cancelPending('REJECTED', this.lastError)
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
      reconnectAttempts: this.reconnectAttempts,
      acceptedPackets: this.acceptedPackets,
      rejectedPackets: this.rejectedPackets,
      crcFailureCount: this.crcFailureCount,
      lastRawFrameStatus: this.lastRawFrameStatus,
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
    this.status = 'CONNECTING'
    this.lastError = null
    this.emitAll()

    try {
      this.device = await (navigator as any).bluetooth.requestDevice({
        filters: [{ services: [NUS_SERVICE_UUID] }],
        optionalServices: [NUS_SERVICE_UUID],
      })
      this.device.removeEventListener?.('gattserverdisconnected', this.handleDisconnect)
      this.device.addEventListener?.('gattserverdisconnected', this.handleDisconnect)
      await this.attachGattNotifications()
      this.reconnectAttempts = 0
      this.lastError = null
      this.status = 'CONNECTED'
      this.rxLineBuffer = ''
      this.kam98Decoder.reset()
      this.emitAll()
      return true
    } catch (err: any) {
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
    this.txChar = await service.getCharacteristic(NUS_TX_CHAR_UUID)
    try {
      this.rxChar = await service.getCharacteristic(NUS_RX_CHAR_UUID)
    } catch {
      // Allow read-only analyzer streaming on older peripherals lacking RX characteristic.
      this.rxChar = null
    }
    this.txChar.removeEventListener?.('characteristicvaluechanged', this.handleNotification)
    await this.txChar.startNotifications()
    this.txChar.addEventListener('characteristicvaluechanged', this.handleNotification)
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
    this.rxLineBuffer = ''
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
      if (this.manualDisconnect || this.isRevoked) return
      this.reconnectAttempts = attempt
      this.emitAll()
      await new Promise((r) => setTimeout(r, attempt * 1000))
      try {
        await this.attachGattNotifications()
        this.status = 'CONNECTED'
        this.lastError = null
        this.reconnectAttempts = 0
        this.emitAll()
        return
      } catch (err: any) {
        this.lastError = err?.message || 'BLE reconnect failed.'
      }
    }
    this.status = 'DISCONNECTED'
    this.emitAll()
  }

  private handleNotification = (event: any): void => {
    const view: DataView | undefined = event?.target?.value
    if (!view) return
    // Slice strictly by byteOffset/byteLength so pooled buffers never leak extra bytes.
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
    this.ingestChunk(bytes)
  }

  public ingestChunk(chunk: string | Uint8Array, nowMs: number = Date.now()): void {
    const textChunk =
      typeof chunk === 'string'
        ? chunk
        : new TextDecoder('utf-8', { fatal: false }).decode(chunk)

    this.rxLineBuffer += textChunk
    if (this.rxLineBuffer.length > 16384) {
      this.rxLineBuffer = ''
      this.rejectedPackets += 1
      this.lastRawFrameStatus = 'RX_BUFFER_OVERFLOW'
      this.lastError = 'BLE bridge buffer overflowed before newline delimiter.'
      this.emitAll()
      return
    }

    const lines = this.rxLineBuffer.split(/\r?\n/)
    this.rxLineBuffer = lines.pop() ?? ''

    for (const rawLine of lines) {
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
      this.handleVerificationResult(verification, nowMs)
    }
  }

  private handleVerificationResult(
    verification: Esp32BridgeVerificationResult,
    nowMs: number
  ): void {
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
      this.acceptedPackets += 1
      this.trustStatus = verification.trustStatus
      this.lastSequenceByDevice[env.bridgeDeviceId] = env.sequence
      this.lastError = null
      if (this.status !== 'REVOKED') {
        this.status = 'CONNECTED'
      }

      // Strictly isolate KEY_ACK / KEY_ERR keypad diagnostics from milk readings.
      if (isKeypadDiagnosticEnvelope(env)) {
        this.keypadTracker.handleDiagnosticPayload(env.payload, nowMs)
        this.emitAll()
        return
      }

      if (env.sourceHardware === 'EKOMILK_RS232_MAX3232' && env.msgType === 'RAW_SERIAL_FRAME') {
        const decoded = this.kam98Decoder.decodeExactPayload(env.payload, nowMs)
        if (decoded.frames.length > 0) {
          const frame = decoded.frames[decoded.frames.length - 1]!
          const suitability = evaluateEkomilkMilkCollectionSuitability(frame)
          this.latestFrame = frame
          this.latestSuitability = suitability
          this.diagnosticPreview = null
          this.lastRejectedFrameReason = null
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
          this.lastRawFrameStatus = rej.reasonCode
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
    }

    // Permit read-only diagnostic preview ONLY when CRC passed and only registration is missing.
    const env = verification.envelope
    if (
      env &&
      verification.trustStatus === 'UNREGISTERED_DEVICE' &&
      env.sourceHardware === 'EKOMILK_RS232_MAX3232' &&
      env.msgType === 'RAW_SERIAL_FRAME'
    ) {
      const prevDiagSeq = this.lastDiagnosticSeqByDevice[env.bridgeDeviceId] ?? -1
      if (env.sequence > prevDiagSeq) {
        this.lastDiagnosticSeqByDevice[env.bridgeDeviceId] = env.sequence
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
          this.lastRawFrameStatus = 'PREVIEW_UNREGISTERED_DEVICE'
        }
        if (decoded.rejected.length > 0) {
          const rej = decoded.rejected[decoded.rejected.length - 1]!
          this.lastRejectedFrameReason = `${rej.reasonCode}: ${rej.detail}`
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
    this.rxLineBuffer = ''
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
