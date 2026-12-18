// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import { AuthProvider, useAuth } from '@/context/AuthContext'
import { apiClient } from '@/api/client'

const SuperAdminAuthProbe: React.FC = () => {
  const { isAuthenticated, isLoading } = useAuth()
  return (
    <div>
      <span data-testid="sa-loading">{isLoading ? 'LOADING' : 'READY'}</span>
      <span data-testid="sa-auth">{isAuthenticated ? 'AUTH' : 'ANON'}</span>
    </div>
  )
}

describe('Super Admin 401 Recovery & Reload Session Validation', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('refreshes expired token during reload validation and stays authenticated', async () => {
    localStorage.setItem(
      'dfarm_super_admin_session',
      JSON.stringify({
        token: 'expired-sa-token',
        refreshToken: 'valid-sa-refresh',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        user: {
          id: 'sa-1',
          fullName: 'Super Admin',
          mobile: '+919000000099',
          email: 'sa@dfarm.in',
          roleTitle: 'Platform Administrator',
          permissions: ['platform:admin'],
          status: 'active',
          createdAt: new Date().toISOString(),
          lastLoginAt: new Date().toISOString(),
        },
      })
    )

    let refreshCount = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init?: RequestInit) => {
      const url = String(input)
      const headers = (init?.headers || {}) as Record<string, string>
      if (url.endsWith('/auth/refresh-token')) {
        refreshCount += 1
        return new Response(
          JSON.stringify({
            success: true,
            token: 'fresh-sa-token',
            refreshToken: 'fresh-sa-refresh',
            expiresIn: 86400,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (headers['Authorization'] === 'Bearer expired-sa-token') {
        return new Response(JSON.stringify({ success: false, error: 'Token has expired' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const session = await apiClient.getActiveSession()
    expect(session).not.toBeNull()
    expect(session?.token).toBe('fresh-sa-token')
    expect(refreshCount).toBe(1)
    expect(localStorage.getItem('dfarm_super_admin_session')).toBeNull()

    const dairies = await apiClient.getDairies()
    expect(Array.isArray(dairies)).toBe(true)
  })

  it('clears stale invalid-signature session on reload when /auth/admin/me and refresh fail with 401', async () => {
    localStorage.setItem(
      'dfarm_super_admin_session',
      JSON.stringify({
        token: 'stale-sa-token',
        refreshToken: 'stale-sa-refresh',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        user: {
          id: 'sa-1',
          fullName: 'Super Admin',
          mobile: '+919000000099',
          email: 'sa@dfarm.in',
          roleTitle: 'Platform Administrator',
          permissions: ['platform:admin'],
          status: 'active',
          createdAt: new Date().toISOString(),
          lastLoginAt: new Date().toISOString(),
        },
      })
    )

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(JSON.stringify({ success: false, error: 'Invalid token signature' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    render(
      <AuthProvider>
        <SuperAdminAuthProbe />
      </AuthProvider>
    )

    await waitFor(() => {
      expect(screen.getByTestId('sa-loading').textContent).toBe('READY')
    })
    expect(screen.getByTestId('sa-auth').textContent).toBe('ANON')
    expect(localStorage.getItem('dfarm_super_admin_session')).toBeNull()
  })
})
