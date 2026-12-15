import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService } from './test-harness.mjs';
import {
  calculateFarmerBonusAllocation,
  reproduceCalculationFromSnapshot,
} from '../dist/application/services/BonusCalculationEngine.js';

async function seedStaffUser(tenant, role, fullName, centerId = tenant.centerAId) {
  const userId = crypto.randomUUID();
  const uname = `${role.toLowerCase()}-${crypto.randomBytes(2).toString('hex')}`;
  const phone = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;

  await tenant.controlDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7, 'ACTIVE', NOW(), NOW());`,
    [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone, role]
  );
  await tenant.controlDb.query(
    `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
     VALUES ($1, $2, $3, TRUE, NOW());`,
    [crypto.randomUUID(), userId, centerId]
  );

  await tenant.tenantDb.query(
    `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE', NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [userId, tenant.orgId, uname, fullName, `${uname}@test.local`, phone, role]
  );
  await tenant.tenantDb.query(
    `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary, assigned_at)
     VALUES ($1, $2, $3, TRUE, NOW())
     ON CONFLICT (user_id, center_id) DO NOTHING;`,
    [crypto.randomUUID(), userId, centerId]
  );

  const token = tokenService.signToken({
    userId,
    organizationId: tenant.orgId,
    centerId,
    centerIds: [centerId],
    role,
    actorType: 'STAFF',
    fullName,
    phoneNumber: phone,
  });

  return { userId, role, fullName, phone, centerId, token };
}

