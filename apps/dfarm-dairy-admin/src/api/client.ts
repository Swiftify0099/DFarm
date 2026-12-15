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
}

export const DAIRY_ADMIN_AUTH_EXPIRED_EVENT = 'dfarm:dairy-admin-auth-expired'

export const getStoredAuth = () => {
  try {
    const token = localStorage.getItem(STORAGE_KEYS.TOKEN)
    const refreshToken = localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN)
    const dairyId = localStorage.getItem(STORAGE_KEYS.DAIRY_ID)
    const userStr = localStorage.getItem(STORAGE_KEYS.USER)
    const user = userStr ? JSON.parse(userStr) : null
    return { token, refreshToken, dairyId, user }
  } catch {
    return { token: null, refreshToken: null, dairyId: null, user: null }
  }
}

export const setStoredAuth = (token: string, dairyId: string, user: any, refreshToken?: string | null) => {
  localStorage.setItem(STORAGE_KEYS.TOKEN, token)
  if (typeof refreshToken === 'string' && refreshToken.trim()) {
    localStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, refreshToken.trim())
  } else if (refreshToken === null) {
    localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN)
  }
  localStorage.setItem(STORAGE_KEYS.DAIRY_ID, dairyId)
  localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user))
}

export const clearStoredAuth = () => {
  localStorage.removeItem(STORAGE_KEYS.TOKEN)
  localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN)
  localStorage.removeItem(STORAGE_KEYS.DAIRY_ID)
  localStorage.removeItem(STORAGE_KEYS.USER)
}

function notifyAuthExpired() {
  clearStoredAuth()
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(DAIRY_ADMIN_AUTH_EXPIRED_EVENT))
  }
}

// Request interceptor adding Tenant Scoping and Authorization
export const createHeaders = (customHeaders?: HeadersInit): HeadersInit => {
  const { token, dairyId } = getStoredAuth()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }

  // Tenant Isolation: Canonical tenant scoping header
  if (dairyId) {
    headers['X-Dairy-Id'] = dairyId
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

  if (envUrl) {
    const sanitized = envUrl.replace(/\/+$/, '')
    return sanitized.endsWith('/api/v1') ? sanitized : `${sanitized}/api/v1`
  }

  // Local development fallback to default port 4000
  if (import.meta.env.DEV) {
    return 'http://localhost:4000/api/v1'
  }

  // In production, fallback to production backend instead of relative URL on frontend host
  return 'https://dfarm-backend.onrender.com/api/v1'
}

const PUBLIC_AUTH_ENDPOINTS = new Set([
  '/auth/admin/otp/request',
  '/auth/admin/otp/verify',
  '/auth/refresh-token',
  '/auth/logout',
])

let inFlightRefreshPromise: Promise<{ token: string | null; rejected: boolean }> | null = null

export async function refreshDairyAdminAccessToken(): Promise<{ token: string | null; rejected: boolean }> {
  if (inFlightRefreshPromise) return inFlightRefreshPromise

  inFlightRefreshPromise = (async () => {
    const { refreshToken, dairyId, user } = getStoredAuth()
    if (!refreshToken) {
      return { token: null, rejected: true }
    }

    try {
      const baseUrl = getApiBaseUrl()
      const res = await fetch(`${baseUrl}/auth/refresh-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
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
  const baseUrl = getApiBaseUrl()
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`
  const endpointPath = cleanEndpoint.split('?')[0]
  const url = `${baseUrl}${cleanEndpoint}`
  const { _retriedAfterRefresh = false, ...fetchOptions } = options
  const headers = createHeaders(fetchOptions.headers)

  const res = await fetch(url, {
    ...fetchOptions,
    headers,
  })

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
