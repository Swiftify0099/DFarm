import { describe, it, before, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, tokenService } from './test-harness.mjs';

const { tenantDbManager } = await import('../dist/infrastructure/database/TenantDatabaseManager.js');
const { dairyMeasurementConfigService } = await import(
  '../dist/application/services/DairyMeasurementConfigService.js'
);
const { PostgresSuperAdminRepository } = await import(
  '../dist/infrastructure/repositories/PostgresSuperAdminRepository.js'
);
const { db: controlPool } = await import('../dist/infrastructure/database/PostgresPool.js');
const {
  VisionOcrService,
  buildUpstream402InsufficientCreditsError,
  buildSafeUpstreamHttpErrorMessage,
} = await import('../dist/integrations/vision/VisionOcrProvider.js');

const SAMPLE_PNG_BASE64 = Buffer.from('fake-png-rate-chart-payload').toString('base64');
const VISION_ENV_KEYS = [
  'VISION_OCR_PROVIDER',
  'VISION_OCR_BASE_URL',
  'VISION_OCR_API_KEY',
  'VISION_OCR_MODEL_ID',
  'VISION_OCR_TIMEOUT_MS',
  'VISION_OCR_MAX_FILE_BYTES',
  'OPENAI_API_KEY',
];

function withEnv(envPatch, fn) {
  const prev = {};
  for (const key of VISION_ENV_KEYS) {
    prev[key] = process.env[key];
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(envPatch)) {
    if (value !== undefined) {
      process.env[key] = value;
    }
  }
  const restore = () => {
    for (const key of VISION_ENV_KEYS) {
      if (prev[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev[key];
      }
    }
  };
  try {
    const res = fn();
    if (res && typeof res.then === 'function') {
      return Promise.resolve(res).finally(restore);
    }
    restore();
    return res;
  } catch (err) {
    restore();
    throw err;
  }
}

describe('Phase 1-3 Regression Suite: AMC Duplicate Plan, Measurement Config 500, and Vision OCR 402', () => {
  let tenant;
  let superAdminToken;
  let dairyAdminToken;
  const controlDb = tenantDbManager.getControlPlaneDb();

  before(async () => {
    tenant = await seedIsolatedDairyTenant({
      dairyName: 'Three Bugs Regression Dairy',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });

    superAdminToken = tokenService.signToken({
      userId: '00000000-0000-0000-0000-000000000099',
      organizationId: '00000000-0000-0000-0000-000000000001',
      role: 'SUPER_ADMIN',
      actorType: 'STAFF',
      fullName: 'Platform Super Admin',
      phoneNumber: '+919999000099',
    });

    dairyAdminToken = tokenService.signToken({
      userId: tenant.adminId,
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      role: 'PRIMARY_DAIRY_ADMIN',
      actorType: 'STAFF',
      fullName: 'Dairy Primary Admin',
      phoneNumber: tenant.adminPhone,
    });
  });

  // ============================================================================
  // PHASE 1: AMC DUPLICATE PLAN BUG
  // ============================================================================
  describe('Phase 1 — AMC Plan Creation & Duplicate Handling', () => {
    it('creates a unique AMC plan, rejects exact/trimmed/case-variant duplicates with 409 AMC_PLAN_NAME_EXISTS, and preserves subscriptions', async () => {
      const planName = `Platinum Care ${Date.now()}`;

      // 1. Unique creation succeeds
      const createRes = await api
        .post('/api/v1/super-admin/amc/plans')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          name: planName,
          durationMonths: 12,
          priceInr: 49999,
          description: 'Annual comprehensive hardware & cloud care',
        });

      assert.equal(createRes.status, 201, JSON.stringify(createRes.body));
      assert.equal(createRes.body.success, true);
      const createdPlanId = createRes.body.data.id;
      assert.ok(createdPlanId);

      // Attach an AMC subscription to verify existing subscription references stay intact
      const subId = crypto.randomUUID();
      await controlDb.query(
        `INSERT INTO amc_subscriptions (id, dairy_id, plan_id, start_date, expiry_date, status, payment_status)
         VALUES ($1, $2, $3, CURRENT_DATE, CURRENT_DATE + INTERVAL '365 days', 'ACTIVE', 'PAID');`,
        [subId, tenant.orgId, createdPlanId]
      );

      // 2. Exact duplicate returns 409 AMC_PLAN_NAME_EXISTS with active status metadata
      const exactDup = await api
        .post('/api/v1/super-admin/amc/plans')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          name: planName,
          durationMonths: 12,
          priceInr: 49999,
        });

      assert.equal(exactDup.status, 409, JSON.stringify(exactDup.body));
      assert.equal(exactDup.body.success, false);
      assert.equal(exactDup.body.error.code, 'AMC_PLAN_NAME_EXISTS');
      assert.equal(
        exactDup.body.error.message,
        'An AMC plan with this name already exists. Choose another name or inspect the existing plan.'
      );
      assert.equal(exactDup.body.error.details.existingPlanId, createdPlanId);
      assert.equal(exactDup.body.error.details.isActive, true);
      assert.equal(exactDup.body.error.details.status, 'ACTIVE');

      // 3. Leading/trailing spaces duplicate
      const spaceDup = await api
        .post('/api/v1/super-admin/amc/plans')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          name: `   ${planName}   `,
          durationMonths: 6,
          priceInr: 25000,
        });
      assert.equal(spaceDup.status, 409);
      assert.equal(spaceDup.body.error.code, 'AMC_PLAN_NAME_EXISTS');
      assert.equal(spaceDup.body.error.details.existingPlanId, createdPlanId);

      // 4. Case-variant duplicate
      const caseDup = await api
        .post('/api/v1/super-admin/amc/plans')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          name: planName.toLowerCase(),
          durationMonths: 12,
          priceInr: 49999,
        });
      assert.equal(caseDup.status, 409);
      assert.equal(caseDup.body.error.code, 'AMC_PLAN_NAME_EXISTS');
      assert.equal(caseDup.body.error.details.existingPlanId, createdPlanId);

      // Verify no duplicate rows inserted and subscription still points to createdPlanId
      const rows = await controlDb.query(
        `SELECT id FROM amc_plans WHERE LOWER(TRIM(name)) = LOWER($1);`,
        [planName]
      );
      assert.equal(rows.rows.length, 1);

      const subRow = await controlDb.query(
        `SELECT plan_id FROM amc_subscriptions WHERE id = $1;`,
        [subId]
      );
      assert.equal(subRow.rows[0].plan_id, createdPlanId);
    });

    it('detects existing INACTIVE AMC plan duplicates with isActive=false and does not silently reactivate or duplicate', async () => {
      const inactiveId = crypto.randomUUID();
      const inactiveName = `Legacy Silver ${Date.now()}`;
      await controlDb.query(
        `INSERT INTO amc_plans (id, name, duration_months, price_inr, is_active, created_at)
         VALUES ($1, $2, 6, 19999, FALSE, NOW());`,
        [inactiveId, inactiveName]
      );

      const res = await api
        .post('/api/v1/super-admin/amc/plans')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          name: ` ${inactiveName.toUpperCase()} `,
          durationMonths: 12,
          priceInr: 29999,
        });

      assert.equal(res.status, 409, JSON.stringify(res.body));
      assert.equal(res.body.error.code, 'AMC_PLAN_NAME_EXISTS');
      assert.equal(res.body.error.details.existingPlanId, inactiveId);
      assert.equal(res.body.error.details.isActive, false);
      assert.equal(res.body.error.details.status, 'INACTIVE');

      // Plan remains inactive and un-duplicated
      const check = await controlDb.query(
        `SELECT id, is_active FROM amc_plans WHERE LOWER(TRIM(name)) = LOWER($1);`,
        [inactiveName]
      );
      assert.equal(check.rows.length, 1);
      assert.equal(check.rows[0].is_active, false);
    });

    it('handles concurrent duplicate submissions and PostgreSQL 23505 race condition cleanly', async () => {
      const raceName = `Concurrent Gold ${Date.now()}`;

      const [r1, r2, r3] = await Promise.all([
        api
          .post('/api/v1/super-admin/amc/plans')
          .set('Authorization', `Bearer ${superAdminToken}`)
          .send({ name: raceName, durationMonths: 12, priceInr: 35000 }),
        api
          .post('/api/v1/super-admin/amc/plans')
          .set('Authorization', `Bearer ${superAdminToken}`)
          .send({ name: raceName, durationMonths: 12, priceInr: 35000 }),
        api
          .post('/api/v1/super-admin/amc/plans')
          .set('Authorization', `Bearer ${superAdminToken}`)
          .send({ name: raceName, durationMonths: 12, priceInr: 35000 }),
      ]);

      const statuses = [r1.status, r2.status, r3.status].sort((a, b) => a - b);
      assert.deepEqual(statuses, [201, 409, 409]);

      const conflictResponses = [r1, r2, r3].filter((r) => r.status === 409);
      for (const cr of conflictResponses) {
        assert.equal(cr.body.error.code, 'AMC_PLAN_NAME_EXISTS');
      }

      const rows = await controlDb.query(
        `SELECT id FROM amc_plans WHERE LOWER(TRIM(name)) = LOWER($1);`,
        [raceName]
      );
      assert.equal(rows.rows.length, 1);

      // Simulate pure DB 23505 race condition bypassing pre-check
      const repo = new PostgresSuperAdminRepository();
      const origQuery = controlPool.query.bind(controlPool);
      let callIndex = 0;
      controlPool.query = async (sql, params) => {
        callIndex += 1;
        if (callIndex === 1 && String(sql).includes('FROM amc_plans')) {
          return { rows: [] };
        }
        if (String(sql).includes('INSERT INTO amc_plans')) {
          const pg23505 = new Error('duplicate key value violates unique constraint "amc_plans_name_key"');
          pg23505.code = '23505';
          throw pg23505;
        }
        return origQuery(sql, params);
      };

      try {
        await assert.rejects(
          () => repo.createAmcPlan({ name: raceName, durationMonths: 12, priceInr: 35000 }),
          (err) => {
            assert.equal(err.statusCode, 409);
            assert.equal(err.code, 'AMC_PLAN_NAME_EXISTS');
            assert.equal(err.message.includes('amc_plans_name_key'), false);
            return true;
          }
        );
      } finally {
        controlPool.query = origQuery;
      }
    });
  });

  // ============================================================================
  // PHASE 2: MEASUREMENT CONFIGURATION HTTP 500 & FALLBACKS
  // ============================================================================
  describe('Phase 2 — Measurement Config Resolution, Fallbacks & Error Diagnostics', () => {
    it('supports empty history with valid schema, org-wide config, center-specific config, and center fallback to org-wide', async () => {
      // 1. Fresh dairy with valid schema and 0 saved rows -> PLATFORM_DEFAULT + empty history
      const emptyRes = await api
        .get(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
        .set('Authorization', `Bearer ${superAdminToken}`);

      assert.equal(emptyRes.status, 200, JSON.stringify(emptyRes.body));
      assert.equal(emptyRes.body.data.source, 'PLATFORM_DEFAULT');
      assert.equal(emptyRes.body.data.diagnostics.isSavedConfig, false);
      assert.equal(emptyRes.body.data.activeConfig.isSavedConfig, false);
      assert.deepEqual(emptyRes.body.data.history, []);

      // 2. Save org-wide config
      const orgPut = await api
        .put(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          fatEnabled: true,
          fatRequired: true,
          fatUsedForRate: true,
          snfEnabled: false,
          snfRequired: false,
          snfUsedForRate: false,
          degreeEnabled: false,
          degreeRequired: false,
          degreeUsedForRate: false,
          morningShiftStartHour: 5,
          morningShiftEndHour: 14,
        });
      assert.equal(orgPut.status, 200, JSON.stringify(orgPut.body));
      assert.equal(orgPut.body.data.pricingAxesMode, 'FAT_ONLY');

      // 3. Save center-specific config for Center A
      const centerPut = await api
        .put(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          centerId: tenant.centerAId,
          fatEnabled: true,
          fatRequired: true,
          fatUsedForRate: true,
          snfEnabled: true,
          snfRequired: true,
          snfUsedForRate: true,
          degreeEnabled: true,
          degreeRequired: true,
          degreeUsedForRate: true,
          morningShiftStartHour: 4,
          morningShiftEndHour: 15,
        });
      assert.equal(centerPut.status, 200, JSON.stringify(centerPut.body));
      assert.equal(centerPut.body.data.pricingAxesMode, 'FAT_SNF_DEGREE');

      // Center A gets center-specific config
      const centerAGet = await api
        .get(`/api/v1/dairies/${tenant.orgId}/measurement-config?centerId=${tenant.centerAId}`)
        .set('Authorization', `Bearer ${dairyAdminToken}`);
      assert.equal(centerAGet.status, 200);
      assert.equal(centerAGet.body.data.source, 'ACTIVE_TENANT_CONFIG');
      assert.equal(centerAGet.body.data.activeConfig.pricingAxesMode, 'FAT_SNF_DEGREE');
      assert.equal(centerAGet.body.data.activeConfig.centerId, tenant.centerAId);
      assert.equal(centerAGet.body.data.history.length, 2);

      // Center B (no center-specific override) falls back to org-wide FAT_ONLY
      const centerBGet = await api
        .get(`/api/v1/dairies/${tenant.orgId}/measurement-config?centerId=${tenant.centerBId}`)
        .set('Authorization', `Bearer ${dairyAdminToken}`);
      assert.equal(centerBGet.status, 200);
      assert.equal(centerBGet.body.data.source, 'ACTIVE_TENANT_CONFIG');
      assert.equal(centerBGet.body.data.activeConfig.pricingAxesMode, 'FAT_ONLY');
      assert.equal(centerBGet.body.data.activeConfig.centerId, null);
    });

    it('falls back cleanly to control-plane DB when tenant DB schema is missing (42P01) or tenant DB is unavailable', async () => {
      // Seed an isolated dairy whose tenant DB has NO dairy_measurement_configs table (simulating pre-058 tenant DB)
      const pre058Tenant = await seedIsolatedDairyTenant({
        dairyName: 'Pre-058 Tenant Dairy',
        adminRole: 'PRIMARY_DAIRY_ADMIN',
      });

      // Save an org-wide config first (writes to both tenant and control-plane)
      await dairyMeasurementConfigService.upsertConfig({
        organizationId: pre058Tenant.orgId,
        fatEnabled: true,
        fatRequired: true,
        fatUsedForRate: true,
        snfEnabled: false,
        snfRequired: false,
        snfUsedForRate: false,
        degreeEnabled: false,
        degreeRequired: false,
        degreeUsedForRate: false,
        morningShiftStartHour: 6,
        morningShiftEndHour: 16,
      });

      // Drop dairy_measurement_configs ONLY in tenant DB (exactly reproducing DF-SAN-3602 / DF-SAN-4320!)
      await pre058Tenant.tenantDb.query(`DROP TABLE dairy_measurement_configs;`);

      const res = await api
        .get(`/api/v1/dairies/${pre058Tenant.orgId}/measurement-config`)
        .set('Authorization', `Bearer ${superAdminToken}`);

      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.success, true);
      assert.equal(res.body.data.source, 'ACTIVE_CONTROL_PLANE_CONFIG');
      assert.equal(res.body.data.diagnostics.tenantFallbackReason, 'SCHEMA_NOT_READY');
      assert.equal(res.body.data.diagnostics.isSavedConfig, true);
      assert.equal(res.body.data.activeConfig.pricingAxesMode, 'FAT_ONLY');
      assert.equal(res.body.data.history.length, 1);

      // Now test TenantDatabaseUnavailableError fallback with mocked getStrictTenantDb
      const unavailTenant = await seedIsolatedDairyTenant({ dairyName: 'Unavailable Tenant Dairy' });
      await dairyMeasurementConfigService.upsertConfig({
        organizationId: unavailTenant.orgId,
        fatEnabled: true,
        fatRequired: true,
        fatUsedForRate: true,
        snfEnabled: true,
        snfRequired: true,
        snfUsedForRate: true,
        degreeEnabled: false,
        degreeRequired: false,
        degreeUsedForRate: false,
      });

      const origGetStrict = tenantDbManager.getStrictTenantDb.bind(tenantDbManager);
      const { TenantDatabaseUnavailableError } = await import(
        '../dist/infrastructure/database/TenantDatabaseManager.js'
      );
      tenantDbManager.getStrictTenantDb = async (id) => {
        if (id === unavailTenant.orgId) {
          throw new TenantDatabaseUnavailableError(id, 'PENDING', 'Provisioning pending');
        }
        return origGetStrict(id);
      };

      try {
        const fallbackRes = await api
          .get(`/api/v1/dairies/${unavailTenant.orgId}/measurement-config`)
          .set('Authorization', `Bearer ${superAdminToken}`);
        assert.equal(fallbackRes.status, 200);
        assert.equal(fallbackRes.body.data.source, 'ACTIVE_CONTROL_PLANE_CONFIG');
        assert.equal(fallbackRes.body.data.diagnostics.tenantFallbackReason, 'DATABASE_UNAVAILABLE');
        assert.equal(fallbackRes.body.data.history.length, 1);
      } finally {
        tenantDbManager.getStrictTenantDb = origGetStrict;
      }
    });

    it('returns explicit 503 SCHEMA_NOT_READY when schema is missing in control-plane/both DBs, and never hides 08006 connection or 42501 permission errors', async () => {
      const origGetStrict = tenantDbManager.getStrictTenantDb.bind(tenantDbManager);
      const origGetControl = tenantDbManager.getControlPlaneDb.bind(tenantDbManager);

      const err42P01 = Object.assign(new Error('relation "dairy_measurement_configs" does not exist'), {
        code: '42P01',
      });
      const err08006 = Object.assign(new Error('connection failure'), { code: '08006' });
      const err42501 = Object.assign(new Error('permission denied for table dairy_measurement_configs'), {
        code: '42501',
      });

      try {
        const realControl = origGetControl();
        const wrapMeasurementError = (err) => ({
          query: async (sql, params) => {
            if (String(sql).includes('dairy_measurement_configs')) {
              throw err;
            }
            return realControl.query(sql, params);
          },
          withTransaction: realControl.withTransaction.bind(realControl),
        });

        // 1. Schema missing in BOTH tenant and control-plane -> 503 MEASUREMENT_CONFIG_SCHEMA_NOT_READY
        tenantDbManager.getStrictTenantDb = async () => wrapMeasurementError(err42P01);
        tenantDbManager.getControlPlaneDb = () => wrapMeasurementError(err42P01);

        const bothMissingRes = await api
          .get(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
          .set('Authorization', `Bearer ${superAdminToken}`);
        assert.equal(bothMissingRes.status, 503, JSON.stringify(bothMissingRes.body));
        assert.equal(bothMissingRes.body.error.code, 'MEASUREMENT_CONFIG_SCHEMA_NOT_READY');
        assert.equal(bothMissingRes.body.error.details.status, 'SCHEMA_NOT_READY');

        // 2. Control-plane schema missing when tenant DB has valid config -> tenant DB still succeeds!
        tenantDbManager.getStrictTenantDb = origGetStrict;
        const cpMissingTenantOk = await api
          .get(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
          .set('Authorization', `Bearer ${superAdminToken}`);
        assert.equal(cpMissingTenantOk.status, 200);
        assert.equal(cpMissingTenantOk.body.data.source, 'ACTIVE_TENANT_CONFIG');

        // 3. True connection failure (08006) -> 503 DATABASE_UNAVAILABLE (never hidden as empty history or platform default!)
        tenantDbManager.getStrictTenantDb = async () => ({ query: async () => { throw err08006; } });
        tenantDbManager.getControlPlaneDb = origGetControl;
        const connFailRes = await api
          .get(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
          .set('Authorization', `Bearer ${superAdminToken}`);
        assert.equal(connFailRes.status, 503, JSON.stringify(connFailRes.body));
        assert.equal(connFailRes.body.error.code, 'DATABASE_UNAVAILABLE');
        assert.equal(connFailRes.body.error.details.status, 'DATABASE_UNAVAILABLE');

        // 4. True permission error (42501) -> 403 MEASUREMENT_CONFIG_PERMISSION_DENIED
        tenantDbManager.getStrictTenantDb = async () => ({ query: async () => { throw err42501; } });
        const permFailRes = await api
          .get(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
          .set('Authorization', `Bearer ${superAdminToken}`);
        assert.equal(permFailRes.status, 403, JSON.stringify(permFailRes.body));
        assert.equal(permFailRes.body.error.code, 'MEASUREMENT_CONFIG_PERMISSION_DENIED');
      } finally {
        tenantDbManager.getStrictTenantDb = origGetStrict;
        tenantDbManager.getControlPlaneDb = origGetControl;
      }
    });
  });

  // ============================================================================
  // PHASE 3: VISION OCR UPSTREAM HTTP 402 & VALIDATIONS
  // ============================================================================
  describe('Phase 3 — Vision OCR HTTP 402 Credit/Spending-Limit Handling & Validations', () => {
    it('classifies HTTP 402 insufficient account credits, key spending limit, in-flight budget, and non-JSON 402 with full secret redaction', async () => {
      const secretKey = 'sk-or-v1-super-secret-ocr-key-123456';
      const cases = [
        {
          name: 'insufficient OpenRouter credits',
          status: 402,
          headers: new Headers({ 'retry-after': '120' }),
          body: JSON.stringify({
            error: {
              code: 402,
              type: 'insufficient_credits',
              message: `Insufficient credits for account owner@dairy.in with key ${secretKey}`,
              metadata: {
                reason: 'insufficient_credits',
                limit_source: 'account_credits',
                remedy_hint: 'Add credits at openrouter.ai/settings/credits',
              },
            },
          }),
          expectedReason: 'insufficient_credits',
          expectedSource: 'account_credits',
          expectedMsgMatch: /credits/i,
        },
        {
          name: 'API key spending limit reached',
          status: 402,
          headers: new Headers(),
          body: JSON.stringify({
            error: {
              code: 'key_limit_exceeded',
              type: 'spending_limit_error',
              message: `API key limit reached for Bearer ${secretKey}`,
              metadata: {
                reason: 'api_key_spending_limit_reached',
                limit_source: 'api_key_limit',
                remedy_hint: 'Increase API key spending limit',
              },
            },
          }),
          expectedReason: 'api_key_spending_limit_reached',
          expectedSource: 'api_key_limit',
          expectedMsgMatch: /spending limit/i,
        },
        {
          name: 'in-flight request spending budget exhausted',
          status: 402,
          headers: new Headers(),
          body: JSON.stringify({
            error: {
              code: 402,
              message: 'This request requires more credits, or fewer max_tokens. You can only afford 2048.',
              metadata: {
                reason: 'in_flight_budget_exhausted',
                limit_source: 'in_flight_budget',
                remedy_hint: 'Top up credits or reduce max_tokens',
              },
            },
          }),
          expectedReason: 'in_flight_budget_exhausted',
          expectedSource: 'in_flight_budget',
          expectedMsgMatch: /in-flight/i,
        },
        {
          name: 'HTTP 402 without JSON response body',
          status: 402,
          headers: new Headers({ 'retry-after': '30' }),
          body: 'Payment Required - please add funds',
          expectedReason: 'PAYMENT_REQUIRED',
          expectedSource: 'PROVIDER_BILLING',
          expectedMsgMatch: /payment, available-credit, or spending-limit/i,
        },
      ];

      for (const tc of cases) {
        const mockFetch = async () => ({
          ok: false,
          status: tc.status,
          headers: tc.headers,
          text: async () => tc.body,
        });
        const service = new VisionOcrService({ fetchImpl: mockFetch });
        await assert.rejects(
          () =>
            service.extractRateMatrix(
              { fileBase64: SAMPLE_PNG_BASE64, mimeType: 'image/png' },
              {
                provider: 'OPENAI_COMPATIBLE',
                apiBaseUrl: 'https://openrouter.ai/api/v1',
                apiKey: secretKey,
                modelId: 'openai/gpt-4.1-mini',
              }
            ),
          (err) => {
            assert.equal(err.code, 'VISION_OCR_INSUFFICIENT_CREDITS', tc.name);
            assert.equal(err.statusCode, 502, tc.name);
            assert.match(err.message, tc.expectedMsgMatch, tc.name);
            assert.equal(/model ID and document format/i.test(err.message), false, tc.name);
            assert.equal(err.details.upstreamStatus, 402, tc.name);
            assert.equal(err.details.metadata.reason, tc.expectedReason, tc.name);
            assert.equal(err.details.metadata.limit_source, tc.expectedSource, tc.name);
            const serialized = JSON.stringify({ message: err.message, details: err.details });
            assert.equal(serialized.includes(secretKey), false, tc.name);
            assert.equal(serialized.includes('sk-or-v1'), false, tc.name);
            assert.equal(serialized.includes('owner@dairy.in'), false, tc.name);
            return true;
          }
        );
      }

      // Direct helper check
      assert.match(buildSafeUpstreamHttpErrorMessage(402), /payment, available-credit, or spending-limit/i);
      const sse402 = buildUpstream402InsufficientCreditsError(
        JSON.stringify({ error: { code: 402, message: 'Insufficient credits' } })
      );
      assert.equal(sse402.code, 'VISION_OCR_INSUFFICIENT_CREDITS');
    });

    it('enforces file/MIME/PDF/size/status validations (401/403/429/500/502/503) and keeps OCR route output Draft-only', async () => {
      const service = new VisionOcrService();

      // Unsupported MIME
      await assert.rejects(
        () =>
          service.extractRateMatrix(
            { fileBase64: SAMPLE_PNG_BASE64, mimeType: 'text/plain' },
            { provider: 'OPENAI_COMPATIBLE', apiBaseUrl: 'https://openrouter.ai/api/v1', apiKey: 'sk-or-v1-t', modelId: 'openai/gpt-4.1-mini' }
          ),
        (err) => err.code === 'UNSUPPORTED_DOCUMENT_TYPE' && err.statusCode === 400
      );

      // Invalid PDF header
      await assert.rejects(
        () =>
          service.extractRateMatrix(
            { fileBase64: Buffer.from('NOT-A-PDF-HEADER').toString('base64'), mimeType: 'application/pdf' },
            { provider: 'OPENAI_COMPATIBLE', apiBaseUrl: 'https://openrouter.ai/api/v1', apiKey: 'sk-or-v1-t', modelId: 'openai/gpt-4.1-mini' }
          ),
        (err) => err.code === 'INVALID_PDF_HEADER' && err.statusCode === 400
      );

      // File too large
      await assert.rejects(
        () =>
          service.extractRateMatrix(
            { fileBase64: Buffer.alloc(2048, 65).toString('base64'), mimeType: 'image/png' },
            {
              provider: 'OPENAI_COMPATIBLE',
              apiBaseUrl: 'https://openrouter.ai/api/v1',
              apiKey: 'sk-or-v1-t',
              modelId: 'openai/gpt-4.1-mini',
              maxFileBytes: 1024,
            }
          ),
        (err) => err.code === 'DOCUMENT_TOO_LARGE' && err.statusCode === 413
      );

      // Upstream 403, 500, 502, 503 mapping (and 429 -> dedicated VISION_OCR_QUOTA_EXCEEDED)
      for (const [httpStatus, expectedMapped, expectedCode] of [
        [403, 502, 'VISION_OCR_PROVIDER_ERROR'],
        [429, 429, 'VISION_OCR_QUOTA_EXCEEDED'],
        [500, 502, 'VISION_OCR_PROVIDER_ERROR'],
        [502, 502, 'VISION_OCR_PROVIDER_ERROR'],
        [503, 502, 'VISION_OCR_PROVIDER_ERROR'],
      ]) {
        const s = new VisionOcrService({
          fetchImpl: async () => ({ ok: false, status: httpStatus, text: async () => 'upstream err' }),
        });
        await assert.rejects(
          () =>
            s.extractRateMatrix(
              { fileBase64: SAMPLE_PNG_BASE64, mimeType: 'image/png' },
              {
                provider: 'OPENAI_COMPATIBLE',
                apiBaseUrl: 'https://openrouter.ai/api/v1',
                apiKey: 'sk-or-v1-t',
                modelId: 'openai/gpt-4.1-mini',
              }
            ),
          (err) => err.code === expectedCode && err.statusCode === expectedMapped
        );
      }

      // Route test: HTTP 402 & SSE 402 map to 502 VISION_OCR_INSUFFICIENT_CREDITS with safe metadata, and valid OCR never auto-publishes
      const originalFetch = globalThis.fetch;
      try {
        const routeSecretKey = 'sk-or-v1-route-402-secret-999999';
        globalThis.fetch = async () => ({
          ok: false,
          status: 402,
          headers: new Headers({ 'retry-after': '120' }),
          text: async () =>
            JSON.stringify({
              error: {
                code: 402,
                type: 'insufficient_credits',
                message: `Insufficient credits for Bearer ${routeSecretKey}`,
                metadata: {
                  reason: 'ACCOUNT_CREDITS_EXHAUSTED',
                  limit_source: 'ACCOUNT_CREDITS',
                  remedy_hint: 'Add credits at openrouter.ai/settings/credits',
                },
              },
            }),
        });

        const err402Res = await withEnv(
          {
            VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
            VISION_OCR_BASE_URL: 'https://openrouter.ai/api/v1',
            VISION_OCR_API_KEY: routeSecretKey,
            VISION_OCR_MODEL_ID: 'openai/gpt-4.1-mini',
          },
          () =>
            api
              .post('/api/v1/rate-charts/ocr-extract')
              .set('Authorization', `Bearer ${dairyAdminToken}`)
              .send({
                fileBase64: SAMPLE_PNG_BASE64,
                mimeType: 'image/png',
                fileName: 'chart.png',
                milkCategory: 'COW',
              })
        );
        assert.equal(err402Res.status, 502);
        assert.equal(err402Res.body.success, false);
        assert.equal(err402Res.body.error.code, 'VISION_OCR_INSUFFICIENT_CREDITS');
        assert.notEqual(err402Res.body.error.code, 'VISION_OCR_PROVIDER_ERROR');
        assert.equal(err402Res.body.error.details.upstreamStatus, 402);
        assert.equal(err402Res.body.error.details.metadata.reason, 'ACCOUNT_CREDITS_EXHAUSTED');
        assert.equal(err402Res.body.error.details.metadata.limit_source, 'ACCOUNT_CREDITS');
        assert.equal(
          err402Res.body.error.details.metadata.remedy_hint,
          'Add credits at openrouter.ai/settings/credits'
        );
        assert.equal(err402Res.body.error.details.retryAfter, '120');
        assert.equal(JSON.stringify(err402Res.body).includes(routeSecretKey), false);

        // Route test: mid-stream SSE error.code === 402 maps identically to 502 VISION_OCR_INSUFFICIENT_CREDITS
        globalThis.fetch = async () => {
          const encoder = new TextEncoder();
          const body = new ReadableStream({
            start(controller) {
              controller.enqueue(encoder.encode(': OPENROUTER PROCESSING\n\n'));
              controller.enqueue(
                encoder.encode(
                  `data: ${JSON.stringify({
                    error: {
                      code: 402,
                      message: `API key limit reached for Bearer ${routeSecretKey}`,
                      metadata: {
                        reason: 'API_KEY_SPENDING_LIMIT_REACHED',
                        limit_source: 'API_KEY',
                        remedy_hint: 'Increase the OpenRouter API key spending limit',
                      },
                    },
                  })}\n\n`
                )
              );
              controller.close();
            },
          });
          return {
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'text/event-stream; charset=utf-8' }),
            body,
          };
        };

        const sse402Res = await withEnv(
          {
            VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
            VISION_OCR_BASE_URL: 'https://openrouter.ai/api/v1',
            VISION_OCR_API_KEY: routeSecretKey,
            VISION_OCR_MODEL_ID: 'openai/gpt-4.1-mini',
          },
          () =>
            api
              .post('/api/v1/rate-charts/ocr-extract')
              .set('Authorization', `Bearer ${dairyAdminToken}`)
              .send({
                fileBase64: SAMPLE_PNG_BASE64,
                mimeType: 'image/png',
                fileName: 'chart.png',
                milkCategory: 'COW',
              })
        );
        assert.equal(sse402Res.status, 502);
        assert.equal(sse402Res.body.success, false);
        assert.equal(sse402Res.body.error.code, 'VISION_OCR_INSUFFICIENT_CREDITS');
        assert.notEqual(sse402Res.body.error.code, 'VISION_OCR_PROVIDER_ERROR');
        assert.equal(sse402Res.body.error.details.upstreamStatus, 402);
        assert.equal(sse402Res.body.error.details.metadata.reason, 'API_KEY_SPENDING_LIMIT_REACHED');
        assert.equal(sse402Res.body.error.details.metadata.limit_source, 'API_KEY');
        assert.equal(
          sse402Res.body.error.details.metadata.remedy_hint,
          'Increase the OpenRouter API key spending limit'
        );
        assert.equal(JSON.stringify(sse402Res.body).includes(routeSecretKey), false);

        // Valid response creates preview only (zero rate_charts rows created/published)
        const beforeCharts = await tenant.tenantDb.query(
          `SELECT COUNT(*)::int AS cnt FROM rate_charts WHERE organization_id = $1;`,
          [tenant.orgId]
        );
        globalThis.fetch = async () => ({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            model: 'openai/gpt-4.1-mini',
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    milkCategory: 'COW',
                    axesMode: 'FAT_SNF',
                    warnings: [],
                    rows: [{ fat: 4.0, snf: 8.5, degree: null, ratePerLiter: 42.5, confidence: 0.96, rawText: null }],
                  }),
                },
              },
            ],
          }),
        });

        const okRes = await withEnv(
          {
            VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
            VISION_OCR_BASE_URL: 'https://openrouter.ai/api/v1',
            VISION_OCR_API_KEY: 'sk-or-v1-route-ok-test',
            VISION_OCR_MODEL_ID: 'openai/gpt-4.1-mini',
          },
          () =>
            api
              .post('/api/v1/rate-charts/ocr-extract')
              .set('Authorization', `Bearer ${dairyAdminToken}`)
              .send({
                fileBase64: SAMPLE_PNG_BASE64,
                mimeType: 'image/png',
                fileName: 'chart.png',
                milkCategory: 'COW',
              })
        );
        assert.equal(okRes.status, 200);
        assert.equal(okRes.body.data.requiresAdminReview, true);
        assert.equal(okRes.body.data.autoPublished, false);

        const afterCharts = await tenant.tenantDb.query(
          `SELECT COUNT(*)::int AS cnt FROM rate_charts WHERE organization_id = $1;`,
          [tenant.orgId]
        );
        assert.equal(afterCharts.rows[0].cnt, beforeCharts.rows[0].cnt);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });
});
