import { z } from 'zod';
import {
  derivePricingAxesMode,
  type DairyMeasurementConfigDTO,
  type MilkCategory,
  type PricingAxesMode,
} from '@dfarm/shared-types';
import { AppError } from '../../shared/errors/app-error.js';

export type VisionProviderType = 'OPENAI' | 'OPENAI_COMPATIBLE' | 'QWEN_VL';

export interface VisionOcrProviderConfig {
  provider: VisionProviderType;
  apiBaseUrl: string;
  apiKey: string;
  modelId: string;
  timeoutMs: number;
  maxFileBytes: number;
}

export interface VisionOcrExtractInput {
  fileBase64: string;
  mimeType: string;
  fileName?: string;
  milkCategoryHint?: MilkCategory | 'COW' | 'BUFFALO';
  targetAxesMode?: PricingAxesMode;
  measurementConfig?: DairyMeasurementConfigDTO;
}

export type ExtractedCellStatus = 'VALID' | 'UNCERTAIN' | 'MISSING' | 'INVALID';

export interface ExtractedRateMatrixCell {
  id: string;
  fatPercentage: number | null;
  snfPercentage: number | null;
  degreePercentage: number | null;
  ratePerUnit: number | null;
  confidence: number | null;
  status: ExtractedCellStatus;
  reasons: string[];
  rawText?: string | null;
}

export interface VisionOcrExtractionResult {
  provider: VisionProviderType;
  modelId: string;
  milkCategory: MilkCategory | 'COW' | 'BUFFALO';
  axesMode: PricingAxesMode;
  warnings: string[];
  cells: ExtractedRateMatrixCell[];
  summary: {
    totalExtracted: number;
    validCount: number;
    uncertainCount: number;
    missingCount: number;
    invalidCount: number;
  };
}

export interface VisionProviderTransportResponse {
  rawContent: string;
  modelId?: string;
}

export interface VisionProviderClient {
  readonly name: VisionProviderType;
  extractStructuredTable(params: {
    documentDataUrl: string;
    isPdf: boolean;
    fileName: string;
    prompt: string;
    config: VisionOcrProviderConfig;
  }): Promise<VisionProviderTransportResponse>;
}

const RawOcrRowSchema = z.object({
  fat: z.number().nullable().optional(),
  snf: z.number().nullable().optional(),
  degree: z.number().nullable().optional(),
  ratePerLiter: z.number().nullable().optional(),
  confidence: z.number().min(0).max(1).nullable().optional(),
  rawText: z.string().nullable().optional(),
});

const RawOcrPayloadSchema = z.object({
  milkCategory: z.enum(['COW', 'BUFFALO']).nullable().optional(),
  axesMode: z.enum(['FAT_ONLY', 'FAT_SNF', 'FAT_SNF_DEGREE']).nullable().optional(),
  warnings: z.array(z.string()).optional(),
  rows: z.array(RawOcrRowSchema).min(1, 'Vision model returned no rate table rows'),
});

const SUPPORTED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export function resolveVisionOcrConfig(overrides?: Partial<VisionOcrProviderConfig>): VisionOcrProviderConfig {
  const rawProvider = String(overrides?.provider || process.env.VISION_OCR_PROVIDER || 'OPENAI')
    .trim()
    .toUpperCase();
  const provider: VisionProviderType =
    rawProvider === 'QWEN_VL' || rawProvider === 'OPENAI_COMPATIBLE' ? rawProvider : 'OPENAI';

  const defaultBaseUrl = provider === 'OPENAI' ? 'https://api.openai.com/v1' : '';
  const apiBaseUrl = String(overrides?.apiBaseUrl || process.env.VISION_OCR_BASE_URL || defaultBaseUrl)
    .trim()
    .replace(/\/+$/, '');

  const apiKey = String(
    overrides?.apiKey ||
      process.env.VISION_OCR_API_KEY ||
      (provider === 'OPENAI' ? process.env.OPENAI_API_KEY || '' : '')
  ).trim();

  const defaultModel =
    provider === 'QWEN_VL' ? 'Qwen/Qwen3-VL-8B-Instruct' : 'gpt-4.1-mini';
  const modelId = String(overrides?.modelId || process.env.VISION_OCR_MODEL_ID || defaultModel).trim();

  const timeoutMs = Number(overrides?.timeoutMs || process.env.VISION_OCR_TIMEOUT_MS || 45000);
  const maxFileBytes = Number(overrides?.maxFileBytes || process.env.VISION_OCR_MAX_FILE_BYTES || 10 * 1024 * 1024);

  return {
    provider,
    apiBaseUrl,
    apiKey,
    modelId,
    timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 45000,
    maxFileBytes: Number.isFinite(maxFileBytes) && maxFileBytes > 0 ? maxFileBytes : 10 * 1024 * 1024,
  };
}

