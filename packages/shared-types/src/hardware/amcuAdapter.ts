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
import { validateScaleUnitCompatibility } from './scaleAdapter.js';

export type AmcuProtocolFamily =
  | 'PAIRED_PERIPHERALS_ASCII'
  | 'AMCU_DOCUMENTED_KEY_VALUE_ASCII'
  | 'AMCU_VENDOR_BINARY_UNVERIFIED';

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
  verificationStatus:
    | 'SOFTWARE_CONTRACT_READY_PENDING_SITE_SERIAL_CAPTURE'
    | 'DOCUMENTED_ASCII_FORMAT'
    | 'BLOCKED_MISSING_VENDOR_PROTOCOL_SPEC';
  defaultBaudRate: number | null;
  verifiedOnPhysicalAmcu: false;
  notes: string;
}

export const AMCU_PROTOCOL_CATALOG: Record<AmcuProtocolFamily, AmcuProtocolMetadata> = {
  PAIRED_PERIPHERALS_ASCII: {
    protocolFamily: 'PAIRED_PERIPHERALS_ASCII',
    verificationStatus: 'SOFTWARE_CONTRACT_READY_PENDING_SITE_SERIAL_CAPTURE',
    defaultBaudRate: null,
    verifiedOnPhysicalAmcu: false,
    notes:
      'Combines paired scale, milk analyzer, and RFID frames using verified software adapters. Operator must supply verified peripheral serial parameters.',
  },
  AMCU_DOCUMENTED_KEY_VALUE_ASCII: {
    protocolFamily: 'AMCU_DOCUMENTED_KEY_VALUE_ASCII',
    verificationStatus: 'DOCUMENTED_ASCII_FORMAT',
    defaultBaudRate: null,
    verifiedOnPhysicalAmcu: false,
    notes:
      'Parses explicit key-value ASCII composite strings (e.g. WT=12.40 KG FAT=4.35 SNF=8.62 CLR=28.5 WATER=0.0 UID=...). Does not assume baud rate.',
  },
  AMCU_VENDOR_BINARY_UNVERIFIED: {
    protocolFamily: 'AMCU_VENDOR_BINARY_UNVERIFIED',
    verificationStatus: 'BLOCKED_MISSING_VENDOR_PROTOCOL_SPEC',
    defaultBaudRate: null,
    verifiedOnPhysicalAmcu: false,
    notes:
      'Refuses binary decoding without OEM protocol specification & captured serial fixture. Quarantines raw frame for diagnostic export.',
  },
};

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

export class AmcuSessionCoordinator {
  private readonly acceptedSignatures = new Map<string, number>();
  private readonly diagnostics: AmcuDiagnosticEvent[] = [];
  private activeProducer: AmcuProducerMapping | null = null;
  private activeSession: { sessionId: string; shiftType: 'MORNING' | 'EVENING' } | null = null;
  private latestScale: ScaleDecodedReading | null = null;
  private latestAnalyzer: EkomilkDecodedFrame | null = null;

  constructor(private readonly config: AmcuDeviceConfiguration) {
    if (
      config.protocolFamily !== 'PAIRED_PERIPHERALS_ASCII' &&
      config.configuredBaudRate !== null &&
      (!Number.isFinite(config.configuredBaudRate) || config.configuredBaudRate <= 0)
    ) {
      throw new Error('AMCU_INVALID_BAUD_RATE: configuredBaudRate must be positive or explicitly null.');
    }
  }

  public bindCollectionSession(sessionId: string, shiftType: 'MORNING' | 'EVENING'): void {
    this.activeSession = { sessionId, shiftType };
    this.logDiag('INFO', 'AMCU_SESSION_BOUND', `Bound AMCU to ${shiftType} session ${sessionId}.`, null);
  }

  public bindProducer(producer: AmcuProducerMapping): void {
    if (producer.centerId !== this.config.centerId) {
      const msg = `Producer center "${producer.centerId}" mismatches AMCU center "${this.config.centerId}".`;
      this.logDiag('ERROR', 'AMCU_PRODUCER_CENTER_MISMATCH', msg, null);
      throw new Error(`AMCU_PRODUCER_CENTER_MISMATCH: ${msg}`);
    }
    this.activeProducer = { ...producer };
  }

