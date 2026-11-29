import React from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { apiClient } from '@/api/client'
import { AuthContext } from '@/context/AuthContext'
import { ActivationPage } from '@/features/auth/ActivationPage'
import { LoginPage } from '@/features/auth/LoginPage'
import { DairyActivationModal } from '@/features/dairies/DairyActivationModal'
import { CreateDairyModal } from '@/features/dairies/CreateDairyModal'
import { TEST_DAIRIES, TEST_SUPER_ADMIN_USER, mockJsonResponse } from './fixtures/superAdminFixtures'

const testAuthContext: any = {
  user: { ...TEST_SUPER_ADMIN_USER, role: 'SUPER_ADMIN' },
  session: { token: 'test-token', expiresAt: '2099-01-01T00:00:00Z' },
  isAuthenticated: true,
  isLoading: false,
  hasPermission: () => true,
  hasAnyPermission: () => true,
  login: vi.fn(),
  logout: vi.fn(),
  refreshSession: vi.fn(),
}

function renderUi(ui: React.ReactElement, initialEntries: string[] = ['/']) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <AuthContext.Provider value={testAuthContext}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </QueryClientProvider>
    </AuthContext.Provider>
  )
}

describe('Super Admin No-Mock & Fail-Closed Production Behavior', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('ActivationPage fails closed on backend error even when dairyCode=DF-SAN-2813', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse({ error: 'Activation token missing or invalid' }, 404)
    )

    renderUi(<ActivationPage />, ['/activate?dairyCode=DF-SAN-2813'])

    await waitFor(() => {
      expect(screen.getByText(/Activation token missing or invalid/i)).toBeInTheDocument()
    })
    expect(screen.queryByText(/Request Verification OTP/i)).not.toBeInTheDocument()
  })

  it('DairyActivationModal never falls back to synthetic 123456 OTP or hardcoded mobile and rejects static OTPs', async () => {
    const onboardingDairy = {
      ...TEST_DAIRIES[0],
      id: 'dairy_new_01',
      code: 'DF-NEW-0001',
      status: 'draft_onboarding' as const,
      primaryAdminMobile: '',
      operationalReadiness: {
        ...TEST_DAIRIES[0].operationalReadiness,
        primaryAdminActivated: false,
        readinessScore: 25,
      },
    }

    const linkSpy = vi.spyOn(apiClient, 'getActivationLink').mockRejectedValueOnce(
      new Error('Existing activation tokens are hashed at rest and cannot be retrieved.')
    )
    const reqOtpSpy = vi.spyOn(apiClient, 'requestActivationOtp').mockResolvedValue({
      success: true,
      message: 'OTP sent via SMS',
    })
    const activateSpy = vi
      .spyOn(apiClient, 'activatePrimaryAdmin')
      .mockRejectedValue(new Error('Invalid or expired activation OTP'))

    const { unmount } = renderUi(
      <DairyActivationModal isOpen={true} onClose={vi.fn()} dairy={onboardingDairy} primaryAdmin={null} />
    )

    await waitFor(() => {
      expect(screen.getByText(/Instant 1-Click Activate/i)).toBeInTheDocument()
    })
    expect(screen.queryByText('7507495615')).not.toBeInTheDocument()

    // Without held rawToken, Super Admin modal fails closed locally and never bypasses activation
    fireEvent.click(screen.getByRole('button', { name: /Instant 1-Click Activate/i }))
    await waitFor(() => {
      expect(
        screen.getByText(/Primary Admin activation requires the single-use email token and Mobile OTP/i)
      ).toBeInTheDocument()
    })
    expect(reqOtpSpy).not.toHaveBeenCalled()
    expect(activateSpy).not.toHaveBeenCalled()
    unmount()

    // With a held rawToken, missing previewOtp stops at manual OTP entry and rejects static 123456
    linkSpy.mockResolvedValueOnce({
      inviteLink: 'https://dairy.dfarm.in/activate?token=live_token_123',
      rawToken: 'live_token_123',
    })
    renderUi(
      <DairyActivationModal isOpen={true} onClose={vi.fn()} dairy={onboardingDairy} primaryAdmin={null} />
    )
    await waitFor(() => {
      expect(screen.getByDisplayValue('https://dairy.dfarm.in/activate?token=live_token_123')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /Instant 1-Click Activate/i }))

    await waitFor(() => {
      expect(reqOtpSpy).toHaveBeenCalledTimes(1)
      expect(reqOtpSpy).toHaveBeenCalledWith('live_token_123', 'DF-NEW-0001')
      expect(screen.getByText(/Enter the OTP code to complete activation/i)).toBeInTheDocument()
    })
    expect(activateSpy).not.toHaveBeenCalled()

    // Attempting to submit static/mock OTP 123456 fails with visible API error
    const otpInput = screen.getByPlaceholderText('Enter 6-digit OTP')
    fireEvent.change(otpInput, { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Activate/i }))

    await waitFor(() => {
      expect(activateSpy).toHaveBeenCalledTimes(1)
      expect(screen.getByText(/Invalid or expired activation OTP/i)).toBeInTheDocument()
    })
  })

  it('CreateDairyModal does not inject hardcoded warna UUID, navigates on duplicate 409 existingDairyId, and resets state on close', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })

    vi.spyOn(apiClient, 'createDairy').mockRejectedValue(
      Object.assign(new Error('Dairy with this mobile or name already exists'), {
        existingDairyId: 'dairy_blr_0042',
        existingDairyCode: 'DF-BLR-0042',
      })
    )

    const onClose = vi.fn()
    const ModalHarness: React.FC<{ open: boolean }> = ({ open }) => (
      <AuthContext.Provider value={testAuthContext}>
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/dairies']}>
            <Routes>
              <Route path="/dairies" element={<CreateDairyModal isOpen={open} onClose={onClose} />} />
              <Route path="/dairies/:id" element={<div>Target Dairy Directory Page</div>} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </AuthContext.Provider>
    )

    const { container, rerender } = render(<ModalHarness open={true} />)
    expect(container.textContent).not.toContain('65190859-c8e2-4a06-b862-5ed7ad8628cb')

    fireEvent.change(screen.getByPlaceholderText('e.g. Sahyadri Valley Milk Co-op'), {
      target: { value: 'Duplicate Co-op Dairy' },
    })
    fireEvent.change(screen.getByPlaceholderText('e.g. 08027622345 or mobile'), {
      target: { value: '08027622345' },
    })
    fireEvent.change(screen.getByPlaceholderText('e.g. admin@dairy.org'), {
      target: { value: 'dup@dairy.org' },
    })
    fireEvent.change(screen.getByPlaceholderText('e.g. Survey No. 42, Main Chilling Road'), {
      target: { value: 'Main Dairy Road, Pune' },
    })
    fireEvent.change(screen.getByPlaceholderText('e.g. Kolhapur'), {
      target: { value: 'Pune' },
    })
    fireEvent.change(screen.getByPlaceholderText('6-digit pin'), {
      target: { value: '411001' },
    })

    fireEvent.click(screen.getByRole('button', { name: /Next: Assign Primary Admin/i }))

    await waitFor(() => {
      expect(screen.getByPlaceholderText('e.g. Rajesh Patil')).toBeInTheDocument()
    })

    fireEvent.change(screen.getByPlaceholderText('e.g. Rajesh Patil'), {
      target: { value: 'Dup Admin' },
    })
    fireEvent.change(screen.getByPlaceholderText('10-digit mobile (e.g. 9822098765)'), {
      target: { value: '9845012345' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Provision Dairy & Dispatch Invite/i }))

    await waitFor(() => {
      expect(screen.getByText(/Dairy with this mobile or name already exists/i)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Open Existing Dairy in Directory/i })).toBeInTheDocument()
    })

    // Closing via Escape resets step, apiError & duplicateExistingId cleanly on reopen
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()

    rerender(<ModalHarness open={true} />)
    await waitFor(() => {
      expect(screen.queryByText(/Open Existing Dairy in Directory/i)).not.toBeInTheDocument()
      expect(screen.queryByText(/Dairy with this mobile or name already exists/i)).not.toBeInTheDocument()
    })

    // Submit again and test duplicate navigation button routes to existing dairy
    fireEvent.change(screen.getByPlaceholderText('e.g. Sahyadri Valley Milk Co-op'), {
      target: { value: 'Duplicate Co-op Dairy' },
    })
    fireEvent.change(screen.getByPlaceholderText('e.g. 08027622345 or mobile'), {
      target: { value: '08027622345' },
    })
    fireEvent.change(screen.getByPlaceholderText('e.g. admin@dairy.org'), {
      target: { value: 'dup@dairy.org' },
    })
    fireEvent.change(screen.getByPlaceholderText('e.g. Survey No. 42, Main Chilling Road'), {
      target: { value: 'Main Dairy Road, Pune' },
    })
    fireEvent.change(screen.getByPlaceholderText('e.g. Kolhapur'), {
      target: { value: 'Pune' },
    })
    fireEvent.change(screen.getByPlaceholderText('6-digit pin'), {
      target: { value: '411001' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Next: Assign Primary Admin/i }))
    await waitFor(() => {
      expect(screen.getByPlaceholderText('e.g. Rajesh Patil')).toBeInTheDocument()
    })
    fireEvent.change(screen.getByPlaceholderText('e.g. Rajesh Patil'), {
      target: { value: 'Dup Admin' },
    })
    fireEvent.change(screen.getByPlaceholderText('10-digit mobile (e.g. 9822098765)'), {
      target: { value: '9845012345' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Provision Dairy & Dispatch Invite/i }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open Existing Dairy in Directory/i })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: /Open Existing Dairy in Directory/i }))

    await waitFor(() => {
      expect(screen.getByText('Target Dairy Directory Page')).toBeInTheDocument()
    })
  })

  it('LoginPage surfaces real backend OTP denial errors and rejects static OTP 555555', async () => {
    const loginFn = vi.fn().mockRejectedValue(new Error('Invalid or expired OTP'))
    const reqSpy = vi
      .spyOn(apiClient, 'requestOtp')
      .mockRejectedValueOnce(new Error('Malformed mobile number'))
      .mockResolvedValueOnce({
        success: true,
        message: 'OTP dispatched',
        requestId: 'req-live-01',
        expiresInSeconds: 300,
      })

    render(
      <AuthContext.Provider value={{ ...testAuthContext, isAuthenticated: false, user: null, login: loginFn }}>
        <MemoryRouter>
          <LoginPage />
        </MemoryRouter>
      </AuthContext.Provider>
    )

    fireEvent.click(screen.getByRole('button', { name: /Send Verification OTP/i }))
    await waitFor(() => {
      expect(screen.getByText(/Malformed mobile number/i)).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /Send Verification OTP/i }))
    await waitFor(() => {
      expect(reqSpy).toHaveBeenCalledTimes(2)
      expect(screen.getByPlaceholderText('• • • • • •')).toBeInTheDocument()
    })

    fireEvent.change(screen.getByPlaceholderText('• • • • • •'), { target: { value: '555555' } })
    fireEvent.click(screen.getByRole('button', { name: /Verify & Open Console/i }))

    await waitFor(() => {
      expect(loginFn).toHaveBeenCalled()
      expect(screen.getByText(/Invalid or expired OTP/i)).toBeInTheDocument()
    })
  })
})
