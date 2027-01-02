// DFarm Collection App — Real API Client & Tenant Headers
// Strictly scopes all network operations to authenticated dairy tenant

import type {
  OperatorSession,
  ActiveCollectionSession,
  CustomerIdentity,
  CustomerLedgerEntry,
  CustomerLedgerSummary,
  CollectionTransaction,
  DairyDebitCardSession,
  DairyEntitlementStatusDTO,
  DairyMilkSaleDTO,
  DairySalesRateConfigDTO,
  FeedProductOption,
  FeedSaleReceipt,
  MeasurementProvenanceDTO,
  MilkCategory,
  ProvisionalCustomerLocalRecord,
  ServerTimeContext,
  ShiftType,
  SnfFormulaConfigDTO,
  RateChartCacheItem,
  RateCalculationResult,
} from '@/types'
import {
  DEFAULT_DAIRY_TIMEZONE,
  DEFAULT_DAIRY_MEASUREMENT_CONFIG,
  calculateAuthoritativeMilkPrice,
  evaluateRateChartEligibility,
  formatDateInTimeZone,
  getShiftScheduleContext,
  normalizeRfidUid,
  resolveRateChartAxesMode,
  validateChartAxesAgainstMeasurementConfig,
  type BulkCollectionSyncRequestDTO,
  type BulkCollectionSyncResponseDTO,
  type CustomerParticipationSummaryDTO,
  type DairyMeasurementConfigDTO,
} from '@dfarm/shared-types'
import { localDB, LocalCollectionDB } from '@/services/local-storage'
import { biometricKeystore } from '@/services/biometric-keystore'
import { roundHalfUp } from '@/utils/rounding'
import { generateStationLoginProof, stationCredentialStore } from '@/services/device-crypto'

const STORAGE_KEYS = {
  TOKEN: 'dfarm_collection_token',
  DAIRY_ID: 'dfarm_collection_dairy_id',
  OPERATOR: 'dfarm_collection_operator',
}

/**
 * Non-authoritative client-side JWT payload inspection to verify presence of deviceId claim.
 * Backend remains the sole cryptographic verifier of all tokens.
 */
export function decodeJwtClaimsUnsafe(
  token: string | null | undefined
): { deviceId?: string; organizationId?: string; exp?: number } | null {
  try {
    if (!token || typeof token !== 'string') return null
    const clean = token.startsWith('Bearer ') ? token.slice(7).trim() : token.trim()
    const parts = clean.split('.')
    if (parts.length !== 3 || !parts[1]) return null
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
    const parsed = JSON.parse(atob(padded))
    if (!parsed || typeof parsed !== 'object') return null
    return {
      deviceId: typeof parsed.deviceId === 'string' ? parsed.deviceId : undefined,
      organizationId: typeof parsed.organizationId === 'string' ? parsed.organizationId : undefined,
      exp: typeof parsed.exp === 'number' ? parsed.exp : undefined,
    }
  } catch {
    return null
  }
}

export const SYNTHETIC_FALLBACK_CENTER_ID = '00000000-0000-0000-0000-000000000002'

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

  // Local development fallback to Vite dev server proxy '/api/v1'
  if (import.meta.env.DEV) {
    return '/api/v1'
  }

  // In production, fallback to production backend instead of relative URL on frontend host
  return 'https://dfarm-backend.onrender.com/api/v1'
}

export const getStoredOperatorAuth = (): {
  token: string | null
  dairyId: string | null
  centerId: string | null
  centerCode: string | null
  deviceId: string | null
  refreshToken: string | null
  operator: OperatorSession | null
  isAuthenticated: boolean
  dairyCode: string | null
  operatorRole: string | null
} => {
  try {
    const token = localStorage.getItem(STORAGE_KEYS.TOKEN)
    const dairyId = localStorage.getItem(STORAGE_KEYS.DAIRY_ID)
    const operatorStr = localStorage.getItem(STORAGE_KEYS.OPERATOR)
    const operator = operatorStr ? JSON.parse(operatorStr) : null
    const jwtClaims = decodeJwtClaimsUnsafe(token)
    const deviceId = operator?.deviceId || jwtClaims?.deviceId || null
    const refreshToken = operator?.refreshToken || null
    return {
      token,
      dairyId,
      centerId: operator?.centerId || null,
      centerCode: operator?.centerCode || null,
      deviceId,
      refreshToken,
      operator: operator && deviceId && !operator.deviceId ? { ...operator, deviceId } : operator,
      isAuthenticated: !!token && (!!operator || !!dairyId),
      dairyCode: operator?.dairyCode || null,
      operatorRole: operator?.role || operator?.operatorRole || null,
    }
  } catch {
    return {
      token: null,
      dairyId: null,
      centerId: null,
      centerCode: null,
      deviceId: null,
      refreshToken: null,
      operator: null,
      isAuthenticated: false,
      dairyCode: null,
      operatorRole: null,
    }
  }
}

export const setStoredOperatorAuth = (
  tokenOrObj: string | any,
  dairyIdParam?: string,
  operatorParam?: any
) => {
  if (typeof tokenOrObj === 'object' && tokenOrObj !== null) {
    const obj = tokenOrObj
    localStorage.setItem(STORAGE_KEYS.TOKEN, obj.token || '')
    localStorage.setItem(STORAGE_KEYS.DAIRY_ID, obj.dairyId || '')
    const op = obj.operator || {
      id: obj.operatorId || '',
      fullName: obj.operatorName || 'Operator',
      role: obj.operatorRole || 'OPERATOR',
      dairyId: obj.dairyId,
      dairyName: obj.dairyName,
      dairyCode: obj.dairyCode,
      centerId: obj.centerId,
      centerCode: obj.centerCode,
      deviceId: obj.deviceId,
      refreshToken: obj.refreshToken,
    }
    localStorage.setItem(STORAGE_KEYS.OPERATOR, JSON.stringify(op))
  } else {
    localStorage.setItem(STORAGE_KEYS.TOKEN, tokenOrObj || '')
    if (dairyIdParam) localStorage.setItem(STORAGE_KEYS.DAIRY_ID, dairyIdParam)
    if (operatorParam) localStorage.setItem(STORAGE_KEYS.OPERATOR, JSON.stringify(operatorParam))
  }
}

export const COLLECTION_AUTH_EXPIRED_EVENT = 'dfarm:collection-auth-expired'

export const clearStoredOperatorAuth = () => {
  localStorage.removeItem(STORAGE_KEYS.TOKEN)
  localStorage.removeItem(STORAGE_KEYS.DAIRY_ID)
  localStorage.removeItem(STORAGE_KEYS.OPERATOR)
}

function notifyCollectionAuthExpired() {
  clearStoredOperatorAuth()
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(COLLECTION_AUTH_EXPIRED_EVENT))
    window.dispatchEvent(new Event('dfarm:operator-auth-changed'))
  }
}

const PUBLIC_COLLECTION_AUTH_ENDPOINTS = new Set([
  '/auth/device/challenge',
  '/auth/operator/otp/request',
  '/auth/operator/otp/verify',
  '/auth/refresh-token',
  '/auth/logout',
  '/auth/health',
])

let inFlightTokenRefresh: Promise<{ token: string | null; rejected: boolean }> | null = null

