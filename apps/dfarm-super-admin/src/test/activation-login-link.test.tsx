// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ActivationPage, resolveDairyAdminPortalUrl } from '@/features/auth/ActivationPage'

const mockValidateActivationToken = vi.fn()
const mockRequestActivationOtp = vi.fn()
const mockActivatePrimaryAdmin = vi.fn()

vi.mock('@/api/client', () => ({
  apiClient: {
    validateActivationToken: (...args: any[]) => mockValidateActivationToken(...args),
    requestActivationOtp: (...args: any[]) => mockRequestActivationOtp(...args),
    activatePrimaryAdmin: (...args: any[]) => mockActivatePrimaryAdmin(...args),
  },
}))

const renderActivation = () =>
  render(
    <MemoryRouter initialEntries={['/activate?token=tok_123&dairyCode=DF-KOL-8500']}>
      <ActivationPage />
    </MemoryRouter>
  )

describe('resolveDairyAdminPortalUrl', () => {
  const legacyHosts = ['dairy.dfarm.in', 'dfarm-dairy-admin.pages.dev', 'dfarm-dairy-admin.pankajye5656.workers.dev']
  const defaultProdUrl = 'https://dfarm.pankajye5656.workers.dev/login'

  it('rewrites legacy unprovisioned hosts to live dfarm worker /login in production', () => {
    for (const host of legacyHosts) {
      expect(
        resolveDairyAdminPortalUrl({
          configured: `https://${host}`,
          isStaging: false,
          hostname: 'superadmin.pankajye5656.workers.dev',
          port: '',
          origin: 'https://superadmin.pankajye5656.workers.dev',
          defaultProdUrl,
          legacyHosts,
        })
      ).toBe(defaultProdUrl)
    }
  })

  it('appends /login to explicit custom domain URL without rewriting it', () => {
    expect(
      resolveDairyAdminPortalUrl({
        configured: 'https://dairy-portal.example.org',
        isStaging: false,
        hostname: 'superadmin.example.org',
        port: '',
        origin: 'https://superadmin.example.org',
        defaultProdUrl,
        legacyHosts,
      })
    ).toBe('https://dairy-portal.example.org/login')
  })

  it('preserves staging URL without falling back to production host', () => {
    expect(
      resolveDairyAdminPortalUrl({
        configured: 'https://dairy.dfarm.in',
        isStaging: true,
        hostname: 'staging-superadmin.example.org',
        port: '',
        origin: 'https://staging-superadmin.example.org',
      })
    ).toBe('https://dairy.dfarm.in/login')

    expect(
      resolveDairyAdminPortalUrl({
        configured: '',
        isStaging: true,
        hostname: 'staging-superadmin.example.org',
        port: '',
        origin: 'https://staging-superadmin.example.org',
      })
    ).toBe('https://staging-superadmin.example.org/login')
  })

  it('uses opposite localhost port during local development', () => {
    expect(
      resolveDairyAdminPortalUrl({
        configured: '',
        isStaging: false,
        hostname: 'localhost',
        port: '5173',
        origin: 'http://localhost:5173',
        defaultProdUrl,
        legacyHosts,
      })
    ).toBe('http://localhost:5174/login')
  })
})

describe('Super Admin ActivationPage Dairy Admin login link rendering', () => {
  beforeEach(() => {
    mockValidateActivationToken.mockReset()
    mockRequestActivationOtp.mockReset()
    mockActivatePrimaryAdmin.mockReset()
  })

  afterEach(() => {
    cleanup()
  })

  it('renders live /login href on Go to Dairy Admin Login button when already consumed', async () => {
    mockValidateActivationToken.mockResolvedValue({ code: 'ALREADY_CONSUMED' })

    renderActivation()

    const link = await screen.findByRole('link', { name: /go to dairy admin login/i })
    expect(link.getAttribute('href')).toBe('https://dfarm.pankajye5656.workers.dev/login')
  })

  it('renders live /login href on Proceed to Dairy Admin Login button after activation success', async () => {
    mockValidateActivationToken.mockResolvedValue({
      code: 'VALID',
      data: {
        dairyId: 'd-1',
        dairyName: 'SP Dairy',
        dairyCode: 'DF-KOL-8500',
        adminId: 'a-1',
        adminName: 'Swapnil Patil',
        maskedEmail: 's***@example.com',
        maskedMobile: '+91******1234',
        expiresAt: new Date(Date.now() + 86400_000).toISOString(),
      },
    })
    mockRequestActivationOtp.mockResolvedValue({
      message: 'OTP sent',
      devOtpHint: '123456',
    })
    mockActivatePrimaryAdmin.mockResolvedValue({ success: true })

    renderActivation()

    fireEvent.click(await screen.findByRole('button', { name: /send verification otp/i }))
    fireEvent.click(await screen.findByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /confirm & activate dairy admin account/i }))

    const proceedLink = await screen.findByRole('link', { name: /proceed to dairy admin login/i })
    expect(proceedLink.getAttribute('href')).toBe('https://dfarm.pankajye5656.workers.dev/login')
  })
})
