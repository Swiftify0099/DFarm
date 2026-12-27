import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, withTestClock } from './test-harness.mjs';

const TEST_CLOCK = '2026-12-18T08:30:00+05:30';
const TODAY = '2026-12-18';

async function seedOpenShiftSession(tenant, { businessDate = TODAY, shift = 'MORNING', centerId = tenant.centerAId }) {
  const sessionId = crypto.randomUUID();
  const sessionCode = `SES-${businessDate}-${shift}-${Math.floor(1000 + Math.random() * 8999)}`;
  await tenant.tenantDb.query(
    `INSERT INTO kiosk_shift_sessions (
       id, session_code, organization_id, center_id, business_date, shift, status,
       opened_at, opening_operator_id, device_identifier, device_name
     ) VALUES ($1, $2, $3, $4, $5::date, $6, 'OPEN', NOW(), $7, 'KIOSK-PAR-01', 'Parity Kiosk');`,
    [sessionId, sessionCode, tenant.orgId, centerId, businessDate, shift, tenant.operatorId]
  );
  return { sessionId, sessionCode, shift, businessDate };
}

async function createAndMaybeActivateChart(tenant, payload, { approve = true, activate = true } = {}) {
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

  let appRes = null;
  if (approve) {
    appRes = await api
      .post(`/api/v1/rate-charts/${versionId}/approve`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({});
    assert.equal(appRes.status, 200, `approve failed: ${JSON.stringify(appRes.body)}`);
  }

  let actRes = null;
  if (activate) {
    actRes = await api
      .post(`/api/v1/rate-charts/${versionId}/activate`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ operatorName: 'Admin' });
  }
  return { chartId, versionId, actRes };
}