export class OpenAICompatibleVisionClient implements VisionProviderClient {
  public readonly name: VisionProviderType;
  private readonly fetchImpl: typeof fetch;

  constructor(provider: VisionProviderType = 'OPENAI', fetchImpl: typeof fetch = fetch) {
    this.name = provider;
    this.fetchImpl = fetchImpl;
  }

  public async extractStructuredTable(params: {
    documentDataUrl: string;
    isPdf: boolean;
    fileName: string;
    prompt: string;
    config: VisionOcrProviderConfig;
  }): Promise<VisionProviderTransportResponse> {
    const { documentDataUrl, isPdf, fileName, prompt, config } = params;

    if (!config.apiBaseUrl) {
      throw new AppError(
        'VISION_OCR_BASE_URL is not configured for the Vision OCR provider.',
        503,
        'VISION_OCR_NOT_CONFIGURED'
      );
    }
    if (!config.apiKey && config.provider === 'OPENAI') {
      throw new AppError(
        'VISION_OCR_API_KEY is not configured in backend environment secrets.',
        503,
        'VISION_OCR_CREDENTIALS_MISSING'
      );
    }

    const userContent: any[] = [{ type: 'text', text: prompt }];
    if (isPdf) {
      userContent.push({
        type: 'file',
        file: {
          filename: fileName || 'rate-chart.pdf',
          file_data: documentDataUrl,
        },
      });
    } else {
      userContent.push({
        type: 'image_url',
        image_url: {
          url: documentDataUrl,
          detail: 'high',
        },
      });
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (config.apiKey) {
      headers['Authorization'] = `Bearer ${config.apiKey}`;
    }

    const requestBody = {
      model: config.modelId,
      temperature: 0,
      max_tokens: 8192,
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'dfarm_rate_chart_matrix',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              milkCategory: { type: ['string', 'null'], enum: ['COW', 'BUFFALO', null] },
              axesMode: {
                type: ['string', 'null'],
                enum: ['FAT_ONLY', 'FAT_SNF', 'FAT_SNF_DEGREE', null],
              },
              warnings: { type: 'array', items: { type: 'string' } },
              rows: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    fat: { type: ['number', 'null'] },
                    snf: { type: ['number', 'null'] },
                    degree: { type: ['number', 'null'] },
                    ratePerLiter: { type: ['number', 'null'] },
                    confidence: { type: ['number', 'null'] },
                    rawText: { type: ['string', 'null'] },
                  },
                  required: ['fat', 'snf', 'degree', 'ratePerLiter', 'confidence', 'rawText'],
                },
              },
            },
            required: ['milkCategory', 'axesMode', 'warnings', 'rows'],
          },
        },
      },
      messages: [
        {
          role: 'system',
          content:
            'You are a deterministic dairy rate chart digitization extractor. Return ONLY strict JSON matching the schema. Never invent, interpolate, or smooth missing cells—set unreadable cells to null with low confidence and record a warning.',
        },
        {
          role: 'user',
          content: userContent,
        },
      ],
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);

    try {
      const endpoint = `${config.apiBaseUrl}/chat/completions`;
      const resp = await this.fetchImpl(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        throw new AppError(
          `Vision OCR provider returned HTTP ${resp.status}: ${errText.slice(0, 300) || resp.statusText}`,
          resp.status >= 500 ? 502 : 400,
          'VISION_OCR_PROVIDER_ERROR'
        );
      }

      const json: any = await resp.json();
      const rawContent = json?.choices?.[0]?.message?.content;
      if (typeof rawContent !== 'string' || !rawContent.trim()) {
        throw new AppError(
          'Vision OCR provider returned an empty response payload.',
          502,
          'VISION_OCR_EMPTY_RESPONSE'
        );
      }

      return {
        rawContent,
        modelId: json?.model || config.modelId,
      };
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      if (err?.name === 'AbortError') {
        throw new AppError(
          `Vision OCR extraction timed out after ${config.timeoutMs}ms`,
          504,
          'VISION_OCR_TIMEOUT'
        );
      }
      throw new AppError(
        `Vision OCR request failed: ${err?.message || 'network error'}`,
        502,
        'VISION_OCR_REQUEST_FAILED'
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

export class VisionOcrService {
  private readonly customClient?: VisionProviderClient;
  private readonly customFetch?: typeof fetch;

  constructor(options?: { client?: VisionProviderClient; fetchImpl?: typeof fetch }) {
    this.customClient = options?.client;
    this.customFetch = options?.fetchImpl;
  }

  public validateDocumentInput(input: VisionOcrExtractInput, config: VisionOcrProviderConfig): {
    cleanBase64: string;
    mimeType: string;
    isPdf: boolean;
    documentDataUrl: string;
  } {
    const mimeType = String(input.mimeType || '').trim().toLowerCase();
    if (!SUPPORTED_MIME_TYPES.has(mimeType)) {
      throw new AppError(
        `Unsupported rate chart document MIME type '${input.mimeType}'. Supported formats: JPG, PNG, WebP, PDF.`,
        400,
        'UNSUPPORTED_DOCUMENT_TYPE'
      );
    }

    const stripped = String(input.fileBase64 || '')
      .replace(/^data:[^;]+;base64,/, '')
      .trim();
    if (!stripped) {
      throw new AppError('Document payload is empty.', 400, 'EMPTY_DOCUMENT');
    }

    let buf: Buffer;
    try {
      buf = Buffer.from(stripped, 'base64');
    } catch {
      throw new AppError('Invalid base64 document payload.', 400, 'INVALID_BASE64_DOCUMENT');
    }

    if (buf.byteLength === 0) {
      throw new AppError('Uploaded document contains zero bytes.', 400, 'EMPTY_DOCUMENT');
    }
    if (buf.byteLength > config.maxFileBytes) {
      throw new AppError(
        `Document size (${Math.ceil(buf.byteLength / 1024)} KB) exceeds limit of ${Math.floor(config.maxFileBytes / 1024)} KB.`,
        413,
        'DOCUMENT_TOO_LARGE'
      );
    }

    const normalizedMime = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType;
    const isPdf = normalizedMime === 'application/pdf';
    if (isPdf && buf.subarray(0, 4).toString('utf8') !== '%PDF') {
      throw new AppError('Uploaded PDF header is invalid.', 400, 'INVALID_PDF_HEADER');
    }

    const cleanBase64 = buf.toString('base64');
    return {
      cleanBase64,
      mimeType: normalizedMime,
      isPdf,
      documentDataUrl: `data:${normalizedMime};base64,${cleanBase64}`,
    };
  }

  public async extractRateMatrix(
    input: VisionOcrExtractInput,
    configOverrides?: Partial<VisionOcrProviderConfig>
  ): Promise<VisionOcrExtractionResult> {
    const config = resolveVisionOcrConfig(configOverrides);
    const { mimeType, isPdf, documentDataUrl } = this.validateDocumentInput(input, config);

    const axesMode: PricingAxesMode =
      input.targetAxesMode ||
      (input.measurementConfig ? derivePricingAxesMode(input.measurementConfig) : 'FAT_SNF');
    const milkCategory: MilkCategory | 'COW' | 'BUFFALO' = input.milkCategoryHint || 'COW';

    const prompt = [
      `Extract the dairy milk procurement rate table from this ${isPdf ? 'PDF' : 'image'} (${mimeType}).`,
      `Target Dairy Configuration: milkCategory=${milkCategory}, axesMode=${axesMode}.`,
      axesMode === 'FAT_ONLY'
        ? 'Map each row to (fat, ratePerLiter) with snf=null and degree=null.'
        : axesMode === 'FAT_SNF_DEGREE'
          ? 'Map each cell to (fat, snf, degree, ratePerLiter) where degree is CLR lactometer degree.'
          : 'Map each cell to (fat, snf, ratePerLiter) with degree=null.',
      'Do NOT invent or interpolate missing cells. Set missing/unreadable rates or axis headers to null and include confidence between 0 and 1.',
    ].join('\n');

    const client =
      this.customClient || new OpenAICompatibleVisionClient(config.provider, this.customFetch || fetch);

    const providerResp = await client.extractStructuredTable({
      documentDataUrl,
      isPdf,
      fileName: input.fileName || (isPdf ? 'rate-chart.pdf' : 'rate-chart.png'),
      prompt,
      config,
    });

    const cleanedJsonText = providerResp.rawContent
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(cleanedJsonText);
    } catch {
      throw new AppError(
        'Vision OCR response was not valid JSON conforming to the structured extraction schema.',
        502,
        'VISION_OCR_INVALID_JSON'
      );
    }

    const validated = RawOcrPayloadSchema.safeParse(parsedRaw);
    if (!validated.success) {
      throw new AppError(
        `Vision OCR payload violated structured schema: ${validated.error.issues.map((i) => i.message).join('; ')}`,
        502,
        'VISION_OCR_SCHEMA_MISMATCH'
      );
    }

    const payload = validated.data;
    const warnings = [...(payload.warnings || [])];
    const seenKeys = new Map<string, number>();
    const cells: ExtractedRateMatrixCell[] = [];

    const cfg = input.measurementConfig;
    const fatMinBound = cfg?.fatMin ?? 1.0;
    const fatMaxBound = cfg?.fatMax ?? 15.0;
    const snfMinBound = cfg?.snfMin ?? 4.0;
    const snfMaxBound = cfg?.snfMax ?? 15.0;
    const degreeMinBound = cfg?.degreeMin ?? 15.0;
    const degreeMaxBound = cfg?.degreeMax ?? 45.0;

    payload.rows.forEach((row, index) => {
      const reasons: string[] = [];
      let status: ExtractedCellStatus = 'VALID';

      const fat = row.fat !== undefined && row.fat !== null && Number.isFinite(row.fat) ? Number(row.fat.toFixed(2)) : null;
      const snf =
        axesMode === 'FAT_ONLY'
          ? null
          : row.snf !== undefined && row.snf !== null && Number.isFinite(row.snf)
            ? Number(row.snf.toFixed(2))
            : null;
      const degree =
        axesMode === 'FAT_SNF_DEGREE'
          ? row.degree !== undefined && row.degree !== null && Number.isFinite(row.degree)
            ? Number(row.degree.toFixed(2))
            : null
          : null;
      const rate =
        row.ratePerLiter !== undefined && row.ratePerLiter !== null && Number.isFinite(row.ratePerLiter)
          ? Number(row.ratePerLiter.toFixed(2))
          : null;
      const conf =
        row.confidence !== undefined && row.confidence !== null && Number.isFinite(row.confidence)
          ? Number(row.confidence)
          : null;

      if (fat === null) {
        status = 'INVALID';
        reasons.push('Missing Fat axis value');
      } else if (fat < fatMinBound || fat > fatMaxBound) {
        status = 'INVALID';
        reasons.push(`Fat ${fat}% outside allowed range [${fatMinBound}..${fatMaxBound}]`);
      }

      if (axesMode !== 'FAT_ONLY') {
        if (snf === null) {
          status = 'INVALID';
          reasons.push('Missing SNF axis value');
        } else if (snf < snfMinBound || snf > snfMaxBound) {
          status = 'INVALID';
          reasons.push(`SNF ${snf}% outside allowed range [${snfMinBound}..${snfMaxBound}]`);
        }
      }

      if (axesMode === 'FAT_SNF_DEGREE') {
        if (degree === null) {
          status = 'INVALID';
          reasons.push('Missing Degree (CLR) axis value');
        } else if (degree < degreeMinBound || degree > degreeMaxBound) {
          status = 'INVALID';
          reasons.push(`Degree ${degree} CLR outside allowed range [${degreeMinBound}..${degreeMaxBound}]`);
        }
      }

      if (rate === null) {
        if (status === 'VALID') status = 'MISSING';
        reasons.push('Rate value missing or unreadable');
      } else if (rate <= 0 || rate > 500) {
        status = 'INVALID';
        reasons.push(`Rate ${rate} must be > 0 and <= 500`);
      }

      if (fat !== null && (axesMode === 'FAT_ONLY' || snf !== null) && (axesMode !== 'FAT_SNF_DEGREE' || degree !== null)) {
        const key = `${fat.toFixed(2)}|${snf !== null ? snf.toFixed(2) : 'NONE'}|${degree !== null ? degree.toFixed(2) : 'NONE'}`;
        if (seenKeys.has(key)) {
          status = 'UNCERTAIN';
          reasons.push(`Duplicate axis coordinate (${key})`);
        } else {
          seenKeys.set(key, index);
        }
      }

      // Never trust high confidence alone, but ALWAYS flag low confidence for manual verification
      if (status === 'VALID' && conf !== null && conf < 0.85) {
        status = 'UNCERTAIN';
        reasons.push(`Low OCR confidence (${Math.round(conf * 100)}%) — verify against source chart`);
      }

      cells.push({
        id: `ocr-cell-${index + 1}`,
        fatPercentage: fat,
        snfPercentage: snf,
        degreePercentage: degree,
        ratePerUnit: rate,
        confidence: conf,
        status,
        reasons,
        rawText: row.rawText ?? null,
      });
    });

    const summary = {
      totalExtracted: cells.length,
      validCount: cells.filter((c) => c.status === 'VALID').length,
      uncertainCount: cells.filter((c) => c.status === 'UNCERTAIN').length,
      missingCount: cells.filter((c) => c.status === 'MISSING').length,
      invalidCount: cells.filter((c) => c.status === 'INVALID').length,
    };

    if (summary.uncertainCount > 0 || summary.missingCount > 0 || summary.invalidCount > 0) {
      warnings.push(
        `${summary.uncertainCount} uncertain, ${summary.missingCount} missing, and ${summary.invalidCount} invalid cell(s) require manual Admin review before saving as Draft.`
      );
    }

    return {
      provider: config.provider,
      modelId: providerResp.modelId || config.modelId,
      milkCategory: (payload.milkCategory as 'COW' | 'BUFFALO' | null) || milkCategory,
      axesMode,
      warnings,
      cells,
      summary,
    };
  }
}

export const visionOcrService = new VisionOcrService();
