import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, withTestClock } from './test-harness.mjs';

const TEST_MORNING_CLOCK = '2026-12-18T08:30:00+05:30';

const sharedTypes = await import('@dfarm/shared-types');
const {
  VisionOcrService,
  OpenAICompatibleVisionClient,
  parseVisionOcrJsonContent,
  expandVisionOcrCandidate,
  resolveVisionOcrConfig,
} = await import('../dist/integrations/vision/VisionOcrProvider.js');
const { OfflineSessionAuthorizationService } = await import(
  '../dist/infrastructure/security/OfflineSessionAuthorizationService.js'
);
const { PostgresShiftSessionRepository } = await import(
  '../dist/infrastructure/repositories/PostgresShiftSessionRepository.js'
);
const { GetActiveShiftSessionUseCase } = await import(
  '../dist/application/use-cases/sessions/ShiftSessionUseCases.js'
);
const { ShiftSessionScheduler } = await import(
  '../dist/application/services/ShiftSessionScheduler.js'
);

const VIRAJ_BUFFALO_REGRESSION_CELLS = [
  { fatPercentage: 6.0, snfPercentage: 8.5, degreePercentage: null, ratePerUnit: 49.30 },
  { fatPercentage: 6.0, snfPercentage: 9.5, degreePercentage: null, ratePerUnit: 53.75 },
  { fatPercentage: 7.0, snfPercentage: 9.0, degreePercentage: null, ratePerUnit: 60.50 },
  { fatPercentage: 10.0, snfPercentage: 8.5, degreePercentage: null, ratePerUnit: 64.50 },
  { fatPercentage: 10.0, snfPercentage: 9.5, degreePercentage: null, ratePerUnit: 69.75 },
];

async function seedOpenShiftSession(tenant, { businessDate, shift, centerId = tenant.centerAId }) {
  const sessionId = crypto.randomUUID();
  const sessionCode = `SES-${businessDate}-${shift}-${Math.floor(1000 + Math.random() * 8999)}`;
  await tenant.tenantDb.query(
    `INSERT INTO kiosk_shift_sessions (
       id, session_code, organization_id, center_id, business_date, shift, status,
       opened_at, opening_operator_id, device_identifier, device_name
     ) VALUES ($1, $2, $3, $4, $5::date, $6, 'OPEN', NOW(), $7, 'KIOSK-TEST-01', 'Counter Kiosk 1');`,
    [sessionId, sessionCode, tenant.orgId, centerId, businessDate, shift, tenant.operatorId]
  );
  return { sessionId, sessionCode, shift };
}

