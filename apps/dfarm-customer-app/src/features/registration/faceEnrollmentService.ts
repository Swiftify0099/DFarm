import { averageAndNormalizeEmbeddings, isFiniteEmbedding } from '../../face-ai/preprocessor';
import { isRetryableWarmupError, isTimeoutError } from '../../services/api-client';
import { CustomerRegistrationSubmission } from './useRegistration';
import { RegistrationResponse } from '../../types/customer';

export const REQUIRED_FACE_SAMPLES = 5;
export const DEFAULT_CAMERA_QUALITY = 0.65;
export const MAX_WARMUP_DETECT_ATTEMPTS = 3;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class FaceEnrollmentError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode?: number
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
  embedding?: number[];
}

export interface FaceEnrollmentApiTransport {
  post: <T = any>(url: string, data?: any, config?: any) => Promise<{ data: T }>;
  get: <T = any>(url: string, config?: any) => Promise<{ data: T }>;
}

export interface FaceEnrollmentSessionState {
  inFlight: boolean;
  pendingIdempotencyKey: string | null;
  cachedDairyId: string | null;
  cachedTemplate: number[] | null;
  lastErrorWasTimeout: boolean;
  confirmedResult: RegistrationResponse | null;
}

export function createFaceEnrollmentSessionState(): FaceEnrollmentSessionState {
  return {
    inFlight: false,
    pendingIdempotencyKey: null,
    cachedDairyId: null,
    cachedTemplate: null,
    lastErrorWasTimeout: false,
    confirmedResult: null,
  };
}

