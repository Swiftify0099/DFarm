import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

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
const { db } = await import('../dist/infrastructure/database/PostgresPool.js');
const { tenantDbManager } = await import('../dist/infrastructure/database/TenantDatabaseManager.js');
const { HmacJwtTokenService } = await import('../dist/infrastructure/security/HmacJwtTokenService.js');
const { sseTicketService } = await import('../dist/infrastructure/security/SseTicketService.js');
const { tokenRevocationService } = await import('../dist/infrastructure/security/TokenRevocationService.js');
const { accountAuthorityService } = await import('../dist/infrastructure/security/AccountAuthorityService.js');
const { permissionService } = await import('../dist/application/services/PermissionService.js');
const { superAdminRealtimePublisher } = await import('../dist/infrastructure/realtime/SuperAdminRealtimePublisher.js');
const { realtimePublisher } = await import('../dist/infrastructure/realtime/RealtimeEventPublisher.js');
const { superAdminRepo } = await import('../dist/infrastructure/repositories/PostgresSuperAdminRepository.js');

function readSseUntil(url, predicate, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const req = http.get(url, { headers: { Accept: 'text/event-stream' } }, (res) => {
      if (res.statusCode !== 200) {
        req.destroy();
        reject(new Error(`Unexpected HTTP status ${res.statusCode}`));
        return;
      }
      res.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        if (predicate(buffer)) {
          clearTimeout(timer);
          req.destroy();
          resolve(buffer);
        }
      });
    });
    req.on('error', (err) => {
      if (err.code === 'ECONNRESET' || err.name === 'AbortError') return;
      clearTimeout(timer);
      reject(err);
    });
    const timer = setTimeout(() => {
      req.destroy();
      reject(new Error(`Timed out waiting for SSE data. Buffer so far:\n${buffer}`));
    }, timeoutMs);
  });
}

