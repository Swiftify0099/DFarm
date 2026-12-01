jest.mock('react-native', () => ({
  Platform: {
    OS: 'android',
    constants: {},
  },
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    isDevice: true,
    expoConfig: {},
  },
}));

jest.mock('../../src/services/secure-storage', () => ({
  secureStorage: {
    getAccessToken: jest.fn(),
    getDairyId: jest.fn(),
    getRefreshToken: jest.fn(),
    getCustomerId: jest.fn(),
    getPhoneNumber: jest.fn(),
    saveSession: jest.fn(),
    clearSession: jest.fn(),
  },
}));

import {
  isRetryableWarmupError,
  isTimeoutError,
  normalizeApiClientError,
} from '../../src/services/api-client';
import {
  captureValidatedFaceTemplate,
  createFaceEnrollmentSessionState,
  createFaceUpdateSessionState,
  executeFaceBiometricUpdate,
  executeFaceEnrollmentRegistration,
  FaceEnrollmentError,
  REQUIRED_FACE_SAMPLES,
  validateSelectedDairyId,
} from '../../src/features/registration/faceEnrollmentService';

function unitVec(seed: number): number[] {
  const vec = Array.from({ length: 128 }, (_, i) => Math.sin(seed + i * 0.17));
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  return vec.map((v) => v / norm);
}

