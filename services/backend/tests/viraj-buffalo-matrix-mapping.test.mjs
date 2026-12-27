import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { api, seedIsolatedDairyTenant, tokenService } from './test-harness.mjs';

const sharedTypes = await import('@dfarm/shared-types');
const {
  expandVisionOcrCandidate,
  VisionOcrService,
} = await import('../dist/integrations/vision/VisionOcrProvider.js');
const {
  OcrExtractionJobService,
} = await import('../dist/application/services/OcrExtractionJobService.js');

const SNF_HEADERS = [8.5, 8.6, 8.7, 8.8, 8.9, 9.0, 9.1, 9.2, 9.3, 9.4, 9.5];
const FIRST_ROW_RATES = [49.30, 50.30, 51.30, 52.30, 52.90, 53.50, 53.55, 53.60, 53.65, 53.70, 53.75];
const SECOND_ROW_RATES = [49.60, 50.60, 51.60, 52.60, 53.20, 53.80, 53.85, 53.90, 53.95, 54.00, 54.05];
const LAST_ROW_RATES = [64.50, 65.50, 66.50, 67.50, 68.50, 69.50, 69.55, 69.60, 69.65, 69.70, 69.75];

function buildVirajExact41x11FatRows() {
  const fatRows = [];
  for (let i = 0; i <= 40; i++) {
    const fat = Number((6.0 + i * 0.1).toFixed(1));
    if (i === 0) {
      fatRows.push([fat, ...FIRST_ROW_RATES]);
    } else if (i === 1) {
      fatRows.push([fat, ...SECOND_ROW_RATES]);
    } else if (i === 40) {
      fatRows.push([fat, ...LAST_ROW_RATES]);
    } else {
      // Deterministic monotonic synthetic rates anchored smoothly between row 6.1 and row 10.0
      const base = Number((49.3 + i * 0.38).toFixed(2));
      const rates = [
        base,
        Number((base + 1.0).toFixed(2)),
        Number((base + 2.0).toFixed(2)),
        Number((base + 3.0).toFixed(2)),
        Number((base + 4.0).toFixed(2)),
        Number((base + 5.0).toFixed(2)),
        Number((base + 5.05).toFixed(2)),
        Number((base + 5.10).toFixed(2)),
        Number((base + 5.15).toFixed(2)),
        Number((base + 5.20).toFixed(2)),
        Number((base + 5.25).toFixed(2)),
      ];
      fatRows.push([fat, ...rates]);
    }
  }
  return fatRows;
}

const SAMPLE_JPEG_BASE64 = `data:image/jpeg;base64,${Buffer.from('viraj-synthetic-matrix-fixture').toString('base64')}`;

const GEMINI_TEST_CFG = {
  provider: 'GOOGLE_GEMINI',
  apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  apiKey: 'AIzaSyFakeVirajMatrixUnitTestKey000123456',
  modelId: 'gemini-helium',
  timeoutMs: 15000,
  maxRetries: 2,
  retryBaseDelayMs: 10,
};

function buildGeminiResponse(payloadObj) {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({
      modelVersion: 'gemini-helium',
      candidates: [
        {
          finishReason: 'STOP',
          content: {
            parts: [{ text: JSON.stringify(payloadObj) }],
          },
        },
      ],
    }),
    text: async () => JSON.stringify(payloadObj),
  };
}

