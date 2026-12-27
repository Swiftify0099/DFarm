import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, seedIsolatedDairyTenant, tokenService } from './test-harness.mjs';

const {
  resolveVisionOcrConfig,
  validateVisionOcrConfig,
  isExactGoogleGeminiNativeBaseUrl,
  VisionOcrService,
} = await import('../dist/integrations/vision/VisionOcrProvider.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

const ALL_OCR_ENV_KEYS = [
  'VISION_OCR_PROVIDER',
  'VISION_OCR_BASE_URL',
  'VISION_OCR_API_KEY',
  'VISION_OCR_MODEL_ID',
  'VISION_OCR_TIMEOUT_MS',
  'VISION_OCR_MAX_TOKENS',
  'VISION_OCR_MAX_RETRIES',
  'VISION_OCR_MAX_FILE_BYTES',
  'VISION_OCR_FALLBACK_MODELS',
  'VISION_OCR_THINKING_LEVEL',
  'VISION_OCR_PDF_MAX_PAGES',
  'VISION_OCR_PDF_SCALE',
  'VISION_OCR_PDF_MAX_DIMENSION_PX',
  'VISION_OCR_PDF_MAX_TOTAL_IMAGE_BYTES',
  'VISION_OCR_PDF_TIMEOUT_MS',
  'OPENAI_API_KEY',
  'GEMINI_API_KEY',
];

const GEMINI_NATIVE_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const FAKE_GEMINI_KEY = 'AIzaSyFakeExplicitEnvTestKey000123456789';
const FAKE_OPENAI_KEY = 'sk-proj-fake-explicit-env-openai-key-9999';
const FAKE_BAZAAR_KEY = 'sk-bl-fake-explicit-env-bazaar-key-8888';
const FAKE_OPENROUTER_KEY = 'sk-or-v1-fake-explicit-env-openrouter-7777';
const SAMPLE_PNG_BASE64 = Buffer.from('fake-png-explicit-env-config-test').toString('base64');

function withCleanEnv(envPatch, fn) {
  const prev = {};
  for (const key of ALL_OCR_ENV_KEYS) {
    prev[key] = process.env[key];
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(envPatch)) {
    if (value !== undefined) {
      process.env[key] = value;
    }
  }
  const restore = () => {
    for (const key of ALL_OCR_ENV_KEYS) {
      if (prev[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev[key];
      }
    }
  };
  try {
    const result = fn();
    if (result && typeof result.then === 'function') {
      return Promise.resolve(result).finally(restore);
    }
    restore();
    return result;
  } catch (err) {
    restore();
    throw err;
  }
}

describe('Vision OCR Explicit Environment Configuration & Zero-Fallback Regression Tests', () => {
  let tenant;
  let adminToken;

  before(async () => {
    tenant = await seedIsolatedDairyTenant({
      dairyName: 'Explicit OCR Env Config Dairy',
      adminRole: 'PRIMARY_DAIRY_ADMIN',
    });
    adminToken = tokenService.signToken({
      userId: tenant.adminId,
      organizationId: tenant.orgId,
      centerId: tenant.centerAId,
      role: 'PRIMARY_DAIRY_ADMIN',
      actorType: 'STAFF',
      fullName: 'Explicit Env Admin',
      phoneNumber: tenant.adminPhone,
    });
  });

  it('1. missing, empty, whitespace, or unsupported VISION_OCR_PROVIDER produces VISION_OCR_CONFIGURATION_REQUIRED', async () => {
    let fetchCalls = 0;
    const svc = new VisionOcrService({
      fetchImpl: async () => {
        fetchCalls += 1;
        throw new Error('fetch must not be called without explicit valid provider');
      },
    });

    for (const patch of [
      {},
      { VISION_OCR_PROVIDER: '' },
      { VISION_OCR_PROVIDER: '   ' },
      { VISION_OCR_PROVIDER: 'OPENROUTER' },
      { VISION_OCR_PROVIDER: 'BAZAARLINK' },
      { VISION_OCR_PROVIDER: 'ANTHROPIC' },
      { VISION_OCR_PROVIDER: 'UNKNOWN_PROVIDER' },
    ]) {
      await withCleanEnv(patch, async () => {
        assert.throws(
          () => resolveVisionOcrConfig(),
          (err) => err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' && err.statusCode === 503
        );
        await assert.rejects(
          () => svc.extractRateMatrix({ fileBase64: SAMPLE_PNG_BASE64, mimeType: 'image/png' }),
          (err) => err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' && err.statusCode === 503
        );
      });
    }

    // Explicit empty override must not fall back to process.env.VISION_OCR_PROVIDER or OPENAI
    withCleanEnv(
      {
        VISION_OCR_PROVIDER: 'GOOGLE_GEMINI',
        VISION_OCR_BASE_URL: GEMINI_NATIVE_BASE,
        VISION_OCR_API_KEY: FAKE_GEMINI_KEY,
        VISION_OCR_MODEL_ID: 'gemini-3.8-flash',
      },
      () => {
        assert.throws(
          () => resolveVisionOcrConfig({ provider: '' }),
          (err) => err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' && err.statusCode === 503
        );
      }
    );

    // Direct validateVisionOcrConfig check on missing/unsupported provider
    assert.throws(
      () =>
        validateVisionOcrConfig({
          provider: '',
          apiBaseUrl: GEMINI_NATIVE_BASE,
          apiKey: FAKE_GEMINI_KEY,
          modelId: 'gemini-3.8-flash',
          timeoutMs: 120000,
          maxFileBytes: 1024 * 1024,
        }),
      (err) => err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' && err.statusCode === 503
    );

    assert.equal(fetchCalls, 0);
  });

  it('2. missing Google API key fails with VISION_OCR_CONFIGURATION_REQUIRED before any network request', async () => {
    let fetchCalls = 0;
    const svc = new VisionOcrService({
      fetchImpl: async () => {
        fetchCalls += 1;
        throw new Error('fetch must not be called when Google API key is missing');
      },
    });

    for (const keyPatch of [{}, { VISION_OCR_API_KEY: '' }, { VISION_OCR_API_KEY: '   ' }]) {
      await withCleanEnv(
        {
          VISION_OCR_PROVIDER: 'GOOGLE_GEMINI',
          VISION_OCR_BASE_URL: GEMINI_NATIVE_BASE,
          VISION_OCR_MODEL_ID: 'gemini-3.8-flash',
          ...keyPatch,
        },
        async () => {
          assert.throws(
            () => resolveVisionOcrConfig(),
            (err) =>
              err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' &&
              err.statusCode === 503 &&
              Array.isArray(err.details?.missingFields) &&
              err.details.missingFields.includes('VISION_OCR_API_KEY')
          );
          await assert.rejects(
            () => svc.extractRateMatrix({ fileBase64: SAMPLE_PNG_BASE64, mimeType: 'image/png' }),
            (err) => err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' && err.statusCode === 503
          );
        }
      );
    }

    assert.throws(
      () =>
        validateVisionOcrConfig({
          provider: 'GOOGLE_GEMINI',
          apiBaseUrl: GEMINI_NATIVE_BASE,
          apiKey: '',
          modelId: 'gemini-3.8-flash',
          timeoutMs: 120000,
          maxFileBytes: 1024 * 1024,
        }),
      (err) =>
        err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' &&
        err.details?.missingFields?.includes('VISION_OCR_API_KEY')
    );

    assert.equal(fetchCalls, 0);
  });

  it('3. missing Google base URL fails with VISION_OCR_CONFIGURATION_REQUIRED before any network request', async () => {
    let fetchCalls = 0;
    const svc = new VisionOcrService({
      fetchImpl: async () => {
        fetchCalls += 1;
        throw new Error('fetch must not be called when Google base URL is missing');
      },
    });

    for (const urlPatch of [{}, { VISION_OCR_BASE_URL: '' }, { VISION_OCR_BASE_URL: '   ' }]) {
      await withCleanEnv(
        {
          VISION_OCR_PROVIDER: 'GOOGLE_GEMINI',
          VISION_OCR_API_KEY: FAKE_GEMINI_KEY,
          VISION_OCR_MODEL_ID: 'gemini-3.8-flash',
          ...urlPatch,
        },
        async () => {
          assert.throws(
            () => resolveVisionOcrConfig(),
            (err) =>
              err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' &&
              err.statusCode === 503 &&
              Array.isArray(err.details?.missingFields) &&
              err.details.missingFields.includes('VISION_OCR_BASE_URL')
          );
          await assert.rejects(
            () => svc.extractRateMatrix({ fileBase64: SAMPLE_PNG_BASE64, mimeType: 'image/png' }),
            (err) => err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' && err.statusCode === 503
          );
        }
      );
    }

    assert.throws(
      () =>
        validateVisionOcrConfig({
          provider: 'GOOGLE_GEMINI',
          apiBaseUrl: '',
          apiKey: FAKE_GEMINI_KEY,
          modelId: 'gemini-3.8-flash',
          timeoutMs: 120000,
          maxFileBytes: 1024 * 1024,
        }),
      (err) =>
        err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' &&
        err.details?.missingFields?.includes('VISION_OCR_BASE_URL')
    );

    assert.equal(fetchCalls, 0);
  });

  it('4. missing Google model ID fails with VISION_OCR_CONFIGURATION_REQUIRED before any network request', async () => {
    let fetchCalls = 0;
    const svc = new VisionOcrService({
      fetchImpl: async () => {
        fetchCalls += 1;
        throw new Error('fetch must not be called when Google model ID is missing');
      },
    });

    for (const modelPatch of [
      {},
      { VISION_OCR_MODEL_ID: '' },
      { VISION_OCR_MODEL_ID: '   ' },
      { VISION_OCR_MODEL_ID: 'models/' },
    ]) {
      await withCleanEnv(
        {
          VISION_OCR_PROVIDER: 'GOOGLE_GEMINI',
          VISION_OCR_BASE_URL: GEMINI_NATIVE_BASE,
          VISION_OCR_API_KEY: FAKE_GEMINI_KEY,
          ...modelPatch,
        },
        async () => {
          assert.throws(
            () => resolveVisionOcrConfig(),
            (err) =>
              err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' &&
              err.statusCode === 503 &&
              Array.isArray(err.details?.missingFields) &&
              err.details.missingFields.includes('VISION_OCR_MODEL_ID')
          );
          await assert.rejects(
            () => svc.extractRateMatrix({ fileBase64: SAMPLE_PNG_BASE64, mimeType: 'image/png' }),
            (err) => err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' && err.statusCode === 503
          );
        }
      );
    }

    assert.equal(fetchCalls, 0);
  });

  it('5. correct Google config resolves, validates exact native base URL, respects tuning vars, and uses /models/{MODEL_ID}:generateContent with x-goog-api-key', async () => {
    const captured = [];
    const svc = new VisionOcrService({
      fetchImpl: async (url, init) => {
        captured.push({ url, headers: init.headers, body: JSON.parse(init.body) });
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            modelVersion: 'gemini-3.8-flash',
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        milkCategory: 'COW',
                        axesMode: 'FAT_SNF',
                        documentTitle: 'Test Chart',
                        effectiveDate: null,
                        warnings: [],
                        snfValues: [8.5],
                        fatRows: [[3.5, 40.5]],
                        cellNotes: [],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        };
      },
    });

    await withCleanEnv(
      {
        VISION_OCR_PROVIDER: 'google_gemini',
        VISION_OCR_BASE_URL: `${GEMINI_NATIVE_BASE}/`,
        VISION_OCR_API_KEY: FAKE_GEMINI_KEY,
        VISION_OCR_MODEL_ID: 'gemini-3.8-flash',
        VISION_OCR_TIMEOUT_MS: '90000',
        VISION_OCR_MAX_TOKENS: '32768',
        VISION_OCR_MAX_RETRIES: '3',
        VISION_OCR_MAX_FILE_BYTES: '5242880',
      },
      async () => {
        const cfg = resolveVisionOcrConfig();
        assert.equal(cfg.provider, 'GOOGLE_GEMINI');
        assert.equal(cfg.apiBaseUrl, GEMINI_NATIVE_BASE);
        assert.equal(cfg.apiKey, FAKE_GEMINI_KEY);
        assert.equal(cfg.modelId, 'gemini-3.8-flash');
        assert.equal(cfg.timeoutMs, 90000);
        assert.equal(cfg.maxTokens, 32768);
        assert.equal(cfg.maxRetries, 3);
        assert.equal(cfg.maxFileBytes, 5242880);
        assert.equal(isExactGoogleGeminiNativeBaseUrl(cfg.apiBaseUrl), true);
        assert.doesNotThrow(() => validateVisionOcrConfig(cfg));

        const res = await svc.extractRateMatrix({
          fileBase64: SAMPLE_PNG_BASE64,
          mimeType: 'image/png',
          milkCategoryHint: 'COW',
          targetAxesMode: 'FAT_SNF',
        });

        assert.equal(captured.length, 1);
        assert.equal(
          captured[0].url,
          `${GEMINI_NATIVE_BASE}/models/gemini-3.8-flash:generateContent`
        );
        assert.equal(captured[0].headers['x-goog-api-key'], FAKE_GEMINI_KEY);
        assert.equal(captured[0].headers['Authorization'], undefined);
        assert.equal(captured[0].body.generationConfig.maxOutputTokens, 32768);
        assert.equal(res.provider, 'GOOGLE_GEMINI');
        assert.equal(res.modelId, 'gemini-3.8-flash');
        assert.equal(res.cells[0].ratePerUnit, 40.5);
      }
    );

    // Reject non-exact Google native base URLs
    for (const badUrl of [
      'http://generativelanguage.googleapis.com/v1beta',
      'https://generativelanguage.googleapis.com/v1',
      'https://generativelanguage.googleapis.com/v1beta/openai',
      'https://generativelanguage.googleapis.com:8443/v1beta',
      `https://generativelanguage.googleapis.com/v1beta?key=${FAKE_GEMINI_KEY}`,
      'https://api.bazaarlink.ai/v1',
      'https://api.openai.com/v1',
      'https://openrouter.ai/api/v1',
    ]) {
      assert.equal(isExactGoogleGeminiNativeBaseUrl(badUrl), false, `Expected rejected URL: ${badUrl}`);
      assert.throws(
        () =>
          validateVisionOcrConfig({
            provider: 'GOOGLE_GEMINI',
            apiBaseUrl: badUrl,
            apiKey: FAKE_GEMINI_KEY,
            modelId: 'gemini-3.8-flash',
            timeoutMs: 120000,
            maxFileBytes: 1024 * 1024,
          }),
        (err) => err.code === 'VISION_OCR_PROVIDER_MISMATCH' && err.statusCode === 503
      );
    }

    // Invalid non-empty tuning env vars fail validation clearly
    for (const invalidTuning of [
      { VISION_OCR_TIMEOUT_MS: 'abc' },
      { VISION_OCR_TIMEOUT_MS: '-100' },
      { VISION_OCR_MAX_TOKENS: '0' },
      { VISION_OCR_MAX_RETRIES: '-1' },
      { VISION_OCR_MAX_RETRIES: '1.5' },
      { VISION_OCR_MAX_FILE_BYTES: 'not-a-number' },
    ]) {
      withCleanEnv(
        {
          VISION_OCR_PROVIDER: 'GOOGLE_GEMINI',
          VISION_OCR_BASE_URL: GEMINI_NATIVE_BASE,
          VISION_OCR_API_KEY: FAKE_GEMINI_KEY,
          VISION_OCR_MODEL_ID: 'gemini-3.8-flash',
          ...invalidTuning,
        },
        () => {
          assert.throws(
            () => resolveVisionOcrConfig(),
            (err) => err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' && err.statusCode === 503
          );
        }
      );
    }

    // Safety bounds remain enforced for valid out-of-range tuning numbers
    withCleanEnv(
      {
        VISION_OCR_PROVIDER: 'GOOGLE_GEMINI',
        VISION_OCR_BASE_URL: GEMINI_NATIVE_BASE,
        VISION_OCR_API_KEY: FAKE_GEMINI_KEY,
        VISION_OCR_MODEL_ID: 'gemini-3.8-flash',
        VISION_OCR_MAX_TOKENS: '999999',
        VISION_OCR_MAX_RETRIES: '10',
      },
      () => {
        const clamped = resolveVisionOcrConfig();
        assert.equal(clamped.maxTokens, 65536);
        assert.equal(clamped.maxRetries, 3);
      }
    );
  });

  it('6. Google credentials never fall back to GEMINI_API_KEY, OPENAI_API_KEY, BazaarLink, or another provider', async () => {
    // Missing VISION_OCR_API_KEY must NOT fall back to GEMINI_API_KEY or OPENAI_API_KEY
    withCleanEnv(
      {
        VISION_OCR_PROVIDER: 'GOOGLE_GEMINI',
        VISION_OCR_BASE_URL: GEMINI_NATIVE_BASE,
        VISION_OCR_MODEL_ID: 'gemini-3.8-flash',
        GEMINI_API_KEY: FAKE_GEMINI_KEY,
        OPENAI_API_KEY: FAKE_OPENAI_KEY,
      },
      () => {
        assert.throws(
          () => resolveVisionOcrConfig(),
          (err) =>
            err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' &&
            err.details?.missingFields?.includes('VISION_OCR_API_KEY')
        );
      }
    );

    // Google AI Studio key rejected if targeted at BazaarLink, OpenAI, or OpenRouter
    for (const [provider, url, model] of [
      ['OPENAI_COMPATIBLE', 'https://api.bazaarlink.ai/v1', 'qwen/qwen3.7-flash'],
      ['OPENAI', 'https://api.openai.com/v1', 'gpt-4.1-mini'],
      ['OPENAI_COMPATIBLE', 'https://openrouter.ai/api/v1', 'openai/gpt-4.1-mini'],
    ]) {
      assert.throws(
        () =>
          validateVisionOcrConfig({
            provider,
            apiBaseUrl: url,
            apiKey: FAKE_GEMINI_KEY,
            modelId: model,
            timeoutMs: 30000,
            maxFileBytes: 1024 * 1024,
          }),
        (err) => err.code === 'VISION_OCR_PROVIDER_MISMATCH' && err.statusCode === 503
      );
    }

    // Persistent HTTP 503 on native GOOGLE_GEMINI stays strictly on generativelanguage.googleapis.com (never switches to BazaarLink/OpenAI/OpenRouter)
    const calledHosts = [];
    const svc503 = new VisionOcrService({
      fetchImpl: async (url) => {
        calledHosts.push(new URL(url).hostname);
        return {
          ok: false,
          status: 503,
          statusText: 'Service Unavailable',
          headers: new Headers({ 'content-type': 'application/json' }),
          text: async () => JSON.stringify({ error: { status: 'UNAVAILABLE', message: 'Temporarily busy' } }),
        };
      },
    });

    await assert.rejects(
      () =>
        svc503.extractRateMatrix(
          { fileBase64: SAMPLE_PNG_BASE64, mimeType: 'image/png' },
          {
            provider: 'GOOGLE_GEMINI',
            apiBaseUrl: GEMINI_NATIVE_BASE,
            apiKey: FAKE_GEMINI_KEY,
            modelId: 'gemini-3.8-flash',
            fallbackModels: ['gemini-3.5-flash-lite'],
            timeoutMs: 15000,
            maxRetries: 2,
            retryBaseDelayMs: 0,
          }
        ),
      (err) => err.code === 'VISION_OCR_PROVIDER_ERROR'
    );

    assert.ok(calledHosts.length > 0);
    assert.ok(calledHosts.every((host) => host === 'generativelanguage.googleapis.com'));
  });

  it('7. no implicit OPENAI/BazaarLink selection in code, render.yaml, .env.example, or /rate-charts/ocr-jobs route', async () => {
    // Even with OPENAI_API_KEY or GEMINI_API_KEY or VISION_OCR_API_KEY present, no provider is implicitly selected
    for (const patch of [
      {},
      { OPENAI_API_KEY: FAKE_OPENAI_KEY },
      { GEMINI_API_KEY: FAKE_GEMINI_KEY },
      { VISION_OCR_API_KEY: FAKE_BAZAAR_KEY },
      { VISION_OCR_BASE_URL: 'https://api.bazaarlink.ai/v1', VISION_OCR_MODEL_ID: 'qwen/qwen3.7-flash' },
    ]) {
      withCleanEnv(patch, () => {
        assert.throws(
          () => resolveVisionOcrConfig(),
          (err) => err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' && err.statusCode === 503
        );
      });
    }

    // Route POST /api/v1/rate-charts/ocr-jobs returns 503 VISION_OCR_CONFIGURATION_REQUIRED without calling fetch
    const originalFetch = globalThis.fetch;
    let routeFetchCalls = 0;
    try {
      globalThis.fetch = async () => {
        routeFetchCalls += 1;
        throw new Error('fetch must not be called when VISION_OCR_PROVIDER is missing');
      };
      const resp = await withCleanEnv({}, () =>
        api
          .post('/api/v1/rate-charts/ocr-jobs')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            fileBase64: SAMPLE_PNG_BASE64,
            mimeType: 'image/png',
            fileName: 'chart.png',
            milkCategory: 'COW',
          })
      );
      assert.equal(resp.status, 503);
      assert.equal(resp.body.success, false);
      assert.equal(resp.body.error.code, 'VISION_OCR_CONFIGURATION_REQUIRED');
      assert.equal(routeFetchCalls, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }

    // Verify render.yaml dfarm-backend OCR keys all use sync: false with zero hardcoded provider values
    const renderYaml = fs.readFileSync(path.join(REPO_ROOT, 'render.yaml'), 'utf8');
    const requiredRenderOcrKeys = [
      'VISION_OCR_PROVIDER',
      'VISION_OCR_BASE_URL',
      'VISION_OCR_API_KEY',
      'VISION_OCR_MODEL_ID',
      'VISION_OCR_TIMEOUT_MS',
      'VISION_OCR_MAX_TOKENS',
      'VISION_OCR_MAX_RETRIES',
      'VISION_OCR_MAX_FILE_BYTES',
      'VISION_OCR_PDF_MAX_PAGES',
      'VISION_OCR_PDF_SCALE',
      'VISION_OCR_PDF_MAX_DIMENSION_PX',
      'VISION_OCR_PDF_MAX_TOTAL_IMAGE_BYTES',
      'VISION_OCR_PDF_TIMEOUT_MS',
    ];
    for (const key of requiredRenderOcrKeys) {
      const pattern = new RegExp(`- key: ${key}\\r?\\n\\s+sync: false`);
      assert.match(renderYaml, pattern, `render.yaml must mark ${key} as sync: false`);
    }
    assert.equal(/bazaarlink/i.test(renderYaml), false, 'render.yaml must not contain BazaarLink defaults');
    assert.equal(/qwen3\.7-flash/i.test(renderYaml), false, 'render.yaml must not contain qwen3.7-flash default');
    assert.equal(/value:\s*"?OPENAI/i.test(renderYaml), false, 'render.yaml must not contain OPENAI value default');

    // Verify .env.example has empty placeholders for all OCR variables and no active BazaarLink/OPENAI defaults
    const envExample = fs.readFileSync(path.join(REPO_ROOT, '.env.example'), 'utf8');
    const activeLines = envExample
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith('VISION_OCR_'));
    const activeMap = new Map(
      activeLines.map((line) => {
        const eq = line.indexOf('=');
        return [line.slice(0, eq), line.slice(eq + 1)];
      })
    );
    for (const key of [...requiredRenderOcrKeys, 'VISION_OCR_FALLBACK_MODELS', 'VISION_OCR_THINKING_LEVEL']) {
      assert.equal(activeMap.has(key), true, `.env.example must include empty placeholder for ${key}`);
      assert.equal(activeMap.get(key), '', `.env.example placeholder ${key} must be empty`);
    }
  });

  it('8. existing provider-specific configurations continue working only when explicitly selected (and never fall back to OPENAI_API_KEY)', () => {
    // Explicit OPENAI with VISION_OCR_API_KEY works; without VISION_OCR_API_KEY does NOT fall back to OPENAI_API_KEY
    withCleanEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI',
        VISION_OCR_API_KEY: FAKE_OPENAI_KEY,
      },
      () => {
        const cfg = resolveVisionOcrConfig();
        assert.equal(cfg.provider, 'OPENAI');
        assert.equal(cfg.apiBaseUrl, 'https://api.openai.com/v1');
        assert.equal(cfg.modelId, 'gpt-4.1-mini');
        assert.doesNotThrow(() => validateVisionOcrConfig(cfg));
      }
    );

    withCleanEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI',
        OPENAI_API_KEY: FAKE_OPENAI_KEY,
      },
      () => {
        const cfg = resolveVisionOcrConfig();
        assert.equal(cfg.apiKey, '');
        assert.throws(
          () => validateVisionOcrConfig(cfg),
          (err) => err.code === 'VISION_OCR_CREDENTIALS_MISSING' && err.statusCode === 503
        );
      }
    );

    // Explicit OPENAI_COMPATIBLE (OpenRouter)
    withCleanEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
        VISION_OCR_BASE_URL: 'https://openrouter.ai/api/v1',
        VISION_OCR_API_KEY: FAKE_OPENROUTER_KEY,
        VISION_OCR_MODEL_ID: 'openai/gpt-4.1-mini',
      },
      () => {
        const cfg = resolveVisionOcrConfig();
        assert.equal(cfg.provider, 'OPENAI_COMPATIBLE');
        assert.doesNotThrow(() => validateVisionOcrConfig(cfg));
      }
    );

    // Explicit OPENAI_COMPATIBLE (BazaarLink)
    withCleanEnv(
      {
        VISION_OCR_PROVIDER: 'OPENAI_COMPATIBLE',
        VISION_OCR_BASE_URL: 'https://api.bazaarlink.ai/v1',
        VISION_OCR_API_KEY: FAKE_BAZAAR_KEY,
        VISION_OCR_MODEL_ID: 'qwen/qwen3.7-flash',
      },
      () => {
        const cfg = resolveVisionOcrConfig();
        assert.equal(cfg.provider, 'OPENAI_COMPATIBLE');
        assert.doesNotThrow(() => validateVisionOcrConfig(cfg));
      }
    );

    // Explicit QWEN_VL (self-hosted)
    withCleanEnv(
      {
        VISION_OCR_PROVIDER: 'QWEN_VL',
        VISION_OCR_BASE_URL: 'https://vlm.internal.dairy.local/v1',
      },
      () => {
        const cfg = resolveVisionOcrConfig();
        assert.equal(cfg.provider, 'QWEN_VL');
        assert.equal(cfg.modelId, 'Qwen/Qwen3-VL-8B-Instruct');
        assert.doesNotThrow(() => validateVisionOcrConfig(cfg));
      }
    );
  });

  it('9. secrets never appear in configuration errors, mismatch errors, or upstream error payloads', async () => {
    const assertNoLeak = (err, secrets) => {
      const serialized = JSON.stringify({ message: err.message, details: err.details });
      for (const secret of secrets) {
        assert.equal(serialized.includes(secret), false, `Secret leaked in error: ${serialized}`);
      }
      return true;
    };

    // Secret mistakenly placed in VISION_OCR_PROVIDER
    withCleanEnv({ VISION_OCR_PROVIDER: FAKE_GEMINI_KEY }, () => {
      assert.throws(
        () => resolveVisionOcrConfig(),
        (err) => err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' && assertNoLeak(err, [FAKE_GEMINI_KEY])
      );
    });

    // Secret embedded in query string and userinfo of VISION_OCR_BASE_URL
    const querySecret = 'SuperSecretQueryToken991122';
    const userPassSecret = 'TopSecretPassword445566';
    assert.throws(
      () =>
        validateVisionOcrConfig({
          provider: 'GOOGLE_GEMINI',
          apiBaseUrl: `https://admin:${userPassSecret}@generativelanguage.googleapis.com/v1beta?key=${querySecret}`,
          apiKey: FAKE_GEMINI_KEY,
          modelId: 'gemini-3.8-flash',
          timeoutMs: 30000,
          maxFileBytes: 1024 * 1024,
        }),
      (err) =>
        err.code === 'VISION_OCR_PROVIDER_MISMATCH' &&
        assertNoLeak(err, [FAKE_GEMINI_KEY, querySecret, userPassSecret])
    );

    // Upstream 401 & 503 error bodies containing API key
    for (const status of [401, 503]) {
      const svc = new VisionOcrService({
        fetchImpl: async () => ({
          ok: false,
          status,
          statusText: status === 401 ? 'Unauthorized' : 'Service Unavailable',
          headers: new Headers({ 'content-type': 'application/json' }),
          text: async () =>
            JSON.stringify({
              error: {
                status: status === 401 ? 'UNAUTHENTICATED' : 'UNAVAILABLE',
                message: `Request failed with x-goog-api-key=${FAKE_GEMINI_KEY} and Authorization: Bearer ${FAKE_OPENAI_KEY}`,
              },
            }),
        }),
      });
      await assert.rejects(
        () =>
          svc.extractRateMatrix(
            { fileBase64: SAMPLE_PNG_BASE64, mimeType: 'image/png' },
            {
              provider: 'GOOGLE_GEMINI',
              apiBaseUrl: GEMINI_NATIVE_BASE,
              apiKey: FAKE_GEMINI_KEY,
              modelId: 'gemini-3.8-flash',
              fallbackModels: [],
              maxRetries: 0,
            }
          ),
        (err) =>
          err.code === 'VISION_OCR_PROVIDER_ERROR' &&
          assertNoLeak(err, [FAKE_GEMINI_KEY, FAKE_OPENAI_KEY])
      );
    }

    // Mismatch error with GEMINI_API_KEY / OPENAI_API_KEY in env
    withCleanEnv(
      {
        VISION_OCR_PROVIDER: 'GOOGLE_GEMINI',
        VISION_OCR_BASE_URL: GEMINI_NATIVE_BASE,
        VISION_OCR_MODEL_ID: 'gemini-3.8-flash',
        GEMINI_API_KEY: FAKE_GEMINI_KEY,
        OPENAI_API_KEY: FAKE_OPENAI_KEY,
      },
      () => {
        assert.throws(
          () => resolveVisionOcrConfig(),
          (err) =>
            err.code === 'VISION_OCR_CONFIGURATION_REQUIRED' &&
            assertNoLeak(err, [FAKE_GEMINI_KEY, FAKE_OPENAI_KEY])
        );
      }
    );
  });
});