  public matchProducerByRfidScan(
    scan: NormalizedRfidScanEvent,
    directory: AmcuProducerMapping[]
  ): AmcuProducerMapping | null {
    const cleanUid = String(scan.cardUid || '').trim().toUpperCase();
    const matched = directory.find(
      (p) => p.centerId === this.config.centerId && (p.rfidCardUid || '').trim().toUpperCase() === cleanUid
    );
    if (!matched) {
      this.logDiag('WARN', 'AMCU_RFID_UNMAPPED', `No producer matched scanned card ${scan.maskedUid}.`, scan.maskedUid);
      return null;
    }
    this.activeProducer = { ...matched };
    this.logDiag('INFO', 'AMCU_RFID_MAPPED', `Mapped producer ${matched.farmerCode} via ${scan.maskedUid}.`, scan.maskedUid);
    return matched;
  }

  public updateScaleReading(reading: ScaleDecodedReading): void {
    if (reading.stability !== 'STABLE' || reading.weight == null || reading.weight <= 0) {
      this.logDiag('WARN', 'AMCU_SCALE_NOT_STABLE', `Ignored non-stable/non-positive scale reading (${reading.stability}).`, reading.rawFrameText);
      return;
    }
    const compat = validateScaleUnitCompatibility(reading.unit, this.config.expectedMeasurementUnit);
    if (!compat.compatible) {
      this.logDiag('ERROR', 'AMCU_UNIT_MISMATCH', compat.message, reading.rawFrameText);
      throw new Error(`AMCU_UNIT_MISMATCH: ${compat.message}`);
    }
    this.latestScale = reading;
  }

  public updateAnalyzerReading(frame: EkomilkDecodedFrame): void {
    if (!frame.isStable) {
      this.logDiag('WARN', 'AMCU_ANALYZER_NOT_STABLE', 'Analyzer reading awaiting stability confirmation.', frame.rawFrameText);
      return;
    }
    if (frame.channels.fat.status !== 'MEASURED' || frame.channels.fat.value == null) {
      this.logDiag('ERROR', 'AMCU_ANALYZER_MISSING_FAT', 'Analyzer frame missing measured FAT channel.', frame.rawFrameText);
      throw new Error('AMCU_ANALYZER_MISSING_FAT: Measured FAT is required for AMCU intake.');
    }
    this.latestAnalyzer = frame;
  }