describe('Backend E2E: Category-Wise Measurement Config & Rate Chart Parity (Phase 8 Scenarios 1-19)', () => {
  let tenant;
  let cowFarmer;
  let buffaloFarmer;
  let centerBFarmer;
  let sessionA;
  let sessionB;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({ label: 'ParityE2E' });
    cowFarmer = await seedApprovedFarmer(tenant, {
      fullName: 'Cow Parity Farmer',
      milkCategory: 'COW',
      centerId: tenant.centerAId,
    });
    buffaloFarmer = await seedApprovedFarmer(tenant, {
      fullName: 'Buffalo Parity Farmer',
      milkCategory: 'BUFFALO',
      centerId: tenant.centerAId,
    });
    centerBFarmer = await seedApprovedFarmer(tenant, {
      fullName: 'Center B Buffalo Farmer',
      milkCategory: 'BUFFALO',
      centerId: tenant.centerBId,
    });
    sessionA = await seedOpenShiftSession(tenant, { centerId: tenant.centerAId });
    sessionB = await seedOpenShiftSession(tenant, { centerId: tenant.centerBId });

    // Enable Fat, SNF, and Degree (CLR) globally while keeping Degree non-required globally
    const mcRes = await api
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
        degreeFieldMeaning: 'CLR_LACTOMETER_DEGREE',
        degreeUnit: 'CLR',
        degreeMin: 15,
        degreeMax: 45,
      });
    assert.equal(mcRes.status, 200, JSON.stringify(mcRes.body));
  });

  it('Scenarios 1-4, 11, 13, 17-19: COW FAT_SNF_DEGREE vs BUFFALO FAT_SNF, center precedence, draft/rejected/unactivated isolation, real chart version & CLR history', () =>
    withTestClock(TEST_CLOCK, async () => {
      // Missing charts fail closed initially (Scenario 9)
      const missingRes = await api
        .post('/api/v1/rate-charts/preview')
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({
          milkCategory: 'COW',
          fatPercentage: 4.5,
          snfPercentage: 8.5,
          degreeValue: 28,
          weightLiters: 10,
          centerId: tenant.centerAId,
        });
      assert.equal(missingRes.status, 404);

      // Publish Org-wide COW FAT_SNF_DEGREE v1, then Center A COW FAT_SNF_DEGREE (v1 -> v2) to verify real version persistence
      await createAndMaybeActivateChart(tenant, {
        title: 'Org Cow CLR v1',
        milkCategory: 'COW',
        axesMode: 'FAT_SNF_DEGREE',
        pricingType: 'FORMULA',
        effectiveDate: TODAY,
        baseRatePerLiter: 40,
        baseFat: 4.0,
        baseSnf: 8.5,
        baseDegree: 28,
        fatFactor: 3.0,
        snfFactor: 2.0,
        degreeFactor: 1.0,
      });

      const cowC1 = await createAndMaybeActivateChart(tenant, {
        title: 'Center A Cow CLR Chart',
        milkCategory: 'COW',
        centerId: tenant.centerAId,
        axesMode: 'FAT_SNF_DEGREE',
        pricingType: 'FORMULA',
        effectiveDate: TODAY,
        baseRatePerLiter: 44,
        baseFat: 4.0,
        baseSnf: 8.5,
        baseDegree: 28,
        fatFactor: 3.0,
        snfFactor: 2.0,
        degreeFactor: 1.0,
      });
      assert.equal(cowC1.actRes.status, 200);

      // Bump versionNumber on Center A COW chart to v2
      const cowC2 = await createAndMaybeActivateChart(tenant, {
        title: 'Center A Cow CLR Chart v2',
        milkCategory: 'COW',
        centerId: tenant.centerAId,
        axesMode: 'FAT_SNF_DEGREE',
        pricingType: 'FORMULA',
        effectiveDate: TODAY,
        baseRatePerLiter: 46,
        baseFat: 4.0,
        baseSnf: 8.5,
        baseDegree: 28,
        fatFactor: 3.0,
        snfFactor: 2.0,
        degreeFactor: 1.0,
      });
      assert.equal(cowC2.actRes.status, 200);

      // Create an un-activated APPROVED v3 + a REJECTED + a DRAFT version -> NEVER selected over active PUBLISHED v2! (Scenario 13)
      await createAndMaybeActivateChart(
        tenant,
        {
          title: 'Center A Cow Approved Not Activated v3',
          milkCategory: 'COW',
          centerId: tenant.centerAId,
          axesMode: 'FAT_SNF_DEGREE',
          pricingType: 'FORMULA',
          effectiveDate: TODAY,
          baseRatePerLiter: 99,
          baseFat: 4.0,
          baseSnf: 8.5,
          baseDegree: 28,
          fatFactor: 1.0,
          snfFactor: 1.0,
          degreeFactor: 1.0,
        },
        { approve: true, activate: false }
      );

      // Publish Org-wide BUFFALO FAT_SNF chart + Rejected Center A BUFFALO override (Scenario 12 & 13)
      await createAndMaybeActivateChart(tenant, {
        title: 'Org Buffalo FAT_SNF',
        milkCategory: 'BUFFALO',
        axesMode: 'FAT_SNF',
        pricingType: 'TWO_AXIS_FORMULA',
        effectiveDate: TODAY,
        baseRatePerLiter: 55,
        baseFat: 6.0,
        baseSnf: 9.0,
        fatFactor: 4.0,
        snfFactor: 2.0,
      });
      const bufDraftOnly = await api
        .post('/api/v1/rate-charts/draft')
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({
          title: 'Center A Buffalo Rejected Override',
          milkCategory: 'BUFFALO',
          centerId: tenant.centerAId,
          axesMode: 'FAT_ONLY',
          pricingType: 'FORMULA',
          effectiveDate: TODAY,
          baseRatePerLiter: 90,
          baseFat: 6.0,
          fatFactor: 1.0,
        });
      assert.equal(bufDraftOnly.status, 201);
      await tenant.tenantDb.query(
        `UPDATE rate_chart_versions SET status = 'REJECTED', is_approved = FALSE WHERE id = $1;`,
        [bufDraftOnly.body.data.versionId]
      );

      // Preview & Intake COW without CLR -> rejected independently with MISSING_REQUIRED_MEASUREMENT
      const cowMissingClrPreview = await api
        .post('/api/v1/rate-charts/preview')
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({
          milkCategory: 'COW',
          fatPercentage: 4.0,
          snfPercentage: 8.5,
          weightLiters: 10,
          centerId: tenant.centerAId,
        });
      assert.equal(cowMissingClrPreview.status, 400);
      assert.equal(cowMissingClrPreview.body.code, 'MISSING_REQUIRED_MEASUREMENT');

      const cowMissingClrIntake = await api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .set('Idempotency-Key', 'cow-missing-clr-1')
        .send({
          customerId: cowFarmer.customerId,
          sessionId: sessionA.sessionId,
          milkCategory: 'COW',
          weightLiters: 10,
          fatPercentage: 4.0,
          snfPercentage: 8.5,
        });
      assert.equal(cowMissingClrIntake.status, 400);
      assert.equal(cowMissingClrIntake.body.code || cowMissingClrIntake.body.error?.code, 'MISSING_REQUIRED_MEASUREMENT');

      // Preview COW with CLR=30 on Center A -> uses Center A v2 (baseRate 46 + (30-28)*1 = 48.0), ignoring v3 approved-not-activated (99) & org v1 (40)
      const cowOkPreview = await api
        .post('/api/v1/rate-charts/preview')
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({
          milkCategory: 'COW',
          fatPercentage: 4.0,
          snfPercentage: 8.5,
          degreeValue: 30,
          weightLiters: 10,
          centerId: tenant.centerAId,
        });
      assert.equal(cowOkPreview.status, 200, JSON.stringify(cowOkPreview.body));
      assert.equal(cowOkPreview.body.data.rateChartVersion, 2);
      assert.equal(cowOkPreview.body.data.axesMode, 'FAT_SNF_DEGREE');
      assert.equal(cowOkPreview.body.data.ratePerLiter, 48);

      // Intake COW with tampered client axesMode='FAT_ONLY' & tampered rate=1 -> server ignores client axesMode & computes 48.0
      const cowIntakeOk = await api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .set('Idempotency-Key', 'cow-clr-ok-v2')
        .send({
          customerId: cowFarmer.customerId,
          sessionId: sessionA.sessionId,
          milkCategory: 'COW',
          weightLiters: 10,
          fatPercentage: 4.0,
          snfPercentage: 8.5,
          degreeValue: 30,
          axesMode: 'FAT_ONLY',
          appliedRatePerLiter: 1,
          totalAmount: 10,
        });
      assert.equal(cowIntakeOk.status, 201, JSON.stringify(cowIntakeOk.body));
      assert.equal(cowIntakeOk.body.data.appliedRatePerLiter, 48);
      assert.equal(cowIntakeOk.body.data.clrDensity, 30);
      assert.equal(cowIntakeOk.body.data.rateChartVersion, 2);

      // Verify Receipt, Transactions, and Farmer History preserve actual CLR & chart version = 2 (Scenarios 17 & 18)
      const colId = cowIntakeOk.body.data.id;
      const receiptRes = await api
        .get(`/api/v1/collections/transactions/${colId}/receipt`)
        .set('Authorization', `Bearer ${tenant.operatorToken}`);
      assert.equal(receiptRes.status, 200, JSON.stringify(receiptRes.body));
      assert.equal(receiptRes.body.data.degreeClr, 30);
      assert.equal(receiptRes.body.data.rateChartVersion, 2);
      assert.equal(receiptRes.body.data.axesMode, 'FAT_SNF_DEGREE');

      const cowToken = cowFarmer.customerToken;
      const historyRes = await api
        .get('/api/v1/collection/history')
        .set('Authorization', `Bearer ${cowToken}`);
      assert.equal(historyRes.status, 200, JSON.stringify(historyRes.body));
      const row = historyRes.body.data.find((r) => r.id === colId);
      assert.ok(row);
      assert.equal(row.clrDensity, 30);
      assert.equal(row.rateChartVersion, 2);

      // BUFFALO falls back past rejected Center A override to active Org FAT_SNF chart, succeeds BOTH without CLR and with optional informational CLR
      const bufWithoutClr = await api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .set('Idempotency-Key', 'buf-no-clr-1')
        .send({
          customerId: buffaloFarmer.customerId,
          sessionId: sessionA.sessionId,
          milkCategory: 'BUFFALO',
          weightLiters: 5,
          fatPercentage: 6.0,
          snfPercentage: 9.0,
        });
      assert.equal(bufWithoutClr.status, 201, JSON.stringify(bufWithoutClr.body));
      assert.equal(bufWithoutClr.body.data.appliedRatePerLiter, 55);
      assert.equal(bufWithoutClr.body.data.clrDensity, null);

      const bufWithOptionalClr = await api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .set('Idempotency-Key', 'buf-opt-clr-1')
        .send({
          customerId: buffaloFarmer.customerId,
          sessionId: sessionA.sessionId,
          milkCategory: 'BUFFALO',
          weightLiters: 5,
          fatPercentage: 6.0,
          snfPercentage: 9.0,
          degreeValue: 31,
        });
      assert.equal(bufWithOptionalClr.status, 201, JSON.stringify(bufWithOptionalClr.body));
      assert.equal(bufWithOptionalClr.body.data.appliedRatePerLiter, 55);
      assert.equal(bufWithOptionalClr.body.data.clrDensity, 31);

      // Unauthorized cross-center preview blocked (Scenario 19)
      const crossCenterPreview = await api
        .post('/api/v1/rate-charts/preview')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .send({
          milkCategory: 'BUFFALO',
          fatPercentage: 6.0,
          snfPercentage: 9.0,
          weightLiters: 5,
          centerId: tenant.centerBId,
        });
      assert.equal(crossCenterPreview.status, 403);

      // Cross-center intake blocked
      const crossCenterIntake = await api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .set('Idempotency-Key', 'cross-center-intake-1')
        .send({
          customerId: centerBFarmer.customerId,
          sessionId: sessionB.sessionId,
          milkCategory: 'BUFFALO',
          weightLiters: 5,
          fatPercentage: 6.0,
          snfPercentage: 9.0,
        });
      assert.equal(crossCenterIntake.status, 403);

      // Offline Bulk Sync rejects COW without CLR and accepts BUFFALO without CLR independently
      const syncMixed = await api
        .post('/api/v1/collections/sync/bulk')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .send({
          batchId: `batch-parity-${Date.now()}`,
          schemaVersion: 1,
          deviceId: 'KIOSK-PAR-01',
          transactions: [
            {
              clientIntakeUuid: crypto.randomUUID(),
              idempotencyKey: `sync-cow-noclr-${Date.now()}`,
              customerId: cowFarmer.customerId,
              sessionId: sessionA.sessionId,
              businessDate: TODAY,
              shift: 'MORNING',
              milkCategory: 'COW',
              weightLiters: 4,
              fatPercentage: 4.0,
              snfPercentage: 8.5,
              appliedRatePerLiter: 48,
              totalAmount: 192,
              identificationMethod: 'MANUAL_SEARCH',
              deviceCapturedAt: new Date().toISOString(),
            },
            {
              clientIntakeUuid: crypto.randomUUID(),
              idempotencyKey: `sync-buf-noclr-${Date.now()}`,
              customerId: buffaloFarmer.customerId,
              sessionId: sessionA.sessionId,
              businessDate: TODAY,
              shift: 'MORNING',
              milkCategory: 'BUFFALO',
              weightLiters: 4,
              fatPercentage: 6.0,
              snfPercentage: 9.0,
              appliedRatePerLiter: 55,
              totalAmount: 220,
              identificationMethod: 'MANUAL_SEARCH',
              deviceCapturedAt: new Date().toISOString(),
            },
          ],
        });
      assert.equal(syncMixed.status, 200, JSON.stringify(syncMixed.body));
      assert.equal(syncMixed.body.results[0].status, 'REJECTED');
      assert.equal(syncMixed.body.results[0].errorCode, 'MISSING_REQUIRED_MEASUREMENT');
      assert.equal(syncMixed.body.results[1].status, 'ACCEPTED', JSON.stringify(syncMixed.body.results[1]));

      // Scenario 10: Expired COW chart rejected on /preview and /intake (even if Org v1 exists, Center A active v2 expires/fails or expire all COW charts)
      await tenant.tenantDb.query(
        `UPDATE rate_chart_versions SET effective_to = '2026-12-01T00:00:00Z'
         WHERE rate_chart_id IN (SELECT id FROM rate_charts WHERE organization_id = $1 AND milk_category = 'COW');`,
        [tenant.orgId]
      );
      const expiredCow = await api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .set('Idempotency-Key', 'expired-cow-1')
        .send({
          customerId: cowFarmer.customerId,
          sessionId: sessionA.sessionId,
          milkCategory: 'COW',
          weightLiters: 10,
          fatPercentage: 4.0,
          snfPercentage: 8.5,
          degreeValue: 30,
        });
      assert.equal(expiredCow.status, 404);
    }));

  it('Scenarios 5-8 & 12: FAT_ONLY + globally required SNF, config conflict (Degree disabled vs COW CLR), and active incompatible center override fails closed', () =>
    withTestClock(TEST_CLOCK, async () => {
      // Fresh dairy with BUFFALO FAT_ONLY + COW FAT_SNF_DEGREE before config mismatch
      const t2 = await seedIsolatedDairyTenant({ label: 'ParityFatOnly' });
      const s2 = await seedOpenShiftSession(t2, { centerId: t2.centerAId });
      const fCow = await seedApprovedFarmer(t2, { fullName: 'Cow T2', milkCategory: 'COW', centerId: t2.centerAId });
      const fBuf = await seedApprovedFarmer(t2, { fullName: 'Buf T2', milkCategory: 'BUFFALO', centerId: t2.centerAId });

      // Configure global SNF=enabled+required, Degree=enabled+optional
      await api
        .put(`/api/v1/dairies/${t2.orgId}/measurement-config`)
        .set('Authorization', `Bearer ${t2.adminToken}`)
        .send({
          fatEnabled: true,
          fatRequired: true,
          fatUsedForRate: true,
          snfEnabled: true,
          snfRequired: true,
          snfUsedForRate: false,
          degreeEnabled: true,
          degreeRequired: false,
          degreeUsedForRate: false,
        });

      await createAndMaybeActivateChart(t2, {
        title: 'Org Cow CLR',
        milkCategory: 'COW',
        axesMode: 'FAT_SNF_DEGREE',
        pricingType: 'FORMULA',
        effectiveDate: TODAY,
        baseRatePerLiter: 42,
        baseFat: 4.0,
        baseSnf: 8.5,
        baseDegree: 28,
        fatFactor: 3.0,
        snfFactor: 1.0,
        degreeFactor: 1.0,
      });
      await createAndMaybeActivateChart(t2, {
        title: 'Buf FAT_ONLY',
        milkCategory: 'BUFFALO',
        axesMode: 'FAT_ONLY',
        pricingType: 'FORMULA',
        effectiveDate: TODAY,
        baseRatePerLiter: 50,
        baseFat: 6.0,
        fatFactor: 5.0,
      });

      // Scenario 8: Globally required SNF must still be enforced even with FAT_ONLY BUFFALO chart
      const bufMissingGlobalSnf = await api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${t2.operatorToken}`)
        .set('Idempotency-Key', 't2-buf-missing-global-snf')
        .send({
          customerId: fBuf.customerId,
          sessionId: s2.sessionId,
          milkCategory: 'BUFFALO',
          weightLiters: 10,
          fatPercentage: 6.0,
        });
      assert.equal(bufMissingGlobalSnf.status, 400);
      assert.equal(bufMissingGlobalSnf.body.code || bufMissingGlobalSnf.body.error?.code, 'MISSING_REQUIRED_MEASUREMENT');

      const bufOkWithGlobalSnf = await api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${t2.operatorToken}`)
        .set('Idempotency-Key', 't2-buf-global-snf-ok')
        .send({
          customerId: fBuf.customerId,
          sessionId: s2.sessionId,
          milkCategory: 'BUFFALO',
          weightLiters: 10,
          fatPercentage: 6.0,
          snfPercentage: 9.0,
        });
      assert.equal(bufOkWithGlobalSnf.status, 201, JSON.stringify(bufOkWithGlobalSnf.body));
      assert.equal(bufOkWithGlobalSnf.body.data.appliedRatePerLiter, 50);

      // Disable global Degree -> active COW FAT_SNF_DEGREE chart MUST fail closed with RATE_CHART_REQUIRES_DISABLED_MEASUREMENT (Scenario 6 & 12)
      await api
        .put(`/api/v1/dairies/${t2.orgId}/measurement-config`)
        .set('Authorization', `Bearer ${t2.adminToken}`)
        .send({
          fatEnabled: true,
          fatRequired: true,
          fatUsedForRate: true,
          snfEnabled: true,
          snfRequired: true,
          snfUsedForRate: false,
          degreeEnabled: false,
          degreeRequired: false,
          degreeUsedForRate: false,
        });

      const cowMismatchPreview = await api
        .post('/api/v1/rate-charts/preview')
        .set('Authorization', `Bearer ${t2.adminToken}`)
        .send({
          milkCategory: 'COW',
          fatPercentage: 4.0,
          snfPercentage: 8.5,
          weightLiters: 10,
          centerId: t2.centerAId,
        });
      assert.equal(cowMismatchPreview.status, 400);
      assert.equal(cowMismatchPreview.body.code, 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT');
      assert.equal(cowMismatchPreview.body.details?.disabledField, 'DEGREE');
      assert.equal(cowMismatchPreview.body.details?.requiredAxes, 'FAT_SNF_DEGREE');

      const cowMismatchIntake = await api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${t2.operatorToken}`)
        .set('Idempotency-Key', 't2-cow-deg-disabled-mismatch')
        .send({
          customerId: fCow.customerId,
          sessionId: s2.sessionId,
          milkCategory: 'COW',
          weightLiters: 10,
          fatPercentage: 4.0,
          snfPercentage: 8.5,
        });
      assert.equal(cowMismatchIntake.status, 400);
      assert.equal(cowMismatchIntake.body.code || cowMismatchIntake.body.error?.code, 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT');
    }));
});
