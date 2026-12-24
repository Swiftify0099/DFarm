// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  clearStoredOperatorAuth,
  identityApi,
  ratesApi,
  sessionsApi,
  setStoredOperatorAuth,
} from '@/api/client'
import { networkManager } from '@/services/network-manager'
import { localDB } from '@/services/local-storage'

function createFakeJwt(payload: Record<string, unknown>): string {
  const h = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).replace(/=/g, '')
  const p = btoa(JSON.stringify(payload)).replace(/=/g, '')
  return `${h}.${p}.sig`
}

describe('Collection App API Proxy Resilience & In-Flight Deduplication', () => {
  beforeEach(() => {
    localStorage.clear()
    clearStoredOperatorAuth()
    const token = createFakeJwt({
      userId: 'op-1',
      deviceId: 'KIOSK-01',
      organizationId: '262a78fa-4961-46c6-865f-903171e46d3c',
    })
    setStoredOperatorAuth(token, '262a78fa-4961-46c6-865f-903171e46d3c', {
      id: 'op-1',
      fullName: 'Operator One',
      dairyId: '262a78fa-4961-46c6-865f-903171e46d3c',
      centerId: '4002a164-2c06-4aea-8f74-5d7dd1e9e5ea',
      role: 'COLLECTION_OPERATOR',
      deviceId: 'KIOSK-01',
      sessionToken: token,
    })
    vi.spyOn(localDB, 'getMetadata').mockResolvedValue(null as any)
    vi.spyOn(localDB, 'setMetadata').mockResolvedValue(undefined as any)
    vi.spyOn(localDB, 'saveRateChart').mockResolvedValue(undefined as any)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('deduplicates concurrent GET requests and retries once on transient 502 proxy error', async () => {
    let calls = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      calls += 1
      if (calls === 1) {
        return new Response(
          JSON.stringify({
            success: false,
            error: { code: 'PROXY_UPSTREAM_UNAVAILABLE', message: 'Upstream reset' },
          }),
          { status: 502, headers: { 'Content-Type': 'application/json' } }
        )
      }
      return new Response(JSON.stringify({ success: true, data: [{ templateId: 'tpl-1' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const [a, b] = await Promise.all([
      identityApi.getFaceTemplates(
        '262a78fa-4961-46c6-865f-903171e46d3c',
        '4002a164-2c06-4aea-8f74-5d7dd1e9e5ea'
      ),
      identityApi.getFaceTemplates(
        '262a78fa-4961-46c6-865f-903171e46d3c',
        '4002a164-2c06-4aea-8f74-5d7dd1e9e5ea'
      ),
    ])

    expect(calls).toBe(2) // 1 initial 502 + 1 retry shared by both concurrent callers
    expect(a).toHaveLength(1)
    expect(b).toHaveLength(1)
  })

  it('deduplicates concurrent downloadRateCharts sync calls and recovers from transient 502', async () => {
    let calls = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      calls += 1
      if (calls === 1) {
        return new Response(
          JSON.stringify({
            success: false,
            error: { code: 'PROXY_UPSTREAM_UNAVAILABLE', message: 'ECONNRESET' },
          }),
          { status: 502, headers: { 'Content-Type': 'application/json' } }
        )
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            organizationId: '262a78fa-4961-46c6-865f-903171e46d3c',
            charts: [],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    })

    const results = await Promise.all([
      ratesApi.downloadRateCharts(
        '262a78fa-4961-46c6-865f-903171e46d3c',
        '4002a164-2c06-4aea-8f74-5d7dd1e9e5ea'
      ),
      ratesApi.downloadRateCharts(
        '262a78fa-4961-46c6-865f-903171e46d3c',
        '4002a164-2c06-4aea-8f74-5d7dd1e9e5ea'
      ),
      ratesApi.downloadRateCharts(
        '262a78fa-4961-46c6-865f-903171e46d3c',
        '4002a164-2c06-4aea-8f74-5d7dd1e9e5ea'
      ),
    ])

    expect(calls).toBe(2) // 1 initial 502 + 1 retry shared across all 3 callers
    expect(results).toEqual([[], [], []])
  })

  it('fails fast without retrying ENOTFOUND upstream proxy errors and updates networkManager status', async () => {
    networkManager.setStatus('ONLINE')
    let calls = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      calls += 1
      return new Response(
        JSON.stringify({
          success: false,
          error: {
            code: 'PROXY_UPSTREAM_UNAVAILABLE',
            upstreamCode: 'ENOTFOUND',
            message:
              'Upstream API (https://dfarm-backend.onrender.com) is unreachable (ENOTFOUND — device offline or DNS unavailable).',
          },
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      )
    })

    await expect(
      sessionsApi.getActiveSession('Popat Yewale', '4002a164-2c06-4aea-8f74-5d7dd1e9e5ea')
    ).rejects.toThrow(/ENOTFOUND/i)

    expect(calls).toBe(1) // Must fail fast without doubling into x2 retry requests
    expect(networkManager.getStatus()).toBe('BACKEND_UNREACHABLE')
  })
})
