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
export declare const EKOMILK_ARCHITECTURE_CHAIN: "EKOMILK_RS232 -> MAX3232 -> ESP32 -> BLE -> DDFARM";
export type EkomilkDecoderProfileId = 'DOCUMENTED_KEY_VALUE_ASCII' | 'CAPTURED_POSITIONAL_ASCII' | 'EKOMILK_OEM_BINARY_UNVERIFIED';
export type EkomilkFieldKey = 'fat' | 'snf' | 'clr' | 'density' | 'temperature' | 'addedWater' | 'protein' | 'lactose' | 'salts' | 'conductivity' | 'freezingPoint';
export type MeasurementAvailability = 'MEASURED' | 'UNAVAILABLE' | 'INVALID';
export type EkomilkChecksumMode = 'AUTO_WHEN_PRESENT' | 'NONE' | 'NMEA_XOR_HEX' | 'MODBUS_CRC16_HEX' | 'SUM8_HEX';
export type EkomilkStabilityMode = 'CONSECUTIVE_OR_EXPLICIT' | 'CONSECUTIVE_ONLY';
export interface EkomilkProtocolMetadata {
    profileId: EkomilkDecoderProfileId;
    verificationStatus: 'DOCUMENTED_ASCII_FORMAT' | 'SITE_CAPTURED_PROFILE_REQUIRED' | 'PENDING_SERIAL_CAPTURE_AND_OEM_SPEC';
    baudRate: number | null;
    framing: string | null;
    verifiedOnPhysicalAnalyzer: boolean;
    notes: string;
}
export declare const EKOMILK_PROTOCOL_CATALOG: Record<EkomilkDecoderProfileId, EkomilkProtocolMetadata>;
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
    stabilityReason: 'CONSECUTIVE_MATCH' | 'EXPLICIT_FRAME_FLAG' | 'SINGLE_FRAME_UNCONFIRMED';
    consecutiveMatchCount: number;
    isDuplicateFrame: boolean;
    readingSignature: string;
    channels: EkomilkReadingChannels;
    advisoryWarnings: string[];
    /** Preserved raw key-value tokens that do not alter measured values. */
    extraMetadata: Record<string, string>;
}
export type EkomilkRejectionReason = 'CORRUPT_CONTROL_BYTES' | 'BINARY_FRAME_REQUIRES_VERIFIED_SPEC' | 'MALFORMED_PAYLOAD' | 'MISSING_POSITIONAL_SPEC' | 'CHECKSUM_MISMATCH' | 'BUFFER_OVERFLOW_RESET' | 'EMPTY_FRAME';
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
    maxBufferBytes?: number;
    stabilityRequiredCount?: number;
    stabilityTolerance?: number;
    stabilityMode?: EkomilkStabilityMode;
    duplicateWindowMs?: number;
}
export declare function bytesToHexString(bytes: Uint8Array): string;
export declare function createEmptyEkomilkChannels(): EkomilkReadingChannels;
export declare function computeNmeaXorHex(payload: string): string;
export declare function computeSum8Hex(payload: string): string;
export declare function computeModbusCrc16Hex(bytes: Uint8Array): string;
export declare class EkomilkStreamDecoder {
    private readonly profile;
    private readonly positionalFieldOrder;
    private readonly positionalDelimiter;
    private readonly checksumMode;
    private readonly customVerifier?;
    private readonly stxEtxFraming;
    private readonly maxBufferBytes;
    private readonly stabilityRequiredCount;
    private readonly stabilityTolerance;
    private readonly stabilityMode;
    private readonly duplicateWindowMs;
    private buffer;
    private inStxFrame;
    private lastAcceptedChannels;
    private consecutiveMatchCount;
    private lastSignature;
    private lastSignatureAtMs;
    constructor(options?: EkomilkStreamDecoderOptions);
    getBufferedByteCount(): number;
    reset(): void;
    push(chunk: string | Uint8Array, timestampMs?: number): EkomilkStreamPushResult;
    flushPartialAsRejected(timestampMs?: number): EkomilkRejectedFrame | null;
    private processCompleteFrame;
    private parseKeyValuePayload;
    private parsePositionalPayload;
    private finalizeFrame;
}
//# sourceMappingURL=ekomilkDecoder.d.ts.map