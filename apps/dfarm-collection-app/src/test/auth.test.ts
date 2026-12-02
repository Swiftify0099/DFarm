import { describe, it, expect, vi, afterEach } from 'vitest'
import { MockCollectionBackend, CURRENT_DAIRY_ID } from './mocks/mock-backend'
import { fetchAuthorizedActiveSession } from '@/context/HardwareContext'
import { clearStoredOperatorAuth, setStoredOperatorAuth } from '@/api/client'

describe('Operator Authentication & Tenant Isolation', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    clearStoredOperatorAuth()
  })
  it('dispatches valid 6-digit OTP to assigned operator mobile number', async () => {
    const res = await MockCollectionBackend.sendOtp('9876543210')
    expect(res.success).toBe(true)
    expect(res.previewOtp).toHaveLength(6)
  })

  it('rejects unassigned mobile numbers', async () => {
    await expect(MockCollectionBackend.sendOtp('9999999999')).rejects.toThrow(
      'not assigned to this collection terminal'
    )
  })

  it('verifies correct OTP and returns session scoped to dairy tenant', async () => {
    const res = await MockCollectionBackend.sendOtp('9876543210')
    const session = await MockCollectionBackend.verifyOtp('9876543210', res.previewOtp)

    expect(session.mobileNumber).toBe('9876543210')
    expect(session.dairyId).toBe(CURRENT_DAIRY_ID)
    expect(session.role).toBe('COLLECTION_OPERATOR')
    expect(session.sessionToken).toBeDefined()
  })

  it('rejects incorrect OTP code', async () => {
    await MockCollectionBackend.sendOtp('9876543210')
    await expect(MockCollectionBackend.verifyOtp('9876543210', '000000')).rejects.toThrow(
      'Invalid 6-digit OTP code'
    )
  })

  it('skips /collections/sessions/active fetch when unauthenticated and fetches once authenticated', async () => {
    clearStoredOperatorAuth()
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: null }),
    } as any)

    const unauthSession = await fetchAuthorizedActiveSession('KIOSK_MAIN')
    expect(unauthSession).toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()

    setStoredOperatorAuth('op-token-123', CURRENT_DAIRY_ID, {
      id: 'op-1',
      dairyId: CURRENT_DAIRY_ID,
      centerId: 'center-1',
    })
    await fetchAuthorizedActiveSession('KIOSK_MAIN')
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(String(fetchSpy.mock.calls[0][0])).toContain('/collections/sessions/active')
  })
})
