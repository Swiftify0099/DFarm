import { z } from 'zod';
import { type DairyMeasurementConfigDTO, type ExpectedRateMatrixAxes, type MilkCategory, type PricingAxesMode, type RateMatrixCompletenessSummary } from '@dfarm/shared-types';
import { AppError } from '../../shared/errors/app-error.js';
import { type PdfPageRenderer } from './PdfPageRenderer.js';
export type VisionProviderType = 'OPENAI' | 'OPENAI_COMPATIBLE' | 'QWEN_VL' | 'GOOGLE_GEMINI';
export type VisionThinkingLevel = 'minimal' | 'low' | 'medium' | 'high' | 'off';
export interface VisionOcrProviderConfig {
    provider: VisionProviderType;
    apiBaseUrl: string;
    apiKey: string;
    modelId: string;
    fallbackModels?: string[];
    thinkingLevel?: VisionThinkingLevel;
    timeoutMs: number;
    maxTokens?: number;
    maxFileBytes: number;
    maxRetries?: number;
    retryBaseDelayMs?: number;
}
export interface VisionOcrProgressUpdate {
    stage: 'RENDERING_PDF' | 'PROVIDER_REQUEST' | 'RETRYING' | 'RETRYING_FALLBACK' | 'VALIDATING_MATRIX';
    progressPercent: number;
    attempt?: number;
    maxAttempts?: number;
    retryCount?: number;
    lastHttpStatus?: number | null;
    nextRetryDelayMs?: number | null;
    failureLayer?: string | null;
    provider?: VisionProviderType;
    modelId?: string;
    primaryModelId?: string;
    fallbackModelUsed?: boolean;
    protocolFallbackUsed?: boolean;
    attemptedModels?: string[];
    detail?: string;
}
export interface VisionOcrExtractInput {
    fileBase64: string;
    mimeType: string;
    fileName?: string;
    milkCategoryHint?: MilkCategory | 'COW' | 'BUFFALO';
    targetAxesMode?: PricingAxesMode;
    measurementConfig?: DairyMeasurementConfigDTO;
    signal?: AbortSignal;
    onProgress?: (update: VisionOcrProgressUpdate) => void;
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
    detectedMilkCategory?: 'COW' | 'BUFFALO' | null;
    detectedAxesMode?: PricingAxesMode;
    targetMilkCategory?: 'COW' | 'BUFFALO';
    targetAxesMode?: PricingAxesMode;
    categoryMismatch?: boolean;
    axesMismatch?: boolean;
    sourceDocumentTitle?: string | null;
    printedEffectiveDate?: string | null;
    matrixCompleteness?: RateMatrixCompletenessSummary;
    warnings: string[];
    cells: ExtractedRateMatrixCell[];
    summary: {
        totalExtracted: number;
        validCount: number;
        uncertainCount: number;
        missingCount: number;
        invalidCount: number;
    };
    diagnostics?: {
        provider?: VisionProviderType;
        providerHost?: string | null;
        modelId?: string;
        primaryModelId?: string | null;
        fallbackModelUsed?: boolean;
        protocolFallbackUsed?: boolean;
        attemptedModels?: string[];
        providerDurationMs: number;
        totalDurationMs: number;
        providerHttpStatus: number;
        attemptNumber?: number;
        maxAttempts?: number;
        retryCount: number;
        timeoutLayer: string | null;
        failureLayer: string | null;
        retryable: boolean;
        streamed?: boolean;
        responseFormatUsed?: string | null;
    };
}
export interface VisionOcrDiagnosticDetails {
    provider?: VisionProviderType;
    modelId?: string;
    finishReason?: string | null;
    contentLength?: number;
    parseStage?: string;
    jsonErrorPosition?: number | null;
    normalizationUsed?: boolean;
    retryUsed?: boolean;
    truncated?: boolean;
    ambiguityReason?: string;
    streamed?: boolean;
    responseFormatUsed?: string;
    outputLayoutUsed?: string;
    maxTokensUsed?: number;
    upstreamStatus?: number;
}
export interface VisionProviderTransportResponse {
    rawContent: string;
    modelId?: string;
    finishReason?: string | null;
    provider?: VisionProviderType;
    streamed?: boolean;
    responseFormatUsed?: 'json_schema' | 'json_object' | 'text';
    outputLayoutUsed?: 'rows' | 'compact_matrix';
    maxTokensUsed?: number;
    providerDurationMs?: number;
    providerHttpStatus?: number;
}
export interface VisionExtractTableParams {
    documentDataUrl: string;
    imageDataUrls?: string[];
    isPdf: boolean;
    fileName: string;
    prompt: string;
    config: VisionOcrProviderConfig;
    responseFormatMode?: 'json_schema' | 'json_object';
    streamMode?: boolean;
    outputLayout?: 'rows' | 'compact_matrix';
    allowCompactMatrixInRowsSchema?: boolean;
    maxTokensOverride?: number;
    omitReasoningOverrides?: boolean;
    signal?: AbortSignal;
}
export interface VisionProviderClient {
    readonly name: VisionProviderType;
    extractStructuredTable(params: VisionExtractTableParams): Promise<VisionProviderTransportResponse>;
}
declare const RawOcrPayloadSchema: z.ZodObject<{
    milkCategory: z.ZodOptional<z.ZodNullable<z.ZodEnum<{
        COW: "COW";
        BUFFALO: "BUFFALO";
    }>>>;
    axesMode: z.ZodOptional<z.ZodNullable<z.ZodEnum<{
        FAT_ONLY: "FAT_ONLY";
        FAT_SNF: "FAT_SNF";
        FAT_SNF_DEGREE: "FAT_SNF_DEGREE";
    }>>>;
    documentTitle: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    effectiveDate: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    warnings: z.ZodOptional<z.ZodArray<z.ZodString>>;
    rows: z.ZodArray<z.ZodObject<{
        fat: z.ZodOptional<z.ZodPreprocess<z.ZodNullable<z.ZodNumber>, unknown>>;
        snf: z.ZodOptional<z.ZodPreprocess<z.ZodNullable<z.ZodNumber>, unknown>>;
        degree: z.ZodOptional<z.ZodPreprocess<z.ZodNullable<z.ZodNumber>, unknown>>;
        ratePerLiter: z.ZodOptional<z.ZodPreprocess<z.ZodNullable<z.ZodNumber>, unknown>>;
        confidence: z.ZodOptional<z.ZodPreprocess<z.ZodNullable<z.ZodNumber>, unknown>>;
        rawText: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    }, z.core.$strip>>;
}, z.core.$strip>;
type ValidatedRawOcrPayload = z.infer<typeof RawOcrPayloadSchema>;
/**
 * Expands either the standard `rows` payload or the compact 2D matrix payload
 * (`snfValues` + `fatRows` for FAT_SNF, or `fatRows: [[fat, rate], ...]` for FAT_ONLY)
 * into the canonical validated `rows` structure without silently dropping or shifting cells.
 */