async function seedMilkCollection(
  tenant,
  farmer,
  {
    centerId = tenant.centerAId,
    milkCategory = 'COW',
    liters = 50,
    fat = 4.2,
    snf = 8.5,
    rate = 40,
    businessDate = '2026-06-15',
    transactionStatus = 'COMPLETED',
  } = {}
) {
  const chartId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO rate_charts (id, organization_id, center_id, name, milk_category, pricing_type, is_active, created_at)
     VALUES ($1, $2, $3, 'Bonus Test Chart', $4, 'GRID', TRUE, NOW())
     ON CONFLICT (id) DO NOTHING;`,
    [chartId, tenant.orgId, centerId, milkCategory]
  );
  await tenant.tenantDb.query(
    `INSERT INTO rate_chart_versions (id, rate_chart_id, version_number, effective_from, is_approved, status, approved_by, approved_at, created_at)
     VALUES ($1, $2, 1, '2024-01-01T00:00:00Z', TRUE, 'PUBLISHED', $3, NOW(), NOW());`,
    [versionId, chartId, tenant.adminId]
  );

  const shiftRes = await tenant.tenantDb.query(
    `INSERT INTO collection_shifts (center_id, shift_type, start_time, end_time, grace_period_minutes, is_active)
     VALUES ($1, 'MORNING', '05:00:00'::time, '21:00:00'::time, 30, TRUE)
     ON CONFLICT (center_id, shift_type) DO UPDATE SET is_active = EXCLUDED.is_active
     RETURNING id;`,
    [centerId]
  );
  const shiftId = shiftRes.rows[0].id;

  const intakeSessionId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO collection_sessions (
       id, center_id, customer_id, business_date, shift_id, shift_type,
       selected_milk_category, identification_method, session_state,
       intake_sequence_uuid, started_at, completed_at, operator_id, device_id
     ) VALUES (
       $1, $2, $3, $4, $5, 'MORNING',
       $6, 'SUPERVISOR_MANUAL', 'COMPLETED',
       gen_random_uuid(), NOW(), NOW(), $7, 'KIOSK-TEST-01'
     );`,
    [intakeSessionId, centerId, farmer.customerId, businessDate, shiftId, milkCategory, tenant.operatorId]
  );

  const kioskSessionId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO kiosk_shift_sessions (
       id, session_code, organization_id, center_id, business_date, shift, status, opening_operator_id, device_identifier
     ) VALUES ($1, $2, $3, $4, $5, 'MORNING', 'CLOSED', $6, 'KIOSK-TEST-01');`,
    [kioskSessionId, `SES-${crypto.randomBytes(3).toString('hex').toUpperCase()}`, tenant.orgId, centerId, businessDate, tenant.operatorId]
  );

  const totalAmount = Number((liters * rate).toFixed(2));
  const collId = crypto.randomUUID();
  await tenant.tenantDb.query(
    `INSERT INTO milk_collections (
      id, organization_id, center_id, session_id, kiosk_shift_session_id, customer_id,
      business_date, shift_type, milk_category, net_weight,
      fat_percentage, snf_percentage, applied_rate_per_unit,
      total_amount, rate_chart_version_id,
      client_intake_uuid, idempotency_key, transaction_status, created_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6,
      $7, 'MORNING', $8, $9,
      $10, $11, $12,
      $13, $14,
      $1, $15, $16, $17
    );`,
    [
      collId,
      tenant.orgId,
      centerId,
      intakeSessionId,
      kioskSessionId,
      farmer.customerId,
      businessDate,
      milkCategory,
      liters,
      fat,
      snf,
      rate,
      totalAmount,
      versionId,
      `COLL-${collId}`,
      transactionStatus,
      `${businessDate}T08:00:00.000Z`,
    ]
  );

  return { collId, versionId, totalAmount };
}

describe('Phase 2B (Migration 070): Annual Bonus & Incentives Full Suite', () => {
  describe('1. Deterministic BonusCalculationEngine Unit & Edge Cases', () => {
    const baseCfg = {
      schemeId: '00000000-0000-0000-0000-000000000001',
      schemeCode: 'BON-TEST-01',
      name: 'Unit Engine Test',
      schemeType: 'ANNUAL_BONUS',
      periodType: 'ANNUAL',
      financialYear: '2026-27',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
      centerId: null,
      milkCategoryFilter: 'ALL',
      calculationModel: 'FIXED_AMOUNT',
      fixedAmountPerFarmer: 1000,
      ratePerLiter: 0,
      minAvgFat: null,
      minAvgSnf: null,
      qualityBonusPerLiter: 0,
      bonusPercentage: 0,
      maxBonusPerFarmer: null,
      minCollectionLiters: 100,
      minActiveDays: 2,
      minCollectionCount: 2,
      qualityGateMode: 'COMPONENT_ONLY',
      missingMeasurementPolicy: 'REJECT_IF_REQUIRED',
      cowRatePerLiter: null,
      buffaloRatePerLiter: null,
      cowQualityBonusPerLiter: null,
      buffaloQualityBonusPerLiter: null,
      cowMinAvgFat: null,
      buffaloMinAvgFat: null,
      cowMinAvgSnf: null,
      buffaloMinAvgSnf: null,
      eligibilityRules: [],
    };

    const customer = {
      customerId: '00000000-0000-0000-0000-000000000101',
      farmerCode: 'F-01',
      fullName: 'Unit Farmer',
      centerId: '00000000-0000-0000-0000-000000000201',
      centerName: 'Center Alpha',
      status: 'ACTIVE',
      isDeleted: false,
    };

    it('1.1 FIXED_AMOUNT exact boundary passes, below threshold fails with exclusion reason', () => {
      const exactPass = calculateFarmerBonusAllocation({
        schemeConfig: baseCfg,
        customer,
        collections: [
          { id: 'c1', centerId: customer.centerId, businessDate: '2026-04-01', milkCategory: 'COW', netWeight: 50, fatPercentage: 4.1, snfPercentage: 8.5, totalAmount: 2000, transactionStatus: 'COMPLETED' },
          { id: 'c2', centerId: customer.centerId, businessDate: '2027-03-31', milkCategory: 'COW', netWeight: 50, fatPercentage: 4.3, snfPercentage: 8.5, totalAmount: 2000, transactionStatus: 'COMPLETED' },
          // Reversed pour inside window must be ignored
          { id: 'c3', centerId: customer.centerId, businessDate: '2026-05-01', milkCategory: 'COW', netWeight: 999, fatPercentage: 9.0, snfPercentage: 9.5, totalAmount: 50000, transactionStatus: 'REVERSED' },
        ],
      });
      assert.equal(exactPass.isEligible, true);
      assert.equal(exactPass.eligibleQuantityLiters, 100);
      assert.equal(exactPass.eligibleDays, 2);
      assert.equal(exactPass.collectionCount, 2);
      assert.equal(exactPass.calculatedAmount, 1000);

      const belowLiters = calculateFarmerBonusAllocation({
        schemeConfig: baseCfg,
        customer,
        collections: [
          { id: 'c1', centerId: customer.centerId, businessDate: '2026-04-01', milkCategory: 'COW', netWeight: 49.999, fatPercentage: 4.1, snfPercentage: 8.5, totalAmount: 2000, transactionStatus: 'COMPLETED' },
          { id: 'c2', centerId: customer.centerId, businessDate: '2026-04-02', milkCategory: 'COW', netWeight: 50.0, fatPercentage: 4.3, snfPercentage: 8.5, totalAmount: 2000, transactionStatus: 'COMPLETED' },
        ],
      });
      assert.equal(belowLiters.isEligible, false);
      assert.equal(belowLiters.calculatedAmount, 0);
      assert.match(belowLiters.exclusionReason || '', /minimum.*100/i);
    });

    it('1.2 PER_LITER & HYBRID Cow/Buffalo differentiation, percentage & cap', () => {
      const hybridCfg = {
        ...baseCfg,
        calculationModel: 'HYBRID',
        fixedAmountPerFarmer: 250,
        ratePerLiter: 2,
        cowRatePerLiter: 2.5,
        buffaloRatePerLiter: 4.0,
        qualityBonusPerLiter: 1.0,
        cowQualityBonusPerLiter: 1.0,
        buffaloQualityBonusPerLiter: 1.5,
        cowMinAvgFat: 4.0,
        buffaloMinAvgFat: 6.5,
        bonusPercentage: 5,
        maxBonusPerFarmer: 2000,
        minCollectionLiters: 10,
        minActiveDays: 1,
        minCollectionCount: 1,
        qualityGateMode: 'COMPONENT_ONLY',
      };

      const res = calculateFarmerBonusAllocation({
        schemeConfig: hybridCfg,
        customer,
        collections: [
          { id: 'c1', centerId: customer.centerId, businessDate: '2026-06-01', milkCategory: 'COW', netWeight: 100, fatPercentage: 4.2, snfPercentage: 8.5, totalAmount: 4500 },
          { id: 'c2', centerId: customer.centerId, businessDate: '2026-06-02', milkCategory: 'BUFFALO', netWeight: 200, fatPercentage: 7.0, snfPercentage: 9.0, totalAmount: 13000 },
        ],
      });
      // Fixed: 250; Volume: 100*2.5 + 200*4.0 = 250 + 800 = 1050;
      // Quality: cow avg 4.2 >= 4.0 (100*1 = 100) + buff avg 7.0 >= 6.5 (200*1.5 = 300) = 400;
      // Percentage: 5% of (4500+13000=17500) = 875;
      // Uncapped sum: 250 + 1050 + 400 + 875 = 2575 -> capped at 2000!
      assert.equal(res.isEligible, true);
      assert.equal(res.fixedComponent, 250);
      assert.equal(res.volumeComponent, 1050);
      assert.equal(res.qualityComponent, 400);
      assert.equal(res.percentageComponent, 875);
      assert.equal(res.calculatedAmount, 2000);
    });

    it('1.3 Missing or invalid FAT/SNF is NEVER silently substituted with 0', () => {
      const qualCfg = {
        ...baseCfg,
        calculationModel: 'QUALITY_BASED',
        fixedAmountPerFarmer: 0,
        ratePerLiter: 0,
        qualityBonusPerLiter: 2.0,
        minAvgFat: 4.0,
        minAvgSnf: 8.4,
        minCollectionLiters: 10,
        minActiveDays: 1,
        minCollectionCount: 1,
        qualityGateMode: 'FULL_SCHEME_GATE',
        missingMeasurementPolicy: 'REJECT_IF_REQUIRED',
      };

      // Collection with null FAT must NOT average as 0, and must trigger missing FAT rejection
      const missingFatRes = calculateFarmerBonusAllocation({
        schemeConfig: qualCfg,
        customer,
        collections: [
          { id: 'm1', centerId: customer.centerId, businessDate: '2026-06-01', milkCategory: 'COW', netWeight: 50, fatPercentage: 4.5, snfPercentage: 8.6, totalAmount: 2000 },
          { id: 'm2', centerId: customer.centerId, businessDate: '2026-06-02', milkCategory: 'COW', netWeight: 50, fatPercentage: null, snfPercentage: 8.6, totalAmount: 2000 },
        ],
      });
      assert.equal(missingFatRes.missingFatCount, 1);
      assert.equal(missingFatRes.isEligible, false);
      assert.equal(missingFatRes.calculatedAmount, 0);
      assert.match(missingFatRes.exclusionReason || '', /missing/i);

      // Invalid out-of-range SNF (e.g. 25.0 > 16.0 or negative weight)
      const invalidRes = calculateFarmerBonusAllocation({
        schemeConfig: { ...qualCfg, missingMeasurementPolicy: 'REQUIRE_ALL_MEASUREMENTS' },
        customer,
        collections: [
          { id: 'i1', centerId: customer.centerId, businessDate: '2026-06-01', milkCategory: 'COW', netWeight: 50, fatPercentage: 4.5, snfPercentage: 25.0, totalAmount: 2000 },
        ],
      });
      assert.equal(invalidRes.invalidMeasurementCount, 1);
      assert.equal(invalidRes.isEligible, false);
      assert.equal(invalidRes.calculatedAmount, 0);
    });

    it('1.4 Reproduces exact historical result from immutable snapshot even after config/rate shifts', () => {
      const hybridCfg = {
        ...baseCfg,
        calculationModel: 'PER_LITER',
        fixedAmountPerFarmer: 0,
        ratePerLiter: 3.33,
        minCollectionLiters: 10,
        minActiveDays: 1,
        minCollectionCount: 1,
      };
      const cols = [
        { id: 'r1', centerId: customer.centerId, businessDate: '2026-06-01', milkCategory: 'COW', netWeight: 33.335, fatPercentage: 4.2, snfPercentage: 8.5, totalAmount: 1500 },
      ];
      const out = calculateFarmerBonusAllocation({ schemeConfig: hybridCfg, customer, collections: cols });
      const verified = reproduceCalculationFromSnapshot({
        schemeConfigSnapshot: hybridCfg,
        customerSnapshot: customer,
        collectionsSnapshot: out.collectionsSnapshot,
        storedCalculatedAmount: out.calculatedAmount,
        storedIsEligible: out.isEligible,
        storedSnapshotHash: out.snapshotHash,
      });
      assert.equal(verified.matchesStoredAmount, true);
      assert.equal(verified.matchesStoredEligibility, true);
      assert.equal(verified.matchesSnapshotHash, true);

      const tampered = reproduceCalculationFromSnapshot({
        schemeConfigSnapshot: { ...hybridCfg, ratePerLiter: 9.99 },
        customerSnapshot: customer,
        collectionsSnapshot: out.collectionsSnapshot,
        storedCalculatedAmount: out.calculatedAmount,
        storedIsEligible: out.isEligible,
        storedSnapshotHash: out.snapshotHash,
      });
      assert.equal(tampered.matchesSnapshotHash, false);
    });
  });

  describe('2. End-to-End DB, Workflow, Maker-Checker, Ledger Posting, Reversals & Period Closure', () => {
    let tenant;
    let otherTenant;
    let soloTenant;
    let accountant;
    let admin2;
    let centerManagerA;
    let farmerA1;
    let farmerA2MissingFat;
    let farmerB1Buffalo;
    let periodId;
    let schemeId;

    before(async () => {
      tenant = await seedIsolatedDairyTenant({ dairyName: 'Sahyadri Bonus Test Dairy', adminRole: 'PRIMARY_DAIRY_ADMIN' });
      otherTenant = await seedIsolatedDairyTenant({ dairyName: 'Rival Isolation Dairy' });
      soloTenant = await seedIsolatedDairyTenant({ dairyName: 'Solo Owner Dairy', adminRole: 'DAIRY_OWNER' });

      accountant = await seedStaffUser(tenant, 'ACCOUNTANT', 'Meena Accountant');
      admin2 = await seedStaffUser(tenant, 'DAIRY_ADMIN', 'Vikram Checker Admin');
      centerManagerA = await seedStaffUser(tenant, 'CENTER_MANAGER', 'Suresh CenterA Mgr', tenant.centerAId);

      farmerA1 = await seedApprovedFarmer(tenant, {
        farmerCode: 'B-101',
        fullName: 'Ramesh Shinde',
        centerId: tenant.centerAId,
        milkCategory: 'COW',
      });
      farmerA2MissingFat = await seedApprovedFarmer(tenant, {
        farmerCode: 'B-102',
        fullName: 'kavita MissingFat',
        centerId: tenant.centerAId,
        milkCategory: 'COW',
      });
      farmerB1Buffalo = await seedApprovedFarmer(tenant, {
        farmerCode: 'B-201',
        fullName: 'Prakash Buffalo',
        centerId: tenant.centerBId,
        milkCategory: 'BUFFALO',
      });

      // Farmer A1: 2 days, 120L COW milk, FAT 4.4, SNF 8.6 -> Rs 6000
      await seedMilkCollection(tenant, farmerA1, { centerId: tenant.centerAId, milkCategory: 'COW', liters: 70, fat: 4.4, snf: 8.6, rate: 50, businessDate: '2026-06-10' });
      await seedMilkCollection(tenant, farmerA1, { centerId: tenant.centerAId, milkCategory: 'COW', liters: 50, fat: 4.4, snf: 8.6, rate: 50, businessDate: '2026-06-12' });
      // Farmer A2: 1 pour with missing SNF (NULL in Fat-only / incomplete measurement scenario)
      await seedMilkCollection(tenant, farmerA2MissingFat, { centerId: tenant.centerAId, milkCategory: 'COW', liters: 60, fat: 4.4, snf: null, rate: 45, businessDate: '2026-06-11' });
      // Farmer B1: Center B, 2 days, 100L BUFFALO milk, FAT 7.2, SNF 9.1 -> Rs 7000
      await seedMilkCollection(tenant, farmerB1Buffalo, { centerId: tenant.centerBId, milkCategory: 'BUFFALO', liters: 50, fat: 7.2, snf: 9.1, rate: 70, businessDate: '2026-06-10' });
      await seedMilkCollection(tenant, farmerB1Buffalo, { centerId: tenant.centerBId, milkCategory: 'BUFFALO', liters: 50, fat: 7.2, snf: 9.1, rate: 70, businessDate: '2026-06-14' });
    });

    it('2.1 Blocks SUPER_ADMIN, PLATFORM_OPERATOR & enforces Center Isolation', async () => {
      for (const platRole of ['SUPER_ADMIN', 'PLATFORM_OPERATOR']) {
        const platUserId = crypto.randomUUID();
        const platPhone = `+9199${Math.floor(10000000 + Math.random() * 89999999)}`;
        await tenant.controlDb.query(
          `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
           VALUES ($1, NULL, $2, $3, $4, $5, $6, $6, 'ACTIVE', NOW(), NOW());`,
          [platUserId, `plat-${platRole.toLowerCase()}`, `Platform ${platRole}`, `${platRole.toLowerCase()}@dfarm.local`, platPhone, platRole]
        );
        const platToken = tokenService.signToken({
          userId: platUserId,
          role: platRole,
          actorType: 'STAFF',
          fullName: `Platform ${platRole}`,
          phoneNumber: platPhone,
        });
        const platGet = await api
          .get('/api/v1/bonus/schemes')
          .set('Authorization', `Bearer ${platToken}`)
          .set('x-dairy-tenant-id', tenant.orgId);
        assert.equal(platGet.status, 403);
      }

      // Center A manager cannot create a scheme scoped to Center B
      const crossCenterRes = await api
        .post('/api/v1/bonus/schemes')
        .set('Authorization', `Bearer ${centerManagerA.token}`)
        .send({
          name: 'Center B Hack Attempt',
          centerId: tenant.centerBId,
          financialYear: '2026-27',
          startDate: '2026-04-01',
          endDate: '2027-03-31',
          milkCategoryFilter: 'ALL',
          calculationModel: 'FIXED_AMOUNT',
          fixedAmountPerFarmer: 100,
          autoCalculate: false,
        });
      assert.equal(crossCenterRes.status, 403);
    });

    it('2.2 Creates period & draft scheme, calculates Cow/Buffalo/MissingFAT, allows manual override & maker-checker lifecycle', async () => {
      // Create Bonus Period
      const perRes = await api
        .post('/api/v1/bonus/periods')
        .set('Authorization', `Bearer ${accountant.token}`)
        .send({
          periodCode: 'FY2627-BON',
          name: 'FY 2026-27 Annual Cycle',
          periodType: 'ANNUAL',
          financialYear: '2026-27',
          startDate: '2026-04-01',
          endDate: '2027-03-31',
        });
      assert.equal(perRes.status, 201, JSON.stringify(perRes.body));
      periodId = perRes.body.data.id;

      // Create DRAFT scheme (autoCalculate: false)
      const createRes = await api
        .post('/api/v1/bonus/schemes')
        .set('Authorization', `Bearer ${accountant.token}`)
        .send({
          periodId,
          name: 'Annual Quality & Hybrid Incentive 2026-27',
          schemeType: 'ANNUAL_BONUS',
          periodType: 'ANNUAL',
          financialYear: '2026-27',
          startDate: '2026-04-01',
          endDate: '2027-03-31',
          milkCategoryFilter: 'ALL',
          calculationModel: 'HYBRID',
          ledgerTransactionType: 'CUSTOMER_INCENTIVE_CREDIT',
          fixedAmountPerFarmer: 100,
          ratePerLiter: 2,
          cowRatePerLiter: 2,
          buffaloRatePerLiter: 3,
          minAvgFat: 4.0,
          minAvgSnf: 8.5,
          qualityBonusPerLiter: 1,
          minCollectionLiters: 50,
          minActiveDays: 1,
          minCollectionCount: 1,
          qualityGateMode: 'FULL_SCHEME_GATE',
          missingMeasurementPolicy: 'REJECT_IF_REQUIRED',
          autoCalculate: false,
          idempotencyKey: 'create-hybrid-2026-27',
        });
      assert.equal(createRes.status, 201, JSON.stringify(createRes.body));
      schemeId = createRes.body.data.scheme.id;
      assert.equal(createRes.body.data.scheme.status, 'DRAFT');

      // Update draft scheme before calculating
      const updRes = await api
        .put(`/api/v1/bonus/schemes/${schemeId}`)
        .set('Authorization', `Bearer ${accountant.token}`)
        .send({
          description: 'Updated description before calculation',
          recalculate: false,
        });
      assert.equal(updRes.status, 200, JSON.stringify(updRes.body));
      assert.equal(updRes.body.data.scheme.status, 'DRAFT');

      // Calculate preview -> transitions DRAFT -> CALCULATED
      const calcRes = await api
        .post(`/api/v1/bonus/schemes/${schemeId}/calculate`)
        .set('Authorization', `Bearer ${accountant.token}`);
      assert.equal(calcRes.status, 200, JSON.stringify(calcRes.body));
      assert.equal(calcRes.body.data.scheme.status, 'CALCULATED');

      const allocA1 = calcRes.body.data.allocations.find((a) => a.customerId === farmerA1.customerId);
      const allocA2 = calcRes.body.data.allocations.find((a) => a.customerId === farmerA2MissingFat.customerId);
      const allocB1 = calcRes.body.data.allocations.find((a) => a.customerId === farmerB1Buffalo.customerId);

      // Farmer A1: Fixed 100 + Volume (120*2=240) + Quality (120*1=120) = 460
      assert.equal(allocA1.isEligible, true);
      assert.equal(allocA1.finalBonusAmount, 460);
      // Farmer A2 missing SNF -> Ineligible
      assert.equal(allocA2.isEligible, false);
      assert.equal(allocA2.finalBonusAmount, 0);
      assert.ok((allocA2.missingFatCount + allocA2.missingSnfCount) >= 1);
      assert.match(allocA2.ineligibilityReason || '', /missing/i);
      // Farmer B1 Buffalo: Fixed 100 + Volume (100*3=300) + Quality (100*1=100) = 500
      assert.equal(allocB1.isEligible, true);
      assert.equal(allocB1.finalBonusAmount, 500);

      // Recalculate again -> UPSERT preserves single allocation row per farmer without FK error
      const recalcRes = await api
        .post(`/api/v1/bonus/schemes/${schemeId}/recalculate`)
        .set('Authorization', `Bearer ${accountant.token}`);
      assert.equal(recalcRes.status, 200, JSON.stringify(recalcRes.body));
      assert.equal(recalcRes.body.data.allocations.length, 3);

      // Farmer cannot view unapproved allocation (/my)
      const farmerPreView = await api
        .get(`/api/v1/bonus/my/${allocA1.id}`)
        .set('Authorization', `Bearer ${farmerA1.customerToken}`);
      assert.equal(farmerPreView.status, 403);

      // Adjustment requires explicit reason >= 5 chars
      const shortAdj = await api
        .put(`/api/v1/bonus/schemes/${schemeId}/allocations/${allocA1.id}`)
        .set('Authorization', `Bearer ${accountant.token}`)
        .send({ adjustedAmount: 40, reason: 'ok' });
      assert.equal(shortAdj.status, 400);

      const goodAdj = await api
        .put(`/api/v1/bonus/schemes/${schemeId}/allocations/${allocA1.id}`)
        .set('Authorization', `Bearer ${accountant.token}`)
        .send({ adjustedAmount: 40, reason: 'Loyalty milk supply bonus adjustment' });
      assert.equal(goodAdj.status, 200, JSON.stringify(goodAdj.body));
      const updatedA1 = goodAdj.body.data.allocations.find((a) => a.id === allocA1.id);
      assert.equal(updatedA1.finalBonusAmount, 500);

      // Direct jump CALCULATED -> APPROVED must fail (must go through REVIEWED)
      const jumpApprove = await api
        .post(`/api/v1/bonus/schemes/${schemeId}/approve`)
        .set('Authorization', `Bearer ${admin2.token}`)
        .send({});
      assert.equal(jumpApprove.status, 409);

      // Admin1 (tenant.adminToken) reviews preview
      const revRes = await api
        .post(`/api/v1/bonus/schemes/${schemeId}/review`)
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({ reviewNotes: 'Verified farmer totals and COW/BUFFALO slabs' });
      assert.equal(revRes.status, 200, JSON.stringify(revRes.body));
      assert.equal(revRes.body.data.scheme.status, 'REVIEWED');

      // Accountant cannot approve (lacks bonus:approve permission -> 403)
      const accApprove = await api
        .post(`/api/v1/bonus/schemes/${schemeId}/approve`)
        .set('Authorization', `Bearer ${accountant.token}`)
        .send({});
      assert.equal(accApprove.status, 403);

      // Maker-Checker: Admin1 who reviewed CANNOT self-approve since Admin2 exists -> 403 even with reason!
      const selfApprove = await api
        .post(`/api/v1/bonus/schemes/${schemeId}/approve`)
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({ makerCheckerOverrideReason: 'Trying to self-approve with second admin present' });
      assert.equal(selfApprove.status, 403);

      // Independent Checker Admin2 approves!
      const appRes = await api
        .post(`/api/v1/bonus/schemes/${schemeId}/approve`)
        .set('Authorization', `Bearer ${admin2.token}`)
        .send({ approvalNotes: 'Approved after independent check' });
      assert.equal(appRes.status, 200, JSON.stringify(appRes.body));
      assert.equal(appRes.body.data.scheme.status, 'APPROVED');

      // Period cannot be closed while approved scheme is not yet POSTED
      const earlyClose = await api
        .post(`/api/v1/bonus/periods/${periodId}/close`)
        .set('Authorization', `Bearer ${admin2.token}`)
        .send({ closureNotes: 'Try closing early' });
      assert.equal(earlyClose.status, 409);

      // Post to customer ledger with idempotency key
      const postRes = await api
        .post(`/api/v1/bonus/schemes/${schemeId}/post`)
        .set('Authorization', `Bearer ${accountant.token}`)
        .send({ idempotencyKey: 'post-hybrid-2026-27-01' });
      assert.equal(postRes.status, 200, JSON.stringify(postRes.body));
      assert.equal(postRes.body.data.scheme.status, 'POSTED');
      assert.equal(postRes.body.data.scheme.totalPostedAmount, 1000); // 500 + 500

      // Idempotent replay with same key & duplicate post attempt with new key never double-credits!
      const replayRes = await api
        .post(`/api/v1/bonus/schemes/${schemeId}/post`)
        .set('Authorization', `Bearer ${accountant.token}`)
        .send({ idempotencyKey: 'post-hybrid-2026-27-01' });
      assert.equal(replayRes.status, 200);

      const doublePostAttempt = await api
        .post(`/api/v1/bonus/schemes/${schemeId}/post`)
        .set('Authorization', `Bearer ${accountant.token}`)
        .send({ idempotencyKey: 'post-hybrid-2026-27-DIFFERENT' });
      assert.equal(doublePostAttempt.status, 409);

      // Verify exact customer ledger balances (A1 = 500.00, B1 = 500.00) & balanced double-entry entries
      const balA1 = await tenant.tenantDb.query(
        `SELECT current_balance FROM customer_ledger_accounts WHERE customer_id = $1;`,
        [farmerA1.customerId]
      );
      assert.equal(Number(balA1.rows[0].current_balance), 500);

      const doubleEntryChk = await tenant.tenantDb.query(
        `SELECT le.entry_type, SUM(le.amount)::numeric(12,2) AS tot
         FROM ledger_entries le
         JOIN ledger_transactions lt ON lt.id = le.transaction_id
         WHERE lt.reference_id = $1 AND lt.transaction_type = 'CUSTOMER_INCENTIVE_CREDIT'
         GROUP BY le.entry_type;`,
        [schemeId]
      );
      const debSum = doubleEntryChk.rows.find((r) => r.entry_type === 'DEBIT')?.tot;
      const credSum = doubleEntryChk.rows.find((r) => r.entry_type === 'CREDIT')?.tot;
      assert.equal(Number(debSum), 1000);
      assert.equal(Number(credSum), 1000);
    });

    it('2.3 Historical Reproducibility holds after mutating farmer profile, center & rate chart', async () => {
      const detail = await api
        .get(`/api/v1/bonus/schemes/${schemeId}`)
        .set('Authorization', `Bearer ${accountant.token}`);
      const allocA1 = detail.body.data.allocations.find((a) => a.customerId === farmerA1.customerId);

      // Mutate current customer profile & center
      await tenant.tenantDb.query(
        `UPDATE customers SET full_name = 'MUTATED CURRENT NAME', farmer_code = 'MUT-999', primary_center_id = $1 WHERE id = $2;`,
        [tenant.centerBId, farmerA1.customerId]
      );

      const repro = await api
        .get(`/api/v1/bonus/schemes/${schemeId}/allocations/${allocA1.id}/reproduce`)
        .set('Authorization', `Bearer ${accountant.token}`);
      assert.equal(repro.status, 200, JSON.stringify(repro.body));
      assert.equal(repro.body.data.verification.matchesStoredAmount, true);
      assert.equal(repro.body.data.verification.matchesStoredEligibility, true);
      assert.equal(repro.body.data.verification.matchesSnapshotHash, true);
      assert.equal(repro.body.data.snapshot.customerSnapshot.fullName, 'Ramesh Shinde');
      assert.equal(repro.body.data.snapshot.customerSnapshot.farmerCode, 'B-101');
    });

    it('2.4 Farmer Statement Privacy, Center/Tenant Isolation & PDF Export', async () => {
      const f1List = await api
        .get('/api/v1/bonus/my')
        .set('Authorization', `Bearer ${farmerA1.customerToken}`);
      assert.equal(f1List.status, 200);
      const myAlloc = f1List.body.data.find((x) => x.schemeId === schemeId);
      assert.ok(myAlloc);
      assert.equal(myAlloc.finalBonusAmount, 500);
      assert.match(myAlloc.explanationText, /Credited ₹500\.00 across 120\.00 L/);

      // PDF statement returns %PDF binary
      const pdfRes = await api
        .get(`/api/v1/bonus/my/${myAlloc.id}/pdf`)
        .set('Authorization', `Bearer ${farmerA1.customerToken}`);
      assert.equal(pdfRes.status, 200);
      assert.match(String(pdfRes.headers['content-type']), /application\/pdf/);
      const pdfText = Buffer.isBuffer(pdfRes.body) ? pdfRes.body.toString('latin1') : String(pdfRes.text || '');
      assert.ok(pdfText.startsWith('%PDF-'));

      // Farmer B1 cannot view Farmer A1's allocation -> 403
      const snoopRes = await api
        .get(`/api/v1/bonus/my/${myAlloc.id}`)
        .set('Authorization', `Bearer ${farmerB1Buffalo.customerToken}`);
      assert.equal(snoopRes.status, 403);

      // Farmer cannot inspect admin /schemes route -> 403
      const staffOnlyRes = await api
        .get(`/api/v1/bonus/schemes/${schemeId}`)
        .set('Authorization', `Bearer ${farmerA1.customerToken}`);
      assert.equal(staffOnlyRes.status, 403);

      // Rival tenant cannot inspect our scheme -> 403/404
      const rivalRes = await api
        .get(`/api/v1/bonus/schemes/${schemeId}`)
        .set('Authorization', `Bearer ${otherTenant.adminToken}`);
      assert.ok(rivalRes.status === 403 || rivalRes.status === 404);
    });

    it('2.5 Allocation Reversal, Reports Reconciliation, Posting Failures + Retry & Period Closure', async () => {
      const detail = await api
        .get(`/api/v1/bonus/schemes/${schemeId}`)
        .set('Authorization', `Bearer ${accountant.token}`);
      const allocB1 = detail.body.data.allocations.find((a) => a.customerId === farmerB1Buffalo.customerId);

      // Reverse ONLY Farmer B1's posted bonus allocation
      const revAllocRes = await api
        .post(`/api/v1/bonus/schemes/${schemeId}/allocations/${allocB1.id}/reverse`)
        .set('Authorization', `Bearer ${admin2.token}`)
        .send({ reason: 'Audit correction for Center B sample' });
      assert.equal(revAllocRes.status, 200, JSON.stringify(revAllocRes.body));

      const balB1 = await tenant.tenantDb.query(
        `SELECT current_balance FROM customer_ledger_accounts WHERE customer_id = $1;`,
        [farmerB1Buffalo.customerId]
      );
      assert.equal(Number(balB1.rows[0].current_balance), 0);

      // Bonus Report & P&L verify net posted = 500 (A1) & reversed = 500 (B1)
      const repRes = await api
        .get('/api/v1/reports/bonus?financialYear=2026-27')
        .set('Authorization', `Bearer ${accountant.token}`);
      assert.equal(repRes.status, 200, JSON.stringify(repRes.body));
      assert.equal(repRes.body.data.summary.totalPosted, 500);
      assert.equal(repRes.body.data.summary.totalReversed, 500);

      const csvRes = await api
        .get('/api/v1/reports/bonus?format=csv')
        .set('Authorization', `Bearer ${accountant.token}`);
      assert.equal(csvRes.status, 200);
      assert.match(String(csvRes.headers['content-type']), /text\/csv/);

      // P&L uses un-reversed POSTED allocations (500.00)
      const pnlRes = await api
        .get('/api/v1/reports/pnl')
        .set('Authorization', `Bearer ${accountant.token}`);
      assert.equal(pnlRes.status, 200);
      assert.equal(pnlRes.body.data.bonusExpense, 500);

      // Test Failure Capture & retryFailedOnly with ANNUAL_BONUS_CREDIT ledger type
      const failSchemeCreate = await api
        .post('/api/v1/bonus/schemes')
        .set('Authorization', `Bearer ${accountant.token}`)
        .send({
          periodId,
          centerId: tenant.centerAId,
          name: 'Retryable Annual Bonus Credit Scheme',
          financialYear: '2026-27',
          startDate: '2026-06-01',
          endDate: '2026-06-30',
          milkCategoryFilter: 'COW',
          calculationModel: 'FIXED_AMOUNT',
          ledgerTransactionType: 'ANNUAL_BONUS_CREDIT',
          fixedAmountPerFarmer: 250,
          minCollectionLiters: 100,
          minActiveDays: 1,
          minCollectionCount: 1,
          autoCalculate: true,
        });
      assert.equal(failSchemeCreate.status, 201, JSON.stringify(failSchemeCreate.body));
      const failSchemeId = failSchemeCreate.body.data.scheme.id;

      await api.post(`/api/v1/bonus/schemes/${failSchemeId}/review`).set('Authorization', `Bearer ${tenant.adminToken}`).send({});
      await api.post(`/api/v1/bonus/schemes/${failSchemeId}/approve`).set('Authorization', `Bearer ${admin2.token}`).send({});

      // Temporarily remove Farmer A1's ledger account to simulate a per-allocation posting failure
      const savedAcct = await tenant.tenantDb.query(
        `SELECT * FROM customer_ledger_accounts WHERE customer_id = $1;`,
        [farmerA1.customerId]
      );
      await tenant.tenantDb.query(`DELETE FROM customer_ledger_accounts WHERE customer_id = $1;`, [farmerA1.customerId]);

      const partialPost = await api
        .post(`/api/v1/bonus/schemes/${failSchemeId}/post`)
        .set('Authorization', `Bearer ${accountant.token}`)
        .send({});
      assert.equal(partialPost.status, 200);
      assert.equal(partialPost.body.data.scheme.status, 'APPROVED'); // Remains APPROVED until failure is resolved!
      assert.equal(partialPost.body.data.scheme.failedAllocationsCount, 1);

      const failList = await api
        .get(`/api/v1/bonus/schemes/${failSchemeId}/failures`)
        .set('Authorization', `Bearer ${accountant.token}`);
      assert.equal(failList.status, 200);
      assert.equal(failList.body.data.length, 1);
      assert.equal(failList.body.data[0].resolvedAt, null);

      // Restore customer_ledger_accounts and retry
      const old = savedAcct.rows[0];
      await tenant.tenantDb.query(
        `INSERT INTO customer_ledger_accounts (id, organization_id, customer_id, current_balance, updated_at)
         VALUES ($1, $2, $3, $4, NOW());`,
        [old.id, old.organization_id, old.customer_id, old.current_balance]
      );
      const retryPost = await api
        .post(`/api/v1/bonus/schemes/${failSchemeId}/post`)
        .set('Authorization', `Bearer ${accountant.token}`)
        .send({ retryFailedOnly: true });
      assert.equal(retryPost.status, 200, JSON.stringify(retryPost.body));
      assert.equal(retryPost.body.data.scheme.status, 'POSTED');
      assert.equal(retryPost.body.data.scheme.failedAllocationsCount, 0);

      // Now all schemes in periodId are POSTED -> Period Closure succeeds
      const closeRes = await api
        .post(`/api/v1/bonus/periods/${periodId}/close`)
        .set('Authorization', `Bearer ${admin2.token}`)
        .send({ closureNotes: 'All 2026-27 bonuses settled' });
      assert.equal(closeRes.status, 200, JSON.stringify(closeRes.body));
      assert.equal(closeRes.body.data.status, 'CLOSED');

      // Closed period blocks creating a new scheme or reversing settled scheme inside it
      const blockedNew = await api
        .post('/api/v1/bonus/schemes')
        .set('Authorization', `Bearer ${accountant.token}`)
        .send({
          periodId,
          name: 'Blocked Closed Period Scheme',
          financialYear: '2026-27',
          startDate: '2026-06-01',
          endDate: '2026-06-30',
          milkCategoryFilter: 'ALL',
          calculationModel: 'FIXED_AMOUNT',
          fixedAmountPerFarmer: 50,
        });
      assert.equal(blockedNew.status, 409);

      // Plain DAIRY_ADMIN cannot reopen (owner only), PRIMARY_DAIRY_ADMIN can
      const denyReopen = await api
        .post(`/api/v1/bonus/periods/${periodId}/reopen`)
        .set('Authorization', `Bearer ${admin2.token}`)
        .send({ reason: 'Non-owner reopen attempt' });
      assert.equal(denyReopen.status, 403);

      const reopenRes = await api
        .post(`/api/v1/bonus/periods/${periodId}/reopen`)
        .set('Authorization', `Bearer ${tenant.adminToken}`)
        .send({ reason: 'Audit committee requested supplemental cycle' });
      assert.equal(reopenRes.status, 200);
      assert.equal(reopenRes.body.data.status, 'OPEN');
    });

    it('2.6 Reject, Cancel, Versioning & Solo-Owner Override Reason', async () => {
      const soloFarmer = await seedApprovedFarmer(soloTenant, {
        farmerCode: 'SO-1',
        fullName: 'Solo Farmer',
        milkCategory: 'COW',
      });
      await seedMilkCollection(soloTenant, soloFarmer, { liters: 100, fat: 4.5, snf: 8.6, rate: 50, businessDate: '2026-07-01' });

      const sCreate = await api
        .post('/api/v1/bonus/schemes')
        .set('Authorization', `Bearer ${soloTenant.adminToken}`)
        .send({
          name: 'Solo Owner Fixed Bonus',
          financialYear: '2026-27',
          startDate: '2026-04-01',
          endDate: '2027-03-31',
          milkCategoryFilter: 'ALL',
          calculationModel: 'FIXED_AMOUNT',
          fixedAmountPerFarmer: 300,
          minCollectionLiters: 50,
          minActiveDays: 1,
          minCollectionCount: 1,
        });
      assert.equal(sCreate.status, 201);
      const sId = sCreate.body.data.scheme.id;

      await api.post(`/api/v1/bonus/schemes/${sId}/review`).set('Authorization', `Bearer ${soloTenant.adminToken}`).send({});

      // Solo owner self-approval WITHOUT override reason must fail 400
      const noReason = await api
        .post(`/api/v1/bonus/schemes/${sId}/approve`)
        .set('Authorization', `Bearer ${soloTenant.adminToken}`)
        .send({});
      assert.equal(noReason.status, 400);

      // Solo owner self-approval WITH explicit override reason >= 5 chars succeeds
      const withReason = await api
        .post(`/api/v1/bonus/schemes/${sId}/approve`)
        .set('Authorization', `Bearer ${soloTenant.adminToken}`)
        .send({ makerCheckerOverrideReason: 'Single owner dairy authorized seasonal bonus' });
      assert.equal(withReason.status, 200, JSON.stringify(withReason.body));
      assert.equal(withReason.body.data.scheme.status, 'APPROVED');

      // New Version from APPROVED scheme creates V2 DRAFT, test Reject & Cancel
      const v2Res = await api
        .post(`/api/v1/bonus/schemes/${sId}/version`)
        .set('Authorization', `Bearer ${soloTenant.adminToken}`);
      assert.equal(v2Res.status, 201, JSON.stringify(v2Res.body));
      const v2Id = v2Res.body.data.scheme.id;
      assert.equal(v2Res.body.data.scheme.version, 2);

      await api.post(`/api/v1/bonus/schemes/${v2Id}/calculate`).set('Authorization', `Bearer ${soloTenant.adminToken}`);
      await api.post(`/api/v1/bonus/schemes/${v2Id}/review`).set('Authorization', `Bearer ${soloTenant.adminToken}`).send({});

      const rejRes = await api
        .post(`/api/v1/bonus/schemes/${v2Id}/reject`)
        .set('Authorization', `Bearer ${soloTenant.adminToken}`)
        .send({ reason: 'Slab needs upward revision' });
      assert.equal(rejRes.status, 200);
      assert.equal(rejRes.body.data.scheme.status, 'REJECTED');

      const cancelRes = await api
        .post(`/api/v1/bonus/schemes/${v2Id}/cancel`)
        .set('Authorization', `Bearer ${soloTenant.adminToken}`)
        .send({ reason: 'Superseded by finalized V1 payout' });
      assert.equal(cancelRes.status, 200);
      assert.equal(cancelRes.body.data.scheme.status, 'CANCELLED');
    });
  });
});
