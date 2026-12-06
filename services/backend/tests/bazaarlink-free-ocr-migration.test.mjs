import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import PDFDocument from 'pdfkit';
import { api, seedIsolatedDairyTenant, tokenService } from './test-harness.mjs';

const {
  resolveVisionOcrConfig,
  validateVisionOcrConfig,
  sanitizeUpstreamErrorText,
  normalizeVisionOcrPayload,
  isBazaarLinkBaseUrl,
  isBazaarLinkApiKey,
  shouldRenderPdfToImages,
  OpenAICompatibleVisionClient,
  VisionOcrService,
} = await import('../dist/integrations/vision/VisionOcrProvider.js');

const { PdfJsCanvasPageRenderer } = await import(
  '../dist/integrations/vision/PdfPageRenderer.js'
);

const VISION_ENV_KEYS = [
  'VISION_OCR_PROVIDER',
  'VISION_OCR_BASE_URL',
  'VISION_OCR_API_KEY',
  'VISION_OCR_MODEL_ID',
  'VISION_OCR_TIMEOUT_MS',
  'VISION_OCR_MAX_FILE_BYTES',
  'VISION_OCR_PDF_MAX_PAGES',
  'VISION_OCR_PDF_SCALE',
  'VISION_OCR_PDF_MAX_DIMENSION_PX',
  'VISION_OCR_PDF_MAX_TOTAL_IMAGE_BYTES',
  'VISION_OCR_PDF_TIMEOUT_MS',
  'OPENAI_API_KEY',
];

function withEnv(envPatch, fn) {
  const prev = {};
  for (const key of VISION_ENV_KEYS) {
    prev[key] = process.env[key];
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(envPatch)) {
    if (value !== undefined) {
      process.env[key] = value;
    }
  }
  const restore = () => {
    for (const key of VISION_ENV_KEYS) {
      if (prev[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev[key];
      }
    }
  };
  try {
    const res = fn();
    if (res && typeof res.then === 'function') {
      return Promise.resolve(res).finally(restore);
    }
    restore();
    return res;
  } catch (err) {
    restore();
    throw err;
  }
}

function buildPdfBuffer(pagesText, pdfOptions = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, ...pdfOptions });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    pagesText.forEach((text, idx) => {
      if (idx > 0) doc.addPage();
      doc.font('Helvetica').fontSize(14).text(text, 40, 50);
    });
    doc.end();
  });
}

const SAMPLE_IMAGE_BASE64 = Buffer.from('fake-image-payload-for-bazaarlink-test').toString('base64');

