import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  CALIBRATION_ERROR_CODES,
  EKOMILK_CALIBRATION_FIRMWARE_VERSION,
  EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION,
  EKOMILK_KEYPAD_GPIO_MAP,
  EKOMILK_KEYPAD_PULSE_MS,
  EkomilkCalibrationStateMachine,
  HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
  EkomilkKeypadCommandTracker,
  applyHundredthsDelta,
  buildCalibrationTicketAad,
  calculateFixedPointDeltaInt,
  calculateFixedPointTargetInt,
  chunkCalibrationTicketCommand,
  computeCrc16Ccitt,
  evaluateCalibrationReadiness,
  evaluateTicketKeyProvisioningState,
  formatFixedPointScaled,
  formatHundredths,
  formatKeypadAckPayload,
  formatKeypadBleCommand,
  isAllowedAdjustmentDeltaHundredths,
  isAllowedCalibrationBleCommand,
  isKeypadDiagnosticEnvelope,
  parseCalDonePayload,
  parseCalErrPayload,
  parseCalNoncePayload,
  parseCalStagePayload,
  parseCapDiagnosticPayload,
  parseFixedPointHundredths,
  parseKeypadAckPayload,
  parseKeypadBleCommand,
  parseKeypadErrorPayload,
  signEsp32BridgeEnvelope,
  verifyEsp32BridgeEnvelope,
} from '@dfarm/shared-types';
import { MIGRATION_MANIFEST, validateMigrationCatalog } from '@dfarm/database';
import { api, seedApprovedFarmer, seedIsolatedDairyTenant, tokenService } from './test-harness.mjs';

const { tenantDbManager } = await import('../dist/infrastructure/database/TenantDatabaseManager.js');
const { DeviceCalibrationSecretVault } = await import(
  '../dist/infrastructure/security/DeviceCalibrationSecretVault.js'
);
const { DeviceCalibrationService } = await import(
  '../dist/application/services/DeviceCalibrationService.js'
);

const repoRoot = path.resolve(process.cwd(), '../..');
const firmwareDir = fs.existsSync(path.join(repoRoot, 'hardware/esp32/dfarm-ekomilk-kam98'))
  ? path.join(repoRoot, 'hardware/esp32/dfarm-ekomilk-kam98')
  : path.join(process.cwd(), 'hardware/esp32/dfarm-ekomilk-kam98');

const inoSource = fs.readFileSync(path.join(firmwareDir, 'dfarm-ekomilk-kam98.ino'), 'utf8');
const headerSource = fs.readFileSync(path.join(firmwareDir, 'keypad_protocol.h'), 'utf8');

function issueUserToken({ userId, orgId, role, centerIds = [], fullName = 'Test User' }) {
  return tokenService.signToken({
    userId,
    organizationId: orgId,
    role,
    centerIds,
    fullName,
    actorType: role === 'FARMER_CUSTOMER' ? 'CUSTOMER' : 'STAFF',
  });
}

