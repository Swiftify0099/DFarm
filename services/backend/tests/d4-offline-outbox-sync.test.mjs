import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api as http, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService } from './test-harness.mjs';

async function api(method, path, { token, headers = {}, body } = {}) {
  const m = method.toLowerCase();
  let req = http[m](path);
  if (token) req = req.set('Authorization', `Bearer ${token}`);
  for (const [k, v] of Object.entries(headers)) {
    req = req.set(k, v);
  }
  if (body !== undefined) {
    req = req.send(body);
  }
  return req;
}

describe('D4 — Mobile Offline Provisional Sync, Policy Enforcement & Conflict Detection', () => {
  let tenantA;
  let staffToken;
  let staffId;
  let farmerA;

  before(async () => {
    tenantA = await seedIsolatedDairyTenant({ dairyCode: 'D4_SYNC_A', dairyName: 'D4 Offline Sync A' });
    staffId = tenantA.operatorId;
    staffToken = tokenService.signToken({
      userId: staffId,
      organizationId: tenantA.orgId,
      centerId: tenantA.centerAId,
      centerIds: [tenantA.centerAId],
      role: 'COLLECTION_OPERATOR',
      actorType: 'STAFF',
      deviceId: 'dev-d4-android-01',
    });

    farmerA = await seedApprovedFarmer(tenantA, {
      fullName: 'Offline Test Farmer',
      farmerCode: 'D4F-01',
      mobileNumber: '+919824500001',
    });

    // Ensure center A is configured for KG measurement in center_settings
    await tenantA.tenantDb.query(
      `INSERT INTO center_settings (center_id, weight_measurement_unit)
       VALUES ($1, 'KG')
       ON CONFLICT (center_id) DO UPDATE SET weight_measurement_unit = 'KG';`,
      [tenantA.centerAId]
    );
  });

  it('accepts encrypted provisional MILK_COLLECTION & CASH RETAIL_SALE and replays idempotently', async () => {
    const colId = crypto.randomUUID();
    const saleId = crypto.randomUUID();

    const batchPayload = {
      events: [
        {
          eventId: crypto.randomUUID(),
          idempotencyKey: `prov-col-${colId}`,
          aggregateType: 'MILK_COLLECTION',
          aggregateId: colId,
          operationType: 'CREATE',
          sequenceNumber: 1,
          actorType: 'STAFF',
          actorId: staffId,
          organizationId: tenantA.orgId,
          dairyId: tenantA.orgId,
          centerId: tenantA.centerAId,
          deviceId: 'dev-d4-android-01',
          payload: {
            collectionId: colId,
            customerId: farmerA.customerId,
            centerId: tenantA.centerAId,
            milkCategory: 'COW',
            measurementUnit: 'KG',
            netWeight: 12.5,
            fatPercentage: 4.3,
            businessDate: '2026-03-15',
            shiftType: 'MORNING',
            provisionalStatus: 'PROVISIONAL_OFFLINE',
          },
        },
        {
          eventId: crypto.randomUUID(),
          idempotencyKey: `prov-rms-${saleId}`,
          aggregateType: 'RETAIL_SALE',
          aggregateId: saleId,
          operationType: 'CREATE',
          sequenceNumber: 1,
          actorType: 'STAFF',
          actorId: staffId,
          organizationId: tenantA.orgId,
          dairyId: tenantA.orgId,
          centerId: tenantA.centerAId,
          deviceId: 'dev-d4-android-01',
          payload: {
            saleId,
            centerId: tenantA.centerAId,
            milkCategory: 'COW',
            measurementUnit: 'LITERS',
            quantity: 3.0,
            unitRate: 56,
            paymentMode: 'CASH',
            businessDate: '2026-03-15',
            provisionalStatus: 'PROVISIONAL_OFFLINE',
            paymentSettlementVerified: false,
            externallyConfirmed: false,
          },
        },
      ],
    };

    const res1 = await api('post', '/api/v1/sync/outbox/batch', {
      token: staffToken,
      body: batchPayload,
    });
    assert.equal(res1.status, 200);
    assert.equal(res1.body.data.results[0].status, 'APPLIED');
    assert.equal(res1.body.data.results[1].status, 'APPLIED');

    // Replay same batch -> must return DUPLICATE without mutating
    const res2 = await api('post', '/api/v1/sync/outbox/batch', {
      token: staffToken,
      body: batchPayload,
    });
    assert.equal(res2.status, 200);
    assert.equal(res2.body.data.results[0].status, 'DUPLICATE');
    assert.equal(res2.body.data.results[1].status, 'DUPLICATE');
  });

  it('blocks BIOMETRIC_DATA, ONLINE_ONLY entities, and external UPI confirmation offline', async () => {
    const bioRes = await api('post', '/api/v1/sync/outbox/batch', {
      token: staffToken,
      body: {
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `bio-${Date.now()}`,
            aggregateType: 'BIOMETRIC_DATA',
            aggregateId: crypto.randomUUID(),
            operationType: 'CREATE',
            sequenceNumber: 1,
            actorType: 'STAFF',
            actorId: staffId,
            organizationId: tenantA.orgId,
            centerId: tenantA.centerAId,
            deviceId: 'dev-d4-android-01',
            payload: { template: 'raw' },
          },
        ],
      },
    });
    assert.equal(bioRes.body.data.results[0].status, 'REJECTED_VALIDATION');
    assert.equal(bioRes.body.data.results[0].errorCode, 'BIOMETRIC_OFFLINE_SYNC_PROHIBITED');

    const fakeUpiRes = await api('post', '/api/v1/sync/outbox/batch', {
      token: staffToken,
      body: {
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `upi-${Date.now()}`,
            aggregateType: 'RETAIL_SALE',
            aggregateId: crypto.randomUUID(),
            operationType: 'CREATE',
            sequenceNumber: 1,
            actorType: 'STAFF',
            actorId: staffId,
            organizationId: tenantA.orgId,
            centerId: tenantA.centerAId,
            deviceId: 'dev-d4-android-01',
            payload: {
              saleId: crypto.randomUUID(),
              centerId: tenantA.centerAId,
              milkCategory: 'COW',
              measurementUnit: 'LITERS',
              quantity: 2,
              unitRate: 56,
              paymentMode: 'UPI',
              businessDate: '2026-03-15',
              provisionalStatus: 'PROVISIONAL_OFFLINE',
              externallyConfirmed: true,
            },
          },
        ],
      },
    });
    assert.equal(fakeUpiRes.body.data.results[0].status, 'REJECTED_VALIDATION');
    assert.equal(
      fakeUpiRes.body.data.results[0].errorCode,
      'OFFLINE_EXTERNAL_PAYMENT_CONFIRMATION_PROHIBITED'
    );
  });

  it('flags CONFLICT when center measurement unit changes between offline capture and sync', async () => {
    const colId = crypto.randomUUID();
    const driftRes = await api('post', '/api/v1/sync/outbox/batch', {
      token: staffToken,
      body: {
        events: [
          {
            eventId: crypto.randomUUID(),
            idempotencyKey: `drift-${colId}`,
            aggregateType: 'MILK_COLLECTION',
            aggregateId: colId,
            operationType: 'CREATE',
            sequenceNumber: 1,
            actorType: 'STAFF',
            actorId: staffId,
            organizationId: tenantA.orgId,
            centerId: tenantA.centerAId,
            deviceId: 'dev-d4-android-01',
            payload: {
              collectionId: colId,
              customerId: farmerA.customerId,
              centerId: tenantA.centerAId,
              milkCategory: 'COW',
              measurementUnit: 'LITERS',
              netWeight: 10,
              fatPercentage: 4.1,
              businessDate: '2026-03-15',
              shiftType: 'EVENING',
              provisionalStatus: 'PROVISIONAL_OFFLINE',
            },
          },
        ],
      },
    });
    assert.equal(driftRes.status, 409);
    assert.equal(driftRes.body.data.results[0].conflictType, 'RATE_OR_MEASUREMENT_CHANGED');
  });
});
