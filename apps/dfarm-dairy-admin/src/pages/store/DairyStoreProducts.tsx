import React, { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import {
  ClayAlert,
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayInput,
  ClayModal,
  ClaySelect,
} from '@/components/ui'
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Droplet,
  Edit3,
  History,
  ImagePlus,
  IndianRupee,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Tags,
} from 'lucide-react'

const UNIT_OPTIONS = [
  { value: 'PACK', label: 'Pack (PACK)' },
  { value: 'PIECE', label: 'Piece (PIECE)' },
  { value: 'LITRE', label: 'Litre (LITRE)' },
  { value: 'ML', label: 'Millilitre (ML)' },
  { value: 'KG', label: 'Kilogram (KG)' },
  { value: 'GRAM', label: 'Gram (GRAM)' },
  { value: 'JAR', label: 'Jar (JAR)' },
  { value: 'BOTTLE', label: 'Bottle (BOTTLE)' },
]

const AVAILABILITY_OPTIONS = [
  { value: 'AVAILABLE', label: 'Available' },
  { value: 'OUT_OF_STOCK', label: 'Out of Stock' },
  { value: 'UNAVAILABLE', label: 'Temporarily Unavailable' },
]

const AVAILABILITY_FILTER_OPTIONS = [
  { value: 'ALL', label: 'All Availability' },
  ...AVAILABILITY_OPTIONS,
]

const STOCK_MODE_OPTIONS = [
  { value: 'DELTA_ADD', label: 'Add Stock (+)' },
  { value: 'DELTA_SUB', label: 'Reduce Stock (-)' },
  { value: 'SET', label: 'Set Exact Stock' },
]

interface ProductFormState {
  name: string
  sku: string
  description: string
  categoryId: string
  sellingPrice: string
  unit: string
  packSize: string
  openingStock: string
  lowStockThreshold: string
  availabilityStatus: string
  isActive: boolean
}

const EMPTY_FORM: ProductFormState = {
  name: '',
  sku: '',
  description: '',
  categoryId: '',
  sellingPrice: '',
  unit: 'PACK',
  packSize: '',
  openingStock: '0',
  lowStockThreshold: '5',
  availabilityStatus: 'AVAILABLE',
  isActive: true,
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      const commaIdx = result.indexOf(',')
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result)
    }
    reader.onerror = () => reject(new Error('Failed to read selected image file.'))
    reader.readAsDataURL(file)
  })
}

