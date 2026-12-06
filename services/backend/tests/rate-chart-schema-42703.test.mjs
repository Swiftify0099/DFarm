import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { api, seedIsolatedDairyTenant } from './test-harness.mjs';

const sharedTypes = await import('@dfarm/shared-types');
const { PostgresRateChartRepository } = await import(
  '../dist/infrastructure/repositories/PostgresRateChartRepository.js'
);
const { RateService } = await import(
  '../dist/modules/rates/rate.service.js'
);
const { extractMissingColumnDiagnostics } = await import(
  '../dist/shared/errors/postgres-error.js'
);

async function createPublishedChartInTenant(tenant, adminToken) {
  const today = sharedTypes.formatDateInTimeZone(new Date(), 'Asia/Kolkata');
  const draftRes = await api
    .post('/api/v1/rate-charts/draft')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      title: 'Pre-059 Compat Cow Chart',
      milkCategory: 'COW',
      pricingMode: 'MANUAL_MATRIX',
      pricingType: 'GRID',
      axesMode: 'FAT_SNF',
      baseRatePerLiter: 42.0,
      baseFat: 4.0,
      baseSnf: 8.5,
      minFat: 3.5,
      maxFat: 4.5,
      fatStep: 0.5,
      minSnf: 8.0,
      maxSnf: 9.0,
      snfStep: 0.5,
      effectiveDate: today,
      changeNotes: 'Compatibility test chart',
      cells: [
        { fatPercentage: 3.5, snfPercentage: 8.5, ratePerUnit: 39.9 },
        { fatPercentage: 4.0, snfPercentage: 8.5, ratePerUnit: 42.0 },
        { fatPercentage: 4.5, snfPercentage: 8.5, ratePerUnit: 44.1 },
      ],
    });
  assert.equal(draftRes.status, 201, JSON.stringify(draftRes.body));
  const versionId = draftRes.body.data.versionId;
  const chartId = draftRes.body.data.chartId;

  const submitRes = await api
    .post(`/api/v1/rate-charts/${versionId}/submit`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({});
  assert.equal(submitRes.status, 200, JSON.stringify(submitRes.body));

  const approveRes = await api
    .post(`/api/v1/rate-charts/${versionId}/approve`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({});
  assert.equal(approveRes.status, 200, JSON.stringify(approveRes.body));

  const activateRes = await api
    .post(`/api/v1/rate-charts/${versionId}/activate`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ operatorName: 'Primary Admin' });
  assert.equal(activateRes.status, 200, JSON.stringify(activateRes.body));

  return { chartId, versionId, today };
}