async function refreshAccessTokenOnce(): Promise<{ token: string | null; rejected: boolean }> {
  if (inFlightTokenRefresh) return inFlightTokenRefresh

  inFlightTokenRefresh = (async () => {
    const { refreshToken, dairyId, deviceId, operator } = getStoredOperatorAuth()
    if (!refreshToken) {
      return { token: null, rejected: true }
    }

    try {
      const baseUrl = getApiBaseUrl()
      const res = await fetch(`${baseUrl}/auth/refresh-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      })

      if (res.status === 401 || res.status === 403) {
        return { token: null, rejected: true }
      }

      if (!res.ok) {
        return { token: null, rejected: false }
      }

      const data = await res.json()
      const nextToken: string | undefined = data?.token || data?.accessToken
      const nextRefreshToken: string | undefined = data?.refreshToken || refreshToken
      if (!nextToken) {
        return { token: null, rejected: false }
      }

      const nextClaims = decodeJwtClaimsUnsafe(nextToken)
      if (!nextClaims?.deviceId || (deviceId && nextClaims.deviceId !== deviceId)) {
        return { token: null, rejected: true }
      }

      const updatedOperator: OperatorSession | null = operator
        ? {
            ...operator,
            deviceId: nextClaims.deviceId,
            sessionToken: nextToken,
            refreshToken: nextRefreshToken,
          }
        : null

      setStoredOperatorAuth(nextToken, dairyId || undefined, updatedOperator)
      return { token: nextToken, rejected: false }
    } catch {
      // Network error (offline terminal) — preserve local session for offline operation
      return { token: null, rejected: false }
    }
  })()

  try {
    return await inFlightTokenRefresh
  } finally {
    inFlightTokenRefresh = null
  }
}

const inFlightGetRequests = new Map<string, Promise<any>>()
const inFlightRateSyncRequests = new Map<string, Promise<RateChartCacheItem[] | null>>()

type NetworkResultReporter = (statusCode: number, errorCode?: string | null) => void
let networkResultReporter: NetworkResultReporter | null = null

export function registerNetworkResultReporter(reporter: NetworkResultReporter | null): void {
  networkResultReporter = reporter
}

const NON_TRANSIENT_UPSTREAM_CODES = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ECONNREFUSED',
])

function isTransientGatewayStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504
}

function isNonTransientUpstreamError(
  resolvedCode?: string | null,
  upstreamCode?: string | null,
  message?: string | null
): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return true
  }
  const cleanCode = String(resolvedCode || '').trim().toUpperCase()
  const cleanUpstream = String(upstreamCode || '').trim().toUpperCase()
  if (cleanCode === 'UPSTREAM_DNS_UNAVAILABLE' || NON_TRANSIENT_UPSTREAM_CODES.has(cleanUpstream)) {
    return true
  }
  if (
    message &&
    /\b(ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ECONNREFUSED)\b/i.test(message)
  ) {
    return true
  }
  return false
}

function isRetryableNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false
  if (!err || typeof err !== 'object') return false
  const name = (err as { name?: string }).name
  return name === 'TypeError'
}

async function waitTransientRetryBackoff(): Promise<void> {
  const delayMs = import.meta.env?.MODE === 'test' ? 10 : 750
  await new Promise((resolve) => setTimeout(resolve, delayMs))
}

function notifyNetworkObserver(endpointPath: string, statusCode: number, errorCode?: string | null): void {
  const reporter =
    networkResultReporter ||
    (typeof globalThis !== 'undefined'
      ? ((globalThis as any).__dfarmNetworkResultReporter as NetworkResultReporter | undefined)
      : undefined)
  if (!reporter) return
  if (endpointPath.startsWith('/health')) return
  if (statusCode === 0 || statusCode >= 500 || (statusCode === 403 && errorCode === 'DEVICE_BLOCKED')) {
    try {
      reporter(statusCode, errorCode)
    } catch {
      // Non-fatal observer error
    }
  }
}

async function executeApiRequest<T = any>(
  endpoint: string,
  options: RequestInit & { timeoutMs?: number; _retriedAfterRefresh?: boolean; _retriedTransient?: boolean } = {}
): Promise<T> {
  const { token, dairyId, centerId } = getStoredOperatorAuth()
  const {
    timeoutMs = 30000,
    _retriedAfterRefresh = false,
    _retriedTransient = false,
    ...fetchOptions
  } = options
  const method = String(fetchOptions.method || 'GET').toUpperCase()
  const canRetryTransient = method === 'GET' && !fetchOptions.signal && !_retriedTransient

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Request-Id': crypto.randomUUID(),
    ...(fetchOptions.headers as Record<string, string>),
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }
  if (dairyId) {
    headers['X-Dairy-Id'] = dairyId
    headers['X-Dairy-Tenant-Id'] = dairyId
    headers['X-Organization-Id'] = dairyId
  }
  if (centerId) {
    headers['X-Center-Id'] = centerId
  }

  const baseUrl = getApiBaseUrl()
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`
  const cleanEndpointPath = cleanEndpoint.split('?')[0]
  const url = `${baseUrl}${cleanEndpoint}`

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const externalSignal = fetchOptions.signal
  let timedOut = false
  let cleanupExternalAbort: (() => void) | null = null

  if (controller && externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason)
    } else {
      const onExternalAbort = () => controller.abort(externalSignal.reason)
      externalSignal.addEventListener('abort', onExternalAbort, { once: true })
      cleanupExternalAbort = () => externalSignal.removeEventListener('abort', onExternalAbort)
    }
  }

  const timer = controller && timeoutMs > 0
    ? setTimeout(() => {
        timedOut = true
        controller.abort()
      }, timeoutMs)
    : null

  let response: Response
  try {
    response = await fetch(url, {
      ...fetchOptions,
      headers,
      signal: controller ? controller.signal : externalSignal,
    })
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      if (externalSignal?.aborted && !timedOut) {
        throw err
      }
      const timeoutErr: any = new Error(`Request to ${cleanEndpoint} timed out after ${timeoutMs}ms`)
      timeoutErr.statusCode = 408
      timeoutErr.status = 408
      timeoutErr.code = 'REQUEST_TIMEOUT'
      throw timeoutErr
    }
    if (canRetryTransient && isRetryableNetworkError(err)) {
      await waitTransientRetryBackoff()
      return executeApiRequest<T>(endpoint, {
        ...options,
        _retriedTransient: true,
      })
    }
    notifyNetworkObserver(cleanEndpointPath, 0, 'NETWORK_ERROR')
    throw err
  } finally {
    if (timer) clearTimeout(timer)
    if (cleanupExternalAbort) cleanupExternalAbort()
  }

  if (response.status === 401 && !_retriedAfterRefresh && !PUBLIC_COLLECTION_AUTH_ENDPOINTS.has(cleanEndpointPath)) {
    const refreshResult = await refreshAccessTokenOnce()
    if (refreshResult.token) {
      return executeApiRequest<T>(endpoint, {
        ...options,
        _retriedAfterRefresh: true,
      })
    }
    if (refreshResult.rejected) {
      notifyCollectionAuthExpired()
    }
  }

  if (!response.ok) {
    let errMessage = `HTTP ${response.status} ${response.statusText}`
    let errJson: any = null
    try {
      errJson = await response.json()
      errMessage =
        errJson.error?.message ||
        errJson.message ||
        (typeof errJson.error === 'string' ? errJson.error : errJson.error ? JSON.stringify(errJson.error) : errMessage)
    } catch {
      // Use status text
    }

    const resolvedCode = errJson?.code || errJson?.errorCode || errJson?.error?.code
    const upstreamCode = errJson?.upstreamCode || errJson?.error?.upstreamCode
    if (
      canRetryTransient &&
      isTransientGatewayStatus(response.status) &&
      !isNonTransientUpstreamError(resolvedCode, upstreamCode, errMessage)
    ) {
      await waitTransientRetryBackoff()
      return executeApiRequest<T>(endpoint, {
        ...options,
        _retriedTransient: true,
      })
    }

    notifyNetworkObserver(cleanEndpointPath, response.status, resolvedCode)

    const err: any = new Error(errMessage)
    err.statusCode = response.status
    err.status = response.status
    err.retryAfter = response.headers?.get('Retry-After') || null
    if (resolvedCode) err.code = resolvedCode
    if (upstreamCode) err.upstreamCode = upstreamCode
    if (errJson?.errorCode || errJson?.error?.code) {
      err.errorCode = errJson?.errorCode || errJson?.error?.code
    }
    const resolvedDetails = errJson?.details || errJson?.error?.details
    if (resolvedDetails) {
      err.details = resolvedDetails
    }
    throw err
  }

  const data = await response.json()
  return data
}

async function apiRequest<T = any>(
  endpoint: string,
  options: RequestInit & { timeoutMs?: number; _retriedAfterRefresh?: boolean } = {}
): Promise<T> {
  const method = String(options.method || 'GET').toUpperCase()
  const { token, dairyId, centerId } = getStoredOperatorAuth()
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`
  const dedupeKey =
    method === 'GET' && !options.signal && !options._retriedAfterRefresh
      ? `${method}:${cleanEndpoint}:${dairyId || ''}:${centerId || ''}:${token || ''}`
      : null

  if (dedupeKey && inFlightGetRequests.has(dedupeKey)) {
    return inFlightGetRequests.get(dedupeKey) as Promise<T>
  }

  const pending = executeApiRequest<T>(endpoint, options)
  if (!dedupeKey) {
    return pending
  }

  const tracked = pending.finally(() => {
    inFlightGetRequests.delete(dedupeKey)
  })
  inFlightGetRequests.set(dedupeKey, tracked)
  return tracked
}

// ============================================================================
// 1. Operator Auth, Server Clock & AMC Entitlement API
// ============================================================================
export const authApi = {
  requestOtp: async (mobileNumber: string): Promise<{ success: boolean; message: string; previewOtp?: string }> => {
    return apiRequest('/auth/operator/otp/request', {
      method: 'POST',
      body: JSON.stringify({ mobileNumber }),
    })
  },

  verifyOtp: async (mobileNumber: string, otp: string): Promise<OperatorSession> => {
    if (!stationCredentialStore.hasCredentials()) {
      const err: any = new Error(
        'Station credentials are not commissioned on this terminal. Complete authorized station setup before logging in.'
      )
      err.code = 'STATION_CREDENTIALS_MISSING'
      err.statusCode = 401
      throw err
    }

    const baseUrl = getApiBaseUrl()
    let proofParams: { deviceIdentifier: string; challenge: string; deviceProof: string } | null
    try {
      proofParams = await generateStationLoginProof(baseUrl, { mobileNumber })
    } catch (err: any) {
      const challengeErr: any = new Error(
        err?.message || 'Station challenge or cryptographic proof generation failed. Verify station authorization.'
      )
      challengeErr.code = err?.code || 'STATION_CHALLENGE_FAILED'
      challengeErr.statusCode = err?.statusCode || 401
      throw challengeErr
    }

    if (!proofParams) {
      const err: any = new Error(
        'Station credentials are missing. Complete authorized station provisioning before logging in.'
      )
      err.code = 'STATION_CREDENTIALS_MISSING'
      err.statusCode = 401
      throw err
    }

    const res = await apiRequest<{
      success: boolean
      token: string
      refreshToken?: string
      timezone?: string
      amcEntitlement?: DairyEntitlementStatusDTO | null
      operator: {
        id: string
        fullName: string
        mobileNumber: string
        role: string
        permissions?: string[]
        dairyId: string
        dairyName?: string
        dairyCode?: string
        centerId: string
        centerName?: string
        centerCode?: string
        deviceId?: string
      }
    }>('/auth/operator/otp/verify', {
      method: 'POST',
      headers: {
        'X-Client-App': 'dfarm-collection-app',
      },
      body: JSON.stringify({
        mobileNumber,
        otp,
        deviceIdentifier: proofParams.deviceIdentifier,
        challenge: proofParams.challenge,
        deviceProof: proofParams.deviceProof,
        requireDeviceAuth: true,
      }),
    })

    const jwtClaims = decodeJwtClaimsUnsafe(res.token)
    const verifiedDeviceId = res.operator?.deviceId || jwtClaims?.deviceId || null
    if (!verifiedDeviceId || !jwtClaims?.deviceId) {
      clearStoredOperatorAuth()
      const err: any = new Error(
        'Server did not return a station-bound session token (missing verified deviceId). Collection terminal access denied.'
      )
      err.code = 'OFFLINE_DEVICE_AUTH_REQUIRED'
      err.statusCode = 401
      throw err
    }

    const op: OperatorSession = {
      id: res.operator.id,
      mobileNumber: res.operator.mobileNumber,
      fullName: res.operator.fullName,
      dairyId: res.operator.dairyId,
      centerId: res.operator.centerId,
      dairyName: res.operator.dairyName || 'DFarm Dairy Cooperative',
      dairyCode: res.operator.dairyCode || 'DFARM-01',
      centerName: res.operator.centerName || undefined,
      centerCode: res.operator.centerCode || undefined,
      timezone: res.timezone || DEFAULT_DAIRY_TIMEZONE,
      role: (res.operator.role as any) || 'COLLECTION_OPERATOR',
      permissions: Array.isArray(res.operator.permissions) ? res.operator.permissions : undefined,
      amcEntitlement: res.amcEntitlement || null,
      sessionToken: res.token,
      refreshToken: res.refreshToken,
      deviceId: verifiedDeviceId,
    }

    setStoredOperatorAuth(res.token, res.operator.dairyId, op)
    return op
  },
}

export const timeApi = {
  getServerTime: async (organizationId?: string, centerId?: string): Promise<ServerTimeContext> => {
    const { dairyId, centerId: storedCenter } = getStoredOperatorAuth()
    const params = new URLSearchParams()
    if (organizationId || dairyId) params.set('organizationId', (organizationId || dairyId)!)
    if (centerId || storedCenter) params.set('centerId', (centerId || storedCenter)!)
    const qs = params.toString() ? `?${params.toString()}` : ''
    const res = await apiRequest<{
      success: boolean
      data?: Partial<ServerTimeContext>
      serverTime?: string
      timezone?: string
      businessDate?: string
      shift?: ShiftType | null
      isCollectionOpen?: boolean
      morningShiftStartHour?: number
      morningShiftEndHour?: number
      eveningShiftStartHour?: number
      eveningShiftEndHour?: number
      nextShift?: ShiftType
      nextShiftStartHour?: number
      nextWindowLabel?: string
      nextWindowStartIso?: string
      formattedTime12h?: string
    }>(`/auth/server-time${qs}`)
    const payload = res.data || res
    const tz = payload.timezone || DEFAULT_DAIRY_TIMEZONE
    const fallbackCtx = getShiftScheduleContext(
      payload.serverTime || new Date(),
      tz,
      {
        morningStartHour: payload.morningShiftStartHour,
        morningEndHour: payload.morningShiftEndHour,
        eveningStartHour: payload.eveningShiftStartHour,
        eveningEndHour: payload.eveningShiftEndHour,
      }
    )
    const resolvedShift =
      payload.shift === 'MORNING' || payload.shift === 'EVENING'
        ? payload.shift
        : payload.shift === null
        ? null
        : fallbackCtx.shift
    return {
      serverTime: payload.serverTime || new Date().toISOString(),
      timezone: tz,
      businessDate: payload.businessDate || fallbackCtx.businessDate,
      shift: resolvedShift,
      isCollectionOpen: payload.isCollectionOpen ?? Boolean(resolvedShift),
      morningShiftStartHour: payload.morningShiftStartHour ?? fallbackCtx.morningStartHour,
      morningShiftEndHour: payload.morningShiftEndHour ?? fallbackCtx.morningEndHour,
      eveningShiftStartHour: payload.eveningShiftStartHour ?? fallbackCtx.eveningStartHour,
      eveningShiftEndHour: payload.eveningShiftEndHour ?? fallbackCtx.eveningEndHour,
      nextShift: payload.nextShift || fallbackCtx.nextShift,
      nextShiftStartHour: payload.nextShiftStartHour ?? fallbackCtx.nextShiftStartHour,
      nextWindowLabel: payload.nextWindowLabel || fallbackCtx.nextWindowLabel,
      nextWindowStartIso: payload.nextWindowStartIso || fallbackCtx.nextWindowStartIso,
      formattedTime12h: payload.formattedTime12h,
    }
  },
}

export const amcApi = {
  getEntitlement: async (organizationId?: string): Promise<DairyEntitlementStatusDTO | null> => {
    const { dairyId } = getStoredOperatorAuth()
    const targetOrg = organizationId || dairyId
    if (!targetOrg) return null
    const res = await apiRequest<{ success: boolean; data: DairyEntitlementStatusDTO }>(
      `/dairies/${encodeURIComponent(targetOrg)}/entitlement`
    )
    return res.data || null
  },
}

export type RfidLookupDetailedResult =
  | { kind: 'FARMER'; reason: 'MATCHED_FARMER'; customer: CustomerIdentity }
  | { kind: 'DAIRY_DEBIT'; reason: 'MATCHED_DAIRY_DEBIT'; card: DairyDebitCardSession }
  | { kind: 'ERROR'; reason: string; message: string; isNetworkOrServer?: boolean }

function mapServerCustomerRow(c: any, fallbackOrgId?: string | null, fallbackCenterId?: string | null): CustomerIdentity {
  const regStatus = (c.registrationStatus || c.registration_status || 'APPROVED') as any
  let mappedStatus: CustomerIdentity['status'] = 'ACTIVE'
  if (c.status === 'SUSPENDED') mappedStatus = 'SUSPENDED'
  else if (c.status === 'INACTIVE' || c.status === 'DRAFT' || c.status === 'SOFT_DELETED') mappedStatus = 'INACTIVE'

  return {
    id: c.id,
    customerCode: c.farmerCode || c.customerCode || '',
    farmerCode: c.farmerCode,
    fullName: c.fullName,
    mobileNumber: c.mobileNumber || '',
    village: c.village || '',
    preferredCategory: (c.permittedCategories?.[0] as MilkCategory) || 'COW',
    permittedCategories: c.permittedCategories || ['COW'],
    dairyId: c.organizationId || fallbackOrgId || undefined,
    centerId: c.centerId || fallbackCenterId || undefined,
    status: mappedStatus,
    registrationStatus: regStatus,
    updatedAt: c.updatedAt,
    balanceDue: Number(c.balanceDue || 0),
    rfidCardUid: c.rfidCardUid,
    biometric: {
      templateVersion: 'v1.0',
      qualityScore: c.qualityScore || 95.0,
      modelVersion: 'YuNet-v1.0 + SFace-INT8-v1.0',
      consentVerified: true,
    },
    lastDelivery: c.lastDelivery,
  }
}

// ============================================================================
// 2. Customer Directory & Lookup API (Dairy & Center Scoped)
// ============================================================================
export const customersApi = {
  list: async (params: { search?: string; category?: MilkCategory; limit?: number; offset?: number; organizationId?: string; centerId?: string } = {}): Promise<CustomerIdentity[]> => {
    const { dairyId, centerId: storedCenterId } = getStoredOperatorAuth()
    const targetOrgId = params.organizationId || dairyId
    const targetCenterId = params.centerId || storedCenterId
    const searchParams = new URLSearchParams()
    if (params.search) searchParams.append('search', params.search)
    if (params.category) searchParams.append('category', params.category)
    if (params.limit) searchParams.append('limit', String(params.limit))
    if (params.offset !== undefined) searchParams.append('offset', String(params.offset))
    if (targetOrgId) searchParams.append('organizationId', targetOrgId)
    if (targetCenterId) searchParams.append('centerId', targetCenterId)

    const queryString = searchParams.toString()
    const endpoint = `/customers${queryString ? `?${queryString}` : ''}`
    const res = await apiRequest<{ success: boolean; data: any[] }>(endpoint)

    return (res.data || [])
      .map((c: any) => mapServerCustomerRow(c, targetOrgId, targetCenterId))
      .filter((c) => c.status === 'ACTIVE' && (!c.registrationStatus || c.registrationStatus === 'APPROVED'))
  },

  /**
   * Downloads EVERY page of the authoritative dairy/center customer directory + tombstones.
   * NEVER marks a partial download as a complete directory snapshot.
   */
  syncFullDirectory: async (dairyId: string, centerId?: string): Promise<{
    customers: CustomerIdentity[]
    tombstones: Array<{ customerId: string; reason: string; updatedAt: string }>
    serverVersion: string
    isComplete: boolean
  }> => {
    const pageLimit = 250
    let offset = 0
    let hasMore = true
    let totalServerCount = 0
    let serverVersion = new Date().toISOString()
    const allCustomers: CustomerIdentity[] = []
    const allTombstones: Array<{ customerId: string; reason: string; updatedAt: string }> = []

    const metaBefore = await localDB.getDirectorySyncMeta(dairyId, centerId || null)

    try {
      while (hasMore) {
        const sp = new URLSearchParams()
        sp.set('organizationId', dairyId)
        if (centerId) sp.set('centerId', centerId)
        sp.set('limit', String(pageLimit))
        sp.set('offset', String(offset))

        const page = await apiRequest<{
          success: boolean
          organizationId: string
          centerId: string | null
          serverVersion: string
          total: number
          limit: number
          offset: number
          hasMore: boolean
          nextOffset: number | null
          customers: any[]
          tombstones?: Array<{ customerId: string; reason: string; updatedAt: string }>
        }>(`/customers/directory-sync?${sp.toString()}`)

        if (page.organizationId && page.organizationId.toLowerCase() !== dairyId.toLowerCase()) {
          throw new Error('Cross-dairy directory response rejected')
        }
        if (centerId && page.centerId && page.centerId.toLowerCase() !== centerId.toLowerCase()) {
          throw new Error('Cross-center directory response rejected')
        }

        totalServerCount = Number(page.total || 0)
        serverVersion = page.serverVersion || serverVersion
        if (Array.isArray(page.tombstones) && page.tombstones.length > 0) {
          allTombstones.push(...page.tombstones)
        }

        const mappedPage = (page.customers || [])
          .map((c: any) => mapServerCustomerRow(c, dairyId, centerId))
          .filter((c) => c.status === 'ACTIVE' && (!c.registrationStatus || c.registrationStatus === 'APPROVED'))

        allCustomers.push(...mappedPage)
        hasMore = Boolean(page.hasMore && page.nextOffset !== null && page.nextOffset > offset)
        offset = page.nextOffset ?? offset + pageLimit
      }

      const nowIso = new Date().toISOString()
      await localDB.replaceDirectorySnapshot({
        dairyId,
        centerId: centerId || null,
        customers: allCustomers,
        tombstones: allTombstones,
        meta: {
          key: `dir_${dairyId}_${centerId || 'ORG'}`,
          dairyId,
          centerId: centerId || null,
          lastFullSyncAt: nowIso,
          lastDeltaSyncAt: nowIso,
          lastVerifiedAt: nowIso,
          serverVersion,
          totalServerCount,
          cachedCount: allCustomers.length,
          isCompleteSnapshot: true,
          incompleteReason: null,
          updatedAt: nowIso,
        },
      })

      return { customers: allCustomers, tombstones: allTombstones, serverVersion, isComplete: true }
    } catch (err: any) {
      // Preserve incomplete state explicitly without overwriting verified full snapshot
      const nowIso = new Date().toISOString()
      await localDB.saveDirectorySyncMeta({
        key: `dir_${dairyId}_${centerId || 'ORG'}`,
        dairyId,
        centerId: centerId || null,
        lastFullSyncAt: metaBefore?.lastFullSyncAt || null,
        lastDeltaSyncAt: metaBefore?.lastDeltaSyncAt || null,
        lastVerifiedAt: metaBefore?.lastVerifiedAt || null,
        serverVersion: metaBefore?.serverVersion || null,
        totalServerCount: metaBefore?.totalServerCount || 0,
        cachedCount: metaBefore?.cachedCount || 0,
        isCompleteSnapshot: false,
        incompleteReason: err?.message || 'Incomplete paginated customer sync',
        updatedAt: nowIso,
      }).catch(() => {})
      throw err
    }
  },

  reconcileProvisional: async (record: ProvisionalCustomerLocalRecord): Promise<{
    reconciliationStatus: 'RECONCILED_EXISTING' | 'CREATED_NEW' | 'PENDING_APPROVAL' | 'CONFLICT_REVIEW_REQUIRED'
    approvalStatus: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED'
    resolvedCustomerId: string | null
    conflictReason: string | null
    customer: CustomerIdentity | null
    biometricEnrolled?: boolean
    bankDetailsSaved?: boolean
  }> => {
    let plainBankAccount: string | null = null
    if (record.bankAccountNumberEncrypted?.startsWith('LOCALGCM:')) {
      plainBankAccount = await biometricKeystore.decryptSensitiveText({
        envelope: record.bankAccountNumberEncrypted,
        dairyId: record.dairyId,
        centerId: record.centerId,
        customerId: record.provisionalClientUuid,
      })
    }

    const requestPayload = {
      provisionalClientUuid: record.provisionalClientUuid,
      idempotencyKey: record.idempotencyKey,
      organizationId: record.dairyId,
      centerId: record.centerId,
      fullName: record.fullName,
      mobileNumber: record.mobileNumber,
      village: record.village,
      permittedCategories: record.permittedCategories,
      preferredCategory: record.preferredCategory,
      rfidCardUid: record.rfidCardUid || null,
      faceEmbedding: record.faceEmbedding || null,
      faceQualityScore: record.faceQualityScore ?? null,
      faceConsentAccepted: record.faceConsentAccepted,
      faceConsentCapturedAt: record.faceConsentCapturedAt || null,
      faceModelVersion: record.faceModelVersion || null,
      bankAccountHolderName: record.bankAccountHolderName || null,
      bankName: record.bankName || null,
      bankIfscCode: record.bankIfscCode || null,
      bankAccountNumber: plainBankAccount,
      bankAccountMask: record.bankAccountMask || null,
      bankConsentAccepted: Boolean(record.bankConsentAccepted),
      deviceId: record.deviceId,
      createdAt: record.createdAt,
    }

    try {
      const json = await apiRequest<{ success: boolean; data: any }>('/customers/reconcile-provisional', {
        method: 'POST',
        body: JSON.stringify(requestPayload),
      })
      if (!json?.data) {
        const err: any = new Error('Server returned empty provisional reconciliation response')
        err.statusCode = 502
        throw err
      }
      const d = json.data
      const customer = d.customer ? mapServerCustomerRow(d.customer, record.dairyId, record.centerId) : null
      const approvalStatus: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' =
        d.approvalStatus === 'APPROVED' || customer?.registrationStatus === 'APPROVED'
          ? 'APPROVED'
          : d.approvalStatus === 'REJECTED' || customer?.registrationStatus === 'REJECTED'
          ? 'REJECTED'
          : 'PENDING_APPROVAL'
      return {
        reconciliationStatus: d.reconciliationStatus,
        approvalStatus,
        resolvedCustomerId: d.canonicalCustomerId || d.resolvedCustomerId || customer?.id || null,
        conflictReason: d.conflictReason || null,
        customer,
        biometricEnrolled: d.biometricEnrolled,
        bankDetailsSaved: d.bankDetailsSaved,
      }
    } catch (err: any) {
      // HTTP 409 CONFLICT_REVIEW_REQUIRED may carry structured conflict payload
      if (err?.statusCode === 409) {
        return {
          reconciliationStatus: 'CONFLICT_REVIEW_REQUIRED',
          approvalStatus: 'PENDING_APPROVAL',
          resolvedCustomerId: null,
          conflictReason: err?.message || 'Identity conflict requires supervisor/admin review',
          customer: null,
        }
      }
      throw err
    }
  },

  getStatus: async (id: string): Promise<{
    registrationStatus: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | string
    status?: string
    farmerCode?: string
    fullName?: string
    rejectionReason?: string | null
  }> => {
    const res = await apiRequest<any>(`/customers/${encodeURIComponent(id)}/status`)
    return {
      registrationStatus: res?.registrationStatus || res?.status || res?.data?.registrationStatus || 'PENDING_APPROVAL',
      status: res?.data?.status || res?.status,
      farmerCode: res?.customerCode || res?.data?.farmerCode,
      fullName: res?.fullName || res?.data?.fullName,
      rejectionReason: res?.rejectionReason || res?.reason || null,
    }
  },

  getById: async (id: string): Promise<CustomerIdentity> => {
    const res = await apiRequest<{ success: boolean; data: any }>(`/customers/${id}`)
    return mapServerCustomerRow(res.data)
  },

  lookupRfidDetailed: async (
    cardUid: string,
    organizationId?: string,
    centerId?: string
  ): Promise<RfidLookupDetailedResult> => {
    const normalizedUid = normalizeRfidUid(cardUid)
    if (!normalizedUid) {
      return { kind: 'ERROR', reason: 'NOT_FOUND', message: 'Invalid empty RFID card UID.' }
    }
    const sp = new URLSearchParams()
    if (organizationId) sp.set('organizationId', organizationId)
    if (centerId) sp.set('centerId', centerId)
    const qs = sp.toString() ? `?${sp.toString()}` : ''

    try {
      const res = await apiRequest<{ success: boolean; data: any }>(
        `/rfid/lookup/${encodeURIComponent(normalizedUid)}${qs}`
      )
      const d = res.data
      if (!d) {
        return { kind: 'ERROR', reason: 'NOT_FOUND', message: `RFID card ${normalizedUid} not found.` }
      }
      if (d.cardPurpose === 'DAIRY_MILK_DEBIT') {
        return {
          kind: 'DAIRY_DEBIT',
          reason: 'MATCHED_DAIRY_DEBIT',
          card: {
            cardId: d.cardId,
            cardUid: normalizeRfidUid(d.cardUid || normalizedUid),
            dairyId: d.organizationId,
            centerId: d.centerId || null,
            issuedLabel: d.issuedLabel || 'Dairy Milk Debit Card',
            holderName: d.holderName || null,
            linkedCustomerId: d.linkedCustomerId || null,
            linkedCustomerCode: d.linkedCustomerCode || null,
            linkedCustomerName: d.linkedCustomerName || null,
            maxDailyLiters: d.maxDailyLiters ?? null,
            status: d.status || 'ACTIVE',
            cardPurpose: 'DAIRY_MILK_DEBIT',
          },
        }
      }

      return {
        kind: 'FARMER',
        reason: 'MATCHED_FARMER',
        customer: mapServerCustomerRow(
          {
            ...d,
            rfidCardUid: d.rfidCardUid || normalizedUid,
            permittedCategories: d.permittedCategories || [d.defaultMilkType || 'COW'],
          },
          organizationId,
          centerId
        ),
      }
    } catch (err: any) {
      const msg = err?.message || 'RFID lookup failed'
      const code = String(err?.code || '')
      const status = Number(err?.statusCode || err?.status || 0)
      const isNetworkOrServer = status === 0 || status >= 500 || status === 408
      const reason = isNetworkOrServer
        ? 'BACKEND_UNREACHABLE'
        : code.replace(/^RFID_/, '') || (status === 403 ? 'REJECTED' : 'NOT_FOUND')
      return { kind: 'ERROR', reason, message: msg, isNetworkOrServer } as any
    }
  },

  getByRfid: async (cardUid: string): Promise<CustomerIdentity | null> => {
    const detailed = await customersApi.lookupRfidDetailed(cardUid)
    return detailed.kind === 'FARMER' ? detailed.customer : null
  },
}

// ============================================================================
// 3. Biometric Face Templates & Matching API
// ============================================================================
export const identityApi = {
  getFaceTemplates: async (organizationId?: string, centerId?: string): Promise<any[]> => {
    const { dairyId, centerId: storedCenter } = getStoredOperatorAuth()
    const targetOrgId = organizationId || dairyId
    const targetCenterId = centerId || storedCenter
    const sp = new URLSearchParams()
    if (targetOrgId) sp.set('organizationId', targetOrgId)
    if (targetCenterId) sp.set('centerId', targetCenterId)
    const query = sp.toString() ? `?${sp.toString()}` : ''
    const res = await apiRequest<{ success: boolean; data: any[] }>(`/identity/face/templates${query}`)
    return res.data || []
  },

  matchFace: async (
    embedding: number[],
    organizationId?: string,
    centerId?: string,
    options?: { signal?: AbortSignal }
  ): Promise<{
    isMatch: boolean
    matchedCustomer: CustomerIdentity | null
    similarity: number
    confidenceScore: number
  }> => {
    const { dairyId, centerId: storedCenter } = getStoredOperatorAuth()
    const targetOrgId = organizationId || dairyId
    const targetCenter = centerId || storedCenter
    const res = await apiRequest<{
      success: boolean
      matched?: boolean
      isMatch?: boolean
      matchedCustomer: any | null
      farmerId?: string
      farmerCode?: string
      farmerName?: string
      similarity?: number
      similarityScore?: number
      confidenceScore?: number
    }>('/identity/face/match', {
      method: 'POST',
      signal: options?.signal,
      body: JSON.stringify({
        embedding,
        organizationId: targetOrgId,
        dairyId: targetOrgId,
        centerId: targetCenter || undefined,
      }),
    })

    const isMatch = Boolean(res.matched ?? res.isMatch ?? false)
    const similarity = Number(res.similarityScore ?? res.similarity ?? 0)
    const confidenceScore = Number(res.confidenceScore ?? 0)

    let matchedCustomer: CustomerIdentity | null = null
    const c = res.matchedCustomer
    if (c) {
      matchedCustomer = mapServerCustomerRow(c, targetOrgId, targetCenter)
    }

    return {
      isMatch,
      matchedCustomer,
      similarity,
      confidenceScore,
    }
  },
}

// ============================================================================
// 4. Shift Collection Sessions API
// ============================================================================
let latestSessionScheduleMeta: ServerTimeContext | null = null

function mapServerSessionRow(s: any, fallbackCenter?: string): ActiveCollectionSession {
  return {
    id: s.id,
    sessionCode: s.sessionCode || s.session_code,
    dairyId: s.organizationId || s.organization_id,
    centerId: s.centerId || s.center_id || fallbackCenter || undefined,
    date: s.businessDate || s.business_date,
    businessDate: s.businessDate || s.business_date,
    timezone: s.timezone || s.centerTimezone || undefined,
    shift: (s.shift || 'MORNING') as ShiftType,
    status: (s.status || 'OPEN') as 'OPEN' | 'CLOSED',
    openedAt: s.openedAt || s.opened_at,
    closedAt: s.closedAt || s.closed_at || undefined,
    openingOperatorName: s.openingOperatorName || s.opening_operator_name || 'Operator',
    closingOperatorName: s.closingOperatorName || s.closing_operator_name,
    deviceId: s.deviceIdentifier || s.device_identifier || 'KIOSK_MAIN',
    deviceName: s.deviceName || s.device_name || 'Counter Kiosk',
    totals: {
      totalLiters: Number(s.totalLiters ?? s.total_liters ?? 0),
      cowLiters: Number(s.cowLiters ?? s.cow_liters ?? 0),
      buffaloLiters: Number(s.buffaloLiters ?? s.buffalo_liters ?? 0),
      transactionCount: Number(s.transactionCount ?? s.transaction_count ?? 0),
      totalAmount: Number(s.totalAmount ?? s.total_amount ?? 0),
      averageFat: Number(s.averageFat ?? s.average_fat ?? 0),
      averageSnf: Number(s.averageSnf ?? s.average_snf ?? 0),
    },
  }
}

export const sessionsApi = {
  getLatestScheduleMeta: (): ServerTimeContext | null => latestSessionScheduleMeta,

  getAll: async (): Promise<ActiveCollectionSession[]> => {
    const res = await apiRequest<{ success: boolean; data: any[] }>('/collections/sessions')
    return Array.isArray(res.data) ? res.data.map((s) => mapServerSessionRow(s)) : []
  },

  getActiveSession: async (deviceId?: string, centerId?: string): Promise<ActiveCollectionSession | null> => {
    // Throws on network/HTTP error so caller can distinguish network failure vs confirmed no-session
    const { centerId: storedCenterId, deviceId: storedDeviceId } = getStoredOperatorAuth()
    const targetDevice = deviceId || storedDeviceId || 'KIOSK_MAIN'
    const rawCenter = centerId || storedCenterId
    const targetCenter =
      rawCenter && rawCenter.trim() !== SYNTHETIC_FALLBACK_CENTER_ID ? rawCenter.trim() : undefined
    let query = `deviceId=${encodeURIComponent(targetDevice)}`
    if (targetCenter) query += `&centerId=${encodeURIComponent(targetCenter)}`

    const res = await apiRequest<{
      success: boolean
      data: any
      isCollectionOpen?: boolean
      schedule?: Partial<ServerTimeContext>
    }>(`/collections/sessions/active?${query}`)
    if (res.schedule) {
      const tz = res.schedule.timezone || DEFAULT_DAIRY_TIMEZONE
      const resolvedShift =
        res.schedule.shift === 'MORNING' || res.schedule.shift === 'EVENING'
          ? res.schedule.shift
          : res.schedule.shift === null
          ? null
          : null
      latestSessionScheduleMeta = {
        serverTime: res.schedule.serverTime || new Date().toISOString(),
        timezone: tz,
        businessDate: res.schedule.businessDate || formatDateInTimeZone(new Date(), tz),
        shift: resolvedShift,
        isCollectionOpen: res.schedule.isCollectionOpen ?? res.isCollectionOpen ?? Boolean(resolvedShift),
        morningShiftStartHour: res.schedule.morningShiftStartHour,
        morningShiftEndHour: res.schedule.morningShiftEndHour,
        eveningShiftStartHour: res.schedule.eveningShiftStartHour,
        eveningShiftEndHour: res.schedule.eveningShiftEndHour,
        nextShift: res.schedule.nextShift,
        nextShiftStartHour: res.schedule.nextShiftStartHour,
        nextWindowLabel: res.schedule.nextWindowLabel,
        nextWindowStartIso: res.schedule.nextWindowStartIso,
      }
    }
    const s = res.data
    if (!s || s.status === 'CLOSED') return null
    if (s.offlineAuthorization?.token) {
      await localDB.saveSessionOfflineAuth(s.id, s.offlineAuthorization)
    }
    return mapServerSessionRow(s, targetCenter)
  },

  openSession: async (params: {
    shift?: ShiftType
    businessDate?: string
    deviceId?: string
    deviceName?: string
  } = {}): Promise<ActiveCollectionSession> => {
    const res = await apiRequest<{ success: boolean; data: any }>('/collections/sessions/open', {
      method: 'POST',
      body: JSON.stringify(params),
    })
    const s = res.data
    if (s.offlineAuthorization?.token) {
      await localDB.saveSessionOfflineAuth(s.id, s.offlineAuthorization)
    }
    return mapServerSessionRow(s)
  },

  closeSession: async (sessionCode: string): Promise<ActiveCollectionSession> => {
    const res = await apiRequest<{ success: boolean; data: any }>('/collections/sessions/close', {
      method: 'POST',
      body: JSON.stringify({ sessionCode }),
    })
    return mapServerSessionRow(res.data)
  },

  reopenSession: async (sessionCode: string): Promise<ActiveCollectionSession> => {
    const res = await apiRequest<{ success: boolean; data: any }>('/collections/sessions/reopen', {
      method: 'POST',
      body: JSON.stringify({ sessionCode }),
    })
    const s = res.data
    if (s.offlineAuthorization?.token) {
      await localDB.saveSessionOfflineAuth(s.id, s.offlineAuthorization)
    }
    return mapServerSessionRow(s)
  },
}

// ============================================================================
// 5. Milk Intake Transactions API
// ============================================================================
export const transactionsApi = {
  submit: async (data: {
    sessionId: string
    sessionCode?: string
    customerId: string
    milkCategory: MilkCategory
    weightLiters: number
    fat: number
    snf: number | null
    clrDensity?: number | null
    temperatureC?: number | null
    identificationMethod: string
    operatorName?: string
    isOffline?: boolean
    idempotencyKey?: string
    clientIntakeUuid?: string
    deviceCapturedAt?: string
    provenance?: MeasurementProvenanceDTO
  }): Promise<CollectionTransaction> => {
    const res = await apiRequest<{
      success: boolean
      data: any
      receiptNumber: string
      customerBalanceAfter: number
    }>('/collections/transactions', {
      method: 'POST',
      body: JSON.stringify({
        sessionId: data.sessionId,
        sessionCode: data.sessionCode,
        customerId: data.customerId,
        milkCategory: data.milkCategory,
        weightLiters: data.weightLiters,
        fatPercentage: data.fat,
        snfPercentage: data.snf,
        clrDensity: data.clrDensity ?? null,
        temperatureC: data.temperatureC ?? null,
        identificationMethod: data.identificationMethod,
        deviceId: getStoredOperatorAuth().deviceId || 'KIOSK_MAIN',
        idempotencyKey: data.idempotencyKey || `TXN-${crypto.randomUUID()}`,
        clientIntakeUuid: data.clientIntakeUuid,
        deviceCapturedAt: data.deviceCapturedAt || new Date().toISOString(),
        provenance: data.provenance,
      }),
    })

    const t = res.data
    const txn: CollectionTransaction = {
      id: t.id,
      transactionCode: t.transactionCode || `TXN-${t.id.substring(0, 8).toUpperCase()}`,
      sessionId: t.sessionId,
      dairyId: t.dairyId,
      customerId: t.customerId,
      customerCode: t.customerCode || 'C-100',
      customerName: t.customerName || 'Farmer',
      timestamp: t.deviceCapturedAt || t.timestamp || new Date().toISOString(),
      deviceCapturedAt: t.deviceCapturedAt || t.timestamp || new Date().toISOString(),
      serverReceivedAt: t.serverReceivedAt || t.syncedAt || undefined,
      date: t.date || formatDateInTimeZone(new Date(), DEFAULT_DAIRY_TIMEZONE),
      shift: t.shift as ShiftType,
      milkCategory: t.milkCategory as MilkCategory,
      weightLiters: Number(t.weightLiters),
      fatPercentage: Number(t.fatPercentage),
      snfPercentage: Number(t.snfPercentage),
      clrDensity: t.clrDensity != null ? Number(t.clrDensity) : null,
      temperatureC: t.temperatureC != null ? Number(t.temperatureC) : null,
      appliedRatePerLiter: Number(t.appliedRatePerLiter),
      rateChartVersion: Number(t.rateChartVersion || 1),
      rateChartVersionId: t.rateChartVersionId || null,
      totalAmount: Number(t.totalAmount),
      identificationMethod: t.identificationMethod || 'FACE_YUNET_SFACE',
      syncStatus: 'SYNCED_CLOUD',
      deviceId: t.deviceId || 'KIOSK_MAIN',
      operatorName: t.operatorName || 'Operator',
      provenance: t.provenance,
    }

    return txn
  },

  getRecent: async (sessionId?: string): Promise<CollectionTransaction[]> => {
    if (!sessionId) {
      return localDB.getTransactions()
    }

    try {
      const res = await apiRequest<{ success: boolean; data: any[] }>(
        `/collections/transactions/recent?sessionId=${encodeURIComponent(sessionId)}`
      )
      if (res.data && res.data.length > 0) {
        return res.data.map((t: any) => ({
          id: t.id,
          transactionCode: t.transactionCode || `TXN-${t.id.substring(0, 8).toUpperCase()}`,
          sessionId: t.sessionId,
          dairyId: t.dairyId,
          customerId: t.customerId,
          customerCode: t.customerCode || 'C-100',
          customerName: t.customerName || 'Farmer',
          timestamp: t.deviceCapturedAt || t.timestamp || new Date().toISOString(),
          deviceCapturedAt: t.deviceCapturedAt || t.timestamp || undefined,
          serverReceivedAt: t.serverReceivedAt || t.syncedAt || undefined,
          date: t.date || formatDateInTimeZone(new Date(), DEFAULT_DAIRY_TIMEZONE),
          shift: t.shift as ShiftType,
          milkCategory: t.milkCategory as MilkCategory,
          weightLiters: Number(t.weightLiters),
          fatPercentage: Number(t.fatPercentage),
          snfPercentage: Number(t.snfPercentage),
          clrDensity: t.clrDensity != null ? Number(t.clrDensity) : null,
          temperatureC: t.temperatureC != null ? Number(t.temperatureC) : null,
          appliedRatePerLiter: Number(t.appliedRatePerLiter),
          rateChartVersion: Number(t.rateChartVersion || 1),
          rateChartVersionId: t.rateChartId || t.rateChartVersionId || null,
          totalAmount: Number(t.totalAmount),
          identificationMethod: t.identificationMethod || 'FACE_YUNET_SFACE',
          syncStatus: 'SYNCED_CLOUD',
          deviceId: t.deviceId || 'KIOSK_MAIN',
          operatorName: t.operatorName || 'Operator',
          provenance: t.provenance,
        }))
      }
    } catch {
      // Fall back to local DB
    }

    return localDB.getTransactions()
  },
}

// ============================================================================
// 6. Dynamic Authoritative Rate Calculation & Download Engine
// ============================================================================
export const ratesApi = {
  /**
   * Calculates milk rate strictly based on the active rate chart cached in IndexedDB.
   * If no rate chart is cached or if the chart is expired, blocks calculation
   * with isValid: false and clear error message. Never falls back to hardcoded formulas.
   */
  calculateRate: (
    milkCategory: MilkCategory,
    fat: number,
    snf: number | null,
    chart?: RateChartCacheItem | null,
    options?: {
      weightLiters?: number
      degreeValue?: number | null
      measurementConfig?: DairyMeasurementConfigDTO | null
    }
  ): RateCalculationResult => {
    if (!chart) {
      return {
        ratePerLiter: 0,
        totalAmount: 0,
        version: 0,
        isValid: false,
        error: `No active rate chart cached for ${milkCategory}. Connect to internet to download rate charts.`,
      }
    }

    if (chart.milkCategory !== milkCategory) {
      return {
        ratePerLiter: 0,
        totalAmount: 0,
        version: chart.version,
        isValid: false,
        error: `Rate chart category mismatch: chart is for ${chart.milkCategory}, but intake is ${milkCategory}.`,
      }
    }

    // Check expiration, effectiveFrom start, and active/published/approved eligibility
    const today = formatDateInTimeZone(new Date(), DEFAULT_DAIRY_TIMEZONE)
    const chartEligibility = evaluateRateChartEligibility(chart, {
      milkCategory,
      referenceDate: today,
    })
    if (!chartEligibility.isEligible) {
      return {
        ratePerLiter: 0,
        totalAmount: 0,
        version: chart.version,
        isValid: false,
        error:
          chartEligibility.message ||
          `Rate chart for ${milkCategory} is not currently active/effective (${chartEligibility.reason}). Connect to internet to download updated chart.`,
      }
    }

    const normalizedCells =
      Array.isArray(chart.cells) && chart.cells.length > 0
        ? chart.cells.map((c: any) => ({
            fat: Number(c.fat ?? c.fatPercentage),
            snf:
              (c.snf ?? c.snfPercentage) !== undefined && (c.snf ?? c.snfPercentage) !== null
                ? Number(c.snf ?? c.snfPercentage)
                : null,
            degree:
              (c.degree ?? c.degreePercentage) !== undefined && (c.degree ?? c.degreePercentage) !== null
                ? Number(c.degree ?? c.degreePercentage)
                : null,
            ratePerLiter: Number(c.ratePerLiter ?? c.ratePerUnit),
          }))
        : chart.gridMatrix
          ? Object.entries(chart.gridMatrix).flatMap(([fKey, cols]) =>
              Object.entries(cols).map(([sKey, rVal]) => {
                if (sKey === '__FAT_ONLY__') {
                  return { fat: Number(fKey), snf: null, degree: null, ratePerLiter: Number(rVal) }
                }
                const [sPart, dPart] = sKey.split('|')
                return {
                  fat: Number(fKey),
                  snf: Number(sPart),
                  degree: dPart ? Number(dPart) : null,
                  ratePerLiter: Number(rVal),
                }
              })
            )
          : []

    const axesResolution = resolveRateChartAxesMode({
      chartId: chart.chartId || chart.id,
      versionId: chart.versionId || chart.id,
      versionNumber: chart.version,
      milkCategory: chart.milkCategory,
      axesMode: chart.axesMode,
      pricingType: chart.pricingType,
      baseFat: chart.baseFat,
      fatFactor: chart.ratePerFatUnit ?? chart.fatFactor,
      baseSnf: chart.baseSnf,
      snfFactor: chart.ratePerSnfUnit ?? chart.snfFactor,
      baseDegree: chart.baseDegree,
      degreeFactor: chart.degreeFactor,
      cells: normalizedCells,
    })

    if (!axesResolution.isResolved || !axesResolution.axesMode) {
      return {
        ratePerLiter: 0,
        totalAmount: 0,
        version: chart.version,
        isValid: false,
        error:
          axesResolution.errorMessage ||
          `Rate chart v${chart.version} for ${milkCategory} does not have configured pricing axes (${axesResolution.errorCode || 'LEGACY_RATE_CHART_AXES_UNCONFIGURED'}).`,
        rateChartId: chart.id,
      }
    }

    const effectiveChartAxesMode = axesResolution.axesMode
    if (options?.measurementConfig) {
      const compat = validateChartAxesAgainstMeasurementConfig(effectiveChartAxesMode, options.measurementConfig, {
        milkCategory,
        rateChartId: chart.chartId || chart.id,
        rateChartVersionId: chart.versionId || null,
        rateChartVersion: chart.version,
        centerId: chart.centerId || null,
      })
      if (!compat.isCompatible) {
        return {
          ratePerLiter: 0,
          totalAmount: 0,
          version: chart.version,
          isValid: false,
          error: `${compat.errorCode || 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT'}: ${compat.reason}`,
          rateChartId: chart.id,
          axesMode: effectiveChartAxesMode,
        }
      }
    }

    const weightLiters =
      typeof options?.weightLiters === 'number' && Number.isFinite(options.weightLiters) && options.weightLiters > 0
        ? options.weightLiters
        : 1

    const pricing = calculateAuthoritativeMilkPrice({
      chart: {
        chartId: chart.chartId || chart.id,
        versionId: chart.versionId || chart.id,
        versionNumber: chart.version,
        milkCategory: chart.milkCategory,
        pricingType: (chart.pricingType as any) || (normalizedCells.length > 0 ? 'GRID' : 'TWO_AXIS_FORMULA'),
        axesMode: effectiveChartAxesMode,
        baseRate: chart.baseRate,
        baseFat: chart.baseFat,
        baseSnf: chart.baseSnf,
        baseDegree: chart.baseDegree,
        fatFactor: chart.ratePerFatUnit ?? chart.fatFactor,
        snfFactor: chart.ratePerSnfUnit ?? chart.snfFactor,
        degreeFactor: chart.degreeFactor,
        fatMin: chart.minFat ?? null,
        fatMax: chart.maxFat ?? null,
        snfMin: chart.minSnf ?? null,
        snfMax: chart.maxSnf ?? null,
        degreeMin: chart.minDegree ?? null,
        degreeMax: chart.maxDegree ?? null,
        cells: normalizedCells,
      },
      milkCategory,
      weightLiters,
      fatPercentage: fat,
      snfPercentage: effectiveChartAxesMode === 'FAT_ONLY' ? null : snf,
      degreeValue: effectiveChartAxesMode === 'FAT_SNF_DEGREE' ? (options?.degreeValue ?? null) : null,
      globalPolicy: chart.globalPolicySnapshot ?? null,
    })

    if (!pricing.isValid) {
      return {
        ratePerLiter: 0,
        totalAmount: 0,
        version: chart.version,
        isValid: false,
        error: pricing.errorMessage || 'Rate calculation failed',
        rateChartId: chart.id,
        axesMode: pricing.axesMode,
      }
    }

    return {
      ratePerLiter: pricing.ratePerLiter,
      totalAmount: pricing.totalAmount,
      version: chart.version,
      isValid: true,
      rateChartId: chart.id,
      axesMode: pricing.axesMode,
      calculationRule: pricing.calculationRule,
      snapshot: {
        rateChartId: pricing.rateChartId,
        rateChartVersion: pricing.rateChartVersion,
        rateChartVersionId: pricing.rateChartVersionId,
        axesMode: pricing.axesMode,
        calculationRule: pricing.calculationRule,
        globalRatePolicyId: chart.globalPolicySnapshot?.globalRatePolicyId,
        globalRatePolicyVersionId: chart.globalPolicySnapshot?.globalRatePolicyVersionId,
        fatSnfPolicyId: chart.globalPolicySnapshot?.fatSnfPolicyId,
        fatSnfPolicyVersionId: chart.globalPolicySnapshot?.fatSnfPolicyVersionId,
        rawFat: pricing.fatPercentage,
        rawSnf: pricing.snfPercentage,
        rawDegree: pricing.degreeValue,
        weightLiters: pricing.weightLiters,
        baseRatePerLiter: pricing.baseRatePerLiter,
        qualityDeductionApplied: pricing.qualityDeductionApplied,
        procurementFloorApplied: pricing.procurementFloorApplied,
        procurementFloorRate: pricing.procurementFloorRate,
        finalRatePerLiter: pricing.ratePerLiter,
        totalAmount: pricing.totalAmount,
        roundingMode: pricing.roundingMode,
      },
    }
  },

  getCachedMeasurementConfig: async (dairyId: string, centerId?: string): Promise<DairyMeasurementConfigDTO> => {
    const cleanDairy = dairyId.trim().toLowerCase()
    const cleanCenterId =
      centerId && centerId.trim() && centerId.trim() !== SYNTHETIC_FALLBACK_CENTER_ID
        ? centerId.trim()
        : undefined
    const scopeSuffix = `${cleanDairy}_${(cleanCenterId || 'org_wide').trim().toLowerCase()}`
    const centerScoped = await localDB.getMetadata<DairyMeasurementConfigDTO>(`measurement_config_${scopeSuffix}`)
    if (centerScoped) {
      return centerScoped
    }
    const orgScoped =
      (await localDB.getMetadata<DairyMeasurementConfigDTO>(`measurement_config_${cleanDairy}_org_wide`)) ||
      (await localDB.getMetadata<DairyMeasurementConfigDTO>(`measurement_config_${cleanDairy}`))
    if (orgScoped && !orgScoped.centerId) {
      return orgScoped
    }
    return { ...DEFAULT_DAIRY_MEASUREMENT_CONFIG, organizationId: dairyId, centerId: cleanCenterId || null }
  },

  /**
   * Downloads active rate charts from backend when online and caches them in IndexedDB.
   * Calls canonical production endpoint: GET /api/v1/rates/sync
   * Supports conditional HTTP 304 ETag caching to avoid redundant bandwidth overhead.
   */
  downloadRateCharts: async (dairyId: string, centerId?: string): Promise<RateChartCacheItem[] | null> => {
    const cleanCenterId =
      centerId && centerId.trim() && centerId.trim() !== SYNTHETIC_FALLBACK_CENTER_ID
        ? centerId.trim()
        : undefined
    const scopeSuffix = `${dairyId.trim().toLowerCase()}_${(cleanCenterId || 'org_wide').trim().toLowerCase()}`
    if (inFlightRateSyncRequests.has(scopeSuffix)) {
      return inFlightRateSyncRequests.get(scopeSuffix)!
    }

    const etagMetaKey = `rate_charts_etag_${scopeSuffix}`
    const verifiedMetaKey = `rate_charts_last_verified_at_${scopeSuffix}`
    const syncedMetaKey = `rate_charts_last_synced_at_${scopeSuffix}`

    const fetchSyncForScope = async (
      targetCenterId?: string,
      allowEtag = true,
      retriedTransient = false
    ): Promise<{ status: number; response: Response }> => {
      const hasCachedConfig = Boolean(await localDB.getMetadata(`measurement_config_${scopeSuffix}`))
      const storedEtag = allowEtag && hasCachedConfig ? await localDB.getMetadata(etagMetaKey) : null
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Request-Id': crypto.randomUUID(),
      }
      if (storedEtag) {
        headers['If-None-Match'] = storedEtag
      }

      const { token, dairyId: storedDairyId } = getStoredOperatorAuth()
      if (token) headers['Authorization'] = `Bearer ${token}`
      if (dairyId || storedDairyId) {
        const resolvedDairyId = dairyId || storedDairyId || ''
        headers['X-Dairy-Id'] = resolvedDairyId
        headers['X-Dairy-Tenant-Id'] = resolvedDairyId
        headers['X-Organization-Id'] = resolvedDairyId
      }
      const explicitScope: 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC' = targetCenterId ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE'
      headers['X-Rate-Scope'] = explicitScope
      if (targetCenterId) headers['X-Center-Id'] = targetCenterId

      const baseUrl = getApiBaseUrl()
      const queryParams = new URLSearchParams()
      queryParams.set('scope', explicitScope)
      if (targetCenterId) {
        queryParams.set('centerId', targetCenterId)
        queryParams.set('includeOrgWide', 'true')
      }
      if (dairyId) queryParams.set('organizationId', dairyId)
      const qs = queryParams.toString() ? `?${queryParams.toString()}` : ''
      const url = `${baseUrl}/rates/sync${qs}`

      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 45000)
      try {
        const response = await fetch(url, {
          method: 'GET',
          headers,
          signal: controller.signal,
        })
        if (!retriedTransient && isTransientGatewayStatus(response.status)) {
          clearTimeout(timeoutId)
          await waitTransientRetryBackoff()
          return fetchSyncForScope(targetCenterId, allowEtag, true)
        }
        return { status: response.status, response }
      } catch (err) {
        if (!retriedTransient && isRetryableNetworkError(err)) {
          clearTimeout(timeoutId)
          await waitTransientRetryBackoff()
          return fetchSyncForScope(targetCenterId, allowEtag, true)
        }
        throw err
      } finally {
        clearTimeout(timeoutId)
      }
    }

    const syncPromise = (async (): Promise<RateChartCacheItem[] | null> => {
      try {
        let activeScopeCenterId = cleanCenterId
        let { response } = await fetchSyncForScope(activeScopeCenterId, true)

        if (response.status === 401) {
          const refreshResult = await refreshAccessTokenOnce()
          if (refreshResult.token) {
            ;({ response } = await fetchSyncForScope(activeScopeCenterId, true))
          } else if (refreshResult.rejected) {
            notifyCollectionAuthExpired()
          }
        }

        if (response.status === 403 && activeScopeCenterId) {
          activeScopeCenterId = undefined
          ;({ response } = await fetchSyncForScope(undefined, false))
        }

        if (response.status === 304) {
          console.info('[ratesApi] Rate charts unchanged (HTTP 304 Not Modified). Preserving verified cache.')
          await localDB.setMetadata(verifiedMetaKey, new Date().toISOString())
          const cowChart = await localDB.getRateChart(dairyId, 'COW', activeScopeCenterId)
          const bufChart = await localDB.getRateChart(dairyId, 'BUFFALO', activeScopeCenterId)
          return [cowChart, bufChart].filter(Boolean) as RateChartCacheItem[]
        }

        if (!response.ok) {
          let errMsg = `HTTP ${response.status} syncing rate charts`
          try {
            const errJson = await response.json()
            errMsg =
              (typeof errJson?.error === 'string' ? errJson.error : errJson?.error?.message) ||
              errJson?.message ||
              errMsg
          } catch {}
          throw new Error(errMsg)
        }

        const etag = response.headers?.get('ETag')
        if (etag) {
          await localDB.setMetadata(etagMetaKey, etag)
        }

        const res = await response.json()

        let items: RateChartCacheItem[]
        try {
          const responseOrgId = res.data?.organizationId
          if (responseOrgId && String(responseOrgId).trim().toLowerCase() !== dairyId.trim().toLowerCase()) {
            throw new Error(`[ratesApi] Cross-tenant rate sync mismatch: expected ${dairyId}, received ${responseOrgId}`)
          }

          const rawCharts = res.data?.charts || (Array.isArray(res.data) ? res.data : [])
          items = Array.isArray(rawCharts)
            ? rawCharts.map((c: any) => {
                if (c.organizationId && String(c.organizationId).trim().toLowerCase() !== dairyId.trim().toLowerCase()) {
                  throw new Error(`[ratesApi] Cross-tenant chart DTO rejected: chart=${c.chartId || c.id}`)
                }

                let explicitScope: 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC'
                let chartCenterId: string | null = null

                if (c.centerScope === 'ORGANIZATION_WIDE') {
                  if (c.centerId && String(c.centerId).trim() !== '') {
                    throw new Error(
                      `[ratesApi] Invalid ORGANIZATION_WIDE chart declares non-empty centerId (${c.centerId}). Chart: ${c.chartId || c.id}`
                    )
                  }
                  explicitScope = 'ORGANIZATION_WIDE'
                  chartCenterId = null
                } else if (c.centerScope === 'CENTER_SPECIFIC') {
                  if (!c.centerId || !String(c.centerId).trim()) {
                    throw new Error(
                      `[ratesApi] CENTER_SPECIFIC chart missing centerId. Chart: ${c.chartId || c.id}`
                    )
                  }
                  if (centerId && String(c.centerId).trim().toLowerCase() !== centerId.trim().toLowerCase()) {
                    throw new Error(
                      `[ratesApi] Cross-centre chart mismatch: requested ${centerId}, received ${c.centerId}. Chart: ${c.chartId || c.id}`
                    )
                  }
                  explicitScope = 'CENTER_SPECIFIC'
                  chartCenterId = String(c.centerId).trim()
                } else {
                  throw new Error(
                    `[ratesApi] Rate chart missing explicit discriminated centerScope ('ORGANIZATION_WIDE' | 'CENTER_SPECIFIC'). Chart: ${c.chartId || c.id}`
                  )
                }

                const vNum = Number(c.versionNumber || c.version || 1)
                const cId = c.chartId || c.id || `${dairyId}_${c.milkCategory}`
                const vId = c.versionId || `v${vNum}`

                return {
                  id: LocalCollectionDB.buildRateChartCacheKey({
                    dairyId,
                    milkCategory: c.milkCategory,
                    centerScope: explicitScope,
                    centerId: chartCenterId,
                    chartId: cId,
                    versionId: vId,
                    versionNumber: vNum,
                  }),
                  dairyId,
                  centerId: chartCenterId,
                  chartId: cId,
                  versionId: vId,
                  versionNumber: vNum,
                  name: c.name || undefined,
                  centerScope: explicitScope,
                  isOrganizationWide: explicitScope === 'ORGANIZATION_WIDE',
                  isActive: true,
                  status: 'ACTIVE',
                  lifecycleStatus: 'PUBLISHED',
                  isApproved: true,
                  milkCategory: c.milkCategory,
                  pricingType: c.pricingType || (c.gridMatrix || c.cells ? 'GRID' : 'TWO_AXIS_FORMULA'),
                  axesMode: c.axesMode || undefined,
                  version: vNum,
                  effectiveFrom: c.effectiveFrom || formatDateInTimeZone(new Date(), DEFAULT_DAIRY_TIMEZONE),
                  effectiveTo: c.effectiveTo,
                  baseFat: typeof c.baseFat === 'number' ? c.baseFat : (c.milkCategory === 'COW' ? 3.5 : 6.0),
                  baseSnf: typeof c.baseSnf === 'number' ? c.baseSnf : (c.milkCategory === 'COW' ? 8.5 : 9.0),
                  baseDegree: typeof c.baseDegree === 'number' ? c.baseDegree : undefined,
                  baseRate: typeof c.baseRate === 'number' ? c.baseRate : Number(c.baseRatePerLiter || 0),
                  minFat: typeof c.minFat === 'number' ? c.minFat : typeof c.fatMin === 'number' ? c.fatMin : undefined,
                  maxFat: typeof c.maxFat === 'number' ? c.maxFat : typeof c.fatMax === 'number' ? c.fatMax : undefined,
                  minSnf: typeof c.minSnf === 'number' ? c.minSnf : typeof c.snfMin === 'number' ? c.snfMin : undefined,
                  maxSnf: typeof c.maxSnf === 'number' ? c.maxSnf : typeof c.snfMax === 'number' ? c.snfMax : undefined,
                  minDegree: typeof c.degreeMin === 'number' ? c.degreeMin : undefined,
                  maxDegree: typeof c.degreeMax === 'number' ? c.degreeMax : undefined,
                  degreeFactor: typeof c.degreeFactor === 'number' ? c.degreeFactor : undefined,
                  globalPolicySnapshot: c.globalPolicySnapshot || null,
                  ratePerFatUnit:
                    typeof c.ratePerFatUnit === 'number'
                      ? c.ratePerFatUnit
                      : typeof c.fatFactor === 'number'
                      ? c.fatFactor
                      : undefined,
                  ratePerSnfUnit:
                    typeof c.ratePerSnfUnit === 'number'
                      ? c.ratePerSnfUnit
                      : typeof c.snfFactor === 'number'
                      ? c.snfFactor
                      : undefined,
                  fatFactor:
                    typeof c.fatFactor === 'number'
                      ? c.fatFactor
                      : typeof c.ratePerFatUnit === 'number'
                      ? c.ratePerFatUnit
                      : undefined,
                  snfFactor:
                    typeof c.snfFactor === 'number'
                      ? c.snfFactor
                      : typeof c.ratePerSnfUnit === 'number'
                      ? c.ratePerSnfUnit
                      : undefined,
                  gridMatrix: c.gridMatrix || undefined,
                  cells: c.cells || undefined,
                  etag: etag || undefined,
                  updatedAt: new Date().toISOString(),
                }
              })
            : []
        } catch (validationErr) {
          // Fail closed on untrusted/malformed chart payloads without poisoning localDB
          console.warn('[ratesApi] Rejected rate chart sync payload:', validationErr)
          return []
        }

        const activeIds = new Set(items.map((item) => item.id))
        if (typeof localDB?.markInactiveStaleRateCharts === 'function') {
          await localDB.markInactiveStaleRateCharts(dairyId, activeIds, cleanCenterId).catch(() => {})
        }
        for (const item of items) {
          await localDB.saveRateChart(item)
        }
        if (res.data?.measurementConfig) {
          const cleanDairy = dairyId.trim().toLowerCase()
          const normalizedMc: DairyMeasurementConfigDTO = {
            ...res.data.measurementConfig,
          }
          await localDB.setMetadata(`measurement_config_${scopeSuffix}`, normalizedMc)
          if (!cleanCenterId || !normalizedMc.centerId) {
            await localDB.setMetadata(`measurement_config_${cleanDairy}_org_wide`, normalizedMc)
            await localDB.setMetadata(`measurement_config_${cleanDairy}`, normalizedMc)
          }
        }
        await localDB.setMetadata(syncedMetaKey, new Date().toISOString())
        await localDB.setMetadata(verifiedMetaKey, new Date().toISOString())
        return items
      } catch (err) {
        console.warn('[ratesApi] Failed to download rate charts from server:', err)
        throw err
      }
    })().finally(() => {
      inFlightRateSyncRequests.delete(scopeSuffix)
    })

    inFlightRateSyncRequests.set(scopeSuffix, syncPromise)
    return syncPromise
  },

  listDairyCharts: async (): Promise<{
    charts: any[]
    meta: { canSelfApprove: boolean; otherCheckersCount: number }
  }> => {
    const res = await apiRequest<{
      success: boolean
      data: any[]
      meta?: { canSelfApprove: boolean; otherCheckersCount: number }
    }>('/rate-charts')
    return {
      charts: Array.isArray(res.data) ? res.data : [],
      meta: res.meta || { canSelfApprove: false, otherCheckersCount: 1 },
    }
  },

  configureAndPublishChart: async (params: {
    title: string
    milkCategory: 'COW' | 'BUFFALO'
    axesMode?: 'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE'
    centerId?: string | null
    baseRatePerLiter: number
    baseFat?: number
    baseSnf?: number | null
    baseDegree?: number | null
    minFat?: number
    maxFat?: number
    fatStep?: number
    minSnf?: number | null
    maxSnf?: number | null
    snfStep?: number
    minDegree?: number | null
    maxDegree?: number | null
    degreeStep?: number
    fatFactor: number
    snfFactor?: number | null
    degreeFactor?: number | null
    effectiveDate?: string
    changeNotes?: string
  }, options?: {
    canSubmit?: boolean
    canApprove?: boolean
    canPublish?: boolean
  }): Promise<{
    status: 'DRAFT_CREATED' | 'SUBMITTED_PENDING_APPROVAL' | 'APPROVED_PENDING_PUBLISH' | 'PUBLISHED'
    versionId: string
    message: string
  }> => {
    const canSubmit = options?.canSubmit ?? true
    const canApprove = options?.canApprove ?? true
    const canPublish = options?.canPublish ?? true

    const draftRes = await apiRequest<{ success: boolean; data: any }>('/rate-charts/draft', {
      method: 'POST',
      body: JSON.stringify(params),
    })
    const versionId = draftRes?.data?.versionId || draftRes?.data?.id
    if (!versionId) {
      throw new Error('Backend did not return created rate chart versionId')
    }
    if (!canSubmit) {
      return {
        status: 'DRAFT_CREATED',
        versionId,
        message: 'Rate chart draft created. Submit and approve it in Dairy Admin to publish.',
      }
    }
    await apiRequest(`/rate-charts/${encodeURIComponent(versionId)}/submit`, {
      method: 'POST',
      body: JSON.stringify({}),
    })
    if (!canApprove) {
      return {
        status: 'SUBMITTED_PENDING_APPROVAL',
        versionId,
        message: 'Rate chart submitted for checker approval. It is not active yet.',
      }
    }
    try {
      await apiRequest(`/rate-charts/${encodeURIComponent(versionId)}/approve`, {
        method: 'POST',
        body: JSON.stringify({}),
      })
    } catch (err: any) {
      const code = String(err?.code || err?.data?.code || '')
      const msg = String(err?.message || '')
      if (
        err?.status === 403 &&
        (code === 'MAKER_CHECKER_SELF_APPROVAL_PROHIBITED' || /maker-checker/i.test(msg))
      ) {
        return {
          status: 'SUBMITTED_PENDING_APPROVAL',
          versionId,
          message:
            'Rate chart draft submitted. Another authorized checker must approve and publish it (maker-checker enforced).',
        }
      }
      throw err
    }
    if (!canPublish) {
      return {
        status: 'APPROVED_PENDING_PUBLISH',
        versionId,
        message: 'Rate chart approved. An authorized publisher must activate it.',
      }
    }
    await apiRequest(`/rate-charts/${encodeURIComponent(versionId)}/activate`, {
      method: 'POST',
      body: JSON.stringify({}),
    })
    return {
      status: 'PUBLISHED',
      versionId,
      message: `${params.milkCategory} (${params.axesMode || 'FAT_SNF'}) rate chart published and confirmed by server.`,
    }
  },
}

