import React, { createContext, useContext, useState, useEffect } from 'react'
import type { OperatorSession } from '@/types'
import { authApi, getStoredOperatorAuth, clearStoredOperatorAuth, getApiBaseUrl, COLLECTION_AUTH_EXPIRED_EVENT } from '@/api/client'
import { stationCredentialStore } from '@/services/device-crypto'
import { networkManager } from '@/services/network-manager'

interface AuthContextType {
  operator: OperatorSession | null
  isAuthenticated: boolean
  isLoading: boolean
  dairyId: string | null
  requestOtp: (mobileNumber: string) => Promise<{ success: boolean; previewOtp: string }>
  loginWithOtp: (mobileNumber: string, otp: string) => Promise<void>
  logout: () => void
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [operator, setOperator] = useState<OperatorSession | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(true)

  useEffect(() => {
    // Restore session from client storage ONLY if bound to a verified station identity
    const { token, dairyId, deviceId, operator: storedOperator } = getStoredOperatorAuth()
    if (token && dairyId && storedOperator && deviceId && stationCredentialStore.hasCredentials()) {
      setOperator(storedOperator)
    } else if (token || storedOperator) {
      // Never clear IndexedDB; only clear unbound auth session tokens so operator re-authenticates with station proof
      clearStoredOperatorAuth()
    }
    setIsLoading(false)
  }, [])

  useEffect(() => {
    const handleAuthExpired = () => {
      setOperator(null)
    }
    window.addEventListener(COLLECTION_AUTH_EXPIRED_EVENT, handleAuthExpired)
    return () => {
      window.removeEventListener(COLLECTION_AUTH_EXPIRED_EVENT, handleAuthExpired)
    }
  }, [])

  const requestOtp = async (mobileNumber: string) => {
    const res = await authApi.requestOtp(mobileNumber)
    return { success: res.success, previewOtp: res.previewOtp || '' }
  }

  const loginWithOtp = async (mobileNumber: string, otp: string) => {
    setIsLoading(true)
    try {
      const session = await authApi.verifyOtp(mobileNumber, otp)
      setOperator(session)
      networkManager.reportApiResult(200)
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('dfarm:operator-auth-changed'))
      }
    } finally {
      setIsLoading(false)
    }
  }

  const logout = () => {
    const { token, refreshToken } = getStoredOperatorAuth()
    setOperator(null)
    clearStoredOperatorAuth()
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('dfarm:operator-auth-changed'))
    }
    if (token || refreshToken) {
      fetch(`${getApiBaseUrl()}/auth/logout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ refreshToken: refreshToken || undefined }),
      }).catch(() => {})
    }
  }

  return (
    <AuthContext.Provider
      value={{
        operator,
        isAuthenticated: !!operator,
        isLoading,
        dairyId: operator?.dairyId || null,
        requestOtp,
        loginWithOtp,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}

export const useOptionalAuth = () => {
  return useContext(AuthContext) ?? null
}
