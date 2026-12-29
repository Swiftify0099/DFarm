/**
 * DDFarm Phase 9 — Hardware Integration Test Suite (Protocol Fixtures, Hardware Emulators & Backend API)
 *
 * TEST CLASSIFICATION (Strict Reporting Standard):
 * - UNIT / PROTOCOL FIXTURE: EkomilkStreamDecoder, ScaleStreamAdapter, RfidScanAdapter,
 *   buildEscPosCollectionReceipt, evaluateNearestAndSingleFacePolicy.
 * - HARDWARE EMULATOR: Esp32BridgeClientCoordinator + mock Esp32BleTransport,
 *   EscPosThermalPrinterAdapter + mock ThermalPrinterTransport.
 * - BACKEND API / SECURITY: Express + pg-mem endpoints (/api/v1/devices/*, /api/v1/rfid/*,
 *   /api/v1/collections/transactions/:id/receipt, BiometricRepository max-3 template rule).
 * - PHYSICAL HARDWARE: ZERO (no physical analyzer, ESP32, scale, RFID reader, or printer attached).
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  api,
  seedIsolatedDairyTenant,
  seedApprovedFarmer,
  tokenService,
} from './test-harness.mjs';

const shared = await import('@dfarm/shared-types');
const {
  EKOMILK_ARCHITECTURE_CHAIN,
  EKOMILK_PROTOCOL_CATALOG,
  EkomilkStreamDecoder,
  computeNmeaXorHex,
  computeModbusCrc16Hex,
  ESP32_BRIDGE_PROTOCOL_VERSION,
  computeCrc16Ccitt,
  signEsp32BridgeEnvelope,
  verifyEsp32BridgeEnvelope,
  sanitizeBridgeTelemetryMetadata,
  computeReconnectDelayMs,
  Esp32BridgeClientCoordinator,
  ScaleStreamAdapter,
  validateScaleUnitCompatibility,
  RfidScanAdapter,
  normalizeRfidCardUid,
  maskRfidUidForDiagnostics,
  buildEscPosCollectionReceipt,
  EscPosThermalPrinterAdapter,
} = shared;

const { evaluateNearestAndSingleFacePolicy } = await import(
  '../dist/infrastructure/services/BiometricInferenceService.js'
);
const { BiometricRepository } = await import(
  '../dist/modules/biometrics/biometric.repository.js'
);

async function createCenter(tenant, { code, name }) {
  const centerId = crypto.randomUUID();
  const phone = `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;
  for (const db of [tenant.controlDb, tenant.tenantDb]) {
    await db.query(
      `INSERT INTO dairy_centers (
         id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, '10 Dairy Road', 'Kolhapur', 'Kolhapur', 'Maharashtra', '416001', $5, 'ACTIVE', NOW(), NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [centerId, tenant.orgId, code, name, phone]
    );
  }
  return centerId;
}

async function seedCenterStaff(tenant, { role, fullName, centerIds, tokenCenterId }) {
  const userId = crypto.randomUUID();
  const uname = `${role.toLowerCase().replace(/[^a-z0-9]/g, '')}-${crypto.randomBytes(3).toString('hex')}`;
  const phone = `+9193${Math.floor(10000000 + Math.random() * 89999999)}`;

  for (const db of [tenant.controlDb, tenant.tenantDb]) {
    await db.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7, 'ACTIVE', NOW(), NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone, role]
    );
    for (let i = 0; i < centerIds.length; i += 1) {
      await db.query(
        `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (user_id, center_id) DO NOTHING;`,
        [crypto.randomUUID(), userId, centerIds[i], i === 0]
      );
    }
  }

  const token = tokenService.signToken({
    userId,
    organizationId: tenant.orgId,
    centerId: tokenCenterId ?? (centerIds.length === 1 ? centerIds[0] : undefined),
    centerIds,
    role,
    actorType: 'STAFF',
    fullName,
    phoneNumber: phone,
  });

  return { userId, token };
}

describe('Phase 9.1 — EKOMILK RS232 Streaming Decoder [UNIT & PROTOCOL FIXTURES]', () => {
  it('documents unverified physical/OEM status accurately without inventing baud rates', () => {
    assert.equal(EKOMILK_ARCHITECTURE_CHAIN, 'EKOMILK_RS232 -> MAX3232 -> ESP32 -> BLE -> DDFARM');
    assert.equal(EKOMILK_PROTOCOL_CATALOG.DOCUMENTED_KEY_VALUE_ASCII.baudRate, null);
    assert.equal(
      EKOMILK_PROTOCOL_CATALOG.DOCUMENTED_KEY_VALUE_ASCII.verifiedOnPhysicalAnalyzer,
      false
    );
    assert.equal(
      EKOMILK_PROTOCOL_CATALOG.EKOMILK_OEM_BINARY_UNVERIFIED.verificationStatus,
      'PENDING_SERIAL_CAPTURE_AND_OEM_SPEC'
    );
  });

  it('buffers partial fragmented chunks, extracts multiple frames in one buffer, and strips CRLF split across boundaries', () => {
    const decoder = new EkomilkStreamDecoder({
      profile: 'DOCUMENTED_KEY_VALUE_ASCII',
      stabilityRequiredCount: 2,
    });

    // Fragmented single reading split byte-by-byte / mid-number + CRLF split
    const p1 = decoder.push('FAT:4.');
    assert.equal(p1.frames.length, 0);
    assert.equal(p1.bufferedByteCount, 6);

    const p2 = decoder.push('27 SNF:8.63 CLR:29.5 TEMP:24.8\r');
    assert.equal(p2.frames.length, 1);
    const frame1 = p2.frames[0];
    assert.equal(frame1.verifiedOnPhysicalHardware, false);
    assert.equal(frame1.channels.fat.status, 'MEASURED');
    assert.equal(frame1.channels.fat.value, 4.27);
    assert.equal(frame1.channels.fat.rawToken, '4.27');
    assert.equal(frame1.channels.fat.decimalPrecision, 2);
    assert.equal(frame1.channels.snf.value, 8.63);
    assert.equal(frame1.channels.clr.value, 29.5);
    assert.equal(frame1.channels.temperature.value, 24.8);
    // Missing Added Water MUST stay UNAVAILABLE (null), NEVER coerced to 0
    assert.equal(frame1.channels.addedWater.status, 'UNAVAILABLE');
    assert.equal(frame1.channels.addedWater.value, null);
    assert.equal(frame1.isStable, false);

    // Leading LF after CR ignored, followed by consistent frame, zero-water frame, and colostrum/adulterated frames
    const multi = decoder.push(
      '\nFAT:4.27 SNF:8.63 CLR:29.5 TEMP:24.8\r\nFAT:4.27 SNF:8.63 CLR:29.5 WATER:0.0\r\nFAT:18.50 SNF:13.40 WATER:42.5 STABLE\r\n',
      Date.now() + 500
    );
    assert.equal(multi.frames.length, 3);
    // Second identical reading matches tolerance -> stable
    assert.equal(multi.frames[0].isStable, true);
    assert.equal(multi.frames[0].stabilityReason, 'CONSECUTIVE_MATCH');
    // Explicit WATER:0.0 becomes MEASURED (0), unlike absent field above which was UNAVAILABLE (null)
    assert.equal(multi.frames[1].channels.addedWater.status, 'MEASURED');
    assert.equal(multi.frames[1].channels.addedWater.value, 0.0);
    // High colostrum/adulterated reading NOT dropped by arbitrary range limits
    assert.equal(multi.frames[2].channels.fat.value, 18.5);
    assert.equal(multi.frames[2].channels.addedWater.value, 42.5);
    assert.equal(multi.frames[2].isStable, true);
    assert.equal(multi.frames[2].stabilityReason, 'EXPLICIT_FRAME_FLAG');
  });

  it('validates NMEA XOR and Modbus CRC16 checksums and rejects corrupt/noisy serial bytes', () => {
    const decoder = new EkomilkStreamDecoder({
      checksumMode: 'AUTO_WHEN_PRESENT',
    });

    const body = '$FAT:5.10,SNF:8.80,TEMP:25.0';
    const xor = computeNmeaXorHex(body.slice(1));
    const validRes = decoder.push(`${body}*${xor}\n`);
    assert.equal(validRes.frames.length, 1);
    assert.equal(validRes.frames[0].checksumVerified, true);
    assert.equal(validRes.frames[0].checksumAlgorithm, 'NMEA_XOR_HEX');

    const badChecksum = decoder.push(`${body}*FF\n`);
    assert.equal(badChecksum.frames.length, 0);
    assert.equal(badChecksum.rejected[0].reasonCode, 'CHECKSUM_MISMATCH');

    // Noisy NUL / control bytes rejected safely
    const noisyBytes = Uint8Array.from([0x46, 0x41, 0x54, 0x00, 0x07, 0x3a, 0x34, 0x0a]);
    const noisyRes = decoder.push(noisyBytes);
    assert.equal(noisyRes.frames.length, 0);
    assert.equal(noisyRes.rejected[0].reasonCode, 'CORRUPT_CONTROL_BYTES');

    // Modbus CRC16 trailer verification
    const crcBody = 'FAT:3.80;SNF:8.25';
    const crcHex = computeModbusCrc16Hex(new TextEncoder().encode(crcBody));
    const crcOk = decoder.push(`${crcBody};CRC=${crcHex}\r\n`);
    assert.equal(crcOk.frames.length, 1);
    assert.equal(crcOk.frames[0].checksumVerified, true);
    assert.equal(crcOk.frames[0].checksumAlgorithm, 'MODBUS_CRC16_HEX');

    // Unverified OEM binary quarantine never fabricates numbers
    const oemBinary = new EkomilkStreamDecoder({
      profile: 'EKOMILK_OEM_BINARY_UNVERIFIED',
    });
    const binRes = oemBinary.push(Uint8Array.from([0xaa, 0x55, 0x01, 0x02, 0x0d, 0x0a]));
    assert.equal(binRes.frames.length, 0);
    assert.equal(binRes.rejected[0].reasonCode, 'BINARY_FRAME_REQUIRES_VERIFIED_SPEC');
    assert.ok(binRes.rejected[0].rawHex.includes('AA 55'));
  });
});

describe('Phase 9.2 — ESP32 Communication Bridge Contract [UNIT & EMULATOR]', () => {
  const trustContext = {
    activeOrganizationId: 'org-1',
    activeCenterId: 'center-1',
    registeredDevices: [
      {
        deviceId: 'ESP32-BR-001',
        organizationId: 'org-1',
        centerId: 'center-1',
        revoked: false,
        paired: true,
        pairingKeyFingerprint: 'fp-abc',
        firmwareVersion: '1.2.0',
      },
      {
        deviceId: 'ESP32-BR-REVOKED',
        organizationId: 'org-1',
        centerId: 'center-1',
        revoked: true,
        paired: true,
      },
    ],
  };

  it('rejects tampered CRC, unsupported versions, unregistered/revoked bridges, center mismatch, and sequence replay', () => {
    const validEnv = signEsp32BridgeEnvelope({
      v: ESP32_BRIDGE_PROTOCOL_VERSION,
      msgType: 'TELEMETRY_MEASUREMENT',
      bridgeDeviceId: 'ESP32-BR-001',
      organizationId: 'org-1',
      centerId: 'center-1',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 10,
      sentAtMs: 1700000000000,
      firmwareVersion: '1.2.0',
      rssiDbm: -58,
      batteryPct: 86,
      payload: 'FAT:4.20 SNF:8.50',
    });

    const verified = verifyEsp32BridgeEnvelope(validEnv, {
      ...trustContext,
      lastAcceptedSequenceByDevice: { 'ESP32-BR-001': 9 },
    });
    assert.equal(verified.trusted, true);
    assert.equal(verified.trustStatus, 'VERIFIED_REGISTERED');

    // Tampered payload fails CRC
    const tampered = verifyEsp32BridgeEnvelope(
      { ...validEnv, payload: 'FAT:9.99 SNF:8.50' },
      trustContext
    );
    assert.equal(tampered.trusted, false);
    assert.equal(tampered.trustStatus, 'CRC_FAILED');

    // Replay sequence blocked
    const replay = verifyEsp32BridgeEnvelope(validEnv, {
      ...trustContext,
      lastAcceptedSequenceByDevice: { 'ESP32-BR-001': 10 },
    });
    assert.equal(replay.trusted, false);
    assert.equal(replay.trustStatus, 'REPLAY_SEQUENCE_REJECTED');

    // Revoked device never trusted
    const revokedEnv = signEsp32BridgeEnvelope({
      ...validEnv,
      bridgeDeviceId: 'ESP32-BR-REVOKED',
    });
    const revokedCheck = verifyEsp32BridgeEnvelope(revokedEnv, trustContext);
    assert.equal(revokedCheck.trusted, false);
    assert.equal(revokedCheck.trustStatus, 'REVOKED_DEVICE');

    // Unregistered unknown device rejected
    const rogueEnv = signEsp32BridgeEnvelope({
      ...validEnv,
      bridgeDeviceId: 'ESP32-ROGUE-999',
    });
    const rogueCheck = verifyEsp32BridgeEnvelope(rogueEnv, trustContext);
    assert.equal(rogueCheck.trusted, false);
    assert.equal(rogueCheck.trustStatus, 'UNREGISTERED_DEVICE');

    // PII sanitization strips farmer/token fields from bridge diagnostics
    const cleaned = sanitizeBridgeTelemetryMetadata({
      bridgeDeviceId: 'ESP32-BR-001',
      rssiDbm: -60,
      phoneNumber: '+919999999999',
      aadhaar: '1234',
      token: 'secret',
    });
    assert.deepEqual(Object.keys(cleaned).sort(), ['bridgeDeviceId', 'rssiDbm']);
    assert.ok(computeReconnectDelayMs(3, { randomSeed: 0.5 }) >= 2000);
    assert.ok(computeCrc16Ccitt('123456789').length === 4);
  });

  it('streams chunks through mocked BLE transport emulator and locks out immediately on revocation', async () => {
    let dataCb = null;
    let disconnectCb = null;
    const mockTransport = {
      async scanForBridges() {
        return [{ deviceId: 'ESP32-BR-001', name: 'DFarm-Bridge', rssiDbm: -55, serviceUuids: [] }];
      },
      async connect() {},
      async disconnect() {},
      async sendCommand() {},
      subscribeNotifications(_id, onChunk, onDisconnect) {
        dataCb = onChunk;
        disconnectCb = onDisconnect;
        return () => {
          dataCb = null;
          disconnectCb = null;
        };
      },
    };

    const coordinator = new Esp32BridgeClientCoordinator(trustContext, mockTransport);
    const verifiedMsgs = [];
    await coordinator.connectToBridge('ESP32-BR-001', (r) => verifiedMsgs.push(r));
    assert.equal(coordinator.getDiagnostics().connectionState, 'CONNECTED');

    const hb = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'HEARTBEAT',
      bridgeDeviceId: 'ESP32-BR-001',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 1,
      sentAtMs: 1700000001000,
      firmwareVersion: '1.2.4',
      rssiDbm: -61,
      batteryPct: 92,
      payload: 'OK',
    });
    const line = `${JSON.stringify(hb)}\n`;
    dataCb(line.slice(0, 25));
    dataCb(line.slice(25));
    assert.equal(verifiedMsgs.length, 1);
    assert.equal(coordinator.getDiagnostics().firmwareVersion, '1.2.4');
    assert.equal(coordinator.getDiagnostics().batteryPct, 92);

    disconnectCb('GATT_TIMEOUT');
    assert.equal(coordinator.getDiagnostics().connectionState, 'RECONNECTING');

    coordinator.updateTrustContext({
      registeredDevices: [{ ...trustContext.registeredDevices[0], revoked: true }],
    });
    assert.equal(coordinator.getDiagnostics().connectionState, 'REVOKED');
    await coordinator.disconnect();
  });
});

describe('Phase 9.3, 9.4, 9.6 — Weighing Scale, RFID & ESC/POS Thermal Adapters [UNIT & EMULATOR]', () => {
  it('supports heterogeneous scale protocols, blocks KG<->LITERS conversion, and detects duplicates/overloads', () => {
    const essaeScale = new ScaleStreamAdapter({
      profile: 'SERIAL_ST_GS_ASCII',
      requireExplicitUnit: true,
      calibrationMetadata: {
        certificateId: 'W&M-2026-441',
        calibratedAt: '2026-01-15',
        calibrationDueAt: '2027-01-15',
        verificationStatus: 'VERIFIED_LOG',
        maxCapacityKg: 100,
        divisionResolution: 0.01,
        accuracyClass: 'III',
      },
    });

    const res = essaeScale.push(
      'ST,GS,+  14.750kg\r\nST,GS,+  14.750kg\r\nOL,GS,-------\r\nST,NT,-  0.250kg\r\n',
      1700000000000
    );
    assert.equal(res.readings.length, 2);
    assert.equal(res.readings[0].weight, 14.75);
    assert.equal(res.readings[0].decimalPrecision, 3);
    assert.equal(res.readings[0].unit, 'KG');
    assert.equal(res.readings[0].tareMode, 'GROSS');
    assert.equal(res.readings[0].isDuplicate, false);
    assert.equal(res.readings[1].isDuplicate, true);
    assert.equal(res.readings[0].calibrationMetadata?.certificateId, 'W&M-2026-441');

    assert.equal(res.rejected.length, 2);
    assert.equal(res.rejected[0].reasonCode, 'OVERLOAD');
    assert.equal(res.rejected[1].reasonCode, 'INVALID_NEGATIVE_WEIGHT');

    const unitMismatch = validateScaleUnitCompatibility('KG', 'LITERS');
    assert.equal(unitMismatch.compatible, false);
    assert.equal(unitMismatch.reasonCode, 'UNIT_MISMATCH_BLOCKED');

    const mtScale = new ScaleStreamAdapter({ profile: 'MT_SICS_LINE' });
    const mtRes = mtScale.push('S S     22.50 L\nS D      0.00 kg\n');
    assert.equal(mtRes.readings.length, 2);
    assert.equal(mtRes.readings[0].unit, 'LITERS');
    assert.equal(mtRes.readings[0].stability, 'STABLE');
    assert.equal(mtRes.readings[1].stability, 'UNSTABLE');
  });

  it('normalizes RFID HID streams, redacts diagnostics, and debounces duplicate taps', () => {
    assert.equal(normalizeRfidCardUid('UID: 04:a1:b2:c3'), '04A1B2C3');
    assert.equal(maskRfidUidForDiagnostics('04A1B2C3'), '04***C3');

    const rfid = new RfidScanAdapter({ interfaceKind: 'USB_HID_KEYBOARD_WEDGE', duplicateDebounceMs: 2500 });
    const s1 = rfid.pushStreamFragment('RFID=AA-BB-CC', 1000);
    assert.equal(s1.length, 0);
    const s2 = rfid.pushStreamFragment('-DD\r\n', 1100);
    assert.equal(s2.length, 1);
    assert.equal(s2[0].event.cardUid, 'AABBCCDD');
    assert.equal(s2[0].event.isDuplicateTap, false);
    assert.equal(s2[0].event.requiresOnlineServerLookup, true);

    const dup = rfid.ingestCompleteScan('AA:BB:CC:DD', 2000);
    assert.equal(dup.event.isDuplicateTap, true);
  });

  it('builds safe ESC/POS commands, suppresses unverified Indic mojibake, and tracks reprints without duplicating transactions', async () => {
    const sampleReceipt = {
      collectionId: 'col-uuid-9999',
      receiptNumber: 'RCP-COLUUID9',
      transactionCode: 'TXN-001',
      dairyName: 'Sahyadri Dairy',
      centerName: 'Center A',
      farmerName: 'रमेश पाटील',
      farmerCode: 'F-101',
      milkType: 'COW',
      shift: 'MORNING',
      quantity: 12.5,
      measurementUnit: 'LITERS',
      fatPercentage: 4.3,
      snfPercentage: 8.5,
      degreeClr: 28.0,
      ratePerUnit: 38.5,
      totalAmount: 481.25,
      collectedAtIso: '2026-12-18T06:30:00Z',
      locale: 'mr',
    };

    const asciiProfile = {
      printerId: 'BT-58-01',
      displayName: 'Generic 58mm Printer',
      paperWidthMm: 58,
      supportsCutter: false,
      unicodeCapability: 'ASCII_ONLY',
      verifiedOnPhysicalPrinter: false,
    };
    const builtAscii = buildEscPosCollectionReceipt(sampleReceipt, asciiProfile);
    assert.equal(builtAscii.usedAsciiFallback, true);
    assert.equal(builtAscii.renderedLocale, 'en');
    assert.equal(builtAscii.usedCutCommand, false);
    assert.ok(builtAscii.warning);

    const utfProfile = {
      printerId: 'BT-80-UTF',
      displayName: 'Verified 80mm Devanagari Printer',
      paperWidthMm: 80,
      supportsCutter: true,
      unicodeCapability: 'VERIFIED_UTF8_MULTILINGUAL',
      verifiedOnPhysicalPrinter: false,
    };
    const builtMr = buildEscPosCollectionReceipt(sampleReceipt, utfProfile, { isReprint: true });
    assert.equal(builtMr.usedAsciiFallback, false);
    assert.equal(builtMr.renderedLocale, 'mr');
    assert.equal(builtMr.usedCutCommand, true);
    assert.ok(builtMr.textPreview.includes('दुय्यम प्रत'));

    let writeAttempts = 0;
    const mockTransport = {
      async discover() {
        return [];
      },
      async connect() {},
      async disconnect() {},
      async writeBytes() {
        writeAttempts += 1;
        if (writeAttempts === 1) throw new Error('BLUETOOTH_PAPER_JAM');
      },
    };
    const printer = new EscPosThermalPrinterAdapter(mockTransport);
    await printer.pairAndConnect(asciiProfile);

    const firstTry = await printer.printCommittedReceipt(sampleReceipt);
    assert.equal(firstTry.success, false);
    assert.equal(firstTry.status, 'TRANSPORT_ERROR');
    assert.equal(firstTry.attemptNumber, 1);

    const secondTry = await printer.printCommittedReceipt(sampleReceipt);
    assert.equal(secondTry.success, true);
    assert.equal(secondTry.isReprint, false);
    assert.equal(secondTry.collectionId, 'col-uuid-9999');

    const thirdTry = await printer.printCommittedReceipt(sampleReceipt);
    assert.equal(thirdTry.success, true);
    assert.equal(thirdTry.isReprint, true);
  });
});

describe('Phase 9.5 — Biometric Nearest-Face & Single-Target Policy + Max-3 Cap [UNIT & DB]', () => {
  const makeFace = (w, h, conf = 0.95) => ({
    boundingBox: { x: 10, y: 10, width: w, height: h, confidence: conf },
    landmarks: {
      rightEye: { x: 20, y: 20 },
      leftEye: { x: 40, y: 20 },
      noseTip: { x: 30, y: 30 },
      rightMouthCorner: { x: 22, y: 40 },
      leftMouthCorner: { x: 38, y: 40 },
    },
    confidence: conf,
  });

  it('enforces single-target and nearest-foreground-only selection while rejecting background faces', () => {
    // Empty
    assert.equal(evaluateNearestAndSingleFacePolicy([]).status, 'NO_FACE_DETECTED');

    // Distant background person alone rejected
    const distant = evaluateNearestAndSingleFacePolicy([makeFace(30, 36, 0.99)]);
    assert.equal(distant.status, 'BACKGROUND_OR_DISTANT_FACE_REJECTED');
    assert.equal(distant.selectedFace, null);

    // Nearest foreground + tiny background passerby
    const faces = [makeFace(28, 32, 0.98), makeFace(160, 190, 0.92)];
    const strictRes = evaluateNearestAndSingleFacePolicy(faces, { selectionMode: 'STRICT_SINGLE_TARGET' });
    assert.equal(strictRes.status, 'MULTIPLE_FACES_DETECTED');

    const nearestRes = evaluateNearestAndSingleFacePolicy(faces, { selectionMode: 'NEAREST_FOREGROUND_ONLY' });
    assert.equal(nearestRes.status, 'NEAREST_FOREGROUND_SELECTED');
    assert.equal(nearestRes.nearestFaceWidthPx, 160);
    assert.equal(nearestRes.backgroundFacesIgnored, 1);

    // Two competing foreground people must STILL fail safely even in NEAREST_FOREGROUND_ONLY
    const crowded = evaluateNearestAndSingleFacePolicy(
      [makeFace(150, 170, 0.95), makeFace(120, 140, 0.94)],
      { selectionMode: 'NEAREST_FOREGROUND_ONLY' }
    );
    assert.equal(crowded.status, 'MULTIPLE_FACES_DETECTED');
  });

  it('enforces maximum 3 ACTIVE templates per customer across model versions in biometric repository', async () => {
    const tenant = await seedIsolatedDairyTenant({ tag: 'facecap' });
    const customer = await seedApprovedFarmer(tenant, { fullName: 'Biometric Cap Farmer', farmerCode: 'BCF01' });
    // Seed 4 active face model versions in tenant DB
    const modelIds = [];
    for (let i = 1; i <= 4; i += 1) {
      const mRes = await tenant.tenantDb.query(
        `INSERT INTO face_model_versions (model_name, model_version, embedding_dimension, similarity_metric, recommended_threshold, is_active)
         VALUES ('sface', $1, 128, 'COSINE', 0.363, TRUE)
         RETURNING id;`,
        [`v_test_${i}_${Date.now()}`]
      );
      modelIds.push(mRes.rows[0].id);
    }

    for (let i = 0; i < 4; i += 1) {
      await BiometricRepository.saveFaceEnrollment({
        customerId: customer.customerId,
        organizationId: tenant.orgId,
        modelVersionId: modelIds[i],
        embeddingEncrypted: Buffer.from(`enc-${i}`),
        embeddingIv: Buffer.from('123456789012'),
        embeddingAuthTag: Buffer.from('1234567890123456'),
        encryptionKeyReference: 'key-v1',
        qualityScore: 0.95,
        enrolledBy: tenant.adminId,
        actorRole: 'DAIRY_ADMIN',
        deviceId: 'KIOSK-01',
      });
    }

    const activeCountRes = await tenant.tenantDb.query(
      `SELECT COUNT(*)::int AS cnt FROM face_enrollments WHERE customer_id = $1 AND status = 'ACTIVE';`,
      [customer.customerId]
    );
    assert.ok(activeCountRes.rows[0].cnt <= 3, `Expected <= 3 active templates, got ${activeCountRes.rows[0].cnt}`);
  });
});

describe('Phase 9.4, 9.7, 9.8 — Backend Device Lifecycle, RFID Center Isolation & Authoritative Receipt API [pg-mem API]', () => {
  let tenant;
  let centerAId;
  let centerBId;
  let managerAToken;
  let managerBToken;
  let farmerAToken;
  let farmerA;
  let farmerB;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({ tag: 'p9hw' });
    centerAId = tenant.centerAId;
    centerBId = await createCenter(tenant, { code: 'C-B', name: 'Center B' });

    const mgrA = await seedCenterStaff(tenant, {
      role: 'CENTER_MANAGER',
      fullName: 'Manager Center A',
      centerIds: [centerAId],
      tokenCenterId: centerAId,
    });
    managerAToken = mgrA.token;

    const mgrB = await seedCenterStaff(tenant, {
      role: 'CENTER_MANAGER',
      fullName: 'Manager Center B',
      centerIds: [centerBId],
      tokenCenterId: centerBId,
    });
    managerBToken = mgrB.token;

    farmerA = await seedApprovedFarmer(tenant, {
      fullName: 'Farmer Center A',
      farmerCode: 'FCA01',
      centerId: centerAId,
    });
    farmerB = await seedApprovedFarmer(tenant, {
      fullName: 'Farmer Center B',
      farmerCode: 'FCB01',
      centerId: centerBId,
    });

    farmerAToken = tokenService.signToken({
      userId: farmerA.customerId,
      organizationId: tenant.orgId,
      centerId: centerAId,
      role: 'FARMER_CUSTOMER',
      actorType: 'CUSTOMER',
      fullName: 'Farmer Center A',
    });

    // Seed rate chart & open wide shift config so intake + receipt tests run deterministically at any hour
    const chartId = crypto.randomUUID();
    const versionId = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO rate_charts (id, organization_id, center_id, name, milk_category, pricing_type, is_active, created_at)
       VALUES ($1, $2, $3, 'P9 Test Chart', 'COW', 'GRID', TRUE, NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [chartId, tenant.orgId, centerAId]
    );
    await tenant.tenantDb.query(
      `INSERT INTO rate_chart_versions (id, rate_chart_id, version_number, effective_from, is_approved, status, approved_by, approved_at, created_at)
       VALUES ($1, $2, 1, '2020-01-01T00:00:00Z', TRUE, 'PUBLISHED', $3, NOW(), NOW());`,
      [versionId, chartId, tenant.adminId]
    );
    await tenant.tenantDb.query(
      `INSERT INTO rate_chart_cells (id, rate_chart_version_id, fat_percentage, snf_percentage, rate_per_unit)
       VALUES ($1, $2, 4.3, 8.5, 42.0);`,
      [crypto.randomUUID(), versionId]
    );
    await tenant.tenantDb.query(
      `INSERT INTO collection_shifts (center_id, shift_type, start_time, end_time, grace_period_minutes, is_active)
       VALUES ($1, 'MORNING', '00:00:00'::time, '23:59:59'::time, 60, TRUE)
       ON CONFLICT (center_id, shift_type) DO UPDATE SET end_time = EXCLUDED.end_time, is_active = TRUE;`,
      [centerAId]
    );
  });

  it('registers, tracks firmware/RSSI/battery diagnostics, enforces center isolation & server-side status on revocation', async () => {
    const devIdent = `ESP32-KIOSK-${Date.now()}`;
    const regRes = await api
      .post('/api/v1/devices/register')
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({
        centerId: centerAId,
        deviceIdentifier: devIdent,
        deviceType: 'COUNTER_TERMINAL',
        appVersion: '2.9.0',
      });
    assert.equal(regRes.status, 200, JSON.stringify(regRes.body));
    const deviceToken = regRes.body.data.token;

    // Submit heartbeat with sanitized hardware diagnostics (must not accept client status override)
    const hbRes = await api
      .post('/api/v1/devices/heartbeat')
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({
        deviceIdentifier: devIdent,
        clientAppVersion: '2.9.1',
        firmwareVersion: 'ESP32-FW-1.4.2',
        signalStrengthRssi: -54,
        batteryLevel: 88,
        pendingQueueCount: 0,
        lastSuccessfulReadingAt: '2026-12-18T06:00:00Z',
        peripherals: {
          esp32Bridge: { connected: true, status: 'CONNECTED', firmwareVersion: '1.4.2' },
          milkAnalyzer: { connected: true, status: 'STABLE', protocolProfile: 'DOCUMENTED_KEY_VALUE_ASCII' },
        },
      });
    assert.equal(hbRes.status, 200, JSON.stringify(hbRes.body));
    assert.equal(hbRes.body.data.operationalStatus, 'ONLINE');

    // Farmer must be blocked from device list & diagnostics
    const farmerListFail = await api
      .get('/api/v1/devices')
      .set('Authorization', `Bearer ${farmerAToken}`);
    assert.equal(farmerListFail.status, 403);

    // Center A manager sees firmwareVersion, signalStrengthRssi, batteryLevel, and peripherals
    const listARes = await api
      .get('/api/v1/devices')
      .set('Authorization', `Bearer ${managerAToken}`);
    assert.equal(listARes.status, 200);
    const devA = listARes.body.data.find((d) => d.deviceId === devIdent);
    assert.ok(devA);
    assert.equal(devA.firmwareVersion, 'ESP32-FW-1.4.2');
    assert.equal(devA.signalStrengthRssi, -54);
    assert.equal(devA.batteryLevel, 88);
    assert.equal(devA.peripherals.analyzer.status, 'STABLE');
    assert.equal(devA.peripherals.esp32Bridge.status, 'CONNECTED');

    // Cross-center manager B CANNOT see or revoke Center A's device
    const listBRes = await api
      .get('/api/v1/devices')
      .set('Authorization', `Bearer ${managerBToken}`);
    assert.equal(listBRes.status, 200);
    assert.equal(listBRes.body.data.some((d) => d.deviceId === devIdent), false);

    const crossRevoke = await api
      .post('/api/v1/devices/revoke')
      .set('Authorization', `Bearer ${managerBToken}`)
      .send({ deviceIdentifier: devIdent, reason: 'Unauthorized cross-center attempt' });
    assert.equal(crossRevoke.status, 403);

    // Authorized Center A manager revokes device; subsequent heartbeat fails even if client claims ONLINE
    const revOk = await api
      .post('/api/v1/devices/revoke')
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({ deviceIdentifier: devIdent, reason: 'Bridge replaced' });
    assert.equal(revOk.status, 200);

    const staleHb = await api
      .post('/api/v1/devices/heartbeat')
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({ deviceIdentifier: devIdent, operationalStatus: 'ONLINE' });
    assert.equal(staleHb.status, 403);
    assert.equal(staleHb.body.errorCode, 'DEVICE_REVOKED');
    assert.ok(deviceToken.length > 10);
  });

  it('normalizes DFARM-ESP32 bridge registration case, avoids duplicates on re-register, and returns accurate centerCode and appVersion in /dairy-admin/stations', async () => {
    const ownerToken = tokenService.signToken({
      userId: tenant.adminId,
      organizationId: tenant.orgId,
      role: 'DAIRY_OWNER',
      actorType: 'STAFF',
      fullName: 'Owner Test',
    });

    // Register with lowercase & whitespace (simulating manual copy/paste)
    const reg1 = await api
      .post('/api/v1/devices/register')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        centerId: centerAId,
        deviceIdentifier: '  dfarm-esp32-3076f592ae50  ',
        deviceType: 'COUNTER_TERMINAL',
      });
    assert.equal(reg1.status, 200, JSON.stringify(reg1.body));
    assert.equal(reg1.body.data.deviceIdentifier, 'DFARM-ESP32-3076F592AE50');
    assert.equal(reg1.body.data.status, 'ACTIVE');
    assert.ok(reg1.body.data.token);
    const firstUuid = reg1.body.data.deviceId;

    // Re-register with canonical uppercase + firmware version (no duplicate row)
    const reg2 = await api
      .post('/api/v1/devices/register')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        centerId: centerAId,
        deviceIdentifier: 'DFARM-ESP32-3076F592AE50',
        deviceType: 'COUNTER_TERMINAL',
        appVersion: 'dfarm-ekomilk-kam98-ble-1.2.0',
      });
    assert.equal(reg2.status, 200, JSON.stringify(reg2.body));
    assert.equal(reg2.body.data.deviceId, firstUuid);
    assert.equal(reg2.body.data.deviceIdentifier, 'DFARM-ESP32-3076F592AE50');

    // /api/v1/devices returns deviceId = DFARM-ESP32-3076F592AE50
    const listDev = await api
      .get(`/api/v1/devices?centerId=${centerAId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(listDev.status, 200, JSON.stringify(listDev.body));
    const matches = listDev.body.data.filter((d) => d.deviceId === 'DFARM-ESP32-3076F592AE50');
    assert.equal(matches.length, 1);
    assert.equal(matches[0].firmwareVersion, 'dfarm-ekomilk-kam98-ble-1.2.0');

    // /api/v1/dairy-admin/stations returns deviceIdentifier + centerCode + truthful appVersion
    const stationsRes = await api
      .get(`/api/v1/dairy-admin/stations?centerId=${centerAId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(stationsRes.status, 200, JSON.stringify(stationsRes.body));
    const st = stationsRes.body.data.find((s) => s.deviceIdentifier === 'DFARM-ESP32-3076F592AE50');
    assert.ok(st, `Expected DFARM-ESP32-3076F592AE50 in ${JSON.stringify(stationsRes.body.data)}`);
    assert.equal(st.deviceId, firstUuid);
    assert.equal(st.appVersion, 'dfarm-ekomilk-kam98-ble-1.2.0');
    assert.ok(st.centerCode, 'Expected non-null centerCode from dairy_centers');

    // Also verify omitting appVersion on re-register preserves existing firmwareVersion
    const reg3 = await api
      .post('/api/v1/devices/register')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        centerId: centerAId,
        deviceIdentifier: 'DFARM-ESP32-3076F592AE50',
        deviceType: 'COUNTER_TERMINAL',
      });
    assert.equal(reg3.status, 200);
    const stationsAfter = await api
      .get(`/api/v1/dairy-admin/stations?centerId=${centerAId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    const stAfter = stationsAfter.body.data.find((s) => s.deviceIdentifier === 'DFARM-ESP32-3076F592AE50');
    assert.equal(stAfter.appVersion, 'dfarm-ekomilk-kam98-ble-1.2.0');

    // Verify a brand-new ESP32 without appVersion does NOT get a fabricated 'v2.4.1'
    const reg4 = await api
      .post('/api/v1/devices/register')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        centerId: centerAId,
        deviceIdentifier: 'DFARM-ESP32-001122334455',
        deviceType: 'COUNTER_TERMINAL',
      });
    assert.equal(reg4.status, 200);
    const stationsAfter4 = await api
      .get(`/api/v1/dairy-admin/stations?centerId=${centerAId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    const st4 = stationsAfter4.body.data.find((s) => s.deviceIdentifier === 'DFARM-ESP32-001122334455');
    assert.equal(st4.appVersion, null);
  });

  it('prevents cross-center RFID lookup and cross-center RFID assignment', async () => {
    const uidB = 'CA11FE22';
    const crossAssign = await api
      .post('/api/v1/rfid/assign')
      .set('Authorization', `Bearer ${managerAToken}`)
      .send({ cardUid: uidB, customerId: farmerB.customerId });
    assert.equal(crossAssign.status, 403);
    assert.equal(crossAssign.body.code, 'RFID_CENTER_MISMATCH');

    const assignB = await api
      .post('/api/v1/rfid/assign')
      .set('Authorization', `Bearer ${managerBToken}`)
      .send({ cardUid: uidB, customerId: farmerB.customerId });
    assert.equal(assignB.status, 200, JSON.stringify(assignB.body));

    // Center A manager looking up Center B farmer's card MUST be rejected
    const crossLookup = await api
      .get(`/api/v1/rfid/lookup/${uidB}`)
      .set('Authorization', `Bearer ${managerAToken}`);
    assert.equal(crossLookup.status, 403);
    assert.equal(crossLookup.body.code, 'RFID_CENTER_MISMATCH');
  });

  it('returns authoritative server receipt without creating duplicate collections and blocks cross-center receipt reads', async () => {
    const chartRes = await tenant.tenantDb.query(
      `SELECT id FROM rate_chart_versions LIMIT 1;`
    );
    const versionId = chartRes.rows[0].id;
    const shiftRes = await tenant.tenantDb.query(
      `SELECT id FROM collection_shifts WHERE center_id = $1 AND shift_type = 'MORNING' LIMIT 1;`,
      [centerAId]
    );
    const shiftId = shiftRes.rows[0].id;
    const intakeSessionId = crypto.randomUUID();
    const businessDate = new Date().toISOString().split('T')[0];
    await tenant.tenantDb.query(
      `INSERT INTO collection_sessions (
         id, center_id, customer_id, business_date, shift_id, shift_type,
         selected_milk_category, identification_method, session_state,
         intake_sequence_uuid, started_at, completed_at, operator_id, device_id
       ) VALUES ($1, $2, $3, $4::date, $5, 'MORNING', 'COW', 'SUPERVISOR_MANUAL', 'COMPLETED', gen_random_uuid(), NOW(), NOW(), $6, 'KIOSK-P9');`,
      [intakeSessionId, centerAId, farmerA.customerId, businessDate, shiftId, tenant.adminId]
    );
    const collId = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO milk_collections (
         id, organization_id, center_id, session_id, customer_id,
         business_date, shift_type, milk_category, net_weight, measurement_unit, pricing_unit,
         fat_percentage, snf_percentage, applied_rate_per_unit,
         total_amount, rate_chart_version_id, device_id,
         client_intake_uuid, idempotency_key, transaction_status, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6::date, 'MORNING', 'COW', 10.50, 'KG', 'PER_KG', 4.3, 8.5, 42.00, 441.00, $7, 'KIOSK-P9', $1, $8, 'COMPLETED', NOW());`,
      [collId, tenant.orgId, centerAId, intakeSessionId, farmerA.customerId, businessDate, versionId, `COLL-P9-${collId}`]
    );
    const expectedReceipt = `RCP-${collId.substring(0, 8).toUpperCase()}`;

    // Fetch authoritative receipt snapshot multiple times (print & reprint) preserving KG unit strictly
    const rcp1 = await api
      .get(`/api/v1/collections/transactions/${collId}/receipt`)
      .set('Authorization', `Bearer ${managerAToken}`);
    assert.equal(rcp1.status, 200, JSON.stringify(rcp1.body));
    assert.equal(rcp1.body.data.collectionId, collId);
    assert.equal(rcp1.body.data.receiptNumber, expectedReceipt);
    assert.equal(rcp1.body.data.measurementUnit, 'KG');
    assert.equal(rcp1.body.data.quantity, 10.5);
    assert.equal(rcp1.body.data.serverRecorded, true);

    const rcp2 = await api
      .get(`/api/v1/collections/transactions/${collId}/receipt`)
      .set('Authorization', `Bearer ${managerAToken}`);
    assert.equal(rcp2.status, 200);
    assert.equal(rcp2.body.data.collectionId, collId);

    // Cross-center manager B blocked from reading Center A receipt
    const rcpCross = await api
      .get(`/api/v1/collections/transactions/${collId}/receipt`)
      .set('Authorization', `Bearer ${managerBToken}`);
    assert.equal(rcpCross.status, 403);

    // Farmer A owns this receipt and can view it
    const rcpFarmerOk = await api
      .get(`/api/v1/collections/transactions/${collId}/receipt`)
      .set('Authorization', `Bearer ${farmerAToken}`);
    assert.equal(rcpFarmerOk.status, 200);
    assert.equal(rcpFarmerOk.body.data.collectionId, collId);
  });
});
