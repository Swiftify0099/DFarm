// @vitest-environment jsdom
import React from 'react'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { CentralStoreProductsPage } from '@/features/central-store/CentralStoreProductsPage'

const mockState = vi.hoisted(() => ({
  permissions: ['central_store:read', 'central_store:manage'] as string[],
  centralStoreApi: {
    resolveMediaUrl: vi.fn((p: string | null) => p || null),
    listProducts: vi.fn(),
    createProduct: vi.fn(),
    updateProduct: vi.fn(),
    updatePrice: vi.fn(),
    adjustStock: vi.fn(),
    updateAvailability: vi.fn(),
    updateVisibility: vi.fn(),
    updateStatus: vi.fn(),
    uploadImage: vi.fn(),
    listMovements: vi.fn(),
  },
}))

vi.mock('@/api/client', () => ({ centralStoreApi: mockState.centralStoreApi }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'sa-1',
      fullName: 'Super Admin',
      permissions: mockState.permissions,
    },
  }),
}))

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <CentralStoreProductsPage />
    </QueryClientProvider>
  )
}

describe('CentralStoreProductsPage', () => {
  afterEach(() => {
    cleanup()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mockState.permissions = ['central_store:read', 'central_store:manage']
    mockState.centralStoreApi.listProducts.mockResolvedValue({
      categories: [{ id: 'c-1', name: 'Ghee & Butter' }],
      locations: [{ id: 'l-1', code: 'DFARM_CENTRAL_WAREHOUSE', name: 'DFarm Central Warehouse', isDefault: true }],
      summary: {
        totalProducts: 1,
        activeProducts: 1,
        inactiveProducts: 0,
        lowStockProducts: 0,
        outOfStockProducts: 0,
      },
      products: [
        {
          id: 'cp-1',
          name: 'DFarm Pure Ghee',
          sku: 'DFARM-GHEE-500ML',
          categoryName: 'Ghee & Butter',
          locationCode: 'DFARM_CENTRAL_WAREHOUSE',
          sellingPrice: 640,
          unit: 'JAR',
          packSize: '500 ml',
          stockQuantity: 40,
          lowStockThreshold: 10,
          isLowStock: false,
          isOutOfStock: false,
          availabilityStatus: 'AVAILABLE',
          visibilityStatus: 'VISIBLE',
          isActive: true,
          version: 1,
          imageUrl: null,
        },
      ],
    })
  })

  it('allows Super Admin to see central products and Add Central Product CTA', async () => {
    renderPage()
    await waitFor(() => {
      expect(screen.getByText('DFarm Pure Ghee')).toBeTruthy()
    })
    expect(screen.getByRole('button', { name: /add central product/i })).toBeTruthy()
  })

  it('enforces read-only mode for Platform Operator without write permissions', async () => {
    mockState.permissions = ['central_store:read']
    renderPage()
    await waitFor(() => {
      expect(screen.getByText('DFarm Pure Ghee')).toBeTruthy()
    })
    expect(screen.getByText(/Read-only access/i)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /add central product/i })).toBeNull()
  })
})
