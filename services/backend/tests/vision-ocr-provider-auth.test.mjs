import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { api, seedIsolatedDairyTenant, tokenService } from './test-harness.mjs';

const {
  resolveVisionOcrConfig,
  validateVisionOcrConfig,
  sanitizeUpstreamErrorText,
  OpenAICompatibleVisionClient,
  VisionOcrService,
} = await import('../dist/integrations/vision/VisionOcrProvider.js');

const VISION_ENV_KEYS = [
  'VISION_OCR_PROVIDER',
  'VISION_OCR_BASE_URL',
  'VISION_OCR_API_KEY',
  'VISION_OCR_MODEL_ID',
  'VISION_OCR_TIMEOUT_MS',
  'VISION_OCR_MAX_FILE_BYTES',
  'OPENAI_API_KEY',
  'GEMINI_API_KEY',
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

const SAMPLE_PNG_BASE64 = Buffer.from('fake-png-rate-chart-payload').toString('base64');

describe('DFarm Vision OCR Provider Authentication, Config Validation & Error Sanitization', () => {
  let tenant;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({
      dairyName: 'Vision OCR Auth Test Dairy',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });
  });

  it('resolves and validates explicit OPENAI provider configuration', () => {
    withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI',
        VISION_OCR_API_KEY: 'sk-proj-test-openai-0001',
      },
      () => {
        const cfg = resolveVisionOcrConfig();
        assert.equal(cfg.provider, 'OPENAI');
        assert.equal(cfg.apiBaseUrl, 'https://api.openai.com/v1');
        assert.equal(cfg.modelId, 'gpt-4.1-mini');
        assert.equal(cfg.apiKey, 'sk-proj-test-openai-0001');
        assert.doesNotThrow(() => validateVisionOcrConfig(cfg));
      }
    );
  });

  it('resolves and validates OPENAI_COMPATIBLE configuration with OpenRouter base URL', () => {
    withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
        VISION_OCR_BASE_URL: 'https://openrouter.ai/api/v1/',
        VISION_OCR_API_KEY: 'sk-or-v1-test-openrouter-0001',
        VISION_OCR_MODEL_ID: 'openai/gpt-4.1-mini',
        OPENAI_API_KEY: 'sk-proj-unrelated-openai-key',
      },
      () => {
        const cfg = resolveVisionOcrConfig();
        assert.equal(cfg.provider, 'OPENAI_COMPATIBLE');
        assert.equal(cfg.apiBaseUrl, 'https://openrouter.ai/api/v1');
        assert.equal(cfg.modelId, 'openai/gpt-4.1-mini');
        assert.equal(cfg.apiKey, 'sk-or-v1-test-openrouter-0001');
        assert.doesNotThrow(() => validateVisionOcrConfig(cfg));
      }
    );

    // Ensure OPENAI_COMPATIBLE does not silently fall back to OPENAI_API_KEY or gpt-4.1-mini
    withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
        VISION_OCR_BASE_URL: 'https://openrouter.ai/api/v1',
        OPENAI_API_KEY: 'sk-proj-should-not-be-used',
      },
      () => {
        const cfg = resolveVisionOcrConfig();
        assert.equal(cfg.apiKey, '');
        assert.equal(cfg.modelId, '');
        assert.throws(
          () => validateVisionOcrConfig(cfg),
          (err) => err.code === 'VISION_OCR_CREDENTIALS_MISSING' && err.statusCode === 503
        );
      }
    );
  });

  it('rejects missing API key and missing base URL/model without making any HTTP request', async () => {
    let fetchCalled = false;
    const mockFetch = async () => {
      fetchCalled = true;
      throw new Error('fetch must not be called when credentials are missing');
    };

    const service = new VisionOcrService({ fetchImpl: mockFetch });

    await withEnv({ VISION_OCR_PROVIDER: 'OPENAI' }, async () => {
      await assert.rejects(
        () =>
          service.extractRateMatrix({
            fileBase64: SAMPLE_PNG_BASE64,
            mimeType: 'image/png',
          }),
        (err) => err.code === 'VISION_OCR_CREDENTIALS_MISSING' && err.statusCode === 503
      );
    });

    await withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
        VISION_OCR_BASE_URL: 'https://openrouter.ai/api/v1',
        VISION_OCR_MODEL_ID: 'openai/gpt-4.1-mini',
      },
      async () => {
        await assert.rejects(
          () =>
            service.extractRateMatrix({
              fileBase64: SAMPLE_PNG_BASE64,
              mimeType: 'image/png',
            }),
          (err) => err.code === 'VISION_OCR_CREDENTIALS_MISSING' && err.statusCode === 503
        );
      }
    );

    await withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
        VISION_OCR_API_KEY: 'sk-or-v1-test-openrouter-0002',
        VISION_OCR_MODEL_ID: 'openai/gpt-4.1-mini',
      },
      async () => {
        await assert.rejects(
          () =>
            service.extractRateMatrix({
              fileBase64: SAMPLE_PNG_BASE64,
              mimeType: 'image/png',
            }),
          (err) => err.code === 'VISION_OCR_NOT_CONFIGURED' && err.statusCode === 503
        );
      }
    );

    await withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
        VISION_OCR_BASE_URL: 'https://openrouter.ai/api/v1',
        VISION_OCR_API_KEY: 'sk-or-v1-test-openrouter-0002',
      },
      async () => {
        await assert.rejects(
          () =>
            service.extractRateMatrix({
              fileBase64: SAMPLE_PNG_BASE64,
              mimeType: 'image/png',
            }),
          (err) => err.code === 'VISION_OCR_NOT_CONFIGURED' && err.statusCode === 503
        );
      }
    );

    assert.equal(fetchCalled, false);
  });

  it('never sends an OpenRouter key to api.openai.com and rejects provider/URL/model mismatches without silent switching', async () => {
    let fetchCalled = false;
    const mockFetch = async () => {
      fetchCalled = true;
      throw new Error('fetch must not be called on provider/key mismatch');
    };
    const service = new VisionOcrService({ fetchImpl: mockFetch });

    // 1. Missing VISION_OCR_PROVIDER fails with VISION_OCR_CONFIGURATION_REQUIRED (no silent default to OPENAI)
    const secretOrKey = 'sk-or-v1-super-secret-do-not-leak-987654';
    await withEnv({ VISION_OCR_API_KEY: secretOrKey }, async () => {
      await assert.rejects(
        () =>
          service.extractRateMatrix({
            fileBase64: SAMPLE_PNG_BASE64,
            mimeType: 'image/png',
          }),
        (err) => {
          assert.equal(err.code, 'VISION_OCR_CONFIGURATION_REQUIRED');
          assert.equal(err.statusCode, 503);
          assert.equal(err.message.includes('sk-or-v1'), false);
          assert.equal(err.message.includes('987654'), false);
          return true;
        }
      );
    });

    // 1b. Explicit OPENAI provider + OpenRouter key (sk-or-v1-...) is blocked before HTTP request
    await withEnv({ VISION_OCR_PROVIDER: 'OPENAI', VISION_OCR_API_KEY: secretOrKey }, async () => {
      await assert.rejects(
        () =>
          service.extractRateMatrix({
            fileBase64: SAMPLE_PNG_BASE64,
            mimeType: 'image/png',
          }),
        (err) => {
          assert.equal(err.code, 'VISION_OCR_PROVIDER_MISMATCH');
          assert.equal(err.statusCode, 503);
          assert.equal(err.message.includes('sk-or-v1'), false);
          assert.equal(err.message.includes('987654'), false);
          assert.match(err.message, /OPENAI_COMPATIBLE/);
          assert.match(err.message, /openrouter\.ai\/api\/v1/);
          return true;
        }
      );
    });

    // 2. OPENAI_COMPATIBLE + OpenRouter base URL + OpenAI sk-proj-... key
    const secretOpenAiKey = 'sk-proj-super-secret-openai-123456';
    await withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
        VISION_OCR_BASE_URL: 'https://openrouter.ai/api/v1',
        VISION_OCR_API_KEY: secretOpenAiKey,
        VISION_OCR_MODEL_ID: 'openai/gpt-4.1-mini',
      },
      async () => {
        await assert.rejects(
          () =>
            service.extractRateMatrix({
              fileBase64: SAMPLE_PNG_BASE64,
              mimeType: 'image/png',
            }),
          (err) => {
            assert.equal(err.code, 'VISION_OCR_PROVIDER_MISMATCH');
            assert.equal(err.message.includes('sk-proj'), false);
            assert.equal(err.message.includes('123456'), false);
            return true;
          }
        );
      }
    );

    // 3. Provider/Base URL mismatch: OPENAI + OpenRouter URL
    await withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI',
        VISION_OCR_BASE_URL: 'https://openrouter.ai/api/v1',
        VISION_OCR_API_KEY: secretOrKey,
        VISION_OCR_MODEL_ID: 'openai/gpt-4.1-mini',
      },
      async () => {
        await assert.rejects(
          () =>
            service.extractRateMatrix({
              fileBase64: SAMPLE_PNG_BASE64,
              mimeType: 'image/png',
            }),
          (err) => err.code === 'VISION_OCR_PROVIDER_MISMATCH' && err.statusCode === 503
        );
      }
    );

    // 4. Unsupported provider string is NOT silently switched to OPENAI
    withEnv({ VISION_OCR_PROVIDER: 'OPENROUTER' }, () => {
      assert.throws(
        () => resolveVisionOcrConfig(),
        (err) => err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' && err.statusCode === 503
      );
    });

    // 5. Unqualified OpenAI model ID on OpenRouter is NOT silently rewritten
    await withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
        VISION_OCR_BASE_URL: 'https://openrouter.ai/api/v1',
        VISION_OCR_API_KEY: secretOrKey,
        VISION_OCR_MODEL_ID: 'gpt-4.1-mini',
      },
      async () => {
        await assert.rejects(
          () =>
            service.extractRateMatrix({
              fileBase64: SAMPLE_PNG_BASE64,
              mimeType: 'image/png',
            }),
          (err) => err.code === 'VISION_OCR_PROVIDER_MISMATCH' && err.statusCode === 503
        );
      }
    );

    assert.equal(fetchCalled, false);
  });

  it('sanitizes HTTP 401 upstream error bodies and prevents API key/credential leakage', async () => {
    const leakedSecret = 'sk-or-v1-sensitive-upstream-fragment-abcdef';
    const mockFetch = async () => ({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      text: async () =>
        JSON.stringify({
          error: {
            message: `Incorrect API key provided: ${leakedSecret}. Header Authorization: Bearer ${leakedSecret}`,
            type: 'invalid_request_error',
            code: 'invalid_api_key',
          },
        }),
    });

    const client = new OpenAICompatibleVisionClient('OPENAI_COMPATIBLE', mockFetch);
    const service = new VisionOcrService({ client });

    await assert.rejects(
      () =>
        service.extractRateMatrix(
          {
            fileBase64: SAMPLE_PNG_BASE64,
            mimeType: 'image/png',
          },
          {
            provider: 'OPENAI_COMPATIBLE',
            apiBaseUrl: 'https://openrouter.ai/api/v1',
            apiKey: leakedSecret,
            modelId: 'openai/gpt-4.1-mini',
          }
        ),
      (err) => {
        assert.equal(err.code, 'VISION_OCR_PROVIDER_ERROR');
        assert.equal(err.statusCode, 502);
        assert.equal(err.message.includes('sk-or-v1'), false);
        assert.equal(err.message.includes('sensitive-upstream-fragment'), false);
        assert.equal(err.message.includes('Incorrect API key provided'), false);
        assert.equal(err.message.includes('Bearer'), false);
        assert.match(err.message, /HTTP 401/);
        return true;
      }
    );

    const sanitized = sanitizeUpstreamErrorText(
      `Failed calling https://user:topsecret@proxy.local with Bearer ${leakedSecret} and api_key="sk-proj-999999"`
    );
    assert.equal(sanitized.includes(leakedSecret), false);
    assert.equal(sanitized.includes('topsecret'), false);
    assert.equal(sanitized.includes('sk-proj-999999'), false);
    assert.match(sanitized, /\[REDACTED\]/);
  });

  it('parses structured OCR response cleanly over OpenRouter OPENAI_COMPATIBLE transport', async () => {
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
        json: async () => ({
          model: 'openai/gpt-4.1-mini',
          choices: [
            {
              message: {
                content:
                  '```json\n' +
                  JSON.stringify({
                    milkCategory: 'BUFFALO',
                    axesMode: 'FAT_SNF',
                    warnings: ['Row 2 had faint ink'],
                    rows: [
                      { fat: 6.0, snf: 9.0, degree: null, ratePerLiter: 58.5, confidence: 0.98, rawText: '58.50' },
                      { fat: 6.5, snf: 9.0, degree: null, ratePerLiter: 61.0, confidence: 0.72, rawText: '61?' },
                    ],
                  }) +
                  '\n```',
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
        VISION_OCR_BASE_URL: 'https://openrouter.ai/api/v1',
        VISION_OCR_API_KEY: 'sk-or-v1-valid-test-key',
        VISION_OCR_MODEL_ID: 'openai/gpt-4.1-mini',
      },
      () =>
        service.extractRateMatrix({
          fileBase64: SAMPLE_PNG_BASE64,
          mimeType: 'image/png',
          fileName: 'buffalo-chart.png',
          milkCategoryHint: 'BUFFALO',
          targetAxesMode: 'FAT_SNF',
        })
    );

    assert.equal(captured.length, 1);
    assert.equal(captured[0].url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(captured[0].headers['Authorization'], 'Bearer sk-or-v1-valid-test-key');
    assert.equal(captured[0].headers['X-Title'], 'DFarm Smart Dairy');
    assert.equal(captured[0].body.model, 'openai/gpt-4.1-mini');
    assert.equal(captured[0].body.response_format.type, 'json_schema');
    assert.deepEqual(captured[0].body.provider, { require_parameters: true });

    assert.equal(res.provider, 'OPENAI_COMPATIBLE');
    assert.equal(res.modelId, 'openai/gpt-4.1-mini');
    assert.equal(res.milkCategory, 'BUFFALO');
    assert.equal(res.axesMode, 'FAT_SNF');
    assert.equal(res.summary.totalExtracted, 2);
    assert.equal(res.summary.validCount, 1);
    assert.equal(res.summary.uncertainCount, 1);
    assert.equal(res.cells[0].ratePerUnit, 58.5);
    assert.equal(res.cells[1].status, 'UNCERTAIN');
  });

  it('Route POST /api/v1/rate-charts/ocr-extract blocks OpenRouter key on default OPENAI provider and sanitizes upstream 401 without leaking secrets', async () => {
    const adminToken = tokenService.signToken({
      userId: tenant.adminId,
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      role: 'PRIMARY_DAIRY_ADMIN',
      actorType: 'STAFF',
      fullName: 'Test Primary Admin',
      phoneNumber: tenant.adminPhone,
    });

    const originalFetch = globalThis.fetch;
    let upstreamHits = 0;

    try {
      // 1a. Missing VISION_OCR_PROVIDER fails with VISION_OCR_CONFIGURATION_REQUIRED before any upstream call
      globalThis.fetch = async () => {
        upstreamHits += 1;
        throw new Error('Should not call any provider without explicit VISION_OCR_PROVIDER');
      };

      const missingProviderResp = await withEnv(
        {
          VISION_OCR_API_KEY: 'sk-or-v1-secret-missing-provider-route-test',
        },
        () =>
          api
            .post('/api/v1/rate-charts/ocr-extract')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
              fileBase64: SAMPLE_PNG_BASE64,
              mimeType: 'image/png',
              fileName: 'chart.png',
              milkCategory: 'COW',
            })
      );

      assert.equal(missingProviderResp.status, 503);
      assert.equal(missingProviderResp.body.success, false);
      assert.equal(missingProviderResp.body.error.code, 'VISION_OCR_CONFIGURATION_REQUIRED');
      assert.equal(JSON.stringify(missingProviderResp.body).includes('sk-or-v1'), false);
      assert.equal(JSON.stringify(missingProviderResp.body).includes('secret-missing-provider-route-test'), false);
      assert.equal(upstreamHits, 0);

      // 1b. Misconfigured OpenRouter key with explicit VISION_OCR_PROVIDER=OPENAI
      const mismatchResp = await withEnv(
        {
          VISION_OCR_PROVIDER: 'OPENAI',
          VISION_OCR_API_KEY: 'sk-or-v1-secret-mismatch-route-test',
        },
        () =>
          api
            .post('/api/v1/rate-charts/ocr-extract')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
              fileBase64: SAMPLE_PNG_BASE64,
              mimeType: 'image/png',
              fileName: 'chart.png',
              milkCategory: 'COW',
            })
      );

      assert.equal(mismatchResp.status, 503);
      assert.equal(mismatchResp.body.success, false);
      assert.equal(mismatchResp.body.error.code, 'VISION_OCR_PROVIDER_MISMATCH');
      assert.equal(JSON.stringify(mismatchResp.body).includes('sk-or-v1'), false);
      assert.equal(JSON.stringify(mismatchResp.body).includes('secret-mismatch-route-test'), false);
      assert.equal(upstreamHits, 0);

      // 2. Properly configured OpenRouter endpoint returning upstream HTTP 401 -> sanitized 502 error
      globalThis.fetch = async () => {
        upstreamHits += 1;
        return {
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
          text: async () =>
            JSON.stringify({
              error: {
                message: 'Invalid auth token sk-or-v1-revoked-secret-token-777',
              },
            }),
        };
      };

      const upstream401Resp = await withEnv(
        {
          VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
          VISION_OCR_BASE_URL: 'https://openrouter.ai/api/v1',
          VISION_OCR_API_KEY: 'sk-or-v1-revoked-secret-token-777',
          VISION_OCR_MODEL_ID: 'openai/gpt-4.1-mini',
        },
        () =>
          api
            .post('/api/v1/rate-charts/ocr-extract')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
              fileBase64: SAMPLE_PNG_BASE64,
              mimeType: 'image/png',
              fileName: 'chart.png',
              milkCategory: 'COW',
            })
      );

      assert.equal(upstream401Resp.status, 502);
      assert.equal(upstream401Resp.body.success, false);
      assert.equal(upstream401Resp.body.error.code, 'VISION_OCR_PROVIDER_ERROR');
      assert.equal(JSON.stringify(upstream401Resp.body).includes('sk-or-v1'), false);
      assert.equal(JSON.stringify(upstream401Resp.body).includes('revoked-secret-token-777'), false);
      assert.equal(upstreamHits, 1);

      // 3. Valid OpenRouter response over route
      globalThis.fetch = async (url) => {
        assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
        return {
          ok: true,
          status: 200,
          json: async () => ({
            model: 'openai/gpt-4.1-mini',
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    milkCategory: 'COW',
                    axesMode: 'FAT_SNF',
                    warnings: [],
                    rows: [
                      { fat: 3.5, snf: 8.5, degree: null, ratePerLiter: 41.25, confidence: 0.99, rawText: '41.25' },
                    ],
                  }),
                },
              },
            ],
          }),
        };
      };

      const okResp = await withEnv(
        {
          VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
          VISION_OCR_BASE_URL: 'https://openrouter.ai/api/v1',
          VISION_OCR_API_KEY: 'sk-or-v1-valid-route-test',
          VISION_OCR_MODEL_ID: 'openai/gpt-4.1-mini',
        },
        () =>
          api
            .post('/api/v1/rate-charts/ocr-extract')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
              fileBase64: SAMPLE_PNG_BASE64,
              mimeType: 'image/png',
              fileName: 'chart.png',
              milkCategory: 'COW',
            })
      );

      assert.equal(okResp.status, 200);
      assert.equal(okResp.body.success, true);
      assert.equal(okResp.body.data.provider, 'OPENAI_COMPATIBLE');
      assert.equal(okResp.body.data.modelId, 'openai/gpt-4.1-mini');
      assert.equal(okResp.body.data.requiresAdminReview, true);
      assert.equal(okResp.body.data.autoPublished, false);
      assert.equal(okResp.body.data.cells.length, 1);
      assert.equal(okResp.body.data.cells[0].ratePerUnit, 41.25);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('defaults timeoutMs to 120000ms for explicitly configured provider, sends stream:true, and parses OpenRouter SSE text/event-stream responses cleanly', async () => {
    withEnv({}, () => {
      assert.throws(
        () => resolveVisionOcrConfig(),
        (err) => err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' && err.statusCode === 503
      );
    });
    withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI',
        VISION_OCR_API_KEY: 'sk-proj-test-timeout-default',
      },
      () => {
        const defaultCfg = resolveVisionOcrConfig();
        assert.equal(defaultCfg.timeoutMs, 120000);
      }
    );

    const payloadJson = JSON.stringify({
      milkCategory: 'COW',
      axesMode: 'FAT_SNF',
      warnings: [],
      rows: [
        { fat: 4.0, snf: 8.5, degree: null, ratePerLiter: 44.5, confidence: 0.99, rawText: null },
        { fat: 4.5, snf: 8.5, degree: null, ratePerLiter: 46.75, confidence: 0.95, rawText: null },
      ],
    });
    const half = Math.floor(payloadJson.length / 2);

    const ssePayload = [
      ': OPENROUTER PROCESSING\n\n',
      `data: ${JSON.stringify({ model: 'openai/gpt-4.1-mini', choices: [{ delta: { content: payloadJson.slice(0, half) } }] })}\n\n`,
      ': OPENROUTER PROCESSING\n\n',
      `data: ${JSON.stringify({ model: 'openai/gpt-4.1-mini', choices: [{ delta: { content: payloadJson.slice(half) } }] })}\n\n`,
      'data: [DONE]\n\n',
    ];

    const capturedBodies = [];
    const mockFetch = async (_url, init) => {
      capturedBodies.push(JSON.parse(init.body));
      const encoder = new TextEncoder();
      const body = new ReadableStream({
        start(controller) {
          for (const chunk of ssePayload) {
            controller.enqueue(encoder.encode(chunk));
          }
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

    const service = new VisionOcrService({ fetchImpl: mockFetch });
    const result = await withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
        VISION_OCR_BASE_URL: 'https://openrouter.ai/api/v1',
        VISION_OCR_API_KEY: 'sk-or-v1-sse-stream-test-key',
        VISION_OCR_MODEL_ID: 'openai/gpt-4.1-mini',
      },
      () =>
        service.extractRateMatrix({
          fileBase64: SAMPLE_PNG_BASE64,
          mimeType: 'image/png',
          fileName: 'stream-chart.png',
          milkCategoryHint: 'COW',
          targetAxesMode: 'FAT_SNF',
        })
    );

    assert.equal(capturedBodies[0].stream, true);
    assert.equal(result.modelId, 'openai/gpt-4.1-mini');
    assert.equal(result.summary.totalExtracted, 2);
    assert.equal(result.summary.validCount, 2);
    assert.equal(result.cells[0].ratePerUnit, 44.5);
    assert.equal(result.cells[1].ratePerUnit, 46.75);
  });

  it('sanitizes mid-stream SSE error events and maps AbortError stalls to 504 VISION_OCR_TIMEOUT', async () => {
    const sseErrorFetch = async () => {
      const encoder = new TextEncoder();
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                error: { code: 401, message: 'Invalid token sk-or-v1-leaked-in-sse-stream' },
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
        body,
      };
    };

    const sseErrorService = new VisionOcrService({ fetchImpl: sseErrorFetch });
    await assert.rejects(
      () =>
        sseErrorService.extractRateMatrix(
          { fileBase64: SAMPLE_PNG_BASE64, mimeType: 'image/png' },
          {
            provider: 'OPENAI_COMPATIBLE',
            apiBaseUrl: 'https://openrouter.ai/api/v1',
            apiKey: 'sk-or-v1-sse-err-test',
            modelId: 'openai/gpt-4.1-mini',
          }
        ),
      (err) => {
        assert.equal(err.code, 'VISION_OCR_PROVIDER_ERROR');
        assert.equal(err.statusCode, 502);
        assert.equal(err.message.includes('sk-or-v1'), false);
        assert.equal(err.message.includes('leaked-in-sse-stream'), false);
        return true;
      }
    );

    const stalledFetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener(
          'abort',
          () => {
            const abortErr = new Error('The operation was aborted.');
            abortErr.name = 'AbortError';
            reject(abortErr);
          },
          { once: true }
        );
      });

    const timeoutService = new VisionOcrService({ fetchImpl: stalledFetch });
    await assert.rejects(
      () =>
        timeoutService.extractRateMatrix(
          { fileBase64: SAMPLE_PNG_BASE64, mimeType: 'image/png' },
          {
            provider: 'OPENAI_COMPATIBLE',
            apiBaseUrl: 'https://openrouter.ai/api/v1',
            apiKey: 'sk-or-v1-timeout-test',
            modelId: 'openai/gpt-4.1-mini',
            timeoutMs: 25,
          }
        ),
      (err) => err.code === 'VISION_OCR_TIMEOUT' && err.statusCode === 504 && /25ms/.test(err.message)
    );
  });

  it('bounds Attempt 2 retry timeout to remaining total budget and maps >10MB OCR payloads to HTTP 413 DOCUMENT_TOO_LARGE', async () => {
    const attemptTimeoutMs = [];
    const customClient = {
      name: 'OPENAI_COMPATIBLE',
      async extractStructuredTable(params) {
        attemptTimeoutMs.push(params.config.timeoutMs);
        if (attemptTimeoutMs.length === 1) {
          return { rawContent: 'not valid json', modelId: 'qwen/qwen3.7-flash', finishReason: 'stop' };
        }
        return {
          rawContent: JSON.stringify({
            milkCategory: 'COW',
            axesMode: 'FAT_SNF',
            warnings: [],
            rows: [{ fat: 4.0, snf: 8.5, degree: null, ratePerLiter: 42.0, confidence: 0.99, rawText: null }],
          }),
          modelId: 'qwen/qwen3.7-flash',
          finishReason: 'stop',
        };
      },
    };

    const budgetService = new VisionOcrService({ client: customClient });
    const recovered = await budgetService.extractRateMatrix(
      { fileBase64: SAMPLE_PNG_BASE64, mimeType: 'image/png', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
      {
        provider: 'OPENAI_COMPATIBLE',
        apiBaseUrl: 'https://api.bazaarlink.ai/v1',
        apiKey: 'sk-bl-budget-test',
        modelId: 'qwen/qwen3.7-flash',
        timeoutMs: 85000,
      }
    );
    assert.equal(recovered.cells.length, 1);
    assert.equal(attemptTimeoutMs.length, 2);
    // Attempt 1 now allocates 78% of budget (66300ms for 85000ms) instead of the legacy 60% (51000ms) cutoff
    assert.equal(attemptTimeoutMs[0], 66300);
    assert.ok(attemptTimeoutMs[1] <= 85000 && attemptTimeoutMs[1] >= 80000);

    // BazaarLink Qwen3.7 Flash disables default thinking on Attempt 1, maps SSE finish_reason=length empty content to TRUNCATED_RESPONSE,
    // and strips optional reasoning overrides if Attempt 1 gets HTTP 400
    const bazaarCalls = [];
    const bazaarService = new VisionOcrService({
      fetchImpl: async (_url, init) => {
        bazaarCalls.push(JSON.parse(init.body));
        if (bazaarCalls.length === 1) {
          return {
            ok: false,
            status: 400,
            headers: new Headers({ 'content-type': 'application/json' }),
            text: async () => JSON.stringify({ error: { message: 'Unsupported parameter' } }),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            model: 'qwen/qwen3.7-flash',
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    milkCategory: 'COW',
                    axesMode: 'FAT_SNF',
                    warnings: [],
                    snfValues: [8.5],
                    fatRows: [[4.0, 42.5]],
                    cellNotes: [],
                  }),
                },
              },
            ],
          }),
        };
      },
    });
    const bazaarOk = await bazaarService.extractRateMatrix(
      { fileBase64: SAMPLE_PNG_BASE64, mimeType: 'image/png', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
      {
        provider: 'OPENAI_COMPATIBLE',
        apiBaseUrl: 'https://api.bazaarlink.ai/v1',
        apiKey: 'sk-bl-thinking-off-test',
        modelId: 'qwen/qwen3.7-flash',
      }
    );
    assert.equal(bazaarOk.cells[0].ratePerUnit, 42.5);
    assert.equal(bazaarCalls.length, 2);
    assert.equal(bazaarCalls[0].include_reasoning, false);
    assert.deepEqual(bazaarCalls[0].reasoning, { enabled: false, exclude: true });
    assert.equal(bazaarCalls[0].enable_thinking, false);
    assert.equal(bazaarCalls[1].include_reasoning, undefined);
    assert.equal(bazaarCalls[1].reasoning, undefined);
    assert.equal(bazaarCalls[1].enable_thinking, undefined);

    // SSE stream with empty content + finish_reason='length' throws VISION_OCR_TRUNCATED_RESPONSE and triggers Attempt 2
    const sseLengthCalls = [];
    const sseLengthService = new VisionOcrService({
      fetchImpl: async (_url, init) => {
        sseLengthCalls.push(JSON.parse(init.body));
        if (sseLengthCalls.length === 1) {
          const encoder = new TextEncoder();
          return {
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'text/event-stream' }),
            body: new ReadableStream({
              start(ctrl) {
                ctrl.enqueue(
                  encoder.encode(
                    `data: ${JSON.stringify({
                      model: 'qwen/qwen3.7-flash',
                      choices: [{ delta: { reasoning: 'thinking...' }, finish_reason: 'length' }],
                    })}\n\ndata: [DONE]\n\n`
                  )
                );
                ctrl.close();
              },
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            model: 'qwen/qwen3.7-flash',
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    milkCategory: 'COW',
                    axesMode: 'FAT_SNF',
                    warnings: [],
                    snfValues: [8.5],
                    fatRows: [[4.0, 43.0]],
                    cellNotes: [],
                  }),
                },
              },
            ],
          }),
        };
      },
    });
    const sseRecovered = await sseLengthService.extractRateMatrix(
      { fileBase64: SAMPLE_PNG_BASE64, mimeType: 'image/png', milkCategoryHint: 'COW', targetAxesMode: 'FAT_SNF' },
      {
        provider: 'OPENAI_COMPATIBLE',
        apiBaseUrl: 'https://api.bazaarlink.ai/v1',
        apiKey: 'sk-bl-sse-length-test',
        modelId: 'qwen/qwen3.7-flash',
      }
    );
    assert.equal(sseLengthCalls.length, 2);
    assert.equal(sseRecovered.cells[0].ratePerUnit, 43.0);
    assert.ok(sseRecovered.warnings.some((w) => /VISION_OCR_TRUNCATED_RESPONSE/.test(w)));

    // 10.5 MB decoded image encoded as ~14 MB base64 passes express.json(16mb) and returns structured 413 DOCUMENT_TOO_LARGE
    const adminToken = tokenService.signToken({
      userId: tenant.adminId,
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      role: 'PRIMARY_DAIRY_ADMIN',
      actorType: 'STAFF',
      fullName: 'Test Primary Admin',
      phoneNumber: tenant.adminPhone,
    });
    const oversizedBase64 = Buffer.alloc(10.5 * 1024 * 1024, 65).toString('base64');
    const tooLargeResp = await withEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
        VISION_OCR_BASE_URL: 'https://api.bazaarlink.ai/v1',
        VISION_OCR_API_KEY: 'sk-bl-oversize-test',
        VISION_OCR_MODEL_ID: 'qwen/qwen3.7-flash',
      },
      () =>
        api
          .post('/api/v1/rate-charts/ocr-extract')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            fileBase64: `data:image/png;base64,${oversizedBase64}`,
            mimeType: 'image/png',
            fileName: 'huge-photo.png',
            milkCategory: 'COW',
          })
    );
    assert.equal(tooLargeResp.status, 413);
    assert.equal(tooLargeResp.body.success, false);
    assert.equal(tooLargeResp.body.error.code, 'DOCUMENT_TOO_LARGE');
  });
});
