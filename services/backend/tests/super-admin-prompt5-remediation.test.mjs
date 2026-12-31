import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, tokenService } from './test-harness.mjs';
import { getDefaultPermissionsForRole } from '@dfarm/shared-types';
import { loadEnv } from '../dist/config/env.js';

const PLATFORM_ORG_ID = '00000000-0000-0000-0000-000000000001';

describe('Prompt 5 — Super Admin Security & Integrity Remediation Regressions', () => {
  let tenant;
  let superAdminToken;
  let superAdminId;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({
      dairyCode: `P5QA${Math.floor(1000 + Math.random() * 8999)}`,
      dairyName: 'DFARM_QA_2026_P5_REGRESSION',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });

    superAdminId = crypto.randomUUID();
    await tenant.controlDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, $2, $3, 'DFARM QA Super Admin', $4, '+919900000099', 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE', NOW(), NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [superAdminId, PLATFORM_ORG_ID, `sa-p5-${Date.now()}`, `sa-p5-${Date.now()}@test.local`]
    );

    superAdminToken = tokenService.signToken({
      userId: superAdminId,
      organizationId: PLATFORM_ORG_ID,
      role: 'SUPER_ADMIN',
      actorType: 'STAFF',
      fullName: 'DFARM QA Super Admin',
      phoneNumber: '+919900000099',
    });
  });

  it('SA-BUG-000: loadEnv refuses remote database host when NODE_ENV=test', () => {
    assert.throws(
      () =>
        loadEnv({
          NODE_ENV: 'test',
          SUPABASE_URL: 'http://127.0.0.1:54321',
          SUPABASE_ANON_KEY: 'test-anon-key-0123456789',
          SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key-0123456789',
          DATABASE_URL: 'postgresql://user:pass@aws-0.pooler.supabase.com:6543/postgres',
        }),
      /NODE_ENV=test refuses non-local database host/
    );
  });

  it('SA-BUG-002: PLATFORM_OPERATOR default permissions exclude platform:admin', () => {
    const perms = getDefaultPermissionsForRole('PLATFORM_OPERATOR');
    assert.equal(perms.includes('platform:admin'), false);
    assert.equal(perms.includes('dairies:read'), true);
  });

  it('SA-BUG-005: deprovision rejects missing, empty, or mismatched confirmDairyCode with 400', async () => {
    const missing = await api
      .delete(`/api/v1/dairies/${tenant.orgId}/deprovision`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({});
    assert.equal(missing.status, 400);
    assert.equal(missing.body.code, 'CONFIRMATION_CODE_REQUIRED');

    const mismatch = await api
      .delete(`/api/v1/dairies/${tenant.orgId}/deprovision`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ confirmDairyCode: 'WRONG-CODE' });
    assert.equal(mismatch.status, 400);
    assert.equal(mismatch.body.code, 'CONFIRMATION_CODE_MISMATCH');
  });

  it('SA-BUG-006: Platform Federation org cannot be suspended, reactivated, or deprovisioned', async () => {
    const s = await api
      .post(`/api/v1/dairies/${PLATFORM_ORG_ID}/suspend`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ reason: 'Should always be forbidden by backend guard' });
    assert.equal(s.status, 403);
    assert.equal(s.body.code, 'PLATFORM_ORG_FORBIDDEN');

    const r = await api
      .post(`/api/v1/dairies/${PLATFORM_ORG_ID}/reactivate`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ reason: 'Should always be forbidden' });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'PLATFORM_ORG_FORBIDDEN');

    const d = await api
      .delete(`/api/v1/dairies/${PLATFORM_ORG_ID}/deprovision`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ confirmDairyCode: 'DF-PLATFORM' });
    assert.equal(d.status, 403);
    assert.equal(d.body.code, 'PLATFORM_ORG_FORBIDDEN');
  });

  it('SA-BUG-019: suspend rejects missing or short reason (< 10 chars)', async () => {
    const shortRes = await api
      .post(`/api/v1/dairies/${tenant.orgId}/suspend`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ reason: 'short' });
    assert.equal(shortRes.status, 400);
    assert.equal(shortRes.body.code, 'SUSPENSION_REASON_REQUIRED');
  });

  it('SA-BUG-013: POST /super-admin/audit rejects direct arbitrary audit forgery', async () => {
    const res = await api
      .post('/api/v1/super-admin/audit')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        action: 'FAKE_FORGED_EVENT',
        entityType: 'ORGANIZATION',
        entityId: tenant.orgId,
      });
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'AUDIT_DIRECT_WRITE_FORBIDDEN');
  });

  it('SA-BUG-008: AMC verify-payment requires signature and fails closed without RAZORPAY_KEY_SECRET', async () => {
    const prevSecret = process.env.RAZORPAY_KEY_SECRET;
    delete process.env.RAZORPAY_KEY_SECRET;
    try {
      const noSig = await api
        .post(`/api/v1/super-admin/amc/subscriptions/${crypto.randomUUID()}/verify-payment`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ razorpayPaymentId: 'pay_fake_001' });
      assert.equal(noSig.status, 400);
      assert.equal(noSig.body.code, 'RAZORPAY_SIGNATURE_REQUIRED');

      const withFakeSig = await api
        .post(`/api/v1/super-admin/amc/subscriptions/${crypto.randomUUID()}/verify-payment`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ razorpayPaymentId: 'pay_fake_001', razorpaySignature: 'deadbeef' });
      // Either 404 (sub missing) or 503 (secret missing), never 200 PAID!
      assert.ok([404, 503].includes(withFakeSig.status), `Unexpected status ${withFakeSig.status}`);
    } finally {
      if (prevSecret !== undefined) process.env.RAZORPAY_KEY_SECRET = prevSecret;
    }
  });

  it('SA-BUG-001: dedicated /auth/super-admin/otp/request rejects DAIRY_ADMIN mobile', async () => {
    const adminRow = await tenant.controlDb.query(
      'SELECT phone_number FROM users WHERE id = $1 LIMIT 1;',
      [tenant.adminId]
    );
    const cleanTenDigit = String(adminRow.rows[0].phone_number).replace(/^\+91/, '');
    const res = await api
      .post('/api/v1/auth/super-admin/otp/request')
      .set('X-Client-App', 'dfarm-super-admin')
      .send({ mobileNumber: cleanTenDigit, portal: 'dfarm-super-admin' });
    assert.ok([401, 403].includes(res.status), `Expected 401/403, got ${res.status}`);
  });

  it('SA-BUG-010: GET /super-admin/audit supports dairyId and search scoping', async () => {
    await tenant.controlDb.query(
      `INSERT INTO platform_audit_logs (id, actor_id, actor_role, actor_name, action, entity_type, entity_id, details, ip_address, status, created_at)
       VALUES ($1, $2, 'SUPER_ADMIN', 'QA Actor', 'DAIRY_CREATED', 'ORGANIZATION', $3, $4::jsonb, '127.0.0.1', 'SUCCESS', NOW()),
              ($5, $2, 'SUPER_ADMIN', 'QA Actor', 'DAIRY_CREATED', 'ORGANIZATION', $6, $7::jsonb, '127.0.0.1', 'SUCCESS', NOW());`,
      [
        crypto.randomUUID(),
        superAdminId,
        tenant.orgId,
        JSON.stringify({ dairyId: tenant.orgId, dairyName: 'Target Dairy' }),
        crypto.randomUUID(),
        crypto.randomUUID(),
        JSON.stringify({ dairyId: crypto.randomUUID(), dairyName: 'Other Dairy' }),
      ]
    );
    const res = await api
      .get(`/api/v1/super-admin/audit?dairyId=${tenant.orgId}&search=DAIRY_CREATED`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.length, 1);
    assert.equal(res.body.data[0].entityId, tenant.orgId);
  });

  it('SA-BUG-003: publishing nonexistent/mismatched global policy version returns 404 (no fake success)', async () => {
    const rateRes = await api
      .post(`/api/v1/super-admin/policies/rate/${crypto.randomUUID()}/versions/${crypto.randomUUID()}/publish`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({});
    assert.ok([404, 503].includes(rateRes.status), `Expected 404/503, got ${rateRes.status}`);

    const fatRes = await api
      .post(`/api/v1/super-admin/policies/fat-snf/${crypto.randomUUID()}/versions/${crypto.randomUUID()}/publish`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({});
    assert.ok([404, 503].includes(fatRes.status), `Expected 404/503, got ${fatRes.status}`);
  });

  it('SA-BUG-020: PATCH /dairies/:id/location rejects invalid latitude/longitude bounds', async () => {
    const badLat = await api
      .patch(`/api/v1/dairies/${tenant.orgId}/location`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ latitude: 120, longitude: 73.85 });
    assert.equal(badLat.status, 400);
    assert.equal(badLat.body.code, 'INVALID_LATITUDE');

    const badLng = await api
      .patch(`/api/v1/dairies/${tenant.orgId}/location`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ latitude: 18.52, longitude: -200 });
    assert.equal(badLng.status, 400);
    assert.equal(badLng.body.code, 'INVALID_LONGITUDE');
  });

  it('SA-BUG-024: dashboard metrics count ACTIVE unactivated orgs in onboarding pipeline', async () => {
    await tenant.controlDb.query(
      'UPDATE organizations SET primary_admin_activated = FALSE WHERE id = $1;',
      [tenant.orgId]
    );
    const res = await api
      .get('/api/v1/super-admin/dashboard/metrics')
      .set('Authorization', `Bearer ${superAdminToken}`);
    assert.equal(res.status, 200);
    assert.ok(Number(res.body.data.pendingOnboardingDairies) >= 1);
  });
});
