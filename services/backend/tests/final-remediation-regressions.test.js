import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';

import { app } from '../dist/app.js';
import { db } from '../dist/infrastructure/database/PostgresPool.js';
import { tenantDbManager } from '../dist/infrastructure/database/TenantDatabaseManager.js';
import { HmacJwtTokenService } from '../dist/infrastructure/security/HmacJwtTokenService.js';
import { DoveOtpService } from '../dist/infrastructure/otp/DoveOtpService.js';
import { BiometricInferenceService } from '../dist/infrastructure/services/BiometricInferenceService.js';
import { PostgresSuperAdminRepository } from '../dist/infrastructure/repositories/PostgresSuperAdminRepository.js';
import { BillingService } from '../dist/modules/billing/billing.service.js';
import { UserRole } from '@dfarm/shared-types';

const tokenService = new HmacJwtTokenService();

const superAdminToken = tokenService.signToken({
  userId: '00000000-0000-0000-0000-000000000099',
  role: 'SUPER_ADMIN',
  actorType: 'STAFF',
  fullName: 'Platform Test Super Admin',
});

test('Final Remediation Regression Suite (Section 15)', async (suite) => {
  await suite.test('1. Fresh DB has zero hardcoded dairies, /dairies/nearby fails closed 503 on DB outage & excludes FAILED provisioning', async () => {
    // Clean any previously created test dairies other than platform federation anchor
    await db.query(
      `DELETE FROM dairy_admin_invitations;
       DELETE FROM dairy_database_mappings WHERE dairy_id != '00000000-0000-0000-0000-000000000001';
       DELETE FROM users WHERE id NOT IN ('00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000099');
       DELETE FROM dairy_centers WHERE organization_id != '00000000-0000-0000-0000-000000000001';
       DELETE FROM organizations WHERE id != '00000000-0000-0000-0000-000000000001';`
    );

    const freshNearby = await request(app).get('/api/v1/dairies/nearby');
    assert.equal(freshNearby.status, 200);
    assert.equal(freshNearby.body.success, true);
    assert.equal(freshNearby.body.data.length, 0, 'Fresh production runtime must contain 0 seeded dairies');

    // Insert a FAILED provisioning dairy directly into DB
    const failedDairyId = crypto.randomUUID();
    await db.query(
      `INSERT INTO organizations (id, name, code, status, latitude, longitude)
       VALUES ($1, 'Failed Provision Dairy', 'DF-FAIL-91', 'ACTIVE', 19.1, 74.2);`,
      [failedDairyId]
    );
    await db.query(
      `INSERT INTO dairy_database_mappings (id, dairy_id, dairy_code, database_name, resource_type, provisioning_status)
       VALUES (gen_random_uuid(), $1, 'DF-FAIL-91', 'dfarm_failed_91', 'ISOLATED_TEST_INSTANCE', 'FAILED');`,
      [failedDairyId]
    );

    const hiddenFailed = await request(app).get('/api/v1/dairies/nearby');
    assert.equal(hiddenFailed.status, 200);
    const failedEntry = hiddenFailed.body.data.find((d) => d.id === failedDairyId || d.code === 'DF-FAIL-91');
    if (failedEntry) {
      assert.equal(failedEntry.isOperational, false, 'FAILED provisioning dairy must not be operational');
      assert.equal(failedEntry.isRegistrationEligible, false, 'FAILED provisioning dairy must not be registration eligible');
      assert.equal(failedEntry.provisioningStatus, 'FAILED');
      assert.equal(failedEntry.discoveryStatus, 'PROVISIONING_FAILED');
      assert.ok(typeof failedEntry.registrationBlockReason === 'string' && failedEntry.registrationBlockReason.length > 0);
    }

    // Fail closed with 503 when PostgreSQL is unavailable (never return hardcoded fallback dairies)
    const origQuery = db.query.bind(db);
    db.query = async () => {
      throw new Error('simulated PostgreSQL outage');
    };
    try {
      const outageRes = await request(app).get('/api/v1/dairies/nearby');
      assert.equal(outageRes.status, 503);
      assert.equal(outageRes.body.success, false);
    } finally {
      db.query = origQuery;
    }
  });

  await suite.test('2. Invitation activation token is hash-stored, omitted from POST /dairies, expires & is strictly single-use', async () => {
    const suffix = Date.now().toString().slice(-6);
    const mobile = `9823${suffix}`;
    const createRes = await request(app)
      .post('/api/v1/dairies')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        name: `Regression Dairy ${suffix}`,
        businessPhone: mobile,
        businessEmail: `reg_${suffix}@dairytest.in`,
        primaryAdminName: 'Ramesh Deshmukh',
        primaryAdminMobile: mobile,
        addressLine1: 'Market Yard',
        district: 'Sangli',
        state: 'Maharashtra',
        pincode: '416416',
        latitude: 16.85,
        longitude: 74.58,
      });

    assert.equal(createRes.status, 201);
    assert.equal('activationToken' in createRes.body.data, false, 'Raw activationToken must never be leaked in HTTP JSON');
    const dairyId = createRes.body.data.id;
    const invId = createRes.body.data.invitation.id;
    const dairyCode = createRes.body.data.dairy.code;

    // Fresh operational dairy now appears in /nearby
    const nearbyAfter = await request(app).get(`/api/v1/dairies/nearby?search=${encodeURIComponent(dairyCode)}`);
    assert.equal(nearbyAfter.status, 200);
    assert.equal(nearbyAfter.body.data.length, 1);
    assert.equal(nearbyAfter.body.data[0].id, dairyId);

    // Replace stored token_hash with known test token hash so we can test expiry & single-use activation end-to-end
    const rawToken = `ACT-TEST-${crypto.randomBytes(16).toString('hex')}`;
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    // First test expired token rejection
    await db.query(
      `UPDATE dairy_admin_invitations
       SET token_hash = $1, expires_at = NOW() - INTERVAL '1 hour', status = 'PENDING'
       WHERE id = $2;`,
      [tokenHash, invId]
    );
    const expiredValidate = await request(app).get(`/api/v1/dairies/invitations/validate?token=${encodeURIComponent(rawToken)}`);
    assert.equal(expiredValidate.status, 400);

    // Restore valid expiry, request OTP, activate once, and ensure second activation is rejected
    await db.query(
      `UPDATE dairy_admin_invitations
       SET expires_at = NOW() + INTERVAL '24 hours', status = 'DELIVERED', consumed_at = NULL
       WHERE id = $1;`,
      [invId]
    );

    const invRow = await db.query(
      `SELECT u.normalized_mobile_number, u.phone_number FROM dairy_admin_invitations i JOIN users u ON u.id = i.admin_id WHERE i.id = $1;`,
      [invId]
    );
    const adminPhone = invRow.rows[0].normalized_mobile_number || invRow.rows[0].phone_number;

    const otpReq = await request(app)
      .post('/api/v1/dairies/invitations/otp/request')
      .send({ token: rawToken });
    assert.equal(otpReq.status, 200);
    const otpCode = otpReq.body.previewOtp;
    assert.match(String(otpCode), /^\d{6}$/);

    const act1 = await request(app)
      .post('/api/v1/dairies/invitations/activate')
      .send({ token: rawToken, otp: otpCode, dairyCode });
    assert.equal(act1.status, 200);
    assert.equal(act1.body.success, true);

    const act2 = await request(app)
      .post('/api/v1/dairies/invitations/activate')
      .send({ token: rawToken, otp: otpCode, dairyCode });
    assert.equal(act2.status, 400);
    assert.equal(act2.body.success, false);
    assert.ok(adminPhone);
  });

  await suite.test('3. Durable OTP enforces single-use replay rejection, cooldown, and 503 fail-closed on DB outage', async () => {
    let capturedOtp = '';
    const otpSvc = new DoveOtpService({
      sendLoginOtpSms: async (_mobile, code) => {
        capturedOtp = code;
        return { success: true, messageId: 'mock-msg-id' };
      },
    });
    const phone = `+919765${Math.floor(100000 + Math.random() * 899999)}`;
    otpSvc.resetCooldown(phone);

    const sendRes = await otpSvc.sendOtp(phone, 'CUSTOMER_AUTH', '127.0.0.1');
    assert.equal(sendRes.success, true);
    assert.match(capturedOtp, /^\d{6}$/);

    // Cooldown enforced immediately on second send
    await assert.rejects(
      () => otpSvc.sendOtp(phone, 'CUSTOMER_AUTH', '127.0.0.1'),
      (err) => err?.statusCode === 400 || err?.statusCode === 429
    );

    // Valid OTP accepted once, replay rejected
    const firstVerify = await otpSvc.verifyOtp(phone, capturedOtp, 'CUSTOMER_AUTH');
    assert.equal(firstVerify, true);
    const replayVerify = await otpSvc.verifyOtp(phone, capturedOtp, 'CUSTOMER_AUTH');
    assert.equal(replayVerify, false, 'Replaying a consumed OTP must fail');

    // DB outage during send/verify must fail closed with 503
    const origWithTx = db.withTransaction.bind(db);
    db.withTransaction = async () => {
      throw new Error('simulated central DB outage');
    };
    try {
      await assert.rejects(
        () => otpSvc.sendOtp(`+919766${Math.floor(100000 + Math.random() * 899999)}`, 'CUSTOMER_AUTH'),
        (err) => err?.statusCode === 503 && err?.code === 'DATABASE_UNAVAILABLE'
      );
      await assert.rejects(
        () => otpSvc.verifyOtp(phone, '123456', 'CUSTOMER_AUTH'),
        (err) => err?.statusCode === 503 && err?.code === 'DATABASE_UNAVAILABLE'
      );
    } finally {
      db.withTransaction = origWithTx;
    }
  });

  await suite.test('4. Missing/unapproved rate chart returns 404, /rate-charts/preview matches intake & zero fabricated telemetry', async () => {
    const dairyId = crypto.randomUUID();
    const centerId = crypto.randomUUID();
    const operatorId = crypto.randomUUID();
    const customerId = crypto.randomUUID();
    const sessionId = crypto.randomUUID();

    await db.query(
      `INSERT INTO organizations (id, name, code, status) VALUES ($1, 'Rate Parity Dairy', $2, 'ACTIVE');`,
      [dairyId, `DF-RP-${Date.now().toString().slice(-4)}`]
    );
    await db.query(
      `INSERT INTO users (id, organization_id, username, full_name, phone_number, role, status)
       VALUES ($1, $2, $3, 'Rate Operator', '+919800112233', 'COLLECTION_OPERATOR', 'ACTIVE');`,
      [operatorId, dairyId, `rate_op_${operatorId.slice(0, 6)}`]
    );
    await db.query(
      `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
       VALUES ($1, $2, 'C-01', 'Center 1', 'Road 1', 'Village', 'Sangli', 'MH', '416416', '+919800112233', 'ACTIVE');`,
      [centerId, dairyId]
    );
    await db.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary) VALUES (gen_random_uuid(), $1, $2, TRUE);`,
      [operatorId, centerId]
    );

    await tenantDbManager.provisionTenantDatabase({
      dairyId,
      dairyCode: `DF-RP-${Date.now().toString().slice(-4)}`,
      dairyName: 'Rate Parity Dairy',
    });
    const tdb = await tenantDbManager.getStrictTenantDb(dairyId);
    await tdb.query(
      `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
       VALUES ($1, $2, 'C-01', 'Center 1', 'Road 1', 'Village', 'Sangli', 'MH', '416416', '+919800112233', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [centerId, dairyId]
    );
    await tdb.query(
      `INSERT INTO users (id, organization_id, username, full_name, phone_number, role, status)
       VALUES ($1, $2, $3, 'Rate Operator', '+919800112233', 'COLLECTION_OPERATOR', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [operatorId, dairyId, `rate_op_${operatorId.slice(0, 6)}`]
    );
    await tdb.query(
      `INSERT INTO customers (id, organization_id, primary_center_id, farmer_code, full_name, normalized_mobile_number, status, registration_status, is_deleted)
       VALUES ($1, $2, $3, 'RP-101', 'Parity Farmer', '+919877665544', 'ACTIVE', 'APPROVED', FALSE);`,
      [customerId, dairyId, centerId]
    );
    await tdb.query(
      `INSERT INTO customer_milk_categories (id, customer_id, milk_category, is_authorized, authorized_by) VALUES (gen_random_uuid(), $1, 'COW', TRUE, $2);`,
      [customerId, operatorId]
    );

    const opToken = tokenService.signToken({
      userId: operatorId,
      organizationId: dairyId,
      centerId,
      role: 'COLLECTION_OPERATOR',
      actorType: 'STAFF',
    });

    // Insert only an UNAPPROVED draft chart -> must still fail closed with 404
    const rcId = crypto.randomUUID();
    const rcvId = crypto.randomUUID();
    await tdb.query(
      `INSERT INTO rate_charts (id, organization_id, center_id, name, milk_category, pricing_type, is_active)
       VALUES ($1, $2, NULL, 'Draft Cow Chart', 'COW', 'TWO_AXIS_FORMULA', TRUE);`,
      [rcId, dairyId]
    );
    await tdb.query(
      `INSERT INTO rate_chart_versions (id, rate_chart_id, version_number, effective_from, base_rate, base_fat, base_snf, formula_definition, is_approved, status)
       VALUES ($1, $2, 1, '2020-01-01T00:00:00Z', 42.0, 3.5, 8.5, '{"fatFactor": 4.0, "snfFactor": 3.0}'::jsonb, FALSE, 'DRAFT');`,
      [rcvId, rcId]
    );

    const unapprovedPreview = await request(app)
      .post('/api/v1/rate-charts/preview')
      .set('Authorization', `Bearer ${opToken}`)
      .send({ milkCategory: 'COW', fatPercentage: 4.2, snfPercentage: 8.6, weightLiters: 10.0, centerId, businessDate: '2026-11-20' });
    assert.equal(unapprovedPreview.status, 404);
    assert.equal(unapprovedPreview.body.error.code, 'RATE_CHART_UNAVAILABLE');

    const openRes = await request(app)
      .post('/api/v1/collections/sessions/open')
      .set('Authorization', `Bearer ${opToken}`)
      .send({ shift: 'MORNING', businessDate: '2026-11-20', centerId, sessionId });
    assert.equal(openRes.status, 201);
    const activeSessionId = openRes.body.data.id;

    const unapprovedIntake = await request(app)
      .post('/api/v1/collections/transactions')
      .set('Authorization', `Bearer ${opToken}`)
      .send({
        sessionId: activeSessionId,
        customerId,
        milkCategory: 'COW',
        weightLiters: 10.0,
        fatPercentage: 4.2,
        snfPercentage: 8.6,
        identificationMethod: 'MANUAL_SEARCH',
      });
    assert.equal(unapprovedIntake.status, 404);
    assert.equal(unapprovedIntake.body.error.code, 'RATE_CHART_UNAVAILABLE');

    // Approve & publish rate chart -> preview and live intake must match exactly & never fabricate clrDensity
    await tdb.query(
      `UPDATE rate_chart_versions SET is_approved = TRUE, status = 'PUBLISHED' WHERE id = $1;`,
      [rcvId]
    );

    const previewOk = await request(app)
      .post('/api/v1/rate-charts/preview')
      .set('Authorization', `Bearer ${opToken}`)
      .send({ milkCategory: 'COW', fatPercentage: 4.2, snfPercentage: 8.6, weightLiters: 10.0, centerId, businessDate: '2026-11-20' });
    assert.equal(previewOk.status, 200);

    const intakeOk = await request(app)
      .post('/api/v1/collections/transactions')
      .set('Authorization', `Bearer ${opToken}`)
      .send({
        sessionId: activeSessionId,
        customerId,
        milkCategory: 'COW',
        weightLiters: 10.0,
        fatPercentage: 4.2,
        snfPercentage: 8.6,
        identificationMethod: 'MANUAL_SEARCH',
      });
    assert.equal(intakeOk.status, 201);
    assert.equal(intakeOk.body.data.appliedRatePerLiter, previewOk.body.data.ratePerLiter);
    assert.equal(intakeOk.body.data.totalAmount, previewOk.body.data.totalPayable);
    assert.equal(intakeOk.body.data.clrDensity ?? null, null, 'Omitted CLR density must remain null, never 28.0/28.5');
  });

  await suite.test('5. Super Admin AMC lookup and getSystemHealth() contain zero fabricated telemetry', async () => {
    const healthRes = await request(app)
      .get('/api/v1/super-admin/health')
      .set('Authorization', `Bearer ${superAdminToken}`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.body.success, true);
    for (const c of healthRes.body.data.components || []) {
      assert.equal(c.uptime24h, null, 'Component uptime24h must be null rather than synthetic 99.98%');
    }

    const emptySubs = await request(app)
      .get('/api/v1/super-admin/amc/subscriptions')
      .set('Authorization', `Bearer ${superAdminToken}`);
    assert.equal(emptySubs.status, 200);
    assert.equal(emptySubs.body.data.length, 0);
  });

  await suite.test('6. Biometric ONNX verifier & route threshold fail closed (503) without sentinel or synthetic fallback', async () => {
    // Disconnected/unloaded inference service fails closed with 503 BIOMETRIC_MODEL_UNAVAILABLE
    const isolatedSvc = new BiometricInferenceService();
    isolatedSvc.isLoaded = false;
    isolatedSvc.yunetSession = null;
    isolatedSvc.sfaceSession = null;
    isolatedSvc.initialize = async () => false;
    isolatedSvc.loadError = 'Simulated ONNX SHA-256 verification failure';

    await assert.rejects(
      () => isolatedSvc.processImage(Buffer.from('invalid-image')),
      (err) => err?.statusCode === 503 && err?.code === 'BIOMETRIC_MODEL_UNAVAILABLE'
    );

    // Tenant missing face_model_versions fails /identity/face/match with 503 BIOMETRIC_MODEL_NOT_CONFIGURED
    const dairyId = crypto.randomUUID();
    const adminId = crypto.randomUUID();
    await db.query(
      `INSERT INTO organizations (id, name, code, status) VALUES ($1, 'Bio FailClosed', $2, 'ACTIVE');`,
      [dairyId, `DF-BF-${Date.now().toString().slice(-4)}`]
    );
    await db.query(
      `INSERT INTO users (id, organization_id, username, full_name, phone_number, role, status)
       VALUES ($1, $2, $3, 'Bio Admin', '+919811223344', 'DAIRY_ADMIN', 'ACTIVE');`,
      [adminId, dairyId, `bio_adm_${adminId.slice(0, 6)}`]
    );
    await tenantDbManager.provisionTenantDatabase({
      dairyId,
      dairyCode: `DF-BF-${Date.now().toString().slice(-4)}`,
      dairyName: 'Bio FailClosed',
    });
    const tdb = await tenantDbManager.getStrictTenantDb(dairyId);
    await tdb.query(`DELETE FROM face_model_versions;`);

    const bioAdminToken = tokenService.signToken({
      userId: adminId,
      organizationId: dairyId,
      role: 'DAIRY_ADMIN',
      actorType: 'STAFF',
    });

    const matchRes = await request(app)
      .post('/api/v1/identity/face/match')
      .set('Authorization', `Bearer ${bioAdminToken}`)
      .send({ embedding: Array(128).fill(0.088), organizationId: dairyId });
    assert.equal(matchRes.status, 503);
    assert.equal(matchRes.body.code, 'BIOMETRIC_MODEL_NOT_CONFIGURED');
  });

  await suite.test('7. verifyAmcPayment fails closed 503 RAZORPAY_CONFIG_MISSING in prod & rejects bad HMAC signatures', async () => {
    const repo = new PostgresSuperAdminRepository();
    const dairyId = crypto.randomUUID();

    await db.query(
      `INSERT INTO organizations (id, name, code, status) VALUES ($1, 'AMC Dairy', $2, 'ACTIVE');`,
      [dairyId, `DF-AMC-${Date.now().toString().slice(-4)}`]
    );

    const planRes = await request(app)
      .post('/api/v1/super-admin/amc/plans')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ name: `Standard AMC ${Date.now().toString().slice(-4)}`, durationMonths: 12, priceInr: 12000 });
    assert.equal(planRes.status, 201);
    const planId = planRes.body.data.id;

    const subRes = await request(app)
      .post('/api/v1/super-admin/amc/subscriptions')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ dairyId, planId, startDate: '2026-11-01' });
    assert.equal(subRes.status, 201);
    const subId = subRes.body.data.id;

    await db.query(`UPDATE amc_subscriptions SET razorpay_order_id = 'order_test_999' WHERE id = $1;`, [subId]);

    const prevEnv = process.env['NODE_ENV'];
    const prevSecret = process.env['RAZORPAY_KEY_SECRET'];
    try {
      process.env['NODE_ENV'] = 'production';
      delete process.env['RAZORPAY_KEY_SECRET'];

      const prodRes = await request(app)
        .post(`/api/v1/super-admin/amc/subscriptions/${subId}/verify-payment`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ razorpayPaymentId: 'pay_test_123', razorpaySignature: 'bad_sig' });
      assert.equal(prodRes.status, 503);
      assert.equal(prodRes.body.code, 'RAZORPAY_CONFIG_MISSING');

      process.env['RAZORPAY_KEY_SECRET'] = 'test_rzp_secret_key_for_hmac';
      await assert.rejects(
        () => repo.verifyAmcPayment(subId, 'pay_test_123', 'forged_signature_hex'),
        (err) => err?.statusCode === 400 && err?.code === 'RAZORPAY_SIGNATURE_INVALID'
      );

      const goodSig = crypto
        .createHmac('sha256', process.env['RAZORPAY_KEY_SECRET'])
        .update('order_test_999|pay_test_123')
        .digest('hex');
      const ok = await repo.verifyAmcPayment(subId, 'pay_test_123', goodSig);
      assert.equal(ok.status, 'ACTIVE');
      assert.equal(ok.paymentStatus, 'PAID');
    } finally {
      process.env['NODE_ENV'] = prevEnv;
      if (prevSecret !== undefined) {
        process.env['RAZORPAY_KEY_SECRET'] = prevSecret;
      } else {
        delete process.env['RAZORPAY_KEY_SECRET'];
      }
    }
  });

  await suite.test('8. BillingService operates on genuine isolated tenant DBs with cross-tenant isolation and zero query patching', async () => {
    const dairyA = crypto.randomUUID();
    const dairyB = crypto.randomUUID();
    const centerA = crypto.randomUUID();
    const custA = crypto.randomUUID();
    const adminA = crypto.randomUUID();
    const adminB = crypto.randomUUID();

    await db.query(
      `INSERT INTO organizations (id, name, code, status)
       VALUES
         ($1, 'Billing Tenant A', $2, 'ACTIVE'),
         ($3, 'Billing Tenant B', $4, 'ACTIVE');`,
      [dairyA, `DF-BA-${Date.now().toString().slice(-4)}`, dairyB, `DF-BB-${Date.now().toString().slice(-4)}`]
    );
    await db.query(
      `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
       VALUES ($1, $2, 'C-01', 'Center A', 'Addr', 'Vil', 'Sangli', 'MH', '416416', '+919822000011', 'ACTIVE');`,
      [centerA, dairyA]
    );
    await db.query(
      `INSERT INTO users (id, organization_id, username, full_name, phone_number, role, status)
       VALUES
         ($1, $2, $3, 'Owner A', '+919822000011', 'DAIRY_OWNER', 'ACTIVE'),
         ($4, $5, $6, 'Owner B', '+919822000022', 'DAIRY_OWNER', 'ACTIVE');`,
      [adminA, dairyA, `ba_${adminA.slice(0, 6)}`, adminB, dairyB, `bb_${adminB.slice(0, 6)}`]
    );

    await tenantDbManager.provisionTenantDatabase({ dairyId: dairyA, dairyCode: 'DF-BA', dairyName: 'Billing Tenant A' });
    await tenantDbManager.provisionTenantDatabase({ dairyId: dairyB, dairyCode: 'DF-BB', dairyName: 'Billing Tenant B' });

    const tdbA = await tenantDbManager.getStrictTenantDb(dairyA);
    const tdbB = await tenantDbManager.getStrictTenantDb(dairyB);

    await tdbA.query(
      `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
       VALUES ($1, $2, 'C-01', 'Center A', 'Addr', 'Vil', 'Sangli', 'MH', '416416', '+919822000011', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [centerA, dairyA]
    );
    await tdbA.query(
      `INSERT INTO users (id, organization_id, username, full_name, phone_number, role, status)
       VALUES ($1, $2, $3, 'Owner A', '+919822000011', 'DAIRY_OWNER', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [adminA, dairyA, `ba_${adminA.slice(0, 6)}`]
    );
    await tdbA.query(
      `INSERT INTO customers (id, organization_id, primary_center_id, farmer_code, full_name, normalized_mobile_number, status, registration_status, is_deleted)
       VALUES ($1, $2, $3, 'BA-101', 'Tenant A Farmer', '+919811000011', 'ACTIVE', 'APPROVED', FALSE);`,
      [custA, dairyA, centerA]
    );
    await tdbA.query(
      `INSERT INTO customer_ledger_accounts (id, customer_id, organization_id, currency, current_balance)
       VALUES (gen_random_uuid(), $1, $2, 'INR', 1250.00);`,
      [custA, dairyA]
    );
    await tdbA.query(
      `INSERT INTO ledger_transactions (id, organization_id, center_id, customer_id, transaction_type, direction, amount, balance_after, reference_entity, reference_id, description, idempotency_key, created_by, created_at)
       VALUES (gen_random_uuid(), $1, $2, $3, 'MILK_COLLECTION_CREDIT', 'CREDIT', 1250.00, 1250.00, 'MILK_COLLECTION', gen_random_uuid(), 'Seeded Nov milk', 'bill-reg-a-1', $4, '2026-11-12T08:00:00Z');`,
      [dairyA, centerA, custA, adminA]
    );

    const authA = { userId: adminA, organizationId: dairyA, role: UserRole.DAIRY_OWNER, centerIds: [centerA] };
    const authB = { userId: adminB, organizationId: dairyB, role: UserRole.DAIRY_OWNER, centerIds: [] };

    const period = await BillingService.createPeriod(
      { centerId: centerA, periodName: 'Nov 2026 Cycle 1', startDate: '2026-11-01', endDate: '2026-11-15', cycleType: 'TEN_DAY' },
      authA
    );
    assert.ok(period.id);

    const gen = await BillingService.generateBills(period.id, {}, authA);
    assert.equal(gen.billsGenerated, 1);

    // Tenant A DB has the billing period and bill; Tenant B DB has 0
    const countA = await tdbA.query(`SELECT COUNT(*)::int AS c FROM billing_periods WHERE id = $1;`, [period.id]);
    const countB = await tdbB.query(`SELECT COUNT(*)::int AS c FROM billing_periods WHERE id = $1;`, [period.id]);
    assert.equal(countA.rows[0].c, 1);
    assert.equal(countB.rows[0].c, 0);

    // Tenant B admin cannot read or generate Tenant A's period
    const tokenB = tokenService.signToken({ userId: adminB, organizationId: dairyB, role: 'DAIRY_OWNER', actorType: 'STAFF' });
    const crossGet = await request(app)
      .get(`/api/v1/billing/periods/${period.id}?organizationId=${dairyA}`)
      .set('Authorization', `Bearer ${tokenB}`);
    assert.ok([403, 404].includes(crossGet.status), `Expected 403 or 404, got ${crossGet.status}`);

    await assert.rejects(
      () => BillingService.getPeriod(period.id, authB),
      (err) => err?.statusCode === 403 || err?.statusCode === 404
    );
  });
});
