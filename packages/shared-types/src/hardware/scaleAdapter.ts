/**
 * DDFarm Phase 9 (Gate 9.3) — Modular Digital Weighing Scale Adapter
 *
 * CRITICAL INVARIANTS:
 * - Never assume all weighing scales use the same serial or Bluetooth protocol.
 * - Never convert KG to LITERS (or LITERS to KG). Keep measurementUnit strictly separated.
 * - Explicit calibration metadata, stability status, zero/tare state, duplicate packet
 *   detection, disconnect recovery, and invalid measurement rejection.
 */

export type ScaleProtocolProfileId =
  | 'GENERIC_ASCII_KEY_VALUE'
  | 'SERIAL_ST_GS_ASCII'
  | 'MT_SICS_LINE'
  | 'CUSTOM_UNVERIFIED_CAPTURE';

export type ScaleMeasurementUnit = 'KG' | 'LITERS' | 'UNKNOWN';

export type ScaleStabilityStatus =
  | 'STABLE'
  | 'UNSTABLE'
  | 'OVERLOAD'
  | 'UNDERLOAD'
  | 'ZERO'
  | 'INVALID';

export type ScaleTareMode = 'GROSS' | 'NET' | 'UNKNOWN';

export type ScaleConnectionStatus =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'ERROR';

export interface ScaleProtocolMetadata {
  profileId: ScaleProtocolProfileId;
  vendorNotes: string;
  baudRate: number | null;
  verifiedOnPhysicalScale: boolean;
}

export const SCALE_PROTOCOL_CATALOG: Record<
  ScaleProtocolProfileId,
  ScaleProtocolMetadata
> = {
  GENERIC_ASCII_KEY_VALUE: {
    profileId: 'GENERIC_ASCII_KEY_VALUE',
    vendorNotes: 'Labeled ASCII lines (e.g. WT:12.45 kg STABLE TARE:0.50). Configurable baud rate.',
    baudRate: null,
    verifiedOnPhysicalScale: false,
  },
  SERIAL_ST_GS_ASCII: {
    profileId: 'SERIAL_ST_GS_ASCII',
    vendorNotes:
      'Fixed-prefix serial ASCII frames (ST,GS,+ 12.450kg / US,NT,...). Site scale verification pending.',
    baudRate: null,
    verifiedOnPhysicalScale: false,
  },
  MT_SICS_LINE: {
    profileId: 'MT_SICS_LINE',
    vendorNotes: 'Mettler-Toledo / Ohaus SICS standard ASCII lines (S S, S D, S +, S -, S I).',
    baudRate: null,
    verifiedOnPhysicalScale: false,
  },
  CUSTOM_UNVERIFIED_CAPTURE: {
    profileId: 'CUSTOM_UNVERIFIED_CAPTURE',
    vendorNotes:
      'Quarantines unverified proprietary scale frames without fabricating weight values.',
    baudRate: null,
    verifiedOnPhysicalScale: false,
  },
};

export interface ScaleCalibrationMetadata {
  certificateId: string | null;
  calibratedAt: string | null;
  calibrationDueAt: string | null;
  verificationStatus: 'VERIFIED_LOG' | 'UNVERIFIED' | 'OVERDUE';
  maxCapacityKg: number | null;
  divisionResolution: number | null;
  accuracyClass: string | null;
}

export interface ScaleDecodedReading {
  protocolProfile: ScaleProtocolProfileId;
  verifiedOnPhysicalHardware: false;
  unit: ScaleMeasurementUnit;
  weight: number | null;
  rawWeightToken: string | null;
  decimalPrecision: number | null;
  stability: ScaleStabilityStatus;
  tareMode: ScaleTareMode;
  tareWeight: number | null;
  isZero: boolean;
  isDuplicate: boolean;
  readingSignature: string;
  calibrationMetadata: ScaleCalibrationMetadata | null;
  rawFrameText: string;
  receivedAtMs: number;
}

export interface ScaleRejectedFrame {
  reasonCode:
    | 'UNVERIFIED_SCALE_PROTOCOL'
    | 'OVERLOAD'
    | 'UNDERLOAD'
    | 'INVALID_NEGATIVE_WEIGHT'
    | 'MALFORMED_FRAME'
    | 'MISSING_REQUIRED_UNIT'
    | 'NON_FINITE_VALUE';
  detail: string;
  rawFrameText: string;
  receivedAtMs: number;
}

