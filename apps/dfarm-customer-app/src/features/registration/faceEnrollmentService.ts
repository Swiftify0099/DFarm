import { averageAndNormalizeEmbeddings, isFiniteEmbedding } from '../../face-ai/preprocessor';
import {
  FACE_INFERENCE_TIMEOUT_MS,
  FACE_READINESS_TIMEOUT_MS,
  isRetryableFaceInferenceError,
  isTimeoutError,
} from '../../services/api-client';
import { CustomerRegistrationSubmission } from './useRegistration';
import { RegistrationResponse } from '../../types/customer';
import { extractApiErrorMessage } from '../../utils/apiError';

export const REQUIRED_FACE_SAMPLES = 5;
export const DEFAULT_CAMERA_QUALITY = 0.65;
export const MAX_WARMUP_DETECT_ATTEMPTS = 4;
export const MAX_READINESS_ATTEMPTS = 4;
export const READINESS_DEADLINE_MS = 25000;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class FaceEnrollmentError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode?: number,
    public readonly correlationId?: string
  ) {
    super(message);
    this.name = 'FaceEnrollmentError';
  }
}

export interface CameraController {
  takePictureAsync?: (options: {
    base64?: boolean;
    quality?: number;
    shutterSound?: boolean;
  }) => Promise<{ base64?: string }>;
}

export interface FaceDetectionApiResponse {
  success: boolean;
  faceCount: number;
  isAligned: boolean;
  reason?: string;
  confidence?: number;
  boundingBox?: {
    confidence?: number;
  };
  embedding?: number[];
  modelVersion?: string;
  latencyMs?: number;
}

export interface FaceReadinessApiResponse {
  success?: boolean;
  ready?: boolean;
  status?: string;
  code?: string;
  retryable?: boolean;
  models?: string[];
  initializedAt?: string | null;
  message?: string;
  error?: string;
}

export interface FaceEnrollmentApiTransport {
  post: <T = any>(url: string, data?: any, config?: any) => Promise<{ data: T }>;
  get: <T = any>(url: string, config?: any) => Promise<{ data: T }>;
}

export interface VerifiedFaceSample {
  embedding: number[];
  confidence?: number;
}

export interface ValidatedFaceTemplateResult {
  embedding: number[];
  confidence: number;
  sampleCount: number;
}

export interface FaceCaptureProgressDetail {
  phase:
    | 'READINESS'
    | 'CAPTURING'
    | 'VERIFYING'
    | 'RETRYING'
    | 'COMPUTING'
    | 'RECONCILING'
    | 'REGISTERING'
    | 'COMPLETED';
  currentSample: number;
  totalSamples: number;
  verifiedCount: number;
  attempt: number;
  maxAttempts: number;
  message: string;
}

export interface FaceEnrollmentSessionState {
  inFlight: boolean;
  pendingIdempotencyKey: string | null;
  cachedDairyId: string | null;
  cachedTemplate: number[] | null;
  cachedConfidence: number | null;
  verifiedSamples: VerifiedFaceSample[];
  sampleDairyId: string | null;
  readinessConfirmed: boolean;
  lastErrorWasTimeout: boolean;
  confirmedResult: RegistrationResponse | null;
}

export function createFaceEnrollmentSessionState(): FaceEnrollmentSessionState {
  return {
    inFlight: false,
    pendingIdempotencyKey: null,
    cachedDairyId: null,
    cachedTemplate: null,
    cachedConfidence: null,
    verifiedSamples: [],
    sampleDairyId: null,
    readinessConfirmed: false,
    lastErrorWasTimeout: false,
    confirmedResult: null,
  };
}

export function clearFaceEnrollmentSessionSamples(session: FaceEnrollmentSessionState): void {
  session.verifiedSamples = [];
  session.sampleDairyId = null;
  session.cachedTemplate = null;
  session.cachedConfidence = null;
  if (!session.confirmedResult) {
    session.pendingIdempotencyKey = null;
    session.lastErrorWasTimeout = false;
  }
}

export function createIdempotencyKey(prefix: string = 'FACE'): string {
  const cryptoObj = (globalThis as { crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array } })
    .crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(8);
    cryptoObj.getRandomValues(bytes);
    let hex = '';
    for (let i = 0; i < bytes.length; i += 1) {
      hex += bytes[i]!.toString(16).padStart(2, '0');
    }
    return `${prefix}-${Date.now()}-${hex.toUpperCase()}`;
  }
  const randomPart = Math.random().toString(36).slice(2, 10).toUpperCase();
  return `${prefix}-${Date.now()}-${randomPart}`;
}

