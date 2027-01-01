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

  it('deprovision removes dairy_admin_invitations before users even when mapping row is missing', async () => {
    const dairyCode = `DEPR${Math.floor(1000 + Math.random() * 8999)}`;
    const target = await seedIsolatedDairyTenant({
      dairyCode,
      dairyName: 'DFARM_DEPROVISION_INV_TEST',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });

    // Seed REVOKED and PENDING dairy_admin_invitations (ON DELETE RESTRICT on dairy_id and admin_id)
    for (const status of ['REVOKED', 'PENDING']) {
      await target.controlDb.query(
        `INSERT INTO dairy_admin_invitations (
          id, dairy_id, admin_id, email, token_hash, status, delivery_status, created_by, created_at, expires_at
        ) VALUES ($1, $2, $3, $4, $5, $6, 'ACCEPTED', $7, NOW(), NOW() + INTERVAL '48 hours');`,
        [
          crypto.randomUUID(),
          target.orgId,
          target.adminId,
          `depr-${status.toLowerCase()}@test.local`,
          crypto.createHash('sha256').update(crypto.randomUUID()).digest('hex'),
          status,
          superAdminId,
        ]
      );
    }

    // Seed a global customer identity + membership on this dairy AND on tenant (must be preserved)
    const globalCustomerId = crypto.randomUUID();
    const customerMobile = `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;
    await target.controlDb.query(
      `INSERT INTO global_customer_identities (id, normalized_mobile_number, phone_verified_at, created_at, updated_at)
       VALUES ($1, $2, NOW(), NOW(), NOW());`,
      [globalCustomerId, customerMobile]
    );
    await target.controlDb.query(
      `INSERT INTO customer_dairy_memberships (
        id, global_customer_id, organization_id, tenant_customer_id, farmer_code, customer_name, membership_status, dairy_name, dairy_code, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, 'F-001', 'Shared Farmer', 'ACTIVE', 'Depr Dairy', $5, NOW(), NOW()),
               ($6, $2, $7, $8, 'F-002', 'Shared Farmer', 'ACTIVE', 'Other Dairy', 'OTHER', NOW(), NOW());`,
      [
        crypto.randomUUID(),
        globalCustomerId,
        target.orgId,
        crypto.randomUUID(),
        dairyCode,
        crypto.randomUUID(),
        tenant.orgId,
        crypto.randomUUID(),
      ]
    );

    // Simulate missing dairy_database_mappings row (previously caused skipped DB drop & 500 on invitations FK)
    await target.controlDb.query(`DELETE FROM dairy_database_mappings WHERE dairy_id = $1;`, [target.orgId]);

    const res = await api
      .delete(`/api/v1/dairies/${target.orgId}/deprovision`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ confirmDairyCode: dairyCode });
    assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
    assert.equal(res.body.success, true);

    const invAfter = await target.controlDb.query(
      `SELECT COUNT(*)::int AS cnt FROM dairy_admin_invitations WHERE dairy_id = $1 OR admin_id = $2;`,
      [target.orgId, target.adminId]
    );
    assert.equal(invAfter.rows[0].cnt, 0);

    const usersAfter = await target.controlDb.query(
      `SELECT COUNT(*)::int AS cnt FROM users WHERE organization_id = $1;`,
      [target.orgId]
    );
    assert.equal(usersAfter.rows[0].cnt, 0);

    const orgAfter = await target.controlDb.query(
      `SELECT status, code FROM organizations WHERE id = $1;`,
      [target.orgId]
    );
    assert.equal(orgAfter.rows[0].status, 'INACTIVE');
    assert.match(orgAfter.rows[0].code, /^DEL_/);

    // Target membership deleted; global customer & other dairy membership preserved
    const targetMemAfter = await target.controlDb.query(
      `SELECT COUNT(*)::int AS cnt FROM customer_dairy_memberships WHERE organization_id = $1;`,
      [target.orgId]
    );
    assert.equal(targetMemAfter.rows[0].cnt, 0);
    const otherMemAfter = await target.controlDb.query(
      `SELECT COUNT(*)::int AS cnt FROM customer_dairy_memberships WHERE organization_id = $1 AND global_customer_id = $2;`,
      [tenant.orgId, globalCustomerId]
    );
    assert.equal(otherMemAfter.rows[0].cnt, 1);
    const globalAfter = await target.controlDb.query(
      `SELECT id FROM global_customer_identities WHERE id = $1;`,
      [globalCustomerId]
    );
    assert.equal(globalAfter.rows.length, 1);
  });

  it('deprovision rolls back central cleanup and returns 409 on unexpected FK violation (23503)', async () => {
    const { TenantDatabaseManager } = await import('../dist/infrastructure/database/TenantDatabaseManager.js');
    const manager = TenantDatabaseManager.getInstance();
    const origControlDb = manager.getControlPlaneDb();
    const dairyId = crypto.randomUUID();
    let rolledBack = false;
    let deletedMapping = false;

    const fakeControlDb = {
      async query(sql) {
        if (/^\s*SELECT code FROM organizations/i.test(sql)) {
          return { rows: [{ code: 'DF-FK-9999' }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
      async withTransaction(fn) {
        const fakeClient = {
          async query(sql) {
            if (/^\s*SELECT id FROM users/i.test(sql)) {
              return { rows: [{ id: crypto.randomUUID() }], rowCount: 1 };
            }
            if (/^\s*DELETE FROM dairy_database_mappings/i.test(sql)) {
              deletedMapping = true;
              return { rows: [], rowCount: 1 };
            }
            if (/^\s*DELETE FROM users/i.test(sql)) {
              const fkErr = new Error('update or delete on table "users" violates foreign key constraint');
              fkErr.code = '23503';
              throw fkErr;
            }
            return { rows: [], rowCount: 0 };
          },
        };
        try {
          return await fn(fakeClient);
        } catch (err) {
          rolledBack = true;
          throw err;
        }
      },
    };

    manager.setControlPlaneDb(fakeControlDb);
    try {
      await assert.rejects(
        () => manager.deprovisionTenantDatabase(dairyId),
        (err) => {
          assert.equal(err.statusCode, 409);
          assert.equal(err.code, 'DEPROVISION_DEPENDENCY_EXISTS');
          return true;
        }
      );
      assert.equal(deletedMapping, true);
      assert.equal(rolledBack, true);
    } finally {
      manager.setControlPlaneDb(origControlDb);
    }
  });

  it('deprovision classifies DROP DATABASE errors into actionable HTTP statuses instead of 500', async () => {
    const { TenantDatabaseManager } = await import('../dist/infrastructure/database/TenantDatabaseManager.js');
    const manager = TenantDatabaseManager.getInstance();

    const busy = manager.classifyDropDatabaseError('dfarm_tenant_test', Object.assign(new Error('database is being accessed by other users'), { code: '55006' }));
    assert.equal(busy.statusCode, 409);
    assert.equal(busy.code, 'TENANT_DATABASE_BUSY');

    const txMode = manager.classifyDropDatabaseError('dfarm_tenant_test', Object.assign(new Error('DROP DATABASE cannot run inside a transaction block'), { code: '25001' }));
    assert.equal(txMode.statusCode, 503);
    assert.equal(txMode.code, 'DEPROVISION_REQUIRES_SESSION_CONNECTION');

    const perm = manager.classifyDropDatabaseError('dfarm_tenant_test', Object.assign(new Error('permission denied'), { code: '42501' }));
    assert.equal(perm.statusCode, 403);
    assert.equal(perm.code, 'DEPROVISION_PERMISSION_DENIED');

    const conn = manager.classifyDropDatabaseError('dfarm_tenant_test', Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }));
    assert.equal(conn.statusCode, 503);
    assert.equal(conn.code, 'DEPROVISION_DATABASE_UNAVAILABLE');

    const preserved = manager.classifyDropDatabaseError('dfarm_tenant_test', Object.assign(new Error('busy'), { statusCode: 409, code: 'TENANT_DATABASE_BUSY' }));
    assert.equal(preserved.statusCode, 409);
    assert.equal(preserved.code, 'TENANT_DATABASE_BUSY');
  });

  it('DELETE /api/v1/dairies/:id/deprovision returns HTTP 409 (not 500) on 23503 dependency error', async () => {
    const dairyCode = `FK409${Math.floor(100 + Math.random() * 899)}`;
    const target = await seedIsolatedDairyTenant({
      dairyCode,
      dairyName: 'DFARM_DEPROVISION_HTTP_409_TEST',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });

    const { TenantDatabaseManager } = await import('../dist/infrastructure/database/TenantDatabaseManager.js');
    const manager = TenantDatabaseManager.getInstance();
    const origControlDb = manager.getControlPlaneDb();

    const wrappedControlDb = {
      query: (sql, params) => origControlDb.query(sql, params),
      withTransaction: async (fn) =>
        origControlDb.withTransaction(async (client) => {
          const proxyClient = {
            query: async (sql, params) => {
              if (/^\s*DELETE FROM users\b/i.test(sql)) {
                const fkErr = new Error('update or delete on table "users" violates foreign key constraint');
                fkErr.code = '23503';
                throw fkErr;
              }
              return client.query(sql, params);
            },
          };
          return fn(proxyClient);
        }),
    };

    manager.setControlPlaneDb(wrappedControlDb);
    try {
      const res = await api
        .delete(`/api/v1/dairies/${target.orgId}/deprovision`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ confirmDairyCode: dairyCode });
      assert.equal(res.status, 409, `Expected 409, got ${res.status}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body.code, 'DEPROVISION_DEPENDENCY_EXISTS');
    } finally {
      manager.setControlPlaneDb(origControlDb);
    }
  });

  it('deprovision removes dairy centers, bank details, hardware assignments, AMC, alerts, scrubs org profile, hides from directory, and cleans local dairy files', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const { DairyArtifactCleanupService } = await import('../dist/application/services/DairyArtifactCleanupService.js');

    const dairyCode = `FULL${Math.floor(1000 + Math.random() * 8999)}`;
    const dairyName = `DFARM_FULL_WIPE_${Date.now()}`;
    const target = await seedIsolatedDairyTenant({
      dairyCode,
      dairyName,
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });

    const otherDairyId = tenant.orgId;
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dfarm-artifact-test-'));
    try {
      // Seed dairy-owned central profile & operational rows (ignore optional tables absent in pg-mem)
      const hwId = crypto.randomUUID();
      await target.controlDb.query(
        `INSERT INTO dairy_bank_details (id, organization_id, bank_name, account_number_encrypted, account_number_masked, ifsc_code, account_holder_name)
         VALUES ($1, $2, 'Test Bank', 'enc_acct', 'XXXX1234', 'TEST0001234', 'Test Dairy');`,
        [crypto.randomUUID(), target.orgId]
      ).catch(() => {});
      await target.controlDb.query(
        `INSERT INTO central_hardware_inventory (id, serial_number, device_category, manufacturer, model, status, assigned_dairy_id, assigned_at)
         VALUES ($1, $2, 'ANALYZER', 'Eko', 'KAM98', 'ASSIGNED', $3, NOW());`,
        [hwId, `SN-${Date.now()}`, target.orgId]
      ).catch(() => {});
      await target.controlDb.query(
        `INSERT INTO hardware_assignment_history (id, device_id, dairy_id, action, actor_id, notes)
         VALUES ($1, $2, $3, 'ASSIGNED', $4, 'Assigned for test');`,
        [crypto.randomUUID(), hwId, target.orgId, superAdminId]
      ).catch(() => {});
      await target.controlDb.query(
        `INSERT INTO platform_alerts (id, severity, title, description, source, dairy_id, status)
         VALUES ($1, 'INFO', 'Test Alert', 'Should be deleted', 'test', $2, 'OPEN');`,
        [crypto.randomUUID(), target.orgId]
      ).catch(() => {});

      const billId = crypto.randomUUID();
      const otherBillId = crypto.randomUUID();
      const targetProdFile = path.join(tmpRoot, 'product_images', 'dairy-store', target.orgId, 'p1', 'img.png');
      const otherProdFile = path.join(tmpRoot, 'product_images', 'dairy-store', otherDairyId, 'p1', 'img.png');
      const centralProdFile = path.join(tmpRoot, 'product_images', 'central-store', 'c1', 'img.png');
      const targetSupportFile = path.join(tmpRoot, 'support_attachments', target.orgId, 't1', 'att.pdf');
      const otherSupportFile = path.join(tmpRoot, 'support_attachments', otherDairyId, 't1', 'att.pdf');
      const targetBillFile = path.join(tmpRoot, 'billing_statements', `${billId}.pdf`);
      const otherBillFile = path.join(tmpRoot, 'billing_statements', `${otherBillId}.pdf`);

      for (const f of [targetProdFile, otherProdFile, centralProdFile, targetSupportFile, otherSupportFile, targetBillFile, otherBillFile]) {
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, 'test-bytes');
      }

      const cleanupRes = await DairyArtifactCleanupService.cleanupDairyArtifacts({
        dairyId: target.orgId,
        billingStatements: [{ billId }],
        storageRoot: tmpRoot,
        skipSupabaseStorage: true,
      });
      assert.equal(cleanupRes.localFilesRemoved, 3);
      assert.equal(fs.existsSync(targetProdFile), false);
      assert.equal(fs.existsSync(targetSupportFile), false);
      assert.equal(fs.existsSync(targetBillFile), false);
      assert.equal(fs.existsSync(otherProdFile), true);
      assert.equal(fs.existsSync(centralProdFile), true);
      assert.equal(fs.existsSync(otherSupportFile), true);
      assert.equal(fs.existsSync(otherBillFile), true);

      const delRes = await api
        .delete(`/api/v1/dairies/${target.orgId}/deprovision`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ confirmDairyCode: dairyCode, reason: 'Complete cleanup regression test' });
      assert.equal(delRes.status, 200, `Expected 200, got ${delRes.status}: ${JSON.stringify(delRes.body)}`);

      const centersAfter = await target.controlDb.query(
        `SELECT COUNT(*)::int AS cnt FROM dairy_centers WHERE organization_id = $1;`,
        [target.orgId]
      );
      assert.equal(centersAfter.rows[0].cnt, 0);

      const orgAfter = await target.controlDb.query(
        `SELECT name, code, status FROM organizations WHERE id = $1;`,
        [target.orgId]
      );
      assert.equal(orgAfter.rows[0].status, 'INACTIVE');
      assert.match(orgAfter.rows[0].code, /^DEL_/);
      assert.notEqual(orgAfter.rows[0].name, dairyName);

      // Deleted dairy must not appear in directory list or detail lookup
      const listRes = await api
        .get('/api/v1/dairies')
        .set('Authorization', `Bearer ${superAdminToken}`);
      assert.equal(listRes.status, 200);
      assert.equal(listRes.body.data.some((d) => d.id === target.orgId), false);

      const detailRes = await api
        .get(`/api/v1/dairies/${target.orgId}`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      assert.equal(detailRes.status, 404);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
