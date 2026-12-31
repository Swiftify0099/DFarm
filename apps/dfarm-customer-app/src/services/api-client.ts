import axios, { AxiosInstance, InternalAxiosRequestConfig, AxiosResponse } from 'axios';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { secureStorage } from './secure-storage';

/**
 * Robust Android Emulator detection without external native dependencies.
 * Inspects Platform.constants (hardware, model, fingerprint, brand) across all React Native / Expo versions.
 */
export const isAndroidEmulator = (): boolean => {
  if (Platform.OS !== 'android') return false;
  if ((Constants as any).isDevice === false) return true;

  const constants: any = Platform.constants || {};
  const getProp = (k: string): string => {
    return String(
      constants[k] ||
      constants[k.toLowerCase()] ||
      constants[k.toUpperCase()] ||
      constants[k.charAt(0).toUpperCase() + k.slice(1).toLowerCase()] ||
      ''
    ).toLowerCase();
  };

  const fp = getProp('fingerprint');
  const model = getProp('model');
  const hw = getProp('hardware');
  const brand = getProp('brand');
  const prod = getProp('product');
  const mfr = getProp('manufacturer');
  const device = getProp('device');

  const hostUri =
    Constants.expoConfig?.hostUri ||
    (Constants as any).manifest?.debuggerHost ||
    (Constants as any).manifest2?.extra?.expoGo?.debuggerHost ||
    '';

  return (
    fp.startsWith('generic') ||
    fp.includes('emulator') ||
    fp.includes('sdk_gphone') ||
    model.includes('google_sdk') ||
    model.includes('emulator') ||
    model.includes('sdk_gphone') ||
    model.includes('android sdk built for') ||
    hw.includes('goldfish') ||
    hw.includes('ranchu') ||
    brand.startsWith('generic') ||
    (brand.includes('google') && model.includes('sdk')) ||
    prod.includes('sdk') ||
    prod.includes('emulator') ||
    mfr.includes('genymotion') ||
    device.includes('generic') ||
    device.includes('emulator') ||
    hostUri.includes('10.0.2.2')
  );
};

