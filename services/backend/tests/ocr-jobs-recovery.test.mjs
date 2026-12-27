import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { app, api, seedIsolatedDairyTenant, tokenService } from './test-harness.mjs';

const {
  resolveVisionOcrConfig,
  VisionOcrService,
} = await import('../dist/integrations/vision/VisionOcrProvider.js');
const {
  validateChartAxesAgainstMeasurementConfig,
} = await import('@dfarm/shared-types');
const {
  OcrExtractionJobService,
} = await import('../dist/application/services/OcrExtractionJobService.js');
const { tenantDbManager } = await import('../dist/infrastructure/database/TenantDatabaseManager.js');

const SAMPLE_JPEG_BASE64 = `data:image/jpeg;base64,${Buffer.from('fake-jpeg-chart-payload').toString('base64')}`;
const SAMPLE_PNG_BASE64 = `data:image/png;base64,${Buffer.from('fake-png-chart-payload').toString('base64')}`;

function buildJsonProviderResponse(payloadObj, model = 'qwen/qwen3.7-flash', status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({
      model,
      choices: [
        {
          finish_reason: 'stop',
          message: {
            content: typeof payloadObj === 'string' ? payloadObj : JSON.stringify(payloadObj),
          },
        },
      ],
    }),
    text: async () => JSON.stringify({ model, payloadObj }),
  };
}

