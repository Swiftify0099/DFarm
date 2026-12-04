// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { FeedInventory } from '@/pages/feed/FeedInventory'
import { api } from '@/api'
import { DairyAdminIndexedDB } from '@/services/dairy-indexeddb'
import type { FeedProduct } from '@/types'

const mockUser = {
  id: 'admin-1',
  mobileNumber: '+919999999999',
  fullName: 'Ramesh Patel',
  dairyId: 'dairy-uuid-1111',
  dairyName: 'Shree Ganesh Dairy',
  dairyCode: 'SGD-01',
  isPrimaryAdmin: true,
  role: 'PRIMARY_DAIRY_ADMIN' as const,
  permissions: ['feed:manage', 'feed:sale'],
  lastLoginAt: new Date().toISOString(),
  sessionToken: 'tok-1',
}

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    isAuthenticated: true,
    hasPermission: () => true,
  }),
}))

function createMockIndexedDB() {
  const databases = new Map<string, Map<string, Map<string, any>>>()

  const makeReq = () => {
    const req: any = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
    }
    return req
  }

  return {
    open(name: string) {
      const req = makeReq()
      if (!databases.has(name)) {
        databases.set(name, new Map())
      }
      const dbStores = databases.get(name)!

      const fakeDb: any = {
        objectStoreNames: {
          contains: (s: string) => dbStores.has(s),
        },
        createObjectStore: (s: string) => {
          if (!dbStores.has(s)) dbStores.set(s, new Map())
          const storeMap = dbStores.get(s)!
          const indexes = new Set<string>()
          return {
            indexNames: { contains: (i: string) => indexes.has(i) },
            createIndex: (i: string) => {
              indexes.add(i)
            },
            _map: storeMap,
          }
        },
        transaction: (storeNames: string | string[]) => {
          const names = Array.isArray(storeNames) ? storeNames : [storeNames]
          const tx: any = {
            oncomplete: null,
            onerror: null,
            onabort: null,
            objectStore: (s: string) => {
              if (!dbStores.has(s)) dbStores.set(s, new Map())
              const map = dbStores.get(s)!
              return {
                put: (val: any) => {
                  const k = val.storageKey ?? val.key
                  map.set(k, val)
                },
                delete: (k: string) => {
                  map.delete(k)
                },
                get: (k: string) => {
                  const r = makeReq()
                  queueMicrotask(() => {
                    r.result = map.get(k)
                    r.onsuccess?.({ target: r })
                  })
                  return r
                },
                index: (field: string) => ({
                  getAll: (range: { value: string }) => {
                    const r = makeReq()
                    queueMicrotask(() => {
                      r.result = Array.from(map.values()).filter((v) => v[field] === range.value)
                      r.onsuccess?.({ target: r })
                    })
                    return r
                  },
                  getAllKeys: (range: { value: string }) => {
                    const r = makeReq()
                    queueMicrotask(() => {
                      r.result = Array.from(map.entries())
                        .filter(([, v]) => v[field] === range.value)
                        .map(([k]) => k)
                      r.onsuccess?.({ target: r })
                    })
                    return r
                  },
                }),
              }
            },
          }
          setTimeout(() => tx.oncomplete?.(), 0)
          return tx
        },
      }

      queueMicrotask(() => {
        req.result = fakeDb
        req.onupgradeneeded?.({ target: req, oldVersion: 0 })
        req.onsuccess?.({ target: req })
      })
      return req
    },
  }
}

describe('DairyAdminIndexedDB tenant isolation', () => {
  const originalIndexedDB = globalThis.indexedDB
  const originalIDBKeyRange = globalThis.IDBKeyRange

  beforeEach(() => {
    ;(globalThis as any).indexedDB = createMockIndexedDB()
    ;(globalThis as any).IDBKeyRange = { only: (value: string) => ({ value }) }
  })

  afterEach(() => {
    ;(globalThis as any).indexedDB = originalIndexedDB
    ;(globalThis as any).IDBKeyRange = originalIDBKeyRange
  })

  it('isolates feed products by dairyId and updates stock atomically on sale', async () => {
    const db = new DairyAdminIndexedDB()
    const prodA: FeedProduct = {
      id: 'prod-1',
      dairyId: 'dairy-A',
      sku: 'FEED-A',
      name: 'Dairy A Gold Feed',
      category: 'General',
      unit: 'BAG',
      purchaseRate: 1000,
      sellingRate: 1200,
      availableStock: 25,
      minStockAlertLevel: 5,
      status: 'ACTIVE',
      description: '',
      updatedAt: new Date().toISOString(),
    }
    const prodB: FeedProduct = {
      ...prodA,
      id: 'prod-2',
      dairyId: 'dairy-B',
      sku: 'FEED-B',
      name: 'Dairy B Silage',
      availableStock: 10,
    }

    await db.replaceFeedProducts('dairy-A', [prodA])
    await db.replaceFeedProducts('dairy-B', [prodB])

    const aProducts = await db.getFeedProducts('dairy-A')
    const bProducts = await db.getFeedProducts('dairy-B')

    expect(aProducts).toHaveLength(1)
    expect(aProducts[0].name).toBe('Dairy A Gold Feed')
    expect(bProducts).toHaveLength(1)
    expect(bProducts[0].name).toBe('Dairy B Silage')

    await db.recordSaleAtomically(
      'dairy-A',
      {
        id: 'sale-1',
        dairyId: 'dairy-A',
        saleId: 'FS-1001',
        customerId: 'cust-1',
        customerCode: 'C-101',
        customerName: 'Kishan',
        productId: 'prod-1',
        productName: 'Dairy A Gold Feed',
        quantity: 3,
        unit: 'BAG',
        unitPrice: 1200,
        totalAmount: 3600,
        purchaseDate: '2026-12-04',
        paymentMode: 'LEDGER_DEBIT',
        recordedBy: 'Ramesh Patel',
      },
      22
    )

    const updatedA = await db.getFeedProducts('dairy-A')
    expect(updatedA[0].availableStock).toBe(22)
    const aSales = await db.getFeedSales('dairy-A')
    expect(aSales).toHaveLength(1)
    expect(await db.getFeedSales('dairy-B')).toHaveLength(0)
  })
})