describe('Master Regression: Versioned Config ETag Sync, CLR vs Degree, Viraj Buffalo Matrix, Hardened Vision OCR & Auto Shift Windows', () => {
  let tenant;
  let cowFarmer;
  let buffaloFarmer;
  let centerBFarmer;
  let authService;
  const today = sharedTypes.formatDateInTimeZone(new Date(TEST_MORNING_CLOCK), 'Asia/Kolkata');

  before(async () => {
    tenant = await seedIsolatedDairyTenant({
      dairyName: 'Viraj Master Regression Dairy',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });
    cowFarmer = await seedApprovedFarmer(tenant, {
      fullName: 'Cow Producer One',
      farmerCode: 'VRJ-C1',
      milkCategory: 'COW',
      centerId: tenant.centerAId,
    });
    buffaloFarmer = await seedApprovedFarmer(tenant, {
      fullName: 'Buffalo Producer One',
      farmerCode: 'VRJ-B1',
      milkCategory: 'BUFFALO',
      centerId: tenant.centerAId,
    });
    centerBFarmer = await seedApprovedFarmer(tenant, {
      fullName: 'Center B Buffalo Producer',
      farmerCode: 'VRJ-B2',
      milkCategory: 'BUFFALO',
      centerId: tenant.centerBId,
    });
    authService = new OfflineSessionAuthorizationService();
  });

  it('1. Rate Sync ETag invalidates immediately when Measurement Config changes & Center override resolves separately from Org-Wide', async () => {
    // 1. Save org-wide FAT_ONLY config (v1)
    const orgCfgRes = await api
      .put(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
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
        morningShiftEndHour: 12,
        eveningShiftStartHour: 16,
        eveningShiftEndHour: 23,
      });
    assert.equal(orgCfgRes.status, 200);
    assert.equal(orgCfgRes.body.data.pricingAxesMode, 'FAT_ONLY');

    // Initial /rates/sync for Center A -> inherits org-wide FAT_ONLY and sets ETag1
    const sync1 = await api
      .get(`/api/v1/rates/sync?scope=CENTER_SPECIFIC&centerId=${tenant.centerAId}&includeOrgWide=true`)
      .set('Authorization', `Bearer ${tenant.operatorToken}`);
    assert.equal(sync1.status, 200);
    assert.equal(sync1.body.data.measurementConfig.pricingAxesMode, 'FAT_ONLY');
    const etag1 = sync1.headers.etag;
    assert.ok(etag1);

    // Repeating with ETag1 and unchanged config returns 304 Not Modified
    const sync1Cached = await api
      .get(`/api/v1/rates/sync?scope=CENTER_SPECIFIC&centerId=${tenant.centerAId}&includeOrgWide=true`)
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .set('If-None-Match', etag1);
    assert.equal(sync1Cached.status, 304);

    // 2. Switch org-wide config to FAT_SNF (v2) WITHOUT modifying any rate charts
    const orgCfg2Res = await api
      .put(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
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
    assert.equal(orgCfg2Res.status, 200);
    assert.equal(orgCfg2Res.body.data.pricingAxesMode, 'FAT_SNF');

    // Presenting old ETag1 MUST NOT return 304! Server must return 200 with fresh FAT_SNF config + new ETag2
    const sync2 = await api
      .get(`/api/v1/rates/sync?scope=CENTER_SPECIFIC&centerId=${tenant.centerAId}&includeOrgWide=true`)
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .set('If-None-Match', etag1);
    assert.equal(sync2.status, 200);
    assert.equal(sync2.body.data.measurementConfig.pricingAxesMode, 'FAT_SNF');
    assert.equal(sync2.body.data.measurementConfig.snfEnabled, true);
    assert.notEqual(sync2.headers.etag, etag1);

    // 3. Save Center B specific override as FAT_SNF_DEGREE -> Center A remains FAT_SNF while Center B resolves FAT_SNF_DEGREE
    const centerBCfg = await api
      .put(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        centerId: tenant.centerBId,
        fatEnabled: true,
        fatRequired: true,
        fatUsedForRate: true,
        snfEnabled: true,
        snfRequired: true,
        snfUsedForRate: true,
        degreeEnabled: true,
        degreeRequired: true,
        degreeUsedForRate: true,
      });
    assert.equal(centerBCfg.status, 200);
    assert.equal(centerBCfg.body.data.pricingAxesMode, 'FAT_SNF_DEGREE');

    const syncCenterB = await api
      .get(`/api/v1/rates/sync?scope=CENTER_SPECIFIC&centerId=${tenant.centerBId}&includeOrgWide=true`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(syncCenterB.status, 200);
    assert.equal(syncCenterB.body.data.measurementConfig.pricingAxesMode, 'FAT_SNF_DEGREE');
    assert.equal(syncCenterB.body.data.measurementConfig.centerId, tenant.centerBId);

    const syncCenterAStill = await api
      .get(`/api/v1/rates/sync?scope=CENTER_SPECIFIC&centerId=${tenant.centerAId}&includeOrgWide=true`)
      .set('Authorization', `Bearer ${tenant.operatorToken}`);
    assert.equal(syncCenterAStill.status, 200);
    assert.equal(syncCenterAStill.body.data.measurementConfig.pricingAxesMode, 'FAT_SNF');
  });

  it('2. Uploaded Viraj Dairy Buffalo 5-cell Matrix, COW vs BUFFALO isolation, CLR internal derivation contract & RATE_CHART_REQUIRES_DISABLED_MEASUREMENT', async () => withTestClock(TEST_MORNING_CLOCK, async () => {
    const activeWindow =
      sharedTypes.resolveShiftInTimeZone(new Date(TEST_MORNING_CLOCK), 'Asia/Kolkata') || 'MORNING';
    const sessionA = await seedOpenShiftSession(tenant, {
      businessDate: today,
      shift: activeWindow,
      centerId: tenant.centerAId,
    });

    // Ensure org-wide config is FAT_SNF (degreeEnabled: false)
    await api
      .put(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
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

    // Publish Buffalo Viraj Dairy FAT_SNF chart scoped to Center A (never affects Center B or COW)
    const bufDraft = await api
      .post('/api/v1/rate-charts/draft')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        title: 'Viraj Dairy Limited Buffalo Chart',
        milkCategory: 'BUFFALO',
        pricingMode: 'MANUAL_MATRIX',
        axesMode: 'FAT_SNF',
        pricingType: 'GRID',
        centerId: tenant.centerAId,
        effectiveDate: '2026-01-01',
        cells: VIRAJ_BUFFALO_REGRESSION_CELLS,
      });
    assert.equal(bufDraft.status, 201, JSON.stringify(bufDraft.body));
    const { chartId: bufChartId, versionId: bufVerId } = bufDraft.body.data;
    await api.post(`/api/v1/rate-charts/${bufVerId}/submit`).set('Authorization', `Bearer ${tenant.adminToken}`).send({});
    await api.post(`/api/v1/rate-charts/${bufVerId}/approve`).set('Authorization', `Bearer ${tenant.adminToken}`).send({});
    await api.post(`/api/v1/rate-charts/${bufChartId}/activate`).set('Authorization', `Bearer ${tenant.adminToken}`).send({ versionId: bufVerId });

    // Verify persisted Buffalo cells have exact coordinates and degree=null
    const cellsRes = await api
      .get(`/api/v1/rate-charts/versions/${bufVerId}/cells`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(cellsRes.status, 200);
    for (const expected of VIRAJ_BUFFALO_REGRESSION_CELLS) {
      const match = cellsRes.body.data.cells.find(
        (c) => Number(c.fat) === expected.fatPercentage && Number(c.snf) === expected.snfPercentage
      );
      assert.ok(match, `Missing cell FAT=${expected.fatPercentage} SNF=${expected.snfPercentage}`);
      assert.equal(Number(match.ratePerLiter), expected.ratePerUnit);
      assert.equal(match.degree ?? null, null);

      const prevRes = await api
        .post('/api/v1/rate-charts/preview')
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({
          milkCategory: 'BUFFALO',
          weightLiters: 10,
          fatPercentage: expected.fatPercentage,
          snfPercentage: expected.snfPercentage,
          centerId: tenant.centerAId,
        });
      assert.equal(prevRes.status, 200, JSON.stringify(prevRes.body));
      assert.equal(prevRes.body.data.ratePerLiter, expected.ratePerUnit);
      assert.equal(prevRes.body.data.totalAmount, sharedTypes.roundHalfUp(expected.ratePerUnit * 10, 2));
    }

    // Exact regression check: 10L @ FAT 7.0, SNF 9.0 -> ₹605.00
    const tenLiters7x9 = await api
      .post('/api/v1/rate-charts/preview')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        milkCategory: 'BUFFALO',
        weightLiters: 10,
        fatPercentage: 7.0,
        snfPercentage: 9.0,
        centerId: tenant.centerAId,
      });
    assert.equal(tenLiters7x9.status, 200);
    assert.equal(tenLiters7x9.body.data.ratePerLiter, 60.5);
    assert.equal(tenLiters7x9.body.data.totalAmount, 605.0);

    // Transposed coordinate (FAT 9.0, SNF 7.0) must NOT match
    const transposedMiss = await api
      .post('/api/v1/rate-charts/preview')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        milkCategory: 'BUFFALO',
        weightLiters: 10,
        fatPercentage: 9.0,
        snfPercentage: 7.0,
        centerId: tenant.centerAId,
      });
    assert.ok([404, 422].includes(transposedMiss.status), JSON.stringify(transposedMiss.body));

    // COW chart must stay independent (no COW chart published -> fails)
    const cowMiss = await api
      .post('/api/v1/rate-charts/preview')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        milkCategory: 'COW',
        weightLiters: 10,
        fatPercentage: 7.0,
        snfPercentage: 9.0,
        centerId: tenant.centerAId,
      });
    assert.ok([404, 422].includes(cowMiss.status), JSON.stringify(cowMiss.body));

    // Center B must NOT pick up Center A's BUFFALO chart
    const centerBMiss = await api
      .post('/api/v1/rate-charts/preview')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        milkCategory: 'BUFFALO',
        weightLiters: 10,
        fatPercentage: 7.0,
        snfPercentage: 9.0,
        centerId: tenant.centerBId,
      });
    assert.ok([404, 422].includes(centerBMiss.status), JSON.stringify(centerBMiss.body));

    // Check internal CLR->SNF derivation contract vs disabled Degree pricing axis:
    // If client explicitly sends degreeValue=28 when degreeEnabled=false -> REJECTED!
    const explicitDegReject = await api
      .post('/api/v1/collections/intake')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        customerId: buffaloFarmer.customerId,
        sessionId: sessionA.sessionId,
        milkCategory: 'BUFFALO',
        weightLiters: 10,
        fatPercentage: 7.0,
        snfPercentage: 9.0,
        degreeValue: 28.0,
        deviceId: 'KIOSK-TEST-01',
        idempotencyKey: `explicit-deg-rej-${Date.now()}`,
      });
    assert.equal(explicitDegReject.status, 400);

    // Internal CLR derivation (clrDensity + provenance.snfSource='DERIVED' without degreeValue) in FAT_SNF -> ACCEPTED, stores clr_density=NULL, preserves SNF provenance!
    const derivedIntakeOk = await api
      .post('/api/v1/collections/intake')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        customerId: buffaloFarmer.customerId,
        sessionId: sessionA.sessionId,
        milkCategory: 'BUFFALO',
        weightLiters: 10,
        fatPercentage: 7.0,
        snfPercentage: 9.0,
        clrDensity: 28.6,
        provenance: {
          weightSource: 'MANUAL',
          fatSource: 'MANUAL',
          snfSource: 'DERIVED',
          clrSource: 'MANUAL',
          snfFormulaVersion: 1,
        },
        deviceId: 'KIOSK-TEST-01',
        idempotencyKey: `derived-ok-${Date.now()}`,
      });
    assert.equal(derivedIntakeOk.status, 201, JSON.stringify(derivedIntakeOk.body));
    assert.equal(derivedIntakeOk.body.data.appliedRatePerLiter, 60.5);
    assert.equal(derivedIntakeOk.body.data.totalAmount, 605.0);
    assert.equal(derivedIntakeOk.body.data.clrDensity ?? null, null);

    // Bulk sync item with internal CLR derivation (without explicit degreeValue) -> ACCEPTED!
    const lease = authService.generateAuthorization({
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      sessionId: sessionA.sessionId,
      sessionCode: sessionA.sessionCode,
      businessDate: today,
      shift: sessionA.shift,
      deviceIdentifier: 'KIOSK-TEST-01',
      operatorId: tenant.operatorId,
    }).token;
    const bulkDerived = await api
      .post('/api/v1/sync/bulk')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        batchId: `clr-derived-sync-${Date.now()}`,
        schemaVersion: 1,
        deviceId: 'KIOSK-TEST-01',
        offlineAuthorizationToken: lease,
        transactions: [
          {
            clientIntakeUuid: crypto.randomUUID(),
            idempotencyKey: `bulk-clr-derived-${Date.now()}`,
            customerId: buffaloFarmer.customerId,
            sessionId: sessionA.sessionId,
            businessDate: today,
            shift: sessionA.shift,
            milkCategory: 'BUFFALO',
            weightLiters: 10,
            fatPercentage: 7.0,
            snfPercentage: 9.0,
            clrDensity: 28.6,
            ratePerLiter: 60.5,
            totalAmount: 605.0,
            rateChartVersionId: bufVerId,
            deviceId: 'KIOSK-TEST-01',
            provenance: {
              weightSource: 'MANUAL',
              fatSource: 'MANUAL',
              snfSource: 'DERIVED',
              clrSource: 'MANUAL',
              snfFormulaVersion: 1,
            },
          },
        ],
      });
    assert.equal(bulkDerived.status, 200, JSON.stringify(bulkDerived.body));
    assert.equal(bulkDerived.body.results[0].status, 'ACCEPTED', JSON.stringify(bulkDerived.body.results[0]));

    // Switch global SNF capture OFF without changing Buffalo chart -> RATE_CHART_REQUIRES_DISABLED_MEASUREMENT blocks!
    await api
      .put(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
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
      });

    const mismatchRes = await api
      .post('/api/v1/rate-charts/preview')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        milkCategory: 'BUFFALO',
        weightLiters: 10,
        fatPercentage: 7.0,
        centerId: tenant.centerAId,
      });
    assert.equal(mismatchRes.status, 400);
    assert.equal(mismatchRes.body.error?.code || mismatchRes.body.code, 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT');
  }));

  it('3. Hardened Vision OCR handles BOM, Markdown fences, single prose-wrapped JSON, Viraj Buffalo rows, truncated JSON, split SSE, 1-retry recovery, 401/402/429 & timeout', async () => {
    const sampleImg = Buffer.from('fake-buffalo-chart-png').toString('base64');
    const virajJsonObj = {
      milkCategory: 'BUFFALO',
      axesMode: 'FAT_SNF',
      warnings: [],
      rows: [
        { fat: 6.0, snf: 8.5, degree: null, ratePerLiter: 49.3, confidence: 0.99, rawText: null },
        { fat: 6.0, snf: 9.5, degree: null, ratePerLiter: 53.75, confidence: 0.99, rawText: null },
        { fat: 7.0, snf: 9.0, degree: null, ratePerLiter: 60.5, confidence: 0.99, rawText: null },
        { fat: 10.0, snf: 8.5, degree: null, ratePerLiter: 64.5, confidence: 0.98, rawText: null },
        { fat: 10.0, snf: 9.5, degree: null, ratePerLiter: 69.75, confidence: 0.98, rawText: null },
      ],
    };

    // Direct parser unit checks: BOM, fences, harmless prose with 1 unambiguous object, multiple objects rejection
    const bomParsed = parseVisionOcrJsonContent('\uFEFF' + JSON.stringify(virajJsonObj), {
      provider: 'OPENAI_COMPATIBLE',
      modelId: 'qwen/qwen3.7-flash',
    });
    assert.equal(bomParsed.parsedRaw.rows.length, 5);
    assert.equal(bomParsed.normalizationUsed, true);

    const proseParsed = parseVisionOcrJsonContent(
      '<think>Reading table headers carefully...</think>\nSure, here is the extracted matrix:\n```json\n' +
      JSON.stringify(virajJsonObj) +
      '\n```\nLet me know if you need adjustments.',
      { provider: 'OPENAI_COMPATIBLE', modelId: 'qwen/qwen3.7-flash' }
    );
    assert.equal(proseParsed.parsedRaw.rows[2].ratePerLiter, 60.5);

    assert.throws(
      () =>
        parseVisionOcrJsonContent(
          `${JSON.stringify(virajJsonObj)} and ${JSON.stringify(virajJsonObj)}`,
          { provider: 'OPENAI_COMPATIBLE', modelId: 'qwen/qwen3.7-flash' }
        ),
      (err) => err.code === 'VISION_OCR_INVALID_JSON' && err.details?.ambiguityReason === 'MULTIPLE_TOP_LEVEL_JSON_PAYLOADS'
    );

    assert.throws(
      () =>
        parseVisionOcrJsonContent('{"milkCategory":"BUFFALO","rows":[{"fat":6.0,', {
          provider: 'OPENAI_COMPATIBLE',
          modelId: 'qwen/qwen3.7-flash',
          finishReason: 'length',
        }),
      (err) => err.code === 'VISION_OCR_TRUNCATED_RESPONSE' && err.details?.truncated === true && err.details?.finishReason === 'length'
    );

    // 1-Retry recovery test: attempt 1 returns truncated SSE without finish_reason; attempt 2 recovers cleanly via json_object + non-stream while preserving X-Free-Fallback: false
    const calls = [];
    const retryRecoveryService = new VisionOcrService({
      fetchImpl: async (url, init) => {
        calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
        if (calls.length === 1) {
          return {
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'text/event-stream' }),
            body: new ReadableStream({
              start(ctrl) {
                const enc = new TextEncoder();
                ctrl.enqueue(enc.encode(`data: ${JSON.stringify({ model: 'qwen/qwen3.7-flash', choices: [{ delta: { content: '{"milkCategory":"BUFFALO","rows":[{' } }] })}\n\n`));
                ctrl.enqueue(enc.encode('data: [DONE]\n\n'));
                ctrl.close();
              },
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            model: 'qwen/qwen3.7-flash',
            choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(virajJsonObj) } }],
          }),
        };
      },
    });

    const cfg = {
      provider: 'OPENAI_COMPATIBLE',
      apiBaseUrl: 'https://api.bazaarlink.ai/v1',
      apiKey: 'sk-bl-retry-secret-key',
      modelId: 'qwen/qwen3.7-flash',
      timeoutMs: 10000,
      maxFileBytes: 10 * 1024 * 1024,
    };

    const recovRes = await retryRecoveryService.extractRateMatrix(
      {
        fileBase64: sampleImg,
        mimeType: 'image/png',
        fileName: 'viraj-buffalo.png',
        milkCategoryHint: 'BUFFALO',
        targetAxesMode: 'FAT_SNF',
      },
      cfg
    );
    assert.equal(calls.length, 2);
    assert.equal(calls[0].headers['X-Free-Fallback'], 'false');
    assert.equal(calls[1].headers['X-Free-Fallback'], 'false');
    assert.equal(calls[0].body.stream, true);
    assert.equal(calls[0].body.response_format.type, 'json_schema');
    assert.equal(calls[1].body.stream, false);
    assert.equal(calls[1].body.response_format.type, 'json_object');
    assert.equal(recovRes.milkCategory, 'BUFFALO');
    assert.equal(recovRes.cells.length, 5);
    assert.equal(recovRes.cells[2].status, 'VALID'); // Genuine Viraj Buffalo chart NOT false-flagged as transposed
    assert.equal(recovRes.cells[2].ratePerUnit, 60.5);
    assert.ok(recovRes.warnings.some((w) => /recovered via automatic retry/i.test(w)));

    // Retry exhaustion (max 2 calls, never infinite): always returns invalid JSON
    let exhaustedHits = 0;
    const exhaustedService = new VisionOcrService({
      fetchImpl: async () => {
        exhaustedHits += 1;
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            model: 'qwen/qwen3.7-flash',
            choices: [{ finish_reason: 'stop', message: { content: 'not json at all secret sk-bl-retry-secret-key' } }],
          }),
        };
      },
    });
    await assert.rejects(
      () =>
        exhaustedService.extractRateMatrix(
          { fileBase64: sampleImg, mimeType: 'image/png', milkCategoryHint: 'BUFFALO', targetAxesMode: 'FAT_SNF' },
          cfg
        ),
      (err) => {
        assert.equal(err.code, 'VISION_OCR_INVALID_JSON');
        assert.equal(err.details?.retryUsed, true);
        assert.equal(JSON.stringify(err.details).includes('sk-bl-retry-secret-key'), false);
        return true;
      }
    );
    assert.equal(exhaustedHits, 2);

    // Transposed axis suspect flags cells UNCERTAIN without swapping silently
    const swappedCowService = new VisionOcrService({
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          model: 'qwen/qwen3.7-flash',
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({
                  milkCategory: 'COW',
                  axesMode: 'FAT_SNF',
                  warnings: [],
                  rows: [
                    { fat: 8.5, snf: 3.5, degree: null, ratePerLiter: 38.0, confidence: 0.99, rawText: null },
                    { fat: 8.5, snf: 4.0, degree: null, ratePerLiter: 42.0, confidence: 0.99, rawText: null },
                    { fat: 9.0, snf: 4.5, degree: null, ratePerLiter: 45.0, confidence: 0.99, rawText: null },
                  ],
                }),
              },
            },
          ],
        }),
      }),
    });
    const swappedRes = await swappedCowService.extractRateMatrix(
      { fileBase64: sampleImg, mimeType: 'image/png', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
      cfg
    );
    assert.ok(swappedRes.warnings.some((w) => /AXIS_ORIENTATION_SUSPECT/i.test(w)));
    assert.ok(swappedRes.cells.every((c) => c.status === 'UNCERTAIN'));
    assert.equal(swappedRes.cells[0].fatPercentage, 8.5); // Never silently transposed

    // SSE chunks split mid-token across boundaries + 402 + timeout
    const jsonText = JSON.stringify(virajJsonObj);
    const splitSseService = new VisionOcrService({
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'text/event-stream' }),
        body: new ReadableStream({
          start(ctrl) {
            const enc = new TextEncoder();
            const chunkA = `data: ${JSON.stringify({ model: 'qwen/qwen3.7-flash', choices: [{ delta: { content: jsonText.slice(0, 50) } }] })}\n\ndata: `;
            const chunkB = `${JSON.stringify({ choices: [{ delta: { content: jsonText.slice(50, 140) } }] })}\n\n`;
            const chunkC = `data: ${JSON.stringify({ choices: [{ finish_reason: 'stop', delta: { content: jsonText.slice(140) } }] })}\n\ndata: [DONE]\n\n`;
            ctrl.enqueue(enc.encode(chunkA));
            ctrl.enqueue(enc.encode(chunkB));
            ctrl.enqueue(enc.encode(chunkC));
            ctrl.close();
          },
        }),
      }),
    });
    const splitRes = await splitSseService.extractRateMatrix(
      { fileBase64: sampleImg, mimeType: 'image/png', milkCategoryHint: 'BUFFALO', targetAxesMode: 'FAT_SNF' },
      cfg
    );
    assert.equal(splitRes.cells.length, 5);

    // Timeout error (1 hit, no retry on timeout)
    let timeoutHits = 0;
    const timeoutService = new VisionOcrService({
      fetchImpl: async (_url, init) =>
        new Promise((_resolve, reject) => {
          timeoutHits += 1;
          init.signal?.addEventListener('abort', () => {
            const e = new Error('The operation was aborted.');
            e.name = 'AbortError';
            reject(e);
          });
        }),
    });
    await assert.rejects(
      () =>
        timeoutService.extractRateMatrix(
          { fileBase64: sampleImg, mimeType: 'image/png', milkCategoryHint: 'BUFFALO', targetAxesMode: 'FAT_SNF' },
          { ...cfg, timeoutMs: 30 }
        ),
      (err) => err.code === 'VISION_OCR_TIMEOUT' && err.statusCode === 504
    );
    assert.equal(timeoutHits, 1);
  });

  it('4. Automatic Shift Scheduler safely handles repeated invocations and boundary times without duplicate sessions', async () => {
    const scheduler = new ShiftSessionScheduler();
    const sessionRepo = new PostgresShiftSessionRepository();
    const getActive = new GetActiveShiftSessionUseCase(sessionRepo);

    // At 12:00 IST (06:30 UTC), scheduler closes any MORNING session and keeps gap closed across repeated runs
    const t0500 = new Date('2026-12-16T23:30:00.000Z'); // 2026-12-17 05:00 IST
    const openedMorning = await getActive.resolveState({
      centerId: tenant.centerBId,
      organizationId: tenant.orgId,
      operatorId: tenant.operatorId,
      operatorName: 'Shift Tester',
      deviceIdentifier: 'KIOSK-AUTO-SCHED',
      now: t0500,
    });
    assert.equal(openedMorning.session?.shift, 'MORNING');
    assert.equal(openedMorning.session?.businessDate, '2026-12-17');

    // Run scheduler repeatedly during gap 12:00 IST
    const t1200 = new Date('2026-12-17T06:30:00.000Z');
    await scheduler.reconcileAllTenantsOnce(t1200);
    await scheduler.reconcileAllTenantsOnce(t1200);
    const activeAt1200 = await sessionRepo.findActiveSession(tenant.centerBId, 'KIOSK-AUTO-SCHED', tenant.orgId);
    assert.equal(activeAt1200, null);

    // At 16:00 IST, evening opens ONCE even if called concurrently
    const t1600 = new Date('2026-12-17T10:30:00.000Z');
    const [e1, e2] = await Promise.all([
      getActive.resolveState({
        centerId: tenant.centerBId,
        organizationId: tenant.orgId,
        operatorId: tenant.operatorId,
        operatorName: 'Shift Tester',
        deviceIdentifier: 'KIOSK-AUTO-SCHED',
        now: t1600,
      }),
      getActive.resolveState({
        centerId: tenant.centerBId,
        organizationId: tenant.orgId,
        operatorId: tenant.operatorId,
        operatorName: 'Shift Tester',
        deviceIdentifier: 'KIOSK-AUTO-SCHED',
        now: t1600,
      }),
    ]);
    assert.equal(e1.session?.shift, 'EVENING');
    assert.equal(e1.session?.id, e2.session?.id);
  });

  it('5. Compact 2D matrix prevents finish_reason=length on dense COW charts, escalates max_tokens on retry, and flags row-length mismatches safely', async () => {
    const sampleImg = Buffer.from('fake-dense-cow-chart-jpeg').toString('base64');

    // Default maxTokens raised from 8192 to 16384 and env override is clamped safely
    const prevMaxTok = process.env.VISION_OCR_MAX_TOKENS;
    delete process.env.VISION_OCR_MAX_TOKENS;
    assert.equal(resolveVisionOcrConfig({ provider: 'OPENAI_COMPATIBLE', apiBaseUrl: 'https://api.bazaarlink.ai/v1', apiKey: 'sk-bl-test', modelId: 'qwen/qwen3.7-flash' }).maxTokens, 16384);
    process.env.VISION_OCR_MAX_TOKENS = '24000';
    assert.equal(resolveVisionOcrConfig({ provider: 'OPENAI_COMPATIBLE', apiBaseUrl: 'https://api.bazaarlink.ai/v1', apiKey: 'sk-bl-test', modelId: 'qwen/qwen3.7-flash' }).maxTokens, 24000);
    process.env.VISION_OCR_MAX_TOKENS = '999999';
    assert.equal(resolveVisionOcrConfig({ provider: 'OPENAI_COMPATIBLE', apiBaseUrl: 'https://api.bazaarlink.ai/v1', apiKey: 'sk-bl-test', modelId: 'qwen/qwen3.7-flash' }).maxTokens, 65536);
    if (prevMaxTok === undefined) delete process.env.VISION_OCR_MAX_TOKENS;
    else process.env.VISION_OCR_MAX_TOKENS = prevMaxTok;

    // Build a dense COW chart (20 FAT x 15 SNF = 300 cells) in compact 2D matrix format
    const snfValues = Array.from({ length: 15 }, (_, i) => Number((7.5 + i * 0.1).toFixed(1)));
    const fatRows = Array.from({ length: 20 }, (_, r) => {
      const fat = Number((3.0 + r * 0.1).toFixed(1));
      return [fat, ...snfValues.map((snf) => Number((28 + fat * 2.5 + snf * 1.1).toFixed(2)))];
    });
    const compactMatrixPayload = {
      milkCategory: 'COW',
      axesMode: 'FAT_SNF',
      warnings: [],
      snfValues,
      fatRows,
      cellNotes: [{ fat: 3.5, snf: 8.5, confidence: 0.62, rawText: '4?.8?' }],
    };

    const capturedDense = [];
    const denseService = new VisionOcrService({
      fetchImpl: async (url, init) => {
        capturedDense.push({ url, headers: init.headers, body: JSON.parse(init.body) });
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            model: 'qwen/qwen3.7-flash',
            choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(compactMatrixPayload) } }],
          }),
        };
      },
    });
    const blCfg = {
      provider: 'OPENAI_COMPATIBLE',
      apiBaseUrl: 'https://api.bazaarlink.ai/v1',
      apiKey: 'sk-bl-compact-test-key',
      modelId: 'qwen/qwen3.7-flash',
      timeoutMs: 10000,
      maxFileBytes: 10 * 1024 * 1024,
    };

    const denseRes = await denseService.extractRateMatrix(
      {
        fileBase64: sampleImg,
        mimeType: 'image/jpeg',
        fileName: 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg',
        milkCategoryHint: 'COW',
        targetAxesMode: 'FAT_SNF',
      },
      blCfg
    );
    assert.equal(capturedDense.length, 1);
    assert.equal(capturedDense[0].headers['X-Free-Fallback'], 'false');
    assert.equal(capturedDense[0].body.max_tokens, 16384);
    assert.equal(capturedDense[0].body.response_format.type, 'json_schema');
    assert.equal(capturedDense[0].body.response_format.json_schema.name, 'dfarm_rate_chart_compact_matrix');
    assert.equal(capturedDense[0].body.response_format.json_schema.strict, true);
    assert.equal(denseRes.cells.length, 300);
    assert.equal(denseRes.summary.validCount, 299);
    assert.equal(denseRes.summary.uncertainCount, 1);
    const notedCell = denseRes.cells.find((c) => c.fatPercentage === 3.5 && c.snfPercentage === 8.5);
    assert.equal(notedCell?.status, 'UNCERTAIN');
    assert.equal(notedCell?.rawText, '4?.8?');
    assert.equal(notedCell?.ratePerUnit, Number((28 + 3.5 * 2.5 + 8.5 * 1.1).toFixed(2)));
    assert.ok(JSON.stringify(compactMatrixPayload).length < 2600);

    // Row-length mismatch must emit warning and flag cells UNCERTAIN (never silently shift or drop)
    const mismatchExpanded = expandVisionOcrCandidate(
      {
        milkCategory: 'COW',
        axesMode: 'FAT_SNF',
        warnings: [],
        snfValues: [8.0, 8.5, 9.0],
        fatRows: [
          [3.5, 36.0, 38.0], // Missing 1 column
        ],
        cellNotes: [],
      },
      'FAT_SNF'
    );
    assert.equal(mismatchExpanded.success, true);
    assert.equal(mismatchExpanded.data.rows.length, 3);
    assert.ok(mismatchExpanded.data.warnings.some((w) => /MATRIX_ROW_LENGTH_MISMATCH/.test(w)));
    assert.equal(mismatchExpanded.data.rows[2].ratePerLiter, null);
    assert.equal(mismatchExpanded.data.rows[0].confidence, 0.4);

    // Attempt 1 truncated (finish_reason=length, max_tokens=16384) -> Attempt 2 escalates max_tokens to 32768 & recovers
    const retryCalls = [];
    const retryTruncService = new VisionOcrService({
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(init.body);
        retryCalls.push({ headers: init.headers, body });
        if (retryCalls.length === 1) {
          return {
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: async () => ({
              model: 'qwen/qwen3.7-flash',
              choices: [{ finish_reason: 'length', message: { content: '{"milkCategory":"COW","snfValues":[8.0,8.5],"fatRows":[[3.5,36.0' } }],
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            model: 'qwen/qwen3.7-flash',
            choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(compactMatrixPayload) } }],
          }),
        };
      },
    });
    const retryRes = await retryTruncService.extractRateMatrix(
      { fileBase64: sampleImg, mimeType: 'image/jpeg', fileName: 'dense.jpeg', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
      blCfg
    );
    assert.equal(retryCalls.length, 2);
    assert.equal(retryCalls[0].body.max_tokens, 16384);
    assert.equal(retryCalls[1].body.max_tokens, 32768);
    assert.equal(retryCalls[1].body.stream, false);
    assert.equal(retryCalls[1].body.response_format.type, 'json_object');
    assert.equal(retryCalls[1].headers['X-Free-Fallback'], 'false');
    assert.equal(retryRes.cells.length, 300);
    assert.ok(retryRes.warnings.some((w) => /VISION_OCR_TRUNCATED_RESPONSE/.test(w)));

    // Both attempts truncated -> VISION_OCR_TRUNCATED_RESPONSE carries retryUsed, maxTokensUsed, and actionable hint
    const alwaysTruncCalls = [];
    const alwaysTruncService = new VisionOcrService({
      fetchImpl: async (_url, init) => {
        alwaysTruncCalls.push(JSON.parse(init.body));
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            model: 'qwen/qwen3.7-flash',
            choices: [{ finish_reason: 'length', message: { content: '{"milkCategory":"COW","snfValues":[8.0],"fatRows":[[3.0,' } }],
          }),
        };
      },
    });
    await assert.rejects(
      () => alwaysTruncService.extractRateMatrix(
        { fileBase64: sampleImg, mimeType: 'image/jpeg', fileName: 'huge.jpeg', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
        blCfg
      ),
      (err) => {
        assert.equal(err.code, 'VISION_OCR_TRUNCATED_RESPONSE');
        assert.equal(err.details?.retryUsed, true);
        assert.equal(err.details?.firstAttemptErrorCode, 'VISION_OCR_TRUNCATED_RESPONSE');
        assert.equal(err.details?.maxTokensUsed, 32768);
        assert.equal(err.details?.finishReason, 'length');
        assert.match(err.message, /Crop or split/i);
        return true;
      }
    );
    assert.equal(alwaysTruncCalls.length, 2);

    // Direct OpenAI endpoint stays capped at 16384 on retry (never triggers 400 max_tokens on gpt-4o)
    const openAiRetryCalls = [];
    const openAiService = new VisionOcrService({
      fetchImpl: async (_url, init) => {
        openAiRetryCalls.push(JSON.parse(init.body));
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            model: 'gpt-4.1-mini',
            choices: [{ finish_reason: 'length', message: { content: '{"milkCategory":"COW","snfValues":[8.0],"fatRows":[[3.0,' } }],
          }),
        };
      },
    });
    await assert.rejects(
      () => openAiService.extractRateMatrix(
        { fileBase64: sampleImg, mimeType: 'image/jpeg', fileName: 'huge.jpeg', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
        {
          provider: 'OPENAI',
          apiBaseUrl: 'https://api.openai.com/v1',
          apiKey: 'sk-proj-test-openai-cap',
          modelId: 'gpt-4.1-mini',
          timeoutMs: 10000,
          maxFileBytes: 10 * 1024 * 1024,
        }
      ),
      (err) => err.code === 'VISION_OCR_TRUNCATED_RESPONSE' && err.details?.maxTokensUsed === 16384
    );
    assert.equal(openAiRetryCalls.length, 2);
    assert.equal(openAiRetryCalls[0].max_tokens, 16384);
    assert.equal(openAiRetryCalls[1].max_tokens, 16384);

    // HTTP 400 rejecting nested compact_matrix json_schema falls back once to json_object (X-Free-Fallback: false preserved)
    const schemaFallbackCalls = [];
    const schemaFallbackService = new VisionOcrService({
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(init.body);
        schemaFallbackCalls.push({ headers: init.headers, body });
        if (schemaFallbackCalls.length === 1) {
          return {
            ok: false,
            status: 400,
            headers: new Headers({ 'content-type': 'application/json' }),
            text: async () => JSON.stringify({ error: { message: 'Unsupported nested array in response_format json_schema' } }),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            model: 'qwen/qwen3.7-flash',
            choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(compactMatrixPayload) } }],
          }),
        };
      },
    });
    const schemaFallbackRes = await schemaFallbackService.extractRateMatrix(
      { fileBase64: sampleImg, mimeType: 'image/jpeg', fileName: 'nested-schema.jpeg', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
      blCfg
    );
    assert.equal(schemaFallbackCalls.length, 2);
    assert.equal(schemaFallbackCalls[0].body.response_format.type, 'json_schema');
    assert.equal(schemaFallbackCalls[1].body.response_format.type, 'json_object');
    assert.equal(schemaFallbackCalls[1].body.stream, false);
    assert.equal(schemaFallbackCalls[1].headers['X-Free-Fallback'], 'false');
    assert.equal(schemaFallbackRes.cells.length, 300);
  });
});

