/**
 * Post-Push Hardening Focused Regression Suite:
 * Closes directly observed coverage gaps across:
 * 1. Mounted customer biometric routes (/face-enroll, /face-status, /face-revoke) &
 *    PUT /api/v1/customers/:id/biometrics/update routing to strict tenant DBs +
 *    customer self vs cross-customer (403) + staff/DAIRY_ADMIN/cross-org RBAC.
 * 2. POST /api/v1/collections/transactions/:id/adjust (positive/negative integer paise diff,
 *    collection_adjustments audit row, double-entry ledger, idempotency replay,
 *    terminal REVERSED guard, cross-dairy 403, SUPER_ADMIN actor projection).
 * 3. POST /api/v1/bills/generate, POST /api/v1/payments, GET /api/v1/reports/{collections,ledger}
 *    (integer paise math, REVERSED exclusion, feed/advance/deduction/payout subtraction,
 *     negative closing balance clamping, duplicate 409, payment idempotency replay &
 *     double-entry, SUPER_ADMIN actor projection).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';

process.env.NODE_ENV = 'test';
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:59999/offline_test';
}
if (!process.env.CENTRAL_DATABASE_URL) {
  process.env.CENTRAL_DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:59999/offline_test';
}
if (!process.env.TENANT_POOL_CONNECTION_TIMEOUT_MS) {
  process.env.TENANT_POOL_CONNECTION_TIMEOUT_MS = '500';
}
if (!process.env.DATA_ENCRYPTION_KEY_HEX) {
  process.env.DATA_ENCRYPTION_KEY_HEX = crypto.randomBytes(32).toString('hex');
}

const { createApp } = await import('../dist/app.js');
const { db } = await import('../dist/infrastructure/database/PostgresPool.js');
const {
  tenantDbManager,
  PLATFORM_FEDERATION_DAIRY_ID,
  TenantDatabaseUnavailableError,
} = await import('../dist/infrastructure/database/TenantDatabaseManager.js');
const { HmacJwtTokenService } = await import('../dist/infrastructure/security/HmacJwtTokenService.js');
const { BiometricEncryptionEngine, FaceModelService } = await import('../dist/biometric/index.js');
const { BiometricRepository } = await import('../dist/modules/biometrics/biometric.repository.js');
const { BiometricService } = await import('../dist/modules/biometrics/biometric.service.js');
const { BiometricController } = await import('../dist/modules/biometrics/biometric.controller.js');
const { CustomerRepository } = await import('../dist/modules/customers/customer.repository.js');

const app = createApp();
const tokenService = new HmacJwtTokenService();

function unitVec(dim, seed = 1) {
  const vec = new Float32Array(dim);
  let sumSq = 0;
  for (let i = 0; i < dim; i++) {
    const val = Math.sin((i + 1) * seed) * Math.cos((i + 2) * 0.25);
    vec[i] = val;
    sumSq += val * val;
  }
  const norm = Math.sqrt(sumSq);
  for (let i = 0; i < dim; i++) vec[i] /= norm;
  return vec;
}

test('Post-Push Hardening: Biometrics Tenant Routing, Collection Adjust, Billing, Payments & Reports', async (suite) => {
  const orgA = crypto.randomUUID();
  const orgB = crypto.randomUUID();
  const centerA = crypto.randomUUID();
  const centerB = crypto.randomUUID();

  const superAdminId = crypto.randomUUID();
  const dairyAdminAId = crypto.randomUUID();
  const officerAId = crypto.randomUUID();
  const collectorAId = crypto.randomUUID();
  const officerBId = crypto.randomUUID();

  const custA1Id = crypto.randomUUID();
  const custA2Id = crypto.randomUUID();
  const custB1Id = crypto.randomUUID();
  const globalCustA1Id = crypto.randomUUID();

  const shiftId = crypto.randomUUID();
  const rateChartId = crypto.randomUUID();
  const rateVersionId = crypto.randomUUID();
  const modelVersionId = FaceModelService.CANONICAL_MODEL.id;

  const encryptor = new BiometricEncryptionEngine(crypto.randomBytes(32).toString('hex'), 'key-v1-test');
  let frozenClockEnabled = false;

  suite.after(async () => {
    if (frozenClockEnabled) {
      suite.mock.timers.reset();
    }
    await tenantDbManager.closeAllPools().catch(() => {});
    await db.close().catch(() => {});
  });

  // 1. Provision isolated Dairy A & Dairy B in control-plane + strict tenant DBs
  await db.query(
    `INSERT INTO organizations (id, name, code, status) VALUES
      ($1, 'Hardening Dairy A', 'HRD-A', 'ACTIVE'),
      ($2, 'Hardening Dairy B', 'HRD-B', 'ACTIVE')
     ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status;`,
    [orgA, orgB]
  );

  await tenantDbManager.provisionTenantDatabase({ dairyId: orgA, dairyCode: 'HRD-A', dairyName: 'Hardening Dairy A' });
  await tenantDbManager.provisionTenantDatabase({ dairyId: orgB, dairyCode: 'HRD-B', dairyName: 'Hardening Dairy B' });

  const tenantDbA = await tenantDbManager.getStrictTenantDb(orgA);
  const tenantDbB = await tenantDbManager.getStrictTenantDb(orgB);

  // Freeze wall clock inside the target billing window when running on pg-mem so
  // endpoints using DB DEFAULT NOW() (e.g., POST /api/v1/payments) cannot drift across month boundaries.
  if (db.getHealth().databaseMode === 'TEST_ISOLATED_MEM_DB') {
    suite.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-15T12:00:00Z') });
    frozenClockEnabled = true;
  }

  // Derive the active UTC billing month from the tenant DB clock (2026-11 when frozen above,
  // or the live DB server's current UTC month if executed against real PostgreSQL).
  const dbClockRes = await tenantDbA.query(`SELECT NOW() AS db_now;`);
  const dbNow = new Date(dbClockRes.rows[0]?.db_now || Date.now());
  const billingYear = dbNow.getUTCFullYear();
  const billingMonthIdx = dbNow.getUTCMonth();
  const billingYm = `${billingYear}-${String(billingMonthIdx + 1).padStart(2, '0')}`;
  const billingLastDay = new Date(Date.UTC(billingYear, billingMonthIdx + 1, 0)).getUTCDate();
  const billingPeriodStart = `${billingYm}-01`;
  const billingPeriodEnd = `${billingYm}-${String(billingLastDay).padStart(2, '0')}`;
  const billingCycleName = dbNow.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  await tenantDbA.query(`DELETE FROM customers;`).catch(() => {});
  await tenantDbA.query(`DELETE FROM dairy_centers;`).catch(() => {});
  await tenantDbB.query(`DELETE FROM customers;`).catch(() => {});
  await tenantDbB.query(`DELETE FROM dairy_centers;`).catch(() => {});

  // Seed centers in central & tenant DBs
  await db.query(
    `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status) VALUES
      ($1, $3, 'C-HRD-A', 'Center A', 'Main Rd', 'Karad', 'Satara', 'Maharashtra', '415110', '+919800010001', 'ACTIVE'),
      ($2, $4, 'C-HRD-B', 'Center B', 'Side Rd', 'Miraj', 'Sangli', 'Maharashtra', '416410', '+919800010002', 'ACTIVE')
     ON CONFLICT (id) DO NOTHING;`,
    [centerA, centerB, orgA, orgB]
  );
  await tenantDbA.query(
    `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
     VALUES ($1, $2, 'C-HRD-A', 'Center A', 'Main Rd', 'Karad', 'Satara', 'Maharashtra', '415110', '+919800010001', 'ACTIVE')
     ON CONFLICT (id) DO NOTHING;`,
    [centerA, orgA]
  );
  await tenantDbB.query(
    `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
     VALUES ($1, $2, 'C-HRD-B', 'Center B', 'Side Rd', 'Miraj', 'Sangli', 'Maharashtra', '416410', '+919800010002', 'ACTIVE')
     ON CONFLICT (id) DO NOTHING;`,
    [centerB, orgB]
  );

  // Seed users in central control plane; note SUPER_ADMIN is intentionally NOT seeded in tenantDbA!
  await db.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status) VALUES
      ($1, '00000000-0000-0000-0000-000000000001', 'hrd_super_admin', 'Platform SA', 'sa@dfarm.test', '+919800020001', 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE'),
      ($2, $6, 'hrd_dairy_admin_a', 'Dairy Admin A', 'da@dfarm.test', '+919800020002', 'DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'ACTIVE'),
      ($3, $6, 'hrd_officer_a', 'Officer A', 'oa@dfarm.test', '+919800020003', 'REGISTRATION_OFFICER', 'REGISTRATION_OFFICER', 'ACTIVE'),
      ($4, $6, 'hrd_collector_a', 'Collector A', 'ca@dfarm.test', '+919800020004', 'COLLECTION_OPERATOR', 'COLLECTION_OPERATOR', 'ACTIVE'),
      ($5, $7, 'hrd_officer_b', 'Officer B', 'ob@dfarm.test', '+919800020005', 'REGISTRATION_OFFICER', 'REGISTRATION_OFFICER', 'ACTIVE')
     ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE', role = EXCLUDED.role, organization_id = EXCLUDED.organization_id;`,
    [superAdminId, dairyAdminAId, officerAId, collectorAId, officerBId, orgA, orgB]
  );

  await tenantDbA.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status) VALUES
      ($1, $4, 'hrd_dairy_admin_a', 'Dairy Admin A', 'da@dfarm.test', '+919800020002', 'DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'ACTIVE'),
      ($2, $4, 'hrd_officer_a', 'Officer A', 'oa@dfarm.test', '+919800020003', 'REGISTRATION_OFFICER', 'REGISTRATION_OFFICER', 'ACTIVE'),
      ($3, $4, 'hrd_collector_a', 'Collector A', 'ca@dfarm.test', '+919800020004', 'COLLECTION_OPERATOR', 'COLLECTION_OPERATOR', 'ACTIVE')
     ON CONFLICT (id) DO NOTHING;`,
    [dairyAdminAId, officerAId, collectorAId, orgA]
  );
  await tenantDbB.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status)
     VALUES ($1, $2, 'hrd_officer_b', 'Officer B', 'ob@dfarm.test', '+919800020005', 'REGISTRATION_OFFICER', 'REGISTRATION_OFFICER', 'ACTIVE')
     ON CONFLICT (id) DO NOTHING;`,
    [officerBId, orgB]
  );

  // Seed customers inside tenant DBs + customer membership in control plane for real JWT auth
  await tenantDbA.query(
    `INSERT INTO customers (
       id, organization_id, primary_center_id, farmer_code, full_name, normalized_mobile_number,
       status, registration_status, is_deleted, global_customer_id
     ) VALUES
       ($1, $3, $4, 'H-101', 'Raghavendra Joshi', '+919811100101', 'ACTIVE', 'APPROVED', FALSE, $5),
       ($2, $3, $4, 'H-102', 'Mahesh Kulkarni', '+919811100102', 'ACTIVE', 'APPROVED', FALSE, NULL)
     ON CONFLICT (id) DO NOTHING;`,
    [custA1Id, custA2Id, orgA, centerA, globalCustA1Id]
  );
  await tenantDbB.query(
    `INSERT INTO customers (
       id, organization_id, primary_center_id, farmer_code, full_name, normalized_mobile_number,
       status, registration_status, is_deleted
     ) VALUES ($1, $2, $3, 'HB-201', 'Beta Farmer', '+919811100201', 'ACTIVE', 'APPROVED', FALSE)
     ON CONFLICT (id) DO NOTHING;`,
    [custB1Id, orgB, centerB]
  );

  await db.query(
    `INSERT INTO global_customer_identities (id, normalized_mobile_number, phone_verified_at, created_at, updated_at)
     VALUES ($1, '+919811100101', NOW(), NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [globalCustA1Id]
  );
  await db.query(
    `INSERT INTO customer_dairy_memberships (
       id, global_customer_id, organization_id, tenant_customer_id, farmer_code,
       membership_status, dairy_name, dairy_code, dairy_address, center_id, center_name,
       created_at, updated_at
     ) VALUES (
       $1, $2, $3, $4, 'H-101', 'APPROVED', 'Hardening Dairy A', 'HRD-A',
       'Karad', $5, 'Center A', NOW(), NOW()
     ) ON CONFLICT (id) DO NOTHING;`,
    [crypto.randomUUID(), globalCustA1Id, orgA, custA1Id, centerA]
  );

  // Seed face_model_versions (512D CANONICAL_MODEL + 128D SFace for /biometrics/update)
  await tenantDbA.query(
    `INSERT INTO face_model_versions (
       id, model_name, model_version, embedding_dimension, similarity_metric, recommended_threshold, is_active
     ) VALUES
       ($1, 'MobileFaceNet-ArcFace', 'v1.0.0', 512, 'COSINE', 0.720, TRUE),
       (gen_random_uuid(), 'OpenCV-SFace-INT8', 'sface_int8_2021dec', 128, 'COSINE', 0.363, TRUE)
     ON CONFLICT (model_name, model_version) DO NOTHING;`,
    [modelVersionId]
  );

  // Tokens
  const superAdminToken = tokenService.signToken({
    sub: superAdminId,
    userId: superAdminId,
    organizationId: '00000000-0000-0000-0000-000000000001',
    role: 'SUPER_ADMIN',
    actorType: 'STAFF',
  });
  const dairyAdminAToken = tokenService.signToken({
    sub: dairyAdminAId,
    userId: dairyAdminAId,
    organizationId: orgA,
    centerId: centerA,
    role: 'PRIMARY_DAIRY_ADMIN',
    actorType: 'STAFF',
  });
  const officerAToken = tokenService.signToken({
    sub: officerAId,
    userId: officerAId,
    organizationId: orgA,
    centerId: centerA,
    role: 'REGISTRATION_OFFICER',
    actorType: 'STAFF',
  });
  const collectorAToken = tokenService.signToken({
    sub: collectorAId,
    userId: collectorAId,
    organizationId: orgA,
    centerId: centerA,
    role: 'COLLECTION_OPERATOR',
    actorType: 'STAFF',
  });
  const officerBToken = tokenService.signToken({
    sub: officerBId,
    userId: officerBId,
    organizationId: orgB,
    centerId: centerB,
    role: 'REGISTRATION_OFFICER',
    actorType: 'STAFF',
  });
  const custA1Token = tokenService.signToken({
    sub: custA1Id,
    userId: custA1Id,
    globalCustomerId: globalCustA1Id,
    organizationId: orgA,
    role: 'FARMER_CUSTOMER',
    actorType: 'CUSTOMER',
  });

  // ============================================================================
  // PART 1: Mounted Biometrics Routes + Tenant DB Isolation + Customer Self/Cross
  // ============================================================================
  await suite.test('1. Mounted biometrics routes execute against strict tenant DB with customer self & staff RBAC/org isolation', async () => {
    const envelope = encryptor.encryptTemplate(unitVec(512, 11), {
      customerId: custA1Id,
      modelVersionId,
    });

    // Collection operator lacks biometric enrollment role -> 403
    const opEnrollRes = await request(app)
      .post(`/api/v1/customers/${custA1Id}/face-enroll`)
      .set('Authorization', `Bearer ${collectorAToken}`)
      .send({
        modelVersionId,
        encryptedTemplate: envelope,
        qualityScore: 0.91,
        livenessScore: 0.95,
        livenessClassification: 'RESTRICTED_PASS',
        officerConsentConfirmation: true,
        deviceId: 'KIOSK-01',
      });
    assert.equal(opEnrollRes.status, 403);

    // Customer cannot invoke staff-only face-enroll -> 403
    const custEnrollRes = await request(app)
      .post(`/api/v1/customers/${custA1Id}/face-enroll`)
      .set('Authorization', `Bearer ${custA1Token}`)
      .send({
        modelVersionId,
        encryptedTemplate: envelope,
        qualityScore: 0.91,
        livenessScore: 0.95,
        livenessClassification: 'RESTRICTED_PASS',
        officerConsentConfirmation: true,
        deviceId: 'MOBILE-01',
      });
    assert.equal(custEnrollRes.status, 403);

    // Authorized Registration Officer in Org A enrolls Cust A1 -> 201 directly into tenantDbA!
    const enrollRes = await request(app)
      .post(`/api/v1/customers/${custA1Id}/face-enroll`)
      .set('Authorization', `Bearer ${officerAToken}`)
      .send({
        modelVersionId,
        encryptedTemplate: envelope,
        qualityScore: 0.92,
        livenessScore: 0.96,
        livenessClassification: 'RESTRICTED_PASS',
        officerConsentConfirmation: true,
        deviceId: 'KIOSK-01',
      });
    assert.equal(enrollRes.status, 201);
    assert.equal(enrollRes.body.data.status, 'ACTIVE');

    // Verify encrypted template landed in tenantDbA (and NOT central db)
    const tenantEnrollRows = await tenantDbA.query(
      `SELECT id, status FROM face_enrollments WHERE customer_id = $1 AND status = 'ACTIVE';`,
      [custA1Id]
    );
    assert.equal(tenantEnrollRows.rows.length, 1);

    // Customer checks OWN face-status -> 200 and zero raw vectors leaked
    const ownStatusRes = await request(app)
      .get(`/api/v1/customers/${custA1Id}/face-status`)
      .set('Authorization', `Bearer ${custA1Token}`);
    assert.equal(ownStatusRes.status, 200);
    assert.equal(ownStatusRes.body.data.hasEnrolledFace, true);
    assert.equal(ownStatusRes.body.data.consentActive, true);
    assert.equal(ownStatusRes.body.data.embeddingEncrypted, undefined);
    assert.equal(ownStatusRes.body.data.encryptedTemplate, undefined);

    // Customer checks ANOTHER customer's face-status -> 403 CUSTOMER_SELF_SERVICE_VIOLATION
    const otherCustStatusRes = await request(app)
      .get(`/api/v1/customers/${custA2Id}/face-status`)
      .set('Authorization', `Bearer ${custA1Token}`);
    assert.equal(otherCustStatusRes.status, 403);
    assert.equal(otherCustStatusRes.body?.error?.code, 'CUSTOMER_SELF_SERVICE_VIOLATION');

    // Cross-org Officer B cannot inspect or revoke Org A customer:
    // - Without header override, strict tenant DB routing isolates query to Org B (404, zero cross-tenant leak)
    // - With X-Dairy-Id: orgA override, middleware blocks cross-org access (403)
    const crossOrgStatusRes = await request(app)
      .get(`/api/v1/customers/${custA1Id}/face-status`)
      .set('Authorization', `Bearer ${officerBToken}`);
    assert.equal(crossOrgStatusRes.status, 404);

    const crossOrgHeaderRes = await request(app)
      .get(`/api/v1/customers/${custA1Id}/face-status`)
      .set('Authorization', `Bearer ${officerBToken}`)
      .set('X-Dairy-Id', orgA);
    assert.equal(crossOrgHeaderRes.status, 403);

    const crossOrgRevokeRes = await request(app)
      .post(`/api/v1/customers/${custA1Id}/face-revoke`)
      .set('Authorization', `Bearer ${officerBToken}`)
      .send({ reason: 'Unauthorized cross-dairy attempt', permanentErasure: true });
    assert.equal(crossOrgRevokeRes.status, 404);

    const crossOrgHeaderRevokeRes = await request(app)
      .post(`/api/v1/customers/${custA1Id}/face-revoke`)
      .set('Authorization', `Bearer ${officerBToken}`)
      .set('X-Dairy-Id', orgA)
      .send({ reason: 'Unauthorized cross-dairy override attempt', permanentErasure: true });
    assert.equal(crossOrgHeaderRevokeRes.status, 403);

    // Customer cannot call staff face-revoke -> 403
    const custRevokeRes = await request(app)
      .post(`/api/v1/customers/${custA1Id}/face-revoke`)
      .set('Authorization', `Bearer ${custA1Token}`)
      .send({ reason: 'Self revoke attempt', permanentErasure: true });
    assert.equal(custRevokeRes.status, 403);

    // DAIRY_ADMIN / PRIMARY_DAIRY_ADMIN in Org A can revoke -> 200
    const adminRevokeRes = await request(app)
      .post(`/api/v1/customers/${custA1Id}/face-revoke`)
      .set('Authorization', `Bearer ${dairyAdminAToken}`)
      .send({ reason: 'Customer requested re-enrollment', permanentErasure: true });
    assert.equal(adminRevokeRes.status, 200);
    assert.equal(adminRevokeRes.body.data.status, 'PERMANENTLY_ERASED');

    // Legacy customer biometric update route: cross-customer -> 403, self -> 200
    const sfaceVec = Array.from(unitVec(128, 7));
    const crossBioUpdate = await request(app)
      .put(`/api/v1/customers/${custA2Id}/biometrics/update`)
      .set('Authorization', `Bearer ${custA1Token}`)
      .send({ embedding: sfaceVec, modelVersion: 'sface_int8_2021dec' });
    assert.equal(crossBioUpdate.status, 403);

    const selfBioUpdate = await request(app)
      .put(`/api/v1/customers/${custA1Id}/biometrics/update`)
      .set('Authorization', `Bearer ${custA1Token}`)
      .send({ embedding: sfaceVec, modelVersion: 'sface_int8_2021dec' });
    assert.equal(selfBioUpdate.status, 200);
    assert.equal(selfBioUpdate.body.customerId, custA1Id);
  });

  // ============================================================================
  // Seed Shift, Rate Chart & Collections for Financial / Adjust / Billing / Reports Tests
  // ============================================================================
  await tenantDbA.query(
    `INSERT INTO collection_shifts (id, center_id, shift_type, start_time, end_time, grace_period_minutes, is_active)
     VALUES ($1, $2, 'MORNING', '05:00:00', '11:00:00', 30, TRUE)
     ON CONFLICT (center_id, shift_type) DO NOTHING;`,
    [shiftId, centerA]
  );
  await tenantDbA.query(
    `INSERT INTO rate_charts (id, organization_id, center_id, name, milk_category, pricing_type, is_active)
     VALUES ($1, $2, $3, 'Hardening Cow Chart', 'COW', 'GRID', TRUE)
     ON CONFLICT (id) DO NOTHING;`,
    [rateChartId, orgA, centerA]
  );
  await tenantDbA.query(
    `INSERT INTO rate_chart_versions (id, rate_chart_id, version_number, effective_from, base_fat, base_snf, base_rate, is_approved)
     VALUES ($1, $2, 1, '2026-01-01T00:00:00Z', 3.5, 8.5, 42.33, TRUE)
     ON CONFLICT (id) DO NOTHING;`,
    [rateVersionId, rateChartId]
  );

  // Active collection 1 for Cust A1: 10.00L * 42.33 = 423.30
  const coll1SessionId = crypto.randomUUID();
  const coll1Id = crypto.randomUUID();
  await tenantDbA.query(
    `INSERT INTO collection_sessions (
       id, center_id, customer_id, business_date, shift_id, shift_type, selected_milk_category,
       identification_method, session_state, intake_sequence_uuid, operator_id, device_id
     ) VALUES ($1, $2, $3, $6, $4, 'MORNING', 'COW', 'RFID', 'COMPLETED', gen_random_uuid(), $5, 'KIOSK-01');`,
    [coll1SessionId, centerA, custA1Id, shiftId, collectorAId, `${billingYm}-10`]
  );
  await tenantDbA.query(
    `INSERT INTO milk_collections (
       id, organization_id, session_id, center_id, customer_id, business_date, shift_type, milk_category,
       net_weight, fat_percentage, snf_percentage, rate_chart_version_id, applied_rate_per_unit,
       total_amount, transaction_status, client_intake_uuid, idempotency_key
     ) VALUES ($1, $2, $3, $4, $5, $7, 'MORNING', 'COW', 10.00, 4.0, 8.5, $6, 42.33, 423.30, 'COMPLETED', gen_random_uuid(), 'COL-HRD-1');`,
    [coll1Id, orgA, coll1SessionId, centerA, custA1Id, rateVersionId, `${billingYm}-10`]
  );
  await tenantDbA.query(
    `INSERT INTO customer_ledger_accounts (id, customer_id, organization_id, current_balance)
     VALUES (gen_random_uuid(), $1, $2, 423.30),
            (gen_random_uuid(), $3, $2, 100.00)
     ON CONFLICT (customer_id) DO UPDATE SET current_balance = EXCLUDED.current_balance;`,
    [custA1Id, orgA, custA2Id]
  );

  // Reversed collection for Cust A1 (must be excluded from bills/reports and rejected from adjust!)
  const collRevSessionId = crypto.randomUUID();
  const collRevId = crypto.randomUUID();
  await tenantDbA.query(
    `INSERT INTO collection_sessions (
       id, center_id, customer_id, business_date, shift_id, shift_type, selected_milk_category,
       identification_method, session_state, intake_sequence_uuid, operator_id, device_id
     ) VALUES ($1, $2, $3, $6, $4, 'MORNING', 'COW', 'RFID', 'CANCELLED', gen_random_uuid(), $5, 'KIOSK-01');`,
    [collRevSessionId, centerA, custA1Id, shiftId, collectorAId, `${billingYm}-11`]
  );
  await tenantDbA.query(
    `INSERT INTO milk_collections (
       id, organization_id, session_id, center_id, customer_id, business_date, shift_type, milk_category,
       net_weight, fat_percentage, snf_percentage, rate_chart_version_id, applied_rate_per_unit,
       total_amount, transaction_status, client_intake_uuid, idempotency_key
     ) VALUES ($1, $2, $3, $4, $5, $7, 'MORNING', 'COW', 5.00, 4.0, 8.5, $6, 42.33, 211.65, 'REVERSED', gen_random_uuid(), 'COL-HRD-REV');`,
    [collRevId, orgA, collRevSessionId, centerA, custA1Id, rateVersionId, `${billingYm}-11`]
  );

  // Collection for Cust A2: 2.00L * 50.00 = 100.00 (will have debits > 100.00 to test negative balance)
  const coll2SessionId = crypto.randomUUID();
  const coll2Id = crypto.randomUUID();
  await tenantDbA.query(
    `INSERT INTO collection_sessions (
       id, center_id, customer_id, business_date, shift_id, shift_type, selected_milk_category,
       identification_method, session_state, intake_sequence_uuid, operator_id, device_id
     ) VALUES ($1, $2, $3, $6, $4, 'MORNING', 'COW', 'RFID', 'COMPLETED', gen_random_uuid(), $5, 'KIOSK-01');`,
    [coll2SessionId, centerA, custA2Id, shiftId, collectorAId, `${billingYm}-12`]
  );
  await tenantDbA.query(
    `INSERT INTO milk_collections (
       id, organization_id, session_id, center_id, customer_id, business_date, shift_type, milk_category,
       net_weight, fat_percentage, snf_percentage, rate_chart_version_id, applied_rate_per_unit,
       total_amount, transaction_status, client_intake_uuid, idempotency_key
     ) VALUES ($1, $2, $3, $4, $5, $7, 'MORNING', 'COW', 2.00, 4.2, 8.6, $6, 50.00, 100.00, 'COMPLETED', gen_random_uuid(), 'COL-HRD-2');`,
    [coll2Id, orgA, coll2SessionId, centerA, custA2Id, rateVersionId, `${billingYm}-12`]
  );

  // ============================================================================
  // PART 2: POST /api/v1/collections/transactions/:id/adjust
  // ============================================================================
  await suite.test('2. POST /collections/transactions/:id/adjust enforces integer paise math, idempotency, terminal status, cross-dairy, & SUPER_ADMIN projection', async () => {
    // 2a. Terminal status REVERSED -> 400
    const revRes = await request(app)
      .post(`/api/v1/collections/transactions/${collRevId}/adjust`)
      .set('Authorization', `Bearer ${dairyAdminAToken}`)
      .send({ newWeight: 6.0, reason: 'Should fail on reversed' });
    assert.equal(revRes.status, 400);
    assert.match(revRes.body.error, /REVERSED/);

    // 2b. Cross-dairy adjustment attempt -> 403
    const dairyAdminBToken = tokenService.signToken({
      sub: officerBId,
      userId: officerBId,
      organizationId: orgB,
      centerId: centerB,
      role: 'REGISTRATION_OFFICER',
      actorType: 'STAFF',
    });
    const crossAdjRes = await request(app)
      .post(`/api/v1/collections/transactions/${coll1Id}/adjust`)
      .set('Authorization', `Bearer ${dairyAdminBToken}`)
      .set('X-Dairy-Id', orgA)
      .send({ newWeight: 11.0, reason: 'Cross dairy attempt' });
    assert.equal(crossAdjRes.status, 403);

    // 2c. Positive adjustment by DAIRY_ADMIN (10.00L -> 12.50L @ 42.33 = 52912.5 -> 529.13; diff +105.83; balance 423.30 -> 529.13)
    const posRes = await request(app)
      .post(`/api/v1/collections/transactions/${coll1Id}/adjust`)
      .set('Authorization', `Bearer ${dairyAdminAToken}`)
      .send({
        newWeight: 12.5,
        reason: 'Calibrated scale reading check',
        idempotencyKey: 'ADJ-KEY-POS-1',
      });
    assert.equal(posRes.status, 200);
    assert.equal(posRes.body.data.weightLiters, 12.5);
    assert.equal(posRes.body.data.totalAmount, 529.13);
    assert.equal(posRes.body.data.balanceAfter, 529.13);
    assert.equal(posRes.body.data.status, 'ADJUSTED');
    assert.equal(posRes.body.data.isIdempotentReplay, false);

    // Check collection_adjustments + double-entry ledger_entries
    const adjRows = await tenantDbA.query(
      `SELECT original_weight, new_weight, original_amount, new_amount, adjustment_difference
       FROM collection_adjustments WHERE collection_id = $1;`,
      [coll1Id]
    );
    assert.equal(adjRows.rows.length, 1);
    assert.equal(Number(adjRows.rows[0].adjustment_difference), 105.83);

    const entryRows = await tenantDbA.query(
      `SELECT account_type, entry_type, amount FROM ledger_entries WHERE transaction_id = $1 ORDER BY account_type;`,
      [posRes.body.data.ledgerTransactionId]
    );
    assert.equal(entryRows.rows.length, 2);
    assert.deepEqual(
      entryRows.rows.map((r) => [r.account_type, r.entry_type, Number(r.amount)]),
      [
        ['CUSTOMER_PAYABLE', 'CREDIT', 105.83],
        ['MILK_PURCHASE_EXPENSE', 'DEBIT', 105.83],
      ]
    );

    // 2d. Idempotency replay returns same result without double crediting
    const replayRes = await request(app)
      .post(`/api/v1/collections/transactions/${coll1Id}/adjust`)
      .set('Authorization', `Bearer ${dairyAdminAToken}`)
      .send({
        newWeight: 12.5,
        reason: 'Calibrated scale reading check',
        idempotencyKey: 'ADJ-KEY-POS-1',
      });
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.body.data.isIdempotentReplay, true);
    assert.equal(replayRes.body.data.balanceAfter, 529.13);

    // 2e. Negative adjustment via SUPER_ADMIN (proves ensureAuthorizedSuperAdminInTenantDb actor projection!)
    // 12.50L (529.13) -> 10.00L (423.30): diff = -105.83, balanceAfter = 423.30
    const saAdjRes = await request(app)
      .post(`/api/v1/collections/transactions/${coll1Id}/adjust`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .set('X-Dairy-Id', orgA)
      .send({
        newWeight: 10.0,
        reason: 'Super Admin correction after recalibration',
        idempotencyKey: 'ADJ-KEY-SA-NEG-1',
      });
    assert.equal(saAdjRes.status, 200);
    assert.equal(saAdjRes.body.data.totalAmount, 423.3);
    assert.equal(saAdjRes.body.data.balanceAfter, 423.3);

    const projectedSa = await tenantDbA.query(`SELECT id, role FROM users WHERE id = $1;`, [superAdminId]);
    assert.equal(projectedSa.rows.length, 1);
    assert.equal(projectedSa.rows[0].role, 'SUPER_ADMIN');
  });

  // ============================================================================
  // PART 3: Payments Idempotency/Double-Entry, Reports Exclusion & Billing Paise Math
  // ============================================================================
  await suite.test('3. POST /payments, GET /reports/{collections,ledger} & POST /bills/generate enforce integer paise, REVERSED exclusion, idempotency, and period locking', async () => {
    // Seed period debits for Cust A1 inside the active billing period:
    // Feed debit 40.15 + Advance debit 25.00 + Deduction debit 10.00 = 75.15 debits
    // Pre-payout payable = 423.30 - 75.15 = 348.15; after 123.45 payout inside period -> 224.70
    await tenantDbA.query(
      `INSERT INTO ledger_transactions (
         id, organization_id, center_id, customer_id, transaction_type, direction,
         amount, balance_after, reference_entity, reference_id, description, idempotency_key, created_by, created_at
       ) VALUES
         (gen_random_uuid(), $1, $2, $3, 'FEED_PURCHASE_DEBIT', 'DEBIT', 40.15, 383.15, 'FEED_SALE', gen_random_uuid(), 'Cattle feed', 'SEED-FEED-A1', $4, $6::timestamptz),
         (gen_random_uuid(), $1, $2, $3, 'ADVANCE_DEBIT', 'DEBIT', 25.00, 358.15, 'CUSTOMER_ADVANCE', gen_random_uuid(), 'Advance', 'SEED-ADV-A1', $4, $7::timestamptz),
         (gen_random_uuid(), $1, $2, $3, 'DEDUCTION_DEBIT', 'DEBIT', 10.00, 348.15, 'CUSTOMER_DEDUCTION', gen_random_uuid(), 'Vet fee', 'SEED-DED-A1', $4, $8::timestamptz),
         (gen_random_uuid(), $1, $2, $5, 'FEED_PURCHASE_DEBIT', 'DEBIT', 150.00, -50.00, 'FEED_SALE', gen_random_uuid(), 'Heavy feed purchase', 'SEED-FEED-A2', $4, $9::timestamptz);`,
      [
        orgA,
        centerA,
        custA1Id,
        dairyAdminAId,
        custA2Id,
        `${billingYm}-12T10:00:00Z`,
        `${billingYm}-12T10:05:00Z`,
        `${billingYm}-12T10:10:00Z`,
        `${billingYm}-12T10:15:00Z`,
      ]
    );
    await tenantDbA.query(
      `UPDATE customer_ledger_accounts SET current_balance = 348.15 WHERE customer_id = $1 AND organization_id = $2;`,
      [custA1Id, orgA]
    );
    await tenantDbA.query(
      `UPDATE customer_ledger_accounts SET current_balance = -50.00 WHERE customer_id = $1 AND organization_id = $2;`,
      [custA2Id, orgA]
    );

    // 3a. Payment payout with integer paise & idempotency replay: 348.15 - 123.45 = 224.70
    const payRes = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${dairyAdminAToken}`)
      .send({
        customerId: custA1Id,
        amount: 123.45,
        paymentMethod: 'BANK_TRANSFER',
        transactionReference: 'UTR-HRD-001',
        idempotencyKey: 'PAY-HRD-001',
      });
    assert.equal(payRes.status, 201);
    assert.equal(payRes.body.data.amount, 123.45);
    assert.equal(payRes.body.data.balanceAfter, 224.7);
    assert.equal(payRes.body.data.isIdempotentReplay, false);

    // Check double-entry ledger_entries for payment
    const payEntries = await tenantDbA.query(
      `SELECT account_type, entry_type, amount FROM ledger_entries WHERE transaction_id = $1 ORDER BY account_type;`,
      [payRes.body.data.id]
    );
    assert.deepEqual(
      payEntries.rows.map((r) => [r.account_type, r.entry_type, Number(r.amount)]),
      [
        ['CASH_BANK', 'CREDIT', 123.45],
        ['CUSTOMER_PAYABLE', 'DEBIT', 123.45],
      ]
    );

    // Replay same payment idempotencyKey -> 200 without second debit
    const payReplayRes = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${dairyAdminAToken}`)
      .send({
        customerId: custA1Id,
        amount: 123.45,
        paymentMethod: 'BANK_TRANSFER',
        transactionReference: 'UTR-HRD-001',
        idempotencyKey: 'PAY-HRD-001',
      });
    assert.equal(payReplayRes.status, 200);
    assert.equal(payReplayRes.body.data.isIdempotentReplay, true);
    assert.equal(payReplayRes.body.data.balanceAfter, 224.7);

    // 3b. Collections report must exclude REVERSED collection and sum ONLY active collections (423.30 + 100.00 = 523.30)
    const colReportRes = await request(app)
      .get('/api/v1/reports/collections')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .set('X-Dairy-Id', orgA);
    assert.equal(colReportRes.status, 200);
    assert.equal(colReportRes.body.summary.totalRecords, 2);
    assert.equal(colReportRes.body.summary.totalAmount, 523.3);
    assert.equal(
      colReportRes.body.data.some((r) => r.status === 'REVERSED'),
      false
    );

    // 3c. Ledger summary report returns accurate totalPayableDues (only positive payable 224.70; negative -50 clamped at 0)
    const ledgerReportRes = await request(app)
      .get('/api/v1/reports/ledger')
      .set('Authorization', `Bearer ${dairyAdminAToken}`);
    assert.equal(ledgerReportRes.status, 200);
    assert.equal(ledgerReportRes.body.summary.totalAccounts, 2);
    assert.equal(ledgerReportRes.body.summary.totalPayableDues, 224.7);

    // Verify payment ledger timestamp falls within the billing period contract window
    const payTxMeta = await tenantDbA.query(
      `SELECT created_at FROM ledger_transactions WHERE id = $1;`,
      [payRes.body.data.id]
    );
    const payDateUtc = new Date(payTxMeta.rows[0].created_at).toISOString().slice(0, 10);
    assert.ok(
      payDateUtc >= billingPeriodStart && payDateUtc <= billingPeriodEnd,
      `Expected payment created_at (${payDateUtc}) within [${billingPeriodStart}, ${billingPeriodEnd}]`
    );

    // 3d. Generate monthly bill for Cust A1:
    // grossMilk = 423.30 (REVERSED 211.65 excluded!), debits = 40.15+25+10 = 75.15, settledPayout = 123.45
    // netPayable = 423.30 - 75.15 - 123.45 = 224.70 (pre-payout was 348.15)
    const billRes = await request(app)
      .post('/api/v1/bills/generate')
      .set('Authorization', `Bearer ${dairyAdminAToken}`)
      .send({
        customerId: custA1Id,
        periodStart: billingPeriodStart,
        periodEnd: billingPeriodEnd,
        cycleName: billingCycleName,
      });
    assert.equal(billRes.status, 201);
    assert.equal(billRes.body.data.grossMilkAmount, 423.3);
    assert.equal(billRes.body.data.feedPurchasesDebit, 40.15);
    assert.equal(billRes.body.data.totalDebits, 75.15);
    assert.equal(billRes.body.data.netPayableAmount, 224.7);

    const custA1BillDb = await tenantDbA.query(
      `SELECT gross_milk_amount, total_debits, settled_payouts_amount, closing_balance, net_payable_amount
       FROM monthly_bills WHERE id = $1;`,
      [billRes.body.data.id]
    );
    assert.equal(Number(custA1BillDb.rows[0].gross_milk_amount), 423.3);
    assert.equal(Number(custA1BillDb.rows[0].total_debits), 75.15);
    assert.equal(Number(custA1BillDb.rows[0].settled_payouts_amount), 123.45);
    assert.equal(Number(custA1BillDb.rows[0].closing_balance), 224.7);
    assert.equal(Number(custA1BillDb.rows[0].net_payable_amount), 224.7);

    // Duplicate bill for same customer & period -> 409 Conflict
    const dupBillRes = await request(app)
      .post('/api/v1/bills/generate')
      .set('Authorization', `Bearer ${dairyAdminAToken}`)
      .send({
        customerId: custA1Id,
        periodStart: billingPeriodStart,
        periodEnd: billingPeriodEnd,
        cycleName: billingCycleName,
      });
    assert.equal(dupBillRes.status, 409);

    // Cust A2 bill where debits (150) > grossMilk (100) -> netPayableAmount clamped to 0 & is_negative_balance = TRUE
    if (frozenClockEnabled) {
      // Advance frozen test clock so BILL-${Date.now().toString().slice(-6)} does not repeat the previous ms
      suite.mock.timers.tick(1001);
    }
    const negBillRes = await request(app)
      .post('/api/v1/bills/generate')
      .set('Authorization', `Bearer ${dairyAdminAToken}`)
      .send({
        customerId: custA2Id,
        periodStart: billingPeriodStart,
        periodEnd: billingPeriodEnd,
        cycleName: billingCycleName,
      });
    assert.equal(negBillRes.status, 201);
    assert.equal(negBillRes.body.data.netPayableAmount, 0);

    const negBillDb = await tenantDbA.query(
      `SELECT closing_balance, net_payable_amount, is_negative_balance FROM monthly_bills WHERE id = $1;`,
      [negBillRes.body.data.id]
    );
    assert.equal(Number(negBillDb.rows[0].closing_balance), -50);
    assert.equal(Number(negBillDb.rows[0].net_payable_amount), 0);
    assert.equal(negBillDb.rows[0].is_negative_balance, true);
  });

  // ============================================================================
  // PART 4: Strict Biometric & Customer Tenant Isolation Regression Suite (11 Cases)
  // ============================================================================
  await suite.test('4. Strict biometric & customer repository fail-closed isolation, role checks, header forwarding & error propagation', async (t) => {
    const detOrgA = '10000000-0000-4000-8000-000000000101';
    const detOrgB = '10000000-0000-4000-8000-000000000102';
    const detInactiveOrg = '10000000-0000-4000-8000-000000000103';
    const detUnmappedOrg = '10000000-0000-4000-8000-000000000199';

    const detCenterA = '20000000-0000-4000-8000-000000000201';
    const detCenterB = '20000000-0000-4000-8000-000000000202';

    const detSuperAdminId = '30000000-0000-4000-8000-000000000301';
    const detPlatformOpId = '30000000-0000-4000-8000-000000000302';
    const detDairyAdminAId = '30000000-0000-4000-8000-000000000303';
    const detDairyAdminBId = '30000000-0000-4000-8000-000000000304';

    const detCustA1Id = '40000000-0000-4000-8000-000000000401';
    const detCustA2Id = '40000000-0000-4000-8000-000000000402';
    const detCustB1Id = '40000000-0000-4000-8000-000000000403';
    const detGlobalCustA1Id = '50000000-0000-4000-8000-000000000501';

    await db.query(
      `INSERT INTO organizations (id, name, code, status) VALUES
        ($1, 'Det Bio Dairy A', 'DET-BIO-A', 'ACTIVE'),
        ($2, 'Det Bio Dairy B', 'DET-BIO-B', 'ACTIVE'),
        ($3, 'Det Bio Inactive', 'DET-BIO-IN', 'INACTIVE')
       ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status;`,
      [detOrgA, detOrgB, detInactiveOrg]
    );

    await tenantDbManager.provisionTenantDatabase({
      dairyId: detOrgA,
      dairyCode: 'DET-BIO-A',
      dairyName: 'Det Bio Dairy A',
    });
    await tenantDbManager.provisionTenantDatabase({
      dairyId: detOrgB,
      dairyCode: 'DET-BIO-B',
      dairyName: 'Det Bio Dairy B',
    });
    await db.query(
      `INSERT INTO dairy_database_mappings (
         id, dairy_id, dairy_code, database_name, resource_type, schema_version, provisioning_status
       ) VALUES ($1, $2, 'DET-BIO-IN', 'dfarm_tenant_inactive', 'ISOLATED_TEST_INSTANCE', 'v1.0.0', 'ACTIVE')
       ON CONFLICT (dairy_id) DO NOTHING;`,
      ['60000000-0000-4000-8000-000000000601', detInactiveOrg]
    );

    const detTenantDbA = await tenantDbManager.getStrictTenantDb(detOrgA, {
      bypassCache: true,
      strictOperational: true,
    });
    const detTenantDbB = await tenantDbManager.getStrictTenantDb(detOrgB, {
      bypassCache: true,
      strictOperational: true,
    });

    await detTenantDbA.query(`DELETE FROM customers;`).catch(() => {});
    await detTenantDbA.query(`DELETE FROM dairy_centers;`).catch(() => {});
    await detTenantDbB.query(`DELETE FROM customers;`).catch(() => {});
    await detTenantDbB.query(`DELETE FROM dairy_centers;`).catch(() => {});

    await db.query(
      `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status) VALUES
        ($1, $3, 'DET-CA', 'Det Center A', 'Road A', 'Karad', 'Satara', 'Maharashtra', '415110', '+919822000101', 'ACTIVE'),
        ($2, $4, 'DET-CB', 'Det Center B', 'Road B', 'Miraj', 'Sangli', 'Maharashtra', '416410', '+919822000102', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [detCenterA, detCenterB, detOrgA, detOrgB]
    );
    await detTenantDbA.query(
      `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
       VALUES ($1, $2, 'DET-CA', 'Det Center A', 'Road A', 'Karad', 'Satara', 'Maharashtra', '415110', '+919822000101', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [detCenterA, detOrgA]
    );
    await detTenantDbB.query(
      `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
       VALUES ($1, $2, 'DET-CB', 'Det Center B', 'Road B', 'Miraj', 'Sangli', 'Maharashtra', '416410', '+919822000102', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [detCenterB, detOrgB]
    );

    await db.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status) VALUES
        ($1, $5, 'det_super_admin', 'Det Platform SA', 'detsa@dfarm.test', '+919822000201', 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE'),
        ($2, $5, 'det_plat_op', 'Det Platform Op', 'detpo@dfarm.test', '+919822000202', 'CENTER_MANAGER', 'PLATFORM_OPERATOR', 'ACTIVE'),
        ($3, $6, 'det_da_a', 'Det Dairy Admin A', 'detdaa@dfarm.test', '+919822000203', 'DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'ACTIVE'),
        ($4, $7, 'det_da_b', 'Det Dairy Admin B', 'detdab@dfarm.test', '+919822000204', 'DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'ACTIVE')
       ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE', role = EXCLUDED.role, user_role = EXCLUDED.user_role, organization_id = EXCLUDED.organization_id;`,
      [detSuperAdminId, detPlatformOpId, detDairyAdminAId, detDairyAdminBId, PLATFORM_FEDERATION_DAIRY_ID, detOrgA, detOrgB]
    );

    await detTenantDbA.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status)
       VALUES ($1, $2, 'det_da_a', 'Det Dairy Admin A', 'detdaa@dfarm.test', '+919822000203', 'DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [detDairyAdminAId, detOrgA]
    );
    await detTenantDbB.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status)
       VALUES ($1, $2, 'det_da_b', 'Det Dairy Admin B', 'detdab@dfarm.test', '+919822000204', 'DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [detDairyAdminBId, detOrgB]
    );

    await detTenantDbA.query(
      `INSERT INTO customers (
         id, organization_id, primary_center_id, farmer_code, full_name, normalized_mobile_number,
         status, registration_status, is_deleted, global_customer_id
       ) VALUES
         ($1, $3, $4, 'DET-101', 'Det Farmer One', '+919822100101', 'ACTIVE', 'APPROVED', FALSE, $5),
         ($2, $3, $4, 'DET-102', 'Det Farmer Two', '+919822100102', 'ACTIVE', 'APPROVED', FALSE, NULL)
       ON CONFLICT (id) DO NOTHING;`,
      [detCustA1Id, detCustA2Id, detOrgA, detCenterA, detGlobalCustA1Id]
    );
    await detTenantDbB.query(
      `INSERT INTO customers (
         id, organization_id, primary_center_id, farmer_code, full_name, normalized_mobile_number,
         status, registration_status, is_deleted
       ) VALUES ($1, $2, $3, 'DET-201', 'Det Beta Farmer', '+919822100201', 'ACTIVE', 'APPROVED', FALSE)
       ON CONFLICT (id) DO NOTHING;`,
      [detCustB1Id, detOrgB, detCenterB]
    );

    await db.query(
      `INSERT INTO global_customer_identities (id, normalized_mobile_number, phone_verified_at, created_at, updated_at)
       VALUES ($1, '+919822100101', NOW(), NOW(), NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [detGlobalCustA1Id]
    );
    await db.query(
      `INSERT INTO customer_dairy_memberships (
         id, global_customer_id, organization_id, tenant_customer_id, farmer_code,
         membership_status, dairy_name, dairy_code, dairy_address, center_id, center_name,
         created_at, updated_at
       ) VALUES (
         '70000000-0000-4000-8000-000000000701', $1, $2, $3, 'DET-101', 'APPROVED', 'Det Bio Dairy A', 'DET-BIO-A',
         'Karad', $4, 'Det Center A', NOW(), NOW()
       ) ON CONFLICT (id) DO NOTHING;`,
      [detGlobalCustA1Id, detOrgA, detCustA1Id, detCenterA]
    );

    await detTenantDbA.query(
      `INSERT INTO face_model_versions (
         id, model_name, model_version, embedding_dimension, similarity_metric, recommended_threshold, is_active
       ) VALUES ($1, 'MobileFaceNet-ArcFace', 'v1.0.0', 512, 'COSINE', 0.720, TRUE)
       ON CONFLICT (model_name, model_version) DO NOTHING;`,
      [modelVersionId]
    );

    const detSuperAdminToken = tokenService.signToken({
      sub: detSuperAdminId,
      userId: detSuperAdminId,
      organizationId: PLATFORM_FEDERATION_DAIRY_ID,
      role: 'SUPER_ADMIN',
      actorType: 'STAFF',
    });
    const detPlatformOpToken = tokenService.signToken({
      sub: detPlatformOpId,
      userId: detPlatformOpId,
      organizationId: PLATFORM_FEDERATION_DAIRY_ID,
      role: 'PLATFORM_OPERATOR',
      actorType: 'STAFF',
    });
    const detDairyAdminAToken = tokenService.signToken({
      sub: detDairyAdminAId,
      userId: detDairyAdminAId,
      organizationId: detOrgA,
      centerId: detCenterA,
      role: 'DAIRY_ADMIN',
      actorType: 'STAFF',
    });
    const detDairyAdminBToken = tokenService.signToken({
      sub: detDairyAdminBId,
      userId: detDairyAdminBId,
      organizationId: detOrgB,
      centerId: detCenterB,
      role: 'DAIRY_ADMIN',
      actorType: 'STAFF',
    });
    const detCustA1Token = tokenService.signToken({
      sub: detCustA1Id,
      userId: detCustA1Id,
      globalCustomerId: detGlobalCustA1Id,
      organizationId: detOrgA,
      role: 'FARMER_CUSTOMER',
      actorType: 'CUSTOMER',
    });

    const sampleVec = unitVec(512, 31);
    const sampleEnvelope = encryptor.encryptTemplate(sampleVec, {
      customerId: detCustA1Id,
      modelVersionId,
    });
    const sampleCipher = Buffer.from(sampleEnvelope.ciphertextBase64, 'base64');
    const sampleIv = Buffer.from(sampleEnvelope.ivBase64, 'base64');
    const sampleTag = Buffer.from(sampleEnvelope.authTagBase64, 'base64');

    await t.test('4.1 BiometricRepository missing organization ID fails closed across all methods', async () => {
      for (const emptyOrg of [undefined, '', '   ']) {
        await assert.rejects(
          () => BiometricRepository.getActiveConsent(detCustA1Id, undefined, emptyOrg),
          (e) => e.code === 'TENANT_CONTEXT_REQUIRED' && e.statusCode === 400
        );
        await assert.rejects(
          () => BiometricRepository.recordConsent(detCustA1Id, detDairyAdminAId, 'v1.0.0', 'mr', undefined, emptyOrg),
          (e) => e.code === 'TENANT_CONTEXT_REQUIRED' && e.statusCode === 400
        );
        await assert.rejects(
          () => BiometricRepository.getActiveModelVersion(undefined, emptyOrg),
          (e) => e.code === 'TENANT_CONTEXT_REQUIRED' && e.statusCode === 400
        );
        await assert.rejects(
          () => BiometricRepository.getModelVersionById(modelVersionId, undefined, emptyOrg),
          (e) => e.code === 'TENANT_CONTEXT_REQUIRED' && e.statusCode === 400
        );
        await assert.rejects(
          () => BiometricRepository.listModelVersions(undefined, emptyOrg),
          (e) => e.code === 'TENANT_CONTEXT_REQUIRED' && e.statusCode === 400
        );
        await assert.rejects(
          () => BiometricRepository.getActiveFaceEnrollmentStatus(detCustA1Id, undefined, emptyOrg),
          (e) => e.code === 'TENANT_CONTEXT_REQUIRED' && e.statusCode === 400
        );
        await assert.rejects(
          () =>
            BiometricRepository.saveFaceEnrollment({
              customerId: detCustA1Id,
              organizationId: emptyOrg,
              modelVersionId,
              embeddingEncrypted: sampleCipher,
              embeddingIv: sampleIv,
              embeddingAuthTag: sampleTag,
              encryptionKeyReference: 'key-v1-test',
              qualityScore: 0.92,
              livenessScore: 0.95,
              enrolledBy: detDairyAdminAId,
              deviceId: 'KIOSK-DET-01',
            }),
          (e) => e.code === 'TENANT_CONTEXT_REQUIRED' && e.statusCode === 400
        );
        await assert.rejects(
          () =>
            BiometricRepository.revokeFaceEnrollment({
              customerId: detCustA1Id,
              organizationId: emptyOrg,
              erasedBy: detDairyAdminAId,
              reason: 'Missing org test',
              permanentErasure: false,
            }),
          (e) => e.code === 'TENANT_CONTEXT_REQUIRED' && e.statusCode === 400
        );
      }

      await assert.rejects(
        () => CustomerRepository.getCustomerById(detCustA1Id, undefined, undefined),
        (e) => e.code === 'TENANT_CONTEXT_REQUIRED' && e.statusCode === 400
      );
      await assert.rejects(
        () => CustomerRepository.findById(detCustA1Id, ''),
        (e) => e.code === 'TENANT_CONTEXT_REQUIRED' && e.statusCode === 400
      );
    });

    await t.test('4.2 BiometricRepository & CustomerRepository reject platform federation org ID', async () => {
      for (const platformId of [PLATFORM_FEDERATION_DAIRY_ID, 'df-platform']) {
        await assert.rejects(
          () => BiometricRepository.getActiveConsent(detCustA1Id, undefined, platformId),
          (e) => e.code === 'CONTROL_PLANE_TARGET_FORBIDDEN' && e.statusCode === 403
        );
        await assert.rejects(
          () => BiometricRepository.recordConsent(detCustA1Id, detSuperAdminId, 'v1.0.0', 'mr', undefined, platformId),
          (e) => e.code === 'CONTROL_PLANE_TARGET_FORBIDDEN' && e.statusCode === 403
        );
        await assert.rejects(
          () => BiometricRepository.getActiveModelVersion(undefined, platformId),
          (e) => e.code === 'CONTROL_PLANE_TARGET_FORBIDDEN' && e.statusCode === 403
        );
        await assert.rejects(
          () => BiometricRepository.getModelVersionById(modelVersionId, undefined, platformId),
          (e) => e.code === 'CONTROL_PLANE_TARGET_FORBIDDEN' && e.statusCode === 403
        );
        await assert.rejects(
          () => BiometricRepository.listModelVersions(undefined, platformId),
          (e) => e.code === 'CONTROL_PLANE_TARGET_FORBIDDEN' && e.statusCode === 403
        );
        await assert.rejects(
          () => BiometricRepository.getActiveFaceEnrollmentStatus(detCustA1Id, undefined, platformId),
          (e) => e.code === 'CONTROL_PLANE_TARGET_FORBIDDEN' && e.statusCode === 403
        );
        await assert.rejects(
          () =>
            BiometricRepository.saveFaceEnrollment({
              customerId: detCustA1Id,
              organizationId: platformId,
              modelVersionId,
              embeddingEncrypted: sampleCipher,
              embeddingIv: sampleIv,
              embeddingAuthTag: sampleTag,
              encryptionKeyReference: 'key-v1-test',
              qualityScore: 0.92,
              livenessScore: 0.95,
              enrolledBy: detSuperAdminId,
              deviceId: 'KIOSK-DET-01',
            }),
          (e) => e.code === 'CONTROL_PLANE_TARGET_FORBIDDEN' && e.statusCode === 403
        );
        await assert.rejects(
          () =>
            BiometricRepository.revokeFaceEnrollment({
              customerId: detCustA1Id,
              organizationId: platformId,
              erasedBy: detSuperAdminId,
              reason: 'Platform federation test',
              permanentErasure: false,
            }),
          (e) => e.code === 'CONTROL_PLANE_TARGET_FORBIDDEN' && e.statusCode === 403
        );
        await assert.rejects(
          () => CustomerRepository.getCustomerById(detCustA1Id, undefined, platformId),
          (e) => e.code === 'CONTROL_PLANE_TARGET_FORBIDDEN' && e.statusCode === 403
        );
      }
    });

    await t.test('4.3 Tenant DB resolution unavailable returns explicit typed failure', async () => {
      await assert.rejects(
        () => BiometricRepository.getActiveConsent(detCustA1Id, undefined, detUnmappedOrg),
        (e) => e instanceof TenantDatabaseUnavailableError && e.code === 'TENANT_MAPPING_MISSING' && e.statusCode === 503
      );
      await assert.rejects(
        () => CustomerRepository.findById(detCustA1Id, detUnmappedOrg),
        (e) => e instanceof TenantDatabaseUnavailableError && e.code === 'TENANT_MAPPING_MISSING' && e.statusCode === 503
      );

      const origGetStrict = tenantDbManager.getStrictTenantDb.bind(tenantDbManager);
      tenantDbManager.getStrictTenantDb = async () => {
        throw new TenantDatabaseUnavailableError(detOrgA, 'CONNECTION_FAILED', 'Simulated tenant outage');
      };
      try {
        await assert.rejects(
          () => BiometricRepository.getActiveFaceEnrollmentStatus(detCustA1Id, undefined, detOrgA),
          (e) => e instanceof TenantDatabaseUnavailableError && e.code === 'TENANT_DATABASE_UNAVAILABLE' && e.statusCode === 503
        );
        await assert.rejects(
          () => CustomerRepository.getCustomerById(detCustA1Id, undefined, detOrgA),
          (e) => e instanceof TenantDatabaseUnavailableError && e.code === 'TENANT_DATABASE_UNAVAILABLE' && e.statusCode === 503
        );
      } finally {
        tenantDbManager.getStrictTenantDb = origGetStrict;
      }
    });

    await t.test('4.4 No central Supabase/admin client or central DB query is called on tenant failure or override spoofing', async () => {
      let supabaseFromCalled = 0;
      let centralCustomerQueryCalled = 0;
      const fakeAdminSupabase = {
        from: () => {
          supabaseFromCalled += 1;
          throw new Error('Central Supabase client must NEVER be invoked');
        },
      };

      const origDbQuery = db.query.bind(db);
      const origFetch = globalThis.fetch;
      let fetchCalled = 0;
      globalThis.fetch = async (...args) => {
        fetchCalled += 1;
        return origFetch(...args);
      };
      db.query = async (sql, params) => {
        if (
          typeof sql === 'string' &&
          /\b(customer_consent_records|face_enrollments|face_model_versions|biometric_retention_records|customers)\b/i.test(sql)
        ) {
          centralCustomerQueryCalled += 1;
        }
        return origDbQuery(sql, params);
      };

      try {
        await assert.rejects(
          () => BiometricRepository.getActiveConsent(detCustA1Id, fakeAdminSupabase, undefined),
          (e) => e.code === 'TENANT_CONTEXT_REQUIRED'
        );
        await assert.rejects(
          () => BiometricRepository.getActiveConsent(detCustA1Id, fakeAdminSupabase, detOrgA),
          (e) => e.code === 'UNVERIFIED_TENANT_CLIENT'
        );
        await assert.rejects(
          () => BiometricRepository.getActiveConsent(detCustA1Id, undefined, detUnmappedOrg),
          (e) => e instanceof TenantDatabaseUnavailableError
        );
        await assert.rejects(
          () => CustomerRepository.getCustomerById(detCustA1Id, fakeAdminSupabase, detOrgA),
          (e) => e.code === 'UNVERIFIED_TENANT_CLIENT'
        );
        await assert.rejects(
          () => CustomerRepository.getCustomerById(detCustA1Id, undefined, detUnmappedOrg),
          (e) => e instanceof TenantDatabaseUnavailableError
        );

        assert.equal(supabaseFromCalled, 0, 'Mock/admin Supabase client must never be called');
        assert.equal(fetchCalled, 0, 'No Supabase HTTP fetch call may occur on tenant failure');
        assert.equal(centralCustomerQueryCalled, 0, 'No central operational biometric/customer SQL may run');
      } finally {
        db.query = origDbQuery;
        globalThis.fetch = origFetch;
      }
    });

    await t.test('4.5 CUSTOMER cannot enroll or revoke another customer face (route & service)', async () => {
      const custEnrollOther = await request(app)
        .post(`/api/v1/customers/${detCustA2Id}/face-enroll`)
        .set('Authorization', `Bearer ${detCustA1Token}`)
        .send({
          modelVersionId,
          encryptedTemplate: sampleEnvelope,
          qualityScore: 0.91,
          livenessScore: 0.95,
          livenessClassification: 'RESTRICTED_PASS',
          officerConsentConfirmation: true,
          deviceId: 'MOBILE-01',
        });
      assert.equal(custEnrollOther.status, 403);

      const custRevokeOther = await request(app)
        .post(`/api/v1/customers/${detCustA2Id}/face-revoke`)
        .set('Authorization', `Bearer ${detCustA1Token}`)
        .send({ reason: 'Cross customer revoke attempt', permanentErasure: false });
      assert.equal(custRevokeOther.status, 403);

      await assert.rejects(
        () =>
          BiometricService.enrollCustomerFace(
            detCustA2Id,
            {
              modelVersionId,
              encryptedTemplate: sampleEnvelope,
              qualityScore: 0.91,
              livenessScore: 0.95,
              livenessClassification: 'RESTRICTED_PASS',
              officerConsentConfirmation: true,
              deviceId: 'MOBILE-01',
            },
            {
              authUser: { id: detCustA1Id },
              actorType: 'CUSTOMER',
              userId: detCustA1Id,
              organizationId: detOrgA,
              role: 'FARMER_CUSTOMER',
              centerIds: [detCenterA],
              customerProfile: { customerId: detCustA1Id, farmerCode: 'DET-101' },
              token: detCustA1Token,
              userSupabaseClient: {},
            }
          ),
        (e) => e.statusCode === 403 && e.code === 'FORBIDDEN_CUSTOMER_OPERATION'
      );

      await assert.rejects(
        () =>
          BiometricService.revokeCustomerFace(
            detCustA2Id,
            { reason: 'Cross customer revoke', permanentErasure: false },
            {
              authUser: { id: detCustA1Id },
              actorType: 'CUSTOMER',
              userId: detCustA1Id,
              organizationId: detOrgA,
              role: 'FARMER_CUSTOMER',
              centerIds: [detCenterA],
              customerProfile: { customerId: detCustA1Id, farmerCode: 'DET-101' },
              token: detCustA1Token,
              userSupabaseClient: {},
            }
          ),
        (e) => e.statusCode === 403 && e.code === 'FORBIDDEN_CUSTOMER_OPERATION'
      );
    });

    await t.test('4.6 CUSTOMER can only inspect own face status', async () => {
      const ownStatus = await request(app)
        .get(`/api/v1/customers/${detCustA1Id}/face-status`)
        .set('Authorization', `Bearer ${detCustA1Token}`);
      assert.equal(ownStatus.status, 200);
      assert.equal(ownStatus.body.data.customerId, detCustA1Id);
      assert.equal(ownStatus.body.data.hasEnrolledFace, false);

      const otherStatus = await request(app)
        .get(`/api/v1/customers/${detCustA2Id}/face-status`)
        .set('Authorization', `Bearer ${detCustA1Token}`);
      assert.equal(otherStatus.status, 403);

      const crossOrgCustStatus = await request(app)
        .get(`/api/v1/customers/${detCustB1Id}/face-status`)
        .set('Authorization', `Bearer ${detCustA1Token}`);
      assert.equal(crossOrgCustStatus.status, 403);
    });

    await t.test('4.7 DAIRY_ADMIN cannot access another organization customer', async () => {
      const crossHeaderStatus = await request(app)
        .get(`/api/v1/customers/${detCustB1Id}/face-status`)
        .set('Authorization', `Bearer ${detDairyAdminAToken}`)
        .set('X-Dairy-Id', detOrgB);
      assert.equal(crossHeaderStatus.status, 403);

      const crossIsolatedStatus = await request(app)
        .get(`/api/v1/customers/${detCustB1Id}/face-status`)
        .set('Authorization', `Bearer ${detDairyAdminAToken}`);
      assert.equal(crossIsolatedStatus.status, 404);

      const crossHeaderEnroll = await request(app)
        .post(`/api/v1/customers/${detCustB1Id}/face-enroll`)
        .set('Authorization', `Bearer ${detDairyAdminAToken}`)
        .set('X-Dairy-Id', detOrgB)
        .send({
          modelVersionId,
          encryptedTemplate: sampleEnvelope,
          qualityScore: 0.91,
          livenessScore: 0.95,
          livenessClassification: 'RESTRICTED_PASS',
          officerConsentConfirmation: true,
          deviceId: 'KIOSK-DET-01',
        });
      assert.equal(crossHeaderEnroll.status, 403);

      const crossHeaderRevoke = await request(app)
        .post(`/api/v1/customers/${detCustB1Id}/face-revoke`)
        .set('Authorization', `Bearer ${detDairyAdminAToken}`)
        .set('X-Dairy-Id', detOrgB)
        .send({ reason: 'Cross dairy admin revoke attempt', permanentErasure: false });
      assert.equal(crossHeaderRevoke.status, 403);

      await assert.rejects(
        () =>
          BiometricService.getCustomerFaceStatus(
            detCustB1Id,
            {
              authUser: { id: detDairyAdminAId },
              actorType: 'STAFF',
              userId: detDairyAdminAId,
              organizationId: detOrgA,
              role: 'DAIRY_ADMIN',
              centerIds: [detCenterA],
              token: detDairyAdminAToken,
              userSupabaseClient: {},
            },
            detOrgB
          ),
        (e) => e.statusCode === 403 && e.code === 'ORGANIZATION_MISMATCH'
      );
    });

    await t.test('4.8 PLATFORM_OPERATOR with empty or platform organization ID is denied', async () => {
      const poStatusNoHeader = await request(app)
        .get(`/api/v1/customers/${detCustA1Id}/face-status`)
        .set('Authorization', `Bearer ${detPlatformOpToken}`);
      assert.equal(poStatusNoHeader.status, 403);

      const poStatusWithHeader = await request(app)
        .get(`/api/v1/customers/${detCustA1Id}/face-status`)
        .set('Authorization', `Bearer ${detPlatformOpToken}`)
        .set('X-Dairy-Id', detOrgA);
      assert.equal(poStatusWithHeader.status, 403);

      const poEnroll = await request(app)
        .post(`/api/v1/customers/${detCustA1Id}/face-enroll`)
        .set('Authorization', `Bearer ${detPlatformOpToken}`)
        .set('X-Dairy-Id', detOrgA)
        .send({
          modelVersionId,
          encryptedTemplate: sampleEnvelope,
          qualityScore: 0.91,
          livenessScore: 0.95,
          livenessClassification: 'RESTRICTED_PASS',
          officerConsentConfirmation: true,
          deviceId: 'KIOSK-DET-01',
        });
      assert.equal(poEnroll.status, 403);

      const poModels = await request(app)
        .get('/api/v1/identity/face-models')
        .set('Authorization', `Bearer ${detPlatformOpToken}`);
      assert.equal(poModels.status, 403);

      // Direct service invocation with empty organizationId string must NEVER bypass cross-org check
      const emptyOrgPlatformOpAuth = {
        authUser: { id: detPlatformOpId },
        actorType: 'STAFF',
        userId: detPlatformOpId,
        organizationId: '',
        role: 'PLATFORM_OPERATOR',
        centerIds: [],
        token: detPlatformOpToken,
        userSupabaseClient: {},
      };
      await assert.rejects(
        () => BiometricService.getCustomerFaceStatus(detCustA1Id, emptyOrgPlatformOpAuth),
        (e) => e.statusCode === 403 && e.code === 'FORBIDDEN_PLATFORM_ROLE'
      );
      await assert.rejects(
        () => BiometricService.getCustomerFaceStatus(detCustA1Id, emptyOrgPlatformOpAuth, detOrgA),
        (e) => e.statusCode === 403 && e.code === 'FORBIDDEN_PLATFORM_ROLE'
      );
      await assert.rejects(
        () => BiometricService.listModels(emptyOrgPlatformOpAuth),
        (e) => e.statusCode === 403 && e.code === 'FORBIDDEN_PLATFORM_ROLE'
      );

      // Even a non-platform DAIRY_ADMIN with empty organizationId fails closed
      await assert.rejects(
        () =>
          BiometricService.getCustomerFaceStatus(detCustA1Id, {
            ...emptyOrgPlatformOpAuth,
            role: 'DAIRY_ADMIN',
          }),
        (e) => e.statusCode === 403 && e.code === 'MISSING_TENANT_AUTHORITY'
      );
    });

    await t.test('4.9 SUPER_ADMIN selected tenant is forwarded only after explicit authorization', async () => {
      // 1. SUPER_ADMIN without selected tenant fails closed (must not hit platform federation DB)
      const saNoHeader = await request(app)
        .get(`/api/v1/customers/${detCustA1Id}/face-status`)
        .set('Authorization', `Bearer ${detSuperAdminToken}`);
      assert.equal(saNoHeader.status, 400);

      // 2. Authorized SUPER_ADMIN forwards via X-Dairy-Id -> enrolls, reads status, lists models & revokes in detTenantDbA
      const saEnroll = await request(app)
        .post(`/api/v1/customers/${detCustA1Id}/face-enroll`)
        .set('Authorization', `Bearer ${detSuperAdminToken}`)
        .set('X-Dairy-Id', detOrgA)
        .send({
          modelVersionId,
          encryptedTemplate: sampleEnvelope,
          qualityScore: 0.93,
          livenessScore: 0.96,
          livenessClassification: 'RESTRICTED_PASS',
          officerConsentConfirmation: true,
          deviceId: 'KIOSK-SA-01',
        });
      assert.equal(saEnroll.status, 201);
      assert.equal(saEnroll.body.data.status, 'ACTIVE');

      // Verify SUPER_ADMIN was projected into detTenantDbA.users and enrollment landed in detTenantDbA
      const saProjected = await detTenantDbA.query(`SELECT id, role FROM users WHERE id = $1;`, [detSuperAdminId]);
      assert.equal(saProjected.rows.length, 1);
      assert.equal(saProjected.rows[0].role, 'SUPER_ADMIN');
      const detEnrollRow = await detTenantDbA.query(
        `SELECT id FROM face_enrollments WHERE customer_id = $1 AND status = 'ACTIVE';`,
        [detCustA1Id]
      );
      assert.equal(detEnrollRow.rows.length, 1);

      // 3. Test X-Dairy-Tenant-Id and X-Organization-Id header forwarding too
      const saStatusTenantHdr = await request(app)
        .get(`/api/v1/customers/${detCustA1Id}/face-status`)
        .set('Authorization', `Bearer ${detSuperAdminToken}`)
        .set('X-Dairy-Tenant-Id', detOrgA);
      assert.equal(saStatusTenantHdr.status, 200);
      assert.equal(saStatusTenantHdr.body.data.hasEnrolledFace, true);

      const saModelsOrgHdr = await request(app)
        .get('/api/v1/identity/face-models')
        .set('Authorization', `Bearer ${detSuperAdminToken}`)
        .set('X-Organization-Id', detOrgA);
      assert.equal(saModelsOrgHdr.status, 200);
      assert.ok(Array.isArray(saModelsOrgHdr.body.data) && saModelsOrgHdr.body.data.length >= 1);

      const saRevoke = await request(app)
        .post(`/api/v1/customers/${detCustA1Id}/face-revoke`)
        .set('Authorization', `Bearer ${detSuperAdminToken}`)
        .set('X-Dairy-Id', detOrgA)
        .send({ reason: 'Super Admin verified tenant erasure test', permanentErasure: true });
      assert.equal(saRevoke.status, 200);
      assert.equal(saRevoke.body.data.status, 'PERMANENTLY_ERASED');

      // 4. Direct controller authorization guard: unprivileged/forged actor NEVER forwards selected tenant to BiometricService
      let forwardedToService = 0;
      const origGetStatus = BiometricService.getCustomerFaceStatus;
      BiometricService.getCustomerFaceStatus = async (...args) => {
        forwardedToService += 1;
        return origGetStatus.apply(BiometricService, args);
      };
      try {
        let capturedErr = null;
        await BiometricController.getFaceStatus(
          {
            params: { customerId: detCustA1Id },
            headers: { 'x-dairy-id': detOrgA },
            auth: {
              authUser: { id: detSuperAdminId },
              actorType: 'CUSTOMER',
              userId: detSuperAdminId,
              organizationId: detOrgB,
              role: 'SUPER_ADMIN',
              centerIds: [],
              token: '',
              userSupabaseClient: {},
            },
          },
          {},
          (err) => {
            capturedErr = err;
          }
        );
        assert.ok(capturedErr && capturedErr.statusCode === 403);
        assert.equal(forwardedToService, 0, 'Controller must not forward selected tenant before explicit authorization');
      } finally {
        BiometricService.getCustomerFaceStatus = origGetStatus;
      }
    });

    await t.test('4.10 Invalid selected tenant header is rejected', async () => {
      const malformedRes = await request(app)
        .get(`/api/v1/customers/${detCustA1Id}/face-status`)
        .set('Authorization', `Bearer ${detSuperAdminToken}`)
        .set('X-Dairy-Id', 'not-a-valid-uuid');
      assert.equal(malformedRes.status, 400);

      const blankRes = await request(app)
        .get(`/api/v1/customers/${detCustA1Id}/face-status`)
        .set('Authorization', `Bearer ${detSuperAdminToken}`)
        .set('X-Dairy-Id', '   ');
      assert.equal(blankRes.status, 400);

      const platformHdrRes = await request(app)
        .get(`/api/v1/customers/${detCustA1Id}/face-status`)
        .set('Authorization', `Bearer ${detSuperAdminToken}`)
        .set('X-Dairy-Id', PLATFORM_FEDERATION_DAIRY_ID);
      assert.equal(platformHdrRes.status, 403);

      const unmappedHdrRes = await request(app)
        .get(`/api/v1/customers/${detCustA1Id}/face-status`)
        .set('Authorization', `Bearer ${detSuperAdminToken}`)
        .set('X-Dairy-Id', detUnmappedOrg);
      assert.equal(unmappedHdrRes.status, 400);

      const conflictHdrRes = await request(app)
        .get(`/api/v1/customers/${detCustA1Id}/face-status`)
        .set('Authorization', `Bearer ${detSuperAdminToken}`)
        .set('X-Dairy-Tenant-Id', detOrgA)
        .set('X-Dairy-Id', detOrgB);
      assert.equal(conflictHdrRes.status, 403);

      const inactiveHdrRes = await request(app)
        .get(`/api/v1/customers/${detCustA1Id}/face-status`)
        .set('Authorization', `Bearer ${detSuperAdminToken}`)
        .set('X-Dairy-Id', detInactiveOrg);
      assert.equal(inactiveHdrRes.status, 403);
    });

    await t.test('4.11 Database failures from customer_addresses and customer_milk_categories queries are not silently swallowed', async () => {
      // Valid customer with no address and no milk categories resolves cleanly with empty values
      const emptyChildProfile = await CustomerRepository.findById(detCustA1Id, detOrgA);
      assert.ok(emptyChildProfile);
      assert.equal(emptyChildProfile.id, detCustA1Id);
      assert.equal(emptyChildProfile.address, null);
      assert.deepEqual(emptyChildProfile.permittedCategories, []);

      const origGetStrict = tenantDbManager.getStrictTenantDb.bind(tenantDbManager);

      // 1) Simulate DB error on customer_addresses
      tenantDbManager.getStrictTenantDb = async (id, opts) => {
        const realDb = await origGetStrict(id, opts);
        if (id !== detOrgA) return realDb;
        return {
          ...realDb,
          query: async (sql, params) => {
            if (typeof sql === 'string' && sql.includes('FROM customer_addresses')) {
              const err = new Error('Simulated relation customer_addresses connection failure');
              err.code = '57P01';
              throw err;
            }
            return realDb.query(sql, params);
          },
        };
      };
      try {
        await assert.rejects(
          () => CustomerRepository.findById(detCustA1Id, detOrgA),
          /Simulated relation customer_addresses connection failure/
        );
        await assert.rejects(
          () => CustomerRepository.getCustomerById(detCustA1Id, undefined, detOrgA),
          /Simulated relation customer_addresses connection failure/
        );
      } finally {
        tenantDbManager.getStrictTenantDb = origGetStrict;
      }

      // 2) Simulate DB error on customer_milk_categories
      tenantDbManager.getStrictTenantDb = async (id, opts) => {
        const realDb = await origGetStrict(id, opts);
        if (id !== detOrgA) return realDb;
        return {
          ...realDb,
          query: async (sql, params) => {
            if (typeof sql === 'string' && sql.includes('FROM customer_milk_categories')) {
              const err = new Error('Simulated customer_milk_categories schema failure');
              err.code = '42P01';
              throw err;
            }
            return realDb.query(sql, params);
          },
        };
      };
      try {
        await assert.rejects(
          () => CustomerRepository.findById(detCustA1Id, detOrgA),
          /Simulated customer_milk_categories schema failure/
        );
        await assert.rejects(
          () => CustomerRepository.getCustomerById(detCustA1Id, undefined, detOrgA),
          /Simulated customer_milk_categories schema failure/
        );
      } finally {
        tenantDbManager.getStrictTenantDb = origGetStrict;
      }
    });
  });

  // ============================================================================
  // PART 5: BillingService Collection-Linked Adjustment Double-Count, Incentive,
  //         Replay Idempotency & Ledger Parity Regression Suite
  // ============================================================================
  await suite.test('5. BillingService excludes collection-linked deltas & reversals, preserves manual/incentive entries, replay idempotency & matches ledger balance', async (t) => {
    const { BillingService } = await import('../dist/modules/billing/billing.service.js');

    const billOrgId = '10000000-0000-4000-8000-000000000105';
    const billCenterId = '20000000-0000-4000-8000-000000000205';
    const billOfficerId = '30000000-0000-4000-8000-000000000305';
    const billCustRegId = '40000000-0000-4000-8000-000000000405';
    const billCustCollAdjId = '40000000-0000-4000-8000-000000000406';
    const billCustManualId = '40000000-0000-4000-8000-000000000407';
    const billCustCombinedId = '40000000-0000-4000-8000-000000000408';

    await db.query(
      `INSERT INTO organizations (id, name, code, status)
       VALUES ($1, 'Det Billing Dairy', 'DET-BILL', 'ACTIVE')
       ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE';`,
      [billOrgId]
    );
    await tenantDbManager.provisionTenantDatabase({
      dairyId: billOrgId,
      dairyCode: 'DET-BILL',
      dairyName: 'Det Billing Dairy',
    });
    const billTenantDb = await tenantDbManager.getStrictTenantDb(billOrgId, {
      bypassCache: true,
      strictOperational: true,
    });

    await billTenantDb.query(
      `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
       VALUES ($1, $2, 'BILL-C1', 'Billing Center 1', 'Road 1', 'Baramati', 'Pune', 'Maharashtra', '413102', '+919822000501', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [billCenterId, billOrgId]
    );
    await billTenantDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status)
       VALUES ($1, $2, 'bill_owner', 'Billing Owner', 'billowner@dfarm.test', '+919822000502', 'DAIRY_OWNER', 'DAIRY_OWNER', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [billOfficerId, billOrgId]
    );

    const custDefs = [
      [billCustRegId, 'B-REG', 'Billing Regular Rev Customer', '+919822500001'],
      [billCustCollAdjId, 'B-COLLADJ', 'Billing Collection Adj Customer', '+919822500002'],
      [billCustManualId, 'B-MANUAL', 'Billing Manual Incentive Customer', '+919822500003'],
      [billCustCombinedId, 'B-COMBINED', 'Billing Combined Replay Customer', '+919822500004'],
    ];
    for (const [cid, code, name, phone] of custDefs) {
      await billTenantDb.query(
        `INSERT INTO customers (
           id, organization_id, primary_center_id, farmer_code, full_name, normalized_mobile_number,
           status, registration_status, is_deleted
         ) VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE', 'APPROVED', FALSE)
         ON CONFLICT (id) DO NOTHING;`,
        [cid, billOrgId, billCenterId, code, name, phone]
      );
      await billTenantDb.query(
        `INSERT INTO customer_ledger_accounts (id, customer_id, organization_id, current_balance)
         VALUES (gen_random_uuid(), $1, $2, 0.00)
         ON CONFLICT (customer_id) DO NOTHING;`,
        [cid, billOrgId]
      );
    }

    const billShiftId = '80000000-0000-4000-8000-000000000802';
    const billRateChartId = '80000000-0000-4000-8000-000000000803';
    const billRateVersionId = '80000000-0000-4000-8000-000000000804';
    await billTenantDb.query(
      `INSERT INTO collection_shifts (id, center_id, shift_type, start_time, end_time, grace_period_minutes, is_active)
       VALUES ($1, $2, 'MORNING', '05:00:00', '11:00:00', 30, TRUE)
       ON CONFLICT (center_id, shift_type) DO NOTHING;`,
      [billShiftId, billCenterId]
    );
    await billTenantDb.query(
      `INSERT INTO rate_charts (id, organization_id, center_id, name, milk_category, pricing_type, is_active)
       VALUES ($1, $2, $3, 'Billing Test Chart', 'COW', 'GRID', TRUE)
       ON CONFLICT (id) DO NOTHING;`,
      [billRateChartId, billOrgId, billCenterId]
    );
    await billTenantDb.query(
      `INSERT INTO rate_chart_versions (id, rate_chart_id, version_number, effective_from, base_fat, base_snf, base_rate, is_approved)
       VALUES ($1, $2, 1, '2026-01-01T00:00:00Z', 3.5, 8.5, 50.00, TRUE)
       ON CONFLICT (id) DO NOTHING;`,
      [billRateVersionId, billRateChartId]
    );

    const insertCollection = async (id, custId, category, weight, amount, status = 'COMPLETED', date = '2026-12-10') => {
      const sessId = crypto.randomUUID();
      await billTenantDb.query(
        `INSERT INTO collection_sessions (
           id, center_id, customer_id, business_date, shift_id, shift_type, selected_milk_category,
           identification_method, session_state, intake_sequence_uuid, operator_id, device_id
         ) VALUES ($1, $2, $3, $4, $5, 'MORNING', $6, 'RFID', 'COMPLETED', gen_random_uuid(), $7, 'BILL-KIOSK-01');`,
        [sessId, billCenterId, custId, date, billShiftId, category, billOfficerId]
      );
      await billTenantDb.query(
        `INSERT INTO milk_collections (
           id, organization_id, session_id, center_id, customer_id, business_date, shift_type,
           milk_category, measurement_unit, net_weight, fat_percentage, snf_percentage, rate_chart_version_id,
           applied_rate_per_unit, total_amount, transaction_status, client_intake_uuid, idempotency_key, created_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6, 'MORNING',
           $7, 'KG', $8, 4.5, 8.5, $9,
           50.00, $10, $11, gen_random_uuid(), $12, ($6 || 'T07:00:00Z')::timestamptz
         );`,
        [id, billOrgId, sessId, billCenterId, custId, date, category, weight, billRateVersionId, amount, status, `BILL-COL-${id}`]
      );
    };

    const insertLedger = async ({
      custId,
      type,
      direction,
      amount,
      balanceAfter,
      refEntity = 'MANUAL_ADJUSTMENT',
      refId = null,
      desc = type,
      idem,
      createdAt = '2026-12-12T10:00:00Z',
    }) => {
      await billTenantDb.query(
        `INSERT INTO ledger_transactions (
           id, organization_id, center_id, customer_id, transaction_type, direction,
           amount, balance_after, reference_entity, reference_id, description, idempotency_key, created_by, created_at
         ) VALUES (
           gen_random_uuid(), $1, $2, $3, $4, $5,
           $6, $7, $8, $9, $10, $11, $12, $13::timestamptz
         );`,
        [
          billOrgId,
          billCenterId,
          custId,
          type,
          direction,
          amount,
          balanceAfter,
          refEntity,
          refId || crypto.randomUUID(),
          desc,
          idem,
          billOfficerId,
          createdAt,
        ]
      );
    };

    // Case A: Regular (500.00) + Reversed (300.00 + COLLECTION_REVERSAL_DEBIT 300.00) -> Ledger = 500.00
    const colReg1 = '90000000-0000-4000-8000-000000000901';
    const colRegRev = '90000000-0000-4000-8000-000000000902';
    await insertCollection(colReg1, billCustRegId, 'COW', 10.0, 500.0, 'COMPLETED');
    await insertCollection(colRegRev, billCustRegId, 'BUFFALO', 6.0, 300.0, 'REVERSED');
    await insertLedger({ custId: billCustRegId, type: 'MILK_COLLECTION_CREDIT', direction: 'CREDIT', amount: 500.0, balanceAfter: 500.0, refEntity: 'MILK_COLLECTION', refId: colReg1, idem: 'B-REG-1', createdAt: '2026-12-10T07:05:00Z' });
    await insertLedger({ custId: billCustRegId, type: 'MILK_COLLECTION_CREDIT', direction: 'CREDIT', amount: 300.0, balanceAfter: 800.0, refEntity: 'MILK_COLLECTION', refId: colRegRev, idem: 'B-REG-2', createdAt: '2026-12-10T07:10:00Z' });
    await insertLedger({ custId: billCustRegId, type: 'COLLECTION_REVERSAL_DEBIT', direction: 'DEBIT', amount: 300.0, balanceAfter: 500.0, refEntity: 'MILK_COLLECTION', refId: colRegRev, idem: 'B-REG-3', createdAt: '2026-12-10T07:20:00Z' });

    // Case B: Collection-linked Debit Adjustment (-75.25 -> 324.75) + Credit Adjustment (+50.50 -> 250.50) -> Ledger = 575.25
    const colAdjDeb = '90000000-0000-4000-8000-000000000903';
    const colAdjCred = '90000000-0000-4000-8000-000000000904';
    await insertCollection(colAdjDeb, billCustCollAdjId, 'COW', 8.0, 324.75, 'ADJUSTED');
    await insertCollection(colAdjCred, billCustCollAdjId, 'BUFFALO', 5.0, 250.5, 'ADJUSTED');
    await insertLedger({ custId: billCustCollAdjId, type: 'MILK_COLLECTION_CREDIT', direction: 'CREDIT', amount: 400.0, balanceAfter: 400.0, refEntity: 'MILK_COLLECTION', refId: colAdjDeb, idem: 'B-CADJ-1', createdAt: '2026-12-10T07:05:00Z' });
    await insertLedger({ custId: billCustCollAdjId, type: 'LEDGER_ADJUSTMENT_DEBIT', direction: 'DEBIT', amount: 75.25, balanceAfter: 324.75, refEntity: 'MILK_COLLECTION', refId: colAdjDeb, idem: 'B-CADJ-2', createdAt: '2026-12-10T08:00:00Z' });
    await insertLedger({ custId: billCustCollAdjId, type: 'MILK_COLLECTION_CREDIT', direction: 'CREDIT', amount: 200.0, balanceAfter: 524.75, refEntity: 'MILK_COLLECTION', refId: colAdjCred, idem: 'B-CADJ-3', createdAt: '2026-12-10T08:05:00Z' });
    await insertLedger({ custId: billCustCollAdjId, type: 'LEDGER_ADJUSTMENT_CREDIT', direction: 'CREDIT', amount: 50.5, balanceAfter: 575.25, refEntity: 'MILK_COLLECTION', refId: colAdjCred, idem: 'B-CADJ-4', createdAt: '2026-12-10T08:10:00Z' });

    // Case C: Regular (600.00) + Manual Debit (-45.10) + Manual Credit (+30.25) + Incentive (+20.05) + Feed (-100.00) + Advance (-50.00) -> Ledger = 455.20
    const colMan = '90000000-0000-4000-8000-000000000905';
    await insertCollection(colMan, billCustManualId, 'COW', 12.0, 600.0, 'COMPLETED');
    await insertLedger({ custId: billCustManualId, type: 'MILK_COLLECTION_CREDIT', direction: 'CREDIT', amount: 600.0, balanceAfter: 600.0, refEntity: 'MILK_COLLECTION', refId: colMan, idem: 'B-MAN-1', createdAt: '2026-12-10T07:05:00Z' });
    await insertLedger({ custId: billCustManualId, type: 'LEDGER_ADJUSTMENT_DEBIT', direction: 'DEBIT', amount: 45.1, balanceAfter: 554.9, refEntity: 'MANUAL_ADJUSTMENT', idem: 'B-MAN-2', createdAt: '2026-12-11T09:00:00Z' });
    await insertLedger({ custId: billCustManualId, type: 'LEDGER_ADJUSTMENT_CREDIT', direction: 'CREDIT', amount: 30.25, balanceAfter: 585.15, refEntity: 'MANUAL_ADJUSTMENT', idem: 'B-MAN-3', createdAt: '2026-12-11T09:05:00Z' });
    await insertLedger({ custId: billCustManualId, type: 'CUSTOMER_INCENTIVE_CREDIT', direction: 'CREDIT', amount: 20.05, balanceAfter: 605.2, refEntity: 'MANUAL_ADJUSTMENT', idem: 'B-MAN-4', createdAt: '2026-12-11T09:10:00Z' });
    await insertLedger({ custId: billCustManualId, type: 'FEED_PURCHASE_DEBIT', direction: 'DEBIT', amount: 100.0, balanceAfter: 505.2, refEntity: 'FEED_SALE', idem: 'B-MAN-5', createdAt: '2026-12-12T10:00:00Z' });
    await insertLedger({ custId: billCustManualId, type: 'ADVANCE_DEBIT', direction: 'DEBIT', amount: 50.0, balanceAfter: 455.2, refEntity: 'CUSTOMER_ADVANCE', idem: 'B-MAN-6', createdAt: '2026-12-12T10:05:00Z' });

    // Case D: Combined customer with opening balance, regular, reversed, collection-linked adj, manual adj, incentive, deduction, payout
    const colCombReg = '90000000-0000-4000-8000-000000000906';
    const colCombRev = '90000000-0000-4000-8000-000000000907';
    const colCombDeb = '90000000-0000-4000-8000-000000000908';
    const colCombCred = '90000000-0000-4000-8000-000000000909';
    await insertLedger({ custId: billCustCombinedId, type: 'MILK_COLLECTION_CREDIT', direction: 'CREDIT', amount: 100.0, balanceAfter: 100.0, refEntity: 'MILK_COLLECTION', idem: 'B-COMB-0', createdAt: '2026-11-28T10:00:00Z' });
    await insertCollection(colCombReg, billCustCombinedId, 'COW', 8.0, 400.0, 'COMPLETED');
    await insertCollection(colCombRev, billCustCombinedId, 'BUFFALO', 5.0, 250.0, 'REVERSED');
    await insertCollection(colCombDeb, billCustCombinedId, 'COW', 6.0, 274.85, 'ADJUSTED');
    await insertCollection(colCombCred, billCustCombinedId, 'BUFFALO', 4.0, 219.85, 'ADJUSTED');
    await insertLedger({ custId: billCustCombinedId, type: 'MILK_COLLECTION_CREDIT', direction: 'CREDIT', amount: 400.0, balanceAfter: 500.0, refEntity: 'MILK_COLLECTION', refId: colCombReg, idem: 'B-COMB-1', createdAt: '2026-12-10T07:05:00Z' });
    await insertLedger({ custId: billCustCombinedId, type: 'MILK_COLLECTION_CREDIT', direction: 'CREDIT', amount: 250.0, balanceAfter: 750.0, refEntity: 'MILK_COLLECTION', refId: colCombRev, idem: 'B-COMB-2', createdAt: '2026-12-10T07:10:00Z' });
    await insertLedger({ custId: billCustCombinedId, type: 'COLLECTION_REVERSAL_DEBIT', direction: 'DEBIT', amount: 250.0, balanceAfter: 500.0, refEntity: 'MILK_COLLECTION', refId: colCombRev, idem: 'B-COMB-3', createdAt: '2026-12-10T07:15:00Z' });
    await insertLedger({ custId: billCustCombinedId, type: 'MILK_COLLECTION_CREDIT', direction: 'CREDIT', amount: 300.0, balanceAfter: 800.0, refEntity: 'MILK_COLLECTION', refId: colCombDeb, idem: 'B-COMB-4', createdAt: '2026-12-10T07:20:00Z' });
    await insertLedger({ custId: billCustCombinedId, type: 'LEDGER_ADJUSTMENT_DEBIT', direction: 'DEBIT', amount: 25.15, balanceAfter: 774.85, refEntity: 'MILK_COLLECTION', refId: colCombDeb, idem: 'B-COMB-5', createdAt: '2026-12-10T07:25:00Z' });
    await insertLedger({ custId: billCustCombinedId, type: 'MILK_COLLECTION_CREDIT', direction: 'CREDIT', amount: 200.0, balanceAfter: 974.85, refEntity: 'MILK_COLLECTION', refId: colCombCred, idem: 'B-COMB-6', createdAt: '2026-12-10T07:30:00Z' });
    await insertLedger({ custId: billCustCombinedId, type: 'LEDGER_ADJUSTMENT_CREDIT', direction: 'CREDIT', amount: 19.85, balanceAfter: 994.7, refEntity: 'MILK_COLLECTION', refId: colCombCred, idem: 'B-COMB-7', createdAt: '2026-12-10T07:35:00Z' });
    await insertLedger({ custId: billCustCombinedId, type: 'APPROVED_ADJUSTMENT_DEBIT', direction: 'DEBIT', amount: 14.1, balanceAfter: 980.6, refEntity: 'MANUAL_ADJUSTMENT', idem: 'B-COMB-8', createdAt: '2026-12-11T10:00:00Z' });
    await insertLedger({ custId: billCustCombinedId, type: 'APPROVED_ADJUSTMENT_CREDIT', direction: 'CREDIT', amount: 35.4, balanceAfter: 1016.0, refEntity: 'MANUAL_ADJUSTMENT', idem: 'B-COMB-9', createdAt: '2026-12-11T10:05:00Z' });
    await insertLedger({ custId: billCustCombinedId, type: 'CUSTOMER_INCENTIVE_CREDIT', direction: 'CREDIT', amount: 15.3, balanceAfter: 1031.3, refEntity: 'MANUAL_ADJUSTMENT', idem: 'B-COMB-10', createdAt: '2026-12-11T10:10:00Z' });

    const combDedId = '95000000-0000-4000-8000-000000000951';
    await billTenantDb.query(
      `INSERT INTO customer_deductions (
         id, customer_id, center_id, deduction_category, amount, description, is_applied_to_bill, approved_by, created_at
       ) VALUES ($1, $2, $3, 'VETERINARY_MEDICINE', 10.00, 'Vet checkup fee', FALSE, $4, '2026-12-12T10:00:00Z');`,
      [combDedId, billCustCombinedId, billCenterId, billOfficerId]
    );
    await insertLedger({ custId: billCustCombinedId, type: 'DEDUCTION_DEBIT', direction: 'DEBIT', amount: 10.0, balanceAfter: 1021.3, refEntity: 'CUSTOMER_DEDUCTION', refId: combDedId, idem: 'B-COMB-11', createdAt: '2026-12-12T10:00:00Z' });

    const combPayId = '96000000-0000-4000-8000-000000000961';
    await billTenantDb.query(
      `INSERT INTO customer_payments (
         id, center_id, customer_id, payment_number, payment_mode, amount,
         payment_status, transaction_reference, paid_at, disbursed_by, created_at
       ) VALUES ($1, $2, $3, 'PAY-BILL-961', 'BANK_TRANSFER', 120.20, 'SUCCESSFUL', 'UTR-BILL-961', '2026-12-20T12:00:00Z', $4, '2026-12-20T12:00:00Z');`,
      [combPayId, billCenterId, billCustCombinedId, billOfficerId]
    );
    await insertLedger({ custId: billCustCombinedId, type: 'PAYMENT_PAYOUT_DEBIT', direction: 'DEBIT', amount: 120.2, balanceAfter: 901.1, refEntity: 'CUSTOMER_PAYMENT', refId: combPayId, idem: 'B-COMB-12', createdAt: '2026-12-20T12:00:00Z' });

    // Route central `db.query` and `db.getClient` temporarily to `billTenantDb` so `BillingService` exercises exact tenant tables
    const origQuery = db.query.bind(db);
    const origGetClient = db.getClient.bind(db);
    db.query = (sql, params) => billTenantDb.query(sql, params);
    db.getClient = async () => ({
      query: (sql, params) => {
        if (typeof sql === 'string' && /^(BEGIN|COMMIT|ROLLBACK);?$/i.test(sql.trim())) {
          return Promise.resolve({ rows: [], rowCount: 0 });
        }
        return billTenantDb.query(sql, params);
      },
      release: () => {},
    });

    try {
      const billAuth = {
        userId: billOfficerId,
        organizationId: billOrgId,
        centerIds: [billCenterId],
        role: 'DAIRY_OWNER',
        actorType: 'STAFF',
      };
      const period = await BillingService.createPeriod(
        {
          centerId: billCenterId,
          periodName: 'December 2026 BillingService Regression',
          startDate: '2026-12-01',
          endDate: '2026-12-31',
        },
        billAuth
      );

      // Verify preview statement BEFORE generating bill matches expected combined calculations
      const previewCombined = await BillingService.getCustomerStatementSummary(billCustCombinedId, period.id);
      assert.equal(previewCombined.bill.openingBalance, 100);
      assert.equal(previewCombined.bill.grossMilkAmount, 894.7);
      assert.equal(previewCombined.bill.otherCreditsAmount, 50.7);
      assert.equal(previewCombined.bill.otherDebitsAmount, 14.1);
      assert.equal(previewCombined.bill.totalDebits, 24.1);
      assert.equal(previewCombined.bill.settledPayoutsAmount, 120.2);
      assert.equal(previewCombined.bill.closingBalance, 901.1);
      assert.equal(previewCombined.bill.netPayableAmount, 901.1);

      // Run 1: generate bills for all 4 customers
      const genRun1 = await BillingService.generateBills(period.id, {}, billAuth);
      assert.equal(genRun1.billsGenerated, 4);
      assert.equal(genRun1.failedCount, 0);

      // Independent verification of ledger closing balance vs generated bill
      const fetchBillAndLedger = async (custId) => {
        const billRes = await billTenantDb.query(
          `SELECT * FROM monthly_bills WHERE billing_period_id = $1 AND customer_id = $2;`,
          [period.id, custId]
        );
        const ledgerRes = await billTenantDb.query(
          `SELECT balance_after FROM ledger_transactions WHERE customer_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1;`,
          [custId]
        );
        return { bill: billRes.rows[0], ledgerClosing: Number(ledgerRes.rows[0].balance_after) };
      };

      const resReg = await fetchBillAndLedger(billCustRegId);
      assert.equal(Number(resReg.bill.gross_milk_amount), 500);
      assert.equal(Number(resReg.bill.other_debits_amount), 0);
      assert.equal(Number(resReg.bill.closing_balance), 500);
      assert.equal(Number(resReg.bill.closing_balance), resReg.ledgerClosing);

      const resCollAdj = await fetchBillAndLedger(billCustCollAdjId);
      assert.equal(Number(resCollAdj.bill.gross_milk_amount), 575.25);
      assert.equal(Number(resCollAdj.bill.other_credits_amount), 0);
      assert.equal(Number(resCollAdj.bill.other_debits_amount), 0);
      assert.equal(Number(resCollAdj.bill.closing_balance), 575.25);
      assert.equal(Number(resCollAdj.bill.closing_balance), resCollAdj.ledgerClosing);

      const resMan = await fetchBillAndLedger(billCustManualId);
      assert.equal(Number(resMan.bill.gross_milk_amount), 600);
      assert.equal(Number(resMan.bill.other_credits_amount), 50.3);
      assert.equal(Number(resMan.bill.other_debits_amount), 45.1);
      assert.equal(Number(resMan.bill.total_credits), 650.3);
      assert.equal(Number(resMan.bill.total_debits), 195.1);
      assert.equal(Number(resMan.bill.closing_balance), 455.2);
      assert.equal(Number(resMan.bill.closing_balance), resMan.ledgerClosing);

      const resComb1 = await fetchBillAndLedger(billCustCombinedId);
      assert.equal(Number(resComb1.bill.opening_balance), 100);
      assert.equal(Number(resComb1.bill.gross_milk_amount), 894.7);
      assert.equal(Number(resComb1.bill.other_credits_amount), 50.7);
      assert.equal(Number(resComb1.bill.other_debits_amount), 14.1);
      assert.equal(Number(resComb1.bill.total_debits), 24.1);
      assert.equal(Number(resComb1.bill.settled_payouts_amount), 120.2);
      assert.equal(Number(resComb1.bill.closing_balance), 901.1);
      assert.equal(Number(resComb1.bill.net_payable_amount), 901.1);
      assert.equal(Number(resComb1.bill.closing_balance), resComb1.ledgerClosing);

      const itemsRun1 = await billTenantDb.query(
        `SELECT item_type, direction, amount FROM monthly_bill_items WHERE bill_id = $1;`,
        [resComb1.bill.id]
      );

      // Run 2: replay idempotency before finalization produces identical figures and item counts
      const genRun2 = await BillingService.generateBills(period.id, {}, billAuth);
      assert.equal(genRun2.billsGenerated, 4);
      const resComb2 = await fetchBillAndLedger(billCustCombinedId);
      assert.equal(resComb2.bill.id, resComb1.bill.id);
      assert.equal(Number(resComb2.bill.closing_balance), Number(resComb1.bill.closing_balance));
      assert.equal(Number(resComb2.bill.other_credits_amount), 50.7);
      assert.equal(Number(resComb2.bill.other_debits_amount), 14.1);
      assert.equal(Number(resComb2.bill.total_debits), 24.1);

      const itemsRun2 = await billTenantDb.query(
        `SELECT item_type, direction, amount FROM monthly_bill_items WHERE bill_id = $1;`,
        [resComb2.bill.id]
      );
      assert.equal(itemsRun2.rows.length, itemsRun1.rows.length);
    } finally {
      db.query = origQuery;
      db.getClient = origGetClient;
    }
  });
});
