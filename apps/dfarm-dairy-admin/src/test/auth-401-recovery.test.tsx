// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider, useAuth } from '@/context/AuthContext'
import {
  apiRequest,
  clearStoredAuth,
  getStoredAuth,
  setStoredAuth,
} from '@/api/client'

const AuthProbe: React.FC = () => {
  const { isAuthenticated, user } = useAuth()
  return (
    <div>
      <span data-testid="auth-state">{isAuthenticated ? 'AUTH' : 'ANON'}</span>
      <span data-testid="user-name">{user?.fullName || ''}</span>
    </div>
  )
}

function renderAuthProbe() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>
    </QueryClientProvider>
  )
}

describe('Dairy Admin 401 Recovery & Single-Flight Refresh', () => {
  beforeEach(() => {
    localStorage.clear()
    clearStoredAuth()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('refreshes once across concurrent 401 responses and retries parallel requests with new Bearer token', async () => {
    setStoredAuth(
      'expired-access-token',
      'dairy-1',
      {
        id: 'admin-1',
        mobileNumber: '+919999999999',
        fullName: 'Admin One',
        dairyId: 'dairy-1',
        dairyName: 'Test Dairy',
        dairyCode: 'TD-01',
        isPrimaryAdmin: true,
        role: 'PRIMARY_DAIRY_ADMIN',
        permissions: ['*'],
        sessionToken: 'expired-access-token',
        lastLoginAt: new Date().toISOString(),
      },
      'valid-refresh-token'
    )

    let refreshCount = 0
    const authHeadersSeen: string[] = []
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init?: RequestInit) => {
      const url = String(input)
      const headers = (init?.headers || {}) as Record<string, string>
      if (url.endsWith('/auth/refresh-token')) {
        refreshCount += 1
        return new Response(
          JSON.stringify({
            success: true,
            token: 'fresh-access-token',
            refreshToken: 'fresh-refresh-token',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }

      authHeadersSeen.push(headers['Authorization'] || '')
      if (headers['Authorization'] === 'Bearer expired-access-token') {
        return new Response(JSON.stringify({ success: false, error: 'Token has expired' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      }

      return new Response(JSON.stringify({ success: true, data: { ok: true } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const [r1, r2, r3] = await Promise.all([
      apiRequest('/dashboard/summary'),
      apiRequest('/customers'),
      apiRequest('/bills'),
    ])

    expect(r1.success).toBe(true)
    expect(r2.success).toBe(true)
    expect(r3.success).toBe(true)
    expect(refreshCount).toBe(1)
    expect(fetchMock).toHaveBeenCalled()
    expect(authHeadersSeen.filter((h) => h === 'Bearer fresh-access-token').length).toBe(3)
    expect(getStoredAuth().token).toBe('fresh-access-token')
    expect(getStoredAuth().refreshToken).toBe('fresh-refresh-token')
  })

  it('clears persisted session and logs out AuthProvider when reload hits unrecoverable 401', async () => {
    setStoredAuth(
      'stale-wrong-secret-token',
      'dairy-1',
      {
        id: 'admin-1',
        mobileNumber: '+919999999999',
        fullName: 'Admin One',
        dairyId: 'dairy-1',
        dairyName: 'Test Dairy',
        dairyCode: 'TD-01',
        isPrimaryAdmin: true,
        role: 'PRIMARY_DAIRY_ADMIN',
        permissions: ['*'],
        sessionToken: 'stale-wrong-secret-token',
        lastLoginAt: new Date().toISOString(),
      },
      'stale-refresh-token'
    )

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(
        JSON.stringify({ success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid token signature' } }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      )
    })

    renderAuthProbe()

    await waitFor(() => {
      expect(screen.getByTestId('auth-state').textContent).toBe('ANON')
    })
    expect(getStoredAuth().token).toBeNull()
    expect(getStoredAuth().refreshToken).toBeNull()
  })
})
