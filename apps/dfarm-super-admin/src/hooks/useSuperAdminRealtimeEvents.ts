import { useEffect, useRef, useState, useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { getApiBaseUrl, authorizedSafeFetch } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { useAuth } from '@/context/AuthContext'

export type SuperAdminRealtimeState = 'CONNECTED' | 'CONNECTING' | 'DISCONNECTED' | 'ERROR'

export interface SuperAdminRealtimeEventPayload {
  eventId: string
  eventType: string
  schemaVersion: number
  entityId: string
  occurredAt: string
  payload: Record<string, unknown>
}

export interface UseSuperAdminRealtimeOptions {
  enabled?: boolean
  onEvent?: (event: SuperAdminRealtimeEventPayload) => void
}

const REGISTERED_EVENT_TYPES = [
  'SUPPORT_SESSION_CREATED',
  'SUPPORT_SESSION_REVOKED',
  'SUPPORT_SESSION_EXPIRED',
  'ALERT_CREATED',
  'ALERT_ACKNOWLEDGED',
  'ALERT_RESOLVED',
  'DAIRY_CREATED',
  'DAIRY_ACTIVATED',
  'DAIRY_SUSPENDED',
  'DAIRY_REACTIVATED',
  'DAIRY_UPDATED',
  'DAIRY_DEPROVISIONED',
] as const

const INITIAL_RETRY_DELAY_MS = 5000
const MAX_RETRY_DELAY_MS = 60000
const MAX_PROCESSED_EVENT_IDS = 500

export function useSuperAdminRealtimeEvents(options: UseSuperAdminRealtimeOptions = {}) {
  const { enabled = true, onEvent } = options
  const { session } = useAuth()
  const queryClient = useQueryClient()

  const [connectionState, setConnectionState] = useState<SuperAdminRealtimeState>('DISCONNECTED')
  const [isDegraded, setIsDegraded] = useState(false)
  const [lastEvent, setLastEvent] = useState<SuperAdminRealtimeEventPayload | null>(null)
  const [reconnectCount, setReconnectCount] = useState(0)

  const eventSourceRef = useRef<EventSource | null>(null)
  const lastEventIdRef = useRef<string | null>(null)
  const reconnectTimeoutRef = useRef<number | null>(null)
  const isCancelledRef = useRef(false)
  const processedEventIdsRef = useRef<Set<string>>(new Set())
  const onEventRef = useRef(onEvent)
  useEffect(() => {
    onEventRef.current = onEvent
  }, [onEvent])

  const invalidateForEvent = useCallback(
    (eventType: string) => {
      if (
        eventType === 'SUPPORT_SESSION_CREATED' ||
        eventType === 'SUPPORT_SESSION_REVOKED' ||
        eventType === 'SUPPORT_SESSION_EXPIRED'
      ) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.support.active })
        void queryClient.invalidateQueries({ queryKey: queryKeys.support.history })
        void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.metrics })
        return
      }

      if (
        eventType === 'ALERT_CREATED' ||
        eventType === 'ALERT_ACKNOWLEDGED' ||
        eventType === 'ALERT_RESOLVED'
      ) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.alerts.all })
        void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.metrics })
        return
      }

      if (
        eventType === 'DAIRY_CREATED' ||
        eventType === 'DAIRY_ACTIVATED' ||
        eventType === 'DAIRY_SUSPENDED' ||
        eventType === 'DAIRY_REACTIVATED' ||
        eventType === 'DAIRY_UPDATED' ||
        eventType === 'DAIRY_DEPROVISIONED'
      ) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.dairies.all })
        void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.metrics })
        return
      }

      if (eventType === 'RESYNC_REQUIRED') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.support.active })
        void queryClient.invalidateQueries({ queryKey: queryKeys.support.history })
        void queryClient.invalidateQueries({ queryKey: queryKeys.alerts.all })
        void queryClient.invalidateQueries({ queryKey: queryKeys.dairies.all })
        void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.metrics })
      }
    },
    [queryClient]
  )

  useEffect(() => {
    isCancelledRef.current = false
    const token = session?.token

    const cleanupConnection = () => {
      if (reconnectTimeoutRef.current !== null) {
        window.clearTimeout(reconnectTimeoutRef.current)
        reconnectTimeoutRef.current = null
      }
      if (eventSourceRef.current) {
        eventSourceRef.current.close()
        eventSourceRef.current = null
      }
    }

    if (!enabled || !token || typeof EventSource === 'undefined') {
      cleanupConnection()
      return
    }

    let retryDelay = INITIAL_RETRY_DELAY_MS

    const scheduleReconnect = () => {
      if (isCancelledRef.current || reconnectTimeoutRef.current !== null) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return
      }
      const nextDelay = Math.min(MAX_RETRY_DELAY_MS, retryDelay)
      retryDelay = Math.min(MAX_RETRY_DELAY_MS, Math.round(retryDelay * 1.5))

      reconnectTimeoutRef.current = window.setTimeout(() => {
        reconnectTimeoutRef.current = null
        if (!isCancelledRef.current) {
          void connectSse()
        }
      }, nextDelay)
    }

    const connectSse = async () => {
      if (isCancelledRef.current) return
      if (eventSourceRef.current) {
        eventSourceRef.current.close()
        eventSourceRef.current = null
      }

      setConnectionState('CONNECTING')
      const baseUrl = getApiBaseUrl()

      try {
        const ticketRes = await authorizedSafeFetch(`${baseUrl}/super-admin/events/ticket`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        })

        if (ticketRes.status === 401 || ticketRes.status === 403) {
          if (!isCancelledRef.current) {
            setConnectionState('ERROR')
            setIsDegraded(false)
          }
          return
        }

        if (!ticketRes.ok) {
          throw new Error(`Failed to acquire Super Admin SSE ticket: ${ticketRes.status}`)
        }

        const ticketData = await ticketRes.json()
        const ticket = ticketData?.ticket || ticketData?.data?.ticket
        if (!ticketData?.success || !ticket) {
          throw new Error('Invalid Super Admin SSE ticket response')
        }

        if (isCancelledRef.current) return

        const originBase = typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
        const url = new URL(`${baseUrl}/super-admin/events`, originBase)
        url.searchParams.set('ticket', String(ticket))
        if (lastEventIdRef.current) {
          url.searchParams.set('lastEventId', lastEventIdRef.current)
        }

        const es = new EventSource(url.toString(), { withCredentials: true })
        eventSourceRef.current = es

        es.onopen = () => {
          if (isCancelledRef.current) {
            es.close()
            return
          }
          setConnectionState('CONNECTED')
          setIsDegraded(false)
          retryDelay = INITIAL_RETRY_DELAY_MS
        }

        es.onerror = () => {
          if (isCancelledRef.current) return
          es.close()
          if (eventSourceRef.current === es) {
            eventSourceRef.current = null
          }
          setConnectionState('ERROR')
          setIsDegraded(true)
          setReconnectCount((prev) => prev + 1)
          scheduleReconnect()
        }

        es.addEventListener('CONNECTED', (e: MessageEvent) => {
          try {
            const data = JSON.parse(e.data)
            setConnectionState('CONNECTED')
            setIsDegraded(false)
            retryDelay = INITIAL_RETRY_DELAY_MS
            if (data?.eventId) {
              lastEventIdRef.current = data.eventId
            }
          } catch {
            // Ignore malformed handshake payload
          }
        })

        es.addEventListener('RESYNC_REQUIRED', () => {
          invalidateForEvent('RESYNC_REQUIRED')
        })

        REGISTERED_EVENT_TYPES.forEach((eventType) => {
          es.addEventListener(eventType, (e: MessageEvent) => {
            try {
              const eventData: SuperAdminRealtimeEventPayload = JSON.parse(e.data)
              const stableEventId = e.lastEventId || eventData.eventId

              if (stableEventId) {
                lastEventIdRef.current = stableEventId
                if (processedEventIdsRef.current.has(stableEventId)) {
                  return
                }
                processedEventIdsRef.current.add(stableEventId)
                if (processedEventIdsRef.current.size > MAX_PROCESSED_EVENT_IDS) {
                  const oldest = processedEventIdsRef.current.values().next().value
                  if (oldest) processedEventIdsRef.current.delete(oldest)
                }
              }

              setLastEvent(eventData)
              invalidateForEvent(eventType)
              onEventRef.current?.(eventData)
            } catch {
              // Ignore malformed event payload
            }
          })
        })
      } catch {
        if (!isCancelledRef.current) {
          setConnectionState('ERROR')
          setIsDegraded(true)
          setReconnectCount((prev) => prev + 1)
          scheduleReconnect()
        }
      }
    }

    const handleVisibilityChange = () => {
      if (
        !isCancelledRef.current &&
        document.visibilityState === 'visible' &&
        !eventSourceRef.current
      ) {
        if (reconnectTimeoutRef.current !== null) {
          window.clearTimeout(reconnectTimeoutRef.current)
          reconnectTimeoutRef.current = null
        }
        void connectSse()
      }
    }

    const handleOnline = () => {
      if (!isCancelledRef.current && !eventSourceRef.current) {
        if (reconnectTimeoutRef.current !== null) {
          window.clearTimeout(reconnectTimeoutRef.current)
          reconnectTimeoutRef.current = null
        }
        void connectSse()
      }
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline)
    }

    void connectSse()

    return () => {
      isCancelledRef.current = true
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline)
      }
      cleanupConnection()
    }
  }, [enabled, session?.token, invalidateForEvent])

  const isActive = Boolean(enabled && session?.token && typeof EventSource !== 'undefined')
  const effectiveConnectionState: SuperAdminRealtimeState = isActive ? connectionState : 'DISCONNECTED'
  const effectiveDegraded = isActive && isDegraded

  return {
    connectionState: effectiveConnectionState,
    isLive: effectiveConnectionState === 'CONNECTED',
    isDegraded: effectiveDegraded,
    fallbackRefetchInterval: effectiveDegraded ? (60000 as const) : (false as const),
    lastEvent,
    reconnectCount,
  }
}
