import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  api,
  seedIsolatedDairyTenant,
  seedApprovedFarmer,
  tokenService,
  withTestClock,
  getCapturedTestOtp,
  resetTestOtpCooldown,
} from './test-harness.mjs';

const { UnifiedAccountResolutionService } = await import(
  '../dist/application/services/UnifiedAccountResolutionService.js'
);
const { personalDeviceService } = await import(
  '../dist/application/services/PersonalDeviceService.js'
);
const { Aes256GcmBiometricEncryptor } = await import(
  '../dist/infrastructure/security/Aes256GcmBiometricEncryptor.js'
);
const { DoveSmsService } = await import(
  '../dist/infrastructure/sms/DoveSmsService.js'
);
const { DoveOtpService } = await import(
  '../dist/infrastructure/otp/DoveOtpService.js'
);
const { EmailService } = await import(
  '../dist/infrastructure/email/EmailService.js'
);
const { CONTROL_PLANE_MIGRATIONS, resolveMigrationsDir, validateMigrationsDirectory } = await import(
  '@dfarm/database'
);

const SENSITIVE_SECRET_PATTERN = /SERVICE_ROLE|DATA_ENCRYPTION_KEY_HEX|DOVE_SMS_AUTHKEY|eyJ[A-Za-z0-9_-]{10,}\./;

