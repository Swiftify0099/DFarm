import { describe, it, expect, beforeEach, vi } from 'vitest'
import { api } from '@/api'
import { clearStoredAuth, setStoredAuth } from '@/api/client'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('Dairy Admin Production API Fail-Closed Behavior (No Mock Fallback)', () => {
  beforeEach(() => {
    clearStoredAuth()
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('rejects OTP dispatch and login on network or 401 failure instead of authenticating offline', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse({ success: false, error: 'Invalid OTP' }, 401))

    await expect(api.auth.sendOtp('9876543210')).rejects.toThrow('Failed to fetch')
    await expect(api.auth.verifyOtp('9876543210', '000000')).rejects.toThrow(/Invalid OTP/i)
    expect(api.auth.getCurrentUser()).toBeNull()
  })

  it('throws honest errors when collections adjustment, billing, or payment endpoints fail', async () => {
    setStoredAuth('jwt-dairy-admin', 'dairy-001', { id: 'admin-1', dairyId: 'dairy-001' })

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: false, error: 'Adjustment rejected: terminal status' }, 400))
      .mockResolvedValueOnce(jsonResponse({ success: false, error: 'Bill already generated' }, 409))
      .mockRejectedValueOnce(new TypeError('Backend unreachable'))

    await expect(
      api.collections.adjustTransaction('txn-1', 15.0, 'Correction', 'Admin')
    ).rejects.toThrow(/Adjustment rejected/i)

    await expect(
      api.billing.generateBill('cust-1', '2026-11-01', '2026-11-30', 'Nov 2026', 'Admin')
    ).rejects.toThrow(/Bill already generated/i)

    await expect(
      api.payments.recordPayment(
        {
          customerId: 'cust-1',
          amount: 500,
          paymentMethod: 'BANK_TRANSFER',
          transactionReference: 'REF-1',
        },
        'Admin'
      )
    ).rejects.toThrow('Backend unreachable')
  })
})
