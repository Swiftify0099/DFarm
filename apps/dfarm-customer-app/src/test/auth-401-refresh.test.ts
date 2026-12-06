jest.mock('react-native', () => ({
  Platform: { OS: 'ios', constants: {} },
}))
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { isDevice: true, expoConfig: {} },
}))
jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(async (k: string, v: string) => {
    store[k] = v
  }),
  getItemAsync: jest.fn(async (k: string) => store[k] ?? null),
  deleteItemAsync: jest.fn(async (k: string) => {
    delete store[k]
  }),
}))

import axios from 'axios'
import { apiClient, subscribeCustomerAuthExpired } from '../services/api-client'
import { secureStorage } from '../services/secure-storage'

const store: Record<string, string> = {}

function createFakeJwt(payload: Record<string, unknown>): string {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${h}.${p}.sig`
}

describe('Customer App Single-Flight 401 Refresh & Session Integrity', () => {
  beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k]
    jest.restoreAllMocks()
  })

  it('deduplicates concurrent 401 refreshes into one /auth/refresh-token call and preserves status', async () => {
    const oldAccess = createFakeJwt({ userId: 'cust-1', tokenType: 'access', jti: 'old-access-1' })
    const oldRefresh = createFakeJwt({ userId: 'cust-1', tokenType: 'refresh', jti: 'old-refresh-1' })
    const newAccess = createFakeJwt({ userId: 'cust-1', tokenType: 'access', jti: 'new-access-2' })
    const newRefresh = createFakeJwt({ userId: 'cust-1', tokenType: 'refresh', jti: 'new-refresh-2' })

    await secureStorage.saveSession({
      accessToken: oldAccess,
      refreshToken: oldRefresh,
      customerId: 'cust-1',
      dairyId: 'dairy-1',
      status: 'PENDING_APPROVAL',
    })

    let refreshCalls = 0
    jest.spyOn(axios, 'post').mockImplementation(async (url: string) => {
      if (url.endsWith('/auth/refresh-token')) {
        refreshCalls += 1
        await new Promise((r) => setTimeout(r, 20))
        return {
          status: 200,
          data: { accessToken: newAccess, refreshToken: newRefresh },
        } as any
      }
      throw new Error(`Unexpected axios.post URL: ${url}`)
    })

    apiClient.defaults.adapter = async (config) => {
      const auth = config.headers?.Authorization || config.headers?.authorization
      if (auth === `Bearer ${oldAccess}`) {
        const err: any = new Error('Token has expired')
        err.config = config
        err.response = {
          status: 401,
          headers: {},
          data: { success: false, error: { code: 'UNAUTHORIZED', message: 'Token has expired' } },
        }
        throw err
      }
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { success: true, url: config.url },
      }
    }

    const [r1, r2, r3] = await Promise.all([
      apiClient.get('/customers/memberships'),
      apiClient.get('/collection/history'),
      apiClient.get('/ledger/summary'),
    ])

    expect(r1.status).toBe(200)
    expect(r2.status).toBe(200)
    expect(r3.status).toBe(200)
    expect(refreshCalls).toBe(1)
    expect(await secureStorage.getAccessToken()).toBe(newAccess)
    expect(await secureStorage.getRefreshToken()).toBe(newRefresh)
    expect(await secureStorage.getAuthStatus()).toBe('PENDING_APPROVAL')
  })

  it('does not send guest access token to /auth/refresh-token and clears expired session cleanly', async () => {
    const guestToken = createFakeJwt({ userId: 'unregistered:+919999999999', tokenType: 'access' })
    await secureStorage.saveSession({
      accessToken: guestToken,
      refreshToken: guestToken,
      status: 'UNREGISTERED',
    })

    const refreshSpy = jest.spyOn(axios, 'post')
    const expiredListener = jest.fn()
    const unsub = subscribeCustomerAuthExpired(expiredListener)

    apiClient.defaults.adapter = async (config) => {
      const err: any = new Error('Unauthorized')
      err.config = config
      err.response = {
        status: 401,
        headers: {},
        data: { success: false, error: { code: 'UNAUTHORIZED', message: 'Token has expired' } },
      }
      throw err
    }

    await expect(apiClient.get('/customers/memberships')).rejects.toThrow()
    expect(refreshSpy).not.toHaveBeenCalled()
    expect(expiredListener).toHaveBeenCalledTimes(1)
    expect(await secureStorage.getAccessToken()).toBeNull()
    unsub()
  })
})