export const DairyStoreProducts: React.FC = () => {
  const { user, hasPermission } = useAuth()
  const qc = useQueryClient()
  const canManage = hasPermission('dairy_store:manage' as any)

  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('ALL')
  const [availabilityFilter, setAvailabilityFilter] = useState('ALL')
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const [formModalOpen, setFormModalOpen] = useState(false)
  const [editingProduct, setEditingProduct] = useState<any | null>(null)
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM)
  const [pendingImageFile, setPendingImageFile] = useState<File | null>(null)

  const [priceProduct, setPriceProduct] = useState<any | null>(null)
  const [newPrice, setNewPrice] = useState('')

  const [stockProduct, setStockProduct] = useState<any | null>(null)
  const [stockMode, setStockMode] = useState<'DELTA_ADD' | 'DELTA_SUB' | 'SET'>('DELTA_ADD')
  const [stockQty, setStockQty] = useState('')
  const [stockReason, setStockReason] = useState('')

  const [imageProduct, setImageProduct] = useState<any | null>(null)
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [movementsProduct, setMovementsProduct] = useState<any | null>(null)

  const [categoryModalOpen, setCategoryModalOpen] = useState(false)
  const [createdCategories, setCreatedCategories] = useState<any[]>([])
  const [inlineCategoryOpen, setInlineCategoryOpen] = useState(false)
  const [inlineCategoryName, setInlineCategoryName] = useState('')
  const [inlineCategoryError, setInlineCategoryError] = useState<string | null>(null)

  const [newCategoryName, setNewCategoryName] = useState('')
  const [newCategoryDesc, setNewCategoryDesc] = useState('')
  const [newCategorySortOrder, setNewCategorySortOrder] = useState('50')
  const [categoryFeedback, setCategoryFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null)
  const [editCategoryName, setEditCategoryName] = useState('')
  const [editCategoryDesc, setEditCategoryDesc] = useState('')
  const [editCategorySortOrder, setEditCategorySortOrder] = useState('50')

  const accessQuery = useQuery({
    queryKey: ['dairyStoreAccess', user?.dairyId],
    queryFn: () => api.dairyStore.getAccess(),
    enabled: Boolean(user?.dairyId),
    staleTime: 30000,
  })

  const milkOfferingsQuery = useQuery({
    queryKey: ['dairyStoreMilkOfferings', user?.dairyId],
    queryFn: () => api.dairyStore.listMilkOfferings(),
    enabled: Boolean(user?.dairyId),
    staleTime: 30000,
  })

  const shopEnabled = accessQuery.data?.hasOwnShop === true && accessQuery.data?.dairyStatus === 'ACTIVE'

  const productsQuery = useQuery({
    queryKey: ['dairyStoreProducts', user?.dairyId, search, categoryFilter, availabilityFilter],
    queryFn: () =>
      api.dairyStore.listProducts({
        search: search || undefined,
        categoryId: categoryFilter !== 'ALL' ? categoryFilter : undefined,
        availabilityStatus: availabilityFilter !== 'ALL' ? availabilityFilter : undefined,
      }),
    enabled: Boolean(user?.dairyId && shopEnabled),
  })

  const movementsQuery = useQuery({
    queryKey: ['dairyStoreMovements', movementsProduct?.id],
    queryFn: () => api.dairyStore.listMovements(movementsProduct.id),
    enabled: Boolean(movementsProduct?.id),
  })

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['dairyStoreProducts'] })
    qc.invalidateQueries({ queryKey: ['dairyStoreMovements'] })
  }

  const saveProductMutation = useMutation({
    mutationFn: async () => {
      const priceNum = Number(form.sellingPrice)
      if (!Number.isFinite(priceNum) || priceNum < 0) {
        throw new Error('Selling price must be a non-negative number.')
      }
      if (editingProduct) {
        const updated = await api.dairyStore.updateProduct(editingProduct.id, {
          name: form.name.trim(),
          description: form.description.trim() || null,
          categoryId: form.categoryId || null,
          unit: form.unit,
          packSize: form.packSize.trim() || null,
          lowStockThreshold: Number(form.lowStockThreshold || 0),
          expectedVersion: editingProduct.version,
        })
        if (pendingImageFile) {
          const contentBase64 = await readFileAsBase64(pendingImageFile)
          await api.dairyStore.uploadImage(editingProduct.id, {
            filename: pendingImageFile.name,
            mimeType: pendingImageFile.type,
            contentBase64,
          })
        }
        return updated
      }
      const created = await api.dairyStore.createProduct({
        name: form.name.trim(),
        sku: form.sku.trim().toUpperCase(),
        description: form.description.trim() || null,
        categoryId: form.categoryId || null,
        sellingPrice: priceNum,
        unit: form.unit,
        packSize: form.packSize.trim() || null,
        openingStock: Number(form.openingStock || 0),
        lowStockThreshold: Number(form.lowStockThreshold || 0),
        availabilityStatus: form.availabilityStatus,
        isActive: form.isActive,
      })
      if (pendingImageFile && created?.id) {
        const contentBase64 = await readFileAsBase64(pendingImageFile)
        await api.dairyStore.uploadImage(created.id, {
          filename: pendingImageFile.name,
          mimeType: pendingImageFile.type,
          contentBase64,
        })
      }
      return created
    },
    onSuccess: () => {
      invalidateAll()
      setFormModalOpen(false)
      setEditingProduct(null)
      setPendingImageFile(null)
      setForm(EMPTY_FORM)
      setFeedback({
        type: 'success',
        message: editingProduct
          ? 'Dairy Store product updated successfully.'
          : 'Dairy Store product added successfully.',
      })
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', message: err?.message || 'Unable to save product.' })
    },
  })

  const updatePriceMutation = useMutation({
    mutationFn: async () => {
      const priceNum = Number(newPrice)
      if (!Number.isFinite(priceNum) || priceNum < 0) {
        throw new Error('Price must be a valid non-negative number.')
      }
      return api.dairyStore.updatePrice(priceProduct.id, priceNum, priceProduct.version)
    },
    onSuccess: () => {
      invalidateAll()
      setPriceProduct(null)
      setFeedback({ type: 'success', message: 'Product selling price updated.' })
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', message: err?.message || 'Failed to update price.' })
    },
  })

  const adjustStockMutation = useMutation({
    mutationFn: async () => {
      const qtyNum = Number(stockQty)
      if (!Number.isFinite(qtyNum) || qtyNum < 0) {
        throw new Error('Enter a valid non-negative quantity.')
      }
      const mode: 'SET' | 'DELTA' = stockMode === 'SET' ? 'SET' : 'DELTA'
      const quantity = stockMode === 'DELTA_SUB' ? -qtyNum : qtyNum
      return api.dairyStore.adjustStock(stockProduct.id, {
        mode,
        quantity,
        expectedVersion: stockProduct.version,
        reason: stockReason.trim() || null,
      })
    },
    onSuccess: () => {
      invalidateAll()
      setStockProduct(null)
      setStockQty('')
      setStockReason('')
      setFeedback({ type: 'success', message: 'Stock updated atomically with movement ledger entry.' })
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', message: err?.message || 'Failed to adjust stock.' })
    },
  })

  const availabilityMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api.dairyStore.updateAvailability(id, status),
    onSuccess: () => {
      invalidateAll()
      setFeedback({ type: 'success', message: 'Product availability updated.' })
    },
    onError: (err: any) => setFeedback({ type: 'error', message: err?.message || 'Update failed.' }),
  })

  const statusMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      api.dairyStore.updateStatus(id, isActive),
    onSuccess: (_data, vars) => {
      invalidateAll()
      setFeedback({
        type: 'success',
        message: vars.isActive ? 'Product reactivated.' : 'Product deactivated (archived safely).',
      })
    },
    onError: (err: any) => setFeedback({ type: 'error', message: err?.message || 'Status update failed.' }),
  })

  const uploadImageMutation = useMutation({
    mutationFn: async () => {
      if (!imageProduct || !uploadFile) {
        throw new Error('Choose a JPEG, PNG, or WEBP image (max 5 MB).')
      }
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(uploadFile.type)) {
        throw new Error('Only JPEG, PNG, and WEBP images are permitted.')
      }
      if (uploadFile.size > 5 * 1024 * 1024) {
        throw new Error('Image file must be 5 MB or smaller.')
      }
      const contentBase64 = await readFileAsBase64(uploadFile)
      return api.dairyStore.uploadImage(imageProduct.id, {
        filename: uploadFile.name,
        mimeType: uploadFile.type,
        contentBase64,
      })
    },
    onSuccess: () => {
      invalidateAll()
      setImageProduct(null)
      setUploadFile(null)
      setFeedback({ type: 'success', message: 'Product image uploaded and verified.' })
    },
    onError: (err: any) => setFeedback({ type: 'error', message: err?.message || 'Image upload failed.' }),
  })

  const createCategoryMutation = useMutation({
    mutationFn: async (payload: { name: string; description?: string | null; sortOrder?: number; selectInForm?: boolean }) => {
      const cleanName = payload.name.trim()
      if (cleanName.length < 2 || cleanName.length > 120) {
        throw new Error('Category name must be between 2 and 120 characters.')
      }
      const created = await api.dairyStore.createCategory({
        name: cleanName,
        description: payload.description ? payload.description.trim() : null,
        sortOrder: payload.sortOrder,
      })
      return { created, selectInForm: Boolean(payload.selectInForm) }
    },
    onSuccess: ({ created, selectInForm }) => {
      if (created?.id) {
        setCreatedCategories((prev) => {
          const next = prev.filter((c) => c.id !== created.id)
          return [...next, created]
        })
        if (selectInForm) {
          setForm((f) => ({ ...f, categoryId: created.id }))
          setInlineCategoryName('')
          setInlineCategoryError(null)
          setInlineCategoryOpen(false)
        } else {
          setNewCategoryName('')
          setNewCategoryDesc('')
          setNewCategorySortOrder('50')
          setCategoryFeedback({ type: 'success', message: `Category "${created.name}" added.` })
        }
      }
      invalidateAll()
    },
    onError: (err: any, vars) => {
      const msg = err?.message || 'Failed to add category.'
      if (vars.selectInForm) {
        setInlineCategoryError(msg)
      } else {
        setCategoryFeedback({ type: 'error', message: msg })
      }
    },
  })

  const updateCategoryMutation = useMutation({
    mutationFn: async (payload: {
      id: string
      name?: string
      description?: string | null
      sortOrder?: number
      isActive?: boolean
    }) => {
      if (payload.name !== undefined) {
        const cleanName = payload.name.trim()
        if (cleanName.length < 2 || cleanName.length > 120) {
          throw new Error('Category name must be between 2 and 120 characters.')
        }
      }
      return api.dairyStore.updateCategory(payload.id, {
        name: payload.name !== undefined ? payload.name.trim() : undefined,
        description: payload.description,
        sortOrder: payload.sortOrder,
        isActive: payload.isActive,
      })
    },
    onSuccess: (updated: any, vars) => {
      if (updated?.id) {
        setCreatedCategories((prev) =>
          prev.some((c) => c.id === updated.id)
            ? prev.map((c) => (c.id === updated.id ? updated : c))
            : prev
        )
      }
      if (vars.isActive !== undefined && vars.name === undefined) {
        setCategoryFeedback({
          type: 'success',
          message: vars.isActive ? 'Category activated.' : 'Category deactivated.',
        })
      } else {
        setEditingCategoryId(null)
        setCategoryFeedback({ type: 'success', message: 'Category updated.' })
      }
      invalidateAll()
    },
    onError: (err: any) => {
      setCategoryFeedback({ type: 'error', message: err?.message || 'Failed to update category.' })
    },
  })

  const serverCategories = productsQuery.data?.categories || []
  const categories = useMemo(() => {
    const byId = new Map<string, any>()
    for (const c of serverCategories) {
      if (c?.id) byId.set(c.id, c)
    }
    for (const c of createdCategories) {
      if (c?.id && !byId.has(c.id)) byId.set(c.id, c)
    }
    return Array.from(byId.values()).sort(
      (a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0) || String(a.name || '').localeCompare(String(b.name || ''))
    )
  }, [serverCategories, createdCategories])

  const products = productsQuery.data?.products || []
  const summary = productsQuery.data?.summary || {
    totalProducts: 0,
    activeProducts: 0,
    inactiveProducts: 0,
    lowStockProducts: 0,
    outOfStockProducts: 0,
  }

  const categoryFilterOptions = useMemo(
    () => [
      { value: 'ALL', label: 'All Categories' },
      ...categories.map((c: any) => ({
        value: c.id,
        label: c.isActive === false ? `${c.name} (Inactive)` : c.name,
      })),
    ],
    [categories]
  )

  const categorySelectOptions = useMemo(
    () => [
      { value: '', label: 'Select Category (Optional)' },
      ...categories
        .filter((c: any) => c.isActive !== false || c.id === form.categoryId)
        .map((c: any) => ({
          value: c.id,
          label: c.isActive === false ? `${c.name} (Inactive)` : c.name,
        })),
    ],
    [categories, form.categoryId]
  )

  const openCreateModal = () => {
    setEditingProduct(null)
    setForm(EMPTY_FORM)
    setPendingImageFile(null)
    setInlineCategoryOpen(false)
    setInlineCategoryName('')
    setInlineCategoryError(null)
    setFormModalOpen(true)
  }

  const openEditModal = (product: any) => {
    setEditingProduct(product)
    setForm({
      name: product.name || '',
      sku: product.sku || '',
      description: product.description || '',
      categoryId: product.categoryId || '',
      sellingPrice: String(product.sellingPrice ?? 0),
      unit: product.unit || 'PACK',
      packSize: product.packSize || '',
      openingStock: String(product.stockQuantity ?? 0),
      lowStockThreshold: String(product.lowStockThreshold ?? 5),
      availabilityStatus: product.availabilityStatus || 'AVAILABLE',
      isActive: Boolean(product.isActive),
    })
    setPendingImageFile(null)
    setInlineCategoryOpen(false)
    setInlineCategoryName('')
    setInlineCategoryError(null)
    setFormModalOpen(true)
  }

  if (accessQuery.isLoading) {
    return (
      <div className="p-8 text-center text-sm font-semibold text-[#4B6358]">
        Verifying Dairy Store configuration...
      </div>
    )
  }

  return (
    <div className="space-y-6 text-left">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-[#173F33] flex items-center gap-2.5">
            <ShoppingBag className="text-[#245844]" size={26} />
            Dairy Store Products
          </h1>
          <p className="text-sm text-[#4B6358] mt-1">
            Manage additional dairy-owned products (curd, paneer, ghee, butter). Separate from cattle feed and milk tank inventory.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <ClayButton
            variant="secondary"
            onClick={() => {
              accessQuery.refetch()
              milkOfferingsQuery.refetch()
              if (shopEnabled) productsQuery.refetch()
            }}
          >
            <RefreshCw size={15} />
            Refresh
          </ClayButton>
          {shopEnabled && canManage && (
            <>
              <ClayButton
                variant="secondary"
                onClick={() => {
                  setCategoryFeedback(null)
                  setEditingCategoryId(null)
                  setCategoryModalOpen(true)
                }}
              >
                <Tags size={15} />
                Manage Categories
              </ClayButton>
              <ClayButton variant="primary" onClick={openCreateModal}>
                <Plus size={16} />
                Add Product
              </ClayButton>
            </>
          )}
        </div>
      </div>

      {feedback && (
        <ClayAlert
          type={feedback.type === 'error' ? 'danger' : 'success'}
          message={feedback.message}
          action={
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs font-bold underline cursor-pointer"
            >
              Dismiss
            </button>
          }
        />
      )}

      {/* Read-only Milk Offerings strip — ALWAYS available regardless of hasOwnShop */}
      <ClayCard className="p-4 border border-[#DDE9DC] bg-[#FFFEFA]">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h2 className="text-sm font-extrabold text-[#173F33] flex items-center gap-2">
              <Droplet size={16} className="text-[#245844]" />
              Dairy Milk Offerings (Read-Only Projection)
            </h2>
            <p className="text-xs text-[#4B6358] mt-0.5">
              Cow Milk and Buffalo Milk remain Dairy offerings regardless of shop settings. Rates and stock derive from approved Dairy Sales Rates and Milk Tank Inventory.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(milkOfferingsQuery.data || []).map((milk: any, idx: number) => (
              <div
                key={milk.milkCategory || milk.category || milk.id || `milk-${idx}`}
                className="px-3 py-2 rounded-xl bg-[#F7F5EB] border border-[#DDE9DC] text-xs"
              >
                <div className="font-extrabold text-[#173F33]">{milk.displayName}</div>
                <div className="text-[#4B6358] font-semibold">
                  {milk.hasActiveRate ? `₹${Number(milk.ratePerLiter).toFixed(2)}/L` : 'Rate not configured'} ·{' '}
                  {Number(milk.availableStockQuantity || 0).toFixed(2)} {milk.measurementUnit}
                </div>
              </div>
            ))}
          </div>
        </div>
      </ClayCard>

      {!shopEnabled ? (
        <ClayAlert
          type="warning"
          title="Dairy-Owned Shop Not Enabled"
          message={
            accessQuery.data?.hasOwnShop === false
              ? 'This Dairy was configured as DFarm Store Only (hasOwnShop = NO) during creation. You cannot add additional shop products here. Cow Milk and Buffalo Milk sales continue normally under Milk Sales & Bulk Dispatch.'
              : `Dairy organization status is ${accessQuery.data?.dairyStatus || 'INACTIVE'}. Dairy Store management is unavailable.`
          }
        />
      ) : (
        <>
          {/* KPI Summary Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <ClayCard className="p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[#4B6358]">Total Products</div>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-2xl font-black text-[#173F33]">{summary.totalProducts}</span>
                <Package className="text-[#245844]" size={22} />
              </div>
            </ClayCard>
            <ClayCard className="p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[#4B6358]">Active Products</div>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-2xl font-black text-emerald-700">{summary.activeProducts}</span>
                <CheckCircle2 className="text-emerald-600" size={22} />
              </div>
            </ClayCard>
            <ClayCard className="p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[#4B6358]">Low Stock</div>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-2xl font-black text-amber-700">{summary.lowStockProducts}</span>
                <AlertTriangle className="text-amber-600" size={22} />
              </div>
            </ClayCard>
            <ClayCard className="p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[#4B6358]">Out of Stock</div>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-2xl font-black text-rose-700">{summary.outOfStockProducts}</span>
                <Archive className="text-rose-600" size={22} />
              </div>
            </ClayCard>
          </div>

          {/* Filters */}
          <ClayCard className="p-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <ClayInput
                label="Search Products"
                placeholder="Search by name, SKU, or category..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                leftIcon={<Search size={15} />}
              />
              <ClaySelect
                label="Category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                options={categoryFilterOptions}
              />
              <ClaySelect
                label="Availability"
                value={availabilityFilter}
                onChange={(e) => setAvailabilityFilter(e.target.value)}
                options={AVAILABILITY_FILTER_OPTIONS}
              />
            </div>
          </ClayCard>

          {/* Product Table */}
          <ClayCard className="p-0 overflow-hidden">
            {productsQuery.isLoading ? (
              <div className="p-8 text-center text-sm text-[#4B6358]">Loading Dairy Store products...</div>
            ) : products.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Package className="mx-auto text-[#4B6358]/50" size={32} />
                <div className="text-sm font-bold text-[#173F33]">No Dairy Store products found</div>
                <p className="text-xs text-[#4B6358]">
                  Add curd, paneer, ghee, butter, or other dairy-owned products to build your shop catalogue.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F7F5EB] border-b border-[#DDE9DC] text-[11px] font-extrabold uppercase tracking-wider text-[#4B6358]">
                      <th className="py-3 px-4">Product</th>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4">Price</th>
                      <th className="py-3 px-4">Unit / Pack</th>
                      <th className="py-3 px-4">Stock</th>
                      <th className="py-3 px-4">Availability</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DDE9DC]/70 text-sm">
                    {products.map((product: any, idx: number) => {
                      const imgSrc = api.dairyStore.resolveMediaUrl(product.imageUrl)
                      return (
                        <tr key={product.id || product.sku || `prod-${idx}`} className="hover:bg-[#F7F5EB]/50">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded-lg bg-[#DDE9DC]/50 border border-[#DDE9DC] flex items-center justify-center overflow-hidden shrink-0">
                                {imgSrc ? (
                                  <img src={imgSrc} alt={product.name} className="w-full h-full object-cover" />
                                ) : (
                                  <Package size={16} className="text-[#4B6358]" />
                                )}
                              </div>
                              <div>
                                <div className="font-bold text-[#173F33]">{product.name}</div>
                                <div className="text-[11px] font-mono text-[#4B6358]">
                                  {product.sku} · v{product.version}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs font-semibold text-[#4B6358]">
                            {product.categoryName || 'Uncategorized'}
                          </td>
                          <td className="py-3 px-4 font-bold text-[#173F33]">
                            ₹{Number(product.sellingPrice).toFixed(2)}
                          </td>
                          <td className="py-3 px-4 text-xs text-[#4B6358]">
                            {product.packSize ? `${product.packSize} · ` : ''}
                            {product.unit}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-bold text-[#173F33]">{Number(product.stockQuantity)}</div>
                            {product.isOutOfStock ? (
                              <ClayBadge variant="rejected">Out of Stock</ClayBadge>
                            ) : product.isLowStock ? (
                              <ClayBadge variant="warning">Low Stock</ClayBadge>
                            ) : null}
                          </td>
                          <td className="py-3 px-4">
                            {canManage ? (
                              <ClaySelect
                                aria-label={`Availability for ${product.name}`}
                                value={product.availabilityStatus}
                                onChange={(e) =>
                                  availabilityMutation.mutate({ id: product.id, status: e.target.value })
                                }
                                options={AVAILABILITY_OPTIONS}
                              />
                            ) : (
                              <ClayBadge
                                variant={product.availabilityStatus === 'AVAILABLE' ? 'active' : 'warning'}
                              >
                                {product.availabilityStatus}
                              </ClayBadge>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <ClayBadge variant={product.isActive ? 'active' : 'inactive'}>
                              {product.isActive ? 'Active' : 'Inactive'}
                            </ClayBadge>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center justify-end gap-1.5 flex-wrap">
                              {canManage && (
                                <>
                                  <ClayButton
                                    size="sm"
                                    variant="ghost"
                                    title="Edit Product"
                                    onClick={() => openEditModal(product)}
                                  >
                                    <Edit3 size={14} />
                                  </ClayButton>
                                  <ClayButton
                                    size="sm"
                                    variant="ghost"
                                    title="Update Price"
                                    onClick={() => {
                                      setPriceProduct(product)
                                      setNewPrice(String(product.sellingPrice))
                                    }}
                                  >
                                    <IndianRupee size={14} />
                                  </ClayButton>
                                  <ClayButton
                                    size="sm"
                                    variant="ghost"
                                    title="Adjust Stock"
                                    onClick={() => {
                                      setStockProduct(product)
                                      setStockMode('DELTA_ADD')
                                      setStockQty('')
                                      setStockReason('')
                                    }}
                                  >
                                    <Package size={14} />
                                  </ClayButton>
                                  <ClayButton
                                    size="sm"
                                    variant="ghost"
                                    title="Upload Image"
                                    onClick={() => {
                                      setImageProduct(product)
                                      setUploadFile(null)
                                    }}
                                  >
                                    <ImagePlus size={14} />
                                  </ClayButton>
                                  <ClayButton
                                    size="sm"
                                    variant={product.isActive ? 'danger' : 'success'}
                                    onClick={() =>
                                      statusMutation.mutate({ id: product.id, isActive: !product.isActive })
                                    }
                                  >
                                    {product.isActive ? 'Deactivate' : 'Activate'}
                                  </ClayButton>
                                </>
                              )}
                              <ClayButton
                                size="sm"
                                variant="secondary"
                                title="Stock Movement History"
                                onClick={() => setMovementsProduct(product)}
                              >
                                <History size={14} />
                              </ClayButton>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </ClayCard>
        </>
      )}

      {/* Add / Edit Product Modal */}
      <ClayModal
        isOpen={formModalOpen}
        onClose={() => {
          setFormModalOpen(false)
          setInlineCategoryOpen(false)
          setInlineCategoryName('')
          setInlineCategoryError(null)
        }}
        title={editingProduct ? `Edit Product: ${editingProduct.name}` : 'Add Dairy Store Product'}
        subtitle="Ownership is automatically locked to your Dairy Store."
        maxWidth="lg"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            saveProductMutation.mutate()
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <ClayInput
              label="Product Name"
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g., Fresh Malai Paneer"
            />
            <ClayInput
              label="SKU"
              required
              disabled={Boolean(editingProduct)}
              value={form.sku}
              onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value.toUpperCase() }))}
              placeholder="e.g., PANEER-200G"
              hint={editingProduct ? 'SKU cannot be changed after creation.' : 'Unique within your Dairy Store.'}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
            <div className="flex flex-col gap-1.5 text-left">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="dairy-product-category"
                  className="text-xs font-semibold text-[#4B6358] uppercase tracking-wider"
                >
                  Category
                </label>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => {
                      setInlineCategoryError(null)
                      setInlineCategoryOpen((v) => !v)
                    }}
                    className="text-[11px] font-bold text-[#245844] hover:underline cursor-pointer"
                  >
                    {inlineCategoryOpen ? 'Close' : '+ New Category'}
                  </button>
                )}
              </div>
              <ClaySelect
                id="dairy-product-category"
                value={form.categoryId}
                onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
                options={categorySelectOptions}
              />
              {inlineCategoryOpen && (
                <div className="p-2.5 rounded-xl bg-[#F7F5EB] border border-[#DDE9DC] space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={inlineCategoryName}
                      onChange={(e) => {
                        setInlineCategoryName(e.target.value)
                        if (inlineCategoryError) setInlineCategoryError(null)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          createCategoryMutation.mutate({
                            name: inlineCategoryName,
                            selectInForm: true,
                          })
                        }
                      }}
                      placeholder="New category name (e.g., Sweets, Ice Cream)"
                      aria-label="New category name"
                      className="clay-input flex-1 px-2.5 py-1.5 text-xs bg-white"
                    />
                    <ClayButton
                      type="button"
                      size="sm"
                      variant="primary"
                      disabled={createCategoryMutation.isPending && inlineCategoryOpen}
                      onClick={() =>
                        createCategoryMutation.mutate({
                          name: inlineCategoryName,
                          selectInForm: true,
                        })
                      }
                    >
                      {createCategoryMutation.isPending && inlineCategoryOpen ? 'Adding...' : 'Add'}
                    </ClayButton>
                  </div>
                  {inlineCategoryError && (
                    <p className="text-[11px] font-medium text-red-600">{inlineCategoryError}</p>
                  )}
                </div>
              )}
            </div>
            <ClaySelect
              label="Unit"
              value={form.unit}
              onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
              options={UNIT_OPTIONS}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {!editingProduct && (
              <ClayInput
                label="Selling Price (₹)"
                type="number"
                step="0.01"
                min="0"
                required
                value={form.sellingPrice}
                onChange={(e) => setForm((f) => ({ ...f, sellingPrice: e.target.value }))}
              />
            )}
            <ClayInput
              label="Pack Size (Optional)"
              value={form.packSize}
              onChange={(e) => setForm((f) => ({ ...f, packSize: e.target.value }))}
              placeholder="e.g., 200 g / 500 ml"
            />
            <ClayInput
              label="Low Stock Alert"
              type="number"
              step="0.001"
              min="0"
              value={form.lowStockThreshold}
              onChange={(e) => setForm((f) => ({ ...f, lowStockThreshold: e.target.value }))}
            />
          </div>

          {!editingProduct && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <ClayInput
                label="Opening Stock"
                type="number"
                step="0.001"
                min="0"
                value={form.openingStock}
                onChange={(e) => setForm((f) => ({ ...f, openingStock: e.target.value }))}
              />
              <ClaySelect
                label="Availability"
                value={form.availabilityStatus}
                onChange={(e) => setForm((f) => ({ ...f, availabilityStatus: e.target.value }))}
                options={AVAILABILITY_OPTIONS}
              />
            </div>
          )}

          <ClayInput
            label="Description (Optional)"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            placeholder="Brief customer-facing description..."
          />

          <div>
            <label className="block text-xs font-bold text-[#173F33] mb-1">
              Product Image (JPEG, PNG, WEBP · Max 5 MB)
            </label>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setPendingImageFile(e.target.files?.[0] || null)}
              className="text-xs text-[#4B6358]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <ClayButton
              variant="secondary"
              type="button"
              onClick={() => {
                setFormModalOpen(false)
                setInlineCategoryOpen(false)
                setInlineCategoryName('')
                setInlineCategoryError(null)
              }}
            >
              Cancel
            </ClayButton>
            <ClayButton variant="primary" type="submit" disabled={saveProductMutation.isPending}>
              {saveProductMutation.isPending
                ? 'Saving...'
                : editingProduct
                  ? 'Save Changes'
                  : 'Create Product'}
            </ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Manage Categories Modal */}
      <ClayModal
        isOpen={categoryModalOpen}
        onClose={() => {
          setCategoryModalOpen(false)
          setEditingCategoryId(null)
          setCategoryFeedback(null)
        }}
        title="Manage Dairy Store Categories"
        subtitle="Add custom categories for your Dairy Store, edit names, or deactivate unused ones. Changes reflect immediately in product forms and the customer catalog."
        maxWidth="lg"
      >
        <div className="space-y-5">
          {categoryFeedback && (
            <ClayAlert
              type={categoryFeedback.type === 'error' ? 'danger' : 'success'}
              message={categoryFeedback.message}
              action={
                <button
                  type="button"
                  onClick={() => setCategoryFeedback(null)}
                  className="text-xs font-bold underline cursor-pointer"
                >
                  Dismiss
                </button>
              }
            />
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault()
              const parsedSort = Number(newCategorySortOrder)
              createCategoryMutation.mutate({
                name: newCategoryName,
                description: newCategoryDesc.trim() || null,
                sortOrder: Number.isFinite(parsedSort) && parsedSort >= 0 ? Math.min(999, Math.trunc(parsedSort)) : 50,
                selectInForm: false,
              })
            }}
            className="p-4 rounded-2xl bg-[#F7F5EB] border border-[#DDE9DC] space-y-3"
          >
            <div className="text-xs font-extrabold uppercase tracking-wider text-[#173F33]">
              Add New Category
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <ClayInput
                  label="Category Name"
                  required
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="e.g., Traditional Sweets, Beverages"
                />
              </div>
              <ClayInput
                label="Sort Order"
                type="number"
                min="0"
                max="999"
                value={newCategorySortOrder}
                onChange={(e) => setNewCategorySortOrder(e.target.value)}
              />
            </div>
            <ClayInput
              label="Description (Optional)"
              value={newCategoryDesc}
              onChange={(e) => setNewCategoryDesc(e.target.value)}
              placeholder="Short description shown to dairy staff"
            />
            <div className="flex justify-end">
              <ClayButton
                type="submit"
                size="sm"
                variant="primary"
                disabled={createCategoryMutation.isPending && !inlineCategoryOpen}
              >
                <Plus size={14} />
                {createCategoryMutation.isPending && !inlineCategoryOpen ? 'Adding...' : 'Add Category'}
              </ClayButton>
            </div>
          </form>

          <div className="space-y-2">
            <div className="text-xs font-extrabold uppercase tracking-wider text-[#4B6358]">
              Existing Categories ({categories.length})
            </div>
            {categories.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#4B6358] border border-dashed border-[#DDE9DC] rounded-xl">
                No categories found. Add your first category above.
              </div>
            ) : (
              <div className="divide-y divide-[#DDE9DC]/70 rounded-2xl border border-[#DDE9DC] overflow-hidden max-h-80 overflow-y-auto">
                {categories.map((cat: any) => {
                  const isEditingThis = editingCategoryId === cat.id
                  const isActive = cat.isActive !== false
                  return (
                    <div key={cat.id} className="p-3 bg-white hover:bg-[#F7F5EB]/50">
                      {isEditingThis ? (
                        <div className="space-y-2">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <div className="sm:col-span-2">
                              <ClayInput
                                label="Name"
                                value={editCategoryName}
                                onChange={(e) => setEditCategoryName(e.target.value)}
                              />
                            </div>
                            <ClayInput
                              label="Sort Order"
                              type="number"
                              min="0"
                              max="999"
                              value={editCategorySortOrder}
                              onChange={(e) => setEditCategorySortOrder(e.target.value)}
                            />
                          </div>
                          <ClayInput
                            label="Description (Optional)"
                            value={editCategoryDesc}
                            onChange={(e) => setEditCategoryDesc(e.target.value)}
                          />
                          <div className="flex justify-end gap-2">
                            <ClayButton
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() => setEditingCategoryId(null)}
                            >
                              Cancel
                            </ClayButton>
                            <ClayButton
                              type="button"
                              size="sm"
                              variant="primary"
                              disabled={updateCategoryMutation.isPending}
                              onClick={() => {
                                const parsedSort = Number(editCategorySortOrder)
                                updateCategoryMutation.mutate({
                                  id: cat.id,
                                  name: editCategoryName,
                                  description: editCategoryDesc.trim() || null,
                                  sortOrder:
                                    Number.isFinite(parsedSort) && parsedSort >= 0
                                      ? Math.min(999, Math.trunc(parsedSort))
                                      : 50,
                                })
                              }}
                            >
                              {updateCategoryMutation.isPending ? 'Saving...' : 'Save'}
                            </ClayButton>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold text-[#173F33]">{cat.name}</span>
                              <ClayBadge variant={isActive ? 'active' : 'inactive'}>
                                {isActive ? 'Active' : 'Inactive'}
                              </ClayBadge>
                              <span className="text-[11px] font-mono text-[#4B6358]">
                                Order: {cat.sortOrder ?? 0}
                              </span>
                            </div>
                            {cat.description && (
                              <p className="text-xs text-[#4B6358] mt-0.5 truncate">{cat.description}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <ClayButton
                              type="button"
                              size="sm"
                              variant="ghost"
                              title={`Edit ${cat.name}`}
                              onClick={() => {
                                setEditingCategoryId(cat.id)
                                setEditCategoryName(cat.name || '')
                                setEditCategoryDesc(cat.description || '')
                                setEditCategorySortOrder(String(cat.sortOrder ?? 50))
                                setCategoryFeedback(null)
                              }}
                            >
                              <Edit3 size={14} />
                            </ClayButton>
                            <ClayButton
                              type="button"
                              size="sm"
                              variant={isActive ? 'danger' : 'success'}
                              disabled={updateCategoryMutation.isPending}
                              onClick={() =>
                                updateCategoryMutation.mutate({
                                  id: cat.id,
                                  isActive: !isActive,
                                })
                              }
                            >
                              {isActive ? 'Deactivate' : 'Activate'}
                            </ClayButton>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </ClayModal>

      {/* Price Update Modal */}
      <ClayModal
        isOpen={Boolean(priceProduct)}
        onClose={() => setPriceProduct(null)}
        title={`Update Price: ${priceProduct?.name || ''}`}
        subtitle="Changes apply only to this Dairy Store product. Milk procurement and sales rates remain untouched."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            updatePriceMutation.mutate()
          }}
          className="space-y-4"
        >
          <ClayInput
            label="New Selling Price (₹)"
            type="number"
            step="0.01"
            min="0"
            required
            value={newPrice}
            onChange={(e) => setNewPrice(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <ClayButton variant="secondary" type="button" onClick={() => setPriceProduct(null)}>
              Cancel
            </ClayButton>
            <ClayButton variant="primary" type="submit" disabled={updatePriceMutation.isPending}>
              {updatePriceMutation.isPending ? 'Updating...' : 'Update Price'}
            </ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Stock Adjustment Modal */}
      <ClayModal
        isOpen={Boolean(stockProduct)}
        onClose={() => setStockProduct(null)}
        title={`Adjust Stock: ${stockProduct?.name || ''}`}
        subtitle={`Current stock: ${stockProduct?.stockQuantity ?? 0} ${stockProduct?.unit || ''} (Version v${stockProduct?.version ?? 1})`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            adjustStockMutation.mutate()
          }}
          className="space-y-4"
        >
          <ClaySelect
            label="Adjustment Mode"
            value={stockMode}
            onChange={(e) => setStockMode(e.target.value as any)}
            options={STOCK_MODE_OPTIONS}
          />
          <ClayInput
            label="Quantity"
            type="number"
            step="0.001"
            min="0"
            required
            value={stockQty}
            onChange={(e) => setStockQty(e.target.value)}
          />
          <ClayInput
            label="Reason / Note"
            value={stockReason}
            onChange={(e) => setStockReason(e.target.value)}
            placeholder="e.g., Fresh batch packed / damaged unit removed"
          />
          <div className="flex justify-end gap-2">
            <ClayButton variant="secondary" type="button" onClick={() => setStockProduct(null)}>
              Cancel
            </ClayButton>
            <ClayButton variant="primary" type="submit" disabled={adjustStockMutation.isPending}>
              {adjustStockMutation.isPending ? 'Updating...' : 'Apply Stock Change'}
            </ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Image Upload Modal */}
      <ClayModal
        isOpen={Boolean(imageProduct)}
        onClose={() => setImageProduct(null)}
        title={`Upload Image: ${imageProduct?.name || ''}`}
        subtitle="Only validated JPEG, PNG, or WEBP binaries up to 5 MB are accepted."
      >
        <div className="space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
            className="text-xs text-[#4B6358]"
          />
          <div className="flex justify-end gap-2">
            <ClayButton variant="secondary" onClick={() => setImageProduct(null)}>
              Cancel
            </ClayButton>
            <ClayButton
              variant="primary"
              disabled={!uploadFile || uploadImageMutation.isPending}
              onClick={() => uploadImageMutation.mutate()}
            >
              {uploadImageMutation.isPending ? 'Uploading...' : 'Upload Image'}
            </ClayButton>
          </div>
        </div>
      </ClayModal>

      {/* Stock Movement History Modal */}
      <ClayModal
        isOpen={Boolean(movementsProduct)}
        onClose={() => setMovementsProduct(null)}
        title={`Stock History: ${movementsProduct?.name || ''}`}
        subtitle="Append-only inventory movement ledger."
        maxWidth="lg"
      >
        {movementsQuery.isLoading ? (
          <div className="py-6 text-center text-sm text-[#4B6358]">Loading stock history...</div>
        ) : (movementsQuery.data || []).length === 0 ? (
          <div className="py-6 text-center text-sm text-[#4B6358]">No movements recorded yet.</div>
        ) : (
          <div className="overflow-x-auto max-h-80">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F7F5EB] border-b border-[#DDE9DC]">
                <tr>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3">Delta</th>
                  <th className="py-2 px-3">Before → After</th>
                  <th className="py-2 px-3">Version</th>
                  <th className="py-2 px-3">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDE9DC]/70">
                {(movementsQuery.data || []).map((m: any, idx: number) => (
                  <tr key={m.id || `${m.movementType}-${m.newVersion}-${idx}`}>
                    <td className="py-2 px-3 font-bold">{m.movementType}</td>
                    <td className="py-2 px-3 font-semibold">
                      {Number(m.deltaQuantity) > 0 ? `+${m.deltaQuantity}` : m.deltaQuantity}
                    </td>
                    <td className="py-2 px-3">
                      {m.balanceBefore} → {m.balanceAfter}
                    </td>
                    <td className="py-2 px-3 font-mono">
                      v{m.previousVersion}→v{m.newVersion}
                    </td>
                    <td className="py-2 px-3 text-[#4B6358]">{m.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ClayModal>
    </div>
  )
}
