import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import type { MilkCollectionTransaction, DairyMilkSaleRecord } from '@/types'
import {
  ClayCard,
  ClayButton,
  ClayBadge,
  ClayInput,
  ClaySelect,
  ClayModal,
  ConfirmationModal,
  ClayAlert,
  ClayTable,
  Column,
} from '@/components/ui'
import { CowVisual, BuffaloVisual, MilkCanVisual } from '@/assets/illustrations'
import { Droplet, Search, Filter, Edit3, Shield, Receipt, Download, Clock, ShoppingBag } from 'lucide-react'

const formatNumber = (value: number | null | undefined, decimals: number): string | null => {
  if (value === null || value === undefined || value === ('' as unknown)) return null
  const num = Number(value)
  return Number.isFinite(num) ? num.toFixed(decimals) : null
}

const formatMetric = (value: number | null | undefined, decimals: number, suffix = ''): string => {
  const formatted = formatNumber(value, decimals)
  return formatted !== null ? `${formatted}${suffix}` : '—'
}

const formatCurrency = (value: number | null | undefined, suffix = ''): string => {
  const formatted = formatNumber(value, 2)
  return formatted !== null ? `₹${formatted}${suffix}` : '—'
}

export const MilkCollectionRegister: React.FC = () => {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  const [activeRegisterTab, setActiveRegisterTab] = useState<'INTAKE' | 'DAIRY_SALES'>('INTAKE')
  const [searchCustomer, setSearchCustomer] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('ALL')
  const [shiftFilter, setShiftFilter] = useState('ALL')

  const [selectedTxn, setSelectedTxn] = useState<MilkCollectionTransaction | null>(null)
  const [showDetailModal, setShowDetailModal] = useState(false)
  const [showAdjustModal, setShowAdjustModal] = useState(false)

  const [newWeightInput, setNewWeightInput] = useState('')
  const [adjustReason, setAdjustReason] = useState('')
  const [adjustError, setAdjustError] = useState('')
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)

  const { data: transactions = [], isLoading } = useQuery({
    queryKey: ['collectionTransactions', user?.dairyId],
    queryFn: () => api.collections.getTransactions(),
  })

  const { data: dairySales = [], isLoading: isSalesLoading } = useQuery({
    queryKey: ['dairyMilkSales', user?.dairyId],
    queryFn: () => api.sales.getSales(),
    enabled: activeRegisterTab === 'DAIRY_SALES',
  })

  // Adjustment mutation
  const adjustMutation = useMutation({
    mutationFn: ({ txnId, newWeight, reason }: { txnId: string; newWeight: number; reason: string }) =>
      api.collections.adjustTransaction(txnId, newWeight, reason, user?.fullName || 'Dairy Admin'),
    onSuccess: (updatedTxn) => {
      queryClient.invalidateQueries({ queryKey: ['collectionTransactions', user?.dairyId] })
      queryClient.invalidateQueries({ queryKey: ['customerLedger', user?.dairyId] })
      queryClient.invalidateQueries({ queryKey: ['dashboardSummary', user?.dairyId] })
      setShowAdjustModal(false)
      setShowDetailModal(false)
      setNewWeightInput('')
      setAdjustReason('')
      setNotice({
        type: 'success',
        message: `Transaction ${updatedTxn.transactionId} adjusted non-destructively. Customer ledger was updated and auditable diff recorded.`,
      })
    },
    onError: (err: any) => {
      setAdjustError(err.message || 'Failed to adjust collection record')
    },
  })

  const filteredTransactions = transactions.filter((t) => {
    const query = searchCustomer.toLowerCase()
    const matchesSearch =
      (t.customerName || '').toLowerCase().includes(query) ||
      (t.customerCode || '').toLowerCase().includes(query) ||
      (t.transactionId || '').toLowerCase().includes(query)

    const matchesCat = categoryFilter === 'ALL' || t.milkCategory === categoryFilter
    const matchesShift = shiftFilter === 'ALL' || t.shift === shiftFilter

    return matchesSearch && matchesCat && matchesShift
  })

  const columns: Column<MilkCollectionTransaction>[] = [
    {
      key: 'transactionId',
      header: 'Txn ID / Shift',
      render: (r) => (
        <div>
          <span className="font-mono font-bold text-xs text-[#211B18]">{r.transactionId}</span>
          <p className="text-[11px] text-[#817A75] mt-0.5">
            {r.date} • <span className="font-semibold text-[#FF6A00]">{r.shift}</span>
          </p>
        </div>
      ),
    },
    {
      key: 'customerName',
      header: 'Farmer Details',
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
      key: 'milkCategory',
      header: 'Category',
      render: (r) => (
        <ClayBadge
          variant={r.milkCategory === 'COW' ? 'cow' : 'buffalo'}
          icon={r.milkCategory === 'COW' ? <CowVisual size={14} /> : <BuffaloVisual size={14} />}
        >
          {r.milkCategory}
        </ClayBadge>
      ),
    },
    {
      key: 'weightLiters',
      header: 'Weight / Quality',
      render: (r) => {
        const clrFormatted = formatNumber(r.clrDensity, 1)
        return (
          <div>
            <span className="font-black text-xs text-[#211B18]">{formatMetric(r.weightLiters, 2, ' L')}</span>
            <p className="text-[10px] text-[#817A75] mt-0.5">
              Fat: <span className="font-semibold text-[#211B18]">{formatMetric(r.fatPercentage, 1, '%')}</span> • SNF:{' '}
              <span className="font-semibold text-[#211B18]">{formatMetric(r.snfPercentage, 1, '%')}</span>
              {clrFormatted !== null ? ` • CLR: ${clrFormatted}` : ''}
            </p>
            {(r.weightSource || r.fatSource || r.snfSource) && (
              <p className="text-[9px] font-mono text-[#817A75]">
                Src: {r.weightSource || 'M'}/{r.fatSource || 'M'}/{r.snfSource || 'M'}
              </p>
            )}
          </div>
        )
      },
    },
    {
      key: 'totalAmount',
      header: 'Rate / Amount',
      render: (r) => (
        <div>
          <span className="font-black text-xs text-[#FF6A00]">{formatCurrency(r.totalAmount)}</span>
          <p className="text-[10px] text-[#817A75] mt-0.5">
            @ {formatCurrency(r.appliedRatePerLiter, '/L')} (v{r.rateChartVersion})
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Audit Status',
      render: (r) => (
        <ClayBadge variant={r.status === 'CONFIRMED' ? 'approved' : 'warning'}>
          {r.status}
        </ClayBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          <ClayButton
            variant="ghost"
            size="sm"
            onClick={() => {
              setSelectedTxn(r)
              setShowDetailModal(true)
            }}
          >
            Receipt
          </ClayButton>
          <ClayButton
            variant="secondary"
            size="sm"
            onClick={() => {
              setSelectedTxn(r)
              setNewWeightInput(r.weightLiters != null ? String(r.weightLiters) : '')
              setShowAdjustModal(true)
            }}
            leftIcon={<Edit3 size={12} />}
          >
            Adjust
          </ClayButton>
        </div>
      ),
    },
  ]

  const salesColumns: Column<DairyMilkSaleRecord>[] = [
    {
      key: 'saleCode',
      header: 'Sale Ref / Shift',
      render: (s) => (
        <div>
          <span className="font-mono font-bold text-xs text-[#211B18]">{s.saleCode}</span>
          <p className="text-[11px] text-[#817A75] mt-0.5">
            {s.businessDate} • <span className="font-semibold text-[#FF6A00]">{s.shift}</span>
          </p>
        </div>
      ),
    },
    {
      key: 'cardUid',
      header: 'Dairy Debit Card / Buyer',
      render: (s) => (
        <div>
          <span className="font-mono font-bold text-xs text-[#FF6A00] bg-[#FFE9DC] px-2 py-0.5 rounded">
            {s.cardUid}
          </span>
          <span className="font-bold text-[#211B18] text-xs ml-2">{s.holderName || s.issuedLabel || 'Dairy Buyer'}</span>
          {s.linkedCustomerName && (
            <p className="text-[10px] text-[#817A75] mt-0.5">Linked Debit: {s.linkedCustomerCode} ({s.linkedCustomerName})</p>
          )}
        </div>
      ),
    },
    {
      key: 'milkCategory',
      header: 'Category / Qty',
      render: (s) => {
        const fatFormatted = formatNumber(s.fatPercentage, 1)
        const snfFormatted = formatNumber(s.snfPercentage, 1)
        return (
          <div className="text-xs">
            <span className="font-bold">{s.milkCategory}</span> • {formatMetric(s.quantityLiters, 2, ' L')}
            {fatFormatted !== null && (
              <p className="text-[10px] text-[#817A75]">
                Fat {fatFormatted}% {snfFormatted !== null ? `/ SNF ${snfFormatted}%` : ''}
              </p>
            )}
          </div>
        )
      },
    },
    {
      key: 'totalAmount',
      header: 'Sale Rate / Debit Value',
      render: (s) => (
        <div>
          <span className="font-black text-xs text-rose-600">{formatCurrency(s.totalAmount)}</span>
          <p className="text-[10px] text-[#817A75]">@ {formatCurrency(s.appliedRatePerLiter, '/L')}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Ledger Status',
      render: (s) => <ClayBadge variant="approved">{s.transactionStatus}</ClayBadge>,
    },
  ]

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Droplet size={28} className="text-[#FF6A00]" />
            <h1 className="text-2xl font-black text-[#211B18] tracking-tight">Milk Collection & Sales Register</h1>
          </div>
          <p className="text-xs text-[#817A75] mt-1 font-medium">
            Granular farmer procurement intake with sensor provenance and separate Dairy Milk Sales via Debit RFID cards.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <ClayButton
            variant={activeRegisterTab === 'INTAKE' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setActiveRegisterTab('INTAKE')}
            leftIcon={<Droplet size={14} />}
          >
            Farmer Procurement
          </ClayButton>
          <ClayButton
            variant={activeRegisterTab === 'DAIRY_SALES' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setActiveRegisterTab('DAIRY_SALES')}
            leftIcon={<ShoppingBag size={14} />}
          >
            Dairy Sales / RFID Debit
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

      {/* Financial Security Rule Banner */}
      <div className="p-4 bg-white rounded-xl border border-[#F1E7E0] flex items-start gap-3 shadow-xs text-xs text-[#817A75] leading-relaxed">
        <Shield size={18} className="text-[#FF6A00] shrink-0 mt-0.5" />
        <div>
          <span className="font-bold text-[#211B18]">Non-Destructive Adjustment Rule: </span>
          Milk collection entries are never overwritten or deleted. Any calibration correction or quantity adjustment
          is captured as an audited delta with an authorized reason, and an adjusting credit/debit is automatically
          posted to the customer's server-authoritative ledger.
        </div>
      </div>

      {/* Filter and Search */}
      <ClayCard className="!p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <ClayInput
            placeholder="Search by farmer name, code, txn ID..."
            value={searchCustomer}
            onChange={(e) => setSearchCustomer(e.target.value)}
            leftIcon={<Search size={16} />}
          />

          <ClaySelect
            options={[
              { label: 'All Milk Categories', value: 'ALL' },
              { label: 'Cow Milk Only', value: 'COW' },
              { label: 'Buffalo Milk Only', value: 'BUFFALO' },
            ]}
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          />

          <ClaySelect
            options={[
              { label: 'All Shifts', value: 'ALL' },
              { label: 'Morning Shift', value: 'MORNING' },
              { label: 'Evening Shift', value: 'EVENING' },
            ]}
            value={shiftFilter}
            onChange={(e) => setShiftFilter(e.target.value)}
          />
        </div>
      </ClayCard>

      {/* Register Table */}
      {activeRegisterTab === 'INTAKE' ? (
        <ClayCard className="!p-0 overflow-hidden">
          <ClayTable
            columns={columns}
            data={filteredTransactions}
            keyExtractor={(t) => t.id}
            isLoading={isLoading}
            emptyMessage="No collection transactions found"
            emptySubtext="Intake transactions from smart kiosks will populate this register."
          />
        </ClayCard>
      ) : (
        <ClayCard className="!p-0 overflow-hidden">
          <ClayTable
            columns={salesColumns}
            data={dairySales}
            keyExtractor={(s) => s.id}
            isLoading={isSalesLoading}
            emptyMessage="No dairy milk debit sales recorded yet"
            emptySubtext="Scan a Special Dairy Milk Debit RFID card at a collection kiosk to record outward dairy milk sales."
          />
        </ClayCard>
      )}

      {/* Transaction Receipt Modal */}
      {selectedTxn && (
        <ClayModal
          isOpen={showDetailModal}
          onClose={() => setShowDetailModal(false)}
          title={`Intake Receipt: ${selectedTxn.transactionId}`}
          subtitle={`Recorded on ${new Date(selectedTxn.timestamp).toLocaleString()}`}
        >
          <div className="space-y-4 text-left">
            <div className="p-4 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC]">
              <div className="flex items-center justify-between pb-2 border-b border-[#F1E7E0]/60 text-xs">
                <span className="text-[#817A75]">Farmer:</span>
                <span className="font-bold text-[#211B18]">
                  {selectedTxn.customerName} ({selectedTxn.customerCode})
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 mt-3 text-xs">
                <div>
                  <span className="text-[#817A75]">Milk Category:</span>
                  <p className="font-bold text-[#211B18] mt-0.5">{selectedTxn.milkCategory}</p>
                </div>
                <div>
                  <span className="text-[#817A75]">Quantity Taken:</span>
                  <p className="font-extrabold text-[#211B18] text-base mt-0.5">
                    {formatMetric(selectedTxn.weightLiters, 1, ' L')}
                  </p>
                </div>
                <div>
                  <span className="text-[#817A75]">Fat / SNF / CLR:</span>
                  <p className="font-bold text-[#211B18] mt-0.5">
                    {formatMetric(selectedTxn.fatPercentage, 1, '%')} / {formatMetric(selectedTxn.snfPercentage, 1, '%')}
                    {formatNumber(selectedTxn.clrDensity, 1) !== null
                      ? ` / CLR ${formatNumber(selectedTxn.clrDensity, 1)}`
                      : ''}
                    {formatNumber(selectedTxn.temperatureCelsius, 1) !== null
                      ? ` (${formatNumber(selectedTxn.temperatureCelsius, 1)}°C)`
                      : ''}
                  </p>
                </div>
                <div>
                  <span className="text-[#817A75]">Applied Rate:</span>
                  <p className="font-bold text-[#211B18] mt-0.5">
                    {formatCurrency(selectedTxn.appliedRatePerLiter, '/L')}
                  </p>
                </div>
                <div className="col-span-2 grid grid-cols-2 gap-2 pt-2 border-t border-[#F1E7E0]/60 text-[11px]">
                  <div>
                    <span className="text-[#817A75]">Measurement Sources:</span>
                    <p className="font-mono font-semibold text-[#211B18]">
                      Wt: {selectedTxn.weightSource || 'MANUAL'} • Fat: {selectedTxn.fatSource || 'MANUAL'} • SNF: {selectedTxn.snfSource || 'MANUAL'}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#817A75]">Capture vs Server Sync:</span>
                    <p className="font-mono text-[#211B18]">
                      Dev: {selectedTxn.deviceCapturedAt ? new Date(selectedTxn.deviceCapturedAt).toLocaleString() : '—'}
                      {selectedTxn.serverReceivedAt ? ` | Srv: ${new Date(selectedTxn.serverReceivedAt).toLocaleString()}` : ''}
                    </p>
                  </div>
                </div>
                {selectedTxn.manualOverride && (
                  <div className="col-span-2 p-2 bg-amber-50 border border-amber-200 rounded-lg text-[11px] text-amber-900">
                    <strong>Manual Override Logged:</strong> {selectedTxn.overrideReason || 'Operator overrode hardware reading'}
                  </div>
                )}
                <div className="col-span-2 pt-2 border-t border-[#F1E7E0]/60 flex items-center justify-between">
                  <span className="font-bold text-sm text-[#211B18]">Total Value Credited:</span>
                  <span className="font-black text-lg text-[#FF6A00]">
                    {formatCurrency(selectedTxn.totalAmount)}
                  </span>
                </div>
              </div>
            </div>

            {selectedTxn.adjustment && (
              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs">
                <div className="flex items-center gap-1 font-bold text-amber-900 mb-1">
                  <Shield size={14} />
                  <span>Audited Correction History</span>
                </div>
                <p className="text-[11px] text-amber-800">
                  Adjusted from {selectedTxn.adjustment.originalWeight}L (₹{selectedTxn.adjustment.originalAmount}) on{' '}
                  {new Date(selectedTxn.adjustment.adjustedAt).toLocaleString()} by {selectedTxn.adjustment.adjustedBy}.
                </p>
                <p className="text-[11px] font-semibold text-amber-900 mt-1">
                  Reason: {selectedTxn.adjustment.reason}
                </p>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#F1E7E0]">
              <ClayButton variant="ghost" size="md" onClick={() => setShowDetailModal(false)}>
                Close
              </ClayButton>
            </div>
          </div>
        </ClayModal>
      )}

      {/* Non-Destructive Adjustment Modal */}
      {selectedTxn && (
        <ClayModal
          isOpen={showAdjustModal}
          onClose={() => setShowAdjustModal(false)}
          title={`Adjust Transaction ${selectedTxn.transactionId}`}
          subtitle={`Current: ${selectedTxn.weightLiters}L • ₹${selectedTxn.totalAmount}`}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const weightNum = parseFloat(newWeightInput)
              if (isNaN(weightNum) || weightNum <= 0) {
                setAdjustError('Please enter a valid positive weight in liters')
                return
              }
              if (!adjustReason || adjustReason.trim().length < 5) {
                setAdjustError('Authorized reason is required (minimum 5 characters)')
                return
              }
              setAdjustError('')
              adjustMutation.mutate({
                txnId: selectedTxn.id,
                newWeight: weightNum,
                reason: adjustReason,
              })
            }}
            className="space-y-4 text-left"
          >
            {adjustError && <ClayAlert type="danger" message={adjustError} />}

            <ClayInput
              label="Corrected Weight (Liters)"
              type="number"
              step="0.1"
              value={newWeightInput}
              onChange={(e) => setNewWeightInput(e.target.value)}
              required
            />

            <ClayInput
              label="Mandatory Authorized Reason"
              placeholder="e.g. Weighing scale calibration offset confirmed by supervisor"
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              required
            />

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#F1E7E0]">
              <ClayButton variant="ghost" size="md" type="button" onClick={() => setShowAdjustModal(false)}>
                Cancel
              </ClayButton>
              <ClayButton variant="primary" size="md" type="submit" isLoading={adjustMutation.isPending}>
                Apply Audited Correction
              </ClayButton>
            </div>
          </form>
        </ClayModal>
      )}
    </div>
  )
}
