import { describe, it, expect, beforeEach, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { storage } from '@/services/storage'
import {
  TEST_AUDIT_LOGS,
  TEST_SUPER_ADMIN_SESSION,
  TEST_SUPER_ADMIN_USER,
  mockJsonResponse,
} from './fixtures/superAdminFixtures'

describe('Super Admin Authentication & Session Security (Real apiClient)', () => {
  beforeEach(() => {
    storage.clear()
    vi.restoreAllMocks()
  })

  it('requests Super Admin OTP from the real backend endpoint', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse({
        success: true,
        message: 'OTP dispatched',
        requestId: 'req-otp-001',
        expiresInSeconds: 300,
      })
    )

    const res = await apiClient.requestOtp({ mobile: TEST_SUPER_ADMIN_USER.mobile })
    expect(res.success).toBe(true)
    expect(res.requestId).toBe('req-otp-001')
    expect(res.expiresInSeconds).toBe(300)
    expect(res.devOtpHint).toBeUndefined()
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/auth\/admin\/otp\/request$/),
      expect.objectContaining({ method: 'POST' })
    )
  })

  it('fails closed when backend denies OTP request or rejects invalid OTP', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        mockJsonResponse({ error: 'Access Denied: mobile is not provisioned' }, 403)
      )
      .mockResolvedValueOnce(
        mockJsonResponse({ error: 'Invalid or expired OTP' }, 401)
      )

    await expect(apiClient.requestOtp({ mobile: '9999911111' })).rejects.toThrow(/Access Denied/i)
    await expect(
      apiClient.verifyOtp({ mobile: TEST_SUPER_ADMIN_USER.mobile, otp: '000000', requestId: 'req-otp-001' })
    ).rejects.toThrow(/Invalid or expired OTP/i)
  })

  it('verifies valid OTP and stores session token without offline fallback', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse({
        token: TEST_SUPER_ADMIN_SESSION.token,
        expiresAt: TEST_SUPER_ADMIN_SESSION.expiresAt,
        user: TEST_SUPER_ADMIN_USER,
      })
    )

    const session = await apiClient.verifyOtp({
      mobile: TEST_SUPER_ADMIN_USER.mobile,
      otp: '654321',
      requestId: 'req-otp-001',
    })

    expect(session.token).toBe(TEST_SUPER_ADMIN_SESSION.token)
    expect(session.user.mobile).toBe(TEST_SUPER_ADMIN_USER.mobile)
    expect(session.user.permissions).toContain('platform:admin')

    const active = await apiClient.getActiveSession()
    expect(active?.token).toBe(TEST_SUPER_ADMIN_SESSION.token)
  })

  it('clears session on logout and propagates backend audit queries without mock fallback', async () => {
    localStorage.setItem('dfarm_super_admin_session', JSON.stringify(TEST_SUPER_ADMIN_SESSION))
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ success: true }))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: TEST_AUDIT_LOGS }))

    await apiClient.logout()
    expect(await apiClient.getActiveSession()).toBeNull()
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/auth\/logout$/),
      expect.objectContaining({ method: 'POST' })
    )

    const logs = await apiClient.getAuditLogs({ action: 'auth.login_success' })
    expect(logs).toHaveLength(1)
    expect(logs[0].action).toBe('auth.login_success')
  })

  it('rejects malformed mobile numbers and unprovisioned mobile OTP requests without creating session', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        mockJsonResponse({ error: 'Please enter a valid 10-digit Indian mobile number' }, 400)
      )
      .mockResolvedValueOnce(
        mockJsonResponse({ error: 'Access Denied: mobile is not provisioned' }, 403)
      )

    await expect(apiClient.requestOtp({ mobile: '123' })).rejects.toThrow(/valid 10-digit/i)
    await expect(apiClient.requestOtp({ mobile: '9999911111' })).rejects.toThrow(/Access Denied/i)
    expect(await apiClient.getActiveSession()).toBeNull()
  })

  it('rejects static legacy dev OTP codes (555555, 123456) and invalid OTPs with zero client-side bypass', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ error: 'Invalid or expired OTP' }, 401))
      .mockResolvedValueOnce(mockJsonResponse({ error: 'Invalid or expired OTP' }, 401))
      .mockResolvedValueOnce(mockJsonResponse({ error: 'Invalid or expired OTP' }, 401))

    for (const badOtp of ['555555', '123456', '000000']) {
      await expect(
        apiClient.verifyOtp({ mobile: TEST_SUPER_ADMIN_USER.mobile, otp: badOtp, requestId: 'req-otp-001' })
      ).rejects.toThrow(/Invalid or expired OTP/i)
    }
    expect(await apiClient.getActiveSession()).toBeNull()
  })

  it('evicts expired sessions from storage and rejects incomplete backend session payloads', async () => {
    localStorage.setItem(
      'dfarm_super_admin_session',
      JSON.stringify({ ...TEST_SUPER_ADMIN_SESSION, expiresAt: '2000-01-01T00:00:00.000Z' })
    )
    expect(await apiClient.getActiveSession()).toBeNull()
    expect(localStorage.getItem('dfarm_super_admin_session')).toBeNull()

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse({ success: true, user: TEST_SUPER_ADMIN_USER })
    )
    await expect(
      apiClient.verifyOtp({ mobile: TEST_SUPER_ADMIN_USER.mobile, otp: '654321', requestId: 'req-otp-001' })
    ).rejects.toThrow(/incomplete Super Admin session/i)
  })

  it('fails closed on network error during authentication instead of using mock session', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Network unreachable'))

    await expect(apiClient.requestOtp({ mobile: TEST_SUPER_ADMIN_USER.mobile })).rejects.toThrow('Network unreachable')
    await expect(
      apiClient.verifyOtp({ mobile: TEST_SUPER_ADMIN_USER.mobile, otp: '654321', requestId: 'req-1' })
    ).rejects.toThrow('Network unreachable')
    expect(await apiClient.getActiveSession()).toBeNull()
  })
})
