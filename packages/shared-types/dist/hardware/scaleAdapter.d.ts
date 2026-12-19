/**
 * DDFarm Phase 9 (Gate 9.3) — Modular Digital Weighing Scale Adapter
 *
 * CRITICAL INVARIANTS:
 * - Never assume all weighing scales use the same serial or Bluetooth protocol.
 * - Never convert KG to LITERS (or LITERS to KG). Keep measurementUnit strictly separated.
 * - Explicit calibration metadata, stability status, zero/tare state, duplicate packet
 *   detection, disconnect recovery, and invalid measurement rejection.
 */
export type ScaleProtocolProfileId = 'GENERIC_ASCII_KEY_VALUE' | 'SERIAL_ST_GS_ASCII' | 'MT_SICS_LINE' | 'CUSTOM_UNVERIFIED_CAPTURE';
export type ScaleMeasurementUnit = 'KG' | 'LITERS' | 'UNKNOWN';
export type ScaleStabilityStatus = 'STABLE' | 'UNSTABLE' | 'OVERLOAD' | 'UNDERLOAD' | 'ZERO' | 'INVALID';
export type ScaleTareMode = 'GROSS' | 'NET' | 'UNKNOWN';
export type ScaleConnectionStatus = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING' | 'ERROR';
export interface ScaleProtocolMetadata {
    profileId: ScaleProtocolProfileId;
    vendorNotes: string;
    baudRate: number | null;
    verifiedOnPhysicalScale: boolean;
}
export declare const SCALE_PROTOCOL_CATALOG: Record<ScaleProtocolProfileId, ScaleProtocolMetadata>;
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
    reasonCode: 'UNVERIFIED_SCALE_PROTOCOL' | 'OVERLOAD' | 'UNDERLOAD' | 'INVALID_NEGATIVE_WEIGHT' | 'MALFORMED_FRAME' | 'MISSING_REQUIRED_UNIT' | 'NON_FINITE_VALUE';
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
export declare function validateScaleUnitCompatibility(scaleUnit: ScaleMeasurementUnit, expectedUnit: 'KG' | 'LITERS'): ScaleUnitCompatibilityResult;
/**
 * Explicit supported-unit normalization layer.
 * Preserves documented mass ('KG') and volume ('LITERS') units strictly separately.
 * Never performs implicit KG-to-LITER conversions and never defaults unknown units to 'KG'.
 */
export declare function normalizeScaleUnit(rawUnit: string | undefined | null): ScaleMeasurementUnit;
/**
 * Resolves the dairy's expected collection measurement unit ('KG' or 'LITERS')
 * from chart pricing unit or explicit dairy configuration without inventing defaults.
 */
export declare function resolveExpectedScaleUnit(input?: {
    pricingUnit?: string | null;
    measurementUnit?: string | null;
} | null): 'KG' | 'LITERS' | null;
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
export declare class ScaleStreamAdapter {
    private readonly profile;
    private readonly requireExplicitUnit;
    private readonly duplicateWindowMs;
    private readonly maxNegativeTolerance;
    private calibrationMetadata;
    private connectionStatus;
    private lastDisconnectReason;
    private buffer;
    private lastSignature;
    private lastSignatureAtMs;
    private lastReading;
    constructor(options?: ScaleStreamAdapterOptions);
    setConnectionStatus(status: ScaleConnectionStatus, reason?: string): void;
    getState(): {
        connectionStatus: ScaleConnectionStatus;
        lastDisconnectReason: string | null;
        lastReading: ScaleDecodedReading | null;
        calibrationMetadata: ScaleCalibrationMetadata | null;
    };
    updateCalibrationMetadata(next: ScaleCalibrationMetadata | null): void;
    reset(): void;
    push(chunk: string | Uint8Array, timestampMs?: number): ScaleStreamPushResult;
    private parseLine;
}
//# sourceMappingURL=scaleAdapter.d.ts.map