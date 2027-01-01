import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import type { DairyBill } from '@/types'
import { formatFixed, getBillBadgeVariant, toFiniteNumber } from '@/utils/billing'
import {
  ClayCard,
  ClayButton,
  ClayBadge,
  ClayModal,
  ConfirmationModal,
  ClayAlert,
  ClayInput,
  ClaySelect,
  ClayTable,
  Column,
} from '@/components/ui'
import { FileText, PlusCircle, CheckCircle2, Download, Printer, Shield, Calendar, DollarSign, Ban } from 'lucide-react'

export const BillingManagement: React.FC = () => {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  const [showGenerateModal, setShowGenerateModal] = useState(false)
  const [selectedBill, setSelectedBill] = useState<DairyBill | null>(null)
  const [showStatementModal, setShowStatementModal] = useState(false)

  const { data: selectedBillDetail, isLoading: isBillDetailLoading } = useQuery({
    queryKey: ['dairyBillDetail', selectedBill?.id],
    queryFn: () => api.billing.getBillById(selectedBill!.id),
    enabled: Boolean(showStatementModal && selectedBill?.id),
  })

  // Dynamic default fortnight based on current date (fixes DA-BUG-023)
  const defaultFortnight = (() => {
    const now = new Date()
    const y = now.getFullYear()
    const m = now.getMonth()
    const mm = String(m + 1).padStart(2, '0')
    const monthName = now.toLocaleString('en-US', { month: 'long' })
    if (now.getDate() <= 15) {
      return { start: `${y}-${mm}-01`, end: `${y}-${mm}-15`, label: `Early ${monthName} ${y} (Fortnightly)` }
    }
    const lastDay = new Date(y, m + 1, 0).getDate()
    return { start: `${y}-${mm}-16`, end: `${y}-${mm}-${String(lastDay).padStart(2, '0')}`, label: `Late ${monthName} ${y} (Fortnightly)` }
  })()

  // Bill Generation State
  const [targetCustomerId, setTargetCustomerId] = useState('')
  const [periodStart, setPeriodStart] = useState(defaultFortnight.start)
  const [periodEnd, setPeriodEnd] = useState(defaultFortnight.end)
  const [cycleType, setCycleType] = useState<'DAILY' | 'TEN_DAY' | 'FIFTEEN_DAY' | 'CALENDAR_MONTH' | 'CUSTOM_PERIOD'>('FIFTEEN_DAY')
  const [applyAdvanceRecovery, setApplyAdvanceRecovery] = useState(true)
  const [cycleName, setCycleName] = useState(defaultFortnight.label)
  const [genError, setGenError] = useState('')
  const [cancelReason, setCancelReason] = useState('')
  const [showCancelModal, setShowCancelModal] = useState(false)
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)

  const { data: bills = [], isLoading } = useQuery({
    queryKey: ['dairyBills'],
    queryFn: () => api.billing.getBills(),
  })

  const { data: customers = [] } = useQuery({
    queryKey: ['customers'],
    queryFn: () => api.customers.getAll(),
  })

  // Bill generation mutation
  const generateMutation = useMutation({
    mutationFn: (params: any) =>
      api.billing.generateBill(
        params.customerId,
        params.periodStart,
        params.periodEnd,
        params.cycleName,
        user?.fullName || 'Dairy Admin',
        {
          cycleType: params.cycleType,
          applyAdvanceRecovery: params.applyAdvanceRecovery,
        }
      ),
    onSuccess: (newBill) => {
      queryClient.invalidateQueries({ queryKey: ['dairyBills'] })
      queryClient.invalidateQueries({ queryKey: ['dashboardSummary'] })
      queryClient.invalidateQueries({ queryKey: ['advances'] })
      setShowGenerateModal(false)
      const netPayable = toFiniteNumber(newBill?.netPayableAmount, 0).toLocaleString('en-IN')
      setNotice({
        type: 'success',
        message: `Settlement bill ${newBill?.billNumber || ''} successfully generated for ${newBill?.customerName || 'Farmer'}. Net payable: ₹${netPayable}.`,
      })
    },
    onError: (err: any) => {
      setGenError(err.message || 'Failed to generate bill')
    },
  })

  const cancelBillMutation = useMutation({
    mutationFn: (params: { billId: string; reason: string }) =>
      api.billing.cancelBill(params.billId, params.reason),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['dairyBills'] })
      setShowCancelModal(false)
      setShowStatementModal(false)
      setCancelReason('')
      setNotice({ type: 'success', message: res?.message || 'Bill cancelled cleanly with audit trail.' })
    },
    onError: (err: any) => {
      setNotice({ type: 'danger', message: err.message || 'Failed to cancel bill.' })
    },
  })

  const columns: Column<DairyBill>[] = [
    {
      key: 'billNumber',
      header: 'Bill Number / Date',
      render: (r) => (
        <div>
          <span className="font-mono font-bold text-xs text-[#211B18]">{r.billNumber}</span>
          <p className="text-[10px] text-[#817A75] mt-0.5">
            Gen: {r.generatedAt ? new Date(r.generatedAt).toLocaleDateString() : '—'}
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
      key: 'period',
      header: 'Billing Cycle',
      render: (r) => (
        <div className="text-xs">
          <p className="font-semibold text-[#211B18]">{r.cycleName || 'Settlement Cycle'}</p>
          <p className="text-[10px] text-[#817A75]">
            {r.periodStart && r.periodEnd ? `${r.periodStart} to ${r.periodEnd}` : '—'}
          </p>
        </div>
      ),
    },
    {
      key: 'milkVolume',
      header: 'Milk Volume',
      render: (r) => (
        <div>
          <span className="font-black text-xs text-[#211B18]">{formatFixed(r.totalMilkVolumeLiters, 1)} L</span>
          <p className="text-[10px] text-[#817A75]">Gross: ₹{formatFixed(r.totalMilkAmount, 2)}</p>
        </div>
      ),
    },
    {
      key: 'feedDeduction',
      header: 'Feed Net / Adv. Inst.',
      render: (r) => {
        const feedNet = toFiniteNumber(r.feedNetDebit ?? r.totalFeedDeduction, 0)
        const advInst = toFiniteNumber(r.advanceInstallmentDebit, 0)
        return (
          <div className="text-xs">
            <span className={`font-bold ${feedNet >= 0 ? 'text-red-700' : 'text-emerald-700'}`}>
              {feedNet > 0 ? `- ₹${formatFixed(feedNet, 2)}` : feedNet < 0 ? `+ ₹${formatFixed(Math.abs(feedNet), 2)}` : '₹0.00'}
            </span>
            {advInst > 0 && (
              <p className="text-[10px] text-amber-800 font-semibold">Adv. Inst.: -₹{formatFixed(advInst, 2)}</p>
            )}
          </div>
        )
      },
    },
    {
      key: 'netPayable',
      header: 'Net / Paid / Due',
      render: (r) => (
        <div className="text-xs">
          <span className="font-black text-sm text-[#FF6A00]">
            ₹{toFiniteNumber(r.netPayableAmount, 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </span>
          <p className="text-[10px] text-[#817A75]">
            Paid: ₹{formatFixed(r.amountPaid, 2)} • Due: ₹{formatFixed(r.remainingPayable, 2)}
          </p>
          {(r.isNegativeBalance || toFiniteNumber(r.amountDueToDairy, 0) > 0) && (
            <p className="text-[10px] font-bold text-red-700">
              Due to Dairy: ₹{formatFixed(r.amountDueToDairy ?? Math.abs(toFiniteNumber(r.closingBalance, 0)), 2)}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Bill & Payment',
      render: (r) => (
        <div className="flex flex-col gap-1">
          <ClayBadge variant={getBillBadgeVariant(r.billStatus || r.status)}>
            {r.billStatus || r.status}
          </ClayBadge>
          <ClayBadge variant={getBillBadgeVariant(r.paymentStatus || 'UNPAID')}>
            {r.paymentStatus || 'UNPAID'}
          </ClayBadge>
        </div>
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
              setSelectedBill(r)
              setShowStatementModal(true)
            }}
            leftIcon={<FileText size={12} />}
          >
            Statement
          </ClayButton>
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <FileText size={28} className="text-[#FF6A00]" />
            <h1 className="text-2xl font-black text-[#211B18] tracking-tight">Billing & Settlement</h1>
          </div>
          <p className="text-xs text-[#817A75] mt-1 font-medium">
            Fortnightly settlement cycle management, automated feed deduction reconciliation, and formal payout statements.
          </p>
        </div>

        <ClayButton
          variant="primary"
          size="sm"
          onClick={() => {
            setTargetCustomerId(customers[0]?.id || '')
            setShowGenerateModal(true)
          }}
          leftIcon={<PlusCircle size={16} />}
        >
          Generate Fortnightly Bill
        </ClayButton>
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

      {/* Duplicate Protection Notice */}
      <div className="p-4 bg-white rounded-xl border border-[#F1E7E0] flex items-start gap-3 shadow-xs text-xs text-[#817A75] leading-relaxed">
        <Shield size={18} className="text-[#FF6A00] shrink-0 mt-0.5" />
        <div>
          <span className="font-bold text-[#211B18]">Duplicate Bill Prevention Policy: </span>
          The backend enforces transactional uniqueness. Attempting to issue a bill for a farmer who already has an
          active or settled bill for the overlapping period will be strictly rejected.
        </div>
      </div>

      {/* Bills Table */}
      <ClayCard className="!p-0 overflow-hidden">
        <ClayTable
          columns={columns}
          data={bills}
          keyExtractor={(b) => b.id}
          isLoading={isLoading}
          emptyMessage="No billing statements generated"
          emptySubtext="Generate a fortnightly bill to initiate payments."
        />
      </ClayCard>

      {/* Statement Modal */}
      {selectedBill && (
        <ClayModal
          isOpen={showStatementModal}
          onClose={() => setShowStatementModal(false)}
          title={`Settlement Statement: ${selectedBill.billNumber}`}
          subtitle={`${selectedBill.cycleName} • Generated ${new Date(selectedBill.generatedAt).toLocaleDateString()}`}
        >
          <div className="space-y-4 text-left">
            <div className="p-4 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC] text-xs">
              <div className="flex items-center justify-between pb-2 border-b border-[#F1E7E0]/60">
                <span className="text-[#817A75]">Farmer Name / Code:</span>
                <span className="font-bold text-[#211B18]">
                  {selectedBill.customerName} ({selectedBill.customerCode})
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-[#F1E7E0]/60">
                <span className="text-[#817A75]">Settlement Period:</span>
                <span className="font-semibold text-[#211B18]">
                  {selectedBill.periodStart && selectedBill.periodEnd
                    ? `${selectedBill.periodStart} to ${selectedBill.periodEnd}`
                    : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-[#F1E7E0]/60">
                <span className="text-[#817A75]">Opening Balance:</span>
                <span className={`font-bold ${toFiniteNumber(selectedBill.openingBalance, 0) < 0 ? 'text-red-700' : 'text-[#211B18]'}`}>
                  ₹{formatFixed(selectedBill.openingBalance, 2)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-[#F1E7E0]/60">
                <span className="text-[#817A75]">Gross Milk Volume:</span>
                <span className="font-bold text-[#211B18]">{formatFixed(selectedBill.totalMilkVolumeLiters, 1)} Liters</span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-[#F1E7E0]/60">
                <span className="text-[#817A75]">Gross Milk Value:</span>
                <span className="font-bold text-emerald-700">₹{formatFixed(selectedBill.totalMilkAmount, 2)}</span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-[#F1E7E0]/60">
                <span className="text-[#817A75]">Feed Credit Purchases (Gross):</span>
                <span className="font-bold text-red-700">- ₹{formatFixed(selectedBill.feedPurchasesDebit ?? selectedBill.totalFeedDeduction, 2)}</span>
              </div>
              {toFiniteNumber(selectedBill.feedRepaymentCredits, 0) > 0 && (
                <div className="flex items-center justify-between py-1.5 border-b border-[#F1E7E0]/60">
                  <span className="text-[#817A75]">Add: Feed Repayment Credits:</span>
                  <span className="font-bold text-emerald-700">+ ₹{formatFixed(selectedBill.feedRepaymentCredits, 2)}</span>
                </div>
              )}
              {toFiniteNumber(selectedBill.feedReturnCredits, 0) > 0 && (
                <div className="flex items-center justify-between py-1.5 border-b border-[#F1E7E0]/60">
                  <span className="text-[#817A75]">Add: Feed Return Credits:</span>
                  <span className="font-bold text-emerald-700">+ ₹{formatFixed(selectedBill.feedReturnCredits, 2)}</span>
                </div>
              )}
              <div className="flex items-center justify-between py-1.5 border-b border-[#F1E7E0]/60">
                <span className="text-[#817A75]">Net Feed Deduction:</span>
                <span className="font-bold text-red-700">
                  ₹{formatFixed(selectedBill.feedNetDebit ?? selectedBill.totalFeedDeduction, 2)}
                </span>
              </div>
              {toFiniteNumber(selectedBill.advanceInstallmentDebit, 0) > 0 && (
                <div className="flex items-center justify-between py-1.5 border-b border-[#F1E7E0]/60">
                  <span className="text-[#817A75]">Less: Scheduled Advance Installment:</span>
                  <span className="font-bold text-red-700">- ₹{formatFixed(selectedBill.advanceInstallmentDebit, 2)}</span>
                </div>
              )}
              {toFiniteNumber(selectedBill.settledPayoutsAmount, 0) > 0 && (
                <div className="flex items-center justify-between py-1.5 border-b border-[#F1E7E0]/60">
                  <span className="text-[#817A75]">Less: Previous Settled Payouts:</span>
                  <span className="font-bold text-amber-800">- ₹{formatFixed(selectedBill.settledPayoutsAmount, 2)}</span>
                </div>
              )}
              {toFiniteNumber(selectedBill.pendingPayoutReservations, 0) > 0 && (
                <div className="flex items-center justify-between py-1.5 border-b border-[#F1E7E0]/60">
                  <span className="text-[#817A75]">Pending Batch Reservations (Not Settled):</span>
                  <span className="font-bold text-amber-700">₹{formatFixed(selectedBill.pendingPayoutReservations, 2)}</span>
                </div>
              )}
              <div className="flex items-center justify-between py-1.5 border-b border-[#F1E7E0]/60">
                <span className="text-[#817A75]">Closing Ledger Balance:</span>
                <span className={`font-bold ${toFiniteNumber(selectedBill.closingBalance, 0) < 0 ? 'text-red-700' : 'text-[#211B18]'}`}>
                  ₹{formatFixed(selectedBill.closingBalance ?? selectedBill.netPayableAmount, 2)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-[#F1E7E0]/60">
                <span className="text-[#817A75]">Net Payable to Farmer:</span>
                <span className="font-black text-[#FF6A00]">
                  ₹{formatFixed(selectedBill.netPayableAmount, 2)}
                </span>
              </div>
              {(selectedBill.isNegativeBalance || toFiniteNumber(selectedBill.amountDueToDairy, 0) > 0) && (
                <div className="flex items-center justify-between py-1.5 border-b border-[#F1E7E0]/60">
                  <span className="text-red-700 font-bold">Amount Due to Dairy (Carry-Forward):</span>
                  <span className="font-black text-red-700">
                    ₹{formatFixed(selectedBill.amountDueToDairy ?? Math.abs(toFiniteNumber(selectedBill.closingBalance, 0)), 2)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between py-1.5 border-b border-[#F1E7E0]/60">
                <span className="text-[#817A75]">Amount Paid ({selectedBill.paymentStatus}):</span>
                <span className="font-bold text-emerald-700">₹{formatFixed(selectedBill.amountPaid, 2)}</span>
              </div>
              <div className="flex items-center justify-between pt-2">
                <span className="text-sm font-bold text-[#211B18]">Remaining Balance Due:</span>
                <span className="text-lg font-black text-[#211B18]">
                  ₹{formatFixed(selectedBill.remainingPayable, 2)}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#211B18]">Date-Wise Itemized Statement</span>
                <span className="text-[11px] text-[#817A75]">
                  {isBillDetailLoading ? 'Loading line items...' : `${(selectedBillDetail?.items || []).length} entries`}
                </span>
              </div>
              <div className="max-h-56 overflow-y-auto border border-[#F1E7E0] rounded-xl">
                <table className="w-full text-[11px] text-left">
                  <thead className="bg-[#FFF5EE] text-[#817A75] uppercase sticky top-0">
                    <tr>
                      <th className="px-2.5 py-1.5">Date</th>
                      <th className="px-2.5 py-1.5">Type</th>
                      <th className="px-2.5 py-1.5">Qty / Quality</th>
                      <th className="px-2.5 py-1.5 text-right">Rate</th>
                      <th className="px-2.5 py-1.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1E7E0]">
                    {(selectedBillDetail?.items || []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-4 text-center text-[#817A75]">
                          {isBillDetailLoading ? 'Fetching statement items...' : 'No itemized rows recorded for this bill.'}
                        </td>
                      </tr>
                    ) : (
                      (selectedBillDetail?.items || []).map((item) => (
                        <tr key={item.id}>
                          <td className="px-2.5 py-1.5 font-mono text-[#211B18]">
                            {item.itemDate}
                            {item.shiftType ? ` (${item.shiftType.slice(0, 1)})` : ''}
                          </td>
                          <td className="px-2.5 py-1.5 text-[#211B18]">
                            {item.itemType.replace(/_/g, ' ')}
                            {item.milkCategory ? ` • ${item.milkCategory}` : ''}
                          </td>
                          <td className="px-2.5 py-1.5 text-[#817A75]">
                            {item.itemType === 'MILK_COLLECTION'
                              ? `${Number(item.quantity).toFixed(1)} ${item.measurementUnit} (${item.fatPercentage ?? '—'}/${item.snfPercentage ?? '—'})`
                              : item.description || 'Ledger entry'}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono">
                            {item.ratePerUnit != null ? `₹${Number(item.ratePerUnit).toFixed(2)}` : '—'}
                          </td>
                          <td className={`px-2.5 py-1.5 text-right font-bold ${item.direction === 'DEBIT' ? 'text-red-700' : 'text-emerald-700'}`}>
                            {item.direction === 'DEBIT' ? '-' : '+'}₹{Number(item.amount).toFixed(2)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-[#F1E7E0]">
              <div className="flex items-center gap-1.5">
                <ClayBadge variant={getBillBadgeVariant(selectedBill.billStatus || selectedBill.status)}>
                  Bill: {selectedBill.billStatus || selectedBill.status}
                </ClayBadge>
                <ClayBadge variant={getBillBadgeVariant(selectedBill.paymentStatus)}>
                  Pay: {selectedBill.paymentStatus}
                </ClayBadge>
              </div>

              <div className="flex items-center gap-2">
                {selectedBill.billStatus !== 'CANCELLED' && Number(selectedBill.amountPaid || 0) <= 0 && (
                  <ClayButton
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowCancelModal(true)}
                    leftIcon={<Ban size={14} className="text-red-600" />}
                  >
                    <span className="text-red-600">Cancel Bill</span>
                  </ClayButton>
                )}
                <ClayButton
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    try {
                      await api.billing.downloadPdf(selectedBill.id, selectedBill.billNumber)
                    } catch (err: any) {
                      setNotice({ type: 'danger', message: err?.message || 'Unable to generate bill PDF.' })
                    }
                  }}
                  leftIcon={<Printer size={14} />}
                >
                  Print / PDF
                </ClayButton>
                <ClayButton variant="ghost" size="sm" onClick={() => setShowStatementModal(false)}>
                  Close
                </ClayButton>
              </div>
            </div>
          </div>
        </ClayModal>
      )}

      {/* Generate Bill Modal */}
      <ClayModal
        isOpen={showGenerateModal}
        onClose={() => setShowGenerateModal(false)}
        title="Generate Fortnightly Settlement Bill"
        subtitle="Calculates gross milk intake, deducts cattle feed sales, and prepares payout voucher"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            setGenError('')
            generateMutation.mutate({
              customerId: targetCustomerId,
              periodStart,
              periodEnd,
              cycleType,
              applyAdvanceRecovery,
              cycleName,
            })
          }}
          className="space-y-4 text-left"
        >
          {genError && <ClayAlert type="danger" message={genError} />}

          <ClaySelect
            label="Select Farmer"
            options={customers.map((c) => ({ label: `${c.customerCode} — ${c.fullName}`, value: c.id }))}
            value={targetCustomerId}
            onChange={(e) => setTargetCustomerId(e.target.value as string)}
            required
          />

          <ClaySelect
            label="Billing Cycle Type"
            options={[
              { label: 'Daily Settlement (1-Day)', value: 'DAILY' },
              { label: '10-Day Cycle', value: 'TEN_DAY' },
              { label: '15-Day Fortnightly Cycle', value: 'FIFTEEN_DAY' },
              { label: 'Calendar Month Cycle', value: 'CALENDAR_MONTH' },
              { label: 'Custom Date Range', value: 'CUSTOM_PERIOD' },
            ]}
            value={cycleType}
            onChange={(e) => setCycleType(e.target.value as any)}
          />

          <div className="grid grid-cols-2 gap-3">
            <ClayInput
              label="Cycle Start Date"
              type="date"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              required
            />
            <ClayInput
              label="Cycle End Date"
              type="date"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              required
            />
          </div>

          <ClayInput
            label="Billing Cycle Name"
            placeholder="e.g. Fortnightly Cycle #22"
            value={cycleName}
            onChange={(e) => setCycleName(e.target.value)}
            required
          />

          <label className="flex items-center gap-2 text-xs font-semibold text-[#211B18] cursor-pointer">
            <input
              type="checkbox"
              checked={applyAdvanceRecovery}
              onChange={(e) => setApplyAdvanceRecovery(e.target.checked)}
              className="rounded border-[#F1E7E0] text-[#FF6A00]"
            />
            <span>Automatically recover active Monthly-Deduction Advances for this farmer</span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#F1E7E0]">
            <ClayButton variant="ghost" size="md" type="button" onClick={() => setShowGenerateModal(false)}>
              Cancel
            </ClayButton>
            <ClayButton variant="primary" size="md" type="submit" isLoading={generateMutation.isPending}>
              Generate & Lock Cycle
            </ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Non-destructive Bill Cancellation Modal */}
      {selectedBill && (
        <ClayModal
          isOpen={showCancelModal}
          onClose={() => setShowCancelModal(false)}
          title={`Cancel Bill ${selectedBill.billNumber}`}
          subtitle="Non-destructive cancellation preserves audit trail and unlocks period regeneration"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              cancelBillMutation.mutate({ billId: selectedBill.id, reason: cancelReason })
            }}
            className="space-y-4 text-left"
          >
            <ClayInput
              label="Mandatory Audit Reason"
              placeholder="e.g. Quality rate correction approved for shift period"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              required
            />
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#F1E7E0]">
              <ClayButton variant="ghost" type="button" onClick={() => setShowCancelModal(false)}>
                Keep Bill
              </ClayButton>
              <ClayButton variant="primary" type="submit" isLoading={cancelBillMutation.isPending}>
                Confirm Cancellation
              </ClayButton>
            </div>
          </form>
        </ClayModal>
      )}
    </div>
  )
}
