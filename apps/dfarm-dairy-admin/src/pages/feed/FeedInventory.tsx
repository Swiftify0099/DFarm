import React, { useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import type { FeedProduct, FeedStockMovement, CustomerFeedSale } from '@/types'
import {
  ClayCard,
  ClayButton,
  ClayBadge,
  ClayTabs,
  ClayModal,
  ClayAlert,
  ClayInput,
  ClaySelect,
  ClayTable,
  Column,
} from '@/components/ui'
import { FeedBagVisual } from '@/assets/illustrations'
import { PlusCircle, ShoppingCart, Shield, Database, PackagePlus, RefreshCw } from 'lucide-react'

const UNIT_OPTIONS = [
  { label: 'Bag (BAG)', value: 'BAG' },
  { label: 'Kilogram (KG)', value: 'KG' },
  { label: 'Litre (LITRE)', value: 'LITRE' },
  { label: 'Piece / Packet (PIECE)', value: 'PIECE' },
]

export const FeedInventory: React.FC = () => {
  const location = useLocation()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const dairyId = user?.dairyId || ''

  const [tabState, setTabState] = useState<{ path: string; tab: 'products' | 'movements' | 'sales' }>(() => ({
    path: location.pathname,
    tab: location.pathname.includes('/feed/sales') ? 'sales' : 'products',
  }))
  const activeTab: 'products' | 'movements' | 'sales' =
    tabState.path === location.pathname
      ? tabState.tab
      : location.pathname.includes('/feed/sales')
        ? 'sales'
        : 'products'
  const setActiveTab = (tab: 'products' | 'movements' | 'sales') =>
    setTabState({ path: location.pathname, tab })

  // Modals
  const [showAddProductModal, setShowAddProductModal] = useState(false)
  const [showRestockModal, setShowRestockModal] = useState(false)
  const [showSaleModal, setShowSaleModal] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState<FeedProduct | null>(null)
  const [reopenSaleAfterAdd, setReopenSaleAfterAdd] = useState(false)

  // Add Product form
  const [prodName, setProdName] = useState('')
  const [prodCode, setProdCode] = useState('')
  const [prodCategoryId, setProdCategoryId] = useState('')
  const [prodUnit, setProdUnit] = useState<'BAG' | 'KG' | 'PIECE' | 'LITRE'>('BAG')
  const [prodPackSize, setProdPackSize] = useState('50')
  const [prodPurchaseRate, setProdPurchaseRate] = useState('')
  const [prodSellingRate, setProdSellingRate] = useState('')
  const [prodMinStock, setProdMinStock] = useState('10')
  const [prodInitialStock, setProdInitialStock] = useState('0')
  const [prodCenterId, setProdCenterId] = useState('')
  const [prodDescription, setProdDescription] = useState('')

  // Restock form
  const [restockQty, setRestockQty] = useState('')
  const [restockReason, setRestockReason] = useState('')
  const [restockCenterId, setRestockCenterId] = useState('')

  // Sale form
  const [saleCustId, setSaleCustId] = useState('')
  const [saleProdId, setSaleProdId] = useState('')
  const [saleQty, setSaleQty] = useState('1')
  const [salePaymentMode, setSalePaymentMode] = useState<'LEDGER_DEBIT' | 'CASH' | 'ONLINE'>('LEDGER_DEBIT')
  const [saleCenterId, setSaleCenterId] = useState('')
  const [saleNotes, setSaleNotes] = useState('')

  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)

  const { data: products = [], isLoading: loadingProducts, refetch: refetchProducts } = useQuery({
    queryKey: ['feedProducts', dairyId],
    queryFn: () => api.feed.getProducts(),
    enabled: Boolean(dairyId),
  })

  const { data: categories = [] } = useQuery({
    queryKey: ['feedCategories', dairyId],
    queryFn: () => api.feed.getCategories(),
    enabled: Boolean(dairyId),
  })

  const { data: movements = [], isLoading: loadingMovements } = useQuery({
    queryKey: ['feedMovements', dairyId],
    queryFn: () => api.feed.getMovements(),
    enabled: Boolean(dairyId),
  })

  const { data: sales = [], isLoading: loadingSales } = useQuery({
    queryKey: ['customerFeedSales', dairyId],
    queryFn: () => api.feed.getSales(),
    enabled: Boolean(dairyId),
  })

  const { data: customers = [] } = useQuery({
    queryKey: ['customers', dairyId],
    queryFn: () => api.customers.getAll(),
    enabled: Boolean(dairyId),
  })

  const { data: centers = [] } = useQuery({
    queryKey: ['dairyCenters', dairyId],
    queryFn: () => api.staff.getCenters(),
    enabled: Boolean(dairyId),
  })

  const { data: syncMeta } = useQuery({
    queryKey: ['feedLocalSyncMeta', dairyId, products.length, sales.length],
    queryFn: () => api.feed.getLocalSyncMeta(),
    enabled: Boolean(dairyId),
  })

  const activeCustomers = useMemo(
    () => customers.filter((c) => !c.isSoftDeleted && c.status === 'ACTIVE'),
    [customers]
  )

  const activeProducts = useMemo(
    () => products.filter((p) => p.status === 'ACTIVE'),
    [products]
  )

  const effectiveProdCategoryId = useMemo(
    () => (prodCategoryId && categories.some((c) => c.id === prodCategoryId) ? prodCategoryId : categories[0]?.id || ''),
    [prodCategoryId, categories]
  )

  const effectiveProdCenterId = useMemo(
    () => (prodCenterId && centers.some((c) => c.id === prodCenterId) ? prodCenterId : centers[0]?.id || ''),
    [prodCenterId, centers]
  )

  const effectiveSaleCustId = useMemo(
    () => (saleCustId && activeCustomers.some((c) => c.id === saleCustId) ? saleCustId : activeCustomers[0]?.id || ''),
    [saleCustId, activeCustomers]
  )

  const effectiveSaleProdId = useMemo(() => {
    if (saleProdId && activeProducts.some((p) => p.id === saleProdId)) return saleProdId
    const inStock = activeProducts.find((p) => p.availableStock > 0)
    return (inStock || activeProducts[0])?.id || ''
  }, [saleProdId, activeProducts])

  const selectedSaleProduct = useMemo(
    () => activeProducts.find((p) => p.id === effectiveSaleProdId) || null,
    [activeProducts, effectiveSaleProdId]
  )

  const resetAddProductForm = () => {
    setProdName('')
    setProdCode('')
    setProdCategoryId(categories[0]?.id || '')
    setProdUnit('BAG')
    setProdPackSize('50')
    setProdPurchaseRate('')
    setProdSellingRate('')
    setProdMinStock('10')
    setProdInitialStock('0')
    setProdCenterId(centers[0]?.id || '')
    setProdDescription('')
    setFormError('')
  }

  const openAddProductModal = (fromSaleModal = false) => {
    resetAddProductForm()
    setReopenSaleAfterAdd(fromSaleModal)
    if (fromSaleModal) {
      setShowSaleModal(false)
    }
    setShowAddProductModal(true)
  }

  const openSaleModal = () => {
    setFormError('')
    setSaleCustId((prev) =>
      prev && activeCustomers.some((c) => c.id === prev) ? prev : activeCustomers[0]?.id || ''
    )
    const preferredProd = activeProducts.find((p) => p.availableStock > 0) || activeProducts[0]
    setSaleProdId((prev) =>
      prev && activeProducts.some((p) => p.id === prev) ? prev : preferredProd?.id || ''
    )
    setSaleQty('1')
    setSaleCenterId('')
    setShowSaleModal(true)
  }

  // Add Product mutation
  const createProductMutation = useMutation({
    mutationFn: (payload: Parameters<typeof api.feed.createProduct>[0]) => api.feed.createProduct(payload),
    onSuccess: (createdProd) => {
      queryClient.invalidateQueries({ queryKey: ['feedProducts'] })
      queryClient.invalidateQueries({ queryKey: ['feedCategories'] })
      queryClient.invalidateQueries({ queryKey: ['feedMovements'] })
      queryClient.invalidateQueries({ queryKey: ['dashboardSummary'] })
      queryClient.invalidateQueries({ queryKey: ['feedLocalSyncMeta'] })
      setShowAddProductModal(false)
      setSaleProdId(createdProd.id)
      setNotice({
        type: 'success',
        message: `Added feed product "${createdProd.name}" (${createdProd.sku}) to ${user?.dairyName || 'your dairy'} inventory & IndexedDB (${createdProd.availableStock} ${createdProd.unit} in stock).`,
      })
      if (reopenSaleAfterAdd) {
        setReopenSaleAfterAdd(false)
        setFormError('')
        setShowSaleModal(true)
      }
    },
    onError: (err: any) => {
      setFormError(err.message || 'Failed to add feed product')
    },
  })

  // Restock mutation
  const restockMutation = useMutation({
    mutationFn: ({ prodId, qty, reason, centerId }: { prodId: string; qty: number; reason: string; centerId?: string }) =>
      api.feed.addStock(prodId, qty, reason, user?.fullName || 'Dairy Admin', centerId),
    onSuccess: (updatedProd) => {
      queryClient.invalidateQueries({ queryKey: ['feedProducts'] })
      queryClient.invalidateQueries({ queryKey: ['feedMovements'] })
      queryClient.invalidateQueries({ queryKey: ['dashboardSummary'] })
      queryClient.invalidateQueries({ queryKey: ['feedLocalSyncMeta'] })
      setShowRestockModal(false)
      setRestockQty('')
      setRestockReason('')
      setNotice({
        type: 'success',
        message: `Restocked ${updatedProd.name}. Available quantity updated to ${updatedProd.availableStock} ${updatedProd.unit}.`,
      })
    },
    onError: (err: any) => {
      setFormError(err.message || 'Failed to restock product')
    },
  })

  // Record Sale mutation
  const saleMutation = useMutation({
    mutationFn: (params: Parameters<typeof api.feed.recordSale>[0]) =>
      api.feed.recordSale(params, user?.fullName || 'Dairy Admin'),
    onSuccess: (newSale) => {
      queryClient.invalidateQueries({ queryKey: ['feedProducts'] })
      queryClient.invalidateQueries({ queryKey: ['feedMovements'] })
      queryClient.invalidateQueries({ queryKey: ['customerFeedSales'] })
      queryClient.invalidateQueries({ queryKey: ['ledgerEntries'] })
      queryClient.invalidateQueries({ queryKey: ['customerLedger'] })
      queryClient.invalidateQueries({ queryKey: ['customers'] })
      queryClient.invalidateQueries({ queryKey: ['dashboardSummary'] })
      queryClient.invalidateQueries({ queryKey: ['feedLocalSyncMeta'] })
      setShowSaleModal(false)
      setSaleNotes('')
      setSaleQty('1')
      const settlementText =
        newSale.paymentMode === 'LEDGER_DEBIT' || newSale.paymentMode === 'CREDIT'
          ? `₹${newSale.totalAmount.toFixed(2)} debited from farmer account ledger.`
          : `₹${newSale.totalAmount.toFixed(2)} settled via ${newSale.paymentMode}.`
      setNotice({
        type: 'success',
        message: `Feed sale ${newSale.saleId} recorded for ${newSale.customerName}. Stock deducted and ${settlementText}`,
      })
    },
    onError: (err: any) => {
      setFormError(err.message || 'Failed to record feed sale')
    },
  })

  const tabs = [
    { id: 'products', label: 'Feed Products & Stock', badge: products.length },
    { id: 'movements', label: 'Inventory Movements', badge: movements.length },
    { id: 'sales', label: 'Customer Feed Sales', badge: sales.length },
  ]

  // Product Columns
  const productCols: Column<FeedProduct>[] = [
    {
      key: 'name',
      header: 'Product Name / SKU',
      render: (r) => (
        <div>
          <span className="font-bold text-[#211B18] text-sm">{r.name}</span>
          <p className="text-[10px] text-[#817A75] font-mono mt-0.5">
            {r.sku} • {r.unit}
            {r.packSize && r.packSize > 1 ? ` (${r.packSize} pack)` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'rates',
      header: 'Purchase / Selling Rate',
      render: (r) => (
        <div className="text-xs">
          <p className="font-semibold text-[#817A75]">Cost: ₹{Number(r.purchaseRate || 0).toFixed(2)}</p>
          <p className="font-black text-[#FF6A00]">Sell: ₹{Number(r.sellingRate || 0).toFixed(2)}</p>
        </div>
      ),
    },
    {
      key: 'stock',
      header: 'Stock in Hand',
      render: (r) => {
        const isLow = r.availableStock <= r.minStockAlertLevel
        return (
          <div>
            <span className={`font-black text-sm ${isLow ? 'text-red-700' : 'text-emerald-700'}`}>
              {r.availableStock} <span className="text-xs font-semibold text-[#817A75]">{r.unit}</span>
            </span>
            {isLow && (
              <span className="ml-2 inline-flex items-center gap-0.5 text-[10px] font-bold text-red-700 bg-red-50 border border-red-200 px-1.5 py-0.5 rounded-full">
                Low Stock
              </span>
            )}
          </div>
        )
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          <ClayButton
            variant="secondary"
            size="sm"
            onClick={() => {
              setSelectedProduct(r)
              setFormError('')
              setRestockQty('')
              setRestockReason('')
              setRestockCenterId(centers[0]?.id || '')
              setShowRestockModal(true)
            }}
            leftIcon={<PlusCircle size={13} />}
          >
            Restock
          </ClayButton>
        </div>
      ),
    },
  ]

  // Movement Columns
  const movementCols: Column<FeedStockMovement>[] = [
    {
      key: 'timestamp',
      header: 'Timestamp & Ref',
      render: (r) => (
        <div>
          <span className="font-semibold text-xs text-[#211B18]">
            {r.timestamp ? new Date(r.timestamp).toLocaleDateString() : '-'}
          </span>
          <p className="text-[10px] text-[#817A75] font-mono mt-0.5 truncate max-w-[160px]">{r.referenceId}</p>
        </div>
      ),
    },
    {
      key: 'productName',
      header: 'Product',
      render: (r) => <span className="font-bold text-xs text-[#211B18]">{r.productName}</span>,
    },
    {
      key: 'movementType',
      header: 'Movement Type',
      render: (r) => (
        <ClayBadge
          variant={
            r.movementType === 'PURCHASE_RECEIPT' || r.movementType === 'PURCHASE_RESTOCK'
              ? 'approved'
              : 'neutral'
          }
        >
          {r.movementType}
        </ClayBadge>
      ),
    },
    {
      key: 'quantity',
      header: 'Change / Resulting',
      render: (r) => (
        <div className="text-xs">
          <span className={`font-bold ${r.quantity > 0 ? 'text-emerald-700' : 'text-red-700'}`}>
            {r.quantity > 0 ? `+${r.quantity}` : r.quantity}
          </span>
          <p className="text-[10px] text-[#817A75]">Stock: {r.resultingStock}</p>
        </div>
      ),
    },
    {
      key: 'reason',
      header: 'Reason / Operator',
      render: (r) => (
        <div className="text-xs">
          <p className="text-[#211B18] font-medium">{r.reason}</p>
          <p className="text-[10px] text-[#817A75]">By: {r.performedBy}</p>
        </div>
      ),
    },
  ]

  // Sales Columns
  const saleCols: Column<CustomerFeedSale>[] = [
    {
      key: 'saleId',
      header: 'Sale ID / Date',
      render: (r) => (
        <div>
          <span className="font-mono font-bold text-xs text-[#211B18]">{r.saleId}</span>
          <p className="text-[10px] text-[#817A75] mt-0.5">{r.purchaseDate}</p>
        </div>
      ),
    },
    {
      key: 'customerName',
      header: 'Farmer Account',
      render: (r) => (
        <div>
          <span className="font-extrabold text-[#FF6A00] text-xs bg-[#FFE9DC] px-2 py-0.5 rounded">
            {r.customerCode}
          </span>
          <span className="font-bold text-[#211B18] text-sm ml-2">{r.customerName}</span>
        </div>
      ),
    },
    {
      key: 'productName',
      header: 'Item & Quantity',
      render: (r) => (
        <span className="text-xs font-semibold text-[#211B18]">
          {r.quantity} {r.unit} × {r.productName}
        </span>
      ),
    },
    {
      key: 'totalAmount',
      header: 'Total Value',
      render: (r) => (
        <span className="font-black text-xs text-[#FF6A00]">₹{Number(r.totalAmount || 0).toFixed(2)}</span>
      ),
    },
    {
      key: 'paymentMode',
      header: 'Payment Settlement',
      render: (r) => (
        <ClayBadge variant={r.paymentMode === 'LEDGER_DEBIT' || r.paymentMode === 'CREDIT' ? 'approved' : 'neutral'}>
          {r.paymentMode}
        </ClayBadge>
      ),
    },
  ]

  const parsedSaleQty = Math.max(0, parseInt(saleQty, 10) || 0)
  const estimatedSaleTotal = selectedSaleProduct ? selectedSaleProduct.sellingRate * parsedSaleQty : 0
  const hasInsufficientStock = Boolean(
    selectedSaleProduct && parsedSaleQty > 0 && selectedSaleProduct.availableStock < parsedSaleQty
  )

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <FeedBagVisual size={28} />
            <h1 className="text-2xl font-black text-[#211B18] tracking-tight">
              Feed Inventory & Sales
            </h1>
          </div>
          <p className="text-xs text-[#817A75] mt-1 font-medium">
            Add feed products for {user?.dairyName || 'your dairy'}, manage stock levels, and record customer purchases with automated ledger debit.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ClayButton
            variant="ghost"
            size="sm"
            onClick={() => refetchProducts()}
            leftIcon={<RefreshCw size={14} />}
          >
            Sync
          </ClayButton>
          <ClayButton
            variant="secondary"
            size="sm"
            onClick={() => openAddProductModal(false)}
            leftIcon={<PackagePlus size={16} />}
          >
            Add Feed Product
          </ClayButton>
          <ClayButton
            variant="primary"
            size="sm"
            onClick={openSaleModal}
            leftIcon={<ShoppingCart size={16} />}
          >
            Record Customer Sale
          </ClayButton>
        </div>
      </div>

      {notice && (
        <ClayAlert
          type={notice.type}
          message={notice.message}
          action={
            <button onClick={() => setNotice(null)} className="text-xs underline font-bold cursor-pointer">
              Dismiss
            </button>
          }
        />
      )}

      {/* Synchronized Tenant DB + IndexedDB Rule */}
      <div className="p-4 bg-white rounded-xl border border-[#F1E7E0] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs text-xs text-[#817A75] leading-relaxed">
        <div className="flex items-start gap-3">
          <Shield size={18} className="text-[#FF6A00] shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-[#211B18]">Inventory & Ledger Synchronization ({user?.dairyCode || 'DAIRY'}): </span>
            Feed products and stock are strictly isolated to your dairy&apos;s tenant database and mirrored to local
            IndexedDB. Recording a sale with &quot;LEDGER_DEBIT&quot; atomically reduces physical stock and debits the
            farmer&apos;s account ledger.
          </div>
        </div>
        <div className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF5EE] border border-[#F1E7E0] text-[11px] font-bold text-[#211B18]">
          <Database size={12} className="text-[#FF6A00]" />
          <span>
            IndexedDB: {products.length} items
            {syncMeta?.lastProductsSyncAt
              ? ` • ${new Date(syncMeta.lastProductsSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
              : ''}
          </span>
        </div>
      </div>

      {/* Tabs */}
      <ClayTabs tabs={tabs} activeTab={activeTab} onChange={(id) => setActiveTab(id as any)} />

      {/* Products Tab */}
      {activeTab === 'products' && (
        <ClayCard className="!p-0 overflow-hidden">
          {products.length === 0 && !loadingProducts ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm font-bold text-[#211B18]">No feed products added for {user?.dairyName || 'this dairy'} yet</p>
              <p className="text-xs text-[#817A75]">
                Add your cattle feed products first so they appear in the &quot;Select Product&quot; dropdown when recording customer sales.
              </p>
              <div className="pt-1">
                <ClayButton
                  variant="primary"
                  size="sm"
                  onClick={() => openAddProductModal(false)}
                  leftIcon={<PackagePlus size={15} />}
                >
                  Add First Feed Product
                </ClayButton>
              </div>
            </div>
          ) : (
            <ClayTable
              columns={productCols}
              data={products}
              keyExtractor={(p) => p.id}
              isLoading={loadingProducts}
              emptyMessage="No feed products in catalog"
            />
          )}
        </ClayCard>
      )}

      {/* Movements Tab */}
      {activeTab === 'movements' && (
        <ClayCard className="!p-0 overflow-hidden">
          <ClayTable
            columns={movementCols}
            data={movements}
            keyExtractor={(m) => m.id}
            isLoading={loadingMovements}
            emptyMessage="No stock movements recorded"
          />
        </ClayCard>
      )}

      {/* Sales Tab */}
      {activeTab === 'sales' && (
        <ClayCard className="!p-0 overflow-hidden">
          <ClayTable
            columns={saleCols}
            data={sales}
            keyExtractor={(s) => s.id}
            isLoading={loadingSales}
            emptyMessage="No feed sales recorded"
          />
        </ClayCard>
      )}

      {/* Add Feed Product Modal */}
      <ClayModal
        isOpen={showAddProductModal}
        onClose={() => {
          setShowAddProductModal(false)
          setReopenSaleAfterAdd(false)
        }}
        title="Add Feed Product"
        subtitle={`Create product in ${user?.dairyName || 'associated dairy'} catalog & sync to IndexedDB`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!prodName.trim() || prodName.trim().length < 2) {
              setFormError('Product name must be at least 2 characters')
              return
            }
            const sellingNum = parseFloat(prodSellingRate)
            if (isNaN(sellingNum) || sellingNum <= 0) {
              setFormError('Selling rate must be a positive number')
              return
            }
            const purchaseNum = prodPurchaseRate.trim() === '' ? undefined : parseFloat(prodPurchaseRate)
            if (purchaseNum !== undefined && (isNaN(purchaseNum) || purchaseNum < 0)) {
              setFormError('Purchase rate cannot be negative')
              return
            }
            const packSizeNum = parseFloat(prodPackSize) || 1
            if (packSizeNum <= 0) {
              setFormError('Pack size must be greater than zero')
              return
            }
            const initialStockNum = parseFloat(prodInitialStock || '0')
            if (isNaN(initialStockNum) || initialStockNum < 0) {
              setFormError('Initial opening stock cannot be negative')
              return
            }
            const minStockNum = parseFloat(prodMinStock || '10')
            if (isNaN(minStockNum) || minStockNum < 0) {
              setFormError('Minimum stock alert level cannot be negative')
              return
            }

            setFormError('')
            createProductMutation.mutate({
              name: prodName.trim(),
              code: prodCode.trim() || undefined,
              categoryId: effectiveProdCategoryId || undefined,
              baseUnit: prodUnit,
              packSize: packSizeNum,
              packUnit: prodUnit === 'BAG' ? 'KG' : prodUnit,
              defaultPurchasePrice: purchaseNum,
              sellingPrice: sellingNum,
              minimumStockLevel: minStockNum,
              initialStock: initialStockNum,
              centerId: effectiveProdCenterId || undefined,
              description: prodDescription.trim() || undefined,
            })
          }}
          className="space-y-4 text-left"
        >
          {formError && <ClayAlert type="danger" message={formError} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <ClayInput
              label="Product Name"
              placeholder="e.g. Amul Gold Cattle Feed"
              value={prodName}
              onChange={(e) => setProdName(e.target.value)}
              required
            />
            <ClayInput
              label="SKU / Product Code (Optional)"
              placeholder="e.g. FEED-GOLD-50"
              value={prodCode}
              onChange={(e) => setProdCode(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <ClaySelect
              label="Category"
              placeholder={categories.length > 0 ? '-- Select Category --' : undefined}
              options={
                categories.length > 0
                  ? categories.map((c) => ({ label: c.name, value: c.id }))
                  : [{ label: 'General Cattle Feed (Default)', value: '' }]
              }
              value={effectiveProdCategoryId}
              onChange={(e) => setProdCategoryId(e.target.value)}
            />

            <ClaySelect
              label="Base Unit"
              options={UNIT_OPTIONS}
              value={prodUnit}
              onChange={(e) => {
                const nextUnit = e.target.value as 'BAG' | 'KG' | 'PIECE' | 'LITRE'
                setProdUnit(nextUnit)
                if (nextUnit === 'BAG' && prodPackSize === '1') setProdPackSize('50')
                if (nextUnit !== 'BAG' && prodPackSize === '50') setProdPackSize('1')
              }}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <ClayInput
              label="Purchase Rate (₹)"
              type="number"
              min="0"
              step="0.01"
              placeholder="Auto 85%"
              value={prodPurchaseRate}
              onChange={(e) => setProdPurchaseRate(e.target.value)}
            />
            <ClayInput
              label="Selling Rate (₹)"
              type="number"
              min="0.01"
              step="0.01"
              placeholder="e.g. 1250"
              value={prodSellingRate}
              onChange={(e) => setProdSellingRate(e.target.value)}
              required
            />
            <ClayInput
              label="Pack Size"
              type="number"
              min="0.01"
              step="0.01"
              value={prodPackSize}
              onChange={(e) => setProdPackSize(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <ClayInput
              label={`Initial Opening Stock (${prodUnit})`}
              type="number"
              min="0"
              step="1"
              value={prodInitialStock}
              onChange={(e) => setProdInitialStock(e.target.value)}
            />
            <ClayInput
              label="Min Stock Alert Level"
              type="number"
              min="0"
              step="1"
              value={prodMinStock}
              onChange={(e) => setProdMinStock(e.target.value)}
            />
          </div>

          {centers.length > 1 && (
            <ClaySelect
              label="Collection Center"
              options={centers.map((c) => ({ label: `${c.name} (${c.code})`, value: c.id }))}
              value={effectiveProdCenterId}
              onChange={(e) => setProdCenterId(e.target.value)}
            />
          )}

          <ClayInput
            label="Description (Optional)"
            placeholder="e.g. High protein pellet feed for lactating cows"
            value={prodDescription}
            onChange={(e) => setProdDescription(e.target.value)}
          />

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#F1E7E0]">
            <ClayButton
              variant="ghost"
              size="md"
              type="button"
              onClick={() => {
                setShowAddProductModal(false)
                setReopenSaleAfterAdd(false)
              }}
            >
              Cancel
            </ClayButton>
            <ClayButton variant="primary" size="md" type="submit" isLoading={createProductMutation.isPending}>
              Save Feed Product
            </ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Restock Modal */}
      {selectedProduct && (
        <ClayModal
          isOpen={showRestockModal}
          onClose={() => setShowRestockModal(false)}
          title={`Restock: ${selectedProduct.name}`}
          subtitle={`Current Available Stock: ${selectedProduct.availableStock} ${selectedProduct.unit}`}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const qtyNum = parseInt(restockQty, 10)
              if (isNaN(qtyNum) || qtyNum <= 0) {
                setFormError('Please enter a valid positive quantity')
                return
              }
              if (!restockReason || restockReason.trim().length < 5) {
                setFormError('Authorized reason required (min 5 chars)')
                return
              }
              setFormError('')
              restockMutation.mutate({
                prodId: selectedProduct.id,
                qty: qtyNum,
                reason: restockReason.trim(),
                centerId: restockCenterId || undefined,
              })
            }}
            className="space-y-4 text-left"
          >
            {formError && <ClayAlert type="danger" message={formError} />}

            {centers.length > 1 && (
              <ClaySelect
                label="Receiving Center"
                options={centers.map((c) => ({ label: `${c.name} (${c.code})`, value: c.id }))}
                value={restockCenterId}
                onChange={(e) => setRestockCenterId(e.target.value)}
              />
            )}

            <ClayInput
              label={`Quantity to Add (${selectedProduct.unit})`}
              type="number"
              min="1"
              value={restockQty}
              onChange={(e) => setRestockQty(e.target.value)}
              required
            />

            <ClayInput
              label="Purchase Reference / Reason"
              placeholder="e.g. Bulk supplier receipt #INV-9821"
              value={restockReason}
              onChange={(e) => setRestockReason(e.target.value)}
              required
            />

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#F1E7E0]">
              <ClayButton variant="ghost" size="md" type="button" onClick={() => setShowRestockModal(false)}>
                Cancel
              </ClayButton>
              <ClayButton variant="primary" size="md" type="submit" isLoading={restockMutation.isPending}>
                Update Stock In Hand
              </ClayButton>
            </div>
          </form>
        </ClayModal>
      )}

      {/* Record Customer Sale Modal */}
      <ClayModal
        isOpen={showSaleModal}
        onClose={() => setShowSaleModal(false)}
        title="Record Customer Feed Sale"
        subtitle="Deducts inventory stock and debits farmer account ledger"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!effectiveSaleCustId) {
              setFormError('Please select a farmer account')
              return
            }
            if (!effectiveSaleProdId || !selectedSaleProduct) {
              setFormError('Please select a feed product')
              return
            }
            const qtyNum = parseInt(saleQty, 10)
            if (isNaN(qtyNum) || qtyNum <= 0) {
              setFormError('Please enter a valid positive quantity')
              return
            }
            if (selectedSaleProduct.availableStock < qtyNum) {
              setFormError(
                `Insufficient stock for "${selectedSaleProduct.name}". Available: ${selectedSaleProduct.availableStock} ${selectedSaleProduct.unit}. Please restock first.`
              )
              return
            }
            setFormError('')
            saleMutation.mutate({
              customerId: effectiveSaleCustId,
              productId: effectiveSaleProdId,
              quantity: qtyNum,
              paymentMode: salePaymentMode,
              centerId: saleCenterId || undefined,
              notes: saleNotes.trim() || undefined,
            })
          }}
          className="space-y-4 text-left"
        >
          {formError && <ClayAlert type="danger" message={formError} />}

          <ClaySelect
            label="Select Farmer"
            placeholder={
              activeCustomers.length === 0 ? 'No active farmers available' : '-- Select Farmer --'
            }
            options={activeCustomers.map((c) => ({
              label: `${c.customerCode} — ${c.fullName}`,
              value: c.id,
            }))}
            value={effectiveSaleCustId}
            onChange={(e) => setSaleCustId(e.target.value)}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <ClaySelect
              label="Select Product"
              placeholder={
                activeProducts.length === 0
                  ? 'No feed products — add product first'
                  : '-- Select Product --'
              }
              options={activeProducts.map((p) => ({
                label: `${p.name} — ₹${p.sellingRate.toFixed(2)}/${p.unit} (Stock: ${p.availableStock} ${p.unit})`,
                value: p.id,
              }))}
              value={effectiveSaleProdId}
              onChange={(e) => {
                setSaleProdId(e.target.value)
                setFormError('')
              }}
              required
            />

            <ClayInput
              label={`Quantity${selectedSaleProduct ? ` (${selectedSaleProduct.unit})` : ''}`}
              type="number"
              min="1"
              value={saleQty}
              onChange={(e) => {
                setSaleQty(e.target.value)
                setFormError('')
              }}
              required
            />
          </div>

          {activeProducts.length === 0 && (
            <div className="p-3 rounded-xl bg-[#FFF5EE] border border-[#FFE9DC] flex items-center justify-between gap-2 text-xs">
              <span className="text-[#817A75] font-medium">
                No feed products found for {user?.dairyName || 'your dairy'}. Add a product first.
              </span>
              <ClayButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => openAddProductModal(true)}
                leftIcon={<PackagePlus size={13} />}
              >
                Add Product
              </ClayButton>
            </div>
          )}

          {selectedSaleProduct && (
            <div
              className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                hasInsufficientStock
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : 'bg-[#FFF5EE] border-[#FFE9DC] text-[#211B18]'
              }`}
            >
              <div>
                <p className="font-bold">
                  Unit Rate: ₹{selectedSaleProduct.sellingRate.toFixed(2)} / {selectedSaleProduct.unit}
                </p>
                <p className="text-[11px] opacity-80">
                  Available Stock: {selectedSaleProduct.availableStock} {selectedSaleProduct.unit}
                </p>
              </div>
              <div className="text-right">
                <span className="text-[11px] uppercase font-bold opacity-75">Total Payable</span>
                <p className="font-black text-base text-[#FF6A00]">₹{estimatedSaleTotal.toFixed(2)}</p>
              </div>
              {hasInsufficientStock && (
                <div className="w-full flex items-center justify-between pt-2 border-t border-red-200">
                  <span className="font-semibold">Not enough stock in inventory.</span>
                  <ClayButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setShowSaleModal(false)
                      setSelectedProduct(selectedSaleProduct)
                      setFormError('')
                      setRestockQty('')
                      setRestockReason('')
                      setShowRestockModal(true)
                    }}
                  >
                    Restock Now
                  </ClayButton>
                </div>
              )}
            </div>
          )}

          {centers.length > 1 && (
            <ClaySelect
              label="Dispatch Center (Optional)"
              placeholder="Auto-select center with available stock"
              options={centers.map((c) => ({ label: `${c.name} (${c.code})`, value: c.id }))}
              value={saleCenterId}
              onChange={(e) => setSaleCenterId(e.target.value)}
            />
          )}

          <ClaySelect
            label="Payment Mode"
            options={[
              { label: 'Deduct from Milk Settlement Bill (Ledger Debit)', value: 'LEDGER_DEBIT' },
              { label: 'Cash Paid Immediately', value: 'CASH' },
              { label: 'Online UPI Paid', value: 'ONLINE' },
            ]}
            value={salePaymentMode}
            onChange={(e) => setSalePaymentMode(e.target.value as any)}
          />

          <ClayInput
            label="Sale Notes (Optional)"
            placeholder="e.g. Authorized by Shift Supervisor"
            value={saleNotes}
            onChange={(e) => setSaleNotes(e.target.value)}
          />

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#F1E7E0]">
            <ClayButton variant="ghost" size="md" type="button" onClick={() => setShowSaleModal(false)}>
              Cancel
            </ClayButton>
            <ClayButton
              variant="primary"
              size="md"
              type="submit"
              isLoading={saleMutation.isPending}
              disabled={activeProducts.length === 0 || activeCustomers.length === 0 || hasInsufficientStock}
            >
              Confirm Sale & Post Debit
            </ClayButton>
          </div>
        </form>
      </ClayModal>
    </div>
  )
}
