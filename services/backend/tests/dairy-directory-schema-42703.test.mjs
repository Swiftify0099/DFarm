import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, tokenService } from './test-harness.mjs';

const {
  buildDairyDirectorySelect,
  isMissingTimezoneColumnError,
  queryDairyDirectory,
} = await import('../dist/presentation/routes/dairies.routes.js');
const {
  classifyPostgresError,
  extractMissingColumnDiagnostics,
  sanitizePostgresLogMessage,
} = await import('../dist/shared/errors/postgres-error.js');
const { db } = await import('../dist/infrastructure/database/PostgresPool.js');

describe('Central Database Schema Mismatch (42703) & Dairy Directory Regression Suite', () => {
  let tenantA;
  let tenantB;
  let superAdminToken;

  before(async () => {
    tenantA = await seedIsolatedDairyTenant({
      dairyCode: `DIRA${Math.floor(1000 + Math.random() * 8999)}`,
      dairyName: 'Directory Test Dairy A',
      adminRole: 'DAIRY_ADMIN',
    });
    tenantB = await seedIsolatedDairyTenant({
      dairyCode: `DIRB${Math.floor(1000 + Math.random() * 8999)}`,
      dairyName: 'Directory Test Dairy B',
      adminRole: 'DAIRY_ADMIN',
    });

    await tenantA.controlDb.query(
      `UPDATE organizations
       SET timezone = 'Asia/Kolkata',
           morning_shift_start_hour = 5,
           morning_shift_end_hour = 13
       WHERE id = $1;`,
      [tenantA.orgId]
    );
    await tenantB.controlDb.query(
      `UPDATE organizations
       SET timezone = 'Asia/Dubai',
           morning_shift_start_hour = 4,
           morning_shift_end_hour = 15
       WHERE id = $1;`,
      [tenantB.orgId]
    );

    const superAdminId = crypto.randomUUID();
    await tenantA.controlDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, '00000000-0000-0000-0000-000000000001', $2, 'Super Admin Tester', $3, '+919900000001', 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE', NOW(), NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [superAdminId, `sa-dir-${Date.now()}`, `sa-dir-${Date.now()}@test.local`]
    );

    superAdminToken = tokenService.signToken({
      userId: superAdminId,
      organizationId: '00000000-0000-0000-0000-000000000001',
      role: 'SUPER_ADMIN',
      actorType: 'STAFF',
      fullName: 'Super Admin Tester',
      phoneNumber: '+919900000001',
    });
  });

  it('1 & 8 & 9: Directory query and GET /api/v1/dairies succeed for Super Admin and return exact timezone and shift values', async () => {
    const directRes = await queryDairyDirectory(`WHERE o.id = $1 LIMIT 1;`, [tenantA.orgId]);
    assert.equal(directRes.rows.length, 1);
    assert.equal(directRes.rows[0].timezone, 'Asia/Kolkata');
    assert.equal(Number(directRes.rows[0].morning_shift_start_hour), 5);
    assert.equal(Number(directRes.rows[0].morning_shift_end_hour), 13);

    const listRes = await api
      .get('/api/v1/dairies')
      .set('Authorization', `Bearer ${superAdminToken}`);
    assert.equal(listRes.status, 200, JSON.stringify(listRes.body));
    assert.equal(listRes.body.success, true);
    assert.ok(Array.isArray(listRes.body.data));

    const foundA = listRes.body.data.find((d) => d.id === tenantA.orgId);
    const foundB = listRes.body.data.find((d) => d.id === tenantB.orgId);
    assert.ok(foundA, 'Tenant A should appear in Super Admin dairy directory');
    assert.ok(foundB, 'Tenant B should appear in Super Admin dairy directory');

    assert.equal(foundA.configuration.timezone, 'Asia/Kolkata');
    assert.equal(foundA.configuration.morningShiftStartHour, 5);
    assert.equal(foundA.configuration.morningShiftEndHour, 13);

    assert.equal(foundB.configuration.timezone, 'Asia/Dubai');
    assert.equal(foundB.configuration.morningShiftStartHour, 4);
    assert.equal(foundB.configuration.morningShiftEndHour, 15);
  });

  it('2: Missing timezone triggers only the intended backward-compatibility fallback while preserving shift hours', async () => {
    const queriesExecuted = [];
    const mockDb = {
      async query(sql, params) {
        queriesExecuted.push(sql);
        if (queriesExecuted.length === 1) {
          assert.match(sql, /o\.timezone/);
          assert.match(sql, /o\.morning_shift_start_hour/);
          assert.match(sql, /o\.morning_shift_end_hour/);
          const err = new Error('column o.timezone does not exist');
          err.code = '42703';
          throw err;
        }
        assert.doesNotMatch(sql, /o\.timezone/);
        assert.match(sql, /'Asia\/Kolkata' AS timezone/);
        assert.match(sql, /o\.morning_shift_start_hour/);
        assert.match(sql, /o\.morning_shift_end_hour/);
        return {
          rows: [
            {
              id: tenantA.orgId,
              code: tenantA.dairyCode,
              name: 'Directory Test Dairy A',
              status: 'ACTIVE',
              timezone: 'Asia/Kolkata',
              morning_shift_start_hour: 5,
              morning_shift_end_hour: 13,
            },
          ],
        };
      },
    };

    const res = await queryDairyDirectory(`WHERE o.id = $1 LIMIT 1;`, [tenantA.orgId], mockDb);
    assert.equal(queriesExecuted.length, 2);
    assert.equal(res.rows[0].timezone, 'Asia/Kolkata');
    assert.equal(res.rows[0].morning_shift_start_hour, 5);
    assert.equal(res.rows[0].morning_shift_end_hour, 13);

    const fallbackSql = buildDairyDirectorySelect({ includeTimezone: false, includeShiftHours: false });
    assert.match(fallbackSql, /4 AS morning_shift_start_hour, 15 AS morning_shift_end_hour/);
  });

  it('3: Missing morning_shift_start_hour (42703) is NOT concealed and is diagnosed with migration 058', async () => {
    const pgErr = Object.assign(new Error('column o.morning_shift_start_hour does not exist'), {
      code: '42703',
    });
    assert.equal(isMissingTimezoneColumnError(pgErr), false);

    const classified = classifyPostgresError(pgErr, 'dairy directory listing');
    assert.equal(classified.category, 'MISSING_COLUMN');
    assert.equal(classified.pgCode, '42703');
    assert.equal(classified.isSchemaError, true);
    assert.equal(classified.missingColumn, 'morning_shift_start_hour');
    assert.equal(classified.tableName, 'organizations');
    assert.deepEqual(classified.expectedMigrations, ['058']);

    const mockDb = {
      async query() {
        throw pgErr;
      },
    };
    await assert.rejects(
      () => queryDairyDirectory(`WHERE o.id = $1 LIMIT 1;`, [tenantA.orgId], mockDb),
      (err) => err === pgErr
    );

    // End-to-end HTTP route verification with temporary db.query simulation
    const originalQuery = db.query.bind(db);
    db.query = async (sql, params) => {
      if (typeof sql === 'string' && sql.includes('morning_shift_start_hour')) {
        throw pgErr;
      }
      return originalQuery(sql, params);
    };
    try {
      const res = await api
        .get('/api/v1/dairies')
        .set('Authorization', `Bearer ${superAdminToken}`);
      assert.equal(res.status, 503);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.code, 'DATABASE_UNAVAILABLE');
      assert.equal(res.body.error.details.category, 'MISSING_COLUMN');
      assert.equal(res.body.error.details.pgCode, '42703');
      assert.equal(res.body.error.details.missingColumn, 'morning_shift_start_hour');
      assert.equal(res.body.error.details.tableName, 'organizations');
      assert.deepEqual(res.body.error.details.expectedMigrations, ['058']);
    } finally {
      db.query = originalQuery;
    }
  });

  it('4: Missing morning_shift_end_hour (42703) is NOT concealed and is diagnosed with migration 058', async () => {
    const pgErr = Object.assign(new Error('column o.morning_shift_end_hour does not exist'), {
      code: '42703',
    });
    assert.equal(isMissingTimezoneColumnError(pgErr), false);

    const classified = classifyPostgresError(pgErr, 'dairy directory listing');
    assert.equal(classified.category, 'MISSING_COLUMN');
    assert.equal(classified.pgCode, '42703');
    assert.equal(classified.missingColumn, 'morning_shift_end_hour');
    assert.equal(classified.tableName, 'organizations');
    assert.deepEqual(classified.expectedMigrations, ['058']);

    const mockDb = {
      async query() {
        throw pgErr;
      },
    };
    await assert.rejects(
      () => queryDairyDirectory(`WHERE o.id = $1 LIMIT 1;`, [tenantA.orgId], mockDb),
      (err) => err === pgErr
    );
  });

  it('5: Unrelated 42703 errors are not silently swallowed and sanitize sensitive URLs', async () => {
    const pgErr = Object.assign(
      new Error('column "some_unrelated_col" of relation "dairy_database_mappings" does not exist'),
      { code: '42703' }
    );
    assert.equal(isMissingTimezoneColumnError(pgErr), false);

    const mockDb = {
      async query() {
        throw pgErr;
      },
    };
    await assert.rejects(
      () => queryDairyDirectory(`WHERE o.id = $1 LIMIT 1;`, [tenantA.orgId], mockDb),
      (err) => err === pgErr
    );

    const diag = extractMissingColumnDiagnostics(pgErr);
    assert.equal(diag.missingColumn, 'some_unrelated_col');
    assert.equal(diag.tableName, 'dairy_database_mappings');
    assert.equal(diag.expectedMigrations, undefined);

    const sanitized = sanitizePostgresLogMessage(
      'connection error postgresql://postgres.ref:supersecret@aws-0.pooler.supabase.com:6543/postgres'
    );
    assert.ok(!sanitized.includes('supersecret'));
    assert.match(sanitized, /postgresql:\/\/\[REDACTED\]/);
  });

  it('6: Database permission errors (42501) remain distinguishable from schema errors', () => {
    const permErr = Object.assign(new Error('permission denied for table organizations'), {
      code: '42501',
    });
    assert.equal(isMissingTimezoneColumnError(permErr), false);
    const classified = classifyPostgresError(permErr, 'dairy directory listing');
    assert.equal(classified.category, 'PERMISSION_DENIED');
    assert.equal(classified.pgCode, '42501');
    assert.equal(classified.isPermissionError, true);
    assert.equal(classified.isSchemaError, false);
    assert.equal(classified.isConnectionError, false);
  });

  it('7: Database connection errors remain distinguishable from schema errors', () => {
    const refused = classifyPostgresError(
      Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' }),
      'dairy directory listing'
    );
    assert.equal(refused.category, 'CONNECTION_REFUSED');
    assert.equal(refused.isConnectionError, true);
    assert.equal(refused.isSchemaError, false);

    const authFailed = classifyPostgresError(
      Object.assign(new Error('password authentication failed'), { code: '28P01' }),
      'dairy directory listing'
    );
    assert.equal(authFailed.category, 'AUTHENTICATION_FAILED');
    assert.equal(authFailed.isConnectionError, true);
    assert.equal(authFailed.isSchemaError, false);

    const timeout = classifyPostgresError(
      Object.assign(new Error('Query read timeout'), { code: 'ETIMEDOUT' }),
      'dairy directory listing'
    );
    assert.equal(timeout.category, 'CONNECTION_TIMEOUT');
    assert.equal(timeout.isConnectionError, true);
    assert.equal(timeout.isSchemaError, false);
  });

  it('10: Existing tenant isolation and authentication are preserved on dairy directory routes', async () => {
    const unauth = await api.get('/api/v1/dairies');
    assert.equal(unauth.status, 401);

    const dairyAdminForbidden = await api
      .get('/api/v1/dairies')
      .set('Authorization', `Bearer ${tenantA.adminToken}`);
    assert.equal(dairyAdminForbidden.status, 403);

    const operatorForbidden = await api
      .get('/api/v1/dairies')
      .set('Authorization', `Bearer ${tenantA.operatorToken}`);
    assert.equal(operatorForbidden.status, 403);

    const crossTenantDetail = await api
      .get(`/api/v1/dairies/${tenantB.orgId}`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`);
    assert.equal(crossTenantDetail.status, 403);

    const ownDetail = await api
      .get(`/api/v1/dairies/${tenantA.orgId}`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`);
    assert.equal(ownDetail.status, 200);
    assert.equal(ownDetail.body.data.id, tenantA.orgId);
  });
});
