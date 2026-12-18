import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, tokenService, seedIsolatedDairyTenant, seedApprovedFarmer } from './test-harness.mjs';

const { HmacJwtTokenService } = await import('../dist/infrastructure/security/HmacJwtTokenService.js');
const { verifyJwt } = await import('../dist/jwt.js');

function getPhoneDigits10(phone) {
  return String(phone).replace(/\D/g, '').slice(-10);
}

test('DFarm Global 401 Auth & Token Lifecycle Regression Suite', async (t) => {
  const tenantA = await seedIsolatedDairyTenant({
    dairyCode: 'DFAUTH1',
    dairyName: 'Auth Dairy A',
    adminRole: 'PRIMARY_DAIRY_ADMIN',
  });
  const tenantB = await seedIsolatedDairyTenant({
    dairyCode: 'DFAUTH2',
    dairyName: 'Auth Dairy B',
    adminRole: 'PRIMARY_DAIRY_ADMIN',
  });
  const farmerA = await seedApprovedFarmer(tenantA);

  const superAdminToken = tokenService.signToken({
    userId: '00000000-0000-0000-0000-000000000099',
    organizationId: '00000000-0000-0000-0000-000000000001',
    role: 'SUPER_ADMIN',
    actorType: 'STAFF',
    tokenType: 'access',
  });

  await t.test('1. Public routes remain accessible without authentication', async () => {
    const live = await api.get('/health/live');
    assert.equal(live.status, 200);
    assert.equal(live.body.success, true);

    const authHealth = await api.get('/api/v1/auth/health');
    assert.equal(authHealth.status, 200);
    assert.equal(authHealth.body.success, true);

    const nearby = await api.get('/api/v1/dairies/nearby');
    assert.equal(nearby.status, 200);

    const privacy = await api.get('/privacy');
    assert.equal(privacy.status, 200);
    assert.match(privacy.headers['content-type'] || '', /text\/html/i);
    assert.match(privacy.text, /Privacy Policy/i);
    assert.match(privacy.text, /facial recognition templates/i);
    assert.match(privacy.text, /\/account-deletion/i);

    const deletion = await api.get('/account-deletion');
    assert.equal(deletion.status, 200);
    assert.match(deletion.headers['content-type'] || '', /text\/html/i);
    assert.match(deletion.text, /Account &amp; Data Deletion/i);
    assert.match(deletion.text, /Request Account &amp; Biometric Deletion/i);

    const deletionAlias = await api.get('/delete-account');
    assert.equal(deletionAlias.status, 200);
  });

  await t.test('2. Valid login via Admin OTP produces working access + refresh tokens and passes all app endpoints', async () => {
    const adminRow = await tenantA.controlDb.query(
      `SELECT phone_number FROM users WHERE id = $1 LIMIT 1;`,
      [tenantA.adminId]
    );
    const phone = adminRow.rows[0].phone_number;

    const reqOtp = await api.post('/api/v1/auth/admin/otp/request').send({ mobileNumber: getPhoneDigits10(phone) });
    assert.equal(reqOtp.status, 200);
    assert.equal(reqOtp.body.success, true);
    assert.ok(reqOtp.body.previewOtp);

    const verifyOtp = await api.post('/api/v1/auth/admin/otp/verify').send({
      mobileNumber: getPhoneDigits10(phone),
      otp: reqOtp.body.previewOtp,
    });
    assert.equal(verifyOtp.status, 200);
    assert.equal(verifyOtp.body.success, true);
    assert.ok(verifyOtp.body.token);
    assert.ok(verifyOtp.body.refreshToken);

    const accessToken = verifyOtp.body.token;
    const refreshToken = verifyOtp.body.refreshToken;

    // Cross-verifier consistency: jwt.ts verifyJwt must accept HmacJwtTokenService access token
    const decodedViaJwtTs = verifyJwt(accessToken);
    assert.equal(decodedViaJwtTs.userId, tenantA.adminId);

    // Representative protected endpoints across Dairy Admin, Collection, Super Admin, Customer
    const [meRes, dashRes, billRes, collRes, saRes, custRes] = await Promise.all([
      api.get('/api/v1/auth/admin/me').set('Authorization', `Bearer ${accessToken}`),
      api.get('/api/v1/dashboard/summary').set('Authorization', `Bearer ${accessToken}`),
      api.get('/api/v1/billing/periods').set('Authorization', `Bearer ${accessToken}`),
      api.get('/api/v1/collections/sessions').set('Authorization', `Bearer ${tenantA.operatorToken}`),
      api.get('/api/v1/super-admin/dashboard/metrics').set('Authorization', `Bearer ${superAdminToken}`),
      api.get('/api/v1/customers/memberships').set('Authorization', `Bearer ${farmerA.customerToken}`),
    ]);

    assert.equal(meRes.status, 200);
    assert.equal(dashRes.status, 200);
    assert.equal(billRes.status, 200);
    assert.equal(collRes.status, 200);
    assert.equal(saRes.status, 200);
    assert.equal(custRes.status, 200);

    // Parallel authenticated requests succeed simultaneously
    const parallel = await Promise.all(
      Array.from({ length: 5 }, () =>
        api.get('/api/v1/customers').set('Authorization', `Bearer ${accessToken}`)
      )
    );
    for (const r of parallel) {
      assert.equal(r.status, 200);
    }

    // Valid refresh token rotates tokens and rejects replay of old refresh token
    const refreshRes = await api.post('/api/v1/auth/refresh-token').send({ refreshToken });
    assert.equal(refreshRes.status, 200);
    assert.ok(refreshRes.body.accessToken);
    assert.ok(refreshRes.body.refreshToken);
    assert.notEqual(refreshRes.body.refreshToken, refreshToken);

    const replayRes = await api.post('/api/v1/auth/refresh-token').send({ refreshToken });
    assert.equal(replayRes.status, 401);

    // Logout revokes both access and refresh tokens
    const logoutRes = await api
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${refreshRes.body.accessToken}`)
      .send({ refreshToken: refreshRes.body.refreshToken });
    assert.equal(logoutRes.status, 200);

    const postLogoutMe = await api
      .get('/api/v1/auth/admin/me')
      .set('Authorization', `Bearer ${refreshRes.body.accessToken}`);
    assert.equal(postLogoutMe.status, 401);

    const postLogoutRefresh = await api
      .post('/api/v1/auth/refresh-token')
      .send({ refreshToken: refreshRes.body.refreshToken });
    assert.equal(postLogoutRefresh.status, 401);
  });

  await t.test('3. Missing, malformed, invalid-signature, expired, and invalid-refresh tokens return 401', async () => {
    const missingPres = await api.get('/api/v1/auth/admin/me');
    assert.equal(missingPres.status, 401);

    const missingMod = await api.get('/api/v1/billing/periods');
    assert.equal(missingMod.status, 401);

    const malformedPres = await api
      .get('/api/v1/auth/admin/me')
      .set('Authorization', 'Bearer not.a.jwt');
    assert.equal(malformedPres.status, 401);

    const malformedMod = await api
      .get('/api/v1/billing/periods')
      .set('Authorization', 'Token malformed');
    assert.equal(malformedMod.status, 401);

    const wrongSecretService = new HmacJwtTokenService(`wrong-secret-${crypto.randomBytes(24).toString('hex')}`);
    const wrongSigToken = wrongSecretService.signToken({
      userId: tenantA.adminId,
      organizationId: tenantA.orgId,
      role: 'DAIRY_ADMIN',
      actorType: 'STAFF',
      tokenType: 'access',
    });
    const wrongSigPres = await api
      .get('/api/v1/auth/admin/me')
      .set('Authorization', `Bearer ${wrongSigToken}`);
    assert.equal(wrongSigPres.status, 401);

    const wrongSigMod = await api
      .get('/api/v1/billing/periods')
      .set('Authorization', `Bearer ${wrongSigToken}`);
    assert.equal(wrongSigMod.status, 401);

    const expiredToken = tokenService.signToken(
      {
        userId: tenantA.adminId,
        organizationId: tenantA.orgId,
        role: 'DAIRY_ADMIN',
        actorType: 'STAFF',
        tokenType: 'access',
      },
      -60
    );
    const expiredPres = await api
      .get('/api/v1/auth/admin/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    assert.equal(expiredPres.status, 401);

    const expiredMod = await api
      .get('/api/v1/billing/periods')
      .set('Authorization', `Bearer ${expiredToken}`);
    assert.equal(expiredMod.status, 401);

    // Invalid refresh token & access-token-as-refresh-token
    const invalidRefresh = await api.post('/api/v1/auth/refresh-token').send({ refreshToken: wrongSigToken });
    assert.equal(invalidRefresh.status, 401);

    const accessAsRefresh = await api.post('/api/v1/auth/refresh-token').send({ refreshToken: tenantA.adminToken });
    assert.equal(accessAsRefresh.status, 401);
  });

  await t.test('4. Role authorization and cross-dairy/cross-tenant isolation return 403', async () => {
    // Customer cannot access Super Admin or Dairy Admin endpoints
    const custOnSuperAdmin = await api
      .get('/api/v1/super-admin/dashboard/metrics')
      .set('Authorization', `Bearer ${farmerA.customerToken}`);
    assert.equal(custOnSuperAdmin.status, 403);

    const dairyAdminOnSuperAdmin = await api
      .get('/api/v1/super-admin/dashboard/metrics')
      .set('Authorization', `Bearer ${tenantA.adminToken}`);
    assert.equal(dairyAdminOnSuperAdmin.status, 403);

    // Cross-dairy access attempt blocked with 403
    const crossDairyCustomers = await api
      .get(`/api/v1/customers?organizationId=${tenantB.orgId}`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`);
    assert.equal(crossDairyCustomers.status, 403);

    const crossDairyHeaderDashboard = await api
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .set('X-Dairy-Id', tenantB.orgId);
    assert.equal(crossDairyHeaderDashboard.status, 403);

    // Approved farmer can submit an in-app ACCOUNT_ACCESS deletion ticket strictly within own org
    const deleteTicketRes = await api
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${farmerA.customerToken}`)
      .send({
        category: 'ACCOUNT_ACCESS',
        priority: 'HIGH',
        subject: 'Account and biometric data deletion request',
        description: 'Please revoke app access and purge stored facial templates per account deletion policy.',
      });
    assert.equal(deleteTicketRes.status, 201);
    assert.equal(deleteTicketRes.body?.success, true);
    assert.equal(deleteTicketRes.body?.data?.category, 'ACCOUNT_ACCESS');
    assert.equal(deleteTicketRes.body?.data?.organizationId, tenantA.orgId);
    assert.equal(deleteTicketRes.body?.data?.requesterCustomerId, farmerA.customerId);

    // Cross-tenant deletion ticket spoof MUST fail with 403
    const crossTenantTicketRes = await api
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${farmerA.customerToken}`)
      .set('X-Dairy-Tenant-Id', tenantB.orgId)
      .send({
        category: 'ACCOUNT_ACCESS',
        priority: 'HIGH',
        subject: 'Cross-tenant deletion spoof attempt',
        description: 'Should be rejected before touching tenant B helpdesk queue.',
      });
    assert.equal(crossTenantTicketRes.status, 403);
  });

  await t.test('5. Concurrent refresh requests with same single-use refresh token allow strictly one winner', async () => {
    const refreshTok = tokenService.signToken(
      {
        userId: tenantA.adminId,
        organizationId: tenantA.orgId,
        role: 'DAIRY_ADMIN',
        actorType: 'STAFF',
        tokenType: 'refresh',
      },
      30 * 86400
    );

    const [r1, r2, r3] = await Promise.all([
      api.post('/api/v1/auth/refresh-token').send({ refreshToken: refreshTok }),
      api.post('/api/v1/auth/refresh-token').send({ refreshToken: refreshTok }),
      api.post('/api/v1/auth/refresh-token').send({ refreshToken: refreshTok }),
    ]);

    const statuses = [r1.status, r2.status, r3.status].sort();
    assert.deepEqual(statuses, [200, 401, 401]);
  });

  await t.test('6. HmacJwtTokenService dynamically honors updated process.env.JWT_SECRET consistently with jwt.ts', () => {
    const prevSecret = process.env.JWT_SECRET;
    const dynamicSecret = `dynamic-jwt-${crypto.randomBytes(24).toString('hex')}`;
    const serviceCreatedBefore = new HmacJwtTokenService();
    try {
      process.env.JWT_SECRET = dynamicSecret;
      const signed = serviceCreatedBefore.signToken({
        userId: tenantA.adminId,
        organizationId: tenantA.orgId,
        role: 'DAIRY_ADMIN',
        actorType: 'STAFF',
        tokenType: 'access',
      });
      const verifiedByJwtTs = verifyJwt(signed);
      assert.equal(verifiedByJwtTs.userId, tenantA.adminId);
    } finally {
      process.env.JWT_SECRET = prevSecret;
    }
  });
});