describe('FeedInventory Dairy Admin Flow', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('allows dairy admin to add a product and select it in Record Customer Feed Sale dropdown', async () => {
    const productsStore: FeedProduct[] = []
    const salesStore: any[] = []

    vi.spyOn(api.feed, 'getCategories').mockResolvedValue([
      {
        id: 'cat-1',
        organizationId: mockUser.dairyId,
        code: 'GENERAL',
        name: 'General Cattle Feed',
        isActive: true,
      },
    ])
    vi.spyOn(api.feed, 'getProducts').mockImplementation(async () => [...productsStore])
    vi.spyOn(api.feed, 'getMovements').mockResolvedValue([])
    vi.spyOn(api.feed, 'getSales').mockImplementation(async () => [...salesStore])
    vi.spyOn(api.feed, 'getLocalSyncMeta').mockResolvedValue(null)
    vi.spyOn(api.staff, 'getCenters').mockResolvedValue([
      { id: 'center-1', code: 'CTR-01', name: 'Main Collection Center' },
    ])
    vi.spyOn(api.customers, 'getAll').mockResolvedValue([
      {
        id: 'cust-1',
        dairyId: mockUser.dairyId,
        customerCode: 'F-101',
        fullName: 'Mahesh Yadav',
        mobileNumber: '9876543210',
        fatherOrHusbandName: '',
        status: 'ACTIVE',
        preferredCategory: 'COW',
        registrationDate: '2026-01-01',
        village: 'Anand',
        biometric: { faceEnrollmentStatus: 'APPROVED' },
        summary: { totalLitersDelivered: 100, pendingBalance: 5000, totalFeedPurchased: 0 },
        isSoftDeleted: false,
        auditCount: 1,
      },
    ])

    const createProductSpy = vi.spyOn(api.feed, 'createProduct').mockImplementation(async (payload) => {
      const created: FeedProduct = {
        id: 'prod-new-1',
        dairyId: mockUser.dairyId,
        categoryId: payload.categoryId || 'cat-1',
        categoryName: 'General Cattle Feed',
        sku: payload.code || 'FEED-GOLD',
        name: payload.name,
        category: 'General Cattle Feed',
        unit: payload.baseUnit,
        packSize: payload.packSize || 50,
        purchaseRate: payload.defaultPurchasePrice ?? 1000,
        sellingRate: payload.sellingPrice,
        availableStock: payload.initialStock ?? 0,
        minStockAlertLevel: payload.minimumStockLevel ?? 10,
        status: 'ACTIVE',
        description: payload.description || '',
        updatedAt: new Date().toISOString(),
      }
      productsStore.push(created)
      return created
    })

    const recordSaleSpy = vi.spyOn(api.feed, 'recordSale').mockImplementation(async (params) => {
      const prod = productsStore.find((p) => p.id === params.productId)!
      prod.availableStock -= params.quantity
      const sale = {
        id: 'sale-99',
        dairyId: mockUser.dairyId,
        saleId: 'FS-9901',
        customerId: params.customerId,
        customerCode: 'F-101',
        customerName: 'Mahesh Yadav',
        productId: prod.id,
        productName: prod.name,
        quantity: params.quantity,
        unit: prod.unit,
        unitPrice: prod.sellingRate,
        totalAmount: prod.sellingRate * params.quantity,
        purchaseDate: '2026-12-04',
        paymentMode: params.paymentMode,
        remainingStock: prod.availableStock,
        recordedBy: mockUser.fullName,
      }
      salesStore.push(sale)
      return sale
    })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/feed/inventory']}>
          <FeedInventory />
        </MemoryRouter>
      </QueryClientProvider>
    )

    // Initially empty catalog
    await waitFor(() => {
      expect(screen.getByText(/No feed products added/i)).toBeTruthy()
    })

    // 1. Add a feed product as Dairy Admin
    fireEvent.click(screen.getByRole('button', { name: /Add Feed Product/i }))

    fireEvent.change(screen.getByLabelText(/Product Name/i), {
      target: { value: 'Amul Gold Cattle Feed' },
    })
    fireEvent.change(screen.getByLabelText(/Selling Rate/i), {
      target: { value: '1250' },
    })
    fireEvent.change(screen.getByLabelText(/Initial Opening Stock/i), {
      target: { value: '15' },
    })

    fireEvent.click(screen.getByRole('button', { name: /Save Feed Product/i }))

    await waitFor(() => {
      expect(createProductSpy).toHaveBeenCalledTimes(1)
    })

    // Product appears in catalog table
    await waitFor(() => {
      expect(screen.getByText('Amul Gold Cattle Feed')).toBeTruthy()
    })

    // 2. Open Record Customer Sale modal and verify Select Product dropdown has the added item
    fireEvent.click(screen.getByRole('button', { name: /Record Customer Sale/i }))

    const productSelect = (await screen.findByLabelText(/Select Product/i)) as HTMLSelectElement
    await waitFor(() => {
      expect(productSelect.options.length).toBeGreaterThan(1)
      expect(productSelect.value).toBe('prod-new-1')
    })

    const optionTexts = Array.from(productSelect.options).map((o) => o.text)
    expect(optionTexts.some((t) => t.includes('Amul Gold Cattle Feed') && t.includes('Stock: 15 BAG'))).toBe(true)

    // Enter quantity 2 and confirm sale
    const qtyInput = screen.getByLabelText(/Quantity/i) as HTMLInputElement
    fireEvent.change(qtyInput, { target: { value: '2' } })

    fireEvent.click(screen.getByRole('button', { name: /Confirm Sale & Post Debit/i }))

    await waitFor(() => {
      expect(recordSaleSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          customerId: 'cust-1',
          productId: 'prod-new-1',
          quantity: 2,
          paymentMode: 'LEDGER_DEBIT',
        }),
        mockUser.fullName
      )
    })

    await waitFor(() => {
      expect(screen.getByText(/FS-9901 recorded for Mahesh Yadav/i)).toBeTruthy()
    })
  })

  it('generates bounded idempotency keys (<= 128 chars) for feed sales and restocks with UUID IDs', async () => {
    const dairyUuid = '11111111-1111-4111-8111-111111111111'
    const customerUuid = '22222222-2222-4222-8222-222222222222'
    const productUuid = '33333333-3333-4333-8333-333333333333'

    localStorage.setItem('dfarm_admin_tenant_id', dairyUuid)
    localStorage.setItem('dfarm_admin_session_token', 'tok-test')

    const capturedBodies: Array<{ url: string; body: any }> = []
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init?: RequestInit) => {
      const url = String(input)
      const body = init?.body ? JSON.parse(String(init.body)) : {}
      capturedBodies.push({ url, body })

      if (url.endsWith('/feed/sales')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              id: 'sale-uuid-1',
              dairyId: dairyUuid,
              saleId: 'FS-123456',
              customerId: customerUuid,
              customerCode: 'C-101',
              customerName: 'Pankaj',
              productId: productUuid,
              productName: 'P1',
              quantity: 1,
              unit: 'BAG',
              unitPrice: 1710,
              totalAmount: 1710,
              purchaseDate: '2026-12-04',
              paymentMode: 'LEDGER_DEBIT',
              remainingStock: 19,
              recordedBy: 'Dairy Admin',
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        )
      }

      return new Response(
        JSON.stringify({
          success: true,
          data: {
            id: productUuid,
            dairyId: dairyUuid,
            sku: 'P1',
            name: 'P1',
            unit: 'BAG',
            purchaseRate: 1500,
            sellingRate: 1710,
            availableStock: 20,
            minStockAlertLevel: 5,
            status: 'ACTIVE',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    })

    try {
      await api.feed.recordSale(
        {
          customerId: customerUuid,
          productId: productUuid,
          quantity: 1,
          paymentMode: 'LEDGER_DEBIT',
        },
        'Dairy Admin'
      )

      await api.feed.addStock(productUuid, 5, 'Restock test', 'Dairy Admin')

      expect(capturedBodies).toHaveLength(2)
      const saleBody = capturedBodies[0].body
      const restockBody = capturedBodies[1].body

      expect(typeof saleBody.idempotencyKey).toBe('string')
      expect(saleBody.idempotencyKey.length).toBeLessThanOrEqual(119)
      expect(saleBody.idempotencyKey.startsWith('FS-')).toBe(true)

      expect(typeof restockBody.idempotencyKey).toBe('string')
      expect(restockBody.idempotencyKey.length).toBeLessThanOrEqual(119)
      expect(restockBody.idempotencyKey.startsWith('STK-')).toBe(true)
    } finally {
      fetchSpy.mockRestore()
      localStorage.removeItem('dfarm_admin_tenant_id')
      localStorage.removeItem('dfarm_admin_session_token')
    }
  })
})
