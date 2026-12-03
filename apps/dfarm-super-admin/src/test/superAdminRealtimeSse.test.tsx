import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext } from '@/context/AuthContext'
import { AppLayout } from '@/components/layout/AppLayout'
import { SupportAccessPage } from '@/features/support/SupportAccessPage'
import { SuperAdminRealtimeProvider } from '@/context/SuperAdminRealtimeContext'
import {
  TEST_DAIRIES,
  TEST_SUPER_ADMIN_SESSION,
  TEST_SUPER_ADMIN_USER,
  TEST_SUPPORT_SESSION,
  mockJsonResponse,
} from './fixtures/superAdminFixtures'

class MockEventSource {
  static instances: MockEventSource[] = []

  url: string
  withCredentials: boolean
  readyState = 0
  onopen: ((ev: Event) => void) | null = null
  onerror: ((ev: Event) => void) | null = null
  private listeners = new Map<string, Set<(ev: MessageEvent) => void>>()
  closed = false

  constructor(url: string, init?: { withCredentials?: boolean }) {
    this.url = url
    this.withCredentials = Boolean(init?.withCredentials)
    MockEventSource.instances.push(this)
  }

  addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
    const set = this.listeners.get(type) || new Set()
    if (typeof listener === 'function') {
      set.add(listener as (ev: MessageEvent) => void)
    }
    this.listeners.set(type, set)
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
    const set = this.listeners.get(type)
    if (set && typeof listener === 'function') {
      set.delete(listener as (ev: MessageEvent) => void)
    }
  }

  close() {
    this.closed = true
    this.readyState = 2
  }

  emitOpen() {
    this.readyState = 1
    this.onopen?.(new Event('open'))
  }

  emitEvent(type: string, payload: unknown, lastEventId?: string) {
    const event = new MessageEvent(type, {
      data: JSON.stringify(payload),
      lastEventId: lastEventId || '',
    })
    this.listeners.get(type)?.forEach((fn) => fn(event))
  }

  emitError() {
    this.onerror?.(new Event('error'))
  }
}

const testAuthContext: any = {
  user: { ...TEST_SUPER_ADMIN_USER, role: 'SUPER_ADMIN' },
  session: TEST_SUPER_ADMIN_SESSION,
  isAuthenticated: true,
  isLoading: false,
  hasPermission: () => true,
  hasAnyPermission: () => true,
  login: vi.fn(),
  logout: vi.fn(),
  refreshSession: vi.fn(),
}