const resolveDefaultBaseUrl = (): string => {
  const rawEnv = (
    process.env.EXPO_PUBLIC_API_URL ||
    process.env.EXPO_PUBLIC_API_BASE_URL ||
    process.env.EXPO_PUBLIC_WEB_API_URL ||
    process.env.VITE_API_BASE_URL ||
    ''
  ).trim();

  let envUrl = rawEnv;
  if (envUrl) {
    const sanitized = envUrl.replace(/\/+$/, '');
    envUrl = sanitized.endsWith('/api/v1') ? sanitized : `${sanitized}/api/v1`;
  }

  const appEnv = (process.env.EXPO_PUBLIC_APP_ENV || '').trim().toLowerCase();
  const isStaging = appEnv === 'staging';

  // 0. Explicit HTTPS remote URL: Always honor it across all platforms, emulators, and release builds
  if (envUrl && envUrl.startsWith('https://')) {
    if (isStaging && /dfarm-backend\.onrender\.com/i.test(envUrl)) {
      throw new Error('STAGING_ISOLATION_VIOLATION: Staging build must not target production backend URL.');
    }
    return envUrl;
  }

  // 1. Web platform: use browser hostname or production HTTPS backend
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.location?.protocol === 'https:') {
      if (isStaging) {
        throw new Error('STAGING_ISOLATION_VIOLATION: Staging web build requires explicit non-production EXPO_PUBLIC_API_URL.');
      }
      // Explicit HTTPS overrides already returned in step 0; never downgrade HTTPS web origins to HTTP env URLs
      return 'https://dfarm-backend.onrender.com/api/v1';
    }
    if (envUrl && !envUrl.includes('10.') && !envUrl.includes('192.168.')) {
      return envUrl;
    }
    if (typeof window !== 'undefined' && window.location?.hostname) {
      const hostname = window.location.hostname;
      if (hostname !== 'localhost' && hostname !== '127.0.0.1') {
        return `http://${hostname}:4000/api/v1`;
      }
    }
    return 'http://localhost:4000/api/v1';
  }

  // 2. Android Emulator: Route to host loopback via 10.0.2.2:4000
  // (or 127.0.0.1:4000 when adb reverse tcp:4000 tcp:4000 is active), UNLESS a production HTTPS URL is configured.
  if (Platform.OS === 'android' && isAndroidEmulator()) {
    if (envUrl && envUrl.startsWith('https://')) {
      return envUrl;
    }
    if (envUrl && (envUrl.includes('10.0.2.2') || envUrl.includes('localhost') || envUrl.includes('127.0.0.1'))) {
      return envUrl;
    }
    return 'http://10.0.2.2:4000/api/v1';
  }

  // 3. Physical device via Metro bundler in development:
  // Dynamically extract host machine IP from Metro bundler hostUri.
  // The device is actively communicating with Metro at this IP, so this host is 100% reachable
  // even when static .env LAN IPs become stale due to network/DHCP transitions.
  const hostUri =
    Constants.expoConfig?.hostUri ||
    (Constants as any).manifest?.debuggerHost ||
    (Constants as any).manifest2?.extra?.expoGo?.debuggerHost;
  const metroHost = hostUri ? hostUri.split(':')[0] : null;

  const isDev = typeof __DEV__ !== 'undefined' ? Boolean(__DEV__) : process.env.NODE_ENV !== 'production';

  if (isDev && metroHost && metroHost !== 'localhost' && metroHost !== '127.0.0.1') {
    return `http://${metroHost}:4000/api/v1`;
  }

  // 4. Explicit environment variable (for production releases, custom staging URLs, or standalone builds)
  if (envUrl.length > 0) {
    return envUrl;
  }

  // 5. Fallback to dynamic metroHost if available
  if (metroHost && metroHost !== 'localhost' && metroHost !== '127.0.0.1') {
    return `http://${metroHost}:4000/api/v1`;
  }

  // 6. Default fallback: in production, always point to live production backend (never silently in staging)
  if (!isDev) {
    if (isStaging) {
      throw new Error('STAGING_ISOLATION_VIOLATION: Staging build requires explicit staging EXPO_PUBLIC_API_URL.');
    }
    return 'https://dfarm-backend.onrender.com/api/v1';
  }
  return 'http://localhost:4000/api/v1';
};

export const API_BASE_URL = resolveDefaultBaseUrl();
if (typeof __DEV__ !== 'undefined' && __DEV__) {
  console.log('[DFarm ApiClient] Resolved baseURL:', API_BASE_URL);
}

export const FACE_READINESS_TIMEOUT_MS = 20000;
export const FACE_INFERENCE_TIMEOUT_MS = 60000;

export type ApiFailureCategory =
  | 'GATEWAY_502_503_504'
  | 'BIOMETRIC_MODEL_LOADING'
  | 'BIOMETRIC_MODEL_UNAVAILABLE'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'PAYLOAD_TOO_LARGE'
  | 'AUTH'
  | 'TENANT_UNAVAILABLE'
  | 'CENTER_UNAVAILABLE'
  | 'SERVER_ERROR'
  | 'CLIENT_ERROR'
  | 'UNKNOWN';

export interface BiometricApiDiagnosticEvent {
  timestamp: string;
  correlationId: string;
  method: string;
  endpoint: string;
  statusCode?: number;
  latencyMs?: number;
  code?: string;
  backendCode?: string;
  failureCategory?: ApiFailureCategory;
  outcome: 'SUCCESS' | 'ERROR';
}

const MAX_DIAGNOSTIC_EVENTS = 50;
const diagnosticEventsBuffer: BiometricApiDiagnosticEvent[] = [];

