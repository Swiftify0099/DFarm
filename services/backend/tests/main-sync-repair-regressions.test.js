import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Jimp from 'jimp-compact';
import request from 'supertest';

process.env.NODE_ENV = 'test';
if (process.env.REQUIRE_REAL_POSTGRES !== 'true') {
  process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:59999/offline_test';
  process.env.CENTRAL_DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:59999/offline_test';
  process.env.DATABASE_PROVISIONER_URL = 'postgresql://postgres:postgres@127.0.0.1:59999/offline_test';
  process.env.DIRECT_URL = 'postgresql://postgres:postgres@127.0.0.1:59999/offline_test';
  process.env.TENANT_POOL_CONNECTION_TIMEOUT_MS = '500';
}

const { app } = await import('../dist/app.js');
const { db } = await import('../dist/infrastructure/database/PostgresPool.js');
const { tenantDbManager } = await import('../dist/infrastructure/database/TenantDatabaseManager.js');
const { HmacJwtTokenService } = await import('../dist/infrastructure/security/HmacJwtTokenService.js');
const { doveOtpService } = await import('../dist/infrastructure/otp/DoveOtpService.js');
const {
  BiometricInferenceService,
  EXPECTED_ONNX_CHECKSUMS,
  biometricInferenceService,
} = await import('../dist/infrastructure/services/BiometricInferenceService.js');
const { PostgresCustomerRepository } = await import('../dist/infrastructure/repositories/PostgresCustomerRepository.js');
const { PostgresCustomerMembershipRepository } = await import('../dist/infrastructure/repositories/PostgresCustomerMembershipRepository.js');
const {
  ApproveCustomerRegistrationUseCase,
  GetCustomerByIdUseCase,
  ReactivateCustomerUseCase,
  RegisterCustomerUseCase,
  RejectCustomerRegistrationUseCase,
  SuspendCustomerUseCase,
} = await import('../dist/application/use-cases/customers/CustomerDirectoryUseCases.js');
const { Customer } = await import('../dist/domain/entities/Customer.js');
const {
  CustomerNotFoundError,
  DomainValidationError,
  ForbiddenError,
  ForbiddenTenantError,
} = await import('../dist/domain/errors/index.js');
const { isEncryptedBankAccountEnvelope } = await import('../dist/modules/payments/beneficiary-bank-account.js');

const tokenService = new HmacJwtTokenService();

async function createSolidJpegBuffer(width, height, color = 0xd8c8b8ff) {
  const image = await new Promise((resolve, reject) => {
    new Jimp(width, height, color, (err, img) => (err ? reject(err) : resolve(img)));
  });
  return await image.getBufferAsync(Jimp.MIME_JPEG);
}

