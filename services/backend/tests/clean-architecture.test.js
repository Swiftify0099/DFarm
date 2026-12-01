import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

// Ensure strict isolated test mode BEFORE importing env/app/db (prevents live SMS/prod DB & enables test-only previewOtp)
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:59999/offline_test';
process.env.CENTRAL_DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:59999/offline_test';
process.env.DATABASE_PROVISIONER_URL = 'postgresql://postgres:postgres@127.0.0.1:59999/offline_test';
process.env.DIRECT_URL = 'postgresql://postgres:postgres@127.0.0.1:59999/offline_test';
process.env.SUPABASE_URL = 'http://127.0.0.1:59998';
process.env.SUPABASE_ANON_KEY = 'placeholder_supabase_anon_key_for_test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'placeholder_supabase_service_role_key_for_test';
process.env.TENANT_POOL_CONNECTION_TIMEOUT_MS = '500';

const { createApp } = await import('../dist/app.js');
const {
  Money,
  FatPercentage,
  SnfPercentage,
  MilkWeight,
  RfidUid,
  PhoneNumber,
} = await import('../dist/domain/value-objects/index.js');
const {
  CustomerSuspendedError,
  CategoryNotAuthorizedError,
  DomainValidationError,
} = await import('../dist/domain/errors/index.js');
const { RateChart } = await import('../dist/domain/entities/RateChart.js');
const { CustomerLedgerAccount } = await import('../dist/domain/entities/CustomerLedgerAccount.js');
const { Customer } = await import('../dist/domain/entities/Customer.js');
const { Aes256GcmBiometricEncryptor } = await import('../dist/infrastructure/security/Aes256GcmBiometricEncryptor.js');
const { HmacJwtTokenService } = await import('../dist/infrastructure/security/HmacJwtTokenService.js');
const { MemoryOrDevOtpService } = await import('../dist/infrastructure/otp/MemoryOrDevOtpService.js');
const { DoveOtpService } = await import('../dist/infrastructure/otp/DoveOtpService.js');
const { serializeOtpResponse } = await import('../dist/presentation/routes/auth.routes.js');
const { db } = await import('../dist/infrastructure/database/PostgresPool.js');
const { tenantDbManager } = await import('../dist/infrastructure/database/TenantDatabaseManager.js');

