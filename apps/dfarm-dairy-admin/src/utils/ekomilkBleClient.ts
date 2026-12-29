import {
  ESP32_NORDIC_UART_PROFILE,
  EkomilkKeypadCommandTracker,
  chunkCalibrationTicketCommand,
  computeCrc16Ccitt,
  createInitialKeypadState,
  isAllowedCalibrationBleCommand,
  isCalibrationDiagnosticEnvelope,
  isKeypadDiagnosticEnvelope,
  isValidKeypadBleCommand,
  parseCalDonePayload,
  parseCalErrPayload,
  parseCalNoncePayload,
  parseCalStagePayload,
  verifyEsp32BridgeEnvelope,
  type EkomilkCalDoneEvent,
  type EkomilkCalErrEvent,
  type EkomilkCalNonceResponse,
  type EkomilkCalStageEvent,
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

export interface CalibrationTicketExecutionCallbacks {
  onStage?: (ev: EkomilkCalStageEvent) => void
  onDone?: (ev: EkomilkCalDoneEvent) => void
  onError?: (ev: EkomilkCalErrEvent) => void
}

/**
 * Web Bluetooth Nordic UART client for Dairy Admin EKOMILK Calibration & Diagnostics.
 *
 * Security boundaries:
 * - Reuses @dfarm/shared-types CRC-16/CCITT-FALSE, replay, and trust validation.
 * - Supports chunked, encrypted execution-ticket transfer (`CAL_NONCE`, `CAL_BEGIN`,
 *   `CAL_DATA`, `CAL_COMMIT`, `CAL_ABORT`) without ever handling plaintext passcodes.
 * - Keeps manual `KEY|<id>|<key>` strictly isolated for optional Diagnostics/Expert use.
 * - Never writes raw milk frames or unvalidated bytes to the ESP32 bridge.
 */
export class AdminEkomilkBleClient {
  private device: any = null
  private txChar: any = null
  private rxChar: any = null
  private rxLineBuffer = ''
  private utf8Decoder = new TextDecoder('utf-8', { fatal: false })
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

  private pendingNonce: {
    resolve: (res: EkomilkCalNonceResponse) => void
    reject: (err: Error) => void
    timer: ReturnType<typeof setTimeout>
  } | null = null

  private activeTicket: {
    ticketSeq: number
    callbacks: CalibrationTicketExecutionCallbacks
    resolve: (ev: EkomilkCalDoneEvent) => void
    reject: (err: Error & { stage?: string; code?: string }) => void
    timer: ReturnType<typeof setTimeout>
  } | null = null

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
        this.failPendingCalibration('REVOKED_DEVICE', this.lastError)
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

  private async writeRxText(text: string): Promise<void> {
    if (!this.rxChar) {
      throw new Error('DISCONNECTED: BLE NUS RX characteristic unavailable.')
    }
    const bytes = new TextEncoder().encode(text)
    if (typeof this.rxChar.writeValueWithResponse === 'function') {
      await this.rxChar.writeValueWithResponse(bytes)
    } else if (typeof this.rxChar.writeValue === 'function') {
      await this.rxChar.writeValue(bytes)
    } else if (typeof this.rxChar.writeValueWithoutResponse === 'function') {
      await this.rxChar.writeValueWithoutResponse(bytes)
    } else {
      throw new Error('UNSUPPORTED: Web Bluetooth write API unavailable.')
    }
  }

  private clearPendingNonce(): void {
    if (this.pendingNonce) {
      clearTimeout(this.pendingNonce.timer)
      this.pendingNonce = null
    }
  }

  private isTicketActive(ticketSeq: number): boolean {
    return this.activeTicket !== null && this.activeTicket.ticketSeq === ticketSeq
  }

  private failPendingCalibration(code: string, message: string, stage?: string): void {
    if (this.pendingNonce) {
      const p = this.pendingNonce
      this.pendingNonce = null
      clearTimeout(p.timer)
      const err: Error & { code?: string; stage?: string } = new Error(message)
      err.code = code
      err.stage = stage ?? 'REQUESTING_NONCE'
      p.reject(err)
    }
    if (this.activeTicket) {
      const t = this.activeTicket
      this.activeTicket = null
      clearTimeout(t.timer)
      const err: Error & { code?: string; stage?: string } = new Error(message)
      err.code = code
      err.stage = stage ?? 'AWAITING_DEVICE_AUTH'
      t.reject(err)
    }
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
      // Register listener BEFORE startNotifications() so initial HEARTBEAT/DIAGNOSTICS are not dropped.
      this.txChar.removeEventListener?.('characteristicvaluechanged', this.handleNotification)
      this.txChar.addEventListener?.('characteristicvaluechanged', this.handleNotification)
      try {
        await this.txChar.startNotifications()
      } catch (notifyErr) {
        this.txChar.removeEventListener?.('characteristicvaluechanged', this.handleNotification)
        this.txChar = null
        this.rxChar = null
        throw notifyErr
      }
      this.connectionState = 'CONNECTED'
      this.rxLineBuffer = ''
      this.utf8Decoder = new TextDecoder('utf-8', { fatal: false })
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
    this.failPendingCalibration('BLE_DISCONNECTED', 'BLE connection dropped during calibration.')
    this.emit()
  }

  private handleCalibrationPayload(payload: string): void {
    const nonce = parseCalNoncePayload(payload)
    if (nonce) {
      if (this.pendingNonce) {
        const p = this.pendingNonce
        this.pendingNonce = null
        clearTimeout(p.timer)
        p.resolve(nonce)
      }
      return
    }

    const stageEv = parseCalStagePayload(payload)
    if (stageEv) {
      if (this.activeTicket && this.activeTicket.ticketSeq === stageEv.ticketSeq) {
        this.activeTicket.callbacks.onStage?.(stageEv)
      }
      return
    }

    const doneEv = parseCalDonePayload(payload)
    if (doneEv) {
      if (this.activeTicket && this.activeTicket.ticketSeq === doneEv.ticketSeq) {
        const t = this.activeTicket
        this.activeTicket = null
        clearTimeout(t.timer)
        t.callbacks.onDone?.(doneEv)
        t.resolve(doneEv)
      }
      return
    }

    const errEv = parseCalErrPayload(payload)
    if (errEv) {
      if (this.pendingNonce && errEv.ticketSeq === 0) {
        const p = this.pendingNonce
        this.pendingNonce = null
        clearTimeout(p.timer)
        const err: Error & { code?: string; stage?: string } = new Error(
          `Device rejected calibration nonce request (${errEv.reason}).`
        )
        err.code = errEv.reason
        err.stage = errEv.stage
        p.reject(err)
        return
      }
      if (
        this.activeTicket &&
        (errEv.ticketSeq === 0 || errEv.ticketSeq === this.activeTicket.ticketSeq)
      ) {
        const t = this.activeTicket
        this.activeTicket = null
        clearTimeout(t.timer)
        t.callbacks.onError?.(errEv)
        const err: Error & { code?: string; stage?: string } = new Error(
          `Device rejected calibration at ${errEv.stage}: ${errEv.reason}`
        )
        err.code = errEv.reason
        err.stage = errEv.stage
        t.reject(err)
      }
    }
  }

  private handleNotification = (event: any): void => {
    if (this.txChar && event?.target && event.target !== this.txChar) return
    const view: DataView | undefined = event?.target?.value
    if (!view) return
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
    this.rxLineBuffer += this.utf8Decoder.decode(bytes, { stream: true })
    if (this.rxLineBuffer.length > 16384) {
      this.rxLineBuffer = ''
      this.utf8Decoder = new TextDecoder('utf-8', { fatal: false })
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
        } else if (isCalibrationDiagnosticEnvelope(result.envelope)) {
          this.handleCalibrationPayload(result.envelope.payload)
        }
      } else if (result.trustStatus === 'REVOKED_DEVICE') {
        this.connectionState = 'REVOKED'
        this.lastError = result.rejectionReason
        this.tracker.cancelPending('REJECTED', result.rejectionReason ?? 'Device revoked.')
        this.failPendingCalibration('REVOKED_DEVICE', result.rejectionReason ?? 'Device revoked.')
      }
      this.emit()
    }
  }

  /**
   * Requests a single-use 128-bit hardware CSPRNG nonce from the connected ESP32 bridge.
   * No secrets are transferred in this step.
   */
  public async requestCalibrationNonce(timeoutMs = 5000): Promise<EkomilkCalNonceResponse> {
    if (this.connectionState !== 'CONNECTED' || !this.rxChar) {
      throw new Error('BLE_DISCONNECTED: Connect the selected ESP32 bridge over BLE first.')
    }
    if (this.pendingNonce || this.activeTicket || this.tracker.isPending()) {
      throw new Error('BUSY: Another BLE keypad or calibration command is currently active.')
    }

    const promise = new Promise<EkomilkCalNonceResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pendingNonce) {
          this.pendingNonce = null
          reject(new Error('TIMEOUT: ESP32 bridge did not respond with CAL_NONCE in time.'))
        }
      }, timeoutMs)
      this.pendingNonce = { resolve, reject, timer }
    })

    try {
      await this.writeRxText('CAL_NONCE')
    } catch (err: any) {
      this.clearPendingNonce()
      throw err
    }

    return promise
  }

  /**
   * Transfers an opaque AES-256-GCM encrypted calibration ticket in MTU-safe chunks
   * and waits for verified ESP32 completion or failure.
   */
  public async transferAndRunCalibrationTicket(
    wireCommand: string,
    ticketSeq: number,
    callbacks: CalibrationTicketExecutionCallbacks = {},
    timeoutMs = 60000
  ): Promise<EkomilkCalDoneEvent> {
    if (this.connectionState !== 'CONNECTED' || !this.rxChar) {
      throw new Error('BLE_DISCONNECTED: Connect the selected ESP32 bridge over BLE first.')
    }
    if (this.activeTicket || this.tracker.isPending()) {
      throw new Error('BUSY: Another BLE keypad or calibration command is already running.')
    }

    const frames = chunkCalibrationTicketCommand(wireCommand, ticketSeq, computeCrc16Ccitt, 80)
    for (const frame of frames) {
      if (!isAllowedCalibrationBleCommand(frame)) {
        throw new Error('CALIBRATION_TICKET_INVALID: Refusing to send disallowed BLE calibration frame.')
      }
    }

    const completionPromise = new Promise<EkomilkCalDoneEvent>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.activeTicket && this.activeTicket.ticketSeq === ticketSeq) {
          this.activeTicket = null
          const err: Error & { code?: string; stage?: string } = new Error(
            'Timed out waiting for ESP32 calibration completion acknowledgement.'
          )
          err.code = 'TIMEOUT'
          err.stage = 'WAITING_MACHINE_ACCEPTANCE'
          reject(err)
        }
      }, timeoutMs)
      this.activeTicket = { ticketSeq, callbacks, resolve, reject, timer }
    })

    try {
      for (const frame of frames) {
        if (!this.isTicketActive(ticketSeq)) {
          break
        }
        await this.writeRxText(frame)
      }
    } catch (err: any) {
      this.failPendingCalibration(
        'TRANSFER_FAILED',
        err?.message || 'Failed transferring encrypted calibration ticket over BLE.',
        'TRANSFERRING_TICKET'
      )
    }

    return completionPromise
  }

  public async sendCalibrationAbort(ticketSeq = 0): Promise<void> {
    const cmd = `CAL_ABORT|${ticketSeq}`
    if (this.connectionState === 'CONNECTED' && this.rxChar && isAllowedCalibrationBleCommand(cmd)) {
      try {
        await this.writeRxText(cmd)
      } catch {
        // Ignore write failures during disconnect/abort cleanup
      }
    }
    this.failPendingCalibration('ABORTED_BY_OPERATOR', 'Calibration aborted by operator.', 'ABORTED')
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
    if (this.activeTicket) {
      return {
        ok: false,
        status: 'BUSY',
        commandId: null,
        key,
        ackAtMs: null,
        error: 'Automatic calibration sequence is currently running.',
      }
    }
    return this.tracker.execute({
      key,
      isConnected: this.connectionState === 'CONNECTED' && Boolean(this.rxChar),
      writeCommand: async (commandText) => {
        if (!isValidKeypadBleCommand(commandText)) {
          throw new Error('REJECTED: Only KEY|<id>|<key> commands are permitted.')
        }
        await this.writeRxText(commandText)
      },
    })
  }

  public async disconnect(): Promise<void> {
    this.tracker.cancelPending('DISCONNECTED', 'Disconnected manually.')
    this.failPendingCalibration('BLE_DISCONNECTED', 'Disconnected manually.')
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
    this.utf8Decoder = new TextDecoder('utf-8', { fatal: false })
    this.connectionState = 'DISCONNECTED'
    this.emit()
  }
}
