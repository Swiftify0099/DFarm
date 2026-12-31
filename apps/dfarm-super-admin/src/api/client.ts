import type {
  DairyTenant,
  CreateDairyPayload,
  SuspendDairyPayload,
  ReactivateDairyPayload,
  UpdateDairyConfigPayload,
  DairyAdminAccount,
  TransferAdminPayload,
  ResendInvitationPayload,
  SuperAdminSession,
  RequestOtpPayload,
  RequestOtpResponse,
  VerifyOtpPayload,
  PlatformAlert,
  AcknowledgeAlertPayload,
  ResolveAlertPayload,
  AuditLogEntry,
  AuditLogFilter,
  PlatformHealthSummary,
  SupportSession,
  RequestSupportSessionPayload,
  RevokeSupportSessionPayload,
  PlatformReportResult,
  ReportFilter,
  SuperAdminUser,
  EmailDeliveryStatus,
} from '@/types'
import type { DashboardMetrics, GlobalAnalytics, DairyListQuery, AdminListQuery } from './contracts'

/**
 * Resolves the canonical API base URL with safe normalization.
 * Handles trailing slashes, ensures /api/v1 prefix, and protects against silent localhost fallbacks.
 */
export const getApiBaseUrl = (): string => {
  const envUrl = (
    (import.meta as any).env?.VITE_API_BASE_URL ||
    (import.meta as any).env?.VITE_API_URL ||
    ''
  ).trim()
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

const getApiRoot = getApiBaseUrl

const SUPER_ADMIN_SESSION_KEY = 'dfarm_super_admin_session'
export const SUPER_ADMIN_AUTH_EXPIRED_EVENT = 'dfarm:super-admin-auth-expired'

let memorySuperAdminSession: SuperAdminSession | null = null

function readStoredSuperAdminSession(): SuperAdminSession | null {
  if (memorySuperAdminSession?.token) {
    return memorySuperAdminSession
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      const fromSession = sessionStorage.getItem(SUPER_ADMIN_SESSION_KEY)
      if (fromSession) {
        const parsed = JSON.parse(fromSession) as SuperAdminSession
        if (parsed?.token) {
          memorySuperAdminSession = parsed
          return parsed
        }
      }
    }
  } catch {}
  // One-time safe migration/scrub if a legacy session or test harness seeded localStorage
  try {
    if (typeof localStorage !== 'undefined') {
      const legacy = localStorage.getItem(SUPER_ADMIN_SESSION_KEY)
      if (legacy) {
        localStorage.removeItem(SUPER_ADMIN_SESSION_KEY)
        const parsed = JSON.parse(legacy) as SuperAdminSession
        if (parsed?.token) {
          memorySuperAdminSession = parsed
          try {
            if (typeof sessionStorage !== 'undefined') {
              sessionStorage.setItem(SUPER_ADMIN_SESSION_KEY, JSON.stringify(parsed))
            }
          } catch {}
          return parsed
        }
      }
    }
  } catch {}
  return null
}

function writeStoredSuperAdminSession(session: SuperAdminSession): void {
  memorySuperAdminSession = session
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(SUPER_ADMIN_SESSION_KEY, JSON.stringify(session))
    }
  } catch {}
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(SUPER_ADMIN_SESSION_KEY)
    }
  } catch {}
}

function clearSuperAdminSessionStorage(): void {
  memorySuperAdminSession = null
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(SUPER_ADMIN_SESSION_KEY)
    }
  } catch {}
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(SUPER_ADMIN_SESSION_KEY)
    }
  } catch {}
}

function notifySuperAdminAuthExpired(): void {
  clearSuperAdminSessionStorage()
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SUPER_ADMIN_AUTH_EXPIRED_EVENT))
  }
}

// Authenticated headers helper
const getAuthHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const session = readStoredSuperAdminSession()
  if (session?.token) {
    headers['Authorization'] = `Bearer ${session.token}`
  }
  return headers
}

// Resilient fast fetch with environment-aware timeouts (fast abort in tests, generous in production)
const globalProc = (globalThis as any).process
const isTestEnv = typeof globalProc !== 'undefined' && (globalProc?.env?.NODE_ENV === 'test' || Boolean(globalProc?.env?.VITEST))
const safeFetch = async (url: string, options: RequestInit = {}, timeoutMs = isTestEnv ? 400 : 15000): Promise<Response> => {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort(
      typeof DOMException !== 'undefined'
        ? new DOMException(`Request timed out after ${Math.round(timeoutMs / 1000)}s`, 'TimeoutError')
        : undefined
    )
  }, timeoutMs)
  try {
    const res = await fetch(url, { ...options, signal: controller.signal })
    clearTimeout(timer)
    return res
  } catch (err) {
    clearTimeout(timer)
    if (timedOut || controller.signal.aborted) {
      throw new Error(
        `Request timed out after ${Math.round(timeoutMs / 1000)}s waiting for the server. Please check the directory or refresh before retrying.`
      )
    }
    throw err
  }
}

function extractApiErrorMessage(body: any, fallback: string): string {
  return (
    body?.error?.message ||
    (typeof body?.error === 'string' ? body.error : undefined) ||
    body?.message ||
    fallback
  )
}

function buildApiError(body: any, fallback: string, status?: number): Error {
  const msg = extractApiErrorMessage(body, status ? `${fallback} (${status})` : fallback)
  const err: any = new Error(msg)
  const errCode = body?.error?.code || body?.errorCode || body?.code
  if (errCode) err.code = String(errCode)
  if (body?.error?.details) err.details = body.error.details
  if (typeof status === 'number') err.status = status
  if (body?.data) {
    err.data = body.data
    if (body.data.existingDairyId) err.existingDairyId = body.data.existingDairyId
    if (body.data.existingDairyCode) err.existingDairyCode = body.data.existingDairyCode
  }
  return err
}

let inFlightSuperAdminRefresh: Promise<{ token: string | null; rejected: boolean }> | null = null