export function computeRetryDelayMs(
  retryIndex: number,
  baseDelayMs: number = 1200,
  maxDelayMs: number = 8000
): number {
  if (baseDelayMs <= 0) return 0;
  const exponential = baseDelayMs * Math.pow(2, Math.max(0, retryIndex - 1));
  const jitter = Math.floor(Math.random() * Math.min(400, Math.max(100, Math.round(baseDelayMs * 0.35))));
  return Math.min(maxDelayMs, exponential + jitter);
}

/**
 * Validates that an explicit, structurally valid Dairy UUID has been selected.
 * Never falls back to hardcoded defaults.
 */
export function validateSelectedDairyId(
  rawDairyId?: string | null,
  validDairyIds?: string[]
): string {
  const dairyId = typeof rawDairyId === 'string' ? rawDairyId.trim() : '';
  if (!dairyId) {
    throw new FaceEnrollmentError(
      'Dairy selection is required before biometric enrollment can proceed.',
      'DAIRY_SELECTION_REQUIRED',
      400
    );
  }
  if (!UUID_REGEX.test(dairyId)) {
    throw new FaceEnrollmentError(
      'Selected dairy identifier is invalid. Please re-select your dairy.',
      'INVALID_DAIRY_ID',
      400
    );
  }
  if (Array.isArray(validDairyIds) && validDairyIds.length > 0 && !validDairyIds.includes(dairyId)) {
    throw new FaceEnrollmentError(
      'Selected dairy is not recognized in your available dairy directory.',
      'INVALID_DAIRY_SELECTION',
      400
    );
  }
  return dairyId;
}

function isNonZeroUnitEmbedding(embedding: number[]): boolean {
  if (!isFiniteEmbedding(embedding)) return false;
  let normSq = 0;
  for (let i = 0; i < embedding.length; i++) {
    normSq += embedding[i] * embedding[i];
  }
  return Math.sqrt(normSq) > 0.5;
}

function extractApiErrorCode(err: any): string | undefined {
  return (
    err?.backendCode ||
    err?.code ||
    err?.response?.data?.code ||
    err?.response?.data?.error?.code
  );
}

function extractValidConfidence(data: FaceDetectionApiResponse): number | undefined {
  const raw =
    typeof data?.confidence === 'number'
      ? data.confidence
      : typeof data?.boundingBox?.confidence === 'number'
      ? data.boundingBox.confidence
      : undefined;
  if (raw !== undefined && Number.isFinite(raw) && raw > 0 && raw <= 1) {
    return Number(raw.toFixed(4));
  }
  return undefined;
}

function computeAggregateConfidence(samples: VerifiedFaceSample[]): number {
  const scores = samples
    .map((s) => s.confidence)
    .filter((c): c is number => typeof c === 'number' && Number.isFinite(c) && c > 0 && c <= 1);
  if (scores.length === 0) {
    return 0.85;
  }
  const sum = scores.reduce((acc, val) => acc + val, 0);
  return Number((sum / scores.length).toFixed(4));
}

export interface BackendReadinessCheckResult {
  ready: boolean;
  code: 'BIOMETRIC_READY' | 'BIOMETRIC_MODEL_LOADING' | 'BIOMETRIC_MODEL_UNAVAILABLE' | string;
  message: string;
  models?: string[];
}

/**
 * Verifies real backend YuNet + SFace ONNX model readiness via GET /identity/face/readiness.
 * Uses bounded retries with exponential backoff + jitter on transient warmup / 503 loading states.
 * Never fakes model readiness when the backend reports unavailable or unreachable.
 */
