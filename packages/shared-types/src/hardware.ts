import {
  normalizeScaleUnit,
  type ScaleMeasurementUnit,
} from './hardware/scaleAdapter.js';

export type AnalyzerModelTarget = 'GENERIC_ASCII' | 'EKOMILK_ULTRA' | 'MILKANA_KAM98_2A'

export type ProtocolVerificationStatus =
  | 'GENERIC_ASCII_SUPPORTED'
  | 'MODEL_PROTOCOL_UNVERIFIED_EXPERIMENTAL'

export interface SerialPortSettings {
  baudRate: number | null
  dataBits: 7 | 8
  stopBits: 1 | 2
  parity: 'none' | 'even' | 'odd'
  configurationSource?: 'UNCONFIGURED' | 'OPERATOR_SELECTED' | 'MODEL_PROFILE'
}

export interface RawSerialCaptureRecord {
  id: string
  deviceType: 'ANALYZER' | 'SCALE' | 'RFID' | 'ESP32_BLE'
  modelTarget: string
  protocolSettings: SerialPortSettings
  rawAscii: string
  rawHex: string
  byteLength: number
  capturedAt: string
  verifiedOnPhysicalHardware: boolean
}

export interface DecodedAnalyzerReading {
  modelTarget: AnalyzerModelTarget
  protocolStatus: ProtocolVerificationStatus
  verifiedOnPhysicalHardware: boolean
  fat: number | null
  snf: number | null
  clrDensity: number | null
  temperatureCelsius: number | null
  addedWaterPercentage: number | null
  proteinPercentage: number | null
  isValid: boolean
  isDuplicate: boolean
  malformedReason: string | null
  rawFrame: string
  rawHex: string
  capturedAt: string
}

export interface DecodedScaleReading {
  weight: number
  tareWeight: number
  netWeight: number
  normalizedValue?: number | null
  unit: ScaleMeasurementUnit
  normalizedUnit?: ScaleMeasurementUnit
  rawUnitToken?: string | null
  isStable: boolean
  isOverload: boolean
  isDuplicate: boolean
  isValid: boolean
  malformedReason: string | null
  rawFrame: string
  capturedAt: string
}

export interface CalibrationSeparationCapability {
  mode: 'APP_SOFTWARE_OFFSET' | 'ANALYZER_DEVICE_CALIBRATION'
  title: string
  status: 'AVAILABLE' | 'BLOCKED_UNVERIFIED_PROTOCOL'
  modifiesAnalyzerHardware: boolean
  verifiedOnPhysicalHardware: boolean
  description: string
  blockerReason: string | null
}

export function getAnalyzerCalibrationCapabilities(
  modelTarget: AnalyzerModelTarget = 'EKOMILK_ULTRA'
): CalibrationSeparationCapability[] {
  return [
    {
      mode: 'APP_SOFTWARE_OFFSET',
      title: 'App Software Offset Adjustment (Local Display Only)',
      status: 'AVAILABLE',
      modifiesAnalyzerHardware: false,
      verifiedOnPhysicalHardware: true,
      description:
        'Applies a transparent, audited software offset inside DFarm before posting collection records. Does NOT write to or recalibrate the physical milk analyzer.',
      blockerReason: null,
    },
    {
      mode: 'ANALYZER_DEVICE_CALIBRATION',
      title: `Hardware Machine Calibration (${modelTarget})`,
      status: 'BLOCKED_UNVERIFIED_PROTOCOL',
      modifiesAnalyzerHardware: true,
      verifiedOnPhysicalHardware: false,
      description:
        'Stores zero/slope calibration coefficients directly into the analyzer EEPROM over RS232 -> MAX3232 -> ESP32.',
      blockerReason:
        'Blocked for safety: undocumented RS232 write/EEPROM calibration commands for EKOMILK Ultra / MILKANA KAM98-2A are not sent without bench-captured protocol specification and analyzer display verification.',
    },
  ]
}

export function stringToHex(input: string): string {
  const bytes: string[] = []
  for (let i = 0; i < input.length; i += 1) {
    bytes.push(input.charCodeAt(i).toString(16).padStart(2, '0').toUpperCase())
  }
  return bytes.join(' ')
}

