import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  api,
  seedIsolatedDairyTenant,
  tokenService,
  getCapturedTestOtp,
} from './test-harness.mjs';
import { db as controlDb } from '../dist/infrastructure/database/PostgresPool.js';
import { platformSchedulerCoordinator } from '../dist/application/services/PlatformSchedulerCoordinator.js';
import { unifiedAccountResolutionService } from '../dist/application/services/UnifiedAccountResolutionService.js';

async function seedStaffUser(tenant, role) {
  const id = crypto.randomUUID();
  const phone = `+9196${Math.floor(10000000 + Math.random() * 89999999)}`;
  await tenant.controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, mobile_number, normalized_mobile_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $6, $6, $7, $7, 'ACTIVE', NOW(), NOW());`,
    [id, tenant.orgId, `aud-${id.slice(0, 8)}`, `Audit ${role}`, `aud-${id.slice(0, 8)}@test.local`, phone, role]
  );
  await tenant.controlDb.query(
    `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
     VALUES ($1, $2, $3, TRUE, NOW());`,
    [crypto.randomUUID(), id, tenant.centerAId]
  );
  const token = tokenService.signToken({
    userId: id,
    organizationId: tenant.orgId,
    centerId: tenant.centerAId,
    role,
    actorType: 'STAFF',
    phoneNumber: phone,
  });
  return { id, phone, token };
}

describe('Final Audit — Dairy Admin Buyer Permissions, Revokes, Login Pipelines & Scheduler Coordinator', () => {
  it('1. Returns customers:buyer_read and customers:buyer_manage across Dairy Admin OTP login, Unified context select, and /dairy-admin/me', async () => {
    const dairy = await seedIsolatedDairyTenant({ dairyCode: 'AUDP1', adminRole: 'PRIMARY_DAIRY_ADMIN' });
    await controlDb.query(`UPDATE organizations SET status = 'ACTIVE', has_own_shop = FALSE WHERE id = $1;`, [dairy.orgId]);

    const pAdminRow = (await controlDb.query(`SELECT id, phone_number FROM users WHERE organization_id = $1 AND role = 'PRIMARY_DAIRY_ADMIN' LIMIT 1;`, [dairy.orgId])).rows[0];
    const rolesToCheck = [
      { role: 'PRIMARY_DAIRY_ADMIN', id: pAdminRow.id, phone: pAdminRow.phone_number, token: dairy.adminToken },
      { role: 'DAIRY_OWNER', ...(await seedStaffUser(dairy, 'DAIRY_OWNER')) },
      { role: 'DAIRY_ADMIN', ...(await seedStaffUser(dairy, 'DAIRY_ADMIN')) },
    ];

    for (const staff of rolesToCheck) {
      // A. Standard Dairy Admin OTP Login
      const reqRes = await api.post('/api/v1/auth/dairy-admin/otp/request').send({ mobileNumber: staff.phone });
      assert.equal(reqRes.status, 200);
      const otp = reqRes.body.previewOtp || getCapturedTestOtp(staff.phone, 'ADMIN_LOGIN');
      assert.ok(otp, 'OTP should be captured in strict test mode');
      const verRes = await api.post('/api/v1/auth/dairy-admin/otp/verify').send({ mobileNumber: staff.phone, otp });
      assert.equal(verRes.status, 200);
      assert.ok(verRes.body.user.permissions.includes('customers:buyer_read'), `${staff.role} missing customers:buyer_read on login`);
      assert.ok(verRes.body.user.permissions.includes('customers:buyer_manage'), `${staff.role} missing customers:buyer_manage on login`);

      // B. /auth/dairy-admin/me refresh
      const meRes = await api.get('/api/v1/auth/dairy-admin/me').set('Authorization', `Bearer ${verRes.body.token}`);
      assert.equal(meRes.status, 200);
      assert.ok(meRes.body.user.permissions.includes('customers:buyer_read'), `${staff.role} missing customers:buyer_read on /me`);
      assert.ok(meRes.body.user.permissions.includes('customers:buyer_manage'), `${staff.role} missing customers:buyer_manage on /me`);

      // C. Unified context resolution + selection
      const uReq = await api.post('/api/v1/auth/unified/otp/request').send({ mobileNumber: staff.phone });
      assert.equal(uReq.status, 200);
      const uOtp = uReq.body.previewOtp || getCapturedTestOtp(staff.phone, 'UNIFIED_AUTH');
      assert.ok(uOtp, 'Unified OTP should be captured in strict test mode');
      const uVer = await api.post('/api/v1/auth/unified/otp/verify').send({
        mobileNumber: staff.phone,
        otp: uOtp,
        deviceInstallation: {
          installationId: `inst-${crypto.randomBytes(6).toString('hex')}`,
          deviceCredential: `cred-${crypto.randomBytes(12).toString('hex')}`,
          deviceName: 'Audit Browser',
          platform: 'web',
        },
      });
      assert.equal(uVer.status, 200);
      const issuedPerms = uVer.body.user?.permissions || [];
      assert.ok(issuedPerms.includes('customers:buyer_read'), `${staff.role} missing customers:buyer_read on unified auth`);
      assert.ok(issuedPerms.includes('customers:buyer_manage'), `${staff.role} missing customers:buyer_manage on unified auth`);
    }

    // D. Center-bound COLLECTION_OPERATOR must NOT receive buyer permissions by default
    const operator = await seedStaffUser(dairy, 'COLLECTION_OPERATOR');
    const opMe = await api.get('/api/v1/auth/dairy-admin/me').set('Authorization', `Bearer ${operator.token}`);
    assert.equal(opMe.status, 200);
    assert.equal(opMe.body.user.permissions.includes('customers:buyer_manage'), false);
    const opPost = await api.post('/api/v1/customers/buyers').set('Authorization', `Bearer ${operator.token}`).send({
      fullName: 'Denied Buyer',
      mobileNumber: '9822099999',
    });
    assert.equal(opPost.status, 403);

    // E. Explicit DB REVOKE override on DAIRY_ADMIN is honored cleanly
    const admin = await seedStaffUser(dairy, 'DAIRY_ADMIN');
    await controlDb.query(
      `INSERT INTO staff_permission_grants (id, organization_id, user_id, permission_key, grant_type, reason, granted_by, granted_at, is_active)
       VALUES ($1, $2, $3, 'customers:buyer_manage', 'REVOKE', 'Audit test revoke', $4, NOW(), TRUE);`,
      [crypto.randomUUID(), dairy.orgId, admin.id, pAdminRow.id]
    );
    const revokedMe = await api.get('/api/v1/auth/dairy-admin/me').set('Authorization', `Bearer ${admin.token}`);
    assert.equal(revokedMe.status, 200);
    assert.equal(revokedMe.body.user.permissions.includes('customers:buyer_read'), true);
    assert.equal(revokedMe.body.user.permissions.includes('customers:buyer_manage'), false);
    const revokedPost = await api.post('/api/v1/customers/buyers').set('Authorization', `Bearer ${admin.token}`).send({
      fullName: 'Blocked Buyer',
      mobileNumber: '9822088888',
    });
    assert.equal(revokedPost.status, 403);

    // F. Double-revoke both buyer permissions -> neither returned
    await controlDb.query(
      `INSERT INTO staff_permission_grants (id, organization_id, user_id, permission_key, grant_type, reason, granted_by, granted_at, is_active)
       VALUES ($1, $2, $3, 'customers:buyer_read', 'REVOKE', 'Audit test revoke read', $4, NOW(), TRUE);`,
      [crypto.randomUUID(), dairy.orgId, admin.id, pAdminRow.id]
    );
    const bothRevokedMe = await api.get('/api/v1/auth/dairy-admin/me').set('Authorization', `Bearer ${admin.token}`);
    assert.equal(bothRevokedMe.body.user.permissions.includes('customers:buyer_read'), false);
    assert.equal(bothRevokedMe.body.user.permissions.includes('customers:buyer_manage'), false);

    assert.ok(unifiedAccountResolutionService);
  });

  it('2. Runs buyerSubscriptions and buyerExpiredReservations sweeps idempotently through PlatformSchedulerCoordinator and exposes health snapshot', async () => {
    const dairy = await seedIsolatedDairyTenant({ dairyCode: 'AUDSCH', adminRole: 'PRIMARY_DAIRY_ADMIN' });
    await controlDb.query(`UPDATE organizations SET status = 'ACTIVE', has_own_shop = FALSE WHERE id = $1;`, [dairy.orgId]);
    await dairy.tenantDb.query(
      `INSERT INTO dairy_sales_rate_configs (id, organization_id, center_id, milk_category, rate_per_liter, pricing_mode, version_number, is_active)
       VALUES ($1, $2, NULL, 'COW', 60.00, 'FLAT_PER_LITER', 1, TRUE);`,
      [crypto.randomUUID(), dairy.orgId]
    );
    await dairy.tenantDb.query(
      `INSERT INTO milk_tanks (id, organization_id, center_id, tank_code, tank_name, tank_type, milk_category, measurement_unit, capacity_quantity, current_quantity, held_quantity, is_active)
       VALUES ($1, $2, $3, 'T-COW-A', 'Cow Tank', 'CHILLER_VAT', 'COW', 'LITERS', 500, 100, 0, TRUE);`,
      [crypto.randomUUID(), dairy.orgId, dairy.centerAId]
    );

    const admin = await seedStaffUser(dairy, 'DAIRY_ADMIN');
    await api.put('/api/v1/dairy-store/delivery-policy').set('Authorization', `Bearer ${admin.token}`).send({
      deliveryEnabled: true,
      serviceablePinCodes: ['411009'],
      codEnabled: true,
      onlinePaymentEnabled: false,
      subscriptionsEnabled: true,
    });

    const saId = crypto.randomUUID();
    const saPhone = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;
    await controlDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, NULL, $2, 'Audit SA', $3, $4, 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE', NOW(), NOW());`,
      [saId, `audsa-${saId.slice(0, 8)}`, `audsa-${saId.slice(0, 8)}@test.local`, saPhone]
    );
    const saToken = tokenService.signToken({ userId: saId, role: 'SUPER_ADMIN', actorType: 'STAFF', phoneNumber: saPhone });

    const gId = crypto.randomUUID();
    const bmId = crypto.randomUUID();
    const bPhone = `+9194${Math.floor(10000000 + Math.random() * 89999999)}`;
    await controlDb.query(`INSERT INTO global_customer_identities (id, normalized_mobile_number, phone_verified_at) VALUES ($1, $2, NOW());`, [gId, bPhone]);
    await controlDb.query(
      `INSERT INTO customer_buyer_memberships (id, global_customer_id, organization_id, display_name, membership_status) VALUES ($1, $2, $3, 'Sched Buyer', 'ACTIVE');`,
      [bmId, gId, dairy.orgId]
    );
    const buyerToken = tokenService.signToken({
      userId: bmId,
      buyerMembershipId: bmId,
      globalCustomerId: gId,
      organizationId: dairy.orgId,
      role: 'MILK_BUYER',
      actorType: 'CUSTOMER',
      phoneNumber: bPhone,
    });

    const addr = (
      await api.post('/api/v1/buyer/addresses').set('Authorization', `Bearer ${buyerToken}`).send({
        label: 'HOME', houseBuilding: 'Flat 12', streetArea: 'Baner', city: 'Pune', pinCode: '411009',
      })
    ).body.data;
    const home = (await api.get('/api/v1/buyer/catalog/home').set('Authorization', `Bearer ${buyerToken}`)).body.data;
    const cowMilk = home.dairyMilk.find((m) => m.milkCategory === 'COW');

    const dueDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const subRes = await api.post('/api/v1/buyer/subscriptions').set('Authorization', `Bearer ${buyerToken}`).send({
      sourceType: 'DAIRY_MILK',
      productId: cowMilk.id,
      quantity: 1,
      frequency: 'DAILY',
      addressId: addr.id,
      startDate: dueDate,
    });
    assert.equal(subRes.status, 201);

    const run1 = await platformSchedulerCoordinator.runBuyerSubscriptionsSweepOnce(dueDate);
    assert.equal(run1.ordersCreated, 1);
    const run2 = await platformSchedulerCoordinator.runBuyerSubscriptionsSweepOnce(dueDate);
    assert.equal(run2.ordersCreated, 0);

    await platformSchedulerCoordinator.runBuyerExpiredReservationsSweepOnce();

    const statusRes = await api.get('/api/v1/platform/central-store/scheduler/status').set('Authorization', `Bearer ${saToken}`);
    assert.equal(statusRes.status, 200);
    assert.ok(statusRes.body.data.buyerSubscriptions.lastSuccessAt);
    assert.ok(statusRes.body.data.buyerExpiredReservations.lastSuccessAt);
  });
});