// ============================================================================
// 6b. Dairy Milk Debit Cards, Sales Rates, Sales Transactions & SNF Formula API
// ============================================================================
export const rfidApi = {
  listDairyDebitCards: async (organizationId?: string, centerId?: string): Promise<DairyDebitCardSession[]> => {
    const { dairyId, centerId: storedCenter } = getStoredOperatorAuth()
    const targetOrg = organizationId || dairyId
    const targetCenter = centerId || storedCenter
    const sp = new URLSearchParams()
    sp.set('activeOnly', 'true')
    if (targetOrg) sp.set('organizationId', targetOrg)
    if (targetCenter) sp.set('centerId', targetCenter)
    const res = await apiRequest<{ success: boolean; data: any[] }>(`/rfid/dairy-debit?${sp.toString()}`)
    return (res.data || []).map((r: any) => ({
      cardId: r.id,
      cardUid: normalizeRfidUid(r.cardUid),
      dairyId: r.organizationId || targetOrg || '',
      centerId: r.assignedCenterId || null,
      issuedLabel: r.issuedLabel || 'Dairy Milk Debit Card',
      holderName: r.holderName || null,
      linkedCustomerId: r.linkedCustomerId || null,
      linkedCustomerCode: r.linkedCustomerCode || null,
      linkedCustomerName: r.linkedCustomerName || null,
      maxDailyLiters: r.maxDailyLiters ?? null,
      status: r.status || 'ACTIVE',
      cardPurpose: 'DAIRY_MILK_DEBIT',
    }))
  },
}