export function createIdempotencyKey(prefix: string = 'FACE'): string {
  const randomPart = Math.random().toString(36).slice(2, 10).toUpperCase();
  return `${prefix}-${Date.now()}-${randomPart}`;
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

function extractApiErrorMessage(err: any, fallback: string): string {
  const respMsg =
    err?.response?.data?.error?.message ||
    err?.response?.data?.message ||
    (typeof err?.response?.data?.error === 'string' ? err.response.data.error : null);
  return (typeof respMsg === 'string' && respMsg.trim()) || err?.message || fallback;
}

function extractApiErrorCode(err: any): string | undefined {
  return (
    err?.backendCode ||
    err?.code ||
    err?.response?.data?.code ||
    err?.response?.data?.error?.code
  );
}

/**
 * Captures and verifies all REQUIRED_FACE_SAMPLES (5) real samples using the camera + backend YuNet/SFace API.
 * Strictly forbids synthetic/fallback embeddings or early termination with fewer than 5 valid samples.
 */
export async function captureValidatedFaceTemplate(params: {
  camera: CameraController | null | undefined;
  api: Pick<FaceEnrollmentApiTransport, 'post'>;
  totalSamples?: number;
  quality?: number;
  sampleDelayMs?: number;
  retryDelayMs?: number;
  onStatus?: (message: string, progress: number) => void;
}): Promise<number[]> {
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

  const sampleEmbeddings: number[][] = [];
  const quality = params.quality ?? DEFAULT_CAMERA_QUALITY;
  const sampleDelayMs = params.sampleDelayMs ?? 150;
  const retryDelayMs = params.retryDelayMs ?? 1500;

  for (let sampleIdx = 1; sampleIdx <= totalSamples; sampleIdx++) {
    params.onStatus?.(
      `Capturing sample ${sampleIdx} of ${totalSamples} with YuNet & SFace...`,
      Math.round(((sampleIdx - 1) / totalSamples) * 80) + 5
    );

    if (sampleIdx > 1 && sampleDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, sampleDelayMs));
    }

    const photo = await camera.takePictureAsync({
      base64: true,
      quality,
      shutterSound: false,
    });

    if (!photo?.base64 || photo.base64.trim().length === 0) {
      throw new FaceEnrollmentError(
        `Sample ${sampleIdx}: Camera photo capture returned empty data.`,
        'EMPTY_CAMERA_FRAME',
        400
      );
    }

    let detectRes: { data: FaceDetectionApiResponse } | null = null;
    let lastErr: any = null;

    for (let attempt = 1; attempt <= MAX_WARMUP_DETECT_ATTEMPTS; attempt++) {
      try {
        if (attempt > 1) {
          params.onStatus?.(
            `Cloud server is waking up, retrying sample ${sampleIdx} (${attempt}/${MAX_WARMUP_DETECT_ATTEMPTS})...`,
            Math.round(((sampleIdx - 1) / totalSamples) * 80) + 5
          );
          if (retryDelayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
          }
        }
        detectRes = await params.api.post<FaceDetectionApiResponse>('/identity/face/detect-and-embed', {
          imageBase64: photo.base64,
        });
        lastErr = null;
        break;
      } catch (err: any) {
        lastErr = err;
        if (isRetryableWarmupError(err) && attempt < MAX_WARMUP_DETECT_ATTEMPTS) {
          continue;
        }
        break;
      }
    }

    if (lastErr || !detectRes) {
      const code = extractApiErrorCode(lastErr) || 'FACE_DETECTION_FAILED';
      const msg = extractApiErrorMessage(lastErr, `Sample ${sampleIdx}: Biometric face verification failed.`);
      throw new FaceEnrollmentError(`Sample ${sampleIdx}: ${msg}`, code, lastErr?.statusCode ?? lastErr?.response?.status);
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

    sampleEmbeddings.push(data.embedding);
    params.onStatus?.(
      `Verified sample ${sampleIdx} of ${totalSamples}`,
      Math.round((sampleIdx / totalSamples) * 80)
    );
  }

  if (sampleEmbeddings.length < REQUIRED_FACE_SAMPLES) {
    throw new FaceEnrollmentError(
      `Insufficient face samples (${sampleEmbeddings.length}/${REQUIRED_FACE_SAMPLES}). Enrollment requires ${REQUIRED_FACE_SAMPLES} verified samples.`,
      'INSUFFICIENT_FACE_SAMPLES',
      400
    );
  }

  const finalTemplate = averageAndNormalizeEmbeddings(sampleEmbeddings);
  if (!isNonZeroUnitEmbedding(finalTemplate)) {
    throw new FaceEnrollmentError(
      'Unable to compute a valid L2-normalized biometric template from captured samples.',
      'INVALID_FINAL_TEMPLATE',
      400
    );
  }

  return finalTemplate;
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
 * Orchestrates validated 5-sample capture + idempotent, single-flight customer registration.
 * Prevents duplicate submissions on double-tap and safely reconciles after REQUEST_TIMEOUT before retrying.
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

  session.inFlight = true;
  try {
    // If previous registration attempt for this dairy timed out, first reconcile via read-only GET
    // so a completed server-side write is never duplicated.
    if (session.lastErrorWasTimeout && session.cachedDairyId === selectedDairyId) {
      params.onStatus?.('Verifying whether previous registration already succeeded...', 85);
      const reconciled = await tryReconcileTimedOutRegistration(params.api, selectedDairyId);
      if (reconciled) {
        session.lastErrorWasTimeout = false;
        session.confirmedResult = reconciled;
        params.onStatus?.('Biometric enrollment confirmed!', 100);
        return reconciled;
      }
    }

    let finalTemplate =
      session.lastErrorWasTimeout &&
      session.cachedDairyId === selectedDairyId &&
      session.cachedTemplate
        ? session.cachedTemplate
        : null;

    if (!finalTemplate) {
      finalTemplate = await captureValidatedFaceTemplate({
        camera: params.camera,
        api: params.api,
        totalSamples: REQUIRED_FACE_SAMPLES,
        quality: DEFAULT_CAMERA_QUALITY,
        sampleDelayMs: params.sampleDelayMs,
        retryDelayMs: params.retryDelayMs,
        onStatus: params.onStatus,
      });
      session.cachedTemplate = finalTemplate;
      session.cachedDairyId = selectedDairyId;
    }

    if (!session.pendingIdempotencyKey || session.cachedDairyId !== selectedDairyId) {
      session.pendingIdempotencyKey = createIdempotencyKey('REG');
      session.cachedDairyId = selectedDairyId;
    }

    params.onStatus?.('Encrypting & registering biometric template with backend...', 90);

    const response = await params.register({
      selectedDairyId,
      fullName: params.registrationInput.fullName || 'Registered Farmer',
      village: params.registrationInput.village || 'Local Village',
      mobileNumber: params.registrationInput.mobileNumber,
      milkSupplyType: params.registrationInput.milkSupplyType || 'COW',
      biometricConsent: true,
      bankDetails: params.registrationInput.bankDetails,
      idempotencyKey: session.pendingIdempotencyKey,
      faceTemplate: {
        modelVersion: 'sface_int8_2021dec',
        embedding: finalTemplate,
        confidence: 0.98,
      },
    });

    if (
      !response?.success ||
      !response?.customerUuid ||
      response.partialSuccess === true ||
      response.biometricEnrolled === false
    ) {
      throw new FaceEnrollmentError(
        response?.warning || 'Backend did not confirm complete customer and biometric enrollment.',
        response?.code || 'BIOMETRIC_ENROLLMENT_INCOMPLETE',
        500
      );
    }

    session.lastErrorWasTimeout = false;
    session.confirmedResult = response;
    params.onStatus?.('Biometric enrollment complete!', 100);
    return response;
  } catch (err: any) {
    if (isTimeoutError(err)) {
      session.lastErrorWasTimeout = true;
    } else if (
      err?.code !== 'DUPLICATE_SUBMISSION_IN_PROGRESS' &&
      err?.statusCode !== 502 &&
      err?.statusCode !== 504 &&
      err?.code !== 'SERVER_WARMING_UP' &&
      err?.code !== 'FACE_API_UNREACHABLE'
    ) {
      // Clear cached state on deterministic errors unless caused by capture/submission timeout or transient wake-up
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
  lastErrorWasTimeout: boolean;
}

export function createFaceUpdateSessionState(): FaceUpdateSessionState {
  return {
    inFlight: false,
    pendingIdempotencyKey: null,
    cachedTemplate: null,
    lastErrorWasTimeout: false,
  };
}

/**
 * Orchestrates validated 5-sample capture + idempotent, single-flight biometric update for enrolled farmers.
 */
export async function executeFaceBiometricUpdate(params: {
  session: FaceUpdateSessionState;
  camera: CameraController | null | undefined;
  api: Pick<FaceEnrollmentApiTransport, 'post'>;
  updateFace: (payload: {
    embedding: number[];
    confidence: number;
    idempotencyKey?: string;
  }) => Promise<any>;
  sampleDelayMs?: number;
  retryDelayMs?: number;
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
    let finalTemplate =
      session.lastErrorWasTimeout && session.cachedTemplate ? session.cachedTemplate : null;

    if (!finalTemplate) {
      finalTemplate = await captureValidatedFaceTemplate({
        camera: params.camera,
        api: params.api,
        totalSamples: REQUIRED_FACE_SAMPLES,
        quality: DEFAULT_CAMERA_QUALITY,
        sampleDelayMs: params.sampleDelayMs,
        retryDelayMs: params.retryDelayMs,
        onStatus: params.onStatus,
      });
      session.cachedTemplate = finalTemplate;
    }

    if (!session.pendingIdempotencyKey) {
      session.pendingIdempotencyKey = createIdempotencyKey('UPD');
    }

    params.onStatus?.('Persisting biometric template to Dairy Tenant DB...', 95);
    const updateRes = await params.updateFace({
      embedding: finalTemplate,
      confidence: 0.98,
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
