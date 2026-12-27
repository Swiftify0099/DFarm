import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app, api, seedIsolatedDairyTenant } from './test-harness.mjs';

const {
  resolveVisionOcrConfig,
  validateVisionOcrConfig,
  parseRetryAfterMs,
  sanitizeUpstreamErrorText,
  GoogleGeminiVisionClient,
  VisionOcrService,
} = await import('../dist/integrations/vision/VisionOcrProvider.js');
const {
  OcrExtractionJobService,
} = await import('../dist/application/services/OcrExtractionJobService.js');

const SAMPLE_JPEG_RAW_BYTES = Buffer.from('fake-cow-whatsapp-jpeg-bytes-for-503-test');
const SAMPLE_JPEG_BASE64 = `data:image/jpeg;base64,${SAMPLE_JPEG_RAW_BYTES.toString('base64')}`;

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const GEMINI_FAKE_KEY = 'AIzaSyFakeTestKeyForUnitTestsOnly000123456';
const BAZAAR_FAKE_KEY = 'sk-bl-fake-test-key-for-503-retry-9999';

function buildOpenAiSuccess(payloadObj, model = 'qwen/qwen3.7-flash') {
  return {
    ok: true,
    status: 200,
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
    text: async () => JSON.stringify(payloadObj),
  };
}

function buildGeminiSuccess(payloadObj, modelVersion = 'gemini-helium', finishReason = 'STOP') {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({
      modelVersion,
      candidates: [
        {
          finishReason,
          content: {
            parts: [
              {
                text: typeof payloadObj === 'string' ? payloadObj : JSON.stringify(payloadObj),
              },
            ],
          },
        },
      ],
    }),
    text: async () => JSON.stringify(payloadObj),
  };
}

function buildHttpErrorResponse(status, bodyObj, extraHeaders = {}) {
  const headers = new Headers({
    'content-type': 'application/json',
    ...extraHeaders,
  });
  return {
    ok: false,
    status,
    headers,
    text: async () => (typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj)),
    json: async () => (typeof bodyObj === 'string' ? JSON.parse(bodyObj) : bodyObj),
  };
}

const VALID_COW_MATRIX = {
  milkCategory: 'COW',
  axesMode: 'FAT_SNF',
  documentTitle: 'Shivshakti Cow Rate Chart',
  effectiveDate: '2026-12-04',
  warnings: [],
  snfValues: [8.5, 8.6],
  fatRows: [
    [3.5, 34.5, 35.25],
    [3.6, 35.0, 35.75],
  ],
  cellNotes: [],
  rows: null,
};

const VALID_COMPAT_CFG = {
  provider: 'OPENAI_COMPATIBLE',
  apiBaseUrl: 'https://api.bazaarlink.ai/v1',
  apiKey: BAZAAR_FAKE_KEY,
  modelId: 'qwen/qwen3.7-flash',
  timeoutMs: 15000,
  maxRetries: 2,
  retryBaseDelayMs: 25,
};

const VALID_GEMINI_CFG = {
  provider: 'GOOGLE_GEMINI',
  apiBaseUrl: GEMINI_API_BASE,
  apiKey: GEMINI_FAKE_KEY,
  modelId: 'gemini-helium',
  timeoutMs: 15000,
  maxRetries: 2,
  retryBaseDelayMs: 25,
};