describe('Phase 5: Face Enrollment Security & Reliability Regressions', () => {
  const validDairyId = '11111111-1111-4111-8111-111111111111';
  const validDairyIds = [validDairyId, '22222222-2222-4222-8222-222222222222'];

  const createCamera = (frames: number = REQUIRED_FACE_SAMPLES) => ({
    takePictureAsync: jest.fn().mockImplementation(async () => ({
      base64: `valid-jpeg-base64-${frames}`,
    })),
  });

  const createDetectApi = (overridePost?: jest.Mock, overrideGet?: jest.Mock) => ({
    post:
      overridePost ||
      jest.fn().mockResolvedValue({
        data: {
          success: true,
          faceCount: 1,
          isAligned: true,
          embedding: unitVec(1),
        },
      }),
    get: overrideGet || jest.fn().mockResolvedValue({ data: { memberships: [] } }),
  });

  test('1. Dairy not selected throws DAIRY_SELECTION_REQUIRED with zero hardcoded defaults', async () => {
    expect(() => validateSelectedDairyId('')).toThrow(FaceEnrollmentError);
    expect(() => validateSelectedDairyId('   ')).toThrow(/Dairy selection is required/i);

    const session = createFaceEnrollmentSessionState();
    const camera = createCamera();
    const api = createDetectApi();
    const register = jest.fn();

    await expect(
      executeFaceEnrollmentRegistration({
        session,
        camera,
        api,
        register,
        registrationInput: { selectedDairyId: '' },
        sampleDelayMs: 0,
        retryDelayMs: 0,
      })
    ).rejects.toMatchObject({ code: 'DAIRY_SELECTION_REQUIRED' });

    expect(camera.takePictureAsync).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
  });

  test('2. Valid dairy selected succeeds with server confirmation and passes selectedDairyId', async () => {
    const session = createFaceEnrollmentSessionState();
    const camera = createCamera();
    const api = createDetectApi();
    const register = jest.fn().mockResolvedValue({
      success: true,
      customerUuid: '33333333-3333-4333-8333-333333333333',
      status: 'PENDING_APPROVAL',
      submissionTimestamp: '2026-12-01T00:00:00Z',
      biometricEnrolled: true,
    });

    const result = await executeFaceEnrollmentRegistration({
      session,
      camera,
      api,
      register,
      registrationInput: {
        selectedDairyId: validDairyId,
        validDairyIds,
        fullName: 'Ramesh Jadhav',
      },
      sampleDelayMs: 0,
      retryDelayMs: 0,
    });

    expect(result.customerUuid).toBe('33333333-3333-4333-8333-333333333333');
    expect(camera.takePictureAsync).toHaveBeenCalledTimes(5);
    expect(api.post).toHaveBeenCalledTimes(5);
    expect(register).toHaveBeenCalledTimes(1);
    expect(register.mock.calls[0][0].selectedDairyId).toBe(validDairyId);
    expect(typeof register.mock.calls[0][0].idempotencyKey).toBe('string');
  });

  test('3. Invalid dairy (malformed UUID or unlisted dairy) is rejected without fallback', async () => {
    const session = createFaceEnrollmentSessionState();
    const register = jest.fn();

    await expect(
      executeFaceEnrollmentRegistration({
        session,
        camera: createCamera(),
        api: createDetectApi(),
        register,
        registrationInput: {
          selectedDairyId: 'not-a-uuid',
          validDairyIds,
        },
        sampleDelayMs: 0,
        retryDelayMs: 0,
      })
    ).rejects.toMatchObject({ code: 'INVALID_DAIRY_ID' });

    await expect(
      executeFaceEnrollmentRegistration({
        session,
        camera: createCamera(),
        api: createDetectApi(),
        register,
        registrationInput: {
          selectedDairyId: '99999999-9999-4999-8999-999999999999',
          validDairyIds,
        },
        sampleDelayMs: 0,
        retryDelayMs: 0,
      })
    ).rejects.toMatchObject({ code: 'INVALID_DAIRY_SELECTION' });

    expect(register).not.toHaveBeenCalled();
  });

  test('4. Insufficient samples (< 5) are strictly rejected', async () => {
    const camera = createCamera();
    const api = createDetectApi();

    await expect(
      captureValidatedFaceTemplate({
        camera,
        api,
        totalSamples: 2,
        sampleDelayMs: 0,
        retryDelayMs: 0,
      })
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_SAMPLE_CONFIGURATION' });

    expect(camera.takePictureAsync).not.toHaveBeenCalled();
  });

  test('5. Bad image quality (misaligned, no face, or empty frame) is rejected with zero synthetic fallback', async () => {
    const camera = createCamera();
    const poorQualityApi = createDetectApi(
      jest.fn().mockResolvedValue({
        data: {
          success: true,
          faceCount: 1,
          isAligned: false,
          reason: 'Please look directly at camera and improve lighting',
        },
      })
    );

    await expect(
      captureValidatedFaceTemplate({
        camera,
        api: poorQualityApi,
        sampleDelayMs: 0,
        retryDelayMs: 0,
      })
    ).rejects.toMatchObject({ code: 'POOR_IMAGE_QUALITY' });

    const emptyFrameCamera = {
      takePictureAsync: jest.fn().mockResolvedValue({ base64: '' }),
    };
    await expect(
      captureValidatedFaceTemplate({
        camera: emptyFrameCamera,
        api: createDetectApi(),
        sampleDelayMs: 0,
        retryDelayMs: 0,
      })
    ).rejects.toMatchObject({ code: 'EMPTY_CAMERA_FRAME' });
  });

  test('6. Duplicate submission while in-flight is rejected without invoking duplicate API registration', async () => {
    const session = createFaceEnrollmentSessionState();
    const camera = createCamera();
    const api = createDetectApi();

    let resolveRegister!: (v: any) => void;
    let notifyRegisterCalled!: () => void;
    const registerCalled = new Promise<void>((resolve) => {
      notifyRegisterCalled = resolve;
    });
    const register = jest.fn(
      () =>
        new Promise((resolve) => {
          resolveRegister = resolve;
          notifyRegisterCalled();
        })
    );

    const firstPromise = executeFaceEnrollmentRegistration({
      session,
      camera,
      api,
      register,
      registrationInput: { selectedDairyId: validDairyId },
      sampleDelayMs: 0,
      retryDelayMs: 0,
    });

    await expect(
      executeFaceEnrollmentRegistration({
        session,
        camera,
        api,
        register,
        registrationInput: { selectedDairyId: validDairyId },
        sampleDelayMs: 0,
        retryDelayMs: 0,
      })
    ).rejects.toMatchObject({ code: 'DUPLICATE_SUBMISSION_IN_PROGRESS' });

    await registerCalled;
    resolveRegister({
      success: true,
      customerUuid: '44444444-4444-4444-8444-444444444444',
      status: 'PENDING_APPROVAL',
      submissionTimestamp: '2026-12-01T00:00:00Z',
    });
    await firstPromise;
    expect(register).toHaveBeenCalledTimes(1);
  });

  test('7a. Timeout followed by retry reconciles existing server registration via GET without duplicate POST', async () => {
    const session = createFaceEnrollmentSessionState();
    const camera = createCamera();
    const recoveredCustId = '55555555-5555-4555-8555-555555555555';

    const api = createDetectApi(
      undefined,
      jest.fn().mockImplementation(async (url: string) => {
        if (url === '/customers/memberships') {
          return {
            data: {
              memberships: [
                {
                  organizationId: validDairyId,
                  tenantCustomerId: recoveredCustId,
                  membershipStatus: 'PENDING_APPROVAL',
                },
              ],
            },
          };
        }
        return {
          data: {
            data: {
              id: recoveredCustId,
              biometricStatus: { isEnrolled: true },
            },
          },
        };
      })
    );

    const timeoutErr = normalizeApiClientError({
      code: 'ECONNABORTED',
      message: 'timeout of 45000ms exceeded',
      config: { url: '/customers/register' },
    });
    const register = jest.fn().mockRejectedValueOnce(timeoutErr);

    await expect(
      executeFaceEnrollmentRegistration({
        session,
        camera,
        api,
        register,
        registrationInput: { selectedDairyId: validDairyId },
        sampleDelayMs: 0,
        retryDelayMs: 0,
      })
    ).rejects.toMatchObject({ code: 'REQUEST_TIMEOUT' });

    const recovered = await executeFaceEnrollmentRegistration({
      session,
      camera,
      api,
      register,
      registrationInput: { selectedDairyId: validDairyId },
      sampleDelayMs: 0,
      retryDelayMs: 0,
    });

    expect(recovered.customerUuid).toBe(recoveredCustId);
    expect(recovered.idempotentReplay).toBe(true);
    expect(register).toHaveBeenCalledTimes(1);
    expect(camera.takePictureAsync).toHaveBeenCalledTimes(5);
  });

  test('7b. Timeout where backend did not finish registration retries with identical idempotencyKey and cached template', async () => {
    const session = createFaceEnrollmentSessionState();
    const camera = createCamera();
    const api = createDetectApi(
      undefined,
      jest.fn().mockResolvedValue({ data: { memberships: [] } })
    );

    const timeoutErr = normalizeApiClientError({
      code: 'ECONNABORTED',
      message: 'timeout of 45000ms exceeded',
      config: { url: '/customers/register' },
    });
    const register = jest
      .fn()
      .mockRejectedValueOnce(timeoutErr)
      .mockResolvedValueOnce({
        success: true,
        customerUuid: '66666666-6666-4666-8666-666666666666',
        status: 'PENDING_APPROVAL',
        submissionTimestamp: '2026-12-01T00:00:00Z',
        biometricEnrolled: true,
      });

    await expect(
      executeFaceEnrollmentRegistration({
        session,
        camera,
        api,
        register,
        registrationInput: { selectedDairyId: validDairyId },
        sampleDelayMs: 0,
        retryDelayMs: 0,
      })
    ).rejects.toMatchObject({ code: 'REQUEST_TIMEOUT' });

    const confirmed = await executeFaceEnrollmentRegistration({
      session,
      camera,
      api,
      register,
      registrationInput: { selectedDairyId: validDairyId },
      sampleDelayMs: 0,
      retryDelayMs: 0,
    });

    expect(confirmed.customerUuid).toBe('66666666-6666-4666-8666-666666666666');
    expect(register).toHaveBeenCalledTimes(2);
    expect(register.mock.calls[0][0].idempotencyKey).toBe(register.mock.calls[1][0].idempotencyKey);
    expect(register.mock.calls[0][0].faceTemplate.embedding).toEqual(
      register.mock.calls[1][0].faceTemplate.embedding
    );
    expect(camera.takePictureAsync).toHaveBeenCalledTimes(5);
  });

  test('8 & 9. Partial or failed enrollment never confirms success; update-face also preserves single-flight idempotency', async () => {
    const session = createFaceEnrollmentSessionState();
    const registerPartial = jest.fn().mockResolvedValue({
      success: true,
      partialSuccess: true,
      biometricEnrolled: false,
      code: 'BIOMETRIC_ENROLLMENT_PARTIAL_FAILURE',
      warning: 'Biometric model unavailable; template was not enrolled.',
      customerUuid: '77777777-7777-4777-8777-777777777777',
      status: 'PENDING_APPROVAL',
      submissionTimestamp: '2026-12-01T00:00:00Z',
    });

    await expect(
      executeFaceEnrollmentRegistration({
        session,
        camera: createCamera(),
        api: createDetectApi(),
        register: registerPartial,
        registrationInput: { selectedDairyId: validDairyId },
        sampleDelayMs: 0,
        retryDelayMs: 0,
      })
    ).rejects.toMatchObject({ code: 'BIOMETRIC_ENROLLMENT_PARTIAL_FAILURE' });

    const updateSession = createFaceUpdateSessionState();
    const updateTimeout = normalizeApiClientError({
      code: 'ECONNABORTED',
      message: 'timeout of 45000ms exceeded',
      config: { url: '/customers/me/biometrics/update' },
    });
    const updateFace = jest
      .fn()
      .mockRejectedValueOnce(updateTimeout)
      .mockResolvedValueOnce({ success: true, isBiometricEnrolled: true });

    await expect(
      executeFaceBiometricUpdate({
        session: updateSession,
        camera: createCamera(),
        api: createDetectApi(),
        updateFace,
        sampleDelayMs: 0,
        retryDelayMs: 0,
      })
    ).rejects.toMatchObject({ code: 'REQUEST_TIMEOUT' });

    const updateOk = await executeFaceBiometricUpdate({
      session: updateSession,
      camera: createCamera(),
      api: createDetectApi(),
      updateFace,
      sampleDelayMs: 0,
      retryDelayMs: 0,
    });
    expect(updateOk.success).toBe(true);
    expect(updateFace).toHaveBeenCalledTimes(2);
    expect(updateFace.mock.calls[0][0].idempotencyKey).toBe(updateFace.mock.calls[1][0].idempotencyKey);
  });
});

describe('Phase 6: ApiClient Error Classification & Bounded Retryability', () => {
  test('1. Timeout error maps to REQUEST_TIMEOUT and is not blindly retryable', () => {
    const err = normalizeApiClientError({
      code: 'ECONNABORTED',
      message: 'timeout of 45000ms exceeded',
      config: { url: '/customers/register', baseURL: 'https://dfarm-backend.onrender.com/api/v1' },
    });
    expect(err.code).toBe('REQUEST_TIMEOUT');
    expect(isTimeoutError(err)).toBe(true);
    expect(isRetryableWarmupError(err)).toBe(false);
  });

  test('2. Gateway standby 502/504 and unstructured gateway 503 classify as SERVER_WARMING_UP', () => {
    const err502 = normalizeApiClientError({
      message: 'Bad Gateway',
      response: { status: 502, data: '<html>Bad Gateway</html>' },
      config: { url: '/identity/face/detect-and-embed' },
    });
    expect(err502.code).toBe('SERVER_WARMING_UP');
    expect(isRetryableWarmupError(err502)).toBe(true);

    const errGateway503 = normalizeApiClientError({
      message: 'Service Unavailable',
      response: { status: 503, data: '' },
      config: { url: '/identity/face/detect-and-embed' },
    });
    expect(errGateway503.code).toBe('SERVER_WARMING_UP');
    expect(isRetryableWarmupError(errGateway503)).toBe(true);
  });

  test('3. Structured 503 TENANT_DATABASE_UNAVAILABLE & BIOMETRIC_MODEL_UNAVAILABLE are preserved and NOT marked SERVER_WARMING_UP', () => {
    const tenantErr = normalizeApiClientError({
      message: 'Request failed with status code 503',
      response: {
        status: 503,
        data: {
          success: false,
          code: 'TENANT_DATABASE_UNAVAILABLE',
          error: 'Selected dairy database is currently unavailable.',
        },
      },
      config: { url: '/customers/register' },
    });
    expect(tenantErr.code).toBe('TENANT_DATABASE_UNAVAILABLE');
    expect(tenantErr.message).toMatch(/database is currently unavailable/i);
    expect(isRetryableWarmupError(tenantErr)).toBe(false);

    const bioErr = normalizeApiClientError({
      message: 'Request failed with status code 503',
      response: {
        status: 503,
        data: {
          success: false,
          code: 'BIOMETRIC_MODEL_UNAVAILABLE',
          error: 'YuNet ONNX checksum mismatch',
        },
      },
      config: { url: '/identity/face/detect-and-embed' },
    });
    expect(bioErr.code).toBe('BIOMETRIC_MODEL_UNAVAILABLE');
    expect(bioErr.message).toBe('YuNet ONNX checksum mismatch');
    expect(isRetryableWarmupError(bioErr)).toBe(false);
  });

  test('4. Authorization errors (401/403) preserve backend code and are strictly non-retryable', () => {
    const err401 = normalizeApiClientError({
      message: 'Unauthorized',
      response: { status: 401, data: { success: false, code: 'INVALID_CREDENTIALS', error: 'Expired OTP token' } },
      config: { url: '/customers/register' },
    });
    expect(err401.code).toBe('INVALID_CREDENTIALS');
    expect(err401.message).toBe('Expired OTP token');
    expect(isRetryableWarmupError(err401)).toBe(false);

    const err403 = normalizeApiClientError({
      message: 'Forbidden',
      response: {
        status: 403,
        data: { success: false, code: 'CROSS_TENANT_ACCESS_DENIED', error: 'Cross-dairy access denied' },
      },
      config: { url: '/customers/approve' },
    });
    expect(err403.code).toBe('CROSS_TENANT_ACCESS_DENIED');
    expect(err403.message).toBe('Cross-dairy access denied');
    expect(isRetryableWarmupError(err403)).toBe(false);
  });

  test('5. HTTP 500 internal errors are never retried blindly by warmup retry loop', async () => {
    const err500 = normalizeApiClientError({
      message: 'Internal Server Error',
      response: { status: 500, data: { success: false, error: 'Database write constraint failed' } },
      config: { url: '/identity/face/detect-and-embed' },
    });
    expect(err500.code).toBe('SERVER_INTERNAL_ERROR');
    expect(err500.message).toBe('Database write constraint failed');
    expect(isRetryableWarmupError(err500)).toBe(false);

    const failingPost = jest.fn().mockRejectedValue(err500);
    await expect(
      captureValidatedFaceTemplate({
        camera: { takePictureAsync: jest.fn().mockResolvedValue({ base64: 'abc' }) },
        api: { post: failingPost },
        sampleDelayMs: 0,
        retryDelayMs: 0,
      })
    ).rejects.toBeInstanceOf(FaceEnrollmentError);
    expect(failingPost).toHaveBeenCalledTimes(1);
  });
});
