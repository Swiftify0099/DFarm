// DFarm Dairy Admin Web — Typed API Client
// Handles tenant isolation headers, authentication bearer tokens, error mapping, and network handling.

export interface ApiResponse<T> {
  success: boolean
  data?: T
  error?: {
    code: string
    message: string
    details?: any
  }
  meta?: {
    total?: number
    page?: number
    pageSize?: number
    timestamp: string
  }
}

export class ApiError extends Error {
  code: string
  status: number
  details?: any
  retryAfterSeconds?: number

  constructor(
    message: string,
    code = 'API_ERROR',
    status = 400,
    details?: any,
    retryAfterSeconds?: number
  ) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.details = details
    this.retryAfterSeconds = retryAfterSeconds
  }
}

export type OcrErrorClassificationCode =
  | 'CLIENT_REQUEST_TIMEOUT'
  | 'BACKEND_REQUEST_TIMEOUT'
  | 'VISION_OCR_TIMEOUT'
  | 'VISION_OCR_PROVIDER_ERROR'
  | 'VISION_OCR_PROVIDER_AUTH_ERROR'
  | 'VISION_OCR_QUOTA_EXCEEDED'
  | 'VISION_OCR_INVALID_RESPONSE'
  | 'VISION_OCR_CANCELLED'
  | 'NETWORK_CONNECTION_ERROR'
  | 'DOCUMENT_TOO_LARGE'
  | 'UNSUPPORTED_DOCUMENT_TYPE'
  | 'CORRUPT_IMAGE_FILE'
  | 'OCR_REQUEST_FAILED'

export interface ClassifiedOcrError {
  code: OcrErrorClassificationCode
  rawCode: string
  retryable: boolean
  autoRetryAllowed: boolean
  failureLayer: string
}

/**
 * Classifies an OCR failure accurately by origin without collapsing network/auth/quota/abort errors into VISION_OCR_TIMEOUT.
 */