export interface ScaleUnitCompatibilityResult {
  compatible: boolean;
  reasonCode: 'EXACT_MATCH' | 'UNIT_MISMATCH_BLOCKED' | 'SCALE_UNIT_UNKNOWN';
  scaleUnit: ScaleMeasurementUnit;
  expectedUnit: 'KG' | 'LITERS';
  message: string;
}

/**
 * Enforces strict KG vs LITERS separation: NEVER converts KG to LITERS or vice versa.
 */
export function validateScaleUnitCompatibility(
  scaleUnit: ScaleMeasurementUnit,
  expectedUnit: 'KG' | 'LITERS'
): ScaleUnitCompatibilityResult {
  if (scaleUnit === 'UNKNOWN') {
    return {
      compatible: false,
      reasonCode: 'SCALE_UNIT_UNKNOWN',
      scaleUnit,
      expectedUnit,
      message: `Scale did not report a certified unit; cannot assume ${expectedUnit} without conversion.`,
    };
  }
  if (scaleUnit !== expectedUnit) {
    return {
      compatible: false,
      reasonCode: 'UNIT_MISMATCH_BLOCKED',
      scaleUnit,
      expectedUnit,
      message: `Unit mismatch: scale reported ${scaleUnit} while dairy collection expects ${expectedUnit}. Automatic KG/LITERS conversion is disabled.`,
    };
  }
  return {
    compatible: true,
    reasonCode: 'EXACT_MATCH',
    scaleUnit,
    expectedUnit,
    message: `Scale unit ${scaleUnit} matches collection unit ${expectedUnit}.`,
  };
}

/**
 * Explicit supported-unit normalization layer.
 * Preserves documented mass ('KG') and volume ('LITERS') units strictly separately.
 * Never performs implicit KG-to-LITER conversions and never defaults unknown units to 'KG'.
 */
export function normalizeScaleUnit(rawUnit: string | undefined | null): ScaleMeasurementUnit {
  if (!rawUnit) return 'UNKNOWN';
  const cleaned = rawUnit.trim().toUpperCase();
  if (
    cleaned === 'KG' ||
    cleaned === 'KGS' ||
    cleaned === 'KILOGRAM' ||
    cleaned === 'KILOGRAMS'
  ) {
    return 'KG';
  }
  if (
    cleaned === 'L' ||
    cleaned === 'LT' ||
    cleaned === 'LTR' ||
    cleaned === 'LTRS' ||
    cleaned === 'LITER' ||
    cleaned === 'LITERS' ||
    cleaned === 'LITRE' ||
    cleaned === 'LITRES'
  ) {
    return 'LITERS';
  }
  return 'UNKNOWN';
}

function normalizeUnitToken(rawUnit: string | undefined | null): ScaleMeasurementUnit {
  return normalizeScaleUnit(rawUnit);
}

/**
 * Resolves the dairy's expected collection measurement unit ('KG' or 'LITERS')
 * from chart pricing unit or explicit dairy configuration without inventing defaults.
 */
export function resolveExpectedScaleUnit(input?: {
  pricingUnit?: string | null;
  measurementUnit?: string | null;
} | null): 'KG' | 'LITERS' | null {
  if (!input) return null;
  const pricing = String(input.pricingUnit || '').trim().toUpperCase();
  if (pricing === 'PER_KG') return 'KG';
  if (pricing === 'PER_LITER' || pricing === 'PER_LITRE') return 'LITERS';

  const explicit = normalizeScaleUnit(input.measurementUnit);
  return explicit === 'UNKNOWN' ? null : explicit;
}

function countDecimals(token: string): number {
  const normalized = token.replace(/^[+-]/, '');
  const idx = normalized.indexOf('.');
  return idx < 0 ? 0 : normalized.length - idx - 1;
}

export interface ScaleReaderTransport {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  requestTare?(): Promise<void>;
  requestZero?(): Promise<void>;
  onData(cb: (chunk: string | Uint8Array) => void): () => void;
  onDisconnect?(cb: (reason?: string) => void): () => void;
}

