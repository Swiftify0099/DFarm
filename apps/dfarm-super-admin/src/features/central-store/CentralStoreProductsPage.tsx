import React, { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { centralStoreApi } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { useAuth } from '@/context/AuthContext'
import { ClayBadge } from '@/components/ui/ClayBadge'
import { ClayButton } from '@/components/ui/ClayButton'
import { ClayInput } from '@/components/ui/ClayInput'
import { ClayModal } from '@/components/ui/ClayModal'
import { ClaySelect } from '@/components/ui/ClaySelect'
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  History,
  ImagePlus,
  IndianRupee,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Tags,
  Warehouse,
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

const VISIBILITY_OPTIONS = [
  { value: 'VISIBLE', label: 'Visible to Buyers' },
  { value: 'HIDDEN', label: 'Hidden from Buyers' },
]

const STOCK_MODE_OPTIONS = [
  { value: 'DELTA_ADD', label: 'Add Stock (+)' },
  { value: 'DELTA_SUB', label: 'Reduce Stock (-)' },
  { value: 'SET', label: 'Set Exact Stock' },
]

interface CentralFormState {
  name: string
  sku: string
  description: string
  categoryId: string
  locationId: string
  sellingPrice: string
  unit: string
  packSize: string
  openingStock: string
  lowStockThreshold: string
  availabilityStatus: string
  visibilityStatus: 'VISIBLE' | 'HIDDEN'
  isActive: boolean
}

const EMPTY_FORM: CentralFormState = {
  name: '',
  sku: '',
  description: '',
  categoryId: '',
  locationId: '',
  sellingPrice: '',
  unit: 'JAR',
  packSize: '',
  openingStock: '0',
  lowStockThreshold: '10',
  availabilityStatus: 'AVAILABLE',
  visibilityStatus: 'VISIBLE',
  isActive: true,
}

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024

function validateImageFile(file: File): void {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    throw new Error('Only JPEG, PNG, and WEBP images are permitted.')
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    throw new Error('Image must be 5 MB or smaller.')
  }
}

const FileImagePreview: React.FC<{ file: File | null; alt: string; className?: string }> = ({
  file,
  alt,
  className = 'w-10 h-10 rounded-lg object-cover border border-[#F1E7E0] shrink-0',
}) => {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!file || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      setUrl(null)
      return
    }
    const objectUrl = URL.createObjectURL(file)
    setUrl(objectUrl)
    return () => {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl)
      }
    }
  }, [file])
  if (!url) return null
  return <img src={url} alt={alt} className={className} />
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

