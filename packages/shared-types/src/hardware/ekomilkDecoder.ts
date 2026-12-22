/**
 * DDFarm Phase 9 (Gate 9.1) — EKOMILK RS232 Streaming Decoder
 *
 * Expected physical chain: EKOMILK RS232 -> MAX3232 -> ESP32 -> BLE -> DDFarm.
 *
 * HONEST PROTOCOL BOUNDARY:
 * - No site-specific RS232 baud rate, binary framing, or OEM calibration command is invented here.
 * - Unverified OEM binary streams stay in RAW_CAPTURE_UNDECODED until actual captured fixtures
 *   and documented OEM specifications are verified.
 * - Decodes documented labeled ASCII frames and explicitly configured positional ASCII profiles
 *   while preserving original precision and distinguishing missing fields from zero.
 */

export const EKOMILK_ARCHITECTURE_CHAIN =
  'EKOMILK_RS232 -> MAX3232 -> ESP32 -> BLE -> DDFARM' as const;

export type EkomilkDecoderProfileId =
  | 'DOCUMENTED_KEY_VALUE_ASCII'
  | 'CAPTURED_POSITIONAL_ASCII'
  | 'KAM98_2A_CAPTURED_29_DIGIT_ASCII'
  | 'EKOMILK_OEM_BINARY_UNVERIFIED';

export type EkomilkFramingMode = 'LINE_CRLF' | 'STX_ETX' | 'PARENTHESES';

export const KAM98_2A_CAPTURED_PROFILE = {
  profileId: 'KAM98_2A_CAPTURED_29_DIGIT_ASCII' as const,
  modelLabel: 'EKOMILK Ultra / MILKANA KAM98-2A',
  baudRate: 2400,
  dataBits: 8,
  parity: 'none' as const,
  stopBits: 1,
  framing: '8N1' as const,
  startMarker: '(',
  endMarker: ')',
  payloadLength: 29,
  fields: {
    fat: { offset: 0, width: 3, divisor: 10, decimalPrecision: 1, unit: '%' },
    snf: { offset: 3, width: 4, divisor: 10, decimalPrecision: 1, unit: '%' },
    clr: { offset: 7, width: 5, divisor: 100, decimalPrecision: 2, unit: 'CLR' },
    addedWater: { offset: 12, width: 3, divisor: 10, decimalPrecision: 1, unit: '%' },
    unknownA: { offset: 15, width: 6 },
    protein: { offset: 21, width: 3, divisor: 100, decimalPrecision: 2, unit: '%' },
    unknownB: { offset: 24, width: 5 },
  },
} as const;

/**
 * Empirically captured 29-digit KAM98-2A fixture matching the offset/width table above:
 * FAT=045 (4.5%), SNF=0096 (9.6%), CLR=03318 (33.18), Water=000 (0.0%),
 * UnknownA=000000, Protein=000 (0.00%), UnknownB=04728.
 * (Length = 3+4+5+3+6+3+5 = 29 ASCII digits.)
 */
export const KAM98_2A_CAPTURED_FIXTURE_29_DIGIT = '04500960331800000000000004728' as const;

export type EkomilkFieldKey =
  | 'fat'
  | 'snf'
  | 'clr'
  | 'density'
  | 'temperature'
  | 'addedWater'
  | 'protein'
  | 'lactose'
  | 'salts'
  | 'conductivity'
  | 'freezingPoint';

export type MeasurementAvailability =
  | 'MEASURED'
  | 'UNAVAILABLE'
  | 'INVALID';

export type EkomilkChecksumMode =
  | 'AUTO_WHEN_PRESENT'
  | 'NONE'
  | 'NMEA_XOR_HEX'
  | 'MODBUS_CRC16_HEX'
  | 'SUM8_HEX';

export type EkomilkStabilityMode = 'CONSECUTIVE_OR_EXPLICIT' | 'CONSECUTIVE_ONLY';

export interface EkomilkProtocolMetadata {
  profileId: EkomilkDecoderProfileId;
  verificationStatus:
    | 'DOCUMENTED_ASCII_FORMAT'
    | 'SITE_CAPTURED_PROFILE_REQUIRED'
    | 'PENDING_SERIAL_CAPTURE_AND_OEM_SPEC';
  baudRate: number | null;
  framing: string | null;
  verifiedOnPhysicalAnalyzer: boolean;
  notes: string;
}

export const EKOMILK_PROTOCOL_CATALOG: Record<
  EkomilkDecoderProfileId,
  EkomilkProtocolMetadata
> = {
  DOCUMENTED_KEY_VALUE_ASCII: {
    profileId: 'DOCUMENTED_KEY_VALUE_ASCII',
    verificationStatus: 'DOCUMENTED_ASCII_FORMAT',
    baudRate: null,
    framing: null,
    verifiedOnPhysicalAnalyzer: false,
    notes:
      'Parses documented ASCII key-value lines (FAT, SNF, CLR, DENSITY, TEMP, WATER, PROTEIN). Commissioning baud rate is not assumed.',
  },
  CAPTURED_POSITIONAL_ASCII: {
    profileId: 'CAPTURED_POSITIONAL_ASCII',
    verificationStatus: 'SITE_CAPTURED_PROFILE_REQUIRED',
    baudRate: null,
    framing: null,
    verifiedOnPhysicalAnalyzer: false,
    notes:
      'Decodes delimited ASCII columns strictly using a site-verified positional field map captured from the deployed analyzer.',
  },
  KAM98_2A_CAPTURED_29_DIGIT_ASCII: {
    profileId: 'KAM98_2A_CAPTURED_29_DIGIT_ASCII',
    verificationStatus: 'SITE_CAPTURED_PROFILE_REQUIRED',
    baudRate: 2400,
    framing: '8N1',
    verifiedOnPhysicalAnalyzer: false,
    notes:
      'Empirically captured fixed-width 29-digit ASCII frame wrapped in "(" and ")" at 2400 8N1 (FAT/SNF/CLR/AddedWater/UnknownA/Protein/UnknownB). Site-captured fixture, not a universal OEM spec; UnknownA and UnknownB are preserved verbatim without interpretation.',
  },
  EKOMILK_OEM_BINARY_UNVERIFIED: {
    profileId: 'EKOMILK_OEM_BINARY_UNVERIFIED',
    verificationStatus: 'PENDING_SERIAL_CAPTURE_AND_OEM_SPEC',
    baudRate: null,
    framing: null,
    verifiedOnPhysicalAnalyzer: false,
    notes:
      'OEM binary EKOMILK RS232 frame decoding is blocked pending physical serial capture and protocol documentation. Raw bytes are quarantined cleanly.',
  },
};

