// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import { AuthProvider, useAuth } from '@/context/AuthContext'
import {
  clearStoredOperatorAuth,
  getStoredOperatorAuth,
  setStoredOperatorAuth,
  timeApi,
} from '@/api/client'
import { stationCredentialStore } from '@/services/device-crypto'

function createFakeJwt(payload: Record<string, unknown>): string {
  const h = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).replace(/=/g, '')
  const p = btoa(JSON.stringify(payload)).replace(/=/g, '')
  return `${h}.${p}.sig`
}

const CollectionAuthProbe: React.FC = () => {
  const { isAuthenticated } = useAuth()
  return <span data-testid="collection-auth-state">{isAuthenticated ? 'AUTH' : 'ANON'}</span>
}

describe('Collection App 401 Refresh & Session Recovery', () => {
  beforeEach(() => {
    localStorage.clear()
    clearStoredOperatorAuth()
    stationCredentialStore.setCredentials('KIOSK-01', 'station-secret-token')
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('refreshes expired token on /auth/server-time 401 and preserves station-bound operator session', async () => {
    const oldToken = createFakeJwt({ userId: 'op-1', deviceId: 'KIOSK-01', organizationId: 'dairy-1', jti: 'old-op-1' })
    const newToken = createFakeJwt({ userId: 'op-1', deviceId: 'KIOSK-01', organizationId: 'dairy-1', jti: 'new-op-2' })

    setStoredOperatorAuth(oldToken, 'dairy-1', {
      id: 'op-1',
      mobileNumber: '+919999999999',
      fullName: 'Operator One',
      dairyId: 'dairy-1',
      centerId: 'center-1',
      dairyName: 'Dairy One',
      dairyCode: 'D1',
      timezone: 'Asia/Kolkata',
      role: 'COLLECTION_OPERATOR',
      sessionToken: oldToken,
      refreshToken: 'op-refresh-1',
      deviceId: 'KIOSK-01',
    })

    let refreshCount = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init?: RequestInit) => {
      const url = String(input)
      const headers = (init?.headers || {}) as Record<string, string>
      if (url.endsWith('/auth/refresh-token')) {
        refreshCount += 1
        return new Response(
          JSON.stringify({ success: true, token: newToken, refreshToken: 'op-refresh-2' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (headers['Authorization'] === `Bearer ${oldToken}`) {
        return new Response(JSON.stringify({ success: false, error: 'Token has expired' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(
        JSON.stringify({
          success: true,
          serverTime: '2026-12-06T09:00:00.000Z',
          timezone: 'Asia/Kolkata',
          businessDate: '2026-12-06',
          shift: 'MORNING',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    })

    const res = await timeApi.getServerTime('dairy-1', 'center-1')
    expect(res.businessDate).toBe('2026-12-06')
    expect(refreshCount).toBe(1)
    expect(getStoredOperatorAuth().token).toBe(newToken)
    expect(getStoredOperatorAuth().refreshToken).toBe('op-refresh-2')
  })

  it('clears stored operator session and logs out AuthProvider when refresh fails with 401', async () => {
    const staleToken = createFakeJwt({ userId: 'op-1', deviceId: 'KIOSK-01', organizationId: 'dairy-1' })
    setStoredOperatorAuth(staleToken, 'dairy-1', {
      id: 'op-1',
      mobileNumber: '+919999999999',
      fullName: 'Operator One',
      dairyId: 'dairy-1',
      centerId: 'center-1',
      dairyName: 'Dairy One',
      dairyCode: 'D1',
      timezone: 'Asia/Kolkata',
      role: 'COLLECTION_OPERATOR',
      sessionToken: staleToken,
      refreshToken: 'stale-op-refresh',
      deviceId: 'KIOSK-01',
    })

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(JSON.stringify({ success: false, error: 'Invalid token signature' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    render(
      <AuthProvider>
        <CollectionAuthProbe />
      </AuthProvider>
    )

    expect(screen.getByTestId('collection-auth-state').textContent).toBe('AUTH')

    await expect(timeApi.getServerTime('dairy-1', 'center-1')).rejects.toThrow()

    await waitFor(() => {
      expect(screen.getByTestId('collection-auth-state').textContent).toBe('ANON')
    })
    expect(getStoredOperatorAuth().token).toBeNull()
  })
})
