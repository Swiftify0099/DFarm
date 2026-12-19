import React, { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import { useTranslation, translateAdminStatus } from '@/i18n/I18nContext'
import { DocumentPrintModal, type CanonicalReportDocumentView } from '@/components/common/DocumentPrintModal'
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
import { CheckCircle2, HandCoins, PlusCircle, Printer, RefreshCw, XCircle } from 'lucide-react'

export const AdvancesManagement: React.FC = () => {
  const queryClient = useQueryClient()
  const { user, hasPermission } = useAuth()
  const { lang, t } = useTranslation()

  const [statusFilter, setStatusFilter] = useState('ALL')
  const [search, setSearch] = useState('')
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)
  const [printDoc, setPrintDoc] = useState<CanonicalReportDocumentView | null>(null)

  // Request Modal
  const [showReqModal, setShowReqModal] = useState(false)
  const [reqCustomerId, setReqCustomerId] = useState('')
  const [reqAmount, setReqAmount] = useState('')
  const [reqReason, setReqReason] = useState('')
  const [reqRecoveryType, setReqRecoveryType] = useState<'MONTHLY_BILL_DEDUCTION' | 'INSTALLMENTS' | 'MANUAL'>('MONTHLY_BILL_DEDUCTION')

  // Reject / Disburse / Recover Modals
  const [activeAdvance, setActiveAdvance] = useState<any | null>(null)
  const [showDetailModal, setShowDetailModal] = useState(false)
  const [recoverAmount, setRecoverAmount] = useState('')
  const [recoverMode, setRecoverMode] = useState<'MANUAL_CASH' | 'MANUAL_ONLINE'>('MANUAL_CASH')
  const [recoverRef, setRecoverRef] = useState('')
  const [disburseChannel, setDisburseChannel] = useState<'CASH' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE'>('CASH')
  const [disburseRef, setDisburseRef] = useState('')
  const [overrideReason, setOverrideReason] = useState('')

  const userRole = String(user?.role || '').trim().toUpperCase()
  const canApprove =
    hasPermission('advances:approve' as any) ||
    hasPermission('MANAGE_STAFF' as any) ||
    ['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'SUPERVISOR'].includes(userRole)
  const canDisburse =
    hasPermission('advances:disburse' as any) ||
    hasPermission('billing:manage' as any) ||
    ['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'ACCOUNTANT', 'CENTER_MANAGER'].includes(userRole) ||
    canApprove
  const canRecover = hasPermission('advances:recover' as any) || canDisburse

  const { data: advances = [], isLoading } = useQuery({
    queryKey: ['advances', user?.dairyId, statusFilter, search],
    queryFn: () => api.advances.list({ status: statusFilter, search: search || undefined }),
  })

  const { data: report } = useQuery({
    queryKey: ['advancesReport', user?.dairyId],
    queryFn: () => api.advances.getReport(),
  })

  const { data: customers = [] } = useQuery({
    queryKey: ['customers'],
    queryFn: () => api.customers.getAll(),
  })

  const { data: advanceDetail } = useQuery({
    queryKey: ['advanceDetail', activeAdvance?.id],
    queryFn: () => api.advances.getDetail(activeAdvance!.id),
    enabled: Boolean(showDetailModal && activeAdvance?.id),
  })

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['advances'] })
    queryClient.invalidateQueries({ queryKey: ['advancesReport'] })
    queryClient.invalidateQueries({ queryKey: ['advanceDetail'] })
  }

  const requestMutation = useMutation({
    mutationFn: () =>
      api.advances.request({
        customerId: reqCustomerId,
        requestedAmount: Number(reqAmount),
        reason: reqReason.trim(),
        recoveryType: reqRecoveryType,
        idempotencyKey: `ADV-REQ-${Date.now()}`,
      }),
    onSuccess: (created) => {
      invalidateAll()
      setShowReqModal(false)
      setReqAmount('')
      setReqReason('')
      setNotice({ type: 'success', message: `Advance request ${created?.advanceNumber || ''} created.` })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Failed to create advance request.' }),
  })

  const approveMutation = useMutation({
    mutationFn: ({
      id,
      disburseNow,
      reasonOverride,
    }: {
      id: string
      disburseNow: boolean
      reasonOverride?: string
    }) =>
      api.advances.approve(id, {
        disburseImmediately: disburseNow,
        disbursementChannel: disburseChannel,
        ...(reasonOverride?.trim() ? { makerCheckerOverrideReason: reasonOverride.trim() } : {}),
      }),
    onSuccess: () => {
      invalidateAll()
      setOverrideReason('')
      setShowDetailModal(false)
      setNotice({ type: 'success', message: 'Advance approved cleanly.' })
    },
    onError: (err: any) =>
      setNotice({
        type: 'danger',
        message: err?.message || 'Approval failed.',
      }),
  })

  const rejectMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => api.advances.reject(id, reason),
    onSuccess: () => {
      invalidateAll()
      setShowDetailModal(false)
      setNotice({ type: 'success', message: 'Advance request rejected cleanly.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Rejection failed.' }),
  })

  const disburseMutation = useMutation({
    mutationFn: (id: string) =>
      api.advances.disburse(id, {
        disbursementChannel: disburseChannel,
        disbursementReference: disburseRef.trim() || undefined,
        idempotencyKey: `ADV-DISB-${id}`,
      }),
    onSuccess: () => {
      invalidateAll()
      setShowDetailModal(false)
      setNotice({ type: 'success', message: 'Advance disbursed and debited to farmer ledger.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Disbursement failed.' }),
  })

  const recoverMutation = useMutation({
    mutationFn: (id: string) =>
      api.advances.recover(id, {
        amount: Number(recoverAmount),
        recoveryMode: recoverMode,
        referenceNumber: recoverRef.trim() || undefined,
        idempotencyKey: `ADV-REC-${id}-${Date.now()}`,
      }),
    onSuccess: () => {
      invalidateAll()
      setRecoverAmount('')
      setRecoverRef('')
      setNotice({ type: 'success', message: 'Advance recovery recorded cleanly.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Recovery failed.' }),
  })

  const printAdvanceReceipt = (adv: any) => {
    setPrintDoc({
      documentType: 'ADVANCE_STATEMENT',
      title: t('doc.ADVANCE_STATEMENT'),
      subtitle: `${adv.advanceNumber} • ${translateAdminStatus(adv.status, lang)}`,
      referenceNumber: String(adv.advanceNumber || 'ADV'),
      dairyName: user?.dairyName || 'DFarm Cooperative Dairy',
      centerLabel: adv.centerName || user?.centerName || t('reports.allAuthorized'),
      periodLabel: String(adv.advanceDate || ''),
      generatedAtIso: new Date().toISOString(),
      orientation: 'portrait',
      partyInfo: [
        { label: t('reports.selectFarmer'), value: `${adv.customerName || '-'} (${adv.farmerCode || '-'})` },
        { label: 'Status', value: translateAdminStatus(adv.status, lang) },
        { label: 'Recovery Mode', value: String(adv.recoveryType || 'MANUAL').replace(/_/g, ' ') },
        { label: 'Reason', value: String(adv.reason || '—') },
      ],
      kpis: [
        { label: 'Requested', value: `₹${Number(adv.requestedAmount || 0).toFixed(2)}` },
        { label: 'Principal', value: `₹${Number(adv.principalAmount || 0).toFixed(2)}` },
        { label: 'Recovered', value: `₹${Number(adv.totalRecoveredAmount || 0).toFixed(2)}` },
        { label: 'Outstanding', value: `₹${Number(adv.outstandingAmount || 0).toFixed(2)}` },
      ],
      sheets: [
        {
          name: 'Advance Voucher',
          title: t('doc.ADVANCE_STATEMENT'),
          columns: [
            { key: 'date', header: 'Date', type: 'date' },
            { key: 'reference', header: 'Reference', type: 'string' },
            { key: 'requested', header: 'Requested (₹)', type: 'currency' },
            { key: 'principal', header: 'Principal (₹)', type: 'currency' },
            { key: 'recovered', header: 'Recovered (₹)', type: 'currency' },
            { key: 'outstanding', header: 'Outstanding (₹)', type: 'currency' },
          ],
          rows: [
            {
              date: adv.advanceDate,
              reference: adv.advanceNumber,
              requested: Number(adv.requestedAmount || 0),
              principal: Number(adv.principalAmount || 0),
              recovered: Number(adv.totalRecoveredAmount || 0),
              outstanding: Number(adv.outstandingAmount || 0),
            },
          ],
        },
      ],
      notes: [t('reports.privacyNotice')],
    })
  }

  const columns: Column<any>[] = useMemo(
    () => [
      {
        key: 'advanceNumber',
        header: 'Advance # / Date',
        render: (r) => (
          <div>
            <span className="font-mono text-xs font-bold text-[#211B18]">{r.advanceNumber}</span>
            <p className="text-[11px] text-[#817A75]">{r.advanceDate}</p>
          </div>
        ),
      },
      {
        key: 'customerName',
        header: 'Farmer',
        render: (r) => (
          <div>
            <span className="font-bold text-xs text-[#211B18]">{r.customerName}</span>
            <span className="ml-2 text-[10px] font-mono bg-[#FFE9DC] text-[#FF6A00] px-1.5 py-0.5 rounded">
              {r.farmerCode}
            </span>
            <p className="text-[11px] text-[#817A75] truncate max-w-52">{r.reason}</p>
          </div>
        ),
      },
      {
        key: 'principalAmount',
        header: 'Principal',
        align: 'right',
        render: (r) => <span className="font-bold text-xs">₹{Number(r.principalAmount).toFixed(2)}</span>,
      },
      {
        key: 'outstandingAmount',
        header: 'Outstanding',
        align: 'right',
        render: (r) => (
          <div>
            <span className="font-black text-xs text-[#FF6A00]">₹{Number(r.outstandingAmount).toFixed(2)}</span>
            <p className="text-[10px] text-[#817A75]">Rec: ₹{Number(r.totalRecoveredAmount).toFixed(2)}</p>
          </div>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        render: (r) => (
          <ClayBadge
            variant={
              r.status === 'ACTIVE'
                ? 'warning'
                : r.status === 'FULLY_RECOVERED'
                  ? 'approved'
                  : r.status === 'REJECTED'
                    ? 'rejected'
                    : 'neutral'
            }
          >
            {r.status}
          </ClayBadge>
        ),
      },
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        render: (r) => (
          <div className="flex items-center justify-end gap-1 flex-wrap">
            {r.status === 'PENDING_APPROVAL' && canApprove && (
              <>
                <ClayButton
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    const isSelfRequest = Boolean(r.requestedBy && user?.id && r.requestedBy === user.id)
                    if (isSelfRequest) {
                      setActiveAdvance(r)
                      setOverrideReason('')
                      setShowDetailModal(true)
                      return
                    }
                    approveMutation.mutate({ id: r.id, disburseNow: false })
                  }}
                >
                  Approve
                </ClayButton>
                <ClayButton
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    const reason = window.prompt('Enter rejection reason:')
                    if (reason && reason.trim().length >= 3) {
                      rejectMutation.mutate({ id: r.id, reason: reason.trim() })
                    }
                  }}
                >
                  <span className="text-red-600">Reject</span>
                </ClayButton>
              </>
            )}
            {r.status === 'APPROVED' && canDisburse && (
              <ClayButton
                size="sm"
                variant="secondary"
                onClick={() => {
                  setActiveAdvance(r)
                  setShowDetailModal(true)
                }}
              >
                Disburse
              </ClayButton>
            )}
            <ClayButton
              size="sm"
              variant="ghost"
              onClick={() => {
                setActiveAdvance(r)
                setRecoverAmount(String(r.outstandingAmount || ''))
                setOverrideReason('')
                setShowDetailModal(true)
              }}
            >
              Manage
            </ClayButton>
          </div>
        ),
      },
    ],
    [approveMutation, canApprove, canDisburse, rejectMutation, user?.id]
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left">
        <div>
          <h1 className="text-2xl font-black text-[#211B18] tracking-tight flex items-center gap-2">
            <HandCoins className="text-[#FF6A00]" /> Farmer Advances &amp; Loan Recovery
          </h1>
          <p className="text-xs text-[#817A75] mt-1">
            Maker-checker approvals, ledger-safe disbursement, over-recovery protection &amp; bill auto-deduction
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ClayButton variant="secondary" size="sm" onClick={() => invalidateAll()} leftIcon={<RefreshCw size={14} />}>
            Refresh
          </ClayButton>
          <ClayButton
            variant="primary"
            size="sm"
            onClick={() => setShowReqModal(true)}
            leftIcon={<PlusCircle size={15} />}
          >
            New Advance Request
          </ClayButton>
        </div>
      </div>

      {notice && <ClayAlert type={notice.type} message={notice.message} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <ClayStatCard
          title="Pending Approvals"
          value={report?.summary?.pendingApprovalCount ?? advances.filter((a) => a.status === 'PENDING_APPROVAL').length}
          subtitle="Awaiting supervisor/owner review"
        />
        <ClayStatCard
          title="Active Advances"
          value={report?.summary?.activeCount ?? advances.filter((a) => a.status === 'ACTIVE').length}
          subtitle="Currently under recovery"
        />
        <ClayStatCard
          title="Total Outstanding"
          value={`₹${Number(report?.summary?.totalActiveOutstanding || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
          subtitle="Recoverable balance"
        />
        <ClayStatCard
          title="Total Recovered"
          value={`₹${Number(report?.summary?.totalRecovered || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
          subtitle="Cash + Bill deductions"
        />
      </div>

      <ClayCard className="p-4">
        <div className="flex flex-col sm:flex-row gap-3 mb-4">
          <div className="flex-1">
            <ClayInput
              placeholder="Search farmer name, code or ADV number..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="w-full sm:w-52">
            <ClaySelect
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              options={[
                { label: 'All Statuses', value: 'ALL' },
                { label: 'Pending Approval', value: 'PENDING_APPROVAL' },
                { label: 'Approved (Ready to Disburse)', value: 'APPROVED' },
                { label: 'Active (Recovering)', value: 'ACTIVE' },
                { label: 'Fully Recovered', value: 'FULLY_RECOVERED' },
                { label: 'Rejected', value: 'REJECTED' },
              ]}
            />
          </div>
        </div>

        <ClayTable columns={columns} data={advances} keyExtractor={(r) => r.id} isLoading={isLoading} emptyMessage="No farmer advances found." />
      </ClayCard>

      {/* New Request Modal */}
      <ClayModal
        isOpen={showReqModal}
        onClose={() => setShowReqModal(false)}
        title="Request Farmer Advance"
        subtitle="Creates an audited advance request in PENDING_APPROVAL state"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            requestMutation.mutate()
          }}
          className="space-y-4 text-left"
        >
          <ClaySelect
            label="Select Farmer"
            value={reqCustomerId}
            onChange={(e) => setReqCustomerId(e.target.value)}
            options={[
              { label: '-- Choose Farmer --', value: '' },
              ...customers.map((c) => ({ label: `${c.customerCode} — ${c.fullName}`, value: c.id })),
            ]}
            required
          />
          <ClayInput
            label="Advance Amount (₹)"
            type="number"
            min="1"
            step="0.01"
            value={reqAmount}
            onChange={(e) => setReqAmount(e.target.value)}
            required
          />
          <ClaySelect
            label="Recovery Plan"
            value={reqRecoveryType}
            onChange={(e) => setReqRecoveryType(e.target.value as any)}
            options={[
              { label: 'Monthly Bill Deduction', value: 'MONTHLY_BILL_DEDUCTION' },
              { label: 'Installments', value: 'INSTALLMENTS' },
              { label: 'Manual Repayment', value: 'MANUAL' },
            ]}
          />
          <ClayInput
            label="Mandatory Reason"
            placeholder="e.g. Cattle shed repair / feed support"
            value={reqReason}
            onChange={(e) => setReqReason(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2 pt-3 border-t border-[#F1E7E0]">
            <ClayButton variant="ghost" type="button" onClick={() => setShowReqModal(false)}>
              Cancel
            </ClayButton>
            <ClayButton variant="primary" type="submit" isLoading={requestMutation.isPending}>
              Submit Request
            </ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* Detail / Workflow Modal */}
      {activeAdvance && (
        <ClayModal
          isOpen={showDetailModal}
          onClose={() => setShowDetailModal(false)}
          title={`Advance ${activeAdvance.advanceNumber}`}
          subtitle={`${activeAdvance.customerName} (${activeAdvance.farmerCode}) • Status: ${activeAdvance.status}`}
        >
          <div className="space-y-4 text-left text-xs">
            <div className="grid grid-cols-3 gap-2 p-3 bg-[#FFF5EE] rounded-xl border border-[#F1E7E0]">
              <div>
                <span className="text-[#817A75]">Principal</span>
                <p className="font-bold text-sm">₹{Number(activeAdvance.principalAmount).toFixed(2)}</p>
              </div>
              <div>
                <span className="text-[#817A75]">Recovered</span>
                <p className="font-bold text-sm text-emerald-700">₹{Number(activeAdvance.totalRecoveredAmount).toFixed(2)}</p>
              </div>
              <div>
                <span className="text-[#817A75]">Outstanding</span>
                <p className="font-black text-sm text-[#FF6A00]">₹{Number(activeAdvance.outstandingAmount).toFixed(2)}</p>
              </div>
            </div>

            {activeAdvance.status === 'PENDING_APPROVAL' && canApprove && (
              <div className="p-3 border border-[#F1E7E0] rounded-xl space-y-3">
                <p className="font-bold">Supervisor / Owner Approval</p>
                {activeAdvance.requestedBy && user?.id && activeAdvance.requestedBy === user.id && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 space-y-1.5">
                    <p className="text-[11px] font-semibold text-amber-900">
                      Solo Owner Self-Approval Override: provide a short audit reason (min 5 chars) to approve your own request.
                    </p>
                    <ClayInput
                      label="Override Reason"
                      placeholder="e.g. Solo owner urgent farmer advance"
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                    />
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <ClayButton
                    size="sm"
                    variant="primary"
                    onClick={() =>
                      approveMutation.mutate({
                        id: activeAdvance.id,
                        disburseNow: false,
                        reasonOverride: overrideReason,
                      })
                    }
                    isLoading={approveMutation.isPending}
                    leftIcon={<CheckCircle2 size={14} />}
                  >
                    Approve Only
                  </ClayButton>
                  {canDisburse && (
                    <ClayButton
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        approveMutation.mutate({
                          id: activeAdvance.id,
                          disburseNow: true,
                          reasonOverride: overrideReason,
                        })
                      }
                      isLoading={approveMutation.isPending}
                    >
                      Approve &amp; Disburse Cash
                    </ClayButton>
                  )}
                  <ClayButton
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const reason = window.prompt('Enter rejection reason:')
                      if (reason && reason.trim().length >= 3) {
                        rejectMutation.mutate({ id: activeAdvance.id, reason: reason.trim() })
                      }
                    }}
                    leftIcon={<XCircle size={14} className="text-red-600" />}
                  >
                    <span className="text-red-600">Reject</span>
                  </ClayButton>
                </div>
              </div>
            )}

            {activeAdvance.status === 'APPROVED' && canDisburse && (
              <div className="p-3 border border-[#F1E7E0] rounded-xl space-y-3">
                <p className="font-bold">Disburse Approved Advance</p>
                <div className="grid grid-cols-2 gap-2">
                  <ClaySelect
                    label="Channel"
                    value={disburseChannel}
                    onChange={(e) => setDisburseChannel(e.target.value as any)}
                    options={[
                      { label: 'Cash', value: 'CASH' },
                      { label: 'Bank Transfer', value: 'BANK_TRANSFER' },
                      { label: 'UPI', value: 'UPI' },
                      { label: 'Cheque', value: 'CHEQUE' },
                    ]}
                  />
                  <ClayInput
                    label="Reference (Optional)"
                    value={disburseRef}
                    onChange={(e) => setDisburseRef(e.target.value)}
                  />
                </div>
                <ClayButton
                  size="sm"
                  variant="primary"
                  onClick={() => disburseMutation.mutate(activeAdvance.id)}
                  isLoading={disburseMutation.isPending}
                >
                  Confirm Disbursement
                </ClayButton>
              </div>
            )}

            {activeAdvance.status === 'ACTIVE' && canRecover && (
              <div className="p-3 border border-[#F1E7E0] rounded-xl space-y-3">
                <p className="font-bold">Record Partial / Full Recovery</p>
                <div className="grid grid-cols-3 gap-2">
                  <ClayInput
                    label="Amount (₹)"
                    type="number"
                    step="0.01"
                    max={activeAdvance.outstandingAmount}
                    value={recoverAmount}
                    onChange={(e) => setRecoverAmount(e.target.value)}
                  />
                  <ClaySelect
                    label="Mode"
                    value={recoverMode}
                    onChange={(e) => setRecoverMode(e.target.value as any)}
                    options={[
                      { label: 'Cash Receipt', value: 'MANUAL_CASH' },
                      { label: 'Online / UPI', value: 'MANUAL_ONLINE' },
                    ]}
                  />
                  <ClayInput
                    label="Ref #"
                    value={recoverRef}
                    onChange={(e) => setRecoverRef(e.target.value)}
                  />
                </div>
                <ClayButton
                  size="sm"
                  variant="primary"
                  onClick={() => recoverMutation.mutate(activeAdvance.id)}
                  isLoading={recoverMutation.isPending}
                >
                  Post Recovery Payment
                </ClayButton>
              </div>
            )}

            {/* Recovery Timeline */}
            <div>
              <p className="font-bold mb-1.5">Recovery History</p>
              <div className="border border-[#F1E7E0] rounded-xl divide-y divide-[#F1E7E0] max-h-40 overflow-y-auto">
                {(advanceDetail?.recoveries || []).length === 0 ? (
                  <p className="p-3 text-[#817A75]">No recoveries recorded yet.</p>
                ) : (
                  (advanceDetail?.recoveries || []).map((rec: any) => (
                    <div key={rec.id} className="p-2.5 flex justify-between">
                      <span>
                        {rec.recoveryMode} {rec.referenceNumber ? `(${rec.referenceNumber})` : ''}
                      </span>
                      <span className="font-bold text-emerald-700">₹{Number(rec.amount).toFixed(2)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="flex justify-between pt-2 border-t border-[#F1E7E0]">
              <ClayButton
                size="sm"
                variant="secondary"
                onClick={() => printAdvanceReceipt(activeAdvance)}
                leftIcon={<Printer size={14} />}
              >
                Print Voucher
              </ClayButton>
              <ClayButton size="sm" variant="ghost" onClick={() => setShowDetailModal(false)}>
                Close
              </ClayButton>
            </div>
          </div>
        </ClayModal>
      )}

      <DocumentPrintModal
        document={printDoc}
        onClose={() => setPrintDoc(null)}
        onDownloadPdf={
          activeAdvance?.customerId
            ? () =>
                void api.reports.downloadFarmerDocument('ADVANCE_STATEMENT', 'pdf', {
                  customerId: activeAdvance.customerId,
                  locale: lang,
                })
            : undefined
        }
      />
    </div>
  )
}