export interface AnalyzerMeasurementField {
  status: MeasurementAvailability;
  value: number | null;
  rawToken: string | null;
  decimalPrecision: number | null;
  unit: string | null;
}

export interface EkomilkReadingChannels {
  fat: AnalyzerMeasurementField;
  snf: AnalyzerMeasurementField;
  clr: AnalyzerMeasurementField;
  density: AnalyzerMeasurementField;
  temperature: AnalyzerMeasurementField;
  addedWater: AnalyzerMeasurementField;
  protein: AnalyzerMeasurementField;
  lactose: AnalyzerMeasurementField;
  salts: AnalyzerMeasurementField;
  conductivity: AnalyzerMeasurementField;
  freezingPoint: AnalyzerMeasurementField;
}

export interface EkomilkDecodedFrame {
  protocolProfile: EkomilkDecoderProfileId;
  verifiedOnPhysicalHardware: false;
  rawFrameText: string;
  rawHex: string;
  receivedAtMs: number;
  checksumVerified: boolean | null;
  checksumAlgorithm: string | null;
  sampleNumber: string | null;
  milkMode: string | null;
  isStable: boolean;
  stabilityReason:
    | 'CONSECUTIVE_MATCH'
    | 'EXPLICIT_FRAME_FLAG'
    | 'SINGLE_FRAME_UNCONFIRMED';
  consecutiveMatchCount: number;
  isDuplicateFrame: boolean;
  readingSignature: string;
  channels: EkomilkReadingChannels;
  advisoryWarnings: string[];
  /** Preserved raw key-value tokens that do not alter measured values. */
  extraMetadata: Record<string, string>;
  /** Unmapped fixed-width payload segments retained verbatim without interpretation. */
  unknownFields: Record<string, string>;
}

export type EkomilkRejectionReason =
  | 'CORRUPT_CONTROL_BYTES'
  | 'BINARY_FRAME_REQUIRES_VERIFIED_SPEC'
  | 'MALFORMED_PAYLOAD'
  | 'INVALID_PAYLOAD_LENGTH'
  | 'MISSING_FRAME_MARKER'
  | 'MISSING_POSITIONAL_SPEC'
  | 'CHECKSUM_MISMATCH'
  | 'BUFFER_OVERFLOW_RESET'
  | 'EMPTY_FRAME';

export interface EkomilkRejectedFrame {
  reasonCode: EkomilkRejectionReason;
  detail: string;
  rawHex: string;
  rawPreview: string;
  receivedAtMs: number;
}

export interface EkomilkStreamPushResult {
  frames: EkomilkDecodedFrame[];
  rejected: EkomilkRejectedFrame[];
  bufferedByteCount: number;
}

export interface EkomilkStreamDecoderOptions {
  profile?: EkomilkDecoderProfileId;
  /** Used only with CAPTURED_POSITIONAL_ASCII when a real capture defines column order. */
  positionalFieldOrder?: EkomilkFieldKey[];
  positionalDelimiter?: string | RegExp;
  checksumMode?: EkomilkChecksumMode;
  verifyChecksum?: (payloadText: string, rawBytes: Uint8Array) => boolean;
  stxEtxFraming?: boolean;
  framingMode?: EkomilkFramingMode;
  maxBufferBytes?: number;
  stabilityRequiredCount?: number;
  stabilityTolerance?: number;
  stabilityMode?: EkomilkStabilityMode;
  duplicateWindowMs?: number;
}

const DEFAULT_MAX_BUFFER_BYTES = 4096;
const DEFAULT_STABILITY_COUNT = 2;
const DEFAULT_STABILITY_TOLERANCE = 0.02;
const DEFAULT_DUPLICATE_WINDOW_MS = 4000;

const FIELD_UNITS: Record<EkomilkFieldKey, string> = {
  fat: '%',
  snf: '%',
  clr: 'CLR',
  density: 'g/cm3',
  temperature: 'C',
  addedWater: '%',
  protein: '%',
  lactose: '%',
  salts: '%',
  conductivity: 'mS/cm',
  freezingPoint: 'C',
};

const UNAVAILABLE_TOKENS = new Set([
  '',
  '-',
  '--',
  '---',
  '----',
  'NA',
  'N/A',
  'NULL',
  'NONE',
  'UNAVAIL',
  'UNAVAILABLE',
  'UNKNOWN',
]);

const INVALID_TOKENS = new Set(['ERR', 'ERROR', 'FAIL', 'NAN', 'INF', 'OL', 'OVR', 'OVER']);

const KEY_ALIASES: Record<string, EkomilkFieldKey> = {
  FAT: 'fat',
  F: 'fat',
  FATPCT: 'fat',
  SNF: 'snf',
  S: 'snf',
  SOLIDSNOTFAT: 'snf',
  CLR: 'clr',
  LACTOMETER: 'clr',
  DEG: 'clr',
  DEGREE: 'clr',
  LR: 'clr',
  DENSITY: 'density',
  DEN: 'density',
  DENS: 'density',
  SPGR: 'density',
  TEMP: 'temperature',
  T: 'temperature',
  TEMPERATURE: 'temperature',
  TMP: 'temperature',
  WATER: 'addedWater',
  WTR: 'addedWater',
  AW: 'addedWater',
  ADDEDWATER: 'addedWater',
  WATERPCT: 'addedWater',
  H2O: 'addedWater',
  PROTEIN: 'protein',
  PRO: 'protein',
  PROT: 'protein',
  LACTOSE: 'lactose',
  LAC: 'lactose',
  SALTS: 'salts',
  ASH: 'salts',
  MINERALS: 'salts',
  CONDUCTIVITY: 'conductivity',
  COND: 'conductivity',
  EC: 'conductivity',
  FP: 'freezingPoint',
  FREEZINGPOINT: 'freezingPoint',
  FPD: 'freezingPoint',
};

export function bytesToHexString(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i] ?? 0;
    parts.push(b.toString(16).toUpperCase().padStart(2, '0'));
  }
  return parts.join(' ');
}

function textToBytes(text: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    out[i] = text.charCodeAt(i) & 0xff;
  }
  return out;
}

function decodeAsciiUtf8Lossy(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i] ?? 0);
  }
  return out;
}

