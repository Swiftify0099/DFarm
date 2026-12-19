import { describe, it, expect } from 'vitest';
import { AmcuUnitDriver } from '../drivers/AmcuUnitDriver';

describe('D5.1 — Collection PWA AmcuUnitDriver (Synthetic Simulator & Protocol Guards)', () => {
  it('blocks simulator unless explicitly enabled and pairs RFID + Scale + Analyzer cleanly', () => {
    const prodDriver = new AmcuUnitDriver({
      amcuId: 'amcu-prod',
      organizationId: 'org-1',
      centerId: 'ctr-1',
      displayName: 'Counter AMCU',
      protocolFamily: 'PAIRED_PERIPHERALS_ASCII',
      configuredBaudRate: null,
      expectedMeasurementUnit: 'KG',
    });
    expect(() => prodDriver.createTestSimulator()).toThrow('AMCU_SIMULATOR_DISABLED');

    const simDriver = new AmcuUnitDriver({
      amcuId: 'amcu-sim',
      organizationId: 'org-1',
      centerId: 'ctr-1',
      displayName: 'Sim AMCU',
      protocolFamily: 'PAIRED_PERIPHERALS_ASCII',
      configuredBaudRate: 9600,
      expectedMeasurementUnit: 'KG',
      allowSyntheticSimulator: true,
    });
    simDriver.bindSession('sess-01', 'EVENING');
    const matched = simDriver.selectProducerByRfid('AA11BB22', [
      { customerId: 'c-1', farmerCode: 'F10', rfidCardUid: 'AA11BB22', centerId: 'ctr-1' },
    ]);
    expect(matched?.customerId).toBe('c-1');

    const sim = simDriver.createTestSimulator();
    const frame = sim.generateSyntheticPair({ unit: 'KG', quantity: 8.75, fat: 6.1, snf: 9.0 });
    simDriver.pushSerialFrames({
      scaleChunk: `${frame.scaleAsciiFrame}\n`,
      analyzerChunk: `${frame.analyzerAsciiFrame}\r\n${frame.analyzerAsciiFrame}\r\n`,
    });

    const reading = simDriver.capturePairedIntake(100_000);
    expect(reading.measurementUnit).toBe('KG');
    expect(reading.quantity).toBe(8.75);
    expect(reading.fatPercentage).toBe(6.1);
    expect(reading.addedWaterPercentage).toBeNull();
    expect(reading.verifiedOnPhysicalHardware).toBe(false);
  });
});
