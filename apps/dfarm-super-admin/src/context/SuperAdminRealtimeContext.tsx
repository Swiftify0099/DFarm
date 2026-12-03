import React, { createContext, useContext } from 'react'
import type { SuperAdminRealtimeState } from '@/hooks/useSuperAdminRealtimeEvents'

interface SuperAdminRealtimeContextValue {
  connectionState: SuperAdminRealtimeState
  isLive: boolean
  fallbackRefetchInterval: number | false
}

const SuperAdminRealtimeContext = createContext<SuperAdminRealtimeContextValue>({
  connectionState: 'DISCONNECTED',
  isLive: false,
  fallbackRefetchInterval: false,
})

export const SuperAdminRealtimeProvider: React.FC<{
  connectionState: SuperAdminRealtimeState
  isDegraded?: boolean
  children: React.ReactNode
}> = ({ connectionState, isDegraded = connectionState === 'ERROR', children }) => {
  const isLive = connectionState === 'CONNECTED'
  const fallbackRefetchInterval: number | false = isDegraded && !isLive ? 60000 : false

  return (
    <SuperAdminRealtimeContext.Provider
      value={{
        connectionState,
        isLive,
        fallbackRefetchInterval,
      }}
    >
      {children}
    </SuperAdminRealtimeContext.Provider>
  )
}

export function useSuperAdminRealtimeStatus(): SuperAdminRealtimeContextValue {
  return useContext(SuperAdminRealtimeContext)
}