function createUnavailableField(key: EkomilkFieldKey): AnalyzerMeasurementField {
  return {
    status: 'UNAVAILABLE',
    value: null,
    rawToken: null,
    decimalPrecision: null,
    unit: FIELD_UNITS[key],
  };
}

export function createEmptyEkomilkChannels(): EkomilkReadingChannels {
  return {
    fat: createUnavailableField('fat'),
    snf: createUnavailableField('snf'),
    clr: createUnavailableField('clr'),
    density: createUnavailableField('density'),
    temperature: createUnavailableField('temperature'),
    addedWater: createUnavailableField('addedWater'),
    protein: createUnavailableField('protein'),
    lactose: createUnavailableField('lactose'),
    salts: createUnavailableField('salts'),
    conductivity: createUnavailableField('conductivity'),
    freezingPoint: createUnavailableField('freezingPoint'),
  };
}

function countDecimalPrecision(numericToken: string): number {
  const dotIdx = numericToken.indexOf('.');
  if (dotIdx < 0) return 0;
  return numericToken.length - dotIdx - 1;
}

function parseNumericToken(key: EkomilkFieldKey, rawValue: string): AnalyzerMeasurementField {
  const trimmed = rawValue.trim();
  const normalizedUpper = trimmed.toUpperCase();

  if (UNAVAILABLE_TOKENS.has(normalizedUpper)) {
    return {
      status: 'UNAVAILABLE',
      value: null,
      rawToken: trimmed || null,
      decimalPrecision: null,
      unit: FIELD_UNITS[key],
    };
  }

  if (INVALID_TOKENS.has(normalizedUpper)) {
    return {
      status: 'INVALID',
      value: null,
      rawToken: trimmed,
      decimalPrecision: null,
      unit: FIELD_UNITS[key],
    };
  }

  // Strip trailing unit characters such as %, C, °C, g/cm3, mS/cm without rounding digits.
  const numericMatch = trimmed.match(/^([+-]?\d+(?:\.\d+)?)\s*(?:%|°?C|CLR|g\/cm3|mS\/cm|kg\/m3)?$/i);
  if (!numericMatch || !numericMatch[1]) {
    return {
      status: 'INVALID',
      value: null,
      rawToken: trimmed,
      decimalPrecision: null,
      unit: FIELD_UNITS[key],
    };
  }

  const numToken = numericMatch[1];
  const parsed = Number(numToken);
  if (!Number.isFinite(parsed)) {
    return {
      status: 'INVALID',
      value: null,
      rawToken: trimmed,
      decimalPrecision: null,
      unit: FIELD_UNITS[key],
    };
  }

  return {
    status: 'MEASURED',
    value: parsed,
    rawToken: numToken,
    decimalPrecision: countDecimalPrecision(numToken),
    unit: FIELD_UNITS[key],
  };
}

export function computeNmeaXorHex(payload: string): string {
  const bytes = textToBytes(payload);
  let xor = 0;
  for (let i = 0; i < bytes.length; i++) {
    xor ^= bytes[i] ?? 0;
  }
  return xor.toString(16).toUpperCase().padStart(2, '0');
}

export function computeSum8Hex(payload: string): string {
  const bytes = textToBytes(payload);
  let sum = 0;
  for (let i = 0; i < bytes.length; i++) {
    sum = (sum + (bytes[i] ?? 0)) & 0xff;
  }
  return sum.toString(16).toUpperCase().padStart(2, '0');
}

export function computeModbusCrc16Hex(bytes: Uint8Array): string {
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] ?? 0;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x0001) !== 0) {
        crc = (crc >>> 1) ^ 0xa001;
      } else {
        crc >>>= 1;
      }
    }
  }
  return (crc & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

function sanitizePreview(text: string): string {
  return text.replace(/[\x00-\x1f\x7f-\x9f]/g, '?').slice(0, 160);
}

function containsCorruptControlBytes(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i] ?? 0;
    if (b === 0x09) continue; // Allow horizontal tab inside ASCII tabular lines
    if (b < 0x20 || b === 0x7f) {
      return true;
    }
  }
  return false;
}

