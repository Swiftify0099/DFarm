import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const {
  parseAnalyzerFrameSample,
  parseScaleFrameWithGuards,
  BleGatewayFrameAssembler,
  createRawCaptureRecord,
  getAnalyzerCalibrationCapabilities,
} = await import('@dfarm/shared-types');

describe('Phase 3 AMCU, Weighing Scale, ESP32 BLE GATT & Calibration Safety Protocols', () => {
  it('captures raw serial bytes & settings before decoding without inventing hardware verification', () => {
    const raw = 'FAT=04.35 SNF=08.65 CLR=29.20 WATER=00.0 TEMP=25.1';
    const capture = createRawCaptureRecord({
      deviceType: 'ANALYZER',
      modelTarget: 'EKOMILK_ULTRA',
      rawAscii: raw,
      protocolSettings: { baudRate: 9600, dataBits: 8, stopBits: 1, parity: 'none' },
      verifiedOnPhysicalHardware: false,
    });

    assert.equal(capture.rawAscii, raw);
    assert.equal(capture.byteLength, raw.length);
    assert.ok(capture.rawHex.startsWith('46 41 54')); // "FAT"
    assert.equal(capture.protocolSettings.baudRate, 9600);
    assert.equal(capture.verifiedOnPhysicalHardware, false);
  });

  it('decodes key-value and compact analyzer frames with FAT, SNF, CLR, Added Water and marks experimental status', () => {
    const kv = parseAnalyzerFrameSample('FAT=06.20 SNF=09.10 CLR=30.40 WATER=01.50 TEMP=24.8', {
      modelTarget: 'EKOMILK_ULTRA',
      nowMs: 1_700_000_000_000,
    });
    assert.equal(kv.isValid, true);
    assert.equal(kv.fat, 6.2);
    assert.equal(kv.snf, 9.1);
    assert.equal(kv.clrDensity, 30.4);
    assert.equal(kv.addedWaterPercentage, 1.5);
    assert.equal(kv.protocolStatus, 'MODEL_PROTOCOL_UNVERIFIED_EXPERIMENTAL');
    assert.equal(kv.verifiedOnPhysicalHardware, false);

    const compact = parseAnalyzerFrameSample('F04.10 S08.45 C28.10 T25.0 W00.0', {
      modelTarget: 'MILKANA_KAM98_2A',
      nowMs: 1_700_000_000_000,
    });
    assert.equal(compact.isValid, true);
    assert.equal(compact.fat, 4.1);
    assert.equal(compact.snf, 8.45);
    assert.equal(compact.clrDensity, 28.1);
    assert.equal(compact.addedWaterPercentage, 0);
  });

  it('rejects partial, binary/garbled (baud mismatch), out-of-range, and duplicate analyzer frames', () => {
    const partial = parseAnalyzerFrameSample('FAT', { nowMs: 1000 });
    assert.equal(partial.isValid, false);
    assert.match(partial.malformedReason || '', /empty or partial/i);

    const garbled = parseAnalyzerFrameSample('FAT=\x02\x1b\x7f\x00', { nowMs: 1000 });
    assert.equal(garbled.isValid, false);
    assert.match(garbled.malformedReason || '', /Non-printable serial bytes/i);

    const implausible = parseAnalyzerFrameSample('FAT=42.0 SNF=08.5', { nowMs: 1000 });
    assert.equal(implausible.isValid, false);
    assert.match(implausible.malformedReason || '', /out of plausible range/i);

    const duplicate = parseAnalyzerFrameSample('FAT=04.20 SNF=08.50', {
      nowMs: 2500,
      previousFrame: { rawFrame: 'FAT=04.20 SNF=08.50', capturedAtMs: 1000 },
      duplicateWindowMs: 3000,
    });
    assert.equal(duplicate.isValid, false);
    assert.equal(duplicate.isDuplicate, true);
  });

  it('enforces scale stability, overload protection, tare subtraction, and duplicate suppression', () => {
    const unstable = parseScaleFrameWithGuards('US,GS,+0014.20,KG', { nowMs: 1000 });
    assert.equal(unstable.isValid, false);
    assert.equal(unstable.isStable, false);
    assert.match(unstable.malformedReason || '', /unstable/i);

    const overload = parseScaleFrameWithGuards('OL,GS,+0999.99,KG', { nowMs: 1000 });
    assert.equal(overload.isValid, false);
    assert.equal(overload.isOverload, true);

    const stableTared = parseScaleFrameWithGuards('ST,GS,+0014.25,KG', {
      tareWeight: 1.75,
      nowMs: 5000,
    });
    assert.equal(stableTared.isValid, true);
    assert.equal(stableTared.weight, 14.25);
    assert.equal(stableTared.tareWeight, 1.75);
    assert.equal(stableTared.netWeight, 12.5);

    const dupScale = parseScaleFrameWithGuards('ST,GS,+0014.25,KG', {
      tareWeight: 1.75,
      nowMs: 5500,
      previousFrame: { rawFrame: 'ST,GS,+0014.25,KG', capturedAtMs: 5000 },
      duplicateWindowMs: 1500,
    });
    assert.equal(dupScale.isValid, false);
    assert.equal(dupScale.isDuplicate, true);
  });

  it('reassembles MTU-fragmented ESP32 BLE GATT UART packets cleanly', () => {
    const assembler = new BleGatewayFrameAssembler();
    assert.deepEqual(assembler.pushChunk('FAT=04.'), []);
    assert.deepEqual(assembler.pushChunk('20 SNF=08.60\r\nST,GS,+001'), ['FAT=04.20 SNF=08.60']);
    assert.deepEqual(assembler.pushChunk('0.50,KG\n'), ['ST,GS,+0010.50,KG']);
  });

  it('strictly separates local software offsets from blocked machine EEPROM calibration', () => {
    const caps = getAnalyzerCalibrationCapabilities('EKOMILK_ULTRA');
    assert.equal(caps.length, 2);
    const sw = caps.find((c) => c.mode === 'APP_SOFTWARE_OFFSET');
    const hw = caps.find((c) => c.mode === 'ANALYZER_DEVICE_CALIBRATION');
    assert.ok(sw);
    assert.ok(hw);
    assert.equal(sw.modifiesAnalyzerHardware, false);
    assert.equal(sw.status, 'AVAILABLE');
    assert.equal(hw.modifiesAnalyzerHardware, true);
    assert.equal(hw.status, 'BLOCKED_UNVERIFIED_PROTOCOL');
    assert.equal(hw.verifiedOnPhysicalHardware, false);
    assert.match(hw.blockerReason || '', /EKOMILK Ultra|RS232/i);
  });
});
