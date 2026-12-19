// DFarm Collection App — Production Digital Weighing Scale Driver
// Web Serial API interface for Industrial Dairy Platform Scales
// Protocols supported:
// 1. Continuous stream with Stability flag: "ST,GS,+0012.50,KG\r\n" (Essae / Phoenix / Avery)
// 2. Unstable indicator: "US,GS,+0012.35,KG\r\n"
// 3. Compact ASCII stream: "=0012.50(kg)\r\n"

import {
  createRawCaptureRecord,
  normalizeScaleUnit,
  validateScaleUnitCompatibility,
  type RawSerialCaptureRecord,
  type ScaleUnitCompatibilityResult,
  type SerialPortSettings,
} from '@dfarm/shared-types'

export type SupportedScaleUnit = 'KG' | 'LITERS'

export interface ScaleReading {
  normalizedValue: number
  normalizedUnit: SupportedScaleUnit
  weight: number
  grossWeight?: number
  tareWeight?: number
  netWeight?: number
  unit: SupportedScaleUnit
  rawUnitToken: string
  isStable: boolean
  isOverload: boolean
  isDuplicate?: boolean
  rawFrame: string
  timestamp: string
}

export interface ScaleRejectedDiagnostic {
  reasonCode:
    | 'MALFORMED_FRAME'
    | 'MISSING_UNIT'
    | 'UNKNOWN_UNIT'
    | 'NEGATIVE_OR_IMPOSSIBLE'
    | 'UNIT_MISMATCH'
    | 'NON_PRINTABLE_BYTES'
    | 'DUPLICATE_FRAME'
  detail: string
  rawFrame: string
  timestamp: string
}

export type ScaleReadingListener = (reading: ScaleReading) => void
export type ScaleStatusListener = (status: 'CONNECTED' | 'DISCONNECTED' | 'ERROR', message?: string) => void

const MAX_IMPOSSIBLE_READING = 100000

export class ScaleDriver {
  private serialPort: any = null
  private serialReader: any = null
  private isReading: boolean = false
  private readingListeners: Set<ScaleReadingListener> = new Set()
  private statusListeners: Set<ScaleStatusListener> = new Set()
  private lastReading: ScaleReading | null = null
  private lastRejected: ScaleRejectedDiagnostic | null = null
  private tareWeightKg = 0
  private expectedUnit: SupportedScaleUnit | null = null
  private partialChunkBuffer = ''
  private protocolSettings: SerialPortSettings = {
    baudRate: 4800,
    dataBits: 8,
    stopBits: 1,
    parity: 'none',
    configurationSource: 'OPERATOR_SELECTED',
  }
  private rawCaptures: RawSerialCaptureRecord[] = []
  private lastAcceptedFrame: { rawFrame: string; atMs: number } | null = null

  public setExpectedUnit(unit: SupportedScaleUnit | null): void {
    this.expectedUnit = unit
  }

  public getExpectedUnit(): SupportedScaleUnit | null {
    return this.expectedUnit
  }

  public getLastRejectedDiagnostic(): ScaleRejectedDiagnostic | null {
    return this.lastRejected
  }

  public clearDiagnostics(): void {
    this.lastRejected = null
    this.partialChunkBuffer = ''
    this.lastAcceptedFrame = null
  }

  public setTareWeight(tareKg: number): void {
    this.tareWeightKg = Number.isFinite(tareKg) && tareKg >= 0 ? Number(tareKg.toFixed(3)) : 0
  }

  public getTareWeight(): number {
    return this.tareWeightKg
  }

  public getRawCaptures(): RawSerialCaptureRecord[] {
    return [...this.rawCaptures]
  }

  public clearRawCaptures(): void {
    this.rawCaptures = []
  }

  public getProtocolSettings(): SerialPortSettings {
    return { ...this.protocolSettings }
  }