  /**
   * Builds a verified consolidated intake record from stable scale + analyzer readings,
   * preserving exact units and blocking duplicates within the configured window.
   */
  public assemblePairedIntake(nowMs = Date.now()): AmcuConsolidatedIntakeReading {
    if (this.config.protocolFamily === 'AMCU_VENDOR_BINARY_UNVERIFIED') {
      throw new Error('AMCU_UNVERIFIED_VENDOR_PROTOCOL: Binary AMCU vendor protocol requires OEM specification.');
    }
    if (!this.activeProducer) {
      throw new Error('AMCU_PRODUCER_REQUIRED: Map a producer via RFID or selection before intake capture.');
    }
    if (!this.latestScale || this.latestScale.weight == null) {
      throw new Error('AMCU_SCALE_READING_REQUIRED: Stable weighing scale reading required.');
    }
    if (!this.latestAnalyzer || this.latestAnalyzer.channels.fat.value == null) {
      throw new Error('AMCU_ANALYZER_READING_REQUIRED: Stable milk analyzer frame required.');
    }

    const compat = validateScaleUnitCompatibility(this.latestScale.unit, this.config.expectedMeasurementUnit);
    if (!compat.compatible) {
      throw new Error(`AMCU_UNIT_MISMATCH: ${compat.message}`);
    }

    const signature = [
      this.config.amcuId,
      this.activeProducer.customerId,
      this.activeSession?.sessionId || 'NO_SESSION',
      this.latestScale.readingSignature,
      this.latestAnalyzer.readingSignature,
    ].join('::');

    const dedupeWindow = this.config.duplicateWindowMs ?? 15_000;
    const prevAt = this.acceptedSignatures.get(signature);
    if (prevAt !== undefined && nowMs - prevAt < dedupeWindow) {
      this.logDiag('WARN', 'AMCU_DUPLICATE_READING_BLOCKED', 'Duplicate AMCU intake packet suppressed.', signature);
      throw new Error('AMCU_DUPLICATE_READING_BLOCKED: Identical AMCU intake reading already captured within window.');
    }
    this.acceptedSignatures.set(signature, nowMs);

    return {
      readingId: `amcu-${nowMs}-${Math.random().toString(36).slice(2, 8)}`,
      amcuId: this.config.amcuId,
      organizationId: this.config.organizationId,
      centerId: this.config.centerId,
      sessionId: this.activeSession?.sessionId ?? null,
      shiftType: this.activeSession?.shiftType ?? null,
      producer: { ...this.activeProducer },
      measurementUnit: this.config.expectedMeasurementUnit,
      quantity: this.latestScale.weight,
      fatPercentage: this.latestAnalyzer.channels.fat.value,
      snfPercentage:
        this.latestAnalyzer.channels.snf.status === 'MEASURED'
          ? this.latestAnalyzer.channels.snf.value
          : null,
      clrDensity:
        this.latestAnalyzer.channels.clr.status === 'MEASURED'
          ? this.latestAnalyzer.channels.clr.value
          : null,
      // Strictly preserve Added Water only when genuinely measured; NEVER estimate.
      addedWaterPercentage:
        this.latestAnalyzer.channels.addedWater.status === 'MEASURED'
          ? this.latestAnalyzer.channels.addedWater.value
          : null,
      temperatureC:
        this.latestAnalyzer.channels.temperature.status === 'MEASURED'
          ? this.latestAnalyzer.channels.temperature.value
          : null,
      readingSignature: signature,
      sourceMode: 'PAIRED_HARDWARE_ADAPTERS',
      syntheticSimulatorOnly: false,
      verifiedOnPhysicalHardware: false,
      capturedAtIso: new Date(nowMs).toISOString(),
      rawAnalyzerFrame: this.latestAnalyzer.rawFrameText,
      rawScaleFrame: this.latestScale.rawFrameText,
    };
  }

  public ingestRawVendorBytes(bytes: Uint8Array): never {
    const hex = Array.from(bytes.slice(0, 64))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join(' ');
    this.logDiag(
      'ERROR',
      'AMCU_UNVERIFIED_VENDOR_PROTOCOL',
      `Quarantined ${bytes.length} raw bytes; OEM binary spec required before decoding.`,
      hex
    );
    throw new Error(
      'AMCU_UNVERIFIED_VENDOR_PROTOCOL: Unverified vendor AMCU binary protocol cannot be decoded without OEM capture & spec.'
    );
  }

  public getDiagnostics(): AmcuDiagnosticEvent[] {
    return [...this.diagnostics];
  }

  private logDiag(
    severity: AmcuDiagnosticEvent['severity'],
    code: string,
    message: string,
    rawPayloadPreview: string | null
  ): void {
    this.diagnostics.push({
      timestampIso: new Date().toISOString(),
      amcuId: this.config.amcuId,
      severity,
      code,
      message,
      rawPayloadPreview: rawPayloadPreview ? rawPayloadPreview.slice(0, 180) : null,
    });
    if (this.diagnostics.length > 50) {
      this.diagnostics.shift();
    }
  }
}

/**
 * Software-only synthetic AMCU simulator for automated contract & UI tests.
 * MUST NOT be used to report physical hardware verification.
 */
export class SyntheticAmcuSimulator {
  constructor(private readonly amcuId: string) {}

  public generateSyntheticPair(params: {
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
  } {
    const snfPart = params.snf != null ? ` SNF=${params.snf.toFixed(2)}` : '';
    const waterPart = params.addedWater != null ? ` WATER=${params.addedWater.toFixed(1)}` : '';
    return {
      syntheticSimulatorOnly: true,
      verifiedOnPhysicalHardware: false,
      scaleAsciiFrame: `WT:${params.quantity.toFixed(2)} ${params.unit} STABLE`,
      analyzerAsciiFrame: `FAT=${params.fat.toFixed(2)}${snfPart}${waterPart}`,
    };
  }

  public getIdentity(): string {
    return `SYNTHETIC-AMCU-SIM::${this.amcuId}`;
  }
}