export function classifyOcrError(err: any): ClassifiedOcrError {
  const rawCode = String(err?.code || '').trim()
  const rawMsg = String(err?.message || '').trim()
  const status = Number(err?.status || 0)
  const details = (err?.details && typeof err.details === 'object' ? err.details : {}) as Record<string, any>
  const failureLayer = String(details.failureLayer || details.timeoutLayer || '')
  const upstreamStatus = Number(details.providerHttpStatus ?? details.upstreamStatus ?? 0)
  const backendAttemptCount = Number(details.attemptNumber ?? details.diagnostics?.attemptNumber ?? 0)
  const backendMaxAttempts = Number(details.maxAttempts ?? details.diagnostics?.maxAttempts ?? 0)
  const backendRetryCount = Number(details.retryCount ?? details.diagnostics?.retryCount ?? 0)
  const backendAlreadyRetried =
    backendRetryCount > 0 ||
    (backendMaxAttempts > 0 && backendAttemptCount >= backendMaxAttempts)

  if (rawCode === 'VISION_OCR_CANCELLED' || err?.name === 'AbortError') {
    return {
      code: 'VISION_OCR_CANCELLED',
      rawCode: rawCode || 'VISION_OCR_CANCELLED',
      retryable: true,
      autoRetryAllowed: false,
      failureLayer: failureLayer || 'CLIENT_CANCELLED',
    }
  }

  if (rawCode === 'CLIENT_REQUEST_TIMEOUT') {
    return {
      code: 'CLIENT_REQUEST_TIMEOUT',
      rawCode,
      retryable: true,
      autoRetryAllowed: true,
      failureLayer: failureLayer || 'FRONTEND_CLIENT',
    }
  }

  if (rawCode === 'BACKEND_REQUEST_TIMEOUT' || (status === 504 && failureLayer === 'BACKEND_ROUTE')) {
    return {
      code: 'BACKEND_REQUEST_TIMEOUT',
      rawCode: rawCode || 'BACKEND_REQUEST_TIMEOUT',
      retryable: true,
      autoRetryAllowed: true,
      failureLayer: failureLayer || 'BACKEND_ROUTE',
    }
  }

  if (rawCode === 'VISION_OCR_TIMEOUT') {
    return {
      code: 'VISION_OCR_TIMEOUT',
      rawCode,
      retryable: typeof details.retryable === 'boolean' ? details.retryable : true,
      autoRetryAllowed: false,
      failureLayer: failureLayer || 'PROVIDER_HTTP',
    }
  }

  if (
    rawCode === 'VISION_OCR_PROVIDER_AUTH_ERROR' ||
    rawCode === 'VISION_OCR_CREDENTIALS_MISSING' ||
    details.authError === true ||
    upstreamStatus === 401 ||
    upstreamStatus === 403
  ) {
    return {
      code: 'VISION_OCR_PROVIDER_AUTH_ERROR',
      rawCode: rawCode || 'VISION_OCR_PROVIDER_AUTH_ERROR',
      retryable: false,
      autoRetryAllowed: false,
      failureLayer: failureLayer || 'PROVIDER_AUTH',
    }
  }

  if (
    rawCode === 'VISION_OCR_QUOTA_EXCEEDED' ||
    rawCode === 'VISION_OCR_INSUFFICIENT_CREDITS' ||
    status === 429 ||
    upstreamStatus === 429 ||
    upstreamStatus === 402 ||
    details.quotaExhausted === true
  ) {
    return {
      code: 'VISION_OCR_QUOTA_EXCEEDED',
      rawCode: rawCode || 'VISION_OCR_QUOTA_EXCEEDED',
      retryable: false,
      autoRetryAllowed: false,
      failureLayer: failureLayer || 'PROVIDER_QUOTA',
    }
  }

  if (
    rawCode === 'VISION_OCR_INVALID_RESPONSE' ||
    rawCode === 'VISION_OCR_INVALID_JSON' ||
    rawCode === 'VISION_OCR_TRUNCATED_RESPONSE' ||
    rawCode === 'VISION_OCR_SCHEMA_INVALID' ||
    rawCode === 'VISION_OCR_SCHEMA_MISMATCH'
  ) {
    return {
      code: 'VISION_OCR_INVALID_RESPONSE',
      rawCode,
      retryable: true,
      autoRetryAllowed: false,
      failureLayer: failureLayer || 'PROVIDER_RESPONSE_VALIDATION',
    }
  }

  if (
    rawCode === 'CORRUPT_IMAGE_FILE' ||
    rawCode === 'DOCUMENT_TOO_LARGE' ||
    rawCode === 'UNSUPPORTED_DOCUMENT_TYPE'
  ) {
    return {
      code: rawCode,
      rawCode,
      retryable: false,
      autoRetryAllowed: false,
      failureLayer: failureLayer || 'IMAGE_PREPROCESSING',
    }
  }

  if (
    rawCode === 'NETWORK_CONNECTION_ERROR' ||
    rawCode === 'NETWORK_ERROR' ||
    rawCode === 'OCR_NETWORK_ERROR' ||
    rawCode === 'OFFLINE_ACTION_BLOCKED' ||
    rawCode === 'PROXY_UPSTREAM_UNAVAILABLE' ||
    (rawCode === 'VISION_OCR_REQUEST_FAILED' &&
      (failureLayer === 'PROVIDER_NETWORK' ||
        failureLayer === 'PROVIDER_DNS' ||
        failureLayer === 'PROVIDER_CONNECTION_RESET')) ||
    err instanceof TypeError ||
    /^(failed to fetch|load failed|networkerror)/i.test(rawMsg)
  ) {
    const isBackendOwnedNetworkFailure =
      rawCode === 'VISION_OCR_REQUEST_FAILED' && (backendAlreadyRetried || Boolean(details.jobId))
    return {
      code: 'NETWORK_CONNECTION_ERROR',
      rawCode: rawCode || 'NETWORK_CONNECTION_ERROR',
      retryable: typeof details.retryable === 'boolean' ? details.retryable : true,
      autoRetryAllowed: !isBackendOwnedNetworkFailure,
      failureLayer: failureLayer || 'NETWORK_CONNECTION',
    }
  }

  if (rawCode.startsWith('VISION_OCR_') || status >= 500 || upstreamStatus >= 500) {
    return {
      code: 'VISION_OCR_PROVIDER_ERROR',
      rawCode: rawCode || 'VISION_OCR_PROVIDER_ERROR',
      retryable:
        typeof details.retryable === 'boolean'
          ? details.retryable
          : status >= 500 || upstreamStatus >= 500 || upstreamStatus === 408,
      autoRetryAllowed: false,
      failureLayer:
        failureLayer || (upstreamStatus >= 500 ? 'PROVIDER_UPSTREAM_5XX' : 'PROVIDER_HTTP'),
    }
  }

  return {
    code: 'OCR_REQUEST_FAILED',
    rawCode: rawCode || 'OCR_REQUEST_FAILED',
    retryable: true,
    autoRetryAllowed: false,
    failureLayer: failureLayer || 'UNKNOWN',
  }
}