export async function waitForBackendFaceReadiness(
  api: Pick<FaceEnrollmentApiTransport, 'get'>,
  options?: {
    maxAttempts?: number;
    maxWaitMs?: number;
    baseDelayMs?: number;
    onStatus?: (message: string, progress: number) => void;
    onProgressDetail?: (detail: FaceCaptureProgressDetail) => void;
  }
): Promise<BackendReadinessCheckResult> {
  const maxAttempts = options?.maxAttempts ?? MAX_READINESS_ATTEMPTS;
  const maxWaitMs = options?.maxWaitMs ?? READINESS_DEADLINE_MS;
  const baseDelayMs = options?.baseDelayMs ?? 1200;
  const deadline = Date.now() + maxWaitMs;

  let lastErr: any = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const attemptMsg =
      attempt === 1
        ? 'Checking YuNet + SFace face engine readiness...'
        : `Waiting for YuNet + SFace models to warm up (${attempt}/${maxAttempts})...`;
    options?.onStatus?.(attemptMsg, 4);
    options?.onProgressDetail?.({
      phase: 'READINESS',
      currentSample: 0,
      totalSamples: REQUIRED_FACE_SAMPLES,
      verifiedCount: 0,
      attempt,
      maxAttempts,
      message: attemptMsg,
    });

    try {
      const res = await api.get<FaceReadinessApiResponse>('/identity/face/readiness', {
        timeout: FACE_READINESS_TIMEOUT_MS,
      });
      const data = res?.data;
      if (data?.ready === true || data?.code === 'BIOMETRIC_READY') {
        return {
          ready: true,
          code: 'BIOMETRIC_READY',
          message: data?.message || 'Face recognition models are ready.',
          models: data?.models,
        };
      }

      const code = data?.code || data?.status || 'BIOMETRIC_MODEL_LOADING';
      lastErr = new FaceEnrollmentError(
        extractApiErrorMessage(data, 'Face recognition models are not ready yet.'),
        code,
        503
      );
      if (code === 'BIOMETRIC_MODEL_UNAVAILABLE' || attempt >= maxAttempts || Date.now() >= deadline) {
        return {
          ready: false,
          code,
          message: lastErr.message,
          models: data?.models,
        };
      }
    } catch (err: any) {
      lastErr = err;
      const errCode = extractApiErrorCode(err) || 'BIOMETRIC_MODEL_UNAVAILABLE';
      const status = err?.statusCode ?? err?.response?.status;
      if (
        status === 404 ||
        errCode === 'FACE_ROUTE_NOT_FOUND' ||
        (status === 403 && errCode === 'UNMAPPED_IDENTITY')
      ) {
        // Older backend deployments lack /identity/face/readiness and fall through to strict
        // biometric router middleware. Confirm /health/live reachability, then proceed directly
        // to /identity/face/detect-and-embed (which enforces customer/guest auth and ONNX inference).
        try {
          await api.get('/health/live', { timeout: FACE_READINESS_TIMEOUT_MS });
          return {
            ready: true,
            code: 'BIOMETRIC_READINESS_FALLBACK',
            message: 'Face engine endpoint active; proceeding to live face capture.',
          };
        } catch (healthErr: any) {
          lastErr = healthErr;
          if (!isRetryableFaceInferenceError(healthErr) || attempt >= maxAttempts || Date.now() >= deadline) {
            return {
              ready: false,
              code: extractApiErrorCode(healthErr) || 'FACE_API_UNREACHABLE',
              message: extractApiErrorMessage(healthErr, 'Unable to reach face recognition service.'),
            };
          }
        }
      } else if (status === 401 || status === 403 || errCode === 'BIOMETRIC_MODEL_UNAVAILABLE') {
        return {
          ready: false,
          code: errCode,
          message: extractApiErrorMessage(err, 'Face recognition service is unavailable.'),
        };
      } else if (!isRetryableFaceInferenceError(err) || attempt >= maxAttempts || Date.now() >= deadline) {
        return {
          ready: false,
          code: errCode,
          message: extractApiErrorMessage(err, 'Unable to reach face recognition service.'),
        };
      }
    }

    const delay = computeRetryDelayMs(attempt, baseDelayMs, 6000);
    if (delay > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  return {
    ready: false,
    code: extractApiErrorCode(lastErr) || 'BIOMETRIC_MODEL_UNAVAILABLE',
    message: extractApiErrorMessage(lastErr, 'Face recognition models did not become ready in time.'),
  };
}

/**
 * Captures and verifies REQUIRED_FACE_SAMPLES (5) real samples using the camera + backend YuNet/SFace API.
 * Preserves previously verified samples across transient failures and resumes from the failed sample index.
 * Strictly forbids synthetic/fallback embeddings or completing with fewer than 5 valid samples.
 */
export async function captureValidatedFaceTemplateWithMetadata(params: {
  camera: CameraController | null | undefined;
  api: Pick<FaceEnrollmentApiTransport, 'post'>;
  totalSamples?: number;
  quality?: number;
  sampleDelayMs?: number;
  retryDelayMs?: number;
  preservedSamples?: VerifiedFaceSample[];
  onSampleVerified?: (sample: VerifiedFaceSample, verifiedCount: number, totalSamples: number) => void;
  onProgressDetail?: (detail: FaceCaptureProgressDetail) => void;
  onStatus?: (message: string, progress: number) => void;
}): Promise<ValidatedFaceTemplateResult> {
  const totalSamples = params.totalSamples ?? REQUIRED_FACE_SAMPLES;
  if (totalSamples < REQUIRED_FACE_SAMPLES) {
    throw new FaceEnrollmentError(
      `At least ${REQUIRED_FACE_SAMPLES} valid face samples are required for biometric enrollment.`,
      'INSUFFICIENT_SAMPLE_CONFIGURATION',
      400
    );
  }

  const camera = params.camera;
  if (!camera?.takePictureAsync) {
    throw new FaceEnrollmentError(
      'Camera device is not ready for photo capture. Please grant camera permissions and retry.',
      'CAMERA_UNAVAILABLE',
      400
    );
  }

  const verifiedSamples: VerifiedFaceSample[] = Array.isArray(params.preservedSamples)
    ? params.preservedSamples.filter((s) => Array.isArray(s?.embedding) && isNonZeroUnitEmbedding(s.embedding))
    : [];

  const quality = params.quality ?? DEFAULT_CAMERA_QUALITY;
  const sampleDelayMs = params.sampleDelayMs ?? 150;
  const baseRetryDelayMs = params.retryDelayMs ?? 1200;

  if (verifiedSamples.length > 0 && verifiedSamples.length < totalSamples) {
    const resumeMsg = `Resuming at sample ${verifiedSamples.length + 1} of ${totalSamples} (${verifiedSamples.length} preserved)...`;
    params.onStatus?.(resumeMsg, Math.round((verifiedSamples.length / totalSamples) * 80) + 5);
  }

  for (let sampleIdx = verifiedSamples.length + 1; sampleIdx <= totalSamples; sampleIdx++) {
    const captureMsg = `Capturing sample ${sampleIdx} of ${totalSamples} with YuNet & SFace...`;
    const basePct = Math.round(((sampleIdx - 1) / totalSamples) * 80) + 5;
    params.onStatus?.(captureMsg, basePct);
    params.onProgressDetail?.({
      phase: 'CAPTURING',
      currentSample: sampleIdx,
      totalSamples,
      verifiedCount: verifiedSamples.length,
      attempt: 1,
      maxAttempts: MAX_WARMUP_DETECT_ATTEMPTS,
      message: captureMsg,
    });

    if (sampleIdx > verifiedSamples.length + 1 && sampleDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, sampleDelayMs));
    }

    const photo = await camera.takePictureAsync({
      base64: true,
      quality,
      shutterSound: false,
    });

    let imagePayload: string | null = photo?.base64?.trim() || null;
    if (!imagePayload) {
      throw new FaceEnrollmentError(
        `Sample ${sampleIdx}: Camera photo capture returned empty data.`,
        'EMPTY_CAMERA_FRAME',
        400
      );
    }

    let detectRes: { data: FaceDetectionApiResponse } | null = null;
    let lastErr: any = null;

    try {
      for (let attempt = 1; attempt <= MAX_WARMUP_DETECT_ATTEMPTS; attempt++) {
        try {
          if (attempt > 1) {
            const retryWaitMs = computeRetryDelayMs(attempt - 1, baseRetryDelayMs, 8000);
            const retryMsg = `Transient issue on sample ${sampleIdx}/${totalSamples}, retrying verification (${attempt}/${MAX_WARMUP_DETECT_ATTEMPTS})...`;
            params.onStatus?.(retryMsg, basePct);
            params.onProgressDetail?.({
              phase: 'RETRYING',
              currentSample: sampleIdx,
              totalSamples,
              verifiedCount: verifiedSamples.length,
              attempt,
              maxAttempts: MAX_WARMUP_DETECT_ATTEMPTS,
              message: retryMsg,
            });
            if (retryWaitMs > 0) {
              await new Promise((resolve) => setTimeout(resolve, retryWaitMs));
            }
          } else {
            params.onProgressDetail?.({
              phase: 'VERIFYING',
              currentSample: sampleIdx,
              totalSamples,
              verifiedCount: verifiedSamples.length,
              attempt,
              maxAttempts: MAX_WARMUP_DETECT_ATTEMPTS,
              message: `Verifying sample ${sampleIdx} of ${totalSamples}...`,
            });
          }

          detectRes = await params.api.post<FaceDetectionApiResponse>(
            '/identity/face/detect-and-embed',
            { imageBase64: imagePayload },
            { timeout: FACE_INFERENCE_TIMEOUT_MS }
          );
          lastErr = null;
          break;
        } catch (err: any) {
          lastErr = err;
          if (isRetryableFaceInferenceError(err) && attempt < MAX_WARMUP_DETECT_ATTEMPTS) {
            continue;
          }
          break;
        }
      }
    } finally {
      imagePayload = null;
    }

    if (lastErr || !detectRes) {
      const code = extractApiErrorCode(lastErr) || 'FACE_DETECTION_FAILED';
      const baseMsg = extractApiErrorMessage(lastErr, `Sample ${sampleIdx}: Biometric face verification failed.`);
      const preservedNote =
        verifiedSamples.length > 0
          ? ` Samples 1–${verifiedSamples.length} are preserved; tap Retry to resume from sample ${sampleIdx}.`
          : '';
      throw new FaceEnrollmentError(
        `Sample ${sampleIdx} of ${totalSamples}: ${baseMsg}${preservedNote}`,
        code,
        lastErr?.statusCode ?? lastErr?.response?.status,
        lastErr?.correlationId
      );
    }

    const data = detectRes.data;
    if (!data?.success || data.faceCount === 0) {
      throw new FaceEnrollmentError(
        `Sample ${sampleIdx}: No face detected in camera viewport. Please ensure good lighting and face the camera directly.`,
        'NO_FACE_DETECTED',
        400
      );
    }
    if (data.faceCount > 1) {
      throw new FaceEnrollmentError(
        `Sample ${sampleIdx}: Multiple faces (${data.faceCount}) detected. Only 1 person is permitted during biometric registration.`,
        'MULTIPLE_FACES_DETECTED',
        400
      );
    }
    if (!data.isAligned) {
      throw new FaceEnrollmentError(
        `Sample ${sampleIdx}: ${data.reason || 'Face image quality or alignment check failed. Hold head straight in good lighting.'}`,
        'POOR_IMAGE_QUALITY',
        400
      );
    }
    if (!Array.isArray(data.embedding) || !isNonZeroUnitEmbedding(data.embedding)) {
      throw new FaceEnrollmentError(
        `Sample ${sampleIdx}: Biometric feature extraction failed. Invalid embedding received from server.`,
        'INVALID_EMBEDDING_OUTPUT',
        500
      );
    }

    const verifiedSample: VerifiedFaceSample = {
      embedding: data.embedding,
      confidence: extractValidConfidence(data),
    };
    verifiedSamples.push(verifiedSample);
    params.onSampleVerified?.(verifiedSample, verifiedSamples.length, totalSamples);

    const verifiedMsg = `Verified sample ${sampleIdx} of ${totalSamples}`;
    params.onStatus?.(verifiedMsg, Math.round((sampleIdx / totalSamples) * 80));
    params.onProgressDetail?.({
      phase: 'VERIFYING',
      currentSample: sampleIdx,
      totalSamples,
      verifiedCount: verifiedSamples.length,
      attempt: 1,
      maxAttempts: MAX_WARMUP_DETECT_ATTEMPTS,
      message: verifiedMsg,
    });
  }

  if (verifiedSamples.length < REQUIRED_FACE_SAMPLES) {
    throw new FaceEnrollmentError(
      `Insufficient face samples (${verifiedSamples.length}/${REQUIRED_FACE_SAMPLES}). Enrollment requires ${REQUIRED_FACE_SAMPLES} verified samples.`,
      'INSUFFICIENT_FACE_SAMPLES',
      400
    );
  }

  params.onProgressDetail?.({
    phase: 'COMPUTING',
    currentSample: totalSamples,
    totalSamples,
    verifiedCount: verifiedSamples.length,
    attempt: 1,
    maxAttempts: 1,
    message: 'Computing L2-normalized biometric template...',
  });

  const finalTemplate = averageAndNormalizeEmbeddings(verifiedSamples.map((s) => s.embedding));
  if (!isNonZeroUnitEmbedding(finalTemplate)) {
    throw new FaceEnrollmentError(
      'Unable to compute a valid L2-normalized biometric template from captured samples.',
      'INVALID_FINAL_TEMPLATE',
      400
    );
  }

  return {
    embedding: finalTemplate,
    confidence: computeAggregateConfidence(verifiedSamples),
    sampleCount: verifiedSamples.length,
  };
}

