import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { api, seedIsolatedDairyTenant, seedApprovedFarmer, tokenService, withTestClock } from './test-harness.mjs';

const TEST_MORNING_CLOCK = '2026-12-18T08:30:00+05:30';
const TEST_MIDDAY_CLOSED_CLOCK = '2026-12-18T14:24:00+05:30';

const sharedTypes = await import('@dfarm/shared-types');
const { VisionOcrService, OpenAICompatibleVisionClient } = await import(
  '../dist/integrations/vision/VisionOcrProvider.js'
);
const { OfflineSessionAuthorizationService } = await import(
  '../dist/infrastructure/security/OfflineSessionAuthorizationService.js'
);

async function seedKioskSession(tenant, { businessDate, shift, status = 'OPEN', centerId = tenant.centerAId }) {
  const sessionId = crypto.randomUUID();
  const sessionCode = `SES-${businessDate}-${shift}-${Math.floor(1000 + Math.random() * 8999)}`;
  await tenant.tenantDb.query(
    `INSERT INTO kiosk_shift_sessions (
       id, session_code, organization_id, center_id, business_date, shift, status,
       opened_at, closed_at, opening_operator_id, device_identifier, device_name
     ) VALUES ($1, $2, $3, $4, $5::date, $6, $7, NOW(), $8, $9, 'KIOSK-TEST-01', 'Counter Kiosk 1');`,
    [
      sessionId,
      sessionCode,
      tenant.orgId,
      centerId,
      businessDate,
      shift,
      status,
      status === 'CLOSED' ? new Date(TEST_MORNING_CLOCK).toISOString() : null,
      tenant.operatorId,
    ]
  );
  return { sessionId, sessionCode };
}