export function parseRetryAfterSeconds(headerValue: string | null | undefined, bodyRetryAfter?: unknown): number | undefined {
  if (typeof bodyRetryAfter === 'number' && Number.isFinite(bodyRetryAfter) && bodyRetryAfter > 0) {
    return Math.ceil(bodyRetryAfter)
  }
  if (!headerValue) return undefined
  const trimmed = headerValue.trim()
  if (/^\d+$/.test(trimmed)) {
    const secs = Number.parseInt(trimmed, 10)
    return secs > 0 ? secs : 1
  }
  const parsedMs = Date.parse(trimmed)
  if (!Number.isNaN(parsedMs)) {
    const diffSec = Math.ceil((parsedMs - Date.now()) / 1000)
    return diffSec > 0 ? diffSec : 1
  }
  return undefined
}

const STORAGE_KEYS = {
  TOKEN: 'dfarm_admin_session_token',
  REFRESH_TOKEN: 'dfarm_admin_refresh_token',
  DAIRY_ID: 'dfarm_admin_tenant_id',
  USER: 'dfarm_admin_user_data',
  LEGACY_OFFLINE_QUEUE: 'dfarm_unified_collection_offline_queue_v1',
} as const

const SECURE_SESSION_STORAGE_KEY = 'dfarm_admin_sec_session_v1'
const WEB_KEYSTORE_DB = 'dfarm_admin_web_keystore_v1'
const LEGACY_ADMIN_IDB = 'dfarm_dairy_admin_db'
const DEVICE_INSTALLATION_ID_KEY = 'dfarm_admin_sec_device_id_v1'
const DEVICE_CREDENTIAL_KEY = 'dfarm_admin_sec_device_cred_v1'

export const DAIRY_ADMIN_AUTH_EXPIRED_EVENT = 'dfarm:dairy-admin-auth-expired'

export interface StoredAuthState {
  token: string | null
  refreshToken: string | null
  dairyId: string | null
  user: any
}

let memoryAuth: StoredAuthState = {
  token: null,
  refreshToken: null,
  dairyId: null,
  user: null,
}

let cachedAesKey: CryptoKey | null = null
let cachedKeystorePromise: Promise<IDBDatabase | null> | null = null
let pendingHydrationPromise: Promise<StoredAuthState> | null = null

function getSafeWebCrypto(): Crypto | null {
  if (typeof globalThis === 'undefined') return null
  const c = (globalThis as any).crypto as Crypto | undefined
  if (!c || !c.subtle || typeof c.getRandomValues !== 'function') return null
  return c
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]!)
  if (typeof btoa === 'function') return btoa(bin)
  const bufCtor = (globalThis as any).Buffer
  return bufCtor ? bufCtor.from(bytes).toString('base64') : bin
}

function base64ToBytes(encoded: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(encoded)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
    return out
  }
  const bufCtor = (globalThis as any).Buffer
  return bufCtor ? new Uint8Array(bufCtor.from(encoded, 'base64')) : new Uint8Array(0)
}