describe('Vision OCR HTTP 503 Bounded Retry, Diagnostics & Native Google Gemini Integration', () => {
  let tenantA;
  let tenantB;
  let httpServer;
  let baseHttpUrl;

  before(async () => {
    tenantA = await seedIsolatedDairyTenant({
      dairyName: 'Shivshakti Milk Test Co-op A',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });
    tenantB = await seedIsolatedDairyTenant({
      dairyName: 'Other Isolated Co-op B',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });
    httpServer = http.createServer(app);
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    baseHttpUrl = `http://127.0.0.1:${httpServer.address().port}`;
  });

  after(async () => {
    if (httpServer) {
      httpServer.closeAllConnections?.();
      await new Promise((resolve) => httpServer.close(resolve));
    }
  });

  it('1. retries HTTP 503 once and succeeds on attempt 2 with retryCount=1 and progress events', async () => {
    let calls = 0;
    const progressEvents = [];
    const svc = new VisionOcrService({
      fetchImpl: async () => {
        calls += 1;
        if (calls === 1) {
          return buildHttpErrorResponse(503, {
            error: { code: 'UNAVAILABLE', message: 'Backend overloaded temporarily' },
          });
        }
        return buildOpenAiSuccess(VALID_COW_MATRIX);
      },
    });

    const result = await svc.extractRateMatrix(
      {
        fileBase64: SAMPLE_JPEG_BASE64,
        mimeType: 'image/jpeg',
        fileName: 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg',
        milkCategoryHint: 'COW',
        targetAxesMode: 'FAT_SNF',
        onProgress: (p) => progressEvents.push(p),
      },
      VALID_COMPAT_CFG
    );

    assert.equal(calls, 2);
    assert.equal(result.milkCategory, 'COW');
    assert.equal(result.cells.length, 4);
    assert.equal(result.diagnostics.retryCount, 1);
    assert.equal(result.diagnostics.attemptNumber, 2);
    assert.equal(result.diagnostics.maxAttempts, 3);
    assert.equal(result.diagnostics.providerHttpStatus, 200);
    assert.equal(result.diagnostics.retryable, false);

    assert.deepEqual(
      progressEvents.map((p) => p.stage),
      ['PROVIDER_REQUEST', 'RETRYING', 'PROVIDER_REQUEST', 'VALIDATING_MATRIX']
    );
    assert.equal(progressEvents[1].lastHttpStatus, 503);
    assert.equal(progressEvents[1].attempt, 2);
    assert.equal(progressEvents[1].maxAttempts, 3);
  });

  it('2. retries HTTP 503 twice and succeeds on attempt 3 with retryCount=2', async () => {
    let calls = 0;
    const progressEvents = [];
    const svc = new VisionOcrService({
      fetchImpl: async () => {
        calls += 1;
        if (calls <= 2) {
          return buildHttpErrorResponse(503, { error: { message: 'Temporary 503' } });
        }
        return buildOpenAiSuccess(VALID_COW_MATRIX);
      },
    });

    const result = await svc.extractRateMatrix(
      {
        fileBase64: SAMPLE_JPEG_BASE64,
        mimeType: 'image/jpeg',
        milkCategoryHint: 'COW',
        targetAxesMode: 'FAT_SNF',
        onProgress: (p) => progressEvents.push(p),
      },
      VALID_COMPAT_CFG
    );

    assert.equal(calls, 3);
    assert.equal(result.diagnostics.retryCount, 2);
    assert.equal(result.diagnostics.attemptNumber, 3);
    assert.equal(result.diagnostics.providerHttpStatus, 200);
    assert.equal(result.diagnostics.retryable, false);
    assert.deepEqual(
      progressEvents.map((p) => p.stage),
      ['PROVIDER_REQUEST', 'RETRYING', 'PROVIDER_REQUEST', 'RETRYING', 'PROVIDER_REQUEST', 'VALIDATING_MATRIX']
    );
  });

  it('3. exhausts all 3 attempts on persistent HTTP 503 with retryCount=2, retryable=true and safe upstream diagnostics', async () => {
    let calls = 0;
    const svc = new VisionOcrService({
      fetchImpl: async () => {
        calls += 1;
        return buildHttpErrorResponse(503, {
          error: {
            status: 'UNAVAILABLE',
            message: `Model temporarily overloaded; key=${BAZAAR_FAKE_KEY} img=${SAMPLE_JPEG_BASE64}`,
          },
        });
      },
    });

    await assert.rejects(
      () =>
        svc.extractRateMatrix(
          {
            fileBase64: SAMPLE_JPEG_BASE64,
            mimeType: 'image/jpeg',
            milkCategoryHint: 'COW',
            targetAxesMode: 'FAT_SNF',
          },
          VALID_COMPAT_CFG
        ),
      (err) => {
        assert.equal(err.code, 'VISION_OCR_PROVIDER_ERROR');
        assert.equal(err.details.providerHttpStatus, 503);
        assert.equal(err.details.failureLayer, 'PROVIDER_UPSTREAM_5XX');
        assert.equal(err.details.retryable, true);
        assert.equal(err.details.retryCount, 2);
        assert.equal(err.details.attemptNumber, 3);
        assert.equal(err.details.maxAttempts, 3);
        assert.equal(err.details.provider, 'OPENAI_COMPATIBLE');
        assert.equal(err.details.providerHost, 'api.bazaarlink.ai');
        assert.equal(err.details.modelId, 'qwen/qwen3.7-flash');
        assert.equal(err.details.upstreamErrorCode, 'UNAVAILABLE');
        // No secret key or base64 leaked anywhere
        const serialized = JSON.stringify({ message: err.message, details: err.details });
        assert.equal(serialized.includes(BAZAAR_FAKE_KEY), false);
        assert.equal(serialized.includes(SAMPLE_JPEG_RAW_BYTES.toString('base64')), false);
        return true;
      }
    );
    assert.equal(calls, 3);
  });

  it('4 & 5. respects numeric and HTTP-date Retry-After headers', async () => {
    // Unit-check HTTP-date parsing
    const futureHttpDate = new Date(Date.now() + 2000).toUTCString();
    const parsedDateMs = parseRetryAfterMs(futureHttpDate);
    assert.ok(parsedDateMs !== undefined && parsedDateMs >= 500 && parsedDateMs <= 3000);
    assert.equal(parseRetryAfterMs('2'), 2000);
    assert.equal(parseRetryAfterMs('0'), 0);

    // Numeric Retry-After end-to-end delay verification
    const callTimes = [];
    const numericSvc = new VisionOcrService({
      fetchImpl: async () => {
        callTimes.push(Date.now());
        if (callTimes.length === 1) {
          return buildHttpErrorResponse(503, { error: { message: 'Busy' } }, { 'Retry-After': '0.12' });
        }
        return buildOpenAiSuccess(VALID_COW_MATRIX);
      },
    });
    const okNumeric = await numericSvc.extractRateMatrix(
      { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
      { ...VALID_COMPAT_CFG, retryBaseDelayMs: 5 }
    );
    assert.equal(okNumeric.diagnostics.retryCount, 1);
    assert.ok(callTimes[1] - callTimes[0] >= 100);

    // HTTP-date Retry-After end-to-end delay verification
    const dateTimes = [];
    const progressWithDelay = [];
    const dateSvc = new VisionOcrService({
      fetchImpl: async () => {
        dateTimes.push(Date.now());
        if (dateTimes.length === 1) {
          const retryDate = new Date(Date.now() + 1000).toUTCString();
          return buildHttpErrorResponse(503, { error: { message: 'Busy' } }, { 'Retry-After': retryDate });
        }
        return buildOpenAiSuccess(VALID_COW_MATRIX);
      },
    });
    await dateSvc.extractRateMatrix(
      {
        fileBase64: SAMPLE_JPEG_BASE64,
        mimeType: 'image/jpeg',
        milkCategoryHint: 'COW',
        targetAxesMode: 'FAT_SNF',
        onProgress: (p) => progressWithDelay.push(p),
      },
      { ...VALID_COMPAT_CFG, retryBaseDelayMs: 5 }
    );
    const retryingEvt = progressWithDelay.find((p) => p.stage === 'RETRYING');
    assert.ok(retryingEvt);
    assert.ok(retryingEvt.nextRetryDelayMs > 0 && retryingEvt.nextRetryDelayMs <= 2000);
  });

  it('6. cancels cleanly during retry delay without making a second provider request and keeps retryCount=0', async () => {
    const controller = new AbortController();
    let calls = 0;
    const svc = new VisionOcrService({
      fetchImpl: async () => {
        calls += 1;
        setTimeout(() => controller.abort(), 30);
        return buildHttpErrorResponse(503, { error: { message: 'Temporary 503' } }, { 'Retry-After': '5' });
      },
    });

    await assert.rejects(
      () =>
        svc.extractRateMatrix(
          {
            fileBase64: SAMPLE_JPEG_BASE64,
            mimeType: 'image/jpeg',
            signal: controller.signal,
          },
          { ...VALID_COMPAT_CFG, retryBaseDelayMs: 5000 }
        ),
      (err) => {
        assert.equal(err.code, 'VISION_OCR_CANCELLED');
        assert.equal(err.statusCode, 499);
        assert.equal(err.details.retryCount, 0);
        return true;
      }
    );
    assert.equal(calls, 1);
  });

  it('7, 8, 9 & 10. does NOT auto-retry HTTP 401, 402, or 403, and preserves HTTP 400 recovery behavior', async () => {
    for (const [status, expectedCode] of [
      [401, 'VISION_OCR_PROVIDER_ERROR'],
      [402, 'VISION_OCR_INSUFFICIENT_CREDITS'],
      [403, 'VISION_OCR_PROVIDER_ERROR'],
    ]) {
      let calls = 0;
      const svc = new VisionOcrService({
        fetchImpl: async () => {
          calls += 1;
          return buildHttpErrorResponse(status, { error: { message: `Denied ${status}` } });
        },
      });
      await assert.rejects(
        () => svc.extractRateMatrix({ fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg' }, VALID_COMPAT_CFG),
        (err) => {
          assert.equal(err.code, expectedCode);
          assert.equal(err.details.retryable, false);
          assert.equal(err.details.retryCount, 0);
          return true;
        }
      );
      assert.equal(calls, 1, `HTTP ${status} must not auto-retry`);
    }

    // HTTP 400 on OPENAI_COMPATIBLE preserves existing single fallback recovery attempt
    let badReqCalls = 0;
    const compat400Svc = new VisionOcrService({
      fetchImpl: async () => {
        badReqCalls += 1;
        if (badReqCalls === 1) {
          return buildHttpErrorResponse(400, { error: { message: 'Unsupported reasoning parameter' } });
        }
        return buildOpenAiSuccess(VALID_COW_MATRIX);
      },
    });
    const recovered400 = await compat400Svc.extractRateMatrix(
      { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
      VALID_COMPAT_CFG
    );
    assert.equal(badReqCalls, 2);
    assert.equal(recovered400.diagnostics.retryCount, 1);

    // HTTP 400 on GOOGLE_GEMINI must NOT auto-retry (validation error)
    let gemini400Calls = 0;
    const gemini400Svc = new VisionOcrService({
      fetchImpl: async () => {
        gemini400Calls += 1;
        return buildHttpErrorResponse(400, { error: { status: 'INVALID_ARGUMENT', message: 'Invalid image bytes' } });
      },
    });
    await assert.rejects(
      () => gemini400Svc.extractRateMatrix({ fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg' }, VALID_GEMINI_CFG),
      (err) => err.code === 'VISION_OCR_PROVIDER_ERROR' && err.details.providerHttpStatus === 400 && err.details.retryable === false
    );
    assert.equal(gemini400Calls, 1);
  });

  it('11, 12 & 13. retries transient network connection resets, preserves timeouts, and redacts API keys & base64', async () => {
    let resetCalls = 0;
    const resetSvc = new VisionOcrService({
      fetchImpl: async () => {
        resetCalls += 1;
        if (resetCalls === 1) {
          const e = new TypeError('fetch failed');
          e.cause = { code: 'ECONNRESET', message: 'socket hang up' };
          throw e;
        }
        return buildOpenAiSuccess(VALID_COW_MATRIX);
      },
    });
    const resetOk = await resetSvc.extractRateMatrix(
      { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
      VALID_COMPAT_CFG
    );
    assert.equal(resetCalls, 2);
    assert.equal(resetOk.diagnostics.retryCount, 1);

    // Timeout is NOT masked or retried blindly
    let timeoutCalls = 0;
    const timeoutSvc = new VisionOcrService({
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          timeoutCalls += 1;
          init?.signal?.addEventListener('abort', () => {
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          });
        }),
    });
    await assert.rejects(
      () =>
        timeoutSvc.extractRateMatrix(
          { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg' },
          { ...VALID_COMPAT_CFG, timeoutMs: 100 }
        ),
      (err) => err.code === 'VISION_OCR_TIMEOUT' && err.statusCode === 504 && err.details.retryCount === 0
    );
    assert.equal(timeoutCalls, 1);

    const sanitized = sanitizeUpstreamErrorText(
      `x-goog-api-key: ${GEMINI_FAKE_KEY} and image=${SAMPLE_JPEG_BASE64}`
    );
    assert.equal(sanitized.includes(GEMINI_FAKE_KEY), false);
    assert.equal(sanitized.includes(SAMPLE_JPEG_RAW_BYTES.toString('base64')), false);
  });

  it('validates GOOGLE_GEMINI config and tests native generateContent endpoint, x-goog-api-key, inline_data, parsing, blocks, 401/429/503/timeout/cancel', async () => {
    const prevEnv = {
      VISION_OCR_PROVIDER: process.env.VISION_OCR_PROVIDER,
      VISION_OCR_BASE_URL: process.env.VISION_OCR_BASE_URL,
      VISION_OCR_API_KEY: process.env.VISION_OCR_API_KEY,
      VISION_OCR_MODEL_ID: process.env.VISION_OCR_MODEL_ID,
      VISION_OCR_MAX_RETRIES: process.env.VISION_OCR_MAX_RETRIES,
    };
    try {
      process.env.VISION_OCR_PROVIDER = 'GOOGLE_GEMINI';
      delete process.env.VISION_OCR_BASE_URL;
      process.env.VISION_OCR_API_KEY = GEMINI_FAKE_KEY;
      process.env.VISION_OCR_MODEL_ID = 'gemini-helium';
      process.env.VISION_OCR_MAX_RETRIES = '2';

      // Missing VISION_OCR_BASE_URL must fail explicitly instead of silently defaulting
      assert.throws(
        () => resolveVisionOcrConfig(),
        (err) => err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' && err.statusCode === 503
      );

      process.env.VISION_OCR_BASE_URL = GEMINI_API_BASE;
      const resolved = resolveVisionOcrConfig();
      assert.equal(resolved.provider, 'GOOGLE_GEMINI');
      assert.equal(resolved.apiBaseUrl, GEMINI_API_BASE);
      assert.equal(resolved.maxRetries, 2);
      assert.doesNotThrow(() => validateVisionOcrConfig(resolved));

      // Mismatch: GOOGLE_GEMINI with /openai URL rejected
      assert.throws(
        () =>
          validateVisionOcrConfig({
            ...resolved,
            apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
          }),
        (err) => err.code === 'VISION_OCR_PROVIDER_MISMATCH'
      );

      // Mismatch: Google AI Studio key sent to OpenAI rejected
      assert.throws(
        () =>
          validateVisionOcrConfig({
            provider: 'OPENAI',
            apiBaseUrl: 'https://api.openai.com/v1',
            apiKey: GEMINI_FAKE_KEY,
            modelId: 'gpt-4.1-mini',
            timeoutMs: 10000,
            maxFileBytes: 1000000,
          }),
        (err) => err.code === 'VISION_OCR_PROVIDER_MISMATCH'
      );
    } finally {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }

    // Native request structure & response parsing
    const captured = [];
    const geminiSvc = new VisionOcrService({
      fetchImpl: async (url, init) => {
        captured.push({ url, headers: init.headers, body: JSON.parse(init.body) });
        return buildGeminiSuccess(VALID_COW_MATRIX, 'gemini-helium');
      },
    });
    const okRes = await geminiSvc.extractRateMatrix(
      {
        fileBase64: SAMPLE_JPEG_BASE64,
        mimeType: 'image/jpeg',
        fileName: 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg',
        milkCategoryHint: 'COW',
        targetAxesMode: 'FAT_SNF',
      },
      VALID_GEMINI_CFG
    );
    assert.equal(captured.length, 1);
    assert.equal(
      captured[0].url,
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-helium:generateContent'
    );
    assert.equal(captured[0].headers['x-goog-api-key'], GEMINI_FAKE_KEY);
    assert.equal(captured[0].headers['Authorization'], undefined);
    assert.deepEqual(captured[0].body.contents[0].parts[0], {
      inline_data: {
        mime_type: 'image/jpeg',
        data: SAMPLE_JPEG_RAW_BYTES.toString('base64'),
      },
    });
    assert.ok(captured[0].body.contents[0].parts[1].text.includes('milkCategoryHint=COW'));
    assert.equal(captured[0].body.generationConfig.responseMimeType, 'application/json');
    assert.equal(okRes.provider, 'GOOGLE_GEMINI');
    assert.equal(okRes.diagnostics.providerHost, 'generativelanguage.googleapis.com');
    assert.equal(okRes.cells.length, 4);

    // Empty candidate response
    const emptyGemini = new VisionOcrService({
      client: new GoogleGeminiVisionClient(async () => ({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [] } }] }),
      })),
    });
    await assert.rejects(
      () => emptyGemini.extractRateMatrix({ fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg' }, { ...VALID_GEMINI_CFG, maxRetries: 0 }),
      (err) => err.code === 'VISION_OCR_EMPTY_RESPONSE'
    );

    // Blocked response (SAFETY) -> no retry
    let blockedCalls = 0;
    const blockedGemini = new VisionOcrService({
      fetchImpl: async () => {
        blockedCalls += 1;
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({ candidates: [{ finishReason: 'SAFETY', content: { parts: [] } }] }),
        };
      },
    });
    await assert.rejects(
      () => blockedGemini.extractRateMatrix({ fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg' }, VALID_GEMINI_CFG),
      (err) => err.code === 'VISION_OCR_PROVIDER_ERROR' && err.details.failureLayer === 'PROVIDER_CONTENT_BLOCKED' && err.details.retryable === false
    );
    assert.equal(blockedCalls, 1);

    // Native 401 -> no retry
    let g401Calls = 0;
    const g401Svc = new VisionOcrService({
      fetchImpl: async () => {
        g401Calls += 1;
        return buildHttpErrorResponse(401, { error: { status: 'UNAUTHENTICATED', message: `Invalid ${GEMINI_FAKE_KEY}` } });
      },
    });
    await assert.rejects(
      () => g401Svc.extractRateMatrix({ fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg' }, VALID_GEMINI_CFG),
      (err) => err.details.authError === true && err.details.retryable === false && !JSON.stringify(err.details).includes(GEMINI_FAKE_KEY)
    );
    assert.equal(g401Calls, 1);

    // Native 429 -> quota error, no retry
    let g429Calls = 0;
    const g429Svc = new VisionOcrService({
      fetchImpl: async () => {
        g429Calls += 1;
        return buildHttpErrorResponse(429, { error: { status: 'RESOURCE_EXHAUSTED', message: 'Rate limit' } }, { 'Retry-After': '30' });
      },
    });
    await assert.rejects(
      () => g429Svc.extractRateMatrix({ fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg' }, VALID_GEMINI_CFG),
      (err) => err.code === 'VISION_OCR_QUOTA_EXCEEDED' && err.details.retryable === false
    );
    assert.equal(g429Calls, 1);

    // Native 503 -> retries and succeeds with retryCount=1
    let g503Calls = 0;
    const g503Svc = new VisionOcrService({
      fetchImpl: async () => {
        g503Calls += 1;
        if (g503Calls === 1) {
          return buildHttpErrorResponse(503, { error: { status: 'UNAVAILABLE', message: 'Model busy' } });
        }
        return buildGeminiSuccess(VALID_COW_MATRIX, 'gemini-helium');
      },
    });
    const g503Res = await g503Svc.extractRateMatrix(
      { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
      VALID_GEMINI_CFG
    );
    assert.equal(g503Calls, 2);
    assert.equal(g503Res.diagnostics.retryCount, 1);
    assert.equal(g503Res.provider, 'GOOGLE_GEMINI');
  });

  it('keeps one jobId/requestId across retries, persists RETRYING & exhausted state, enforces tenant isolation, and streams matching SSE/polling state', async () => {
    let calls = 0;
    const retryThenOkSvc = new VisionOcrService({
      fetchImpl: async () => {
        calls += 1;
        if (calls === 1) {
          return buildHttpErrorResponse(503, { error: { status: 'UNAVAILABLE', message: 'Overloaded' } });
        }
        return buildGeminiSuccess(VALID_COW_MATRIX, 'gemini-helium');
      },
    });

    const jobService = new OcrExtractionJobService(retryThenOkSvc);
    const { job } = await jobService.createOrReuseJob({
      organizationId: tenantA.orgId,
      createdBy: tenantA.adminId,
      requestId: 'req-retry-job-1',
      idempotencyKey: 'idem-retry-job-1',
      fileBase64: SAMPLE_JPEG_BASE64,
      mimeType: 'image/jpeg',
      fileName: 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg',
      milkCategory: 'COW',
      targetAxesMode: 'FAT_SNF',
      configOverrides: { ...VALID_GEMINI_CFG, retryBaseDelayMs: 60 },
    });

    const originalJobId = job.jobId;
    await new Promise((r) => setTimeout(r, 250));

    const doneJob = await jobService.getJob(tenantA.orgId, originalJobId);
    assert.equal(doneJob.jobId, originalJobId);
    assert.equal(doneJob.requestId, 'req-retry-job-1');
    assert.equal(doneJob.status, 'COMPLETED');
    assert.equal(doneJob.retryCount, 1);
    assert.equal(doneJob.diagnostics.provider, 'GOOGLE_GEMINI');
    assert.equal(doneJob.diagnostics.providerHost, 'generativelanguage.googleapis.com');
    assert.equal(doneJob.diagnostics.attemptNumber, 2);
    assert.equal(doneJob.diagnostics.maxAttempts, 3);
    assert.equal(doneJob.result.requiresAdminReview, true);
    assert.equal(doneJob.result.autoPublished, false);
    assert.equal(await jobService.getJob(tenantB.orgId, originalJobId), null);

    // Exhausted 503 job persists final diagnostics accurately
    const always503Svc = new VisionOcrService({
      fetchImpl: async () =>
        buildHttpErrorResponse(503, { error: { status: 'UNAVAILABLE', message: 'Still unavailable' } }),
    });
    const failingJobService = new OcrExtractionJobService(always503Svc);
    const { job: failJob } = await failingJobService.createOrReuseJob({
      organizationId: tenantA.orgId,
      createdBy: tenantA.adminId,
      requestId: 'req-exhaust-503',
      idempotencyKey: 'idem-exhaust-503',
      fileBase64: SAMPLE_JPEG_BASE64,
      mimeType: 'image/jpeg',
      milkCategory: 'COW',
      targetAxesMode: 'FAT_SNF',
      configOverrides: { ...VALID_GEMINI_CFG, retryBaseDelayMs: 15 },
    });

    await new Promise((r) => setTimeout(r, 250));
    const exhausted = await failingJobService.getJob(tenantA.orgId, failJob.jobId);
    assert.equal(exhausted.status, 'FAILED');
    assert.equal(exhausted.retryCount, 2);
    assert.equal(exhausted.providerHttpStatus, 503);
    assert.equal(exhausted.failureLayer, 'PROVIDER_UPSTREAM_5XX');
    assert.equal(exhausted.retryable, true);
    assert.equal(exhausted.diagnostics.attemptNumber, 3);
    assert.equal(exhausted.diagnostics.maxAttempts, 3);
    assert.equal(exhausted.diagnostics.upstreamErrorCode, 'UNAVAILABLE');
    assert.equal(exhausted.diagnostics.upstreamErrorMessage, 'Still unavailable');

    // Verify HTTP tenant isolation for job read
    const crossTenantResp = await api
      .get(`/api/v1/rate-charts/ocr-jobs/${failJob.jobId}`)
      .set('Authorization', `Bearer ${tenantB.adminToken}`);
    assert.equal(crossTenantResp.status, 404);
    assert.ok(baseHttpUrl);
  });

  it('retries mid-stream SSE HTTP 503 error events with full sanitized diagnostics on OPENAI_COMPATIBLE endpoints', async () => {
    let callCount = 0;
    const sse503Svc = new VisionOcrService({
      fetchImpl: async () => {
        callCount += 1;
        if (callCount === 1) {
          const encoder = new TextEncoder();
          const stream = new ReadableStream({
            start(controller) {
              controller.enqueue(
                encoder.encode(
                  `data: ${JSON.stringify({
                    model: 'gemini-helium',
                    error: {
                      code: 503,
                      status: 'UNAVAILABLE',
                      message: `Upstream overloaded Bearer ${GEMINI_FAKE_KEY}`,
                    },
                  })}\n\n`
                )
              );
              controller.close();
            },
          });
          return {
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'text/event-stream' }),
            body: stream,
          };
        }
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            model: 'gemini-helium',
            choices: [
              {
                finish_reason: 'stop',
                message: { content: JSON.stringify(VALID_COW_MATRIX) },
              },
            ],
          }),
        };
      },
    });

    const result = await sse503Svc.extractRateMatrix(
      { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
      {
        provider: 'OPENAI_COMPATIBLE',
        apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        apiKey: GEMINI_FAKE_KEY,
        modelId: 'gemini-helium',
        timeoutMs: 15000,
        maxRetries: 2,
        retryBaseDelayMs: 20,
      }
    );

    assert.equal(callCount, 2);
    assert.equal(result.diagnostics.retryCount, 1);
    assert.equal(result.diagnostics.attemptNumber, 2);
    assert.equal(result.diagnostics.maxAttempts, 3);
    assert.equal(result.diagnostics.providerHost, 'generativelanguage.googleapis.com');
    assert.equal(result.cells.length, 4);

    // Exhausted mid-stream 503 surfaces sanitized diagnostics without leaking API key
    const alwaysSse503Svc = new VisionOcrService({
      fetchImpl: async () => {
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  model: 'gemini-helium',
                  error: {
                    code: 503,
                    status: 'UNAVAILABLE',
                    message: `Service busy with key ${GEMINI_FAKE_KEY}`,
                  },
                })}\n\n`
              )
            );
            controller.close();
          },
        });
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'text/event-stream' }),
          body: stream,
        };
      },
    });

    await assert.rejects(
      () =>
        alwaysSse503Svc.extractRateMatrix(
          { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
          {
            provider: 'OPENAI_COMPATIBLE',
            apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
            apiKey: GEMINI_FAKE_KEY,
            modelId: 'gemini-helium',
            timeoutMs: 15000,
            maxRetries: 1,
            retryBaseDelayMs: 15,
          }
        ),
      (err) => {
        assert.equal(err.code, 'VISION_OCR_PROVIDER_ERROR');
        assert.equal(err.details.providerHttpStatus, 503);
        assert.equal(err.details.failureLayer, 'PROVIDER_UPSTREAM_5XX');
        assert.equal(err.details.providerHost, 'generativelanguage.googleapis.com');
        assert.equal(err.details.retryable, true);
        assert.equal(err.details.retryCount, 1);
        assert.equal(err.details.attemptNumber, 2);
        assert.equal(err.details.maxAttempts, 2);
        assert.equal(err.details.streamed, true);
        assert.equal(err.details.upstreamErrorCode, 'UNAVAILABLE');
        assert.ok(!String(err.details.upstreamErrorMessage || '').includes(GEMINI_FAKE_KEY));
        return true;
      }
    );
  });

  it('recovers from persistent gemini-helium HTTP 503 via native GOOGLE_GEMINI protocol fallback, reasoning_effort=low, and Gemini fallback models without affecting BazaarLink', async () => {
    // 1. Default fallback config & safety boundaries
    const prevEnv = {
      VISION_OCR_FALLBACK_MODELS: process.env.VISION_OCR_FALLBACK_MODELS,
      VISION_OCR_THINKING_LEVEL: process.env.VISION_OCR_THINKING_LEVEL,
    };
    try {
      delete process.env.VISION_OCR_FALLBACK_MODELS;
      delete process.env.VISION_OCR_THINKING_LEVEL;

      const geminiCompatCfg = resolveVisionOcrConfig({
        provider: 'OPENAI_COMPATIBLE',
        apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        apiKey: GEMINI_FAKE_KEY,
        modelId: 'gemini-helium',
      });
      assert.deepEqual(geminiCompatCfg.fallbackModels, ['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
      assert.equal(geminiCompatCfg.thinkingLevel, 'low');

      const bazaarCfg = resolveVisionOcrConfig(VALID_COMPAT_CFG);
      assert.deepEqual(bazaarCfg.fallbackModels, []);
      assert.equal(bazaarCfg.thinkingLevel, undefined);

      // Explicit VISION_OCR_FALLBACK_MODELS=none disables Gemini auto-fallback
      process.env.VISION_OCR_FALLBACK_MODELS = 'none';
      const disabledFbCfg = resolveVisionOcrConfig({
        provider: 'GOOGLE_GEMINI',
        apiBaseUrl: GEMINI_API_BASE,
        apiKey: GEMINI_FAKE_KEY,
        modelId: 'gemini-helium',
      });
      assert.deepEqual(disabledFbCfg.fallbackModels, []);

      // BazaarLink blocks auto/auto:free inside fallbackModels
      assert.throws(
        () =>
          validateVisionOcrConfig({
            ...VALID_COMPAT_CFG,
            fallbackModels: ['auto:free'],
          }),
        (err) => err.code === 'VISION_OCR_PAID_FALLBACK_BLOCKED'
      );
    } finally {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }

    // 2. Non-SSE 503 on OPENAI_COMPATIBLE gemini-helium -> Attempt 2 native gemini-helium (503) -> Attempt 3 native gemini-3.8-flash (200)
    const requests = [];
    const fallbackSvc = new VisionOcrService({
      fetchImpl: async (url, init) => {
        const body = JSON.parse(init.body);
        requests.push({ url, headers: init.headers, body });
        if (requests.length <= 2) {
          return {
            ok: false,
            status: 503,
            statusText: 'Service Unavailable',
            headers: new Headers({ 'content-type': 'text/html' }),
            text: async () => '<html><body><h1>503 Service Unavailable</h1><p>Overloaded</p></body></html>',
          };
        }
        return buildGeminiSuccess(VALID_COW_MATRIX, 'gemini-3.8-flash');
      },
    });

    const recovered = await fallbackSvc.extractRateMatrix(
      {
        fileBase64: SAMPLE_JPEG_BASE64,
        mimeType: 'image/jpeg',
        fileName: 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg',
        milkCategoryHint: 'COW',
        targetAxesMode: 'FAT_SNF',
      },
      resolveVisionOcrConfig({
        provider: 'OPENAI_COMPATIBLE',
        apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        apiKey: GEMINI_FAKE_KEY,
        modelId: 'gemini-helium',
        timeoutMs: 30000,
        maxRetries: 2,
        retryBaseDelayMs: 15,
      })
    );

    assert.equal(requests.length, 3);
    // Attempt 1: OpenAI compat with reasoning_effort=low
    assert.equal(requests[0].url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    assert.equal(requests[0].body.model, 'gemini-helium');
    assert.equal(requests[0].body.reasoning_effort, 'low');
    // Attempt 2: Native Google Gemini with same model gemini-helium
    assert.equal(requests[1].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-helium:generateContent');
    assert.equal(requests[1].headers['x-goog-api-key'], GEMINI_FAKE_KEY);
    // Attempt 3: Native Google Gemini with fallback model gemini-3.8-flash
    assert.equal(requests[2].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
    assert.equal(recovered.provider, 'GOOGLE_GEMINI');
    assert.equal(recovered.modelId, 'gemini-3.8-flash');
    assert.equal(recovered.diagnostics.primaryModelId, 'gemini-helium');
    assert.equal(recovered.diagnostics.fallbackModelUsed, true);
    assert.equal(recovered.diagnostics.protocolFallbackUsed, true);
    assert.deepEqual(recovered.diagnostics.attemptedModels, ['gemini-helium', 'gemini-3.8-flash']);
    assert.equal(recovered.diagnostics.retryCount, 2);
    assert.equal(recovered.diagnostics.attemptNumber, 3);
    assert.ok(recovered.warnings.some((w) => w.includes('OCR_MODEL_FALLBACK')));

    // 3. Fallback model 404 advances to next fallback model (gemini-3.5-flash-lite) when maxRetries=3
    const cascadeUrls = [];
    const cascadeSvc = new VisionOcrService({
      fetchImpl: async (url, init) => {
        cascadeUrls.push(url);
        const body = JSON.parse(init.body || '{}');
        const targetModel = body.model || url;
        if (String(targetModel).includes('gemini-helium')) {
          return buildHttpErrorResponse(503, { error: { status: 'UNAVAILABLE', message: 'Busy' } });
        }
        if (String(targetModel).includes('gemini-3.8-flash')) {
          return buildHttpErrorResponse(404, { error: { status: 'NOT_FOUND', message: 'Model not enabled' } });
        }
        return buildGeminiSuccess(VALID_COW_MATRIX, 'gemini-3.5-flash-lite');
      },
    });
    const cascadeRes = await cascadeSvc.extractRateMatrix(
      { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
      resolveVisionOcrConfig({
        provider: 'OPENAI_COMPATIBLE',
        apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        apiKey: GEMINI_FAKE_KEY,
        modelId: 'gemini-helium',
        timeoutMs: 30000,
        maxRetries: 3,
        retryBaseDelayMs: 10,
      })
    );
    assert.equal(cascadeUrls.length, 4);
    assert.equal(cascadeRes.modelId, 'gemini-3.5-flash-lite');
    assert.deepEqual(cascadeRes.diagnostics.attemptedModels, [
      'gemini-helium',
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
    ]);

    // 4. Exhausted HTML 503 strips HTML tags safely into readable upstreamErrorMessage
    const html503Svc = new VisionOcrService({
      fetchImpl: async () => ({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        headers: new Headers({ 'content-type': 'text/html' }),
        text: async () => '<html><body><h1>503 Service Unavailable</h1><p>High demand</p></body></html>',
      }),
    });
    await assert.rejects(
      () =>
        html503Svc.extractRateMatrix(
          { fileBase64: SAMPLE_JPEG_BASE64, mimeType: 'image/jpeg' },
          resolveVisionOcrConfig({
            provider: 'GOOGLE_GEMINI',
            apiBaseUrl: GEMINI_API_BASE,
            apiKey: GEMINI_FAKE_KEY,
            modelId: 'gemini-helium',
            fallbackModels: [],
            maxRetries: 0,
            retryBaseDelayMs: 10,
          })
        ),
      (err) => {
        assert.equal(err.code, 'VISION_OCR_PROVIDER_ERROR');
        assert.equal(err.details.upstreamErrorMessage.includes('<html'), false);
        assert.match(err.details.upstreamErrorMessage, /503 Service Unavailable/i);
        assert.match(err.details.upstreamErrorMessage, /High demand/i);
        return true;
      }
    );
  });
});
