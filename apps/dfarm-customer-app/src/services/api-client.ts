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

  // 0. Explicit HTTPS remote URL: Always honor it across all platforms, emulators, and release builds
  if (envUrl && envUrl.startsWith('https://')) {
    return envUrl;
  }

  // 1. Web platform: use browser hostname or production HTTPS backend
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.location?.protocol === 'https:') {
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

  // 6. Default fallback: in production, always point to live production backend
  if (!isDev) {
    return 'https://dfarm-backend.onrender.com/api/v1';
  }
  return 'http://localhost:4000/api/v1';
};

export const API_BASE_URL = resolveDefaultBaseUrl();
if (typeof __DEV__ !== 'undefined' && __DEV__) {
  console.log('[DFarm ApiClient] Resolved baseURL:', API_BASE_URL);
}

export interface ApiClientError extends Error {
  code?: string;
  backendCode?: string;
  statusCode?: number;
  isNetworkError?: boolean;
  isRetryable?: boolean;
  endpoint?: string;
  baseURL?: string;
}

const GATEWAY_WARMUP_PATTERNS = /waking up|cold[- ]?start|render.*standby|bad gateway|gateway time[- ]?out/i;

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
    rawCode || (respData.success === false && rawMsg) || (rawMsg && !GATEWAY_WARMUP_PATTERNS.test(rawMsg))
  );

  return {
    backendCode: rawCode,
    backendMessage: rawMsg,
    hasStructuredBackendError,
  };
}

export function normalizeApiClientError(error: any, defaultBaseUrl: string = API_BASE_URL): ApiClientError {
  const customError: ApiClientError = error instanceof Error ? error : new Error(error?.message || 'API request failed');
  const originalRequest = error?.config;
  customError.baseURL = originalRequest?.baseURL || defaultBaseUrl;
  customError.endpoint = originalRequest?.url;
  customError.statusCode = error?.response?.status;

  if (!error?.response) {
    customError.isNetworkError = true;
    if (error?.code === 'ECONNABORTED' || error?.code === 'REQUEST_TIMEOUT' || /timeout/i.test(error?.message || '')) {
      customError.code = 'REQUEST_TIMEOUT';
      customError.isRetryable = false;
      customError.message = `Connection timed out (${customError.baseURL}${customError.endpoint || ''}). Please check your registration status before retrying.`;
    } else {
      customError.code = 'FACE_API_UNREACHABLE';
      customError.isRetryable = true;
      customError.message = `Cannot reach DFarm backend at ${customError.baseURL}. The cloud server may be waking up from standby or network connectivity is limited. Please check your data connection and retry.`;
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
    customError.isRetryable = false;
    if (backendMessage) {
      customError.message = backendMessage;
    }
  } else if (status === 404) {
    customError.code = backendCode || 'FACE_ROUTE_NOT_FOUND';
    customError.isRetryable = false;
    if (backendMessage) {
      customError.message = backendMessage;
    }
  } else if (status === 413) {
    customError.code = backendCode || 'PAYLOAD_TOO_LARGE';
    customError.isRetryable = false;
    customError.message =
      backendMessage || 'Camera capture payload exceeds maximum upload size (10MB). Image compression recommended.';
  } else if (status === 502 || status === 504) {
    if (hasStructuredBackendError && backendCode && backendCode !== 'SERVER_WARMING_UP') {
      customError.code = backendCode;
      customError.isRetryable = false;
      if (backendMessage) {
        customError.message = backendMessage;
      }
    } else {
      customError.code = 'SERVER_WARMING_UP';
      customError.isRetryable = true;
      customError.message =
        'DFarm cloud server is waking up from standby (HTTP 502/504). Please tap Retry in a few seconds.';
    }
  } else if (status === 503) {
    if (hasStructuredBackendError && backendCode !== 'SERVER_WARMING_UP') {
      customError.code = backendCode || 'SERVICE_UNAVAILABLE';
      customError.isRetryable = false;
      if (backendMessage) {
        customError.message = backendMessage;
      }
    } else {
      customError.code = 'SERVER_WARMING_UP';
      customError.isRetryable = true;
      customError.message =
        'DFarm cloud server is waking up from standby (HTTP 503). Please tap Retry in a few seconds.';
    }
  } else if (status === 500) {
    customError.code = backendCode || 'SERVER_INTERNAL_ERROR';
    customError.isRetryable = false;
    customError.message =
      backendMessage || 'DFarm server encountered a temporary processing error. Please tap Retry.';
  } else {
    customError.code = backendCode || `HTTP_${status}`;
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
    (typeof error?.message === 'string' && /timeout/i.test(error.message))
  );
}

/**
 * Only transient gateway wake-up / unreachable socket errors are eligible for bounded
 * retry on idempotent endpoints (e.g. /identity/face/detect-and-embed).
 * Authorization failures (401/403), client validation errors (4xx), timeouts, 500s,
 * and structured backend 503 outages (e.g. TENANT_DATABASE_UNAVAILABLE, BIOMETRIC_MODEL_UNAVAILABLE)
 * are strictly non-retryable.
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

class ApiClientService {
  private client: AxiosInstance;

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

        return config;
      },
      (error) => Promise.reject(error)
    );

    // Response Interceptor: Error categorization & token expiry
    this.client.interceptors.response.use(
      (response: AxiosResponse) => response,
      async (error) => {
        const originalRequest = error.config;

        if (error.response?.status === 401 && !originalRequest._retry) {
          originalRequest._retry = true;
          const refreshToken = await secureStorage.getRefreshToken();

          if (refreshToken) {
            try {
              const res = await axios.post(`${API_BASE_URL}/auth/refresh-token`, {
                refreshToken,
              });

              const newAccessToken = res.data.accessToken;
              await secureStorage.saveSession({
                accessToken: newAccessToken,
                refreshToken: res.data.refreshToken || refreshToken,
                status: 'APPROVED',
              });

              originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
              return this.client(originalRequest);
            } catch {
              await secureStorage.clearSession();
            }
          } else {
            await secureStorage.clearSession();
          }
        }

        return Promise.reject(normalizeApiClientError(error, API_BASE_URL));
      }
    );
  }

  get instance(): AxiosInstance {
    return this.client;
  }
}

export const apiClient = new ApiClientService().instance;