export declare function expandVisionOcrCandidate(candidate: Record<string, unknown>, targetAxesMode: PricingAxesMode): {
    success: true;
    data: ValidatedRawOcrPayload;
    layoutUsed: 'rows' | 'compact_matrix';
    expectedAxes?: ExpectedRateMatrixAxes;
    matrixDefect?: 'MISSING_SNF_HEADERS_IN_2D_MATRIX' | null;
} | {
    success: false;
    issues: Array<{
        path: string;
        code: string;
        message: string;
    }>;
};
export interface VisionOcrSchemaDiagnostics {
    expectedRootType: 'object';
    actualRootType: string;
    arrayLength?: number;
    singletonArrayUnwrapped: boolean;
    modelId?: string;
}
export interface NormalizedVisionOcrPayload {
    candidate: Record<string, unknown>;
    diagnostics: VisionOcrSchemaDiagnostics;
}
/**
 * Normalizes a parsed Vision OCR JSON response into a candidate root object.
 * Unwraps a singleton top-level array `[payload]` only when it contains a single
 * non-null object; rejects empty arrays, multi-element arrays, nested arrays,
 * and non-object roots with safe VISION_OCR_SCHEMA_MISMATCH diagnostics.
 */
export declare function normalizeVisionOcrPayload(parsedRaw: unknown, modelId?: string): NormalizedVisionOcrPayload;
export declare function isOpenRouterApiKey(apiKey: string): boolean;
export declare function isBazaarLinkApiKey(apiKey: string): boolean;
export declare function isGoogleGeminiApiKey(apiKey: string): boolean;
export declare function isDirectOpenAiApiKey(apiKey: string): boolean;
export declare function parseVisionBaseUrl(apiBaseUrl: string): URL | null;
export declare function getSafeProviderHost(apiBaseUrl: string): string | null;
export declare function isOpenAiBaseUrl(apiBaseUrl: string): boolean;
export declare function isOpenRouterBaseUrl(apiBaseUrl: string): boolean;
export declare function isBazaarLinkBaseUrl(apiBaseUrl: string): boolean;
export declare function isGoogleGeminiBaseUrl(apiBaseUrl: string): boolean;
export declare function isExactGoogleGeminiNativeBaseUrl(apiBaseUrl: string): boolean;
export declare function isGoogleGeminiOpenAiCompatBaseUrl(apiBaseUrl: string): boolean;
export declare function shouldRenderPdfToImages(config: Pick<VisionOcrProviderConfig, 'provider' | 'apiBaseUrl' | 'modelId'>): boolean;
export declare function sanitizeUpstreamErrorText(rawText: string): string;
export declare function extractSafeUpstreamErrorInfo(rawBody: string, fallbackStatusText?: string): {
    upstreamErrorCode?: string;
    upstreamErrorType?: string;
    upstreamErrorMessage?: string;
};
export declare function parseRetryAfterMs(retryAfterHeader?: string | null): number | undefined;
export declare function buildUpstream402InsufficientCreditsError(rawBody: string, retryAfterHeader?: string | null): AppError;
export declare function parseRetryAfterSecondsValue(retryAfterHeader?: string | null): number | undefined;
export declare function buildUpstream429QuotaExceededError(rawBody: string, retryAfterHeader?: string | null, reasonOverride?: string): AppError;
export declare function buildSafeUpstreamHttpErrorMessage(status: number): string;
export declare function resolveVisionOcrConfig(overrides?: Partial<VisionOcrProviderConfig>): VisionOcrProviderConfig;
export declare function validateVisionOcrConfig(config: VisionOcrProviderConfig): void;
export declare function parseVisionOcrJsonContent(rawContent: string, meta: {
    provider: VisionProviderType;
    modelId: string;
    finishReason?: string | null;
    retryUsed?: boolean;
    streamed?: boolean;
    responseFormatUsed?: string;
    outputLayoutUsed?: string;
    maxTokensUsed?: number;
}): {
    parsedRaw: unknown;
    parseStage: string;
    normalizationUsed: boolean;
    contentLength: number;
};
export declare class OpenAICompatibleVisionClient implements VisionProviderClient {
    readonly name: VisionProviderType;
    private readonly fetchImpl;
    constructor(provider: VisionProviderType, fetchImpl?: typeof fetch);
    extractStructuredTable(params: VisionExtractTableParams): Promise<VisionProviderTransportResponse>;
    private readSseCompletionStream;
}
export declare class GoogleGeminiVisionClient implements VisionProviderClient {
    readonly name: VisionProviderType;
    private readonly fetchImpl;
    constructor(fetchImpl?: typeof fetch);
    extractStructuredTable(params: VisionExtractTableParams): Promise<VisionProviderTransportResponse>;
}
export declare class VisionOcrService {
    private readonly customClient?;
    private readonly customFetch?;
    private readonly pdfRenderer;
    constructor(options?: {
        client?: VisionProviderClient;
        fetchImpl?: typeof fetch;
        pdfRenderer?: PdfPageRenderer;
    });
    validateDocumentInput(input: VisionOcrExtractInput, config: VisionOcrProviderConfig): {
        cleanBase64: string;
        buffer: Buffer;
        mimeType: string;
        isPdf: boolean;
        documentDataUrl: string;
    };
    extractRateMatrix(input: VisionOcrExtractInput, configOverrides?: Partial<VisionOcrProviderConfig>): Promise<VisionOcrExtractionResult>;
}
export declare const visionOcrService: VisionOcrService;
export {};
//# sourceMappingURL=VisionOcrProvider.d.ts.map