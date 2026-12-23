import {
  ESP32_NORDIC_UART_PROFILE,
  EkomilkKeypadCommandTracker,
  createInitialKeypadState,
  isKeypadDiagnosticEnvelope,
  isValidKeypadBleCommand,
  verifyEsp32BridgeEnvelope,
  type EkomilkKeypadCommandResult,
  type EkomilkKeypadKey,
  type EkomilkKeypadStateSnapshot,
  type Esp32BridgeTrustContext,
} from '@dfarm/shared-types'

export type AdminBleConnectionState =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'REVOKED'
  | 'ERROR'

export interface AdminEkomilkBleSnapshot {
  isSupported: boolean
  isSecureContext: boolean
  connectionState: AdminBleConnectionState
  deviceName: string | null
  bridgeDeviceId: string | null
  firmwareVersion: string | null
  trustStatus: string
  rxReady: boolean
  lastError: string | null
  keypadState: EkomilkKeypadStateSnapshot
}

/**
 * Lightweight Web Bluetooth Nordic UART keypad controller for Dairy Admin Web.
 * Reuses @dfarm/shared-types CRC/replay/trust validation and EkomilkKeypadCommandTracker.
 * Strictly isolated from milk reading streams and never accepts non-keypad writes.
 */
export class AdminEkomilkBleClient {
  private device: any = null
  private txChar: any = null
  private rxChar: any = null
  private rxLineBuffer = ''
  private connectionState: AdminBleConnectionState = 'DISCONNECTED'
  private trustStatus = 'UNVERIFIED'
  private bridgeDeviceId: string | null = null
  private firmwareVersion: string | null = null
  private lastError: string | null = null
  private lastSeqByDevice: Record<string, number> = {}
  private trustContext: Esp32BridgeTrustContext = {
    activeOrganizationId: null,
    activeCenterId: null,
    registeredDevices: [],
    requireCrc: true,
    requirePairedRegistration: true,
  }
  private listeners = new Set<(snap: AdminEkomilkBleSnapshot) => void>()
  private tracker = new EkomilkKeypadCommandTracker(() => this.emit())

