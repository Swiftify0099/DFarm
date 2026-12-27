import crypto from 'node:crypto';
import type { Response } from 'express';
import type { DairyMeasurementConfigDTO, PricingAxesMode } from '@dfarm/shared-types';
import { tenantDbManager, type IDatabaseClient } from '../../infrastructure/database/TenantDatabaseManager.js';
import { isMissingSchemaError } from '../../shared/errors/postgres-error.js';
import { AppError } from '../../shared/errors/app-error.js';
import { logger } from '../../shared/logger/index.js';
import {
  resolveVisionOcrConfig,
  validateVisionOcrConfig,
  visionOcrService,
  type VisionOcrExtractionResult,
  type VisionOcrProviderConfig,
  type VisionOcrService,
} from '../../integrations/vision/VisionOcrProvider.js';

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
  selectedTargetAxesMode: PricingAxesMode | null;
  detectedAxesMode: PricingAxesMode | null;
  provider?: string | null;
  providerHost?: string | null;
  modelId?: string | null;
  primaryModelId?: string | null;
  fallbackModelUsed?: boolean;
  protocolFallbackUsed?: boolean;
  attemptedModels?: string[];
  preprocessingDurationMs: number | null;
  providerDurationMs: number | null;
  totalDurationMs: number | null;
  providerHttpStatus: number | null;
  timeoutLayer: string | null;
  failureLayer: string | null;
  errorCode: string | null;
  upstreamErrorCode?: string | null;
  upstreamErrorMessage?: string | null;
  retryAfter?: string | null;
  retryAfterSeconds?: number | null;
  nextRetryDelayMs?: number | null;
  attemptNumber?: number;
  maxAttempts?: number;
  retryCount: number;
  retryable: boolean;
  streamed?: boolean | null;
  responseFormatUsed?: string | null;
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
  selectedAxesMode: PricingAxesMode | 'AUTO';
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
  result: (VisionOcrExtractionResult & { requiresAdminReview: boolean; autoPublished: boolean }) | null;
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
  targetAxesMode?: PricingAxesMode;
  measurementConfig?: DairyMeasurementConfigDTO;
  sourceWidth?: number | null;
  sourceHeight?: number | null;
  preprocessingDurationMs?: number | null;
  configOverrides?: Partial<VisionOcrProviderConfig>;
}

const JOB_TTL_MS = 30 * 60 * 1000;
const SSE_HEARTBEAT_INTERVAL_MS = 15_000;