export const salesApi = {
  getActiveRates: async (organizationId?: string, centerId?: string): Promise<DairySalesRateConfigDTO[]> => {
    const { dairyId, centerId: storedCenter } = getStoredOperatorAuth()
    const targetOrg = organizationId || dairyId
    const targetCenter = centerId || storedCenter
    const sp = new URLSearchParams()
    if (targetOrg) sp.set('organizationId', targetOrg)
    if (targetCenter) sp.set('centerId', targetCenter)
    const qs = sp.toString() ? `?${sp.toString()}` : ''
    const res = await apiRequest<{ success: boolean; data: DairySalesRateConfigDTO[] }>(`/sales/rates${qs}`)
    return res.data || []
  },

  recordSale: async (payload: any): Promise<DairyMilkSaleDTO> => {
    const res = await apiRequest<{ success: boolean; data: DairyMilkSaleDTO }>('/sales', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    return res.data
  },

  syncBulkSales: async (items: any[]): Promise<{
    accepted: number
    replayed: number
    rejected: number
    results: Array<{
      idempotencyKey: string
      clientSaleUuid?: string
      status: 'ACCEPTED' | 'REPLAYED' | 'REJECTED'
      serverSaleId?: string
      saleCode?: string
      error?: string
    }>
  }> => {
    return apiRequest('/sales/sync/bulk', {
      method: 'POST',
      body: JSON.stringify({ sales: items }),
    })
  },
}

export const snfFormulaApi = {
  getActiveFormula: async (organizationId?: string, centerId?: string): Promise<SnfFormulaConfigDTO | null> => {
    const { dairyId, centerId: storedCenter } = getStoredOperatorAuth()
    const targetOrg = organizationId || dairyId
    const targetCenter = centerId || storedCenter
    const sp = new URLSearchParams()
    if (targetOrg) sp.set('organizationId', targetOrg)
    if (targetCenter) sp.set('centerId', targetCenter)
    const qs = sp.toString() ? `?${sp.toString()}` : ''
    const res = await apiRequest<{ success: boolean; data: SnfFormulaConfigDTO }>(`/collections/snf-formula${qs}`)
    return res.data || null
  },
}

// ============================================================================
// 7. Authoritative Collections & Bulk Synchronization API
// ============================================================================
export const collectionsApi = {
  /**
   * Submits a bounded batch of milk collections to the authoritative backend bulk sync endpoint.
   * Endpoint: POST /api/v1/collections/sync/bulk
   */
  bulkSync: async (
    payload: BulkCollectionSyncRequestDTO
  ): Promise<BulkCollectionSyncResponseDTO> => {
    return apiRequest<BulkCollectionSyncResponseDTO>('/collections/sync/bulk', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  getParticipation: async (params?: {
    dairyId?: string
    centerId?: string | null
    businessDate?: string
    shift?: 'MORNING' | 'EVENING' | 'ALL'
    milkCategory?: 'COW' | 'BUFFALO' | 'ALL'
  }): Promise<{
    summary: CustomerParticipationSummaryDTO
    source: 'SERVER' | 'CACHE_OFFLINE'
    cachedAt: string
    isStale: boolean
  }> => {
    const { dairyId: storedDairyId, centerId: storedCenterId } = getStoredOperatorAuth()
    const dairyId = params?.dairyId || storedDairyId || ''
    const centerId = params?.centerId !== undefined ? params.centerId : storedCenterId || null
    const businessDate = params?.businessDate || formatDateInTimeZone(new Date(), DEFAULT_DAIRY_TIMEZONE)
    const shift = params?.shift || 'ALL'

    const q = new URLSearchParams()
    if (centerId && centerId !== 'ALL') q.set('centerId', centerId)
    if (businessDate) q.set('businessDate', businessDate)
    if (shift) q.set('shift', shift)
    if (params?.milkCategory && params.milkCategory !== 'ALL') q.set('milkCategory', params.milkCategory)

    try {
      const res = await apiRequest<{ success: boolean; data: CustomerParticipationSummaryDTO }>(
        `/collections/participation${q.toString() ? `?${q.toString()}` : ''}`
      )
      if (res?.data && dairyId) {
        await localDB.saveParticipationSummary({ dairyId, centerId, businessDate, shift }, res.data).catch(() => {})
      }
      return {
        summary: res.data,
        source: 'SERVER',
        cachedAt: res.data.generatedAt || new Date().toISOString(),
        isStale: false,
      }
    } catch (err) {
      if (dairyId) {
        const cached = await localDB.getParticipationSummary({ dairyId, centerId, businessDate, shift }).catch(() => null)
        if (cached?.summary) {
          return {
            summary: cached.summary,
            source: 'CACHE_OFFLINE',
            cachedAt: cached.cachedAt,
            isStale: true,
          }
        }
      }
      throw err
    }
  },
}

export const measurementConfigApi = {
  getDiagnostics: async (
    dairyId?: string,
    centerId?: string
  ): Promise<{
    activeConfig: DairyMeasurementConfigDTO
    source?: string
    diagnostics?: Record<string, any>
  }> => {
    const { dairyId: storedDairy, centerId: storedCenter } = getStoredOperatorAuth()
    const targetDairy = dairyId || storedDairy
    const cleanCenter =
      centerId ||
      (storedCenter && storedCenter.trim() !== SYNTHETIC_FALLBACK_CENTER_ID ? storedCenter.trim() : undefined)
    if (!targetDairy) {
      return {
        activeConfig: { ...DEFAULT_DAIRY_MEASUREMENT_CONFIG, organizationId: '' },
        source: 'PLATFORM_DEFAULT',
      }
    }
    const qs = cleanCenter ? `?centerId=${encodeURIComponent(cleanCenter)}` : ''
    const res = await apiRequest<{
      success: boolean
      data: { activeConfig: DairyMeasurementConfigDTO; source?: string; diagnostics?: Record<string, any> }
    }>(`/dairies/${encodeURIComponent(targetDairy)}/measurement-config${qs}`)
    if (res.data?.activeConfig) {
      const cleanDairy = targetDairy.trim().toLowerCase()
      const scopeSuffix = `${cleanDairy}_${(cleanCenter || 'org_wide').trim().toLowerCase()}`
      const normalizedMc: DairyMeasurementConfigDTO = {
        ...res.data.activeConfig,
        source: (res.data.source as any) || res.data.activeConfig.source,
      }
      res.data.activeConfig = normalizedMc
      await localDB.setMetadata(`measurement_config_${scopeSuffix}`, normalizedMc).catch(() => {})
      if (!cleanCenter || !normalizedMc.centerId) {
        await localDB.setMetadata(`measurement_config_${cleanDairy}_org_wide`, normalizedMc).catch(() => {})
        await localDB.setMetadata(`measurement_config_${cleanDairy}`, normalizedMc).catch(() => {})
      }
    }
    return res.data
  },
}

export const ledgerApi = {
  getCustomerSummary: async (customerId: string): Promise<CustomerLedgerSummary> => {
    const res = await apiRequest<{ success: boolean; data: CustomerLedgerSummary }>(
      `/ledger/accounts/${encodeURIComponent(customerId)}`
    )
    return res.data
  },

  getCustomerEntries: async (
    customerId: string,
    limit: number = 100,
    offset: number = 0
  ): Promise<CustomerLedgerEntry[]> => {
    const params = new URLSearchParams({
      customerId,
      limit: String(limit),
      offset: String(offset),
    })
    const res = await apiRequest<{ success: boolean; data: CustomerLedgerEntry[] }>(
      `/ledger/entries?${params.toString()}`
    )
    return Array.isArray(res.data) ? res.data : []
  },
}

export const feedApi = {
  listProducts: async (centerId?: string, search?: string): Promise<FeedProductOption[]> => {
    const { centerId: storedCenter } = getStoredOperatorAuth()
    const effectiveCenter =
      centerId ||
      (storedCenter && storedCenter.trim() !== SYNTHETIC_FALLBACK_CENTER_ID ? storedCenter.trim() : undefined)
    const params = new URLSearchParams()
    if (effectiveCenter) params.set('centerId', effectiveCenter)
    if (search && search.trim()) params.set('search', search.trim())
    const qs = params.toString() ? `?${params.toString()}` : ''
    const res = await apiRequest<{ success: boolean; data: FeedProductOption[] }>(`/feed/products${qs}`)
    return Array.isArray(res.data) ? res.data : []
  },

  listSales: async (paramsInput?: { customerId?: string; centerId?: string; limit?: number }): Promise<any[]> => {
    const { centerId: storedCenter } = getStoredOperatorAuth()
    const effectiveCenter =
      paramsInput?.centerId ||
      (storedCenter && storedCenter.trim() !== SYNTHETIC_FALLBACK_CENTER_ID ? storedCenter.trim() : undefined)
    const params = new URLSearchParams()
    if (paramsInput?.customerId) params.set('customerId', paramsInput.customerId)
    if (effectiveCenter) params.set('centerId', effectiveCenter)
    params.set('limit', String(paramsInput?.limit || 50))
    const res = await apiRequest<{ success: boolean; data: any[] }>(`/feed/sales?${params.toString()}`)
    return Array.isArray(res.data) ? res.data : []
  },

  recordSale: async (payload: {
    customerId: string
    productId: string
    quantity: number
    centerId?: string
    paymentMode: 'LEDGER_DEBIT' | 'CASH' | 'ONLINE'
    paymentReference?: string
    notes?: string
    idempotencyKey: string
  }): Promise<FeedSaleReceipt> => {
    const { dairyId, centerId: storedCenter } = getStoredOperatorAuth()
    const effectiveCenter =
      payload.centerId ||
      (storedCenter && storedCenter.trim() !== SYNTHETIC_FALLBACK_CENTER_ID ? storedCenter.trim() : undefined)
    const res = await apiRequest<{ success: boolean; data: FeedSaleReceipt }>('/feed/sales', {
      method: 'POST',
      headers: {
        'Idempotency-Key': payload.idempotencyKey,
      },
      body: JSON.stringify({
        customerId: payload.customerId,
        productId: payload.productId,
        quantity: payload.quantity,
        centerId: effectiveCenter,
        organizationId: dairyId || undefined,
        paymentMode: payload.paymentMode,
        paymentReference: payload.paymentReference || undefined,
        notes: payload.notes || undefined,
        idempotencyKey: payload.idempotencyKey,
      }),
    })
    return res.data
  },
}

export const syncApi = {
  bulkSync: async (
    payload: BulkCollectionSyncRequestDTO
  ): Promise<BulkCollectionSyncResponseDTO> => {
    return collectionsApi.bulkSync(payload)
  },

  pushBatch: async (batch: {
    deviceId?: string
    transactions: Array<{
      clientIntakeUuid: string
      sessionCode?: string
      customerId: string
      milkCategory: 'COW' | 'BUFFALO'
      weightLiters: number
      fatPercentage: number
      snfPercentage: number
      clrDensity?: number
      identificationMethod: 'FACE_YUNET_SFACE' | 'RFID_TAG' | 'MANUAL_SEARCH'
      idempotencyKey?: string
    }>
  }): Promise<{
    total: number
    succeeded: number
    failed: number
    items: Array<{
      clientIntakeUuid: string
      success: boolean
      error?: string
      transactionId?: string
      receiptNumber?: string
      isIdempotentReplay?: boolean
    }>
  }> => {
    const res = await apiRequest<{ success: boolean; data: any }>('/sync/transactions', {
      method: 'POST',
      body: JSON.stringify(batch),
    })
    return res.data
  },
}

export const devicesApi = {
  listRegisteredDevices: async (
    centerId?: string | null
  ): Promise<
    Array<{
      id: string
      deviceId: string
      deviceName: string
      organizationId: string
      centerId: string | null
      status: string
      firmwareVersion: string | null
      revoked: boolean
      paired: boolean
    }>
  > => {
    const { dairyId, centerId: storedCenterId } = getStoredOperatorAuth()
    const targetCenter =
      centerId !== undefined
        ? centerId
        : storedCenterId && storedCenterId !== SYNTHETIC_FALLBACK_CENTER_ID
          ? storedCenterId
          : null
    const qs = targetCenter ? `?centerId=${encodeURIComponent(targetCenter)}` : ''
    const res = await apiRequest<{ success: boolean; data: any[] }>(`/devices${qs}`)
    const rows = Array.isArray(res.data) ? res.data : []
    return rows.map((d: any) => {
      const status = String(d.status || 'UNKNOWN').toUpperCase()
      return {
        id: String(d.id || d.deviceId || ''),
        deviceId: String(d.deviceId || ''),
        deviceName: String(d.deviceName || d.deviceId || 'Device'),
        organizationId: String(d.dairyId || dairyId || ''),
        centerId: d.centerId ? String(d.centerId) : null,
        status,
        firmwareVersion: d.firmwareVersion ? String(d.firmwareVersion) : null,
        revoked: status === 'REVOKED' || status === 'BLOCKED',
        paired: !['REVOKED', 'BLOCKED', 'PENDING', 'UNPAIRED', 'DECOMMISSIONED'].includes(status),
      }
    })
  },
}