export interface ScaleStreamAdapterOptions {
  profile?: ScaleProtocolProfileId;
  requireExplicitUnit?: boolean;
  duplicateWindowMs?: number;
  maxNegativeTolerance?: number;
  calibrationMetadata?: ScaleCalibrationMetadata | null;
}

export interface ScaleStreamPushResult {
  readings: ScaleDecodedReading[];
  rejected: ScaleRejectedFrame[];
}

export class ScaleStreamAdapter {
  private readonly profile: ScaleProtocolProfileId;
  private readonly requireExplicitUnit: boolean;
  private readonly duplicateWindowMs: number;
  private readonly maxNegativeTolerance: number;
  private calibrationMetadata: ScaleCalibrationMetadata | null;

  private connectionStatus: ScaleConnectionStatus = 'DISCONNECTED';
  private lastDisconnectReason: string | null = null;
  private buffer = '';
  private lastSignature: string | null = null;
  private lastSignatureAtMs = -Infinity;
  private lastReading: ScaleDecodedReading | null = null;

  constructor(options: ScaleStreamAdapterOptions = {}) {
    this.profile = options.profile ?? 'GENERIC_ASCII_KEY_VALUE';
    this.requireExplicitUnit = options.requireExplicitUnit ?? false;
    this.duplicateWindowMs = Math.max(0, options.duplicateWindowMs ?? 3000);
    this.maxNegativeTolerance = Math.max(0, options.maxNegativeTolerance ?? 0.005);
    this.calibrationMetadata = options.calibrationMetadata ?? null;
  }

  public setConnectionStatus(
    status: ScaleConnectionStatus,
    reason?: string
  ): void {
    this.connectionStatus = status;
    this.lastDisconnectReason = status === 'DISCONNECTED' || status === 'ERROR'
      ? (reason ?? null)
      : null;
    if (status === 'DISCONNECTED') {
      this.buffer = '';
    }
  }

  public getState(): {
    connectionStatus: ScaleConnectionStatus;
    lastDisconnectReason: string | null;
    lastReading: ScaleDecodedReading | null;
    calibrationMetadata: ScaleCalibrationMetadata | null;
  } {
    return {
      connectionStatus: this.connectionStatus,
      lastDisconnectReason: this.lastDisconnectReason,
      lastReading: this.lastReading,
      calibrationMetadata: this.calibrationMetadata,
    };
  }

  public updateCalibrationMetadata(next: ScaleCalibrationMetadata | null): void {
    this.calibrationMetadata = next;
  }

  public reset(): void {
    this.buffer = '';
    this.lastSignature = null;
    this.lastSignatureAtMs = -Infinity;
    this.lastReading = null;
  }

  public push(
    chunk: string | Uint8Array,
    timestampMs: number = Date.now()
  ): ScaleStreamPushResult {
    const text =
      typeof chunk === 'string'
        ? chunk
        : typeof TextDecoder !== 'undefined'
          ? new TextDecoder('utf-8', { fatal: false }).decode(chunk)
          : String.fromCharCode(...Array.from(chunk));

    this.buffer += text;
    if (this.buffer.length > 4096) {
      this.buffer = '';
      return {
        readings: [],
        rejected: [
          {
            reasonCode: 'MALFORMED_FRAME',
            detail: 'Scale serial buffer exceeded 4096 bytes without delimiter.',
            rawFrameText: '',
            receivedAtMs: timestampMs,
          },
        ],
      };
    }

    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() ?? '';

    const readings: ScaleDecodedReading[] = [];
    const rejected: ScaleRejectedFrame[] = [];

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      this.parseLine(trimmed, timestampMs, readings, rejected);
    }