export class OcrExtractionJobService {
  public readonly workerInstanceId = `ocr-worker-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  private readonly jobs = new Map<string, OcrJobRecord>();
  private readonly orgIdempotencyIndex = new Map<string, string>();
  private readonly activeAbortControllers = new Map<string, AbortController>();
  private readonly sseListeners = new Map<string, Set<Response>>();
  private readonly cleanupTimer: NodeJS.Timeout;

  constructor(private readonly ocrService: VisionOcrService = visionOcrService) {
    this.cleanupTimer = setInterval(() => {
      this.pruneExpiredInMemoryJobs();
    }, 5 * 60 * 1000);
    this.cleanupTimer.unref?.();
  }

  private getIdempotencyIndexKey(organizationId: string, idempotencyKey: string): string {
    return `${organizationId}::${idempotencyKey}`;
  }

  private pruneExpiredInMemoryJobs(): void {
    const now = Date.now();
    for (const [jobId, job] of this.jobs.entries()) {
      const exp = Date.parse(job.expiresAt);
      if (Number.isFinite(exp) && exp < now && (job.status === 'COMPLETED' || job.status === 'FAILED' || job.status === 'CANCELLED')) {
        this.jobs.delete(jobId);
        this.orgIdempotencyIndex.delete(this.getIdempotencyIndexKey(job.organizationId, job.idempotencyKey));
        this.activeAbortControllers.delete(jobId);
        this.closeJobStreams(jobId);
      }
    }
  }

  private async getTenantDb(organizationId: string): Promise<IDatabaseClient | null> {
    try {
      if (tenantDbManager.isPlatformFederationDairy(organizationId)) {
        return null;
      }
      return await tenantDbManager.getStrictTenantDb(organizationId);
    } catch {
      return null;
    }
  }

  private async persistJobUpsert(job: OcrJobRecord): Promise<void> {
    const db = await this.getTenantDb(job.organizationId);
    if (!db) return;
    try {
      await db.query(
        `INSERT INTO rate_chart_ocr_jobs (
           id, organization_id, center_id, created_by, idempotency_key,
           status, stage, progress_percent, request_id, worker_instance_id,
           file_name, source_mime_type, source_size_bytes, source_width, source_height,
           selected_milk_category, selected_axes_mode, detected_milk_category, detected_axes_mode,
           preprocessing_duration_ms, provider_duration_ms, total_duration_ms,
           provider_http_status, timeout_layer, failure_layer, retry_count, retryable,
           error_code, error_message, diagnostics, result_payload,
           created_at, updated_at, completed_at, expires_at
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9, $10,
           $11, $12, $13, $14, $15,
           $16, $17, $18, $19,
           $20, $21, $22,
           $23, $24, $25, $26, $27,
           $28, $29, $30::jsonb, $31::jsonb,
           $32::timestamptz, $33::timestamptz, $34::timestamptz, $35::timestamptz
         )
         ON CONFLICT (id) DO UPDATE SET
           status = EXCLUDED.status,
           stage = EXCLUDED.stage,
           progress_percent = EXCLUDED.progress_percent,
           detected_milk_category = EXCLUDED.detected_milk_category,
           detected_axes_mode = EXCLUDED.detected_axes_mode,
           provider_duration_ms = EXCLUDED.provider_duration_ms,
           total_duration_ms = EXCLUDED.total_duration_ms,
           provider_http_status = EXCLUDED.provider_http_status,
           timeout_layer = EXCLUDED.timeout_layer,
           failure_layer = EXCLUDED.failure_layer,
           retry_count = EXCLUDED.retry_count,
           retryable = EXCLUDED.retryable,
           error_code = EXCLUDED.error_code,
           error_message = EXCLUDED.error_message,
           diagnostics = EXCLUDED.diagnostics,
           result_payload = EXCLUDED.result_payload,
           updated_at = EXCLUDED.updated_at,
           completed_at = EXCLUDED.completed_at,
           expires_at = EXCLUDED.expires_at;`,
        [
          job.jobId,
          job.organizationId,
          job.centerId,
          job.createdBy,
          job.idempotencyKey,
          job.status,
          job.stage,
          job.progressPercent,
          job.requestId,
          job.workerInstanceId,
          job.fileName,
          job.sourceMimeType,
          job.sourceSizeBytes,
          job.sourceWidth,
          job.sourceHeight,
          job.selectedMilkCategory,
          job.selectedAxesMode,
          job.detectedMilkCategory,
          job.detectedAxesMode,
          job.preprocessingDurationMs,
          job.providerDurationMs,
          job.totalDurationMs,
          job.providerHttpStatus,
          job.timeoutLayer,
          job.failureLayer,
          job.retryCount,
          job.retryable,
          job.errorCode,
          job.errorMessage,
          JSON.stringify(job.diagnostics),
          job.result ? JSON.stringify(job.result) : null,
          job.createdAt,
          job.updatedAt,
          job.completedAt,
          job.expiresAt,
        ]
      );
    } catch (err: any) {
      if (!isMissingSchemaError(err)) {
        logger.warn({ jobId: job.jobId, organizationId: job.organizationId, err: err?.message }, 'OCR job persistence warning');
      }
    }
  }

  private mapDbRowToJob(row: any): OcrJobRecord {
    const diagnostics =
      typeof row.diagnostics === 'string' ? JSON.parse(row.diagnostics) : (row.diagnostics || {});
    const result =
      row.result_payload
        ? (typeof row.result_payload === 'string' ? JSON.parse(row.result_payload) : row.result_payload)
        : null;
    return {
      jobId: String(row.id),
      organizationId: String(row.organization_id),
      centerId: row.center_id ? String(row.center_id) : null,
      createdBy: row.created_by ? String(row.created_by) : null,
      idempotencyKey: String(row.idempotency_key),
      status: String(row.status) as OcrJobStatus,
      stage: String(row.stage || row.status),
      progressPercent: Number(row.progress_percent ?? 0),
      requestId: String(row.request_id),
      workerInstanceId: String(row.worker_instance_id),
      fileName: row.file_name ? String(row.file_name) : null,
      sourceMimeType: String(row.source_mime_type),
      sourceSizeBytes: Number(row.source_size_bytes ?? 0),
      sourceWidth: row.source_width != null ? Number(row.source_width) : null,
      sourceHeight: row.source_height != null ? Number(row.source_height) : null,
      selectedMilkCategory: (row.selected_milk_category === 'BUFFALO' ? 'BUFFALO' : 'COW'),
      selectedAxesMode: (row.selected_axes_mode || 'FAT_SNF') as PricingAxesMode | 'AUTO',
      detectedMilkCategory: row.detected_milk_category ? (row.detected_milk_category === 'BUFFALO' ? 'BUFFALO' : 'COW') : null,
      detectedAxesMode: row.detected_axes_mode ? (row.detected_axes_mode as PricingAxesMode) : null,
      preprocessingDurationMs: row.preprocessing_duration_ms != null ? Number(row.preprocessing_duration_ms) : null,
      providerDurationMs: row.provider_duration_ms != null ? Number(row.provider_duration_ms) : null,
      totalDurationMs: row.total_duration_ms != null ? Number(row.total_duration_ms) : null,
      providerHttpStatus: row.provider_http_status != null ? Number(row.provider_http_status) : null,
      timeoutLayer: row.timeout_layer ? String(row.timeout_layer) : null,
      failureLayer: row.failure_layer ? String(row.failure_layer) : null,
      retryCount: Number(row.retry_count ?? 0),
      retryable: Boolean(row.retryable),
      errorCode: row.error_code ? String(row.error_code) : null,
      errorMessage: row.error_message ? String(row.error_message) : null,
      errorDetails: diagnostics?.errorDetails ?? null,
      diagnostics,
      result,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
      completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
      expiresAt: new Date(row.expires_at).toISOString(),
    };
  }

  private writeSseEvent(res: Response, eventName: string, payload: unknown): void {
    try {
      if (res.writableEnded || res.destroyed) return;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      (res as any).flush?.();
    } catch {
      // ignore disconnected client write errors
    }
  }

  private broadcastJobUpdate(job: OcrJobRecord): void {
    const listeners = this.sseListeners.get(job.jobId);
    if (!listeners || listeners.size === 0) return;

    const eventName =
      job.status === 'COMPLETED'
        ? 'job_completed'
        : job.status === 'FAILED'
          ? 'job_failed'
          : job.status === 'CANCELLED'
            ? 'job_cancelled'
            : 'job_progress';

    const payload = this.toPublicJobView(job);
    for (const res of listeners) {
      this.writeSseEvent(res, eventName, payload);
    }

    if (job.status === 'COMPLETED' || job.status === 'FAILED' || job.status === 'CANCELLED') {
      this.closeJobStreams(job.jobId);
    }
  }

  private closeJobStreams(jobId: string): void {
    const listeners = this.sseListeners.get(jobId);
    if (!listeners) return;
    for (const res of listeners) {
      try {
        if (!res.writableEnded) res.end();
      } catch {}
    }
    this.sseListeners.delete(jobId);
  }

  public toPublicJobView(job: OcrJobRecord) {
    return {
      jobId: job.jobId,
      organizationId: job.organizationId,
      centerId: job.centerId,
      idempotencyKey: job.idempotencyKey,
      status: job.status,
      stage: job.stage,
      progressPercent: job.progressPercent,
      requestId: job.requestId,
      fileName: job.fileName,
      sourceMimeType: job.sourceMimeType,
      sourceSizeBytes: job.sourceSizeBytes,
      sourceWidth: job.sourceWidth,
      sourceHeight: job.sourceHeight,
      selectedMilkCategory: job.selectedMilkCategory,
      selectedAxesMode: job.selectedAxesMode,
      detectedMilkCategory: job.detectedMilkCategory,
      detectedAxesMode: job.detectedAxesMode,
      diagnostics: job.diagnostics,
      result: job.result,
      error: job.errorCode
        ? {
            code: job.errorCode,
            message: job.errorMessage || 'Vision OCR extraction failed.',
            details: job.errorDetails || undefined,
          }
        : null,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      completedAt: job.completedAt,
      expiresAt: job.expiresAt,
    };
  }

  public async createOrReuseJob(input: CreateOcrJobInput): Promise<{ job: OcrJobRecord; deduplicated: boolean }> {
    const config = resolveVisionOcrConfig(input.configOverrides);
    // Validate input bytes & provider config synchronously before queuing so invalid uploads/configs fail immediately
    const validatedDoc = this.ocrService.validateDocumentInput(
      {
        fileBase64: input.fileBase64,
        mimeType: input.mimeType,
        fileName: input.fileName,
      },
      config
    );
    validateVisionOcrConfig(config);

    const normalizedKey = (input.idempotencyKey || crypto.randomUUID()).trim().slice(0, 128);
    const idxKey = this.getIdempotencyIndexKey(input.organizationId, normalizedKey);
    const existingId = this.orgIdempotencyIndex.get(idxKey);
    if (existingId) {
      const existing = await this.getJob(input.organizationId, existingId);
      if (
        existing &&
        existing.status !== 'CANCELLED' &&
        existing.status !== 'FAILED' &&
        Date.parse(existing.expiresAt) > Date.now()
      ) {
        return { job: existing, deduplicated: true };
      }
    }

    // Check DB idempotency across workers/restarts
    const db = await this.getTenantDb(input.organizationId);
    if (db) {
      try {
        const res = await db.query(
          `SELECT * FROM rate_chart_ocr_jobs
           WHERE organization_id = $1 AND idempotency_key = $2
           LIMIT 1;`,
          [input.organizationId, normalizedKey]
        );
        if (res.rows.length > 0) {
          const dbJob = await this.reconcileStaleWorkerJob(this.mapDbRowToJob(res.rows[0]));
          if (
            dbJob.status !== 'CANCELLED' &&
            dbJob.status !== 'FAILED' &&
            Date.parse(dbJob.expiresAt) > Date.now()
          ) {
            this.jobs.set(dbJob.jobId, dbJob);
            this.orgIdempotencyIndex.set(idxKey, dbJob.jobId);
            return { job: dbJob, deduplicated: true };
          }
        }
      } catch (err: any) {
        if (!isMissingSchemaError(err)) {
          logger.warn({ organizationId: input.organizationId, err: err?.message }, 'OCR idempotency lookup fallback');
        }
      }
    }

    const now = new Date();
    const jobId = crypto.randomUUID();
    const expiresAt = new Date(now.getTime() + JOB_TTL_MS).toISOString();
    const scopeType: 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC' = input.centerId ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE';

    const diagnostics: OcrJobDiagnostics = {
      requestId: input.requestId,
      jobId,
      organizationId: input.organizationId,
      scopeType,
      centerId: input.centerId || null,
      sourceMimeType: validatedDoc.mimeType,
      sourceWidth: input.sourceWidth ?? null,
      sourceHeight: input.sourceHeight ?? null,
      sourceSizeBytes: validatedDoc.buffer.byteLength,
      selectedTargetCategory: input.milkCategory,
      detectedSourceCategory: null,
      selectedTargetAxesMode: input.targetAxesMode ?? null,
      detectedAxesMode: null,
      provider: config.provider,
      modelId: config.modelId,
      preprocessingDurationMs: input.preprocessingDurationMs ?? null,
      providerDurationMs: null,
      totalDurationMs: null,
      providerHttpStatus: null,
      timeoutLayer: null,
      failureLayer: null,
      errorCode: null,
      attemptNumber: 0,
      maxAttempts: (config.maxRetries ?? 2) + 1,
      retryCount: 0,
      retryable: false,
    };

    const job: OcrJobRecord = {
      jobId,
      organizationId: input.organizationId,
      centerId: input.centerId || null,
      createdBy: input.createdBy || null,
      idempotencyKey: normalizedKey,
      status: 'QUEUED',
      stage: 'QUEUED',
      progressPercent: 10,
      requestId: input.requestId,
      workerInstanceId: this.workerInstanceId,
      fileName: input.fileName || null,
      sourceMimeType: validatedDoc.mimeType,
      sourceSizeBytes: validatedDoc.buffer.byteLength,
      sourceWidth: input.sourceWidth ?? null,
      sourceHeight: input.sourceHeight ?? null,
      selectedMilkCategory: input.milkCategory,
      selectedAxesMode: input.targetAxesMode ?? 'AUTO',
      detectedMilkCategory: null,
      detectedAxesMode: null,
      preprocessingDurationMs: input.preprocessingDurationMs ?? null,
      providerDurationMs: null,
      totalDurationMs: null,
      providerHttpStatus: null,
      timeoutLayer: null,
      failureLayer: null,
      retryCount: 0,
      retryable: false,
      errorCode: null,
      errorMessage: null,
      errorDetails: null,
      diagnostics,
      result: null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      completedAt: null,
      expiresAt,
    };

    this.jobs.set(jobId, job);
    this.orgIdempotencyIndex.set(idxKey, jobId);
    await this.persistJobUpsert(job);

    logger.info(
      {
        requestId: job.requestId,
        jobId: job.jobId,
        organizationId: job.organizationId,
        scopeType,
        sourceMimeType: job.sourceMimeType,
        sourceSizeBytes: job.sourceSizeBytes,
        sourceDimensions: job.sourceWidth && job.sourceHeight ? `${job.sourceWidth}x${job.sourceHeight}` : null,
        selectedTargetCategory: job.selectedMilkCategory,
        selectedTargetAxesMode: job.selectedAxesMode,
      },
      'Queued asynchronous Vision OCR extraction job'
    );

    const abortController = new AbortController();
    this.activeAbortControllers.set(jobId, abortController);
    void this.runBackgroundExtraction(job, input, abortController);

    return { job, deduplicated: false };
  }

  private async runBackgroundExtraction(
    job: OcrJobRecord,
    input: CreateOcrJobInput,
    abortController: AbortController
  ): Promise<void> {
    const jobStartedAt = Date.now();
    try {
      if (abortController.signal.aborted || job.status === 'CANCELLED') {
        return;
      }

      job.status = 'PROCESSING';
      job.stage = 'PROVIDER_REQUEST';
      job.progressPercent = 25;
      job.updatedAt = new Date().toISOString();
      await this.persistJobUpsert(job);
      this.broadcastJobUpdate(job);

      const extracted = await this.ocrService.extractRateMatrix(
        {
          fileBase64: input.fileBase64,
          mimeType: input.mimeType,
          fileName: input.fileName,
          milkCategoryHint: input.milkCategory,
          targetAxesMode: input.targetAxesMode,
          measurementConfig: input.measurementConfig,
          signal: abortController.signal,
          onProgress: (prog) => {
            if (job.status === 'CANCELLED') return;
            job.stage = prog.stage;
            job.progressPercent = Math.max(job.progressPercent, prog.progressPercent);
            if (typeof prog.retryCount === 'number' && prog.retryCount >= 0) {
              job.retryCount = prog.retryCount;
              job.diagnostics.retryCount = prog.retryCount;
            } else if (prog.attempt && prog.attempt > 1) {
              job.retryCount = prog.attempt - 1;
              job.diagnostics.retryCount = job.retryCount;
            }
            if (prog.attempt !== undefined) {
              job.diagnostics.attemptNumber = prog.attempt;
            }
            if (prog.maxAttempts !== undefined) {
              job.diagnostics.maxAttempts = prog.maxAttempts;
            }
            if (prog.provider) {
              job.diagnostics.provider = prog.provider;
            }
            if (prog.modelId) {
              job.diagnostics.modelId = prog.modelId;
            }
            if (prog.primaryModelId !== undefined) {
              job.diagnostics.primaryModelId = prog.primaryModelId;
            }
            if (typeof prog.fallbackModelUsed === 'boolean') {
              job.diagnostics.fallbackModelUsed = prog.fallbackModelUsed;
            }
            if (typeof prog.protocolFallbackUsed === 'boolean') {
              job.diagnostics.protocolFallbackUsed = prog.protocolFallbackUsed;
            }
            if (Array.isArray(prog.attemptedModels)) {
              job.diagnostics.attemptedModels = prog.attemptedModels;
            }
            if (prog.lastHttpStatus !== undefined) {
              job.providerHttpStatus = prog.lastHttpStatus;
              job.diagnostics.providerHttpStatus = prog.lastHttpStatus;
            }
            if (prog.failureLayer !== undefined) {
              job.failureLayer = prog.failureLayer;
              job.diagnostics.failureLayer = prog.failureLayer;
            }
            if (prog.nextRetryDelayMs !== undefined) {
              job.diagnostics.nextRetryDelayMs = prog.nextRetryDelayMs;
            } else if (prog.stage === 'PROVIDER_REQUEST' || prog.stage === 'VALIDATING_MATRIX') {
              job.diagnostics.nextRetryDelayMs = null;
            }
            job.updatedAt = new Date().toISOString();
            if (prog.stage === 'RETRYING' || prog.stage === 'RETRYING_FALLBACK') {
              void this.persistJobUpsert(job);
            }
            this.broadcastJobUpdate(job);
          },
        },
        input.configOverrides
      );

      if (abortController.signal.aborted || (job.status as OcrJobStatus) === 'CANCELLED') {
        return;
      }

      const completedAt = new Date().toISOString();
      const totalDurationMs = Date.now() - jobStartedAt;
      const providerDurationMs = extracted.diagnostics?.providerDurationMs ?? totalDurationMs;

      job.status = 'COMPLETED';
      job.stage = 'COMPLETED';
      job.progressPercent = 100;
      job.detectedMilkCategory = extracted.detectedMilkCategory ?? null;
      job.detectedAxesMode = extracted.detectedAxesMode ?? null;
      job.providerDurationMs = providerDurationMs;
      job.totalDurationMs = totalDurationMs;
      job.providerHttpStatus = extracted.diagnostics?.providerHttpStatus ?? 200;
      job.retryCount = extracted.diagnostics?.retryCount ?? job.retryCount;
      job.retryable = false;
      job.diagnostics = {
        ...job.diagnostics,
        detectedSourceCategory: job.detectedMilkCategory,
        detectedAxesMode: job.detectedAxesMode,
        provider: extracted.diagnostics?.provider ?? extracted.provider,
        providerHost: extracted.diagnostics?.providerHost ?? job.diagnostics.providerHost ?? null,
        modelId: extracted.diagnostics?.modelId ?? extracted.modelId,
        primaryModelId: extracted.diagnostics?.primaryModelId ?? job.diagnostics.primaryModelId ?? null,
        fallbackModelUsed: Boolean(extracted.diagnostics?.fallbackModelUsed),
        protocolFallbackUsed: Boolean(extracted.diagnostics?.protocolFallbackUsed),
        attemptedModels: extracted.diagnostics?.attemptedModels ?? job.diagnostics.attemptedModels,
        providerDurationMs,
        totalDurationMs,
        providerHttpStatus: job.providerHttpStatus,
        attemptNumber: extracted.diagnostics?.attemptNumber ?? job.retryCount + 1,
        maxAttempts: extracted.diagnostics?.maxAttempts ?? job.diagnostics.maxAttempts,
        retryCount: job.retryCount,
        timeoutLayer: null,
        failureLayer: null,
        errorCode: null,
        upstreamErrorCode: null,
        upstreamErrorMessage: null,
        retryAfter: null,
        retryAfterSeconds: null,
        nextRetryDelayMs: null,
        retryable: false,
        streamed: extracted.diagnostics?.streamed ?? null,
        responseFormatUsed: extracted.diagnostics?.responseFormatUsed ?? null,
      };
      job.result = {
        ...extracted,
        requiresAdminReview: true,
        autoPublished: false,
      };
      job.completedAt = completedAt;
      job.updatedAt = completedAt;
      await this.persistJobUpsert(job);
      this.broadcastJobUpdate(job);

      logger.info(
        {
          requestId: job.requestId,
          jobId: job.jobId,
          organizationId: job.organizationId,
          detectedSourceCategory: job.detectedMilkCategory,
          detectedAxesMode: job.detectedAxesMode,
          providerDurationMs,
          totalDurationMs,
          retryCount: job.retryCount,
          cellsExtracted: extracted.cells.length,
        },
        'Vision OCR extraction job completed'
      );
    } catch (err: any) {
      if (abortController.signal.aborted && (job.status === 'CANCELLED' || err?.code === 'VISION_OCR_CANCELLED')) {
        if (job.status !== 'CANCELLED') {
          this.markJobCancelled(job, Date.now() - jobStartedAt);
          await this.persistJobUpsert(job);
          this.broadcastJobUpdate(job);
        }
        return;
      }

      const completedAt = new Date().toISOString();
      const totalDurationMs = Date.now() - jobStartedAt;
      const errDetails = (err instanceof AppError ? err.details : err?.details) || {};
      const errCode = err instanceof AppError ? err.code : String(err?.code || 'OCR_EXTRACTION_FAILED');
      const errMsg = err instanceof Error ? err.message : 'Vision OCR extraction failed.';
      const providerDurationMs =
        errDetails.providerDurationMs != null ? Number(errDetails.providerDurationMs) : null;
      const providerHttpStatus =
        errDetails.providerHttpStatus != null
          ? Number(errDetails.providerHttpStatus)
          : errDetails.upstreamStatus != null
            ? Number(errDetails.upstreamStatus)
            : null;
      const timeoutLayer = errDetails.timeoutLayer ? String(errDetails.timeoutLayer) : null;
      const failureLayer = errDetails.failureLayer ? String(errDetails.failureLayer) : 'BACKEND_EXTRACTION';
      const retryCount = errDetails.retryCount != null ? Number(errDetails.retryCount) : errDetails.retryUsed ? 1 : job.retryCount;
      const retryable =
        typeof errDetails.retryable === 'boolean'
          ? errDetails.retryable
          : errCode === 'VISION_OCR_TIMEOUT' ||
            errCode === 'VISION_OCR_REQUEST_FAILED' ||
            errCode === 'VISION_OCR_INVALID_JSON' ||
            errCode === 'VISION_OCR_TRUNCATED_RESPONSE' ||
            errCode === 'VISION_OCR_EMPTY_RESPONSE';

      job.status = 'FAILED';
      job.stage = 'FAILED';
      job.providerDurationMs = providerDurationMs;
      job.totalDurationMs = totalDurationMs;
      job.providerHttpStatus = providerHttpStatus;
      job.timeoutLayer = timeoutLayer;
      job.failureLayer = failureLayer;
      job.retryCount = retryCount;
      job.retryable = retryable;
      job.errorCode = errCode;
      job.errorMessage = errMsg;
      job.errorDetails = errDetails;
      job.diagnostics = {
        ...job.diagnostics,
        provider: errDetails.provider ? String(errDetails.provider) : job.diagnostics.provider ?? null,
        providerHost: errDetails.providerHost ? String(errDetails.providerHost) : job.diagnostics.providerHost ?? null,
        modelId: errDetails.modelId ? String(errDetails.modelId) : job.diagnostics.modelId ?? null,
        primaryModelId: errDetails.primaryModelId ? String(errDetails.primaryModelId) : job.diagnostics.primaryModelId ?? null,
        fallbackModelUsed:
          typeof errDetails.fallbackModelUsed === 'boolean'
            ? errDetails.fallbackModelUsed
            : Boolean(job.diagnostics.fallbackModelUsed),
        protocolFallbackUsed:
          typeof errDetails.protocolFallbackUsed === 'boolean'
            ? errDetails.protocolFallbackUsed
            : Boolean(job.diagnostics.protocolFallbackUsed),
        attemptedModels: Array.isArray(errDetails.attemptedModels)
          ? errDetails.attemptedModels.map(String)
          : job.diagnostics.attemptedModels,
        providerDurationMs,
        totalDurationMs,
        providerHttpStatus,
        timeoutLayer,
        failureLayer,
        errorCode: errCode,
        upstreamErrorCode: errDetails.upstreamErrorCode ? String(errDetails.upstreamErrorCode) : null,
        upstreamErrorMessage: errDetails.upstreamErrorMessage ? String(errDetails.upstreamErrorMessage) : null,
        retryAfter: errDetails.retryAfter ? String(errDetails.retryAfter) : null,
        retryAfterSeconds:
          errDetails.retryAfterSeconds != null && Number.isFinite(Number(errDetails.retryAfterSeconds))
            ? Number(errDetails.retryAfterSeconds)
            : null,
        nextRetryDelayMs: null,
        attemptNumber:
          errDetails.attemptNumber != null && Number.isFinite(Number(errDetails.attemptNumber))
            ? Number(errDetails.attemptNumber)
            : retryCount + 1,
        maxAttempts:
          errDetails.maxAttempts != null && Number.isFinite(Number(errDetails.maxAttempts))
            ? Number(errDetails.maxAttempts)
            : job.diagnostics.maxAttempts,
        retryCount,
        retryable,
        streamed: typeof errDetails.streamed === 'boolean' ? errDetails.streamed : job.diagnostics.streamed ?? null,
        responseFormatUsed: errDetails.responseFormatUsed ? String(errDetails.responseFormatUsed) : job.diagnostics.responseFormatUsed ?? null,
      };
      job.completedAt = completedAt;
      job.updatedAt = completedAt;
      await this.persistJobUpsert(job);
      this.broadcastJobUpdate(job);

      logger.warn(
        {
          requestId: job.requestId,
          jobId: job.jobId,
          organizationId: job.organizationId,
          errorCode: errCode,
          providerHttpStatus,
          providerDurationMs,
          totalDurationMs,
          timeoutLayer,
          failureLayer,
          retryCount,
          retryable,
        },
        'Vision OCR extraction job failed'
      );
    } finally {
      this.activeAbortControllers.delete(job.jobId);
    }
  }

  private markJobCancelled(job: OcrJobRecord, totalDurationMs: number): void {
    const nowIso = new Date().toISOString();
    job.status = 'CANCELLED';
    job.stage = 'CANCELLED';
    job.totalDurationMs = totalDurationMs;
    job.failureLayer = 'CLIENT_CANCELLED';
    job.errorCode = 'VISION_OCR_CANCELLED';
    job.errorMessage = 'Vision OCR extraction was cancelled by the user.';
    job.retryable = true;
    job.diagnostics = {
      ...job.diagnostics,
      totalDurationMs,
      failureLayer: 'CLIENT_CANCELLED',
      errorCode: 'VISION_OCR_CANCELLED',
      retryable: true,
    };
    job.completedAt = nowIso;
    job.updatedAt = nowIso;
  }

  private async reconcileStaleWorkerJob(job: OcrJobRecord): Promise<OcrJobRecord> {
    if (
      (job.status === 'QUEUED' || job.status === 'PROCESSING') &&
      job.workerInstanceId !== this.workerInstanceId &&
      !this.activeAbortControllers.has(job.jobId)
    ) {
      // Honest restart handling: in-process OCR promises cannot survive a Node/Render restart.
      const nowIso = new Date().toISOString();
      job.status = 'FAILED';
      job.stage = 'FAILED';
      job.failureLayer = 'BACKEND_RESTART';
      job.errorCode = 'OCR_JOB_INTERRUPTED_BY_RESTART';
      job.errorMessage =
        'Vision OCR background worker restarted while processing this job. Click Retry OCR Extraction to run again.';
      job.retryable = true;
      job.completedAt = nowIso;
      job.updatedAt = nowIso;
      job.diagnostics = {
        ...job.diagnostics,
        failureLayer: 'BACKEND_RESTART',
        errorCode: 'OCR_JOB_INTERRUPTED_BY_RESTART',
        retryable: true,
      };
      await this.persistJobUpsert(job);
    }
    return job;
  }

  public async getJob(organizationId: string, jobId: string): Promise<OcrJobRecord | null> {
    const mem = this.jobs.get(jobId);
    if (mem) {
      if (mem.organizationId !== organizationId) return null;
      return mem;
    }

    const db = await this.getTenantDb(organizationId);
    if (!db) return null;
    try {
      const res = await db.query(
        `SELECT * FROM rate_chart_ocr_jobs WHERE id = $1 AND organization_id = $2 LIMIT 1;`,
        [jobId, organizationId]
      );
      if (res.rows.length === 0) return null;
      const mapped = await this.reconcileStaleWorkerJob(this.mapDbRowToJob(res.rows[0]));
      this.jobs.set(mapped.jobId, mapped);
      return mapped;
    } catch (err: any) {
      if (!isMissingSchemaError(err)) {
        logger.warn({ jobId, organizationId, err: err?.message }, 'OCR job DB lookup failed');
      }
      return null;
    }
  }

  public async cancelJob(organizationId: string, jobId: string): Promise<OcrJobRecord | null> {
    const job = await this.getJob(organizationId, jobId);
    if (!job) return null;

    if (job.status === 'COMPLETED' || job.status === 'FAILED' || job.status === 'CANCELLED') {
      return job;
    }

    const elapsed = Date.now() - Date.parse(job.createdAt);
    this.markJobCancelled(job, Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : 0);
    const controller = this.activeAbortControllers.get(jobId);
    if (controller) {
      controller.abort();
      this.activeAbortControllers.delete(jobId);
    }
    await this.persistJobUpsert(job);
    this.broadcastJobUpdate(job);
    return job;
  }

  public async subscribeJobEvents(
    organizationId: string,
    jobId: string,
    res: Response,
    onCleanup?: () => void
  ): Promise<boolean> {
    const job = await this.getJob(organizationId, jobId);
    if (!job) {
      return false;
    }

    if (!this.sseListeners.has(jobId)) {
      this.sseListeners.set(jobId, new Set());
    }
    const listeners = this.sseListeners.get(jobId)!;
    listeners.add(res);

    this.writeSseEvent(res, 'job_connected', { jobId, status: job.status, stage: job.stage });

    if (job.status === 'COMPLETED') {
      this.writeSseEvent(res, 'job_completed', this.toPublicJobView(job));
      listeners.delete(res);
      if (!res.writableEnded) res.end();
      onCleanup?.();
      return true;
    }
    if (job.status === 'FAILED') {
      this.writeSseEvent(res, 'job_failed', this.toPublicJobView(job));
      listeners.delete(res);
      if (!res.writableEnded) res.end();
      onCleanup?.();
      return true;
    }
    if (job.status === 'CANCELLED') {
      this.writeSseEvent(res, 'job_cancelled', this.toPublicJobView(job));
      listeners.delete(res);
      if (!res.writableEnded) res.end();
      onCleanup?.();
      return true;
    }

    this.writeSseEvent(res, 'job_progress', this.toPublicJobView(job));

    const heartbeat = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        clearInterval(heartbeat);
        listeners.delete(res);
        return;
      }
      try {
        res.write(': keepalive\n\n');
        (res as any).flush?.();
      } catch {
        clearInterval(heartbeat);
        listeners.delete(res);
      }
    }, SSE_HEARTBEAT_INTERVAL_MS);
    heartbeat.unref?.();

    const cleanup = () => {
      clearInterval(heartbeat);
      listeners.delete(res);
      if (listeners.size === 0) {
        this.sseListeners.delete(jobId);
      }
      onCleanup?.();
    };
    res.on('close', cleanup);
    res.on('finish', cleanup);
    return true;
  }
}

export const ocrExtractionJobService = new OcrExtractionJobService();
