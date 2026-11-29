import React from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { storage } from '@/services/storage'
import { apiClient } from '@/api/client'
import { AuthContext } from '@/context/AuthContext'
import { PlatformSettingsPage } from '@/features/settings/PlatformSettingsPage'
import { DairyLocationsPage } from '@/features/locations/DairyLocationsPage'
import {
  TEST_DAIRIES,
  TEST_PLATFORM_SETTINGS,
  TEST_SUPER_ADMIN_USER,
  mockJsonResponse,
} from './fixtures/superAdminFixtures'

vi.mock('@googlemaps/js-api-loader', () => ({
  setOptions: vi.fn(),
  importLibrary: vi.fn(async (lib: string) => {
    if (lib === 'maps') {
      return {
        Map: vi.fn().mockImplementation(() => ({
          setCenter: vi.fn(),
          setZoom: vi.fn(),
          addListener: vi.fn(),
        })),
      }
    }
    if (lib === 'marker') {
      return {
        Marker: vi.fn().mockImplementation(() => ({
          setPosition: vi.fn(),
          getPosition: vi.fn(() => ({ lat: () => 18.5204, lng: () => 73.8567 })),
          addListener: vi.fn(),
        })),
      }
    }
    if (lib === 'geocoding') {
      return {
        Geocoder: vi.fn().mockImplementation(() => ({
          geocode: vi.fn(),
        })),
      }
    }
    if (lib === 'places') {
      return {
        AutocompleteService: vi.fn().mockImplementation(() => ({
          getPlacePredictions: vi.fn(),
        })),
      }
    }
    return {}
  }),
}))

const mockAuthValue: any = {
  user: {
    ...TEST_SUPER_ADMIN_USER,
    role: 'SUPER_ADMIN',
  },
  session: {
    token: 'test_token',
    expiresAt: '2099-01-01T00:00:00Z',
  },
  isAuthenticated: true,
  isLoading: false,
  hasPermission: () => true,
  hasAnyPermission: () => true,
  login: vi.fn(),
  logout: vi.fn(),
  refreshSession: vi.fn(),
}

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,
      },
    },
  })

  return render(
    <AuthContext.Provider value={mockAuthValue}>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>{ui}</BrowserRouter>
      </QueryClientProvider>
    </AuthContext.Provider>
  )
}

describe('Platform Settings & Dairy Locations Directory (Real apiClient)', () => {
  beforeEach(() => {
    storage.clear()
    vi.restoreAllMocks()
  })

  it('retrieves platform infrastructure configuration from backend API', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse({ success: true, data: TEST_PLATFORM_SETTINGS })
    )

    const settings = await apiClient.getPlatformSettings()
    expect(settings.platformName).toBe('DFarm Federation')
    expect(settings.databaseCluster.status).toBe('CONNECTED')
    expect(settings.databaseCluster.isolationModel).toBe('DATABASE_PER_TENANT')
    expect(settings.smsGateway.provider).toContain('Dove SMS')
    expect(settings.smsGateway.status).toBe('OPERATIONAL')
    expect(settings.razorpaySaaS.scope).toContain('SaaS')
    expect(settings.razorpaySaaS.farmerPayoutBoundary).toContain('strictly prohibited')
    expect(settings.securityPolicies.credentialStorage).toContain('AES-256-GCM')
  })

  it('fails closed when platform settings endpoint returns backend error', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse({ success: false, error: 'Platform settings store unavailable' }, 503)
    )
    await expect(apiClient.getPlatformSettings()).rejects.toThrow(/Platform settings store unavailable/i)
  })

  it('renders PlatformSettingsPage with backend system configuration and guardrails', async () => {
    vi.spyOn(apiClient, 'getPlatformSettings').mockResolvedValue(TEST_PLATFORM_SETTINGS)
    renderWithProviders(<PlatformSettingsPage />)

    expect(screen.getByRole('heading', { level: 1, name: /Platform Configuration/i })).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByText('PostgreSQL Tenant Database Cluster')).toBeInTheDocument()
    })

    expect(screen.getByText('SMS & OTP Dispatch Provider')).toBeInTheDocument()
    expect(screen.getByText('Razorpay Payment Gateway Scope')).toBeInTheDocument()
    expect(screen.getByText(/Platform SaaS Subscriptions & AMC Invoicing Only/i)).toBeInTheDocument()
  }, 15000)

  it('renders DairyLocationsPage with geo-coordinates and discovery status from API', async () => {
    vi.spyOn(apiClient, 'getDairies').mockResolvedValue(TEST_DAIRIES)
    renderWithProviders(<DairyLocationsPage />)

    expect(screen.getByText('Dairy Locations & Discovery Directory')).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getAllByText(/Amrith Milk Producer Co-op/i).length).toBeGreaterThan(0)
    })

    expect(screen.getAllByText(/DF-BLR-0042/i).length).toBeGreaterThan(0)
  }, 15000)
})
