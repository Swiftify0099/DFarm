// @vitest-environment jsdom
import React from 'react'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { CentralStoreProductsPage } from '@/features/central-store/CentralStoreProductsPage'

const mockState = vi.hoisted(() => ({
  permissions: ['central_store:read', 'central_store:manage'] as string[],
  centralStoreApi: {
    resolveMediaUrl: vi.fn((p: string | null) => p || null),
    listProducts: vi.fn(),
    listCategories: vi.fn(),
    createCategory: vi.fn(),
    updateCategory: vi.fn(),
    uploadCategoryImage: vi.fn(),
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
    expect(screen.getByRole('button', { name: /manage categories/i })).toBeTruthy()
  })

  it('enforces read-only mode for Platform Operator without write permissions', async () => {
    mockState.permissions = ['central_store:read']
    renderPage()
    await waitFor(() => {
      expect(screen.getByText('DFarm Pure Ghee')).toBeTruthy()
    })
    expect(screen.getByText(/Read-only access/i)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /add central product/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /manage categories/i })).toBeNull()
  })

  it('allows adding a custom category inline and using it when creating a central product', async () => {
    mockState.centralStoreApi.createCategory.mockResolvedValue({
      id: 'c-custom',
      slug: 'cat-shrikhand',
      name: 'Traditional Sweets',
      sortOrder: 50,
      isActive: true,
    })
    mockState.centralStoreApi.createProduct.mockResolvedValue({ id: 'cp-2' })

    renderPage()
    await waitFor(() => {
      expect(screen.getByText('DFarm Pure Ghee')).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: /add central product/i }))
    fireEvent.click(screen.getByRole('button', { name: /\+ new category/i }))
    fireEvent.change(screen.getByLabelText(/new category name/i), {
      target: { value: 'Traditional Sweets' },
    })
    fireEvent.click(screen.getByRole('button', { name: /^add$/i }))

    await waitFor(() => {
      expect(mockState.centralStoreApi.createCategory).toHaveBeenCalledWith({
        name: 'Traditional Sweets',
        description: null,
        sortOrder: undefined,
      })
    })

    const categorySelect = document.getElementById('central-product-category') as HTMLSelectElement
    await waitFor(() => {
      expect(categorySelect.value).toBe('c-custom')
    })

    fireEvent.change(screen.getByPlaceholderText(/DFarm Pure Cow Ghee/i), {
      target: { value: 'Kesar Shrikhand' },
    })
    fireEvent.change(screen.getByPlaceholderText(/DFARM-GHEE-500ML/i), {
      target: { value: 'DFARM-SHRIKHAND-500G' },
    })
    const numberInputs = document.querySelectorAll('input[type="number"]')
    fireEvent.change(numberInputs[0]!, { target: { value: '220' } })
    fireEvent.click(screen.getByRole('button', { name: /create central product/i }))

    await waitFor(() => {
      expect(mockState.centralStoreApi.createProduct).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Kesar Shrikhand',
          sku: 'DFARM-SHRIKHAND-500G',
          categoryId: 'c-custom',
          sellingPrice: 220,
        })
      )
    })
  })

  it('allows adding, editing, and deactivating categories from Manage Categories modal', async () => {
    mockState.centralStoreApi.createCategory.mockResolvedValue({
      id: 'c-new',
      name: 'Ice Cream',
      description: 'Frozen dairy desserts',
      sortOrder: 60,
      isActive: true,
    })
    mockState.centralStoreApi.updateCategory.mockResolvedValue({
      id: 'c-1',
      name: 'Ghee & Butter',
      sortOrder: 4,
      isActive: false,
    })

    renderPage()
    await waitFor(() => {
      expect(screen.getByText('DFarm Pure Ghee')).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: /manage categories/i }))
    fireEvent.change(screen.getByPlaceholderText(/Traditional Sweets, Beverages/i), {
      target: { value: 'Ice Cream' },
    })
    fireEvent.click(screen.getByRole('button', { name: /^add category$/i }))

    await waitFor(() => {
      expect(mockState.centralStoreApi.createCategory).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Ice Cream' })
      )
    })
    await waitFor(() => {
      expect(screen.getByText('Category "Ice Cream" added.')).toBeTruthy()
    })

    fireEvent.click(screen.getByTitle('Edit Ghee & Butter'))
    fireEvent.change(screen.getByDisplayValue('Ghee & Butter'), {
      target: { value: 'Pure Ghee & Butter' },
    })
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }))
    await waitFor(() => {
      expect(mockState.centralStoreApi.updateCategory).toHaveBeenCalledWith(
        'c-1',
        expect.objectContaining({ name: 'Pure Ghee & Butter' })
      )
    })

    const deactivateButtons = screen.getAllByRole('button', { name: /^deactivate$/i })
    fireEvent.click(deactivateButtons[deactivateButtons.length - 1]!)
    await waitFor(() => {
      expect(mockState.centralStoreApi.updateCategory).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ isActive: false })
      )
    })
  })

  it('uploads category images when creating inline, from Manage Categories, or updating an existing category', async () => {
    mockState.centralStoreApi.createCategory.mockResolvedValue({
      id: 'c-img-1',
      name: 'Fresh Sweets',
      sortOrder: 50,
      isActive: true,
      imageUrl: null,
    })
    mockState.centralStoreApi.uploadCategoryImage.mockResolvedValue({
      id: 'c-img-1',
      name: 'Fresh Sweets',
      sortOrder: 50,
      isActive: true,
      hasImage: true,
      imageUrl: '/api/v1/platform/central-store/category-images/c-img-1?token=abc',
    })

    renderPage()
    await waitFor(() => {
      expect(screen.getByText('DFarm Pure Ghee')).toBeTruthy()
    })

    const imgFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'sweets.png', {
      type: 'image/png',
    })

    // 1. Upload category image inside Manage Categories -> Add New Category
    fireEvent.click(screen.getByRole('button', { name: /manage categories/i }))
    fireEvent.change(screen.getByPlaceholderText(/Traditional Sweets, Beverages/i), {
      target: { value: 'Fresh Sweets' },
    })
    fireEvent.change(screen.getByLabelText(/^category image$/i), {
      target: { files: [imgFile] },
    })
    fireEvent.click(screen.getByRole('button', { name: /^add category$/i }))

    await waitFor(() => {
      expect(mockState.centralStoreApi.uploadCategoryImage).toHaveBeenCalledWith(
        'c-img-1',
        expect.objectContaining({
          filename: 'sweets.png',
          mimeType: 'image/png',
          contentBase64: expect.any(String),
        })
      )
    })

    // 2. Upload category image for an existing category via dedicated button
    fireEvent.click(screen.getByTitle('Upload Image for Ghee & Butter'))
    fireEvent.change(screen.getByLabelText(/upload category image file/i), {
      target: { files: [imgFile] },
    })
    fireEvent.click(screen.getByRole('button', { name: /upload category image/i }))

    await waitFor(() => {
      expect(mockState.centralStoreApi.uploadCategoryImage).toHaveBeenCalledWith(
        'c-1',
        expect.objectContaining({
          filename: 'sweets.png',
          mimeType: 'image/png',
        })
      )
    })
  })
})
