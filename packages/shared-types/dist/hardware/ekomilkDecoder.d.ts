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
export type EkomilkDecoderProfileId = 'DOCUMENTED_KEY_VALUE_ASCII' | 'CAPTURED_POSITIONAL_ASCII' | 'KAM98_2A_CAPTURED_29_DIGIT_ASCII' | 'EKOMILK_OEM_BINARY_UNVERIFIED';
export type EkomilkFramingMode = 'LINE_CRLF' | 'STX_ETX' | 'PARENTHESES';
export declare const KAM98_2A_CAPTURED_PROFILE: {
    readonly profileId: "KAM98_2A_CAPTURED_29_DIGIT_ASCII";
    readonly modelLabel: "EKOMILK Ultra / MILKANA KAM98-2A";
    readonly baudRate: 2400;
    readonly dataBits: 8;
    readonly parity: "none";
    readonly stopBits: 1;
    readonly framing: "8N1";
    readonly startMarker: "(";
    readonly endMarker: ")";
    readonly payloadLength: 29;
    readonly fields: {
        readonly fat: {
            readonly offset: 0;
            readonly width: 3;
            readonly divisor: 10;
            readonly decimalPrecision: 1;
            readonly unit: "%";
        };
        readonly snf: {
            readonly offset: 3;
            readonly width: 4;
            readonly divisor: 10;
            readonly decimalPrecision: 1;
            readonly unit: "%";
        };
        readonly clr: {
            readonly offset: 7;
            readonly width: 5;
            readonly divisor: 100;
            readonly decimalPrecision: 2;
            readonly unit: "CLR";
        };
        readonly addedWater: {
            readonly offset: 12;
            readonly width: 3;
            readonly divisor: 10;
            readonly decimalPrecision: 1;
            readonly unit: "%";
        };
        readonly unknownA: {
            readonly offset: 15;
            readonly width: 6;
        };
        readonly protein: {
            readonly offset: 21;
            readonly width: 3;
            readonly divisor: 100;
            readonly decimalPrecision: 2;
            readonly unit: "%";
        };
        readonly unknownB: {
            readonly offset: 24;
            readonly width: 5;
        };
    };
};
/**
 * Empirically captured 29-digit KAM98-2A fixture matching the offset/width table above:
 * FAT=045 (4.5%), SNF=0096 (9.6%), CLR=03318 (33.18), Water=000 (0.0%),
 * UnknownA=000000, Protein=000 (0.00%), UnknownB=04728.
 * (Length = 3+4+5+3+6+3+5 = 29 ASCII digits.)
 */
export declare const KAM98_2A_CAPTURED_FIXTURE_29_DIGIT: "04500960331800000000000004728";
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
    /** Unmapped fixed-width payload segments retained verbatim without interpretation. */
    unknownFields: Record<string, string>;
}
export type EkomilkRejectionReason = 'CORRUPT_CONTROL_BYTES' | 'BINARY_FRAME_REQUIRES_VERIFIED_SPEC' | 'MALFORMED_PAYLOAD' | 'INVALID_PAYLOAD_LENGTH' | 'MISSING_FRAME_MARKER' | 'MISSING_POSITIONAL_SPEC' | 'CHECKSUM_MISMATCH' | 'BUFFER_OVERFLOW_RESET' | 'EMPTY_FRAME';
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
export declare function bytesToHexString(bytes: Uint8Array): string;
export declare function createEmptyEkomilkChannels(): EkomilkReadingChannels;
export declare function computeNmeaXorHex(payload: string): string;
export declare function computeSum8Hex(payload: string): string;
export declare function computeModbusCrc16Hex(bytes: Uint8Array): string;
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
export declare function evaluateEkomilkMilkCollectionSuitability(frame: EkomilkDecodedFrame): EkomilkCollectionSuitability;
export declare class EkomilkStreamDecoder {
    private readonly profile;
    private readonly positionalFieldOrder;
    private readonly positionalDelimiter;
    private readonly checksumMode;
    private readonly customVerifier?;
    private readonly stxEtxFraming;
    private readonly framingMode;
    private readonly maxBufferBytes;
    private readonly stabilityRequiredCount;
    private readonly stabilityTolerance;
    private readonly stabilityMode;
    private readonly duplicateWindowMs;
    private buffer;
    private unframedBuffer;
    private inStxFrame;
    private inParenFrame;
    private lastAcceptedChannels;
    private consecutiveMatchCount;
    private lastSignature;
    private lastSignatureAtMs;
    constructor(options?: EkomilkStreamDecoderOptions);
    getBufferedByteCount(): number;
    reset(): void;
    /**
     * Decodes a pre-framed payload (for example, the exact 29-digit ASCII payload carried inside
     * Esp32BridgeEnvelopeV1 with msgType='RAW_SERIAL_FRAME' after the ESP32 validated '(' and ')').
     */
    decodeExactPayload(payload: string | Uint8Array, timestampMs?: number): EkomilkStreamPushResult;
    push(chunk: string | Uint8Array, timestampMs?: number): EkomilkStreamPushResult;
    flushPartialAsRejected(timestampMs?: number): EkomilkRejectedFrame | null;
    private processCompleteFrame;
    private parseKeyValuePayload;
    private parsePositionalPayload;
    private parseKam98FixedWidthPayload;
    private finalizeFrame;
}
/**
 * Convenience single-frame decoder for captured KAM98-2A 29-digit ASCII payloads.
 */
export declare function decodeKam98FixedWidthFrame(rawInput: string, options?: {
    requireMarkers?: boolean;
    receivedAtMs?: number;
}): EkomilkStreamPushResult;
//# sourceMappingURL=ekomilkDecoder.d.ts.map