function assertPublicResponseHasZeroLeaks(bodyObj, forbiddenStrings = []) {
  const serialized = JSON.stringify(bodyObj);
  assert.equal(SENSITIVE_SECRET_PATTERN.test(serialized), false, `Public payload leaked secret/JWT: ${serialized}`);
  assert.equal(Object.prototype.hasOwnProperty.call(bodyObj || {}, 'previewOtp'), false, 'Public response must never include previewOtp');
  assert.equal(Object.prototype.hasOwnProperty.call(bodyObj?.data || {}, 'previewOtp'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(bodyObj?.data || {}, 'embedding'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(bodyObj?.data || {}, 'accessToken'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(bodyObj?.data || {}, 'refreshToken'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(bodyObj?.data || {}, 'phoneNumber'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(bodyObj?.data || {}, 'mobileNumber'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(bodyObj?.data || {}, 'customerId'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(bodyObj?.data || {}, 'organizationId'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(bodyObj?.data || {}, 'globalCustomerId'), false);
  for (const s of forbiddenStrings) {
    if (s) {
      assert.equal(serialized.includes(s), false, `Public payload leaked sensitive value '${s}'`);
    }
  }
}

async function seedFaceAndLedgerAndDevice(tenant, farmer, opts = {}) {
  const encryptor = new Aes256GcmBiometricEncryptor();
  const enrollmentId = crypto.randomUUID();
  const consentId = crypto.randomUUID();
  const retentionId = crypto.randomUUID();
  const vector = Array.from({ length: 128 }, (_, i) => Number((Math.cos(i + 1) * 0.25).toFixed(6)));
  const modelVersionRes = await tenant.tenantDb.query(
    `SELECT id FROM face_model_versions WHERE is_active = TRUE LIMIT 1;`
  );
  const modelVersionId = modelVersionRes.rows[0].id;
  const enc = encryptor.encrypt128DimEmbedding(vector, farmer.customerId, modelVersionId);

  await tenant.tenantDb.query(
    `INSERT INTO customer_consent_records (
       id, customer_id, consent_type, consent_granted, consent_text_version, consent_language, officer_id, recorded_at
     ) VALUES ($1, $2, 'BIOMETRIC_FACE_ENROLLMENT', TRUE, 'v1.0', 'en', $3, NOW());`,
    [consentId, farmer.customerId, tenant.adminId]
  );

  await tenant.tenantDb.query(
    `INSERT INTO face_enrollments (
       id, customer_id, model_version_id, embedding_encrypted, embedding_iv, embedding_auth_tag,
       encryption_key_reference, quality_score, liveness_score, status, enrolled_at, enrolled_by, device_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0.920, 0.950, 'ACTIVE', NOW(), $8, 'KIOSK-TEST-01');`,
    [
      enrollmentId,
      farmer.customerId,
      modelVersionId,
      Buffer.from(enc.encryptedData, 'base64'),
      Buffer.from(enc.iv, 'base64'),
      Buffer.from(enc.authTag, 'base64'),
      enc.keyReference,
      tenant.adminId,
    ]
  );

  await tenant.tenantDb.query(
    `INSERT INTO biometric_retention_records (
       id, customer_id, face_enrollment_id, retention_policy_name, retention_status
     ) VALUES ($1, $2, $3, 'POLICY_SUBJECT_TO_CONSENT', 'ACTIVE');`,
    [retentionId, farmer.customerId, enrollmentId]
  );

  // Seed ledger transaction & customer_dairy_membership
  const ledgerAccRes = await tenant.tenantDb.query(
    `SELECT id FROM customer_ledger_accounts WHERE customer_id = $1 LIMIT 1;`,
    [farmer.customerId]
  );
  const ledgerAccountId = ledgerAccRes.rows[0].id;
  const ledgerTxnId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO ledger_transactions (
       id, organization_id, center_id, customer_id, transaction_type, direction,
       amount, balance_after, reference_entity, reference_id, description, idempotency_key, created_by
     ) VALUES ($1, $2, $3, $4, 'MILK_COLLECTION_CREDIT', 'CREDIT', 450.00, 450.00, 'MILK_COLLECTION', $5, 'Historical settlement archive', $6, $7);`,
    [
      ledgerTxnId,
      tenant.orgId,
      tenant.centerAId,
      farmer.customerId,
      crypto.randomUUID(),
      `hist-ledger-${ledgerTxnId}`,
      tenant.operatorId,
    ]
  );
  await tenant.tenantDb.query(
    `UPDATE customer_ledger_accounts SET current_balance = 450.00 WHERE id = $1;`,
    [ledgerAccountId]
  );

  await tenant.controlDb.query(
    `INSERT INTO global_customer_identities (id, normalized_mobile_number, phone_verified_at)
     VALUES ($1, $2, NOW()) ON CONFLICT DO NOTHING;`,
    [farmer.globalId, farmer.normalizedPhone]
  );
  await tenant.controlDb.query(
    `INSERT INTO customer_dairy_memberships (
       id, global_customer_id, organization_id, tenant_customer_id, farmer_code, customer_name,
       membership_status, dairy_name, dairy_code, center_id
     ) VALUES ($1, $2, $3, $4, $5, $6, 'APPROVED', 'Test Dairy', 'TD', $7)
     ON CONFLICT (organization_id, global_customer_id) DO NOTHING;`,
    [
      crypto.randomUUID(),
      farmer.globalId,
      tenant.orgId,
      farmer.customerId,
      farmer.farmerCode,
      farmer.fullName,
      tenant.centerAId,
    ]
  );
  await tenant.controlDb.query(
    `INSERT INTO customer_tenant_lookup (customer_id, organization_id, normalized_mobile_number)
     VALUES ($1, $2, $3) ON CONFLICT DO NOTHING;`,
    [farmer.customerId, tenant.orgId, farmer.normalizedPhone]
  );

  let registeredDevice = null;
  if (opts.registerDevice) {
    registeredDevice = await personalDeviceService.registerOrVerifyPersonalDevice({
      phone: farmer.phone,
      globalCustomerId: farmer.globalId,
      installation: {
        installationId: `inst-${crypto.randomUUID()}`,
        deviceCredential: crypto.randomBytes(24).toString('hex'),
        deviceName: 'Pixel Farmer Test',
        deviceModel: 'Pixel 8',
        platform: 'ANDROID',
      },
    });
  }

  return { enrollmentId, consentId, retentionId, ledgerTxnId, registeredDevice };
}

async function seedStaffUser(tenant, { role, centerIds }) {
  const userId = crypto.randomUUID();
  const phone = `+9193${Math.floor(10000000 + Math.random() * 89999999)}`;
  const email = `${role.toLowerCase()}-${crypto.randomUUID().slice(0, 6)}@test.local`;
  const username = `st-${userId.slice(0, 8)}`;

  for (const db of [tenant.controlDb, tenant.tenantDb]) {
    await db.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, normalized_mobile_number, role, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $6, $7, 'ACTIVE', NOW(), NOW())
       ON CONFLICT DO NOTHING;`,
      [userId, tenant.orgId, username, `${role} Staff`, email, phone, role]
    );
    for (let i = 0; i < centerIds.length; i++) {
      await db.query(
        `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT DO NOTHING;`,
        [crypto.randomUUID(), userId, centerIds[i], i === 0]
      );
    }
  }

  const token = tokenService.signToken({
    userId,
    organizationId: tenant.orgId,
    centerId: centerIds[0],
    role,
    actorType: 'STAFF',
    fullName: `${role} Staff`,
    phoneNumber: phone,
  });

  return { userId, phone, token, role };
}

async function seedSecondDairyMembership(tenant, primaryFarmer, { fullName, farmerCode, centerId = tenant.centerAId }) {
  const customerId = crypto.randomUUID();
  await tenant.controlDb.query(
    `INSERT INTO customer_dairy_memberships (
       id, global_customer_id, organization_id, tenant_customer_id, farmer_code, customer_name,
       membership_status, dairy_name, dairy_code, center_id, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, 'APPROVED', $7, $8, $9, NOW(), NOW())
     ON CONFLICT (organization_id, global_customer_id) DO NOTHING;`,
    [
      crypto.randomUUID(),
      primaryFarmer.globalId,
      tenant.orgId,
      customerId,
      farmerCode,
      fullName,
      tenant.dairyName,
      tenant.dairyCode,
      centerId,
    ]
  );
  await tenant.controlDb.query(
    `INSERT INTO customer_tenant_lookup (customer_id, organization_id, normalized_mobile_number)
     VALUES ($1, $2, $3) ON CONFLICT (customer_id) DO NOTHING;`,
    [customerId, tenant.orgId, primaryFarmer.normalizedPhone]
  );
  await tenant.tenantDb.query(
    `INSERT INTO customers (
       id, organization_id, global_customer_id, farmer_code, full_name,
       normalized_mobile_number, primary_center_id, registration_status, status,
       is_deleted, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'APPROVED', 'ACTIVE', FALSE, NOW(), NOW());`,
    [customerId, tenant.orgId, primaryFarmer.globalId, farmerCode, fullName, primaryFarmer.normalizedPhone, centerId]
  );
  await tenant.tenantDb.query(
    `INSERT INTO customer_milk_categories (id, customer_id, milk_category, is_authorized, authorized_at, authorized_by)
     VALUES ($1, $2, 'COW', TRUE, NOW(), $3) ON CONFLICT (customer_id, milk_category) DO NOTHING;`,
    [crypto.randomUUID(), customerId, tenant.adminId]
  );
  await tenant.tenantDb.query(
    `INSERT INTO customer_ledger_accounts (id, organization_id, customer_id, current_balance, updated_at)
     VALUES ($1, $2, $3, 0.00, NOW()) ON CONFLICT (customer_id) DO NOTHING;`,
    [crypto.randomUUID(), tenant.orgId, customerId]
  );

  return {
    customerId,
    globalId: primaryFarmer.globalId,
    farmerCode,
    fullName,
    phone: primaryFarmer.phone,
    normalizedPhone: primaryFarmer.normalizedPhone,
    centerId,
  };
}

describe('G10.2.2 & G10.2.3 — Account Deletion End-to-End Compliance, Security & External Web Request Flow', () => {
  let tenantA;
  let tenantB;
  let ownerA;
  let ownerB;
  let regOfficerA;
  let accountantA;
  let operatorA;
  let farmerA;
  let farmerAState;
  let farmerACenterB;
  let farmerB;
  let farmerBState;

  before(async () => {
    tenantA = await seedIsolatedDairyTenant({ dairyName: 'Sahyadri Deletion Compliance Dairy', adminRole: 'DAIRY_OWNER' });
    tenantB = await seedIsolatedDairyTenant({ dairyName: 'Foreign Tenant Dairy B', adminRole: 'DAIRY_OWNER' });
    ownerA = tenantA.adminToken;
    ownerB = tenantB.adminToken;
    operatorA = tenantA.operatorToken;
    accountantA = await seedStaffUser(tenantA, { role: 'ACCOUNTANT', centerIds: [tenantA.centerAId] });
    regOfficerA = await seedStaffUser(tenantA, { role: 'REGISTRATION_OFFICER', centerIds: [tenantA.centerAId] });

    farmerA = await seedApprovedFarmer(tenantA, {
      fullName: 'Ramesh Deshmukh',
      farmerCode: 'RD-001',
      centerId: tenantA.centerAId,
    });
    farmerAState = await seedFaceAndLedgerAndDevice(tenantA, farmerA, { registerDevice: true });

    farmerACenterB = await seedApprovedFarmer(tenantA, {
      fullName: 'Center B Farmer',
      farmerCode: 'CB-002',
      centerId: tenantA.centerBId,
    });

    farmerB = await seedApprovedFarmer(tenantB, {
      fullName: 'Foreign Tenant Farmer B',
      farmerCode: 'FB-999',
      centerId: tenantB.centerAId,
    });
    farmerBState = await seedFaceAndLedgerAndDevice(tenantB, farmerB, { registerDevice: true });
  });

  it('1. Public /account-deletion HTML & JS load with CSP-safe actionable web form and Google Play policy accuracy', async () => {
    for (const path of ['/account-deletion', '/delete-account']) {
      const pageRes = await api.get(path);
      assert.equal(pageRes.status, 200);
      assert.match(pageRes.headers['content-type'] || '', /text\/html/i);
      assert.match(pageRes.text, /DDFarm Account &amp; Data Deletion/);
      assert.match(pageRes.text, /Request Account &amp; Biometric Deletion/);
      assert.match(pageRes.text, /No App Reinstall Required/i);
      assert.match(pageRes.text, /reasonably quick period/i);
      assert.match(pageRes.text, /internal operational target SLA of up to 30 calendar days/i);
      assert.match(pageRes.text, /account-deletion\.js/);
      assert.match(pageRes.text, /d\.farm\.expart@gmail\.com/);
      assert.equal(SENSITIVE_SECRET_PATTERN.test(pageRes.text), false);
    }

    const jsRes = await api.get('/account-deletion.js');
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers['content-type'] || '', /javascript/i);
    assert.match(jsRes.text, /\/api\/v1\/public\/account-deletion\/requests/);
    assert.match(jsRes.text, /\/api\/v1\/public\/account-deletion\/status/);

    const policyRes = await api.get('/api/v1/public/account-deletion/policy');
    assert.equal(policyRes.status, 200);
    assert.equal(policyRes.body.data.reinstallRequired, false);
    assert.match(policyRes.body.data.googlePlayPolicyNote, /reasonably quick period/i);
    assertPublicResponseHasZeroLeaks(policyRes.body);
  });

  it('2. Unauthenticated external OTP & submission prevent account enumeration, enforce OTP ownership verification, replay idempotently, and never leak PII/tokens/templates', async () => {
    const unregisteredPhone = '+919999000111';
    resetTestOtpCooldown(unregisteredPhone);
    resetTestOtpCooldown(farmerA.phone);

    // Anti-enumeration: identical 200 shape for unregistered and registered numbers; ZERO previewOtp over HTTP
    const unregOtpRes = await api
      .post('/api/v1/public/account-deletion/otp/request')
      .send({ mobileNumber: unregisteredPhone, action: 'SUBMIT' });
    const regOtpRes = await api
      .post('/api/v1/public/account-deletion/otp/request')
      .send({ mobileNumber: farmerA.phone, action: 'SUBMIT' });

    assert.equal(unregOtpRes.status, 200);
    assert.equal(regOtpRes.status, 200);
    assert.deepEqual(unregOtpRes.body, regOtpRes.body);
    assertPublicResponseHasZeroLeaks(unregOtpRes.body, [unregisteredPhone, farmerA.phone]);
    assertPublicResponseHasZeroLeaks(regOtpRes.body, [farmerA.phone, farmerA.customerId, tenantA.orgId]);

    // Wrong OTP rejected without leaking account info
    const badOtpSubmit = await api
      .post('/api/v1/public/account-deletion/requests')
      .send({ mobileNumber: farmerA.phone, otp: '000000', reason: 'Wrong OTP test' });
    assert.equal(badOtpSubmit.status, 401);
    assertPublicResponseHasZeroLeaks(badOtpSubmit.body, [farmerA.phone, farmerA.customerId, tenantA.orgId]);

    // Valid OTP submission for unregistered phone succeeds generically (no enumeration diff vs registered!)
    const unregOtp = getCapturedTestOtp(unregisteredPhone, 'ACCOUNT_DELETION');
    assert.ok(unregOtp);
    const unregSubmit = await api
      .post('/api/v1/public/account-deletion/requests')
      .send({ mobileNumber: unregisteredPhone, otp: unregOtp, reason: 'Uninstalled app cleanup' });
    assert.equal(unregSubmit.status, 201);
    assert.match(unregSubmit.body.data.referenceCode, /^DEL-\d{8}-[A-F0-9]{6}$/);
    assertPublicResponseHasZeroLeaks(unregSubmit.body, [unregisteredPhone]);

    // Valid OTP submission for registered Farmer A creates request + auto-dispatches dairy-scoped ACCOUNT_ACCESS ticket
    const farmerOtp = getCapturedTestOtp(farmerA.phone, 'ACCOUNT_DELETION');
    assert.ok(farmerOtp);
    const regSubmit = await api
      .post('/api/v1/public/account-deletion/requests')
      .send({
        mobileNumber: farmerA.phone,
        otp: farmerOtp,
        scope: 'FULL_ACCOUNT',
        dairyHint: 'Sahyadri Deletion Dairy',
        reason: 'External web uninstall deletion request',
      });
    assert.equal(regSubmit.status, 201, JSON.stringify(regSubmit.body));
    const refCode = regSubmit.body.data.referenceCode;
    assert.equal(regSubmit.body.data.status, 'VERIFIED_PENDING_REVIEW');
    assert.equal(regSubmit.body.data.isDuplicate, false);
    assert.equal(regSubmit.body.data.slaTargetDays, 30);
    assertPublicResponseHasZeroLeaks(regSubmit.body, [farmerA.phone, farmerA.customerId, tenantA.orgId]);

    // Duplicate idempotency: re-submitting with new OTP or in-app ticket replays SAME request without creating duplicates
    resetTestOtpCooldown(farmerA.phone);
    const otpReqAgain = await api
      .post('/api/v1/public/account-deletion/otp/request')
      .send({ mobileNumber: farmerA.phone, action: 'SUBMIT' });
    assert.equal(otpReqAgain.status, 200);
    const farmerOtp2 = getCapturedTestOtp(farmerA.phone, 'ACCOUNT_DELETION');
    const dupSubmit = await api
      .post('/api/v1/public/account-deletion/requests')
      .send({ mobileNumber: farmerA.phone, otp: farmerOtp2, scope: 'FULL_ACCOUNT' });
    assert.equal(dupSubmit.status, 200);
    assert.equal(dupSubmit.body.data.referenceCode, refCode);
    assert.equal(dupSubmit.body.data.isDuplicate, true);

    // Cross-user status lookup blocked even with valid OTP for wrong phone
    resetTestOtpCooldown(unregisteredPhone);
    await api.post('/api/v1/public/account-deletion/otp/request').send({ mobileNumber: unregisteredPhone, action: 'STATUS' });
    const unregStatusOtp = getCapturedTestOtp(unregisteredPhone, 'ACCOUNT_DELETION_STATUS');
    const spoofStatus = await api
      .post('/api/v1/public/account-deletion/status')
      .send({ referenceCode: refCode, mobileNumber: unregisteredPhone, otp: unregStatusOtp });
    assert.equal(spoofStatus.status, 404);
    assertPublicResponseHasZeroLeaks(spoofStatus.body, [farmerA.phone, farmerA.customerId]);

    // Verified owner status lookup succeeds cleanly
    resetTestOtpCooldown(farmerA.phone);
    await api.post('/api/v1/public/account-deletion/otp/request').send({ mobileNumber: farmerA.phone, action: 'STATUS' });
    const ownerStatusOtp = getCapturedTestOtp(farmerA.phone, 'ACCOUNT_DELETION_STATUS');
    const okStatus = await api
      .post('/api/v1/public/account-deletion/status')
      .send({ referenceCode: refCode, mobileNumber: farmerA.phone, otp: ownerStatusOtp });
    assert.equal(okStatus.status, 200);
    assert.equal(okStatus.body.data.referenceCode, refCode);
    assert.equal(okStatus.body.data.status, 'VERIFIED_PENDING_REVIEW');
    assertPublicResponseHasZeroLeaks(okStatus.body, [farmerA.phone, farmerA.customerId, tenantA.orgId]);
  });

  it('3. Authorization, cross-tenant isolation, failure/retry recovery, biometric/device purge, customer soft-delete, ledger retention & audit trail', async () => {
    // Locate Farmer A's deletion request via Dairy A Owner
    const listA = await api
      .get('/api/v1/customers/deletion-requests')
      .set('Authorization', `Bearer ${ownerA}`);
    assert.equal(listA.status, 200, JSON.stringify(listA.body));
    const reqForFarmerA = listA.body.data.find((r) => r.maskedMobileNumber.endsWith(farmerA.phone.slice(-4)));
    assert.ok(reqForFarmerA, 'Expected request for Farmer A in Dairy A deletion queue');
    assert.equal(reqForFarmerA.linkedTenants.length, 1);
    assert.equal(reqForFarmerA.linkedTenants[0].customerId, farmerA.customerId);
    assert.ok(reqForFarmerA.linkedTenants[0].ticketId, 'Expected linked ACCOUNT_ACCESS support ticket in Dairy A');

    // Unauthorized staff (Operator, Accountant, Farmer, Reg Officer) CANNOT list or complete deletion requests
    for (const actorToken of [operatorA, accountantA.token, regOfficerA.token, farmerA.customerToken]) {
      const listDenied = await api
        .get('/api/v1/customers/deletion-requests')
        .set('Authorization', `Bearer ${actorToken}`);
      assert.equal(listDenied.status, 403, `Expected 403 listing deletion requests`);

      const compDenied = await api
        .post(`/api/v1/customers/deletion-requests/${reqForFarmerA.id}/complete`)
        .set('Authorization', `Bearer ${actorToken}`)
        .send({});
      assert.equal(compDenied.status, 403, `Expected 403 completing deletion request`);
    }

    // Center isolation: Center A-scoped Registration Officer cannot direct soft-delete Center B customer
    const crossCenterDelete = await api
      .delete(`/api/v1/customers/${farmerACenterB.customerId}`)
      .set('Authorization', `Bearer ${regOfficerA.token}`)
      .send({ reason: 'Unauthorized center delete attempt' });
    assert.equal(crossCenterDelete.status, 403);

    // Cross-tenant isolation: Dairy B Owner cannot read, complete, soft-delete, or revoke Dairy A records
    const listB = await api.get('/api/v1/customers/deletion-requests').set('Authorization', `Bearer ${ownerB}`);
    assert.equal(listB.status, 200);
    assert.equal(listB.body.data.some((r) => r.id === reqForFarmerA.id), false);

    assert.equal(
      (await api.get(`/api/v1/customers/deletion-requests/${reqForFarmerA.id}`).set('Authorization', `Bearer ${ownerB}`)).status,
      403
    );
    assert.equal(
      (await api.post(`/api/v1/customers/deletion-requests/${reqForFarmerA.id}/complete`).set('Authorization', `Bearer ${ownerB}`).send({})).status,
      403
    );
    assert.equal(
      (await api.delete(`/api/v1/customers/${farmerA.customerId}`).set('Authorization', `Bearer ${ownerB}`).send({})).status,
      404
    );
    assert.equal(
      (await api.post(`/api/v1/identity/face/enrollments/${farmerAState.enrollmentId}/revoke`).set('Authorization', `Bearer ${ownerB}`).send({})).status,
      404
    );

    // Simulate transient failure -> marks FAILED, increments retryCount, logs REQUEST_FAILED, does not partial-delete
    const failTry = await api
      .post(`/api/v1/customers/deletion-requests/${reqForFarmerA.id}/complete`)
      .set('Authorization', `Bearer ${ownerA}`)
      .send({ simulateTransientFailure: true });
    assert.equal(failTry.status, 503);

    const afterFailDetail = await api
      .get(`/api/v1/customers/deletion-requests/${reqForFarmerA.id}`)
      .set('Authorization', `Bearer ${ownerA}`);
    assert.equal(afterFailDetail.status, 200);
    assert.equal(afterFailDetail.body.data.request.status, 'FAILED');
    assert.equal(afterFailDetail.body.data.request.retryCount, 1);
    assert.ok(afterFailDetail.body.data.auditEvents.some((e) => e.eventType === 'REQUEST_FAILED'));

    // Retry completion succeeds deterministically
    const deviceId = farmerAState.registeredDevice.device.id;
    const customerDeviceBoundToken = tokenService.signToken({
      userId: farmerA.customerId,
      organizationId: tenantA.orgId,
      centerId: tenantA.centerAId,
      globalCustomerId: farmerA.globalId,
      personId: farmerAState.registeredDevice.personId,
      mobileDeviceId: deviceId,
      mobileDeviceSlot: 'PRIMARY',
      mobileSessionVersion: farmerAState.registeredDevice.sessionVersion,
      role: 'FARMER_CUSTOMER',
      actorType: 'CUSTOMER',
      phoneNumber: farmerA.phone,
    });

    const completeOk = await api
      .post(`/api/v1/customers/deletion-requests/${reqForFarmerA.id}/complete`)
      .set('Authorization', `Bearer ${ownerA}`)
      .send({ notes: 'Verified and executed per compliance SLA' });
    assert.equal(completeOk.status, 200, JSON.stringify(completeOk.body));
    assert.equal(completeOk.body.data.request.status, 'COMPLETED');
    assert.equal(completeOk.body.data.summary.softDeletedCustomersCount, 1);
    assert.equal(completeOk.body.data.summary.revokedBiometricsCount, 1);
    assert.equal(completeOk.body.data.summary.revokedConsentsCount, 1);
    assert.equal(completeOk.body.data.summary.revokedDevicesCount, 1);
    assert.equal(completeOk.body.data.summary.financialLedgerRetained, true);

    // 1. Verify face enrollment & ciphertext purged + consent + retention records updated
    const faceRowRes = await tenantA.tenantDb.query(
      `SELECT status, embedding_encrypted, embedding_iv, embedding_auth_tag, erased_at, erased_by
       FROM face_enrollments WHERE id = $1 LIMIT 1;`,
      [farmerAState.enrollmentId]
    );
    const faceRow = faceRowRes.rows[0];
    assert.equal(faceRow.status, 'PERMANENTLY_ERASED');
    assert.equal(Buffer.from(faceRow.embedding_encrypted).length, 0);
    assert.equal(Buffer.from(faceRow.embedding_iv).length, 0);
    assert.equal(Buffer.from(faceRow.embedding_auth_tag).length, 0);
    assert.ok(faceRow.erased_at);
    assert.equal(faceRow.erased_by, tenantA.adminId);

    const consentRes = await tenantA.tenantDb.query(
      `SELECT consent_granted, revoked_at FROM customer_consent_records WHERE id = $1 LIMIT 1;`,
      [farmerAState.consentId]
    );
    assert.equal(consentRes.rows[0].consent_granted, false);
    assert.ok(consentRes.rows[0].revoked_at);

    const retRes = await tenantA.tenantDb.query(
      `SELECT retention_status FROM biometric_retention_records WHERE id = $1 LIMIT 1;`,
      [farmerAState.retentionId]
    );
    assert.equal(retRes.rows[0].retention_status, 'ERASED');

    // 2. Verify authentication device & previous farmer JWT rejected; resolution excludes soft-deleted farmer
    const devRes = await tenantA.controlDb.query(
      `SELECT status, revoked_at FROM global_mobile_app_devices WHERE id = $1 LIMIT 1;`,
      [deviceId]
    );
    assert.equal(devRes.rows[0].status, 'REVOKED');
    assert.ok(devRes.rows[0].revoked_at);

    const postDeleteCall = await api
      .get('/api/v1/customers/me')
      .set('Authorization', `Bearer ${customerDeviceBoundToken}`);
    assert.ok([401, 403].includes(postDeleteCall.status), `Expected 401/403 after deletion, got ${postDeleteCall.status}`);

    const resolutionSvc = new UnifiedAccountResolutionService();
    const resolved = await resolutionSvc.resolveContextsForVerifiedPhone({ phone: farmerA.phone });
    assert.equal(resolved.selectableContexts.length, 0);

    // 3. Verify customer soft-deleted, financial ledger preserved, immutable audit history recorded, external status reflects COMPLETED
    const custRow = (
      await tenantA.tenantDb.query(
        `SELECT is_deleted, status, deleted_at, deleted_by FROM customers WHERE id = $1 LIMIT 1;`,
        [farmerA.customerId]
      )
    ).rows[0];
    assert.equal(custRow.is_deleted, true);
    assert.equal(custRow.status, 'SOFT_DELETED');
    assert.ok(custRow.deleted_at);
    assert.equal(custRow.deleted_by, tenantA.adminId);

    const ledgerRes = await tenantA.tenantDb.query(
      `SELECT amount FROM ledger_transactions WHERE id = $1 LIMIT 1;`,
      [farmerAState.ledgerTxnId]
    );
    assert.equal(Number(ledgerRes.rows[0].amount), 450);

    const auditLogs = await tenantA.tenantDb.query(
      `SELECT action FROM audit_logs WHERE entity_id = $1 ORDER BY created_at DESC;`,
      [farmerA.customerId]
    );
    assert.ok(auditLogs.rows.some((r) => r.action === 'CUSTOMER_SOFT_DELETED'));

    const finalDetail = await api
      .get(`/api/v1/customers/deletion-requests/${reqForFarmerA.id}`)
      .set('Authorization', `Bearer ${ownerA}`);
    const evTypes = finalDetail.body.data.auditEvents.map((e) => e.eventType);
    for (const expected of ['REQUEST_CREATED', 'DUPLICATE_REPLAYED', 'TICKET_DISPATCHED', 'REQUEST_FAILED', 'BIOMETRICS_REVOKED', 'CUSTOMER_SOFT_DELETED', 'DEVICES_REVOKED', 'REQUEST_COMPLETED']) {
      assert.ok(evTypes.includes(expected), `Missing expected audit event ${expected}`);
    }

    resetTestOtpCooldown(farmerA.phone);
    await api.post('/api/v1/public/account-deletion/otp/request').send({ mobileNumber: farmerA.phone, action: 'STATUS' });
    const finalStatusOtp = getCapturedTestOtp(farmerA.phone, 'ACCOUNT_DELETION_STATUS');
    const pubCompleted = await api
      .post('/api/v1/public/account-deletion/status')
      .send({ referenceCode: reqForFarmerA.referenceCode, mobileNumber: farmerA.phone, otp: finalStatusOtp });
    assert.equal(pubCompleted.status, 200);
    assert.equal(pubCompleted.body.data.status, 'COMPLETED');
    assertPublicResponseHasZeroLeaks(pubCompleted.body, [farmerA.phone, farmerA.customerId, tenantA.orgId]);
  });

  it('4. Direct biometric revocation & overdue 30+ day SLA escalation work with tenant isolation', async () => {
    // Hardened POST /face/enrollments/:id/revoke clears buffers & records audit log cleanly
    const directRev = await api
      .post(`/api/v1/identity/face/enrollments/${farmerBState.enrollmentId}/revoke`)
      .set('Authorization', `Bearer ${ownerB}`)
      .send({ reason: 'Farmer direct biometric withdrawal' });
    assert.equal(directRev.status, 200);

    const bFaceRow = (
      await tenantB.tenantDb.query(
        `SELECT status, embedding_encrypted, erased_by FROM face_enrollments WHERE id = $1 LIMIT 1;`,
        [farmerBState.enrollmentId]
      )
    ).rows[0];
    assert.equal(bFaceRow.status, 'REVOKED');
    assert.equal(Buffer.from(bFaceRow.embedding_encrypted).length, 0);
    assert.equal(bFaceRow.erased_by, tenantB.adminId);

    const bAudit = await tenantB.tenantDb.query(
      `SELECT action FROM audit_logs WHERE entity_id = $1;`,
      [farmerBState.enrollmentId]
    );
    assert.ok(bAudit.rows.some((r) => r.action === 'FACE_ENROLLMENT_REVOKED'));

    // Submit a deletion request for farmerB cleanly, then simulate 31 days later via injected test clock & evaluate overdue SLA
    const submitClock = '2026-12-18T09:00:00+05:30';
    const overdueClock = '2027-01-19T10:00:00+05:30';

    const bCreate = await withTestClock(submitClock, () =>
      api
        .post('/api/v1/customers/deletion-requests/self')
        .set('Authorization', `Bearer ${farmerB.customerToken}`)
        .send({ reason: 'Overdue escalation verification' })
    );
    assert.equal(bCreate.status, 201, JSON.stringify(bCreate.body));
    const bRef = bCreate.body.referenceCode;

    // Evaluating BEFORE 30 days does not escalate
    const notDueRes = await withTestClock('2026-12-25T10:00:00+05:30', () =>
      api
        .post('/api/v1/customers/deletion-requests/evaluate-overdue')
        .set('Authorization', `Bearer ${ownerB}`)
        .send({})
    );
    assert.equal(notDueRes.status, 200);
    assert.equal(notDueRes.body.data.escalatedCount, 0);

    // Dairy A owner evaluating overdue does NOT touch Dairy B's request
    const crossOrgEval = await withTestClock(overdueClock, () =>
      api
        .post('/api/v1/customers/deletion-requests/evaluate-overdue')
        .set('Authorization', `Bearer ${ownerA}`)
        .send({})
    );
    assert.equal(crossOrgEval.status, 200);
    assert.equal(crossOrgEval.body.data.escalatedReferenceCodes.includes(bRef), false);

    // Dairy B owner evaluating after 31 days escalates Dairy B's overdue request + platform ticket
    const dueEvalRes = await withTestClock(overdueClock, () =>
      api
        .post('/api/v1/customers/deletion-requests/evaluate-overdue')
        .set('Authorization', `Bearer ${ownerB}`)
        .send({})
    );
    assert.equal(dueEvalRes.status, 200);
    assert.ok(dueEvalRes.body.data.escalatedReferenceCodes.includes(bRef));

    const bTicketRow = (
      await tenantB.tenantDb.query(
        `SELECT escalation_target, sla_breached_flag FROM dairy_support_tickets WHERE requester_customer_id = $1 AND category = 'ACCOUNT_ACCESS' LIMIT 1;`,
        [farmerB.customerId]
      )
    ).rows[0];
    assert.equal(bTicketRow.escalation_target, 'PLATFORM');
    assert.equal(bTicketRow.sla_breached_flag, true);

    // Duplicate overdue escalation evaluation is strictly idempotent
    const dupEvalRes = await withTestClock(overdueClock, () =>
      api
        .post('/api/v1/customers/deletion-requests/evaluate-overdue')
        .set('Authorization', `Bearer ${ownerB}`)
        .send({})
    );
    assert.equal(dupEvalRes.status, 200);
    assert.equal(dupEvalRes.body.data.escalatedReferenceCodes.includes(bRef), false);
  });

  it('5. Concurrent multi-dairy deletion completion via Promise.all preserves both targets, prevents lost JSONB updates, and revokes global devices once after final dairy completes', async () => {
    const sharedPhone = `+9197${Math.floor(10000000 + Math.random() * 89999999)}`;

    const multiA = await seedApprovedFarmer(tenantA, {
      fullName: 'Multi Dairy Farmer A',
      farmerCode: 'MA-101',
      phone: sharedPhone,
      centerId: tenantA.centerAId,
    });
    const multiB = await seedSecondDairyMembership(tenantB, multiA, {
      fullName: 'Multi Dairy Farmer B',
      farmerCode: 'MB-202',
      centerId: tenantB.centerAId,
    });

    // Seed active biometric, ledger & personal device on both linked dairies
    const stateA = await seedFaceAndLedgerAndDevice(tenantA, multiA, { registerDevice: true });
    const stateB = await seedFaceAndLedgerAndDevice(tenantB, multiB, { registerDevice: false });

    resetTestOtpCooldown(sharedPhone);
    const otpReq = await api
      .post('/api/v1/public/account-deletion/otp/request')
      .send({ mobileNumber: sharedPhone, action: 'SUBMIT' });
    assert.equal(otpReq.status, 200);
    const otpCode = getCapturedTestOtp(sharedPhone, 'ACCOUNT_DELETION');
    const pubSub = await api
      .post('/api/v1/public/account-deletion/requests')
      .send({ mobileNumber: sharedPhone, otp: otpCode, scope: 'FULL_ACCOUNT', reason: 'Concurrent multi-dairy exit' });
    assert.equal(pubSub.status, 201);
    const refCode = pubSub.body.data.referenceCode;

    const reqRow = (
      await tenantA.controlDb.query(
        `SELECT id, linked_tenants FROM account_deletion_requests WHERE reference_code = $1 LIMIT 1;`,
        [refCode]
      )
    ).rows[0];
    const reqId = reqRow.id;
    const targets = typeof reqRow.linked_tenants === 'string' ? JSON.parse(reqRow.linked_tenants) : reqRow.linked_tenants;
    assert.equal(targets.length, 2, 'Expected request to span both Dairy A and Dairy B');

    // Execute completion concurrently as Dairy A Owner and Dairy B Owner
    const [resA, resB] = await Promise.all([
      api
        .post(`/api/v1/customers/deletion-requests/${reqId}/complete`)
        .set('Authorization', `Bearer ${ownerA}`)
        .send({ notes: 'Concurrent A completion' }),
      api
        .post(`/api/v1/customers/deletion-requests/${reqId}/complete`)
        .set('Authorization', `Bearer ${ownerB}`)
        .send({ notes: 'Concurrent B completion' }),
    ]);

    assert.equal(resA.status, 200, JSON.stringify(resA.body));
    assert.equal(resB.status, 200, JSON.stringify(resB.body));

    const finalRow = (
      await tenantA.controlDb.query(`SELECT * FROM account_deletion_requests WHERE id = $1 LIMIT 1;`, [reqId])
    ).rows[0];
    assert.equal(finalRow.status, 'COMPLETED');
    const finalTargets =
      typeof finalRow.linked_tenants === 'string' ? JSON.parse(finalRow.linked_tenants) : finalRow.linked_tenants;
    assert.equal(finalTargets.length, 2);
    assert.ok(finalTargets.every((t) => t.softDeleted === true && t.biometricsErased === true && t.devicesRevoked === true));

    const finalSummary =
      typeof finalRow.completion_summary === 'string'
        ? JSON.parse(finalRow.completion_summary)
        : finalRow.completion_summary;
    assert.equal(finalSummary.softDeletedCustomersCount, 2);
    assert.equal(finalSummary.revokedBiometricsCount, 2);
    assert.equal(finalSummary.revokedConsentsCount, 2);
    assert.equal(finalSummary.revokedDevicesCount, 1);

    // Personal device must now be REVOKED once globally
    const devRow = (
      await tenantA.controlDb.query(
        `SELECT status FROM global_mobile_app_devices WHERE id = $1 LIMIT 1;`,
        [stateA.registeredDevice.device.id]
      )
    ).rows[0];
    assert.equal(devRow.status, 'REVOKED');

    // Audit trail has exact single REQUEST_COMPLETED and DEVICES_REVOKED, plus per-org soft-delete & biometric events
    const evRows = (
      await tenantA.controlDb.query(
        `SELECT organization_id, event_type FROM account_deletion_audit_events WHERE deletion_request_id = $1;`,
        [reqId]
      )
    ).rows;
    assert.equal(evRows.filter((e) => e.event_type === 'REQUEST_COMPLETED').length, 1);
    assert.equal(evRows.filter((e) => e.event_type === 'DEVICES_REVOKED').length, 1);
    assert.equal(evRows.filter((e) => e.event_type === 'BIOMETRICS_REVOKED').length, 2);
    assert.equal(evRows.filter((e) => e.event_type === 'CUSTOMER_SOFT_DELETED').length, 2);

    // Both dairies' statutory financial ledgers remain intact
    const ledA = await tenantA.tenantDb.query(`SELECT amount FROM ledger_transactions WHERE id = $1;`, [stateA.ledgerTxnId]);
    const ledB = await tenantB.tenantDb.query(`SELECT amount FROM ledger_transactions WHERE id = $1;`, [stateB.ledgerTxnId]);
    assert.equal(Number(ledA.rows[0].amount), 450);
    assert.equal(Number(ledB.rows[0].amount), 450);
  });

  it('6. Same-organization concurrent completion and concurrent request submission via Promise.all are idempotent without duplicate audits or notifications', async () => {
    const adminA2 = await seedStaffUser(tenantA, { role: 'DAIRY_ADMIN', centerIds: [tenantA.centerAId] });
    const farmerSame = await seedApprovedFarmer(tenantA, {
      fullName: 'Same Org Concurrent Farmer',
      farmerCode: 'SC-303',
      centerId: tenantA.centerAId,
    });
    await seedFaceAndLedgerAndDevice(tenantA, farmerSame, { registerDevice: true });

    // Concurrent authenticated self-service submissions produce ONE request row cleanly
    const [sub1, sub2] = await Promise.all([
      api
        .post('/api/v1/customers/deletion-requests/self')
        .set('Authorization', `Bearer ${farmerSame.customerToken}`)
        .send({ reason: 'Concurrent submit 1' }),
      api
        .post('/api/v1/customers/deletion-requests/self')
        .set('Authorization', `Bearer ${farmerSame.customerToken}`)
        .send({ reason: 'Concurrent submit 2' }),
    ]);
    assert.ok([200, 201].includes(sub1.status));
    assert.ok([200, 201].includes(sub2.status));
    assert.equal(sub1.body.referenceCode, sub2.body.referenceCode);

    const openRows = await tenantA.controlDb.query(
      `SELECT id FROM account_deletion_requests WHERE reference_code = $1;`,
      [sub1.body.referenceCode]
    );
    assert.equal(openRows.rows.length, 1);
    const reqId = openRows.rows[0].id;

    // Two Dairy Admins in the SAME organization call /complete simultaneously
    const [c1, c2] = await Promise.all([
      api
        .post(`/api/v1/customers/deletion-requests/${reqId}/complete`)
        .set('Authorization', `Bearer ${ownerA}`)
        .send({ notes: 'Admin 1 complete' }),
      api
        .post(`/api/v1/customers/deletion-requests/${reqId}/complete`)
        .set('Authorization', `Bearer ${adminA2.token}`)
        .send({ notes: 'Admin 2 complete' }),
    ]);
    assert.equal(c1.status, 200);
    assert.equal(c2.status, 200);

    const alreadyCompletedFlags = [c1.body.data.alreadyCompleted, c2.body.data.alreadyCompleted].sort();
    assert.deepEqual(alreadyCompletedFlags, [false, true]);

    const finalReq = (
      await tenantA.controlDb.query(`SELECT status, completion_summary FROM account_deletion_requests WHERE id = $1;`, [reqId])
    ).rows[0];
    assert.equal(finalReq.status, 'COMPLETED');
    const sum =
      typeof finalReq.completion_summary === 'string'
        ? JSON.parse(finalReq.completion_summary)
        : finalReq.completion_summary;
    assert.equal(sum.softDeletedCustomersCount, 1);
    assert.equal(sum.revokedBiometricsCount, 1);
    assert.equal(sum.revokedDevicesCount, 1);

    const tenantAudits = await tenantA.tenantDb.query(
      `SELECT action FROM audit_logs WHERE entity_id = $1 AND action = 'CUSTOMER_SOFT_DELETED';`,
      [farmerSame.customerId]
    );
    assert.equal(tenantAudits.rows.length, 1, 'Expected strictly one tenant CUSTOMER_SOFT_DELETED audit entry');

    const custNotifs = await tenantA.tenantDb.query(
      `SELECT id FROM customer_notifications WHERE customer_id = $1 AND title = 'Account Deletion Completed';`,
      [farmerSame.customerId]
    );
    assert.equal(custNotifs.rows.length, 1, 'Expected strictly one deletion completion customer notification');
  });

  it('7. Partial multi-dairy failure & retry preserves completed sibling progress, and concurrent overdue sweeps are strictly idempotent', async () => {
    const partialPhone = `+9196${Math.floor(10000000 + Math.random() * 89999999)}`;
    const partA = await seedApprovedFarmer(tenantA, {
      fullName: 'Partial Failure Farmer A',
      farmerCode: 'PF-401',
      phone: partialPhone,
      centerId: tenantA.centerAId,
    });
    const partB = await seedSecondDairyMembership(tenantB, partA, {
      fullName: 'Partial Failure Farmer B',
      farmerCode: 'PF-402',
      centerId: tenantB.centerAId,
    });
    const partAState = await seedFaceAndLedgerAndDevice(tenantA, partA, { registerDevice: true });
    await seedFaceAndLedgerAndDevice(tenantB, partB, { registerDevice: false });

    const submitTime = '2026-10-01T09:00:00+05:30';
    const overdueTime = '2026-11-10T10:00:00+05:30';

    resetTestOtpCooldown(partialPhone);
    await api.post('/api/v1/public/account-deletion/otp/request').send({ mobileNumber: partialPhone, action: 'SUBMIT' });
    const partialOtp = getCapturedTestOtp(partialPhone, 'ACCOUNT_DELETION');
    const created = await withTestClock(submitTime, () =>
      api
        .post('/api/v1/public/account-deletion/requests')
        .send({ mobileNumber: partialPhone, otp: partialOtp, scope: 'FULL_ACCOUNT' })
    );
    assert.equal(created.status, 201);
    const reqId = (
      await tenantA.controlDb.query(
        `SELECT id FROM account_deletion_requests WHERE reference_code = $1 LIMIT 1;`,
        [created.body.data.referenceCode]
      )
    ).rows[0].id;

    // 1. Dairy A completes cleanly while Dairy B remains open -> status IN_PROGRESS & device NOT yet revoked
    const partAStep = await api
      .post(`/api/v1/customers/deletion-requests/${reqId}/complete`)
      .set('Authorization', `Bearer ${ownerA}`)
      .send({});
    assert.equal(partAStep.status, 200);
    assert.equal(partAStep.body.data.request.status, 'IN_PROGRESS');
    assert.equal(partAStep.body.data.summary.revokedDevicesCount, 0);

    // 2. Concurrent overdue sweeps once SLA > 30 days escalate strictly once
    const [ov1, ov2, ov3] = await withTestClock(overdueTime, () =>
      Promise.all([
        api.post('/api/v1/customers/deletion-requests/evaluate-overdue').set('Authorization', `Bearer ${ownerB}`).send({}),
        api.post('/api/v1/customers/deletion-requests/evaluate-overdue').set('Authorization', `Bearer ${ownerB}`).send({}),
        api.post('/api/v1/customers/deletion-requests/evaluate-overdue').set('Authorization', `Bearer ${ownerB}`).send({}),
      ])
    );
    assert.equal(ov1.status, 200);
    assert.equal(ov2.status, 200);
    assert.equal(ov3.status, 200);
    const matchesAcrossCalls = [ov1, ov2, ov3].filter((r) =>
      r.body.data.escalatedReferenceCodes.includes(created.body.data.referenceCode)
    );
    assert.equal(matchesAcrossCalls.length, 1, 'Expected concurrent overdue escalation to claim and notify strictly once');

    // 3. Dairy B transient failure preserves Dairy A completed flag & transitions to FAILED cleanly
    const failB = await api
      .post(`/api/v1/customers/deletion-requests/${reqId}/complete`)
      .set('Authorization', `Bearer ${ownerB}`)
      .send({ simulateTransientFailure: true });
    assert.equal(failB.status, 503);

    const midRow = (
      await tenantA.controlDb.query(`SELECT status, retry_count, linked_tenants FROM account_deletion_requests WHERE id = $1;`, [reqId])
    ).rows[0];
    assert.equal(midRow.status, 'FAILED');
    assert.equal(Number(midRow.retry_count), 1);
    const midTargets =
      typeof midRow.linked_tenants === 'string' ? JSON.parse(midRow.linked_tenants) : midRow.linked_tenants;
    assert.equal(midTargets.find((t) => t.organizationId === tenantA.orgId).softDeleted, true);
    assert.equal(midTargets.find((t) => t.organizationId === tenantB.orgId).softDeleted, false);

    // 4. Dairy B retries and completes entire multi-dairy request + final global device revocation
    const retryB = await api
      .post(`/api/v1/customers/deletion-requests/${reqId}/complete`)
      .set('Authorization', `Bearer ${ownerB}`)
      .send({});
    assert.equal(retryB.status, 200);
    assert.equal(retryB.body.data.request.status, 'COMPLETED');
    assert.equal(retryB.body.data.summary.softDeletedCustomersCount, 2);
    assert.equal(retryB.body.data.summary.revokedDevicesCount, 1);

    const devAfterRetry = (
      await tenantA.controlDb.query(
        `SELECT status FROM global_mobile_app_devices WHERE id = $1 LIMIT 1;`,
        [partAState.registeredDevice.device.id]
      )
    ).rows[0];
    assert.equal(devAfterRetry.status, 'REVOKED');
  });

  it('8. Migration 075 leaves 074 untouched, strips excessive grants, splits per-command RLS policies, and enforces audit immutability', async () => {
    const migrationsDir = resolveMigrationsDir();
    const summary = validateMigrationsDirectory(migrationsDir);
    assert.ok(CONTROL_PLANE_MIGRATIONS.some((m) => m.version === '075' && m.filename === '075_account_deletion_rls_privilege_hardening.sql'));
    assert.ok(summary.controlPlaneCount >= 24);

    const sql074 = fs.readFileSync(path.join(migrationsDir, '074_account_deletion_compliance_requests.sql'), 'utf8');
    const sql075 = fs.readFileSync(path.join(migrationsDir, '075_account_deletion_rls_privilege_hardening.sql'), 'utf8');

    // Confirm historical 074 contained the combined FOR ALL policy remediated additively by 075
    assert.match(sql074, /CREATE POLICY rls_adr_service_or_platform ON account_deletion_requests\s+FOR ALL TO authenticated/i);

    // Confirm 075 drops combined 074 policies and revokes all table/trigger-fn grants from PUBLIC, anon, authenticated
    assert.match(sql075, /DROP POLICY IF EXISTS rls_adr_service_or_platform ON public\.account_deletion_requests;/i);
    assert.match(sql075, /DROP POLICY IF EXISTS rls_adae_service_or_platform ON public\.account_deletion_audit_events;/i);
    assert.match(sql075, /REVOKE ALL ON TABLE public\.account_deletion_requests FROM PUBLIC;/i);
    assert.match(sql075, /REVOKE ALL ON TABLE public\.account_deletion_requests FROM anon;/i);
    assert.match(sql075, /REVOKE ALL ON TABLE public\.account_deletion_requests FROM authenticated;/i);
    assert.match(sql075, /REVOKE ALL ON TABLE public\.account_deletion_audit_events FROM authenticated;/i);
    assert.match(sql075, /GRANT SELECT, INSERT, UPDATE ON TABLE public\.account_deletion_requests TO service_role;/i);
    assert.match(sql075, /GRANT SELECT, INSERT ON TABLE public\.account_deletion_audit_events TO service_role;/i);
    assert.match(sql075, /REVOKE ALL ON FUNCTION public\.prevent_account_deletion_audit_mutation\(\) FROM authenticated;/i);

    // Confirm 075 does NOT grant DELETE or TRUNCATE and uses strictly separate per-command policies (never FOR ALL)
    assert.equal(/\bGRANT\b[^\n;]*\bDELETE\b[^\n;]*\bTO\b/i.test(sql075), false, 'Migration 075 must not grant DELETE');
    assert.equal(/\bFOR ALL TO authenticated\b/i.test(sql075), false, 'Migration 075 must separate RLS commands');
    assert.equal(sql075.includes("elem->>'organizationId'"), false, '075 must not allow tenant authenticated direct table reads/deletes');

    for (const requiredPolicy of [
      'rls_adr_authenticated_select',
      'rls_adr_authenticated_insert',
      'rls_adr_authenticated_update',
      'rls_adr_authenticated_delete',
      'rls_adae_authenticated_select',
      'rls_adae_authenticated_insert',
      'rls_adae_authenticated_update',
      'rls_adae_authenticated_delete',
      'rls_adr_service_role_select',
      'rls_adr_service_role_insert',
      'rls_adr_service_role_update',
      'rls_adr_service_role_delete',
      'rls_adae_service_role_select',
      'rls_adae_service_role_insert',
      'rls_adae_service_role_update',
      'rls_adae_service_role_delete',
    ]) {
      assert.ok(sql075.includes(requiredPolicy), `Expected explicit RLS policy ${requiredPolicy} in 075`);
    }
    assert.match(sql075, /BEFORE UPDATE OR DELETE ON public\.account_deletion_audit_events/i);
  });

  it('9. SMS provider missing-credential failure rolls back cleanly for retry without leaking OTPs, and EmailService never falsely claims standby delivery', async () => {
    const prevDoveKey = process.env['DOVE_SMS_AUTHKEY'];
    const prevNodeEnv = process.env['NODE_ENV'];

    try {
      // 1. Missing/placeholder DOVE_SMS_AUTHKEY fails closed without calling external HTTP
      process.env['DOVE_SMS_AUTHKEY'] = 'placeholder-not-configured';
      const unconfiguredSms = new DoveSmsService();
      const missingRes = await unconfiguredSms.sendLoginOtpSms('+919822114477', '123456');
      assert.equal(missingRes.success, false);
      assert.match(missingRes.response, /not configured/i);

      // 2. Mocked SMS gateway failure returns observable 502 SMS_DISPATCH_FAILED, never leaks OTP, and permits immediate retry on recovery
      let sendShouldFail = true;
      const flakyOtpSvc = new DoveOtpService({
        sendLoginOtpSms: async () =>
          sendShouldFail
            ? { success: false, response: 'Simulated upstream 502' }
            : { success: true, messageId: 'msg-ok-1', response: 'success' },
      });
      const retryPhone = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;
      flakyOtpSvc.resetCooldown(retryPhone);

      await assert.rejects(
        () => flakyOtpSvc.sendOtp(retryPhone, 'ACCOUNT_DELETION', '127.0.0.1'),
        (err) => err?.statusCode === 502 && err?.code === 'SMS_DISPATCH_FAILED'
      );

      // After gateway recovers, retry works cleanly because failed reservation was rolled back
      sendShouldFail = false;
      const recovered = await flakyOtpSvc.sendOtp(retryPhone, 'ACCOUNT_DELETION', '127.0.0.1');
      assert.equal(recovered.success, true);

      // Verify cooldown is enforced after successful dispatch
      await assert.rejects(
        () => flakyOtpSvc.sendOtp(retryPhone, 'ACCOUNT_DELETION', '127.0.0.1'),
        (err) => err?.statusCode === 400
      );

      // 3. EmailService standby never falsely reports compliance email as delivered
      const emailSvc = new EmailService();
      if (!emailSvc.isLiveDeliveryConfigured()) {
        const standbyRes = await emailSvc.sendOperationalComplianceNotification({
          recipientEmail: 'compliance-test@example.invalid',
          subject: 'Compliance Notification Readiness Probe',
          text: 'Test body',
        });
        assert.equal(standbyRes.delivered, false);
        assert.equal(standbyRes.status, 'NOT_SENT_PROVIDER_UNCONFIGURED');
        assert.equal(standbyRes.provider, 'STANDBY_GATEWAY');
        assert.equal(standbyRes.retryable, true);
      }
    } finally {
      if (prevDoveKey === undefined) delete process.env['DOVE_SMS_AUTHKEY'];
      else process.env['DOVE_SMS_AUTHKEY'] = prevDoveKey;
      if (prevNodeEnv === undefined) delete process.env['NODE_ENV'];
      else process.env['NODE_ENV'] = prevNodeEnv;
    }
  });
});