describe('Super Admin SSE Realtime Replacement of Shell Polling', () => {
  const originalEventSource = globalThis.EventSource

  beforeEach(() => {
    vi.useFakeTimers()
    MockEventSource.instances = []
    ;(globalThis as any).EventSource = MockEventSource
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    ;(globalThis as any).EventSource = originalEventSource
  })

  it('fetches shell queries once on mount, opens a single ticketed SSE stream, does not poll for 2 minutes, and invalidates on SSE events', async () => {
    let supportData: unknown = null
    let openAlertsData: unknown[] = []
    let draftDairiesData: unknown[] = []

    const counts = {
      ticket: 0,
      supportActive: 0,
      openAlerts: 0,
      draftDairies: 0,
    }

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input)
      if (url.endsWith('/super-admin/events/ticket')) {
        counts.ticket += 1
        return mockJsonResponse({ success: true, ticket: `sa-ticket-${counts.ticket}`, expiresInSeconds: 30 })
      }
      if (url.includes('/super-admin/support/active')) {
        counts.supportActive += 1
        return mockJsonResponse({ success: true, data: supportData })
      }
      if (url.includes('/super-admin/alerts?status=open')) {
        counts.openAlerts += 1
        return mockJsonResponse({ success: true, data: openAlertsData })
      }
      if (url.includes('/dairies?status=draft_onboarding')) {
        counts.draftDairies += 1
        return mockJsonResponse({ success: true, data: draftDairiesData })
      }
      return mockJsonResponse({ success: true, data: [] })
    })

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: 30000, refetchOnWindowFocus: false },
      },
    })

    render(
      <AuthContext.Provider value={testAuthContext}>
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/dairies']}>
            <Routes>
              <Route path="/" element={<AppLayout />}>
                <Route path="dairies" element={<div>Dairies Route</div>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </AuthContext.Provider>
    )

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50)
    })

    expect(counts.ticket).toBe(1)
    expect(MockEventSource.instances).toHaveLength(1)
    const es = MockEventSource.instances[0]
    expect(es.url).toContain('/super-admin/events?ticket=sa-ticket-1')
    expect(es.url).not.toContain(TEST_SUPER_ADMIN_SESSION.token)

    // Each of the 3 shell endpoints fetched only once (AppLayout + Topbar share alerts query without duplicate fetches)
    expect(counts.supportActive).toBe(1)
    expect(counts.openAlerts).toBe(1)
    expect(counts.draftDairies).toBe(1)

    // Handshake connects SSE stream
    await act(async () => {
      es.emitOpen()
      es.emitEvent('CONNECTED', { eventId: 'EVT-SA-INIT-EMPTY', type: 'CONNECTED' })
      await vi.advanceTimersByTimeAsync(120_000)
    })

    // Zero polling over 2 full minutes while connected
    expect(counts.supportActive).toBe(1)
    expect(counts.openAlerts).toBe(1)
    expect(counts.draftDairies).toBe(1)

    // Support session SSE push triggers single authoritative refetch and updates Topbar banner
    supportData = TEST_SUPPORT_SESSION
    await act(async () => {
      es.emitEvent(
        'SUPPORT_SESSION_CREATED',
        { eventId: 'evt-sup-1', eventType: 'SUPPORT_SESSION_CREATED', entityId: TEST_SUPPORT_SESSION.id },
        'evt-sup-1'
      )
      await vi.advanceTimersByTimeAsync(50)
    })
    expect(counts.supportActive).toBe(2)
    expect(screen.getByText(/Active Support Session:/i)).toBeInTheDocument()

    // Duplicate eventId is ignored (consumer-side deduplication)
    await act(async () => {
      es.emitEvent(
        'SUPPORT_SESSION_CREATED',
        { eventId: 'evt-sup-1', eventType: 'SUPPORT_SESSION_CREATED', entityId: TEST_SUPPORT_SESSION.id },
        'evt-sup-1'
      )
      await vi.advanceTimersByTimeAsync(50)
    })
    expect(counts.supportActive).toBe(2)

    // Alert SSE push triggers alerts refetch
    openAlertsData = [{ id: 'al-1', severity: 'high', status: 'open', title: 'Sync Lag' }]
    await act(async () => {
      es.emitEvent(
        'ALERT_CREATED',
        { eventId: 'evt-al-1', eventType: 'ALERT_CREATED', entityId: 'al-1' },
        'evt-al-1'
      )
      await vi.advanceTimersByTimeAsync(50)
    })
    expect(counts.openAlerts).toBe(2)

    // Dairy lifecycle SSE push triggers draft_onboarding refetch
    draftDairiesData = [{ ...TEST_DAIRIES[0], status: 'draft_onboarding' }]
    await act(async () => {
      es.emitEvent(
        'DAIRY_CREATED',
        { eventId: 'evt-dairy-1', eventType: 'DAIRY_CREATED', entityId: TEST_DAIRIES[0].id },
        'evt-dairy-1'
      )
      await vi.advanceTimersByTimeAsync(50)
    })
    expect(counts.draftDairies).toBe(2)

    // RESYNC_REQUIRED triggers snapshot resync across all three queries
    await act(async () => {
      es.emitEvent(
        'RESYNC_REQUIRED',
        { eventId: 'evt-resync-1', eventType: 'RESYNC_REQUIRED', entityId: 'client-1' },
        'evt-resync-1'
      )
      await vi.advanceTimersByTimeAsync(50)
    })
    expect(counts.supportActive).toBe(3)
    expect(counts.openAlerts).toBe(3)
    expect(counts.draftDairies).toBe(3)
  })

  it('SupportAccessPage invalidates support/active at most once when countdown reaches 0 instead of looping every second', async () => {
    const expiringSession = {
      ...TEST_SUPPORT_SESSION,
      id: 'sup-expiring-1',
      expiresAt: new Date(Date.now() + 2000).toISOString(),
    }

    let supportActiveCalls = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input)
      if (url.includes('/super-admin/support/active')) {
        supportActiveCalls += 1
        // Simulate minor clock skew where first expiry check still sees the session
        return mockJsonResponse({ success: true, data: expiringSession })
      }
      if (url.includes('/super-admin/support/sessions')) {
        return mockJsonResponse({ success: true, data: [expiringSession] })
      }
      return mockJsonResponse({ success: true, data: TEST_DAIRIES })
    })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(
      <AuthContext.Provider value={testAuthContext}>
        <QueryClientProvider client={queryClient}>
          <SuperAdminRealtimeProvider connectionState="CONNECTED">
            <MemoryRouter initialEntries={['/support-access']}>
              <SupportAccessPage />
            </MemoryRouter>
          </SuperAdminRealtimeProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    )

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50)
    })
    expect(supportActiveCalls).toBe(1)

    // Advance well past the 2s expiration (10s total) — must trigger at most 1 expiry invalidation, not 8+
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(supportActiveCalls).toBe(2)
  })

  it('activates slow 60s fallback polling only when SSE stream enters ERROR state and reconnects with backoff', async () => {
    const counts = {
      ticket: 0,
      supportActive: 0,
    }

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input)
      if (url.endsWith('/super-admin/events/ticket')) {
        counts.ticket += 1
        return mockJsonResponse({ success: true, ticket: `sa-ticket-${counts.ticket}`, expiresInSeconds: 30 })
      }
      if (url.includes('/super-admin/support/active')) {
        counts.supportActive += 1
        return mockJsonResponse({ success: true, data: null })
      }
      return mockJsonResponse({ success: true, data: [] })
    })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 30000 } },
    })

    render(
      <AuthContext.Provider value={testAuthContext}>
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/dairies']}>
            <Routes>
              <Route path="/" element={<AppLayout />}>
                <Route path="dairies" element={<div>Dairies Route</div>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </AuthContext.Provider>
    )

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50)
    })
    expect(counts.ticket).toBe(1)
    expect(counts.supportActive).toBe(1)

    // Simulate SSE connection drop -> enters ERROR state and schedules 5s reconnect + 60s fallback polling
    await act(async () => {
      MockEventSource.instances[0].emitError()
      await vi.advanceTimersByTimeAsync(6000)
    })

    // Reconnect should have obtained a second ticket and opened a second EventSource
    expect(counts.ticket).toBe(2)
    expect(MockEventSource.instances).toHaveLength(2)

    // While still in ERROR state (before emitOpen), advancing 60s triggers 1 fallback poll (not 6x 10s polls)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(counts.supportActive).toBe(2)
  })
})
