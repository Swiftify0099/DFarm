import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, withTestClock } from './test-harness.mjs';

const TEST_CLOCK = '2026-12-18T08:30:00+05:30';

const sharedTypes = await import('@dfarm/shared-types');
const sharedValidation = await import('@dfarm/shared-validation');
const { VisionOcrService } = await import('../dist/integrations/vision/VisionOcrProvider.js');

async function seedOpenShiftSession(tenant, { businessDate, shift, centerId = tenant.centerAId }) {
  const sessionId = crypto.randomUUID();
  const sessionCode = `SES-${businessDate}-${shift}-${Math.floor(1000 + Math.random() * 8999)}`;
  await tenant.tenantDb.query(
    `INSERT INTO kiosk_shift_sessions (
       id, session_code, organization_id, center_id, business_date, shift, status,
       opened_at, opening_operator_id, device_identifier, device_name
     ) VALUES ($1, $2, $3, $4, $5::date, $6, 'OPEN', NOW(), $7, 'KIOSK-CAT-01', 'Category Test Kiosk');`,
    [sessionId, sessionCode, tenant.orgId, centerId, businessDate, shift, tenant.operatorId]
  );
  return { sessionId, sessionCode, shift };
}

async function publishDraft(tenant, payload) {
  const draftRes = await api
    .post('/api/v1/rate-charts/draft')
    .set('Authorization', `Bearer ${tenant.adminToken}`)
    .send(payload);
  assert.equal(draftRes.status, 201, `draft failed: ${JSON.stringify(draftRes.body)}`);
  const versionId = draftRes.body.data.versionId || draftRes.body.data.id;
  const chartId = draftRes.body.data.chartId;

  const subRes = await api
    .post(`/api/v1/rate-charts/${versionId}/submit`)
    .set('Authorization', `Bearer ${tenant.adminToken}`)
    .send({});
  assert.equal(subRes.status, 200, `submit failed: ${JSON.stringify(subRes.body)}`);

  const appRes = await api
    .post(`/api/v1/rate-charts/${versionId}/approve`)
    .set('Authorization', `Bearer ${tenant.adminToken}`)
    .send({});
  assert.equal(appRes.status, 200, `approve failed: ${JSON.stringify(appRes.body)}`);

  const actRes = await api
    .post(`/api/v1/rate-charts/${versionId}/activate`)
    .set('Authorization', `Bearer ${tenant.adminToken}`)
    .send({ operatorName: 'Admin' });
  return { chartId, versionId, actRes };
}

function buildVirajBuffalo41x11Cells() {
  const cells = [];
  for (let fi = 60; fi <= 100; fi += 1) {
    const fat = fi / 10;
    for (let si = 85; si <= 95; si += 1) {
      const snf = si / 10;
      const rate = Number((49.3 + (fat - 6.0) * 3.8 + (snf - 8.5) * 4.45).toFixed(2));
      cells.push({ fatPercentage: fat, snfPercentage: snf, degreePercentage: null, ratePerUnit: rate });
    }
  }
  return cells;
}