/**
 * Backward-compatible wrapper returning only the final L2-normalized 128-D vector.
 */
export async function captureValidatedFaceTemplate(params: {
  camera: CameraController | null | undefined;
  api: Pick<FaceEnrollmentApiTransport, 'post'>;
  totalSamples?: number;
  quality?: number;
  sampleDelayMs?: number;
  retryDelayMs?: number;
  preservedSamples?: VerifiedFaceSample[];
  onSampleVerified?: (sample: VerifiedFaceSample, verifiedCount: number, totalSamples: number) => void;
  onProgressDetail?: (detail: FaceCaptureProgressDetail) => void;
  onStatus?: (message: string, progress: number) => void;
}): Promise<number[]> {
  const result = await captureValidatedFaceTemplateWithMetadata(params);
  return result.embedding;
}

async function tryReconcileTimedOutRegistration(
  api: Pick<FaceEnrollmentApiTransport, 'get'>,
  selectedDairyId: string
): Promise<RegistrationResponse | null> {
  try {
    const membershipsRes = await api.get<{
      success?: boolean;
      data?: any[];
      memberships?: any[];
    }>('/customers/memberships');
    const list = membershipsRes?.data?.memberships || membershipsRes?.data?.data || [];
    const matching = list.find(
      (m: any) =>
        typeof m?.organizationId === 'string' &&
        m.organizationId.toLowerCase() === selectedDairyId.toLowerCase() &&
        m?.tenantCustomerId &&
        (m.membershipStatus === 'PENDING_APPROVAL' || m.membershipStatus === 'APPROVED')
    );
    if (!matching?.tenantCustomerId) {
      return null;
    }

    const detailRes = await api.get<{
      success?: boolean;
      data?: any;
      biometricStatus?: { isEnrolled?: boolean };
      isBiometricEnrolled?: boolean;
    }>(`/customers/${matching.tenantCustomerId}`, {
      headers: { 'x-dairy-tenant-id': selectedDairyId },
    });
    const detail = detailRes?.data?.data || detailRes?.data;
    const biometricConfirmed = Boolean(
      detail?.biometricStatus?.isEnrolled ??
        detail?.isBiometricEnrolled ??
        detail?.faceTemplateEnrolled
    );
    if (!biometricConfirmed) {
      return null;
    }

    return {
      success: true,
      customerUuid: matching.tenantCustomerId,
      status: matching.membershipStatus,
      submissionTimestamp: new Date().toISOString(),
      biometricEnrolled: true,
      idempotentReplay: true,
    };
  } catch {
    return null;
  }
}

