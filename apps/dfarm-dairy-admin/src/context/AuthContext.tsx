// DFarm Dairy Admin Web — Authentication Context
// Manages Dairy Admin operator session, permissions, and tenant binding

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { DairyAdminUser, DairyAmcEntitlement, Permission } from '@/types'
import { api } from '@/api'
import { DAIRY_ADMIN_AUTH_EXPIRED_EVENT } from '@/api/client'

interface AuthContextType {
  user: DairyAdminUser | null
  amcEntitlement: DairyAmcEntitlement | null
  timezone: string
  serverBusinessDate: string | null
  isAuthenticated: boolean
  isFarmer: boolean
  isLoading: boolean
  sendOtp: (mobile: string, accountType?: 'STAFF' | 'FARMER') => Promise<{ success: boolean; message: string; previewOtp?: string }>
  loginWithOtp: (mobile: string, otp: string, accountType?: 'STAFF' | 'FARMER') => Promise<DairyAdminUser>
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

const PERMISSION_ALIASES: Record<string, string[]> = {
  VIEW_RATE_CHARTS: ['VIEW_RATE_CHARTS', 'rates:view', 'rate_charts:read', 'MANAGE_RATE_CHARTS'],
  CREATE_RATE_CHART: ['CREATE_RATE_CHART', 'rates:create', 'rate_charts:manage', 'MANAGE_RATE_CHARTS'],
  EDIT_RATE_CHART: ['EDIT_RATE_CHART', 'rates:edit', 'rate_charts:manage', 'MANAGE_RATE_CHARTS'],
  SUBMIT_RATE_CHART: ['SUBMIT_RATE_CHART', 'rates:submit', 'rate_charts:manage', 'MANAGE_RATE_CHARTS'],
  APPROVE_RATE_CHART: ['APPROVE_RATE_CHART', 'rates:approve', 'rate_charts:manage', 'MANAGE_RATE_CHARTS'],
  PUBLISH_RATE_CHART: ['PUBLISH_RATE_CHART', 'rates:publish', 'rate_charts:manage', 'MANAGE_RATE_CHARTS'],
  MANAGE_RATE_CHART_PERMISSIONS: ['MANAGE_RATE_CHART_PERMISSIONS', 'rates:manage_permissions', 'dairy:manage_staff'],
  MANAGE_STAFF: ['MANAGE_STAFF', 'dairy:manage_staff'],
  MANAGE_RFID: ['MANAGE_RFID', 'rfid:manage', 'rfid:manage_dairy_debit_cards'],
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useQueryClient()
  const [user, setUser] = useState<DairyAdminUser | null>(() => api.auth.getCurrentUser())
  const [amcEntitlement, setAmcEntitlement] = useState<DairyAmcEntitlement | null>(
    () => api.auth.getCurrentUser()?.amcEntitlement ?? null
  )
  const [serverBusinessDate, setServerBusinessDate] = useState<string | null>(null)
  const [isLoading] = useState(false)

  const refreshSession = useCallback(async () => {
    const live = await api.auth.getMe()
    if (live) {
      setUser(live)
      if (live.amcEntitlement) setAmcEntitlement(live.amcEntitlement)
      if (live.businessDate) setServerBusinessDate(live.businessDate)
    }
  }, [])

  const setLiveAmcEntitlement = useCallback((entitlement: DairyAmcEntitlement) => {
    setAmcEntitlement(entitlement)
    setUser((prev) => (prev ? { ...prev, amcEntitlement: entitlement } : prev))
  }, [])

  useEffect(() => {
    const storedUser = api.auth.getCurrentUser()
    if (!storedUser) return

    let isMounted = true
    let lastCheckedAt = 0

    const syncMe = () => {
      const now = Date.now()
      if (now - lastCheckedAt < 15000) return
      lastCheckedAt = now
      api.auth
        .getMe()
        .then((live) => {
          if (!isMounted || !live) return
          setUser(live)
          if (live.amcEntitlement) setAmcEntitlement(live.amcEntitlement)
          if (live.businessDate) setServerBusinessDate(live.businessDate)
        })
        .catch(() => {
          // Ignored, fallback to stored session or prompt re-login on 401
        })
    }

    syncMe()
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        syncMe()
      }
    }
    window.addEventListener('focus', handleVisibilityOrFocus)
    document.addEventListener('visibilitychange', handleVisibilityOrFocus)

    return () => {
      isMounted = false
      window.removeEventListener('focus', handleVisibilityOrFocus)
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus)
    }
  }, [])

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

  const loginWithOtp = useCallback(async (mobile: string, otp: string, accountType: 'STAFF' | 'FARMER' = 'STAFF') => {
    const authenticatedUser =
      accountType === 'FARMER'
        ? await api.auth.verifyFarmerOtp(mobile, otp)
        : await api.auth.verifyOtp(mobile, otp)
    queryClient.clear()
    setUser(authenticatedUser)
    if (authenticatedUser.amcEntitlement) {
      setAmcEntitlement(authenticatedUser.amcEntitlement)
    }
    return authenticatedUser
  }, [queryClient])

  const selectFarmerDairy = useCallback(async (dairyId: string) => {
    const updatedUser = await api.auth.selectFarmerDairy(dairyId)
    queryClient.clear()
    setUser(updatedUser)
    return updatedUser
  }, [queryClient])

  const isFarmer = user?.role === 'FARMER_CUSTOMER' || user?.actorType === 'CUSTOMER'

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
      const perms = Array.isArray(user.permissions) ? user.permissions : []
      if (perms.includes(permission)) return true
      const aliases = PERMISSION_ALIASES[permission]
      if (aliases && aliases.some((a) => perms.includes(a as Permission))) {
        return true
      }
      return false
    },
    [user]
  )

  const value = useMemo<AuthContextType>(
    () => ({
      user,
      amcEntitlement,
      timezone: user?.timezone || 'Asia/Kolkata',
      serverBusinessDate,
      isAuthenticated: !!user,
      isFarmer,
      isLoading,
      sendOtp,
      loginWithOtp,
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
      isLoading,
      sendOtp,
      loginWithOtp,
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