describe('Category-Aware Measurement Configuration, Rate Matching & Vision OCR Regression', () => {
  let tenant;
  let otherTenant;
  let cowFarmer;
  let buffaloFarmer;
  const today = '2026-12-18';

  before(async () => {
    tenant = await seedIsolatedDairyTenant({ label: 'CatAware' });
    otherTenant = await seedIsolatedDairyTenant({ label: 'CatOther' });
    cowFarmer = await seedApprovedFarmer(tenant, {
      fullName: 'Cow Category Farmer',
      milkCategory: 'COW',
      centerId: tenant.centerAId,
    });
    buffaloFarmer = await seedApprovedFarmer(tenant, {
      fullName: 'Buffalo Category Farmer',
      milkCategory: 'BUFFALO',
      centerId: tenant.centerAId,
    });
  });

  it('1. Enforces Fat permanently compulsory across shared validation, Zod schema, and backend API', async () => {
    // Shared validation rejects disabling any of the three Fat flags
    assert.ok(sharedTypes.validateMeasurementConfigDefinition({ fatEnabled: false, fatRequired: true, fatUsedForRate: true }).length > 0);
    assert.ok(sharedTypes.validateMeasurementConfigDefinition({ fatEnabled: true, fatRequired: false, fatUsedForRate: true }).length > 0);
    assert.ok(sharedTypes.validateMeasurementConfigDefinition({ fatEnabled: true, fatRequired: true, fatUsedForRate: false }).length > 0);

    // Capture-required flags require capture-enabled, whereas deprecated UsedForRate flags are independent
    assert.ok(
      sharedTypes.validateMeasurementConfigDefinition({
        fatEnabled: true,
        fatRequired: true,
        fatUsedForRate: true,
        snfEnabled: false,
        snfRequired: true,
        snfUsedForRate: false,
      }).some((e) => e.includes('snfRequired cannot be true when snfEnabled is false'))
    );
    assert.equal(
      sharedTypes.validateMeasurementConfigDefinition({
        fatEnabled: true,
        fatRequired: true,
        fatUsedForRate: true,
        snfEnabled: true,
        snfRequired: false,
        snfUsedForRate: false,
        degreeEnabled: true,
        degreeRequired: false,
        degreeUsedForRate: true,
      }).length,
      0
    );

    // Zod schema rejects fatEnabled/fatRequired/fatUsedForRate = false
    for (const override of [
      { fatEnabled: false },
      { fatRequired: false },
      { fatUsedForRate: false },
    ]) {
      const parsed = sharedValidation.DairyMeasurementConfigSchema.safeParse({
        fatEnabled: true,
        fatRequired: true,
        fatUsedForRate: true,
        snfEnabled: true,
        snfRequired: true,
        snfUsedForRate: true,
        degreeEnabled: false,
        degreeRequired: false,
        degreeUsedForRate: false,
        ...override,
      });
      assert.equal(parsed.success, false, `Expected Zod failure for ${JSON.stringify(override)}`);
    }

    // Backend PUT rejects disabling Fat flags
    for (const override of [
      { fatEnabled: false, fatRequired: false, fatUsedForRate: false },
      { fatEnabled: true, fatRequired: false, fatUsedForRate: true },
      { fatEnabled: true, fatRequired: true, fatUsedForRate: false },
    ]) {
      const res = await api
        .put(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({
          snfEnabled: true,
          snfRequired: true,
          snfUsedForRate: true,
          degreeEnabled: false,
          degreeRequired: false,
          degreeUsedForRate: false,
          ...override,
        });
      assert.equal(res.status, 400, `Expected HTTP 400 for ${JSON.stringify(override)}, got ${res.status}: ${JSON.stringify(res.body)}`);
    }
  });

  it('2. Supports SNF/Degree enabled-not-used-for-rate and category-aware coexistence (COW FAT_SNF_DEGREE + BUFFALO FAT_SNF)', () =>
    withTestClock(TEST_CLOCK, async () => {
      // Enable Fat + SNF + Degree capture globally, Degree optional (not required for Buffalo)
      const mcRes = await api
        .put(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({
          fatEnabled: true,
          fatRequired: true,
          fatUsedForRate: true,
          snfEnabled: true,
          snfRequired: false,
          snfUsedForRate: true,
          degreeEnabled: true,
          degreeRequired: false,
          degreeUsedForRate: true,
          morningShiftStartHour: 5,
          morningShiftEndHour: 12,
          eveningShiftStartHour: 16,
          eveningShiftEndHour: 23,
        });
      assert.equal(mcRes.status, 200, JSON.stringify(mcRes.body));
      assert.equal(mcRes.body.data.pricingAxesMode, 'FAT_SNF_DEGREE');

      // Unit check: validateChartAxesAgainstMeasurementConfig allows both FAT_SNF and FAT_SNF_DEGREE
      assert.equal(sharedTypes.validateChartAxesAgainstMeasurementConfig('FAT_ONLY', mcRes.body.data).isCompatible, true);
      assert.equal(sharedTypes.validateChartAxesAgainstMeasurementConfig('FAT_SNF', mcRes.body.data).isCompatible, true);
      assert.equal(sharedTypes.validateChartAxesAgainstMeasurementConfig('FAT_SNF_DEGREE', mcRes.body.data).isCompatible, true);

      // Unit check: Degree enabled but NOT used for rate, SNF enabled but NOT used for rate
      const fatOnlyCfg = {
        fatEnabled: true,
        fatRequired: true,
        fatUsedForRate: true,
        snfEnabled: true,
        snfRequired: false,
        snfUsedForRate: false,
        degreeEnabled: true,
        degreeRequired: false,
        degreeUsedForRate: false,
      };
      assert.equal(sharedTypes.derivePricingAxesMode(fatOnlyCfg), 'FAT_ONLY');
      const optionalCheck = sharedTypes.validateMeasurementInputsAgainstConfig({
        config: fatOnlyCfg,
        milkCategory: 'COW',
        weightLiters: 10,
        fatPercentage: 4.0,
        snfPercentage: 8.5,
        degreeValue: 28.0,
        chartAxesMode: 'FAT_ONLY',
      });
      assert.equal(optionalCheck.isValid, true);

      // Publish COW FAT_SNF_DEGREE GRID chart with discrete Degree steps 26, 28, 30
      const cowPublished = await publishDraft(tenant, {
        title: 'Cow 3-Axis GRID v1',
        milkCategory: 'COW',
        axesMode: 'FAT_SNF_DEGREE',
        pricingType: 'GRID',
        effectiveDate: today,
        cells: [
          { fatPercentage: 5.5, snfPercentage: 8.5, degreePercentage: 26, ratePerUnit: 45.0 },
          { fatPercentage: 5.5, snfPercentage: 8.5, degreePercentage: 28, ratePerUnit: 46.0 },
          { fatPercentage: 5.5, snfPercentage: 8.5, degreePercentage: 30, ratePerUnit: 47.0 },
        ],
      });
      assert.equal(cowPublished.actRes.status, 200, JSON.stringify(cowPublished.actRes.body));

      // Publish BUFFALO FAT_SNF GRID chart (6.0..10.0 x 8.5..9.5 = 451 cells) — MUST succeed alongside COW 3-axis!
      const buffaloCells = buildVirajBuffalo41x11Cells();
      assert.equal(buffaloCells.length, 451);
      const bufPublished = await publishDraft(tenant, {
        title: 'Viraj Buffalo FAT_SNF Chart',
        milkCategory: 'BUFFALO',
        axesMode: 'FAT_SNF',
        pricingType: 'GRID',
        effectiveDate: today,
        cells: buffaloCells,
      });
      assert.equal(bufPublished.actRes.status, 200, JSON.stringify(bufPublished.actRes.body));

      // Other tenant must NOT see tenant's charts in sync
      const otherSync = await api
        .get('/api/v1/rates/sync?scope=ORGANIZATION_WIDE')
        .set('Authorization', `Bearer ${otherTenant.adminToken}`);
      assert.equal(otherSync.status, 200);
      assert.equal(
        (otherSync.body.data.charts || []).some((c) => c.chartId === bufPublished.chartId || c.chartId === cowPublished.chartId),
        false
      );

      // Sync returns BOTH COW (FAT_SNF_DEGREE) and BUFFALO (FAT_SNF) with independent axesMode
      const syncRes = await api
        .get(`/api/v1/rates/sync?scope=CENTER_SPECIFIC&centerId=${tenant.centerAId}&includeOrgWide=true`)
        .set('Authorization', `Bearer ${tenant.operatorToken}`);
      assert.equal(syncRes.status, 200);
      const syncedCow = syncRes.body.data.charts.find((c) => c.milkCategory === 'COW');
      const syncedBuf = syncRes.body.data.charts.find((c) => c.milkCategory === 'BUFFALO');
      assert.equal(syncedCow.axesMode, 'FAT_SNF_DEGREE');
      assert.equal(syncedBuf.axesMode, 'FAT_SNF');
      assert.equal(syncedBuf.cells.length, 451);

      const session = await seedOpenShiftSession(tenant, { businessDate: today, shift: 'MORNING' });

      // BUFFALO intake succeeds WITHOUT Degree (uses Buffalo FAT_SNF chart)
      const bufPreview = await api
        .post('/api/v1/rate-charts/preview')
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({
          milkCategory: 'BUFFALO',
          fatPercentage: 6.0,
          snfPercentage: 8.5,
          weightLiters: 10,
          centerId: tenant.centerAId,
        });
      assert.equal(bufPreview.status, 200, JSON.stringify(bufPreview.body));
      assert.equal(bufPreview.body.data.axesMode, 'FAT_SNF');
      assert.equal(bufPreview.body.data.ratePerLiter, 49.3);

      const bufIntake = await api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .set('Idempotency-Key', `buf-fat-snf-${Date.now()}`)
        .send({
          customerId: buffaloFarmer.customerId,
          centerId: tenant.centerAId,
          sessionId: session.sessionId,
          milkCategory: 'BUFFALO',
          weightLiters: 10,
          fatPercentage: 6.0,
          snfPercentage: 8.5,
          businessDate: today,
          shift: session.shift,
        });
      assert.equal(bufIntake.status, 201, JSON.stringify(bufIntake.body));
      assert.equal(Number(bufIntake.body.data.totalAmount ?? bufIntake.body.data.total_amount), 493);

      // COW exact cell (Fat=5.5, SNF=8.5, Degree=28) succeeds
      const cowExact = await api
        .post('/api/v1/rate-charts/preview')
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({
          milkCategory: 'COW',
          fatPercentage: 5.5,
          snfPercentage: 8.5,
          degreeValue: 28,
          weightLiters: 10,
          centerId: tenant.centerAId,
        });
      assert.equal(cowExact.status, 200, JSON.stringify(cowExact.body));
      assert.equal(cowExact.body.data.axesMode, 'FAT_SNF_DEGREE');
      assert.equal(cowExact.body.data.ratePerLiter, 46.0);

      // COW missing Degree (required by COW FAT_SNF_DEGREE chart!) fails closed
      const cowMissingDeg = await api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .set('Idempotency-Key', `cow-missing-deg-${Date.now()}`)
        .send({
          customerId: cowFarmer.customerId,
          centerId: tenant.centerAId,
          sessionId: session.sessionId,
          milkCategory: 'COW',
          weightLiters: 10,
          fatPercentage: 5.5,
          snfPercentage: 8.5,
          businessDate: today,
          shift: session.shift,
        });
      assert.equal(cowMissingDeg.status, 400, JSON.stringify(cowMissingDeg.body));
      assert.equal(cowMissingDeg.body.code, 'MISSING_REQUIRED_MEASUREMENT');

      // COW decimal CLR 27.9 MUST fail safely with RATE_CELL_NOT_FOUND (never rounded to 28 or interpolated)
      const cow279 = await api
        .post('/api/v1/rate-charts/preview')
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({
          milkCategory: 'COW',
          fatPercentage: 5.5,
          snfPercentage: 8.5,
          degreeValue: 27.9,
          weightLiters: 10,
          centerId: tenant.centerAId,
        });
      assert.equal(cow279.status, 404, JSON.stringify(cow279.body));
      assert.equal(cow279.body.code, 'RATE_CELL_NOT_FOUND');
      assert.match(String(cow279.body.error?.message || cow279.body.message || cow279.body.error), /26.*28/);

      // COW Fat=5.5 must NEVER price using Buffalo chart starting at Fat=6.0
      const buf55 = await api
        .post('/api/v1/rate-charts/preview')
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({
          milkCategory: 'BUFFALO',
          fatPercentage: 5.5,
          snfPercentage: 8.5,
          weightLiters: 10,
          centerId: tenant.centerAId,
        });
      assert.equal(buf55.status, 422, JSON.stringify(buf55.body));
      assert.equal(buf55.body.code, 'FAT_SNF_OUT_OF_BOUNDS');

      // Publishing an incompatible chart after disabling Degree must be blocked with RATE_CHART_REQUIRES_DISABLED_MEASUREMENT
      const mcNoDeg = await api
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
      assert.equal(mcNoDeg.status, 200);
      assert.ok(mcNoDeg.body.conflictingCharts.some((m) => m.milkCategory === 'COW' && m.chartAxesMode === 'FAT_SNF_DEGREE' && m.code === 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT'));
      assert.ok(mcNoDeg.body.mismatchedCharts.some((m) => m.milkCategory === 'COW' && m.chartAxesMode === 'FAT_SNF_DEGREE'));
      assert.equal(mcNoDeg.body.conflictingCharts.some((m) => m.milkCategory === 'BUFFALO'), false);

      const blockedPublish = await publishDraft(tenant, {
        title: 'Blocked 3-Axis Without Degree',
        milkCategory: 'COW',
        axesMode: 'FAT_SNF_DEGREE',
        pricingType: 'GRID',
        effectiveDate: today,
        cells: [{ fatPercentage: 5.5, snfPercentage: 8.5, degreePercentage: 28, ratePerUnit: 46.0 }],
      });
      assert.equal(blockedPublish.actRes.status, 400, JSON.stringify(blockedPublish.actRes.body));
      assert.equal(blockedPublish.actRes.body.code, 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT');
      assert.equal(blockedPublish.actRes.body.details?.disabledField, 'DEGREE');
    }));

  it('3. Vision OCR detects Marathi Buffalo title & FAT_SNF axes independently from COW / FAT_SNF_DEGREE target hints and checks 41x11 completeness', async () => {
    assert.equal(
      sharedTypes.detectMilkCategoryFromDocumentText('विराज डेअरी लिमिटेड, विटा — म्हैस दूध दरपत्रक'),
      'BUFFALO'
    );
    assert.equal(
      sharedTypes.detectMilkCategoryFromDocumentText('गाय दूध दरपत्रक - Cow Milk'),
      'COW'
    );
    assert.equal(
      sharedTypes.detectMilkCategoryFromDocumentText('गाय आणि म्हैस दरपत्रक'),
      null
    );

    const cells451 = buildVirajBuffalo41x11Cells();
    const completeSummary = sharedTypes.analyzeRateMatrixCompleteness(cells451, 'FAT_SNF');
    assert.equal(completeSummary.expectedCellCount, 451);
    assert.equal(completeSummary.actualCellCount, 451);
    assert.equal(completeSummary.missingCount, 0);
    assert.equal(completeSummary.duplicateCount, 0);
    assert.equal(completeSummary.isComplete, true);

    const missingOneSummary = sharedTypes.analyzeRateMatrixCompleteness(cells451.slice(1), 'FAT_SNF');
    assert.equal(missingOneSummary.expectedCellCount, 451);
    assert.equal(missingOneSummary.actualCellCount, 450);
    assert.equal(missingOneSummary.missingCount, 1);
    assert.equal(missingOneSummary.isComplete, false);

    const duplicateOneSummary = sharedTypes.analyzeRateMatrixCompleteness([...cells451, cells451[0]], 'FAT_SNF');
    assert.equal(duplicateOneSummary.duplicateCount, 1);
    assert.equal(duplicateOneSummary.isComplete, false);

    // Mock Vision client returning compact Marathi Buffalo FAT_SNF 2D matrix while target hint is COW + FAT_SNF_DEGREE
    const snfValues = Array.from({ length: 11 }, (_, i) => (85 + i) / 10);
    const fatRows = Array.from({ length: 41 }, (_, i) => {
      const fat = (60 + i) / 10;
      const rates = snfValues.map((snf) => Number((49.3 + (fat - 6.0) * 3.8 + (snf - 8.5) * 4.45).toFixed(2)));
      return [fat, ...rates];
    });

    const mockClient = {
      name: 'OPENAI_COMPATIBLE',
      extractStructuredTable: async () => ({
        provider: 'OPENAI_COMPATIBLE',
        modelId: 'qwen/qwen3.7-flash',
        finishReason: 'stop',
        streamed: false,
        rawContent: JSON.stringify({
          documentTitle: 'विराज डेअरी लिमिटेड, विटा — म्हैस दूध दरपत्रक',
          effectiveDate: '2026-02-21',
          milkCategory: 'BUFFALO',
          axesMode: 'FAT_SNF',
          snfValues,
          fatRows,
          cellNotes: [],
          warnings: [],
        }),
      }),
    };

    const ocrService = new VisionOcrService({ client: mockClient });
    const res = await ocrService.extractRateMatrix(
      {
        fileBase64: Buffer.from('fake-webp-bytes').toString('base64'),
        mimeType: 'image/webp',
        fileName: 'WhatsApp Image 2026-12-04 at 8.47.08 PM(1).webp',
        milkCategoryHint: 'COW',
        targetAxesMode: 'FAT_SNF_DEGREE',
        measurementConfig: {
          fatEnabled: true,
          fatRequired: true,
          fatUsedForRate: true,
          snfEnabled: true,
          snfRequired: true,
          snfUsedForRate: true,
          degreeEnabled: true,
          degreeRequired: false,
          degreeUsedForRate: true,
          fatMin: null,
          fatMax: null,
          snfMin: null,
          snfMax: null,
          degreeMin: 15,
          degreeMax: 45,
        },
      },
      {
        provider: 'OPENAI_COMPATIBLE',
        apiBaseUrl: 'https://api.bazaarlink.ai/v1',
        apiKey: 'sk-bl-mock-ocr-test-key',
        modelId: 'qwen/qwen3.7-flash',
      }
    );

    assert.equal(res.detectedMilkCategory, 'BUFFALO');
    assert.equal(res.targetMilkCategory, 'COW');
    assert.equal(res.categoryMismatch, true);
    assert.equal(res.detectedAxesMode, 'FAT_SNF');
    assert.equal(res.targetAxesMode, 'FAT_SNF_DEGREE');
    assert.equal(res.axesMismatch, true);
    assert.equal(res.axesMode, 'FAT_SNF');
    assert.equal(res.sourceDocumentTitle, 'विराज डेअरी लिमिटेड, विटा — म्हैस दूध दरपत्रक');
    assert.equal(res.printedEffectiveDate, '2026-02-21');
    assert.equal(res.matrixCompleteness.expectedCellCount, 451);
    assert.equal(res.matrixCompleteness.actualCellCount, 451);
    assert.equal(res.matrixCompleteness.isComplete, true);
    assert.ok(res.warnings.some((w) => w.includes('SOURCE_CATEGORY_MISMATCH')));
    assert.ok(res.warnings.some((w) => w.includes('SOURCE_AXES_MISMATCH')));
    assert.equal(res.summary.validCount, 451);
  });
});