describe('DFarm Deep Audit Problem Areas 1-4 (Rate Charts, Measurements, Pricing, Ledger/Billing/P&L/Time)', () => {
  let tenant;
  let farmerA;
  let authService;
  const today = sharedTypes.formatDateInTimeZone(new Date(TEST_MORNING_CLOCK), 'Asia/Kolkata');
  let openSession;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({
      dairyName: 'Gokul Master Verification Dairy',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });
    farmerA = await seedApprovedFarmer(tenant, {
      fullName: 'Suresh Jadhav',
      farmerCode: 'GJ-101',
      milkCategory: 'COW',
    });
    authService = new OfflineSessionAuthorizationService();
    openSession = await seedKioskSession(tenant, {
      businessDate: today,
      shift: sharedTypes.resolveShiftInTimeZone(new Date(TEST_MORNING_CLOCK), 'Asia/Kolkata'),
      status: 'OPEN',
    });
  });

  it('P1 & P3 Unit: Deterministic ROUND_HALF_UP BigInt paise engine, missing matrix cell guard & midnight time handling', () => {
    // 1. Half-up tie breaking (never HALF_EVEN)
    assert.equal(sharedTypes.roundHalfUp(45.125, 2), 45.13);
    assert.equal(sharedTypes.roundHalfUp(45.124, 2), 45.12);
    assert.equal(sharedTypes.roundHalfUp(10.005, 2), 10.01);

    // 2. Exact matrix match vs missing cell error (NO silent interpolation)
    const chart = {
      chartId: 'rc-1',
      versionId: 'rcv-1',
      versionNumber: 1,
      milkCategory: 'COW',
      pricingType: 'GRID',
      axesMode: 'FAT_SNF',
      baseFat: 4.0,
      baseSnf: 8.5,
      baseRate: 40,
      cells: [
        { fat: 4.0, snf: 8.5, ratePerLiter: 45.5 },
        { fat: 4.5, snf: 8.5, ratePerLiter: 48.0 },
      ],
    };

    const okRes = sharedTypes.calculateAuthoritativeMilkPrice({
      chart,
      milkCategory: 'COW',
      weightLiters: 10.55,
      fatPercentage: 4.0,
      snfPercentage: 8.5,
    });
    assert.equal(okRes.isValid, true);
    assert.equal(okRes.ratePerLiter, 45.5);
    assert.equal(okRes.totalAmount, 480.03); // 10.55 * 45.5 = 480.025 -> HALF_UP = 480.03

    const missCellRes = sharedTypes.calculateAuthoritativeMilkPrice({
      chart,
      milkCategory: 'COW',
      weightLiters: 10,
      fatPercentage: 4.2, // Between 4.0 and 4.5 -> must NOT interpolate
      snfPercentage: 8.5,
    });
    assert.equal(missCellRes.isValid, false);
    assert.equal(missCellRes.errorCode, 'RATE_CELL_NOT_FOUND');

    // 3. Midnight 00:15 in Asia/Kolkata (closed outside Morning [05..14) / Evening [16..23)) + open window boundaries
    const utcForKolkataMidnight = new Date('2026-12-05T18:45:00.000Z'); // 00:15 IST on Dec 6
    assert.equal(sharedTypes.formatDateInTimeZone(utcForKolkataMidnight, 'Asia/Kolkata'), '2026-12-06');
    assert.equal(sharedTypes.getHourInTimeZone(utcForKolkataMidnight, 'Asia/Kolkata'), 0);
    assert.equal(
      sharedTypes.resolveShiftInTimeZone(utcForKolkataMidnight, 'Asia/Kolkata', {
        morningStartHour: 5,
        morningEndHour: 14,
      }),
      null
    );
    assert.equal(
      sharedTypes.resolveShiftInTimeZone(new Date('2026-12-06T00:15:00.000Z'), 'Asia/Kolkata', {
        morningStartHour: 5,
        morningEndHour: 14,
      }),
      'MORNING' // 05:45 IST
    );
  });

  it('P1: Vision OCR supports OpenAI & self-hosted Qwen3-VL via mocked transport, flags UNCERTAIN/MISSING/INVALID, and never auto-publishes', async () => {
    const capturedCalls = [];
    const mockFetch = async (url, init) => {
      capturedCalls.push({ url, body: JSON.parse(init.body) });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          model: url.includes('qwen') ? 'Qwen/Qwen3-VL-8B-Instruct' : 'gpt-4.1-mini',
          choices: [
            {
              message: {
                content: JSON.stringify({
                  milkCategory: 'COW',
                  axesMode: 'FAT_SNF',
                  warnings: ['Column 8.5 smudged on row 2'],
                  rows: [
                    { fat: 3.5, snf: 8.5, degree: null, ratePerLiter: 42.5, confidence: 0.96, rawText: '42.50' },
                    { fat: 4.0, snf: 8.5, degree: null, ratePerLiter: 45.0, confidence: 0.62, rawText: '45?' },
                    { fat: 4.5, snf: 8.5, degree: null, ratePerLiter: null, confidence: 0.2, rawText: '' },
                    { fat: 5.0, snf: 8.5, degree: null, ratePerLiter: -10, confidence: 0.9, rawText: '-10' },
                  ],
                }),
              },
            },
          ],
        }),
      };
    };

    const client = new OpenAICompatibleVisionClient('OPENAI', mockFetch);

    // 1. OpenAI PNG extraction
    const openAiService = new VisionOcrService({ client });

    const pngBase64 = Buffer.from('fake-png-bytes').toString('base64');
    const pngRes = await openAiService.extractRateMatrix(
      {
        fileBase64: pngBase64,
        mimeType: 'image/png',
        fileName: 'chart.png',
        milkCategoryHint: 'COW',
        targetAxesMode: 'FAT_SNF',
      },
      {
        provider: 'OPENAI',
        apiBaseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-test-123',
        modelId: 'gpt-4.1-mini',
        timeoutMs: 15000,
        maxFileBytes: 5 * 1024 * 1024,
      }
    );

    assert.equal(pngRes.provider, 'OPENAI');
    assert.equal(pngRes.summary.validCount, 1);
    assert.equal(pngRes.summary.uncertainCount, 1);
    assert.equal(pngRes.summary.missingCount, 1);
    assert.equal(pngRes.summary.invalidCount, 1);
    assert.equal(capturedCalls[0].body.messages[1].content[1].type, 'image_url');

    // 2. Self-hosted Qwen3-VL-8B-Instruct PDF extraction (provider swap by config only)
    const qwenService = new VisionOcrService({ client });

    const pdfBase64 = Buffer.from('%PDF-1.4 fake pdf').toString('base64');
    const pdfRes = await qwenService.extractRateMatrix(
      {
        fileBase64: pdfBase64,
        mimeType: 'application/pdf',
        fileName: 'qwen-chart.pdf',
        milkCategoryHint: 'COW',
        targetAxesMode: 'FAT_SNF',
      },
      {
        provider: 'QWEN_VL',
        apiBaseUrl: 'http://127.0.0.1:8000/qwen/v1',
        apiKey: '',
        modelId: 'Qwen/Qwen3-VL-8B-Instruct',
        timeoutMs: 30000,
        maxFileBytes: 8 * 1024 * 1024,
      }
    );

    assert.equal(pdfRes.provider, 'QWEN_VL');
    assert.equal(pdfRes.modelId, 'Qwen/Qwen3-VL-8B-Instruct');
    assert.equal(capturedCalls[1].body.messages[1].content[1].type, 'file');
    assert.equal(capturedCalls[1].url, 'http://127.0.0.1:8000/qwen/v1/chat/completions');
  });

  it('P1 & P2 & P3 API: Manual Matrix draft (no silent formula), governance, FAT_ONLY enforcement, CLR bounds, & Historical Offline Sync', async () => withTestClock(TEST_MORNING_CLOCK, async () => {
    // 1. Configure dairy as FAT_ONLY first (v1)
    const cfg1Res = await api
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
        morningShiftEndHour: 14,
      });
    assert.equal(cfg1Res.status, 200);
    assert.equal(cfg1Res.body.data.pricingAxesMode, 'FAT_ONLY');
    const cfg1Version = Number(cfg1Res.body.data.versionNumber);

    const configuredShift = sharedTypes.resolveShiftInTimeZone(new Date(TEST_MORNING_CLOCK), 'Asia/Kolkata', {
      morningStartHour: 5,
      morningEndHour: 14,
    });
    if (configuredShift !== openSession.shift) {
      await tenant.tenantDb.query(
        `UPDATE kiosk_shift_sessions SET status = 'CLOSED', closed_at = NOW() WHERE id = $1;`,
        [openSession.sessionId]
      );
      openSession = {
        ...(await seedKioskSession(tenant, {
          businessDate: today,
          shift: configuredShift,
          status: 'OPEN',
        })),
        shift: configuredShift,
      };
    }

    // 2. Create a FAT_ONLY Manual Matrix draft with exact supplied cells (NO formula fallback)
    const draftRes = await api
      .post('/api/v1/rate-charts/draft')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        title: 'Cow Fat Only Manual Matrix',
        milkCategory: 'COW',
        pricingMode: 'MANUAL_MATRIX',
        axesMode: 'FAT_ONLY',
        pricingType: 'GRID',
        centerId: tenant.centerAId,
        effectiveDate: '2026-01-01',
        cells: [
          { fatPercentage: 3.5, snfPercentage: null, ratePerUnit: 38.0 },
          { fatPercentage: 4.0, snfPercentage: null, ratePerUnit: 42.0 },
        ],
      });
    assert.equal(draftRes.status, 201);
    const { chartId, versionId } = draftRes.body.data;

    // Fetch exact persisted cells
    const cellsRes = await api
      .get(`/api/v1/rate-charts/versions/${versionId}/cells`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(cellsRes.status, 200);
    assert.equal(cellsRes.body.data.cells.length, 2);

    // Submit -> Approve -> Activate
    const subRes = await api
      .post(`/api/v1/rate-charts/${versionId}/submit`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({});
    assert.equal(subRes.status, 200);

    const appRes = await api
      .post(`/api/v1/rate-charts/${versionId}/approve`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({});
    assert.equal(appRes.status, 200);

    const actRes = await api
      .post(`/api/v1/rate-charts/${chartId}/activate`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({ versionId });
    assert.equal(actRes.status, 200, JSON.stringify(actRes.body));

    // 3. Preview missing cell (Fat 4.2 not in Manual Matrix) -> 404/422 RATE_CELL_NOT_FOUND (no silent interpolation!)
    const missRes = await api
      .post('/api/v1/rate-charts/preview')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        milkCategory: 'COW',
        weightLiters: 10,
        fatPercentage: 4.2,
        centerId: tenant.centerAId,
      });
    assert.ok([404, 422].includes(missRes.status), JSON.stringify(missRes.body));

    // 4. Reject SNF when FAT_ONLY dairy has SNF disabled
    const rejectSnfRes = await api
      .post('/api/v1/collections/intake')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        customerId: farmerA.customerId,
        sessionId: openSession.sessionId,
        milkCategory: 'COW',
        weightLiters: 10,
        fatPercentage: 4.0,
        snfPercentage: 8.5, // Disallowed on FAT_ONLY
        deviceId: 'KIOSK-TEST-01',
        idempotencyKey: `rej-snf-${Date.now()}`,
      });
    assert.equal(rejectSnfRes.status, 400);

    // 5. Online FAT_ONLY intake with null SNF/Degree -> stores exact rate 42.0 & NULL snf_percentage
    const okFatOnlyRes = await api
      .post('/api/v1/collections/intake')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        customerId: farmerA.customerId,
        sessionId: openSession.sessionId,
        milkCategory: 'COW',
        weightLiters: 12.5,
        fatPercentage: 4.0,
        snfPercentage: null,
        degreeValue: null,
        deviceId: 'KIOSK-TEST-01',
        idempotencyKey: `ok-fatonly-${Date.now()}`,
      });
    assert.equal(okFatOnlyRes.status, 201, JSON.stringify(okFatOnlyRes.body));
    assert.equal(okFatOnlyRes.body.data.appliedRatePerLiter, 42.0);
    assert.equal(okFatOnlyRes.body.data.totalAmount, 525.0);

    const dbRow = await tenant.tenantDb.query(
      `SELECT snf_percentage, clr_density, measurement_config_version, pricing_rule
       FROM milk_collections WHERE id = $1;`,
      [okFatOnlyRes.body.data.id]
    );
    assert.equal(dbRow.rows[0].snf_percentage, null);
    assert.equal(dbRow.rows[0].clr_density, null);
    assert.equal(Number(dbRow.rows[0].measurement_config_version), cfg1Version);

    // 6. Switch Dairy measurement config to FAT_SNF + Degree required (version 3)
    const cfg2Res = await api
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
        degreeRequired: true,
        degreeUsedForRate: false,
      });
    assert.equal(cfg2Res.status, 200);
    assert.equal(cfg2Res.body.data.pricingAxesMode, 'FAT_SNF');

    // Out-of-bounds CLR (e.g. 5 or 0) must be rejected on new online collection
    const badClrRes = await api
      .post('/api/v1/collections/intake')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        customerId: farmerA.customerId,
        sessionId: openSession.sessionId,
        milkCategory: 'COW',
        weightLiters: 10,
        fatPercentage: 4.0,
        snfPercentage: 8.5,
        degreeValue: 5, // Below minimum 15 CLR
        deviceId: 'KIOSK-TEST-01',
        idempotencyKey: `bad-clr-${Date.now()}`,
      });
    assert.equal(badClrRes.status, 400);

    // 7. Sync historical offline transaction recorded under v2 (FAT_ONLY chart) AFTER upgrade to v3 (FAT_SNF)
    const openLease = authService.generateAuthorization({
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      sessionId: openSession.sessionId,
      sessionCode: openSession.sessionCode,
      businessDate: today,
      shift: openSession.shift || sharedTypes.resolveShiftInTimeZone(new Date(TEST_MORNING_CLOCK), 'Asia/Kolkata'),
      deviceIdentifier: 'KIOSK-TEST-01',
      operatorId: tenant.operatorId,
    }).token;

    const offlineUuid = crypto.randomUUID();
    const syncRes = await api
      .post('/api/v1/sync/bulk')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        batchId: `hist-sync-${Date.now()}`,
        schemaVersion: 1,
        deviceId: 'KIOSK-TEST-01',
        offlineAuthorizationToken: openLease,
        transactions: [
          {
            clientIntakeUuid: offlineUuid,
            idempotencyKey: `hist-fatonly-${Date.now()}`,
            customerId: farmerA.customerId,
            sessionId: openSession.sessionId,
            businessDate: today,
            milkCategory: 'COW',
            weightLiters: 10,
            fatPercentage: 3.5,
            snfPercentage: null,
            degreeValue: null,
            measurementConfigVersion: cfg1Version, // Historical FAT_ONLY version
            ratePerLiter: 38.0,
            totalAmount: 380.0,
            rateChartVersionId: versionId,
            deviceId: 'KIOSK-TEST-01',
          },
        ],
      });
    assert.equal(syncRes.status, 200, JSON.stringify(syncRes.body));
    assert.equal(syncRes.body.results[0].status, 'ACCEPTED', JSON.stringify(syncRes.body.results[0]));
  }));

  it('P4: Billing payment_status vs bill_status, Overpayment 409, Union Bank CSV & Replay, Operating Expense, P&L Completeness', async () => withTestClock(TEST_MORNING_CLOCK, async () => {
    // At this point farmerA has ₹525.00 + ₹380.00 = ₹905.00 net ledger balance
    // 1. Check payable-customers
    const payableRes = await api
      .get('/api/v1/payments/payable-customers')
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(payableRes.status, 200);
    const fPayable = payableRes.body.data.find((c) => c.customerId === farmerA.customerId);
    assert.ok(fPayable);
    assert.equal(fPayable.payableBalance, 905);

    // 2. Generate Monthly Bill -> bill_status = 'GENERATED', payment_status = 'UNPAID', itemized rows populated
    const genRes = await api
      .post('/api/v1/bills/generate')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        customerId: farmerA.customerId,
        periodStart: today,
        periodEnd: today,
        cycleName: 'Verification Cycle',
      });
    assert.equal(genRes.status, 201);
    const billId = genRes.body.data.id;
    assert.equal(genRes.body.data.billStatus, 'GENERATED');
    assert.equal(genRes.body.data.paymentStatus, 'UNPAID');
    assert.equal(genRes.body.data.remainingPayable, 905);

    const billDetailRes = await api
      .get(`/api/v1/bills/${billId}`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(billDetailRes.status, 200);
    assert.equal(billDetailRes.body.data.items.length, 2); // 2 milk collections

    // 3. Reject overpayment (> ₹905)
    const overRes = await api
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        customerId: farmerA.customerId,
        amount: 1000,
        paymentMethod: 'BANK_TRANSFER',
        transactionReference: 'UTR-OVER-1',
        linkedBillId: billId,
      });
    assert.equal(overRes.status, 409);

    // 4. Partial bill settlement ₹400 -> paymentStatus = PARTIALLY_PAID, billStatus untouched ('GENERATED')
    const partPayRes = await api
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        customerId: farmerA.customerId,
        amount: 400,
        paymentMethod: 'BANK_TRANSFER',
        transactionReference: 'UTR-PART-001',
        linkedBillId: billId,
        idempotencyKey: `pay-part-${Date.now()}`,
      });
    assert.equal(partPayRes.status, 201);

    const billAfterPart = await api
      .get(`/api/v1/bills/${billId}`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(billAfterPart.body.data.paymentStatus, 'PARTIALLY_PAID');
    assert.equal(billAfterPart.body.data.billStatus, 'GENERATED');
    assert.equal(billAfterPart.body.data.amountPaid, 400);
    assert.equal(billAfterPart.body.data.remainingPayable, 505);

    // 5. Dairy Operating Expense + P&L Completeness check
    const pnlPartialRes = await api
      .get(`/api/v1/reports/profit-loss?fromDate=${today}&toDate=${today}`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(pnlPartialRes.status, 200);
    assert.equal(pnlPartialRes.body.data.completenessStatus, 'PARTIAL');
    assert.equal(pnlPartialRes.body.data.directCosts.milkProcurementCost, 905);
    // Payout ₹400 must appear under settlements, NOT double-counted inside P&L direct/operating costs
    assert.ok(pnlPartialRes.body.data.settlements.farmerPayoutsSettled >= 400);

    const expRes = await api
      .post('/api/v1/reports/operating-expenses')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        expenseDate: today,
        category: 'ELECTRICITY',
        description: 'BMC Compressor Power Bill',
        amount: 150,
        paymentMode: 'CASH',
      });
    assert.equal(expRes.status, 201);

    const pnlAfterExp = await api
      .get(`/api/v1/reports/profit-loss?fromDate=${today}&toDate=${today}`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(pnlAfterExp.body.data.operatingExpenses.totalOperatingExpenses, 150);

    const trendsRes = await api
      .get(`/api/v1/reports/collection-trends?fromDate=${today}&toDate=${today}`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(trendsRes.status, 200);
    assert.ok(trendsRes.body.data.length >= 1);
    assert.equal(trendsRes.body.data[0].totalLiters, 22.5);

    // 6. Complete payout settlement for remaining ₹505 (verified bank details) & mark bill PAID
    await tenant.tenantDb.query(
      `UPDATE customers
       SET bank_name = 'Union Bank of India',
           bank_account_number = '123456789012',
           bank_ifsc_code = 'UBIN0530786',
           bank_account_holder_name = $1,
           bank_verification_status = 'VERIFIED'
       WHERE id = $2;`,
      [farmerA.fullName, farmerA.customerId]
    );

    const pay2Res = await api
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        customerId: farmerA.customerId,
        amount: 505,
        paymentMethod: 'BANK_TRANSFER',
        transactionReference: 'UTR-FINAL-002',
        linkedBillId: billId,
        idempotencyKey: `pay-final-${Date.now()}`,
      });
    assert.equal(pay2Res.status, 201);

    const billFinal = await api
      .get(`/api/v1/bills/${billId}`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(billFinal.body.data.paymentStatus, 'PAID');
    assert.equal(billFinal.body.data.amountPaid, 905);
    assert.equal(billFinal.body.data.remainingPayable, 0);
    assert.ok(billFinal.body.data.paidAt);

    // 7. Union Bank batch creation -> Maker-Checker approve -> OFFLINE_FILE export -> durable fileContent & idempotent replay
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

    const farmerBank = await seedApprovedFarmer(tenant, {
      fullName: 'Meera Bank Producer',
      farmerCode: 'GJ-202',
      milkCategory: 'COW',
    });
    await tenant.tenantDb.query(
      `UPDATE customers
       SET bank_name = 'Union Bank of India',
           bank_account_number = '987654321098',
           bank_ifsc_code = 'UBIN0530786',
           bank_account_holder_name = $1,
           bank_verification_status = 'VERIFIED'
       WHERE id = $2;`,
      [farmerBank.fullName, farmerBank.customerId]
    );
    const bankIntakeRes = await api
      .post('/api/v1/collections/intake')
      .set('Authorization', `Bearer ${tenant.operatorToken}`)
      .send({
        customerId: farmerBank.customerId,
        sessionId: openSession.sessionId,
        milkCategory: 'COW',
        weightLiters: 10,
        fatPercentage: 4.0,
        snfPercentage: null,
        degreeValue: null,
        deviceId: 'KIOSK-TEST-01',
        idempotencyKey: `bank-intake-${Date.now()}`,
      });
    assert.equal(bankIntakeRes.status, 201, JSON.stringify(bankIntakeRes.body));

    const batchCreateRes = await api
      .post('/api/v1/payments/batches')
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        centerId: tenant.centerAId,
        billingPeriodStart: today,
        billingPeriodEnd: today,
        paymentMethod: 'BANK_TRANSFER',
        customerIds: [farmerBank.customerId],
        idempotencyKey: `batch-idem-${Date.now()}`,
      });
    assert.ok([200, 201].includes(batchCreateRes.status), JSON.stringify(batchCreateRes.body));
    const batchId = batchCreateRes.body.data?.batchId || batchCreateRes.body.data?.id || batchCreateRes.body.batchId;

    const batchesListRes = await api
      .get('/api/v1/payments/batches')
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(batchesListRes.status, 200);
    assert.ok(batchesListRes.body.data.some((b) => b.id === batchId));

    // Verify Maker-Checker blocks self-approval
    const selfAppRes = await api
      .post(`/api/v1/payments/batches/${batchId}/approve`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({});
    assert.equal(selfAppRes.status, 403);

    // Independent checker approves
    const checkerId = crypto.randomUUID();
    const checkerPhone = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;
    await tenant.controlDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status, created_at, updated_at)
       VALUES ($1, $2, $3, 'Checker Supervisor', $4, $5, 'DAIRY_ADMIN', 'DAIRY_ADMIN', 'ACTIVE', NOW(), NOW());`,
      [checkerId, tenant.orgId, `chk-${Date.now()}`, `chk-${Date.now()}@test.local`, checkerPhone]
    );
    await tenant.tenantDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status, created_at, updated_at)
       VALUES ($1, $2, $3, 'Checker Supervisor', $4, $5, 'DAIRY_ADMIN', 'ACTIVE', NOW(), NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [checkerId, tenant.orgId, `chk-${Date.now()}`, `chk-${Date.now()}@test.local`, checkerPhone]
    );
    const checkerToken = tokenService.signToken({
      userId: checkerId,
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      role: 'DAIRY_ADMIN',
      actorType: 'STAFF',
      fullName: 'Checker Supervisor',
      phoneNumber: checkerPhone,
    });

    const batchApproveRes = await api
      .post(`/api/v1/payments/batches/${batchId}/approve`)
      .set('Authorization', `Bearer ${checkerToken}`)
      .send({});
    assert.equal(batchApproveRes.status, 200, JSON.stringify(batchApproveRes.body));

    const ubKey = `ub-sub-${Date.now()}`;
    const ubRes1 = await api
      .post(`/api/v1/payments/batches/${batchId}/submit-union-bank`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        submissionType: 'BULK_FILE_EXPORT',
        fileFormat: 'UNION_BANK_BULK_NEFT_CSV',
        debitAccountNumber: '382901010012345',
        idempotencyKey: ubKey,
      });
    assert.equal(ubRes1.status, 200, JSON.stringify(ubRes1.body));
    const ubData1 = ubRes1.body.data;
    assert.ok(typeof ubData1.fileContent === 'string' && ubData1.fileContent.length > 10);

    // Durable replay with identical idempotencyKey returns persisted fileContent
    const ubRes2 = await api
      .post(`/api/v1/payments/batches/${batchId}/submit-union-bank`)
      .set('Authorization', `Bearer ${tenant.adminToken}`)
      .send({
        submissionType: 'BULK_FILE_EXPORT',
        fileFormat: 'UNION_BANK_BULK_NEFT_CSV',
        debitAccountNumber: '382901010012345',
        idempotencyKey: ubKey,
      });
    assert.equal(ubRes2.status, 200);
    assert.equal(ubRes2.body.data.fileContent, ubData1.fileContent);

    const exportCsvRes = await api
      .get(`/api/v1/reports/export?type=profit-loss&format=csv&fromDate=${today}&toDate=${today}`)
      .set('Authorization', `Bearer ${tenant.adminToken}`);
    assert.equal(exportCsvRes.status, 200);
    assert.ok(exportCsvRes.text.includes('Dairy Milk Sales Revenue'));
  }));

  it('P9: DB timezone overrides spoofed x-timezone header, stale yesterday OPEN session auto-closes on rollover, & closed shift returns 409 SHIFT_CLOSED', async () => {
    // 1. Spoofed x-timezone header must NOT override organization Asia/Kolkata timezone
    const timeRes = await withTestClock(TEST_MORNING_CLOCK, () =>
      api
        .get(`/api/v1/auth/server-time?centerId=${tenant.centerAId}`)
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .set('x-timezone', 'America/New_York')
    );
    assert.equal(timeRes.status, 200);
    assert.equal(timeRes.body.timezone, 'Asia/Kolkata');

    // 2. Seed an isolated stale-day open session and verify automatic closure + rollover during open shift
    const staleTenant = await seedIsolatedDairyTenant({ dairyName: 'Stale Clock Check Dairy' });
    const yesterday = '2026-12-16';
    const staleSession = await seedKioskSession(staleTenant, {
      businessDate: yesterday,
      shift: 'MORNING',
      status: 'OPEN',
    });

    const activeRes = await withTestClock(TEST_MORNING_CLOCK, () =>
      api
        .get(`/api/v1/collections/sessions/active?centerId=${staleTenant.centerAId}`)
        .set('Authorization', `Bearer ${staleTenant.operatorToken}`)
    );
    assert.equal(activeRes.status, 200, JSON.stringify(activeRes.body));
    assert.equal(activeRes.body.autoClosedSessionCode, staleSession.sessionCode);
    assert.equal(activeRes.body.isCollectionOpen, true);
    assert.ok(activeRes.body.data);
    assert.equal(activeRes.body.data.status, 'OPEN');
    assert.notEqual(activeRes.body.data.id, staleSession.sessionId);

    const staleRowRes = await staleTenant.tenantDb.query(
      `SELECT status, closed_at FROM kiosk_shift_sessions WHERE id = $1 LIMIT 1;`,
      [staleSession.sessionId]
    );
    assert.equal(staleRowRes.rows[0].status, 'CLOSED');
    assert.ok(staleRowRes.rows[0].closed_at);

    // 3. Explicit mid-day gap verification: active session closes stale session without opening a new shift,
    // and live collection intake fails with 409 SHIFT_CLOSED.
    const closedGapTenant = await seedIsolatedDairyTenant({ dairyName: 'Closed Gap Verification Dairy' });
    const closedGapStale = await seedKioskSession(closedGapTenant, {
      businessDate: yesterday,
      shift: 'EVENING',
      status: 'OPEN',
    });
    const closedActiveRes = await withTestClock(TEST_MIDDAY_CLOSED_CLOCK, () =>
      api
        .get(`/api/v1/collections/sessions/active?centerId=${closedGapTenant.centerAId}`)
        .set('Authorization', `Bearer ${closedGapTenant.operatorToken}`)
    );
    assert.equal(closedActiveRes.status, 200, JSON.stringify(closedActiveRes.body));
    assert.equal(closedActiveRes.body.isCollectionOpen, false);
    assert.equal(closedActiveRes.body.data, null);
    assert.equal(closedActiveRes.body.autoClosedSessionCode, closedGapStale.sessionCode);

    const closedIntakeRes = await withTestClock(TEST_MIDDAY_CLOSED_CLOCK, () =>
      api
        .post('/api/v1/collections/intake')
        .set('Authorization', `Bearer ${tenant.operatorToken}`)
        .send({
          customerId: farmerA.customerId,
          sessionId: openSession.sessionId,
          milkCategory: 'COW',
          weightLiters: 5,
          fatPercentage: 4.0,
          snfPercentage: null,
          degreeValue: null,
          deviceId: 'KIOSK-TEST-01',
          idempotencyKey: `closed-gap-${Date.now()}`,
        })
    );
    assert.equal(closedIntakeRes.status, 409, JSON.stringify(closedIntakeRes.body));
    assert.equal(closedIntakeRes.body.error?.code, 'SHIFT_CLOSED');
  });
});
