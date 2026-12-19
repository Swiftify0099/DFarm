import {
  AMCU_PROTOCOL_CATALOG,
  type AmcuConsolidatedIntakeReading,
  type AmcuDeviceConfiguration,
  type AmcuDiagnosticEvent,
  type AmcuProducerMapping,
  AmcuSessionCoordinator,
  EkomilkStreamDecoder,
  RfidScanAdapter,
  ScaleStreamAdapter,
  SyntheticAmcuSimulator,
} from '@dfarm/shared-types';

/**
 * D5.1 — Collection PWA AMCU Unit Driver.
 * Coordinates analyzer, scale, RFID, and diagnostic capture under explicit site configuration
 * without inventing OEM binary frames or unverified baud defaults.
 */
export class AmcuUnitDriver {
  private readonly coordinator: AmcuSessionCoordinator;
  private readonly analyzerDecoder: EkomilkStreamDecoder;
  private readonly scaleAdapter: ScaleStreamAdapter;
  private readonly rfidAdapter: RfidScanAdapter;

  constructor(private readonly config: AmcuDeviceConfiguration) {
    this.coordinator = new AmcuSessionCoordinator(config);
    this.analyzerDecoder = new EkomilkStreamDecoder({
      profile: 'DOCUMENTED_KEY_VALUE_ASCII',
      checksumMode: 'AUTO_WHEN_PRESENT',
      stabilityRequiredCount: 2,
    });
    this.scaleAdapter = new ScaleStreamAdapter({
      profile: 'GENERIC_ASCII_KEY_VALUE',
      requireExplicitUnit: true,
    });
    this.rfidAdapter = new RfidScanAdapter({
      interfaceKind: 'SERIAL_UART',
      duplicateDebounceMs: 2500,
    });
  }

  public static getSupportedProtocols() {
    return AMCU_PROTOCOL_CATALOG;
  }

  public bindSession(sessionId: string, shiftType: 'MORNING' | 'EVENING'): void {
    this.coordinator.bindCollectionSession(sessionId, shiftType);
  }

  public selectProducerByRfid(
    rawUid: string,
    directory: AmcuProducerMapping[]
  ): AmcuProducerMapping | null {
    const scanRes = this.rfidAdapter.ingestCompleteScan(rawUid);
    if (!scanRes.event || scanRes.event.isDuplicateTap) return null;
    return this.coordinator.matchProducerByRfidScan(scanRes.event, directory);
  }

  public bindProducer(producer: AmcuProducerMapping): void {
    this.coordinator.bindProducer(producer);
  }

  public pushSerialFrames(opts: {
    scaleChunk?: string;
    analyzerChunk?: string;
  }) {
    if (opts.scaleChunk) {
      const s = this.scaleAdapter.push(opts.scaleChunk);
      for (const reading of s.readings) {
        this.coordinator.updateScaleReading(reading);
      }
    }
    if (opts.analyzerChunk) {
      const a = this.analyzerDecoder.push(opts.analyzerChunk);
      for (const frame of a.frames) {
        this.coordinator.updateAnalyzerReading(frame);
      }
    }
  }

  public capturePairedIntake(nowMs = Date.now()): AmcuConsolidatedIntakeReading {
    return this.coordinator.assemblePairedIntake(nowMs);
  }

  public ingestUnknownVendorBinary(bytes: Uint8Array): never {
    return this.coordinator.ingestRawVendorBytes(bytes);
  }

  public getDiagnostics(): AmcuDiagnosticEvent[] {
    return this.coordinator.getDiagnostics();
  }

  public createTestSimulator(): SyntheticAmcuSimulator {
    if (!this.config.allowSyntheticSimulator) {
      throw new Error(
        'AMCU_SIMULATOR_DISABLED: Synthetic AMCU simulator is only permitted in explicitly configured test/demo sessions.'
      );
    }
    return new SyntheticAmcuSimulator(this.config.amcuId);
  }
}
