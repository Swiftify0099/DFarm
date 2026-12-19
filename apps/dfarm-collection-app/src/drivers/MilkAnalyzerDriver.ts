// DFarm Collection App — Production Ultrasonic Milk Analyzer Driver
// Web Serial API interface for Milk Analyzers (Master Classic / MilkoTester / Lactoscan)
// Protocols supported:
// 1. Key-value ASCII stream: "FAT=04.20 SNF=08.70 CLR=29.50 TEMP=24.5\r\n"
// 2. Compact flag format: "F04.20 S08.70 C29.50 T24.5\r\n"
// 3. Delimited format: "FAT: 4.20, SNF: 8.70, CLR: 29.50\r\n"

import {
  type AnalyzerModelTarget,
  type CalibrationSeparationCapability,
  createRawCaptureRecord,
  getAnalyzerCalibrationCapabilities,
  type ProtocolVerificationStatus,
  type RawSerialCaptureRecord,
  type SerialPortSettings,
  stringToHex,
} from '@dfarm/shared-types'

export interface AnalyzerReading {
  fat: number | null
  snf: number | null
  clrDensity: number | null
  temperatureCelsius: number | null
  addedWaterPercentage: number | null
  isBiologicallyValid: boolean
  validationErrors: string[]
  rawFrame: string
  rawHex?: string
  modelTarget?: AnalyzerModelTarget
  protocolStatus?: ProtocolVerificationStatus
  verifiedOnPhysicalHardware?: boolean
  timestamp: string
}

export type AnalyzerReadingListener = (reading: AnalyzerReading) => void
export type AnalyzerStatusListener = (status: 'CONNECTED' | 'DISCONNECTED' | 'ERROR', message?: string) => void

export interface AnalyzerConnectionErrorRecord {
  code:
    | 'BAUD_RATE_REQUIRED'
    | 'UNSUPPORTED_MODEL'
    | 'SERIAL_UNSUPPORTED'
    | 'PORT_OPEN_FAILED'
    | 'GARBLED_SERIAL_BYTES'
    | 'INCOMPLETE_FRAME'
    | 'INVALID_FRAME'
    | 'STREAM_READ_FAILED'
  message: string
  modelTarget: string
  baudRate: number | null
  rawPreview?: string
  timestamp: string
}

export interface AnalyzerDiagnosticsSnapshot {
  modelTarget: AnalyzerModelTarget
  protocolStatus: ProtocolVerificationStatus
  verifiedOnPhysicalHardware: false
  protocolSettings: SerialPortSettings
  isConnected: boolean
  isBaudRateConfigured: boolean
  lastConnectionError: AnalyzerConnectionErrorRecord | null
  connectionErrors: AnalyzerConnectionErrorRecord[]
  rawCaptureCount: number
}

const VALID_ANALYZER_MODELS: ReadonlySet<string> = new Set([
  'GENERIC_ASCII',
  'EKOMILK_ULTRA',
  'MILKANA_KAM98_2A',
])

export class MilkAnalyzerDriver {
  private serialPort: any = null
  private serialReader: any = null
  private isReading: boolean = false
  private readingListeners: Set<AnalyzerReadingListener> = new Set()
  private statusListeners: Set<AnalyzerStatusListener> = new Set()
  private lastReading: AnalyzerReading | null = null
  private modelTarget: AnalyzerModelTarget = 'EKOMILK_ULTRA'
  // Do NOT pre-populate an unverified OEM baud rate (e.g. 19200); require explicit per-model/operator selection.
  private protocolSettings: SerialPortSettings = {
    baudRate: null,
    dataBits: 8,
    stopBits: 1,
    parity: 'none',
    configurationSource: 'UNCONFIGURED',
  }
  private rawCaptures: RawSerialCaptureRecord[] = []
  private connectionErrors: AnalyzerConnectionErrorRecord[] = []
  private partialChunkBuffer = ''
  private lastAcceptedFrame: { rawFrame: string; atMs: number } | null = null

