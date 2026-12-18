// DFarm Dairy Admin Web — Authentication Context
// Manages Dairy Admin operator session, permissions, and tenant binding

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { DairyAdminUser, DairyAmcEntitlement, Permission } from '@/types'
import { api, type UnifiedLoginStepResult } from '@/api'
import {
  DAIRY_ADMIN_AUTH_EXPIRED_EVENT,
  ensureAuthHydrated,
  getStoredAuth,
} from '@/api/client'
import {
  hasSessionPermission,
  resolveWebStaffDataScope,
  FARMER_ROLES,
  normalizeRoleKey,
  type StaffDataScopeResolution,
} from '@/utils/permissions'

interface AuthContextType {
  user: DairyAdminUser | null
  amcEntitlement: DairyAmcEntitlement | null
  timezone: string
  serverBusinessDate: string | null
  isAuthenticated: boolean
  isFarmer: boolean
  isApprovedFarmer: boolean
  isPendingFarmer: boolean
  isOnline: boolean
  isLoading: boolean
  dataScope: StaffDataScopeResolution
  sendOtp: (mobile: string, accountType?: 'STAFF' | 'FARMER') => Promise<{ success: boolean; message: string; previewOtp?: string }>
  loginWithOtp: (mobile: string, otp: string, accountType?: 'STAFF' | 'FARMER') => Promise<DairyAdminUser>
  sendUnifiedOtp: (mobile: string) => Promise<{ success: boolean; message: string; previewOtp?: string }>
  loginUnifiedWithOtp: (mobile: string, otp: string) => Promise<UnifiedLoginStepResult>
  selectUnifiedContext: (proofToken: string, contextId: string, mobile?: string) => Promise<DairyAdminUser>
  selectFarmerDairy: (dairyId: string) => Promise<DairyAdminUser>
  logout: () => Promise<void>
  hasPermission: (permission: Permission) => boolean
  refreshSession: () => Promise<void>
  setLiveAmcEntitlement: (entitlement: DairyAmcEntitlement) => void
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export const formatDateInTz = (dateInput: Date | string = new Date(), timeZone = 'Asia/Kolkata'): string => {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

function hasPendingEncryptedSession(): boolean {
  try {
    return typeof sessionStorage !== 'undefined' && Boolean(sessionStorage.getItem('dfarm_admin_sec_session_v1'))
  } catch {
    return false
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useQueryClient()
  const [user, setUser] = useState<DairyAdminUser | null>(() => api.auth.getCurrentUser())
  const [amcEntitlement, setAmcEntitlement] = useState<DairyAmcEntitlement | null>(
    () => api.auth.getCurrentUser()?.amcEntitlement ?? null
  )
  const [serverBusinessDate, setServerBusinessDate] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(() => !api.auth.getCurrentUser() && hasPendingEncryptedSession())
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  )

  useEffect(() => {
    const onOnline = () => setIsOnline(true)
    const onOffline = () => setIsOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  const refreshSession = useCallback(async () => {
    const live = await api.auth.getMe()
    if (live) {
      setUser(live)
      if (live.amcEntitlement) setAmcEntitlement(live.amcEntitlement)
      if (live.businessDate) setServerBusinessDate(live.businessDate)
    } else if (!getStoredAuth().token) {
      queryClient.clear()
      setUser(null)
      setAmcEntitlement(null)
      setServerBusinessDate(null)
    }
  }, [queryClient])

  const setLiveAmcEntitlement = useCallback((entitlement: DairyAmcEntitlement) => {
    setAmcEntitlement(entitlement)
    setUser((prev) => (prev ? { ...prev, amcEntitlement: entitlement } : prev))
  }, [])

  useEffect(() => {
    let isMounted = true
    let lastCheckedAt = 0

    const syncMe = () => {
      const now = Date.now()
      if (now - lastCheckedAt < 15000) return
      lastCheckedAt = now
      api.auth
        .getMe()
        .then((live) => {
          if (!isMounted) return
          if (live) {
            setUser(live)
            if (live.amcEntitlement) setAmcEntitlement(live.amcEntitlement)
            if (live.businessDate) setServerBusinessDate(live.businessDate)
          } else if (!getStoredAuth().token) {
            queryClient.clear()
            setUser(null)
            setAmcEntitlement(null)
            setServerBusinessDate(null)
          }
        })
        .catch(() => {
          // Handled inside api.auth.getMe (401/403 triggers notifyAuthExpired)
        })
    }

    ensureAuthHydrated()
      .then((hydrated) => {
        if (!isMounted) return
        if (hydrated.user) {
          setUser(hydrated.user)
          if (hydrated.user.amcEntitlement) {
            setAmcEntitlement(hydrated.user.amcEntitlement)
          }
          syncMe()
        }
      })
      .finally(() => {
        if (isMounted) setIsLoading(false)
      })

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible' && getStoredAuth().token) {
        syncMe()
      }
    }
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        ensureAuthHydrated().then((hydrated) => {
          if (!isMounted) return
          if (!hydrated.user) {
            queryClient.clear()
            setUser(null)
            setAmcEntitlement(null)
            setServerBusinessDate(null)
          }
        })
      }
    }
    window.addEventListener('focus', handleVisibilityOrFocus)
    window.addEventListener('pageshow', handlePageShow)
    document.addEventListener('visibilitychange', handleVisibilityOrFocus)

    return () => {
      isMounted = false
      window.removeEventListener('focus', handleVisibilityOrFocus)
      window.removeEventListener('pageshow', handlePageShow)
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus)
    }
  }, [queryClient])

  useEffect(() => {
    const handleAuthExpired = () => {
      queryClient.clear()
      setUser(null)
      setAmcEntitlement(null)
      setServerBusinessDate(null)
    }
    window.addEventListener(DAIRY_ADMIN_AUTH_EXPIRED_EVENT, handleAuthExpired)
    return () => {
      window.removeEventListener(DAIRY_ADMIN_AUTH_EXPIRED_EVENT, handleAuthExpired)
    }
  }, [queryClient])

  const sendOtp = useCallback(async (mobile: string, accountType: 'STAFF' | 'FARMER' = 'STAFF') => {
    if (accountType === 'FARMER') {
      return api.auth.sendFarmerOtp(mobile)
    }
    return api.auth.sendOtp(mobile)
  }, [])

  const applyAuthenticatedUser = useCallback(
    (authenticatedUser: DairyAdminUser) => {
      queryClient.clear()
      setUser(authenticatedUser)
      setAmcEntitlement(authenticatedUser.amcEntitlement ?? null)
      setServerBusinessDate(null)
      return authenticatedUser
    },
    [queryClient]
  )

  const loginWithOtp = useCallback(
    async (mobile: string, otp: string, accountType: 'STAFF' | 'FARMER' = 'STAFF') => {
      const authenticatedUser =
        accountType === 'FARMER'
          ? await api.auth.verifyFarmerOtp(mobile, otp)
          : await api.auth.verifyOtp(mobile, otp)
      return applyAuthenticatedUser(authenticatedUser)
    },
    [applyAuthenticatedUser]
  )

  const sendUnifiedOtp = useCallback(async (mobile: string) => {
    return api.auth.sendUnifiedOtp(mobile)
  }, [])

  const loginUnifiedWithOtp = useCallback(
    async (mobile: string, otp: string): Promise<UnifiedLoginStepResult> => {
      const res = await api.auth.verifyUnifiedOtp(mobile, otp)
      if (res.kind === 'AUTHENTICATED') {
        applyAuthenticatedUser(res.user)
      }
      return res
    },
    [applyAuthenticatedUser]
  )

  const selectUnifiedContext = useCallback(
    async (proofToken: string, contextId: string, mobile = '') => {
      const authenticatedUser = await api.auth.selectUnifiedContext(proofToken, contextId, mobile)
      return applyAuthenticatedUser(authenticatedUser)
    },
    [applyAuthenticatedUser]
  )

  const selectFarmerDairy = useCallback(
    async (dairyId: string) => {
      const updatedUser = await api.auth.selectFarmerDairy(dairyId)
      return applyAuthenticatedUser(updatedUser)
    },
    [applyAuthenticatedUser]
  )

  const isFarmer =
    user?.actorType === 'CUSTOMER' || FARMER_ROLES.has(normalizeRoleKey(user?.role))
  const farmerStatus = String(user?.membershipStatus || user?.status || '').toUpperCase()
  const isApprovedFarmer =
    isFarmer &&
    user?.role !== ('GUEST_FARMER' as any) &&
    (farmerStatus === '' || farmerStatus === 'APPROVED' || farmerStatus === 'ACTIVE')
  const isPendingFarmer = isFarmer && !isApprovedFarmer

  const dataScope = useMemo(() => resolveWebStaffDataScope(user), [user])

  const logout = useCallback(async () => {
    await api.auth.logout()
    queryClient.clear()
    setUser(null)
    setAmcEntitlement(null)
    setServerBusinessDate(null)
  }, [queryClient])

  const hasPermission = useCallback(
    (permission: Permission): boolean => {
      if (!user) return false
      if (isFarmer && !isApprovedFarmer) return false
      return hasSessionPermission(user.permissions, permission)
    },
    [isApprovedFarmer, isFarmer, user]
  )

  const value = useMemo<AuthContextType>(
    () => ({
      user,
      amcEntitlement,
      timezone: user?.timezone || 'Asia/Kolkata',
      serverBusinessDate,
      isAuthenticated: !!user,
      isFarmer,
      isApprovedFarmer,
      isPendingFarmer,
      isOnline,
      isLoading,
      dataScope,
      sendOtp,
      loginWithOtp,
      sendUnifiedOtp,
      loginUnifiedWithOtp,
      selectUnifiedContext,
      selectFarmerDairy,
      logout,
      hasPermission,
      refreshSession,
      setLiveAmcEntitlement,
    }),
    [
      user,
      amcEntitlement,
      serverBusinessDate,
      isFarmer,
      isApprovedFarmer,
      isPendingFarmer,
      isOnline,
      isLoading,
      dataScope,
      sendOtp,
      loginWithOtp,
      sendUnifiedOtp,
      loginUnifiedWithOtp,
      selectUnifiedContext,
      selectFarmerDairy,
      logout,
      hasPermission,
      refreshSession,
      setLiveAmcEntitlement,
    ]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