test('DFarm Clean Architecture Implementation Test Suite', async (t) => {
  const app = createApp();
  t.after(async () => {
    await tenantDbManager.closeAllPools().catch(() => {});
    await db.close();
  });

  await t.test('1. Domain Value Objects Validation', () => {
    // Money Half-Even Banker's Rounding
    const m1 = new Money(10.255);
    assert.strictEqual(m1.value, 10.26);

    const m2 = new Money(10.245);
    assert.strictEqual(m2.value, 10.25);

    // Negative money throws
    assert.throws(() => new Money(-5), Error);

    // FatPercentage
    const cowFat = new FatPercentage(3.8, 'COW');
    assert.strictEqual(cowFat.value, 3.8);
    // Cow fat out of bounds
    assert.throws(() => new FatPercentage(1.0, 'COW'), DomainValidationError);
    assert.throws(() => new FatPercentage(11.0, 'COW'), DomainValidationError);

    // SnfPercentage
    const cowSnf = new SnfPercentage(8.5, 'COW');
    assert.strictEqual(cowSnf.value, 8.5);
    assert.throws(() => new SnfPercentage(4.0, 'COW'), DomainValidationError);

    // MilkWeight
    const weight = new MilkWeight(12.5);
    assert.strictEqual(weight.value, 12.5);
    assert.throws(() => new MilkWeight(0), DomainValidationError);
    assert.throws(() => new MilkWeight(505), DomainValidationError);

    // RfidUid
    const rfid = new RfidUid('1a2b3c4d');
    assert.strictEqual(rfid.value, '1A2B3C4D');
    assert.throws(() => new RfidUid('invalid!'), DomainValidationError);

    // PhoneNumber
    const phone = new PhoneNumber('9876543210');
    assert.strictEqual(phone.e164, '+919876543210');
    assert.throws(() => new PhoneNumber('123'), DomainValidationError);
  });

  await t.test('2. Biometric Encryption Engine (128-dim OpenCV SFace INT8)', () => {
    const encryptor = new Aes256GcmBiometricEncryptor();
    const customerId = 'cust-test-128';
    const modelVersionId = 'sface_int8_2021dec';

    // Create 128-dim pseudo vector
    const embedding = Array.from({ length: 128 }, (_, i) => Math.sin(i));

    // Must encrypt 128-dim vector cleanly
    const encrypted = encryptor.encrypt128DimEmbedding(embedding, customerId, modelVersionId);
    assert.ok(encrypted.encryptedData);
    assert.ok(encrypted.iv);
    assert.ok(encrypted.authTag);
    assert.strictEqual(encrypted.keyReference, 'key-sface128-v1');

    // Reject non-128 vectors (e.g. legacy 512)
    const invalidVector512 = Array.from({ length: 512 }, () => 0.1);
    assert.throws(
      () => encryptor.encrypt128DimEmbedding(invalidVector512, customerId, modelVersionId),
      /Embedding vector length must be 128/
    );

    // Decrypt and verify exact Float32 precision
    const decrypted = encryptor.decrypt128DimEmbedding(
      encrypted.encryptedData,
      encrypted.iv,
      encrypted.authTag,
      customerId,
      modelVersionId
    );

    assert.strictEqual(decrypted.length, 128);
    for (let i = 0; i < 128; i++) {
      assert.ok(Math.abs(decrypted[i] - embedding[i]) < 0.0001);
    }

    // Tampering with AAD customerId or modelVersionId must fail authentication tag
    assert.throws(
      () =>
        encryptor.decrypt128DimEmbedding(
          encrypted.encryptedData,
          encrypted.iv,
          encrypted.authTag,
          'wrong-customer-id',
          modelVersionId
        ),
      /Biometric decryption failed/
    );
  });

  await t.test('3. HMAC-SHA256 JWT Service (Zero Backdoors)', () => {
    const tokenService = new HmacJwtTokenService('super-secret-test-key-32-chars-long');

    const token = tokenService.signToken({
      userId: 'user-op-1',
      organizationId: 'org-1',
      centerId: 'center-1',
      role: 'COLLECTION_OPERATOR',
      actorType: 'STAFF',
    });

    const claims = tokenService.verifyToken(token);
    assert.strictEqual(claims.userId, 'user-op-1');
    assert.strictEqual(claims.role, 'COLLECTION_OPERATOR');
    assert.strictEqual(claims.actorType, 'STAFF');

    // Reject mock tokens or UUID bypasses
    assert.throws(
      () => tokenService.verifyToken('00000000-0000-0000-0000-000000000000'),
      /Malformed JWT token structure/
    );

    // Reject tampered tokens
    const tampered = token.slice(0, -5) + 'xxxxx';
    assert.throws(() => tokenService.verifyToken(tampered), /Invalid token signature/);
  });

  await t.test('4. Rate Engine Calculation (Grid + Formula Fallback)', () => {
    const rateChart = new RateChart({
      id: 'rc-1',
      organizationId: 'org-1',
      name: 'Cow Rate Chart',
      milkCategory: 'COW',
      pricingType: 'GRID',
      version: 1,
      versionId: 'rcv-1',
      baseRatePerLiter: 38.0,
      baseFat: 3.5,
      baseSnf: 8.5,
      fatFactor: 4.2,
      snfFactor: 3.5,
      cells: [
        { fat: 4.0, snf: 8.5, ratePerLiter: 40.1 },
      ],
      isActive: true,
      effectiveFrom: new Date().toISOString(),
    });

    // 1. Exact grid match
    const exact = rateChart.calculateRate(4.0, 8.5);
    assert.strictEqual(exact.rule, 'EXACT_GRID_CELL');
    assert.strictEqual(exact.ratePerLiter, 40.1);
    assert.strictEqual(exact.totalForVolume(10), 401.0);

    // 2. Fallback formula
    const fallback = rateChart.calculateRate(3.5, 8.5);
    assert.strictEqual(fallback.rule, 'TWO_AXIS_FORMULA_FALLBACK');
    assert.strictEqual(fallback.ratePerLiter, 38.0);
    assert.strictEqual(fallback.totalForVolume(10), 380.0);
  });

  await t.test('5. Customer Ledger Account Double-Entry Ledger', () => {
    const account = new CustomerLedgerAccount({
      id: 'ledger-acc-1',
      customerId: 'cust-1',
      organizationId: 'org-1',
      currentBalance: 500.0,
      totalMilkEarnings: 2000.0,
      totalDeductions: 1500.0,
      lastUpdated: new Date().toISOString(),
    });

    // Post milk credit of ₹350
    const creditEntry = account.postCredit(350.0, 'Morning Milk Intake 10L', 'txn-101');
    assert.strictEqual(account.currentBalance, 850.0);
    assert.strictEqual(account.totalMilkEarnings, 2350.0);
    assert.strictEqual(creditEntry.creditAmount, 350.0);
    assert.strictEqual(creditEntry.runningBalance, 850.0);

    // Post feed deduction debit of ₹200
    const debitEntry = account.postDebit(200.0, 'FEED_DEBIT', 'Cattle Feed 50kg bag', 'feed-501');
    assert.strictEqual(account.currentBalance, 650.0);
    assert.strictEqual(account.totalDeductions, 1700.0);
    assert.strictEqual(debitEntry.debitAmount, 200.0);
    assert.strictEqual(debitEntry.runningBalance, 650.0);
  });

  await t.test('6. Customer Entity Domain Invariants', () => {
    const customer = new Customer({
      id: 'cust-1',
      organizationId: 'org-1',
      centerId: 'center-1',
      farmerCode: 'F-101',
      fullName: 'Ramesh Patil',
      mobileNumber: '+919876543210',
      status: 'ACTIVE',
      registrationStatus: 'APPROVED',
      permittedCategories: ['COW'],
    });

    // Allowed delivery
    assert.doesNotThrow(() => customer.validateCanDeliver('COW'));

    // Category not authorized
    assert.throws(() => customer.validateCanDeliver('BUFFALO'), CategoryNotAuthorizedError);

    // Suspended customer
    const suspended = new Customer({
      id: 'cust-2',
      organizationId: 'org-1',
      centerId: 'center-1',
      farmerCode: 'F-102',
      fullName: 'Suresh More',
      mobileNumber: '+919876543211',
      status: 'SUSPENDED',
      registrationStatus: 'APPROVED',
      permittedCategories: ['COW', 'BUFFALO'],
    });
    assert.throws(() => suspended.validateCanDeliver('COW'), CustomerSuspendedError);
  });

  await t.test('7. OTP Service Workflow', async () => {
    const otpService = new MemoryOrDevOtpService();
    const phone = '+919822334455';

    // Send OTP
    const sendRes = await otpService.sendOtp(phone, 'OPERATOR_LOGIN');
    assert.strictEqual(sendRes.success, true);
    assert.ok(sendRes.previewOtp);

    // Resend within 30s throws cooldown error
    await assert.rejects(
      async () => otpService.sendOtp(phone, 'OPERATOR_LOGIN'),
      DomainValidationError
    );

    // Verify OTP with wrong code
    const wrong = await otpService.verifyOtp(phone, '000000', 'OPERATOR_LOGIN');
    assert.strictEqual(wrong, false);

    // Verify OTP with correct code
    const correct = await otpService.verifyOtp(phone, sendRes.previewOtp, 'OPERATOR_LOGIN');
    assert.strictEqual(correct, true);

    // Replay verified OTP fails (single use)
    const replay = await otpService.verifyOtp(phone, sendRes.previewOtp, 'OPERATOR_LOGIN');
    assert.strictEqual(replay, false);

    // Production contract: previewOtp must NEVER be serialized or permitted when NODE_ENV === 'production'
    const prevNodeEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      assert.strictEqual(DoveOtpService.isStrictTestMode(), false);
      const prodSerialized = serializeOtpResponse({
        success: true,
        message: 'Verification code sent',
        previewOtp: '123456',
      });
      assert.strictEqual('previewOtp' in prodSerialized, false);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }
  });

  await t.test('8. HTTP Endpoints Contract Verification', async () => {
    const testDairyId = '00000000-0000-0000-0000-000000000010';
    const testCenterId = '00000000-0000-0000-0000-000000000011';
    const testOpId = '00000000-0000-0000-0000-000000000012';
    const testDeviceId = '00000000-0000-0000-0000-000000000015';

    const seedCA = async (targetDb) => {
      await targetDb.query(
        `INSERT INTO organizations (id, name, code, status, latitude, longitude)
         VALUES ($1, 'DFarm Cooperative', 'DF-CA-01', 'ACTIVE', 16.6644, 74.2588)
         ON CONFLICT (id) DO NOTHING;`,
        [testDairyId]
      );
      await targetDb.query(
        `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
         VALUES ($1, $2, 'C-01', 'Tasgaon Center', 'Main Road', 'Tasgaon', 'Sangli', 'Maharashtra', '416312', '+919822114477', 'ACTIVE')
         ON CONFLICT (id) DO NOTHING;`,
        [testCenterId, testDairyId]
      );
      await targetDb.query(
        `INSERT INTO users (id, organization_id, username, phone_number, full_name, role, user_role, status)
         VALUES ($1, $2, 'op_ca_01', '+919822114499', 'Test Operator', 'COLLECTION_OPERATOR', 'COLLECTION_OPERATOR', 'ACTIVE')
         ON CONFLICT (id) DO NOTHING;`,
        [testOpId, testDairyId]
      );
      await targetDb.query(
        `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary)
         VALUES ('00000000-0000-0000-0000-000000000014', $1, $2, TRUE)
         ON CONFLICT (user_id, center_id) DO NOTHING;`,
        [testOpId, testCenterId]
      );
      await targetDb.query(
        `INSERT INTO devices (id, organization_id, center_id, device_identifier, device_type, status, last_seen_at)
         VALUES ($1, $2, $3, 'KIOSK_MAIN', 'COUNTER_TERMINAL', 'ACTIVE', NOW())
         ON CONFLICT (id) DO NOTHING;`,
        [testDeviceId, testDairyId, testCenterId]
      );
    };

    await seedCA(db);
    await db.query(
      `INSERT INTO dairy_database_mappings (
         id, dairy_id, dairy_code, database_name, resource_type, schema_version, provisioning_status, provisioned_at, last_verified_at
       ) VALUES (
         '00000000-0000-0000-0000-000000000019', $1, 'DF-CA-01', 'dfarm_mem_ca_01', 'ISOLATED_TEST_INSTANCE', 'v1.0.0', 'ACTIVE', NOW(), NOW()
       ) ON CONFLICT (dairy_id) DO UPDATE SET provisioning_status = 'ACTIVE';`,
      [testDairyId]
    );
    const tenantDb = await tenantDbManager.getStrictTenantDb(testDairyId);
    await seedCA(tenantDb);

    // A. Operator Request OTP
    const reqOtpRes = await request(app)
      .post('/api/v1/auth/operator/otp/request')
      .send({ mobileNumber: '9822114499' });
    assert.strictEqual(reqOtpRes.status, 200);
    assert.strictEqual(reqOtpRes.body.success, true);
    const otp = reqOtpRes.body.previewOtp;
    assert.ok(otp);

    // B. Operator Verify OTP
    const verifyRes = await request(app)
      .post('/api/v1/auth/operator/otp/verify')
      .send({ mobileNumber: '9822114499', otp });
    assert.strictEqual(verifyRes.status, 200);
    assert.ok(verifyRes.body.token);
    const operatorToken = verifyRes.body.token;

    // C. Open & Fetch Active Shift Session
    const today = new Date().toISOString().split('T')[0];
    const hour = new Date().getHours();
    const expectedShift = hour >= 4 && hour < 15 ? 'MORNING' : 'EVENING';
    const openRes = await request(app)
      .post('/api/v1/collections/sessions/open')
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({
        centerId: testCenterId,
        organizationId: testDairyId,
        shift: expectedShift,
        businessDate: today,
        deviceId: 'KIOSK_MAIN',
        operatorName: 'Test Operator',
      });
    assert.ok(openRes.status === 200 || openRes.status === 201);

    const sessionRes = await request(app)
      .get(`/api/v1/collections/sessions/active?centerId=${testCenterId}&deviceId=KIOSK_MAIN`)
      .set('Authorization', `Bearer ${operatorToken}`);
    assert.strictEqual(sessionRes.status, 200);
    assert.strictEqual(sessionRes.body.success, true);
    assert.ok(sessionRes.body.data.sessionCode);
    assert.strictEqual(sessionRes.body.data.status, 'OPEN');

    // D. Customer Request & Verify OTP -> Guest Registration Token
    const custOtpRes = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ mobileNumber: '9823001122' });
    assert.strictEqual(custOtpRes.status, 200);
    assert.strictEqual(custOtpRes.body.success, true);
    const custVerifyRes = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ mobileNumber: '9823001122', otp: custOtpRes.body.previewOtp });
    assert.strictEqual(custVerifyRes.status, 200);
    const guestRegToken = custVerifyRes.body.accessToken;
    assert.ok(guestRegToken);

    // E. Device Telemetry (real DB heartbeat state)
    const telemetryRes = await request(app)
      .get('/api/v1/devices/telemetry?deviceId=KIOSK_MAIN')
      .set('Authorization', `Bearer ${operatorToken}`);
    assert.strictEqual(telemetryRes.status, 200);
    assert.strictEqual(telemetryRes.body.success, true);
    assert.strictEqual(telemetryRes.body.data.status, 'ONLINE');

    // F. Dairies Nearby
    const dairiesRes = await request(app).get('/api/v1/dairies/nearby');
    assert.strictEqual(dairiesRes.status, 200);
    assert.strictEqual(dairiesRes.body.success, true);

    // G. Customer Self-Registration with Face Biometrics (using verified OTP registration token)
    const dummyEmbedding = Array.from({ length: 128 }, (_, i) => Math.sin(i * 0.1));
    const regRes = await request(app)
      .post('/api/v1/customers/register')
      .set('Authorization', `Bearer ${guestRegToken}`)
      .send({
        selectedDairyId: testDairyId,
        fullName: 'Dattatraya Shinde',
        village: 'Gokul Shirgaon',
        mobileNumber: '9823001122',
        milkSupplyType: 'COW',
        biometricConsent: true,
        faceTemplate: {
          modelVersion: 'sface_int8_2021dec',
          embedding: dummyEmbedding,
          confidence: 0.96,
        },
      });
    assert.strictEqual(regRes.status, 201);
    assert.strictEqual(regRes.body.success, true);
    assert.ok(regRes.body.customerUuid);
    const customerId = regRes.body.customerUuid;

    // H. Registration Status Polling
    const statusRes = await request(app)
      .get(`/api/v1/customers/${customerId}/status`)
      .set('Authorization', `Bearer ${operatorToken}`);
    assert.strictEqual(statusRes.status, 200);
    assert.strictEqual(statusRes.body.data?.registrationStatus ?? statusRes.body.status, 'PENDING_APPROVAL');

    // I. Customer Retry / Resubmission (Idempotent update without 400)
    const retryRes = await request(app)
      .post('/api/v1/customers/register')
      .set('Authorization', `Bearer ${guestRegToken}`)
      .send({
        selectedDairyId: testDairyId,
        fullName: 'Dattatraya B. Shinde',
        village: 'Gokul Shirgaon',
        mobileNumber: '9823001122',
        milkSupplyType: 'COW',
        biometricConsent: true,
        faceTemplate: {
          modelVersion: 'sface_int8_2021dec',
          embedding: dummyEmbedding,
          confidence: 0.98,
        },
      });
    assert.strictEqual(retryRes.status, 201);
    assert.strictEqual(retryRes.body.success, true);
    assert.strictEqual(retryRes.body.customerUuid, customerId);
  });
});