  public setModelTarget(target: AnalyzerModelTarget): void {
    if (!VALID_ANALYZER_MODELS.has(target)) {
      this.recordError(
        'UNSUPPORTED_MODEL',
        `Unsupported milk analyzer model "${String(target)}". Explicit verified configuration is required.`,
        this.protocolSettings.baudRate,
        undefined,
        String(target)
      )
      throw new Error(`Unsupported analyzer model configuration: ${String(target)}`)
    }
    this.modelTarget = target
  }

  public configureSerialSettings(settings: {
    modelTarget?: AnalyzerModelTarget
    baudRate: number | null
    dataBits?: 7 | 8
    stopBits?: 1 | 2
    parity?: 'none' | 'even' | 'odd'
    source?: 'OPERATOR_SELECTED' | 'MODEL_PROFILE'
  }): void {
    if (settings.modelTarget !== undefined) {
      this.setModelTarget(settings.modelTarget)
    }
    if (settings.baudRate !== null && (!Number.isFinite(settings.baudRate) || settings.baudRate <= 0)) {
      throw new Error(`Invalid analyzer baud rate: ${String(settings.baudRate)}`)
    }
    this.protocolSettings = {
      baudRate: settings.baudRate,
      dataBits: settings.dataBits ?? 8,
      stopBits: settings.stopBits ?? 1,
      parity: settings.parity ?? 'none',
      configurationSource: settings.baudRate ? settings.source ?? 'OPERATOR_SELECTED' : 'UNCONFIGURED',
    }
  }

  public getModelTarget(): AnalyzerModelTarget {
    return this.modelTarget
  }

  public getProtocolSettings(): SerialPortSettings {
    return { ...this.protocolSettings }
  }

  public getDiagnostics(): AnalyzerDiagnosticsSnapshot {
    const protocolStatus: ProtocolVerificationStatus =
      this.modelTarget === 'GENERIC_ASCII'
        ? 'GENERIC_ASCII_SUPPORTED'
        : 'MODEL_PROTOCOL_UNVERIFIED_EXPERIMENTAL'
    return {
      modelTarget: this.modelTarget,
      protocolStatus,
      verifiedOnPhysicalHardware: false,
      protocolSettings: this.getProtocolSettings(),
      isConnected: this.isConnected(),
      isBaudRateConfigured:
        typeof this.protocolSettings.baudRate === 'number' &&
        Number.isFinite(this.protocolSettings.baudRate) &&
        this.protocolSettings.baudRate > 0,
      lastConnectionError: this.connectionErrors[0] ?? null,
      connectionErrors: [...this.connectionErrors],
      rawCaptureCount: this.rawCaptures.length,
    }
  }

  public clearDiagnostics(): void {
    this.connectionErrors = []
    this.partialChunkBuffer = ''
    this.lastAcceptedFrame = null
  }

  private recordError(
    code: AnalyzerConnectionErrorRecord['code'],
    message: string,
    baudRate: number | null = this.protocolSettings.baudRate,
    rawPreview?: string,
    modelOverride?: string
  ): void {
    const entry: AnalyzerConnectionErrorRecord = {
      code,
      message,
      modelTarget: modelOverride ?? this.modelTarget,
      baudRate,
      rawPreview,
      timestamp: new Date().toISOString(),
    }
    this.connectionErrors = [entry, ...this.connectionErrors].slice(0, 50)
    this.emitStatus('ERROR', message)
  }

  public getRawCaptures(): RawSerialCaptureRecord[] {
    return [...this.rawCaptures]
  }

  public clearRawCaptures(): void {
    this.rawCaptures = []
  }

  public getCalibrationCapabilities(): CalibrationSeparationCapability[] {
    return getAnalyzerCalibrationCapabilities(this.modelTarget)
  }

