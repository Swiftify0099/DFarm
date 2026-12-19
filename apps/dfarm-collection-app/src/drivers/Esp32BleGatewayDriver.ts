// DFarm Collection App — ESP32 BLE GATT UART Gateway Driver
// Bridges EKOMILK RS232 -> MAX3232 -> ESP32 UART -> BLE GATT (Nordic UART Service)
import {
  type AnalyzerModelTarget,
  BleGatewayFrameAssembler,
  createRawCaptureRecord,
  type DecodedAnalyzerReading,
  type DecodedScaleReading,
  parseAnalyzerFrameSample,
  parseScaleFrameWithGuards,
  type RawSerialCaptureRecord,
} from '@dfarm/shared-types'

const NUS_SERVICE_UUID = '6e400001-b5a3-f393-e0a9-e50e24dcca9e'
const NUS_TX_CHAR_UUID = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'

export type Esp32GatewayStatus = 'CONNECTED' | 'DISCONNECTED' | 'RECONNECTING' | 'ERROR'

export interface Esp32GatewayDiagnostics {
  status: Esp32GatewayStatus
  deviceId: string | null
  deviceName: string | null
  modelTarget: AnalyzerModelTarget
  reconnectAttempts: number
  lastError: string | null
}

export class Esp32BleGatewayDriver {
  private device: any = null
  private txChar: any = null
  private assembler = new BleGatewayFrameAssembler()
  private status: Esp32GatewayStatus = 'DISCONNECTED'
  private modelTarget: AnalyzerModelTarget = 'EKOMILK_ULTRA'
  private tareWeightKg = 0
  private reconnectAttempts = 0
  private lastError: string | null = null
  private rawCaptures: RawSerialCaptureRecord[] = []
  private lastAnalyzerFrame: { rawFrame: string; capturedAtMs: number } | null = null
  private lastScaleFrame: { rawFrame: string; capturedAtMs: number } | null = null
  private analyzerListeners = new Set<(reading: DecodedAnalyzerReading) => void>()
  private scaleListeners = new Set<(reading: DecodedScaleReading) => void>()
  private captureListeners = new Set<(capture: RawSerialCaptureRecord) => void>()
  private statusListeners = new Set<(diag: Esp32GatewayDiagnostics) => void>()