describe('Phase 10 Vision OCR Timeout Recovery, Async Jobs, SSE & Category/Axes Regression', () => {
  let tenantA;
  let tenantB;
  let checkerToken;
  let httpServer;
  let baseHttpUrl;

  before(async () => {
    tenantA = await seedIsolatedDairyTenant({
      dairyName: 'OCR Recovery Co-op A',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });
    tenantB = await seedIsolatedDairyTenant({
      dairyName: 'OCR Recovery Co-op B',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });
    checkerToken = tenantA.adminToken;

    httpServer = http.createServer(app);
    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', resolve);
    });
    const addr = httpServer.address();
    baseHttpUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (httpServer) {
      httpServer.closeAllConnections?.();
      await new Promise((resolve) => httpServer.close(resolve));
    }
  });

  it('eliminates premature 51000ms timeout split and enforces provider timeout + fast deadline success', async () => {
    assert.throws(
      () => resolveVisionOcrConfig(),
      (err) => err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' && err.statusCode === 503
    );
    const defaultCfg = resolveVisionOcrConfig({
      provider: 'GOOGLE_GEMINI',
      apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      apiKey: 'AIzaSyFakeTestKeyForOcrJobsRecovery0001',
      modelId: 'gemini-3.8-flash',
    });
    assert.equal(defaultCfg.timeoutMs, 120000);

    // Provider timeout triggers VISION_OCR_TIMEOUT with structured diagnostics
    const slowTimeoutService = new VisionOcrService({
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          });
        }),
    });

    await assert.rejects(
      () =>
        slowTimeoutService.extractRateMatrix(
          { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
          { provider: 'OPENAI_COMPATIBLE', apiBaseUrl: 'https://api.bazaarlink.ai/v1', apiKey: 'sk-bl-timeout-1', modelId: 'qwen/qwen3.7-flash', timeoutMs: 120 }
        ),
      (err) => {
        assert.equal(err.code, 'VISION_OCR_TIMEOUT');
        assert.equal(err.statusCode, 504);
        assert.equal(err.details.timeoutLayer, 'PROVIDER_HTTP_TIMEOUT');
        assert.equal(err.details.failureLayer, 'PROVIDER_TIMEOUT');
        assert.equal(err.details.retryable, true);
        assert.ok(err.details.providerDurationMs >= 80);
        return true;
      }
    );

    // Response arriving just before deadline succeeds cleanly
    const justInTimeService = new VisionOcrService({
      fetchImpl: async () => {
        await new Promise((r) => setTimeout(r, 45));
        return buildJsonProviderResponse({
          milkCategory: 'COW',
          axesMode: 'FAT_SNF',
          warnings: [],
          snfValues: [8.5, 8.6],
          fatRows: [[3.5, 34.25, 35.10]],
          cellNotes: [],
        });
      },
    });
    const okResult = await justInTimeService.extractRateMatrix(
      { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
      { provider: 'OPENAI_COMPATIBLE', apiBaseUrl: 'https://api.bazaarlink.ai/v1', apiKey: 'sk-bl-ok-1', modelId: 'qwen/qwen3.7-flash', timeoutMs: 2500 }
    );
    assert.equal(okResult.cells.length, 2);
    assert.equal(okResult.diagnostics.providerHttpStatus, 200);
    assert.ok(okResult.diagnostics.providerDurationMs >= 30);

    // Caller AbortController cancellation aborts upstream request cleanly with 499 VISION_OCR_CANCELLED
    const callerController = new AbortController();
    let upstreamAborted = false;
    const cancelService = new VisionOcrService({
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            upstreamAborted = true;
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          });
        }),
    });
    setTimeout(() => callerController.abort(), 35);
    await assert.rejects(
      () =>
        cancelService.extractRateMatrix(
          {
            fileBase64: SAMPLE_JPEG_BASE64,
            mimeType: 'image/jpeg',
            milkCategoryHint: 'COW',
            targetAxesMode: 'FAT_SNF',
            signal: callerController.signal,
          },
          { provider: 'OPENAI_COMPATIBLE', apiBaseUrl: 'https://api.bazaarlink.ai/v1', apiKey: 'sk-bl-cancel-1', modelId: 'qwen/qwen3.7-flash', timeoutMs: 5000 }
        ),
      (err) => err.code === 'VISION_OCR_CANCELLED' && err.statusCode === 499
    );
    assert.equal(upstreamAborted, true);
  });

  it('classifies HTTP 401/403 auth, 429 quota, 5xx, DNS and connection reset errors distinctly without secret leaks', async () => {
    const secretKey = 'sk-bl-super-secret-do-not-leak-9999';

    // 401 Auth failure -> retryable=false, authError=true, redacted
    const authSvc = new VisionOcrService({
      fetchImpl: async () => ({
        ok: false,
        status: 401,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () => JSON.stringify({ error: { message: `Invalid token ${secretKey}` } }),
      }),
    });
    await assert.rejects(
      () =>
        authSvc.extractRateMatrix(
          { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg' },
          { provider: 'OPENAI_COMPATIBLE', apiBaseUrl: 'https://api.bazaarlink.ai/v1', apiKey: secretKey, modelId: 'qwen/qwen3.7-flash' }
        ),
      (err) => {
        assert.equal(err.code, 'VISION_OCR_PROVIDER_ERROR');
        assert.equal(err.details.authError, true);
        assert.equal(err.details.retryable, false);
        assert.equal(err.details.failureLayer, 'PROVIDER_AUTH');
        assert.equal(err.message.includes('9999'), false);
        return true;
      }
    );

    // 429 Quota exceeded -> VISION_OCR_QUOTA_EXCEEDED, retryable=false
    const quotaSvc = new VisionOcrService({
      fetchImpl: async () => ({
        ok: false,
        status: 429,
        headers: new Headers({ 'content-type': 'application/json', 'Retry-After': '45' }),
        text: async () => JSON.stringify({ error: { message: 'Free tier limit exceeded' } }),
      }),
    });
    await assert.rejects(
      () =>
        quotaSvc.extractRateMatrix(
          { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg' },
          { provider: 'OPENAI_COMPATIBLE', apiBaseUrl: 'https://api.bazaarlink.ai/v1', apiKey: secretKey, modelId: 'qwen/qwen3.7-flash' }
        ),
      (err) => {
        assert.equal(err.code, 'VISION_OCR_QUOTA_EXCEEDED');
        assert.equal(err.statusCode, 429);
        assert.equal(err.details.retryable, false);
        return true;
      }
    );

    // 503 upstream -> VISION_OCR_PROVIDER_ERROR, retryable=true
    const srvErrSvc = new VisionOcrService({
      fetchImpl: async () => ({
        ok: false,
        status: 503,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () => JSON.stringify({ error: { message: 'Service temporarily overloaded' } }),
      }),
    });
    await assert.rejects(
      () =>
        srvErrSvc.extractRateMatrix(
          { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg' },
          { provider: 'OPENAI_COMPATIBLE', apiBaseUrl: 'https://api.bazaarlink.ai/v1', apiKey: secretKey, modelId: 'qwen/qwen3.7-flash' }
        ),
      (err) => err.code === 'VISION_OCR_PROVIDER_ERROR' && err.details.retryable === true && err.details.providerHttpStatus === 503
    );

    // Connection reset ECONNRESET
    const resetSvc = new VisionOcrService({
      fetchImpl: async () => {
        const e = new TypeError('fetch failed');
        e.cause = { code: 'ECONNRESET', message: 'read ECONNRESET' };
        throw e;
      },
    });
    await assert.rejects(
      () =>
        resetSvc.extractRateMatrix(
          { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg' },
          { provider: 'OPENAI_COMPATIBLE', apiBaseUrl: 'https://api.bazaarlink.ai/v1', apiKey: secretKey, modelId: 'qwen/qwen3.7-flash' }
        ),
      (err) =>
        err.code === 'VISION_OCR_REQUEST_FAILED' &&
        err.details.failureLayer === 'PROVIDER_CONNECTION_RESET' &&
        err.details.retryable === true
    );

    // DNS ENOTFOUND
    const dnsSvc = new VisionOcrService({
      fetchImpl: async () => {
        const e = new TypeError('fetch failed');
        e.cause = { code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND api.bazaarlink.ai' };
        throw e;
      },
    });
    await assert.rejects(
      () =>
        dnsSvc.extractRateMatrix(
          { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg' },
          { provider: 'OPENAI_COMPATIBLE', apiBaseUrl: 'https://api.bazaarlink.ai/v1', apiKey: secretKey, modelId: 'qwen/qwen3.7-flash' }
        ),
      (err) =>
        err.code === 'VISION_OCR_REQUEST_FAILED' &&
        err.details.failureLayer === 'PROVIDER_DNS' &&
        err.details.retryable === true
    );
  });

  it('normalizes singleton arrays, rejects empty/multi-object/nested schemas, and detects source category/axes independently', async () => {
    const cfg = {
      provider: 'OPENAI_COMPATIBLE',
      apiBaseUrl: 'https://api.bazaarlink.ai/v1',
      apiKey: 'sk-bl-schema-test',
      modelId: 'qwen/qwen3.7-flash',
    };

    // Singleton array wrapper [{...}] representing BUFFALO FAT_SNF_DEGREE chart even when UI asks COW FAT_SNF
    const singletonSvc = new VisionOcrService({
      fetchImpl: async () =>
        buildJsonProviderResponse([
          {
            milkCategory: 'BUFFALO',
            axesMode: 'FAT_SNF_DEGREE',
            documentTitle: 'Gokul Buffalo Milk CLR Chart',
            effectiveDate: '2026-12-01',
            warnings: [],
            rows: [
              { fat: 6.5, snf: 9.0, degree: 28, ratePerLiter: 58.25, confidence: 0.97, rawText: null },
              { fat: 7.0, snf: 9.0, degree: null, ratePerLiter: null, confidence: 0.42, rawText: 'illegible' },
              { fat: 7.5, snf: 9.0, degree: 29, ratePerLiter: 61.50, confidence: 0.45, rawText: 'smudged' },
            ],
          },
        ]),
    });

    const singletonRes = await singletonSvc.extractRateMatrix(
      { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
      cfg
    );
    assert.equal(singletonRes.detectedMilkCategory, 'BUFFALO');
    assert.equal(singletonRes.targetMilkCategory, 'COW');
    assert.equal(singletonRes.categoryMismatch, true);
    assert.equal(singletonRes.detectedAxesMode, 'FAT_SNF_DEGREE');
    assert.equal(singletonRes.axesMismatch, true);
    assert.equal(singletonRes.sourceDocumentTitle, 'Gokul Buffalo Milk CLR Chart');
    assert.equal(singletonRes.cells.length, 3);
    assert.equal(singletonRes.cells[0].status, 'VALID');
    assert.equal(singletonRes.cells[1].status, 'MISSING');
    assert.equal(singletonRes.cells[2].status, 'UNCERTAIN');

    // Reject empty array [] cleanly
    const emptyArrSvc = new VisionOcrService({ fetchImpl: async () => buildJsonProviderResponse([]) });
    await assert.rejects(() => emptyArrSvc.extractRateMatrix({ fileBase64: SAMPLE_PNG_BASE64, mimeType: 'image/png' }, cfg), (err) => {
      assert.equal(err.code, 'VISION_OCR_SCHEMA_MISMATCH');
      return true;
    });

    // Reject multiple-object array [{...}, {...}]
    const multiObjSvc = new VisionOcrService({
      fetchImpl: async () => buildJsonProviderResponse([{ milkCategory: 'COW', rows: [] }, { milkCategory: 'BUFFALO', rows: [] }]),
    });
    await assert.rejects(() => multiObjSvc.extractRateMatrix({ fileBase64: SAMPLE_PNG_BASE64, mimeType: 'image/png' }, cfg), (err) => {
      assert.equal(err.code, 'VISION_OCR_SCHEMA_MISMATCH');
      return true;
    });

    // Reject nested array [[...]]
    const nestedArrSvc = new VisionOcrService({
      fetchImpl: async () => buildJsonProviderResponse([[{ milkCategory: 'COW', rows: [] }]]),
    });
    await assert.rejects(() => nestedArrSvc.extractRateMatrix({ fileBase64: SAMPLE_PNG_BASE64, mimeType: 'image/png' }, cfg), (err) => {
      assert.equal(err.code, 'VISION_OCR_SCHEMA_MISMATCH');
      return true;
    });
  });

  it('supports async OCR jobs: idempotency dedup, tenant isolation, active cancellation, honest restart reconciliation, and SSE routes', async () => {
    let providerCalls = 0;
    const controllableService = new VisionOcrService({
      fetchImpl: (_url, init) =>
        new Promise((resolve, reject) => {
          providerCalls += 1;
          const timer = setTimeout(() => {
            resolve(
              buildJsonProviderResponse({
                milkCategory: 'COW',
                axesMode: 'FAT_ONLY',
                warnings: [],
                snfValues: [],
                fatRows: [[4.0, 38.5]],
                cellNotes: [],
              })
            );
          }, 80);
          init?.signal?.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          });
        }),
    });

    const jobService = new OcrExtractionJobService(controllableService);
    const cfgOverride = {
      provider: 'OPENAI_COMPATIBLE',
      apiBaseUrl: 'https://api.bazaarlink.ai/v1',
      apiKey: 'sk-bl-job-test-1',
      modelId: 'qwen/qwen3.7-flash',
    };

    const { job: job1, deduplicated: d1 } = await jobService.createOrReuseJob({
      organizationId: tenantA.orgId,
      centerId: null,
      createdBy: tenantA.adminId,
      requestId: 'req-dedup-1',
      idempotencyKey: 'idem-same-chart',
      fileBase64: SAMPLE_JPEG_BASE64,
      mimeType: 'image/jpeg',
      fileName: 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg',
      milkCategory: 'COW',
      targetAxesMode: 'FAT_ONLY',
      sourceWidth: 1200,
      sourceHeight: 1600,
      preprocessingDurationMs: 145,
      configOverrides: cfgOverride,
    });
    assert.equal(d1, false);

    // Duplicate concurrent createOrReuseJob reuses the same active jobId cleanly
    const { job: job2, deduplicated: d2 } = await jobService.createOrReuseJob({
      organizationId: tenantA.orgId,
      centerId: null,
      createdBy: tenantA.adminId,
      requestId: 'req-dedup-2',
      idempotencyKey: 'idem-same-chart',
      fileBase64: SAMPLE_JPEG_BASE64,
      mimeType: 'image/jpeg',
      fileName: 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg',
      milkCategory: 'COW',
      targetAxesMode: 'FAT_ONLY',
      configOverrides: cfgOverride,
    });
    assert.equal(d2, true);
    assert.equal(job2.jobId, job1.jobId);

    // Cross-tenant lookup must return null
    const crossTenantJob = await jobService.getJob(tenantB.orgId, job1.jobId);
    assert.equal(crossTenantJob, null);

    // Wait for completion and verify full persisted diagnostics (without raw bytes or secrets)
    await new Promise((r) => setTimeout(r, 240));
    assert.equal(providerCalls, 1);
    const finished = await jobService.getJob(tenantA.orgId, job1.jobId);
    assert.equal(finished.status, 'COMPLETED');
    assert.equal(finished.diagnostics.preprocessingDurationMs, 145);
    assert.equal(finished.diagnostics.sourceWidth, 1200);
    assert.equal(finished.diagnostics.sourceHeight, 1600);
    assert.equal(finished.result.requiresAdminReview, true);
    assert.equal(finished.result.autoPublished, false);

    // Cancel an active slow job cleanly
    const { job: cancelTarget } = await jobService.createOrReuseJob({
      organizationId: tenantA.orgId,
      requestId: 'req-cancel-1',
      idempotencyKey: 'idem-cancel-target',
      fileBase64: SAMPLE_JPEG_BASE64,
      mimeType: 'image/jpeg',
      milkCategory: 'COW',
      targetAxesMode: 'FAT_ONLY',
      configOverrides: cfgOverride,
    });
    const cancelled = await jobService.cancelJob(tenantA.orgId, cancelTarget.jobId);
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal(cancelled.errorCode, 'VISION_OCR_CANCELLED');

    // Simulate backend restart by inserting an in-progress job from another worker_instance_id into tenant DB
    const restartJobId = crypto.randomUUID();
    const tenantDb = await tenantDbManager.getStrictTenantDb(tenantA.orgId);
    await tenantDb.query(
      `INSERT INTO rate_chart_ocr_jobs (
         id, organization_id, center_id, created_by, idempotency_key, status, stage, progress_percent,
         request_id, worker_instance_id, file_name, source_mime_type, source_size_bytes,
         selected_milk_category, selected_axes_mode, diagnostics, expires_at
       ) VALUES (
         $1, $2, NULL, $3, $4, 'PROCESSING', 'PROVIDER_REQUEST', 40,
         'req-old-worker', 'worker-previous-boot-9999', 'old.jpg', 'image/jpeg', 1200,
         'COW', 'FAT_SNF', '{}'::jsonb, NOW() + INTERVAL '30 minutes'
       );`,
      [restartJobId, tenantA.orgId, tenantA.adminId, `idem-restart-${restartJobId}`]
    );

    const freshJobServiceAfterRestart = new OcrExtractionJobService(controllableService);
    const reconciled = await freshJobServiceAfterRestart.getJob(tenantA.orgId, restartJobId);
    assert.equal(reconciled.status, 'FAILED');
    assert.equal(reconciled.errorCode, 'OCR_JOB_INTERRUPTED_BY_RESTART');
    assert.equal(reconciled.retryable, true);

    // Real HTTP SSE endpoint & ticket test for that reconciled terminal job
    const ticketRes = await fetch(`${baseHttpUrl}/api/v1/rate-charts/ocr-jobs/sse-ticket`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tenantA.adminToken}` },
    });
    assert.equal(ticketRes.status, 200);
    const ticketJson = await ticketRes.json();
    assert.ok(ticketJson.ticket);

    // Tenant B must receive 404 for Tenant A's job over HTTP
    const forbiddenJobRes = await api
      .get(`/api/v1/rate-charts/ocr-jobs/${restartJobId}`)
      .set('Authorization', `Bearer ${tenantB.adminToken}`);
    assert.equal(forbiddenJobRes.status, 404);

    // SSE stream with valid ticket emits job_connected + job_failed with diagnostics
    const sseRes = await fetch(
      `${baseHttpUrl}/api/v1/rate-charts/ocr-jobs/${restartJobId}/events?ticket=${encodeURIComponent(ticketJson.ticket)}`,
      { headers: { Accept: 'text/event-stream' } }
    );
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/i);
    const sseBody = await sseRes.text();
    assert.match(sseBody, /event:\s*job_connected/);
    assert.match(sseBody, /event:\s*job_failed/);
    assert.match(sseBody, /OCR_JOB_INTERRUPTED_BY_RESTART/);
  });

  it('completes the Draft -> Submit -> Checker Approve -> Publish workflow without auto-publishing', async () => {
    const draftRes = await api
      .post('/api/v1/rate-charts/draft')
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({
        title: 'OCR Reviewed Cow Chart Draft',
        milkCategory: 'COW',
        pricingMode: 'VISION_OCR',
        pricingType: 'GRID',
        axesMode: 'FAT_SNF',
        baseRatePerLiter: 36.5,
        baseFat: 3.5,
        baseSnf: 8.5,
        minFat: 3.5,
        maxFat: 4.0,
        fatStep: 0.5,
        minSnf: 8.5,
        maxSnf: 9.0,
        snfStep: 0.5,
        effectiveDate: '2026-12-24',
        operatorName: 'Test Primary Admin',
        cells: [
          { fatPercentage: 3.5, snfPercentage: 8.5, ratePerUnit: 36.5 },
          { fatPercentage: 3.5, snfPercentage: 9.0, ratePerUnit: 38.0 },
          { fatPercentage: 4.0, snfPercentage: 8.5, ratePerUnit: 40.5 },
          { fatPercentage: 4.0, snfPercentage: 9.0, ratePerUnit: 42.0 },
        ],
      });
    assert.equal(draftRes.status, 201);
    const versionId = draftRes.body.data.versionId || draftRes.body.data.id;
    assert.equal(draftRes.body.data.status, 'DRAFT');

    const submitRes = await api
      .post(`/api/v1/rate-charts/${versionId}/submit`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({});
    assert.equal(submitRes.status, 200);
    assert.equal(submitRes.body.data.status, 'SUBMITTED');

    const approveRes = await api
      .post(`/api/v1/rate-charts/${versionId}/approve`)
      .set('Authorization', `Bearer ${checkerToken}`)
      .send({});
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.data.status, 'APPROVED');

    const activateRes = await api
      .post(`/api/v1/rate-charts/${versionId}/activate`)
      .set('Authorization', `Bearer ${tenantA.adminToken}`)
      .send({ operatorName: 'Test Primary Admin' });
    assert.equal(activateRes.status, 200);
    assert.equal(activateRes.body.success, true);
  });

  it('extracts 41x11 (451-cell) Viraj Buffalo FAT_SNF compact_matrix cleanly even when global config is FAT_SNF_DEGREE', async () => {
    const snfValues = [8.5, 8.6, 8.7, 8.8, 8.9, 9.0, 9.1, 9.2, 9.3, 9.4, 9.5];
    const fatRows = [];
    for (let i = 0; i <= 40; i++) {
      const fat = Number((6.0 + i * 0.1).toFixed(1));
      const base60 =
        fat <= 6.4
          ? 49.3 + (fat - 6.0) * 3.0
          : fat <= 6.9
            ? 53.6 + (fat - 6.5) * 3.0
            : 55.5 + (fat - 7.0) * 3.0;
      const col89 = fat === 7.0 ? 59.5 : base60 + (fat < 7.0 ? 3.6 : 4.0);
      const col90 = base60 + (fat < 7.0 ? 4.2 : 5.0);
      fatRows.push([
        fat,
        Number(base60.toFixed(2)),
        Number((base60 + 1).toFixed(2)),
        Number((base60 + 2).toFixed(2)),
        Number((base60 + 3).toFixed(2)),
        Number(col89.toFixed(2)),
        Number(col90.toFixed(2)),
        Number((col90 + 0.05).toFixed(2)),
        Number((col90 + 0.1).toFixed(2)),
        Number((col90 + 0.15).toFixed(2)),
        Number((col90 + 0.2).toFixed(2)),
        Number((col90 + 0.25).toFixed(2)),
      ]);
    }

    const requestBodies = [];
    const globalDegreeMc = {
      fatEnabled: true,
      fatRequired: true,
      fatUsedForRate: true,
      snfEnabled: true,
      snfRequired: true,
      snfUsedForRate: true,
      degreeEnabled: true,
      degreeRequired: false,
      degreeUsedForRate: true,
    };

    const adaptiveService = new VisionOcrService({
      fetchImpl: async (_url, init) => {
        requestBodies.push(JSON.parse(init.body));
        return buildJsonProviderResponse({
          documentTitle: 'विराज डेअरी लिमिटेड, विटा — म्हैस दूध दरपत्रक',
          effectiveDate: '2026-02-21',
          milkCategory: 'BUFFALO',
          axesMode: 'FAT_SNF',
          warnings: ['DEGREE_COLUMN_NOT_PRINTED'],
          snfValues,
          fatRows,
          cellNotes: [],
          rows: null,
        });
      },
    });

    const res = await adaptiveService.extractRateMatrix(
      {
        fileBase64: SAMPLE_JPEG_BASE64,
        mimeType: 'image/jpeg',
        fileName: 'viraj-buffalo-41x11.jpg',
        milkCategoryHint: 'BUFFALO',
        targetAxesMode: 'FAT_SNF_DEGREE',
        measurementConfig: globalDegreeMc,
      },
      {
        provider: 'OPENAI_COMPATIBLE',
        apiBaseUrl: 'https://api.bazaarlink.ai/v1',
        apiKey: 'sk-bl-viraj-adaptive-1',
        modelId: 'qwen/qwen3.7-flash',
      }
    );

    // Attempt 1 schema allows snfValues & fatRows cleanly alongside rows under FAT_SNF_DEGREE
    assert.equal(requestBodies.length, 1);
    const schemaProps = requestBodies[0].response_format.json_schema.schema.properties;
    assert.ok(schemaProps.snfValues);
    assert.ok(schemaProps.fatRows);
    assert.ok(schemaProps.rows);

    // All 451 cells extracted intact with exact Viraj Buffalo values
    assert.equal(res.detectedMilkCategory, 'BUFFALO');
    assert.equal(res.detectedAxesMode, 'FAT_SNF');
    assert.equal(res.axesMode, 'FAT_SNF');
    assert.equal(res.printedEffectiveDate, '2026-02-21');
    assert.equal(res.matrixCompleteness.expectedCellCount, 451);
    assert.equal(res.matrixCompleteness.actualCellCount, 451);
    assert.equal(res.matrixCompleteness.isComplete, true);
    assert.equal(res.summary.validCount, 451);
    assert.equal(res.cells.find((c) => c.fatPercentage === 6.0 && c.snfPercentage === 8.5)?.ratePerUnit, 49.3);
    assert.equal(res.cells.find((c) => c.fatPercentage === 6.5 && c.snfPercentage === 9.0)?.ratePerUnit, 57.8);
    assert.equal(res.cells.find((c) => c.fatPercentage === 10.0 && c.snfPercentage === 9.5)?.ratePerUnit, 69.75);

    // Compatible with COW=FAT_SNF_DEGREE + BUFFALO=FAT_SNF global measurement config
    assert.equal(validateChartAxesAgainstMeasurementConfig('FAT_SNF', globalDegreeMc).isCompatible, true);

    // Attempt 1 truncation under FAT_SNF_DEGREE also recovers via Attempt 2 compact_matrix
    let truncCalls = 0;
    const truncRecoveryService = new VisionOcrService({
      fetchImpl: async () => {
        truncCalls += 1;
        if (truncCalls === 1) {
          return {
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: async () => ({
              model: 'qwen/qwen3.7-flash',
              choices: [{ finish_reason: 'length', message: { content: '{"rows":[{"fat":6.0' } }],
            }),
          };
        }
        return buildJsonProviderResponse({
          documentTitle: 'विराज डेअरी लिमिटेड, विटा — म्हैस दूध दरपत्रक',
          effectiveDate: '2026-02-21',
          milkCategory: 'BUFFALO',
          axesMode: 'FAT_SNF',
          warnings: [],
          snfValues,
          fatRows,
          cellNotes: [],
          rows: null,
        });
      },
    });
    const truncRes = await truncRecoveryService.extractRateMatrix(
      {
        fileBase64: SAMPLE_JPEG_BASE64,
        mimeType: 'image/jpeg',
        milkCategoryHint: 'COW',
        targetAxesMode: 'FAT_SNF_DEGREE',
        measurementConfig: globalDegreeMc,
      },
      {
        provider: 'OPENAI_COMPATIBLE',
        apiBaseUrl: 'https://api.bazaarlink.ai/v1',
        apiKey: 'sk-bl-viraj-adaptive-2',
        modelId: 'qwen/qwen3.7-flash',
      }
    );
    assert.equal(truncCalls, 2);
    assert.equal(truncRes.cells.length, 451);
    assert.equal(truncRes.detectedMilkCategory, 'BUFFALO');
    assert.equal(truncRes.categoryMismatch, true);
    assert.equal(truncRes.axesMode, 'FAT_SNF');
  });
});