export function scrubLegacyLocalStorageAuth(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEYS.TOKEN)
      localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN)
      localStorage.removeItem(STORAGE_KEYS.DAIRY_ID)
      localStorage.removeItem(STORAGE_KEYS.USER)
      localStorage.removeItem(STORAGE_KEYS.LEGACY_OFFLINE_QUEUE)
    }
  } catch {
    // ignore storage access errors
  }
}

export function purgeLegacyDairyAdminIndexedDb(): void {
  try {
    if (typeof indexedDB !== 'undefined' && typeof indexedDB.deleteDatabase === 'function') {
      indexedDB.deleteDatabase(LEGACY_ADMIN_IDB)
    }
  } catch {
    // ignore restricted IndexedDB errors
  }
}

function readLegacyLocalStorageOnce(): StoredAuthState | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const token = localStorage.getItem(STORAGE_KEYS.TOKEN)
    const refreshToken = localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN)
    const dairyId = localStorage.getItem(STORAGE_KEYS.DAIRY_ID)
    const userStr = localStorage.getItem(STORAGE_KEYS.USER)
    if (!token && !refreshToken && !dairyId && !userStr) {
      return null
    }
    let user = null
    try {
      user = userStr ? JSON.parse(userStr) : null
    } catch {
      user = null
    }
    scrubLegacyLocalStorageAuth()
    return { token, refreshToken, dairyId, user }
  } catch {
    return null
  }
}

function openWebKeystore(): Promise<IDBDatabase | null> {
  if (cachedKeystorePromise) return cachedKeystorePromise
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  cachedKeystorePromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(WEB_KEYSTORE_DB, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('keys')) {
          db.createObjectStore('keys')
        }
        if (!db.objectStoreNames.contains('credentials')) {
          db.createObjectStore('credentials')
        }
      }
      req.onsuccess = () => {
        const db = req.result
        db.onclose = () => {
          cachedKeystorePromise = null
          cachedAesKey = null
        }
        resolve(db)
      }
      req.onerror = () => {
        cachedKeystorePromise = null
        resolve(null)
      }
    } catch {
      cachedKeystorePromise = null
      resolve(null)
    }
  })
  return cachedKeystorePromise
}

async function getSessionAesKey(): Promise<CryptoKey | null> {
  if (cachedAesKey) return cachedAesKey
  const webCrypto = getSafeWebCrypto()
  if (!webCrypto) return null

  const db = await openWebKeystore()
  if (db) {
    const existing = await new Promise<CryptoKey | null>((resolve) => {
      try {
        const tx = db.transaction('keys', 'readonly')
        const req = tx.objectStore('keys').get('session_aes_key')
        req.onsuccess = () => resolve((req.result as CryptoKey) ?? null)
        req.onerror = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
    if (existing) {
      cachedAesKey = existing
      return existing
    }
  }

  try {
    const generated = await webCrypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    )
    cachedAesKey = generated
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction('keys', 'readwrite')
          tx.objectStore('keys').put(generated, 'session_aes_key')
          tx.oncomplete = () => resolve()
          tx.onerror = () => resolve()
        } catch {
          resolve()
        }
      })
    }
    return generated
  } catch {
    return null
  }
}

async function persistEncryptedSessionState(state: StoredAuthState): Promise<void> {
  if (typeof sessionStorage === 'undefined') return
  const webCrypto = getSafeWebCrypto()
  const key = webCrypto ? await getSessionAesKey() : null
  if (!webCrypto || !key) {
    try {
      sessionStorage.removeItem(SECURE_SESSION_STORAGE_KEY)
    } catch {
      // ignore
    }
    return
  }
  try {
    const iv = webCrypto.getRandomValues(new Uint8Array(12))
    const encoded = new TextEncoder().encode(JSON.stringify(state))
    const cipherBuf = await webCrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded)
    sessionStorage.setItem(
      SECURE_SESSION_STORAGE_KEY,
      JSON.stringify({
        v: 1,
        iv: bytesToBase64(iv),
        ct: bytesToBase64(new Uint8Array(cipherBuf)),
      })
    )
  } catch {
    // Fail safely to JS memory only
  }
}