export function createCorrelationId(prefix = 'dfarm'): string {
  const cryptoObj = (globalThis as { crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array } })
    .crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(6);
    cryptoObj.getRandomValues(bytes);
    let hex = '';
    for (let i = 0; i < bytes.length; i += 1) {
      hex += bytes[i]!.toString(16).padStart(2, '0');
    }
    return `${prefix}-${Date.now().toString(36)}-${hex}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

function recordSafeApiDiagnostic(event: BiometricApiDiagnosticEvent): void {
  diagnosticEventsBuffer.push(event);
  if (diagnosticEventsBuffer.length > MAX_DIAGNOSTIC_EVENTS) {
    diagnosticEventsBuffer.shift();
  }
}

export function getRecentApiDiagnostics(): readonly BiometricApiDiagnosticEvent[] {
  return [...diagnosticEventsBuffer];
}

export function clearApiDiagnostics(): void {
  diagnosticEventsBuffer.length = 0;
}

export interface ApiClientError extends Error {
  code?: string;
  backendCode?: string;
  statusCode?: number;
  correlationId?: string;
  failureCategory?: ApiFailureCategory;
  isNetworkError?: boolean;
  isCanceled?: boolean;
  isRetryable?: boolean;
  endpoint?: string;
  baseURL?: string;
}

export function isRequestCanceledError(error: any): boolean {
  return Boolean(
    axios.isCancel(error) ||
      error?.isCanceled === true ||
      error?.code === 'ERR_CANCELED' ||
      error?.code === 'REQUEST_CANCELED' ||
      error?.name === 'CanceledError' ||
      error?.name === 'AbortError'
  );
}

const GATEWAY_WARMUP_PATTERNS = /waking up|cold[- ]?start|render.*standby|bad gateway|gateway time[- ]?out|service unavailable/i;

function extractBackendErrorDetails(respData: any): {
  backendCode?: string;
  backendMessage?: string;
  hasStructuredBackendError: boolean;
} {
  if (!respData || typeof respData !== 'object' || Array.isArray(respData)) {
    return { hasStructuredBackendError: false };
  }

  const rawCode =
    typeof respData.code === 'string' && respData.code.trim().length > 0
      ? respData.code.trim()
      : typeof respData.error?.code === 'string' && respData.error.code.trim().length > 0
      ? respData.error.code.trim()
      : undefined;

  const rawMsg =
    typeof respData.error === 'string' && respData.error.trim().length > 0
      ? respData.error.trim()
      : typeof respData.error?.message === 'string' && respData.error.message.trim().length > 0
      ? respData.error.message.trim()
      : typeof respData.message === 'string' && respData.message.trim().length > 0
      ? respData.message.trim()
      : undefined;

  const hasStructuredBackendError = Boolean(
    rawCode ||
      respData.ready !== undefined ||
      (respData.success === false && rawMsg) ||
      (rawMsg && !GATEWAY_WARMUP_PATTERNS.test(rawMsg))
  );

  return {
    backendCode: rawCode,
    backendMessage: rawMsg,
    hasStructuredBackendError,
  };
}

export function normalizeApiClientError(error: any, defaultBaseUrl: string = API_BASE_URL): ApiClientError {
  const customError: ApiClientError =
    error instanceof Error
      ? error
      : new Error(typeof error?.message === 'string' && error.message ? error.message : 'API request failed');
  const originalRequest = error?.config;
  customError.baseURL = originalRequest?.baseURL || defaultBaseUrl;
  customError.endpoint = originalRequest?.url;
  customError.statusCode = error?.response?.status;
  customError.correlationId =
    error?.response?.headers?.['x-request-id'] ||
    error?.response?.headers?.['X-Request-Id'] ||
    originalRequest?.headers?.['X-Request-Id'] ||
    customError.correlationId;

  if (!error?.response) {
    if (isRequestCanceledError(error)) {
      customError.code = 'REQUEST_CANCELED';
      customError.isCanceled = true;
      customError.isNetworkError = false;
      customError.isRetryable = false;
      customError.failureCategory = 'UNKNOWN';
      customError.message = 'Request cancelled.';
      return customError;
    }
    customError.isNetworkError = true;
    if (
      error?.code === 'ECONNABORTED' ||
      error?.code === 'ETIMEDOUT' ||
      error?.code === 'REQUEST_TIMEOUT' ||
      /timeout/i.test(error?.message || '')
    ) {
      customError.code = 'REQUEST_TIMEOUT';
      customError.failureCategory = 'TIMEOUT';
      customError.isRetryable = false;
      customError.message = `Connection timed out (${customError.baseURL}${customError.endpoint || ''}). Please check your registration status before retrying.`;
    } else {
      customError.code = 'FACE_API_UNREACHABLE';
      customError.failureCategory = 'NETWORK';
      customError.isRetryable = true;
      customError.message = `Cannot reach DFarm backend at ${customError.baseURL}. The server may be restarting or network connectivity is limited. Please check your data connection and retry.`;
    }
    return customError;
  }

  const status = error.response.status;
  const { backendCode, backendMessage, hasStructuredBackendError } = extractBackendErrorDetails(error.response.data);
  if (backendCode) {
    customError.backendCode = backendCode;
  }

  if (status === 401 || status === 403) {
    customError.code = backendCode || (status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN');
    customError.failureCategory = 'AUTH';
    customError.isRetryable = false;
    if (backendMessage) {
      customError.message = backendMessage;
    }
  } else if (status === 404) {
    customError.code = backendCode || 'FACE_ROUTE_NOT_FOUND';
    customError.failureCategory = 'CLIENT_ERROR';
    customError.isRetryable = false;
    if (backendMessage) {
      customError.message = backendMessage;
    }
  } else if (status === 413) {
    customError.code = backendCode || 'PAYLOAD_TOO_LARGE';
    customError.failureCategory = 'PAYLOAD_TOO_LARGE';
    customError.isRetryable = false;
    customError.message =
      backendMessage || 'Camera capture payload exceeds maximum upload size (10MB). Image compression recommended.';
  } else if (status === 422 || (status >= 400 && status < 500)) {
    customError.code = backendCode || `HTTP_${status}`;
    customError.failureCategory =
      backendCode && backendCode.includes('CENTER') ? 'CENTER_UNAVAILABLE' : 'CLIENT_ERROR';
    customError.isRetryable = false;
    if (backendMessage) {
      customError.message = backendMessage;
    }
  } else if (status === 502 || status === 504) {
    if (hasStructuredBackendError && backendCode && backendCode !== 'SERVER_WARMING_UP') {
      customError.code = backendCode;
      customError.failureCategory = 'SERVER_ERROR';
      customError.isRetryable = false;
      if (backendMessage) {
        customError.message = backendMessage;
      }
    } else {
      customError.code = 'SERVER_WARMING_UP';
      customError.failureCategory = 'GATEWAY_502_503_504';
      customError.isRetryable = true;
      customError.message =
        'DFarm cloud server is waking up or restarting (HTTP 502/504). Retrying shortly...';
    }
  } else if (status === 503) {
    if (backendCode === 'BIOMETRIC_MODEL_LOADING') {
      customError.code = 'BIOMETRIC_MODEL_LOADING';
      customError.failureCategory = 'BIOMETRIC_MODEL_LOADING';
      customError.isRetryable = true;
      customError.message =
        backendMessage || 'Face recognition models are loading on the server. Please wait and retry shortly.';
    } else if (backendCode === 'BIOMETRIC_MODEL_UNAVAILABLE') {
      customError.code = 'BIOMETRIC_MODEL_UNAVAILABLE';
      customError.failureCategory = 'BIOMETRIC_MODEL_UNAVAILABLE';
      customError.isRetryable = false;
      customError.message =
        backendMessage || 'Face recognition models are temporarily unavailable on the server.';
    } else if (backendCode === 'TENANT_DATABASE_UNAVAILABLE' || backendCode === 'TENANT_MAPPING_MISSING') {
      customError.code = backendCode;
      customError.failureCategory = 'TENANT_UNAVAILABLE';
      customError.isRetryable = false;
      if (backendMessage) {
        customError.message = backendMessage;
      }
    } else if (backendCode === 'CENTER_DB_UNAVAILABLE') {
      customError.code = backendCode;
      customError.failureCategory = 'CENTER_UNAVAILABLE';
      customError.isRetryable = false;
      if (backendMessage) {
        customError.message = backendMessage;
      }
    } else if (hasStructuredBackendError && backendCode !== 'SERVER_WARMING_UP') {
      customError.code = backendCode || 'SERVICE_UNAVAILABLE';
      customError.failureCategory = 'SERVER_ERROR';
      customError.isRetryable = false;
      if (backendMessage) {
        customError.message = backendMessage;
      }
    } else {
      customError.code = 'SERVER_WARMING_UP';
      customError.failureCategory = 'GATEWAY_502_503_504';
      customError.isRetryable = true;
      customError.message =
        'DFarm cloud server is temporarily unavailable or restarting (HTTP 503). Retrying shortly...';
    }
  } else if (status === 500) {
    customError.code = backendCode || 'SERVER_INTERNAL_ERROR';
    customError.failureCategory = 'SERVER_ERROR';
    customError.isRetryable = false;
    customError.message =
      backendMessage || 'DFarm server encountered a temporary processing error. Please tap Retry.';
  } else {
    customError.code = backendCode || `HTTP_${status}`;
    customError.failureCategory = 'UNKNOWN';
    customError.isRetryable = false;
    if (backendMessage) {
      customError.message = backendMessage;
    }
  }

  return customError;
}

export function isTimeoutError(error: any): boolean {
  return (
    error?.code === 'REQUEST_TIMEOUT' ||
    error?.code === 'ECONNABORTED' ||
    error?.code === 'ETIMEDOUT' ||
    (typeof error?.message === 'string' && /timeout/i.test(error.message))
  );
}

/**
 * Only transient gateway wake-up / model-loading / unreachable socket errors are eligible
 * for warmup retry without retrying timeouts.
 */
export function isRetryableWarmupError(error: any): boolean {
  if (!error) return false;
  const status = error?.statusCode ?? error?.response?.status;
  if (typeof status === 'number') {
    if (status === 401 || status === 403 || (status >= 400 && status < 500) || status === 500) {
      return false;
    }
  }
  const normalized = error?.code && error?.isRetryable !== undefined ? error : normalizeApiClientError(error);
  if (isTimeoutError(normalized)) {
    return false;
  }
  return normalized.isRetryable === true;
}

const NON_RETRYABLE_FACE_CODES = new Set([
  'UNAUTHORIZED',
  'FORBIDDEN',
  'UNMAPPED_IDENTITY',
  'INVALID_CENTER',
  'INACTIVE_CENTER',
  'CROSS_TENANT_CENTER',
  'NO_ACTIVE_CENTER',
  'NO_FACE_DETECTED',
  'MULTIPLE_FACES_DETECTED',
  'POOR_IMAGE_QUALITY',
  'EMPTY_CAMERA_FRAME',
  'PAYLOAD_TOO_LARGE',
  'INVALID_EMBEDDING_OUTPUT',
  'FACE_ROUTE_NOT_FOUND',
  'TENANT_DATABASE_UNAVAILABLE',
  'TENANT_MAPPING_MISSING',
  'CENTER_DB_UNAVAILABLE',
]);

/**
 * Retry classifier strictly for idempotent read-only face readiness & inference requests
 * (/identity/face/readiness, /identity/face/detect-and-embed).
 * Allows bounded retries on transient 502/503/504 proxy responses, BIOMETRIC_MODEL_LOADING,
 * socket drops, and REQUEST_TIMEOUT — never on 4xx, validation errors, or face quality errors.
 */
export function isRetryableFaceInferenceError(error: any): boolean {
  if (!error) return false;
  const status = error?.statusCode ?? error?.response?.status;
  if (typeof status === 'number') {
    if (status >= 400 && status < 500) {
      return false;
    }
    if (status === 500) {
      return false;
    }
  }

  const normalized = error?.code && error?.isRetryable !== undefined ? error : normalizeApiClientError(error);
  if (normalized.code && NON_RETRYABLE_FACE_CODES.has(normalized.code)) {
    return false;
  }
  if (normalized.backendCode && NON_RETRYABLE_FACE_CODES.has(normalized.backendCode)) {
    return false;
  }
  if (normalized.code === 'BIOMETRIC_MODEL_UNAVAILABLE' || normalized.backendCode === 'BIOMETRIC_MODEL_UNAVAILABLE') {
    return false;
  }

  return isTimeoutError(normalized) || normalized.isRetryable === true;
}

const PUBLIC_CUSTOMER_AUTH_ENDPOINTS = new Set([
  '/auth/request-otp',
  '/auth/verify-otp',
  '/auth/customer/request-otp',
  '/auth/customer/verify-otp',
  '/auth/refresh-token',
  '/auth/logout',
  '/auth/otp/send',
  '/auth/otp/verify',
  '/auth/unified/otp/request',
  '/auth/unified/otp/verify',
  '/auth/unified/devices/recovery/otp/request',
  '/auth/unified/devices/recovery/complete',
  '/staff/invitations/validate',
  '/staff/invitations/otp/request',
  '/staff/invitations/activate',
  '/public/account-deletion/otp/request',
  '/public/account-deletion/requests',
  '/public/account-deletion/status',
]);

type AuthExpiredListener = () => void;
const authExpiredListeners = new Set<AuthExpiredListener>();

export function subscribeCustomerAuthExpired(listener: AuthExpiredListener): () => void {
  authExpiredListeners.add(listener);
  return () => {
    authExpiredListeners.delete(listener);
  };
}

function notifyCustomerAuthExpired(): void {
  for (const listener of authExpiredListeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  }
}

function decodeJwtTokenTypeUnsafe(token: string | null | undefined): string | undefined {
  try {
    if (!token || typeof token !== 'string') return undefined;
    const parts = token.trim().split('.');
    if (parts.length !== 3 || !parts[1]) return undefined;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    if (typeof atob !== 'function') return undefined;
    const parsed = JSON.parse(atob(padded));
    return typeof parsed?.tokenType === 'string' ? parsed.tokenType : undefined;
  } catch {
    return undefined;
  }
}

class ApiClientService {
  private client: AxiosInstance;
  private refreshPromise: Promise<{ accessToken: string | null; rejected: boolean }> | null = null;

  constructor() {
    this.client = axios.create({
      baseURL: API_BASE_URL,
      timeout: 45000,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Client-App': 'DFarm-Customer-Android',
        'X-Client-Version': '1.0.0',
      },
    });

    this.setupInterceptors();
  }

  private async refreshAccessTokenOnce(): Promise<{ accessToken: string | null; rejected: boolean }> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = (async () => {
      const [accessToken, refreshToken, currentStatus] = await Promise.all([
        secureStorage.getAccessToken(),
        secureStorage.getRefreshToken(),
        secureStorage.getAuthStatus(),
      ]);

      if (!refreshToken || refreshToken === accessToken) {
        return { accessToken: null, rejected: true };
      }

      const tokenType = decodeJwtTokenTypeUnsafe(refreshToken);
      if (tokenType && tokenType !== 'refresh') {
        return { accessToken: null, rejected: true };
      }

      try {
        const res = await axios.post(`${API_BASE_URL}/auth/refresh-token`, {
          refreshToken,
        });

        const newAccessToken: string | undefined = res.data?.accessToken || res.data?.token;
        if (!newAccessToken) {
          return { accessToken: null, rejected: false };
        }

        await secureStorage.saveSession({
          accessToken: newAccessToken,
          refreshToken: res.data?.refreshToken || refreshToken,
          status: currentStatus || 'APPROVED',
        });

        return { accessToken: newAccessToken, rejected: false };
      } catch (refreshErr: any) {
        const status = refreshErr?.response?.status;
        if (status === 401 || status === 403) {
          return { accessToken: null, rejected: true };
        }
        // Preserve session on transient 5xx / network errors
        return { accessToken: null, rejected: false };
      }
    })();

    try {
      return await this.refreshPromise;
    } finally {
      this.refreshPromise = null;
    }
  }

  private setupInterceptors() {
    // Request Interceptor: Injects Auth Bearer and Dairy Tenant ID
    this.client.interceptors.request.use(
      async (config: InternalAxiosRequestConfig) => {
        const token = await secureStorage.getAccessToken();
        if (token) {
          config.headers.Authorization = `Bearer ${token}`;
        }

        const dairyId = await secureStorage.getDairyId();
        if (dairyId) {
          config.headers['X-Dairy-Id'] = dairyId;
          config.headers['X-Dairy-Tenant-Id'] = dairyId;
          config.headers['X-Organization-Id'] = dairyId;
        }

        const existingReqId =
          config.headers['X-Request-Id'] || config.headers['x-request-id'];
        if (!existingReqId) {
          config.headers['X-Request-Id'] = createCorrelationId('cust');
        }
        (config as any)._startedAt = Date.now();

        return config;
      },
      (error) => Promise.reject(error)
    );

    // Response Interceptor: Error categorization, safe diagnostics & token expiry
    this.client.interceptors.response.use(
      (response: AxiosResponse) => {
        const startedAt = (response.config as any)?._startedAt;
        const correlationId =
          (response.headers?.['x-request-id'] as string) ||
          (response.config?.headers?.['X-Request-Id'] as string) ||
          '';
        if (correlationId) {
          recordSafeApiDiagnostic({
            timestamp: new Date().toISOString(),
            correlationId,
            method: (response.config?.method || 'GET').toUpperCase(),
            endpoint: response.config?.url || '',
            statusCode: response.status,
            latencyMs: typeof startedAt === 'number' ? Date.now() - startedAt : undefined,
            outcome: 'SUCCESS',
          });
        }
        return response;
      },
      async (error) => {
        const originalRequest = error.config;
        const requestUrl = String(originalRequest?.url || '').split('?')[0];
        const isPublicAuthRequest = PUBLIC_CUSTOMER_AUTH_ENDPOINTS.has(requestUrl);

        const errBackendCode = error.response?.data?.error?.code || error.response?.data?.code;
        if (error.response?.status === 401 && errBackendCode === 'MOBILE_DEVICE_REVOKED') {
          await secureStorage.clearSession();
          notifyCustomerAuthExpired();
        } else if (error.response?.status === 401 && originalRequest && !originalRequest._retry && !isPublicAuthRequest) {
          originalRequest._retry = true;
          const refreshResult = await this.refreshAccessTokenOnce();

          if (refreshResult.accessToken) {
            originalRequest.headers = originalRequest.headers || {};
            originalRequest.headers.Authorization = `Bearer ${refreshResult.accessToken}`;
            return this.client(originalRequest);
          }

          if (refreshResult.rejected) {
            await secureStorage.clearSession();
            notifyCustomerAuthExpired();
          }
        }

        const normalized = normalizeApiClientError(error, API_BASE_URL);
        if (!normalized.isCanceled) {
          const startedAt = (originalRequest as any)?._startedAt;
          recordSafeApiDiagnostic({
            timestamp: new Date().toISOString(),
            correlationId: normalized.correlationId || '',
            method: (originalRequest?.method || 'GET').toUpperCase(),
            endpoint: normalized.endpoint || '',
            statusCode: normalized.statusCode,
            latencyMs: typeof startedAt === 'number' ? Date.now() - startedAt : undefined,
            code: normalized.code,
            backendCode: normalized.backendCode,
            failureCategory: normalized.failureCategory,
            outcome: 'ERROR',
          });
        }

        return Promise.reject(normalized);
      }
    );
  }

  get instance(): AxiosInstance {
    return this.client;
  }
}

export const apiClient = new ApiClientService().instance;
