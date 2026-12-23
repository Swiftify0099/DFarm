import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  EKOMILK_CALIBRATION_FIRMWARE_VERSION,
  EKOMILK_KEYPAD_GPIO_MAP,
  EKOMILK_KEYPAD_PULSE_MS,
  HARDWARE_SEQUENCE_NOT_VERIFIED_CODE,
  EkomilkKeypadCommandTracker,
  applyHundredthsDelta,
  formatHundredths,
  formatKeypadAckPayload,
  formatKeypadBleCommand,
  isAllowedAdjustmentDeltaHundredths,
  isKeypadDiagnosticEnvelope,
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
  it('enforces exact GPIO mappings, 250ms non-blocking pulse, auto-LOW, legacy+4.x BLE compat, and read-only AnalyzerSerial', () => {
    assert.deepEqual(EKOMILK_KEYPAD_GPIO_MAP, {
      MODE: 25,
      UP: 26,
      DOWN: 27,
      OK: 32,
    });
    assert.equal(EKOMILK_KEYPAD_PULSE_MS, 250);

    // Header exact pin mappings & 250ms duration
    assert.match(headerSource, /GPIO_MODE\s*=\s*25/);
    assert.match(headerSource, /GPIO_UP\s*=\s*26/);
    assert.match(headerSource, /GPIO_DOWN\s*=\s*27/);
    assert.match(headerSource, /GPIO_OK\s*=\s*32/);
    assert.match(headerSource, /PULSE_DURATION_MS\s*=\s*250U/);

    // Firmware version & capabilities present
    assert.ok(inoSource.includes(EKOMILK_CALIBRATION_FIRMWARE_VERSION));
    assert.ok(inoSource.includes('KEYPAD_GPIO_25_26_27_32'));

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

    // Concurrent command must return BUSY immediately
    const busyRes = await tracker.execute({
      key: 'UP',
      isConnected: true,
      writeCommand: async () => {
        throw new Error('should not write while busy');
      },
    });
    assert.equal(busyRes.ok, false);
    assert.equal(busyRes.status, 'BUSY');

    // Mismatched ACK ID must NOT settle pending command
    tracker.handleDiagnosticPayload(`KEY_ACK|${sent[0].id + 99}|MODE|PULSED`);
    assert.equal(tracker.isPending(), true);

    // Matching ACK settles success
    tracker.handleDiagnosticPayload(`KEY_ACK|${sent[0].id}|MODE|PULSED`, 1_790_000_000_300);
    const res1 = await p1;
    assert.equal(res1.ok, true);
    assert.equal(res1.status, 'ACK_SUCCESS');
    assert.equal(res1.commandId, sent[0].id);

    // Next ID generated in the same millisecond MUST be strictly greater
    const id2 = tracker.nextCommandId(1_790_000_000_000);
    assert.ok(id2 > sent[0].id);
  });

  it('performs exact fixed-point integer hundredths math for +0.10 and -0.10 without floating-point drift', () => {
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

    let val = 10; // 0.10
    val = applyHundredthsDelta(val, 10); // 0.20
    val = applyHundredthsDelta(val, 10); // 0.30 (0.1+0.2 float bug avoided!)
    assert.equal(val, 30);
    assert.equal(formatHundredths(val), '0.30');
    assert.equal(formatHundredths(10, { signed: true }), '+0.10');
    assert.equal(formatHundredths(-10, { signed: true }), '-0.10');
    val = applyHundredthsDelta(val, -10);
    assert.equal(val, 20);
    assert.equal(formatHundredths(val), '0.20');
  });

  it('validates migration 078 is registered cleanly in MIGRATION_MANIFEST', () => {
    const sqlDir = fs.existsSync(path.join(repoRoot, 'supabase/migrations'))
      ? path.join(repoRoot, 'supabase/migrations')
      : path.join(process.cwd(), 'supabase/migrations');
    const diskFiles = fs.readdirSync(sqlDir);
    const result = validateMigrationCatalog({ manifest: MIGRATION_MANIFEST, diskFilenames: diskFiles });
    assert.ok(result.activeEntries >= 75);
    const entry = MIGRATION_MANIFEST.find((m) => m.version === '078');
    assert.equal(entry?.filename, '078_ekomilk_machine_calibration_vault.sql');
  });
});