async function hydrateEncryptedSessionState(): Promise<StoredAuthState> {
  if (memoryAuth.token || memoryAuth.refreshToken || memoryAuth.user) {
    scrubLegacyLocalStorageAuth()
    return memoryAuth
  }

  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(SECURE_SESSION_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as { v?: number; iv?: string; ct?: string }
        const webCrypto = getSafeWebCrypto()
        const key = webCrypto ? await getSessionAesKey() : null
        if (parsed?.v === 1 && parsed.iv && parsed.ct && webCrypto && key) {
          const ivBytes = base64ToBytes(parsed.iv)
          const ctBytes = base64ToBytes(parsed.ct)
          const ivBuf = new Uint8Array(ivBytes.byteLength)
          ivBuf.set(ivBytes)
          const ctBuf = new Uint8Array(ctBytes.byteLength)
          ctBuf.set(ctBytes)
          const plainBuf = await webCrypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBuf }, key, ctBuf)
          const restored = JSON.parse(new TextDecoder().decode(plainBuf)) as StoredAuthState
          if (restored && typeof restored === 'object' && !memoryAuth.token) {
            memoryAuth = {
              token: restored.token ?? null,
              refreshToken: restored.refreshToken ?? null,
              dairyId: restored.dairyId ?? null,
              user: restored.user ?? null,
            }
          }
        } else {
          sessionStorage.removeItem(SECURE_SESSION_STORAGE_KEY)
        }
      }
    }
  } catch {
    try {
      sessionStorage.removeItem(SECURE_SESSION_STORAGE_KEY)
    } catch {
      // ignore
    }
  }

  if (!memoryAuth.token && !memoryAuth.user) {
    const legacy = readLegacyLocalStorageOnce()
    if (legacy) {
      memoryAuth = legacy
    }
  } else {
    scrubLegacyLocalStorageAuth()
  }

  return memoryAuth
}

export async function ensureAuthHydrated(): Promise<StoredAuthState> {
  if (memoryAuth.token || memoryAuth.refreshToken || memoryAuth.user) {
    scrubLegacyLocalStorageAuth()
    return memoryAuth
  }
  if (!pendingHydrationPromise) {
    pendingHydrationPromise = hydrateEncryptedSessionState().finally(() => {
      pendingHydrationPromise = null
    })
  }
  return pendingHydrationPromise
}