  public isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator && Boolean((navigator as any).bluetooth)
  }

  public isSecureContext(): boolean {
    return typeof window === 'undefined' ? true : Boolean(window.isSecureContext)
  }

  public updateTrustContext(next: Partial<Esp32BridgeTrustContext>): void {
    this.trustContext = { ...this.trustContext, ...next }
    if (this.bridgeDeviceId) {
      const reg = this.trustContext.registeredDevices.find((d) => d.deviceId === this.bridgeDeviceId)
      if (reg?.revoked) {
        this.connectionState = 'REVOKED'
        this.trustStatus = 'REVOKED_DEVICE'
        this.lastError = `Device ${this.bridgeDeviceId} has been revoked.`
        this.tracker.cancelPending('REJECTED', this.lastError)
      }
    }
    this.emit()
  }

  public getSnapshot(): AdminEkomilkBleSnapshot {
    return {
      isSupported: this.isSupported(),
      isSecureContext: this.isSecureContext(),
      connectionState: this.connectionState,
      deviceName: this.device?.name ?? null,
      bridgeDeviceId: this.bridgeDeviceId,
      firmwareVersion: this.firmwareVersion,
      trustStatus: this.trustStatus,
      rxReady: Boolean(this.rxChar),
      lastError: this.lastError,
      keypadState: this.tracker.getState() ?? createInitialKeypadState(),
    }
  }

  public subscribe(listener: (snap: AdminEkomilkBleSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(): void {
    const snap = this.getSnapshot()
    for (const fn of this.listeners) fn(snap)
  }

  public async connect(): Promise<boolean> {
    if (!this.isSecureContext()) {
      this.connectionState = 'ERROR'
      this.lastError = 'Web Bluetooth requires HTTPS or localhost.'
      this.emit()
      return false
    }
    if (!this.isSupported()) {
      this.connectionState = 'ERROR'
      this.lastError = 'Web Bluetooth API is not supported in this browser.'
      this.emit()
      return false
    }
    this.connectionState = 'CONNECTING'
    this.lastError = null
    this.emit()

    try {
      this.device = await (navigator as any).bluetooth.requestDevice({
        filters: [{ services: [ESP32_NORDIC_UART_PROFILE.serviceUuid] }],
        optionalServices: [ESP32_NORDIC_UART_PROFILE.serviceUuid],
      })
      this.device.removeEventListener?.('gattserverdisconnected', this.handleDisconnect)
      this.device.addEventListener?.('gattserverdisconnected', this.handleDisconnect)
      const server = await this.device.gatt.connect()
      const service = await server.getPrimaryService(ESP32_NORDIC_UART_PROFILE.serviceUuid)
      this.txChar = await service.getCharacteristic(ESP32_NORDIC_UART_PROFILE.txCharacteristicUuid)
      try {
        this.rxChar = await service.getCharacteristic(ESP32_NORDIC_UART_PROFILE.rxCharacteristicUuid)
      } catch {
        this.rxChar = null
      }
      this.txChar.removeEventListener?.('characteristicvaluechanged', this.handleNotification)
      await this.txChar.startNotifications()
      this.txChar.addEventListener('characteristicvaluechanged', this.handleNotification)
      this.connectionState = 'CONNECTED'
      this.rxLineBuffer = ''
      this.emit()
      return true
    } catch (err: any) {
      this.connectionState = 'ERROR'
      this.lastError = err?.message || 'Failed to connect ESP32 BLE bridge.'
      this.emit()
      return false
    }
  }

  private handleDisconnect = (): void => {
    this.rxLineBuffer = ''
    this.txChar = null
    this.rxChar = null
    this.connectionState = this.connectionState === 'REVOKED' ? 'REVOKED' : 'DISCONNECTED'
    this.tracker.cancelPending('DISCONNECTED', 'BLE connection dropped before ACK was received.')
    this.emit()
  }

  private handleNotification = (event: any): void => {
    const view: DataView | undefined = event?.target?.value
    if (!view) return
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
    this.rxLineBuffer += new TextDecoder('utf-8', { fatal: false }).decode(bytes)
    if (this.rxLineBuffer.length > 16384) {
      this.rxLineBuffer = ''
      return
    }
    const lines = this.rxLineBuffer.split(/\r?\n/)
    this.rxLineBuffer = lines.pop() ?? ''

    for (const rawLine of lines) {
      const trimmed = rawLine.trim()
      if (!trimmed) continue
      const result = verifyEsp32BridgeEnvelope(trimmed, {
        ...this.trustContext,
        lastAcceptedSequenceByDevice: this.lastSeqByDevice,
      })
      if (result.sanitizedDiagnostics.bridgeDeviceId) {
        this.bridgeDeviceId = result.sanitizedDiagnostics.bridgeDeviceId
      }
      if (result.sanitizedDiagnostics.firmwareVersion) {
        this.firmwareVersion = result.sanitizedDiagnostics.firmwareVersion
      }
      this.trustStatus = result.trustStatus
      if (result.trusted && result.envelope) {
        this.lastSeqByDevice[result.envelope.bridgeDeviceId] = result.envelope.sequence
        if (isKeypadDiagnosticEnvelope(result.envelope)) {
          this.tracker.handleDiagnosticPayload(result.envelope.payload, Date.now())
        }
      } else if (result.trustStatus === 'REVOKED_DEVICE') {
        this.connectionState = 'REVOKED'
        this.lastError = result.rejectionReason
        this.tracker.cancelPending('REJECTED', result.rejectionReason ?? 'Device revoked.')
      }
      this.emit()
    }
  }

  public async sendKeypadCommand(key: EkomilkKeypadKey): Promise<EkomilkKeypadCommandResult> {
    if (this.connectionState === 'REVOKED') {
      return {
        ok: false,
        status: 'REJECTED',
        commandId: null,
        key,
        ackAtMs: null,
        error: 'Device is revoked.',
      }
    }
    return this.tracker.execute({
      key,
      isConnected: this.connectionState === 'CONNECTED' && Boolean(this.rxChar),
      writeCommand: async (commandText) => {
        if (!isValidKeypadBleCommand(commandText)) {
          throw new Error('REJECTED: Only KEY|<id>|<key> commands are permitted.')
        }
        if (!this.rxChar) {
          throw new Error('DISCONNECTED: BLE NUS RX characteristic unavailable.')
        }
        const bytes = new TextEncoder().encode(commandText)
        if (typeof this.rxChar.writeValueWithResponse === 'function') {
          await this.rxChar.writeValueWithResponse(bytes)
        } else if (typeof this.rxChar.writeValue === 'function') {
          await this.rxChar.writeValue(bytes)
        } else if (typeof this.rxChar.writeValueWithoutResponse === 'function') {
          await this.rxChar.writeValueWithoutResponse(bytes)
        } else {
          throw new Error('UNSUPPORTED: Web Bluetooth write API unavailable.')
        }
      },
    })
  }

  public async disconnect(): Promise<void> {
    this.tracker.cancelPending('DISCONNECTED', 'Disconnected manually.')
    try {
      this.txChar?.removeEventListener?.('characteristicvaluechanged', this.handleNotification)
      this.device?.removeEventListener?.('gattserverdisconnected', this.handleDisconnect)
      if (this.device?.gatt?.connected) {
        this.device.gatt.disconnect()
      }
    } catch {
      // ignore cleanup error
    }
    this.txChar = null
    this.rxChar = null
    this.device = null
    this.rxLineBuffer = ''
    this.connectionState = 'DISCONNECTED'
    this.emit()
  }
}