describe('Rate Chart Schema 42703 Backward-Compatibility (Pre-059 Tenant DB)', () => {
  let tenant;
  let adminToken;
  let seededChart;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({
      dairyName: 'Legacy Schema Rate Chart Dairy',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });
    adminToken = tenant.adminToken;
    seededChart = await createPublishedChartInTenant(tenant, adminToken);

    // Simulate a tenant DB that has NOT run migration 059 yet (drop 059 constraints & columns)
    await tenant.tenantDb.query(`ALTER TABLE rate_charts DROP CONSTRAINT IF EXISTS chk_rate_chart_axes_mode;`);
    await tenant.tenantDb.query(`ALTER TABLE rate_chart_versions DROP CONSTRAINT IF EXISTS chk_rate_version_axes_mode;`);
    await tenant.tenantDb.query(`ALTER TABLE rate_charts DROP COLUMN IF EXISTS axes_mode;`);
    await tenant.tenantDb.query(`ALTER TABLE rate_chart_versions DROP COLUMN IF EXISTS axes_mode;`);
    await tenant.tenantDb.query(`ALTER TABLE rate_chart_versions DROP COLUMN IF EXISTS degree_min;`);
    await tenant.tenantDb.query(`ALTER TABLE rate_chart_versions DROP COLUMN IF EXISTS degree_max;`);
    await tenant.tenantDb.query(`ALTER TABLE rate_chart_versions DROP COLUMN IF EXISTS ocr_source_metadata;`);
    await tenant.tenantDb.query(`ALTER TABLE rate_chart_cells DROP COLUMN IF EXISTS degree_percentage;`);
  });

  it('extractMissingColumnDiagnostics maps axes_mode to rate_charts and migration 059', () => {
    const diag = extractMissingColumnDiagnostics({
      code: '42703',
      message: 'column rc.axes_mode does not exist',
    });
    assert.equal(diag.missingColumn, 'axes_mode');
    assert.equal(diag.tableName, 'rate_charts');
    assert.deepEqual(diag.expectedMigrations, ['059']);
  });

  it('PostgresRateChartRepository.getActiveRateChart succeeds without rc.axes_mode (pre-059 schema)', async () => {
    const repo = new PostgresRateChartRepository();
    const chart = await repo.getActiveRateChart(
      tenant.centerAId,
      tenant.orgId,
      'COW',
      seededChart.today
    );
    assert.equal(chart.id, seededChart.chartId);
    assert.equal(chart.versionId, seededChart.versionId);
    assert.equal(chart.axesMode, 'FAT_SNF');
    const chartInput = chart.toAuthoritativeChartInput();
    assert.equal(chartInput.cells.length, 3);
    assert.equal(chartInput.cells.find((c) => c.fat === 4.0 && c.snf === 8.5)?.ratePerLiter, 42.0);
  });

  it('RateService preview, calculateRate, sync, and historical validation succeed on pre-059 schema', async () => {
    const preview = await RateService.previewCalculation(
      seededChart.chartId,
      seededChart.versionId,
      { fat: 4.0, snf: 8.5, netWeight: 10 },
      tenant.orgId
    );
    assert.equal(preview.appliedRate, 42.0);
    assert.equal(preview.totalAmount, 420.0);

    const calc = await RateService.calculateRate(
      tenant.centerAId,
      tenant.orgId,
      'COW',
      4.5,
      8.5,
      10,
      undefined,
      seededChart.today
    );
    assert.equal(calc.appliedRate, 44.1);
    assert.equal(calc.totalAmount, 441.0);

    const sync = await RateService.getSyncRateCharts(
      tenant.orgId,
      tenant.centerAId,
      seededChart.today
    );
    assert.equal(sync.charts.length, 1);
    assert.equal(sync.charts[0].cells.length, 3);

    const hist = await RateService.validateHistoricalRate({
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      milkCategory: 'COW',
      fat: 4.0,
      snf: 8.5,
      weightLiters: 10,
      ratePerLiter: 42.0,
      totalAmount: 420.0,
      businessDate: seededChart.today,
      rateChartVersionId: seededChart.versionId,
    });
    assert.equal(hist.isValid, true);
    assert.equal(hist.authoritativeRate, 42.0);
  });

  it('HTTP endpoints (/rate-charts, /cells, /preview, /draft) succeed on pre-059 schema', async () => {
    const listRes = await api
      .get('/api/v1/rate-charts')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(listRes.status, 200);
    assert.ok(listRes.body.data.length >= 1);

    const cellsRes = await api
      .get(`/api/v1/rate-charts/versions/${seededChart.versionId}/cells`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(cellsRes.status, 200, JSON.stringify(cellsRes.body));
    assert.equal(cellsRes.body.data.cells.length, 3);

    const previewRes = await api
      .post('/api/v1/rate-charts/preview')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        milkCategory: 'COW',
        fat: 4.0,
        snf: 8.5,
        volume: 10,
        centerId: tenant.centerAId,
      });
    assert.equal(previewRes.status, 200, JSON.stringify(previewRes.body));
    assert.equal(previewRes.body.data.ratePerLiter, 42.0);
    assert.equal(previewRes.body.data.totalPayable, 420.0);

    const draftRes = await api
      .post('/api/v1/rate-charts/draft')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Pre-059 Auto Formula Draft',
        milkCategory: 'COW',
        pricingMode: 'FORMULA',
        pricingType: 'TWO_AXIS_FORMULA',
        axesMode: 'FAT_SNF',
        baseRatePerLiter: 40.0,
        baseFat: 4.0,
        baseSnf: 8.5,
        minFat: 3.5,
        maxFat: 4.5,
        fatStep: 0.5,
        minSnf: 8.0,
        maxSnf: 9.0,
        snfStep: 0.5,
        fatFactor: 4.0,
        snfFactor: 2.0,
        effectiveDate: seededChart.today,
        changeNotes: 'Created cleanly on pre-059 schema',
      });
    assert.equal(draftRes.status, 201, JSON.stringify(draftRes.body));
    assert.ok(draftRes.body.data.versionId);
  });
});
