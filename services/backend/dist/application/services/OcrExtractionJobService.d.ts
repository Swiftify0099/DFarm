import type { Response } from 'express';
import type { DairyMeasurementConfigDTO, PricingAxesMode } from '@dfarm/shared-types';
import { type VisionOcrExtractionResult, type VisionOcrProviderConfig, type VisionOcrService } from '../../integrations/vision/VisionOcrProvider.js';
export type OcrJobStatus = 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
export interface OcrJobDiagnostics {
    requestId: string;
    jobId: string;
    organizationId: string;
    scopeType: 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC';
    centerId: string | null;
    sourceMimeType: string;
    sourceWidth: number | null;
    sourceHeight: number | null;
    sourceSizeBytes: number;
    selectedTargetCategory: 'COW' | 'BUFFALO';
    detectedSourceCategory: 'COW' | 'BUFFALO' | null;
    selectedTargetAxesMode: PricingAxesMode;
    detectedAxesMode: PricingAxesMode | null;
    preprocessingDurationMs: number | null;
    providerDurationMs: number | null;
    totalDurationMs: number | null;
    providerHttpStatus: number | null;
    timeoutLayer: string | null;
    failureLayer: string | null;
    errorCode: string | null;
    retryCount: number;
    retryable: boolean;
}
export interface OcrJobRecord {
    jobId: string;
    organizationId: string;
    centerId: string | null;
    createdBy: string | null;
    idempotencyKey: string;
    status: OcrJobStatus;
    stage: string;
    progressPercent: number;
    requestId: string;
    workerInstanceId: string;
    fileName: string | null;
    sourceMimeType: string;
    sourceSizeBytes: number;
    sourceWidth: number | null;
    sourceHeight: number | null;
    selectedMilkCategory: 'COW' | 'BUFFALO';
    selectedAxesMode: PricingAxesMode;
    detectedMilkCategory: 'COW' | 'BUFFALO' | null;
    detectedAxesMode: PricingAxesMode | null;
    preprocessingDurationMs: number | null;
    providerDurationMs: number | null;
    totalDurationMs: number | null;
    providerHttpStatus: number | null;
    timeoutLayer: string | null;
    failureLayer: string | null;
    retryCount: number;
    retryable: boolean;
    errorCode: string | null;
    errorMessage: string | null;
    errorDetails?: Record<string, any> | null;
    diagnostics: OcrJobDiagnostics;
    result: (VisionOcrExtractionResult & {
        requiresAdminReview: boolean;
        autoPublished: boolean;
    }) | null;
    createdAt: string;
    updatedAt: string;
    completedAt: string | null;
    expiresAt: string;
}
export interface CreateOcrJobInput {
    organizationId: string;
    centerId?: string | null;
    createdBy?: string | null;
    requestId: string;
    idempotencyKey?: string;
    fileBase64: string;
    mimeType: string;
    fileName?: string;
    milkCategory: 'COW' | 'BUFFALO';
    targetAxesMode: PricingAxesMode;
    measurementConfig?: DairyMeasurementConfigDTO;
    sourceWidth?: number | null;
    sourceHeight?: number | null;
    preprocessingDurationMs?: number | null;
    configOverrides?: Partial<VisionOcrProviderConfig>;
}
export declare class OcrExtractionJobService {
    private readonly ocrService;
    readonly workerInstanceId: string;
    private readonly jobs;
    private readonly orgIdempotencyIndex;
    private readonly activeAbortControllers;
    private readonly sseListeners;
    private readonly cleanupTimer;
    constructor(ocrService?: VisionOcrService);
    private getIdempotencyIndexKey;
    private pruneExpiredInMemoryJobs;
    private getTenantDb;
    private persistJobUpsert;
    private mapDbRowToJob;
    private writeSseEvent;
    private broadcastJobUpdate;
    private closeJobStreams;
    toPublicJobView(job: OcrJobRecord): {
        jobId: string;
        organizationId: string;
        centerId: string | null;
        idempotencyKey: string;
        status: OcrJobStatus;
        stage: string;
        progressPercent: number;
        requestId: string;
        fileName: string | null;
        sourceMimeType: string;
        sourceSizeBytes: number;
        sourceWidth: number | null;
        sourceHeight: number | null;
        selectedMilkCategory: "COW" | "BUFFALO";
        selectedAxesMode: PricingAxesMode;
        detectedMilkCategory: "COW" | "BUFFALO" | null;
        detectedAxesMode: PricingAxesMode | null;
        diagnostics: OcrJobDiagnostics;
        result: (VisionOcrExtractionResult & {
            requiresAdminReview: boolean;
            autoPublished: boolean;
        }) | null;
        error: {
            code: string;
            message: string;
            details: Record<string, any> | undefined;
        } | null;
        createdAt: string;
        updatedAt: string;
        completedAt: string | null;
        expiresAt: string;
    };
    createOrReuseJob(input: CreateOcrJobInput): Promise<{
        job: OcrJobRecord;
        deduplicated: boolean;
    }>;
    private runBackgroundExtraction;
    private markJobCancelled;
    private reconcileStaleWorkerJob;
    getJob(organizationId: string, jobId: string): Promise<OcrJobRecord | null>;
    cancelJob(organizationId: string, jobId: string): Promise<OcrJobRecord | null>;
    subscribeJobEvents(organizationId: string, jobId: string, res: Response, onCleanup?: () => void): Promise<boolean>;
}
export declare const ocrExtractionJobService: OcrExtractionJobService;
//# sourceMappingURL=OcrExtractionJobService.d.ts.map