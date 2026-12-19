/**
 * D5.1 — Automated Milk Collection Unit (AMCU) Software Protocol Contract & Coordinator
 *
 * HONEST HARDWARE & PROTOCOL BOUNDARY:
 * - Vendor binary AMCU protocols and OEM serial baud rates vary across hardware models
 *   (Ekomilk, Essae, Prompt, REIL, Milkana, custom RS232 bridges).
 * - This module NEVER invents binary registers, proprietary framing bytes, or unverified baud defaults.
 * - Documented ASCII profiles (`AMCU_DOCUMENTED_COMPOSITE_ASCII`, paired `EKOMILK + SCALE` streams)
 *   operate over explicit operator/site configuration; unverified vendor binaries fail closed cleanly
 *   while preserving raw diagnostic capture for engineering inspection.
 * - Includes an explicitly flagged `SyntheticAmcuSimulator` for contract/software testing ONLY;
 *   every reading carries `verifiedOnPhysicalHardware: false`.
 */
import type { EkomilkDecodedFrame } from './ekomilkDecoder.js';
import type { NormalizedRfidScanEvent } from './rfidAdapter.js';
import type { ScaleDecodedReading } from './scaleAdapter.js';
export type AmcuProtocolFamily = 'PAIRED_PERIPHERALS_ASCII' | 'AMCU_DOCUMENTED_KEY_VALUE_ASCII' | 'AMCU_VENDOR_BINARY_UNVERIFIED';
export interface AmcuDeviceConfiguration {
    amcuId: string;
    organizationId: string;
    centerId: string;
    displayName: string;
    protocolFamily: AmcuProtocolFamily;
    /** Must be explicitly configured per site/vendor datasheet; never assumed as 19200. */
    configuredBaudRate: number | null;
    expectedMeasurementUnit: 'KG' | 'LITERS';
    duplicateWindowMs?: number;
    allowSyntheticSimulator?: boolean;
}
export interface AmcuProtocolMetadata {
    protocolFamily: AmcuProtocolFamily;
    verificationStatus: 'SOFTWARE_CONTRACT_READY_PENDING_SITE_SERIAL_CAPTURE' | 'DOCUMENTED_ASCII_FORMAT' | 'BLOCKED_MISSING_VENDOR_PROTOCOL_SPEC';
    defaultBaudRate: number | null;
    verifiedOnPhysicalAmcu: false;
    notes: string;
}
export declare const AMCU_PROTOCOL_CATALOG: Record<AmcuProtocolFamily, AmcuProtocolMetadata>;
export interface AmcuProducerMapping {
    customerId: string;
    farmerCode: string;
    rfidCardUid?: string | null;
    centerId: string;
}
export interface AmcuConsolidatedIntakeReading {
    readingId: string;
    amcuId: string;
    organizationId: string;
    centerId: string;
    sessionId: string | null;
    shiftType: 'MORNING' | 'EVENING' | null;
    producer: AmcuProducerMapping | null;
    measurementUnit: 'KG' | 'LITERS';
    quantity: number;
    fatPercentage: number;
    snfPercentage: number | null;
    clrDensity: number | null;
    addedWaterPercentage: number | null;
    temperatureC: number | null;
    readingSignature: string;
    sourceMode: 'PAIRED_HARDWARE_ADAPTERS' | 'COMPOSITE_ASCII' | 'SYNTHETIC_SIMULATOR';
    syntheticSimulatorOnly: boolean;
    verifiedOnPhysicalHardware: false;
    capturedAtIso: string;
    rawAnalyzerFrame: string | null;
    rawScaleFrame: string | null;
}
export interface AmcuDiagnosticEvent {
    timestampIso: string;
    amcuId: string;
    severity: 'INFO' | 'WARN' | 'ERROR';
    code: string;
    message: string;
    rawPayloadPreview: string | null;
}
export declare class AmcuSessionCoordinator {
    private readonly config;
    private readonly acceptedSignatures;
    private readonly diagnostics;
    private activeProducer;
    private activeSession;
    private latestScale;
    private latestAnalyzer;
    constructor(config: AmcuDeviceConfiguration);
    bindCollectionSession(sessionId: string, shiftType: 'MORNING' | 'EVENING'): void;
    bindProducer(producer: AmcuProducerMapping): void;
    matchProducerByRfidScan(scan: NormalizedRfidScanEvent, directory: AmcuProducerMapping[]): AmcuProducerMapping | null;
    updateScaleReading(reading: ScaleDecodedReading): void;
    updateAnalyzerReading(frame: EkomilkDecodedFrame): void;
    /**
     * Builds a verified consolidated intake record from stable scale + analyzer readings,
     * preserving exact units and blocking duplicates within the configured window.
     */
    assemblePairedIntake(nowMs?: number): AmcuConsolidatedIntakeReading;
    ingestRawVendorBytes(bytes: Uint8Array): never;
    getDiagnostics(): AmcuDiagnosticEvent[];
    private logDiag;
}
/**
 * Software-only synthetic AMCU simulator for automated contract & UI tests.
 * MUST NOT be used to report physical hardware verification.
 */
export declare class SyntheticAmcuSimulator {
    private readonly amcuId;
    constructor(amcuId: string);
    generateSyntheticPair(params: {
        unit: 'KG' | 'LITERS';
        quantity: number;
        fat: number;
        snf?: number | null;
        addedWater?: number | null;
    }): {
        syntheticSimulatorOnly: true;
        verifiedOnPhysicalHardware: false;
        scaleAsciiFrame: string;
        analyzerAsciiFrame: string;
    };
    getIdentity(): string;
}
//# sourceMappingURL=amcuAdapter.d.ts.map