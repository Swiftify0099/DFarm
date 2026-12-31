import React, { useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import type {
  FeedProduct,
  FeedStockMovement,
  CustomerFeedSale,
  FeedSupplier,
  CustomerFeedOutstandingRow,
} from '@/types'
import { FeedAccountingTabs } from './FeedAccountingTabs'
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
import { PlusCircle, ShoppingCart, Shield, Database, PackagePlus, RefreshCw, Download, RotateCcw } from 'lucide-react'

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

  type FeedTabId = 'products' | 'purchases' | 'suppliers' | 'sales' | 'repayments' | 'cashLedger' | 'movements' | 'returns'
  const [tabState, setTabState] = useState<{ path: string; tab: FeedTabId }>(() => ({
    path: location.pathname,
    tab: location.pathname.includes('/feed/sales') ? 'sales' : 'products',
  }))
  const activeTab: FeedTabId =
    tabState.path === location.pathname
      ? tabState.tab
      : location.pathname.includes('/feed/sales')
        ? 'sales'
        : 'products'
  const setActiveTab = (tab: FeedTabId) =>
    setTabState({ path: location.pathname, tab })

  // Filters & Export
  const [filterCenterId, setFilterCenterId] = useState<string>('ALL')
  const [filterPaymentMode, setFilterPaymentMode] = useState<string>('ALL')
  const [filterFromDate, setFilterFromDate] = useState<string>('')
  const [filterToDate, setFilterToDate] = useState<string>('')
  const [filterSearch, setFilterSearch] = useState<string>('')

  // Modals
  const [showAddProductModal, setShowAddProductModal] = useState(false)
  const [showRestockModal, setShowRestockModal] = useState(false)
  const [showSaleModal, setShowSaleModal] = useState(false)
  const [showPurchaseModal, setShowPurchaseModal] = useState(false)
  const [showSupplierModal, setShowSupplierModal] = useState(false)
  const [showSupplierPayModal, setShowSupplierPayModal] = useState(false)
  const [showRepaymentModal, setShowRepaymentModal] = useState(false)
  const [showReturnModal, setShowReturnModal] = useState(false)
  const [showCashEntryModal, setShowCashEntryModal] = useState(false)

  const [selectedProduct, setSelectedProduct] = useState<FeedProduct | null>(null)
  const [selectedSaleForReturn, setSelectedSaleForReturn] = useState<CustomerFeedSale | null>(null)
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

  // Restock form (with explicit unit purchase cost for WAC)
  const [restockQty, setRestockQty] = useState('')
  const [restockUnitCost, setRestockUnitCost] = useState('')
  const [restockSupplierId, setRestockSupplierId] = useState('')
  const [restockReason, setRestockReason] = useState('')
  const [restockCenterId, setRestockCenterId] = useState('')

  // Sale form
  const [saleCustId, setSaleCustId] = useState('')
  const [saleProdId, setSaleProdId] = useState('')
  const [saleQty, setSaleQty] = useState('1')
  const [salePaymentMode, setSalePaymentMode] = useState<'LEDGER_DEBIT' | 'CASH' | 'ONLINE'>('LEDGER_DEBIT')
  const [salePaymentRef, setSalePaymentRef] = useState('')
  const [saleCenterId, setSaleCenterId] = useState('')
  const [saleNotes, setSaleNotes] = useState('')
  const [saleIdempotencyKey, setSaleIdempotencyKey] = useState<string>(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `FS-${crypto.randomUUID()}`
      : `FS-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  )

  // Supplier Purchase form
  const [purSupplierId, setPurSupplierId] = useState('')
  const [purCenterId, setPurCenterId] = useState('')
  const [purInvoiceNo, setPurInvoiceNo] = useState('')
  const [purDate, setPurDate] = useState(() => new Date().toISOString().split('T')[0])
  const [purProdId, setPurProdId] = useState('')
  const [purQty, setPurQty] = useState('10')
  const [purUnitCost, setPurUnitCost] = useState('')
  const [purTaxPct, setPurTaxPct] = useState('0')
  const [purDiscount, setPurDiscount] = useState('0')
  const [purPaidAmt, setPurPaidAmt] = useState('0')
  const [purPayMode, setPurPayMode] = useState('CASH')

  // New Supplier form
  const [supName, setSupName] = useState('')
  const [supPhone, setSupPhone] = useState('')
  const [supCode, setSupCode] = useState('')
  const [supGst, setSupGst] = useState('')

  // Supplier Payment form
  const [paySupTarget, setPaySupTarget] = useState<FeedSupplier | null>(null)
  const [payPurchaseId, setPayPurchaseId] = useState<string | undefined>(undefined)
  const [payAmount, setPayAmount] = useState('')
  const [payMode, setPayMode] = useState('CASH')
  const [payRef, setPayRef] = useState('')

  // Customer Feed Repayment form
  const [repCustId, setRepCustId] = useState('')
  const [repAmount, setRepAmount] = useState('')
  const [repChannel, setRepChannel] = useState<'CASH' | 'ONLINE' | 'BANK'>('CASH')
  const [repRef, setRepRef] = useState('')

  // Feed Return form
  const [retQty, setRetQty] = useState('1')
  const [retCondition, setRetCondition] = useState<'SALEABLE' | 'DAMAGED'>('SALEABLE')
  const [retRefundMode, setRetRefundMode] = useState<'LEDGER_CREDIT' | 'CASH_REFUND' | 'ONLINE_REFUND'>('LEDGER_CREDIT')
  const [retReason, setRetReason] = useState('Customer feed return')

  // Feed Cash/Bank Entry form
  const [cashEntryType, setCashEntryType] = useState<'OPENING_FLOAT' | 'EXPENSE' | 'BANK_DEPOSIT'>('OPENING_FLOAT')
  const [cashEntryChannel, setCashEntryChannel] = useState<'CASH' | 'ONLINE' | 'BANK'>('CASH')
  const [cashEntryAmt, setCashEntryAmt] = useState('')
  const [cashEntryDesc, setCashEntryDesc] = useState('')

  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)

  const filterKey = useMemo(
    () => ({
      centerId: filterCenterId,
      fromDate: filterFromDate || undefined,
      toDate: filterToDate || undefined,
      paymentMode: filterPaymentMode,
      search: filterSearch.trim() || undefined,
    }),
    [filterCenterId, filterFromDate, filterToDate, filterPaymentMode, filterSearch]
  )

  const { data: products = [], isLoading: loadingProducts, refetch: refetchProducts } = useQuery({
    queryKey: ['feedProducts', dairyId, filterCenterId],
    queryFn: () => api.feed.getProducts(filterCenterId !== 'ALL' ? filterCenterId : undefined),
    enabled: Boolean(dairyId),
  })

  const { data: categories = [] } = useQuery({
    queryKey: ['feedCategories', dairyId],
    queryFn: () => api.feed.getCategories(),
    enabled: Boolean(dairyId),
  })

  const { data: movements = [], isLoading: loadingMovements } = useQuery({
    queryKey: ['feedMovements', dairyId, filterKey],
    queryFn: () => api.feed.getMovements(filterKey),
    enabled: Boolean(dairyId),
  })

  const { data: sales = [], isLoading: loadingSales } = useQuery({
    queryKey: ['customerFeedSales', dairyId, filterKey],
    queryFn: () => api.feed.getSales(filterKey),
    enabled: Boolean(dairyId),
  })

  const { data: suppliers = [] } = useQuery({
    queryKey: ['feedSuppliers', dairyId],
    queryFn: () => (api.feed.getSuppliers ? api.feed.getSuppliers() : []),
    enabled: Boolean(dairyId),
  })

  const { data: purchases = [] } = useQuery({
    queryKey: ['feedPurchases', dairyId, filterKey],
    queryFn: () => (api.feed.getPurchases ? api.feed.getPurchases(filterKey) : []),
    enabled: Boolean(dairyId),
  })

  const { data: returns = [] } = useQuery({
    queryKey: ['feedReturns', dairyId],
    queryFn: () => (api.feed.getReturns ? api.feed.getReturns() : []),
    enabled: Boolean(dairyId),
  })

  const { data: customerOutstanding = [] } = useQuery({
    queryKey: ['feedCustomerOutstanding', dairyId],
    queryFn: () => (api.feed.getCustomerOutstanding ? api.feed.getCustomerOutstanding() : []),
    enabled: Boolean(dairyId),
  })

  const { data: cashLedger = { balances: { cashInHand: 0, onlineBank: 0, netBalance: 0, totalInflow: 0, totalOutflow: 0 }, entries: [] } } = useQuery({
    queryKey: ['feedCashLedger', dairyId, filterKey],
    queryFn: () =>
      api.feed.getCashLedger
        ? api.feed.getCashLedger({
            centerId: filterCenterId,
            fromDate: filterFromDate || undefined,
            toDate: filterToDate || undefined,
          })
        : { balances: { cashInHand: 0, onlineBank: 0, netBalance: 0, totalInflow: 0, totalOutflow: 0 }, entries: [] },
    enabled: Boolean(dairyId),
  })

  const { data: financialSummary } = useQuery({
    queryKey: ['feedFinancialSummary', dairyId, filterKey],
    queryFn: () =>
      api.feed.getFinancialSummary
        ? api.feed.getFinancialSummary({
            centerId: filterCenterId,
            fromDate: filterFromDate || undefined,
            toDate: filterToDate || undefined,
          })
        : null,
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
    setSaleIdempotencyKey(
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `FS-${crypto.randomUUID()}`
        : `FS-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    )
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
        message: `Added feed product "${createdProd.name}" (${createdProd.sku}) to ${user?.dairyName || 'your dairy'} inventory (${createdProd.availableStock} ${createdProd.unit} in stock).`,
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
    mutationFn: ({
      prodId,
      qty,
      unitCost,
      supplierId,
      reason,
      centerId,
    }: {
      prodId: string
      qty: number
      unitCost?: number
      supplierId?: string
      reason: string
      centerId?: string
    }) =>
      api.feed.addStock(
        prodId,
        qty,
        reason,
        user?.fullName || 'Dairy Admin',
        centerId,
        unitCost,
        supplierId,
        reason
      ),
    onSuccess: (updatedProd) => {
      queryClient.invalidateQueries({ queryKey: ['feedProducts'] })
      queryClient.invalidateQueries({ queryKey: ['feedMovements'] })
      queryClient.invalidateQueries({ queryKey: ['feedFinancialSummary'] })
      queryClient.invalidateQueries({ queryKey: ['dashboardSummary'] })
      queryClient.invalidateQueries({ queryKey: ['feedLocalSyncMeta'] })
      setShowRestockModal(false)
      setRestockQty('')
      setRestockUnitCost('')
      setRestockReason('')
      setNotice({
        type: 'success',
        message: `Restocked ${updatedProd.name}. Available quantity updated to ${updatedProd.availableStock} ${updatedProd.unit} (WAC: ₹${Number(updatedProd.weightedAvgCost ?? updatedProd.purchaseRate ?? 0).toFixed(2)}).`,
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
      queryClient.invalidateQueries({ queryKey: ['feedFinancialSummary'] })
      queryClient.invalidateQueries({ queryKey: ['feedCashLedger'] })
      queryClient.invalidateQueries({ queryKey: ['feedCustomerOutstanding'] })
      queryClient.invalidateQueries({ queryKey: ['ledgerEntries'] })
      queryClient.invalidateQueries({ queryKey: ['customerLedger'] })
      queryClient.invalidateQueries({ queryKey: ['customers'] })
      queryClient.invalidateQueries({ queryKey: ['dashboardSummary'] })
      queryClient.invalidateQueries({ queryKey: ['feedLocalSyncMeta'] })
      setShowSaleModal(false)
      setSaleNotes('')
      setSalePaymentRef('')
      setSaleQty('1')
      setSaleIdempotencyKey(
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `FS-${crypto.randomUUID()}`
          : `FS-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      )
      const settlementText =
        newSale.paymentMode === 'LEDGER_DEBIT' || newSale.paymentMode === 'CREDIT'
          ? `₹${newSale.totalAmount.toFixed(2)} debited from farmer account ledger.`
          : `₹${newSale.totalAmount.toFixed(2)} credited to separate Feed Cash/Bank Treasury (${newSale.paymentMode}).`
      setNotice({
        type: 'success',
        message: `Feed sale ${newSale.saleId} recorded for ${newSale.customerName}. Stock deducted and ${settlementText}`,
      })
    },
    onError: (err: any) => {
      setFormError(err.message || 'Failed to record feed sale')
    },
  })

  const invalidateAllFeed = () => {
    queryClient.invalidateQueries({ queryKey: ['feedProducts'] })
    queryClient.invalidateQueries({ queryKey: ['feedMovements'] })
    queryClient.invalidateQueries({ queryKey: ['customerFeedSales'] })
    queryClient.invalidateQueries({ queryKey: ['feedPurchases'] })
    queryClient.invalidateQueries({ queryKey: ['feedSuppliers'] })
    queryClient.invalidateQueries({ queryKey: ['feedCashLedger'] })
    queryClient.invalidateQueries({ queryKey: ['feedFinancialSummary'] })
    queryClient.invalidateQueries({ queryKey: ['feedCustomerOutstanding'] })
    queryClient.invalidateQueries({ queryKey: ['feedReturns'] })
    queryClient.invalidateQueries({ queryKey: ['ledgerEntries'] })
    queryClient.invalidateQueries({ queryKey: ['customers'] })
  }

  const createSupplierMutation = useMutation({
    mutationFn: (payload: Parameters<typeof api.feed.createSupplier>[0]) => api.feed.createSupplier(payload),
    onSuccess: (created) => {
      invalidateAllFeed()
      setShowSupplierModal(false)
      setSupName('')
      setSupPhone('')
      setSupCode('')
      setSupGst('')
      setNotice({ type: 'success', message: `Registered supplier "${created.name}".` })
    },
    onError: (err: any) => setFormError(err.message || 'Failed to create supplier'),
  })

  const createPurchaseMutation = useMutation({
    mutationFn: (payload: Parameters<typeof api.feed.createPurchase>[0]) => api.feed.createPurchase(payload),
    onSuccess: (res) => {
      invalidateAllFeed()
      setShowPurchaseModal(false)
      setPurInvoiceNo('')
      setNotice({
        type: 'success',
        message: `Procurement invoice recorded (Total ₹${Number(res.totalAmount || 0).toFixed(2)}, Paid ₹${Number(res.paidAmount || 0).toFixed(2)}, Payable ₹${Number(res.payableAmount || 0).toFixed(2)}). WAC updated.`,
      })
    },
    onError: (err: any) => setFormError(err.message || 'Failed to record feed purchase'),
  })

  const supplierPayMutation = useMutation({
    mutationFn: (payload: Parameters<typeof api.feed.recordSupplierPayment>[0]) => api.feed.recordSupplierPayment(payload),
    onSuccess: (res) => {
      invalidateAllFeed()
      setShowSupplierPayModal(false)
      setPayAmount('')
      setPayRef('')
      setNotice({ type: 'success', message: `Recorded supplier payment ₹${Number(res.amount || 0).toFixed(2)} from Feed Treasury.` })
    },
    onError: (err: any) => setFormError(err.message || 'Failed to record supplier payment'),
  })

  const repaymentMutation = useMutation({
    mutationFn: (payload: Parameters<typeof api.feed.recordRepayment>[0]) => api.feed.recordRepayment(payload),
    onSuccess: (res) => {
      invalidateAllFeed()
      setShowRepaymentModal(false)
      setRepAmount('')
      setRepRef('')
      setNotice({ type: 'success', message: `Recorded direct feed repayment ₹${Number(res.amount || 0).toFixed(2)}.` })
    },
    onError: (err: any) => setFormError(err.message || 'Failed to record repayment'),
  })

  const returnMutation = useMutation({
    mutationFn: (payload: Parameters<typeof api.feed.processReturn>[0]) => api.feed.processReturn(payload),
    onSuccess: (res) => {
      invalidateAllFeed()
      setShowReturnModal(false)
      setNotice({
        type: 'success',
        message: `Feed return processed (${res.returnQuantity} units, ₹${Number(res.creditAmount || 0).toFixed(2)} via ${res.refundMode}).`,
      })
    },
    onError: (err: any) => setFormError(err.message || 'Failed to process feed return'),
  })

  const cashEntryMutation = useMutation({
    mutationFn: (payload: Parameters<typeof api.feed.recordCashEntry>[0]) => api.feed.recordCashEntry(payload),
    onSuccess: () => {
      invalidateAllFeed()
      setShowCashEntryModal(false)
      setCashEntryAmt('')
      setCashEntryDesc('')
      setNotice({ type: 'success', message: 'Recorded entry in separate Feed Cash & Bank Treasury.' })
    },
    onError: (err: any) => setFormError(err.message || 'Failed to post treasury entry'),
  })

  const tabs = [
    { id: 'products', label: 'Feed Products & Stock', badge: products.length },
    { id: 'purchases', label: 'Purchases & Invoices', badge: purchases.length },
    { id: 'suppliers', label: 'Suppliers & Payables', badge: suppliers.length },
    { id: 'sales', label: 'Customer Feed Sales', badge: sales.length },
    { id: 'repayments', label: 'Customer Dues & Repay', badge: customerOutstanding.length },
    { id: 'cashLedger', label: 'Feed Cash & Bank', badge: cashLedger.entries.length },
    { id: 'returns', label: 'Returns & Reversals', badge: returns.length },
    { id: 'movements', label: 'Inventory Movements', badge: movements.length },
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
      header: 'WAC Cost / Selling Rate',
      render: (r) => (
        <div className="text-xs space-y-0.5">
          {r.costBasisKnown === false ? (
            <ClayBadge variant="warning" className="text-[10px]">Cost Unknown</ClayBadge>
          ) : (
            <p className="font-semibold text-[#817A75]">
              WAC: ₹{Number(r.weightedAvgCost ?? r.purchaseRate ?? 0).toFixed(2)}
            </p>
          )}
          <p className="font-black text-[#FF6A00]">Sell: ₹{Number(r.sellingRate || 0).toFixed(2)}</p>
          {r.stockValueAtCost !== null && r.stockValueAtCost !== undefined && (
            <p className="text-[10px] text-[#817A75]">Val: ₹{Number(r.stockValueAtCost).toFixed(2)}</p>
          )}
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
              setRestockUnitCost(
                r.costBasisKnown !== false && Number(r.weightedAvgCost || r.purchaseRate || 0) > 0
                  ? String(Number(r.weightedAvgCost || r.purchaseRate))
                  : ''
              )
              setRestockSupplierId(suppliers[0]?.id || '')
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
      header: 'Revenue / COGS / Profit',
      render: (r) => (
        <div className="text-xs">
          <span className="font-black text-[#FF6A00]">₹{Number(r.totalAmount || 0).toFixed(2)}</span>
          <p className="text-[10px] text-[#817A75]">
            COGS: ₹{Number(r.totalCogs || 0).toFixed(2)} • Profit:{' '}
            <span className={Number(r.grossProfit || 0) >= 0 ? 'text-emerald-700 font-bold' : 'text-red-700 font-bold'}>
              ₹{Number(r.grossProfit || 0).toFixed(2)}
            </span>
          </p>
        </div>
      ),
    },
    {
      key: 'paymentMode',
      header: 'Payment / Status',
      render: (r) => (
        <div className="flex flex-col items-start gap-1">
          <ClayBadge variant={r.paymentMode === 'LEDGER_DEBIT' || r.paymentMode === 'CREDIT' ? 'approved' : 'neutral'}>
            {r.paymentMode}
          </ClayBadge>
          {r.status && r.status !== 'COMPLETED' && (
            <span className="text-[10px] font-bold text-amber-800">{r.status}</span>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (r) =>
        (r.returnableQuantity ?? r.quantity) > 0 ? (
          <ClayButton
            variant="ghost"
            size="sm"
            onClick={() => {
              setSelectedSaleForReturn(r)
              setRetQty('1')
              setRetCondition('SALEABLE')
              setRetRefundMode(
                r.paymentMode === 'LEDGER_DEBIT' || r.paymentMode === 'CREDIT'
                  ? 'LEDGER_CREDIT'
                  : r.paymentMode === 'ONLINE'
                  ? 'ONLINE_REFUND'
                  : 'CASH_REFUND'
              )
              setRetReason('Customer feed return')
              setFormError('')
              setShowReturnModal(true)
            }}
            leftIcon={<RotateCcw size={12} />}
          >
            Return
          </ClayButton>
        ) : (
          <span className="text-[10px] text-[#817A75]">Fully Returned</span>
        ),
    },
  ]

  const parsedSaleQty = Math.max(0, parseInt(saleQty, 10) || 0)
  const estimatedSaleTotal = selectedSaleProduct ? selectedSaleProduct.sellingRate * parsedSaleQty : 0
  const hasInsufficientStock = Boolean(
    selectedSaleProduct && parsedSaleQty > 0 && selectedSaleProduct.availableStock < parsedSaleQty
  )

  const handleExportCsv = () => {
    const rows = [
      ['Invoice', 'Date', 'FarmerCode', 'FarmerName', 'Product', 'Qty', 'Unit', 'PaymentMode', 'Revenue', 'COGS', 'GrossProfit', 'Status'],
      ...sales.map((s) => [
        s.saleId,
        s.purchaseDate,
        s.customerCode,
        s.customerName,
        s.productName,
        String(s.quantity),
        s.unit,
        s.paymentMode,
        Number(s.totalAmount || 0).toFixed(2),
        Number(s.totalCogs || 0).toFixed(2),
        Number(s.grossProfit || 0).toFixed(2),
        s.status || 'COMPLETED',
      ]),
    ]
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `dfarm-feed-sales-${new Date().toISOString().split('T')[0]}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <FeedBagVisual size={28} />
            <h1 className="text-2xl font-black text-[#211B18] tracking-tight">
              Feed Inventory, Procurement & Financial Accounting
            </h1>
          </div>
          <p className="text-xs text-[#817A75] mt-1 font-medium">
            Track real WAC stock valuation, procurement payables, COGS &amp; gross profit, and a separate Feed Cash/Bank Treasury for {user?.dairyName || 'your dairy'}.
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
            variant="ghost"
            size="sm"
            onClick={handleExportCsv}
            leftIcon={<Download size={14} />}
          >
            Export CSV
          </ClayButton>
          <ClayButton
            variant="secondary"
            size="sm"
            onClick={() => {
              setFormError('')
              setPurSupplierId(suppliers[0]?.id || '')
              setPurProdId(products[0]?.id || '')
              setPurCenterId(centers[0]?.id || '')
              setShowPurchaseModal(true)
            }}
            leftIcon={<PlusCircle size={15} />}
          >
            Purchase Stock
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

      {/* Feed Financial Accounting Summary Strip */}
      {financialSummary && typeof financialSummary === 'object' && !Array.isArray(financialSummary) && (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 text-xs">
          <ClayCard className="!p-3">
            <span className="text-[10px] font-bold uppercase text-[#817A75] block">Stock Valuation (WAC)</span>
            <span className="text-base font-black text-[#211B18]">
              ₹{Number(financialSummary.totalInventoryValueAtCost ?? 0).toFixed(2)}
            </span>
            <span className="text-[10px] text-[#817A75] block">
              Retail: ₹{Number(financialSummary.totalInventoryRetailValue ?? 0).toFixed(2)}
              {Number(financialSummary.unknownCostProductsCount ?? 0) > 0 ? ` • ${Number(financialSummary.unknownCostProductsCount)} unknown cost` : ''}
            </span>
          </ClayCard>
          <ClayCard className="!p-3">
            <span className="text-[10px] font-bold uppercase text-[#817A75] block">Net Sales Revenue</span>
            <span className="text-base font-black text-[#FF6A00]">
              ₹{Number(financialSummary.netSalesRevenue ?? 0).toFixed(2)}
            </span>
            <span className="text-[10px] text-[#817A75] block">
              Cash ₹{Number(financialSummary.cashSalesRevenue ?? 0).toFixed(0)} • UPI ₹{Number(financialSummary.onlineSalesRevenue ?? 0).toFixed(0)} • Credit ₹{Number(financialSummary.ledgerDebitSalesRevenue ?? 0).toFixed(0)}
            </span>
          </ClayCard>
          <ClayCard className="!p-3">
            <span className="text-[10px] font-bold uppercase text-[#817A75] block">Realized COGS &amp; Profit</span>
            <span className={`text-base font-black ${Number(financialSummary.grossProfit ?? 0) >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
              ₹{Number(financialSummary.grossProfit ?? 0).toFixed(2)}
            </span>
            <span className="text-[10px] text-[#817A75] block">
              COGS: ₹{Number(financialSummary.totalCogs ?? 0).toFixed(2)} ({Number(financialSummary.grossMarginPercent ?? 0).toFixed(1)}%)
            </span>
          </ClayCard>
          <ClayCard className="!p-3">
            <span className="text-[10px] font-bold uppercase text-[#817A75] block">Customer Feed Dues</span>
            <span className="text-base font-black text-amber-800">
              ₹{Number(financialSummary.customerFeedOutstandingNet ?? 0).toFixed(2)}
            </span>
            <span className="text-[10px] text-[#817A75] block">Direct Repay/Ret: ₹{Number(financialSummary.customerFeedCreditsDirect ?? 0).toFixed(0)}</span>
          </ClayCard>
          <ClayCard className="!p-3">
            <span className="text-[10px] font-bold uppercase text-[#817A75] block">Supplier Payables</span>
            <span className="text-base font-black text-red-700">
              ₹{Number(financialSummary.supplierPayableOutstanding ?? 0).toFixed(2)}
            </span>
            <span className="text-[10px] text-[#817A75] block">Purchases: ₹{Number(financialSummary.totalPurchasesAmount ?? 0).toFixed(0)}</span>
          </ClayCard>
          <ClayCard className="!p-3">
            <span className="text-[10px] font-bold uppercase text-[#817A75] block">Feed Treasury Balance</span>
            <span className="text-base font-black text-emerald-700">
              ₹{Number(financialSummary.feedTreasuryNetBalance ?? 0).toFixed(2)}
            </span>
            <span className="text-[10px] text-[#817A75] block">Isolated from Milk Payouts</span>
          </ClayCard>
        </div>
      )}

      {/* Search, Center, Mode & Date Range Filter Strip */}
      <ClayCard className="!p-3 flex flex-wrap items-center gap-2.5 text-xs">
        <input
          type="text"
          aria-label="Search feed records"
          placeholder="Search product, farmer, invoice..."
          className="clay-input text-xs py-1.5 px-3 w-full sm:w-56"
          value={filterSearch}
          onChange={(e) => setFilterSearch(e.target.value)}
        />
        {centers.length > 1 && (
          <select
            aria-label="Center filter"
            className="clay-input text-xs py-1.5 px-2.5"
            value={filterCenterId}
            onChange={(e) => setFilterCenterId(e.target.value)}
          >
            <option value="ALL">All Centers</option>
            {centers.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        )}
        <select
          aria-label="Payment mode filter"
          className="clay-input text-xs py-1.5 px-2.5"
          value={filterPaymentMode}
          onChange={(e) => setFilterPaymentMode(e.target.value)}
        >
          <option value="ALL">All Payment Modes</option>
          <option value="LEDGER_DEBIT">Ledger Debit</option>
          <option value="CASH">Cash</option>
          <option value="ONLINE">Online / UPI</option>
        </select>
        <input
          type="date"
          aria-label="From date"
          className="clay-input text-xs py-1.5 px-2"
          value={filterFromDate}
          onChange={(e) => setFilterFromDate(e.target.value)}
        />
        <span className="text-[#817A75]">to</span>
        <input
          type="date"
          aria-label="To date"
          className="clay-input text-xs py-1.5 px-2"
          value={filterToDate}
          onChange={(e) => setFilterToDate(e.target.value)}
        />
        {(filterSearch || filterCenterId !== 'ALL' || filterPaymentMode !== 'ALL' || filterFromDate || filterToDate) && (
          <button
            onClick={() => {
              setFilterSearch('')
              setFilterCenterId('ALL')
              setFilterPaymentMode('ALL')
              setFilterFromDate('')
              setFilterToDate('')
            }}
            className="font-bold text-[#FF6A00] hover:underline cursor-pointer ml-auto"
          >
            Reset Filters
          </button>
        )}
      </ClayCard>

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

      {/* Synchronized Tenant PostgreSQL Authoritative Catalog Rule */}
      <div className="p-4 bg-white rounded-xl border border-[#F1E7E0] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs text-xs text-[#817A75] leading-relaxed">
        <div className="flex items-start gap-3">
          <Shield size={18} className="text-[#FF6A00] shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-[#211B18]">Inventory & Ledger Synchronization ({user?.dairyCode || 'DAIRY'}): </span>
            Feed products and stock are strictly isolated to your dairy&apos;s server-authoritative tenant database and fail closed when offline. Recording a sale with &quot;LEDGER_DEBIT&quot; atomically reduces physical stock and debits the
            farmer&apos;s account ledger.
          </div>
        </div>
        <div className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF5EE] border border-[#F1E7E0] text-[11px] font-bold text-[#211B18]">
          <Database size={12} className="text-[#FF6A00]" />
          <span>
            Server Catalog: {products.length} items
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

      {/* Accounting Tabs (Purchases, Suppliers, Customer Repayments, Separate Feed Cash/Bank, Returns) */}
      <FeedAccountingTabs
        activeTab={activeTab}
        purchases={purchases}
        suppliers={suppliers}
        cashLedger={cashLedger}
        customerOutstanding={customerOutstanding}
        returns={returns}
        onOpenNewPurchase={() => {
          setFormError('')
          setPurSupplierId(suppliers[0]?.id || '')
          setPurProdId(products[0]?.id || '')
          setPurCenterId(centers[0]?.id || '')
          setShowPurchaseModal(true)
        }}
        onOpenNewSupplier={() => {
          setFormError('')
          setShowSupplierModal(true)
        }}
        onOpenSupplierPayment={(sup, purchaseId, suggestedAmt) => {
          setFormError('')
          setPaySupTarget(sup)
          setPayPurchaseId(purchaseId)
          setPayAmount(suggestedAmt ? String(suggestedAmt) : String(sup.outstandingBalance))
          setShowSupplierPayModal(true)
        }}
        onOpenCustomerRepayment={(row?: CustomerFeedOutstandingRow) => {
          setFormError('')
          setRepCustId(row?.customerId || activeCustomers[0]?.id || '')
          setRepAmount(row && row.netFeedExposure > 0 ? String(row.netFeedExposure) : '')
          setShowRepaymentModal(true)
        }}
        onOpenCashEntryModal={() => {
          setFormError('')
          setShowCashEntryModal(true)
        }}
      />

      {/* Add Feed Product Modal */}
      <ClayModal
        isOpen={showAddProductModal}
        onClose={() => {
          setShowAddProductModal(false)
          setReopenSaleAfterAdd(false)
        }}
        title="Add Feed Product"
        subtitle={`Create product in ${user?.dairyName || 'associated dairy'} authoritative catalog`}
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
              placeholder="Optional (blank = cost unknown)"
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
              const qtyNum = parseFloat(restockQty)
              if (isNaN(qtyNum) || qtyNum <= 0) {
                setFormError('Please enter a valid positive quantity')
                return
              }
              const unitCostNum = parseFloat(restockUnitCost)
              if (isNaN(unitCostNum) || unitCostNum <= 0) {
                setFormError('Explicit positive unit purchase cost (₹) is required for accurate WAC valuation')
                return
              }
              if (!restockReason || restockReason.trim().length < 3) {
                setFormError('Purchase reference or reason is required')
                return
              }
              setFormError('')
              restockMutation.mutate({
                prodId: selectedProduct.id,
                qty: qtyNum,
                unitCost: unitCostNum,
                supplierId: restockSupplierId || undefined,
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <ClayInput
                label={`Quantity to Add (${selectedProduct.unit})`}
                type="number"
                min="0.01"
                step="0.01"
                value={restockQty}
                onChange={(e) => setRestockQty(e.target.value)}
                required
              />

              <ClayInput
                label="Unit Purchase Cost (₹)"
                type="number"
                min="0.01"
                step="0.01"
                placeholder="Actual cost per unit"
                value={restockUnitCost}
                onChange={(e) => setRestockUnitCost(e.target.value)}
                required
              />
            </div>

            {suppliers.length > 0 && (
              <ClaySelect
                label="Supplier (Optional)"
                placeholder="-- Select Supplier --"
                options={suppliers.map((s) => ({ label: `${s.name} (${s.supplierCode})`, value: s.id }))}
                value={restockSupplierId}
                onChange={(e) => setRestockSupplierId(e.target.value)}
              />
            )}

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
              paymentReference: salePaymentMode !== 'LEDGER_DEBIT' ? salePaymentRef.trim() || undefined : undefined,
              notes: saleNotes.trim() || undefined,
              idempotencyKey: saleIdempotencyKey,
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

          {salePaymentMode !== 'LEDGER_DEBIT' && (
            <ClayInput
              label="Payment Reference / UTR (Optional)"
              placeholder="e.g. UPI Ref / Cash Receipt #"
              value={salePaymentRef}
              onChange={(e) => setSalePaymentRef(e.target.value)}
            />
          )}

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
              {salePaymentMode === 'LEDGER_DEBIT'
                ? 'Confirm Sale & Post Debit'
                : `Confirm ${salePaymentMode} Sale`}
            </ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* New Supplier Purchase Modal */}
      <ClayModal
        isOpen={showPurchaseModal}
        onClose={() => setShowPurchaseModal(false)}
        title="Record Supplier Procurement Invoice"
        subtitle="Receives stock into center, updates WAC, supplier payable, and Feed Cash Treasury"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!purSupplierId || !purProdId || !purInvoiceNo.trim()) {
              setFormError('Supplier, product, and invoice number are required.')
              return
            }
            const qty = parseFloat(purQty)
            const cost = parseFloat(purUnitCost)
            if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(cost) || cost < 0) {
              setFormError('Positive quantity and non-negative unit cost are required.')
              return
            }
            setFormError('')
            createPurchaseMutation.mutate({
              supplierId: purSupplierId,
              centerId: purCenterId || centers[0]?.id,
              supplierInvoiceNumber: purInvoiceNo.trim(),
              purchaseDate: purDate,
              discountAmount: parseFloat(purDiscount || '0') || 0,
              paidAmount: parseFloat(purPaidAmt || '0') || 0,
              paymentMode: purPayMode,
              receiveImmediately: true,
              items: [{ productId: purProdId, quantity: qty, unitCost: cost, taxRatePercent: parseFloat(purTaxPct || '0') || 0 }],
            })
          }}
          className="space-y-3 text-left"
        >
          {formError && <ClayAlert type="danger" message={formError} />}
          <ClaySelect
            label="Supplier"
            placeholder="-- Select Supplier --"
            options={suppliers.map((s) => ({ label: `${s.name} (${s.supplierCode})`, value: s.id }))}
            value={purSupplierId}
            onChange={(e) => setPurSupplierId(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <ClayInput label="Supplier Invoice No." value={purInvoiceNo} onChange={(e) => setPurInvoiceNo(e.target.value)} required />
            <ClayInput label="Purchase Date" type="date" value={purDate} onChange={(e) => setPurDate(e.target.value)} required />
          </div>
          <ClaySelect
            label="Feed Product"
            options={products.map((p) => ({ label: `${p.name} (${p.unit})`, value: p.id }))}
            value={purProdId}
            onChange={(e) => setPurProdId(e.target.value)}
            required
          />
          <div className="grid grid-cols-3 gap-3">
            <ClayInput label="Qty" type="number" min="0.01" step="0.01" value={purQty} onChange={(e) => setPurQty(e.target.value)} required />
            <ClayInput label="Unit Cost (₹)" type="number" min="0" step="0.01" value={purUnitCost} onChange={(e) => setPurUnitCost(e.target.value)} required />
            <ClayInput label="Tax (%)" type="number" min="0" step="0.01" value={purTaxPct} onChange={(e) => setPurTaxPct(e.target.value)} />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <ClayInput label="Discount (₹)" type="number" min="0" step="0.01" value={purDiscount} onChange={(e) => setPurDiscount(e.target.value)} />
            <ClayInput label="Paid Now (₹)" type="number" min="0" step="0.01" value={purPaidAmt} onChange={(e) => setPurPaidAmt(e.target.value)} />
            <ClaySelect
              label="Pay Channel"
              options={[
                { label: 'Cash', value: 'CASH' },
                { label: 'Online / UPI', value: 'ONLINE' },
                { label: 'Bank Transfer', value: 'BANK_TRANSFER' },
              ]}
              value={purPayMode}
              onChange={(e) => setPurPayMode(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton type="button" variant="ghost" onClick={() => setShowPurchaseModal(false)}>Cancel</ClayButton>
            <ClayButton type="submit" variant="primary" isLoading={createPurchaseMutation.isPending}>
              Receive &amp; Post Purchase
            </ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Add Supplier Modal */}
      <ClayModal isOpen={showSupplierModal} onClose={() => setShowSupplierModal(false)} title="Add Feed Supplier">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            setFormError('')
            createSupplierMutation.mutate({
              name: supName.trim(),
              phoneNumber: supPhone.trim(),
              supplierCode: supCode.trim() || undefined,
              gstNumber: supGst.trim() || undefined,
            })
          }}
          className="space-y-3 text-left"
        >
          {formError && <ClayAlert type="danger" message={formError} />}
          <ClayInput label="Supplier Name" value={supName} onChange={(e) => setSupName(e.target.value)} required />
          <ClayInput label="Phone Number" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} required />
          <div className="grid grid-cols-2 gap-3">
            <ClayInput label="Code (Optional)" value={supCode} onChange={(e) => setSupCode(e.target.value)} />
            <ClayInput label="GSTIN (Optional)" value={supGst} onChange={(e) => setSupGst(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton type="button" variant="ghost" onClick={() => setShowSupplierModal(false)}>Cancel</ClayButton>
            <ClayButton type="submit" variant="primary" isLoading={createSupplierMutation.isPending}>Save Supplier</ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Supplier Payment Modal */}
      {paySupTarget && (
        <ClayModal
          isOpen={showSupplierPayModal}
          onClose={() => setShowSupplierPayModal(false)}
          title={`Pay Supplier: ${paySupTarget.name}`}
          subtitle={`Outstanding Balance: ₹${paySupTarget.outstandingBalance.toFixed(2)}`}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setFormError('')
              supplierPayMutation.mutate({
                supplierId: paySupTarget.id,
                purchaseId: payPurchaseId,
                amount: parseFloat(payAmount),
                paymentMode: payMode,
                paymentReference: payRef.trim() || undefined,
              })
            }}
            className="space-y-3 text-left"
          >
            {formError && <ClayAlert type="danger" message={formError} />}
            <ClayInput label="Payment Amount (₹)" type="number" min="0.01" step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} required />
            <ClaySelect
              label="Payment Mode"
              options={[
                { label: 'Cash', value: 'CASH' },
                { label: 'Online / UPI', value: 'ONLINE' },
                { label: 'Bank Transfer', value: 'BANK_TRANSFER' },
              ]}
              value={payMode}
              onChange={(e) => setPayMode(e.target.value)}
            />
            <ClayInput label="Payment Reference (Optional)" value={payRef} onChange={(e) => setPayRef(e.target.value)} />
            <div className="flex justify-end gap-2 pt-2">
              <ClayButton type="button" variant="ghost" onClick={() => setShowSupplierPayModal(false)}>Cancel</ClayButton>
              <ClayButton type="submit" variant="primary" isLoading={supplierPayMutation.isPending}>Confirm Supplier Payment</ClayButton>
            </div>
          </form>
        </ClayModal>
      )}

      {/* Direct Customer Feed Repayment Modal */}
      <ClayModal
        isOpen={showRepaymentModal}
        onClose={() => setShowRepaymentModal(false)}
        title="Record Direct Customer Feed Repayment"
        subtitle="Credits farmer ledger & posts inflow to Feed Cash/Bank Treasury"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            setFormError('')
            repaymentMutation.mutate({
              customerId: repCustId,
              amount: parseFloat(repAmount),
              paymentChannel: repChannel,
              paymentReference: repRef.trim() || undefined,
            })
          }}
          className="space-y-3 text-left"
        >
          {formError && <ClayAlert type="danger" message={formError} />}
          <ClaySelect
            label="Farmer"
            options={activeCustomers.map((c) => ({ label: `${c.customerCode} — ${c.fullName}`, value: c.id }))}
            value={repCustId}
            onChange={(e) => setRepCustId(e.target.value)}
            required
          />
          <ClayInput label="Amount Repaid (₹)" type="number" min="0.01" step="0.01" value={repAmount} onChange={(e) => setRepAmount(e.target.value)} required />
          <ClaySelect
            label="Channel"
            options={[
              { label: 'Cash', value: 'CASH' },
              { label: 'Online / UPI', value: 'ONLINE' },
              { label: 'Bank', value: 'BANK' },
            ]}
            value={repChannel}
            onChange={(e) => setRepChannel(e.target.value as any)}
          />
          <ClayInput label="Reference (Optional)" value={repRef} onChange={(e) => setRepRef(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton type="button" variant="ghost" onClick={() => setShowRepaymentModal(false)}>Cancel</ClayButton>
            <ClayButton type="submit" variant="primary" isLoading={repaymentMutation.isPending}>Record Repayment</ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Process Feed Return Modal */}
      {selectedSaleForReturn && (
        <ClayModal
          isOpen={showReturnModal}
          onClose={() => setShowReturnModal(false)}
          title={`Process Return: ${selectedSaleForReturn.saleId}`}
          subtitle={`${selectedSaleForReturn.productName} • Returnable: ${selectedSaleForReturn.returnableQuantity ?? selectedSaleForReturn.quantity} ${selectedSaleForReturn.unit}`}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setFormError('')
              returnMutation.mutate({
                saleId: selectedSaleForReturn.id,
                returnQuantity: parseFloat(retQty),
                stockCondition: retCondition,
                refundMode: retRefundMode,
                reason: retReason.trim() || 'Customer return',
              })
            }}
            className="space-y-3 text-left"
          >
            {formError && <ClayAlert type="danger" message={formError} />}
            <ClayInput label="Return Quantity" type="number" min="0.01" step="0.01" value={retQty} onChange={(e) => setRetQty(e.target.value)} required />
            <ClaySelect
              label="Stock Condition"
              options={[
                { label: 'Saleable (Restore to Stock)', value: 'SALEABLE' },
                { label: 'Damaged (Write-off / Do Not Restock)', value: 'DAMAGED' },
              ]}
              value={retCondition}
              onChange={(e) => setRetCondition(e.target.value as any)}
            />
            <ClaySelect
              label="Refund Settlement"
              options={[
                { label: 'Credit Farmer Ledger', value: 'LEDGER_CREDIT' },
                { label: 'Cash Refund from Feed Treasury', value: 'CASH_REFUND' },
                { label: 'Online / UPI Refund from Feed Treasury', value: 'ONLINE_REFUND' },
              ]}
              value={retRefundMode}
              onChange={(e) => setRetRefundMode(e.target.value as any)}
            />
            <ClayInput label="Return Reason" value={retReason} onChange={(e) => setRetReason(e.target.value)} required />
            <div className="flex justify-end gap-2 pt-2">
              <ClayButton type="button" variant="ghost" onClick={() => setShowReturnModal(false)}>Cancel</ClayButton>
              <ClayButton type="submit" variant="primary" isLoading={returnMutation.isPending}>Confirm Return</ClayButton>
            </div>
          </form>
        </ClayModal>
      )}

      {/* Feed Cash / Bank Float or Expense Modal */}
      <ClayModal
        isOpen={showCashEntryModal}
        onClose={() => setShowCashEntryModal(false)}
        title="Feed Cash & Bank Treasury Entry"
        subtitle="Strictly separate from Farmer Milk Payout bank accounts"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            setFormError('')
            cashEntryMutation.mutate({
              entryType: cashEntryType,
              paymentChannel: cashEntryChannel,
              amount: parseFloat(cashEntryAmt),
              description: cashEntryDesc.trim(),
            })
          }}
          className="space-y-3 text-left"
        >
          {formError && <ClayAlert type="danger" message={formError} />}
          <ClaySelect
            label="Entry Type"
            options={[
              { label: 'Opening Cash Float (Inflow)', value: 'OPENING_FLOAT' },
              { label: 'Store Expense (Outflow)', value: 'EXPENSE' },
              { label: 'Bank Deposit / Withdrawal (Outflow)', value: 'BANK_DEPOSIT' },
            ]}
            value={cashEntryType}
            onChange={(e) => setCashEntryType(e.target.value as any)}
          />
          <ClaySelect
            label="Channel"
            options={[
              { label: 'Cash', value: 'CASH' },
              { label: 'Online / UPI', value: 'ONLINE' },
              { label: 'Bank', value: 'BANK' },
            ]}
            value={cashEntryChannel}
            onChange={(e) => setCashEntryChannel(e.target.value as any)}
          />
          <ClayInput label="Amount (₹)" type="number" min="0.01" step="0.01" value={cashEntryAmt} onChange={(e) => setCashEntryAmt(e.target.value)} required />
          <ClayInput label="Description" value={cashEntryDesc} onChange={(e) => setCashEntryDesc(e.target.value)} required />
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton type="button" variant="ghost" onClick={() => setShowCashEntryModal(false)}>Cancel</ClayButton>
            <ClayButton type="submit" variant="primary" isLoading={cashEntryMutation.isPending}>Post Treasury Entry</ClayButton>
          </div>
        </form>
      </ClayModal>
    </div>
  )
}
