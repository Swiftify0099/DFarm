import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, withTestClock } from './test-harness.mjs';

const TEST_CLOCK = '2026-12-20T08:15:00+05:30';
const TODAY = '2026-12-20';

const sharedTypes = await import('@dfarm/shared-types');
const sharedValidation = await import('@dfarm/shared-validation');

async function seedOpenShiftSession(tenant, { businessDate = TODAY, shift = 'MORNING', centerId = tenant.centerAId }) {
  const sessionId = crypto.randomUUID();
  const sessionCode = `SES-V2-${businessDate}-${shift}-${Math.floor(1000 + Math.random() * 8999)}`;
  await tenant.tenantDb.query(
    `INSERT INTO kiosk_shift_sessions (
       id, session_code, organization_id, center_id, business_date, shift, status,
       opened_at, opening_operator_id, device_identifier, device_name
     ) VALUES ($1, $2, $3, $4, $5::date, $6, 'OPEN', NOW(), $7, 'KIOSK-V2-01', 'Parity V2 Kiosk');`,
    [sessionId, sessionCode, tenant.orgId, centerId, businessDate, shift, tenant.operatorId]
  );
  return { sessionId, sessionCode, shift };
}

async function publishRateChart(tenant, payload) {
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
    .send({});

  return { chartId, versionId, actRes };
}

