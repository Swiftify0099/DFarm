import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider, useAuth } from '@/context/AuthContext'
import { Login } from '@/pages/auth/Login'
import { ClayModal } from '@/components/ui/ClayModal'
import { useDairyAdminRealtimeEvents } from '@/hooks/useDairyAdminRealtimeEvents'
import { clearStoredAuth, setStoredAuth } from '@/api/client'

describe('Dairy Admin Login Hooks, Render Stability & Realtime Guards', () => {
  beforeEach(() => {
    clearStoredAuth()
    localStorage.clear()
    vi.restoreAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
    document.body.style.overflow = ''
  })

  it('mounts AuthProvider + Login once without redundant mount state flips or unauthenticated /me calls', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    let renderCount = 0

    const RenderProbe: React.FC = () => {
      const auth = useAuth()
      renderCount += 1
      return <span data-testid="auth-loading">{String(auth.isLoading)}</span>
    }

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider>
          <RenderProbe />
          <Login />
        </AuthProvider>
      </MemoryRouter>
    )

    expect(screen.getByTestId('auth-loading').textContent).toBe('false')
    expect(screen.getByText('DFarm Dairy Admin')).toBeTruthy()
    expect(renderCount).toBe(1)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('keeps AuthContext value referentially stable across unrelated parent re-renders', () => {
    const observedValues: Array<ReturnType<typeof useAuth>> = []

    const AuthObserver: React.FC = () => {
      const auth = useAuth()
      observedValues.push(auth)
      return null
    }

    const Wrapper: React.FC<{ tick: number }> = ({ tick }) => (
      <AuthProvider>
        <span data-testid="tick">{tick}</span>
        <AuthObserver />
      </AuthProvider>
    )

    const { rerender } = render(<Wrapper tick={1} />)
    rerender(<Wrapper tick={2} />)

    expect(observedValues.length).toBe(2)
    expect(observedValues[0]).toBe(observedValues[1])
  })

  it('runs OTP resend countdown timer cleanly and resets on step change', async () => {
    vi.useFakeTimers()
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, message: 'OTP sent' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider>
          <Login />
        </AuthProvider>
      </MemoryRouter>
    )

    const mobileInput = screen.getByPlaceholderText('e.g. 7755995615')
    fireEvent.change(mobileInput, { target: { value: '9876543210' } })
    await act(async () => {
      fireEvent.submit(mobileInput.closest('form')!)
    })

    const resendBtn60 = screen.getByRole('button', { name: /Resend in 60s/i }) as HTMLButtonElement
    expect(resendBtn60.disabled).toBe(true)

    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    const resendBtn59 = screen.getByRole('button', { name: /Resend in 59s/i }) as HTMLButtonElement
    expect(resendBtn59.disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: /Change Mobile Number/i }))
    expect(screen.getByPlaceholderText('e.g. 7755995615')).toBeTruthy()
  })

  it('does not poll or connect SSE when useDairyAdminRealtimeEvents is disabled', () => {
    vi.useFakeTimers()
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const queryClient = new QueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

    const Probe: React.FC<{ onEvent: () => void }> = ({ onEvent }) => {
      const { connectionState, isLive, lastEventId } = useDairyAdminRealtimeEvents({
        enabled: false,
        onEvent,
      })
      return (
        <span data-testid="sse-state">
          {connectionState}:{String(isLive)}:{String(lastEventId)}
        </span>
      )
    }

    render(
      <QueryClientProvider client={queryClient}>
        <Probe onEvent={() => {}} />
      </QueryClientProvider>
    )

    act(() => {
      vi.advanceTimersByTime(30000)
    })

    expect(screen.getByTestId('sse-state').textContent).toBe('DISCONNECTED:false:null')
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(invalidateSpy).not.toHaveBeenCalled()
  })

  it('does not tear down and re-request SSE ticket when inline onEvent callback changes', async () => {
    setStoredAuth('jwt-token', 'dairy-1', { id: 'u-1', dairyId: 'dairy-1' })

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      () => new Promise(() => {}) // Keep initial ticket request pending
    )
    const queryClient = new QueryClient()

    const Probe: React.FC<{ onEvent: () => void }> = ({ onEvent }) => {
      useDairyAdminRealtimeEvents({ enabled: true, onEvent })
      return null
    }

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <Probe onEvent={() => {}} />
      </QueryClientProvider>
    )

    expect(fetchSpy).toHaveBeenCalledTimes(1)

    rerender(
      <QueryClientProvider client={queryClient}>
        <Probe onEvent={() => {}} />
      </QueryClientProvider>
    )

    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it('does not mutate document.body.style.overflow when ClayModal is closed and restores it on close', () => {
    document.body.style.overflow = 'auto'

    const { rerender } = render(
      <ClayModal isOpen={false} onClose={() => {}} title="Closed Modal">
        Body
      </ClayModal>
    )
    expect(document.body.style.overflow).toBe('auto')

    rerender(
      <ClayModal isOpen={true} onClose={() => {}} title="Open Modal">
        Body
      </ClayModal>
    )
    expect(document.body.style.overflow).toBe('hidden')

    rerender(
      <ClayModal isOpen={false} onClose={() => {}} title="Closed Modal">
        Body
      </ClayModal>
    )
    expect(document.body.style.overflow).toBe('auto')
  })
})