export async function getOrCreateWebDeviceInstallation(): Promise<{
  installationId: string
  deviceCredential: string
  deviceName: string
  deviceModel: string
  platform: string
  osVersion: string
}> {
  const randomHex = (byteCount: number) => {
    const c = getSafeWebCrypto()
    if (c) {
      const buf = c.getRandomValues(new Uint8Array(byteCount))
      return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('')
    }
    return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`.padEnd(byteCount * 2, '0').slice(0, byteCount * 2)
  }

  const webCrypto = getSafeWebCrypto()
  const key = webCrypto ? await getSessionAesKey() : null
  const db = await openWebKeystore()

  let installationId: string | null = null
  let deviceCredential: string | null = null

  if (db && webCrypto && key && db.objectStoreNames.contains('credentials')) {
    try {
      const record = await new Promise<{ iv?: string; ct?: string } | null>((resolve) => {
        const tx = db.transaction('credentials', 'readonly')
        const req = tx.objectStore('credentials').get(DEVICE_INSTALLATION_ID_KEY)
        req.onsuccess = () => resolve(req.result ?? null)
        req.onerror = () => resolve(null)
      })
      if (record?.iv && record?.ct) {
        const ivB = base64ToBytes(record.iv)
        const ctB = base64ToBytes(record.ct)
        const ivBuf = new Uint8Array(ivB.byteLength)
        ivBuf.set(ivB)
        const ctBuf = new Uint8Array(ctB.byteLength)
        ctBuf.set(ctB)
        const plain = await webCrypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBuf }, key, ctBuf)
        const parsed = JSON.parse(new TextDecoder().decode(plain))
        installationId = parsed?.[DEVICE_INSTALLATION_ID_KEY] || null
        deviceCredential = parsed?.[DEVICE_CREDENTIAL_KEY] || null
      }
    } catch {
      installationId = null
      deviceCredential = null
    }
  }

  if (!installationId || !deviceCredential) {
    installationId = `web-${randomHex(16)}`
    deviceCredential = `cred-${randomHex(24)}`
    if (db && webCrypto && key && db.objectStoreNames.contains('credentials')) {
      try {
        const iv = webCrypto.getRandomValues(new Uint8Array(12))
        const payload = new TextEncoder().encode(
          JSON.stringify({
            [DEVICE_INSTALLATION_ID_KEY]: installationId,
            [DEVICE_CREDENTIAL_KEY]: deviceCredential,
          })
        )
        const ct = await webCrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, payload)
        await new Promise<void>((resolve) => {
          const tx = db.transaction('credentials', 'readwrite')
          tx.objectStore('credentials').put(
            { iv: bytesToBase64(iv), ct: bytesToBase64(new Uint8Array(ct)) },
            DEVICE_INSTALLATION_ID_KEY
          )
          tx.oncomplete = () => resolve()
          tx.onerror = () => resolve()
        })
      } catch {
        // fallback to session memory
      }
    }
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'WebBrowser'
  return {
    installationId,
    deviceCredential,
    deviceName: ua.includes('Chrome') ? 'Chrome Web Browser' : ua.includes('Firefox') ? 'Firefox Web Browser' : 'Web Browser',
    deviceModel: 'DDFarm Web Portal',
    platform: 'web',
    osVersion: typeof navigator !== 'undefined' ? (navigator.platform || 'browser').slice(0, 48) : 'browser',
  }
}

export const getStoredAuth = (): StoredAuthState => {
  if (!memoryAuth.token && !memoryAuth.user) {
    const legacy = readLegacyLocalStorageOnce()
    if (legacy) {
      memoryAuth = legacy
    }
  } else {
    scrubLegacyLocalStorageAuth()
  }
  return { ...memoryAuth }
}

export const setStoredAuth = (token: string, dairyId: string, user: any, refreshToken?: string | null) => {
  const nextRefresh =
    typeof refreshToken === 'string' && refreshToken.trim()
      ? refreshToken.trim()
      : refreshToken === null
        ? null
        : memoryAuth.refreshToken

  memoryAuth = {
    token,
    refreshToken: nextRefresh,
    dairyId,
    user,
  }

  scrubLegacyLocalStorageAuth()
  void persistEncryptedSessionState(memoryAuth)
}

export const clearStoredAuth = () => {
  memoryAuth = {
    token: null,
    refreshToken: null,
    dairyId: null,
    user: null,
  }
  pendingHydrationPromise = null
  inFlightGetRequests.clear()
  scrubLegacyLocalStorageAuth()
  purgeLegacyDairyAdminIndexedDb()
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(SECURE_SESSION_STORAGE_KEY)
    }
  } catch {
    // ignore
  }
}

export function notifyAuthExpired() {
  clearStoredAuth()
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(DAIRY_ADMIN_AUTH_EXPIRED_EVENT))
  }
}

function generateRequestId(): string {
  const c = getSafeWebCrypto()
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID()
  }
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

// Request interceptor adding Tenant Scoping and Authorization
export const createHeaders = (customHeaders?: HeadersInit): HeadersInit => {
  const { token, dairyId } = getStoredAuth()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-Client-App': 'dfarm-dairy-admin',
    'X-Request-Id': generateRequestId(),
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }

  // Tenant Isolation: Canonical tenant scoping headers
  if (dairyId) {
    headers['X-Dairy-Id'] = dairyId
    headers['X-Dairy-Tenant-Id'] = dairyId
    headers['X-Organization-Id'] = dairyId
  }

  if (customHeaders) {
    Object.assign(headers, customHeaders)
  }

  return headers
}

/**
 * Resolves the canonical API base URL with safe normalization.
 * Handles trailing slashes, ensures /api/v1 prefix, and protects against silent localhost fallbacks.
 */
export const getApiBaseUrl = (): string => {
  const envUrl = ((import.meta as any).env?.VITE_API_BASE_URL || '').trim()
  const isStaging = ((import.meta as any).env?.VITE_APP_ENV || '').trim().toLowerCase() === 'staging'

  if (envUrl) {
    const sanitized = envUrl.replace(/\/+$/, '')
    const resolved = sanitized.endsWith('/api/v1') ? sanitized : `${sanitized}/api/v1`
    if (isStaging && /dfarm-backend\.onrender\.com/i.test(resolved)) {
      throw new Error('STAGING_ISOLATION_VIOLATION: Staging build must not target production backend URL.')
    }
    return resolved
  }

  // Local development fallback to default port 4000
  if (import.meta.env.DEV) {
    return 'http://localhost:4000/api/v1'
  }

  if (isStaging) {
    throw new Error('STAGING_ISOLATION_VIOLATION: Staging build requires explicit staging VITE_API_BASE_URL.')
  }

  // In production, fallback to production backend instead of relative URL on frontend host
  return 'https://dfarm-backend.onrender.com/api/v1'
}

const PUBLIC_AUTH_ENDPOINTS = new Set([
  '/auth/admin/otp/request',
  '/auth/admin/otp/verify',
  '/auth/dairy-admin/otp/request',
  '/auth/dairy-admin/otp/verify',
  '/auth/customer/request-otp',
  '/auth/customer/verify-otp',
  '/auth/unified/otp/request',
  '/auth/unified/otp/verify',
  '/auth/unified/context/select',
  '/auth/unified/devices/recovery/otp/request',
  '/auth/unified/devices/recovery/complete',
  '/auth/refresh-token',
  '/auth/logout',
])

let inFlightRefreshPromise: Promise<{ token: string | null; rejected: boolean }> | null = null

export async function refreshDairyAdminAccessToken(): Promise<{ token: string | null; rejected: boolean }> {
  if (inFlightRefreshPromise) return inFlightRefreshPromise

  inFlightRefreshPromise = (async () => {
    await ensureAuthHydrated()
    const { refreshToken, dairyId, user } = getStoredAuth()
    if (!refreshToken) {
      return { token: null, rejected: true }
    }

    try {
      const baseUrl = getApiBaseUrl()
      const res = await fetch(`${baseUrl}/auth/refresh-token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Client-App': 'dfarm-dairy-admin',
        },
        body: JSON.stringify({ refreshToken }),
      })

      if (res.status === 401 || res.status === 403) {
        notifyAuthExpired()
        return { token: null, rejected: true }
      }

      if (!res.ok) {
        return { token: null, rejected: false }
      }

      const data = await res.json()
      const nextToken: string | undefined = data?.token || data?.accessToken
      const nextRefreshToken: string = data?.refreshToken || refreshToken
      if (!nextToken) {
        return { token: null, rejected: false }
      }

      const updatedUser = user ? { ...user, sessionToken: nextToken } : user
      setStoredAuth(nextToken, dairyId || updatedUser?.dairyId || '', updatedUser, nextRefreshToken)
      return { token: nextToken, rejected: false }
    } catch {
      return { token: null, rejected: false }
    }
  })()

  try {
    return await inFlightRefreshPromise
  } finally {
    inFlightRefreshPromise = null
  }
}