describe('EKOMILK Machine Calibration Vault & Backend Authorization', () => {
  it('encrypts passcodes with AES-256-GCM bound by org+center+device+slot AAD', () => {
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

    const stripped = DeviceCalibrationSecretVault.stripSecretsFromObject({
      passcode1: 'secret',
      passcode_1_enc: 'v1:a:b:c',
      firmwareVersion: '1.1.0',
    });
    assert.deepEqual(stripped, { firmwareVersion: '1.1.0' });
  });

  it('enforces Owner/Admin-only RBAC, zero secret leakage, Developer Mode confirmation, ±0.10 fixed-point audit, and HARDWARE_SEQUENCE_NOT_VERIFIED gating', async () => {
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

    // Register an ESP32 bridge device under Dairy A
    const regRes = await api
      .post('/api/v1/devices/register')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        centerId: dairyA.centerAId,
        deviceIdentifier: `DFARM-ESP32-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
        deviceType: 'COUNTER_TERMINAL',
        appVersion: EKOMILK_CALIBRATION_FIRMWARE_VERSION,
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

      const rAdj = await api
        .post(`/api/v1/devices/${deviceIdentifier}/calibration/adjustments`)
        .set('Authorization', `Bearer ${deniedToken}`)
        .send({ deltaHundredths: 10 });
      assert.equal(rAdj.status, 403);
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
        firmwareVersion: EKOMILK_CALIBRATION_FIRMWARE_VERSION,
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
    assert.equal(saveRes.body.data.passcodes[0].configured, true);
    assert.equal(saveRes.body.data.passcodes[0].maskedDisplay, '••••••••');
    assert.equal(saveRes.body.data.automationStatus, HARDWARE_SEQUENCE_NOT_VERIFIED_CODE);

    // Verify DB stores ciphertext ONLY (never plaintext)
    const tenantDb = await tenantDbManager.getStrictTenantDb(dairyA.orgId);
    const rawRow = await tenantDb.query(
      `SELECT passcode_1_enc, passcode_2_enc, passcode_3_enc FROM device_calibration_configs WHERE organization_id = $1;`,
      [dairyA.orgId]
    );
    assert.equal(rawRow.rows.length, 1);
    assert.ok(String(rawRow.rows[0].passcode_1_enc).startsWith('v1:'));
    assert.equal(String(rawRow.rows[0].passcode_1_enc).includes(secret1), false);

    // 4. Developer Mode rejects blind ON toggle without explicit display confirmation
    const dmReject = await api
      .post(`/api/v1/devices/${deviceIdentifier}/calibration/developer-mode`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ action: 'CONFIRM_ON', displayConfirmation: false });
    assert.equal(dmReject.status, 400);

    const dmConfirm = await api
      .post(`/api/v1/devices/${deviceIdentifier}/calibration/developer-mode`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        action: 'CONFIRM_ON',
        displayConfirmation: true,
        note: 'LCD visually verified',
      });
    assert.equal(dmConfirm.status, 200);
    assert.equal(dmConfirm.body.data.developerModeState, 'OPERATOR_CONFIRMED_ON');

    // 5. Auto-sequence strictly blocked with 409 HARDWARE_SEQUENCE_NOT_VERIFIED
    const autoRes = await api
      .post(`/api/v1/devices/${deviceIdentifier}/calibration/auto-sequence`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({});
    assert.equal(autoRes.status, 409);
    assert.equal(
      autoRes.body?.error?.code ?? autoRes.body?.errorCode,
      HARDWARE_SEQUENCE_NOT_VERIFIED_CODE
    );

    // 6. Fixed-point adjustment validation (+10 / -10 only, rejects float 0.1)
    const badFloat = await api
      .post(`/api/v1/devices/${deviceIdentifier}/calibration/adjustments`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ deltaHundredths: 0.1, beforeHundredths: 450 });
    assert.equal(badFloat.status, 400);

    const adjReq = await api
      .post(`/api/v1/devices/${deviceIdentifier}/calibration/adjustments`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ deltaHundredths: 10, beforeHundredths: 450, notes: 'Bench +0.10 check' });
    assert.equal(adjReq.status, 201);
    assert.equal(adjReq.body.data.savedAsApplied, false);
    assert.equal(adjReq.body.data.status, HARDWARE_SEQUENCE_NOT_VERIFIED_CODE);
    assert.equal(adjReq.body.data.auditEntry.deltaFormatted, '+0.10');
    assert.equal(adjReq.body.data.auditEntry.beforeFormatted, '4.50');
    assert.equal(adjReq.body.data.auditEntry.targetFormatted, '4.60');

    const adjConfirm = await api
      .post(`/api/v1/devices/${deviceIdentifier}/calibration/adjustments/${adjReq.body.data.auditEntry.id}/confirm`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ afterHundredths: 460, displayConfirmed: true });
    assert.equal(adjConfirm.status, 200);
    assert.equal(adjConfirm.body.data.afterFormatted, '4.60');
    assert.equal(adjConfirm.body.data.verificationStatus, 'OPERATOR_CONFIRMED');

    // 7. Record keypad audit & verify audit list has ZERO secret values
    const kpAudit = await api
      .post(`/api/v1/devices/${deviceIdentifier}/calibration/keypad-audit`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        commandId: 1798024001,
        keyName: 'OK',
        outcome: 'ACK_SUCCESS',
        firmwareVersion: EKOMILK_CALIBRATION_FIRMWARE_VERSION,
      });
    assert.equal(kpAudit.status, 201);

    const auditList = await api
      .get(`/api/v1/devices/${deviceIdentifier}/calibration/audit`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    assert.equal(auditList.status, 200);
    const auditJson = JSON.stringify(auditList.body);
    assert.equal(auditJson.includes(secret1), false);
    assert.equal(auditJson.includes(secret2), false);
    assert.equal(auditJson.includes(secret3), false);
    assert.equal(auditJson.includes('v1:'), false);
    const types = auditList.body.data.map((r) => r.eventType);
    assert.ok(types.includes('PASSCODE_UPDATED'));
    assert.ok(types.includes('DEVELOPER_MODE_CONFIRMED'));
    assert.ok(types.includes('AUTO_SEQUENCE_BLOCKED'));
    assert.ok(types.includes('CALIBRATION_ADJUSTMENT_REQUESTED'));
    assert.ok(types.includes('CALIBRATION_ADJUSTMENT_VERIFIED'));
    assert.ok(types.includes('KEYPAD_COMMAND_ATTEMPT'));
  });
});