describe('DFarm BazaarLink Free-Tier Vision OCR & Server-Side PDF-to-Image Migration', () => {
  let tenant;
  let adminToken;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({
      dairyName: 'BazaarLink OCR Migration Dairy',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });
    adminToken = tokenService.signToken({
      userId: tenant.adminId,
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      role: 'PRIMARY_DAIRY_ADMIN',
      actorType: 'STAFF',
      fullName: 'BazaarLink Test Admin',
      phoneNumber: tenant.adminPhone,
    });
  });

  it('1 & 2 & 11. resolves BazaarLink base URL, API key, qwen/qwen3.7-flash model, and blocks auto/mismatches without substitution', () => {
    withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
        VISION_OCR_BASE_URL: 'https://api.bazaarlink.ai/v1/',
        VISION_OCR_API_KEY: 'sk-bl-test-bazaarlink-key-0001',
        VISION_OCR_MODEL_ID: 'qwen/qwen3.7-flash',
      },
      () => {
        const cfg = resolveVisionOcrConfig();
        assert.equal(cfg.provider, 'OPENAI_COMPATIBLE');
        assert.equal(cfg.apiBaseUrl, 'https://api.bazaarlink.ai/v1');
        assert.equal(cfg.apiKey, 'sk-bl-test-bazaarlink-key-0001');
        assert.equal(cfg.modelId, 'qwen/qwen3.7-flash');
        assert.equal(isBazaarLinkBaseUrl(cfg.apiBaseUrl), true);
        assert.equal(isBazaarLinkApiKey(cfg.apiKey), true);
        assert.equal(shouldRenderPdfToImages(cfg), true);
        assert.doesNotThrow(() => validateVisionOcrConfig(cfg));
      }
    );

    // Block 'auto' and 'auto:free' to prevent paid or non-vision auto routing
    for (const blockedModel of ['auto', 'auto:free']) {
      withEnv(
        {
          VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
          VISION_OCR_BASE_URL: 'https://api.bazaarlink.ai/v1',
          VISION_OCR_API_KEY: 'sk-bl-test-bazaarlink-key-0001',
          VISION_OCR_MODEL_ID: blockedModel,
        },
        () => {
          const cfg = resolveVisionOcrConfig();
          assert.throws(
            () => validateVisionOcrConfig(cfg),
            (err) => err.code === 'VISION_OCR_PAID_FALLBACK_BLOCKED' && err.statusCode === 503
          );
        }
      );
    }

    // Block BazaarLink key sent to OpenAI or OpenRouter, and block OpenRouter/OpenAI keys sent to BazaarLink
    withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI',
        VISION_OCR_API_KEY: 'sk-bl-secret-do-not-send-to-openai',
      },
      () => {
        const cfg = resolveVisionOcrConfig();
        assert.throws(
          () => validateVisionOcrConfig(cfg),
          (err) =>
            err.code === 'VISION_OCR_PROVIDER_MISMATCH' &&
            err.statusCode === 503 &&
            !err.message.includes('sk-bl-')
        );
      }
    );

    withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
        VISION_OCR_BASE_URL: 'https://api.bazaarlink.ai/v1',
        VISION_OCR_API_KEY: 'sk-or-v1-wrong-provider-key',
        VISION_OCR_MODEL_ID: 'qwen/qwen3.7-flash',
      },
      () => {
        const cfg = resolveVisionOcrConfig();
        assert.throws(
          () => validateVisionOcrConfig(cfg),
          (err) => err.code === 'VISION_OCR_PROVIDER_MISMATCH' && err.statusCode === 503
        );
      }
    );
  });

  it('3 & 4 & 7 & 11. sends X-Free-Fallback: false, image_url Base64 data URIs (JPEG/PNG/WebP), strict json_schema, and no paid fallback params', async () => {
    for (const [mimeType, normalizedMime] of [
      ['image/jpeg', 'image/jpeg'],
      ['image/png', 'image/png'],
      ['image/webp', 'image/webp'],
    ]) {
      const captured = [];
      const mockFetch = async (url, init) => {
        captured.push({
          url,
          headers: init.headers,
          body: JSON.parse(init.body),
        });
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            model: 'qwen/qwen3.7-flash',
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    milkCategory: 'COW',
                    axesMode: 'FAT_SNF_DEGREE',
                    warnings: ['Cell 2 unclear'],
                    rows: [
                      { fat: 3.5, snf: 8.5, degree: 28, ratePerLiter: 40.25, confidence: 0.96, rawText: null },
                      { fat: 4.0, snf: 8.5, degree: 28, ratePerLiter: null, confidence: 0.4, rawText: '?' },
                    ],
                  }),
                },
              },
            ],
          }),
        };
      };

      const service = new VisionOcrService({ fetchImpl: mockFetch });
      const res = await withEnv(
        {
          VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
          VISION_OCR_BASE_URL: 'https://api.bazaarlink.ai/v1',
          VISION_OCR_API_KEY: 'sk-bl-image-ocr-test-key',
          VISION_OCR_MODEL_ID: 'qwen/qwen3.7-flash',
        },
        () =>
          service.extractRateMatrix({
            fileBase64: SAMPLE_IMAGE_BASE64,
            mimeType,
            fileName: `chart.${normalizedMime.split('/')[1]}`,
            milkCategoryHint: 'COW',
            targetAxesMode: 'FAT_SNF_DEGREE',
          })
      );

      assert.equal(captured.length, 1);
      assert.equal(captured[0].url, 'https://api.bazaarlink.ai/v1/chat/completions');
      assert.equal(captured[0].headers['Authorization'], 'Bearer sk-bl-image-ocr-test-key');
      assert.equal(captured[0].headers['X-Free-Fallback'], 'false');
      assert.equal(captured[0].body.model, 'qwen/qwen3.7-flash');
      assert.equal(captured[0].body.models, undefined);
      assert.equal(captured[0].body.provider, undefined);
      assert.equal(captured[0].body.stream, true);
      assert.equal(captured[0].body.response_format.type, 'json_schema');
      assert.equal(captured[0].body.response_format.json_schema.strict, true);
      assert.equal(captured[0].body.messages[1].content[0].type, 'text');
      assert.equal(captured[0].body.messages[1].content[1].type, 'image_url');
      assert.equal(
        captured[0].body.messages[1].content[1].image_url.url,
        `data:${normalizedMime};base64,${SAMPLE_IMAGE_BASE64}`
      );

      assert.equal(res.provider, 'OPENAI_COMPATIBLE');
      assert.equal(res.modelId, 'qwen/qwen3.7-flash');
      assert.equal(res.axesMode, 'FAT_SNF_DEGREE');
      assert.equal(res.summary.validCount, 1);
      assert.equal(res.summary.missingCount, 1);
      assert.equal(res.cells[0].degreePercentage, 28);
      assert.equal(res.cells[1].status, 'MISSING');
    }
  });

  it('5 & 6 & 13. converts real multi-page PDF to ordered PNG image_url parts, includes page-aware prompt, and parses SSE stream', async () => {
    const multiPagePdf = await buildPdfBuffer([
      'PAGE 1: COW MILK RATE CHART\nFAT 3.5 SNF 8.5 = 41.00',
      'PAGE 2: COW MILK RATE CHART\nFAT 4.0 SNF 8.5 = 43.50',
      'PAGE 3: COW MILK RATE CHART\nFAT 4.5 SNF 8.5 = 46.00',
    ]);

    const captured = [];
    const expectedJson = JSON.stringify({
      milkCategory: 'COW',
      axesMode: 'FAT_SNF',
      warnings: [],
      rows: [
        { fat: 3.5, snf: 8.5, degree: null, ratePerLiter: 41.0, confidence: 0.98, rawText: null },
        { fat: 4.0, snf: 8.5, degree: null, ratePerLiter: 43.5, confidence: 0.97, rawText: null },
        { fat: 4.5, snf: 8.5, degree: null, ratePerLiter: 46.0, confidence: 0.96, rawText: null },
      ],
    });
    const splitPoint = Math.floor(expectedJson.length / 2);

    const sseMockFetch = async (url, init) => {
      captured.push({
        url,
        headers: init.headers,
        body: JSON.parse(init.body),
      });
      const encoder = new TextEncoder();
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                model: 'qwen/qwen3.7-flash',
                choices: [{ delta: { content: expectedJson.slice(0, splitPoint) } }],
              })}\n\n`
            )
          );
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                model: 'qwen/qwen3.7-flash',
                choices: [{ delta: { content: expectedJson.slice(splitPoint) } }],
              })}\n\n`
            )
          );
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        },
      });
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'text/event-stream; charset=utf-8' }),
        body,
      };
    };

    const service = new VisionOcrService({ fetchImpl: sseMockFetch });
    const res = await withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
        VISION_OCR_BASE_URL: 'https://api.bazaarlink.ai/v1',
        VISION_OCR_API_KEY: 'sk-bl-pdf-stream-test-key',
        VISION_OCR_MODEL_ID: 'qwen/qwen3.7-flash',
      },
      () =>
        service.extractRateMatrix({
          fileBase64: multiPagePdf.toString('base64'),
          mimeType: 'application/pdf',
          fileName: 'multi-page-rate-chart.pdf',
          milkCategoryHint: 'COW',
          targetAxesMode: 'FAT_SNF',
        })
    );

    assert.equal(captured.length, 1);
    assert.equal(captured[0].url, 'https://api.bazaarlink.ai/v1/chat/completions');
    assert.equal(captured[0].headers['X-Free-Fallback'], 'false');
    assert.equal(captured[0].body.stream, true);

    const contentParts = captured[0].body.messages[1].content;
    assert.equal(contentParts.length, 4); // 1 text prompt + 3 ordered page image_url parts
    assert.equal(contentParts[0].type, 'text');
    assert.match(contentParts[0].text, /Page 1 through Page 3/i);
    assert.match(contentParts[0].text, /Never merge, interleave, or mix table rows/i);

    // Confirm zero type:'file' parts were sent and all 3 rendered PNGs are ordered image_url parts
    assert.equal(contentParts.some((p) => p.type === 'file'), false);
    for (let i = 1; i <= 3; i++) {
      assert.equal(contentParts[i].type, 'image_url');
      assert.match(contentParts[i].image_url.url, /^data:image\/(png|jpeg);base64,/);
    }

    // Confirm rendered pages preserve exact page order independently via renderer
    const renderer = new PdfJsCanvasPageRenderer();
    const rendered = await renderer.renderPdfBufferToImages(multiPagePdf);
    assert.deepEqual(
      rendered.map((p) => p.pageNumber),
      [1, 2, 3]
    );
    assert.equal(
      contentParts[1].image_url.url === rendered[0].dataUrl &&
        contentParts[2].image_url.url === rendered[1].dataUrl &&
        contentParts[3].image_url.url === rendered[2].dataUrl,
      true
    );

    assert.equal(res.summary.totalExtracted, 3);
    assert.equal(res.cells[0].fatPercentage, 3.5);
    assert.equal(res.cells[1].fatPercentage, 4.0);
    assert.equal(res.cells[2].fatPercentage, 4.5);
  });

  it('8 & 9 & 10 & 14. handles HTTP 401, 402, 429 (zero retry, no paid fallback), degraded header guard, and API key redaction', async () => {
    const secretKey = 'sk-bl-secret-token-never-expose-8899';

    // 401 Unauthorized -> 502 VISION_OCR_PROVIDER_ERROR, key redacted
    let callCount401 = 0;
    const service401 = new VisionOcrService({
      fetchImpl: async () => {
        callCount401 += 1;
        return {
          ok: false,
          status: 401,
          headers: new Headers(),
          text: async () =>
            JSON.stringify({
              error: { message: `Invalid key ${secretKey} in Authorization: Bearer ${secretKey}` },
            }),
        };
      },
    });
    await assert.rejects(
      () =>
        service401.extractRateMatrix(
          { fileBase64: SAMPLE_IMAGE_BASE64, mimeType: 'image/png' },
          {
            provider: 'OPENAI_COMPATIBLE',
            apiBaseUrl: 'https://api.bazaarlink.ai/v1',
            apiKey: secretKey,
            modelId: 'qwen/qwen3.7-flash',
          }
        ),
      (err) =>
        err.code === 'VISION_OCR_PROVIDER_ERROR' &&
        err.statusCode === 502 &&
        !err.message.includes('sk-bl-') &&
        !err.message.includes('8899')
    );
    assert.equal(callCount401, 1);

    // 402 Payment Required -> 502 VISION_OCR_INSUFFICIENT_CREDITS, distinct from 429
    let callCount402 = 0;
    const service402 = new VisionOcrService({
      fetchImpl: async () => {
        callCount402 += 1;
        return {
          ok: false,
          status: 402,
          headers: new Headers(),
          text: async () =>
            JSON.stringify({
              error: {
                code: 'insufficient_credits',
                type: 'invalid_request_error',
                message: `Insufficient credits for Bearer ${secretKey}`,
              },
            }),
        };
      },
    });
    await assert.rejects(
      () =>
        service402.extractRateMatrix(
          { fileBase64: SAMPLE_IMAGE_BASE64, mimeType: 'image/png' },
          {
            provider: 'OPENAI_COMPATIBLE',
            apiBaseUrl: 'https://api.bazaarlink.ai/v1',
            apiKey: secretKey,
            modelId: 'qwen/qwen3.7-flash',
          }
        ),
      (err) =>
        err.code === 'VISION_OCR_INSUFFICIENT_CREDITS' &&
        err.statusCode === 502 &&
        err.details?.upstreamStatus === 402 &&
        !JSON.stringify(err).includes(secretKey)
    );
    assert.equal(callCount402, 1);

    // 429 Free Quota Exhausted -> 429 VISION_OCR_QUOTA_EXCEEDED, single call (zero retries), paidFallbackDisabled=true
    let callCount429 = 0;
    const service429 = new VisionOcrService({
      fetchImpl: async (_url, init) => {
        callCount429 += 1;
        assert.equal(init.headers['X-Free-Fallback'], 'false');
        return {
          ok: false,
          status: 429,
          headers: new Headers({ 'retry-after': '30' }),
          text: async () =>
            JSON.stringify({
              error: {
                code: 'tier_rpm_limit_exceeded',
                type: 'rate_limit_exceeded',
                message: `Free limit reached for ${secretKey}`,
              },
            }),
        };
      },
    });
    await assert.rejects(
      () =>
        service429.extractRateMatrix(
          { fileBase64: SAMPLE_IMAGE_BASE64, mimeType: 'image/png' },
          {
            provider: 'OPENAI_COMPATIBLE',
            apiBaseUrl: 'https://api.bazaarlink.ai/v1',
            apiKey: secretKey,
            modelId: 'qwen/qwen3.7-flash',
          }
        ),
      (err) =>
        err.code === 'VISION_OCR_QUOTA_EXCEEDED' &&
        err.statusCode === 429 &&
        err.details?.paidFallbackDisabled === true &&
        err.details?.quotaExhausted === true &&
        err.details?.retryAfter === '30' &&
        err.details?.retryAfterSeconds === 30 &&
        !JSON.stringify(err).includes(secretKey)
    );
    assert.equal(callCount429, 1);

    // Defensive check: if BazaarLink response includes x-bl-free-fallback header, reject rather than accepting degraded paid fallback
    const serviceDegraded = new VisionOcrService({
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        headers: new Headers({
          'content-type': 'application/json',
          'x-bl-free-fallback': 'daily',
        }),
        json: async () => ({ choices: [{ message: { content: '{}' } }] }),
      }),
    });
    await assert.rejects(
      () =>
        serviceDegraded.extractRateMatrix(
          { fileBase64: SAMPLE_IMAGE_BASE64, mimeType: 'image/png' },
          {
            provider: 'OPENAI_COMPATIBLE',
            apiBaseUrl: 'https://api.bazaarlink.ai/v1',
            apiKey: secretKey,
            modelId: 'qwen/qwen3.7-flash',
          }
        ),
      (err) => err.code === 'VISION_OCR_QUOTA_EXCEEDED' && err.statusCode === 429
    );

    const redacted = sanitizeUpstreamErrorText(`Auth Bearer ${secretKey} failed`);
    assert.equal(redacted.includes(secretKey), false);
    assert.match(redacted, /Bearer \[REDACTED\]/);
  });

  it('12. rejects encrypted, invalid, over-page-limit PDFs and unavailable PDF runtime without calling upstream or dropping pages', async () => {
    let upstreamCalled = false;
    const mockFetch = async () => {
      upstreamCalled = true;
      throw new Error('Upstream must not be called for invalid/encrypted/oversized PDFs');
    };
    const service = new VisionOcrService({ fetchImpl: mockFetch });
    const cfg = {
      provider: 'OPENAI_COMPATIBLE',
      apiBaseUrl: 'https://api.bazaarlink.ai/v1',
      apiKey: 'sk-bl-pdf-validation-key',
      modelId: 'qwen/qwen3.7-flash',
    };

    // 1. Encrypted / password-protected PDF
    const encryptedPdf = await buildPdfBuffer(['Secret Rate Chart'], {
      userPassword: 'dairy-password',
      ownerPassword: 'owner-password',
    });
    await assert.rejects(
      () =>
        service.extractRateMatrix(
          {
            fileBase64: encryptedPdf.toString('base64'),
            mimeType: 'application/pdf',
            fileName: 'encrypted.pdf',
          },
          cfg
        ),
      (err) => err.code === 'PDF_ENCRYPTED_NOT_SUPPORTED' && err.statusCode === 400
    );

    // 2. Corrupt PDF (valid %PDF header, invalid body)
    await assert.rejects(
      () =>
        service.extractRateMatrix(
          {
            fileBase64: Buffer.from('%PDF-1.4\ncorrupted-pdf-stream-bytes').toString('base64'),
            mimeType: 'application/pdf',
            fileName: 'corrupt.pdf',
          },
          cfg
        ),
      (err) => err.code === 'INVALID_PDF_DOCUMENT' && err.statusCode === 400
    );

    // 3. Invalid PDF header
    await assert.rejects(
      () =>
        service.extractRateMatrix(
          {
            fileBase64: Buffer.from('NOT_A_PDF').toString('base64'),
            mimeType: 'application/pdf',
          },
          cfg
        ),
      (err) => err.code === 'INVALID_PDF_HEADER' && err.statusCode === 400
    );

    // 4. Exceeding maxPages rejects cleanly rather than silently dropping pages
    const threePagePdf = await buildPdfBuffer(['P1', 'P2', 'P3']);
    await withEnv({ VISION_OCR_PDF_MAX_PAGES: '2' }, async () => {
      await assert.rejects(
        () =>
          service.extractRateMatrix(
            {
              fileBase64: threePagePdf.toString('base64'),
              mimeType: 'application/pdf',
              fileName: 'three-pages.pdf',
            },
            cfg
          ),
        (err) =>
          err.code === 'PDF_PAGE_LIMIT_EXCEEDED' &&
          err.statusCode === 413 &&
          err.details?.pageCount === 3 &&
          err.details?.maxPages === 2
      );
    });

    // 5. Explicit PDF-not-supported error if renderer runtime fails (preserves image OCR, never fakes PDF success)
    const unavailablePdfService = new VisionOcrService({
      fetchImpl: mockFetch,
      pdfRenderer: {
        async renderPdfBufferToImages() {
          const { AppError } = await import('../dist/shared/errors/app-error.js');
          throw new AppError(
            'Server-side PDF-to-image rendering is unavailable in the current runtime.',
            501,
            'PDF_OCR_NOT_SUPPORTED'
          );
        },
      },
    });
    await assert.rejects(
      () =>
        unavailablePdfService.extractRateMatrix(
          {
            fileBase64: threePagePdf.toString('base64'),
            mimeType: 'application/pdf',
          },
          cfg
        ),
      (err) => err.code === 'PDF_OCR_NOT_SUPPORTED' && err.statusCode === 501
    );

    // 6. Defense in depth: OpenAICompatibleVisionClient directly rejects raw isPdf without imageDataUrls on BazaarLink
    const directClient = new OpenAICompatibleVisionClient('OPENAI_COMPATIBLE', mockFetch);
    await assert.rejects(
      () =>
        directClient.extractStructuredTable({
          documentDataUrl: `data:application/pdf;base64,${threePagePdf.toString('base64')}`,
          isPdf: true,
          fileName: 'direct.pdf',
          prompt: 'Extract',
          config: { ...cfg, timeoutMs: 30000, maxFileBytes: 1024 * 1024 },
        }),
      (err) => err.code === 'PDF_OCR_NOT_SUPPORTED' && err.statusCode === 400
    );

    assert.equal(upstreamCalled, false);
  });

  it('15. Route POST /api/v1/rate-charts/ocr-extract returns Draft-only preview with BazaarLink X-Free-Fallback: false and handles 429 cleanly', async () => {
    const originalFetch = globalThis.fetch;
    try {
      const twoPagePdf = await buildPdfBuffer([
        'Page 1 FAT 3.5 SNF 8.5 RATE 41.00',
        'Page 2 FAT 4.0 SNF 8.5 RATE 43.00',
      ]);

      const beforeCharts = await tenant.tenantDb.query(
        `SELECT COUNT(*)::int AS cnt FROM rate_charts WHERE organization_id = $1;`,
        [tenant.orgId]
      );

      let capturedRouteReq = null;
      globalThis.fetch = async (url, init) => {
        capturedRouteReq = {
          url,
          headers: init.headers,
          body: JSON.parse(init.body),
        };
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            model: 'qwen/qwen3.7-flash',
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    milkCategory: 'COW',
                    axesMode: 'FAT_SNF',
                    warnings: [],
                    rows: [
                      { fat: 3.5, snf: 8.5, degree: null, ratePerLiter: 41.0, confidence: 0.99, rawText: null },
                      { fat: 4.0, snf: 8.5, degree: null, ratePerLiter: 43.0, confidence: 0.98, rawText: null },
                    ],
                  }),
                },
              },
            ],
          }),
        };
      };

      const okRes = await withEnv(
        {
          VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
          VISION_OCR_BASE_URL: 'https://api.bazaarlink.ai/v1',
          VISION_OCR_API_KEY: 'sk-bl-route-draft-only-test',
          VISION_OCR_MODEL_ID: 'qwen/qwen3.7-flash',
        },
        () =>
          api
            .post('/api/v1/rate-charts/ocr-extract')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
              fileBase64: twoPagePdf.toString('base64'),
              mimeType: 'application/pdf',
              fileName: 'route-two-page.pdf',
              milkCategory: 'COW',
            })
      );

      assert.equal(okRes.status, 200);
      assert.equal(okRes.body.success, true);
      assert.equal(okRes.body.data.provider, 'OPENAI_COMPATIBLE');
      assert.equal(okRes.body.data.modelId, 'qwen/qwen3.7-flash');
      assert.equal(okRes.body.data.requiresAdminReview, true);
      assert.equal(okRes.body.data.autoPublished, false);
      assert.equal(okRes.body.data.cells.length, 2);

      assert.equal(capturedRouteReq.url, 'https://api.bazaarlink.ai/v1/chat/completions');
      assert.equal(capturedRouteReq.headers['X-Free-Fallback'], 'false');
      assert.equal(capturedRouteReq.body.model, 'qwen/qwen3.7-flash');
      assert.equal(capturedRouteReq.body.messages[1].content.length, 3); // text + 2 page images

      const afterCharts = await tenant.tenantDb.query(
        `SELECT COUNT(*)::int AS cnt FROM rate_charts WHERE organization_id = $1;`,
        [tenant.orgId]
      );
      assert.equal(afterCharts.rows[0].cnt, beforeCharts.rows[0].cnt);

      // Route 429 check (no retry, key redacted)
      const secretRouteKey = 'sk-bl-route-429-secret-5566';
      let hits429 = 0;
      globalThis.fetch = async () => {
        hits429 += 1;
        return {
          ok: false,
          status: 429,
          headers: new Headers({ 'retry-after': '45' }),
          text: async () =>
            JSON.stringify({
              error: {
                code: 'tier_rpm_limit_exceeded',
                message: `Quota exhausted for Bearer ${secretRouteKey}`,
              },
            }),
        };
      };

      const res429 = await withEnv(
        {
          VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
          VISION_OCR_BASE_URL: 'https://api.bazaarlink.ai/v1',
          VISION_OCR_API_KEY: secretRouteKey,
          VISION_OCR_MODEL_ID: 'qwen/qwen3.7-flash',
        },
        () =>
          api
            .post('/api/v1/rate-charts/ocr-extract')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
              fileBase64: SAMPLE_IMAGE_BASE64,
              mimeType: 'image/png',
              fileName: 'chart.png',
              milkCategory: 'COW',
            })
      );

      assert.equal(res429.status, 429);
      assert.equal(res429.body.success, false);
      assert.equal(res429.body.error.code, 'VISION_OCR_QUOTA_EXCEEDED');
      assert.equal(res429.body.error.details.paidFallbackDisabled, true);
      assert.equal(res429.body.error.details.retryAfter, '45');
      assert.equal(JSON.stringify(res429.body).includes(secretRouteKey), false);
      assert.equal(hits429, 1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('16. Regression: normalizes singleton array wrapper, preserves COW + FAT_ONLY over JPEG data URI in streaming & non-streaming modes, and rejects malformed arrays with safe diagnostics', async () => {
    const jpegRawBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
    const jpegBase64 = jpegRawBytes.toString('base64');
    const jpegDataUri = `data:image/jpeg;base64,${jpegBase64}`;
    const secretKey = 'sk-bl-regression-secret-key-9911';

    const canonicalFatOnlyPayload = {
      milkCategory: 'COW',
      axesMode: 'FAT_ONLY',
      warnings: [],
      rows: [
        { fat: 3.5, snf: null, degree: null, ratePerLiter: 41.5, confidence: 0.95, rawText: null },
        { fat: 4.0, snf: null, degree: null, ratePerLiter: null, confidence: 0.35, rawText: 'smudged' },
        { fat: null, snf: null, degree: null, ratePerLiter: 44.0, confidence: 0.4, rawText: '?' },
      ],
    };

    // Direct helper sanity checks
    const normObj = normalizeVisionOcrPayload(canonicalFatOnlyPayload, 'qwen/qwen3.7-flash');
    assert.equal(normObj.diagnostics.expectedRootType, 'object');
    assert.equal(normObj.diagnostics.actualRootType, 'object');
    assert.equal(normObj.diagnostics.singletonArrayUnwrapped, false);
    assert.equal(normObj.diagnostics.modelId, 'qwen/qwen3.7-flash');

    const normSingleton = normalizeVisionOcrPayload([canonicalFatOnlyPayload], 'qwen/qwen3.7-flash');
    assert.equal(normSingleton.diagnostics.expectedRootType, 'object');
    assert.equal(normSingleton.diagnostics.actualRootType, 'array');
    assert.equal(normSingleton.diagnostics.arrayLength, 1);
    assert.equal(normSingleton.diagnostics.singletonArrayUnwrapped, true);

    // 1. Canonical object (non-streaming) + prompt verification + JPEG forwarding
    const capturedNonStream = [];
    const nonStreamService = new VisionOcrService({
      fetchImpl: async (url, init) => {
        capturedNonStream.push({ url, headers: init.headers, body: JSON.parse(init.body) });
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            model: 'qwen/qwen3.7-flash',
            choices: [{ message: { content: JSON.stringify(canonicalFatOnlyPayload) } }],
          }),
        };
      },
    });

    const nonStreamRes = await withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
        VISION_OCR_BASE_URL: 'https://api.bazaarlink.ai/v1',
        VISION_OCR_API_KEY: secretKey,
        VISION_OCR_MODEL_ID: 'qwen/qwen3.7-flash',
      },
      () =>
        nonStreamService.extractRateMatrix({
          fileBase64: jpegDataUri,
          fileName: 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg',
          milkCategoryHint: 'COW',
          mimeType: 'image/jpeg',
          targetAxesMode: 'FAT_ONLY',
        })
    );

    assert.equal(capturedNonStream.length, 1);
    assert.equal(capturedNonStream[0].headers['X-Free-Fallback'], 'false');
    assert.equal(capturedNonStream[0].body.response_format.type, 'json_schema');
    assert.equal(capturedNonStream[0].body.response_format.json_schema.strict, true);
    const sentPrompt = capturedNonStream[0].body.messages[1].content[0].text;
    assert.match(sentPrompt, /Return exactly one JSON object/i);
    assert.match(sentPrompt, /Never return a top-level JSON array/i);
    assert.match(sentPrompt, /Never wrap the response in Markdown/i);
    assert.match(sentPrompt, /milkCategory, axesMode, warnings, rows/i);
    assert.match(sentPrompt, /Canonical JSON example:/i);
    assert.equal(capturedNonStream[0].body.messages[1].content[1].type, 'image_url');
    assert.equal(capturedNonStream[0].body.messages[1].content[1].image_url.url, jpegDataUri);

    assert.equal(nonStreamRes.milkCategory, 'COW');
    assert.equal(nonStreamRes.axesMode, 'FAT_ONLY');
    assert.equal(nonStreamRes.cells.length, 3);
    assert.equal(nonStreamRes.cells[0].fatPercentage, 3.5);
    assert.equal(nonStreamRes.cells[0].snfPercentage, null);
    assert.equal(nonStreamRes.cells[0].degreePercentage, null);
    assert.equal(nonStreamRes.cells[0].ratePerUnit, 41.5);
    assert.equal(nonStreamRes.cells[0].confidence, 0.95);
    assert.equal(nonStreamRes.cells[0].status, 'VALID');
    assert.equal(nonStreamRes.cells[1].status, 'MISSING');
    assert.equal(nonStreamRes.cells[1].confidence, 0.35);
    assert.equal(nonStreamRes.cells[2].status, 'INVALID');
    assert.equal(nonStreamRes.cells[2].confidence, 0.4);

    // 2. Actual failing singleton-array shape over SSE streaming (including Markdown fence + model drift guard)
    const singletonArrayJson =
      '```json\n' +
      JSON.stringify([
        {
          milkCategory: 'BUFFALO', // Even if model drifts, requested COW must be preserved
          axesMode: 'FAT_SNF', // Even if model drifts, requested FAT_ONLY must be preserved
          warnings: [],
          rows: [
            { fat: 3.5, snf: 8.5, degree: 28, ratePerLiter: 41.5, confidence: 0.95, rawText: null },
            { fat: 4.0, snf: null, degree: null, ratePerLiter: null, confidence: 0.5, rawText: 'unreadable' },
          ],
        },
      ]) +
      '\n```';
    const mid = Math.floor(singletonArrayJson.length / 2);

    const sseSingletonService = new VisionOcrService({
      fetchImpl: async () => {
        const encoder = new TextEncoder();
        const body = new ReadableStream({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  model: 'qwen/qwen3.7-flash',
                  choices: [{ delta: { content: singletonArrayJson.slice(0, mid) } }],
                })}\n\n`
              )
            );
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  model: 'qwen/qwen3.7-flash',
                  choices: [{ delta: { content: singletonArrayJson.slice(mid) } }],
                })}\n\n`
              )
            );
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            controller.close();
          },
        });
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'text/event-stream; charset=utf-8' }),
          body,
        };
      },
    });

    const sseRes = await withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
        VISION_OCR_BASE_URL: 'https://api.bazaarlink.ai/v1',
        VISION_OCR_API_KEY: secretKey,
        VISION_OCR_MODEL_ID: 'qwen/qwen3.7-flash',
      },
      () =>
        sseSingletonService.extractRateMatrix({
          fileBase64: jpegDataUri,
          fileName: 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg',
          milkCategoryHint: 'COW',
          mimeType: 'image/jpeg',
          targetAxesMode: 'FAT_ONLY',
        })
    );

    assert.equal(sseRes.milkCategory, 'COW');
    assert.equal(sseRes.axesMode, 'FAT_ONLY');
    assert.equal(sseRes.cells.length, 2);
    assert.equal(sseRes.cells[0].fatPercentage, 3.5);
    assert.equal(sseRes.cells[0].snfPercentage, null);
    assert.equal(sseRes.cells[0].degreePercentage, null);
    assert.equal(sseRes.cells[0].ratePerUnit, 41.5);
    assert.equal(sseRes.cells[0].status, 'VALID');
    assert.equal(sseRes.cells[1].status, 'MISSING');
    assert.equal(sseRes.cells[1].confidence, 0.5);

    // 3. Reject multiple payload objects, empty array, nested array, and invalid object inside singleton array
    const rejectionCases = [
      {
        label: 'multiple payload objects',
        rawContent: JSON.stringify([canonicalFatOnlyPayload, canonicalFatOnlyPayload]),
        expectedLength: 2,
        expectedUnwrapped: false,
      },
      {
        label: 'empty array',
        rawContent: JSON.stringify([]),
        expectedLength: 0,
        expectedUnwrapped: false,
      },
      {
        label: 'nested array',
        rawContent: JSON.stringify([[canonicalFatOnlyPayload]]),
        expectedLength: 1,
        expectedUnwrapped: false,
      },
      {
        label: 'invalid empty rows object inside singleton array',
        rawContent: JSON.stringify([{ milkCategory: 'COW', axesMode: 'FAT_ONLY', warnings: [], rows: [] }]),
        expectedLength: 1,
        expectedUnwrapped: true,
      },
      {
        label: 'invalid row field type inside singleton array',
        rawContent: JSON.stringify([
          {
            milkCategory: 'COW',
            axesMode: 'FAT_ONLY',
            warnings: [],
            rows: [{ fat: 'not-a-number', snf: null, degree: null, ratePerLiter: 41.5 }],
          },
        ]),
        expectedLength: 1,
        expectedUnwrapped: true,
      },
    ];

    for (const tc of rejectionCases) {
      const rejectService = new VisionOcrService({
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            model: 'qwen/qwen3.7-flash',
            choices: [{ message: { content: tc.rawContent } }],
          }),
        }),
      });

      await assert.rejects(
        () =>
          withEnv(
            {
              VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
              VISION_OCR_BASE_URL: 'https://api.bazaarlink.ai/v1',
              VISION_OCR_API_KEY: secretKey,
              VISION_OCR_MODEL_ID: 'qwen/qwen3.7-flash',
            },
            () =>
              rejectService.extractRateMatrix({
                fileBase64: jpegDataUri,
                fileName: 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg',
                milkCategoryHint: 'COW',
                mimeType: 'image/jpeg',
                targetAxesMode: 'FAT_ONLY',
              })
          ),
        (err) => {
          assert.equal(err.code, 'VISION_OCR_SCHEMA_MISMATCH', `Failed code for ${tc.label}`);
          assert.equal(err.statusCode, 502, `Failed statusCode for ${tc.label}`);
          assert.equal(err.details?.expectedRootType, 'object', `Failed expectedRootType for ${tc.label}`);
          assert.equal(err.details?.actualRootType, 'array', `Failed actualRootType for ${tc.label}`);
          assert.equal(err.details?.arrayLength, tc.expectedLength, `Failed arrayLength for ${tc.label}`);
          assert.equal(
            err.details?.singletonArrayUnwrapped,
            tc.expectedUnwrapped,
            `Failed singletonArrayUnwrapped for ${tc.label}`
          );
          assert.equal(err.details?.modelId, 'qwen/qwen3.7-flash', `Failed modelId for ${tc.label}`);
          const serialized = JSON.stringify({ message: err.message, details: err.details });
          assert.equal(serialized.includes(secretKey), false, `API key leaked in ${tc.label}`);
          assert.equal(serialized.includes(jpegBase64), false, `Raw Base64 leaked in ${tc.label}`);
          assert.equal(serialized.includes(tc.rawContent), false, `Full provider response leaked in ${tc.label}`);
          return true;
        }
      );
    }

    // 4. End-to-end Route test: JPEG Base64 + COW + FAT_ONLY + singleton array SSE + preview-only DB check + multi-array 502
    const originalFetch = globalThis.fetch;
    try {
      const beforeCharts = await tenant.tenantDb.query(
        `SELECT COUNT(*)::int AS cnt FROM rate_charts WHERE organization_id = $1;`,
        [tenant.orgId]
      );
      const beforeVersions = await tenant.tenantDb.query(
        `SELECT COUNT(*)::int AS cnt FROM rate_chart_versions rcv JOIN rate_charts rc ON rc.id = rcv.rate_chart_id WHERE rc.organization_id = $1;`,
        [tenant.orgId]
      );

      const routeSingletonPayload = JSON.stringify([
        {
          milkCategory: 'COW',
          axesMode: 'FAT_ONLY',
          warnings: [],
          rows: [
            { fat: 3.5, snf: null, degree: null, ratePerLiter: 41.5, confidence: 0.95, rawText: null },
          ],
        },
      ]);

      let capturedRouteBody = null;
      globalThis.fetch = async (_url, init) => {
        capturedRouteBody = JSON.parse(init.body);
        const encoder = new TextEncoder();
        const body = new ReadableStream({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  model: 'qwen/qwen3.7-flash',
                  choices: [{ delta: { content: routeSingletonPayload } }],
                })}\n\n`
              )
            );
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            controller.close();
          },
        });
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'text/event-stream' }),
          body,
        };
      };

      const routeOkRes = await withEnv(
        {
          VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
          VISION_OCR_BASE_URL: 'https://api.bazaarlink.ai/v1',
          VISION_OCR_API_KEY: secretKey,
          VISION_OCR_MODEL_ID: 'qwen/qwen3.7-flash',
        },
        () =>
          api
            .post('/api/v1/rate-charts/ocr-extract')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
              fileBase64: jpegDataUri,
              fileName: 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg',
              milkCategory: 'COW',
              mimeType: 'image/jpeg',
              targetAxesMode: 'FAT_ONLY',
            })
      );

      assert.equal(routeOkRes.status, 200);
      assert.equal(routeOkRes.body.success, true);
      assert.equal(routeOkRes.body.data.milkCategory, 'COW');
      assert.equal(routeOkRes.body.data.axesMode, 'FAT_ONLY');
      assert.equal(routeOkRes.body.data.requiresAdminReview, true);
      assert.equal(routeOkRes.body.data.autoPublished, false);
      assert.equal(routeOkRes.body.data.cells.length, 1);
      assert.equal(routeOkRes.body.data.cells[0].fatPercentage, 3.5);
      assert.equal(routeOkRes.body.data.cells[0].snfPercentage, null);
      assert.equal(routeOkRes.body.data.cells[0].degreePercentage, null);
      assert.equal(routeOkRes.body.data.cells[0].ratePerUnit, 41.5);
      assert.equal(capturedRouteBody.messages[1].content[1].image_url.url, jpegDataUri);

      const afterCharts = await tenant.tenantDb.query(
        `SELECT COUNT(*)::int AS cnt FROM rate_charts WHERE organization_id = $1;`,
        [tenant.orgId]
      );
      const afterVersions = await tenant.tenantDb.query(
        `SELECT COUNT(*)::int AS cnt FROM rate_chart_versions rcv JOIN rate_charts rc ON rc.id = rcv.rate_chart_id WHERE rc.organization_id = $1;`,
        [tenant.orgId]
      );
      assert.equal(afterCharts.rows[0].cnt, beforeCharts.rows[0].cnt);
      assert.equal(afterVersions.rows[0].cnt, beforeVersions.rows[0].cnt);

      // Route rejection check for multi-element array -> 502 VISION_OCR_SCHEMA_MISMATCH without leaks
      globalThis.fetch = async () => ({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          model: 'qwen/qwen3.7-flash',
          choices: [
            {
              message: {
                content: JSON.stringify([canonicalFatOnlyPayload, canonicalFatOnlyPayload]),
              },
            },
          ],
        }),
      });

      const routeErrRes = await withEnv(
        {
          VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
          VISION_OCR_BASE_URL: 'https://api.bazaarlink.ai/v1',
          VISION_OCR_API_KEY: secretKey,
          VISION_OCR_MODEL_ID: 'qwen/qwen3.7-flash',
        },
        () =>
          api
            .post('/api/v1/rate-charts/ocr-extract')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
              fileBase64: jpegDataUri,
              fileName: 'WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg',
              milkCategory: 'COW',
              mimeType: 'image/jpeg',
              targetAxesMode: 'FAT_ONLY',
            })
      );

      assert.equal(routeErrRes.status, 502);
      assert.equal(routeErrRes.body.success, false);
      assert.equal(routeErrRes.body.error.code, 'VISION_OCR_SCHEMA_MISMATCH');
      assert.equal(routeErrRes.body.error.details.expectedRootType, 'object');
      assert.equal(routeErrRes.body.error.details.actualRootType, 'array');
      assert.equal(routeErrRes.body.error.details.arrayLength, 2);
      assert.equal(routeErrRes.body.error.details.singletonArrayUnwrapped, false);
      assert.equal(routeErrRes.body.error.details.modelId, 'qwen/qwen3.7-flash');
      const errBodyStr = JSON.stringify(routeErrRes.body);
      assert.equal(errBodyStr.includes(secretKey), false);
      assert.equal(errBodyStr.includes(jpegBase64), false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