  public isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'serial' in navigator
  }

  public isConnected(): boolean {
    return Boolean(this.serialPort && this.isReading)
  }

  public getLastReading(): AnalyzerReading | null {
    return this.lastReading
  }

  public clearLastReading(): void {
    this.lastReading = null
  }

  public async connect(
    baudRate?: number | null,
    modelTarget?: AnalyzerModelTarget
  ): Promise<boolean> {
    const resolvedModel = modelTarget ?? this.modelTarget
    if (!VALID_ANALYZER_MODELS.has(resolvedModel)) {
      this.recordError(
        'UNSUPPORTED_MODEL',
        `Unknown analyzer model "${String(resolvedModel)}". Connection blocked until a supported model profile is selected.`,
        null,
        undefined,
        String(resolvedModel)
      )
      return false
    }
    this.modelTarget = resolvedModel

    const resolvedBaud = baudRate !== undefined ? baudRate : this.protocolSettings.baudRate
    if (typeof resolvedBaud !== 'number' || !Number.isFinite(resolvedBaud) || resolvedBaud <= 0) {
      this.recordError(
        'BAUD_RATE_REQUIRED',
        `Serial baud rate for ${this.modelTarget} is not verified and must be explicitly configured by the operator before connecting.`,
        null
      )
      return false
    }

    this.protocolSettings = {
      baudRate: resolvedBaud,
      dataBits: 8,
      stopBits: 1,
      parity: 'none',
      configurationSource: 'OPERATOR_SELECTED',
    }
    if (!this.isSupported()) {
      this.recordError(
        'SERIAL_UNSUPPORTED',
        'Web Serial API is not supported in this browser. Please use Chrome or Edge.',
        resolvedBaud
      )
      return false
    }

    try {
      this.serialPort = await (navigator as any).serial.requestPort()
      await this.serialPort.open({
        baudRate: resolvedBaud,
        dataBits: this.protocolSettings.dataBits,
        stopBits: this.protocolSettings.stopBits,
        parity: this.protocolSettings.parity,
        bufferSize: 1024,
      })

      this.emitStatus('CONNECTED')
      this.startReadLoop()
      return true
    } catch (err: any) {
      this.recordError(
        'PORT_OPEN_FAILED',
        err.message || 'Failed to open serial port for milk analyzer',
        resolvedBaud
      )
      return false
    }
  }

  public parseFrame(rawLine: string): AnalyzerReading | null {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.length < 5) {
      if (trimmed.length > 0) {
        this.recordError(
          'INCOMPLETE_FRAME',
          `Incomplete milk analyzer frame (< 5 bytes): "${trimmed}".`,
          this.protocolSettings.baudRate,
          trimmed
        )
      }
      return null
    }
    // Reject binary/garbled bytes caused by baud rate mismatch or missing MAX3232 RS232 conversion
    if (/[^\x20-\x7E\r\n\t]/.test(rawLine)) {
      this.recordError(
        'GARBLED_SERIAL_BYTES',
        'Garbled non-printable serial bytes detected (possible baud mismatch or missing RS232-to-TTL level conversion); frame rejected.',
        this.protocolSettings.baudRate,
        stringToHex(rawLine)
      )
      return null
    }

    let fatVal: number | null = null
    let snfVal: number | null = null
    let clrVal: number | null = null
    let tempVal: number | null = null
    let waterVal: number | null = null

    // Format 1: FAT=04.20 SNF=08.70 CLR=29.50 TEMP=24.5 WATER=01.50
    const fatMatch1 = trimmed.match(/FAT\s*[:=]\s*([+-]?\d+\.?\d*)/i)
    const snfMatch1 = trimmed.match(/SNF\s*[:=]\s*([+-]?\d+\.?\d*)/i)
    const clrMatch1 = trimmed.match(/CLR\s*[:=]\s*([+-]?\d+\.?\d*)/i)
    const tempMatch1 = trimmed.match(/TEMP\s*[:=]\s*([+-]?\d+\.?\d*)/i)
    const waterMatch1 = trimmed.match(/(?:WATER|WTR|H2O|AW)\s*[:=]\s*([+-]?\d+\.?\d*)/i)

    if (fatMatch1) fatVal = parseFloat(fatMatch1[1])
    if (snfMatch1) snfVal = parseFloat(snfMatch1[1])
    if (clrMatch1) clrVal = parseFloat(clrMatch1[1])
    if (tempMatch1) tempVal = parseFloat(tempMatch1[1])
    if (waterMatch1) waterVal = parseFloat(waterMatch1[1])

    // Format 2: Compact letters F04.20 S08.70 C29.50 T24.5 W01.50
    if (fatVal === null || snfVal === null) {
      const fatMatch2 = trimmed.match(/\bF([+-]?\d+\.?\d*)/i)
      const snfMatch2 = trimmed.match(/\bS([+-]?\d+\.?\d*)/i)
      const clrMatch2 = trimmed.match(/\bC([+-]?\d+\.?\d*)/i)
      const tempMatch2 = trimmed.match(/\bT([+-]?\d+\.?\d*)/i)
      const waterMatch2 = trimmed.match(/\bW([+-]?\d+\.?\d*)/i)

      if (fatMatch2 && fatVal === null) fatVal = parseFloat(fatMatch2[1])
      if (snfMatch2 && snfVal === null) snfVal = parseFloat(snfMatch2[1])
      if (clrMatch2 && clrVal === null) clrVal = parseFloat(clrMatch2[1])
      if (tempMatch2 && tempVal === null) tempVal = parseFloat(tempMatch2[1])
      if (waterMatch2 && waterVal === null) waterVal = parseFloat(waterMatch2[1])
    }

    if (fatVal === null && snfVal === null && clrVal === null && waterVal === null) {
      this.recordError(
        'INVALID_FRAME',
        `Unrecognized milk analyzer frame format: "${trimmed}".`,
        this.protocolSettings.baudRate,
        trimmed
      )
      return null
    }

    const validationErrors: string[] = []
    if (fatVal !== null && (fatVal < 2.0 || fatVal > 15.0)) {
      validationErrors.push(`FAT percentage (${fatVal}%) is out of biological bounds [2.0% - 15.0%]`)
    }
    if (snfVal !== null && (snfVal < 6.0 || snfVal > 12.0)) {
      validationErrors.push(`SNF percentage (${snfVal}%) is out of biological bounds [6.0% - 12.0%]`)
    }
    if (clrVal !== null && (clrVal < 18.0 || clrVal > 38.0)) {
      validationErrors.push(`CLR density (${clrVal}) is outside expected milk density [18.0 - 38.0]`)
    }
    if (waterVal !== null && (waterVal < 0 || waterVal > 100)) {
      validationErrors.push(`Added water percentage (${waterVal}%) is out of bounds [0% - 100%]`)
    }

    const protocolStatus: ProtocolVerificationStatus =
      this.modelTarget === 'GENERIC_ASCII'
        ? 'GENERIC_ASCII_SUPPORTED'
        : 'MODEL_PROTOCOL_UNVERIFIED_EXPERIMENTAL'

    return {
      fat: fatVal,
      snf: snfVal,
      clrDensity: clrVal,
      temperatureCelsius: tempVal,
      // Preserve Added Water strictly from analyzer output; NEVER fabricate or estimate it.
      addedWaterPercentage: waterVal,
      isBiologicallyValid: validationErrors.length === 0,
      validationErrors,
      rawFrame: trimmed,
      rawHex: stringToHex(rawLine),
      modelTarget: this.modelTarget,
      protocolStatus,
      verifiedOnPhysicalHardware: false,
      timestamp: new Date().toISOString(),
    }
  }

  public ingestSerialChunk(chunk: string, nowMs = Date.now()): AnalyzerReading[] {
    if (!chunk) return []
    this.partialChunkBuffer += chunk

    // Preserve raw garbled bytes even before newline framing arrives.
    if (/[^\x20-\x7E\r\n\t]/.test(chunk)) {
      const capture = createRawCaptureRecord({
        deviceType: 'ANALYZER',
        modelTarget: this.modelTarget,
        rawAscii: chunk,
        protocolSettings: this.protocolSettings,
        verifiedOnPhysicalHardware: false,
      })
      this.rawCaptures = [capture, ...this.rawCaptures].slice(0, 100)
    }

    if (this.partialChunkBuffer.length > 4096) {
      this.partialChunkBuffer = ''
      this.recordError(
        'INCOMPLETE_FRAME',
        'Analyzer serial buffer exceeded 4096 bytes without delimiter; buffer reset.',
        this.protocolSettings.baudRate
      )
      return []
    }

    const lines = this.partialChunkBuffer.split(/[\r\n]+/)
    this.partialChunkBuffer = lines.pop() || ''

    const accepted: AnalyzerReading[] = []
    for (const line of lines) {
      if (!line.trim()) continue
      // Preserve original raw analyzer payload BEFORE parsing or normalization.
      const capture = createRawCaptureRecord({
        deviceType: 'ANALYZER',
        modelTarget: this.modelTarget,
        rawAscii: line,
        protocolSettings: this.protocolSettings,
        verifiedOnPhysicalHardware: false,
      })
      this.rawCaptures = [capture, ...this.rawCaptures].slice(0, 100)

      const trimmed = line.trim()
      if (
        this.lastAcceptedFrame &&
        this.lastAcceptedFrame.rawFrame === trimmed &&
        nowMs - this.lastAcceptedFrame.atMs <= 3000
      ) {
        continue
      }

      const reading = this.parseFrame(line)
      if (reading) {
        this.lastAcceptedFrame = { rawFrame: trimmed, atMs: nowMs }
        this.lastReading = reading
        this.emitReading(reading)
        accepted.push(reading)
      }
    }

    return accepted
  }

  private async startReadLoop(): Promise<void> {
    if (!this.serialPort || this.isReading) return
    this.isReading = true
    this.partialChunkBuffer = ''

    const textDecoder = new TextDecoderStream()
    const readableStreamClosed = this.serialPort.readable.pipeTo(textDecoder.writable)
    const reader = textDecoder.readable.getReader()
    this.serialReader = reader

    try {
      while (this.isReading) {
        const { value, done } = await reader.read()
        if (done) break
        if (value) {
          this.ingestSerialChunk(value)
        }
      }
    } catch (err: any) {
      this.recordError(
        'STREAM_READ_FAILED',
        err.message || 'Error reading milk analyzer serial stream',
        this.protocolSettings.baudRate
      )
    } finally {
      reader.releaseLock()
      await readableStreamClosed.catch(() => {})
      this.isReading = false
      this.emitStatus('DISCONNECTED')
    }
  }

  public async disconnect(): Promise<void> {
    this.isReading = false
    if (this.serialReader) {
      try {
        await this.serialReader.cancel()
      } catch {}
      this.serialReader = null
    }
    if (this.serialPort) {
      try {
        await this.serialPort.close()
      } catch {}
      this.serialPort = null
    }
    this.emitStatus('DISCONNECTED')
  }

  public onReading(listener: AnalyzerReadingListener): () => void {
    this.readingListeners.add(listener)
    return () => {
      this.readingListeners.delete(listener)
    }
  }

  public onStatus(listener: AnalyzerStatusListener): () => void {
    this.statusListeners.add(listener)
    return () => {
      this.statusListeners.delete(listener)
    }
  }

  private emitReading(reading: AnalyzerReading): void {
    for (const listener of this.readingListeners) {
      try {
        listener(reading)
      } catch (err) {
        console.error('[MilkAnalyzerDriver] Listener error:', err)
      }
    }
  }

  private emitStatus(status: 'CONNECTED' | 'DISCONNECTED' | 'ERROR', message?: string): void {
    for (const listener of this.statusListeners) {
      try {
        listener(status, message)
      } catch (err) {
        console.error('[MilkAnalyzerDriver] Status listener error:', err)
      }
    }
  }
}

export const milkAnalyzerDriver = new MilkAnalyzerDriver()
