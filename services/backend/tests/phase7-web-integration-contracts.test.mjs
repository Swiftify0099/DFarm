import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { app, api, seedIsolatedDairyTenant, seedApprovedFarmer } from './test-harness.mjs';
import { doveOtpService } from '../dist/infrastructure/otp/DoveOtpService.js';

describe('Phase 7 Web Integration Contracts: SSE Tickets, Collections Feed, Bonus Periods & Unified Permissions', () => {
  let tenant;
  let approvedFarmer;
  let pendingFarmer;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({
      dairyCode: 'P7REG01',
      dairyName: 'Phase 7 Contract Dairy',
      adminRole: 'DAIRY_OWNER',
    });

    const ownerPhone = '+919833001001';
    await tenant.controlDb.query(
      `UPDATE users SET phone_number = $1, mobile_number = $2, normalized_mobile_number = $1 WHERE id = $3;`,
      [ownerPhone, '9833001001', tenant.adminId]
    );
    tenant.ownerPhone = ownerPhone;

    const appPhone = '+919833002001';
    approvedFarmer = await seedApprovedFarmer(tenant, {
      farmerCode: 'F-P7-01',
      fullName: 'Ramesh Kumar',
      phone: appPhone,
      registrationStatus: 'APPROVED',
      status: 'ACTIVE',
    });
    await tenant.controlDb.query(
      `UPDATE global_customer_identities SET normalized_mobile_number = $1 WHERE id = $2;`,
      [appPhone, approvedFarmer.globalId]
    );
    approvedFarmer.phone = appPhone;

    const pendPhone = '+919833002002';
    pendingFarmer = await seedApprovedFarmer(tenant, {
      farmerCode: 'F-P7-02',
      fullName: 'Mahesh Pending',
      phone: pendPhone,
      registrationStatus: 'PENDING_APPROVAL',
      status: 'INACTIVE',
    });
    await tenant.controlDb.query(
      `UPDATE global_customer_identities SET normalized_mobile_number = $1 WHERE id = $2;`,
      [pendPhone, pendingFarmer.globalId]
    );
    pendingFarmer.phone = pendPhone;
  });

  it('1. SSE ticket preserves centerIds for center-bound operator, opens stream cleanly, and blocks replay', async () => {
    const ticketRes = await api
      .post('/api/v1/dairy-admin/events/ticket')
      .set('Authorization', `Bearer ${tenant.operatorToken}`);
    assert.equal(ticketRes.status, 200, JSON.stringify(ticketRes.body));
    const ticket = ticketRes.body.ticket;
    assert.ok(ticket, 'Expected SSE ticket string');

    // Connect against real Express HTTP server and close immediately after receiving 200 event-stream headers
    const server = await new Promise((resolve) => {
      const s = http.createServer(app);
      s.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const port = server.address().port;
      const sseStatus = await new Promise((resolve, reject) => {
        const req = http.get(
          `http://127.0.0.1:${port}/api/v1/dairy-admin/events?ticket=${encodeURIComponent(ticket)}&organizationId=${tenant.orgId}&centerId=${tenant.centerAId}`,
          (res) => {
            const st = res.statusCode;
            const ctype = res.headers['content-type'];
            res.destroy();
            resolve({ st, ctype });
          }
        );
        req.on('error', reject);
      });
      assert.equal(sseStatus.st, 200, 'Expected center-bound operator SSE ticket to open stream 200');
      assert.match(String(sseStatus.ctype || ''), /text\/event-stream/i);

      // Replaying same single-use ticket must be rejected (401)
      const replayRes = await api.get(
        `/api/v1/dairy-admin/events?ticket=${encodeURIComponent(ticket)}&organizationId=${tenant.orgId}&centerId=${tenant.centerAId}`
      );
      assert.equal(replayRes.status, 401);
    } finally {
      await new Promise((resolve) => server.close(() => resolve()));
    }
  });

  it('2. GET /api/v1/dairy-admin/collections/feed masks farmer names without SPLIT_PART SQL errors', async () => {
    const chartId = crypto.randomUUID();
    const versionId = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO rate_charts (id, organization_id, center_id, name, milk_category, pricing_type, is_active, created_at)
       VALUES ($1, $2, $3, 'P7 Feed Test Chart', 'COW', 'GRID', TRUE, NOW());`,
      [chartId, tenant.orgId, tenant.centerAId]
    );
    await tenant.tenantDb.query(
      `INSERT INTO rate_chart_versions (id, rate_chart_id, version_number, effective_from, is_approved, status, approved_by, approved_at, created_at)
       VALUES ($1, $2, 1, '2024-01-01T00:00:00Z', TRUE, 'PUBLISHED', $3, NOW(), NOW());`,
      [versionId, chartId, tenant.adminId]
    );
    const shiftRes = await tenant.tenantDb.query(
      `INSERT INTO collection_shifts (center_id, shift_type, start_time, end_time, grace_period_minutes, is_active)
       VALUES ($1, 'MORNING', '05:00:00'::time, '12:00:00'::time, 30, TRUE)
       ON CONFLICT (center_id, shift_type) DO UPDATE SET is_active = TRUE RETURNING id;`,
      [tenant.centerAId]
    );
    const csId = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO collection_sessions (
         id, center_id, customer_id, business_date, shift_id, shift_type,
         selected_milk_category, identification_method, session_state,
         intake_sequence_uuid, started_at, completed_at, operator_id, device_id
       ) VALUES ($1, $2, $3, '2026-12-17', $4, 'MORNING', 'COW', 'SUPERVISOR_MANUAL', 'COMPLETED', gen_random_uuid(), NOW(), NOW(), $5, 'KIOSK-P7');`,
      [csId, tenant.centerAId, approvedFarmer.customerId, shiftRes.rows[0].id, tenant.operatorId]
    );
    const ksId = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO kiosk_shift_sessions (
         id, session_code, organization_id, center_id, business_date, shift, status, opened_at, opening_operator_id, device_identifier
       ) VALUES ($1, 'SES-P7-FEED', $2, $3, '2026-12-17'::date, 'MORNING', 'OPEN', NOW(), $4, 'KIOSK-P7');`,
      [ksId, tenant.orgId, tenant.centerAId, tenant.operatorId]
    );
    const mcId = crypto.randomUUID();
    await tenant.tenantDb.query(
      `INSERT INTO milk_collections (
         id, organization_id, center_id, session_id, kiosk_shift_session_id, customer_id,
         business_date, shift_type, milk_category, net_weight,
         fat_percentage, snf_percentage, applied_rate_per_unit,
         total_amount, rate_chart_version_id, client_intake_uuid, idempotency_key, transaction_status, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, '2026-12-17'::date, 'MORNING', 'COW', 15.0, 4.2, 8.5, 48.0, 720.0, $7, $1, $8, 'COMPLETED', NOW());`,
      [mcId, tenant.orgId, tenant.centerAId, csId, ksId, approvedFarmer.customerId, versionId, `COLL-FEED-${mcId}`]
    );

    const feedRes = await api
      .get('/api/v1/dairy-admin/collections/feed?businessDate=2026-12-17')
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(feedRes.status, 200, JSON.stringify(feedRes.body));
    assert.equal(feedRes.body.data.length, 1);
    assert.equal(feedRes.body.data[0].maskedFarmerName, 'R*** Kumar');
  });

  it('3. GET /api/v1/bonus/periods lists periods with aggregated counts cleanly', async () => {
    const createRes = await api
      .post('/api/v1/bonus/periods')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        periodCode: 'FY2627-P7R',
        name: 'Phase 7 Regression Period',
        periodType: 'ANNUAL',
        financialYear: '2026-27',
        startDate: '2026-04-01',
        endDate: '2027-03-31',
      });
    assert.equal(createRes.status, 201, JSON.stringify(createRes.body));

    const listRes = await api
      .get('/api/v1/bonus/periods')
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(listRes.status, 200, JSON.stringify(listRes.body));
    assert.equal(listRes.body.data.length, 1);
    assert.equal(listRes.body.data[0].schemeCount, 0);
    assert.equal(listRes.body.data[0].postedExpense, 0);
  });

  it('4. Dairy Admin /me returns actorType=STAFF and centerIds; Approved vs Pending farmer OTP permissions stay separated', async () => {
    const meRes = await api
      .get('/api/v1/auth/dairy-admin/me')
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.user.actorType, 'STAFF');
    assert.ok(Array.isArray(meRes.body.user.centerIds));
    assert.ok(meRes.body.user.centerIds.includes(tenant.centerAId));

    doveOtpService.resetCooldown(approvedFarmer.phone);
    const appReq = await api.post('/api/v1/auth/customer/request-otp').send({ mobileNumber: approvedFarmer.phone });
    assert.equal(appReq.status, 200);
    const appVer = await api
      .post('/api/v1/auth/customer/verify-otp')
      .send({ mobileNumber: approvedFarmer.phone, otp: appReq.body.previewOtp });
    assert.equal(appVer.status, 200);
    assert.ok(Array.isArray(appVer.body.permissions) && appVer.body.permissions.length > 0);
    assert.ok(appVer.body.permissions.includes('collections:read'));

    doveOtpService.resetCooldown(pendingFarmer.phone);
    const pendReq = await api.post('/api/v1/auth/customer/request-otp').send({ mobileNumber: pendingFarmer.phone });
    assert.equal(pendReq.status, 200);
    const pendVer = await api
      .post('/api/v1/auth/customer/verify-otp')
      .send({ mobileNumber: pendingFarmer.phone, otp: pendReq.body.previewOtp });
    assert.equal(pendVer.status, 200);
    assert.deepEqual(pendVer.body.permissions, []);
  });
});