describe('Viraj Dairy Buffalo 41x11 FAT_SNF Rate Chart Matrix Mapping Regression', () => {
  let tenant;
  let adminToken;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({
      dairyName: 'Viraj Dairy Matrix Test Org',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });
    adminToken = tokenService.signToken({
      userId: tenant.adminId,
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      role: 'PRIMARY_DAIRY_ADMIN',
      actorType: 'STAFF',
      fullName: 'Viraj Test Admin',
      phoneNumber: tenant.adminPhone,
    });
  });

  it('A, B & C. expands exact 41x11 compact matrix into 451 unique FAT_SNF cells with preserved two-decimal precision and zero duplicates', async () => {
    const fatRows = buildVirajExact41x11FatRows();
    assert.equal(fatRows.length, 41);
    assert.equal(SNF_HEADERS.length, 11);

    const capturedBodies = [];
    const service = new VisionOcrService({
      fetchImpl: async (_url, init) => {
        capturedBodies.push(JSON.parse(init.body));
        return buildGeminiResponse({
          milkCategory: 'BUFFALO',
          axesMode: 'FAT_SNF',
          documentTitle: 'विराज डेअरी लिमिटेड, विटा — म्हैस दूध दरपत्रक',
          effectiveDate: '2026-02-22',
          warnings: [],
          snfValues: SNF_HEADERS,
          fatRows,
          cellNotes: [],
        });
      },
    });

    const result = await service.extractRateMatrix(
      {
        fileBase64: SAMPLE_JPEG_BASE64,
        mimeType: 'image/jpeg',
        fileName: 'viraj-buffalo-22-02-2026.jpg',
        milkCategoryHint: 'BUFFALO',
        targetAxesMode: 'FAT_SNF',
      },
      GEMINI_TEST_CFG
    );

    // Native Gemini request MUST include structured responseSchema so snfValues/fatRows are enforced
    assert.equal(capturedBodies.length, 1);
    const genCfg = capturedBodies[0].generationConfig;
    assert.equal(genCfg.responseMimeType, 'application/json');
    assert.ok(genCfg.responseSchema, 'Expected Gemini generationConfig.responseSchema to be sent');
    assert.equal(genCfg.responseSchema.type, 'OBJECT');
    assert.ok(genCfg.responseSchema.properties.snfValues);
    assert.ok(genCfg.responseSchema.properties.fatRows);
    assert.ok(genCfg.responseSchema.properties.cellNotes);

    // A. Matrix dimensions
    assert.equal(result.cells.length, 451);
    assert.equal(result.matrixCompleteness.fatRowCount, 41);
    assert.equal(result.matrixCompleteness.snfColumnCount, 11);
    assert.equal(result.matrixCompleteness.expectedCellCount, 451);
    assert.equal(result.matrixCompleteness.actualCellCount, 451);
    assert.equal(result.matrixCompleteness.uniqueCoordinateCount, 451);
    assert.equal(result.matrixCompleteness.duplicateCount, 0);
    assert.equal(result.matrixCompleteness.missingCount, 0);
    assert.equal(result.matrixCompleteness.unexpectedCoordinateCount, 0);
    assert.equal(result.matrixCompleteness.isComplete, true);
    assert.equal(result.summary.validCount, 451);
    assert.equal(result.summary.uncertainCount, 0);
    assert.equal(result.summary.missingCount, 0);
    assert.equal(result.summary.invalidCount, 0);
    assert.equal(
      result.cells.some((c) => c.reasons.some((r) => /Duplicate axis coordinate/i.test(r))),
      false
    );

    // B. Exact boundary & two-decimal precision checks (never round 53.55 -> 53.6 or 69.75 -> 69.7)
    const getCell = (fat, snf) => result.cells.find((c) => c.fatPercentage === fat && c.snfPercentage === snf);
    assert.equal(getCell(6.0, 8.5)?.ratePerUnit, 49.3);
    assert.equal(getCell(6.0, 8.6)?.ratePerUnit, 50.3);
    assert.equal(getCell(6.0, 9.1)?.ratePerUnit, 53.55);
    assert.equal(getCell(6.0, 9.5)?.ratePerUnit, 53.75);
    assert.equal(getCell(6.1, 8.5)?.ratePerUnit, 49.6);
    assert.equal(getCell(6.1, 9.5)?.ratePerUnit, 54.05);
    assert.equal(getCell(10.0, 8.5)?.ratePerUnit, 64.5);
    assert.equal(getCell(10.0, 9.5)?.ratePerUnit, 69.75);

    // C. Axis mapping checks: each Fat row maps to ascending SNF headers, degree stays null, axesMode FAT_SNF
    assert.equal(result.axesMode, 'FAT_SNF');
    assert.equal(result.detectedAxesMode, 'FAT_SNF');
    assert.equal(result.detectedMilkCategory, 'BUFFALO');
    assert.equal(result.categoryMismatch, false);
    const coordSet = new Set();
    for (let fi = 60; fi <= 100; fi++) {
      const fat = Number((fi / 10).toFixed(1));
      const rowCells = result.cells.filter((c) => c.fatPercentage === fat);
      assert.equal(rowCells.length, 11, `Expected 11 SNF columns for Fat=${fat}`);
      assert.deepEqual(
        rowCells.map((c) => c.snfPercentage),
        SNF_HEADERS
      );
      for (const c of rowCells) {
        assert.notEqual(c.snfPercentage, null);
        assert.equal(c.degreePercentage, null);
        const k = `${c.fatPercentage.toFixed(1)}|${c.snfPercentage.toFixed(1)}`;
        assert.equal(coordSet.has(k), false, `Duplicate coordinate ${k}`);
        coordSet.add(k);
      }
    }
    assert.equal(coordSet.size, 451);
  });

  it('D & E. detects incomplete (450/451) and duplicate coordinates explicitly without fabricating values', () => {
    const fatRows = buildVirajExact41x11FatRows();
    const expanded = expandVisionOcrCandidate(
      {
        milkCategory: 'BUFFALO',
        axesMode: 'FAT_SNF',
        snfValues: SNF_HEADERS,
        fatRows,
      },
      'FAT_SNF'
    );
    assert.equal(expanded.success, true);
    const allCells = expanded.data.rows.map((r) => ({
      fatPercentage: r.fat,
      snfPercentage: r.snf,
      degreePercentage: r.degree,
      ratePerUnit: r.ratePerLiter,
    }));
    assert.equal(allCells.length, 451);

    // D. Deliberately remove Fat=6.0, SNF=9.1 (rate 53.55)
    const incompleteCells = allCells.filter((c) => !(c.fatPercentage === 6.0 && c.snfPercentage === 9.1));
    assert.equal(incompleteCells.length, 450);
    const incSummary = sharedTypes.analyzeRateMatrixCompleteness(
      incompleteCells,
      'FAT_SNF',
      20,
      expanded.expectedAxes
    );
    assert.equal(incSummary.actualCellCount, 450);
    assert.equal(incSummary.uniqueCoordinateCount, 450);
    assert.equal(incSummary.expectedCellCount, 451);
    assert.equal(incSummary.missingCount, 1);
    assert.equal(incSummary.duplicateCount, 0);
    assert.equal(incSummary.isComplete, false);
    assert.ok(incSummary.missingCoordinatesSample.some((s) => s.includes('Fat=6.0%') && s.includes('SNF=9.1%')));

    // E. Deliberately duplicate Fat=10.0, SNF=9.5 (rate 69.75)
    const dupCells = [...allCells, { ...allCells[allCells.length - 1] }];
    const dupSummary = sharedTypes.analyzeRateMatrixCompleteness(
      dupCells,
      'FAT_SNF',
      20,
      expanded.expectedAxes
    );
    assert.equal(dupSummary.actualCellCount, 452);
    assert.equal(dupSummary.uniqueCoordinateCount, 451);
    assert.equal(dupSummary.duplicateCount, 1);
    assert.equal(dupSummary.isComplete, false);
    assert.ok(dupSummary.duplicateCoordinatesSample.some((s) => s.includes('Fat=10.0%') && s.includes('SNF=9.5%')));
  });

  it('recovers automatically when model returns flattened 451 rows without SNF (FAT_ONLY contradiction), and never mislabels unrecovered 2D tables as FAT_ONLY', async () => {
    const fatRows = buildVirajExact41x11FatRows();
    const flattenedWithoutSnf = [];
    for (const row of fatRows) {
      const fat = row[0];
      for (let c = 1; c < row.length; c++) {
        flattenedWithoutSnf.push({
          fat,
          snf: null,
          degree: null,
          ratePerLiter: row[c],
          confidence: 0.96,
          rawText: null,
        });
      }
    }
    assert.equal(flattenedWithoutSnf.length, 451);

    // Case 1: Attempt 1 returns 451 rows missing SNF with axesMode=FAT_ONLY -> Attempt 2 recovers with compact_matrix!
    let calls = 0;
    const recoveredSvc = new VisionOcrService({
      fetchImpl: async () => {
        calls += 1;
        if (calls === 1) {
          return buildGeminiResponse({
            milkCategory: 'BUFFALO',
            axesMode: 'FAT_ONLY',
            documentTitle: 'म्हैस दूध दरपत्रक',
            effectiveDate: '2026-02-22',
            warnings: [],
            rows: flattenedWithoutSnf,
          });
        }
        return buildGeminiResponse({
          milkCategory: 'BUFFALO',
          axesMode: 'FAT_SNF',
          documentTitle: 'म्हैस दूध दरपत्रक',
          effectiveDate: '2026-02-22',
          warnings: [],
          snfValues: SNF_HEADERS,
          fatRows,
          cellNotes: [],
        });
      },
    });
    const recovered = await recoveredSvc.extractRateMatrix(
      { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg', milkCategoryHint: 'BUFFALO' },
      GEMINI_TEST_CFG
    );
    assert.equal(calls, 2);
    assert.equal(recovered.axesMode, 'FAT_SNF');
    assert.equal(recovered.cells.length, 451);
    assert.equal(recovered.summary.validCount, 451);
    assert.equal(recovered.matrixCompleteness.isComplete, true);
    assert.equal(recovered.diagnostics.retryCount, 1);

    // Case 2: Model stubbornly omits SNF even on retry -> MUST NOT downgrade to FAT_ONLY or emit fake valid FAT_ONLY!
    let stubbornCalls = 0;
    const stubbornSvc = new VisionOcrService({
      fetchImpl: async () => {
        stubbornCalls += 1;
        return buildGeminiResponse({
          milkCategory: 'BUFFALO',
          axesMode: 'FAT_ONLY',
          documentTitle: 'म्हैस दूध दरपत्रक',
          effectiveDate: '2026-02-22',
          warnings: [],
          rows: flattenedWithoutSnf,
        });
      },
    });
    const stubbornRes = await stubbornSvc.extractRateMatrix(
      { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg', milkCategoryHint: 'BUFFALO', targetAxesMode: 'FAT_SNF' },
      { ...GEMINI_TEST_CFG, maxRetries: 0 }
    );
    assert.equal(stubbornCalls, 1);
    assert.equal(stubbornRes.axesMode, 'FAT_SNF');
    assert.equal(stubbornRes.detectedAxesMode, 'FAT_SNF');
    assert.equal(stubbornRes.summary.validCount, 0);
    assert.equal(stubbornRes.summary.invalidCount, 451);
    assert.ok(stubbornRes.warnings.some((w) => w.includes('SNF_COORDINATES_MISSING_IN_2D_MATRIX')));
    assert.ok(stubbornRes.cells.every((c) => c.reasons.includes('Missing SNF axis value')));

    // Case 3: Compact multi-column fatRows (>2 items/row) without snfValues MUST be rejected (never silently drop cols 2..11)
    const badCompact = expandVisionOcrCandidate(
      {
        milkCategory: 'BUFFALO',
        axesMode: 'FAT_ONLY',
        snfValues: [],
        fatRows: [fatRows[0]],
      },
      'FAT_ONLY'
    );
    assert.equal(badCompact.success, false);
    assert.equal(badCompact.issues[0].path, 'snfValues');

    // Case 4: Strict numeric strings preserve exact decimals (53.55, 69.75) without rounding
    const strExpanded = expandVisionOcrCandidate(
      {
        milkCategory: 'BUFFALO',
        axesMode: 'FAT_SNF',
        snfValues: SNF_HEADERS.map(String),
        fatRows: [
          ['6.0', ...FIRST_ROW_RATES.map((n) => n.toFixed(2))],
          ['10.0', ...LAST_ROW_RATES.map((n) => n.toFixed(2))],
        ],
      },
      'FAT_SNF'
    );
    assert.equal(strExpanded.success, true);
    assert.equal(strExpanded.data.rows.find((r) => r.fat === 6.0 && r.snf === 9.1)?.ratePerLiter, 53.55);
    assert.equal(strExpanded.data.rows.find((r) => r.fat === 10.0 && r.snf === 9.5)?.ratePerLiter, 69.75);
  });

  it('F. classifies Marathi/Devanagari titles, preserves AUTO axes in OCR jobs, and blocks unconfirmed category mismatch on Draft save', async () => {
    assert.equal(sharedTypes.detectMilkCategoryFromDocumentText('म्हैस दूध दरपत्रक'), 'BUFFALO');
    assert.equal(sharedTypes.detectMilkCategoryFromDocumentText('म्हशीचे दूध दरपत्रक'), 'BUFFALO');
    assert.equal(sharedTypes.detectMilkCategoryFromDocumentText('गाय दूध दरपत्रक'), 'COW');
    assert.equal(sharedTypes.detectMilkCategoryFromDocumentText('गायीचे दूध'), 'COW');

    // OcrExtractionJobService preserves undefined targetAxesMode as AUTO (never coerces to FAT_SNF)
    const fakeSvc = new VisionOcrService({
      fetchImpl: async () =>
        buildGeminiResponse({
          milkCategory: 'BUFFALO',
          axesMode: 'FAT_SNF',
          documentTitle: 'विराज डेअरी लिमिटेड, विटा — म्हैस दूध दरपत्रक',
          effectiveDate: '2026-02-22',
          warnings: [],
          snfValues: SNF_HEADERS,
          fatRows: buildVirajExact41x11FatRows(),
          cellNotes: [],
        }),
    });
    const jobSvc = new OcrExtractionJobService(fakeSvc);
    const { job } = await jobSvc.createOrReuseJob({
      organizationId: tenant.orgId,
      createdBy: tenant.adminId,
      requestId: 'req-viraj-auto',
      idempotencyKey: 'idem-viraj-auto-1',
      fileBase64: SAMPLE_JPEG_BASE64,
      mimeType: 'image/jpeg',
      fileName: 'viraj-auto.jpg',
      milkCategory: 'COW',
      targetAxesMode: undefined,
      configOverrides: GEMINI_TEST_CFG,
    });
    assert.equal(job.selectedAxesMode, 'AUTO');
    assert.equal(job.diagnostics.selectedTargetAxesMode, null);
    await new Promise((r) => setTimeout(r, 200));
    const done = await jobSvc.getJob(tenant.orgId, job.jobId);
    assert.equal(done.status, 'COMPLETED');
    assert.equal(done.result.detectedMilkCategory, 'BUFFALO');
    assert.equal(done.result.targetMilkCategory, 'COW');
    assert.equal(done.result.categoryMismatch, true);
    assert.equal(done.result.detectedAxesMode, 'FAT_SNF');
    assert.equal(done.result.axesMismatch, false);
    assert.equal(done.result.requiresAdminReview, true);
    assert.equal(done.result.autoPublished, false);

    // Backend POST /rate-charts/draft blocks unconfirmed COW draft when source was detected as BUFFALO
    const blockedDraft = await api
      .post('/api/v1/rate-charts/draft')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Wrong Category Draft',
        milkCategory: 'COW',
        pricingMode: 'VISION_OCR',
        pricingType: 'GRID',
        axesMode: 'FAT_SNF',
        effectiveDate: '2026-02-22',
        cells: [{ fatPercentage: 6.0, snfPercentage: 8.5, degreePercentage: null, ratePerUnit: 49.3 }],
        ocrSourceMetadata: {
          detectedMilkCategory: 'BUFFALO',
          targetMilkCategory: 'COW',
          categoryMismatch: true,
          categoryMismatchConfirmed: false,
        },
      });
    assert.equal(blockedDraft.status, 400);
    assert.equal(blockedDraft.body.code, 'OCR_CATEGORY_MISMATCH_CONFIRMATION_REQUIRED');

    // Correctly aligned BUFFALO draft succeeds as DRAFT only
    const okDraft = await api
      .post('/api/v1/rate-charts/draft')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Viraj Buffalo FAT_SNF 22-02-2026',
        milkCategory: 'BUFFALO',
        pricingMode: 'VISION_OCR',
        pricingType: 'GRID',
        axesMode: 'FAT_SNF',
        effectiveDate: '2026-02-22',
        cells: buildVirajExact41x11FatRows().flatMap((row) =>
          SNF_HEADERS.map((snf, idx) => ({
            fatPercentage: row[0],
            snfPercentage: snf,
            degreePercentage: null,
            ratePerUnit: row[idx + 1],
          }))
        ),
        ocrSourceMetadata: {
          detectedMilkCategory: 'BUFFALO',
          targetMilkCategory: 'BUFFALO',
          categoryMismatch: false,
          sourceDocumentTitle: 'म्हैस दूध दरपत्रक',
        },
      });
    assert.equal(okDraft.status, 201, JSON.stringify(okDraft.body));
    assert.equal(okDraft.body.data.status, 'DRAFT');
  });
});