export const authorizedFetch = async (
  endpoint: string,
  options: RequestInit & { _retriedAfterRefresh?: boolean } = {}
): Promise<Response> => {
  await ensureAuthHydrated()
  const baseUrl = getApiBaseUrl()
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`
  const endpointPath = cleanEndpoint.split('?')[0]
  if (
    typeof navigator !== 'undefined' &&
    navigator.onLine === false &&
    !PUBLIC_AUTH_ENDPOINTS.has(endpointPath)
  ) {
    throw new ApiError(
      'Network offline: sensitive dairy operations require an active backend connection.',
      'OFFLINE_ACTION_BLOCKED',
      503
    )
  }
  const url = `${baseUrl}${cleanEndpoint}`
  const { _retriedAfterRefresh = false, ...fetchOptions } = options
  const headers = createHeaders(fetchOptions.headers)

  let res: Response
  try {
    res = await fetch(url, {
      ...fetchOptions,
      headers,
    })
  } catch (err: any) {
    if (err?.name === 'AbortError' || err instanceof ApiError) {
      throw err
    }
    const rawMsg = String(err?.message || 'Failed to fetch')
    throw new ApiError(
      `Unable to reach the backend API (${baseUrl}${cleanEndpoint}): ${rawMsg}. Check your internet connection, confirm the backend server is awake/running, or verify image size and proxy/CORS settings.`,
      'NETWORK_ERROR',
      503,
      {
        targetUrl: url,
        endpoint: cleanEndpoint,
        originalError: rawMsg,
      }
    )
  }

  if (res.status === 401 && !_retriedAfterRefresh && !PUBLIC_AUTH_ENDPOINTS.has(endpointPath)) {
    const refreshResult = await refreshDairyAdminAccessToken()
    if (refreshResult.token) {
      return authorizedFetch(endpoint, {
        ...fetchOptions,
        _retriedAfterRefresh: true,
      })
    }
    if (refreshResult.rejected) {
      notifyAuthExpired()
    }
  }

  return res
}

const inFlightGetRequests = new Map<string, Promise<any>>()

export const apiRequest = async <T = any>(
  endpoint: string,
  options: RequestInit & { _retriedAfterRefresh?: boolean } = {}
): Promise<T> => {
  await ensureAuthHydrated()
  const method = String(options.method || 'GET').toUpperCase()
  const { token, dairyId } = getStoredAuth()
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`
  const dedupeKey = method === 'GET' && !options.signal
    ? `${method}:${cleanEndpoint}:${dairyId || ''}:${token ? token.slice(-12) : ''}`
    : null

  if (dedupeKey && inFlightGetRequests.has(dedupeKey)) {
    return inFlightGetRequests.get(dedupeKey) as Promise<T>
  }

  const exec = async (): Promise<T> => {
    const res = await authorizedFetch(endpoint, options)

    if (!res.ok) {
      let errMessage = `HTTP ${res.status}: ${res.statusText}`
      let errCode = res.status === 401 ? 'UNAUTHORIZED' : res.status === 429 ? 'RATE_LIMIT_EXCEEDED' : 'API_ERROR'
      let details: any
      let bodyRetryAfter: unknown
      try {
        const data = await res.json()
        errMessage =
          (typeof data.error === 'string' ? data.error : data.error?.message) ||
          data.message ||
          errMessage
        errCode = data.error?.code || data.errorCode || data.code || errCode
        details = data.error?.details ?? data.details
        bodyRetryAfter = details?.retryAfterSeconds ?? data.retryAfterSeconds
      } catch {
        // json parse failed
      }
      const retryAfterSeconds =
        res.status === 429
          ? parseRetryAfterSeconds(res.headers?.get?.('Retry-After'), bodyRetryAfter) ?? 15
          : undefined
      throw new ApiError(errMessage, errCode, res.status, details, retryAfterSeconds)
    }

    const data = await res.json()
    return data
  }

  if (!dedupeKey) {
    return exec()
  }

  const pending = exec().finally(() => {
    inFlightGetRequests.delete(dedupeKey)
  })
  inFlightGetRequests.set(dedupeKey, pending)
  return pending
}

export async function downloadAuthenticatedBlob(
  endpoint: string,
  filename: string,
  mode: 'open' | 'download' = 'open'
): Promise<void> {
  const res = await authorizedFetch(endpoint, { method: 'GET' })
  if (!res.ok) {
    let msg = `Download failed (HTTP ${res.status})`
    try {
      const data = await res.json()
      msg = data?.error?.message || data?.error || data?.message || msg
    } catch {}
    throw new ApiError(msg, 'DOWNLOAD_ERROR', res.status)
  }
  const blob = await res.blob()
  const blobUrl = URL.createObjectURL(blob)
  if (mode === 'open') {
    const win = window.open(blobUrl, '_blank', 'noopener')
    if (!win) {
      const a = document.createElement('a')
      a.href = blobUrl
      a.download = filename
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
    }
  } else {
    const a = document.createElement('a')
    a.href = blobUrl
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  }
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000)
}
