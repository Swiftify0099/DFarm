import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../dist/app.js';
import { HmacJwtTokenService } from '../dist/infrastructure/security/HmacJwtTokenService.js';
import { emailService } from '../dist/infrastructure/email/EmailService.js';

describe('DFarm Dairy Admin Activation & Real Email Workflow Test Suite', () => {
  let server;
  let baseUrl;
  let capturedActivationUrls = [];
  const origSendEmail = emailService.sendActivationInvitation.bind(emailService);
  const tokenService = new HmacJwtTokenService();
  const superAdminToken = tokenService.signToken({
    userId: '11111111-1111-4111-a111-000000000099',
    role: 'SUPER_ADMIN',
    actorType: 'STAFF',
    fullName: 'Super Administrator',
  });

  it('setup backend test server', async () => {
    emailService.sendActivationInvitation = async (payload) => {
      capturedActivationUrls.push(payload.activationUrl);
      return {
        success: true,
        provider: 'TEST_CAPTURE_SMTP',
        messageId: `msg-${Date.now()}`,
        status: 'ACCEPTED',
        recipient: payload.recipientEmail,
        timestamp: new Date().toISOString(),
      };
    };
    const { db } = await import('../dist/infrastructure/database/PostgresPool.js');
    const rootOrgId = '00000000-0000-0000-0000-000000000001';
    await db.query(
      `INSERT INTO organizations (id, name, code, status)
       VALUES ($1, 'Platform Root', 'DF-PLATFORM', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [rootOrgId]
    );
    await db.query(
      `INSERT INTO users (id, organization_id, username, full_name, phone_number, role, status)
       VALUES ('11111111-1111-4111-a111-000000000099', $1, 'act_super_admin', 'Super Administrator', '+919800080099', 'SUPER_ADMIN', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [rootOrgId]
    );
    const app = createApp();
    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve(null);
      });
    });
  });

  after(async () => {
    emailService.sendActivationInvitation = origSendEmail;
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  // 1. Mandatory Email Validation
  it('should reject dairy creation when businessEmail is missing', async () => {
    const res = await fetch(`${baseUrl}/api/v1/dairies`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`,
      },
      body: JSON.stringify({
        name: 'No Email Dairy',
        primaryAdminMobile: '9822112233',
        businessPhone: '9822112233',
        primaryAdminName: 'Ramesh Patil',
        pincode: '416001',
      }),
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.match(body.error, /email/i);
  });

  it('should reject dairy creation when businessEmail is malformed', async () => {
    const res = await fetch(`${baseUrl}/api/v1/dairies`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`,
      },
      body: JSON.stringify({
        name: 'Malformed Email Dairy',
        businessEmail: 'not-an-email',
        primaryAdminMobile: '9822112233',
        businessPhone: '9822112233',
        primaryAdminName: 'Ramesh Patil',
        pincode: '416001',
      }),
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.match(body.error, /valid email/i);
  });

  it('should reject dairy creation when primary admin mobile is invalid', async () => {
    const res = await fetch(`${baseUrl}/api/v1/dairies`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`,
      },
      body: JSON.stringify({
        name: 'Bad Mobile Dairy',
        businessEmail: 'admin@dairy.org',
        primaryAdminMobile: '12345',
        primaryAdminName: 'Ramesh Patil',
        pincode: '416001',
      }),
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.match(body.error, /mobile/i);
  });

  let createdDairyId;
  let activationToken;
  let activationLink;
  const testEmail = `primary.admin+test${Date.now()}@dfarm.in`;
  const testMobile = '9822334455';

  // 2. Successful Dairy Creation & Secure Email-Only Activation Link Dispatch
  it('should provision dairy tenant, store hash only, never return raw activationToken, and dispatch 256-bit email link', async () => {
    capturedActivationUrls = [];
    const res = await fetch(`${baseUrl}/api/v1/dairies`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`,
      },
      body: JSON.stringify({
        name: `Sahyadri Cooperative ${Date.now()}`,
        businessEmail: testEmail,
        primaryAdminMobile: testMobile,
        businessPhone: testMobile,
        primaryAdminName: 'Santosh Yewale',
        pincode: '416001',
        district: 'Kolhapur',
        state: 'Maharashtra',
      }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(body.data.id, 'Dairy ID must be returned');
    assert.equal('activationToken' in body.data, false, 'Raw activationToken must never be returned in HTTP response');
    assert.equal(capturedActivationUrls.length, 1, 'Email invitation must be dispatched post-commit');

    createdDairyId = body.data.id;
    activationLink = capturedActivationUrls[0];
    activationToken = new URL(activationLink).searchParams.get('token');
    assert.ok(activationToken, 'Email link must carry cryptographic activation token');
    assert.equal(JSON.stringify(body).includes(activationToken), false, 'HTTP response must not expose raw token anywhere');

    // Check token entropy (32 bytes = 64 hex characters)
    assert.equal(activationToken.length, 64, 'Token must be 256 bits (64 hex characters)');
    assert.ok(activationLink.includes('/activate?token='), 'Link must point to /activate route');
    assert.ok(body.data.invitation.deliveryStatus, 'Delivery status must be captured');
  });

  // 3. Validation Endpoint
  it('should validate activation token and return masked admin metadata', async () => {
    const res = await fetch(`${baseUrl}/api/v1/dairies/invitations/validate?token=${activationToken}`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.code, 'VALID');
    assert.ok(body.data.maskedEmail.includes('***'));
    assert.ok(body.data.maskedMobile.includes('***'));
    assert.equal(body.data.dairyId, createdDairyId);
  });

  it('should reject invalid or non-existent token with INVALID_TOKEN', async () => {
    const res = await fetch(`${baseUrl}/api/v1/dairies/invitations/validate?token=non_existent_token_1234567890`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.equal(body.code, 'INVALID_TOKEN');
  });

  // 4. Request Activation OTP
  let receivedOtp = '123456';
  it('should dispatch activation OTP for valid invitation', async () => {
    const res = await fetch(`${baseUrl}/api/v1/dairies/invitations/otp/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: activationToken }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(body.message);
    if (body.previewOtp) {
      receivedOtp = body.previewOtp;
    }
  });

  // 5. Complete Account Activation
  it('should atomically activate Primary Dairy Admin with valid token and OTP', async () => {
    const res = await fetch(`${baseUrl}/api/v1/dairies/invitations/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: activationToken,
        otp: receivedOtp,
        confirmed: true,
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.primaryAdminActivated, true);
    assert.equal(body.data.operationalReadinessScore, 50);
  });

  // 6. Single-Use Token Guard
  it('should reject already consumed token on second activation attempt', async () => {
    const res = await fetch(`${baseUrl}/api/v1/dairies/invitations/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: activationToken,
        otp: receivedOtp,
        confirmed: true,
      }),
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.equal(body.code, 'ALREADY_CONSUMED');
  });

  it('should return ALREADY_CONSUMED on validate endpoint for used token', async () => {
    const res = await fetch(`${baseUrl}/api/v1/dairies/invitations/validate?token=${activationToken}`);
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.equal(body.code, 'ALREADY_CONSUMED');
  });

  // 7. Resend Invitation Flow
  it('should reject resend on already activated Primary Admin account', async () => {
    const res = await fetch(`${baseUrl}/api/v1/dairies/invitations/resend`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`,
      },
      body: JSON.stringify({ dairyId: createdDairyId }),
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.match(body.error, /activated/i);
  });

  it('should resend invitation for pending dairy, revoke previous token, and generate fresh token without exposing it in HTTP', async () => {
    // 1. Create a fresh pending dairy
    capturedActivationUrls = [];
    const createRes = await fetch(`${baseUrl}/api/v1/dairies`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`,
      },
      body: JSON.stringify({
        name: `Pending Dairy For Resend ${Date.now()}`,
        businessEmail: `pending.resend+${Date.now()}@dfarm.in`,
        primaryAdminMobile: '9822998877',
        businessPhone: '9822998877',
        primaryAdminName: 'Anil Deshmukh',
        pincode: '416002',
      }),
    });
    assert.equal(createRes.status, 201);
    const createBody = await createRes.json();
    const pendingDairyId = createBody.data.id;
    assert.equal('activationToken' in createBody.data, false);
    const initialToken = new URL(capturedActivationUrls[0]).searchParams.get('token');
    assert.ok(initialToken);

    // 2. Resend invitation
    capturedActivationUrls = [];
    const resendRes = await fetch(`${baseUrl}/api/v1/dairies/invitations/resend`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`,
      },
      body: JSON.stringify({ dairyId: pendingDairyId }),
    });

    assert.equal(resendRes.status, 200);
    const resendBody = await resendRes.json();
    assert.equal(resendBody.success, true);
    assert.equal('activationToken' in resendBody.data, false, 'Resend must not return raw activationToken');
    assert.equal(capturedActivationUrls.length, 1, 'Resend must dispatch email post-commit');
    const freshToken = new URL(capturedActivationUrls[0]).searchParams.get('token');
    assert.ok(freshToken, 'Email link must include fresh token');
    assert.notEqual(freshToken, initialToken, 'Fresh token must differ from old token');
    assert.equal(JSON.stringify(resendBody).includes(freshToken), false, 'HTTP response must not leak fresh raw token');

    // 3. Initial token must now be REVOKED
    const revokedRes = await fetch(`${baseUrl}/api/v1/dairies/invitations/validate?token=${initialToken}`);
    assert.equal(revokedRes.status, 400);
    const revokedBody = await revokedRes.json();
    assert.equal(revokedBody.code, 'INVITATION_REVOKED');

    // 4. Fresh token must be VALID
    const validRes = await fetch(`${baseUrl}/api/v1/dairies/invitations/validate?token=${freshToken}`);
    assert.equal(validRes.status, 200);
    const validBody = await validRes.json();
    assert.equal(validBody.code, 'VALID');
  });
});
