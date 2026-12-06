import { type DairyMeasurementConfigDTO, type MilkCategory, type PricingAxesMode } from '@dfarm/shared-types';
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
export declare function isOpenRouterApiKey(apiKey: string): boolean;
export declare function isDirectOpenAiApiKey(apiKey: string): boolean;
export declare function parseVisionBaseUrl(apiBaseUrl: string): URL | null;
export declare function isOpenAiBaseUrl(apiBaseUrl: string): boolean;
export declare function isOpenRouterBaseUrl(apiBaseUrl: string): boolean;
export declare function sanitizeUpstreamErrorText(rawText: string): string;
export declare function buildUpstream402InsufficientCreditsError(rawBody: string, retryAfterHeader?: string | null): AppError;
export declare function buildSafeUpstreamHttpErrorMessage(status: number): string;
export declare function resolveVisionOcrConfig(overrides?: Partial<VisionOcrProviderConfig>): VisionOcrProviderConfig;
export declare function validateVisionOcrConfig(config: VisionOcrProviderConfig): void;
export declare class OpenAICompatibleVisionClient implements VisionProviderClient {
    readonly name: VisionProviderType;
    private readonly fetchImpl;
    constructor(provider?: VisionProviderType, fetchImpl?: typeof fetch);
    extractStructuredTable(params: {
        documentDataUrl: string;
        isPdf: boolean;
        fileName: string;
        prompt: string;
        config: VisionOcrProviderConfig;
    }): Promise<VisionProviderTransportResponse>;
    private readSseCompletionStream;
}
export declare class VisionOcrService {
    private readonly customClient?;
    private readonly customFetch?;
    constructor(options?: {
        client?: VisionProviderClient;
        fetchImpl?: typeof fetch;
    });
    validateDocumentInput(input: VisionOcrExtractInput, config: VisionOcrProviderConfig): {
        cleanBase64: string;
        mimeType: string;
        isPdf: boolean;
        documentDataUrl: string;
    };
    extractRateMatrix(input: VisionOcrExtractInput, configOverrides?: Partial<VisionOcrProviderConfig>): Promise<VisionOcrExtractionResult>;
}
export declare const visionOcrService: VisionOcrService;
//# sourceMappingURL=VisionOcrProvider.d.ts.map