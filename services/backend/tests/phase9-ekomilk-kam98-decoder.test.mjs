/**
 * DDFarm Phase 9 — EKOMILK KAM98-2A 29-Digit Fixed-Width Decoder & Bridge Envelope Tests
 *
 * TEST CLASSIFICATION:
 * - UNIT / PROTOCOL FIXTURE: EkomilkStreamDecoder (KAM98_2A_CAPTURED_29_DIGIT_ASCII),
 *   decodeKam98FixedWidthFrame, evaluateEkomilkMilkCollectionSuitability,
 *   Esp32BridgeEnvelopeV1 CRC-16/CCITT-FALSE, chunk reassembly, trust/replay guards.
 * - PHYSICAL HARDWARE: ZERO (executed without attached EKOMILK analyzer or ESP32).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const {
  KAM98_2A_CAPTURED_PROFILE,
  KAM98_2A_CAPTURED_FIXTURE_29_DIGIT,
  EkomilkStreamDecoder,
  decodeKam98FixedWidthFrame,
  evaluateEkomilkMilkCollectionSuitability,
  ESP32_BRIDGE_PROTOCOL_VERSION,
  ESP32_NORDIC_UART_PROFILE,
  buildCanonicalBridgeCrcInput,
  computeCrc16Ccitt,
  signEsp32BridgeEnvelope,
  verifyEsp32BridgeEnvelope,
  Esp32BridgeClientCoordinator,
} = await import('@dfarm/shared-types');

describe('KAM98-2A Fixed-Width 29-Digit ASCII Decoder [UNIT & FIXTURE]', () => {
  it('decodes the exact captured 29-digit fixture matching all offsets, widths, precision, and unknown fields', () => {
    // 045 (FAT 4.5) + 0096 (SNF 9.6) + 03318 (CLR 33.18) + 000 (Water 0.0)
    // + 000000 (Unknown A) + 000 (Protein 0.00) + 04728 (Unknown B) = 29 chars
    assert.equal(KAM98_2A_CAPTURED_FIXTURE_29_DIGIT.length, 29);
    assert.equal(KAM98_2A_CAPTURED_PROFILE.baudRate, 2400);
    assert.equal(KAM98_2A_CAPTURED_PROFILE.framing, '8N1');

    const res = decodeKam98FixedWidthFrame(`(${KAM98_2A_CAPTURED_FIXTURE_29_DIGIT})`, {
      requireMarkers: true,
      receivedAtMs: 1_700_000_000_000,
    });
    assert.equal(res.rejected.length, 0);
    assert.equal(res.frames.length, 1);

    const frame = res.frames[0];
    assert.equal(frame.protocolProfile, 'KAM98_2A_CAPTURED_29_DIGIT_ASCII');
    assert.equal(frame.verifiedOnPhysicalHardware, false);
    assert.equal(frame.rawFrameText, KAM98_2A_CAPTURED_FIXTURE_29_DIGIT);
    assert.ok(frame.rawHex.startsWith('30 34 35')); // "045"

    assert.equal(frame.channels.fat.status, 'MEASURED');
    assert.equal(frame.channels.fat.value, 4.5);
    assert.equal(frame.channels.fat.rawToken, '4.5');
    assert.equal(frame.channels.fat.decimalPrecision, 1);

    assert.equal(frame.channels.snf.status, 'MEASURED');
    assert.equal(frame.channels.snf.value, 9.6);
    assert.equal(frame.channels.snf.rawToken, '9.6');
    assert.equal(frame.channels.snf.decimalPrecision, 1);

    assert.equal(frame.channels.clr.status, 'MEASURED');
    assert.equal(frame.channels.clr.value, 33.18);
    assert.equal(frame.channels.clr.rawToken, '33.18');
    assert.equal(frame.channels.clr.decimalPrecision, 2);

    assert.equal(frame.channels.addedWater.status, 'MEASURED');
    assert.equal(frame.channels.addedWater.value, 0);
    assert.equal(frame.channels.addedWater.rawToken, '0.0');
    assert.equal(frame.channels.addedWater.decimalPrecision, 1);

    assert.equal(frame.channels.protein.status, 'MEASURED');
    assert.equal(frame.channels.protein.value, 0);
    assert.equal(frame.channels.protein.rawToken, '0.00');
    assert.equal(frame.channels.protein.decimalPrecision, 2);

    // Unknown blocks must stay preserved verbatim and never populate unverified channels
    assert.deepEqual(frame.unknownFields, {
      unknownA: '000000',
      unknownB: '04728',
    });
    assert.equal(frame.channels.density.status, 'UNAVAILABLE');
    assert.equal(frame.channels.density.value, null);
    assert.equal(frame.channels.temperature.status, 'UNAVAILABLE');
    assert.equal(frame.channels.temperature.value, null);

    const suitability = evaluateEkomilkMilkCollectionSuitability(frame);
    assert.equal(suitability.suitableForCollection, true);
    assert.equal(suitability.isWaterDiagnosticCandidate, false);
  });

  it('verifies non-zero protein, added water, and unknown field offset boundaries precisely', () => {
    // FAT=062 (6.2), SNF=0104 (10.4), CLR=03125 (31.25), Water=075 (7.5),
    // UnknownA=123456, Protein=342 (3.42), UnknownB=98765
    const sample = '06201040312507512345634298765';
    assert.equal(sample.length, 29);

    const res = decodeKam98FixedWidthFrame(sample, { requireMarkers: false });
    assert.equal(res.rejected.length, 0);
    assert.equal(res.frames.length, 1);
    const f = res.frames[0];
    assert.equal(f.channels.fat.value, 6.2);
    assert.equal(f.channels.snf.value, 10.4);
    assert.equal(f.channels.clr.value, 31.25);
    assert.equal(f.channels.addedWater.value, 7.5);
    assert.equal(f.channels.protein.value, 3.42);
    assert.equal(f.unknownFields.unknownA, '123456');
    assert.equal(f.unknownFields.unknownB, '98765');
  });

  it('rejects incorrect lengths including the 30-character prompt typo, invalid characters, and missing markers', () => {
    // 30-char string (14 zeros instead of 13) MUST be rejected rather than truncated/guessed
    const thirtyCharTypo = '045009603318000000000000004728';
    assert.equal(thirtyCharTypo.length, 30);
    const typoRes = decodeKam98FixedWidthFrame(`(${thirtyCharTypo})`, { requireMarkers: true });
    assert.equal(typoRes.frames.length, 0);
    assert.equal(typoRes.rejected.length, 1);
    assert.equal(typoRes.rejected[0].reasonCode, 'INVALID_PAYLOAD_LENGTH');

    // Too short (28 digits)
    const shortRes = decodeKam98FixedWidthFrame('(0450096033180000000000004728)', {
      requireMarkers: true,
    });
    assert.equal(shortRes.frames.length, 0);
    assert.equal(shortRes.rejected[0].reasonCode, 'INVALID_PAYLOAD_LENGTH');

    // Non-digit character in 29-char payload
    const alphaRes = decodeKam98FixedWidthFrame('(0450096033180000000000000472X)', {
      requireMarkers: true,
    });
    assert.equal(alphaRes.frames.length, 0);
    assert.equal(alphaRes.rejected[0].reasonCode, 'MALFORMED_PAYLOAD');

    // Dash tokens rejected in strict fixed-width 29-digit mode
    const dashRes = decodeKam98FixedWidthFrame('(---00960331800000000000004728)', {
      requireMarkers: true,
    });
    assert.equal(dashRes.frames.length, 0);
    assert.equal(dashRes.rejected[0].reasonCode, 'MALFORMED_PAYLOAD');

    // Missing start/end markers in UART stream mode
    const missingMarkerRes = decodeKam98FixedWidthFrame(`${KAM98_2A_CAPTURED_FIXTURE_29_DIGIT}\r\n`, {
      requireMarkers: true,
    });
    assert.equal(missingMarkerRes.frames.length, 0);
    assert.equal(missingMarkerRes.rejected.length, 1);
    assert.equal(missingMarkerRes.rejected[0].reasonCode, 'MISSING_FRAME_MARKER');

    // Unclosed start marker followed by another '(' quarantines incomplete frame
    const decoder = new EkomilkStreamDecoder({ profile: 'KAM98_2A_CAPTURED_29_DIGIT_ASCII' });
    const partialThenNew = decoder.push(`(0450096(${KAM98_2A_CAPTURED_FIXTURE_29_DIGIT})`);
    assert.equal(partialThenNew.rejected.length, 1);
    assert.equal(partialThenNew.rejected[0].reasonCode, 'MALFORMED_PAYLOAD');
    assert.equal(partialThenNew.frames.length, 1);
    assert.equal(partialThenNew.frames[0].channels.fat.value, 4.5);
  });

  it('preserves measured zero water diagnostic readings separately from milk collection suitability', () => {
    // Protocol fixture representing measured zeros (NOT fabricated as a physical water capture)
    const syntheticZeroFrame = '00000000000000000000000000000';
    const res = decodeKam98FixedWidthFrame(`(${syntheticZeroFrame})`, { requireMarkers: true });
    assert.equal(res.rejected.length, 0);
    assert.equal(res.frames.length, 1);

    const frame = res.frames[0];
    assert.equal(frame.channels.fat.status, 'MEASURED');
    assert.equal(frame.channels.fat.value, 0);
    assert.equal(frame.channels.snf.status, 'MEASURED');
    assert.equal(frame.channels.snf.value, 0);
    assert.equal(frame.channels.clr.status, 'MEASURED');
    assert.equal(frame.channels.clr.value, 0);
    assert.equal(frame.channels.addedWater.status, 'MEASURED');
    assert.equal(frame.channels.addedWater.value, 0);
    assert.equal(frame.channels.protein.status, 'MEASURED');
    assert.equal(frame.channels.protein.value, 0);

    // Separate biological validation rejects normal milk collection
    const suitability = evaluateEkomilkMilkCollectionSuitability(frame);
    assert.equal(suitability.suitableForCollection, false);
    assert.equal(suitability.isWaterDiagnosticCandidate, true);
    assert.ok(suitability.reasons.some((r) => /SNF/i.test(r)));

    // Key-value profile still treats unavailable tokens as UNAVAILABLE (null), distinct from measured zero
    const kvDecoder = new EkomilkStreamDecoder({ profile: 'DOCUMENTED_KEY_VALUE_ASCII' });
    const kvRes = kvDecoder.push('FAT:4.5 SNF:9.6 WATER:N/A PROTEIN:---\r\n');
    assert.equal(kvRes.frames.length, 1);
    assert.equal(kvRes.frames[0].channels.addedWater.status, 'UNAVAILABLE');
    assert.equal(kvRes.frames[0].channels.addedWater.value, null);
    assert.equal(kvRes.frames[0].channels.protein.status, 'UNAVAILABLE');
    assert.equal(kvRes.frames[0].channels.protein.value, null);
  });

  it('handles fragmented BLE/UART chunks, multiple frames in one stream, duplicates, and 2-frame stability', () => {
    const decoder = new EkomilkStreamDecoder({
      profile: 'KAM98_2A_CAPTURED_29_DIGIT_ASCII',
      stabilityRequiredCount: 2,
      duplicateWindowMs: 4000,
    });

    const f1Text = `(${KAM98_2A_CAPTURED_FIXTURE_29_DIGIT})`;
    const c1 = decoder.push(f1Text.slice(0, 10), 1000);
    assert.equal(c1.frames.length, 0);
    assert.equal(c1.bufferedByteCount, 9);

    const c2 = decoder.push(f1Text.slice(10, 22), 1050);
    assert.equal(c2.frames.length, 0);

    const c3 = decoder.push(f1Text.slice(22), 1100);
    assert.equal(c3.frames.length, 1);
    assert.equal(c3.frames[0].isStable, false);
    assert.equal(c3.frames[0].isDuplicateFrame, false);
    assert.equal(c3.frames[0].stabilityReason, 'SINGLE_FRAME_UNCONFIRMED');

    // Second matching frame achieves stability and flags duplicate within window
    const multi = decoder.push(
      `(${KAM98_2A_CAPTURED_FIXTURE_29_DIGIT})(${KAM98_2A_CAPTURED_FIXTURE_29_DIGIT})`,
      1800
    );
    assert.equal(multi.frames.length, 2);
    assert.equal(multi.frames[0].isStable, true);
    assert.equal(multi.frames[0].stabilityReason, 'CONSECUTIVE_MATCH');
    assert.equal(multi.frames[0].consecutiveMatchCount, 2);
    assert.equal(multi.frames[0].isDuplicateFrame, true);
    assert.equal(multi.frames[1].consecutiveMatchCount, 3);
  });

  it('reassembles split Esp32BridgeEnvelopeV1 JSON over 20-byte BLE NUS chunks and verifies CRC/trust/replay', () => {
    assert.equal(ESP32_NORDIC_UART_PROFILE.serviceUuid, '6e400001-b5a3-f393-e0a9-e50e24dcca9e');
    assert.equal(ESP32_NORDIC_UART_PROFILE.txCharacteristicUuid, '6e400003-b5a3-f393-e0a9-e50e24dcca9e');

    const unsigned = {
      v: ESP32_BRIDGE_PROTOCOL_VERSION,
      msgType: 'RAW_SERIAL_FRAME',
      bridgeDeviceId: 'DFARM-ESP32-AABBCCDDEEFF',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 1001,
      sentAtMs: 42500,
      firmwareVersion: 'dfarm-ekomilk-kam98-ble-1.0.0',
      baudRate: 2400,
      encoding: 'UTF8_ASCII',
      payload: KAM98_2A_CAPTURED_FIXTURE_29_DIGIT,
    };
    const canonicalInput = buildCanonicalBridgeCrcInput(unsigned);
    assert.equal(
      canonicalInput,
      `1|RAW_SERIAL_FRAME|DFARM-ESP32-AABBCCDDEEFF|EKOMILK_RS232_MAX3232|1001|42500|UTF8_ASCII|${KAM98_2A_CAPTURED_FIXTURE_29_DIGIT}`
    );
    const signed = signEsp32BridgeEnvelope(unsigned);
    assert.equal(signed.crc16Ccitt, computeCrc16Ccitt(canonicalInput));

    const wireLine = `${JSON.stringify(signed)}\n`;

    // Unregistered device: CRC passes, trust is FALSE with UNREGISTERED_DEVICE
    const unregCheck = verifyEsp32BridgeEnvelope(wireLine.trim(), {
      activeOrganizationId: 'org-1',
      activeCenterId: 'center-1',
      registeredDevices: [],
      requireCrc: true,
      requirePairedRegistration: true,
    });
    assert.equal(unregCheck.trusted, false);
    assert.equal(unregCheck.trustStatus, 'UNREGISTERED_DEVICE');
    assert.equal(unregCheck.envelope?.payload, KAM98_2A_CAPTURED_FIXTURE_29_DIGIT);

    // Registered device: chunk into 20-byte BLE MTU slices and reassemble via coordinator
    const coordinator = new Esp32BridgeClientCoordinator({
      activeOrganizationId: 'org-1',
      activeCenterId: 'center-1',
      registeredDevices: [
        {
          deviceId: 'DFARM-ESP32-AABBCCDDEEFF',
          organizationId: 'org-1',
          centerId: 'center-1',
          revoked: false,
          paired: true,
        },
      ],
    });

    const bytes = new TextEncoder().encode(wireLine);
    const collected = [];
    for (let offset = 0; offset < bytes.length; offset += 20) {
      const slice = bytes.slice(offset, offset + 20);
      collected.push(...coordinator.pushBleChunk(slice, 50000));
    }
    assert.equal(collected.length, 1);
    assert.equal(collected[0].trusted, true);
    assert.equal(collected[0].trustStatus, 'VERIFIED_REGISTERED');

    const decoded = new EkomilkStreamDecoder({
      profile: 'KAM98_2A_CAPTURED_29_DIGIT_ASCII',
    }).decodeExactPayload(collected[0].envelope.payload, 50000);
    assert.equal(decoded.frames.length, 1);
    assert.equal(decoded.frames[0].channels.fat.value, 4.5);
    assert.equal(decoded.frames[0].channels.snf.value, 9.6);
    assert.equal(decoded.frames[0].channels.clr.value, 33.18);

    // Replaying exact same packet must be rejected
    const replay = coordinator.pushBleChunk(wireLine, 51000);
    assert.equal(replay.length, 1);
    assert.equal(replay[0].trusted, false);
    assert.equal(replay[0].trustStatus, 'REPLAY_SEQUENCE_REJECTED');
  });
});
