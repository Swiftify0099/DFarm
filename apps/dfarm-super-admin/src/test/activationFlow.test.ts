import { describe, it, expect, beforeEach, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { storage } from '@/services/storage'

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('Dairy Admin Two-Factor Activation Flow', () => {
  beforeEach(async () => {
    storage.clear()
    vi.restoreAllMocks()
  })

  it('validates activation token and dairy code from backend response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse({
        success: true,
        code: 'VALID',
        data: {
          dairyCode: 'DF-SAN-2813',
          adminName: 'Primary Dairy Admin',
          maskedMobile: '******5615',
        },
      })
    )

    const res = await apiClient.validateActivationToken('test-activation-token', 'DF-SAN-2813')

    expect(res.code).toBe('VALID')
    expect(res.data).toBeDefined()
    expect(res.data?.dairyCode).toBe('DF-SAN-2813')
    expect(res.data?.maskedMobile).toBe('******5615')
  })

  it('requests activation OTP and returns backend confirmation payload', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse({
        success: true,
        message: 'Verification code sent to registered mobile.',
        previewOtp: '654321',
      })
    )

    const res = await apiClient.requestActivationOtp('test-activation-token', 'DF-SAN-2813')

    expect(res.success).toBe(true)
    expect(res.message).toContain('Verification code sent')
    expect(res.previewOtp).toBe('654321')
  })

  it('activates primary admin account and surfaces consumed token state on subsequent check', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        mockJsonResponse({
          success: true,
          data: { dairyCode: 'DF-SAN-2813', activated: true },
        })
      )
      .mockResolvedValueOnce(
        mockJsonResponse(
          {
            success: false,
            code: 'ALREADY_CONSUMED',
            message: 'Activation link has already been used.',
          },
          400
        )
      )

    const result = await apiClient.activatePrimaryAdmin('test-activation-token', '654321', 'DF-SAN-2813')
    expect(result.success).toBe(true)
    expect(result.dairyCode).toBe('DF-SAN-2813')

    const reval = await apiClient.validateActivationToken('test-activation-token', 'DF-SAN-2813')
    expect(reval.code).toBe('ALREADY_CONSUMED')
  })

  it('fails closed on network errors instead of falling back to mock data', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))

    await expect(apiClient.validateActivationToken('test-token', 'DF-SAN-2813')).rejects.toThrow('Failed to fetch')
    await expect(apiClient.requestActivationOtp('test-token', 'DF-SAN-2813')).rejects.toThrow('Failed to fetch')
    await expect(apiClient.activatePrimaryAdmin('test-token', '123456', 'DF-SAN-2813')).rejects.toThrow('Failed to fetch')
  })
})
