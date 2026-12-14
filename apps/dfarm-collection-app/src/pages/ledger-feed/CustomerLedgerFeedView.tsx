import React, { useState, useEffect, useMemo, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/context/AuthContext'
import { useHardware } from '@/context/HardwareContext'
import { customersApi, ledgerApi, feedApi } from '@/api/client'
import { roundHalfUp } from '@/utils/rounding'
import type {
  CustomerIdentity,
  CustomerLedgerEntry,
  FeedProductOption,
  FeedSaleReceipt,
} from '@/types'
import { ClayCard, ClayBadge, ClayButton, ClayInput } from '@/components/ui'
import {
  Search,
  Wallet,
  Package,
  ShoppingBag,
  ArrowDownLeft,
  ArrowUpRight,
  AlertCircle,
  CheckCircle2,
  X,
  RefreshCw,
  WifiOff,
  UserCheck,
  Receipt,
} from 'lucide-react'

const LEDGER_ALLOWED_ROLES = new Set([
  'SUPER_ADMIN',
  'PRIMARY_DAIRY_ADMIN',
  'DAIRY_ADMIN',
  'DAIRY_OWNER',
  'CENTER_MANAGER',
  'COLLECTION_MANAGER',
  'COLLECTION_OPERATOR',
  'ACCOUNTANT',
])

const FEED_SALE_ALLOWED_ROLES = new Set([
  'SUPER_ADMIN',
  'PRIMARY_DAIRY_ADMIN',
  'DAIRY_ADMIN',
  'DAIRY_OWNER',
  'CENTER_MANAGER',
  'COLLECTION_MANAGER',
  'COLLECTION_OPERATOR',
  'INVENTORY_MANAGER',
])

function newFeedIdempotencyKey(): string {
  return `FEED-COL-${crypto.randomUUID()}`
}

function formatInr(amount: number | null | undefined): string {
  const num = Number(amount || 0)
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export const CustomerLedgerFeedView: React.FC = () => {
  const { operator } = useAuth()
  const {
    customersList,
    manualCustomer,
    activeAttempt,
    faceState,
    rfidState,
    isNetworkOnline,
    syncCustomerBalanceLocal,
  } = useHardware()
  const queryClient = useQueryClient()

  const roleUpper = String(operator?.role || '').trim().toUpperCase()
  const perms = operator?.permissions || []
  const canViewLedger =
    LEDGER_ALLOWED_ROLES.has(roleUpper) ||
    perms.some((p) => ['ledger:read', 'billing:read', 'billing:manage', 'collections:view_all'].includes(p))
  const canIssueFeed =
    FEED_SALE_ALLOWED_ROLES.has(roleUpper) ||
    perms.some((p) => ['feed:sale', 'feed:sell', 'feed:manage'].includes(p))

  const workspaceCounterCustomer =
    manualCustomer || activeAttempt?.customer || faceState.matchedCustomer || rfidState.matchedCustomer || null

  const [selectedCustomer, setSelectedCustomer] = useState<CustomerIdentity | null>(workspaceCounterCustomer)
  const [searchQuery, setSearchQuery] = useState('')
  const [serverSearchResults, setServerSearchResults] = useState<CustomerIdentity[] | null>(null)
  const [isSearchingServer, setIsSearchingServer] = useState(false)

  // Feed Issue Form State
  const [selectedProductId, setSelectedProductId] = useState<string>('')
  const [quantityInput, setQuantityInput] = useState<string>('1')
  const [paymentMode, setPaymentMode] = useState<'LEDGER_DEBIT' | 'CASH' | 'ONLINE'>('LEDGER_DEBIT')
  const [paymentReference, setPaymentReference] = useState('')
  const [saleNotes, setSaleNotes] = useState('')
  const [isSubmittingSale, setIsSubmittingSale] = useState(false)
  const [saleError, setSaleError] = useState<string | null>(null)
  const [confirmedReceipt, setConfirmedReceipt] = useState<FeedSaleReceipt | null>(null)
  const idempotencyKeyRef = useRef<string>(newFeedIdempotencyKey())

  useEffect(() => {
    if (!selectedCustomer && workspaceCounterCustomer) {
      setSelectedCustomer(workspaceCounterCustomer)
    }
  }, [workspaceCounterCustomer, selectedCustomer])

  // Debounced server customer search by farmer code, mobile, or name
  useEffect(() => {
    const trimmed = searchQuery.trim()
    if (!trimmed || !isNetworkOnline || !operator?.dairyId) {
      setServerSearchResults(null)
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      setIsSearchingServer(true)
      customersApi
        .list({
          search: trimmed,
          organizationId: operator.dairyId,
          centerId: operator.centerId,
          limit: 15,
        })
        .then((res) => {
          if (!cancelled) {
            setServerSearchResults(res)
          }
        })
        .catch(() => {
          if (!cancelled) setServerSearchResults(null)
        })
        .finally(() => {
          if (!cancelled) setIsSearchingServer(false)
        })
    }, 220)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [searchQuery, isNetworkOnline, operator?.dairyId, operator?.centerId])

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const base = serverSearchResults ?? customersList
    if (!q) {
      return customersList.slice(0, 8)
    }
    const localMatches = customersList.filter((c) => {
      const code = (c.farmerCode || c.customerCode || '').toLowerCase()
      const name = (c.fullName || '').toLowerCase()
      const mobile = (c.mobileNumber || '').toLowerCase()
      return code.includes(q) || name.includes(q) || mobile.includes(q)
    })
    if (!serverSearchResults) return localMatches.slice(0, 12)
    const mergedMap = new Map<string, CustomerIdentity>()
    for (const c of [...serverSearchResults, ...localMatches]) {
      if (!mergedMap.has(c.id)) mergedMap.set(c.id, c)
    }
    return Array.from(mergedMap.values()).slice(0, 12)
  }, [searchQuery, customersList, serverSearchResults])

  const customerId = selectedCustomer?.id || ''

  const summaryQuery = useQuery({
    queryKey: ['customerLedgerSummary', customerId],
    queryFn: () => ledgerApi.getCustomerSummary(customerId),
    enabled: Boolean(customerId && isNetworkOnline && canViewLedger),
  })

  const entriesQuery = useQuery({
    queryKey: ['customerLedgerEntries', customerId],
    queryFn: () => ledgerApi.getCustomerEntries(customerId, 100, 0),
    enabled: Boolean(customerId && isNetworkOnline && canViewLedger),
  })

  const productsQuery = useQuery({
    queryKey: ['feedProducts', operator?.dairyId, operator?.centerId],
    queryFn: () => feedApi.listProducts(operator?.centerId),
    enabled: Boolean(operator?.dairyId && isNetworkOnline),
  })

  const salesQuery = useQuery({
    queryKey: ['feedSales', customerId],
    queryFn: () => feedApi.listSales({ customerId, centerId: operator?.centerId, limit: 25 }),
    enabled: Boolean(customerId && isNetworkOnline),
  })

  const activeProducts = useMemo(() => {
    return (productsQuery.data || []).filter((p) => String(p.status || '').toUpperCase() === 'ACTIVE')
  }, [productsQuery.data])

  const selectedProduct: FeedProductOption | null = useMemo(() => {
    if (activeProducts.length === 0) return null
    return activeProducts.find((p) => p.id === selectedProductId) || activeProducts[0] || null
  }, [activeProducts, selectedProductId])

  useEffect(() => {
    if (!selectedProductId && activeProducts.length > 0) {
      setSelectedProductId(activeProducts[0].id)
    }
  }, [activeProducts, selectedProductId])

  const resetFormIdempotency = () => {
    idempotencyKeyRef.current = newFeedIdempotencyKey()
  }

  const handleSelectCustomer = (cust: CustomerIdentity) => {
    setSelectedCustomer(cust)
    setSearchQuery('')
    setServerSearchResults(null)
    setSaleError(null)
    setConfirmedReceipt(null)
    resetFormIdempotency()
  }

  const handleClearCustomer = () => {
    setSelectedCustomer(null)
    setSaleError(null)
    setConfirmedReceipt(null)
    resetFormIdempotency()
  }

  const currentBalance =
    summaryQuery.data?.currentBalance ?? Number(selectedCustomer?.balanceDue || 0)

  const qtyNumber = Number(quantityInput)
  const hasValidQuantity = Number.isFinite(qtyNumber) && qtyNumber > 0
  const authoritativeRate = Number(selectedProduct?.pricePerUnit ?? selectedProduct?.sellingPrice ?? 0)
  const expectedTotal =
    selectedProduct && hasValidQuantity
      ? roundHalfUp(qtyNumber * authoritativeRate, 2)
      : 0

  const projectedBalanceAfterSale =
    paymentMode === 'LEDGER_DEBIT'
      ? roundHalfUp(currentBalance - expectedTotal, 2)
      : currentBalance

  const availableStock = Number(selectedProduct?.currentStock ?? selectedProduct?.availableStock ?? 0)
  const exceedsStock = Boolean(selectedProduct && hasValidQuantity && qtyNumber > availableStock)

  const handleRecordFeedSale = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedCustomer || !selectedProduct || !canIssueFeed || isSubmittingSale) return

    if (!isNetworkOnline) {
      setSaleError('Offline Mode: Connect to server before recording a feed sale.')
      return
    }
    if (!hasValidQuantity) {
      setSaleError('Enter a valid positive feed quantity.')
      return
    }
    if (exceedsStock) {
      setSaleError(`Requested quantity (${qtyNumber}) exceeds available stock (${availableStock} ${selectedProduct.unit}).`)
      return
    }
    if (paymentMode === 'ONLINE' && !paymentReference.trim()) {
      setSaleError('Enter transaction / UPI reference for online payment.')
      return
    }

    setIsSubmittingSale(true)
    setSaleError(null)
    setConfirmedReceipt(null)

    try {
      const receipt = await feedApi.recordSale({
        customerId: selectedCustomer.id,
        productId: selectedProduct.id,
        quantity: qtyNumber,
        centerId: operator?.centerId,
        paymentMode,
        paymentReference: paymentMode !== 'LEDGER_DEBIT' ? paymentReference.trim() || undefined : undefined,
        notes: saleNotes.trim() || undefined,
        idempotencyKey: idempotencyKeyRef.current,
      })

      setConfirmedReceipt(receipt)
      setQuantityInput('1')
      setPaymentReference('')
      setSaleNotes('')
      resetFormIdempotency()

      if (typeof receipt.balanceAfter === 'number') {
        setSelectedCustomer((prev) =>
          prev && prev.id === selectedCustomer.id ? { ...prev, balanceDue: receipt.balanceAfter! } : prev
        )
        syncCustomerBalanceLocal(selectedCustomer.id, receipt.balanceAfter)
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['customerLedgerSummary', selectedCustomer.id] }),
        queryClient.invalidateQueries({ queryKey: ['customerLedgerEntries', selectedCustomer.id] }),
        queryClient.invalidateQueries({ queryKey: ['feedProducts'] }),
        queryClient.invalidateQueries({ queryKey: ['feedSales', selectedCustomer.id] }),
      ])
    } catch (err: any) {
      const msg = err?.message || 'Failed to record feed sale.'
      setSaleError(msg)
      const status = Number(err?.statusCode || err?.status || 0)
      if (status >= 400 && status < 500 && status !== 409) {
        resetFormIdempotency()
      }
    } finally {
      setIsSubmittingSale(false)
    }
  }

  const handleRefreshAll = async () => {
    if (!isNetworkOnline) return
    await Promise.all([
      productsQuery.refetch(),
      customerId ? summaryQuery.refetch() : Promise.resolve(),
      customerId ? entriesQuery.refetch() : Promise.resolve(),
      customerId ? salesQuery.refetch() : Promise.resolve(),
    ])
  }

  if (!canViewLedger) {
    return (
      <div className="max-w-4xl mx-auto py-8">
        <ClayCard className="p-6 bg-cream border border-rose-200 flex items-center gap-3 text-rose-800">
          <AlertCircle className="w-5 h-5 shrink-0 text-rose-600" />
          <div>
            <h3 className="text-sm font-bold">Access Restricted</h3>
            <p className="text-xs text-rose-700 mt-0.5">
              Your account role does not have permission to view farmer ledger balances.
            </p>
          </div>
        </ClayCard>
      </div>
    )
  }

  const entries: CustomerLedgerEntry[] = entriesQuery.data || []

  return (
    <div className="max-w-7xl mx-auto space-y-5 pb-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Wallet className="w-5 h-5 text-primary-orange" />
            <h2 className="text-xl font-extrabold text-dfarm-text tracking-tight">
              Customer Ledger & Feed
            </h2>
          </div>
          <p className="text-xs text-dfarm-text-muted mt-0.5">
            Search farmer accounts, review ledger balances, and issue cattle feed directly on account or cash/UPI.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!isNetworkOnline && (
            <ClayBadge variant="danger" size="sm">
              <WifiOff className="w-3 h-3 mr-1 inline" /> Offline — Live Ledger Read-Only
            </ClayBadge>
          )}
          <ClayButton
            variant="secondary"
            size="sm"
            onClick={handleRefreshAll}
            disabled={!isNetworkOnline || summaryQuery.isFetching || productsQuery.isFetching}
            className="text-xs flex items-center gap-1.5"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${summaryQuery.isFetching || productsQuery.isFetching ? 'animate-spin' : ''}`}
            />
            <span>Refresh</span>
          </ClayButton>
        </div>
      </div>

      {/* Customer Search & Selected Profile Card */}
      <ClayCard className="p-4 sm:p-5 bg-dfarm-surface space-y-4">
        <div className="flex flex-col lg:flex-row gap-4 items-stretch lg:items-center justify-between">
          <div className="flex-1 space-y-2 min-w-0">
            <label
              htmlFor="ledger-customer-search"
              className="text-xs font-bold uppercase tracking-wide text-dfarm-text-secondary block"
            >
              Search Farmer / Patron (Code, Mobile or Name)
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-dfarm-text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="ledger-customer-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Type farmer code (e.g. C-101), mobile number, or name..."
                className="clay-input w-full pl-10 pr-9 min-h-[44px]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('')
                    setServerSearchResults(null)
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-dfarm-text-muted hover:text-dfarm-text"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {selectedCustomer && (
            <div className="lg:min-w-[340px] p-3.5 rounded-2xl bg-dfarm-peach/45 border border-dfarm-orange/25 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-mono font-extrabold text-sm text-dfarm-text">
                    {selectedCustomer.farmerCode || selectedCustomer.customerCode}
                  </span>
                  <ClayBadge variant="primary" size="sm">
                    {selectedCustomer.preferredCategory}
                  </ClayBadge>
                </div>
                <p className="text-base font-extrabold text-dfarm-text truncate mt-0.5">
                  {selectedCustomer.fullName}
                </p>
                <p className="text-[11px] font-mono text-dfarm-text-secondary">
                  {selectedCustomer.mobileNumber} • {selectedCustomer.village || 'Local Center'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleClearCustomer}
                className="min-w-[36px] min-h-[36px] rounded-xl bg-white border border-dfarm-border flex items-center justify-center text-dfarm-text-muted hover:text-rose-600 cursor-pointer shrink-0"
                title="Clear selected customer"
                aria-label="Clear selected customer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Search Results Strip (when searching or no customer selected yet) */}
        {(searchQuery.trim().length > 0 || !selectedCustomer) && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-dfarm-text-muted">
              <span>
                {isSearchingServer
                  ? 'Searching authoritative dairy directory...'
                  : `${filteredCustomers.length} patron(s) matched`}
              </span>
            </div>
            {filteredCustomers.length === 0 ? (
              <p className="text-xs text-dfarm-text-muted py-2">
                No matching approved farmers found for this dairy center.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 max-h-56 overflow-y-auto">
                {filteredCustomers.map((c) => {
                  const isSelected = selectedCustomer?.id === c.id
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleSelectCustomer(c)}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-dfarm-peach/70 border-dfarm-orange shadow-sm'
                          : 'bg-dfarm-surface-alt border-dfarm-border hover:border-dfarm-orange/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-extrabold text-xs text-dfarm-orange-hover">
                          {c.farmerCode || c.customerCode}
                        </span>
                        <span className="font-mono font-bold text-xs text-dfarm-text tabular-nums">
                          {formatInr(c.balanceDue)}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-dfarm-text truncate mt-0.5">{c.fullName}</p>
                      <p className="text-[11px] font-mono text-dfarm-text-muted truncate">{c.mobileNumber}</p>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </ClayCard>

      {selectedCustomer && (
        <>
          {/* Large High-Contrast Account Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <ClayCard className="p-4 bg-dfarm-peach/55 border border-dfarm-orange/25 col-span-2 lg:col-span-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-dfarm-orange-hover block">
                Current Balance
              </span>
              <p className="text-2xl sm:text-3xl font-black font-mono text-dfarm-text tabular-nums mt-1">
                {formatInr(currentBalance)}
              </p>
              <span className="text-[11px] text-dfarm-text-secondary block mt-1">
                {summaryQuery.isLoading ? 'Syncing balance...' : 'Authoritative server khata'}
              </span>
            </ClayCard>

            <ClayCard className="p-4 bg-dfarm-surface">
              <span className="text-[11px] font-bold uppercase tracking-wider text-dfarm-text-muted block">
                Milk Credits
              </span>
              <p className="text-xl sm:text-2xl font-black font-mono text-emerald-700 tabular-nums mt-1">
                {formatInr(summaryQuery.data?.totalMilkEarnings)}
              </p>
            </ClayCard>

            <ClayCard className="p-4 bg-dfarm-surface">
              <span className="text-[11px] font-bold uppercase tracking-wider text-dfarm-text-muted block">
                Feed Purchase Debits
              </span>
              <p className="text-xl sm:text-2xl font-black font-mono text-rose-700 tabular-nums mt-1">
                {formatInr(summaryQuery.data?.totalFeedDebits)}
              </p>
            </ClayCard>

            <ClayCard className="p-4 bg-dfarm-surface">
              <span className="text-[11px] font-bold uppercase tracking-wider text-dfarm-text-muted block">
                Payouts & Advances
              </span>
              <p className="text-xl sm:text-2xl font-black font-mono text-dfarm-text tabular-nums mt-1">
                {formatInr(
                  Number(summaryQuery.data?.totalPayouts || 0) +
                    Number(summaryQuery.data?.totalAdvances || 0) +
                    Number(summaryQuery.data?.totalDeductions || 0)
                )}
              </p>
            </ClayCard>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Feed Issue / Sale Panel */}
            <ClayCard className="lg:col-span-5 p-4 sm:p-5 bg-dfarm-surface space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-dfarm-border">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="w-5 h-5 text-primary-orange" />
                  <h3 className="text-sm font-extrabold text-dfarm-text uppercase tracking-wide">
                    Issue / Sell Cattle Feed
                  </h3>
                </div>
                <ClayBadge variant="primary" size="sm">
                  {activeProducts.length} Active
                </ClayBadge>
              </div>

              {!canIssueFeed ? (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                  Feed sale recording requires authorized counter/feed permissions.
                </div>
              ) : (
                <form onSubmit={handleRecordFeedSale} className="space-y-3.5">
                  {!isNetworkOnline && (
                    <div
                      role="alert"
                      className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-2"
                    >
                      <WifiOff className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        Offline Mode: New feed sales are disabled while offline so dairy stock inventory and customer ledger remain accurate.
                      </span>
                    </div>
                  )}

                  {confirmedReceipt && (
                    <div
                      role="status"
                      className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold flex items-center gap-1.5 text-emerald-800">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          Feed Sale Recorded ({confirmedReceipt.saleNumber})
                        </span>
                        <span className="font-mono font-black text-sm">
                          {formatInr(confirmedReceipt.totalAmount)}
                        </span>
                      </div>
                      <p>
                        {confirmedReceipt.productName} × {confirmedReceipt.quantity} {confirmedReceipt.unit} ({confirmedReceipt.paymentMode})
                      </p>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-emerald-800 pt-1 border-t border-emerald-200">
                        {typeof confirmedReceipt.balanceAfter === 'number' && (
                          <span>Updated Balance: {formatInr(confirmedReceipt.balanceAfter)}</span>
                        )}
                        {typeof confirmedReceipt.remainingStock === 'number' && (
                          <span>Remaining Stock: {confirmedReceipt.remainingStock}</span>
                        )}
                      </div>
                    </div>
                  )}

                  {saleError && (
                    <div
                      role="alert"
                      className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs flex items-center gap-2"
                    >
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{saleError}</span>
                    </div>
                  )}

                  {/* Product Picker */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="feed-product-select"
                      className="text-xs font-bold text-dfarm-text block"
                    >
                      Select Feed Product
                    </label>
                    <select
                      id="feed-product-select"
                      value={selectedProduct?.id || ''}
                      onChange={(e) => {
                        setSelectedProductId(e.target.value)
                        resetFormIdempotency()
                      }}
                      disabled={!isNetworkOnline || activeProducts.length === 0}
                      className="clay-input w-full min-h-[44px]"
                    >
                      {activeProducts.length === 0 ? (
                        <option value="">No active feed products available</option>
                      ) : (
                        activeProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.code}) — {formatInr(p.pricePerUnit)}/{p.unit} • Stock: {p.currentStock}
                          </option>
                        ))
                      )}
                    </select>
                    {productsQuery.isError && (
                      <p className="text-[11px] text-amber-800 mt-1">
                        Unable to load feed products right now. Verify connection and retry.
                      </p>
                    )}
                  </div>

                  {selectedProduct && (
                    <div className="grid grid-cols-2 gap-2.5 p-3 rounded-xl bg-dfarm-surface-alt border border-dfarm-border text-xs">
                      <div>
                        <span className="text-dfarm-text-muted block text-[11px]">Authoritative Rate</span>
                        <span className="text-base font-black font-mono text-dfarm-text tabular-nums">
                          {formatInr(authoritativeRate)} / {selectedProduct.unit}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-dfarm-text-muted block text-[11px]">Available Stock</span>
                        <span
                          className={`text-base font-black font-mono tabular-nums ${
                            availableStock <= 0 ? 'text-rose-700' : 'text-emerald-700'
                          }`}
                        >
                          {availableStock} {selectedProduct.unit}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Quantity & Payment Mode */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <ClayInput
                      label={`Quantity (${selectedProduct?.unit || 'Units'})`}
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={quantityInput}
                      onChange={(e) => {
                        setQuantityInput(e.target.value)
                        resetFormIdempotency()
                      }}
                      disabled={!isNetworkOnline}
                      required
                    />

                    <div>
                      <label
                        htmlFor="feed-payment-mode"
                        className="text-xs font-bold text-dfarm-text block mb-1.5"
                      >
                        Payment Mode
                      </label>
                      <select
                        id="feed-payment-mode"
                        value={paymentMode}
                        onChange={(e) => {
                          setPaymentMode(e.target.value as 'LEDGER_DEBIT' | 'CASH' | 'ONLINE')
                          resetFormIdempotency()
                        }}
                        disabled={!isNetworkOnline}
                        className="clay-input w-full min-h-[44px]"
                      >
                        <option value="LEDGER_DEBIT">Ledger Debit (Farmer Account)</option>
                        <option value="CASH">Cash Payment</option>
                        <option value="ONLINE">Online / UPI Payment</option>
                      </select>
                    </div>
                  </div>

                  {paymentMode !== 'LEDGER_DEBIT' && (
                    <ClayInput
                      label={paymentMode === 'ONLINE' ? 'UPI / Transaction Reference *' : 'Cash Receipt Reference (Optional)'}
                      type="text"
                      value={paymentReference}
                      onChange={(e) => setPaymentReference(e.target.value)}
                      placeholder={paymentMode === 'ONLINE' ? 'e.g. UPI-123456789' : 'Optional receipt note'}
                      disabled={!isNetworkOnline}
                      required={paymentMode === 'ONLINE'}
                    />
                  )}

                  <ClayInput
                    label="Notes (Optional)"
                    type="text"
                    value={saleNotes}
                    onChange={(e) => setSaleNotes(e.target.value)}
                    placeholder="Optional issue note..."
                    disabled={!isNetworkOnline}
                  />

                  {/* Financial Preview */}
                  <div className="p-3.5 rounded-xl bg-dfarm-peach/45 border border-dfarm-orange/20 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-dfarm-text-secondary font-semibold">Total Feed Amount</span>
                      <span className="text-xl font-black font-mono text-dfarm-orange-hover tabular-nums">
                        {formatInr(expectedTotal)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-dfarm-border/70">
                      <span className="text-dfarm-text-muted">Balance Before</span>
                      <span className="font-mono font-bold text-dfarm-text tabular-nums">
                        {formatInr(currentBalance)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-dfarm-text-muted">Projected Balance After</span>
                      <span
                        className={`font-mono font-extrabold text-sm tabular-nums ${
                          projectedBalanceAfterSale < 0 ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatInr(projectedBalanceAfterSale)}
                      </span>
                    </div>
                  </div>

                  {exceedsStock && (
                    <p className="text-xs font-semibold text-rose-700">
                      Insufficient center stock ({availableStock} {selectedProduct?.unit} available).
                    </p>
                  )}

                  <ClayButton
                    type="submit"
                    variant="primary"
                    disabled={
                      !isNetworkOnline ||
                      isSubmittingSale ||
                      !selectedProduct ||
                      !hasValidQuantity ||
                      exceedsStock
                    }
                    className="w-full min-h-[46px] text-sm font-extrabold"
                  >
                    {isSubmittingSale
                      ? 'Recording Feed Transaction...'
                      : `Confirm Feed Sale (${formatInr(expectedTotal)})`}
                  </ClayButton>
                </form>
              )}
            </ClayCard>

            {/* Customer Ledger Entries & Recent Feed Sales */}
            <ClayCard className="lg:col-span-7 p-4 sm:p-5 bg-dfarm-surface space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-dfarm-border">
                <div className="flex items-center gap-2">
                  <Receipt className="w-5 h-5 text-primary-orange" />
                  <h3 className="text-sm font-extrabold text-dfarm-text uppercase tracking-wide">
                    Authoritative Account Ledger
                  </h3>
                </div>
                <span className="text-xs font-mono text-dfarm-text-muted">
                  {entries.length} entries
                </span>
              </div>

              {summaryQuery.isError || entriesQuery.isError ? (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                  {(entriesQuery.error as any)?.message || (summaryQuery.error as any)?.message || 'Failed to load customer ledger.'}
                </div>
              ) : entriesQuery.isLoading ? (
                <div className="py-10 text-center text-xs text-dfarm-text-muted">
                  Loading ledger entries...
                </div>
              ) : entries.length === 0 ? (
                <div className="py-10 text-center text-xs text-dfarm-text-muted">
                  No ledger transactions recorded yet for this farmer.
                </div>
              ) : (
                <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                  {entries.map((entry) => {
                    const isCredit = (entry.type || entry.direction) === 'CREDIT'
                    const debitVal = entry.debitAmount ?? (!isCredit ? entry.amount : 0)
                    const creditVal = entry.creditAmount ?? (isCredit ? entry.amount : 0)
                    return (
                      <div
                        key={entry.id}
                        className="p-3 rounded-xl bg-dfarm-surface-alt border border-dfarm-border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            {isCredit ? (
                              <ArrowDownLeft className="w-4 h-4 text-emerald-600 shrink-0" />
                            ) : (
                              <ArrowUpRight className="w-4 h-4 text-rose-600 shrink-0" />
                            )}
                            <span className="font-bold text-dfarm-text truncate">
                              {entry.description || entry.transactionType}
                            </span>
                          </div>
                          <p className="text-[11px] font-mono text-dfarm-text-muted pl-6">
                            {entry.transactionDate
                              ? new Date(entry.transactionDate).toLocaleString()
                              : ''}{' '}
                            • {entry.transactionType}
                          </p>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-4 pl-6 sm:pl-0 shrink-0 font-mono tabular-nums">
                          <div className="text-right">
                            {debitVal > 0 && (
                              <span className="font-extrabold text-rose-700 block">
                                -{formatInr(debitVal)}
                              </span>
                            )}
                            {creditVal > 0 && (
                              <span className="font-extrabold text-emerald-700 block">
                                +{formatInr(creditVal)}
                              </span>
                            )}
                          </div>
                          <div className="text-right min-w-[96px]">
                            <span className="text-[10px] text-dfarm-text-muted block uppercase">
                              Bal
                            </span>
                            <span className="font-bold text-dfarm-text">
                              {formatInr(entry.runningBalance)}
                            </span>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {/* Recent Feed Sales for Selected Customer */}
              {Array.isArray(salesQuery.data) && salesQuery.data.length > 0 && (
                <div className="pt-3 border-t border-dfarm-border space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-dfarm-text-secondary uppercase tracking-wide">
                    <Package className="w-3.5 h-3.5 text-dfarm-orange" />
                    <span>Recent Feed Purchases ({salesQuery.data.length})</span>
                  </div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {salesQuery.data.slice(0, 8).map((s: any) => (
                      <div
                        key={s.id}
                        className="px-3 py-2 rounded-lg bg-white border border-dfarm-border/80 flex items-center justify-between text-[11px]"
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-bold text-dfarm-text mr-2">
                            {s.saleNumber || s.invoiceNumber}
                          </span>
                          <span className="text-dfarm-text-secondary truncate">
                            {s.productName} × {s.quantity}
                          </span>
                        </div>
                        <div className="font-mono font-bold text-dfarm-text shrink-0 ml-2">
                          {formatInr(s.totalAmount)} ({s.paymentMode})
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </ClayCard>
          </div>
        </>
      )}
    </div>
  )
}
