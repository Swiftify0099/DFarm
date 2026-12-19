import { type ScaleMeasurementUnit } from './hardware/scaleAdapter.js';
export type AnalyzerModelTarget = 'GENERIC_ASCII' | 'EKOMILK_ULTRA' | 'MILKANA_KAM98_2A';
export type ProtocolVerificationStatus = 'GENERIC_ASCII_SUPPORTED' | 'MODEL_PROTOCOL_UNVERIFIED_EXPERIMENTAL';
export interface SerialPortSettings {
    baudRate: number | null;
    dataBits: 7 | 8;
    stopBits: 1 | 2;
    parity: 'none' | 'even' | 'odd';
    configurationSource?: 'UNCONFIGURED' | 'OPERATOR_SELECTED' | 'MODEL_PROFILE';
}
export interface RawSerialCaptureRecord {
    id: string;
    deviceType: 'ANALYZER' | 'SCALE' | 'RFID' | 'ESP32_BLE';
    modelTarget: string;
    protocolSettings: SerialPortSettings;
    rawAscii: string;
    rawHex: string;
    byteLength: number;
    capturedAt: string;
    verifiedOnPhysicalHardware: boolean;
}
export interface DecodedAnalyzerReading {
    modelTarget: AnalyzerModelTarget;
    protocolStatus: ProtocolVerificationStatus;
    verifiedOnPhysicalHardware: boolean;
    fat: number | null;
    snf: number | null;
    clrDensity: number | null;
    temperatureCelsius: number | null;
    addedWaterPercentage: number | null;
    proteinPercentage: number | null;
    isValid: boolean;
    isDuplicate: boolean;
    malformedReason: string | null;
    rawFrame: string;
    rawHex: string;
    capturedAt: string;
}
export interface DecodedScaleReading {
    weight: number;
    tareWeight: number;
    netWeight: number;
    normalizedValue?: number | null;
    unit: ScaleMeasurementUnit;
    normalizedUnit?: ScaleMeasurementUnit;
    rawUnitToken?: string | null;
    isStable: boolean;
    isOverload: boolean;
    isDuplicate: boolean;
    isValid: boolean;
    malformedReason: string | null;
    rawFrame: string;
    capturedAt: string;
}
export interface CalibrationSeparationCapability {
    mode: 'APP_SOFTWARE_OFFSET' | 'ANALYZER_DEVICE_CALIBRATION';
    title: string;
    status: 'AVAILABLE' | 'BLOCKED_UNVERIFIED_PROTOCOL';
    modifiesAnalyzerHardware: boolean;
    verifiedOnPhysicalHardware: boolean;
    description: string;
    blockerReason: string | null;
}
export declare function getAnalyzerCalibrationCapabilities(modelTarget?: AnalyzerModelTarget): CalibrationSeparationCapability[];
export declare function stringToHex(input: string): string;
export declare function createRawCaptureRecord(params: {
    id?: string;
    deviceType: 'ANALYZER' | 'SCALE' | 'RFID' | 'ESP32_BLE';
    modelTarget: string;
    rawAscii: string;
    protocolSettings?: Partial<SerialPortSettings>;
    verifiedOnPhysicalHardware?: boolean;
}): RawSerialCaptureRecord;
/**
 * Decodes captured milk analyzer frames conservatively.
 * Never invents missing fields and flags malformed/partial/duplicate packets.
 */
export declare function parseAnalyzerFrameSample(rawFrame: string, options?: {
    modelTarget?: AnalyzerModelTarget;
    previousFrame?: {
        rawFrame: string;
        capturedAtMs: number;
    } | null;
    duplicateWindowMs?: number;
    nowMs?: number;
    verifiedOnPhysicalHardware?: boolean;
}): DecodedAnalyzerReading;
export declare function parseScaleFrameWithGuards(rawFrame: string, options?: {
    tareWeight?: number;
    previousFrame?: {
        rawFrame: string;
        capturedAtMs: number;
    } | null;
    duplicateWindowMs?: number;
    nowMs?: number;
}): DecodedScaleReading;
/**
 * Reassembles MTU-fragmented BLE GATT UART chunks (e.g., Nordic UART Service / ESP32 BLE)
 * into clean line-delimited frames without corrupting split packets.
 */
export declare class BleGatewayFrameAssembler {
    private buffer;
    pushChunk(chunk: string): string[];
    reset(): void;
}
//# sourceMappingURL=hardware.d.ts.map