import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, withTestClock } from './test-harness.mjs';

const TEST_CLOCK = '2026-12-18T08:30:00+05:30';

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
  assert.equal(actRes.status, 200, `activate failed: ${JSON.stringify(actRes.body)}`);

  return { chartId, versionId };
}

describe('Rate Chart Axes Mismatch Diagnostics & Remediation Regression', () => {
  it('surfaces mismatch warnings on config change, keeps fail-closed guard, supports versionId preview, matching publish, center-override deactivation, and /api/v1/rates axesMode inheritance', () => withTestClock(TEST_CLOCK, async () => {
    const tenant = await seedIsolatedDairyTenant({ label: 'AxesFix' });
    const farmer = await seedApprovedFarmer(tenant, { milkCategory: 'COW' });
    const today = '2026-12-18';
    const session = await seedOpenShiftSession(tenant, { businessDate: today, shift: 'MORNING' });

    // 1. Publish org-wide FAT_SNF COW chart (default config)
    const fatSnfCow = await publishDraft(tenant, {
      title: 'Org Cow FAT_SNF Chart',
      milkCategory: 'COW',
      axesMode: 'FAT_SNF',
      pricingType: 'GRID',
      effectiveDate: today,
      cells: [
        { fatPercentage: 3.5, snfPercentage: 8.5, ratePerUnit: 36.0 },
        { fatPercentage: 4.0, snfPercentage: 8.5, ratePerUnit: 39.5 },
      ],
    });

    // 2. Switch org-wide config to FAT_ONLY -> API must warn about active FAT_SNF COW chart
    const mcRes = await api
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
    assert.equal(mcRes.status, 200, JSON.stringify(mcRes.body));
    assert.equal(mcRes.body.data.pricingAxesMode, 'FAT_ONLY');
    assert.ok(Array.isArray(mcRes.body.mismatchedCharts) && mcRes.body.mismatchedCharts.length >= 1, JSON.stringify(mcRes.body));
    assert.equal(mcRes.body.mismatchedCharts[0].milkCategory, 'COW');
    assert.equal(mcRes.body.mismatchedCharts[0].chartAxesMode, 'FAT_SNF');
    assert.equal(mcRes.body.mismatchedCharts[0].expectedAxesMode, 'FAT_ONLY');
    assert.ok(mcRes.body.warnings.some((w) => w.includes("uses 'FAT_SNF' axes")));

    // 3. Preview without versionId still fails closed with RATE_AXES_CONFIG_MISMATCH
    const blockedPreview = await api
      .post('/api/v1/rate-charts/preview')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        milkCategory: 'COW',
        fatPercentage: 4.0,
        weightLiters: 10,
        centerId: tenant.centerAId,
      });
    assert.equal(blockedPreview.status, 400);
    assert.equal(blockedPreview.body.code, 'RATE_AXES_CONFIG_MISMATCH');

    // 4. Preview WITH explicit versionId inspects that version and reports configMismatch: true
    const versionPreview = await api
      .post('/api/v1/rate-charts/preview')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        milkCategory: 'COW',
        fatPercentage: 4.0,
        snfPercentage: 8.5,
        weightLiters: 10,
        versionId: fatSnfCow.versionId,
      });
    assert.equal(versionPreview.status, 200, JSON.stringify(versionPreview.body));
    assert.equal(versionPreview.body.data.configMismatch, true);
    assert.equal(versionPreview.body.data.expectedAxesMode, 'FAT_ONLY');
    assert.equal(versionPreview.body.data.axesMode, 'FAT_SNF');
    assert.equal(versionPreview.body.data.ratePerLiter, 39.5);

    // 5. Publish matching org-wide FAT_ONLY COW chart -> preview and collection intake succeed
    await publishDraft(tenant, {
      title: 'Org Cow FAT_ONLY Chart',
      milkCategory: 'COW',
      axesMode: 'FAT_ONLY',
      pricingType: 'GRID',
      effectiveDate: today,
      cells: [
        { fatPercentage: 3.5, snfPercentage: null, ratePerUnit: 38.0 },
        { fatPercentage: 4.0, snfPercentage: null, ratePerUnit: 42.0 },
      ],
    });

    const okPreview = await api
      .post('/api/v1/rate-charts/preview')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        milkCategory: 'COW',
        fatPercentage: 4.0,
        weightLiters: 10,
        centerId: tenant.centerAId,
      });
    assert.equal(okPreview.status, 200, JSON.stringify(okPreview.body));
    assert.equal(okPreview.body.data.axesMode, 'FAT_ONLY');
    assert.equal(okPreview.body.data.ratePerLiter, 42.0);
    assert.equal(okPreview.body.data.totalPayable, 420.0);

    const intakeRes = await api
      .post('/api/v1/collections/intake')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .set('Idempotency-Key', `fat-only-cow-${Date.now()}`)
      .send({
        customerId: farmer.customerId,
        centerId: tenant.centerAId,
        sessionId: session.sessionId,
        milkCategory: 'COW',
        weightLiters: 10,
        fatPercentage: 4.0,
        businessDate: today,
        shift: session.shift,
      });
    assert.equal(intakeRes.status, 201, JSON.stringify(intakeRes.body));
    assert.equal(Number(intakeRes.body.data.totalAmount ?? intakeRes.body.data.total_amount), 420);

    // 6. Stale center-specific FAT_SNF override shadows org-wide FAT_ONLY chart -> deactivate clears shadow
    const staleOverride = await publishDraft(tenant, {
      title: 'Stale Center Cow FAT_SNF Override',
      milkCategory: 'COW',
      centerId: tenant.centerAId,
      axesMode: 'FAT_SNF',
      pricingType: 'GRID',
      effectiveDate: today,
      cells: [{ fatPercentage: 4.0, snfPercentage: 8.5, ratePerUnit: 37.0 }],
    });

    const shadowedPreview = await api
      .post('/api/v1/rate-charts/preview')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        milkCategory: 'COW',
        fatPercentage: 4.0,
        weightLiters: 10,
        centerId: tenant.centerAId,
      });
    assert.equal(shadowedPreview.status, 400);
    assert.equal(shadowedPreview.body.code, 'RATE_AXES_CONFIG_MISMATCH');

    const deactRes = await api
      .post(`/api/v1/rate-charts/${staleOverride.chartId}/deactivate`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ reason: 'Remove stale FAT_SNF center override' });
    assert.equal(deactRes.status, 200, JSON.stringify(deactRes.body));
    assert.equal(deactRes.body.data.isActive, false);

    const unshadowedPreview = await api
      .post('/api/v1/rate-charts/preview')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        milkCategory: 'COW',
        fatPercentage: 4.0,
        weightLiters: 10,
        centerId: tenant.centerAId,
      });
    assert.equal(unshadowedPreview.status, 200, JSON.stringify(unshadowedPreview.body));
    assert.equal(unshadowedPreview.body.data.axesMode, 'FAT_ONLY');
    assert.equal(unshadowedPreview.body.data.ratePerLiter, 42.0);

    // 7. Legacy /api/v1/rates chart creation inherits FAT_ONLY axesMode from dairy config
    const legacyCreate = await api
      .post('/api/v1/rates')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        name: 'Legacy Buffalo FAT_ONLY',
        milkCategory: 'BUFFALO',
        centerScope: 'ORGANIZATION_WIDE',
        pricingType: 'GRID',
      });
    assert.equal(legacyCreate.status, 201, JSON.stringify(legacyCreate.body));
    assert.equal(legacyCreate.body.data.axesMode, 'FAT_ONLY');
  }));
});