export function createRawCaptureRecord(params: {
  id?: string
  deviceType: 'ANALYZER' | 'SCALE' | 'RFID' | 'ESP32_BLE'
  modelTarget: string
  rawAscii: string
  protocolSettings?: Partial<SerialPortSettings>
  verifiedOnPhysicalHardware?: boolean
}): RawSerialCaptureRecord {
  const clean = params.rawAscii
  return {
    id: params.id || `CAP-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    deviceType: params.deviceType,
    modelTarget: params.modelTarget,
    protocolSettings: {
      baudRate: params.protocolSettings?.baudRate ?? null,
      dataBits: params.protocolSettings?.dataBits ?? 8,
      stopBits: params.protocolSettings?.stopBits ?? 1,
      parity: params.protocolSettings?.parity ?? 'none',
      configurationSource: params.protocolSettings?.configurationSource,
    },
    rawAscii: clean,
    rawHex: stringToHex(clean),
    byteLength: clean.length,
    capturedAt: new Date().toISOString(),
    verifiedOnPhysicalHardware: Boolean(params.verifiedOnPhysicalHardware),
  }
}

/**
 * Decodes captured milk analyzer frames conservatively.
 * Never invents missing fields and flags malformed/partial/duplicate packets.
 */
export function parseAnalyzerFrameSample(
  rawFrame: string,
  options?: {
    modelTarget?: AnalyzerModelTarget
    previousFrame?: { rawFrame: string; capturedAtMs: number } | null
    duplicateWindowMs?: number
    nowMs?: number
    verifiedOnPhysicalHardware?: boolean
  }
): DecodedAnalyzerReading {
  const nowMs = options?.nowMs ?? Date.now()
  const modelTarget: AnalyzerModelTarget = options?.modelTarget ?? 'EKOMILK_ULTRA'
  const protocolStatus: ProtocolVerificationStatus =
    modelTarget === 'GENERIC_ASCII'
      ? 'GENERIC_ASCII_SUPPORTED'
      : 'MODEL_PROTOCOL_UNVERIFIED_EXPERIMENTAL'
  const rawHex = stringToHex(rawFrame)
  const trimmed = rawFrame.replace(/[\r\n\0]+/g, ' ').trim()

  if (!trimmed || trimmed.length < 5) {
    return {
      modelTarget,
      protocolStatus,
      verifiedOnPhysicalHardware: Boolean(options?.verifiedOnPhysicalHardware),
      fat: null,
      snf: null,
      clrDensity: null,
      temperatureCelsius: null,
      addedWaterPercentage: null,
      proteinPercentage: null,
      isValid: false,
      isDuplicate: false,
      malformedReason: 'Frame empty or partial (< 5 bytes).',
      rawFrame,
      rawHex,
      capturedAt: new Date(nowMs).toISOString(),
    }
  }

  // Reject binary/garbled frames (baud rate / RS232 framing mismatch)
  if (/[^\x20-\x7E\r\n\t]/.test(rawFrame)) {
    return {
      modelTarget,
      protocolStatus,
      verifiedOnPhysicalHardware: Boolean(options?.verifiedOnPhysicalHardware),
      fat: null,
      snf: null,
      clrDensity: null,
      temperatureCelsius: null,
      addedWaterPercentage: null,
      proteinPercentage: null,
      isValid: false,
      isDuplicate: false,
      malformedReason: 'Non-printable serial bytes detected — verify baud rate & MAX3232 RS232 levels.',
      rawFrame,
      rawHex,
      capturedAt: new Date(nowMs).toISOString(),
    }
  }

  const dupWindow = options?.duplicateWindowMs ?? 3000
  const isDuplicate = Boolean(
    options?.previousFrame &&
      options.previousFrame.rawFrame.trim() === trimmed &&
      nowMs - options.previousFrame.capturedAtMs <= dupWindow
  )

  const matchNum = (re: RegExp): number | null => {
    const m = trimmed.match(re)
    if (!m || !m[1]) return null
    const val = Number.parseFloat(m[1])
    return Number.isFinite(val) ? val : null
  }

  let fat = matchNum(/FAT\s*[:=]?\s*([+-]?\d+\.?\d*)/i)
  let snf = matchNum(/SNF\s*[:=]?\s*([+-]?\d+\.?\d*)/i)
  let clrDensity = matchNum(/(?:CLR|DEN|DENSITY)\s*[:=]?\s*([+-]?\d+\.?\d*)/i)
  let temperatureCelsius = matchNum(/(?:TEMP|TM)\s*[:=]?\s*([+-]?\d+\.?\d*)/i)
  let addedWaterPercentage = matchNum(/(?:WATER|WTR|H2O|AW)\s*[:=]?\s*([+-]?\d+\.?\d*)/i)
  let proteinPercentage = matchNum(/(?:PROT|PR)\s*[:=]?\s*([+-]?\d+\.?\d*)/i)

  if (fat === null && snf === null) {
    fat = matchNum(/\bF\s*[:=]?\s*(\d+\.?\d*)/i)
    snf = matchNum(/\bS\s*[:=]?\s*(\d+\.?\d*)/i)
    if (clrDensity === null) clrDensity = matchNum(/\bC\s*[:=]?\s*(\d+\.?\d*)/i)
    if (temperatureCelsius === null) temperatureCelsius = matchNum(/\bT\s*[:=]?\s*(\d+\.?\d*)/i)
    if (addedWaterPercentage === null) addedWaterPercentage = matchNum(/\bW\s*[:=]?\s*(\d+\.?\d*)/i)
  }

  const errors: string[] = []
  if (fat === null) errors.push('Missing FAT token')
  else if (fat < 0.5 || fat > 16.0) errors.push(`FAT out of plausible range (${fat})`)

  if (snf !== null && (snf < 4.0 || snf > 14.0)) errors.push(`SNF out of plausible range (${snf})`)
  if (clrDensity !== null && (clrDensity < 10.0 || clrDensity > 50.0)) errors.push(`CLR out of range (${clrDensity})`)
  if (addedWaterPercentage !== null && (addedWaterPercentage < 0 || addedWaterPercentage > 100)) {
    errors.push(`Added water % invalid (${addedWaterPercentage})`)
  }

  return {
    modelTarget,
    protocolStatus,
    verifiedOnPhysicalHardware: Boolean(options?.verifiedOnPhysicalHardware),
    fat,
    snf,
    clrDensity,
    temperatureCelsius,
    addedWaterPercentage,
    proteinPercentage,
    isValid: errors.length === 0 && !isDuplicate,
    isDuplicate,
    malformedReason: errors.length > 0 ? errors.join('; ') : isDuplicate ? 'Duplicate consecutive frame' : null,
    rawFrame,
    rawHex,
    capturedAt: new Date(nowMs).toISOString(),
  }
}

export function parseScaleFrameWithGuards(
  rawFrame: string,
  options?: {
    tareWeight?: number
    previousFrame?: { rawFrame: string; capturedAtMs: number } | null
    duplicateWindowMs?: number
    nowMs?: number
  }
): DecodedScaleReading {
  const nowMs = options?.nowMs ?? Date.now()
  const tare = Number(options?.tareWeight ?? 0)
  const trimmed = rawFrame.replace(/[\r\n\0]+/g, ' ').trim()
  const isDuplicate = Boolean(
    options?.previousFrame &&
      options.previousFrame.rawFrame.trim() === trimmed &&
      nowMs - options.previousFrame.capturedAtMs <= (options?.duplicateWindowMs ?? 1500)
  )

  const mStd = trimmed.match(/^(ST|US|OL)\s*,\s*[A-Z0-9]+\s*,\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*,\s*([A-Za-z]+)$/i)
  const mCompact = trimmed.match(/^=\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*\(\s*([A-Za-z]+)\s*\)$/i)
  const mSimple = trimmed.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*([A-Za-z]+)(?:\s+(ST|US))?$/i)

  let weight = 0
  let unit: ScaleMeasurementUnit = 'UNKNOWN'
  let rawUnitToken: string | null = null
  let isStable = false
  let isOverload = false
  let malformedReason: string | null = null

  if (/[^\x20-\x7E\r\n\t]/.test(rawFrame)) {
    malformedReason = 'Non-printable binary bytes detected in scale frame'
  } else if (mStd && mStd[1] && mStd[2] && mStd[3]) {
    const flag = mStd[1].toUpperCase()
    weight = Number.parseFloat(mStd[2])
    rawUnitToken = mStd[3]
    unit = normalizeScaleUnit(rawUnitToken)
    isStable = flag === 'ST'
    isOverload = flag === 'OL'
    if (unit === 'UNKNOWN') malformedReason = `Unsupported or ambiguous scale unit token: ${rawUnitToken}`
    else if (!Number.isFinite(weight) || weight < 0) malformedReason = 'Scale weight cannot be negative or non-finite'
    else if (isOverload) malformedReason = 'Scale overload detected (OL)'
    else if (!isStable) malformedReason = 'Weight reading is unstable (US)'
  } else if (mCompact && mCompact[1] && mCompact[2]) {
    weight = Number.parseFloat(mCompact[1])
    rawUnitToken = mCompact[2]
    unit = normalizeScaleUnit(rawUnitToken)
    isStable = true
    if (unit === 'UNKNOWN') malformedReason = `Unsupported or ambiguous scale unit token: ${rawUnitToken}`
    else if (!Number.isFinite(weight) || weight < 0) malformedReason = 'Scale weight cannot be negative or non-finite'
  } else if (mSimple && mSimple[1] && mSimple[2]) {
    weight = Number.parseFloat(mSimple[1])
    rawUnitToken = mSimple[2]
    unit = normalizeScaleUnit(rawUnitToken)
    const flag = mSimple[3]?.toUpperCase()
    isStable = flag !== 'US'
    if (unit === 'UNKNOWN') malformedReason = `Unsupported or ambiguous scale unit token: ${rawUnitToken}`
    else if (!Number.isFinite(weight) || weight < 0) malformedReason = 'Scale weight cannot be negative or non-finite'
    else if (!isStable) malformedReason = 'Weight reading is unstable (US)'
  } else {
    malformedReason = 'Unrecognized scale frame format or missing unit'
  }

  const rawNet = Number.isFinite(weight) && weight >= 0 ? Number((weight - tare).toFixed(3)) : -1
  if (!malformedReason && rawNet < 0) {
    malformedReason = 'Net weight after tare cannot be negative'
  }
  const netWeight = rawNet >= 0 ? rawNet : 0
  const isValid = malformedReason === null && !isDuplicate && unit !== 'UNKNOWN' && Number.isFinite(netWeight) && netWeight > 0

  return {
    weight: Number.isFinite(weight) && weight >= 0 ? weight : 0,
    tareWeight: tare,
    netWeight,
    normalizedValue: isValid ? netWeight : null,
    unit,
    normalizedUnit: unit,
    rawUnitToken,
    isStable,
    isOverload,
    isDuplicate,
    isValid,
    malformedReason: isDuplicate ? 'Duplicate scale reading blocked' : malformedReason,
    rawFrame,
    capturedAt: new Date(nowMs).toISOString(),
  }
}

/**
 * Reassembles MTU-fragmented BLE GATT UART chunks (e.g., Nordic UART Service / ESP32 BLE)
 * into clean line-delimited frames without corrupting split packets.
 */
export class BleGatewayFrameAssembler {
  private buffer = ''

  public pushChunk(chunk: string): string[] {
    this.buffer += chunk
    if (this.buffer.length > 8192) {
      this.buffer = this.buffer.slice(-4096)
    }
    const frames: string[] = []
    let idx = this.buffer.indexOf('\n')
    while (idx !== -1) {
      const line = this.buffer.slice(0, idx).replace(/\r$/, '').trim()
      this.buffer = this.buffer.slice(idx + 1)
      if (line.length > 0) frames.push(line)
      idx = this.buffer.indexOf('\n')
    }
    return frames
  }

  public reset(): void {
    this.buffer = ''
  }
}