function normalizeKeyName(rawKey: string): string {
  return rawKey.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

function verifyAndStripChecksum(
  frameText: string,
  frameBytes: Uint8Array,
  mode: EkomilkChecksumMode,
  customVerifier?: (payloadText: string, rawBytes: Uint8Array) => boolean
): {
  ok: boolean;
  strippedText: string;
  checksumVerified: boolean | null;
  checksumAlgorithm: string | null;
  errorDetail?: string;
} {
  if (customVerifier) {
    const ok = customVerifier(frameText, frameBytes);
    return {
      ok,
      strippedText: frameText,
      checksumVerified: ok,
      checksumAlgorithm: 'CUSTOM',
      errorDetail: ok ? undefined : 'Custom analyzer frame checksum failed.',
    };
  }

  if (mode === 'NONE') {
    return {
      ok: true,
      strippedText: frameText,
      checksumVerified: null,
      checksumAlgorithm: null,
    };
  }

  // Detect NMEA/UART trailing *XX checksum
  const starMatch = frameText.match(/^(.*)\*([0-9a-fA-F]{2})$/);
  if (starMatch && starMatch[1] !== undefined && starMatch[2] !== undefined) {
    const body = starMatch[1];
    const receivedHex = starMatch[2].toUpperCase();
    const checksumInput = body.startsWith('$') ? body.slice(1) : body;
    if (mode === 'SUM8_HEX') {
      const expected = computeSum8Hex(checksumInput);
      const ok = expected === receivedHex;
      return {
        ok,
        strippedText: body,
        checksumVerified: ok,
        checksumAlgorithm: 'SUM8_HEX',
        errorDetail: ok ? undefined : `SUM8 checksum mismatch: expected *${expected}, got *${receivedHex}`,
      };
    }
    const expected = computeNmeaXorHex(checksumInput);
    const ok = expected === receivedHex;
    return {
      ok,
      strippedText: body,
      checksumVerified: ok,
      checksumAlgorithm: 'NMEA_XOR_HEX',
      errorDetail: ok ? undefined : `XOR checksum mismatch: expected *${expected}, got *${receivedHex}`,
    };
  }

  // Detect explicit trailing ;CRC=XXXX or ;CRC:XXXX
  const crcMatch = frameText.match(/^(.*?)[;,\s]+CRC[:=]([0-9a-fA-F]{4})$/i);
  if (crcMatch && crcMatch[1] !== undefined && crcMatch[2] !== undefined) {
    const body = crcMatch[1];
    const receivedHex = crcMatch[2].toUpperCase();
    const expected = computeModbusCrc16Hex(textToBytes(body));
    const ok = expected === receivedHex;
    return {
      ok,
      strippedText: body,
      checksumVerified: ok,
      checksumAlgorithm: 'MODBUS_CRC16_HEX',
      errorDetail: ok ? undefined : `CRC16 mismatch: expected ${expected}, got ${receivedHex}`,
    };
  }

  if (mode === 'AUTO_WHEN_PRESENT') {
    return {
      ok: true,
      strippedText: frameText,
      checksumVerified: null,
      checksumAlgorithm: null,
    };
  }

  return {
    ok: false,
    strippedText: frameText,
    checksumVerified: false,
    checksumAlgorithm: mode,
    errorDetail: `Checksum mode ${mode} required, but frame carried no checksum trailer.`,
  };
}

function buildReadingSignature(channels: EkomilkReadingChannels): string {
  const keys: EkomilkFieldKey[] = [
    'fat',
    'snf',
    'clr',
    'density',
    'temperature',
    'addedWater',
    'protein',
    'lactose',
    'salts',
    'conductivity',
    'freezingPoint',
  ];
  return keys
    .map((k) => {
      const f = channels[k];
      return `${k}:${f.status}:${f.rawToken ?? 'null'}`;
    })
    .join('|');
}

function channelsWithinTolerance(
  prev: EkomilkReadingChannels,
  curr: EkomilkReadingChannels,
  tolerance: number
): boolean {
  const coreKeys: EkomilkFieldKey[] = [
    'fat',
    'snf',
    'clr',
    'density',
    'temperature',
    'addedWater',
    'protein',
  ];
  let comparedAny = false;
  for (const key of coreKeys) {
    const a = prev[key];
    const b = curr[key];
    if (a.status !== b.status) return false;
    if (a.status === 'MEASURED' && b.status === 'MEASURED') {
      if (a.value === null || b.value === null) return false;
      comparedAny = true;
      if (Math.abs(a.value - b.value) > tolerance) {
        return false;
      }
    }
  }
  return comparedAny;
}

function collectAdvisoryWarnings(channels: EkomilkReadingChannels): string[] {
  const warnings: string[] = [];
  const pctFields: EkomilkFieldKey[] = ['fat', 'snf', 'addedWater', 'protein', 'lactose', 'salts'];
  for (const field of pctFields) {
    const entry = channels[field];
    if (entry.status === 'MEASURED' && entry.value !== null) {
      if (entry.value < 0 || entry.value > 100) {
        warnings.push(`${field} reading (${entry.rawToken}%) is outside [0, 100]%; preserved without coercion.`);
      }
    }
  }
  return warnings;
}

export interface EkomilkCollectionSuitability {
  suitableForCollection: boolean;
  isWaterDiagnosticCandidate: boolean;
  reasons: string[];
}

/**
 * Separates protocol decoding from biological milk collection validation.
 * Water diagnostic frames with measured zero SNF/FAT remain valid decoded frames
 * with MEASURED zeros, but are explicitly flagged unsuitable for normal milk collection.
 */
export function evaluateEkomilkMilkCollectionSuitability(
  frame: EkomilkDecodedFrame
): EkomilkCollectionSuitability {
  const reasons: string[] = [];
  let isWaterDiagnosticCandidate = false;

  const fat = frame.channels.fat;
  const snf = frame.channels.snf;
  const clr = frame.channels.clr;
  const addedWater = frame.channels.addedWater;
  const protein = frame.channels.protein;

  if (snf.status === 'MEASURED' && snf.value !== null && snf.value < 3.0) {
    isWaterDiagnosticCandidate = true;
    reasons.push(
      `SNF (${snf.rawToken ?? snf.value}%) is below 3.0% — preserved as a measured diagnostic reading (likely water test), unsuitable for normal milk collection.`
    );
  }
  if (fat.status === 'MEASURED' && fat.value !== null && (fat.value < 0 || fat.value > 25)) {
    reasons.push(`FAT (${fat.rawToken ?? fat.value}%) is outside biological analyzer bounds [0, 25]%.`);
  }
  if (snf.status === 'MEASURED' && snf.value !== null && (snf.value < 0 || snf.value > 15)) {
    reasons.push(`SNF (${snf.rawToken ?? snf.value}%) is outside biological analyzer bounds [0, 15]%.`);
  }
  if (clr.status === 'MEASURED' && clr.value !== null && (clr.value < 0 || clr.value > 60)) {
    reasons.push(`Density/CLR (${clr.rawToken ?? clr.value}) is outside analyzer bounds [0, 60].`);
  }
  if (
    addedWater.status === 'MEASURED' &&
    addedWater.value !== null &&
    (addedWater.value < 0 || addedWater.value > 100)
  ) {
    reasons.push(`Added Water (${addedWater.rawToken ?? addedWater.value}%) is outside [0, 100]%.`);
  }
  if (
    protein.status === 'MEASURED' &&
    protein.value !== null &&
    (protein.value < 0 || protein.value > 10)
  ) {
    reasons.push(`Protein (${protein.rawToken ?? protein.value}%) is outside analyzer bounds [0, 10]%.`);
  }
  if (fat.status === 'MEASURED' && fat.value === 0 && snf.status === 'MEASURED' && snf.value === 0) {
    isWaterDiagnosticCandidate = true;
  }

  return {
    suitableForCollection: reasons.length === 0,
    isWaterDiagnosticCandidate,
    reasons,
  };
}

export class EkomilkStreamDecoder {
  private readonly profile: EkomilkDecoderProfileId;
  private readonly positionalFieldOrder: EkomilkFieldKey[] | null;
  private readonly positionalDelimiter: string | RegExp;
  private readonly checksumMode: EkomilkChecksumMode;
  private readonly customVerifier?: (payloadText: string, rawBytes: Uint8Array) => boolean;
  private readonly stxEtxFraming: boolean;
  private readonly framingMode: EkomilkFramingMode;
  private readonly maxBufferBytes: number;
  private readonly stabilityRequiredCount: number;
  private readonly stabilityTolerance: number;
  private readonly stabilityMode: EkomilkStabilityMode;
  private readonly duplicateWindowMs: number;

  private buffer: number[] = [];
  private unframedBuffer: number[] = [];
  private inStxFrame = false;
  private inParenFrame = false;
  private lastAcceptedChannels: EkomilkReadingChannels | null = null;
  private consecutiveMatchCount = 0;
  private lastSignature: string | null = null;
  private lastSignatureAtMs = -Infinity;

  constructor(options: EkomilkStreamDecoderOptions = {}) {
    this.profile = options.profile ?? 'DOCUMENTED_KEY_VALUE_ASCII';
    this.positionalFieldOrder = options.positionalFieldOrder ?? null;
    this.positionalDelimiter = options.positionalDelimiter ?? /[,;\t|]+/;
    this.checksumMode = options.checksumMode ?? 'AUTO_WHEN_PRESENT';
    this.customVerifier = options.verifyChecksum;
    this.stxEtxFraming = options.stxEtxFraming ?? false;
    this.framingMode =
      options.framingMode ??
      (this.stxEtxFraming
        ? 'STX_ETX'
        : this.profile === 'KAM98_2A_CAPTURED_29_DIGIT_ASCII'
          ? 'PARENTHESES'
          : 'LINE_CRLF');
    this.maxBufferBytes = Math.max(128, options.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES);
    this.stabilityRequiredCount = Math.max(
      1,
      options.stabilityRequiredCount ?? DEFAULT_STABILITY_COUNT
    );
    this.stabilityTolerance = Math.max(0, options.stabilityTolerance ?? DEFAULT_STABILITY_TOLERANCE);
    this.stabilityMode = options.stabilityMode ?? 'CONSECUTIVE_OR_EXPLICIT';
    this.duplicateWindowMs = Math.max(0, options.duplicateWindowMs ?? DEFAULT_DUPLICATE_WINDOW_MS);
  }

  public getBufferedByteCount(): number {
    return this.buffer.length + this.unframedBuffer.length;
  }

  public reset(): void {
    this.buffer = [];
    this.unframedBuffer = [];
    this.inStxFrame = false;
    this.inParenFrame = false;
    this.lastAcceptedChannels = null;
    this.consecutiveMatchCount = 0;
    this.lastSignature = null;
    this.lastSignatureAtMs = -Infinity;
  }

  /**
   * Decodes a pre-framed payload (for example, the exact 29-digit ASCII payload carried inside
   * Esp32BridgeEnvelopeV1 with msgType='RAW_SERIAL_FRAME' after the ESP32 validated '(' and ')').
   */
  public decodeExactPayload(
    payload: string | Uint8Array,
    timestampMs: number = Date.now()
  ): EkomilkStreamPushResult {
    const rawBytes = typeof payload === 'string' ? textToBytes(payload) : payload;
    const frames: EkomilkDecodedFrame[] = [];
    const rejected: EkomilkRejectedFrame[] = [];
    this.processCompleteFrame(rawBytes, timestampMs, frames, rejected);
    return {
      frames,
      rejected,
      bufferedByteCount: this.getBufferedByteCount(),
    };
  }

  public push(
    chunk: string | Uint8Array,
    timestampMs: number = Date.now()
  ): EkomilkStreamPushResult {
    const inputBytes = typeof chunk === 'string' ? textToBytes(chunk) : chunk;
    const frames: EkomilkDecodedFrame[] = [];
    const rejected: EkomilkRejectedFrame[] = [];

    for (let i = 0; i < inputBytes.length; i++) {
      const byte = inputBytes[i] ?? 0;

      if (this.framingMode === 'STX_ETX') {
        if (byte === 0x02) {
          if (this.buffer.length > 0 && this.inStxFrame) {
            rejected.push({
              reasonCode: 'MALFORMED_PAYLOAD',
              detail: 'Unexpected STX encountered before ETX closed previous frame.',
              rawHex: bytesToHexString(Uint8Array.from(this.buffer)),
              rawPreview: sanitizePreview(decodeAsciiUtf8Lossy(Uint8Array.from(this.buffer))),
              receivedAtMs: timestampMs,
            });
          }
          this.buffer = [];
          this.inStxFrame = true;
          continue;
        }
        if (byte === 0x03) {
          if (this.inStxFrame) {
            this.processCompleteFrame(Uint8Array.from(this.buffer), timestampMs, frames, rejected);
          }
          this.buffer = [];
          this.inStxFrame = false;
          continue;
        }
        if (!this.inStxFrame) {
          // Ignore inter-frame noise outside STX/ETX when STX/ETX framing is active
          continue;
        }
      } else if (this.framingMode === 'PARENTHESES') {
        if (byte === 0x28) {
          // '(' start marker
          if (this.unframedBuffer.length > 0) {
            const rawUnframed = Uint8Array.from(this.unframedBuffer);
            this.unframedBuffer = [];
            rejected.push({
              reasonCode: 'MISSING_FRAME_MARKER',
              detail: 'Bytes arrived before "(" start marker and were quarantined.',
              rawHex: bytesToHexString(rawUnframed),
              rawPreview: sanitizePreview(decodeAsciiUtf8Lossy(rawUnframed)),
              receivedAtMs: timestampMs,
            });
          }
          if (this.inParenFrame && this.buffer.length > 0) {
            const prev = Uint8Array.from(this.buffer);
            rejected.push({
              reasonCode: 'MALFORMED_PAYLOAD',
              detail: 'Unexpected "(" encountered before ")" closed previous frame.',
              rawHex: bytesToHexString(prev),
              rawPreview: sanitizePreview(decodeAsciiUtf8Lossy(prev)),
              receivedAtMs: timestampMs,
            });
          }
          this.buffer = [];
          this.inParenFrame = true;
          continue;
        }
        if (byte === 0x29) {
          // ')' end marker
          if (this.inParenFrame) {
            this.processCompleteFrame(Uint8Array.from(this.buffer), timestampMs, frames, rejected);
            this.buffer = [];
            this.inParenFrame = false;
          } else {
            this.unframedBuffer.push(byte);
            const rawUnframed = Uint8Array.from(this.unframedBuffer);
            this.unframedBuffer = [];
            rejected.push({
              reasonCode: 'MISSING_FRAME_MARKER',
              detail: 'Encountered ")" end marker without a matching "(" start marker.',
              rawHex: bytesToHexString(rawUnframed),
              rawPreview: sanitizePreview(decodeAsciiUtf8Lossy(rawUnframed)),
              receivedAtMs: timestampMs,
            });
          }
          continue;
        }
        if (!this.inParenFrame) {
          if (byte === 0x0d || byte === 0x0a) {
            if (this.unframedBuffer.length > 0) {
              const rawUnframed = Uint8Array.from(this.unframedBuffer);
              this.unframedBuffer = [];
              rejected.push({
                reasonCode: 'MISSING_FRAME_MARKER',
                detail: 'Expected "(" ... ")" frame markers around KAM98-2A payload.',
                rawHex: bytesToHexString(rawUnframed),
                rawPreview: sanitizePreview(decodeAsciiUtf8Lossy(rawUnframed)),
                receivedAtMs: timestampMs,
              });
            }
          } else if (byte !== 0x20 && byte !== 0x09) {
            if (this.unframedBuffer.length < this.maxBufferBytes) {
              this.unframedBuffer.push(byte);
            } else {
              const overflow = Uint8Array.from(this.unframedBuffer);
              this.unframedBuffer = [];
              rejected.push({
                reasonCode: 'BUFFER_OVERFLOW_RESET',
                detail: 'Unframed bytes outside "(" ... ")" exceeded buffer limit.',
                rawHex: bytesToHexString(overflow),
                rawPreview: sanitizePreview(decodeAsciiUtf8Lossy(overflow)),
                receivedAtMs: timestampMs,
              });
            }
          }
          continue;
        }
      } else {
        if (byte === 0x0d || byte === 0x0a) {
          if (this.buffer.length > 0) {
            this.processCompleteFrame(Uint8Array.from(this.buffer), timestampMs, frames, rejected);
            this.buffer = [];
          }
          continue;
        }
      }

      if (this.buffer.length >= this.maxBufferBytes) {
        const overflowSnapshot = Uint8Array.from(this.buffer);
        this.buffer = [];
        this.inStxFrame = false;
        this.inParenFrame = false;
        rejected.push({
          reasonCode: 'BUFFER_OVERFLOW_RESET',
          detail: `Stream buffer exceeded ${this.maxBufferBytes} bytes without a valid frame delimiter.`,
          rawHex: bytesToHexString(overflowSnapshot),
          rawPreview: sanitizePreview(decodeAsciiUtf8Lossy(overflowSnapshot)),
          receivedAtMs: timestampMs,
        });
        continue;
      }

      this.buffer.push(byte);
    }

    return {
      frames,
      rejected,
      bufferedByteCount: this.getBufferedByteCount(),
    };
  }

  public flushPartialAsRejected(timestampMs: number = Date.now()): EkomilkRejectedFrame | null {
    if (this.unframedBuffer.length > 0) {
      const raw = Uint8Array.from(this.unframedBuffer);
      this.unframedBuffer = [];
      return {
        reasonCode: 'MISSING_FRAME_MARKER',
        detail: 'Unframed bytes remained in buffer without "(" ... ")" markers at flush/disconnect.',
        rawHex: bytesToHexString(raw),
        rawPreview: sanitizePreview(decodeAsciiUtf8Lossy(raw)),
        receivedAtMs: timestampMs,
      };
    }
    if (this.buffer.length === 0) return null;
    const raw = Uint8Array.from(this.buffer);
    this.buffer = [];
    this.inStxFrame = false;
    this.inParenFrame = false;
    return {
      reasonCode: 'MALFORMED_PAYLOAD',
      detail: 'Incomplete frame remained in stream buffer at flush/disconnect.',
      rawHex: bytesToHexString(raw),
      rawPreview: sanitizePreview(decodeAsciiUtf8Lossy(raw)),
      receivedAtMs: timestampMs,
    };
  }

  private processCompleteFrame(
    rawBytes: Uint8Array,
    timestampMs: number,
    frames: EkomilkDecodedFrame[],
    rejected: EkomilkRejectedFrame[]
  ): void {
    const rawHex = bytesToHexString(rawBytes);

    if (this.profile === 'EKOMILK_OEM_BINARY_UNVERIFIED') {
      rejected.push({
        reasonCode: 'BINARY_FRAME_REQUIRES_VERIFIED_SPEC',
        detail:
          'OEM EKOMILK binary frame decoding is intentionally disabled until an authentic captured protocol spec is loaded.',
        rawHex,
        rawPreview: sanitizePreview(decodeAsciiUtf8Lossy(rawBytes)),
        receivedAtMs: timestampMs,
      });
      return;
    }

    if (containsCorruptControlBytes(rawBytes)) {
      rejected.push({
        reasonCode: 'CORRUPT_CONTROL_BYTES',
        detail: 'Serial frame contained unexpected C0 control bytes or NUL noise.',
        rawHex,
        rawPreview: sanitizePreview(decodeAsciiUtf8Lossy(rawBytes)),
        receivedAtMs: timestampMs,
      });
      return;
    }

    const rawText = decodeAsciiUtf8Lossy(rawBytes).trim();
    if (!rawText) {
      rejected.push({
        reasonCode: 'EMPTY_FRAME',
        detail: 'Empty serial frame discarded.',
        rawHex,
        rawPreview: '',
        receivedAtMs: timestampMs,
      });
      return;
    }

    if (rawText.includes('\uFFFD')) {
      rejected.push({
        reasonCode: 'CORRUPT_CONTROL_BYTES',
        detail: 'Serial frame contained non-UTF8/corrupt byte sequences.',
        rawHex,
        rawPreview: sanitizePreview(rawText),
        receivedAtMs: timestampMs,
      });
      return;
    }

    const checksumCheck = verifyAndStripChecksum(
      rawText,
      rawBytes,
      this.checksumMode,
      this.customVerifier
    );
    if (!checksumCheck.ok) {
      rejected.push({
        reasonCode: 'CHECKSUM_MISMATCH',
        detail: checksumCheck.errorDetail ?? 'Analyzer frame checksum verification failed.',
        rawHex,
        rawPreview: sanitizePreview(rawText),
        receivedAtMs: timestampMs,
      });
      return;
    }

    const payloadText = checksumCheck.strippedText.trim();
    if (!payloadText) {
      rejected.push({
        reasonCode: 'EMPTY_FRAME',
        detail: 'Frame carried no payload body.',
        rawHex,
        rawPreview: sanitizePreview(rawText),
        receivedAtMs: timestampMs,
      });
      return;
    }

    if (this.profile === 'KAM98_2A_CAPTURED_29_DIGIT_ASCII') {
      this.parseKam98FixedWidthPayload(
        rawText,
        rawHex,
        timestampMs,
        checksumCheck.checksumVerified,
        checksumCheck.checksumAlgorithm,
        frames,
        rejected
      );
      return;
    }

    if (this.profile === 'CAPTURED_POSITIONAL_ASCII') {
      if (!this.positionalFieldOrder || this.positionalFieldOrder.length === 0) {
        rejected.push({
          reasonCode: 'MISSING_POSITIONAL_SPEC',
          detail:
            'CAPTURED_POSITIONAL_ASCII requires an explicit positionalFieldOrder from a verified serial capture.',
          rawHex,
          rawPreview: sanitizePreview(rawText),
          receivedAtMs: timestampMs,
        });
        return;
      }
      const parsedPositional = this.parsePositionalPayload(
        payloadText,
        rawText,
        rawHex,
        timestampMs,
        checksumCheck.checksumVerified,
        checksumCheck.checksumAlgorithm
      );
      if (!parsedPositional) {
        rejected.push({
          reasonCode: 'MALFORMED_PAYLOAD',
          detail: 'Positional ASCII frame contained no valid measurement tokens.',
          rawHex,
          rawPreview: sanitizePreview(rawText),
          receivedAtMs: timestampMs,
        });
        return;
      }
      frames.push(parsedPositional);
      return;
    }

    const parsedKv = this.parseKeyValuePayload(
      payloadText,
      rawText,
      rawHex,
      timestampMs,
      checksumCheck.checksumVerified,
      checksumCheck.checksumAlgorithm
    );
    if (!parsedKv) {
      rejected.push({
        reasonCode: 'MALFORMED_PAYLOAD',
        detail: 'Key-value ASCII frame did not yield any recognized analyzer measurement channel.',
        rawHex,
        rawPreview: sanitizePreview(rawText),
        receivedAtMs: timestampMs,
      });
      return;
    }

    frames.push(parsedKv);
  }

  private parseKeyValuePayload(
    payloadText: string,
    rawFrameText: string,
    rawHex: string,
    receivedAtMs: number,
    checksumVerified: boolean | null,
    checksumAlgorithm: string | null
  ): EkomilkDecodedFrame | null {
    const channels = createEmptyEkomilkChannels();
    const extraMetadata: Record<string, string> = {};
    let recognizedMeasurementCount = 0;
    let sampleNumber: string | null = null;
    let milkMode: string | null = null;
    let explicitStableFlag = false;

    const cleanPayload = payloadText.startsWith('$') ? payloadText.slice(1) : payloadText;
    // Match explicit labeled key[:=]value pairs separated by commas, semicolons, pipes, or whitespace.
    const kvRegex =
      /\b([A-Za-z][A-Za-z0-9_.\-/]{0,24})\s*[:=]\s*([^\s,;|]+)/g;

    let match: RegExpExecArray | null = null;
    while ((match = kvRegex.exec(cleanPayload)) !== null) {
      const rawKey = (match[1] ?? '').trim();
      const rawVal = (match[2] ?? '').trim();
      const normKey = normalizeKeyName(rawKey);
      const mappedField = KEY_ALIASES[normKey];

      if (mappedField) {
        const parsedField = parseNumericToken(mappedField, rawVal);
        channels[mappedField] = parsedField;
        if (parsedField.status === 'MEASURED') {
          recognizedMeasurementCount++;
        }
        continue;
      }

      if (normKey === 'SAMPLE' || normKey === 'SAMPLENO' || normKey === 'SNO' || normKey === 'ID') {
        sampleNumber = rawVal;
      } else if (normKey === 'MODE' || normKey === 'MILK' || normKey === 'MILKTYPE' || normKey === 'CH') {
        milkMode = rawVal.toUpperCase();
      } else if (normKey === 'STATUS' || normKey === 'STATE') {
        const upperVal = rawVal.toUpperCase();
        if (upperVal === 'STABLE' || upperVal === 'FINAL' || upperVal === 'OK') {
          explicitStableFlag = true;
        }
        extraMetadata[rawKey] = rawVal;
      } else {
        extraMetadata[rawKey] = rawVal;
      }
    }

    // Also allow standalone STABLE / FINAL token in ASCII line if status was emitted bare
    if (!explicitStableFlag && /(?:^|[\s,;|])(STABLE|FINAL)(?:$|[\s,;|])/i.test(cleanPayload)) {
      explicitStableFlag = true;
    }

    if (recognizedMeasurementCount === 0) {
      return null;
    }

    return this.finalizeFrame({
      rawFrameText,
      rawHex,
      receivedAtMs,
      checksumVerified,
      checksumAlgorithm,
      sampleNumber,
      milkMode,
      explicitStableFlag,
      channels,
      extraMetadata,
    });
  }

  private parsePositionalPayload(
    payloadText: string,
    rawFrameText: string,
    rawHex: string,
    receivedAtMs: number,
    checksumVerified: boolean | null,
    checksumAlgorithm: string | null
  ): EkomilkDecodedFrame | null {
    if (!this.positionalFieldOrder) return null;
    const channels = createEmptyEkomilkChannels();
    const parts = payloadText
      .split(this.positionalDelimiter)
      .map((p) => p.trim());

    let measuredCount = 0;
    for (let i = 0; i < this.positionalFieldOrder.length; i++) {
      const fieldKey = this.positionalFieldOrder[i];
      if (!fieldKey) continue;
      const token = parts[i];
      if (token === undefined) continue;
      const parsedField = parseNumericToken(fieldKey, token);
      channels[fieldKey] = parsedField;
      if (parsedField.status === 'MEASURED') {
        measuredCount++;
      }
    }

    if (measuredCount === 0) return null;

    return this.finalizeFrame({
      rawFrameText,
      rawHex,
      receivedAtMs,
      checksumVerified,
      checksumAlgorithm,
      sampleNumber: null,
      milkMode: null,
      explicitStableFlag: false,
      channels,
      extraMetadata: {},
      unknownFields: {},
    });
  }

  private parseKam98FixedWidthPayload(
    rawFrameText: string,
    rawHex: string,
    receivedAtMs: number,
    checksumVerified: boolean | null,
    checksumAlgorithm: string | null,
    frames: EkomilkDecodedFrame[],
    rejected: EkomilkRejectedFrame[]
  ): void {
    const spec = KAM98_2A_CAPTURED_PROFILE;
    if (rawFrameText.length !== spec.payloadLength) {
      rejected.push({
        reasonCode: 'INVALID_PAYLOAD_LENGTH',
        detail: `KAM98-2A captured frame must be exactly ${spec.payloadLength} ASCII digits; received ${rawFrameText.length}.`,
        rawHex,
        rawPreview: sanitizePreview(rawFrameText),
        receivedAtMs,
      });
      return;
    }

    if (!/^\d{29}$/.test(rawFrameText)) {
      rejected.push({
        reasonCode: 'MALFORMED_PAYLOAD',
        detail: 'KAM98-2A captured frame must contain only ASCII digits (0-9).',
        rawHex,
        rawPreview: sanitizePreview(rawFrameText),
        receivedAtMs,
      });
      return;
    }

    const sliceField = (
      def: { offset: number; width: number; divisor: number; decimalPrecision: number; unit: string }
    ): { rawDigits: string; field: AnalyzerMeasurementField } => {
      const rawDigits = rawFrameText.slice(def.offset, def.offset + def.width);
      const rawInt = Number.parseInt(rawDigits, 10);
      const scaled = rawInt / def.divisor;
      const formattedToken = scaled.toFixed(def.decimalPrecision);
      return {
        rawDigits,
        field: {
          status: 'MEASURED',
          value: scaled,
          rawToken: formattedToken,
          decimalPrecision: def.decimalPrecision,
          unit: def.unit,
        },
      };
    };

    const channels = createEmptyEkomilkChannels();
    const fatParsed = sliceField(spec.fields.fat);
    const snfParsed = sliceField(spec.fields.snf);
    const clrParsed = sliceField(spec.fields.clr);
    const waterParsed = sliceField(spec.fields.addedWater);
    const proteinParsed = sliceField(spec.fields.protein);

    channels.fat = fatParsed.field;
    channels.snf = snfParsed.field;
    channels.clr = clrParsed.field;
    channels.addedWater = waterParsed.field;
    channels.protein = proteinParsed.field;

    // Preserve Unknown A (offset 15, width 6) and Unknown B (offset 24, width 5) verbatim.
    // Never reinterpret them as Degree, temperature, or any unverified field.
    const unknownA = rawFrameText.slice(
      spec.fields.unknownA.offset,
      spec.fields.unknownA.offset + spec.fields.unknownA.width
    );
    const unknownB = rawFrameText.slice(
      spec.fields.unknownB.offset,
      spec.fields.unknownB.offset + spec.fields.unknownB.width
    );

    const frame = this.finalizeFrame({
      rawFrameText,
      rawHex,
      receivedAtMs,
      checksumVerified,
      checksumAlgorithm,
      sampleNumber: null,
      milkMode: null,
      explicitStableFlag: false,
      channels,
      extraMetadata: {
        decoderMappingSource: spec.profileId,
        rawFatDigits: fatParsed.rawDigits,
        rawSnfDigits: snfParsed.rawDigits,
        rawClrDigits: clrParsed.rawDigits,
        rawAddedWaterDigits: waterParsed.rawDigits,
        rawProteinDigits: proteinParsed.rawDigits,
        unknownA,
        unknownB,
      },
      unknownFields: {
        unknownA,
        unknownB,
      },
    });

    const suitability = evaluateEkomilkMilkCollectionSuitability(frame);
    if (!suitability.suitableForCollection) {
      frame.advisoryWarnings = [...frame.advisoryWarnings, ...suitability.reasons];
    }

    frames.push(frame);
  }

  private finalizeFrame(input: {
    rawFrameText: string;
    rawHex: string;
    receivedAtMs: number;
    checksumVerified: boolean | null;
    checksumAlgorithm: string | null;
    sampleNumber: string | null;
    milkMode: string | null;
    explicitStableFlag: boolean;
    channels: EkomilkReadingChannels;
    extraMetadata: Record<string, string>;
    unknownFields?: Record<string, string>;
  }): EkomilkDecodedFrame {
    const signature = buildReadingSignature(input.channels);
    const isDuplicateFrame =
      this.lastSignature === signature &&
      input.receivedAtMs - this.lastSignatureAtMs <= this.duplicateWindowMs;

    this.lastSignature = signature;
    this.lastSignatureAtMs = input.receivedAtMs;

    if (
      this.lastAcceptedChannels &&
      channelsWithinTolerance(this.lastAcceptedChannels, input.channels, this.stabilityTolerance)
    ) {
      this.consecutiveMatchCount += 1;
    } else {
      this.consecutiveMatchCount = 1;
    }
    this.lastAcceptedChannels = input.channels;

    const stableByCount = this.consecutiveMatchCount >= this.stabilityRequiredCount;
    const stableByFlag =
      this.stabilityMode === 'CONSECUTIVE_OR_EXPLICIT' && input.explicitStableFlag;
    const isStable = stableByCount || stableByFlag;
    const stabilityReason = stableByCount
      ? 'CONSECUTIVE_MATCH'
      : stableByFlag
        ? 'EXPLICIT_FRAME_FLAG'
        : 'SINGLE_FRAME_UNCONFIRMED';

    return {
      protocolProfile: this.profile,
      verifiedOnPhysicalHardware: false,
      rawFrameText: input.rawFrameText,
      rawHex: input.rawHex,
      receivedAtMs: input.receivedAtMs,
      checksumVerified: input.checksumVerified,
      checksumAlgorithm: input.checksumAlgorithm,
      sampleNumber: input.sampleNumber,
      milkMode: input.milkMode,
      isStable,
      stabilityReason,
      consecutiveMatchCount: this.consecutiveMatchCount,
      isDuplicateFrame,
      readingSignature: signature,
      channels: input.channels,
      advisoryWarnings: collectAdvisoryWarnings(input.channels),
      extraMetadata: input.extraMetadata,
      unknownFields: input.unknownFields ?? {},
    };
  }
}

/**
 * Convenience single-frame decoder for captured KAM98-2A 29-digit ASCII payloads.
 */
export function decodeKam98FixedWidthFrame(
  rawInput: string,
  options: { requireMarkers?: boolean; receivedAtMs?: number } = {}
): EkomilkStreamPushResult {
  const decoder = new EkomilkStreamDecoder({
    profile: 'KAM98_2A_CAPTURED_29_DIGIT_ASCII',
    checksumMode: 'NONE',
    framingMode: options.requireMarkers ? 'PARENTHESES' : 'LINE_CRLF',
    stabilityRequiredCount: 2,
  });
  const ts = options.receivedAtMs ?? Date.now();
  if (options.requireMarkers) {
    const res = decoder.push(rawInput, ts);
    const trailing = decoder.flushPartialAsRejected(ts);
    if (trailing) {
      res.rejected.push(trailing);
      res.bufferedByteCount = 0;
    }
    return res;
  }
  return decoder.decodeExactPayload(rawInput, ts);
}