export async function refreshSuperAdminAccessToken(): Promise<{ token: string | null; rejected: boolean }> {
  if (inFlightSuperAdminRefresh) return inFlightSuperAdminRefresh

  inFlightSuperAdminRefresh = (async () => {
    const session = readStoredSuperAdminSession()

    if (!session?.refreshToken) {
      return { token: null, rejected: true }
    }

    try {
      const res = await safeFetch(`${getApiRoot()}/auth/refresh-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: session.refreshToken }),
      })

      if (res.status === 401 || res.status === 403) {
        return { token: null, rejected: true }
      }
      if (!res.ok) {
        return { token: null, rejected: false }
      }

      const data = await res.json().catch(() => null)
      const nextToken: string | undefined = data?.token || data?.accessToken
      if (!nextToken) {
        return { token: null, rejected: false }
      }

      const nextExpiresAt =
        data?.expiresAt ||
        (typeof data?.expiresIn === 'number'
          ? new Date(Date.now() + data.expiresIn * 1000).toISOString()
          : session.expiresAt)

      const updated: SuperAdminSession = {
        ...session,
        token: nextToken,
        refreshToken: data?.refreshToken || session.refreshToken,
        expiresAt: nextExpiresAt,
      }
      writeStoredSuperAdminSession(updated)
      return { token: nextToken, rejected: false }
    } catch {
      return { token: null, rejected: false }
    }
  })()

  try {
    return await inFlightSuperAdminRefresh
  } finally {
    inFlightSuperAdminRefresh = null
  }
}

export async function authorizedSafeFetch(
  url: string,
  options: RequestInit & { _retriedAfterRefresh?: boolean } = {},
  timeoutMs?: number
): Promise<Response> {
  const { _retriedAfterRefresh = false, ...fetchOptions } = options
  const res = await safeFetch(url, fetchOptions, timeoutMs)

  if (res.status === 401 && !_retriedAfterRefresh) {
    const refreshResult = await refreshSuperAdminAccessToken()
    if (refreshResult.token) {
      const mergedHeaders = {
        ...(fetchOptions.headers as Record<string, string> | undefined),
        ...getAuthHeaders(),
        Authorization: `Bearer ${refreshResult.token}`,
      }
      return authorizedSafeFetch(
        url,
        {
          ...fetchOptions,
          headers: mergedHeaders,
          _retriedAfterRefresh: true,
        },
        timeoutMs
      )
    }
    if (refreshResult.rejected) {
      notifySuperAdminAuthExpired()
    }
  }

  return res
}

async function fetchJsonOrThrow(
  url: string,
  options: RequestInit = {},
  fallbackError = 'Request failed',
  timeoutMs?: number
): Promise<any> {
  const res = await authorizedSafeFetch(url, options, timeoutMs)
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    throw buildApiError(body, fallbackError, res.status)
  }
  return body
}

export const apiClient = {
  // ============================================================================
  // 1. Authentication & Session
  // ============================================================================
  async requestOtp(payload: RequestOtpPayload): Promise<RequestOtpResponse> {
    const apiRoot = getApiRoot()
    const res = await safeFetch(`${apiRoot}/auth/super-admin/otp/request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-App': 'dfarm-super-admin',
      },
      body: JSON.stringify({ mobileNumber: payload.mobile, portal: 'dfarm-super-admin' }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new Error(data.message || data.error || 'Failed to dispatch Super Admin OTP via Dove / ExpertSkill')
    }
    return {
      success: true,
      message: data.message || `OTP dispatched to +91 ${payload.mobile}`,
      requestId: data.requestId || 'otp-' + Date.now(),
      expiresInSeconds: Number(data.expiresInSeconds || 300),
      devOtpHint: data.previewOtp,
    }
  },

  async verifyOtp(payload: VerifyOtpPayload): Promise<SuperAdminSession> {
    const apiRoot = getApiRoot()
    const res = await safeFetch(`${apiRoot}/auth/super-admin/otp/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-App': 'dfarm-super-admin',
      },
      body: JSON.stringify({ mobileNumber: payload.mobile, otp: payload.otp, portal: 'dfarm-super-admin' }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new Error(data.message || data.error || 'Invalid or expired OTP')
    }
    if (!data?.token || !data?.user?.id) {
      throw new Error('Authentication server returned an incomplete Super Admin session payload.')
    }

    const session: SuperAdminSession = {
      token: data.token,
      refreshToken: data.refreshToken,
      user: {
        id: data.user.id,
        fullName: data.user.fullName || data.user.name || '',
        mobile: data.user.mobile || payload.mobile,
        email: data.user.email || '',
        roleTitle: data.user.roleTitle || 'Platform Administrator',
        permissions: Array.isArray(data.user.permissions) ? data.user.permissions : [],
        status: data.user.status || 'active',
        createdAt: data.user.createdAt || new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      },
      expiresAt:
        data.expiresAt ||
        new Date(Date.now() + (typeof data.expiresIn === 'number' ? data.expiresIn : 24 * 3600) * 1000).toISOString(),
    }

    writeStoredSuperAdminSession(session)
    return session
  },

  async getActiveSession(): Promise<SuperAdminSession | null> {
    try {
      const session = readStoredSuperAdminSession()
      if (!session) return null
      if (!session?.token || !session?.expiresAt || new Date(session.expiresAt) <= new Date()) {
        clearSuperAdminSessionStorage()
        return null
      }

      // Verify stored token against authoritative dedicated backend /auth/super-admin/me
      try {
        const res = await authorizedSafeFetch(`${getApiRoot()}/auth/super-admin/me`, {
          headers: {
            ...getAuthHeaders(),
            'X-Client-App': 'dfarm-super-admin',
          },
        })
        if (res.status === 401 || res.status === 403) {
          clearSuperAdminSessionStorage()
          return null
        }
        return readStoredSuperAdminSession()
      } catch {
        // Network timeout or transient error: preserve unexpired local session
        return session
      }
    } catch {}
    return null
  },

  async logout(): Promise<{ serverRevoked: boolean; warning?: string }> {
    const authHeaders = getAuthHeaders()
    const refreshToken = readStoredSuperAdminSession()?.refreshToken
    clearSuperAdminSessionStorage()
    if (authHeaders['Authorization'] || refreshToken) {
      try {
        const res = await safeFetch(`${getApiRoot()}/auth/logout`, {
          method: 'POST',
          headers: {
            ...authHeaders,
            'X-Client-App': 'dfarm-super-admin',
          },
          body: JSON.stringify({ refreshToken }),
        })
        if (!res.ok) {
          const warning = `Server-side session revocation failed (HTTP ${res.status}). Local session cleared.`
          console.warn(warning)
          return { serverRevoked: false, warning }
        }
        return { serverRevoked: true }
      } catch {
        const warning = 'Server-side session revocation unreachable. Local session cleared.'
        console.warn(warning)
        return { serverRevoked: false, warning }
      }
    }
    return { serverRevoked: true }
  },

  async getPlatformUsers(): Promise<SuperAdminUser[]> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/users`,
      { headers: getAuthHeaders() },
      'Failed to load platform administrators'
    )
    if (!body?.success || !Array.isArray(body.data)) {
      throw new Error(body?.error || 'Invalid platform users response from backend')
    }
    return body.data
  },

  // ============================================================================
  // 2. Dashboard KPI Metrics & Analytics
  // ============================================================================
  async getDashboardMetrics(): Promise<DashboardMetrics> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/dashboard/metrics`,
      { headers: getAuthHeaders() },
      'Failed to load platform dashboard metrics'
    )
    if (!body?.success || !body.data) {
      throw buildApiError(body, 'Invalid dashboard metrics response from backend')
    }
    return body.data
  },

  async getGlobalAnalytics(): Promise<GlobalAnalytics> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/dashboard/analytics`,
      { headers: getAuthHeaders() },
      'Failed to load global analytics'
    )
    if (!body?.success || !body.data) {
      throw buildApiError(body, 'Invalid global analytics response from backend')
    }
    return body.data
  },

  // ============================================================================
  // 3. Dairy Tenants Management & Provisioning
  // ============================================================================
  async getDairies(params?: DairyListQuery): Promise<DairyTenant[]> {
    const query = new URLSearchParams()
    if (params?.search) query.set('search', params.search)
    if (params?.status) query.set('status', params.status)
    if (params?.state) query.set('state', params.state)

    const url = `${getApiRoot()}/dairies${query.toString() ? '?' + query.toString() : ''}`
    const body = await fetchJsonOrThrow(url, { headers: getAuthHeaders() }, 'Failed to fetch dairy tenants')
    if (!body?.success || !Array.isArray(body.data)) {
      throw buildApiError(body, 'Invalid dairy tenants response from backend')
    }
    return body.data
  },

  async getDairyById(id: string): Promise<DairyTenant> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/dairies/${encodeURIComponent(id)}`,
      { headers: getAuthHeaders() },
      `Failed to fetch dairy tenant "${id}"`
    )
    const dairy = body?.data || body?.dairy
    if (!body?.success || !dairy) {
      throw new Error(body?.error || `Dairy tenant with ID "${id}" was not found.`)
    }
    return dairy
  },

  async updateDairyLocation(
    dairyId: string,
    locationData: {
      latitude: number
      longitude: number
      formattedAddress?: string
      addressLine1?: string
      district?: string
      state?: string
      pincode?: string
      villageLocality?: string
    },
    _actor?: SuperAdminUser
  ): Promise<DairyTenant> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/dairies/${encodeURIComponent(dairyId)}/location`,
      {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify(locationData),
      },
      'Failed to update dairy location'
    )
    const updated = body?.dairy || body?.data
    if (!body?.success || !updated) {
      throw new Error(body?.error || 'Backend did not return updated dairy location')
    }
    return updated
  },

  async createDairy(
    payload: CreateDairyPayload & { bankDetails?: { bankName: string; accountNumber: string; ifscCode: string; accountHolderName: string } },
    _actor: SuperAdminUser
  ): Promise<{
    dairy: DairyTenant
    admin: DairyAdminAccount
    inviteLink: string
    emailDelivery?: Partial<EmailDeliveryStatus> | null
  }> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/dairies`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      'Failed to create dairy tenant',
      isTestEnv ? 400 : 60000
    )
    if (!body?.success || !body.data?.dairy || !body.data?.admin) {
      throw new Error(body?.error || 'Backend returned incomplete dairy creation response')
    }
    return {
      dairy: body.data.dairy,
      admin: body.data.admin,
      inviteLink: body.data.activationLink || body.data.inviteLink || body.data.activationPortalUrl || '',
      emailDelivery: body.data.emailDelivery || null,
    }
  },

  async retryTenantProvisioning(dairyId: string): Promise<any> {
    return fetchJsonOrThrow(
      `${getApiRoot()}/dairies/${encodeURIComponent(dairyId)}/retry-provisioning`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
      },
      'Failed to retry tenant database provisioning.'
    )
  },

  async syncTenantFoundation(dairyId: string): Promise<any> {
    return fetchJsonOrThrow(
      `${getApiRoot()}/dairies/${encodeURIComponent(dairyId)}/sync-foundation`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
      },
      'Failed to synchronize tenant collection centers and configuration.'
    )
  },

  async suspendDairy(payload: SuspendDairyPayload, actor: SuperAdminUser): Promise<DairyTenant> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/dairies/${encodeURIComponent(payload.dairyId)}/suspend`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ reason: payload.reason, actorId: actor.id }),
      },
      'Failed to suspend dairy tenant'
    )
    if (!body?.success || !body.data) {
      throw new Error(body?.error || 'Backend did not confirm dairy suspension')
    }
    return body.data
  },

  async reactivateDairy(payload: ReactivateDairyPayload, actor: SuperAdminUser): Promise<DairyTenant> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/dairies/${encodeURIComponent(payload.dairyId)}/reactivate`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ reason: payload.reason, actorId: actor.id }),
      },
      'Failed to reactivate dairy tenant'
    )
    if (!body?.success || !body.data) {
      throw new Error(body?.error || 'Backend did not confirm dairy reactivation')
    }
    return body.data
  },

  async updateDairyConfig(payload: UpdateDairyConfigPayload, actor: SuperAdminUser): Promise<DairyTenant> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/dairies/${encodeURIComponent(payload.dairyId)}/config`,
      {
        method: 'PATCH',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          timezone: payload.configuration?.timezone,
          morningShiftStartHour: payload.configuration?.morningShiftStartHour,
          morningShiftEndHour: payload.configuration?.morningShiftEndHour,
          measurementConfig: payload.configuration?.measurementConfig,
          actorId: actor.id,
        }),
      },
      'Failed to update dairy configuration'
    )
    if (!body?.success || !body.data) {
      throw new Error(body?.error || 'Backend did not confirm dairy configuration update')
    }
    return body.data
  },

  async getDairyMeasurementConfig(dairyId: string): Promise<{
    activeConfig: any
    history: any[]
    source?: string
    diagnostics?: Record<string, any>
  }> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/dairies/${encodeURIComponent(dairyId)}/measurement-config`,
      { headers: getAuthHeaders() },
      'Failed to fetch measurement configuration'
    )
    return body.data
  },

  async updateDairyMeasurementConfig(dairyId: string, config: Record<string, any>): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/dairies/${encodeURIComponent(dairyId)}/measurement-config`,
      {
        method: 'PUT',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(config),
      },
      'Failed to save measurement configuration'
    )
    return body.data
  },

  async deprovisionDairy(
    payload: { dairyId: string; confirmDairyCode: string; reason: string },
    actor: SuperAdminUser
  ): Promise<{ success: boolean; message: string }> {
    return fetchJsonOrThrow(
      `${getApiRoot()}/dairies/${encodeURIComponent(payload.dairyId)}/deprovision`,
      {
        method: 'DELETE',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          confirmDairyCode: payload.confirmDairyCode,
          reason: payload.reason,
          actorId: actor.id,
        }),
      },
      'Failed to deprovision dairy'
    )
  },

  // ============================================================================
  // 4. Primary Dairy Admin Accounts
  // ============================================================================
  async getAdmins(params?: AdminListQuery): Promise<DairyAdminAccount[]> {
    const query = new URLSearchParams()
    if (params?.search) query.set('search', params.search)
    if (params?.dairyId) query.set('dairyId', params.dairyId)
    if (params?.status) query.set('status', params.status)

    const url = `${getApiRoot()}/super-admin/admins${query.toString() ? '?' + query.toString() : ''}`
    const body = await fetchJsonOrThrow(url, { headers: getAuthHeaders() }, 'Failed to load dairy administrators')
    if (!body?.success || !Array.isArray(body.data)) {
      throw new Error(body?.error || 'Invalid dairy administrators response from backend')
    }
    return body.data
  },

  async resendInvitation(payload: ResendInvitationPayload, _actor: SuperAdminUser): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/dairies/invitations/resend`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ adminId: payload.adminId }),
      },
      'Failed to resend invitation',
      isTestEnv ? 400 : 25000
    )
    return body?.data || body
  },

  async directActivatePrimaryAdmin(dairyId: string, adminId?: string): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/dairies/${encodeURIComponent(dairyId)}/activate-admin`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(adminId ? { adminId } : {}),
      },
      'Failed to directly activate Primary Dairy Admin',
      isTestEnv ? 400 : 25000
    )
    return body?.data || body
  },

  async transferPrimaryAdmin(_payload: TransferAdminPayload, _actor: SuperAdminUser): Promise<{ dairy: DairyTenant; newAdmin: DairyAdminAccount }> {
    throw new Error('Primary administrator transfer endpoint is not enabled on the backend.')
  },

  // ============================================================================
  // 5. Activation Workflow
  // ============================================================================
  async getActivationLink(_dairyId: string, _adminId?: string): Promise<{ inviteLink: string; rawToken: string }> {
    throw new Error('Existing activation tokens are hashed at rest and cannot be retrieved. Use Resend Invitation to generate a fresh single-use link.')
  },

  async validateActivationToken(token?: string, dairyCode?: string) {
    const query = new URLSearchParams()
    if (token) query.set('token', token)
    if (dairyCode) query.set('dairyCode', dairyCode)
    const res = await safeFetch(`${getApiRoot()}/dairies/invitations/validate?${query.toString()}`)
    const body = await res.json().catch(() => null)
    if (res.ok && body && (body.code === 'VALID' || body.data)) {
      return body
    }
    if (
      (res.status === 400 || res.status === 404) &&
      body &&
      (body.code === 'ALREADY_CONSUMED' ||
        body.code === 'INVITATION_REVOKED' ||
        body.code === 'INVITATION_EXPIRED' ||
        body.code === 'EXPIRED' ||
        body.code === 'TOKEN_EXPIRED' ||
        body.code === 'TOKEN_INVALID' ||
        body.code === 'INVALID_TOKEN' ||
        body.code === 'INVALID_INVITATION_STATE')
    ) {
      return body
    }
    throw new Error(body?.error || body?.message || `Failed to validate activation token (${res.status})`)
  },

  async requestActivationOtp(token?: string, dairyCode?: string) {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/dairies/invitations/otp/request`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, dairyCode }),
      },
      'Failed to request activation OTP'
    )
    if (!body?.success) {
      throw new Error(body?.error || body?.message || 'Activation OTP dispatch failed')
    }
    return body
  },

  async activatePrimaryAdmin(token?: string, otp?: string, dairyCode?: string) {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/dairies/invitations/activate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, otp, dairyCode }),
      },
      'Failed to activate Primary Dairy Admin account'
    )
    if (!body?.success && !body?.data) {
      throw new Error(body?.error || body?.message || 'Activation failed')
    }
    return {
      success: true,
      ...(body?.data || {}),
      dairyCode: body?.data?.dairyCode || dairyCode,
    }
  },

  // ============================================================================
  // 6. Monitoring & Health
  // ============================================================================
  async getPlatformHealth(): Promise<PlatformHealthSummary> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/health`,
      { headers: getAuthHeaders() },
      'Failed to load platform health'
    )
    if (!body?.success || !body.data) {
      throw new Error(body?.error || 'Invalid platform health response from backend')
    }
    return body.data
  },

  // ============================================================================
  // 7. Platform Alerts
  // ============================================================================
  async getAlerts(params?: { severity?: string; status?: string }): Promise<PlatformAlert[]> {
    const query = new URLSearchParams()
    if (params?.severity) query.set('severity', params.severity)
    if (params?.status) query.set('status', params.status)

    const url = `${getApiRoot()}/super-admin/alerts${query.toString() ? '?' + query.toString() : ''}`
    const body = await fetchJsonOrThrow(url, { headers: getAuthHeaders() }, 'Failed to fetch platform alerts')
    if (!body?.success || !Array.isArray(body.data)) {
      throw buildApiError(body, 'Invalid platform alerts response from backend')
    }
    return body.data
  },

  async acknowledgeAlert(payload: AcknowledgeAlertPayload, _actor: SuperAdminUser): Promise<PlatformAlert> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/alerts/${encodeURIComponent(payload.alertId)}/acknowledge`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
      },
      'Failed to acknowledge alert'
    )
    if (!body?.success || !body.data) {
      throw new Error(body?.error || 'Backend did not confirm alert acknowledgment')
    }
    return body.data
  },

  async resolveAlert(payload: ResolveAlertPayload, _actor: SuperAdminUser): Promise<PlatformAlert> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/alerts/${encodeURIComponent(payload.alertId)}/resolve`,
      {
        method: 'POST',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ resolutionNotes: payload.resolutionNotes }),
      },
      'Failed to resolve alert'
    )
    if (!body?.success || !body.data) {
      throw new Error(body?.error || 'Backend did not confirm alert resolution')
    }
    return body.data
  },

  // ============================================================================
  // 8. Immutable Audit Trail Ledger
  // ============================================================================
  async getAuditLogs(filter?: AuditLogFilter): Promise<AuditLogEntry[]> {
    const query = new URLSearchParams()
    if (filter?.action && filter.action !== ('all' as any)) query.set('action', filter.action)
    if (filter?.targetType && filter.targetType !== ('all' as any)) query.set('entityType', filter.targetType)
    if (filter?.dairyId) query.set('dairyId', filter.dairyId)
    if (filter?.search?.trim()) query.set('search', filter.search.trim())

    const url = `${getApiRoot()}/super-admin/audit${query.toString() ? '?' + query.toString() : ''}`
    const body = await fetchJsonOrThrow(url, { headers: getAuthHeaders() }, 'Failed to fetch audit logs')
    if (!body?.success || !Array.isArray(body.data)) {
      throw buildApiError(body, 'Invalid audit logs response from backend')
    }
    return body.data.map((raw: any) => {
      const action = String(raw.action || 'UNKNOWN_ACTION')
      const outcomeRaw = String(raw.outcome || raw.status || 'success').toLowerCase()
      const details = raw.details && typeof raw.details === 'object' ? raw.details : {}
      const targetType = String(raw.targetType || raw.entityType || 'PLATFORM')
      const targetId = String(raw.targetId || raw.entityId || '—')
      return {
        ...raw,
        id: String(raw.id || ''),
        timestamp: raw.timestamp || raw.createdAt || new Date().toISOString(),
        action,
        actionDescription: raw.actionDescription || action.replace(/_/g, ' '),
        actorId: String(raw.actorId || ''),
        actorName: raw.actorName || raw.actorRole || 'Platform Administrator',
        actorMobile: raw.actorMobile || '',
        dairyId: raw.dairyId || details.dairyId || (targetType.toUpperCase() === 'ORGANIZATION' ? targetId : undefined),
        dairyName: raw.dairyName || details.dairyName || undefined,
        targetType,
        targetId,
        outcome: outcomeRaw === 'failure' || outcomeRaw === 'failed' || outcomeRaw === 'error' ? 'failure' : 'success',
        ipAddress: raw.ipAddress || '—',
        metadata: raw.metadata || details,
      } as AuditLogEntry
    })
  },

  // ============================================================================
  // 9. Controlled Diagnostic Support Access
  // ============================================================================
  async getActiveSupportSession(): Promise<SupportSession | null> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/support/active`,
      { headers: getAuthHeaders() },
      'Failed to fetch active support session'
    )
    if (!body?.success) {
      throw new Error(body?.error || 'Invalid active support session response')
    }
    return body.data ?? null
  },

  async getAllSupportSessions(): Promise<SupportSession[]> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/support/sessions`,
      { headers: getAuthHeaders() },
      'Failed to fetch support sessions'
    )
    if (!body?.success || !Array.isArray(body.data)) {
      throw new Error(body?.error || 'Invalid support sessions response')
    }
    return body.data
  },

  async requestSupportSession(payload: RequestSupportSessionPayload, _actor: SuperAdminUser): Promise<SupportSession> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/support/sessions`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      'Failed to request diagnostic support session'
    )
    if (!body?.success || !body.data) {
      throw new Error(body?.error || 'Backend did not return created support session')
    }
    return body.data
  },

  async revokeSupportSession(payload: RevokeSupportSessionPayload, _actor: SuperAdminUser): Promise<SupportSession> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/support/sessions/${encodeURIComponent(payload.sessionId)}/revoke`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ reason: payload.reason }),
      },
      'Failed to revoke diagnostic support session'
    )
    if (!body?.success || !body.data) {
      throw new Error(body?.error || 'Backend did not confirm support session revocation')
    }
    return body.data
  },

  // ============================================================================
  // 9b. Platform Support Ticket Queue (Strictly Escalated Tickets Only)
  // ============================================================================
  async listEscalatedSupportTickets(params?: {
    dairyId?: string
    priority?: string
    platformQueueStatus?: string
  }) {
    const q = new URLSearchParams()
    if (params?.dairyId) q.set('dairyId', params.dairyId)
    if (params?.priority && params.priority !== 'ALL') q.set('priority', params.priority)
    if (params?.platformQueueStatus && params.platformQueueStatus !== 'ALL') {
      q.set('platformQueueStatus', params.platformQueueStatus)
    }
    const qStr = q.toString() ? `?${q.toString()}` : ''
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/support-tickets${qStr}`,
      { headers: getAuthHeaders() },
      'Failed to fetch platform escalated support tickets'
    )
    return Array.isArray(body?.data) ? body.data : []
  },

  async getEscalatedSupportTicketDetail(organizationId: string, ticketId: string) {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/support-tickets/${encodeURIComponent(organizationId)}/${encodeURIComponent(ticketId)}`,
      { headers: getAuthHeaders() },
      'Failed to load platform support ticket detail'
    )
    return body.data
  },

  async replyEscalatedSupportTicket(
    organizationId: string,
    ticketId: string,
    payload: { message: string; shareWithDairyOnly?: boolean; requestAdditionalInfo?: boolean }
  ) {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/support-tickets/${encodeURIComponent(organizationId)}/${encodeURIComponent(ticketId)}/reply`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      'Failed to post platform support reply'
    )
    return body.data
  },

  async escalatePlatformTicketTeam(
    organizationId: string,
    ticketId: string,
    payload: { platformTeam: 'L1_SUPPORT' | 'L2_HARDWARE' | 'L2_BILLING_SYNC' | 'L3_ENGINEERING'; reason: string }
  ) {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/support-tickets/${encodeURIComponent(organizationId)}/${encodeURIComponent(ticketId)}/escalate`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      'Failed to escalate ticket to platform engineering team'
    )
    return body.data
  },

  async resolvePlatformSupportTicket(organizationId: string, ticketId: string, resolutionNote: string) {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/support-tickets/${encodeURIComponent(organizationId)}/${encodeURIComponent(ticketId)}/resolve`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ resolutionNote }),
      },
      'Failed to resolve platform support ticket'
    )
    return body.data
  },

  // ============================================================================
  // 10. Platform Aggregate Reports
  // ============================================================================
  async generateReport(filter: ReportFilter, _actor: SuperAdminUser): Promise<PlatformReportResult> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/reports/generate`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(filter),
      },
      'Failed to generate platform report'
    )
    if (!body?.success || !body.data) {
      throw new Error(body?.error || 'Backend did not return report results')
    }
    return body.data
  },

  // ============================================================================
  // 11. Central Hardware Inventory
  // ============================================================================
  async getHardware(params?: { status?: string; category?: string; dairyId?: string }): Promise<any[]> {
    const query = new URLSearchParams()
    if (params?.status) query.set('status', params.status)
    if (params?.category) query.set('category', params.category)
    if (params?.dairyId) query.set('dairyId', params.dairyId)

    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/hardware${query.toString() ? '?' + query.toString() : ''}`,
      { headers: getAuthHeaders() },
      'Failed to fetch hardware inventory'
    )
    if (!Array.isArray(body?.data)) {
      throw new Error(body?.error || 'Invalid hardware inventory response')
    }
    return body.data
  },

  async registerHardware(payload: {
    serialNumber: string
    deviceCategory: string
    manufacturer: string
    model: string
    warrantyUntil?: string
    notes?: string
  }): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/hardware`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      'Failed to register hardware unit'
    )
    if (!body?.data) throw new Error(body?.error || 'Backend did not return registered device')
    return body.data
  },

  async assignHardware(deviceId: string, dairyId: string, notes?: string): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/hardware/${encodeURIComponent(deviceId)}/assign`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ dairyId, notes }),
      },
      'Failed to assign hardware unit'
    )
    if (!body?.data) throw new Error(body?.error || 'Backend did not confirm hardware assignment')
    return body.data
  },

  async unassignHardware(deviceId: string, notes?: string): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/hardware/${encodeURIComponent(deviceId)}/unassign`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ notes }),
      },
      'Failed to unassign hardware unit'
    )
    if (!body?.data) throw new Error(body?.error || 'Backend did not confirm hardware unassignment')
    return body.data
  },

  async updateHardwareStatus(deviceId: string, status: string, notes?: string): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/hardware/${encodeURIComponent(deviceId)}/status`,
      {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ status, notes }),
      },
      'Failed to update hardware status'
    )
    if (!body?.data) throw new Error(body?.error || 'Backend did not confirm hardware status update')
    return body.data
  },

  // ============================================================================
  // 12. Central AMC Plans & Subscriptions (Razorpay Verified)
  // ============================================================================
  async getAmcPlans(): Promise<any[]> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/amc/plans`,
      { headers: getAuthHeaders() },
      'Failed to fetch AMC plans'
    )
    if (!Array.isArray(body?.data)) throw new Error(body?.error || 'Invalid AMC plans response')
    return body.data
  },

  async createAmcPlan(payload: {
    name: string
    durationMonths: number
    priceInr: number
    description?: string
    gracePeriodDays?: number
    renewalWarningDays?: number
    collectionExpiryPolicy?: 'ALLOW_WITH_WARNING' | 'READ_ONLY' | 'BLOCK'
    dairyAdminExpiryPolicy?: 'ALLOW_WITH_WARNING' | 'READ_ONLY' | 'BLOCK'
  }): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/amc/plans`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      'Failed to create AMC plan'
    )
    if (!body?.data) throw new Error(body?.error || 'Backend did not return created AMC plan')
    return body.data
  },

  async updateAmcPlanPolicy(
    planId: string,
    payload: {
      gracePeriodDays?: number
      renewalWarningDays?: number
      collectionExpiryPolicy?: 'ALLOW_WITH_WARNING' | 'READ_ONLY' | 'BLOCK'
      dairyAdminExpiryPolicy?: 'ALLOW_WITH_WARNING' | 'READ_ONLY' | 'BLOCK'
      reason?: string
    }
  ): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/amc/plans/${encodeURIComponent(planId)}/policy`,
      {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      'Failed to update AMC plan policy'
    )
    return body.data
  },

  async getAmcSubscriptions(dairyId?: string): Promise<any[]> {
    const query = dairyId ? `?dairyId=${encodeURIComponent(dairyId)}` : ''
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/amc/subscriptions${query}`,
      { headers: getAuthHeaders() },
      'Failed to fetch AMC subscriptions'
    )
    if (!Array.isArray(body?.data)) throw new Error(body?.error || 'Invalid AMC subscriptions response')
    return body.data
  },

  async createAmcSubscription(payload: {
    dairyId: string
    planId: string
    startDate?: string
    gracePeriodDays?: number
    renewalWarningDays?: number
    collectionExpiryPolicy?: 'ALLOW_WITH_WARNING' | 'READ_ONLY' | 'BLOCK'
    dairyAdminExpiryPolicy?: 'ALLOW_WITH_WARNING' | 'READ_ONLY' | 'BLOCK'
    activateImmediately?: boolean
    paymentReference?: string
    activationNotes?: string
  }): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/amc/subscriptions`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      'Failed to create AMC subscription'
    )
    if (!body?.data) throw new Error(body?.error || 'Backend did not return created AMC subscription')
    return body.data
  },

  async activateAmcSubscription(
    subscriptionId: string,
    payload: { paymentReference?: string; reason?: string; startDate?: string; expiryDate?: string } = {}
  ): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/amc/subscriptions/${encodeURIComponent(subscriptionId)}/activate`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      'Failed to activate AMC subscription'
    )
    if (!body?.data) throw new Error(body?.error || 'Backend did not confirm AMC activation')
    return body.data
  },

  async getDairyEntitlement(dairyId: string): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/dairies/${encodeURIComponent(dairyId)}/entitlement`,
      {
        headers: getAuthHeaders(),
      },
      'Failed to load dairy AMC entitlement'
    )
    return body?.data || null
  },

  async verifyAmcPayment(subscriptionId: string, razorpayPaymentId: string, razorpaySignature?: string): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/amc/subscriptions/${encodeURIComponent(subscriptionId)}/verify-payment`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ razorpayPaymentId, razorpaySignature }),
      },
      'Failed to verify AMC payment'
    )
    if (!body?.data) throw new Error(body?.error || 'Backend did not confirm AMC payment verification')
    return body.data
  },

  async updateAmcSubscriptionPolicy(
    subscriptionId: string,
    payload: {
      gracePeriodDays?: number
      renewalWarningDays?: number
      collectionExpiryPolicy?: 'ALLOW_WITH_WARNING' | 'READ_ONLY' | 'BLOCK'
      dairyAdminExpiryPolicy?: 'ALLOW_WITH_WARNING' | 'READ_ONLY' | 'BLOCK'
      expiryDate?: string
      reason?: string
    }
  ): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/amc/subscriptions/${encodeURIComponent(subscriptionId)}/policy`,
      {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      'Failed to update AMC subscription policy'
    )
    return body.data
  },

  async suspendAmcSubscription(subscriptionId: string, reason: string): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/amc/subscriptions/${encodeURIComponent(subscriptionId)}/suspend`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ reason }),
      },
      'Failed to suspend AMC subscription'
    )
    return body.data
  },

  async reactivateAmcSubscription(
    subscriptionId: string,
    payload: { extendExpiryDate?: string; reason?: string }
  ): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/amc/subscriptions/${encodeURIComponent(subscriptionId)}/reactivate`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      'Failed to reactivate AMC subscription'
    )
    return body.data
  },

  async closeAmcSubscription(subscriptionId: string, reason: string): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/amc/subscriptions/${encodeURIComponent(subscriptionId)}/close`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ reason }),
      },
      'Failed to close AMC subscription'
    )
    return body.data
  },

  async getAmcAuditLogs(dairyId?: string): Promise<any[]> {
    const query = dairyId ? `?dairyId=${encodeURIComponent(dairyId)}` : ''
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/amc/audit${query}`,
      { headers: getAuthHeaders() },
      'Failed to fetch AMC audit logs'
    )
    return Array.isArray(body?.data) ? body.data : []
  },

  // ============================================================================
  // 13. Purge Admin & Related Records
  // ============================================================================
  async purgeAdminAndRelatedRecords(targetPhoneOrMobile: string): Promise<{
    purgedAdmins: string[]
    purgedDairies: string[]
    purgedInvitations: string[]
  }> {
    const clean = targetPhoneOrMobile.replace(/\D/g, '').slice(-10)
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/dairies/purge/phone/${clean}`,
      {
        method: 'DELETE',
        headers: getAuthHeaders(),
      },
      'Failed to purge administrator records'
    )
    return body?.data || body
  },

  // ============================================================================
  // 14. Global Rate Policy Management
  // ============================================================================
  async getGlobalRatePolicies(): Promise<any[]> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/policies/rate`,
      { headers: getAuthHeaders() },
      'Failed to fetch global rate policies'
    )
    if (!Array.isArray(body?.data)) throw new Error(body?.error || 'Invalid global rate policies response')
    return body.data
  },

  async createGlobalRatePolicy(payload: {
    policyCode: string
    name: string
    description?: string
    policyType?: string
  }): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/policies/rate`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      'Failed to create global rate policy'
    )
    if (!body?.data) throw new Error(body?.error || 'Backend did not return created rate policy')
    return body.data
  },

  async createGlobalRatePolicyVersion(
    policyId: string,
    payload: {
      effectiveFrom: string
      effectiveTo?: string
      parameters: any
      changeSummary?: string
    }
  ): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/policies/rate/${encodeURIComponent(policyId)}/versions`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      'Failed to create global rate policy version'
    )
    if (!body?.data) throw new Error(body?.error || 'Backend did not return created rate policy version')
    return body.data
  },

  async publishGlobalRatePolicyVersion(policyId: string, versionId: string): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/policies/rate/${encodeURIComponent(policyId)}/versions/${encodeURIComponent(versionId)}/publish`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
      },
      'Failed to publish global rate policy version'
    )
    if (!body?.data) throw new Error(body?.error || 'Backend did not confirm rate policy publish')
    return body.data
  },

  // ============================================================================
  // 15. Global FAT/SNF Adjustment Policy Management
  // ============================================================================
  async getGlobalFatSnfPolicies(): Promise<any[]> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/policies/fat-snf`,
      { headers: getAuthHeaders() },
      'Failed to fetch global FAT/SNF policies'
    )
    if (!Array.isArray(body?.data)) throw new Error(body?.error || 'Invalid global FAT/SNF policies response')
    return body.data
  },

  async createGlobalFatSnfPolicy(payload: {
    policyCode: string
    name: string
    description?: string
  }): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/policies/fat-snf`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      'Failed to create global FAT/SNF policy'
    )
    if (!body?.data) throw new Error(body?.error || 'Backend did not return created FAT/SNF policy')
    return body.data
  },

  async createGlobalFatSnfPolicyVersion(
    policyId: string,
    payload: {
      effectiveFrom: string
      effectiveTo?: string
      milkCategory?: string
      fatAdjustmentRules?: any[]
      snfAdjustmentRules?: any[]
      roundingPolicy?: string
      changeSummary?: string
    }
  ): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/policies/fat-snf/${encodeURIComponent(policyId)}/versions`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      'Failed to create global FAT/SNF policy version'
    )
    if (!body?.data) throw new Error(body?.error || 'Backend did not return created FAT/SNF policy version')
    return body.data
  },

  async publishGlobalFatSnfPolicyVersion(policyId: string, versionId: string): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/policies/fat-snf/${encodeURIComponent(policyId)}/versions/${encodeURIComponent(versionId)}/publish`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
      },
      'Failed to publish global FAT/SNF policy version'
    )
    if (!body?.data) throw new Error(body?.error || 'Backend did not confirm FAT/SNF policy publish')
    return body.data
  },

  // ============================================================================
  // 16. Platform Operator Creation
  // ============================================================================
  async createPlatformUser(payload: {
    fullName: string
    email: string
    mobile: string
    role: 'SUPER_ADMIN' | 'PLATFORM_OPERATOR'
  }): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/users`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      },
      'Failed to create platform user'
    )
    if (!body?.data) throw new Error(body?.error || 'Backend did not return created platform user')
    return body.data
  },

  // ============================================================================
  // 17. Platform Settings
  // ============================================================================
  async getPlatformSettings(): Promise<any> {
    const body = await fetchJsonOrThrow(
      `${getApiRoot()}/super-admin/settings`,
      { headers: getAuthHeaders() },
      'Failed to load platform settings'
    )
    if (!body?.data) throw new Error(body?.error || 'Backend did not return platform settings')
    return body.data
  },

  // ============================================================================
  // 18. Super Admin Tenant Database Control
  // ============================================================================
  async getTenantDatabaseOverview(dairyId: string): Promise<any> {
    const apiRoot = getApiRoot()
    const res = await authorizedSafeFetch(`${apiRoot}/super-admin/tenants/${encodeURIComponent(dairyId)}/database/overview`, {
      headers: getAuthHeaders(),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error || 'Failed to fetch database overview')
    return body.data
  },

  async getTenantTables(dairyId: string): Promise<any[]> {
    const apiRoot = getApiRoot()
    const res = await authorizedSafeFetch(`${apiRoot}/super-admin/tenants/${encodeURIComponent(dairyId)}/database/tables`, {
      headers: getAuthHeaders(),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error || 'Failed to fetch tenant tables')
    return body.data || []
  },

  async getTableSchema(dairyId: string, tableName: string): Promise<any> {
    const apiRoot = getApiRoot()
    const res = await authorizedSafeFetch(`${apiRoot}/super-admin/tenants/${encodeURIComponent(dairyId)}/database/tables/${encodeURIComponent(tableName)}/schema`, {
      headers: getAuthHeaders(),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error || 'Failed to fetch table schema')
    return body.data
  },

  async getTableRecords(
    dairyId: string,
    tableName: string,
    params: {
      page?: number
      limit?: number
      search?: string
      sortBy?: string
      sortOrder?: string
      filterField?: string
      filterValue?: string
    } = {}
  ): Promise<any> {
    const apiRoot = getApiRoot()
    const query = new URLSearchParams()
    if (params.page) query.set('page', String(params.page))
    if (params.limit) query.set('limit', String(params.limit))
    if (params.search) query.set('search', params.search)
    if (params.sortBy) query.set('sortBy', params.sortBy)
    if (params.sortOrder) query.set('sortOrder', params.sortOrder)
    if (params.filterField) query.set('filterField', params.filterField)
    if (params.filterValue) query.set('filterValue', params.filterValue)

    const res = await authorizedSafeFetch(`${apiRoot}/super-admin/tenants/${encodeURIComponent(dairyId)}/database/tables/${encodeURIComponent(tableName)}/records?${query.toString()}`, {
      headers: getAuthHeaders(),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error || 'Failed to fetch table records')
    return body
  },

  async getRecordById(dairyId: string, tableName: string, recordId: string): Promise<any> {
    const apiRoot = getApiRoot()
    const res = await authorizedSafeFetch(`${apiRoot}/super-admin/tenants/${encodeURIComponent(dairyId)}/database/tables/${encodeURIComponent(tableName)}/records/${encodeURIComponent(recordId)}`, {
      headers: getAuthHeaders(),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error || 'Failed to fetch record detail')
    return body.data
  },

  async insertRecord(dairyId: string, tableName: string, data: any, reason?: string): Promise<any> {
    const apiRoot = getApiRoot()
    const res = await authorizedSafeFetch(`${apiRoot}/super-admin/tenants/${encodeURIComponent(dairyId)}/database/tables/${encodeURIComponent(tableName)}/records`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ data, reason: reason || 'Super Admin Controlled CRUD' }),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error || 'Failed to insert record')
    return body.data
  },

  async updateRecord(dairyId: string, tableName: string, recordId: string, updates: any, reason?: string): Promise<any> {
    const apiRoot = getApiRoot()
    const res = await authorizedSafeFetch(`${apiRoot}/super-admin/tenants/${encodeURIComponent(dairyId)}/database/tables/${encodeURIComponent(tableName)}/records/${encodeURIComponent(recordId)}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({ updates, reason: reason || 'Super Admin Controlled Update' }),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error || 'Failed to update record')
    return body.data
  },

  async deleteRecord(dairyId: string, tableName: string, recordId: string, reason?: string): Promise<any> {
    const apiRoot = getApiRoot()
    const res = await authorizedSafeFetch(`${apiRoot}/super-admin/tenants/${encodeURIComponent(dairyId)}/database/tables/${encodeURIComponent(tableName)}/records/${encodeURIComponent(recordId)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
      body: JSON.stringify({ reason: reason || 'Super Admin Controlled Deletion' }),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error || 'Failed to delete record')
    return body
  },

  async verifyConnection(dairyId: string): Promise<any> {
    const apiRoot = getApiRoot()
    const res = await authorizedSafeFetch(`${apiRoot}/super-admin/tenants/${encodeURIComponent(dairyId)}/database/actions/verify-connection`, {
      method: 'POST',
      headers: getAuthHeaders(),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error || 'Failed to verify connection')
    return body.data
  },

  async validateSchema(dairyId: string): Promise<any> {
    const apiRoot = getApiRoot()
    const res = await authorizedSafeFetch(`${apiRoot}/super-admin/tenants/${encodeURIComponent(dairyId)}/database/actions/validate-schema`, {
      method: 'POST',
      headers: getAuthHeaders(),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error || 'Failed to validate schema')
    return body.data
  },

  async getMigrationHistory(dairyId: string): Promise<any> {
    const apiRoot = getApiRoot()
    const res = await authorizedSafeFetch(`${apiRoot}/super-admin/tenants/${encodeURIComponent(dairyId)}/database/migrations`, {
      headers: getAuthHeaders(),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error || 'Failed to fetch migration history')
    return body.data
  },

  async reconcileMapping(dairyId: string): Promise<any> {
    const apiRoot = getApiRoot()
    const res = await authorizedSafeFetch(`${apiRoot}/super-admin/tenants/${encodeURIComponent(dairyId)}/database/actions/reconcile-mapping`, {
      method: 'POST',
      headers: getAuthHeaders(),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error || 'Failed to reconcile mapping')
    return body.data
  },
}

// ==============================================================================
// DFarm Central Store API (Platform-owned, strictly independent of Dairy stores)
// ==============================================================================
export const centralStoreApi = {
  resolveMediaUrl(signedPath: string | null | undefined): string | null {
    if (!signedPath) return null
    if (/^https?:\/\//i.test(signedPath)) return signedPath
    const origin = getApiRoot().replace(/\/api\/v1\/?$/, '')
    return `${origin}${signedPath.startsWith('/') ? '' : '/'}${signedPath}`
  },

  async listProducts(params?: {
    search?: string
    categoryId?: string
    availabilityStatus?: string
    visibilityStatus?: string
    includeInactive?: boolean
  }): Promise<{ products: any[]; summary: any; categories: any[]; locations: any[] }> {
    const qs = new URLSearchParams()
    if (params?.search?.trim()) qs.set('search', params.search.trim())
    if (params?.categoryId && params.categoryId !== 'ALL') qs.set('categoryId', params.categoryId)
    if (params?.availabilityStatus && params.availabilityStatus !== 'ALL') {
      qs.set('availabilityStatus', params.availabilityStatus)
    }
    if (params?.visibilityStatus && params.visibilityStatus !== 'ALL') {
      qs.set('visibilityStatus', params.visibilityStatus)
    }
    if (params?.includeInactive === false) qs.set('includeInactive', 'false')
    const query = qs.toString() ? `?${qs.toString()}` : ''
    const res = await authorizedSafeFetch(`${getApiRoot()}/platform/central-store/products${query}`, {
      headers: getAuthHeaders(),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to fetch central products')
    return body.data
  },

  async listCategories(): Promise<any[]> {
    const res = await authorizedSafeFetch(`${getApiRoot()}/platform/central-store/categories`, {
      headers: getAuthHeaders(),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to fetch categories')
    return Array.isArray(body.data) ? body.data : []
  },

  async createCategory(payload: { name: string; description?: string | null; sortOrder?: number }) {
    const res = await authorizedSafeFetch(`${getApiRoot()}/platform/central-store/categories`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to create category')
    return body.data
  },

  async updateCategory(
    categoryId: string,
    payload: { name?: string; description?: string | null; sortOrder?: number; isActive?: boolean }
  ) {
    const res = await authorizedSafeFetch(
      `${getApiRoot()}/platform/central-store/categories/${encodeURIComponent(categoryId)}`,
      {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      }
    )
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to update category')
    return body.data
  },

  async uploadCategoryImage(
    categoryId: string,
    payload: { filename: string; mimeType: string; contentBase64: string }
  ) {
    const res = await authorizedSafeFetch(
      `${getApiRoot()}/platform/central-store/categories/${encodeURIComponent(categoryId)}/image`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      }
    )
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to upload category image')
    return body.data
  },

  async createProduct(payload: {
    name: string
    sku: string
    description?: string | null
    categoryId?: string | null
    locationId?: string | null
    sellingPrice: number
    unit: string
    packSize?: string | null
    openingStock?: number
    lowStockThreshold?: number
    availabilityStatus?: string
    visibilityStatus?: string
    isActive?: boolean
  }) {
    const res = await authorizedSafeFetch(`${getApiRoot()}/platform/central-store/products`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to create central product')
    return body.data
  },

  async updateProduct(
    productId: string,
    payload: {
      name?: string
      description?: string | null
      categoryId?: string | null
      unit?: string
      packSize?: string | null
      lowStockThreshold?: number
      expectedVersion?: number
    }
  ) {
    const res = await authorizedSafeFetch(
      `${getApiRoot()}/platform/central-store/products/${encodeURIComponent(productId)}`,
      {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      }
    )
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to update central product')
    return body.data
  },

  async updatePrice(productId: string, sellingPrice: number, expectedVersion?: number) {
    const res = await authorizedSafeFetch(
      `${getApiRoot()}/platform/central-store/products/${encodeURIComponent(productId)}/price`,
      {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ sellingPrice, expectedVersion }),
      }
    )
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to update price')
    return body.data
  },

  async adjustStock(
    productId: string,
    payload: { mode: 'SET' | 'DELTA'; quantity: number; expectedVersion: number; reason?: string | null }
  ) {
    const res = await authorizedSafeFetch(
      `${getApiRoot()}/platform/central-store/products/${encodeURIComponent(productId)}/stock`,
      {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      }
    )
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to adjust central stock')
    return body.data
  },

  async updateAvailability(productId: string, availabilityStatus: string) {
    const res = await authorizedSafeFetch(
      `${getApiRoot()}/platform/central-store/products/${encodeURIComponent(productId)}/availability`,
      {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ availabilityStatus }),
      }
    )
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to update availability')
    return body.data
  },

  async updateVisibility(productId: string, visibilityStatus: 'VISIBLE' | 'HIDDEN') {
    const res = await authorizedSafeFetch(
      `${getApiRoot()}/platform/central-store/products/${encodeURIComponent(productId)}/visibility`,
      {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ visibilityStatus }),
      }
    )
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to update visibility')
    return body.data
  },

  async updateStatus(productId: string, isActive: boolean) {
    const res = await authorizedSafeFetch(
      `${getApiRoot()}/platform/central-store/products/${encodeURIComponent(productId)}/status`,
      {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ isActive }),
      }
    )
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to update active status')
    return body.data
  },

  async uploadImage(
    productId: string,
    payload: { filename: string; mimeType: string; contentBase64: string }
  ) {
    const res = await authorizedSafeFetch(
      `${getApiRoot()}/platform/central-store/products/${encodeURIComponent(productId)}/image`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      }
    )
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to upload image')
    return body.data
  },

  async listMovements(productId: string): Promise<any[]> {
    const res = await authorizedSafeFetch(
      `${getApiRoot()}/platform/central-store/products/${encodeURIComponent(productId)}/movements`,
      { headers: getAuthHeaders() }
    )
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to fetch stock movements')
    return Array.isArray(body.data) ? body.data : []
  },
}

// ==============================================================================
// DFarm Central Store Orders & Delivery Policy API (Prompt 5)
// ==============================================================================
export const centralOrdersApi = {
  async getPolicy(): Promise<any> {
    const res = await authorizedSafeFetch(`${getApiRoot()}/platform/central-store/delivery-policy`, {
      headers: getAuthHeaders(),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to fetch policy')
    return body.data
  },
  async savePolicy(payload: any): Promise<any> {
    const res = await authorizedSafeFetch(`${getApiRoot()}/platform/central-store/delivery-policy`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to save policy')
    return body.data
  },
  async listOrders(status?: string): Promise<any[]> {
    const qs = status && status !== 'ALL' ? `?status=${encodeURIComponent(status)}` : ''
    const res = await authorizedSafeFetch(`${getApiRoot()}/platform/central-store/orders${qs}`, {
      headers: getAuthHeaders(),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to fetch orders')
    return Array.isArray(body.data) ? body.data : []
  },
  async transitionStatus(orderId: string, payload: { status: string; reason?: string | null }) {
    const res = await authorizedSafeFetch(
      `${getApiRoot()}/platform/central-store/orders/${encodeURIComponent(orderId)}/status`,
      { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(payload) }
    )
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to update status')
    return body.data
  },
  async confirmCodCollected(orderId: string) {
    const res = await authorizedSafeFetch(
      `${getApiRoot()}/platform/central-store/orders/${encodeURIComponent(orderId)}/cod-collected`,
      { method: 'POST', headers: getAuthHeaders() }
    )
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Failed to confirm COD')
    return body.data
  },
  async runSubscriptions(date?: string) {
    const res = await authorizedSafeFetch(`${getApiRoot()}/platform/central-store/scheduler/run-subscriptions`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(date ? { date } : {}),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Scheduler failed')
    return body.data
  },
  async releaseExpired() {
    const res = await authorizedSafeFetch(`${getApiRoot()}/platform/central-store/scheduler/release-expired`, {
      method: 'POST',
      headers: getAuthHeaders(),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body?.error?.message || body?.error || 'Expiry sweep failed')
    return body.data
  },
}