  public isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'serial' in navigator
  }

  public isConnected(): boolean {
    return Boolean(this.serialPort && this.isReading)
  }

  public getLastReading(): ScaleReading | null {
    return this.lastReading
  }

  public async connect(baudRate = 4800): Promise<boolean> {
    this.protocolSettings = { baudRate, dataBits: 8, stopBits: 1, parity: 'none' }
    if (!this.isSupported()) {
      this.emitStatus('ERROR', 'Web Serial API is not supported in this browser. Please use Chrome or Edge.')
      return false
    }

    try {
      this.serialPort = await (navigator as any).serial.requestPort()
      await this.serialPort.open({
        baudRate,
        dataBits: this.protocolSettings.dataBits,
        stopBits: this.protocolSettings.stopBits,
        parity: this.protocolSettings.parity,
        bufferSize: 1024,
      })

      this.emitStatus('CONNECTED')
      this.startReadLoop()
      return true
    } catch (err: any) {
      this.emitStatus('ERROR', err.message || 'Failed to open serial port for weighing scale')
      return false
    }
  }

  private rejectFrame(
    reasonCode: ScaleRejectedDiagnostic['reasonCode'],
    detail: string,
    rawFrame: string
  ): null {
    this.lastRejected = {
      reasonCode,
      detail,
      rawFrame,
      timestamp: new Date().toISOString(),
    }
    this.emitStatus('ERROR', detail)
    return null
  }

  public validateUnitCompatibility(
    readingUnit: SupportedScaleUnit,
    expectedUnit: SupportedScaleUnit | null = this.expectedUnit
  ): ScaleUnitCompatibilityResult | null {
    if (!expectedUnit) return null
    return validateScaleUnitCompatibility(readingUnit, expectedUnit)
  }

  public parseFrame(rawLine: string): ScaleReading | null {
    const trimmed = rawLine.trim()
    if (!trimmed) return null
    if (/[^\x20-\x7E\r\n\t]/.test(rawLine)) {
      return this.rejectFrame(
        'NON_PRINTABLE_BYTES',
        'Non-printable serial bytes detected in weighing scale frame.',
        trimmed
      )
    }

    const computeNet = (grossWeight: number): number | null => {
      const net = Number((grossWeight - this.tareWeightKg).toFixed(3))
      if (!Number.isFinite(net) || net < 0) return null
      return net
    }

    const finalizeNormalized = (params: {
      grossWeight: number
      rawUnitToken: string
      isStable: boolean
      isOverload: boolean
    }): ScaleReading | null => {
      if (!Number.isFinite(params.grossWeight) || params.grossWeight < 0) {
        return this.rejectFrame(
          'NEGATIVE_OR_IMPOSSIBLE',
          `Scale reading cannot be negative or non-finite: "${trimmed}".`,
          trimmed
        )
      }
      if (params.grossWeight > MAX_IMPOSSIBLE_READING) {
        return this.rejectFrame(
          'NEGATIVE_OR_IMPOSSIBLE',
          `Scale reading ${params.grossWeight} exceeds physically possible range.`,
          trimmed
        )
      }

      const normalizedUnit = normalizeScaleUnit(params.rawUnitToken)
      if (normalizedUnit === 'UNKNOWN') {
        return this.rejectFrame(
          'UNKNOWN_UNIT',
          `Unsupported or ambiguous scale unit "${params.rawUnitToken}".`,
          trimmed
        )
      }

      const netWeight = computeNet(params.grossWeight)
      if (netWeight === null) {
        return this.rejectFrame(
          'NEGATIVE_OR_IMPOSSIBLE',
          `Net reading after tare (${this.tareWeightKg}) cannot be negative.`,
          trimmed
        )
      }

      if (this.expectedUnit) {
        const compat = validateScaleUnitCompatibility(normalizedUnit, this.expectedUnit)
        if (!compat.compatible) {
          return this.rejectFrame('UNIT_MISMATCH', compat.message, trimmed)
        }
      }

      return {
        normalizedValue: netWeight,
        normalizedUnit,
        weight: netWeight,
        grossWeight: Number(params.grossWeight.toFixed(3)),
        tareWeight: this.tareWeightKg,
        netWeight,
        unit: normalizedUnit,
        rawUnitToken: params.rawUnitToken.trim(),
        isStable: params.isStable,
        isOverload: params.isOverload,
        rawFrame: trimmed,
        timestamp: new Date().toISOString(),
      }
    }

    // Format 1: ST,GS,+0012.50,KG or US,GS,+0012.50,LTR or OL,GS,+0999.99,KG
    const matchStandard = trimmed.match(
      /^(ST|US|OL)\s*,\s*([A-Z0-9]+)\s*,\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*,\s*([A-Za-z]+)$/i
    )
    if (matchStandard) {
      const statusFlag = matchStandard[1].toUpperCase()
      const weightVal = Number.parseFloat(matchStandard[3])
      return finalizeNormalized({
        grossWeight: weightVal,
        rawUnitToken: matchStandard[4],
        isStable: statusFlag === 'ST',
        isOverload: statusFlag === 'OL',
      })
    }

    // Format 2: =0012.50(kg) or =0012.50(LTR)
    const matchCompact = trimmed.match(
      /^=\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*\(\s*([A-Za-z]+)\s*\)$/i
    )
    if (matchCompact) {
      const weightVal = Number.parseFloat(matchCompact[1])
      return finalizeNormalized({
        grossWeight: weightVal,
        rawUnitToken: matchCompact[2],
        isStable: true,
        isOverload: false,
      })
    }

    // Format 3: Numerical line with explicit required unit: "12.50 kg", "12.50 L", "12.50 LTR ST"
    const matchSimple = trimmed.match(
      /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s+([A-Za-z]+)(?:\s+(ST|US))?$/i
    ) ?? trimmed.match(
      /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))([A-Za-z]+)(?:\s+(ST|US))?$/i
    )
    if (matchSimple) {
      const weightVal = Number.parseFloat(matchSimple[1])
      const statusFlag = matchSimple[3]?.toUpperCase()
      return finalizeNormalized({
        grossWeight: weightVal,
        rawUnitToken: matchSimple[2],
        isStable: statusFlag !== 'US',
        isOverload: false,
      })
    }

    const looksLikeUnitlessNumeric = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:\s+(?:ST|US))?$/i.test(trimmed) ||
      /^(?:ST|US|OL)\s*,\s*[A-Z0-9]+\s*,\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*$/i.test(trimmed) ||
      /^=\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*$/.test(trimmed)

    return this.rejectFrame(
      looksLikeUnitlessNumeric ? 'MISSING_UNIT' : 'MALFORMED_FRAME',
      looksLikeUnitlessNumeric
        ? `Scale frame is missing an explicit unit (KG or LITERS/L/LTR): "${trimmed}".`
        : `Malformed or partial scale frame: "${trimmed}".`,
      trimmed
    )
  }

  public ingestSerialChunk(chunk: string, nowMs = Date.now()): ScaleReading[] {
    this.partialChunkBuffer += chunk
    if (this.partialChunkBuffer.length > 4096) {
      this.partialChunkBuffer = ''
      this.rejectFrame('MALFORMED_FRAME', 'Scale serial buffer overflowed before delimiter.', '')
      return []
    }

    const lines = this.partialChunkBuffer.split(/[\r\n]+/)
    this.partialChunkBuffer = lines.pop() || ''

    const accepted: ScaleReading[] = []
    for (const line of lines) {
      if (!line.trim()) continue
      const capture = createRawCaptureRecord({
        deviceType: 'SCALE',
        modelTarget: 'DIGITAL_SCALE_RS232',
        rawAscii: line,
        protocolSettings: this.protocolSettings,
        verifiedOnPhysicalHardware: false,
      })
      this.rawCaptures = [capture, ...this.rawCaptures].slice(0, 100)

      const trimmed = line.trim()
      if (
        this.lastAcceptedFrame &&
        this.lastAcceptedFrame.rawFrame === trimmed &&
        nowMs - this.lastAcceptedFrame.atMs <= 1500
      ) {
        this.lastRejected = {
          reasonCode: 'DUPLICATE_FRAME',
          detail: 'Duplicate scale frame suppressed within debounce window.',
          rawFrame: trimmed,
          timestamp: new Date(nowMs).toISOString(),
        }
        continue
      }

      const reading = this.parseFrame(line)
      if (reading) {
        if (reading.isStable && !reading.isOverload) {
          this.lastAcceptedFrame = { rawFrame: trimmed, atMs: nowMs }
        }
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
      this.emitStatus('ERROR', err.message || 'Error reading scale serial stream')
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

  public onReading(listener: ScaleReadingListener): () => void {
    this.readingListeners.add(listener)
    return () => {
      this.readingListeners.delete(listener)
    }
  }

  public onStatus(listener: ScaleStatusListener): () => void {
    this.statusListeners.add(listener)
    return () => {
      this.statusListeners.delete(listener)
    }
  }

  private emitReading(reading: ScaleReading): void {
    for (const listener of this.readingListeners) {
      try {
        listener(reading)
      } catch (err) {
        console.error('[ScaleDriver] Listener error:', err)
      }
    }
  }

  private emitStatus(status: 'CONNECTED' | 'DISCONNECTED' | 'ERROR', message?: string): void {
    for (const listener of this.statusListeners) {
      try {
        listener(status, message)
      } catch (err) {
        console.error('[ScaleDriver] Status listener error:', err)
      }
    }
  }
}

export const scaleDriver = new ScaleDriver()