describe('Phase 11 Category-Aware Milk Measurements Parity (Shared, E2E Scenarios A-E, Sync & Shifts)', () => {
  it('1. Shared contracts enforce Fat invariant, Layer 1 vs Layer 2 separation, internal CLR helper & legacy chart axes resolution', () => {
    // 1A. Fat cannot be disabled or optional in validation or Zod schemas
    for (const invalidFat of [
      { fatEnabled: false, fatRequired: true, fatUsedForRate: true },
      { fatEnabled: true, fatRequired: false, fatUsedForRate: true },
      { fatEnabled: true, fatRequired: true, fatUsedForRate: false },
    ]) {
      assert.ok(sharedTypes.validateMeasurementConfigDefinition(invalidFat).length > 0);
      assert.equal(
        sharedValidation.DairyMeasurementConfigSchema.safeParse({
          ...invalidFat,
          snfEnabled: true,
          snfRequired: false,
          snfUsedForRate: false,
          degreeEnabled: true,
          degreeRequired: false,
          degreeUsedForRate: false,
        }).success,
        false
      );
      assert.equal(sharedValidation.DairyMeasurementConfigUpdateSchema.safeParse(invalidFat).success, false);
    }

    // Partial update schema keeps omitted shift hours & bounds undefined so service preserves existing schedule
    const partialParse = sharedValidation.DairyMeasurementConfigUpdateSchema.safeParse({
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: true,
      snfRequired: false,
      degreeEnabled: false,
      degreeRequired: false,
    });
    assert.equal(partialParse.success, true);
    assert.equal(partialParse.data.morningShiftStartHour, undefined);
    assert.equal(partialParse.data.eveningShiftEndHour, undefined);

    // 1B. Layer 1 Capture vs Layer 2 Pricing independence
    // Even if deprecated global UsedForRate flags are true, FAT_ONLY chart + optional capture must NOT demand SNF/Degree
    const globalLegacyAllTrueCfg = {
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: true,
      snfRequired: false,
      snfUsedForRate: true,
      degreeEnabled: true,
      degreeRequired: false,
      degreeUsedForRate: true,
    };
    const l1Optional = sharedTypes.validateMeasurementCaptureAgainstConfig({
      config: globalLegacyAllTrueCfg,
      milkCategory: 'BUFFALO',
      weightLiters: 10,
      fatPercentage: 6.5,
      snfPercentage: null,
      degreeValue: null,
    });
    assert.equal(l1Optional.isValid, true);

    const l2FatOnly = sharedTypes.validateCategoryPricingMeasurements({
      config: globalLegacyAllTrueCfg,
      chart: {
        id: 'chart-fat-only',
        version: 1,
        axesMode: 'FAT_ONLY',
        milkCategory: 'BUFFALO',
      },
      milkCategory: 'BUFFALO',
      fatPercentage: 6.5,
      snfPercentage: 9.0,
      degreeValue: 29.4,
    });
    assert.equal(l2FatOnly.isValid, true);
    assert.equal(l2FatOnly.axesMode, 'FAT_ONLY');
    assert.equal(l2FatOnly.pricingInputs.snfPercentage, null);
    assert.equal(l2FatOnly.pricingInputs.degreeValue, null);

    // Reverse case: deprecated global UsedForRate flags false, but capture enabled -> chart FAT_SNF_DEGREE still requires SNF + Degree
    const globalCaptureOnlyCfg = {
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
    const l2MissingDeg = sharedTypes.validateCategoryPricingMeasurements({
      config: globalCaptureOnlyCfg,
      chart: {
        id: 'chart-cow-3ax',
        version: 2,
        axesMode: 'FAT_SNF_DEGREE',
        milkCategory: 'COW',
      },
      milkCategory: 'COW',
      fatPercentage: 4.5,
      snfPercentage: 8.5,
      degreeValue: null,
    });
    assert.equal(l2MissingDeg.isValid, false);
    assert.equal(l2MissingDeg.errorCode, 'MISSING_REQUIRED_MEASUREMENT');

    // Disabled SNF or disabled standalone Degree rejects prohibited input in Layer 1
    const noSnfCfg = { ...globalCaptureOnlyCfg, snfEnabled: false, degreeEnabled: false };
    const snfRejected = sharedTypes.validateMeasurementCaptureAgainstConfig({
      config: noSnfCfg,
      milkCategory: 'COW',
      weightLiters: 5,
      fatPercentage: 4.2,
      snfPercentage: 8.4,
    });
    assert.equal(snfRejected.isValid, false);
    assert.equal(snfRejected.errorCode, 'DISALLOWED_MEASUREMENT_FIELD');

    const degRejected = sharedTypes.validateMeasurementCaptureAgainstConfig({
      config: { ...globalCaptureOnlyCfg, degreeEnabled: false },
      milkCategory: 'COW',
      weightLiters: 5,
      fatPercentage: 4.2,
      snfPercentage: 8.4,
      degreeValue: 28,
    });
    assert.equal(degRejected.isValid, false);
    assert.equal(degRejected.errorCode, 'DISALLOWED_MEASUREMENT_FIELD');

    // Internal CLR helper exception remains valid when SNF is derived and degreeEnabled is false
    const clrHelperOk = sharedTypes.validateMeasurementCaptureAgainstConfig({
      config: { ...globalCaptureOnlyCfg, degreeEnabled: false },
      milkCategory: 'BUFFALO',
      weightLiters: 10,
      fatPercentage: 6.0,
      snfPercentage: 8.5,
      degreeValue: null,
      clrValue: 29.4,
      snfSource: 'DERIVED',
      allowInternalClrHelper: true,
    });
    assert.equal(clrHelperOk.isValid, true);
    assert.equal(clrHelperOk.normalized.internalClrValue, 29.4);
    assert.equal(clrHelperOk.normalized.degreeValue, null);

    // 1C. Legacy chart axes resolution: infer from chart/formula/cells, NEVER from global config
    assert.equal(sharedTypes.resolveRateChartAxesMode({ axesMode: 'FAT_SNF_DEGREE' }).axesMode, 'FAT_SNF_DEGREE');
    assert.equal(
      sharedTypes.resolveRateChartAxesMode({ pricingType: 'FORMULA', baseRate: 30, fatFactor: 2, snfFactor: 1.5, degreeFactor: 0.4 }).axesMode,
      'FAT_SNF_DEGREE'
    );
    assert.equal(
      sharedTypes.resolveRateChartAxesMode({ pricingType: 'FORMULA', baseRate: 30, fatFactor: 2, snfFactor: 1.5 }).axesMode,
      'FAT_SNF'
    );
    assert.equal(
      sharedTypes.resolveRateChartAxesMode({ pricingType: 'GRID', cells: [{ fat: 4.0, snf: null, degree: null, ratePerUnit: 40 }] }).axesMode,
      'FAT_ONLY'
    );
    const unresolved = sharedTypes.resolveRateChartAxesMode({ pricingType: 'GRID', cells: [] });
    assert.equal(unresolved.isResolved, false);
    assert.equal(unresolved.errorCode, 'LEGACY_RATE_CHART_AXES_UNCONFIGURED');

    // 1D. calculateAuthoritativeMilkPrice ignores deprecated axesModeOverride and scopes to chart's axes
    const buffaloFatSnfPrice = sharedTypes.calculateAuthoritativeMilkPrice({
      chart: {
        chartId: 'rc-buf-v1',
        versionId: 'ver-buf-v1',
        versionNumber: 1,
        milkCategory: 'BUFFALO',
        pricingType: 'GRID',
        axesMode: 'FAT_SNF',
        cells: [{ fat: 6.0, snf: 8.5, degree: null, ratePerLiter: 52.0 }],
      },
      milkCategory: 'BUFFALO',
      weightLiters: 10,
      fatPercentage: 6.0,
      snfPercentage: 8.5,
      degreeValue: 29.4,
      axesModeOverride: 'FAT_ONLY',
    });
    assert.equal(buffaloFatSnfPrice.isValid, true);
    assert.equal(buffaloFatSnfPrice.axesMode, 'FAT_SNF');
    assert.equal(buffaloFatSnfPrice.ratePerLiter, 52.0);
    assert.equal(buffaloFatSnfPrice.degreeValue, null);
  });

  it('2. Scenarios A-E, FAT_ONLY coexistence, shift schedule preservation, offline bulk sync & no historical repricing', async () =>
    withTestClock(TEST_CLOCK, async () => {
      const tenant = await seedIsolatedDairyTenant({ dairyName: 'Parity V2 Co-op' });
      const otherTenant = await seedIsolatedDairyTenant({ dairyName: 'Other Tenant Co-op' });

      const cowFarmer = await seedApprovedFarmer(tenant, {
        fullName: 'Cow V2 Farmer',
        milkCategory: 'COW',
        centerId: tenant.centerAId,
      });
      const bufFarmer = await seedApprovedFarmer(tenant, {
        fullName: 'Buffalo V2 Farmer',
        milkCategory: 'BUFFALO',
        centerId: tenant.centerAId,
      });
      const bufFarmerCenterB = await seedApprovedFarmer(tenant, {
        fullName: 'CenterB Buffalo Farmer',
        milkCategory: 'BUFFALO',
        centerId: tenant.centerBId,
      });

      // Grant operator access to Center B as well for Scenario E / FAT_ONLY collection test
      await tenant.controlDb.query(
        `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
         VALUES ($1, $2, $3, FALSE, NOW())
         ON CONFLICT DO NOTHING;`,
        [crypto.randomUUID(), tenant.operatorId, tenant.centerBId]
      );
      await tenant.tenantDb.query(
        `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
         VALUES ($1, $2, $3, FALSE, NOW())
         ON CONFLICT DO NOTHING;`,
        [crypto.randomUUID(), tenant.operatorId, tenant.centerBId]
      );

      const sessionA = await seedOpenShiftSession(tenant, { centerId: tenant.centerAId, shift: 'MORNING' });
      const sessionB = await seedOpenShiftSession(tenant, { centerId: tenant.centerBId, shift: 'MORNING' });

      // Configure org-wide capture ON for Fat, SNF, Degree AND custom shift windows
      const initCfgRes = await api
        .put(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({
          fatEnabled: true,
          fatRequired: true,
          fatUsedForRate: true,
          snfEnabled: true,
          snfRequired: true,
          snfUsedForRate: true,
          degreeEnabled: true,
          degreeRequired: false,
          degreeUsedForRate: false,
          morningShiftStartHour: 4,
          morningShiftEndHour: 13,
          eveningShiftStartHour: 15,
          eveningShiftEndHour: 22,
        });
      assert.equal(initCfgRes.status, 200, JSON.stringify(initCfgRes.body));

      // Phase 10: partial update omitting shift hours MUST preserve 4..13 / 15..22
      const partialUpdateRes = await api
        .put(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({
          fatEnabled: true,
          fatRequired: true,
          snfEnabled: true,
          snfRequired: false,
          degreeEnabled: true,
          degreeRequired: false,
        });
      assert.equal(partialUpdateRes.status, 200, JSON.stringify(partialUpdateRes.body));
      assert.equal(partialUpdateRes.body.data.morningShiftStartHour, 4);
      assert.equal(partialUpdateRes.body.data.morningShiftEndHour, 13);
      assert.equal(partialUpdateRes.body.data.eveningShiftStartHour, 15);
      assert.equal(partialUpdateRes.body.data.eveningShiftEndHour, 22);

      // Scenario D: API rejects disabling Fat / marking Fat optional while preserving existing config
      for (const badFat of [
        { fatEnabled: false, fatRequired: true, fatUsedForRate: true },
        { fatEnabled: true, fatRequired: false, fatUsedForRate: true },
        { fatEnabled: true, fatRequired: true, fatUsedForRate: false },
      ]) {
        const rej = await api
          .put(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
          .set('Authorization', `Bearer ${tenant.adminToken}`)
          .send({
            ...badFat,
            snfEnabled: true,
            snfRequired: false,
            degreeEnabled: true,
            degreeRequired: false,
          });
        assert.equal(rej.status, 400, JSON.stringify(rej.body));
      }

      // Publish simultaneous charts in Org / Center A:
      // COW: FAT_SNF_DEGREE (GRID), BUFFALO: FAT_SNF (GRID)
      const cowChart = await publishRateChart(tenant, {
        title: 'Cow 3-Axis Scenario A Chart',
        milkCategory: 'COW',
        axesMode: 'FAT_SNF_DEGREE',
        pricingType: 'GRID',
        effectiveDate: TODAY,
        cells: [
          { fatPercentage: 5.5, snfPercentage: 8.5, degreePercentage: 26.0, ratePerUnit: 45.0 },
          { fatPercentage: 5.5, snfPercentage: 8.5, degreePercentage: 28.0, ratePerUnit: 46.5 },
          { fatPercentage: 5.5, snfPercentage: 8.5, degreePercentage: 30.0, ratePerUnit: 48.0 },
        ],
      });
      assert.equal(cowChart.actRes.status, 200, JSON.stringify(cowChart.actRes.body));

      const bufChart = await publishRateChart(tenant, {
        title: 'Buffalo 2-Axis Scenario B Chart',
        milkCategory: 'BUFFALO',
        axesMode: 'FAT_SNF',
        pricingType: 'GRID',
        effectiveDate: TODAY,
        cells: [
          { fatPercentage: 6.0, snfPercentage: 8.5, ratePerUnit: 52.0 },
          { fatPercentage: 6.0, snfPercentage: 9.0, ratePerUnit: 54.0 },
        ],
      });
      assert.equal(bufChart.actRes.status, 200, JSON.stringify(bufChart.actRes.body));

      // Center B Buffalo chart uses FAT_ONLY while global SNF & Degree are ON
      const bufCenterBFatOnly = await publishRateChart(tenant, {
        title: 'Buffalo Center B FAT_ONLY Chart',
        milkCategory: 'BUFFALO',
        centerId: tenant.centerBId,
        axesMode: 'FAT_ONLY',
        pricingType: 'GRID',
        effectiveDate: TODAY,
        cells: [{ fatPercentage: 6.5, ratePerUnit: 58.0 }],
      });
      assert.equal(bufCenterBFatOnly.actRes.status, 200, JSON.stringify(bufCenterBFatOnly.actRes.body));

      // Cross-tenant isolation check
      const otherSync = await api
        .get('/api/v1/rates/sync?scope=ORGANIZATION_WIDE')
        .set('Authorization', `Bearer ${otherTenant.adminToken}`);
      assert.equal(otherSync.status, 200);
      assert.equal((otherSync.body.data.charts || []).some((c) => c.chartId === cowChart.chartId || c.chartId === bufChart.chartId), false);

      // Scenario A1: COW Fat=5.5, SNF=8.5, Degree=27.9 (missing Degree slice) -> RATE_CELL_NOT_FOUND, never global mismatch
      const scenA_missingDegSlice = await api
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
      assert.equal(scenA_missingDegSlice.status, 404, JSON.stringify(scenA_missingDegSlice.body));
      assert.equal(scenA_missingDegSlice.body.code, 'RATE_CELL_NOT_FOUND');

      // Scenario A2: COW Fat=5.5, SNF=8.5, Degree=28.0 -> exact 3-axis price 46.50
      const scenA_intake = await api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .set('Idempotency-Key', `scen-a-cow-${Date.now()}`)
        .send({
          customerId: cowFarmer.customerId,
          centerId: tenant.centerAId,
          sessionId: sessionA.sessionId,
          milkCategory: 'COW',
          weightLiters: 10,
          fatPercentage: 5.5,
          snfPercentage: 8.5,
          degreeValue: 28.0,
          businessDate: TODAY,
          shift: 'MORNING',
        });
      assert.equal(scenA_intake.status, 201, JSON.stringify(scenA_intake.body));
      assert.equal(Number(scenA_intake.body.data.appliedRatePerLiter ?? scenA_intake.body.data.ratePerLiter), 46.5);
      assert.equal(Number(scenA_intake.body.data.totalAmount ?? scenA_intake.body.data.total_amount), 465.0);
      assert.equal(Number(scenA_intake.body.data.clrDensity), 28.0);

      // Scenario B: BUFFALO Fat=6.0, SNF=8.5, Degree=29.4 -> prices on FAT_SNF (52.00), captures clrDensity=29.4, ignores Degree in pricing
      const scenB_previewLowDeg = await api
        .post('/api/v1/rate-charts/preview')
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({
          milkCategory: 'BUFFALO',
          fatPercentage: 6.0,
          snfPercentage: 8.5,
          degreeValue: 26.0,
          weightLiters: 10,
          centerId: tenant.centerAId,
        });
      assert.equal(scenB_previewLowDeg.status, 200, JSON.stringify(scenB_previewLowDeg.body));
      assert.equal(scenB_previewLowDeg.body.data.axesMode, 'FAT_SNF');
      assert.equal(scenB_previewLowDeg.body.data.ratePerLiter, 52.0);
      assert.equal(scenB_previewLowDeg.body.data.degreeValue, null);

      const scenB_intake = await api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .set('Idempotency-Key', `scen-b-buf-${Date.now()}`)
        .send({
          customerId: bufFarmer.customerId,
          centerId: tenant.centerAId,
          sessionId: sessionA.sessionId,
          milkCategory: 'BUFFALO',
          weightLiters: 10,
          fatPercentage: 6.0,
          snfPercentage: 8.5,
          degreeValue: 29.4,
          businessDate: TODAY,
          shift: 'MORNING',
        });
      assert.equal(scenB_intake.status, 201, JSON.stringify(scenB_intake.body));
      const committedBufTxnId = scenB_intake.body.data.id || scenB_intake.body.data.transactionId;
      assert.equal(Number(scenB_intake.body.data.appliedRatePerLiter ?? scenB_intake.body.data.ratePerLiter), 52.0);
      assert.equal(Number(scenB_intake.body.data.totalAmount ?? scenB_intake.body.data.total_amount), 520.0);
      assert.equal(Number(scenB_intake.body.data.clrDensity), 29.4);

      // FAT_ONLY Center B chart ignores captured SNF & Degree even when global SNF & Degree are ON
      const fatOnlyIntake = await api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .set('Idempotency-Key', `scen-fat-only-cb-${Date.now()}`)
        .send({
          customerId: bufFarmerCenterB.customerId,
          centerId: tenant.centerBId,
          sessionId: sessionB.sessionId,
          milkCategory: 'BUFFALO',
          weightLiters: 5,
          fatPercentage: 6.5,
          snfPercentage: 9.2,
          degreeValue: 30.1,
          businessDate: TODAY,
          shift: 'MORNING',
        });
      assert.equal(fatOnlyIntake.status, 201, JSON.stringify(fatOnlyIntake.body));
      assert.equal(Number(fatOnlyIntake.body.data.appliedRatePerLiter ?? fatOnlyIntake.body.data.ratePerLiter), 58.0);
      assert.equal(Number(fatOnlyIntake.body.data.totalAmount ?? fatOnlyIntake.body.data.total_amount), 290.0);

      // Scenario E: Center B override disabling SNF+Degree does NOT alter Center A or Org-Wide config
      const centerBOverride = await api
        .put(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({
          centerId: tenant.centerBId,
          fatEnabled: true,
          fatRequired: true,
          snfEnabled: false,
          snfRequired: false,
          degreeEnabled: false,
          degreeRequired: false,
        });
      assert.equal(centerBOverride.status, 200);
      // Center B chart is FAT_ONLY -> zero conflicts!
      assert.equal((centerBOverride.body.conflictingCharts || []).length, 0);

      const syncCenterA = await api
        .get(`/api/v1/rates/sync?scope=CENTER_SPECIFIC&centerId=${tenant.centerAId}&includeOrgWide=true`)
        .set('Authorization', `Bearer ${tenant.operatorToken}`);
      assert.equal(syncCenterA.status, 200);
      assert.equal(syncCenterA.body.data.measurementConfig.snfEnabled, true);
      assert.equal(syncCenterA.body.data.measurementConfig.degreeEnabled, true);

      // Scenario C: Disabling global Degree on Org triggers COW conflict while BUFFALO stays clean
      const disableDegRes = await api
        .put(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({
          fatEnabled: true,
          fatRequired: true,
          snfEnabled: true,
          snfRequired: false,
          degreeEnabled: false,
          degreeRequired: false,
        });
      assert.equal(disableDegRes.status, 200);
      assert.ok(
        disableDegRes.body.conflictingCharts.some(
          (c) => c.milkCategory === 'COW' && c.code === 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT' && c.details?.disabledField === 'DEGREE'
        )
      );
      assert.equal(disableDegRes.body.conflictingCharts.some((c) => c.milkCategory === 'BUFFALO'), false);

      // Collection on COW FAT_SNF_DEGREE with Degree OFF fails closed cleanly
      const scenC_intake = await api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .set('Idempotency-Key', `scen-c-blocked-${Date.now()}`)
        .send({
          customerId: cowFarmer.customerId,
          centerId: tenant.centerAId,
          sessionId: sessionA.sessionId,
          milkCategory: 'COW',
          weightLiters: 10,
          fatPercentage: 5.5,
          snfPercentage: 8.5,
          businessDate: TODAY,
          shift: 'MORNING',
        });
      assert.equal(scenC_intake.status, 400);
      assert.equal(scenC_intake.body.code, 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT');
      assert.equal(scenC_intake.body.details?.disabledField, 'DEGREE');

      // Buffalo collection STILL works cleanly when Degree is OFF!
      const bufWhileDegOff = await api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .set('Idempotency-Key', `buf-deg-off-${Date.now()}`)
        .send({
          customerId: bufFarmer.customerId,
          centerId: tenant.centerAId,
          sessionId: sessionA.sessionId,
          milkCategory: 'BUFFALO',
          weightLiters: 5,
          fatPercentage: 6.0,
          snfPercentage: 9.0,
          businessDate: TODAY,
          shift: 'MORNING',
        });
      assert.equal(bufWhileDegOff.status, 201, JSON.stringify(bufWhileDegOff.body));
      assert.equal(Number(bufWhileDegOff.body.data.appliedRatePerLiter ?? bufWhileDegOff.body.data.ratePerLiter), 54.0);

      // Re-enable Degree for offline bulk sync test: client tamper of axesMode is ignored in favor of exact chart version axes
      await api
        .put(`/api/v1/dairies/${tenant.orgId}/measurement-config`)
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({
          fatEnabled: true,
          fatRequired: true,
          snfEnabled: true,
          snfRequired: false,
          degreeEnabled: true,
          degreeRequired: false,
        });

      const bulkRes = await api
        .post('/api/v1/collections/sync/bulk')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .send({
          batchId: `batch-v2-${Date.now()}`,
          schemaVersion: 1,
          deviceId: 'KIOSK-V2-01',
          transactions: [
            {
              clientIntakeUuid: crypto.randomUUID(),
              idempotencyKey: `sync-buf-tampered-axes-${Date.now()}`,
              customerId: bufFarmer.customerId,
              centerId: tenant.centerAId,
              sessionId: sessionA.sessionId,
              businessDate: TODAY,
              shift: 'MORNING',
              milkCategory: 'BUFFALO',
              weightLiters: 10,
              fatPercentage: 6.0,
              snfPercentage: 8.5,
              degreeValue: 29.4,
              rateChartVersionId: bufChart.versionId,
              axesMode: 'FAT_ONLY', // untrusted client axesMode — backend MUST revalidate against bufChart FAT_SNF
              appliedRatePerLiter: 52.0,
              totalAmount: 520.0,
              identificationMethod: 'MANUAL_SEARCH',
              deviceCapturedAt: new Date().toISOString(),
            },
          ],
        });
      assert.equal(bulkRes.status, 200, JSON.stringify(bulkRes.body));
      assert.equal(bulkRes.body.summary.accepted, 1, JSON.stringify(bulkRes.body));
      assert.equal(bulkRes.body.results[0].status, 'ACCEPTED', JSON.stringify(bulkRes.body));

      // Publish NEW Buffalo v2 chart -> earlier committed transaction amount MUST NOT be altered
      await publishRateChart(tenant, {
        title: 'Buffalo 2-Axis v2 Higher Rate',
        milkCategory: 'BUFFALO',
        axesMode: 'FAT_SNF',
        pricingType: 'GRID',
        effectiveDate: TODAY,
        cells: [{ fatPercentage: 6.0, snfPercentage: 8.5, ratePerUnit: 61.0 }],
      });
      const historicalRow = await tenant.tenantDb.query(
        `SELECT applied_rate_per_unit, total_amount FROM milk_collections WHERE id = $1 LIMIT 1;`,
        [committedBufTxnId]
      );
      assert.equal(Number(historicalRow.rows[0].applied_rate_per_unit), 52.0);
      assert.equal(Number(historicalRow.rows[0].total_amount), 520.0);
    }));
});