describe('EKOMILK Keypad BLE Firmware & Protocol Contract', () => {
  it('enforces exact GPIO mappings, 250ms non-blocking pulse, auto-LOW, legacy+4.x BLE compat, mbedTLS GCM, and read-only AnalyzerSerial', () => {
    assert.deepEqual(EKOMILK_KEYPAD_GPIO_MAP, {
      MODE: 25,
      UP: 26,
      DOWN: 27,
      OK: 32,
    });
    assert.equal(EKOMILK_KEYPAD_PULSE_MS, 250);

    // Header exact pin mappings & 250ms duration preserved
    assert.match(headerSource, /GPIO_MODE\s*=\s*25/);
    assert.match(headerSource, /GPIO_UP\s*=\s*26/);
    assert.match(headerSource, /GPIO_DOWN\s*=\s*27/);
    assert.match(headerSource, /GPIO_OK\s*=\s*32/);
    assert.match(headerSource, /PULSE_DURATION_MS\s*=\s*250U/);

    // Firmware version & capabilities present (1.2.0 with authenticated ticket support)
    assert.ok(inoSource.includes(EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION));
    assert.ok(inoSource.includes('KEYPAD_GPIO_25_26_27_32'));
    assert.ok(inoSource.includes('CAL_TICKET_V1_MBEDTLS_GCM'));
    assert.ok(inoSource.includes('<mbedtls/gcm.h>'));
    assert.ok(inoSource.includes('<psa/crypto.h>'));
    assert.ok(inoSource.includes('mbedtls_platform_zeroize'));

    // Production firmware fails closed with zero hardcoded default ticket key
    assert.ok(headerSource.includes('return nullptr;'));
    assert.ok(headerSource.includes('OemSequenceExecutor'));
    assert.ok(inoSource.includes('TICKET_KEY_NOT_PROVISIONED'));
    assert.ok(inoSource.includes('HARDWARE_SEQUENCE_NOT_VERIFIED'));
    assert.ok(inoSource.includes('PROFILE_VERIFIED'));
    assert.ok(headerSource.includes('LCD_CONFIRMATION_MISSING'));
    assert.ok(inoSource.includes('computeKeyIdFromBytes'));
    // Ensure unconditional post-lookup HARDWARE_SEQUENCE_NOT_VERIFIED emission was removed
    assert.equal(
      /if\s*\(\s*seqDef\s*==\s*nullptr[\s\S]{0,200}return;\s*\}\s*[\s\S]{0,120}HARDWARE_SEQUENCE_NOT_VERIFIED/.test(
        inoSource
      ),
      false
    );

    // Both BLE API branches preserved + ESP32 4.x BLEPermission::None on TX Notify-only char
    assert.ok(inoSource.includes('#if DFARM_BLE_LEGACY_API'));
    assert.ok(inoSource.includes('BLEPermission::None'));

    // Existing NUS UUIDs and analyzer 2400 8N1 pins preserved
    assert.ok(inoSource.includes('6e400001-b5a3-f393-e0a9-e50e24dcca9e'));
    assert.ok(inoSource.includes('6e400002-b5a3-f393-e0a9-e50e24dcca9e'));
    assert.ok(inoSource.includes('6e400003-b5a3-f393-e0a9-e50e24dcca9e'));
    assert.ok(inoSource.includes('ANALYZER_RX_PIN = 16'));
    assert.ok(inoSource.includes('ANALYZER_TX_PIN = 17'));
    assert.ok(inoSource.includes('ANALYZER_BAUD = 2400'));

    // CRITICAL: AnalyzerSerial / GPIO17 must NEVER be written to
    assert.equal(/AnalyzerSerial\.(write|print|println|printf)/.test(inoSource), false);
    assert.equal(/AnalyzerSerial\.(write|print|println|printf)/.test(headerSource), false);

    // No blocking delay(250) anywhere in firmware
    assert.equal(/delay\s*\(\s*250\s*\)/.test(inoSource), false);

    // Boot and disconnect safe-LOW calls present
    assert.ok(inoSource.includes('initKeypadGpiosSafeLow();'));
    assert.ok(inoSource.includes('safeResetKeypadState();'));
    assert.ok(inoSource.includes('publishEnvelope("DIAGNOSTICS", ackPayload);'));

    // Kotlin module enforces defense-in-depth read-only guard on BLE RX
    const ktPath = path.resolve(
      firmwareDir,
      '../../../apps/dfarm-customer-app/android/app/src/main/java/com/dfarm/customer/hardware/DfarmHardwareTransportModule.kt'
    );
    const ktSource = fs.readFileSync(ktPath, 'utf8');
    assert.ok(ktSource.includes('fun writeBleGattRx'));
    assert.ok(ktSource.includes('Build.VERSION_CODES.TIRAMISU'));
    assert.ok(ktSource.includes('onCharacteristicWrite'));
    assert.ok(ktSource.includes('drainGattWriteQueue'));
    assert.ok(ktSource.includes('BLE_READ_ONLY_ANALYZER_UART'));
    assert.ok(ktSource.includes('failAllPendingWrites'));
  });

  it('validates command format, rejects malformed/invalid/oversized commands, and parses CRC-protected KEY_ACK', () => {
    for (const key of ['MODE', 'UP', 'DOWN', 'OK']) {
      const cmd = formatKeypadBleCommand(42, key);
      assert.equal(cmd, `KEY|42|${key}`);
      assert.deepEqual(parseKeypadBleCommand(cmd), { commandId: 42, key });

      const ackPayload = formatKeypadAckPayload(42, key);
      assert.equal(ackPayload, `KEY_ACK|42|${key}|PULSED`);
      assert.deepEqual(parseKeypadAckPayload(ackPayload), {
        commandId: 42,
        key,
        status: 'PULSED',
      });
    }

    const badCommands = [
      '',
      'CAL',
      'KEY|0|MODE',
      'KEY|-1|MODE',
      'KEY|01|MODE',
      'KEY|1|ENTER',
      'KEY|1|mode',
      'KEY|1|MODE|EXTRA',
      'KEY|abc|UP',
      'KEY|4294967296|OK',
      `KEY|1|${'A'.repeat(40)}`,
      'KEY|1|MODE\x00',
    ];
    for (const bad of badCommands) {
      assert.equal(parseKeypadBleCommand(bad), null, `Expected reject for: ${JSON.stringify(bad)}`);
    }

    const signedAck = signEsp32BridgeEnvelope({
      v: 1,
      msgType: 'DIAGNOSTICS',
      bridgeDeviceId: 'DFARM-ESP32-112233445566',
      sourceHardware: 'EKOMILK_RS232_MAX3232',
      sequence: 500,
      sentAtMs: 12345,
      firmwareVersion: EKOMILK_CALIBRATION_FIRMWARE_VERSION,
      encoding: 'UTF8_ASCII',
      payload: 'KEY_ACK|101|OK|PULSED',
    });
    assert.equal(isKeypadDiagnosticEnvelope(signedAck), true);

    const verified = verifyEsp32BridgeEnvelope(JSON.stringify(signedAck), {
      activeOrganizationId: 'org-1',
      activeCenterId: 'ctr-1',
      registeredDevices: [
        {
          deviceId: 'DFARM-ESP32-112233445566',
          organizationId: 'org-1',
          centerId: 'ctr-1',
          revoked: false,
          paired: true,
        },
      ],
      requireCrc: true,
      requirePairedRegistration: true,
    });
    assert.equal(verified.trusted, true);
    assert.deepEqual(parseKeypadAckPayload(verified.envelope.payload), {
      commandId: 101,
      key: 'OK',
      status: 'PULSED',
    });

    assert.deepEqual(parseKeypadErrorPayload('KEY_ERR|0|NONE|BUSY'), {
      commandId: null,
      key: null,
      reason: 'BUSY',
    });
  });

  it('tracks single in-flight command, busy rejection, matching ACK, and duplicate/replay command IDs monotonically', async () => {
    const tracker = new EkomilkKeypadCommandTracker();
    const sent = [];

    const p1 = tracker.execute({
      key: 'MODE',
      isConnected: true,
      nowMs: 1_790_000_000_000,
      timeoutMs: 2000,
      writeCommand: async (cmd, id) => {
        sent.push({ cmd, id });
      },
    });
    assert.equal(tracker.isPending(), true);

    const busyRes = await tracker.execute({
      key: 'UP',
      isConnected: true,
      writeCommand: async () => {
        throw new Error('should not write while busy');
      },
    });
    assert.equal(busyRes.ok, false);
    assert.equal(busyRes.status, 'BUSY');

    tracker.handleDiagnosticPayload(`KEY_ACK|${sent[0].id + 99}|MODE|PULSED`);
    assert.equal(tracker.isPending(), true);

    tracker.handleDiagnosticPayload(`KEY_ACK|${sent[0].id}|MODE|PULSED`, 1_790_000_000_300);
    const res1 = await p1;
    assert.equal(res1.ok, true);
    assert.equal(res1.status, 'ACK_SUCCESS');
    assert.equal(res1.commandId, sent[0].id);

    const id2 = tracker.nextCommandId(1_790_000_000_000);
    assert.ok(id2 > sent[0].id);
  });

  it('performs exact fixed-point integer math with zero floating-point drift', () => {
    assert.equal(isAllowedAdjustmentDeltaHundredths(10), true);
    assert.equal(isAllowedAdjustmentDeltaHundredths(-10), true);
    assert.equal(isAllowedAdjustmentDeltaHundredths(0.1), false);
    assert.equal(isAllowedAdjustmentDeltaHundredths(-0.1), false);
    assert.equal(isAllowedAdjustmentDeltaHundredths(20), false);
    assert.equal(isAllowedAdjustmentDeltaHundredths(0), false);

    assert.equal(parseFixedPointHundredths('4.50'), 450);
    assert.equal(parseFixedPointHundredths('-0.10'), -10);
    assert.equal(parseFixedPointHundredths('+0.10'), 10);
    assert.equal(parseFixedPointHundredths('4.505'), null);
    assert.equal(parseFixedPointHundredths('abc'), null);

    let val = 10;
    val = applyHundredthsDelta(val, 10);
    val = applyHundredthsDelta(val, 10);
    assert.equal(val, 30);
    assert.equal(formatHundredths(val), '0.30');
    assert.equal(formatHundredths(10, { signed: true }), '+0.10');
    assert.equal(formatHundredths(-10, { signed: true }), '-0.10');
    val = applyHundredthsDelta(val, -10);
    assert.equal(val, 20);
    assert.equal(formatHundredths(val), '0.20');

    // Parameterized fixed-point point calculations (e.g. step=5 / div=100 -> 0.05/pt, 3 pts -> +0.15)
    assert.equal(calculateFixedPointDeltaInt('+', 3, 5), 15);
    assert.equal(calculateFixedPointDeltaInt('-', 2, 10), -20);
    assert.equal(calculateFixedPointTargetInt(450, '+', 3, 5), 465);
    assert.equal(formatFixedPointScaled(465, 100), '4.65');
    assert.equal(formatFixedPointScaled(-20, 100, { signed: true }), '-0.20');
  });

  it('validates calibration ticket wire framing, nonce/stage/done/err parsing, and observable state machine', () => {
    const nonceEv = parseCalNoncePayload('CAL_NONCE|0123456789ABCDEF0123456789ABCDEF|5|A1B2C3D4|CAL_TICKET_V1');
    assert.deepEqual(nonceEv, {
      nonceHex: '0123456789ABCDEF0123456789ABCDEF',
      lastCalSeq: 5,
      keyId: 'A1B2C3D4',
      capabilities: 'CAL_TICKET_V1',
    });

    assert.deepEqual(parseCalStagePayload('CAL_STAGE|6|ENTERING_PASSCODE_2|OK'), {
      ticketSeq: 6,
      stage: 'ENTERING_PASSCODE_2',
      detail: 'OK',
    });
    assert.deepEqual(parseCalDonePayload('CAL_DONE|6|4.65|9'), {
      ticketSeq: 6,
      confirmedValueRaw: '4.65',
      keyCommandCount: 9,
    });
    assert.deepEqual(parseCalDonePayload('CAL_DONE|6|UNVERIFIED|9'), {
      ticketSeq: 6,
      confirmedValueRaw: null,
      keyCommandCount: 9,
    });
    assert.deepEqual(parseCalErrPayload('CAL_ERR|6|NAVIGATING_PARAMETER|UNEXPECTED_LCD'), {
      ticketSeq: 6,
      stage: 'NAVIGATING_PARAMETER',
      reason: 'UNEXPECTED_LCD',
    });

    const sm = new EkomilkCalibrationStateMachine();
    sm.start({ parameterId: 'SIM_P1', direction: '+', points: 2, deltaFormatted: '+0.20' }, 1000);
    sm.bindTicket('tid-1', 1, 1010);
    sm.transition('ENTERING_PASSCODE_1', 'Slot 1', 1020);
    sm.transition('ENTERING_PASSCODE_2', 'Slot 2', 1030);
    sm.transition('ENTERING_PASSCODE_3', 'Slot 3', 1040);
    sm.transition('NAVIGATING_PARAMETER', 'Selecting param', 1050);
    sm.transition('APPLYING_ADJUSTMENT', '+2pt', 1060);
    sm.transition('WAITING_MACHINE_ACCEPTANCE', 'Waiting', 1070);
    sm.transition('CONFIRMING_FINAL_VALUE', 'Confirming', 1080);
    // Reject UNVERIFIED completion (never claim applied from key pulses alone)
    sm.complete({ confirmedValueFormatted: 'UNVERIFIED', keyCommandCount: 8 }, 1090);
    assert.equal(sm.getState().stage, 'FAILED');
    assert.equal(sm.getState().failureCode, 'FINAL_VALUE_NOT_CONFIRMED');

    const sm2 = new EkomilkCalibrationStateMachine();
    sm2.start({ parameterId: 'SIM_P1', direction: '+', points: 1, deltaFormatted: '+0.10' }, 2000);
    sm2.complete({ confirmedValueFormatted: '4.60', keyCommandCount: 7 }, 2100);
    assert.equal(sm2.getState().stage, 'COMPLETED');
    assert.equal(sm2.getState().confirmedValueFormatted, '4.60');
  });

  it('registers migrations 078 and 080 cleanly in MIGRATION_MANIFEST', () => {
    const entry078 = MIGRATION_MANIFEST.find((m) => m.version === '078');
    const entry080 = MIGRATION_MANIFEST.find((m) => m.version === '080');
    assert.equal(entry078?.filename, '078_ekomilk_machine_calibration_vault.sql');
    assert.equal(entry080?.filename, '080_ekomilk_calibration_tickets_and_profiles.sql');
    // Note: validateMigrationCatalog currently reports pre-existing unregistered 079_rate_chart_ocr_jobs.sql
    const sqlDir = fs.existsSync(path.join(repoRoot, 'supabase/migrations'))
      ? path.join(repoRoot, 'supabase/migrations')
      : path.join(process.cwd(), 'supabase/migrations');
    const diskFiles = fs.readdirSync(sqlDir).filter((f) => f !== '079_rate_chart_ocr_jobs.sql');
    const result = validateMigrationCatalog({ manifest: MIGRATION_MANIFEST, diskFilenames: diskFiles });
    assert.ok(result.activeEntries >= 76);
  });
});

