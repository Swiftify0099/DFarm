import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const {
  AMCU_PROTOCOL_CATALOG,
  AmcuSessionCoordinator,
  EkomilkStreamDecoder,
  ScaleStreamAdapter,
  RfidScanAdapter,
  SyntheticAmcuSimulator,
} = await import('@dfarm/shared-types');

describe('D5 — AMCU Protocol Contracts, Duplicate Guard & Synthetic Simulator Tests', () => {
  it('keeps default baud rates null/unassumed and flags AMCU_VENDOR_BINARY_UNVERIFIED cleanly', () => {
    assert.equal(AMCU_PROTOCOL_CATALOG.PAIRED_PERIPHERALS_ASCII.defaultBaudRate, null);
    assert.equal(AMCU_PROTOCOL_CATALOG.PAIRED_PERIPHERALS_ASCII.verifiedOnPhysicalAmcu, false);
    assert.equal(
      AMCU_PROTOCOL_CATALOG.AMCU_VENDOR_BINARY_UNVERIFIED.verificationStatus,
      'BLOCKED_MISSING_VENDOR_PROTOCOL_SPEC'
    );

    const amcu = new AmcuSessionCoordinator({
      amcuId: 'amcu-binary-01',
      organizationId: 'org-1',
      centerId: 'ctr-1',
      displayName: 'Vendor Binary Unit',
      protocolFamily: 'AMCU_VENDOR_BINARY_UNVERIFIED',
      configuredBaudRate: null,
      expectedMeasurementUnit: 'KG',
    });

    assert.throws(
      () => amcu.ingestRawVendorBytes(new Uint8Array([0xaa, 0x55, 0x01, 0x02])),
      /AMCU_UNVERIFIED_VENDOR_PROTOCOL/
    );
    assert.equal(amcu.getDiagnostics().at(-1)?.code, 'AMCU_UNVERIFIED_VENDOR_PROTOCOL');
  });

  it('pairs synthetic scale + analyzer + RFID producer mapping, preserves addedWater, and blocks duplicates', () => {
    const sim = new SyntheticAmcuSimulator('sim-01');
    const simPair = sim.generateSyntheticPair({
      unit: 'LITERS',
      quantity: 14.5,
      fat: 5.4,
      snf: 8.85,
      addedWater: 2.1,
    });
    assert.equal(simPair.syntheticSimulatorOnly, true);
    assert.equal(simPair.verifiedOnPhysicalHardware, false);

    const amcu = new AmcuSessionCoordinator({
      amcuId: 'amcu-liter-01',
      organizationId: 'org-1',
      centerId: 'ctr-1',
      displayName: 'Bench AMCU 1',
      protocolFamily: 'PAIRED_PERIPHERALS_ASCII',
      configuredBaudRate: 9600,
      expectedMeasurementUnit: 'LITERS',
      duplicateWindowMs: 10_000,
    });
    amcu.bindCollectionSession('sess-morning-01', 'MORNING');

    const rfid = new RfidScanAdapter({ interfaceKind: 'SERIAL_UART' });
    const scan = rfid.ingestCompleteScan('04A1B2C3D4');
    const producer = amcu.matchProducerByRfidScan(scan.event, [
      { customerId: 'cust-1', farmerCode: 'F001', rfidCardUid: '04A1B2C3D4', centerId: 'ctr-1' },
    ]);
    assert.equal(producer?.customerId, 'cust-1');

    const scale = new ScaleStreamAdapter({ profile: 'GENERIC_ASCII_KEY_VALUE', requireExplicitUnit: true });
    const scaleRes = scale.push(`${simPair.scaleAsciiFrame}\n`);
    amcu.updateScaleReading(scaleRes.readings[0]);

    const analyzer = new EkomilkStreamDecoder({
      profile: 'DOCUMENTED_KEY_VALUE_ASCII',
      stabilityRequiredCount: 2,
    });
    analyzer.push(`${simPair.analyzerAsciiFrame}\r\n`);
    const a2 = analyzer.push(`${simPair.analyzerAsciiFrame}\r\n`);
    amcu.updateAnalyzerReading(a2.frames[0]);

    const intake = amcu.assemblePairedIntake(50_000);
    assert.equal(intake.measurementUnit, 'LITERS');
    assert.equal(intake.quantity, 14.5);
    assert.equal(intake.fatPercentage, 5.4);
    assert.equal(intake.snfPercentage, 8.85);
    assert.equal(intake.addedWaterPercentage, 2.1);
    assert.equal(intake.verifiedOnPhysicalHardware, false);

    // Duplicate reading within window blocked
    assert.throws(() => amcu.assemblePairedIntake(55_000), /AMCU_DUPLICATE_READING_BLOCKED/);
  });

  it('rejects KG scale frame when AMCU is configured for LITERS', () => {
    const amcu = new AmcuSessionCoordinator({
      amcuId: 'amcu-unit-guard',
      organizationId: 'org-1',
      centerId: 'ctr-1',
      displayName: 'Unit Guard AMCU',
      protocolFamily: 'PAIRED_PERIPHERALS_ASCII',
      configuredBaudRate: null,
      expectedMeasurementUnit: 'LITERS',
    });
    const scale = new ScaleStreamAdapter({ profile: 'GENERIC_ASCII_KEY_VALUE', requireExplicitUnit: true });
    const res = scale.push('WT:10.00 KG STABLE\n');
    assert.throws(() => amcu.updateScaleReading(res.readings[0]), /AMCU_UNIT_MISMATCH/);
  });
});