test('Super Admin SSE Ticket Auth, Audience Isolation, Event Delivery & Replay', async (t) => {
  const consumedJtis = new Set();
  const origDbQuery = db.query.bind(db);
  const origIsRevoked = tokenRevocationService.isRevoked.bind(tokenRevocationService);
  const origVerifyStaff = accountAuthorityService.verifyStaff.bind(accountAuthorityService);
  const origPerms = permissionService.getUserEffectivePermissions.bind(permissionService);

  const staffDirectory = {
    '00000000-0000-0000-0000-000000000099': {
      found: true,
      actorType: 'STAFF',
      userId: '00000000-0000-0000-0000-000000000099',
      organizationId: '00000000-0000-0000-0000-000000000001',
      role: 'SUPER_ADMIN',
      fullName: 'Chief Super Admin',
      centerIds: [],
    },
    '00000000-0000-0000-0000-000000000088': {
      found: true,
      actorType: 'STAFF',
      userId: '00000000-0000-0000-0000-000000000088',
      organizationId: '00000000-0000-0000-0000-000000000001',
      role: 'PLATFORM_OPERATOR',
      fullName: 'Platform Operator',
      centerIds: [],
    },
    '00000000-0000-0000-0000-000000000077': {
      found: true,
      actorType: 'STAFF',
      userId: '00000000-0000-0000-0000-000000000077',
      organizationId: '00000000-0000-0000-0000-000000000010',
      role: 'PRIMARY_DAIRY_ADMIN',
      fullName: 'Tenant Dairy Admin',
      centerIds: [],
    },
    '00000000-0000-0000-0000-000000000066': {
      found: true,
      actorType: 'STAFF',
      userId: '00000000-0000-0000-0000-000000000066',
      organizationId: '00000000-0000-0000-0000-000000000010',
      role: 'COLLECTION_OPERATOR',
      fullName: 'Collection Operator',
      centerIds: [],
    },
  };

  db.query = async (sql, params = []) => {
    const text = String(sql);
    if (text.includes('INSERT INTO sse_ticket_redemptions')) {
      const jti = String(params[0]);
      if (consumedJtis.has(jti)) {
        const err = new Error('duplicate key value violates unique constraint');
        err.code = '23505';
        throw err;
      }
      consumedJtis.add(jti);
      return { rows: [], rowCount: 1 };
    }
    if (text.includes('SELECT id, name, code FROM organizations')) {
      return {
        rows: [{ id: 'dairy-123', name: 'Sahyadri Dairy', code: 'DF-SAH-01' }],
        rowCount: 1,
      };
    }
    return { rows: [], rowCount: 0 };
  };
  tokenRevocationService.isRevoked = async () => false;
  accountAuthorityService.verifyStaff = async ({ userId }) => staffDirectory[userId] || null;
  permissionService.getUserEffectivePermissions = async () => ({
    effectivePermissions: ['platform:admin'],
  });

  const tokenService = new HmacJwtTokenService();
  const superAdminToken = tokenService.signToken({
    userId: '00000000-0000-0000-0000-000000000099',
    role: 'SUPER_ADMIN',
    actorType: 'STAFF',
    fullName: 'Chief Super Admin',
  });
  const platformOperatorToken = tokenService.signToken({
    userId: '00000000-0000-0000-0000-000000000088',
    role: 'PLATFORM_OPERATOR',
    actorType: 'STAFF',
    fullName: 'Platform Operator',
  });
  const dairyAdminToken = tokenService.signToken({
    userId: '00000000-0000-0000-0000-000000000077',
    organizationId: '00000000-0000-0000-0000-000000000010',
    role: 'PRIMARY_DAIRY_ADMIN',
    actorType: 'STAFF',
    fullName: 'Tenant Dairy Admin',
  });
  const operatorToken = tokenService.signToken({
    userId: '00000000-0000-0000-0000-000000000066',
    organizationId: '00000000-0000-0000-0000-000000000010',
    role: 'COLLECTION_OPERATOR',
    actorType: 'STAFF',
    fullName: 'Collection Operator',
  });

  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  t.after(async () => {
    superAdminRealtimePublisher.destroy();
    await realtimePublisher.destroy();
    await sseTicketService.destroy();
    db.query = origDbQuery;
    tokenRevocationService.isRevoked = origIsRevoked;
    accountAuthorityService.verifyStaff = origVerifyStaff;
    permissionService.getUserEffectivePermissions = origPerms;
    await new Promise((resolve) => server.close(resolve));
    await tenantDbManager.closeAllPools().catch(() => {});
    await db.close();
  });

  await t.test('1. Rejects exposed query tokens, unauthenticated requests, and non-platform roles', async () => {
    const rawQueryRes = await fetch(
      `${baseUrl}/super-admin/events?token=${encodeURIComponent(superAdminToken)}`
    );
    assert.equal(rawQueryRes.status, 400);
    const rawBody = await rawQueryRes.json();
    assert.equal(rawBody.errorCode, 'EXPOSED_QUERY_TOKEN_FORBIDDEN');

    const unauthTicketRes = await fetch(`${baseUrl}/super-admin/events/ticket`, {
      method: 'POST',
    });
    assert.equal(unauthTicketRes.status, 401);

    const dairyAdminTicketRes = await fetch(`${baseUrl}/super-admin/events/ticket`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dairyAdminToken}` },
    });
    assert.equal(dairyAdminTicketRes.status, 403);

    const operatorTicketRes = await fetch(`${baseUrl}/super-admin/events/ticket`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${operatorToken}` },
    });
    assert.equal(operatorTicketRes.status, 403);
  });

  await t.test('2. Enforces SSE ticket audience isolation between super-admin and dairy-admin', async () => {
    const dairyTicket = sseTicketService.issueTicket(
      staffDirectory['00000000-0000-0000-0000-000000000077'],
      30,
      'dairy-admin-sse'
    );
    const crossUseRes = await fetch(
      `${baseUrl}/super-admin/events?ticket=${encodeURIComponent(dairyTicket)}`
    );
    assert.equal(crossUseRes.status, 403);

    const superTicketRes = await fetch(`${baseUrl}/super-admin/events/ticket`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${platformOperatorToken}` },
    });
    assert.equal(superTicketRes.status, 200);
    const superTicketBody = await superTicketRes.json();
    assert.equal(superTicketBody.success, true);
    assert.ok(superTicketBody.ticket);

    const wrongTargetRes = await fetch(
      `${baseUrl}/dairy-admin/events?ticket=${encodeURIComponent(superTicketBody.ticket)}`
    );
    assert.equal(wrongTargetRes.status, 403);
  });

  await t.test('3. Connects with single-use ticket, delivers sanitized events, and replays via Last-Event-ID', async () => {
    const ticketRes = await fetch(`${baseUrl}/super-admin/events/ticket`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${superAdminToken}` },
    });
    assert.equal(ticketRes.status, 200);
    const { ticket } = await ticketRes.json();

    // Open stream and receive CONNECTED + live events triggered by superAdminRepo mutations
    const streamPromise = readSseUntil(
      `${baseUrl}/super-admin/events?ticket=${encodeURIComponent(ticket)}`,
      (buf) =>
        buf.includes('event: CONNECTED') &&
        buf.includes('event: SUPPORT_SESSION_CREATED') &&
        buf.includes('event: ALERT_ACKNOWLEDGED') &&
        buf.includes('alert-99')
    );

    // Wait briefly for client registration
    await new Promise((r) => setTimeout(r, 80));

    await superAdminRepo.requestSupportSession(
      {
        dairyId: 'dairy-123',
        justificationReason: 'Investigating scale disconnect issue',
        supportTicketRef: 'HD-9910',
        durationMinutes: 15,
        authorizedScope: 'read_only_diagnostics',
      },
      { userId: '00000000-0000-0000-0000-000000000099', fullName: 'Chief Super Admin' }
    );
    await superAdminRepo.acknowledgeAlert('alert-99', '00000000-0000-0000-0000-000000000099');

    const sseOutput = await streamPromise;
    assert.ok(sseOutput.includes('SUPPORT_SESSION_CREATED'));
    assert.ok(sseOutput.includes('ALERT_ACKNOWLEDGED'));
    assert.ok(!sseOutput.includes('session_token_hash'));

    // Reusing the exact same ticket must fail closed with 401
    const reuseRes = await fetch(
      `${baseUrl}/super-admin/events?ticket=${encodeURIComponent(ticket)}`
    );
    assert.equal(reuseRes.status, 401);

    // Broadcast a DAIRY_ACTIVATED event while disconnected, then reconnect with lastEventId from earlier event
    const matchIds = [...sseOutput.matchAll(/^id: (EVT-SA-[^\r\n]+)$/gm)].map((m) => m[1]);
    assert.ok(matchIds.length >= 1, 'Expected at least one persisted event ID');
    const firstEventId = matchIds[0];

    superAdminRealtimePublisher.broadcast({
      eventType: 'DAIRY_ACTIVATED',
      entityId: 'dairy-123',
      payload: { dairyId: 'dairy-123', status: 'active', secretToken: 'must-be-stripped' },
    });

    const ticketRes2 = await fetch(`${baseUrl}/super-admin/events/ticket`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${superAdminToken}` },
    });
    const { ticket: ticket2 } = await ticketRes2.json();

    const replayOutput = await readSseUntil(
      `${baseUrl}/super-admin/events?ticket=${encodeURIComponent(ticket2)}&lastEventId=${encodeURIComponent(firstEventId)}`,
      (buf) => buf.includes('event: DAIRY_ACTIVATED') && buf.includes('\n\n', buf.indexOf('event: DAIRY_ACTIVATED'))
    );
    assert.ok(replayOutput.includes('DAIRY_ACTIVATED'));
    assert.ok(!replayOutput.includes('must-be-stripped'));

    // Unknown cursor triggers RESYNC_REQUIRED
    const ticketRes3 = await fetch(`${baseUrl}/super-admin/events/ticket`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${superAdminToken}` },
    });
    const { ticket: ticket3 } = await ticketRes3.json();
    const resyncOutput = await readSseUntil(
      `${baseUrl}/super-admin/events?ticket=${encodeURIComponent(ticket3)}&lastEventId=EVT-SA-NONEXISTENT`,
      (buf) => buf.includes('event: RESYNC_REQUIRED') && buf.includes('CURSOR_UNAVAILABLE')
    );
    assert.ok(resyncOutput.includes('CURSOR_UNAVAILABLE'));
  });
});