  public isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator
  }

  public setModelTarget(modelTarget: AnalyzerModelTarget): void {
    this.modelTarget = modelTarget
  }

  public setTareWeight(tareKg: number): void {
    this.tareWeightKg = Number.isFinite(tareKg) && tareKg >= 0 ? Number(tareKg.toFixed(3)) : 0
  }

  public getDiagnostics(): Esp32GatewayDiagnostics {
    return {
      status: this.status,
      deviceId: this.device?.id ?? null,
      deviceName: this.device?.name ?? null,
      modelTarget: this.modelTarget,
      reconnectAttempts: this.reconnectAttempts,
      lastError: this.lastError,
    }
  }

  public getRawCaptures(): RawSerialCaptureRecord[] {
    return [...this.rawCaptures]
  }

  public clearRawCaptures(): void {
    this.rawCaptures = []
  }

  public async connect(): Promise<boolean> {
    if (!this.isSupported()) {
      this.lastError = 'Web Bluetooth API is not supported in this browser/webview.'
      this.status = 'ERROR'
      this.emitStatus()
      return false
    }

    try {
      this.device = await (navigator as any).bluetooth.requestDevice({
        filters: [{ services: [NUS_SERVICE_UUID] }],
        optionalServices: [NUS_SERVICE_UUID],
      })
      this.device.addEventListener?.('gattserverdisconnected', this.handleDisconnect)
      await this.attachGattNotifications()
      this.reconnectAttempts = 0
      this.lastError = null
      this.status = 'CONNECTED'
      this.emitStatus()
      return true
    } catch (err: any) {
      this.lastError = err?.message || 'Failed to pair ESP32 BLE GATT gateway'
      this.status = 'ERROR'
      this.emitStatus()
      return false
    }
  }

  private async attachGattNotifications(): Promise<void> {
    if (!this.device?.gatt) throw new Error('BLE GATT unavailable')
    const server = await this.device.gatt.connect()
    const service = await server.getPrimaryService(NUS_SERVICE_UUID)
    this.txChar = await service.getCharacteristic(NUS_TX_CHAR_UUID)
    await this.txChar.startNotifications()
    this.txChar.addEventListener('characteristicvaluechanged', this.handleNotification)
  }

  private handleDisconnect = async (): Promise<void> => {
    this.status = 'RECONNECTING'
    this.emitStatus()
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      this.reconnectAttempts = attempt
      this.emitStatus()
      await new Promise((r) => setTimeout(r, attempt * 1000))
      try {
        await this.attachGattNotifications()
        this.status = 'CONNECTED'
        this.lastError = null
        this.emitStatus()
        return
      } catch (err: any) {
        this.lastError = err?.message || 'BLE reconnect failed'
      }
    }
    this.status = 'DISCONNECTED'
    this.emitStatus()
  }

  private handleNotification = (event: any): void => {
    const view: DataView | undefined = event?.target?.value
    if (!view) return
    const text = new TextDecoder().decode(view.buffer)
    this.ingestChunk(text)
  }

  public ingestChunk(chunk: string): void {
    const lines = this.assembler.pushChunk(chunk)
    const nowMs = Date.now()
    for (const line of lines) {
      const isScale = /^(ST|US|OL)\s*,|^=\s*[+-]?\d/i.test(line)
      const capture = createRawCaptureRecord({
        deviceType: isScale ? 'SCALE' : 'ESP32_BLE',
        modelTarget: isScale ? 'DIGITAL_SCALE_RS232' : this.modelTarget,
        rawAscii: line,
        protocolSettings: {
          baudRate: null,
          dataBits: 8,
          stopBits: 1,
          parity: 'none',
          configurationSource: 'UNCONFIGURED',
        },
        verifiedOnPhysicalHardware: false,
      })
      this.rawCaptures = [capture, ...this.rawCaptures].slice(0, 100)
      for (const listener of this.captureListeners) listener(capture)

      if (isScale) {
        const reading = parseScaleFrameWithGuards(line, {
          tareWeight: this.tareWeightKg,
          previousFrame: this.lastScaleFrame,
          nowMs,
        })
        if (reading.isValid) {
          this.lastScaleFrame = { rawFrame: line, capturedAtMs: nowMs }
        }
        for (const listener of this.scaleListeners) listener(reading)
      } else {
        const reading = parseAnalyzerFrameSample(line, {
          modelTarget: this.modelTarget,
          previousFrame: this.lastAnalyzerFrame,
          nowMs,
          verifiedOnPhysicalHardware: false,
        })
        if (reading.isValid) {
          this.lastAnalyzerFrame = { rawFrame: line, capturedAtMs: nowMs }
        }
        for (const listener of this.analyzerListeners) listener(reading)
      }
    }
  }

  public async disconnect(): Promise<void> {
    this.assembler.reset()
    try {
      this.txChar?.removeEventListener?.('characteristicvaluechanged', this.handleNotification)
      this.device?.removeEventListener?.('gattserverdisconnected', this.handleDisconnect)
      if (this.device?.gatt?.connected) this.device.gatt.disconnect()
    } catch {
      // ignore disconnect cleanup errors
    }
    this.status = 'DISCONNECTED'
    this.emitStatus()
  }

  public onAnalyzerReading(fn: (reading: DecodedAnalyzerReading) => void): () => void {
    this.analyzerListeners.add(fn)
    return () => this.analyzerListeners.delete(fn)
  }

  public onScaleReading(fn: (reading: DecodedScaleReading) => void): () => void {
    this.scaleListeners.add(fn)
    return () => this.scaleListeners.delete(fn)
  }

  public onRawCapture(fn: (capture: RawSerialCaptureRecord) => void): () => void {
    this.captureListeners.add(fn)
    return () => this.captureListeners.delete(fn)
  }

  public onStatus(fn: (diag: Esp32GatewayDiagnostics) => void): () => void {
    this.statusListeners.add(fn)
    return () => this.statusListeners.delete(fn)
  }

  private emitStatus(): void {
    const diag = this.getDiagnostics()
    for (const listener of this.statusListeners) listener(diag)
  }
}

export const esp32BleGatewayDriver = new Esp32BleGatewayDriver()