test('Main Sync Repair Regressions: Biometrics Fail-Closed, Tenant Repo, Directory UseCases & Idempotency', async (suite) => {
  await tenantDbManager.initialize();

  const dairyAId = crypto.randomUUID();
  const dairyBId = crypto.randomUUID();
  const centerAId = crypto.randomUUID();
  const centerBId = crypto.randomUUID();
  const adminAId = crypto.randomUUID();
  const adminBId = crypto.randomUUID();
  const farmerUserAId = crypto.randomUUID();

  const dairyACode = `DF-MSR-A-${Date.now().toString().slice(-5)}`;
  const dairyBCode = `DF-MSR-B-${Date.now().toString().slice(-5)}`;

  await db.query(
    `INSERT INTO organizations (id, name, code, status)
     VALUES ($1, 'Repair Dairy A', $2, 'ACTIVE'), ($3, 'Repair Dairy B', $4, 'ACTIVE')
     ON CONFLICT (id) DO NOTHING;`,
    [dairyAId, dairyACode, dairyBId, dairyBCode]
  );

  await tenantDbManager.provisionTenantDatabase({
    dairyId: dairyAId,
    dairyCode: dairyACode,
    dairyName: 'Repair Dairy A',
  });
  await tenantDbManager.provisionTenantDatabase({
    dairyId: dairyBId,
    dairyCode: dairyBCode,
    dairyName: 'Repair Dairy B',
  });

  const tenantDbA = await tenantDbManager.getStrictTenantDb(dairyAId);
  const tenantDbB = await tenantDbManager.getStrictTenantDb(dairyBId);

  await tenantDbA.query(
    `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
     VALUES ($1, $2, 'C-MSR-A', 'Repair Center A', 'Road A', 'Village A', 'Sangli', 'Maharashtra', '416416', '+919822100001', 'ACTIVE')
     ON CONFLICT (id) DO NOTHING;`,
    [centerAId, dairyAId]
  );
  await tenantDbB.query(
    `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
     VALUES ($1, $2, 'C-MSR-B', 'Repair Center B', 'Road B', 'Village B', 'Kolhapur', 'Maharashtra', '416001', '+919822100002', 'ACTIVE')
     ON CONFLICT (id) DO NOTHING;`,
    [centerBId, dairyBId]
  );

  await tenantDbA.query(
    `INSERT INTO users (id, organization_id, username, full_name, phone_number, role, status)
     VALUES
       ($1, $2, 'msr_admin_a', 'Dairy Admin A', '+919822100010', 'DAIRY_ADMIN', 'ACTIVE'),
       ($3, $2, 'msr_farmer_a', 'Non-Staff Farmer', '+919822100011', 'FARMER_CUSTOMER', 'ACTIVE')
     ON CONFLICT (id) DO NOTHING;`,
    [adminAId, dairyAId, farmerUserAId]
  );
  await tenantDbB.query(
    `INSERT INTO users (id, organization_id, username, full_name, phone_number, role, status)
     VALUES ($1, $2, 'msr_admin_b', 'Dairy Admin B', '+919822100020', 'DAIRY_ADMIN', 'ACTIVE')
     ON CONFLICT (id) DO NOTHING;`,
    [adminBId, dairyBId]
  );

  // Seed adminB into controlDb for cross-tenant control-plane actor check, and dairyB + rogue wrong-org user inside tenantDbA for shared-schema cross-org row check
  const rogueWrongOrgUserId = crypto.randomUUID();
  await tenantDbA.query(
    `INSERT INTO organizations (id, name, code, status)
     VALUES ($1, 'Repair Dairy B Mirror', $2, 'ACTIVE')
     ON CONFLICT (id) DO NOTHING;`,
    [dairyBId, dairyBCode]
  );
  await tenantDbA.query(
    `INSERT INTO users (id, organization_id, username, full_name, phone_number, role, status)
     VALUES ($1, $2, 'rogue_wrong_org_user', 'Wrong Org Admin', '+919822100021', 'DAIRY_ADMIN', 'ACTIVE')
     ON CONFLICT (id) DO NOTHING;`,
    [rogueWrongOrgUserId, dairyBId]
  );

  await db.query(
    `INSERT INTO users (id, organization_id, username, full_name, phone_number, role, status)
     VALUES
       ($1, $2, 'msr_admin_a', 'Dairy Admin A', '+919822100010', 'DAIRY_ADMIN', 'ACTIVE'),
       ($3, $4, 'msr_admin_b', 'Dairy Admin B', '+919822100020', 'DAIRY_ADMIN', 'ACTIVE')
     ON CONFLICT (id) DO NOTHING;`,
    [adminAId, dairyAId, adminBId, dairyBId]
  );

  const customerRepo = new PostgresCustomerRepository();
  const membershipRepo = new PostgresCustomerMembershipRepository();

  const adminAToken = tokenService.signToken({
    userId: adminAId,
    organizationId: dairyAId,
    role: 'DAIRY_ADMIN',
    actorType: 'STAFF',
    fullName: 'Dairy Admin A',
  });

  async function issueGuestFarmerToken(phoneDigits) {
    const e164 = phoneDigits.startsWith('+') ? phoneDigits : `+91${phoneDigits}`;
    doveOtpService.resetCooldown(e164);
    const otpReq = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ mobileNumber: phoneDigits });
    assert.equal(otpReq.status, 200);
    const otpVerify = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ mobileNumber: phoneDigits, otp: otpReq.body.previewOtp });
    assert.equal(otpVerify.status, 200);
    assert.ok(otpVerify.body.accessToken);
    return otpVerify.body.accessToken;
  }

  // ===========================================================================
  // PHASE 2: BIOMETRIC INFERENCE SECURITY REGRESSIONS
  // ===========================================================================
  await suite.test('Phase 2.1: Missing ONNX model directory fails closed with 503 BIOMETRIC_MODEL_UNAVAILABLE', async () => {
    const missingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dfarm-missing-onnx-'));
    try {
      const svc = new BiometricInferenceService({ modelDirs: [missingDir] });
      const loaded = await svc.initialize();
      assert.equal(loaded, false);
      assert.equal(svc.isReady(), false);
      assert.equal(typeof svc.detectFacesFallback, 'undefined', 'Synthetic fallback method must be removed');
      assert.equal(typeof svc.extractEmbeddingFallback, 'undefined', 'Synthetic fallback method must be removed');

      const blankJpeg = await createSolidJpegBuffer(240, 240);
      await assert.rejects(
        () => svc.detectFacesFromBuffer(blankJpeg),
        (err) => err?.statusCode === 503 && err?.code === 'BIOMETRIC_MODEL_UNAVAILABLE'
      );
      await assert.rejects(
        () => svc.processImage(blankJpeg),
        (err) => err?.statusCode === 503 && err?.code === 'BIOMETRIC_MODEL_UNAVAILABLE'
      );
    } finally {
      fs.rmSync(missingDir, { recursive: true, force: true });
    }
  });

  await suite.test('Phase 2.2: Tampered/invalid ONNX checksum fails closed with 503 BIOMETRIC_MODEL_UNAVAILABLE', async () => {
    const modelDir = path.resolve(process.cwd(), 'services/backend/assets/models');
    assert.equal(fs.existsSync(path.join(modelDir, 'face_detection_yunet_2023mar.onnx')), true);
    assert.equal(fs.existsSync(path.join(modelDir, 'face_recognition_sface_2021dec_int8.onnx')), true);

    const svc = new BiometricInferenceService({
      modelDirs: [modelDir],
      expectedChecksums: {
        yunet: '0'.repeat(64),
        sface: EXPECTED_ONNX_CHECKSUMS.sface,
      },
    });

    const loaded = await svc.initialize();
    assert.equal(loaded, false);
    assert.equal(svc.isReady(), false);
    assert.match(svc.getLoadError() || '', /checksum mismatch/i);

    const blankJpeg = await createSolidJpegBuffer(240, 240);
    await assert.rejects(
      () => svc.processImage(blankJpeg),
      (err) => err?.statusCode === 503 && err?.code === 'BIOMETRIC_MODEL_UNAVAILABLE'
    );
  });

  await suite.test('Phase 2.3: Real ONNX model initialization, downscaling, invalid/no-face rejection & inference failure isolation', async () => {
    const modelDir = path.resolve(process.cwd(), 'services/backend/assets/models');
    const realSvc = new BiometricInferenceService({ modelDirs: [modelDir] });
    const ok = await realSvc.initialize();
    assert.equal(ok, true, `Real YuNet/SFace ONNX initialization must succeed (${realSvc.getLoadError() || 'no error'})`);
    assert.equal(realSvc.isReady(), true);

    // 1. Corrupt/invalid image rejected with 400 DomainValidationError
    await assert.rejects(
      () => realSvc.processImage(Buffer.from('definitely-not-a-valid-image-stream')),
      (err) => err instanceof DomainValidationError && err.statusCode === 400
    );

    // 2. Valid blank/non-face image (including >1024px safe downscale optimization) -> real YuNet returns 0 faces, NO synthetic fallback
    const blankJpeg = await createSolidJpegBuffer(320, 240);
    const largeBlankJpeg = await createSolidJpegBuffer(1280, 960);

    const blankResult = await realSvc.processImage(blankJpeg);
    assert.equal(blankResult.faceCount, 0);
    assert.deepEqual(blankResult.faces, []);
    assert.equal(blankResult.embedding, undefined, 'Zero faces must never produce a synthetic embedding');

    const largeResult = await realSvc.processImage(largeBlankJpeg);
    assert.equal(largeResult.faceCount, 0);
    assert.equal(largeResult.embedding, undefined);

    // 3. Direct SFace ONNX runtime execution check produces finite 128-D unit L2 vector
    const sfaceEmb = await realSvc.extractEmbedding(blankJpeg, {
      boundingBox: { x: 40, y: 40, width: 120, height: 120, confidence: 1 },
      landmarks: {
        rightEye: { x: 80, y: 80 },
        leftEye: { x: 120, y: 80 },
        noseTip: { x: 100, y: 105 },
        rightMouthCorner: { x: 85, y: 130 },
        leftMouthCorner: { x: 115, y: 130 },
      },
      confidence: 1,
    });
    assert.equal(sfaceEmb.length, 128);
    const l2Norm = Math.sqrt(sfaceEmb.reduce((acc, v) => acc + v * v, 0));
    assert.ok(Math.abs(l2Norm - 1.0) < 1e-4, `Expected unit L2 norm ~1.0, got ${l2Norm}`);

    // 4. Runtime inference failure inside YuNet fails closed with 503 BIOMETRIC_MODEL_UNAVAILABLE
    const origRun = realSvc.yunetSession.run.bind(realSvc.yunetSession);
    realSvc.yunetSession.run = async () => {
      throw new Error('Simulated ONNX tensor execution failure');
    };
    try {
      await assert.rejects(
        () => realSvc.processImage(blankJpeg),
        (err) => err?.statusCode === 503 && err?.code === 'BIOMETRIC_MODEL_UNAVAILABLE'
      );
    } finally {
      realSvc.yunetSession.run = origRun;
    }

    // 5. HTTP route /identity/face/detect-and-embed fails closed when model unavailable, and rejects invalid/no-face images
    const origInitialize = biometricInferenceService.initialize.bind(biometricInferenceService);
    const prevLoaded = biometricInferenceService.isLoaded;
    const prevYunet = biometricInferenceService.yunetSession;
    const prevSface = biometricInferenceService.sfaceSession;
    try {
      biometricInferenceService.isLoaded = false;
      biometricInferenceService.yunetSession = null;
      biometricInferenceService.sfaceSession = null;
      biometricInferenceService.initialize = async () => false;

      const unavailableRes = await request(app)
        .post('/api/v1/identity/face/detect-and-embed')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({ imageBase64: blankJpeg.toString('base64') });
      assert.equal(unavailableRes.status, 503);
      assert.equal(
        unavailableRes.body.code || unavailableRes.body.error?.code,
        'BIOMETRIC_MODEL_UNAVAILABLE'
      );
    } finally {
      biometricInferenceService.initialize = origInitialize;
      biometricInferenceService.isLoaded = prevLoaded;
      biometricInferenceService.yunetSession = prevYunet;
      biometricInferenceService.sfaceSession = prevSface;
    }

    const noFaceHttpRes = await request(app)
      .post('/api/v1/identity/face/detect-and-embed')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ imageBase64: blankJpeg.toString('base64') });
    assert.equal(noFaceHttpRes.body.faceCount, 0);
    assert.equal(noFaceHttpRes.body.embedding, undefined);
  });

  await suite.test('Phase 2.4: Biometric model outage during /customers/register prevents template enrollment (0 rows persisted)', async () => {
    const noModelDairyId = crypto.randomUUID();
    const noModelCenterId = crypto.randomUUID();
    const noModelCode = `DF-NM-${Date.now().toString().slice(-5)}`;
    const phone = `98${Math.floor(10000000 + Math.random() * 89999999)}`;

    await db.query(
      `INSERT INTO organizations (id, name, code, status) VALUES ($1, 'No Model Dairy', $2, 'ACTIVE');`,
      [noModelDairyId, noModelCode]
    );
    await tenantDbManager.provisionTenantDatabase({
      dairyId: noModelDairyId,
      dairyCode: noModelCode,
      dairyName: 'No Model Dairy',
    });
    const noModelDb = await tenantDbManager.getStrictTenantDb(noModelDairyId);
    await noModelDb.query(
      `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
       VALUES ($1, $2, 'C-NM-1', 'Center NM', 'Road', 'Village', 'Sangli', 'Maharashtra', '416416', '+919822100099', 'ACTIVE');`,
      [noModelCenterId, noModelDairyId]
    );
    await noModelDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, phone_number, role, status)
       VALUES ($1, $2, 'nm_admin', 'NM Admin', '+919822100199', 'DAIRY_ADMIN', 'ACTIVE');`,
      [crypto.randomUUID(), noModelDairyId]
    );
    // Remove active biometric model version so enrollment fails closed
    await noModelDb.query(`DELETE FROM face_model_versions;`);

    const guestToken = await issueGuestFarmerToken(phone);

    const regRes = await request(app)
      .post('/api/v1/customers/register')
      .set('Authorization', `Bearer ${guestToken}`)
      .send({
        fullName: 'Inference Fail Farmer',
        mobileNumber: phone,
        organizationId: noModelDairyId,
        centerId: noModelCenterId,
        village: 'Kavathe',
        categories: ['COW'],
        biometricConsent: true,
        faceTemplate: {
          modelVersion: 'sface_int8_2021dec',
          embedding: Array.from({ length: 128 }, (_, i) => (i === 0 ? 1 : 0)),
        },
      });

    assert.equal(regRes.status, 201);
    assert.equal(regRes.body.partialSuccess, true);
    assert.equal(regRes.body.biometricEnrolled, false);
    assert.equal(regRes.body.code, 'BIOMETRIC_ENROLLMENT_PARTIAL_FAILURE');

    const enrolledCount = await noModelDb.query(
      `SELECT COUNT(*) AS cnt FROM face_enrollments WHERE customer_id = $1;`,
      [regRes.body.customerUuid]
    );
    assert.equal(Number(enrolledCount.rows[0].cnt), 0, 'No biometric template may be enrolled when inference/model fails');
  });

  // ===========================================================================
  // PHASE 3: TENANT-SAFE REPOSITORY REGRESSIONS
  // ===========================================================================
  await suite.test('Phase 3.1: Same-org authorized admin saves encrypted + masked bank fields & attributes category FK', async () => {
    const custId = crypto.randomUUID();
    const customer = new Customer({
      id: custId,
      organizationId: dairyAId,
      centerId: centerAId,
      farmerCode: `F-MSR-${custId.slice(0, 4)}`,
      fullName: 'Suresh Patil',
      mobileNumber: `+9198${Math.floor(10000000 + Math.random() * 89999999)}`,
      status: 'INACTIVE',
      registrationStatus: 'PENDING_APPROVAL',
      permittedCategories: ['COW', 'BUFFALO'],
      village: 'Shirgaon',
      bankDetails: {
        bankName: 'Bank of Maharashtra',
        accountNumber: '123456789012',
        ifscCode: 'MAHB0000123',
        accountHolderName: 'Suresh Patil',
      },
    });

    await customerRepo.save(customer, { authorizedBy: adminAId });

    const rawRow = await tenantDbA.query(
      `SELECT bank_account_number, bank_account_mask FROM customers WHERE id = $1;`,
      [custId]
    );
    assert.equal(rawRow.rows.length, 1);
    assert.equal(isEncryptedBankAccountEnvelope(rawRow.rows[0].bank_account_number), true);
    assert.equal(rawRow.rows[0].bank_account_number.includes('123456789012'), false);
    assert.equal(rawRow.rows[0].bank_account_mask, 'XXXX-XXXX-9012');

    const catRows = await tenantDbA.query(
      `SELECT milk_category, authorized_by FROM customer_milk_categories WHERE customer_id = $1 ORDER BY milk_category;`,
      [custId]
    );
    assert.equal(catRows.rows.length, 2);
    assert.equal(catRows.rows[0].authorized_by, adminAId);
    assert.equal(catRows.rows[1].authorized_by, adminAId);

    const hydrated = await customerRepo.findById(custId, dairyAId);
    assert.ok(hydrated);
    assert.equal(hydrated.bankDetails?.accountNumberMask, 'XXXX-XXXX-9012');
    assert.deepEqual(hydrated.permittedCategories.sort(), ['BUFFALO', 'COW']);
  });

  await suite.test('Phase 3.2: Wrong-org admin, unknown actor, and non-staff role fail closed and roll back transaction', async () => {
    const mkCustomer = (suffix) =>
      new Customer({
        id: crypto.randomUUID(),
        organizationId: dairyAId,
        centerId: centerAId,
        farmerCode: `F-RB-${suffix}`,
        fullName: `Rollback Farmer ${suffix}`,
        mobileNumber: `+9197${Math.floor(10000000 + Math.random() * 89999999)}`,
        status: 'INACTIVE',
        registrationStatus: 'PENDING_APPROVAL',
        permittedCategories: ['COW'],
      });

    // Wrong-org admin in same schema (organization_id = dairyBId) attempting Dairy A write -> ForbiddenTenantError
    const cWrongOrg = mkCustomer('WO1');
    await assert.rejects(
      () => customerRepo.save(cWrongOrg, { authorizedBy: rogueWrongOrgUserId }),
      (err) => err instanceof ForbiddenTenantError && err.statusCode === 403
    );
    const checkWrongOrg = await tenantDbA.query(`SELECT id FROM customers WHERE id = $1;`, [cWrongOrg.id]);
    assert.equal(checkWrongOrg.rows.length, 0, 'Wrong-org actor rejection must roll back customer insert');

    // Physically isolated Dairy B admin not present in Dairy A tenant DB -> ForbiddenError ACTOR_NOT_FOUND
    const cIsolatedOrg = mkCustomer('WO2');
    await assert.rejects(
      () => customerRepo.save(cIsolatedOrg, { authorizedBy: adminBId }),
      (err) => err instanceof ForbiddenError && err.code === 'ACTOR_NOT_FOUND'
    );

    // Unknown user UUID
    const cUnknown = mkCustomer('UN1');
    await assert.rejects(
      () => customerRepo.save(cUnknown, { authorizedBy: crypto.randomUUID() }),
      (err) => err instanceof ForbiddenError && err.code === 'ACTOR_NOT_FOUND'
    );
    const checkUnknown = await tenantDbA.query(`SELECT id FROM customers WHERE id = $1;`, [cUnknown.id]);
    assert.equal(checkUnknown.rows.length, 0, 'Unknown actor rejection must roll back customer insert');

    // Non-staff user role (FARMER_CUSTOMER)
    const cFarmerRole = mkCustomer('FR1');
    await assert.rejects(
      () => customerRepo.save(cFarmerRole, { authorizedBy: farmerUserAId }),
      (err) => err instanceof ForbiddenError && err.code === 'INSUFFICIENT_ACTOR_ROLE'
    );
    const checkFarmerRole = await tenantDbA.query(`SELECT id FROM customers WHERE id = $1;`, [cFarmerRole.id]);
    assert.equal(checkFarmerRole.rows.length, 0, 'Non-staff actor rejection must roll back customer insert');
  });

  await suite.test('Phase 3.3: Invalid FK reference rolls back transaction & empty tenant never fabricates 0099 admin', async () => {
    // 1. Invalid FK on customer_milk_categories triggers full transaction rollback
    const rollbackCust = new Customer({
      id: crypto.randomUUID(),
      organizationId: dairyAId,
      centerId: centerAId,
      farmerCode: 'F-FK-ROLL1',
      fullName: 'FK Rollback Farmer',
      mobileNumber: `+9196${Math.floor(10000000 + Math.random() * 89999999)}`,
      status: 'INACTIVE',
      registrationStatus: 'PENDING_APPROVAL',
      permittedCategories: ['INVALID_FK_CATEGORY'],
      village: 'Rollback Village',
    });

    await assert.rejects(() => customerRepo.save(rollbackCust, { authorizedBy: adminAId }));
    const persistedAfterFkFail = await tenantDbA.query(`SELECT id FROM customers WHERE id = $1;`, [rollbackCust.id]);
    assert.equal(persistedAfterFkFail.rows.length, 0, 'Invalid FK must roll back customers row atomically');

    // 2. Empty tenant users table must NEVER fabricate 00000000-...-0099 or query Dairy B admin
    const emptyOrgId = crypto.randomUUID();
    const emptyCenterId = crypto.randomUUID();
    const emptyCode = `DF-EMP-${Date.now().toString().slice(-5)}`;
    await db.query(`INSERT INTO organizations (id, name, code, status) VALUES ($1, 'Empty Staff Dairy', $2, 'ACTIVE');`, [emptyOrgId, emptyCode]);
    await tenantDbManager.provisionTenantDatabase({ dairyId: emptyOrgId, dairyCode: emptyCode, dairyName: 'Empty Staff Dairy' });
    const emptyTenantDb = await tenantDbManager.getStrictTenantDb(emptyOrgId);
    await emptyTenantDb.query(
      `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
       VALUES ($1, $2, 'C-EMP', 'Empty Center', 'Road', 'Village', 'Sangli', 'Maharashtra', '416416', '+919800112233', 'ACTIVE');`,
      [emptyCenterId, emptyOrgId]
    );

    const selfRegCust = new Customer({
      id: crypto.randomUUID(),
      organizationId: emptyOrgId,
      centerId: emptyCenterId,
      farmerCode: 'F-EMP-001',
      fullName: 'Self Registered Farmer',
      mobileNumber: `+9195${Math.floor(10000000 + Math.random() * 89999999)}`,
      status: 'INACTIVE',
      registrationStatus: 'PENDING_APPROVAL',
      permittedCategories: ['COW'],
    });
    await customerRepo.save(selfRegCust);

    const fabricatedCheck = await emptyTenantDb.query(
      `SELECT id FROM users WHERE id = '00000000-0000-0000-0000-000000000099' OR username = 'system_dairy_admin';`
    );
    assert.equal(fabricatedCheck.rows.length, 0, 'Repository must NEVER seed fake admin user 00000000-...-0099');

    // 3. Invalid customer membership during updateFaceEnrollment (Dairy A customer passed with Dairy B org context)
    await assert.rejects(
      () =>
        customerRepo.updateFaceEnrollment(
          selfRegCust.id,
          'sface_int8_2021dec',
          JSON.stringify({ encryptedData: 'AA==', iv: 'AA==', authTag: 'AA==' }),
          dairyBId
        ),
      (err) => err?.code === 'CUSTOMER_NOT_FOUND_FOR_BIOMETRICS'
    );
  });

  // ===========================================================================
  // PHASE 4: DIRECTORY USE CASE CROSS-TENANT, ACTOR & IDEMPOTENCY REGRESSIONS
  // ===========================================================================
  await suite.test('Phase 4.1: Directory use-cases enforce org validation, actor membership, cross-tenant isolation & lifecycle', async () => {
    const regUseCase = new RegisterCustomerUseCase(customerRepo, membershipRepo);
    const approveUseCase = new ApproveCustomerRegistrationUseCase(customerRepo, membershipRepo);
    const rejectUseCase = new RejectCustomerRegistrationUseCase(customerRepo, membershipRepo);
    const suspendUseCase = new SuspendCustomerUseCase(customerRepo, membershipRepo);
    const reactivateUseCase = new ReactivateCustomerUseCase(customerRepo, membershipRepo);
    const getByIdUseCase = new GetCustomerByIdUseCase(customerRepo);

    // Invalid organizationId
    await assert.rejects(
      () =>
        regUseCase.execute({
          fullName: 'Bad Org',
          mobileNumber: '9822334455',
          organizationId: 'not-a-uuid',
          centerId: centerAId,
        }),
      (err) => err instanceof DomainValidationError && err.code === 'MISSING_ORGANIZATION_ID'
    );

    const phone = `94${Math.floor(10000000 + Math.random() * 89999999)}`;
    const registered = await regUseCase.execute({
      fullName: 'Lifecycle Farmer',
      mobileNumber: phone,
      organizationId: dairyAId,
      centerId: centerAId,
      village: 'Shirgaon',
      categories: ['COW'],
    });

    // Cross-dairy access blocked
    await assert.rejects(
      () => getByIdUseCase.execute(registered.id, dairyBId),
      (err) => err instanceof CustomerNotFoundError
    );

    // Wrong-org admin, unknown actor, and non-staff actor rejected across all lifecycle use-cases without mutating state
    await assert.rejects(
      () => approveUseCase.execute(registered.id, 'Rogue Admin', undefined, dairyAId, adminBId),
      (err) => err instanceof ForbiddenTenantError
    );
    await assert.rejects(
      () => rejectUseCase.execute(registered.id, 'Invalid papers provided', 'Unknown', dairyAId, crypto.randomUUID()),
      (err) => err instanceof ForbiddenError && err.code === 'ACTOR_NOT_FOUND'
    );
    await assert.rejects(
      () => approveUseCase.execute(registered.id, 'Farmer Spoof', undefined, dairyAId, farmerUserAId),
      (err) => err instanceof ForbiddenError && err.code === 'INSUFFICIENT_ACTOR_ROLE'
    );

    const stillPending = await getByIdUseCase.execute(registered.id, dairyAId);
    assert.equal(stillPending.registrationStatus, 'PENDING_APPROVAL');
    assert.equal(stillPending.status, 'INACTIVE');

    // Authorized same-org admin approves -> suspends -> reactivates
    const approved = await approveUseCase.execute(registered.id, 'Dairy Admin A', 'F-LIFE-01', dairyAId, adminAId);
    assert.equal(approved.registrationStatus, 'APPROVED');
    assert.equal(approved.status, 'ACTIVE');

    await assert.rejects(
      () => suspendUseCase.execute(registered.id, 'Wrong org attempt', 'Admin B', dairyAId, adminBId),
      (err) => err instanceof ForbiddenTenantError
    );

    const suspended = await suspendUseCase.execute(registered.id, 'Quality audit hold', 'Dairy Admin A', dairyAId, adminAId);
    assert.equal(suspended.status, 'SUSPENDED');

    await assert.rejects(
      () => reactivateUseCase.execute(registered.id, 'Wrong org attempt', dairyAId, adminBId),
      (err) => err instanceof ForbiddenTenantError
    );

    const reactivated = await reactivateUseCase.execute(registered.id, 'Dairy Admin A', dairyAId, adminAId);
    assert.equal(reactivated.status, 'ACTIVE');

    const histRows = await tenantDbA.query(
      `SELECT changed_by, new_status FROM customer_status_history WHERE customer_id = $1 ORDER BY changed_at ASC;`,
      [registered.id]
    );
    assert.equal(histRows.rows.length, 3);
    assert.ok(histRows.rows.every((r) => r.changed_by === adminAId));
  });

  await suite.test('Phase 4.2: /customers/register X-Idempotency-Key deduplicates timeout retries without duplicate registrations or face templates', async () => {
    const mobile = `93${Math.floor(10000000 + Math.random() * 89999999)}`;
    const idemKey = `REG-TEST-${crypto.randomUUID()}`;
    const emb = Array.from({ length: 128 }, (_, i) => (i === 0 ? 1 : 0));
    const guestToken = await issueGuestFarmerToken(mobile);

    const firstRes = await request(app)
      .post('/api/v1/customers/register')
      .set('Authorization', `Bearer ${guestToken}`)
      .set('X-Idempotency-Key', idemKey)
      .send({
        fullName: 'Idempotent Retry Farmer',
        mobileNumber: mobile,
        organizationId: dairyAId,
        centerId: centerAId,
        village: 'Shirgaon',
        categories: ['COW'],
        biometricConsent: true,
        faceTemplate: {
          modelVersion: 'sface_int8_2021dec',
          embedding: emb,
        },
      });
    assert.equal(firstRes.status, 201);
    const customerUuid = firstRes.body.customerUuid;
    assert.ok(customerUuid);

    const replayRes = await request(app)
      .post('/api/v1/customers/register')
      .set('Authorization', `Bearer ${guestToken}`)
      .set('X-Idempotency-Key', idemKey)
      .send({
        fullName: 'Idempotent Retry Farmer',
        mobileNumber: mobile,
        organizationId: dairyAId,
        centerId: centerAId,
        village: 'Shirgaon',
        categories: ['COW'],
        biometricConsent: true,
        faceTemplate: {
          modelVersion: 'sface_int8_2021dec',
          embedding: emb,
        },
      });
    assert.equal(replayRes.status, 201);
    assert.equal(replayRes.body.customerUuid, customerUuid);
    assert.equal(replayRes.body.idempotentReplay, true);

    const custCount = await tenantDbA.query(
      `SELECT COUNT(*) AS cnt FROM customers WHERE normalized_mobile_number = $1;`,
      [`+91${mobile}`]
    );
    assert.equal(Number(custCount.rows[0].cnt), 1, 'Idempotent replay must create at most 1 customer record');

    const bioCount = await tenantDbA.query(
      `SELECT COUNT(*) AS cnt FROM face_enrollments WHERE customer_id = $1;`,
      [customerUuid]
    );
    assert.equal(Number(bioCount.rows[0].cnt), 1, 'Idempotent replay must not insert duplicate or superseded face_enrollments rows');
  });
});