    return { readings, rejected };
  }

  private parseLine(
    line: string,
    timestampMs: number,
    readings: ScaleDecodedReading[],
    rejected: ScaleRejectedFrame[]
  ): void {
    if (this.profile === 'CUSTOM_UNVERIFIED_CAPTURE') {
      rejected.push({
        reasonCode: 'UNVERIFIED_SCALE_PROTOCOL',
        detail: 'Scale protocol is unverified capture-only; weight decoding disabled.',
        rawFrameText: line,
        receivedAtMs: timestampMs,
      });
      return;
    }

    let unit: ScaleMeasurementUnit = 'UNKNOWN';
    let weight: number | null = null;
    let rawWeightToken: string | null = null;
    let stability: ScaleStabilityStatus = 'INVALID';
    let tareMode: ScaleTareMode = 'UNKNOWN';
    let tareWeight: number | null = null;

    if (this.profile === 'SERIAL_ST_GS_ASCII') {
      // Example: "ST,GS,+  12.450kg" or "US,NT,+   0.000 kg" or "OL,GS,-------"
      const m = line.match(
        /^(ST|US|OL|UL)\s*,\s*(GS|NT|TR)?\s*,\s*([+-]?\s*\d+(?:\.\d+)?|-+)\s*([a-zA-Z]{1,6})?$/i
      );
      if (!m) {
        rejected.push({
          reasonCode: 'MALFORMED_FRAME',
          detail: 'Line does not match SERIAL_ST_GS_ASCII pattern.',
          rawFrameText: line,
          receivedAtMs: timestampMs,
        });
        return;
      }
      const hdr = (m[1] ?? '').toUpperCase();
      const modeHdr = (m[2] ?? '').toUpperCase();
      const valRaw = (m[3] ?? '').replace(/\s+/g, '');
      const unitRaw = m[4];

      if (hdr === 'OL') {
        rejected.push({
          reasonCode: 'OVERLOAD',
          detail: 'Scale reported OVERLOAD (OL).',
          rawFrameText: line,
          receivedAtMs: timestampMs,
        });
        return;
      }
      if (hdr === 'UL') {
        rejected.push({
          reasonCode: 'UNDERLOAD',
          detail: 'Scale reported UNDERLOAD (UL).',
          rawFrameText: line,
          receivedAtMs: timestampMs,
        });
        return;
      }
      tareMode = modeHdr === 'NT' ? 'NET' : modeHdr === 'GS' ? 'GROSS' : 'UNKNOWN';
      stability = hdr === 'ST' ? 'STABLE' : 'UNSTABLE';
      unit = normalizeUnitToken(unitRaw);
      rawWeightToken = valRaw;
      weight = Number(valRaw);
    } else if (this.profile === 'MT_SICS_LINE') {
      // Mettler-Toledo SICS: "S S     12.45 kg", "S D     12.45 kg", "S +", "S -", "S I"
      const upper = line.toUpperCase();
      if (/^S\s+\+/.test(upper)) {
        rejected.push({
          reasonCode: 'OVERLOAD',
          detail: 'MT-SICS overload (S +).',
          rawFrameText: line,
          receivedAtMs: timestampMs,
        });
        return;
      }
      if (/^S\s+-/.test(upper)) {
        rejected.push({
          reasonCode: 'UNDERLOAD',
          detail: 'MT-SICS underload (S -).',
          rawFrameText: line,
          receivedAtMs: timestampMs,
        });
        return;
      }
      if (/^S\s+I/.test(upper)) {
        rejected.push({
          reasonCode: 'MALFORMED_FRAME',
          detail: 'MT-SICS invalid/busy status (S I).',
          rawFrameText: line,
          receivedAtMs: timestampMs,
        });
        return;
      }
      const m = line.match(/^S\s+([SD])\s+([+-]?\s*\d+(?:\.\d+)?)\s*([a-zA-Z]{1,6})?$/i);
      if (!m) {
        rejected.push({
          reasonCode: 'MALFORMED_FRAME',
          detail: 'Line does not match MT_SICS_LINE format.',
          rawFrameText: line,
          receivedAtMs: timestampMs,
        });
        return;
      }
      stability = (m[1] ?? '').toUpperCase() === 'S' ? 'STABLE' : 'UNSTABLE';
      rawWeightToken = (m[2] ?? '').replace(/\s+/g, '');
      weight = Number(rawWeightToken);
      unit = normalizeUnitToken(m[3]);
      tareMode = 'NET';
    } else {
      // GENERIC_ASCII_KEY_VALUE: "WT:12.45 kg STABLE TARE:0.50" or "WEIGHT=12.45,UNIT=KG,STATUS=UNSTABLE"
      const upper = line.toUpperCase();
      if (/\b(OVERLOAD|OL|ERR)\b/.test(upper)) {
        rejected.push({
          reasonCode: upper.includes('OVERLOAD') || /\bOL\b/.test(upper)
            ? 'OVERLOAD'
            : 'MALFORMED_FRAME',
          detail: `Scale reported error/overload token in "${line}".`,
          rawFrameText: line,
          receivedAtMs: timestampMs,
        });
        return;
      }
      const wtMatch =
        line.match(/(?:\b(?:WT|WEIGHT|NET|W)\s*[:=]\s*)([+-]?\d+(?:\.\d+)?)\s*(kg|kgs|l|ltr|litre|liters)?/i) ??
        line.match(/^\s*([+-]?\d+(?:\.\d+)?)\s*(kg|kgs|l|ltr|litre|liters)\b/i);
      if (!wtMatch || !wtMatch[1]) {
        rejected.push({
          reasonCode: 'MALFORMED_FRAME',
          detail: 'No valid weight token found in scale ASCII line.',
          rawFrameText: line,
          receivedAtMs: timestampMs,
        });
        return;
      }
      rawWeightToken = wtMatch[1];
      weight = Number(rawWeightToken);
      const explicitUnitField = line.match(/\bUNIT\s*[:=]\s*([a-zA-Z]+)/i);
      unit = normalizeUnitToken(wtMatch[2] ?? explicitUnitField?.[1]);

      const tareMatch = line.match(/\bTARE\s*[:=]\s*([+-]?\d+(?:\.\d+)?)/i);
      if (tareMatch && tareMatch[1]) {
        const parsedTare = Number(tareMatch[1]);
        if (Number.isFinite(parsedTare)) tareWeight = parsedTare;
      }

      if (/\bUNSTABLE\b|\bDYNAMIC\b|\bMOTION\b/.test(upper)) {
        stability = 'UNSTABLE';
      } else if (/\bSTABLE\b|\bSTATIC\b/.test(upper)) {
        stability = 'STABLE';
      } else {
        stability = 'UNSTABLE';
      }

      if (/\bNET\b/.test(upper)) tareMode = 'NET';
      else if (/\bGROSS\b/.test(upper)) tareMode = 'GROSS';
    }

    if (weight === null || !Number.isFinite(weight)) {
      rejected.push({
        reasonCode: 'NON_FINITE_VALUE',
        detail: `Scale weight token "${String(rawWeightToken)}" is not finite.`,
        rawFrameText: line,
        receivedAtMs: timestampMs,
      });
      return;
    }

    if (weight < -this.maxNegativeTolerance) {
      rejected.push({
        reasonCode: 'INVALID_NEGATIVE_WEIGHT',
        detail: `Negative scale weight (${weight}) rejected outside zero-drift tolerance.`,
        rawFrameText: line,
        receivedAtMs: timestampMs,
      });
      return;
    }

    if (this.requireExplicitUnit && unit === 'UNKNOWN') {
      rejected.push({
        reasonCode: 'MISSING_REQUIRED_UNIT',
        detail: 'Scale reading did not specify KG or LITERS unit.',
        rawFrameText: line,
        receivedAtMs: timestampMs,
      });
      return;
    }

    const normalizedWeight = Math.abs(weight) <= this.maxNegativeTolerance ? 0 : weight;
    const isZero = normalizedWeight === 0;
    const readingSignature = `${this.profile}|${unit}|${rawWeightToken}|${stability}|${tareMode}`;
    const isDuplicate =
      this.lastSignature === readingSignature &&
      timestampMs - this.lastSignatureAtMs <= this.duplicateWindowMs;

    this.lastSignature = readingSignature;
    this.lastSignatureAtMs = timestampMs;

    const decoded: ScaleDecodedReading = {
      protocolProfile: this.profile,
      verifiedOnPhysicalHardware: false,
      unit,
      weight: normalizedWeight,
      rawWeightToken,
      decimalPrecision: rawWeightToken ? countDecimals(rawWeightToken) : null,
      stability: isZero && stability === 'STABLE' ? 'ZERO' : stability,
      tareMode,
      tareWeight,
      isZero,
      isDuplicate,
      readingSignature,
      calibrationMetadata: this.calibrationMetadata,
      rawFrameText: line,
      receivedAtMs: timestampMs,
    };

    this.lastReading = decoded;
    readings.push(decoded);
  }
}
