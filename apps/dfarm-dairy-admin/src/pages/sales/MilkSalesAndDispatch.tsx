import React, { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth, formatDateInTz } from '@/context/AuthContext'
import { useTranslation } from '@/i18n/I18nContext'
import { DocumentPrintModal, type CanonicalReportDocumentView } from '@/components/common/DocumentPrintModal'
import { MilkTankInventoryTab } from './MilkTankInventoryTab'
import {
  ClayAlert,
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayInput,
  ClayModal,
  ClaySelect,
  ClayStatCard,
  ClayTable,
  Column,
} from '@/components/ui'
import { Building2, PlusCircle, Printer, RotateCcw, ShoppingBag, Truck } from 'lucide-react'

export const MilkSalesAndDispatch: React.FC = () => {
  const queryClient = useQueryClient()
  const { user, timezone } = useAuth()
  const { lang, t } = useTranslation()
  const todayIso = useMemo(() => formatDateInTz(new Date(), timezone), [timezone])
  const [activeTab, setActiveTab] = useState<'RETAIL' | 'BULK' | 'BUYERS' | 'TANK_INVENTORY'>('RETAIL')
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)
  const [printDoc, setPrintDoc] = useState<CanonicalReportDocumentView | null>(null)

  // Retail form
  const [showRetailModal, setShowRetailModal] = useState(false)
  const [rCategory, setRCategory] = useState<'COW' | 'BUFFALO'>('COW')
  const [rQty, setRQty] = useState('')
  const [rRate, setRRate] = useState('')
  const [rMode, setRMode] = useState<'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'CREDIT_LEDGER'>('CASH')
  const [rCustomerId, setRCustomerId] = useState('')
  const [rBuyerName, setRBuyerName] = useState('Walk-in Customer')
  const [rRef, setRRef] = useState('')
  const [rTankId, setRTankId] = useState('')
  const [rBypassReason, setRBypassReason] = useState('')

  // Return modal
  const [returnSale, setReturnSale] = useState<any | null>(null)
  const [retQty, setRetQty] = useState('')
  const [retReason, setRetReason] = useState('')
  const [retRefundMode, setRetRefundMode] = useState<'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'LEDGER_CREDIT'>('CASH')

  // Bulk Buyer form
  const [showBuyerModal, setShowBuyerModal] = useState(false)
  const [bName, setBName] = useState('')
  const [bType, setBType] = useState<'MILK_PLANT' | 'MILK_UNION' | 'BULK_BUYER' | 'INSTITUTIONAL'>('MILK_PLANT')
  const [bPhone, setBPhone] = useState('')
  const [bCowRate, setBCowRate] = useState('')
  const [bBuffaloRate, setBBuffaloRate] = useState('')
  const [bGst, setBGst] = useState('')
  const [bAddress, setBAddress] = useState('')

  // Bulk Dispatch form
  const [showDispatchModal, setShowDispatchModal] = useState(false)
  const [dBuyerId, setDBuyerId] = useState('')
  const [dCategory, setDCategory] = useState<'COW' | 'BUFFALO' | 'MIXED'>('COW')
  const [dQty, setDQty] = useState('')
  const [dRate, setDRate] = useState('')
  const [dTanker, setDTanker] = useState('')
  const [dDriver, setDDriver] = useState('')
  const [dTankId, setDTankId] = useState('')
  const [dBypassReason, setDBypassReason] = useState('')

  // Cancel dispatch modal
  const [cancelDispatchTarget, setCancelDispatchTarget] = useState<any | null>(null)
  const [cancelDispatchReason, setCancelDispatchReason] = useState('')

  // Accept / Settle modal
  const [selectedDispatch, setSelectedDispatch] = useState<any | null>(null)
  const [showReceiveModal, setShowReceiveModal] = useState(false)
  const [accQty, setAccQty] = useState('')
  const [rejQty, setRejQty] = useState('0')
  const [dedAmt, setDedAmt] = useState('0')
  const [accFat, setAccFat] = useState('')
  const [accSnf, setAccSnf] = useState('')
  const [rejNotes, setRejNotes] = useState('')
  const [showSettleModal, setShowSettleModal] = useState(false)
  const [settleAmt, setSettleAmt] = useState('')
  const [settleChannel, setSettleChannel] = useState<'BANK_TRANSFER' | 'CASH' | 'ONLINE' | 'UPI' | 'CHEQUE'>('BANK_TRANSFER')
  const [settleRef, setSettleRef] = useState('')

  const { data: retailSales = [] } = useQuery({
    queryKey: ['retailMilkSales'],
    queryFn: () => api.milkSales.listRetail(),
  })

  const { data: dispatches = [] } = useQuery({
    queryKey: ['bulkDispatches'],
    queryFn: () => api.milkSales.listBulkDispatches(),
  })

  const { data: buyers = [] } = useQuery({
    queryKey: ['bulkBuyers'],
    queryFn: () => api.milkSales.listBulkBuyers(),
  })

  const { data: customers = [] } = useQuery({
    queryKey: ['customers'],
    queryFn: () => api.customers.getAll(),
  })

  const { data: salesRates = [] } = useQuery({
    queryKey: ['milkSalesRates'],
    queryFn: () => api.milkSales.getSalesRates(),
  })

  const { data: milkTanks = [] } = useQuery({
    queryKey: ['milkInventoryTanks'],
    queryFn: () => api.milkInventory.listTanks(),
  })

  const createRetailMutation = useMutation({
    mutationFn: () =>
      api.milkSales.createRetail({
        idempotencyKey: `RMS-UI-${Date.now()}`,
        milkCategory: rCategory,
        quantityLiters: Number(rQty),
        ratePerLiter: rRate ? Number(rRate) : undefined,
        paymentMode: rMode,
        customerId: rMode === 'CREDIT_LEDGER' ? rCustomerId : rCustomerId || null,
        buyerName: rBuyerName.trim() || 'Walk-in Customer',
        paymentReference: rRef.trim() || undefined,
        businessDate: todayIso,
        sourceTankId: rTankId || null,
        stockBypassReason: !rTankId && rBypassReason.trim() ? rBypassReason.trim() : undefined,
      }),
    onSuccess: (sale) => {
      queryClient.invalidateQueries({ queryKey: ['retailMilkSales'] })
      queryClient.invalidateQueries({ queryKey: ['milkInventoryTanks'] })
      queryClient.invalidateQueries({ queryKey: ['milkInventoryMovements'] })
      setShowRetailModal(false)
      setRQty('')
      setRBypassReason('')
      setNotice({ type: 'success', message: `Retail sale ${sale.saleCode} recorded (₹${Number(sale.grossAmount).toFixed(2)}).` })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Failed to record retail sale.' }),
  })

  const returnMutation = useMutation({
    mutationFn: () =>
      api.milkSales.returnRetail(returnSale.id, {
        returnQuantityLiters: Number(retQty),
        reason: retReason.trim(),
        refundMode: retRefundMode,
        idempotencyKey: `RMS-RET-${returnSale.id}-${Date.now()}`,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['retailMilkSales'] })
      setReturnSale(null)
      setRetQty('')
      setRetReason('')
      setNotice({ type: 'success', message: 'Milk return and refund processed.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Return failed.' }),
  })

  const createBuyerMutation = useMutation({
    mutationFn: () =>
      api.milkSales.createBulkBuyer({
        name: bName.trim(),
        buyerType: bType,
        phoneNumber: bPhone.trim() || undefined,
        defaultCowRate: bCowRate ? Number(bCowRate) : undefined,
        defaultBuffaloRate: bBuffaloRate ? Number(bBuffaloRate) : undefined,
        gstNumber: bGst.trim() || undefined,
        address: bAddress.trim() || undefined,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bulkBuyers'] })
      setShowBuyerModal(false)
      setBName('')
      setBPhone('')
      setBCowRate('')
      setBBuffaloRate('')
      setBGst('')
      setBAddress('')
      setNotice({ type: 'success', message: 'Bulk plant / buyer added.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Failed to add buyer.' }),
  })

  const toggleBuyerActiveMutation = useMutation({
    mutationFn: ({ buyerId, nextActive }: { buyerId: string; nextActive: boolean }) =>
      api.milkSales.deactivateBulkBuyer(buyerId, {
        isActive: nextActive,
        reason: nextActive ? 'Reactivated from Dairy Admin' : 'Deactivated from Dairy Admin',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bulkBuyers'] })
      setNotice({ type: 'success', message: 'Bulk buyer status updated.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Status update failed.' }),
  })

  const createDispatchMutation = useMutation({
    mutationFn: () =>
      api.milkSales.createBulkDispatch({
        idempotencyKey: `BD-UI-${Date.now()}`,
        buyerId: dBuyerId,
        milkCategory: dCategory,
        dispatchedQuantityLiters: Number(dQty),
        ratePerLiter: Number(dRate),
        dispatchDate: todayIso,
        tankerNumber: dTanker.trim() || undefined,
        driverName: dDriver.trim() || undefined,
        sourceTankId: dTankId || null,
        stockBypassReason: !dTankId && dBypassReason.trim() ? dBypassReason.trim() : undefined,
      }),
    onSuccess: (d) => {
      queryClient.invalidateQueries({ queryKey: ['bulkDispatches'] })
      queryClient.invalidateQueries({ queryKey: ['milkInventoryTanks'] })
      queryClient.invalidateQueries({ queryKey: ['milkInventoryMovements'] })
      setShowDispatchModal(false)
      setDQty('')
      setDBypassReason('')
      setNotice({ type: 'success', message: `Bulk challan ${d.challanNumber} created.` })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Dispatch failed.' }),
  })

  const cancelDispatchMutation = useMutation({
    mutationFn: () =>
      api.milkSales.cancelBulkDispatch(cancelDispatchTarget.id, {
        reason: cancelDispatchReason.trim(),
        idempotencyKey: `BD-CAN-${cancelDispatchTarget.id}-${Date.now()}`,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bulkDispatches'] })
      queryClient.invalidateQueries({ queryKey: ['milkInventoryTanks'] })
      queryClient.invalidateQueries({ queryKey: ['milkInventoryMovements'] })
      setCancelDispatchTarget(null)
      setCancelDispatchReason('')
      setNotice({ type: 'success', message: 'Bulk dispatch cancelled and linked tank stock restored.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Cancellation failed.' }),
  })

  const receiveMutation = useMutation({
    mutationFn: () =>
      api.milkSales.receiveBulkDispatch(selectedDispatch.id, {
        acceptedQuantityLiters: Number(accQty),
        rejectedQuantityLiters: Number(rejQty || 0),
        deductionAdjustmentAmount: Number(dedAmt || 0),
        acceptedFatPercentage: accFat ? Number(accFat) : undefined,
        acceptedSnfPercentage: accSnf ? Number(accSnf) : undefined,
        rejectionNotes: rejNotes.trim() || undefined,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bulkDispatches'] })
      setShowReceiveModal(false)
      setAccFat('')
      setAccSnf('')
      setRejNotes('')
      setNotice({ type: 'success', message: 'Plant acceptance & shortage reconciliation saved.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Acceptance failed.' }),
  })

  const settleMutation = useMutation({
    mutationFn: () =>
      api.milkSales.settleBulkDispatch(selectedDispatch.id, {
        amount: Number(settleAmt),
        paymentChannel: settleChannel,
        paymentReference: settleRef.trim(),
        idempotencyKey: `BD-SET-${selectedDispatch.id}-${Date.now()}`,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bulkDispatches'] })
      setShowSettleModal(false)
      setSettleRef('')
      setNotice({ type: 'success', message: 'Bulk settlement posted to Cash/Bank book.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Settlement failed.' }),
  })

  const printChallan = (d: any) => {
    setPrintDoc({
      documentType: 'BULK_DISPATCH_CHALLAN',
      title: `${t('reports.r.milkSalesDispatch')} — ${d.challanNumber}`,
      subtitle: `${d.buyerName || ''} • ${d.status}`,
      referenceNumber: String(d.challanNumber || 'CHALLAN'),
      dairyName: user?.dairyName || 'DFarm Cooperative Dairy',
      centerLabel: user?.centerName || t('reports.allAuthorized'),
      periodLabel: String(d.dispatchDate || todayIso),
      generatedAtIso: new Date().toISOString(),
      orientation: 'landscape',
      partyInfo: [
        { label: 'Challan / Invoice', value: `${d.challanNumber} / ${d.invoiceNumber || '—'}` },
        { label: 'Buyer', value: `${d.buyerName || '—'} (${d.buyerType || 'Plant'})` },
        { label: 'Tanker / Driver', value: `${d.tankerNumber || '—'} / ${d.driverName || '—'}` },
        { label: 'Status', value: String(d.status || 'DISPATCHED') },
      ],
      sheets: [
        {
          name: 'Dispatch Challan',
          title: `Challan ${d.challanNumber}`,
          columns: [
            { key: 'category', header: 'Category', type: 'string' },
            { key: 'dispatched', header: 'Dispatched (L)', type: 'quantity', decimals: 2 },
            { key: 'accepted', header: 'Accepted (L)', type: 'quantity', decimals: 2 },
            { key: 'rejected', header: 'Rejected (L)', type: 'quantity', decimals: 2 },
            { key: 'shortage', header: 'Shortage (L)', type: 'quantity', decimals: 2 },
            { key: 'rate', header: 'Rate (₹/L)', type: 'currency' },
            { key: 'netReceivable', header: 'Net Receivable (₹)', type: 'currency' },
          ],
          rows: [
            {
              category: d.milkCategory,
              dispatched: Number(d.dispatchedQuantityLiters || 0),
              accepted: d.acceptedQuantityLiters != null ? Number(d.acceptedQuantityLiters) : null,
              rejected: Number(d.rejectedQuantityLiters || 0),
              shortage: Number(d.shortageLiters || 0),
              rate: Number(d.ratePerLiter || 0),
              netReceivable: Number(d.netReceivableAmount || 0),
            },
          ],
        },
      ],
    })
  }

  const retailTotal = useMemo(() => retailSales.reduce((s, r) => s + Number(r.netAmount || 0), 0), [retailSales])
  const bulkReceivable = useMemo(() => dispatches.reduce((s, d) => s + Number(d.netReceivableAmount || 0), 0), [dispatches])
  const bulkOutstanding = useMemo(() => dispatches.reduce((s, d) => s + Number(d.outstandingReceivableAmount || 0), 0), [dispatches])

  const retailColumns: Column<any>[] = [
    { key: 'saleCode', header: 'Sale # / Date', render: (r) => <div><span className="font-mono text-xs font-bold">{r.saleCode}</span><p className="text-[10px] text-[#817A75]">{r.businessDate}</p></div> },
    { key: 'buyerName', header: 'Buyer', render: (r) => <span className="text-xs font-bold">{r.buyerName}</span> },
    { key: 'milkCategory', header: 'Category & Qty', render: (r) => <span className="text-xs">{r.milkCategory} • {r.quantityLiters} L @ ₹{r.ratePerLiter}</span> },
    { key: 'paymentMode', header: 'Mode', render: (r) => <ClayBadge variant={r.paymentMode === 'CREDIT_LEDGER' ? 'warning' : 'approved'}>{r.paymentMode}</ClayBadge> },
    {
      key: 'netAmount',
      header: 'Invoice / Received',
      align: 'right',
      render: (r) => (
        <div className="text-xs">
          <span className="font-black">₹{Number(r.netAmount).toFixed(2)}</span>
          <p className="text-[10px] text-[#817A75]">
            Paid: ₹{Number(r.paidAmount ?? 0).toFixed(2)} • Due: ₹{Number(r.outstandingAmount ?? Math.max(0, Number(r.netAmount || 0) - Number(r.paidAmount || 0))).toFixed(2)}
          </p>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) =>
        r.status !== 'RETURNED' && r.status !== 'CANCELLED' ? (
          <ClayButton
            size="sm"
            variant="ghost"
            onClick={() => {
              setReturnSale(r)
              setRetRefundMode(r.paymentMode === 'CREDIT_LEDGER' ? 'LEDGER_CREDIT' : r.paymentMode === 'ONLINE' || r.paymentMode === 'UPI' ? 'ONLINE' : r.paymentMode === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : 'CASH')
            }}
            leftIcon={<RotateCcw size={13} />}
          >
            Return
          </ClayButton>
        ) : (
          <ClayBadge variant="rejected">{r.status}</ClayBadge>
        ),
    },
  ]

  const dispatchColumns: Column<any>[] = [
    { key: 'challanNumber', header: 'Challan # / Date', render: (r) => <div><span className="font-mono text-xs font-bold">{r.challanNumber}</span><p className="text-[10px] text-[#817A75]">{r.dispatchDate} {r.tankerNumber ? `• ${r.tankerNumber}` : ''}</p></div> },
    { key: 'buyerName', header: 'Plant / Buyer', render: (r) => <span className="text-xs font-bold">{r.buyerName}</span> },
    {
      key: 'qty',
      header: 'Dispatch vs Accepted',
      render: (r) => (
        <div className="text-xs">
          <span>Disp: <strong>{r.dispatchedQuantityLiters} L</strong></span>
          {r.acceptedQuantityLiters != null && <p className="text-[10px] text-emerald-700">Acc: {r.acceptedQuantityLiters} L • Short: {r.shortageLiters} L</p>}
        </div>
      ),
    },
    { key: 'netReceivableAmount', header: 'Receivable / Paid', align: 'right', render: (r) => <div className="text-xs"><span className="font-black">₹{Number(r.netReceivableAmount).toFixed(2)}</span><p className="text-[10px] text-[#817A75]">Due: ₹{Number(r.outstandingReceivableAmount).toFixed(2)}</p></div> },
    { key: 'status', header: 'Status', render: (r) => <ClayBadge variant={r.paymentStatus === 'SETTLED' ? 'approved' : 'warning'}>{r.status}</ClayBadge> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1">
          <ClayButton size="sm" variant="ghost" onClick={() => printChallan(r)} leftIcon={<Printer size={13} />}>Challan</ClayButton>
          {r.status === 'DISPATCHED' && (
            <ClayButton
              size="sm"
              variant="secondary"
              onClick={() => {
                setSelectedDispatch(r)
                setAccQty(String(r.dispatchedQuantityLiters))
                setShowReceiveModal(true)
              }}
            >
              Accept
            </ClayButton>
          )}
          {r.status !== 'SETTLED' && r.status !== 'CANCELLED' && Number(r.settledAmount || 0) === 0 && (
            <ClayButton
              size="sm"
              variant="ghost"
              onClick={() => {
                setCancelDispatchTarget(r)
                setCancelDispatchReason('')
              }}
            >
              Cancel
            </ClayButton>
          )}
          {r.outstandingReceivableAmount > 0 && (
            <ClayButton
              size="sm"
              variant="primary"
              onClick={() => {
                setSelectedDispatch(r)
                setSettleAmt(String(r.outstandingReceivableAmount))
                setShowSettleModal(true)
              }}
            >
              Settle
            </ClayButton>
          )}
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left">
        <div>
          <h1 className="text-2xl font-black text-[#211B18] tracking-tight flex items-center gap-2">
            <Truck className="text-[#FF6A00]" /> Milk Sales &amp; Bulk Plant Dispatch
          </h1>
          <p className="text-xs text-[#817A75] mt-1">
            Retail counter sales, credit ledger debits, bulk tanker challans &amp; plant settlement reconciliation
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ClayButton size="sm" variant="secondary" onClick={() => setShowBuyerModal(true)} leftIcon={<Building2 size={14} />}>
            Add Bulk Buyer
          </ClayButton>
          <ClayButton size="sm" variant="secondary" onClick={() => setShowDispatchModal(true)} leftIcon={<Truck size={14} />}>
            New Tanker Dispatch
          </ClayButton>
          <ClayButton size="sm" variant="primary" onClick={() => setShowRetailModal(true)} leftIcon={<PlusCircle size={14} />}>
            New Retail Sale
          </ClayButton>
        </div>
      </div>

      {notice && <ClayAlert type={notice.type} message={notice.message} />}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <ClayStatCard title="Retail Sales Net Revenue" value={`₹${retailTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`} subtitle={`${retailSales.length} retail invoices`} />
        <ClayStatCard title="Bulk Dispatch Receivable" value={`₹${bulkReceivable.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`} subtitle={`${dispatches.length} plant challans`} />
        <ClayStatCard title="Bulk Pending Settlement" value={`₹${bulkOutstanding.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`} subtitle={`${buyers.length} registered bulk buyers`} />
      </div>

      <div className="flex gap-2">
        <ClayButton size="sm" variant={activeTab === 'RETAIL' ? 'primary' : 'ghost'} onClick={() => setActiveTab('RETAIL')} leftIcon={<ShoppingBag size={14} />}>
          Retail POS Sales ({retailSales.length})
        </ClayButton>
        <ClayButton size="sm" variant={activeTab === 'BULK' ? 'primary' : 'ghost'} onClick={() => setActiveTab('BULK')} leftIcon={<Truck size={14} />}>
          Bulk Tanker Dispatches ({dispatches.length})
        </ClayButton>
        <ClayButton size="sm" variant={activeTab === 'BUYERS' ? 'primary' : 'ghost'} onClick={() => setActiveTab('BUYERS')} leftIcon={<Building2 size={14} />}>
          Plants &amp; Unions ({buyers.length})
        </ClayButton>
        <ClayButton size="sm" variant={activeTab === 'TANK_INVENTORY' ? 'primary' : 'ghost'} onClick={() => setActiveTab('TANK_INVENTORY')} leftIcon={<PlusCircle size={14} />}>
          Tank &amp; Batch Inventory ({milkTanks.length})
        </ClayButton>
      </div>

      {activeTab === 'RETAIL' && (
        <ClayCard className="p-4">
          <ClayTable columns={retailColumns} data={retailSales} keyExtractor={(r) => r.id} emptyMessage="No retail milk sales recorded yet." />
        </ClayCard>
      )}

      {activeTab === 'BULK' && (
        <ClayCard className="p-4">
          <ClayTable columns={dispatchColumns} data={dispatches} keyExtractor={(r) => r.id} emptyMessage="No bulk dispatches recorded yet." />
        </ClayCard>
      )}

      {activeTab === 'BUYERS' && (
        <ClayCard className="p-4 space-y-3 text-left">
          {buyers.length === 0 ? (
            <p className="text-xs text-[#817A75]">No bulk milk plants or unions registered yet.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {buyers.map((b) => (
                <div key={b.id} className="p-3.5 rounded-xl border border-[#F1E7E0] bg-[#FCF8F5]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-[#211B18]">{b.name}</span>
                    <ClayBadge variant={b.isActive === false ? 'rejected' : 'approved'}>
                      {b.isActive === false ? 'INACTIVE' : b.buyerType}
                    </ClayBadge>
                  </div>
                  <p className="text-xs text-[#817A75] mt-1 font-mono">{b.buyerCode} • {b.phoneNumber || 'No phone'}</p>
                  {b.gstNumber && <p className="text-[11px] text-[#817A75] mt-0.5 font-mono">GST: {b.gstNumber}</p>}
                  {b.defaultCowRate != null && <p className="text-xs font-semibold text-emerald-700 mt-1">Default Cow: ₹{b.defaultCowRate}/L</p>}
                  {b.defaultBuffaloRate != null && <p className="text-xs font-semibold text-emerald-700">Default Buffalo: ₹{b.defaultBuffaloRate}/L</p>}
                  <div className="mt-2 flex justify-end">
                    <ClayButton
                      size="sm"
                      variant="ghost"
                      onClick={() => toggleBuyerActiveMutation.mutate({ buyerId: b.id, nextActive: b.isActive === false })}
                    >
                      {b.isActive === false ? 'Reactivate' : 'Deactivate'}
                    </ClayButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </ClayCard>
      )}

      {activeTab === 'TANK_INVENTORY' && <MilkTankInventoryTab />}

      {/* Retail Sale Modal */}
      <ClayModal isOpen={showRetailModal} onClose={() => setShowRetailModal(false)} title="Record Retail Milk Sale">
        <form onSubmit={(e) => { e.preventDefault(); createRetailMutation.mutate() }} className="space-y-3 text-left">
          <div className="grid grid-cols-2 gap-3">
            <ClaySelect label="Milk Category" value={rCategory} onChange={(e) => setRCategory(e.target.value as any)} options={[{ label: 'Cow Milk', value: 'COW' }, { label: 'Buffalo Milk', value: 'BUFFALO' }]} />
            <ClayInput label="Quantity (Liters)" type="number" step="0.01" min="0.1" value={rQty} onChange={(e) => setRQty(e.target.value)} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <ClayInput
              label={`Rate / Liter (Active: ₹${salesRates.find((r) => r.milkCategory === rCategory)?.ratePerLiter ?? 'Manual'})`}
              type="number"
              step="0.01"
              placeholder="Leave blank for active rate"
              value={rRate}
              onChange={(e) => setRRate(e.target.value)}
            />
            <ClaySelect
              label="Payment Mode"
              value={rMode}
              onChange={(e) => setRMode(e.target.value as any)}
              options={[
                { label: 'Cash', value: 'CASH' },
                { label: 'Online / UPI', value: 'ONLINE' },
                { label: 'Bank Transfer', value: 'BANK_TRANSFER' },
                { label: 'Credit Ledger (Farmer Account)', value: 'CREDIT_LEDGER' },
              ]}
            />
          </div>
          {rMode === 'CREDIT_LEDGER' ? (
            <ClaySelect
              label="Farmer Account"
              value={rCustomerId}
              onChange={(e) => setRCustomerId(e.target.value)}
              options={[{ label: '-- Select Farmer --', value: '' }, ...customers.map((c) => ({ label: `${c.customerCode} — ${c.fullName}`, value: c.id }))]}
              required
            />
          ) : (
            <ClayInput label="Buyer Name" value={rBuyerName} onChange={(e) => setRBuyerName(e.target.value)} />
          )}
          <ClayInput label="Payment Reference (Optional)" value={rRef} onChange={(e) => setRRef(e.target.value)} />
          {milkTanks.length > 0 && (
            <>
              <ClaySelect
                label="Source Tank (Required unless bypass reason supplied)"
                value={rTankId}
                onChange={(e) => setRTankId(e.target.value)}
                options={[
                  { label: '-- Select Source Tank --', value: '' },
                  ...milkTanks.filter((tk) => tk.measurementUnit === 'LITERS').map((tk) => ({
                    label: `${tk.tankCode} — ${tk.availableQuantity.toFixed(2)} L available`,
                    value: tk.id,
                  })),
                ]}
              />
              {!rTankId && (
                <ClayInput
                  label="Stock Bypass Reason (Required when no tank selected)"
                  placeholder="Min 5 chars — logged to audit trail"
                  value={rBypassReason}
                  onChange={(e) => setRBypassReason(e.target.value)}
                  required
                />
              )}
            </>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton variant="ghost" type="button" onClick={() => setShowRetailModal(false)}>Cancel</ClayButton>
            <ClayButton variant="primary" type="submit" isLoading={createRetailMutation.isPending}>Save Sale</ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Return Modal */}
      {returnSale && (
        <ClayModal isOpen={Boolean(returnSale)} onClose={() => setReturnSale(null)} title={`Return Milk Sale (${returnSale.saleCode})`}>
          <form onSubmit={(e) => { e.preventDefault(); returnMutation.mutate() }} className="space-y-3 text-left">
            <ClayInput label="Return Quantity (Liters)" type="number" step="0.01" value={retQty} onChange={(e) => setRetQty(e.target.value)} required />
            <ClaySelect
              label="Refund Mode"
              value={retRefundMode}
              onChange={(e) => setRetRefundMode(e.target.value as any)}
              options={[
                { label: 'Cash Refund', value: 'CASH' },
                { label: 'Online / UPI Refund', value: 'ONLINE' },
                { label: 'Bank Transfer Refund', value: 'BANK_TRANSFER' },
                { label: 'Customer Ledger Credit', value: 'LEDGER_CREDIT' },
              ]}
            />
            <ClayInput label="Reason" value={retReason} onChange={(e) => setRetReason(e.target.value)} required />
            <div className="flex justify-end gap-2 pt-2">
              <ClayButton variant="ghost" type="button" onClick={() => setReturnSale(null)}>Cancel</ClayButton>
              <ClayButton variant="primary" type="submit" isLoading={returnMutation.isPending}>Process Return</ClayButton>
            </div>
          </form>
        </ClayModal>
      )}

      {/* Bulk Buyer Modal */}
      <ClayModal isOpen={showBuyerModal} onClose={() => setShowBuyerModal(false)} title="Register Bulk Milk Plant / Buyer">
        <form onSubmit={(e) => { e.preventDefault(); createBuyerMutation.mutate() }} className="space-y-3 text-left">
          <ClayInput label="Organization / Plant Name" value={bName} onChange={(e) => setBName(e.target.value)} required />
          <ClaySelect
            label="Buyer Type"
            value={bType}
            onChange={(e) => setBType(e.target.value as any)}
            options={[
              { label: 'Milk Chilling Plant', value: 'MILK_PLANT' },
              { label: 'District Milk Union', value: 'MILK_UNION' },
              { label: 'Bulk Buyer', value: 'BULK_BUYER' },
              { label: 'Institutional Customer', value: 'INSTITUTIONAL' },
            ]}
          />
          <ClayInput label="Phone Number" value={bPhone} onChange={(e) => setBPhone(e.target.value)} />
          <div className="grid grid-cols-2 gap-2">
            <ClayInput label="Default Cow Rate (₹/L)" type="number" step="0.01" value={bCowRate} onChange={(e) => setBCowRate(e.target.value)} />
            <ClayInput label="Default Buffalo Rate (₹/L)" type="number" step="0.01" value={bBuffaloRate} onChange={(e) => setBBuffaloRate(e.target.value)} />
          </div>
          <ClayInput label="GST Number (Optional)" value={bGst} onChange={(e) => setBGst(e.target.value)} />
          <ClayInput label="Address (Optional)" value={bAddress} onChange={(e) => setBAddress(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton variant="ghost" type="button" onClick={() => setShowBuyerModal(false)}>Cancel</ClayButton>
            <ClayButton variant="primary" type="submit" isLoading={createBuyerMutation.isPending}>Save Buyer</ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Bulk Dispatch Modal */}
      <ClayModal isOpen={showDispatchModal} onClose={() => setShowDispatchModal(false)} title="Create Bulk Tanker Dispatch Challan">
        <form onSubmit={(e) => { e.preventDefault(); createDispatchMutation.mutate() }} className="space-y-3 text-left">
          <ClaySelect
            label="Plant / Union Buyer (Active Only)"
            value={dBuyerId}
            onChange={(e) => setDBuyerId(e.target.value)}
            options={[{ label: '-- Select Buyer --', value: '' }, ...buyers.filter((b) => b.isActive !== false).map((b) => ({ label: `${b.name} (${b.buyerType})`, value: b.id }))]}
            required
          />
          <div className="grid grid-cols-3 gap-2">
            <ClaySelect label="Category" value={dCategory} onChange={(e) => setDCategory(e.target.value as any)} options={[{ label: 'Cow', value: 'COW' }, { label: 'Buffalo', value: 'BUFFALO' }, { label: 'Mixed', value: 'MIXED' }]} />
            <ClayInput label="Dispatched L" type="number" step="0.1" value={dQty} onChange={(e) => setDQty(e.target.value)} required />
            <ClayInput label="Rate ₹/L" type="number" step="0.01" value={dRate} onChange={(e) => setDRate(e.target.value)} required />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <ClayInput label="Tanker Number" value={dTanker} onChange={(e) => setDTanker(e.target.value)} />
            <ClayInput label="Driver Name" value={dDriver} onChange={(e) => setDDriver(e.target.value)} />
          </div>
          {milkTanks.length > 0 && (
            <>
              <ClaySelect
                label="Source Tank / Silo (Required unless bypass reason supplied)"
                value={dTankId}
                onChange={(e) => setDTankId(e.target.value)}
                options={[
                  { label: '-- Select Source Tank --', value: '' },
                  ...milkTanks.filter((tk) => tk.measurementUnit === 'LITERS').map((tk) => ({
                    label: `${tk.tankCode} — ${tk.availableQuantity.toFixed(2)} L available`,
                    value: tk.id,
                  })),
                ]}
              />
              {!dTankId && (
                <ClayInput
                  label="Stock Bypass Reason (Required when no tank selected)"
                  placeholder="Min 5 chars — logged to audit trail"
                  value={dBypassReason}
                  onChange={(e) => setDBypassReason(e.target.value)}
                  required
                />
              )}
            </>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton variant="ghost" type="button" onClick={() => setShowDispatchModal(false)}>Cancel</ClayButton>
            <ClayButton variant="primary" type="submit" isLoading={createDispatchMutation.isPending}>Issue Challan</ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Accept / Settle Modals */}
      {selectedDispatch && showReceiveModal && (
        <ClayModal isOpen={showReceiveModal} onClose={() => setShowReceiveModal(false)} title={`Record Acceptance (${selectedDispatch.challanNumber})`}>
          <form onSubmit={(e) => { e.preventDefault(); receiveMutation.mutate() }} className="space-y-3 text-left">
            <ClayInput label="Accepted Quantity (L)" type="number" step="0.1" value={accQty} onChange={(e) => setAccQty(e.target.value)} required />
            <ClayInput label="Rejected Quantity (L)" type="number" step="0.1" value={rejQty} onChange={(e) => setRejQty(e.target.value)} />
            <p className="text-xs font-semibold text-[#817A75]">
              Dispatched: {selectedDispatch.dispatchedQuantityLiters} L • Computed Shortage:{' '}
              {Math.max(0, Number(selectedDispatch.dispatchedQuantityLiters || 0) - Number(accQty || 0) - Number(rejQty || 0)).toFixed(3)} L
            </p>
            <div className="grid grid-cols-2 gap-2">
              <ClayInput label="Accepted FAT % (Optional)" type="number" step="0.1" value={accFat} onChange={(e) => setAccFat(e.target.value)} />
              <ClayInput label="Accepted SNF % (Optional)" type="number" step="0.1" value={accSnf} onChange={(e) => setAccSnf(e.target.value)} />
            </div>
            <ClayInput label="Rejection / Shortage Remarks" value={rejNotes} onChange={(e) => setRejNotes(e.target.value)} />
            <ClayInput label="Quality / Sour Deduction (₹)" type="number" step="0.01" value={dedAmt} onChange={(e) => setDedAmt(e.target.value)} />
            <div className="flex justify-end gap-2 pt-2">
              <ClayButton variant="ghost" type="button" onClick={() => setShowReceiveModal(false)}>Cancel</ClayButton>
              <ClayButton variant="primary" type="submit" isLoading={receiveMutation.isPending}>Save Acceptance</ClayButton>
            </div>
          </form>
        </ClayModal>
      )}

      {selectedDispatch && showSettleModal && (
        <ClayModal isOpen={showSettleModal} onClose={() => setShowSettleModal(false)} title={`Settle Bulk Dispatch (${selectedDispatch.challanNumber})`}>
          <form onSubmit={(e) => { e.preventDefault(); settleMutation.mutate() }} className="space-y-3 text-left">
            <ClayInput label="Settlement Amount (₹)" type="number" step="0.01" value={settleAmt} onChange={(e) => setSettleAmt(e.target.value)} required />
            <ClaySelect
              label="Channel"
              value={settleChannel}
              onChange={(e) => setSettleChannel(e.target.value as any)}
              options={[
                { label: 'Bank Transfer / NEFT', value: 'BANK_TRANSFER' },
                { label: 'UPI', value: 'UPI' },
                { label: 'Cash', value: 'CASH' },
                { label: 'Cheque', value: 'CHEQUE' },
              ]}
            />
            <ClayInput label="Bank / Payment Reference" value={settleRef} onChange={(e) => setSettleRef(e.target.value)} required />
            <div className="flex justify-end gap-2 pt-2">
              <ClayButton variant="ghost" type="button" onClick={() => setShowSettleModal(false)}>Cancel</ClayButton>
              <ClayButton variant="primary" type="submit" isLoading={settleMutation.isPending}>Confirm Receipt</ClayButton>
            </div>
          </form>
        </ClayModal>
      )}

      {cancelDispatchTarget && (
        <ClayModal isOpen={Boolean(cancelDispatchTarget)} onClose={() => setCancelDispatchTarget(null)} title={`Cancel Dispatch (${cancelDispatchTarget.challanNumber})`}>
          <form onSubmit={(e) => { e.preventDefault(); cancelDispatchMutation.mutate() }} className="space-y-3 text-left">
            <p className="text-xs text-[#817A75]">
              Cancelling this unsettled dispatch restores any linked milk tank/batch stock via a compensating reversal movement.
            </p>
            <ClayInput label="Cancellation Reason *" value={cancelDispatchReason} onChange={(e) => setCancelDispatchReason(e.target.value)} required />
            <div className="flex justify-end gap-2 pt-2">
              <ClayButton variant="ghost" type="button" onClick={() => setCancelDispatchTarget(null)}>Close</ClayButton>
              <ClayButton variant="primary" type="submit" isLoading={cancelDispatchMutation.isPending}>Confirm Cancellation</ClayButton>
            </div>
          </form>
        </ClayModal>
      )}

      <DocumentPrintModal
        document={printDoc}
        onClose={() => setPrintDoc(null)}
        onDownloadPdf={() =>
          void api.reports.downloadFormattedReport('/reports/milk-sales', 'pdf', { locale: lang })
        }
        onDownloadExcel={() =>
          void api.reports.downloadFormattedReport('/reports/milk-sales', 'xlsx', { locale: lang })
        }
      />
    </div>
  )
}