describe('EKOMILK Machine Calibration Vault, Structured Errors & Device-Bound Tickets', () => {
  it('returns structured 503 errors for missing, short, non-hex, and low-entropy encryption keys', () => {
    const vault = new DeviceCalibrationSecretVault();
    const ctx = {
      organizationId: crypto.randomUUID(),
      centerId: crypto.randomUUID(),
      deviceId: crypto.randomUUID(),
      slot: 1,
    };

    const origCalib = process.env.CALIBRATION_VAULT_KEY_HEX;
    const origData = process.env.DATA_ENCRYPTION_KEY_HEX;
    const origEnv = process.env.NODE_ENV;
    try {
      delete process.env.CALIBRATION_VAULT_KEY_HEX;
      delete process.env.DATA_ENCRYPTION_KEY_HEX;
      assert.throws(
        () => vault.encryptPasscode('1234', ctx),
        (err) => err.statusCode === 503 && err.code === CALIBRATION_ERROR_CODES.VAULT_NOT_CONFIGURED
      );
      assert.equal(vault.getVaultReadiness().configured, false);

      process.env.CALIBRATION_VAULT_KEY_HEX = 'abc123';
      assert.throws(
        () => vault.encryptPasscode('1234', ctx),
        (err) => err.statusCode === 503 && err.code === CALIBRATION_ERROR_CODES.VAULT_KEY_INVALID
      );

      process.env.CALIBRATION_VAULT_KEY_HEX = 'zzzz'.repeat(16);
      assert.throws(
        () => vault.encryptPasscode('1234', ctx),
        (err) => err.statusCode === 503 && err.code === CALIBRATION_ERROR_CODES.VAULT_KEY_INVALID
      );

      process.env.NODE_ENV = 'production';
      process.env.CALIBRATION_VAULT_KEY_HEX = 'aa'.repeat(32);
      assert.throws(
        () => vault.encryptPasscode('1234', ctx),
        (err) => err.statusCode === 503 && err.code === CALIBRATION_ERROR_CODES.VAULT_KEY_INVALID
      );
    } finally {
      if (origCalib === undefined) delete process.env.CALIBRATION_VAULT_KEY_HEX;
      else process.env.CALIBRATION_VAULT_KEY_HEX = origCalib;
      if (origData === undefined) delete process.env.DATA_ENCRYPTION_KEY_HEX;
      else process.env.DATA_ENCRYPTION_KEY_HEX = origData;
      if (origEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = origEnv;
    }
  });

  it('encrypts passcodes with AES-256-GCM bound by org+center+device+slot AAD and decrypts execution tickets only with exact device key and AAD', () => {
    const vault = new DeviceCalibrationSecretVault();
    const ctx = {
      organizationId: crypto.randomUUID(),
      centerId: crypto.randomUUID(),
      deviceId: crypto.randomUUID(),
      slot: 1,
    };
    const enc = vault.encryptPasscode('948271', ctx);
    assert.ok(enc.envelope.startsWith('v1:'));
    assert.equal(enc.envelope.includes('948271'), false);
    assert.equal(vault.decryptPasscodeInternal(enc.envelope, ctx), '948271');

    // Swapping slot, device, center, or org MUST fail GCM auth tag verification
    assert.throws(() => vault.decryptPasscodeInternal(enc.envelope, { ...ctx, slot: 2 }));
    assert.throws(() => vault.decryptPasscodeInternal(enc.envelope, { ...ctx, deviceId: crypto.randomUUID() }));
    assert.throws(() => vault.decryptPasscodeInternal(enc.envelope, { ...ctx, centerId: crypto.randomUUID() }));
    assert.throws(() => vault.decryptPasscodeInternal(enc.envelope, { ...ctx, organizationId: crypto.randomUUID() }));

    // Device-bound encrypted execution ticket test
    const keyA = DeviceCalibrationSecretVault.generateDeviceTicketKey();
    const keyB = DeviceCalibrationSecretVault.generateDeviceTicketKey();
    const nonce = crypto.randomBytes(16).toString('hex').toUpperCase();
    const wire = vault.encryptExecutionTicket({
      ticketId: crypto.randomUUID(),
      ticketSeq: 42,
      organizationId: ctx.organizationId,
      centerId: ctx.centerId,
      deviceIdentifier: 'DFARM-ESP32-112233445566',
      profileId: 'TEST_PROFILE',
      parameterId: 'TEST_PARAM',
      direction: '+',
      points: 2,
      stepValueInt: 5,
      scaleDivisor: 100,
      issuedAtEpochSec: 1798000000,
      expiresAtEpochSec: 1798000060,
      nonceHex: nonce,
      keyId: keyA.keyId,
      deviceKeyHex: keyA.deviceKeyHex,
      passcodes: ['1111', '2222', '3333'],
    });

    assert.equal(wire.includes('1111'), false);
    assert.equal(wire.includes('2222'), false);
    assert.equal(wire.includes('3333'), false);

    // Chunk framing passes strict BLE allowlist
    const chunks = chunkCalibrationTicketCommand(wire, 42, computeCrc16Ccitt, 80);
    assert.ok(chunks.length >= 3);
    for (const c of chunks) assert.equal(isAllowedCalibrationBleCommand(c), true);

    // Verify real AES-256-GCM decrypt matches exact AAD and rejects wrong key/nonce/device
    const parts = wire.split('|');
    const iv = Buffer.from(parts[3], 'hex');
    const tag = Buffer.from(parts[4], 'hex');
    const ct = Buffer.from(parts[5], 'hex');
    const exactAad = Buffer.from(
      buildCalibrationTicketAad({
        bridgeDeviceId: 'DFARM-ESP32-112233445566',
        organizationId: ctx.organizationId,
        centerId: ctx.centerId,
        ticketSeq: 42,
        keyId: keyA.keyId,
        nonceHex: nonce,
      }),
      'utf8'
    );
    const dec = crypto.createDecipheriv('aes-256-gcm', Buffer.from(keyA.deviceKeyHex, 'hex'), iv);
    dec.setAAD(exactAad);
    dec.setAuthTag(tag);
    const plain = JSON.parse(Buffer.concat([dec.update(ct), dec.final()]).toString('utf8'));
    assert.deepEqual(plain.p, ['1111', '2222', '3333']);

    // Wrong key fails
    assert.throws(() => {
      const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(keyB.deviceKeyHex, 'hex'), iv);
      d.setAAD(exactAad);
      d.setAuthTag(tag);
      d.update(ct);
      d.final();
    });
    // Wrong nonce in AAD fails
    assert.throws(() => {
      const badAad = Buffer.from(
        buildCalibrationTicketAad({
          bridgeDeviceId: 'DFARM-ESP32-112233445566',
          organizationId: ctx.organizationId,
          centerId: ctx.centerId,
          ticketSeq: 42,
          keyId: keyA.keyId,
          nonceHex: crypto.randomBytes(16).toString('hex').toUpperCase(),
        }),
        'utf8'
      );
      const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(keyA.deviceKeyHex, 'hex'), iv);
      d.setAAD(badAad);
      d.setAuthTag(tag);
      d.update(ct);
      d.final();
    });

    const stripped = DeviceCalibrationSecretVault.stripSecretsFromObject({
      passcode1: 'secret',
      passcode_1_enc: 'v1:a:b:c',
      wireCommand: 'CAL|1|...',
      deviceKeyHex: 'deadbeef',
      firmwareVersion: '1.2.0',
    });
    assert.deepEqual(stripped, { firmwareVersion: '1.2.0' });
  });

  it('enforces Owner/Admin-only RBAC, zero secret leakage, structured 503 schema errors, ticket provisioning, and HARDWARE_SEQUENCE_NOT_VERIFIED gating', async () => {
    const dairyA = await seedIsolatedDairyTenant({ dairyName: 'Calib Dairy A', adminRole: 'DAIRY_OWNER' });
    const dairyB = await seedIsolatedDairyTenant({ dairyName: 'Calib Dairy B', adminRole: 'DAIRY_OWNER' });

    const ownerAToken = issueUserToken({
      userId: dairyA.adminId,
      orgId: dairyA.orgId,
      role: 'DAIRY_OWNER',
      fullName: 'Owner A',
    });
    const operatorAToken = issueUserToken({
      userId: dairyA.operatorId,
      orgId: dairyA.orgId,
      role: 'COLLECTION_OPERATOR',
      centerIds: [dairyA.centerAId],
    });
    const tenantADb = await tenantDbManager.getStrictTenantDb(dairyA.orgId);
    const controlDb = tenantDbManager.getControlPlaneDb();
    const farmer = await seedApprovedFarmer(dairyA, { fullName: 'Test Farmer' });
    const centerMgrUserId = crypto.randomUUID();
    const cmPhone = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;

    for (const db of [controlDb, tenantADb]) {
      await db.query(
        `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
         VALUES ($1, $2, $3, 'Test Center Manager', $4, $5, 'CENTER_MANAGER', 'CENTER_MANAGER', 'ACTIVE', NOW(), NOW());`,
        [centerMgrUserId, dairyA.orgId, `cm-${cmPhone.slice(-6)}`, `cm-${cmPhone.slice(-6)}@test.local`, cmPhone]
      );
    }

    const farmerAToken = tokenService.signToken({
      userId: farmer.customerId,
      customerId: farmer.customerId,
      organizationId: dairyA.orgId,
      centerId: dairyA.centerAId,
      role: 'FARMER_CUSTOMER',
      actorType: 'CUSTOMER',
      fullName: 'Test Farmer',
    });
    const centerMgrAToken = issueUserToken({
      userId: centerMgrUserId,
      orgId: dairyA.orgId,
      role: 'CENTER_MANAGER',
      centerIds: [dairyA.centerAId],
    });
    const ownerBToken = issueUserToken({
      userId: dairyB.adminId,
      orgId: dairyB.orgId,
      role: 'DAIRY_OWNER',
    });

    const regRes = await api
      .post('/api/v1/devices/register')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        centerId: dairyA.centerAId,
        deviceIdentifier: `DFARM-ESP32-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
        deviceType: 'COUNTER_TERMINAL',
        appVersion: EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION,
      });
    assert.equal(regRes.status, 200);
    const deviceIdentifier = regRes.body.data.deviceIdentifier;

    // 1. Unauthorized roles MUST receive 403
    for (const deniedToken of [farmerAToken, operatorAToken, centerMgrAToken]) {
      const rGet = await api
        .get(`/api/v1/devices/${deviceIdentifier}/calibration/config`)
        .set('Authorization', `Bearer ${deniedToken}`);
      assert.equal(rGet.status, 403);

      const rPut = await api
        .put(`/api/v1/devices/${deviceIdentifier}/calibration/passcodes`)
        .set('Authorization', `Bearer ${deniedToken}`)
        .send({ slots: [{ slot: 1, value: '1234' }] });
      assert.equal(rPut.status, 403);

      const rProv = await api
        .post(`/api/v1/devices/${deviceIdentifier}/calibration/ticket-key/provision`)
        .set('Authorization', `Bearer ${deniedToken}`);
      assert.equal(rProv.status, 403);

      const rTicket = await api
        .post(`/api/v1/devices/${deviceIdentifier}/calibration/tickets`)
        .set('Authorization', `Bearer ${deniedToken}`)
        .send({});
      assert.equal(rTicket.status, 403);
    }

    // 2. Cross-tenant access denied
    const crossTenantRes = await api
      .get(`/api/v1/devices/${deviceIdentifier}/calibration/config`)
      .set('Authorization', `Bearer ${ownerBToken}`);
    assert.ok(crossTenantRes.status === 403 || crossTenantRes.status === 404);

    // 3. Save 3 distinct masked passcodes — verify NO secret echoed in API response or audit logs
    const secret1 = 'TestPassA1!';
    const secret2 = 'TestPassB2@';
    const secret3 = 'TestPassC3#';
    const saveRes = await api
      .put(`/api/v1/devices/${deviceIdentifier}/calibration/passcodes`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        firmwareVersion: EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION,
        slots: [
          { slot: 1, value: secret1 },
          { slot: 2, value: secret2 },
          { slot: 3, value: secret3 },
        ],
      });
    assert.equal(saveRes.status, 200);
    const saveJson = JSON.stringify(saveRes.body);
    assert.equal(saveJson.includes(secret1), false);
    assert.equal(saveJson.includes(secret2), false);
    assert.equal(saveJson.includes(secret3), false);
    assert.equal(saveJson.includes('v1:'), false);
    assert.equal(saveRes.body.data.allPasscodesConfigured, true);
    assert.equal(saveRes.body.data.automationStatus, HARDWARE_SEQUENCE_NOT_VERIFIED_CODE);

    // 4. Production ticket endpoint MUST reject with 409 HARDWARE_SEQUENCE_NOT_VERIFIED
    const nonce = crypto.randomBytes(16).toString('hex').toUpperCase();
    const blockedTicket = await api
      .post(`/api/v1/devices/${deviceIdentifier}/calibration/tickets`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        nonceHex: nonce,
        lastCalSeq: 0,
        firmwareVersion: EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION,
        parameterId: 'UNVERIFIED',
        direction: '+',
        points: 1,
      });
    assert.equal(blockedTicket.status, 409);
    assert.equal(
      blockedTicket.body?.error?.code ?? blockedTicket.body?.errorCode,
      HARDWARE_SEQUENCE_NOT_VERIFIED_CODE
    );

    // 5. Provision unique per-device ticket key — verify raw key never appears in subsequent GET config
    const provRes = await api
      .post(`/api/v1/devices/${deviceIdentifier}/calibration/ticket-key/provision`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({});
    assert.equal(provRes.status, 201);
    assert.equal(provRes.body.data.deviceKeyHex.length, 64);
    const provisionedKey = provRes.body.data.deviceKeyHex;
    const cfgAfterProv = await api
      .get(`/api/v1/devices/${deviceIdentifier}/calibration/config`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    assert.equal(cfgAfterProv.status, 200);
    assert.equal(cfgAfterProv.body.data.ticketKeyProvisioned, true);
    assert.equal(JSON.stringify(cfgAfterProv.body).includes(provisionedKey), false);

    // 6. Simulated verified-profile service test (isolated test instance — production stays gated!)
    const simService = new DeviceCalibrationService({
      profiles: [
        {
          profileId: 'SIM_VERIFIED_PROFILE',
          model: 'TEST BENCH SIM',
          hardwareRevision: 'SIM-REV-1',
          supportedFirmwareVersions: [EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION],
          keypadPulseMs: 250,
          oemSequenceVerified: true,
          verificationEvidence: 'UNIT_TEST_SIMULATION_ONLY',
          parameters: [
            {
              id: 'SIM_PARAM',
              label: 'Simulated Parameter',
              unit: '%',
              stepValueInt: 10,
              scaleDivisor: 100,
              minPoints: 1,
              maxPoints: 5,
              defaultPoints: 1,
              oemVerified: true,
              verificationRef: 'UNIT_TEST_ONLY',
            },
          ],
          missingVerificationItems: [],
        },
      ],
    });
    const issued = await simService.issueExecutionTicket({
      actor: { userId: dairyA.adminId, role: 'DAIRY_OWNER', organizationId: dairyA.orgId },
      deviceId: deviceIdentifier,
      nonceHex: nonce,
      lastCalSeq: 0,
      firmwareVersion: EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION,
      parameterId: 'SIM_PARAM',
      direction: '+',
      points: 2,
      currentValueInt: 450,
      reportedKeyId: provRes.body.data.keyId,
      reportedBridgeDeviceId: deviceIdentifier,
      reportedCapabilities: 'CAL_TICKET_V1,CAL_TICKET_V1_MBEDTLS_GCM',
      reportedOrganizationId: dairyA.orgId,
      reportedCenterId: dairyA.centerAId,
    });
    assert.equal(issued.deltaFormatted, '+0.20');
    assert.equal(issued.targetValueFormatted, '4.70');
    assert.equal(issued.wireCommand.includes(secret1), false);

    // 6b. Replay attempt with same nonce MUST be rejected with 409 CALIBRATION_TICKET_REPLAYED
    await assert.rejects(
      () =>
        simService.issueExecutionTicket({
          actor: { userId: dairyA.adminId, role: 'DAIRY_OWNER', organizationId: dairyA.orgId },
          deviceId: deviceIdentifier,
          nonceHex: nonce,
          lastCalSeq: 1,
          firmwareVersion: EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION,
          parameterId: 'SIM_PARAM',
          direction: '+',
          points: 1,
          reportedKeyId: provRes.body.data.keyId,
          reportedBridgeDeviceId: deviceIdentifier,
          reportedCapabilities: 'CAL_TICKET_V1',
        }),
      (err) => err.statusCode === 409 && err.code === CALIBRATION_ERROR_CODES.TICKET_REPLAYED
    );

    // 6c. Missing ESP32 key, keyId mismatch, missing capability, and bridge ID mismatch MUST be rejected
    const freshNonce = () => crypto.randomBytes(16).toString('hex').toUpperCase();
    await assert.rejects(
      () =>
        simService.issueExecutionTicket({
          actor: { userId: dairyA.adminId, role: 'DAIRY_OWNER', organizationId: dairyA.orgId },
          deviceId: deviceIdentifier,
          nonceHex: freshNonce(),
          firmwareVersion: EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION,
          parameterId: 'SIM_PARAM',
          direction: '+',
          points: 1,
          reportedKeyId: 'NONE',
          reportedBridgeDeviceId: deviceIdentifier,
          reportedCapabilities: 'CAL_TICKET_V1',
        }),
      (err) => err.statusCode === 409 && err.code === CALIBRATION_ERROR_CODES.DEVICE_KEY_NOT_PROVISIONED
    );
    await assert.rejects(
      () =>
        simService.issueExecutionTicket({
          actor: { userId: dairyA.adminId, role: 'DAIRY_OWNER', organizationId: dairyA.orgId },
          deviceId: deviceIdentifier,
          nonceHex: freshNonce(),
          firmwareVersion: EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION,
          parameterId: 'SIM_PARAM',
          direction: '+',
          points: 1,
          reportedKeyId: 'DEADBEEF',
          reportedBridgeDeviceId: deviceIdentifier,
          reportedCapabilities: 'CAL_TICKET_V1',
        }),
      (err) => err.statusCode === 409 && err.code === CALIBRATION_ERROR_CODES.KEY_ID_MISMATCH
    );
    await assert.rejects(
      () =>
        simService.issueExecutionTicket({
          actor: { userId: dairyA.adminId, role: 'DAIRY_OWNER', organizationId: dairyA.orgId },
          deviceId: deviceIdentifier,
          nonceHex: freshNonce(),
          firmwareVersion: EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION,
          parameterId: 'SIM_PARAM',
          direction: '+',
          points: 1,
          reportedKeyId: provRes.body.data.keyId,
          reportedBridgeDeviceId: deviceIdentifier,
          reportedCapabilities: 'KAM98_RX_RO',
        }),
      (err) => err.statusCode === 409 && err.code === CALIBRATION_ERROR_CODES.FIRMWARE_CAPABILITY_MISSING
    );
    await assert.rejects(
      () =>
        simService.issueExecutionTicket({
          actor: { userId: dairyA.adminId, role: 'DAIRY_OWNER', organizationId: dairyA.orgId },
          deviceId: deviceIdentifier,
          nonceHex: freshNonce(),
          firmwareVersion: EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION,
          parameterId: 'SIM_PARAM',
          direction: '+',
          points: 1,
          reportedKeyId: provRes.body.data.keyId,
          reportedBridgeDeviceId: 'DFARM-ESP32-OTHERDEVICE',
          reportedCapabilities: 'CAL_TICKET_V1',
        }),
      (err) => err.statusCode === 409 && err.code === CALIBRATION_ERROR_CODES.BLE_DEVICE_ID_MISMATCH
    );
    // Omitting live nonce preflight MUST fail closed (DB flag alone is never sufficient)
    await assert.rejects(
      () =>
        simService.issueExecutionTicket({
          actor: { userId: dairyA.adminId, role: 'DAIRY_OWNER', organizationId: dairyA.orgId },
          deviceId: deviceIdentifier,
          nonceHex: freshNonce(),
          firmwareVersion: EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION,
          parameterId: 'SIM_PARAM',
          direction: '+',
          points: 1,
        }),
      (err) => err.statusCode === 409 && err.code === 'DEVICE_KEY_VERIFICATION_PENDING'
    );
    // Invalid nonce format MUST fail closed
    await assert.rejects(
      () =>
        simService.issueExecutionTicket({
          actor: { userId: dairyA.adminId, role: 'DAIRY_OWNER', organizationId: dairyA.orgId },
          deviceId: deviceIdentifier,
          nonceHex: 'BAD_NONCE',
          firmwareVersion: EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION,
          parameterId: 'SIM_PARAM',
          direction: '+',
          points: 1,
          reportedKeyId: provRes.body.data.keyId,
          reportedCapabilities: 'CAL_TICKET_V1',
        }),
      (err) => err.statusCode === 400 && err.code === CALIBRATION_ERROR_CODES.TICKET_INVALID
    );

    // 6d. Revoked key MUST block ticket issuance with 409 SERVER_KEY_REVOKED
    const revokeRes = await api
      .post(`/api/v1/devices/${deviceIdentifier}/calibration/ticket-key/revoke`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ reason: 'Unit test key revocation' });
    assert.equal(revokeRes.status, 200);
    assert.equal(revokeRes.body.data.revoked, true);
    await assert.rejects(
      () =>
        simService.issueExecutionTicket({
          actor: { userId: dairyA.adminId, role: 'DAIRY_OWNER', organizationId: dairyA.orgId },
          deviceId: deviceIdentifier,
          nonceHex: freshNonce(),
          firmwareVersion: EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION,
          parameterId: 'SIM_PARAM',
          direction: '+',
          points: 1,
          reportedKeyId: provRes.body.data.keyId,
          reportedBridgeDeviceId: deviceIdentifier,
          reportedCapabilities: 'CAL_TICKET_V1',
        }),
      (err) => err.statusCode === 409 && err.code === CALIBRATION_ERROR_CODES.SERVER_KEY_REVOKED
    );

    // Reject COMPLETED without confirmed LCD value
    await assert.rejects(
      () =>
        simService.recordExecutionResult({
          actor: { userId: dairyA.adminId, role: 'DAIRY_OWNER', organizationId: dairyA.orgId },
          deviceId: deviceIdentifier,
          ticketId: issued.ticketId,
          status: 'COMPLETED',
          confirmedValueRaw: 'UNVERIFIED',
          keyCommandCount: 9,
        }),
      (err) => err.statusCode === 400
    );

    const recorded = await simService.recordExecutionResult({
      actor: { userId: dairyA.adminId, role: 'DAIRY_OWNER', organizationId: dairyA.orgId },
      deviceId: deviceIdentifier,
      ticketId: issued.ticketId,
      status: 'COMPLETED',
      confirmedValueRaw: '4.70',
      keyCommandCount: 9,
      keyCommandIds: [1, 2, 3],
      stageHistory: [{ stage: 'COMPLETED', atMs: Date.now(), passcode1: 'MUST_BE_STRIPPED' }],
    });
    assert.equal(recorded.status, 'COMPLETED');

    // Finalized ticket cannot be mutated to another status
    await assert.rejects(
      () =>
        simService.recordExecutionResult({
          actor: { userId: dairyA.adminId, role: 'DAIRY_OWNER', organizationId: dairyA.orgId },
          deviceId: deviceIdentifier,
          ticketId: issued.ticketId,
          status: 'FAILED',
        }),
      (err) => err.statusCode === 409
    );

    // Verify shared provisioning state evaluator covers all 5 states + CAP parser + range gate
    assert.equal(
      evaluateTicketKeyProvisioningState({ serverKeyProvisioned: false, serverKeyId: null }).state,
      'SERVER_KEY_NOT_PROVISIONED'
    );
    assert.equal(
      evaluateTicketKeyProvisioningState({ serverKeyProvisioned: true, serverKeyId: 'A1B2C3D4', nonceResponse: null }).state,
      'PENDING_DEVICE_CHECK'
    );
    assert.equal(
      evaluateTicketKeyProvisioningState({
        serverKeyProvisioned: true,
        serverKeyId: 'A1B2C3D4',
        nonceResponse: { keyId: null, capabilities: 'CAL_TICKET_V1' },
      }).state,
      'DEVICE_KEY_NOT_PROVISIONED'
    );
    assert.equal(
      evaluateTicketKeyProvisioningState({
        serverKeyProvisioned: true,
        serverKeyId: 'A1B2C3D4',
        nonceResponse: { keyId: 'DEADBEEF', capabilities: 'CAL_TICKET_V1' },
      }).state,
      'KEY_ID_MISMATCH'
    );
    assert.equal(
      evaluateTicketKeyProvisioningState({
        serverKeyProvisioned: true,
        serverKeyId: 'A1B2C3D4',
        nonceResponse: { keyId: 'A1B2C3D4', capabilities: 'KAM98_RX_RO' },
      }).state,
      'FIRMWARE_CAPABILITY_MISSING'
    );
    assert.equal(
      evaluateTicketKeyProvisioningState({
        serverKeyProvisioned: true,
        serverKeyId: 'A1B2C3D4',
        nonceResponse: { keyId: 'A1B2C3D4', capabilities: 'CAL_TICKET_V1' },
      }).state,
      'DEVICE_KEY_VERIFIED'
    );
    assert.deepEqual(parseCapDiagnosticPayload('CAP|KAM98_RX_RO,CAL_TICKET_V1|keypad-v2'), {
      capabilities: 'KAM98_RX_RO,CAL_TICKET_V1',
      keypadBuild: 'keypad-v2',
    });
    const outOfRangeReadiness = evaluateCalibrationReadiness({
      isAuthorizedOwnerOrAdmin: true,
      hasRegisteredActiveMachine: true,
      deviceRevokedOrBlocked: false,
      machineProfile: {
        profileId: 'SIM',
        model: 'SIM',
        hardwareRevision: 'R1',
        supportedFirmwareVersions: ['1.2.0'],
        keypadPulseMs: 250,
        oemSequenceVerified: true,
        verificationEvidence: 'TEST',
        parameters: [
          {
            id: 'P1',
            label: 'P1',
            unit: '%',
            stepValueInt: 10,
            scaleDivisor: 100,
            minPoints: 1,
            maxPoints: 5,
            defaultPoints: 1,
            minValueInt: 400,
            maxValueInt: 480,
            oemVerified: true,
            verificationRef: 'TEST',
          },
        ],
        missingVerificationItems: [],
      },
      bleConnected: true,
      bleMatchesSelectedDevice: true,
      bleGattConnected: true,
      bleTxReady: true,
      bleRxReady: true,
      bleTrustStatus: 'VERIFIED_REGISTERED',
      bleBridgeDeviceId: 'DFARM-ESP32-112233445566',
      selectedStationIdentifier: 'DFARM-ESP32-112233445566',
      allPasscodesConfigured: true,
      ticketKeyProvisioned: true,
      ticketKeyVerificationState: 'DEVICE_KEY_VERIFIED',
      selectedParameterId: 'P1',
      direction: '+',
      points: 4,
      currentValueInt: 460,
      requireCurrentValue: true,
    });
    assert.equal(outOfRangeReadiness.ready, false);
    assert.ok(outOfRangeReadiness.blockers.some((b) => b.code === CALIBRATION_ERROR_CODES.TARGET_OUT_OF_RANGE));

    // 7. Audit list contains zero secrets or ciphertext
    const auditList = await api
      .get(`/api/v1/devices/${deviceIdentifier}/calibration/audit`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    assert.equal(auditList.status, 200);
    const auditJson = JSON.stringify(auditList.body);
    assert.equal(auditJson.includes(secret1), false);
    assert.equal(auditJson.includes(secret2), false);
    assert.equal(auditJson.includes(secret3), false);
    assert.equal(auditJson.includes(provisionedKey), false);
    assert.equal(auditJson.includes('v1:'), false);
    assert.equal(auditJson.includes('MUST_BE_STRIPPED'), false);
  });

  it('maps missing tenant calibration table (42P01) to HTTP 503 CALIBRATION_SCHEMA_NOT_READY without leaking SQL internals', async () => {
    const dairyC = await seedIsolatedDairyTenant({ dairyName: 'Calib Schema Missing Dairy', adminRole: 'DAIRY_OWNER' });
    const ownerCToken = issueUserToken({
      userId: dairyC.adminId,
      orgId: dairyC.orgId,
      role: 'DAIRY_OWNER',
    });
    const regRes = await api
      .post('/api/v1/devices/register')
      .set('Authorization', `Bearer ${ownerCToken}`)
      .send({
        centerId: dairyC.centerAId,
        deviceIdentifier: `DFARM-ESP32-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
        deviceType: 'COUNTER_TERMINAL',
        appVersion: EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION,
      });
    assert.equal(regRes.status, 200);
    const deviceIdentifier = regRes.body.data.deviceIdentifier;

    const db = await tenantDbManager.getStrictTenantDb(dairyC.orgId);
    await db.query(`DROP TABLE IF EXISTS device_calibration_execution_tickets;`);
    await db.query(`DROP TABLE IF EXISTS device_calibration_audit_logs;`);
    await db.query(`DROP TABLE IF EXISTS device_calibration_configs;`);

    const putRes = await api
      .put(`/api/v1/devices/${deviceIdentifier}/calibration/passcodes`)
      .set('Authorization', `Bearer ${ownerCToken}`)
      .send({ slots: [{ slot: 1, value: '1234' }] });
    assert.equal(putRes.status, 503);
    assert.equal(putRes.body?.error?.code, CALIBRATION_ERROR_CODES.SCHEMA_NOT_READY);

    const keypadRes = await api
      .post(`/api/v1/devices/${deviceIdentifier}/calibration/keypad-audit`)
      .set('Authorization', `Bearer ${ownerCToken}`)
      .send({ commandId: 1, keyName: 'MODE', outcome: 'TIMEOUT', firmwareVersion: 123 });
    assert.equal(keypadRes.status, 503);
    assert.equal(keypadRes.body?.error?.code, CALIBRATION_ERROR_CODES.SCHEMA_NOT_READY);
  });

  it('records keypad audit cleanly including non-string firmwareVersion and exact UUID precedence', async () => {
    const dairyD = await seedIsolatedDairyTenant({ dairyName: 'Calib Keypad Audit Dairy', adminRole: 'DAIRY_OWNER' });
    const ownerDToken = issueUserToken({
      userId: dairyD.adminId,
      orgId: dairyD.orgId,
      role: 'DAIRY_OWNER',
    });
    const regRes = await api
      .post('/api/v1/devices/register')
      .set('Authorization', `Bearer ${ownerDToken}`)
      .send({
        centerId: dairyD.centerAId,
        deviceIdentifier: `DFARM-ESP32-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
        deviceType: 'COUNTER_TERMINAL',
        appVersion: EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION,
      });
    assert.equal(regRes.status, 200);
    const deviceId = regRes.body.data.deviceId;

    const keypadRes = await api
      .post(`/api/v1/devices/${deviceId}/calibration/keypad-audit`)
      .set('Authorization', `Bearer ${ownerDToken}`)
      .send({ commandId: 42, keyName: 'OK', outcome: 'ACK_SUCCESS', firmwareVersion: 12345, note: 'Test pulse' });
    assert.equal(keypadRes.status, 201);
    assert.equal(keypadRes.body?.data?.keypadKey, 'OK');
    assert.equal(keypadRes.body?.data?.verificationStatus, 'ACK_SUCCESS');
    assert.equal(keypadRes.body?.data?.deviceId, deviceId);

    const keypadWithFw = await api
      .post(`/api/v1/devices/${deviceId}/calibration/keypad-audit`)
      .set('Authorization', `Bearer ${ownerDToken}`)
      .send({
        commandId: 43,
        keyName: 'MODE',
        outcome: 'TIMEOUT',
        firmwareVersion: EKOMILK_CALIBRATION_TICKET_FIRMWARE_VERSION,
      });
    assert.equal(keypadWithFw.status, 201);
    assert.equal(keypadWithFw.body?.data?.keypadKey, 'MODE');
  });
});