export const CentralStoreProductsPage: React.FC = () => {
  const { user } = useAuth()
  const qc = useQueryClient()
  const isSuperAdmin = Boolean(
    user?.permissions?.includes('central_store:manage') ||
      user?.permissions?.includes('dairies:manage') ||
      user?.permissions?.includes('admins:manage')
  )

  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('ALL')
  const [visibilityFilter, setVisibilityFilter] = useState('ALL')
  const [availabilityFilter, setAvailabilityFilter] = useState('ALL')
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<any | null>(null)
  const [form, setForm] = useState<CentralFormState>(EMPTY_FORM)
  const [pendingFile, setPendingFile] = useState<File | null>(null)

  const [priceTarget, setPriceTarget] = useState<any | null>(null)
  const [newPrice, setNewPrice] = useState('')

  const [stockTarget, setStockTarget] = useState<any | null>(null)
  const [stockMode, setStockMode] = useState<'DELTA_ADD' | 'DELTA_SUB' | 'SET'>('DELTA_ADD')
  const [stockQty, setStockQty] = useState('')
  const [stockReason, setStockReason] = useState('')

  const [imageTarget, setImageTarget] = useState<any | null>(null)
  const [uploadFile, setUploadFile] = useState<File | null>(null)

  const [movementsTarget, setMovementsTarget] = useState<any | null>(null)

  const [categoryModalOpen, setCategoryModalOpen] = useState(false)
  const [createdCategories, setCreatedCategories] = useState<any[]>([])
  const [inlineCategoryOpen, setInlineCategoryOpen] = useState(false)
  const [inlineCategoryName, setInlineCategoryName] = useState('')
  const [inlineCategoryImageFile, setInlineCategoryImageFile] = useState<File | null>(null)
  const [inlineCategoryError, setInlineCategoryError] = useState<string | null>(null)

  const [newCategoryName, setNewCategoryName] = useState('')
  const [newCategoryDesc, setNewCategoryDesc] = useState('')
  const [newCategorySortOrder, setNewCategorySortOrder] = useState('50')
  const [newCategoryImageFile, setNewCategoryImageFile] = useState<File | null>(null)
  const [categoryFeedback, setCategoryFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null)
  const [editCategoryName, setEditCategoryName] = useState('')
  const [editCategoryDesc, setEditCategoryDesc] = useState('')
  const [editCategorySortOrder, setEditCategorySortOrder] = useState('50')
  const [editCategoryImageFile, setEditCategoryImageFile] = useState<File | null>(null)
  const [categoryImageTarget, setCategoryImageTarget] = useState<any | null>(null)
  const [categoryUploadFile, setCategoryUploadFile] = useState<File | null>(null)

  const filters = useMemo(
    () => ({
      search: search || undefined,
      categoryId: categoryFilter !== 'ALL' ? categoryFilter : undefined,
      visibilityStatus: visibilityFilter !== 'ALL' ? visibilityFilter : undefined,
      availabilityStatus: availabilityFilter !== 'ALL' ? availabilityFilter : undefined,
    }),
    [search, categoryFilter, visibilityFilter, availabilityFilter]
  )

  const productsQuery = useQuery({
    queryKey: queryKeys.centralStore.products(filters),
    queryFn: () => centralStoreApi.listProducts(filters),
  })

  const movementsQuery = useQuery({
    queryKey: queryKeys.centralStore.movements(movementsTarget?.id || ''),
    queryFn: () => centralStoreApi.listMovements(movementsTarget.id),
    enabled: Boolean(movementsTarget?.id),
  })

  const invalidate = () => qc.invalidateQueries({ queryKey: queryKeys.centralStore.all })

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (editing) {
        const updated = await centralStoreApi.updateProduct(editing.id, {
          name: form.name.trim(),
          description: form.description.trim() || null,
          categoryId: form.categoryId || null,
          unit: form.unit,
          packSize: form.packSize.trim() || null,
          lowStockThreshold: Number(form.lowStockThreshold || 0),
          expectedVersion: editing.version,
        })
        if (pendingFile) {
          const contentBase64 = await readFileAsBase64(pendingFile)
          await centralStoreApi.uploadImage(editing.id, {
            filename: pendingFile.name,
            mimeType: pendingFile.type,
            contentBase64,
          })
        }
        return updated
      }
      const priceNum = Number(form.sellingPrice)
      if (!Number.isFinite(priceNum) || priceNum < 0) {
        throw new Error('Selling price must be a non-negative number.')
      }
      const created = await centralStoreApi.createProduct({
        name: form.name.trim(),
        sku: form.sku.trim().toUpperCase(),
        description: form.description.trim() || null,
        categoryId: form.categoryId || null,
        locationId: form.locationId || null,
        sellingPrice: priceNum,
        unit: form.unit,
        packSize: form.packSize.trim() || null,
        openingStock: Number(form.openingStock || 0),
        lowStockThreshold: Number(form.lowStockThreshold || 0),
        availabilityStatus: form.availabilityStatus,
        visibilityStatus: form.visibilityStatus,
        isActive: form.isActive,
      })
      if (pendingFile && created?.id) {
        const contentBase64 = await readFileAsBase64(pendingFile)
        await centralStoreApi.uploadImage(created.id, {
          filename: pendingFile.name,
          mimeType: pendingFile.type,
          contentBase64,
        })
      }
      return created
    },
    onSuccess: () => {
      invalidate()
      setFormOpen(false)
      setEditing(null)
      setPendingFile(null)
      setForm(EMPTY_FORM)
      setFeedback({
        type: 'success',
        message: editing
          ? 'Central Store product updated.'
          : 'Central Store product added to DFarm central warehouse.',
      })
    },
    onError: (err: any) => setFeedback({ type: 'error', message: err?.message || 'Save failed.' }),
  })

  const priceMutation = useMutation({
    mutationFn: () =>
      centralStoreApi.updatePrice(priceTarget.id, Number(newPrice), priceTarget.version),
    onSuccess: () => {
      invalidate()
      setPriceTarget(null)
      setFeedback({ type: 'success', message: 'Central Store selling price updated.' })
    },
    onError: (err: any) => setFeedback({ type: 'error', message: err?.message || 'Price update failed.' }),
  })

  const stockMutation = useMutation({
    mutationFn: () => {
      const qtyNum = Number(stockQty)
      if (!Number.isFinite(qtyNum) || qtyNum < 0) throw new Error('Enter a valid non-negative quantity.')
      const mode: 'SET' | 'DELTA' = stockMode === 'SET' ? 'SET' : 'DELTA'
      const quantity = stockMode === 'DELTA_SUB' ? -qtyNum : qtyNum
      return centralStoreApi.adjustStock(stockTarget.id, {
        mode,
        quantity,
        expectedVersion: stockTarget.version,
        reason: stockReason.trim() || null,
      })
    },
    onSuccess: () => {
      invalidate()
      setStockTarget(null)
      setStockQty('')
      setStockReason('')
      setFeedback({ type: 'success', message: 'Central warehouse stock adjusted atomically.' })
    },
    onError: (err: any) => setFeedback({ type: 'error', message: err?.message || 'Stock adjustment failed.' }),
  })

  const visibilityMutation = useMutation({
    mutationFn: ({ id, visibility }: { id: string; visibility: 'VISIBLE' | 'HIDDEN' }) =>
      centralStoreApi.updateVisibility(id, visibility),
    onSuccess: () => {
      invalidate()
      setFeedback({ type: 'success', message: 'Buyer catalogue visibility updated.' })
    },
    onError: (err: any) => setFeedback({ type: 'error', message: err?.message || 'Visibility update failed.' }),
  })

  const availabilityMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      centralStoreApi.updateAvailability(id, status),
    onSuccess: () => {
      invalidate()
      setFeedback({ type: 'success', message: 'Product availability updated.' })
    },
    onError: (err: any) => setFeedback({ type: 'error', message: err?.message || 'Availability update failed.' }),
  })

  const statusMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      centralStoreApi.updateStatus(id, isActive),
    onSuccess: (_data, vars) => {
      invalidate()
      setFeedback({
        type: 'success',
        message: vars.isActive ? 'Central product activated.' : 'Central product deactivated (archived).',
      })
    },
    onError: (err: any) => setFeedback({ type: 'error', message: err?.message || 'Status update failed.' }),
  })

  const imageMutation = useMutation({
    mutationFn: async () => {
      if (!imageTarget || !uploadFile) throw new Error('Choose a JPEG, PNG, or WEBP image.')
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(uploadFile.type)) {
        throw new Error('Only JPEG, PNG, and WEBP images are permitted.')
      }
      if (uploadFile.size > 5 * 1024 * 1024) throw new Error('Image must be 5 MB or smaller.')
      const contentBase64 = await readFileAsBase64(uploadFile)
      return centralStoreApi.uploadImage(imageTarget.id, {
        filename: uploadFile.name,
        mimeType: uploadFile.type,
        contentBase64,
      })
    },
    onSuccess: () => {
      invalidate()
      setImageTarget(null)
      setUploadFile(null)
      setFeedback({ type: 'success', message: 'Central product image uploaded.' })
    },
    onError: (err: any) => setFeedback({ type: 'error', message: err?.message || 'Image upload failed.' }),
  })

  const createCategoryMutation = useMutation({
    mutationFn: async (payload: {
      name: string
      description?: string | null
      sortOrder?: number
      imageFile?: File | null
      selectInForm?: boolean
    }) => {
      const cleanName = payload.name.trim()
      if (cleanName.length < 2 || cleanName.length > 120) {
        throw new Error('Category name must be between 2 and 120 characters.')
      }
      if (payload.imageFile) {
        validateImageFile(payload.imageFile)
      }
      const created = await centralStoreApi.createCategory({
        name: cleanName,
        description: payload.description ? payload.description.trim() : null,
        sortOrder: payload.sortOrder,
      })
      let finalCategory = created
      let imageError: string | null = null
      if (payload.imageFile && created?.id) {
        try {
          const contentBase64 = await readFileAsBase64(payload.imageFile)
          finalCategory = await centralStoreApi.uploadCategoryImage(created.id, {
            filename: payload.imageFile.name,
            mimeType: payload.imageFile.type,
            contentBase64,
          })
        } catch (imgErr: any) {
          imageError = imgErr?.message || 'Category image upload failed.'
        }
      }
      return {
        created: finalCategory,
        selectInForm: Boolean(payload.selectInForm),
        imageError,
      }
    },
    onSuccess: ({ created, selectInForm, imageError }) => {
      if (created?.id) {
        setCreatedCategories((prev) => {
          const next = prev.filter((c) => c.id !== created.id)
          return [...next, created]
        })
        if (selectInForm) {
          setForm((f) => ({ ...f, categoryId: created.id }))
          setInlineCategoryName('')
          setInlineCategoryImageFile(null)
          if (imageError) {
            setInlineCategoryError(`Category "${created.name}" created, but image upload failed: ${imageError}`)
          } else {
            setInlineCategoryError(null)
            setInlineCategoryOpen(false)
          }
        } else {
          setNewCategoryName('')
          setNewCategoryDesc('')
          setNewCategorySortOrder('50')
          setNewCategoryImageFile(null)
          setCategoryFeedback(
            imageError
              ? {
                  type: 'error',
                  message: `Category "${created.name}" added, but image upload failed: ${imageError}`,
                }
              : { type: 'success', message: `Category "${created.name}" added.` }
          )
        }
      }
      invalidate()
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
      imageFile?: File | null
    }) => {
      if (payload.name !== undefined) {
        const cleanName = payload.name.trim()
        if (cleanName.length < 2 || cleanName.length > 120) {
          throw new Error('Category name must be between 2 and 120 characters.')
        }
      }
      if (payload.imageFile) {
        validateImageFile(payload.imageFile)
      }
      let updated = await centralStoreApi.updateCategory(payload.id, {
        name: payload.name !== undefined ? payload.name.trim() : undefined,
        description: payload.description,
        sortOrder: payload.sortOrder,
        isActive: payload.isActive,
      })
      if (payload.imageFile) {
        const contentBase64 = await readFileAsBase64(payload.imageFile)
        updated = await centralStoreApi.uploadCategoryImage(payload.id, {
          filename: payload.imageFile.name,
          mimeType: payload.imageFile.type,
          contentBase64,
        })
      }
      return updated
    },
    onSuccess: (updated: any, vars) => {
      if (updated?.id) {
        setCreatedCategories((prev) => {
          const next = prev.filter((c) => c.id !== updated.id)
          return [...next, updated]
        })
      }
      if (vars.isActive !== undefined && vars.name === undefined) {
        setCategoryFeedback({
          type: 'success',
          message: vars.isActive ? 'Category activated.' : 'Category deactivated.',
        })
      } else {
        setEditingCategoryId(null)
        setEditCategoryImageFile(null)
        setCategoryFeedback({ type: 'success', message: 'Category updated.' })
      }
      invalidate()
    },
    onError: (err: any) => {
      setCategoryFeedback({ type: 'error', message: err?.message || 'Failed to update category.' })
    },
  })

  const categoryImageMutation = useMutation({
    mutationFn: async () => {
      if (!categoryImageTarget || !categoryUploadFile) {
        throw new Error('Choose a JPEG, PNG, or WEBP image.')
      }
      validateImageFile(categoryUploadFile)
      const contentBase64 = await readFileAsBase64(categoryUploadFile)
      return centralStoreApi.uploadCategoryImage(categoryImageTarget.id, {
        filename: categoryUploadFile.name,
        mimeType: categoryUploadFile.type,
        contentBase64,
      })
    },
    onSuccess: (updated: any) => {
      if (updated?.id) {
        setCreatedCategories((prev) => {
          const next = prev.filter((c) => c.id !== updated.id)
          return [...next, updated]
        })
      }
      setCategoryImageTarget(null)
      setCategoryUploadFile(null)
      setCategoryFeedback({ type: 'success', message: 'Category image uploaded.' })
      invalidate()
    },
    onError: (err: any) => {
      setCategoryFeedback({ type: 'error', message: err?.message || 'Category image upload failed.' })
    },
  })

  const serverCategories = productsQuery.data?.categories || []
  const categories = useMemo(() => {
    const byId = new Map<string, any>()
    for (const c of serverCategories) {
      if (c?.id) byId.set(c.id, c)
    }
    for (const c of createdCategories) {
      if (!c?.id) continue
      const existing = byId.get(c.id)
      if (!existing) {
        byId.set(c.id, c)
      } else {
        const existingTs = existing.updatedAt ? Date.parse(String(existing.updatedAt)) : 0
        const overrideTs = c.updatedAt ? Date.parse(String(c.updatedAt)) : 0
        if (overrideTs > existingTs || (c.imageUrl && !existing.imageUrl)) {
          byId.set(c.id, { ...existing, ...c })
        }
      }
    }
    return Array.from(byId.values()).sort(
      (a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0) || String(a.name || '').localeCompare(String(b.name || ''))
    )
  }, [serverCategories, createdCategories])

  const categoryById = useMemo(() => {
    const map = new Map<string, any>()
    for (const c of categories) {
      if (c?.id) map.set(c.id, c)
    }
    return map
  }, [categories])

  const selectedFormCategory = form.categoryId ? categoryById.get(form.categoryId) : null

  const categoryFormOptions = useMemo(() => {
    const active = categories.filter((c: any) => c.isActive !== false || c.id === form.categoryId)
    return [
      { value: '', label: 'Select Category (Optional)' },
      ...active.map((c: any) => ({
        value: c.id,
        label: c.isActive === false ? `${c.name} (Inactive)` : c.name,
      })),
    ]
  }, [categories, form.categoryId])

  const locations = productsQuery.data?.locations || []
  const products = productsQuery.data?.products || []
  const summary = productsQuery.data?.summary || {
    totalProducts: 0,
    activeProducts: 0,
    inactiveProducts: 0,
    lowStockProducts: 0,
    outOfStockProducts: 0,
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#FF6A00] mb-1">
            <Warehouse className="w-3.5 h-3.5" />
            DFarm Commerce · Central Control Plane
          </div>
          <h1 className="text-2xl font-black text-[#211B18] flex items-center gap-2">
            <ShoppingBag className="w-6 h-6 text-[#FF6A00]" />
            Central Store Products
          </h1>
          <p className="text-sm text-[#817A75] mt-1">
            Platform-owned products fulfilled by DFarm (strictly separate from tenant Dairy Stores and Dairy Milk sales).
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <ClayButton
            variant="outline"
            leftIcon={<RefreshCw className="w-4 h-4" />}
            onClick={() => productsQuery.refetch()}
          >
            Refresh
          </ClayButton>
          {isSuperAdmin && (
            <>
              <ClayButton
                variant="outline"
                leftIcon={<Tags className="w-4 h-4" />}
                onClick={() => {
                  setCategoryFeedback(null)
                  setEditingCategoryId(null)
                  setCategoryModalOpen(true)
                }}
              >
                Manage Categories
              </ClayButton>
              <ClayButton
                variant="primary"
                leftIcon={<Plus className="w-4 h-4" />}
                onClick={() => {
                  setEditing(null)
                  setForm({
                    ...EMPTY_FORM,
                    locationId: locations.find((l: any) => l.isDefault)?.id || '',
                  })
                  setPendingFile(null)
                  setInlineCategoryOpen(false)
                  setInlineCategoryName('')
                  setInlineCategoryImageFile(null)
                  setInlineCategoryError(null)
                  setFormOpen(true)
                }}
              >
                Add Central Product
              </ClayButton>
            </>
          )}
        </div>
      </div>

      {!isSuperAdmin && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800">
          Read-only access: Platform Operators can inspect DFarm Central Store products, but only Super Admin can create or modify central inventory.
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            className="underline font-bold cursor-pointer"
            onClick={() => setFeedback(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-white border border-[#F1E7E0] shadow-xs">
          <div className="text-xs font-bold uppercase text-[#817A75]">Total Central SKUs</div>
          <div className="mt-2 flex items-center justify-between">
            <span className="text-2xl font-black text-[#211B18]">{summary.totalProducts}</span>
            <Package className="w-5 h-5 text-[#FF6A00]" />
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-[#F1E7E0] shadow-xs">
          <div className="text-xs font-bold uppercase text-[#817A75]">Active</div>
          <div className="mt-2 flex items-center justify-between">
            <span className="text-2xl font-black text-emerald-700">{summary.activeProducts}</span>
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-[#F1E7E0] shadow-xs">
          <div className="text-xs font-bold uppercase text-[#817A75]">Low Stock</div>
          <div className="mt-2 flex items-center justify-between">
            <span className="text-2xl font-black text-amber-700">{summary.lowStockProducts}</span>
            <AlertTriangle className="w-5 h-5 text-amber-600" />
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-[#F1E7E0] shadow-xs">
          <div className="text-xs font-bold uppercase text-[#817A75]">Out of Stock</div>
          <div className="mt-2 flex items-center justify-between">
            <span className="text-2xl font-black text-rose-700">{summary.outOfStockProducts}</span>
            <Archive className="w-5 h-5 text-rose-600" />
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="p-4 rounded-2xl bg-white border border-[#F1E7E0] grid grid-cols-1 md:grid-cols-4 gap-3">
        <ClayInput
          label="Search"
          placeholder="Name, SKU, or category..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          leftIcon={<Search className="w-4 h-4" />}
        />
        <ClaySelect
          label="Category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          options={[
            { value: 'ALL', label: 'All Categories' },
            ...categories.map((c: any) => ({
              value: c.id,
              label: c.isActive === false ? `${c.name} (Inactive)` : c.name,
            })),
          ]}
        />
        <ClaySelect
          label="Availability"
          value={availabilityFilter}
          onChange={(e) => setAvailabilityFilter(e.target.value)}
          options={[
            { value: 'ALL', label: 'All Availability' },
            ...AVAILABILITY_OPTIONS,
          ]}
        />
        <ClaySelect
          label="Visibility"
          value={visibilityFilter}
          onChange={(e) => setVisibilityFilter(e.target.value)}
          options={[
            { value: 'ALL', label: 'All Visibility' },
            ...VISIBILITY_OPTIONS,
          ]}
        />
      </div>

      {/* Table */}
      <div className="rounded-2xl bg-white border border-[#F1E7E0] overflow-hidden">
        {productsQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-[#817A75]">Loading central products...</div>
        ) : products.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <ShoppingBag className="w-8 h-8 mx-auto text-[#817A75]/50" />
            <div className="text-sm font-bold text-[#211B18]">No DFarm Central Store products yet</div>
            <p className="text-xs text-[#817A75]">
              Add central ghee, butter, paneer, or allied products managed from DFarm Central Warehouse.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAF6F3] border-b border-[#F1E7E0] text-[11px] font-extrabold uppercase tracking-wider text-[#817A75]">
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Price</th>
                  <th className="py-3 px-4">Unit / Pack</th>
                  <th className="py-3 px-4">Central Stock</th>
                  <th className="py-3 px-4">Availability</th>
                  <th className="py-3 px-4">Visibility</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1E7E0] text-sm">
                {products.map((product: any) => {
                  const imgSrc = centralStoreApi.resolveMediaUrl(product.imageUrl)
                  return (
                    <tr key={product.id} className="hover:bg-[#FFF5EE]/40">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-lg bg-[#FAF6F3] border border-[#F1E7E0] flex items-center justify-center overflow-hidden shrink-0">
                            {imgSrc ? (
                              <img src={imgSrc} alt={product.name} className="w-full h-full object-cover" />
                            ) : (
                              <Package className="w-4 h-4 text-[#817A75]" />
                            )}
                          </div>
                          <div>
                            <div className="font-bold text-[#211B18]">{product.name}</div>
                            <div className="text-[11px] font-mono text-[#817A75]">
                              {product.sku} · {product.locationCode || 'CENTRAL'} · v{product.version}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#817A75]">
                        {(() => {
                          const cat = product.categoryId ? categoryById.get(product.categoryId) : null
                          const catImg = centralStoreApi.resolveMediaUrl(cat?.imageUrl)
                          return (
                            <div className="flex items-center gap-2">
                              {catImg ? (
                                <img
                                  src={catImg}
                                  alt={product.categoryName || 'Category'}
                                  className="w-6 h-6 rounded-md object-cover border border-[#F1E7E0] shrink-0"
                                />
                              ) : null}
                              <span>{product.categoryName || 'Uncategorized'}</span>
                            </div>
                          )
                        })()}
                      </td>
                      <td className="py-3 px-4 font-bold text-[#211B18]">
                        ₹{Number(product.sellingPrice).toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#817A75]">
                        {product.packSize ? `${product.packSize} · ` : ''}
                        {product.unit}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-[#211B18]">{Number(product.stockQuantity)}</div>
                        {product.isOutOfStock ? (
                          <ClayBadge variant="critical" label="Out of Stock" showIcon={false} />
                        ) : product.isLowStock ? (
                          <ClayBadge variant="warning" label="Low Stock" showIcon={false} />
                        ) : null}
                      </td>
                      <td className="py-3 px-4">
                        {isSuperAdmin ? (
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
                            label={product.availabilityStatus}
                            showIcon={false}
                          />
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {isSuperAdmin ? (
                          <ClayButton
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              visibilityMutation.mutate({
                                id: product.id,
                                visibility: product.visibilityStatus === 'VISIBLE' ? 'HIDDEN' : 'VISIBLE',
                              })
                            }
                            leftIcon={
                              product.visibilityStatus === 'VISIBLE' ? (
                                <Eye className="w-3.5 h-3.5" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5" />
                              )
                            }
                          >
                            {product.visibilityStatus}
                          </ClayButton>
                        ) : (
                          <ClayBadge
                            variant={product.visibilityStatus === 'VISIBLE' ? 'info' : 'neutral'}
                            label={product.visibilityStatus}
                            showIcon={false}
                          />
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <ClayBadge
                          variant={product.isActive ? 'active' : 'disabled'}
                          label={product.isActive ? 'Active' : 'Inactive'}
                          showIcon={false}
                        />
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {isSuperAdmin && (
                            <>
                              <ClayButton
                                size="sm"
                                variant="ghost"
                                title="Edit Product"
                                onClick={() => {
                                  setEditing(product)
                                  setForm({
                                    name: product.name || '',
                                    sku: product.sku || '',
                                    description: product.description || '',
                                    categoryId: product.categoryId || '',
                                    locationId: product.locationId || '',
                                    sellingPrice: String(product.sellingPrice ?? 0),
                                    unit: product.unit || 'JAR',
                                    packSize: product.packSize || '',
                                    openingStock: String(product.stockQuantity ?? 0),
                                    lowStockThreshold: String(product.lowStockThreshold ?? 10),
                                    availabilityStatus: product.availabilityStatus || 'AVAILABLE',
                                    visibilityStatus: product.visibilityStatus || 'VISIBLE',
                                    isActive: Boolean(product.isActive),
                                  })
                                  setPendingFile(null)
                                  setInlineCategoryOpen(false)
                                  setInlineCategoryName('')
                                  setInlineCategoryError(null)
                                  setFormOpen(true)
                                }}
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </ClayButton>
                              <ClayButton
                                size="sm"
                                variant="ghost"
                                title="Update Price"
                                onClick={() => {
                                  setPriceTarget(product)
                                  setNewPrice(String(product.sellingPrice))
                                }}
                              >
                                <IndianRupee className="w-3.5 h-3.5" />
                              </ClayButton>
                              <ClayButton
                                size="sm"
                                variant="ghost"
                                title="Adjust Stock"
                                onClick={() => {
                                  setStockTarget(product)
                                  setStockMode('DELTA_ADD')
                                  setStockQty('')
                                  setStockReason('')
                                }}
                              >
                                <Package className="w-3.5 h-3.5" />
                              </ClayButton>
                              <ClayButton
                                size="sm"
                                variant="ghost"
                                title="Upload Image"
                                onClick={() => {
                                  setImageTarget(product)
                                  setUploadFile(null)
                                }}
                              >
                                <ImagePlus className="w-3.5 h-3.5" />
                              </ClayButton>
                              <ClayButton
                                size="sm"
                                variant={product.isActive ? 'danger' : 'secondary'}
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
                            variant="outline"
                            title="Stock History"
                            onClick={() => setMovementsTarget(product)}
                          >
                            <History className="w-3.5 h-3.5" />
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
      </div>

      {/* Add / Edit Modal */}
      <ClayModal
        isOpen={formOpen}
        onClose={() => {
          setFormOpen(false)
          setInlineCategoryOpen(false)
          setInlineCategoryName('')
          setInlineCategoryImageFile(null)
          setInlineCategoryError(null)
        }}
        title={editing ? `Edit Central Product: ${editing.name}` : 'Add DFarm Central Store Product'}
        subtitle="Stored strictly in the central control-plane database (DFARM_STORE)."
        maxWidth="lg"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            saveMutation.mutate()
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <ClayInput
              label="Product Name"
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g., DFarm Pure Cow Ghee"
            />
            <ClayInput
              label="Central SKU"
              required
              disabled={Boolean(editing)}
              value={form.sku}
              onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value.toUpperCase() }))}
              placeholder="e.g., DFARM-GHEE-500ML"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="central-product-category"
                  className="text-xs font-semibold text-[#211B18] tracking-wide"
                >
                  Category
                </label>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setInlineCategoryError(null)
                      setInlineCategoryOpen((v) => !v)
                    }}
                    className="text-[11px] font-bold text-[#FF6A00] hover:underline cursor-pointer"
                  >
                    {inlineCategoryOpen ? 'Close' : '+ New Category'}
                  </button>
                )}
              </div>
              <ClaySelect
                id="central-product-category"
                value={form.categoryId}
                onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
                options={categoryFormOptions}
              />
              {selectedFormCategory && centralStoreApi.resolveMediaUrl(selectedFormCategory.imageUrl) && (
                <div className="flex items-center gap-2 p-2 rounded-xl bg-[#FAF6F3] border border-[#F1E7E0]">
                  <img
                    src={centralStoreApi.resolveMediaUrl(selectedFormCategory.imageUrl)!}
                    alt={selectedFormCategory.name}
                    className="w-9 h-9 rounded-lg object-cover border border-[#F1E7E0] shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-[#211B18] truncate">
                      {selectedFormCategory.name}
                    </div>
                    <div className="text-[10px] text-[#817A75]">
                      Category image shown in customer Shop by Category
                    </div>
                  </div>
                </div>
              )}
              {inlineCategoryOpen && (
                <div className="p-2.5 rounded-xl bg-[#FFF5EE] border border-[#F1E7E0] space-y-2">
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
                            imageFile: inlineCategoryImageFile,
                            selectInForm: true,
                          })
                        }
                      }}
                      placeholder="New category name (e.g., Sweets, Ice Cream)"
                      aria-label="New category name"
                      className="clay-input flex-1 px-2.5 py-1.5 text-xs text-[#211B18] bg-white"
                    />
                    <ClayButton
                      type="button"
                      size="sm"
                      variant="primary"
                      isLoading={createCategoryMutation.isPending && inlineCategoryOpen}
                      onClick={() =>
                        createCategoryMutation.mutate({
                          name: inlineCategoryName,
                          imageFile: inlineCategoryImageFile,
                          selectInForm: true,
                        })
                      }
                    >
                      Add
                    </ClayButton>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <FileImagePreview
                      file={inlineCategoryImageFile}
                      alt="New category preview"
                      className="w-8 h-8 rounded-md object-cover border border-[#F1E7E0] shrink-0"
                    />
                    <label className="text-[11px] font-semibold text-[#211B18]">
                      Category Image:
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        aria-label="New category image"
                        onChange={(e) => {
                          setInlineCategoryImageFile(e.target.files?.[0] || null)
                          if (inlineCategoryError) setInlineCategoryError(null)
                        }}
                        className="block mt-0.5 text-[11px] text-[#817A75]"
                      />
                    </label>
                    {inlineCategoryImageFile && (
                      <button
                        type="button"
                        onClick={() => setInlineCategoryImageFile(null)}
                        className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  {inlineCategoryError && (
                    <p className="text-[11px] font-medium text-rose-600">{inlineCategoryError}</p>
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

          {!editing && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <ClaySelect
                label="Central Warehouse Location"
                value={form.locationId}
                onChange={(e) => setForm((f) => ({ ...f, locationId: e.target.value }))}
                options={locations.map((l: any) => ({ value: l.id, label: `${l.name} (${l.code})` }))}
              />
              <ClaySelect
                label="Buyer Visibility"
                value={form.visibilityStatus}
                onChange={(e) =>
                  setForm((f) => ({ ...f, visibilityStatus: e.target.value as 'VISIBLE' | 'HIDDEN' }))
                }
                options={VISIBILITY_OPTIONS}
              />
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {!editing && (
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
              placeholder="e.g., 500 ml / 1 kg"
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

          {!editing && (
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
          />

          <div>
            <label className="block text-xs font-semibold text-[#211B18] mb-1">
              Product Image (JPEG, PNG, WEBP · Max 5 MB)
            </label>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setPendingFile(e.target.files?.[0] || null)}
              className="text-xs text-[#817A75]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <ClayButton
              variant="outline"
              type="button"
              onClick={() => {
                setFormOpen(false)
                setInlineCategoryOpen(false)
                setInlineCategoryName('')
                setInlineCategoryImageFile(null)
                setInlineCategoryError(null)
              }}
            >
              Cancel
            </ClayButton>
            <ClayButton variant="primary" type="submit" isLoading={saveMutation.isPending}>
              {editing ? 'Save Changes' : 'Create Central Product'}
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
          setEditCategoryImageFile(null)
          setNewCategoryImageFile(null)
          setCategoryFeedback(null)
        }}
        title="Manage Central Store Categories"
        subtitle="Only Super Admin can create, edit, and upload images for product categories. These categories and images appear in Dairy Admin product forms and Customer Mobile Shop by Category."
        maxWidth="lg"
      >
        <div className="space-y-5">
          {categoryFeedback && (
            <div
              className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between ${
                categoryFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <span>{categoryFeedback.message}</span>
              <button
                type="button"
                className="underline font-bold cursor-pointer"
                onClick={() => setCategoryFeedback(null)}
              >
                Dismiss
              </button>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault()
              const parsedSort = Number(newCategorySortOrder)
              createCategoryMutation.mutate({
                name: newCategoryName,
                description: newCategoryDesc.trim() || null,
                sortOrder: Number.isFinite(parsedSort) && parsedSort >= 0 ? Math.min(999, Math.trunc(parsedSort)) : 50,
                imageFile: newCategoryImageFile,
                selectInForm: false,
              })
            }}
            className="p-4 rounded-2xl bg-[#FAF6F3] border border-[#F1E7E0] space-y-3"
          >
            <div className="text-xs font-extrabold uppercase tracking-wider text-[#211B18]">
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
              placeholder="Short description shown to admins"
            />
            <div className="flex items-center gap-3 flex-wrap">
              <FileImagePreview file={newCategoryImageFile} alt="Category image preview" />
              <div>
                <label className="block text-xs font-semibold text-[#211B18] mb-1">
                  Category Image (JPEG, PNG, WEBP · Max 5 MB)
                </label>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  aria-label="Category image"
                  onChange={(e) => setNewCategoryImageFile(e.target.files?.[0] || null)}
                  className="text-xs text-[#817A75]"
                />
              </div>
              {newCategoryImageFile && (
                <button
                  type="button"
                  onClick={() => setNewCategoryImageFile(null)}
                  className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                >
                  Remove
                </button>
              )}
            </div>
            <div className="flex justify-end">
              <ClayButton
                type="submit"
                size="sm"
                variant="primary"
                leftIcon={<Plus className="w-3.5 h-3.5" />}
                isLoading={createCategoryMutation.isPending && !inlineCategoryOpen}
              >
                Add Category
              </ClayButton>
            </div>
          </form>

          <div className="space-y-2">
            <div className="text-xs font-extrabold uppercase tracking-wider text-[#817A75]">
              Existing Categories ({categories.length})
            </div>
            {categories.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#817A75] border border-dashed border-[#F1E7E0] rounded-xl">
                No categories found. Add your first category above.
              </div>
            ) : (
              <div className="divide-y divide-[#F1E7E0] rounded-2xl border border-[#F1E7E0] overflow-hidden max-h-80 overflow-y-auto">
                {categories.map((cat: any) => {
                  const isEditingThis = editingCategoryId === cat.id
                  const isActive = cat.isActive !== false
                  const catImgSrc = centralStoreApi.resolveMediaUrl(cat.imageUrl)
                  return (
                    <div key={cat.id} className="p-3 bg-white hover:bg-[#FFF5EE]/40">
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
                          <div className="flex items-center gap-3 flex-wrap">
                            {editCategoryImageFile ? (
                              <FileImagePreview file={editCategoryImageFile} alt={`${cat.name} new preview`} />
                            ) : catImgSrc ? (
                              <img
                                src={catImgSrc}
                                alt={cat.name}
                                className="w-10 h-10 rounded-lg object-cover border border-[#F1E7E0] shrink-0"
                              />
                            ) : null}
                            <div>
                              <label className="block text-[11px] font-semibold text-[#211B18] mb-0.5">
                                Replace Category Image (Optional)
                              </label>
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                aria-label={`Replace image for ${cat.name}`}
                                onChange={(e) => setEditCategoryImageFile(e.target.files?.[0] || null)}
                                className="text-xs text-[#817A75]"
                              />
                            </div>
                          </div>
                          <div className="flex justify-end gap-2">
                            <ClayButton
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEditingCategoryId(null)
                                setEditCategoryImageFile(null)
                              }}
                            >
                              Cancel
                            </ClayButton>
                            <ClayButton
                              type="button"
                              size="sm"
                              variant="primary"
                              isLoading={updateCategoryMutation.isPending}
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
                                  imageFile: editCategoryImageFile,
                                })
                              }}
                            >
                              Save
                            </ClayButton>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-lg bg-[#FAF6F3] border border-[#F1E7E0] flex items-center justify-center overflow-hidden shrink-0">
                              {catImgSrc ? (
                                <img src={catImgSrc} alt={cat.name} className="w-full h-full object-cover" />
                              ) : (
                                <Tags className="w-4 h-4 text-[#817A75]" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-bold text-[#211B18]">{cat.name}</span>
                                <ClayBadge
                                  variant={isActive ? 'active' : 'disabled'}
                                  label={isActive ? 'Active' : 'Inactive'}
                                  showIcon={false}
                                />
                                <span className="text-[11px] font-mono text-[#817A75]">
                                  Order: {cat.sortOrder ?? 0}
                                </span>
                              </div>
                              {cat.description && (
                                <p className="text-xs text-[#817A75] mt-0.5 truncate">{cat.description}</p>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <ClayButton
                              type="button"
                              size="sm"
                              variant="ghost"
                              title={`Upload Image for ${cat.name}`}
                              onClick={() => {
                                setCategoryImageTarget(cat)
                                setCategoryUploadFile(null)
                                setCategoryFeedback(null)
                              }}
                            >
                              <ImagePlus className="w-3.5 h-3.5" />
                            </ClayButton>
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
                                setEditCategoryImageFile(null)
                                setCategoryFeedback(null)
                              }}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </ClayButton>
                            <ClayButton
                              type="button"
                              size="sm"
                              variant={isActive ? 'danger' : 'secondary'}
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

      {/* Category Image Modal */}
      <ClayModal
        isOpen={Boolean(categoryImageTarget)}
        onClose={() => {
          setCategoryImageTarget(null)
          setCategoryUploadFile(null)
        }}
        title={`Upload Category Image: ${categoryImageTarget?.name || ''}`}
        subtitle="Displayed in Customer Mobile Shop by Category and product forms (JPEG, PNG, WEBP · Max 5 MB)."
      >
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            {categoryUploadFile ? (
              <FileImagePreview file={categoryUploadFile} alt="Selected category image preview" className="w-16 h-16 rounded-xl object-cover border border-[#F1E7E0]" />
            ) : centralStoreApi.resolveMediaUrl(categoryImageTarget?.imageUrl) ? (
              <img
                src={centralStoreApi.resolveMediaUrl(categoryImageTarget?.imageUrl)!}
                alt={categoryImageTarget?.name || 'Category'}
                className="w-16 h-16 rounded-xl object-cover border border-[#F1E7E0]"
              />
            ) : (
              <div className="w-16 h-16 rounded-xl bg-[#FAF6F3] border border-[#F1E7E0] flex items-center justify-center">
                <Tags className="w-6 h-6 text-[#817A75]" />
              </div>
            )}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Upload category image file"
              onChange={(e) => setCategoryUploadFile(e.target.files?.[0] || null)}
              className="text-xs text-[#817A75]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <ClayButton
              variant="outline"
              onClick={() => {
                setCategoryImageTarget(null)
                setCategoryUploadFile(null)
              }}
            >
              Cancel
            </ClayButton>
            <ClayButton
              variant="primary"
              disabled={!categoryUploadFile}
              isLoading={categoryImageMutation.isPending}
              onClick={() => categoryImageMutation.mutate()}
            >
              Upload Category Image
            </ClayButton>
          </div>
        </div>
      </ClayModal>

      {/* Price Modal */}
      <ClayModal
        isOpen={Boolean(priceTarget)}
        onClose={() => setPriceTarget(null)}
        title={`Update Central Price: ${priceTarget?.name || ''}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            priceMutation.mutate()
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
            <ClayButton variant="outline" type="button" onClick={() => setPriceTarget(null)}>
              Cancel
            </ClayButton>
            <ClayButton variant="primary" type="submit" isLoading={priceMutation.isPending}>
              Update Price
            </ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Stock Modal */}
      <ClayModal
        isOpen={Boolean(stockTarget)}
        onClose={() => setStockTarget(null)}
        title={`Adjust Central Stock: ${stockTarget?.name || ''}`}
        subtitle={`Current: ${stockTarget?.stockQuantity ?? 0} ${stockTarget?.unit || ''} (v${stockTarget?.version ?? 1})`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            stockMutation.mutate()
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
            label="Reason"
            value={stockReason}
            onChange={(e) => setStockReason(e.target.value)}
            placeholder="e.g., Central warehouse inward batch"
          />
          <div className="flex justify-end gap-2">
            <ClayButton variant="outline" type="button" onClick={() => setStockTarget(null)}>
              Cancel
            </ClayButton>
            <ClayButton variant="primary" type="submit" isLoading={stockMutation.isPending}>
              Apply Stock Change
            </ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Image Modal */}
      <ClayModal
        isOpen={Boolean(imageTarget)}
        onClose={() => setImageTarget(null)}
        title={`Upload Image: ${imageTarget?.name || ''}`}
      >
        <div className="space-y-4">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
            className="text-xs text-[#817A75]"
          />
          <div className="flex justify-end gap-2">
            <ClayButton variant="outline" onClick={() => setImageTarget(null)}>
              Cancel
            </ClayButton>
            <ClayButton
              variant="primary"
              disabled={!uploadFile}
              isLoading={imageMutation.isPending}
              onClick={() => imageMutation.mutate()}
            >
              Upload Image
            </ClayButton>
          </div>
        </div>
      </ClayModal>

      {/* Stock Movement History */}
      <ClayModal
        isOpen={Boolean(movementsTarget)}
        onClose={() => setMovementsTarget(null)}
        title={`Central Stock Movements: ${movementsTarget?.name || ''}`}
        maxWidth="lg"
      >
        {movementsQuery.isLoading ? (
          <div className="py-6 text-center text-sm text-[#817A75]">Loading...</div>
        ) : (movementsQuery.data || []).length === 0 ? (
          <div className="py-6 text-center text-sm text-[#817A75]">No movements yet.</div>
        ) : (
          <div className="overflow-x-auto max-h-80">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAF6F3] border-b border-[#F1E7E0]">
                <tr>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3">Delta</th>
                  <th className="py-2 px-3">Before → After</th>
                  <th className="py-2 px-3">Version</th>
                  <th className="py-2 px-3">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1E7E0]">
                {(movementsQuery.data || []).map((m: any) => (
                  <tr key={m.id}>
                    <td className="py-2 px-3 font-bold">{m.movementType}</td>
                    <td className="py-2 px-3">{Number(m.deltaQuantity) > 0 ? `+${m.deltaQuantity}` : m.deltaQuantity}</td>
                    <td className="py-2 px-3">
                      {m.balanceBefore} → {m.balanceAfter}
                    </td>
                    <td className="py-2 px-3 font-mono">
                      v{m.previousVersion}→v{m.newVersion}
                    </td>
                    <td className="py-2 px-3 text-[#817A75]">{m.reason || '—'}</td>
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