/**
 * Orchestrates readiness check, resilient 5-sample capture (with partial sample preservation),
 * and idempotent single-flight customer registration.
 */
export async function executeFaceEnrollmentRegistration(params: {
  session: FaceEnrollmentSessionState;
  camera: CameraController | null | undefined;
  api: FaceEnrollmentApiTransport;
  register: (payload: CustomerRegistrationSubmission) => Promise<RegistrationResponse>;
  registrationInput: {
    selectedDairyId?: string | null;
    validDairyIds?: string[];
    fullName?: string;
    village?: string;
    mobileNumber?: string;
    milkSupplyType?: 'COW' | 'BUFFALO' | 'BOTH';
    bankDetails?: CustomerRegistrationSubmission['bankDetails'];
  };
  sampleDelayMs?: number;
  retryDelayMs?: number;
  onProgressDetail?: (detail: FaceCaptureProgressDetail) => void;
  onStatus?: (message: string, progress: number) => void;
}): Promise<RegistrationResponse> {
  const { session } = params;

  if (session.inFlight) {
    throw new FaceEnrollmentError(
      'Biometric enrollment submission is already in progress. Please wait.',
      'DUPLICATE_SUBMISSION_IN_PROGRESS',
      409
    );
  }
  if (session.confirmedResult) {
    return session.confirmedResult;
  }

  const selectedDairyId = validateSelectedDairyId(
    params.registrationInput.selectedDairyId,
    params.registrationInput.validDairyIds
  );

  // Never carry partial face samples or idempotency keys across different dairy selections
  if (
    (session.sampleDairyId && session.sampleDairyId !== selectedDairyId) ||
    (session.cachedDairyId && session.cachedDairyId !== selectedDairyId)
  ) {
    clearFaceEnrollmentSessionSamples(session);
  }
  session.sampleDairyId = selectedDairyId;

  session.inFlight = true;
  try {
    // 1. If previous registration attempt for this dairy timed out, first reconcile via read-only GET
    if (session.lastErrorWasTimeout && session.cachedDairyId === selectedDairyId) {
      params.onStatus?.('Verifying whether previous registration already succeeded...', 85);
      params.onProgressDetail?.({
        phase: 'RECONCILING',
        currentSample: REQUIRED_FACE_SAMPLES,
        totalSamples: REQUIRED_FACE_SAMPLES,
        verifiedCount: session.verifiedSamples.length,
        attempt: 1,
        maxAttempts: 1,
        message: 'Verifying whether previous registration already succeeded...',
      });
      const reconciled = await tryReconcileTimedOutRegistration(params.api, selectedDairyId);
      if (reconciled) {
        session.lastErrorWasTimeout = false;
        session.confirmedResult = reconciled;
        clearFaceEnrollmentSessionSamples(session);
        params.onStatus?.('Biometric enrollment confirmed!', 100);
        return reconciled;
      }
    }

    let finalTemplate =
      session.cachedDairyId === selectedDairyId && session.cachedTemplate ? session.cachedTemplate : null;
    let finalConfidence =
      session.cachedDairyId === selectedDairyId && session.cachedConfidence !== null
        ? session.cachedConfidence
        : null;

    if (!finalTemplate) {
      if (!session.readinessConfirmed && typeof params.api.get === 'function') {
        const readiness = await waitForBackendFaceReadiness(params.api, {
          baseDelayMs: params.retryDelayMs ?? 1200,
          onStatus: params.onStatus,
          onProgressDetail: params.onProgressDetail,
        });
        if (!readiness.ready) {
          throw new FaceEnrollmentError(
            readiness.message || 'Face recognition models are not ready yet. Please retry.',
            readiness.code || 'BIOMETRIC_MODEL_UNAVAILABLE',
            503
          );
        }
        session.readinessConfirmed = true;
      }

      const captureResult = await captureValidatedFaceTemplateWithMetadata({
        camera: params.camera,
        api: params.api,
        totalSamples: REQUIRED_FACE_SAMPLES,
        quality: DEFAULT_CAMERA_QUALITY,
        sampleDelayMs: params.sampleDelayMs,
        retryDelayMs: params.retryDelayMs,
        preservedSamples: session.verifiedSamples,
        onSampleVerified: (sample) => {
          session.verifiedSamples.push(sample);
        },
        onProgressDetail: params.onProgressDetail,
        onStatus: params.onStatus,
      });

      finalTemplate = captureResult.embedding;
      finalConfidence = captureResult.confidence;
      session.cachedTemplate = finalTemplate;
      session.cachedConfidence = finalConfidence;
      session.cachedDairyId = selectedDairyId;
    }

    if (!session.pendingIdempotencyKey || session.cachedDairyId !== selectedDairyId) {
      session.pendingIdempotencyKey = createIdempotencyKey('REG');
      session.cachedDairyId = selectedDairyId;
    }

    const submitMsg = 'Encrypting & registering biometric template with backend...';
    params.onStatus?.(submitMsg, 90);
    params.onProgressDetail?.({
      phase: 'REGISTERING',
      currentSample: REQUIRED_FACE_SAMPLES,
      totalSamples: REQUIRED_FACE_SAMPLES,
      verifiedCount: REQUIRED_FACE_SAMPLES,
      attempt: 1,
      maxAttempts: 1,
      message: submitMsg,
    });

    const response = await params.register({
      selectedDairyId,
      fullName: params.registrationInput.fullName || 'Registered Farmer',
      village: params.registrationInput.village || 'Local Village',
      mobileNumber: params.registrationInput.mobileNumber,
      milkSupplyType: params.registrationInput.milkSupplyType || 'COW',
      biometricConsent: true,
      idempotencyKey: session.pendingIdempotencyKey,
      faceTemplate: {
        modelVersion: 'sface_int8_2021dec',
        embedding: finalTemplate,
        confidence: finalConfidence ?? computeAggregateConfidence(session.verifiedSamples),
        sampleCount: REQUIRED_FACE_SAMPLES,
      },
      bankDetails: params.registrationInput.bankDetails,
    });

    if (
      !response?.success ||
      !response?.customerUuid ||
      response.partialSuccess === true ||
      response.biometricEnrolled === false
    ) {
      throw new FaceEnrollmentError(
        response?.biometricError?.message ||
          response?.warning ||
          'Backend did not confirm complete customer and biometric enrollment.',
        response?.biometricError?.code || response?.code || 'BIOMETRIC_ENROLLMENT_INCOMPLETE',
        500
      );
    }

    session.lastErrorWasTimeout = false;
    session.confirmedResult = response;
    clearFaceEnrollmentSessionSamples(session);
    params.onStatus?.('Biometric enrollment complete!', 100);
    params.onProgressDetail?.({
      phase: 'COMPLETED',
      currentSample: REQUIRED_FACE_SAMPLES,
      totalSamples: REQUIRED_FACE_SAMPLES,
      verifiedCount: REQUIRED_FACE_SAMPLES,
      attempt: 1,
      maxAttempts: 1,
      message: 'Biometric enrollment complete!',
    });
    return response;
  } catch (err: any) {
    if (isTimeoutError(err)) {
      session.lastErrorWasTimeout = true;
    } else if (
      err?.code !== 'DUPLICATE_SUBMISSION_IN_PROGRESS' &&
      err?.statusCode !== 502 &&
      err?.statusCode !== 504 &&
      err?.code !== 'SERVER_WARMING_UP' &&
      err?.code !== 'BIOMETRIC_MODEL_LOADING' &&
      err?.code !== 'FACE_API_UNREACHABLE'
    ) {
      if (!session.cachedTemplate) {
        session.pendingIdempotencyKey = null;
      }
    }
    throw err;
  } finally {
    session.inFlight = false;
  }
}

