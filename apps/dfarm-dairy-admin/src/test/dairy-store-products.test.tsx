// @vitest-environment jsdom
import React from 'react'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, waitFor, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { DairyStoreProducts } from '@/pages/store/DairyStoreProducts'

const mockApi = vi.hoisted(() => ({
  dairyStore: {
    resolveMediaUrl: vi.fn((p: string | null) => p || null),
    getAccess: vi.fn(),
    listMilkOfferings: vi.fn(),
    listProducts: vi.fn(),
    createProduct: vi.fn(),
    updateProduct: vi.fn(),
    updatePrice: vi.fn(),
    adjustStock: vi.fn(),
    updateAvailability: vi.fn(),
    updateStatus: vi.fn(),
    uploadImage: vi.fn(),
    listMovements: vi.fn(),
  },
}))

vi.mock('@/api', () => ({ api: mockApi }))

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u-1', dairyId: 'd-1', fullName: 'Admin' },
    hasPermission: () => true,
  }),
}))

function renderWithClient(node: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>)
}

describe('DairyStoreProducts', () => {
  afterEach(() => {
    cleanup()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mockApi.dairyStore.listMilkOfferings.mockResolvedValue([
      {
        milkCategory: 'COW',
        displayName: 'Cow Milk',
        hasActiveRate: true,
        ratePerLiter: 54,
        availableStockQuantity: 100,
        measurementUnit: 'LITERS',
      },
    ])
  })

  it('shows shop-disabled notice for NO dairy while preserving read-only Dairy Milk offerings', async () => {
    mockApi.dairyStore.getAccess.mockResolvedValue({
      organizationId: 'd-1',
      hasOwnShop: false,
      canRead: false,
      canManage: false,
      dairyStatus: 'ACTIVE',
    })

    renderWithClient(<DairyStoreProducts />)

    await waitFor(() => {
      expect(screen.getByText('Dairy-Owned Shop Not Enabled')).toBeTruthy()
    })
    expect(screen.getByText('Cow Milk')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /add product/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /manage categories/i })).toBeNull()
  })

  it('renders products and allows creating a product for YES dairy', async () => {
    mockApi.dairyStore.getAccess.mockResolvedValue({
      organizationId: 'd-1',
      hasOwnShop: true,
      canRead: true,
      canManage: true,
      dairyStatus: 'ACTIVE',
    })
    mockApi.dairyStore.listProducts.mockResolvedValue({
      categories: [{ id: 'cat-1', name: 'Paneer & Cheese' }],
      summary: {
        totalProducts: 1,
        activeProducts: 1,
        inactiveProducts: 0,
        lowStockProducts: 0,
        outOfStockProducts: 0,
      },
      products: [
        {
          id: 'p-1',
          name: 'Fresh Paneer',
          sku: 'PANEER-200G',
          categoryName: 'Paneer & Cheese',
          sellingPrice: 95,
          unit: 'PACK',
          packSize: '200 g',
          stockQuantity: 12,
          lowStockThreshold: 5,
          isLowStock: false,
          isOutOfStock: false,
          availabilityStatus: 'AVAILABLE',
          isActive: true,
          version: 1,
          imageUrl: null,
        },
      ],
    })
    mockApi.dairyStore.createProduct.mockResolvedValue({ id: 'p-2' })

    renderWithClient(<DairyStoreProducts />)

    await waitFor(() => {
      expect(screen.getByText('Fresh Paneer')).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: /add product/i }))
    fireEvent.change(screen.getByPlaceholderText(/Fresh Malai Paneer/i), {
      target: { value: 'Fresh Curd' },
    })
    fireEvent.change(screen.getByPlaceholderText(/PANEER-200G/i), {
      target: { value: 'CURD-400G' },
    })
    const priceInputs = document.querySelectorAll('input[type="number"]')
    fireEvent.change(priceInputs[0]!, { target: { value: '45' } })
    fireEvent.click(screen.getByRole('button', { name: /create product/i }))

    await waitFor(() => {
      expect(mockApi.dairyStore.createProduct).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Fresh Curd',
          sku: 'CURD-400G',
          sellingPrice: 45,
        })
      )
    })
  })

  it('restricts category creation/editing to Super Admin while allowing Dairy Admin to select synced categories', async () => {
    mockApi.dairyStore.getAccess.mockResolvedValue({
      organizationId: 'd-1',
      hasOwnShop: true,
      canRead: true,
      canManage: true,
      dairyStatus: 'ACTIVE',
    })
    mockApi.dairyStore.listProducts.mockResolvedValue({
      categories: [
        {
          id: 'cat-1',
          name: 'Paneer & Cheese',
          sortOrder: 3,
          isActive: true,
          imageUrl: '/api/v1/platform/central-store/category-images/cat-1?token=tok',
        },
      ],
      summary: {
        totalProducts: 0,
        activeProducts: 0,
        inactiveProducts: 0,
        lowStockProducts: 0,
        outOfStockProducts: 0,
      },
      products: [],
    })
    mockApi.dairyStore.createProduct.mockResolvedValue({ id: 'p-3' })

    renderWithClient(<DairyStoreProducts />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /add product/i })).toBeTruthy()
    })

    // Dairy Admin must NOT see Manage Categories button
    expect(screen.queryByRole('button', { name: /manage categories/i })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /add product/i }))
    // Dairy Admin must NOT see + New Category button
    expect(screen.queryByRole('button', { name: /\+ new category/i })).toBeNull()
    expect(screen.getByText(/Managed by Super Admin/i)).toBeTruthy()

    // Dairy Admin CAN still select the Super Admin category and see its preview image
    const categorySelect = document.getElementById('dairy-product-category') as HTMLSelectElement
    fireEvent.change(categorySelect, { target: { value: 'cat-1' } })
    await waitFor(() => {
      expect(screen.getByText(/Category image configured by Super Admin/i)).toBeTruthy()
    })

    fireEvent.change(screen.getByPlaceholderText(/Fresh Malai Paneer/i), {
      target: { value: 'Malai Paneer 250g' },
    })
    fireEvent.change(screen.getByPlaceholderText(/PANEER-200G/i), {
      target: { value: 'MPAN-250G' },
    })
    const priceInputs = document.querySelectorAll('input[type="number"]')
    fireEvent.change(priceInputs[0]!, { target: { value: '120' } })
    fireEvent.click(screen.getByRole('button', { name: /create product/i }))

    await waitFor(() => {
      expect(mockApi.dairyStore.createProduct).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Malai Paneer 250g',
          sku: 'MPAN-250G',
          categoryId: 'cat-1',
          sellingPrice: 120,
        })
      )
    })
  })
})
