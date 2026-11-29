import React from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { apiClient } from '@/api/client'
import { storage } from '@/services/storage'
import { GlobalRatePoliciesPage } from '@/features/rate-policies/GlobalRatePoliciesPage'
import { GlobalFatSnfPoliciesPage } from '@/features/fat-snf-policies/GlobalFatSnfPoliciesPage'
import {
  TEST_FAT_SNF_POLICIES,
  TEST_RATE_POLICIES,
  mockJsonResponse,
} from './fixtures/superAdminFixtures'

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
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>{ui}</BrowserRouter>
    </QueryClientProvider>
  )
}

describe('Policy Management - Rate & FAT/SNF Engine (Real apiClient)', () => {
  beforeEach(() => {
    storage.clear()
    vi.restoreAllMocks()
  })

  it('creates, drafts, and publishes global rate policies via backend API', async () => {
    const newPolicy = { ...TEST_RATE_POLICIES[0], id: 'rp-new', policyCode: 'TEST-RP-01', versions: [] }
    const draftVersion = { ...TEST_RATE_POLICIES[0].versions[0], id: 'rpv-new', status: 'DRAFT' as const }
    const publishedVersion = { ...draftVersion, status: 'PUBLISHED' as const }

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: TEST_RATE_POLICIES }))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: newPolicy }))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: draftVersion }))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: publishedVersion }))

    const policies = await apiClient.getGlobalRatePolicies()
    expect(policies[0].versions[0].status).toBe('PUBLISHED')
    expect(policies[0].versions[0].parameters.cow?.baseRate).toBe(38)

    const created = await apiClient.createGlobalRatePolicy({
      policyCode: 'TEST-RP-01',
      name: 'Test Federation Price Floor',
      description: 'Automated rate floor',
      policyType: 'STANDARD_BASE',
    })
    expect(created.policyCode).toBe('TEST-RP-01')

    const drafted = await apiClient.createGlobalRatePolicyVersion(created.id, {
      effectiveFrom: '2026-06-01T00:00:00Z',
      parameters: { cow: { baseFat: 3.5, baseSnf: 8.5, baseRate: 36.5 } },
    })
    expect(drafted.status).toBe('DRAFT')

    const published = await apiClient.publishGlobalRatePolicyVersion(created.id, drafted.id)
    expect(published.status).toBe('PUBLISHED')
    expect(published.checksum).toBeDefined()
  })

  it('creates, drafts, and publishes global FAT/SNF policies via backend API', async () => {
    const newPolicy = { ...TEST_FAT_SNF_POLICIES[0], id: 'fs-new', policyCode: 'TEST-FS-01', versions: [] }
    const draftVersion = { ...TEST_FAT_SNF_POLICIES[0].versions[0], id: 'fsv-new', status: 'DRAFT' as const }
    const publishedVersion = { ...draftVersion, status: 'PUBLISHED' as const }

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: TEST_FAT_SNF_POLICIES }))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: newPolicy }))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: draftVersion }))
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: publishedVersion }))

    const policies = await apiClient.getGlobalFatSnfPolicies()
    expect(policies[0].versions[0].fatAdjustmentRules.length).toBeGreaterThan(0)

    const created = await apiClient.createGlobalFatSnfPolicy({
      policyCode: 'TEST-FS-01',
      name: 'Test Regional Adjustment Slabs',
    })
    const drafted = await apiClient.createGlobalFatSnfPolicyVersion(created.id, {
      effectiveFrom: '2026-07-01T00:00:00Z',
      milkCategory: 'COW',
      roundingPolicy: 'HALF_UP',
      fatAdjustmentRules: [
        { minFat: 3.0, maxFat: 3.5, deductionPerPoint: 0.2 },
        { minFat: 3.5, maxFat: 4.5, incentivePerPoint: 0.25 },
      ],
      snfAdjustmentRules: [{ minSnf: 8.0, maxSnf: 8.5, deductionPerPoint: 0.3 }],
    })
    expect(drafted.status).toBe('DRAFT')

    const published = await apiClient.publishGlobalFatSnfPolicyVersion(created.id, drafted.id)
    expect(published.status).toBe('PUBLISHED')
    expect(published.checksum).toBeDefined()
  })

  it('propagates backend validation and conflict errors during policy creation and publishing', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ error: 'Policy code MH-COOP-2026 already exists' }, 409))
      .mockResolvedValueOnce(mockJsonResponse({ error: 'Cannot publish policy without adjustment slabs' }, 400))

    await expect(
      apiClient.createGlobalRatePolicy({
        policyCode: 'MH-COOP-2026',
        name: 'Duplicate Code Policy',
        policyType: 'STANDARD_BASE',
      })
    ).rejects.toThrow(/already exists/i)

    await expect(
      apiClient.publishGlobalFatSnfPolicyVersion('fs-001', 'fsv-empty')
    ).rejects.toThrow(/without adjustment slabs/i)
  })

  it('renders GlobalRatePoliciesPage with live API data', async () => {
    vi.spyOn(apiClient, 'getGlobalRatePolicies').mockResolvedValue(TEST_RATE_POLICIES)
    renderWithProviders(<GlobalRatePoliciesPage />)

    expect(screen.getByText('Global Rate Policy Management')).toBeInTheDocument()
    expect(screen.getByText('Create Rate Policy')).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByText('Maharashtra State Cooperative Baseline Rate Policy')).toBeInTheDocument()
    })

    expect(
      screen.getAllByText(/Authorized Dairy \/ Federation Procurement Price Floor/i).length
    ).toBeGreaterThan(0)
  })

  it('renders GlobalFatSnfPoliciesPage with live API data', async () => {
    vi.spyOn(apiClient, 'getGlobalFatSnfPolicies').mockResolvedValue(TEST_FAT_SNF_POLICIES)
    renderWithProviders(<GlobalFatSnfPoliciesPage />)

    expect(screen.getByText('Global FAT/SNF Adjustment Policy')).toBeInTheDocument()
    expect(screen.getByText('Create FAT/SNF Policy')).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByText('Standard Precision Deduction Policy 2026')).toBeInTheDocument()
    })

    expect(screen.getAllByText(/Quality Calibration Specification/i).length).toBeGreaterThan(0)
  })
})