export interface FaceUpdateSessionState {
  inFlight: boolean;
  pendingIdempotencyKey: string | null;
  cachedTemplate: number[] | null;
  cachedConfidence: number | null;
  verifiedSamples: VerifiedFaceSample[];
  readinessConfirmed: boolean;
  lastErrorWasTimeout: boolean;
}

export function createFaceUpdateSessionState(): FaceUpdateSessionState {
  return {
    inFlight: false,
    pendingIdempotencyKey: null,
    cachedTemplate: null,
    cachedConfidence: null,
    verifiedSamples: [],
    readinessConfirmed: false,
    lastErrorWasTimeout: false,
  };
}

export function clearFaceUpdateSessionSamples(session: FaceUpdateSessionState): void {
  session.verifiedSamples = [];
  session.cachedTemplate = null;
  session.cachedConfidence = null;
  session.pendingIdempotencyKey = null;
  session.lastErrorWasTimeout = false;
}

/**
 * Orchestrates readiness check, validated 5-sample capture (with partial sample preservation),
 * and idempotent single-flight biometric update for enrolled farmers.
 */
export async function executeFaceBiometricUpdate(params: {
  session: FaceUpdateSessionState;
  camera: CameraController | null | undefined;
  api: Pick<FaceEnrollmentApiTransport, 'post'> & Partial<Pick<FaceEnrollmentApiTransport, 'get'>>;
  updateFace: (payload: {
    embedding: number[];
    confidence: number;
    idempotencyKey?: string;
  }) => Promise<any>;
  sampleDelayMs?: number;
  retryDelayMs?: number;
  onProgressDetail?: (detail: FaceCaptureProgressDetail) => void;
  onStatus?: (message: string, progress: number) => void;
}): Promise<any> {
  const { session } = params;
  if (session.inFlight) {
    throw new FaceEnrollmentError(
      'Face biometric update is already in progress. Please wait.',
      'DUPLICATE_SUBMISSION_IN_PROGRESS',
      409
    );
  }

  session.inFlight = true;
  try {
    let finalTemplate = session.cachedTemplate;
    let finalConfidence = session.cachedConfidence;

    if (!finalTemplate) {
      if (!session.readinessConfirmed && typeof params.api.get === 'function') {
        const readiness = await waitForBackendFaceReadiness(
          { get: params.api.get },
          {
            baseDelayMs: params.retryDelayMs ?? 1200,
            onStatus: params.onStatus,
            onProgressDetail: params.onProgressDetail,
          }
        );
        if (!readiness.ready) {
          throw new FaceEnrollmentError(
            readiness.message || 'Face recognition models are not ready yet. Please retry.',
            readiness.code || 'BIOMETRIC_MODEL_UNAVAILABLE',
            503
          );
        }
        session.readinessConfirmed = true;
      }

      const captureResult = await captureValidatedFaceTemplateWithMetadata({
        camera: params.camera,
        api: params.api,
        totalSamples: REQUIRED_FACE_SAMPLES,
        quality: DEFAULT_CAMERA_QUALITY,
        sampleDelayMs: params.sampleDelayMs,
        retryDelayMs: params.retryDelayMs,
        preservedSamples: session.verifiedSamples,
        onSampleVerified: (sample) => {
          session.verifiedSamples.push(sample);
        },
        onProgressDetail: params.onProgressDetail,
        onStatus: params.onStatus,
      });

      finalTemplate = captureResult.embedding;
      finalConfidence = captureResult.confidence;
      session.cachedTemplate = finalTemplate;
      session.cachedConfidence = finalConfidence;
    }

    if (!session.pendingIdempotencyKey) {
      session.pendingIdempotencyKey = createIdempotencyKey('UPD');
    }

    params.onStatus?.('Persisting biometric template to Dairy Tenant DB...', 95);
    const updateRes = await params.updateFace({
      embedding: finalTemplate,
      confidence: finalConfidence ?? computeAggregateConfidence(session.verifiedSamples),
      idempotencyKey: session.pendingIdempotencyKey,
    });

    if (!updateRes?.success || updateRes?.isBiometricEnrolled === false) {
      throw new FaceEnrollmentError(
        updateRes?.message || 'Backend failed to confirm biometric template persistence.',
        updateRes?.code || 'BIOMETRIC_UPDATE_FAILED',
        500
      );
    }

    session.lastErrorWasTimeout = false;
    clearFaceUpdateSessionSamples(session);
    params.onStatus?.('Biometric enrollment complete (5 quality samples verified)!', 100);
    return updateRes;
  } catch (err: any) {
    if (isTimeoutError(err)) {
      session.lastErrorWasTimeout = true;
    }
    throw err;
  } finally {
    session.inFlight = false;
  }
}
