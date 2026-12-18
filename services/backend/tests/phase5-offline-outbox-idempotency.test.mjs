import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService } from './test-harness.mjs';

const [{ tenantDbManager }, { personalDeviceService }] = await Promise.all([
  import('../dist/infrastructure/database/TenantDatabaseManager.js'),
  import('../dist/application/services/PersonalDeviceService.js'),
]);

async function seedMobileDevice(controlDb, { phone, installationId }) {
  const credential = crypto.randomBytes(24).toString('hex');
  await personalDeviceService.registerOrVerifyPersonalDevice({
    phone,
    installation: {
      installationId,
      deviceCredential: credential,
      platform: 'ANDROID',
      deviceName: 'Test Phone',
      deviceModel: 'Pixel',
    },
  });
  const rowRes = await controlDb.query(
    `SELECT id, person_id FROM global_mobile_app_devices WHERE installation_id = $1 LIMIT 1;`,
    [installationId]
  );
  return {
    deviceId: String(rowRes.rows[0].id),
    personId: String(rowRes.rows[0].person_id),
  };
}

describe('Phase 5: Mobile Offline Outbox Server Idempotency, Conflict Detection & Isolation', () => {
  let tenant;
  let otherTenant;
  let farmer;
  let otherFarmer;
  let centerBStaffToken;
  let centerBStaffId;
  let operatorDeviceId;
  let operatorTokenWithDevice;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({ dairyCode: `P5O${crypto.randomInt(100, 999)}` });
    otherTenant = await seedIsolatedDairyTenant({ dairyCode: `P5X${crypto.randomInt(100, 999)}` });
    farmer = await seedApprovedFarmer(tenant, { centerId: tenant.centerAId });
    otherFarmer = await seedApprovedFarmer(tenant, { centerId: tenant.centerBId });

    // Seed second staff pinned strictly to Center B
    centerBStaffId = crypto.randomUUID();
    const staffBPhone = `+9195${crypto.randomInt(10000000, 89999999)}`;
    for (const db of [tenant.controlDb, tenant.tenantDb]) {
      await db.query(
        `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
         VALUES ($1, $2, $3, 'Center B Supervisor', $4, $5, 'SUPERVISOR', 'ACTIVE', NOW(), NOW());`,
        [centerBStaffId, tenant.orgId, `supb-${centerBStaffId.slice(0, 6)}`, `${centerBStaffId}@test.local`, staffBPhone]
      );
      await db.query(
        `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
         VALUES ($1, $2, $3, TRUE, NOW());`,
        [crypto.randomUUID(), centerBStaffId, tenant.centerBId]
      );
    }
    centerBStaffToken = tokenService.signToken({
      userId: centerBStaffId,
      organizationId: tenant.orgId,
      centerId: tenant.centerBId,
      role: 'SUPERVISOR',
      actorType: 'STAFF',
      fullName: 'Center B Supervisor',
      phoneNumber: staffBPhone,
    });

    // Bind personal mobile device for Center A operator
    const devPhone = `+9197${crypto.randomInt(10000000, 89999999)}`;
    const seededDev = await seedMobileDevice(tenant.controlDb, {
      phone: devPhone,
      installationId: `inst-${crypto.randomUUID()}`,
    });
    const personId = seededDev.personId;
    operatorDeviceId = seededDev.deviceId;
    operatorTokenWithDevice = tokenService.signToken({
      userId: tenant.operatorId,
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      role: 'COLLECTION_OPERATOR',
      actorType: 'STAFF',
      fullName: 'Test Center Operator',
      phoneNumber: devPhone,
      personId,
      mobileDeviceId: operatorDeviceId,
      mobileDeviceSlot: 'PRIMARY',
      mobileSessionVersion: 1,
    });
  });

  it('processes CREATE idempotently across network retries and concurrent identical requests without duplicating side effects', async () => {
    const idemKey = `idem-${crypto.randomUUID()}`;
    const event = {
      eventId: crypto.randomUUID(),
      idempotencyKey: idemKey,
      aggregateType: 'CLIENT_NOTE',
      aggregateId: `note-${crypto.randomUUID()}`,
      operationType: 'CREATE',
      sequenceNumber: 1,
      payload: { title: 'Chiller Temp Log', celsius: 4.1 },
      actorType: 'STAFF',
      actorId: tenant.operatorId,
      organizationId: tenant.orgId,
      dairyId: tenant.orgId,
      centerId: tenant.centerAId,
      deviceId: operatorDeviceId,
    };

    // Concurrent twin submission with identical idempotencyKey
    const [r1, r2] = await Promise.all([
      api
        .post('/api/v1/sync/outbox/batch')
        .set('Authorization', `Bearer ${operatorTokenWithDevice}`)
        .send({ events: [event] }),
      api
        .post('/api/v1/sync/outbox/batch')
        .set('Authorization', `Bearer ${operatorTokenWithDevice}`)
        .send({ events: [event] }),
    ]);

    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);

    const statuses = [r1.body.data.results[0].status, r2.body.data.results[0].status].sort();
    assert.deepEqual(statuses, ['APPLIED', 'DUPLICATE']);
    assert.equal(r1.body.data.results[0].serverRecordId, r2.body.data.results[0].serverRecordId);
    assert.equal(r1.body.data.results[0].serverVersion, 1);
    assert.equal(r2.body.data.results[0].serverVersion, 1);

    // Retry with SAME idempotencyKey but DIFFERENT payload MUST return 409 CONFLICT
    const tamperedRetry = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${operatorTokenWithDevice}`)
      .send({
        events: [{ ...event, payload: { title: 'Tampered', celsius: 9.9 } }],
      });
    assert.equal(tamperedRetry.status, 409);
    assert.equal(tamperedRetry.body.data.results[0].status, 'CONFLICT');
    assert.equal(tamperedRetry.body.data.results[0].errorCode, 'IDEMPOTENCY_PAYLOAD_MISMATCH');

    // Sync status reflects receipt and cursor cleanly
    const statusRes = await api
      .get('/api/v1/sync/outbox/status')
      .set('Authorization', `Bearer ${operatorTokenWithDevice}`);
    assert.equal(statusRes.status, 200);
    assert.ok(statusRes.body.data.receiptCounts.APPLIED >= 1);
    assert.equal(statusRes.body.data.cursors.length, 1);
  });

  it('detects stale optimistic versions / multi-device conflicts cleanly with 409 and preserves server state', async () => {
    const aggId = `draft-${crypto.randomUUID()}`;

    const createRes = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${operatorTokenWithDevice}`)
      .send({
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `k1-${aggId}`,
            aggregateType: 'STAFF_SHIFT_CHECKLIST_DRAFT',
            aggregateId: aggId,
            operationType: 'CREATE',
            sequenceNumber: 1,
            payload: { step: 1, valveSealed: false },
            actorType: 'STAFF',
            actorId: tenant.operatorId,
            organizationId: tenant.orgId,
            centerId: tenant.centerAId,
            deviceId: operatorDeviceId,
          },
        ],
      });
    assert.equal(createRes.status, 200);
    assert.equal(createRes.body.data.results[0].serverVersion, 1);

    // Advance server version to 2
    const updateV2 = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${operatorTokenWithDevice}`)
      .send({
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `k2-${aggId}`,
            aggregateType: 'STAFF_SHIFT_CHECKLIST_DRAFT',
            aggregateId: aggId,
            operationType: 'UPDATE',
            expectedServerVersion: 1,
            sequenceNumber: 2,
            payload: { step: 2, valveSealed: true },
            actorType: 'STAFF',
            actorId: tenant.operatorId,
            organizationId: tenant.orgId,
            centerId: tenant.centerAId,
            deviceId: operatorDeviceId,
          },
        ],
      });
    assert.equal(updateV2.status, 200);
    assert.equal(updateV2.body.data.results[0].serverVersion, 2);

    // Stale offline edit still expecting version 1 MUST conflict instead of silently overwriting v2
    const staleUpdate = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${operatorTokenWithDevice}`)
      .send({
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `k3-${aggId}`,
            aggregateType: 'STAFF_SHIFT_CHECKLIST_DRAFT',
            aggregateId: aggId,
            operationType: 'UPDATE',
            expectedServerVersion: 1,
            sequenceNumber: 3,
            payload: { step: 99, valveSealed: false },
            actorType: 'STAFF',
            actorId: tenant.operatorId,
            organizationId: tenant.orgId,
            centerId: tenant.centerAId,
            deviceId: operatorDeviceId,
          },
        ],
      });
    assert.equal(staleUpdate.status, 409);
    assert.equal(staleUpdate.body.data.results[0].conflictType, 'STALE_VERSION');
    assert.equal(staleUpdate.body.data.results[0].serverVersion, 2);
    assert.equal(staleUpdate.body.data.results[0].serverSnapshot.valveSealed, true);
  });

  it('rejects unsupported aggregates and secret credentials cleanly with 422', async () => {
    const unsupportedRes = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${operatorTokenWithDevice}`)
      .send({
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `k-unsup-${crypto.randomUUID()}`,
            aggregateType: 'ARBITRARY_LEDGER_MUTATION',
            aggregateId: 'x-1',
            operationType: 'UPSERT',
            sequenceNumber: 1,
            payload: { amount: 99999 },
            actorType: 'STAFF',
            actorId: tenant.operatorId,
            organizationId: tenant.orgId,
            centerId: tenant.centerAId,
            deviceId: operatorDeviceId,
          },
        ],
      });
    assert.equal(unsupportedRes.status, 422);
    assert.equal(unsupportedRes.body.data.results[0].errorCode, 'UNSUPPORTED_OFFLINE_AGGREGATE_TYPE');

    const secretFieldRes = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${operatorTokenWithDevice}`)
      .send({
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `k-sec-${crypto.randomUUID()}`,
            aggregateType: 'CLIENT_NOTE',
            aggregateId: 'note-sec',
            operationType: 'CREATE',
            sequenceNumber: 1,
            payload: { otp: '654321' },
            actorType: 'STAFF',
            actorId: tenant.operatorId,
            organizationId: tenant.orgId,
            centerId: tenant.centerAId,
            deviceId: operatorDeviceId,
          },
        ],
      });
    assert.equal(secretFieldRes.status, 422);
    assert.equal(secretFieldRes.body.data.results[0].errorCode, 'FORBIDDEN_CREDENTIAL_FIELD');

    const piiFieldRes = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${operatorTokenWithDevice}`)
      .send({
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `k-pii-${crypto.randomUUID()}`,
            aggregateType: 'CLIENT_NOTE',
            aggregateId: 'note-pii',
            operationType: 'CREATE',
            sequenceNumber: 1,
            payload: { farmerName: 'Ramesh', balance: 5000 },
            actorType: 'STAFF',
            actorId: tenant.operatorId,
            organizationId: tenant.orgId,
            centerId: tenant.centerAId,
            deviceId: operatorDeviceId,
          },
        ],
      });
    assert.equal(piiFieldRes.status, 422);
    assert.equal(piiFieldRes.body.data.results[0].errorCode, 'FORBIDDEN_SENSITIVE_PLAINTEXT_FIELD');

    const invalidDeviceRes = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `k-invdev-${crypto.randomUUID()}`,
            aggregateType: 'CLIENT_NOTE',
            aggregateId: 'note-invdev',
            operationType: 'CREATE',
            sequenceNumber: 1,
            payload: { note: 'invalid device' },
            actorType: 'STAFF',
            actorId: tenant.operatorId,
            organizationId: tenant.orgId,
            centerId: tenant.centerAId,
            deviceId: 'unknown',
          },
        ],
      });
    assert.equal(invalidDeviceRes.status, 403);
    assert.equal(invalidDeviceRes.body.data.results[0].errorCode, 'DEVICE_IDENTITY_REQUIRED');

    const unauthRes = await api
      .post('/api/v1/sync/outbox/batch')
      .send({ events: [] });
    assert.equal(unauthRes.status, 401);
  });

  it('blocks Actor A->B spoofing, Center A->B escalation, Super Admin, unapproved farmers, revoked centers & revoked devices', async () => {
    // 1. Actor B (Farmer 2) attempts to sync Actor A (Farmer 1) queued event -> 403
    const crossActor = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${otherFarmer.customerToken}`)
      .send({
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `k-xa-${crypto.randomUUID()}`,
            aggregateType: 'FARMER_DRAFT_NOTE',
            aggregateId: 'fn-1',
            operationType: 'CREATE',
            sequenceNumber: 1,
            payload: { note: 'farmer 1' },
            actorType: 'CUSTOMER',
            actorId: farmer.customerId,
            organizationId: tenant.orgId,
            centerId: tenant.centerAId,
            deviceId: 'dev-f1',
          },
        ],
      });
    assert.equal(crossActor.status, 403);
    assert.equal(crossActor.body.data.results[0].errorCode, 'CROSS_ACTOR_EVENT_REJECTED');

    // 2. Center B staff attempts to submit event targeting Center A -> 403
    const crossCenter = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${centerBStaffToken}`)
      .send({
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `k-xc-${crypto.randomUUID()}`,
            aggregateType: 'CLIENT_NOTE',
            aggregateId: 'cn-xc',
            operationType: 'CREATE',
            sequenceNumber: 1,
            payload: { note: 'cross center attempt' },
            actorType: 'STAFF',
            actorId: centerBStaffId,
            organizationId: tenant.orgId,
            centerId: tenant.centerAId,
            deviceId: 'dev-b1',
          },
        ],
      });
    assert.equal(crossCenter.status, 403);
    assert.equal(crossCenter.body.data.results[0].errorCode, 'CROSS_CENTER_ACCESS_DENIED');

    // 3. Cross-tenant token rejected -> 403
    const crossTenant = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${otherTenant.adminToken}`)
      .send({
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `k-xt-${crypto.randomUUID()}`,
            aggregateType: 'CLIENT_NOTE',
            aggregateId: 'cn-xt',
            operationType: 'CREATE',
            sequenceNumber: 1,
            payload: { note: 'cross dairy' },
            actorType: 'STAFF',
            actorId: otherTenant.adminId,
            organizationId: tenant.orgId,
            centerId: tenant.centerAId,
            deviceId: 'dev-x1',
          },
        ],
      });
    assert.equal(crossTenant.status, 403);

    // 4. Super Admin blocked -> 403
    const superAdminId = crypto.randomUUID();
    const superPhone = `+9199${crypto.randomInt(10000000, 89999999)}`;
    await tenant.controlDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
       VALUES ($1, $2, $3, 'Super Admin', $4, $5, 'SUPER_ADMIN', 'ACTIVE', NOW(), NOW());`,
      [superAdminId, tenant.orgId, `sa-${superAdminId.slice(0, 6)}`, `${superAdminId}@platform.local`, superPhone]
    );
    const superAdminToken = tokenService.signToken({
      userId: superAdminId,
      organizationId: tenant.orgId,
      role: 'SUPER_ADMIN',
      actorType: 'STAFF',
      fullName: 'Super Admin',
      phoneNumber: superPhone,
    });
    const superAdminRes = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `k-sa-${crypto.randomUUID()}`,
            aggregateType: 'CLIENT_NOTE',
            aggregateId: 'cn-sa',
            operationType: 'CREATE',
            sequenceNumber: 1,
            payload: { note: 'sa' },
            actorType: 'STAFF',
            actorId: superAdminId,
            organizationId: tenant.orgId,
            deviceId: 'dev-sa',
          },
        ],
      });
    assert.equal(superAdminRes.status, 403);

    // 5. Pending approval farmer blocked -> 403
    const pendingFarmer = await seedApprovedFarmer(tenant, {
      registrationStatus: 'PENDING_APPROVAL',
    });
    const pendingFarmerRes = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${pendingFarmer.customerToken}`)
      .send({
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `k-pf-${crypto.randomUUID()}`,
            aggregateType: 'FARMER_DRAFT_NOTE',
            aggregateId: 'fn-pf',
            operationType: 'CREATE',
            sequenceNumber: 1,
            payload: { note: 'pending' },
            actorType: 'CUSTOMER',
            actorId: pendingFarmer.customerId,
            organizationId: tenant.orgId,
            centerId: tenant.centerAId,
            deviceId: 'dev-pf',
          },
        ],
      });
    assert.equal(pendingFarmerRes.status, 403);

    // 6. Revoked center assignment rejects sync even with valid stale JWT -> 403
    await tenant.controlDb.query(
      `DELETE FROM user_center_assignments WHERE user_id = $1;`,
      [centerBStaffId]
    );
    await tenant.tenantDb.query(
      `DELETE FROM user_center_assignments WHERE user_id = $1;`,
      [centerBStaffId]
    );
    const revokedCenterRes = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${centerBStaffToken}`)
      .send({
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `k-rc-${crypto.randomUUID()}`,
            aggregateType: 'CLIENT_NOTE',
            aggregateId: 'cn-rc',
            operationType: 'CREATE',
            sequenceNumber: 1,
            payload: { note: 'revoked center' },
            actorType: 'STAFF',
            actorId: centerBStaffId,
            organizationId: tenant.orgId,
            centerId: tenant.centerBId,
            deviceId: 'dev-b1',
          },
        ],
      });
    assert.equal(revokedCenterRes.status, 403);

    // 7. Revoked mobileDeviceId rejects sync immediately
    await tenant.controlDb.query(
      `UPDATE global_mobile_app_devices SET status = 'REVOKED', revoked_at = NOW(), revocation_reason = 'TEST_REVOKE'
       WHERE id = $1;`,
      [operatorDeviceId]
    );
    const revokedDevRes = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${operatorTokenWithDevice}`)
      .send({
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `k-rd-${crypto.randomUUID()}`,
            aggregateType: 'CLIENT_NOTE',
            aggregateId: 'cn-rd',
            operationType: 'CREATE',
            sequenceNumber: 1,
            payload: { note: 'revoked device' },
            actorType: 'STAFF',
            actorId: tenant.operatorId,
            organizationId: tenant.orgId,
            centerId: tenant.centerAId,
            deviceId: operatorDeviceId,
          },
        ],
      });
    assert.ok(
      revokedDevRes.status === 401 || revokedDevRes.status === 403,
      `Expected 401/403 for revoked device, got ${revokedDevRes.status}`
    );

    // 8. Stale JWT omitting mobileDeviceId CANNOT sync under a REVOKED device ID either
    const staleJwtRevokedDevRes = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `k-rd-stale-${crypto.randomUUID()}`,
            aggregateType: 'CLIENT_NOTE',
            aggregateId: 'cn-rd-stale',
            operationType: 'CREATE',
            sequenceNumber: 1,
            payload: { note: 'revoked device without token claim' },
            actorType: 'STAFF',
            actorId: tenant.operatorId,
            organizationId: tenant.orgId,
            centerId: tenant.centerAId,
            deviceId: operatorDeviceId,
          },
        ],
      });
    assert.equal(staleJwtRevokedDevRes.status, 403);
    assert.equal(staleJwtRevokedDevRes.body.data.results[0].errorCode, 'MOBILE_DEVICE_REVOKED');

    // 9. Farmer spoofing Center B when assigned to Center A -> 403 CUSTOMER_CENTER_MISMATCH
    const farmerCrossCenterRes = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${farmer.customerToken}`)
      .send({
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `k-fxc-${crypto.randomUUID()}`,
            aggregateType: 'FARMER_DRAFT_NOTE',
            aggregateId: 'fn-xc',
            operationType: 'CREATE',
            sequenceNumber: 1,
            payload: { note: 'wrong center' },
            actorType: 'CUSTOMER',
            actorId: farmer.customerId,
            organizationId: tenant.orgId,
            centerId: tenant.centerBId,
            deviceId: 'dev-farmer-01',
          },
        ],
      });
    assert.equal(farmerCrossCenterRes.status, 403);
    assert.equal(farmerCrossCenterRes.body.data.results[0].errorCode, 'CUSTOMER_CENTER_MISMATCH');

    // 10. Suspended farmer in DB rejected even with valid unexpired JWT -> 403
    const tempSusFarmer = await seedApprovedFarmer(tenant, { centerId: tenant.centerAId });
    await tenant.tenantDb.query(
      `UPDATE customers SET status = 'SUSPENDED' WHERE id = $1;`,
      [tempSusFarmer.customerId]
    );
    const susFarmerRes = await api
      .post('/api/v1/sync/outbox/batch')
      .set('Authorization', `Bearer ${tempSusFarmer.customerToken}`)
      .send({
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `k-sf-${crypto.randomUUID()}`,
            aggregateType: 'FARMER_DRAFT_NOTE',
            aggregateId: 'fn-sf',
            operationType: 'CREATE',
            sequenceNumber: 1,
            payload: { note: 'suspended farmer' },
            actorType: 'CUSTOMER',
            actorId: tempSusFarmer.customerId,
            organizationId: tenant.orgId,
            centerId: tenant.centerAId,
            deviceId: 'dev-sf-01',
          },
        ],
      });
    assert.ok(susFarmerRes.status === 401 || susFarmerRes.status === 403);
  });

  it('fails closed with 503 if center-assignment verification database fails', async () => {
    const controlDb = tenantDbManager.getControlPlaneDb();
    const originalQuery = controlDb.query.bind(controlDb);

    // Seed a fresh staff & simulate control DB outage ONLY during user_center_assignments lookup
    const tempStaffId = crypto.randomUUID();
    const tempPhone = `+9193${crypto.randomInt(10000000, 89999999)}`;
    for (const db of [tenant.controlDb, tenant.tenantDb]) {
      await db.query(
        `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
         VALUES ($1, $2, $3, 'DB Outage Staff', $4, $5, 'COLLECTION_OPERATOR', 'ACTIVE', NOW(), NOW());`,
        [tempStaffId, tenant.orgId, `tmp-${tempStaffId.slice(0, 6)}`, `${tempStaffId}@test.local`, tempPhone]
      );
      await db.query(
        `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
         VALUES ($1, $2, $3, TRUE, NOW());`,
        [crypto.randomUUID(), tempStaffId, tenant.centerAId]
      );
    }
    const tempToken = tokenService.signToken({
      userId: tempStaffId,
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      role: 'COLLECTION_OPERATOR',
      actorType: 'STAFF',
      fullName: 'DB Outage Staff',
      phoneNumber: tempPhone,
    });

    controlDb.query = async (sql, params) => {
      if (typeof sql === 'string' && sql.includes('FROM user_center_assignments')) {
        throw new Error('SIMULATED_PG_CONNECTION_FAILURE');
      }
      return originalQuery(sql, params);
    };

    try {
      const failClosedRes = await api
        .post('/api/v1/sync/outbox/batch')
        .set('Authorization', `Bearer ${tempToken}`)
        .send({
          events: [
            {
              eventId: crypto.randomUUID(),
              idempotencyKey: `k-503-${crypto.randomUUID()}`,
              aggregateType: 'CLIENT_NOTE',
              aggregateId: 'cn-503',
              operationType: 'CREATE',
              sequenceNumber: 1,
              payload: { note: 'fail closed check' },
              actorType: 'STAFF',
              actorId: tempStaffId,
              organizationId: tenant.orgId,
              centerId: tenant.centerAId,
              deviceId: 'dev-503',
            },
          ],
        });
      assert.equal(failClosedRes.status, 503);
    } finally {
      controlDb.query = originalQuery;
    }
  });
});
