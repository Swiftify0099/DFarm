import React, { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Calculator,
  CheckCircle2,
  FileText,
  History,
  IndianRupee,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Wallet,
  XCircle,
} from 'lucide-react'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import { formatAdminDate, formatAdminDateTime, translateAdminStatus, useTranslation } from '@/i18n/I18nContext'
import type { HrPayrollRun, HrPayslip, HrSalaryPayment, HrSalaryPaymentMethod } from '@/types'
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
  ClayTabs,
  Column,
} from '@/components/ui'
import { badgeVariantForHrStatus, extractHrError, formatHrCurrency } from './hrUtils'

const MONTH_OPTIONS = [
  { label: 'January (01)', value: '1' },
  { label: 'February (02)', value: '2' },
  { label: 'March (03)', value: '3' },
  { label: 'April (04)', value: '4' },
  { label: 'May (05)', value: '5' },
  { label: 'June (06)', value: '6' },
  { label: 'July (07)', value: '7' },
  { label: 'August (08)', value: '8' },
  { label: 'September (09)', value: '9' },
  { label: 'October (10)', value: '10' },
  { label: 'November (11)', value: '11' },
  { label: 'December (12)', value: '12' },
]

const PAYMENT_METHODS: { label: string; value: HrSalaryPaymentMethod }[] = [
  { label: 'Bank Transfer (NEFT/IMPS)', value: 'BANK_TRANSFER' },
  { label: 'UPI', value: 'UPI' },
  { label: 'Cash', value: 'CASH' },
  { label: 'Cheque', value: 'CHEQUE' },
]

export const PayrollManagement: React.FC = () => {
  const { user } = useAuth()
  const { t, lang } = useTranslation()
  const queryClient = useQueryClient()

  const role = String(user?.role || '').trim().toUpperCase()
  const canInitiateAndPay = ['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'ACCOUNTANT'].includes(role)
  const canApproveAndFinalize = ['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN'].includes(role)

  const now = new Date()
  const [activeTab, setActiveTab] = useState<'runs' | 'payments'>('runs')
  const [yearFilter, setYearFilter] = useState<string>(String(now.getFullYear()))
  const [centerFilter, setCenterFilter] = useState<string>('')
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)

  const [bannerError, setBannerError] = useState<string | null>(null)
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null)

  const [isInitOpen, setIsInitOpen] = useState(false)
  const [initForm, setInitForm] = useState({
    year: String(now.getFullYear()),
    month: String(now.getMonth() + 1),
    centerId: '',
    notes: '',
  })

  const [auditRunId, setAuditRunId] = useState<string | null>(null)
  const [viewingPayslip, setViewingPayslip] = useState<HrPayslip | null>(null)
  const [payingPayslip, setPayingPayslip] = useState<HrPayslip | null>(null)
  const [payForm, setPayForm] = useState({
    paymentMethod: 'BANK_TRANSFER' as HrSalaryPaymentMethod,
    transactionId: '',
    notes: '',
  })

  const centersQuery = useQuery({
    queryKey: ['hrAccessibleCenters'],
    queryFn: () => api.hr.getAccessibleCenters(),
  })

  const runsQuery = useQuery({
    queryKey: ['hrPayrollRuns', centerFilter, yearFilter],
    queryFn: () =>
      api.hr.listPayrollRuns({
        centerId: centerFilter || undefined,
        year: yearFilter ? Number.parseInt(yearFilter, 10) : undefined,
      }),
  })

  const runs = runsQuery.data || []
  const effectiveSelectedRunId = selectedRunId || runs[0]?.id || null

  const runDetailQuery = useQuery({
    queryKey: ['hrPayrollRunDetail', effectiveSelectedRunId],
    queryFn: () => api.hr.getPayrollRunDetails(effectiveSelectedRunId!),
    enabled: Boolean(effectiveSelectedRunId),
  })

  const paymentsQuery = useQuery({
    queryKey: ['hrSalaryPayments', effectiveSelectedRunId],
    queryFn: () =>
      api.hr.listSalaryPayments({
        payrollRunId: activeTab === 'runs' && effectiveSelectedRunId ? effectiveSelectedRunId : undefined,
      }),
    enabled: activeTab === 'payments' || Boolean(effectiveSelectedRunId),
  })

  const auditsQuery = useQuery({
    queryKey: ['hrPayrollAudits', auditRunId],
    queryFn: () => api.hr.listPayrollAudits(auditRunId!),
    enabled: Boolean(auditRunId),
  })

  const selectedDetail = runDetailQuery.data
  const activeRun = selectedDetail?.run || runs.find((r) => r.id === effectiveSelectedRunId) || null
  const payslips = selectedDetail?.payslips || []

  const totalRunNet = useMemo(() => {
    return runs.reduce((acc, r) => acc + Math.round((Number(r.totalNetSalary || 0)) * 100), 0) / 100
  }, [runs])

  const initiateMutation = useMutation({
    mutationFn: () =>
      api.hr.initiatePayrollRun({
        year: Number.parseInt(initForm.year, 10),
        month: Number.parseInt(initForm.month, 10),
        centerId: initForm.centerId || null,
        notes: initForm.notes.trim() || undefined,
      }),
    onSuccess: (created) => {
      setBannerError(null)
      setBannerSuccess(`Payroll run initiated for ${created.year}-${String(created.month).padStart(2, '0')}.`)
      setIsInitOpen(false)
      setSelectedRunId(created.id)
      queryClient.invalidateQueries({ queryKey: ['hrPayrollRuns'] })
    },
    onError: (err) => setBannerError(extractHrError(err).message),
  })

  const calculateMutation = useMutation({
    mutationFn: (runId: string) => api.hr.calculatePayrollRun(runId),
    onSuccess: (updated) => {
      setSelectedRunId(updated.id)
      if (!updated.totalEmployees || updated.totalEmployees === 0) {
        setBannerSuccess(null)
        setBannerError(
          'No active employees were found for this payroll period/center. Add active employees under Employees & Salary first, then click Calculate & Preview again.'
        )
      } else {
        setBannerError(null)
        setBannerSuccess(`Calculated ${updated.totalEmployees} payslip(s). Status: UNDER_REVIEW.`)
      }
      queryClient.invalidateQueries({ queryKey: ['hrPayrollRuns'] })
      queryClient.invalidateQueries({ queryKey: ['hrPayrollRunDetail', updated.id] })
    },
    onError: (err) => {
      setBannerSuccess(null)
      setBannerError(extractHrError(err).message)
    },
  })

  const approveMutation = useMutation({
    mutationFn: ({ runId, action }: { runId: string; action: 'APPROVE' | 'REJECT' }) =>
      api.hr.approvePayrollRun(runId, { action, notes: `Updated via Dairy Admin UI (${action})` }),
    onSuccess: (updated) => {
      setBannerError(null)
      setBannerSuccess(`Payroll run updated to ${updated.status}.`)
      queryClient.invalidateQueries({ queryKey: ['hrPayrollRuns'] })
      queryClient.invalidateQueries({ queryKey: ['hrPayrollRunDetail', updated.id] })
    },
    onError: (err) => setBannerError(extractHrError(err).message),
  })

  const finalizeMutation = useMutation({
    mutationFn: (runId: string) => api.hr.finalizePayrollRun(runId, 'Finalized and locked for disbursement'),
    onSuccess: (updated) => {
      setBannerError(null)
      setBannerSuccess('Payroll run finalized. Payslips are now locked and ready for salary disbursement.')
      queryClient.invalidateQueries({ queryKey: ['hrPayrollRuns'] })
      queryClient.invalidateQueries({ queryKey: ['hrPayrollRunDetail', updated.id] })
    },
    onError: (err) => setBannerError(extractHrError(err).message),
  })

  const disburseMutation = useMutation({
    mutationFn: async () => {
      if (!payingPayslip) throw new Error('No payslip selected')
      return api.hr.recordSalaryPayment({
        payrollRunId: payingPayslip.payrollRunId,
        payslipId: payingPayslip.id,
        employeeId: payingPayslip.employeeId,
        amount: payingPayslip.netSalary,
        paymentMethod: payForm.paymentMethod,
        transactionId: payForm.transactionId.trim() || undefined,
        bankName: payingPayslip.bankName || undefined,
        bankAccountMask: payingPayslip.bankAccountNumberMask || undefined,
        bankIfsc: payingPayslip.bankIfsc || undefined,
        notes: payForm.notes.trim() || undefined,
      })
    },
    onSuccess: (payment) => {
      setBannerError(null)
      setBannerSuccess(`Disbursed ${formatHrCurrency(payment.amount, lang)} (${payment.paymentReference}).`)
      setPayingPayslip(null)
      queryClient.invalidateQueries({ queryKey: ['hrPayrollRuns'] })
      queryClient.invalidateQueries({ queryKey: ['hrPayrollRunDetail', selectedRunId] })
      queryClient.invalidateQueries({ queryKey: ['hrSalaryPayments'] })
    },
    onError: (err) => setBannerError(extractHrError(err).message),
  })

  const runColumns: Column<HrPayrollRun>[] = [
    {
      key: 'period',
      header: 'Payroll Period',
      render: (row) => (
        <div>
          <div className="font-bold text-[#173F33]">
            {row.year}-{String(row.month).padStart(2, '0')}
          </div>
          <div className="text-xs text-[#4B6358]">
            {formatAdminDate(row.periodStart, lang)} → {formatAdminDate(row.periodEnd, lang)}
          </div>
        </div>
      ),
    },
    {
      key: 'employees',
      header: 'Headcount',
      render: (row) => <span className="font-semibold">{row.totalEmployees}</span>,
    },
    {
      key: 'gross',
      header: 'Gross Total',
      render: (row) => <span>{formatHrCurrency(row.totalGrossSalary, lang)}</span>,
    },
    {
      key: 'net',
      header: 'Net Payable',
      render: (row) => <strong className="text-[#173F33]">{formatHrCurrency(row.totalNetSalary, lang)}</strong>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <ClayBadge variant={badgeVariantForHrStatus(row.status)}>
          {translateAdminStatus(row.status, lang)}
        </ClayBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {canInitiateAndPay && (row.status === 'DRAFT' || row.status === 'UNDER_REVIEW') && (
            <ClayButton
              size="sm"
              variant="primary"
              leftIcon={<Calculator size={13} />}
              isLoading={calculateMutation.isPending && calculateMutation.variables === row.id}
              onClick={() => calculateMutation.mutate(row.id)}
            >
              Calculate
            </ClayButton>
          )}
          <ClayButton size="sm" variant="secondary" onClick={() => setSelectedRunId(row.id)}>
            Inspect
          </ClayButton>
          <ClayButton size="sm" variant="ghost" aria-label="Payroll audit log" onClick={() => setAuditRunId(row.id)}>
            <History size={14} />
          </ClayButton>
        </div>
      ),
    },
  ]

  const payslipColumns: Column<HrPayslip>[] = [
    {
      key: 'employee',
      header: 'Employee',
      render: (row) => (
        <div>
          <div className="font-bold text-[#173F33]">{row.employeeName || row.employeeId.slice(0, 8)}</div>
          <div className="text-xs text-[#4B6358]">
            {row.payslipNumber} • {row.designation || ''}
          </div>
        </div>
      ),
    },
    {
      key: 'attendance',
      header: 'Attendance',
      render: (row) => (
        <span className="text-xs">
          {row.presentDays}/{row.totalWorkingDays}d (+{row.paidLeaveDays} leave, {row.overtimeHours}h OT)
        </span>
      ),
    },
    {
      key: 'gross',
      header: 'Gross',
      render: (row) => <span className="text-xs">{formatHrCurrency(row.grossEarnings, lang)}</span>,
    },
    {
      key: 'deductions',
      header: 'Deductions / Adv',
      render: (row) => (
        <span className="text-xs text-[#8A6B2F]">
          {formatHrCurrency(row.totalDeductions, lang)}
          {row.advanceRecovery > 0 ? ` (Adv: ${formatHrCurrency(row.advanceRecovery, lang)})` : ''}
        </span>
      ),
    },
    {
      key: 'net',
      header: 'Net Salary',
      render: (row) => <strong className="text-[#173F33]">{formatHrCurrency(row.netSalary, lang)}</strong>,
    },
    {
      key: 'paymentStatus',
      header: 'Payout',
      render: (row) => (
        <ClayBadge variant={badgeVariantForHrStatus(row.paymentStatus)}>
          {translateAdminStatus(row.paymentStatus, lang)}
        </ClayBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          <ClayButton
            size="sm"
            variant="secondary"
            leftIcon={<FileText size={13} />}
            onClick={() => setViewingPayslip(row)}
          >
            Payslip
          </ClayButton>
          {canInitiateAndPay &&
            (activeRun?.status === 'FINALIZED' || activeRun?.status === 'PAID') &&
            row.paymentStatus !== 'PAID' && (
              <ClayButton
                size="sm"
                variant="success"
                leftIcon={<Wallet size={13} />}
                onClick={() => {
                  setPayingPayslip(row)
                  setPayForm({ paymentMethod: 'BANK_TRANSFER', transactionId: '', notes: '' })
                }}
              >
                Pay
              </ClayButton>
            )}
        </div>
      ),
    },
  ]

  const paymentColumns: Column<HrSalaryPayment>[] = [
    {
      key: 'ref',
      header: 'Reference',
      render: (row) => (
        <div>
          <div className="font-bold text-[#173F33]">{row.paymentReference}</div>
          <div className="text-xs text-[#4B6358]">{row.payslipNumber || ''}</div>
        </div>
      ),
    },
    {
      key: 'employee',
      header: 'Employee',
      render: (row) => (
        <div>
          <div className="font-semibold text-[#1C2C25]">{row.employeeName || row.employeeId.slice(0, 8)}</div>
          <div className="text-xs text-[#4B6358]">{row.employeeCode || ''}</div>
        </div>
      ),
    },
    {
      key: 'method',
      header: 'Method & Ref',
      render: (row) => (
        <span className="text-xs">
          {row.paymentMethod} {row.transactionId ? `• ${row.transactionId}` : ''}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      render: (row) => <strong className="text-[#173F33]">{formatHrCurrency(row.amount, lang)}</strong>,
    },
    {
      key: 'date',
      header: 'Disbursed At',
      render: (row) => <span className="text-xs">{formatAdminDateTime(row.disbursedAt, lang)}</span>,
    },
  ]

  const runsErr = runsQuery.error ? extractHrError(runsQuery.error) : null

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#173F33] tracking-tight">
            {t('nav.payroll', 'Payroll & Payslips')}
          </h1>
          <p className="text-sm text-[#4B6358] mt-1">
            Period calculation with integer-paise precision, maker-checker approval, immutable finalization, and disbursement register.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ClayButton
            size="sm"
            variant="secondary"
            leftIcon={<RefreshCw size={15} />}
            onClick={() => {
              runsQuery.refetch()
              if (selectedRunId) runDetailQuery.refetch()
              paymentsQuery.refetch()
            }}
          >
            Refresh
          </ClayButton>
          {canInitiateAndPay && (
            <ClayButton size="sm" leftIcon={<Plus size={15} />} onClick={() => setIsInitOpen(true)}>
              Initiate Payroll Run
            </ClayButton>
          )}
        </div>
      </div>

      {bannerError && <ClayAlert type="danger" message={bannerError} />}
      {bannerSuccess && <ClayAlert type="success" message={bannerSuccess} />}
      {runsErr && (
        <ClayAlert
          type={runsErr.isForbidden ? 'warning' : 'danger'}
          message={runsErr.message}
          action={!runsErr.isForbidden ? <ClayButton size="sm" variant="secondary" onClick={() => runsQuery.refetch()}>Retry</ClayButton> : undefined}
        />
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <ClayStatCard title="Payroll Runs" value={runs.length} icon={<FileText size={20} className="text-[#173F33]" />} />
        <ClayStatCard
          title="Finalized / Paid"
          value={runs.filter((r) => r.status === 'FINALIZED' || r.status === 'PAID').length}
          icon={<Lock size={20} className="text-[#245844]" />}
        />
        <ClayStatCard
          title="Awaiting Approval"
          value={runs.filter((r) => r.status === 'UNDER_REVIEW').length}
          icon={<CheckCircle2 size={20} className="text-[#8A6B2F]" />}
        />
        <ClayStatCard
          title="Filtered Net Payroll"
          value={formatHrCurrency(totalRunNet, lang)}
          icon={<IndianRupee size={20} className="text-[#173F33]" />}
        />
      </div>

      <ClayTabs
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as any)}
        tabs={[
          { id: 'runs', label: 'Payroll Runs & Payslips', badge: runs.length },
          { id: 'payments', label: 'Disbursement History', badge: paymentsQuery.data?.length },
        ]}
      />

      {activeTab === 'runs' && (
        <>
          <ClayCard className="!p-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <ClaySelect
                label="Year"
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                options={[
                  { label: 'All Years', value: '' },
                  { label: String(now.getFullYear()), value: String(now.getFullYear()) },
                  { label: String(now.getFullYear() - 1), value: String(now.getFullYear() - 1) },
                ]}
              />
              <ClaySelect
                label="Center Scope"
                value={centerFilter}
                onChange={(e) => setCenterFilter(e.target.value)}
                options={[
                  { label: 'All Authorized Centers', value: '' },
                  ...(centersQuery.data || []).map((c) => ({ label: `${c.name} (${c.code})`, value: c.id })),
                ]}
              />
            </div>
          </ClayCard>

          <ClayCard className="!p-0 overflow-hidden">
            <ClayTable
              columns={runColumns}
              data={runs}
              keyExtractor={(r) => r.id}
              isLoading={runsQuery.isLoading}
              emptyMessage="No payroll runs initiated yet"
              emptySubtext="Initiate a monthly payroll run to compute employee earnings, deductions, and advance recoveries."
              onRowClick={(row) => setSelectedRunId(row.id)}
            />
          </ClayCard>

          {activeRun && (
            <ClayCard className="space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-[#DDE9DC]">
                <div>
                  <h2 className="text-lg font-extrabold text-[#173F33]">
                    Payroll Run {activeRun.year}-{String(activeRun.month).padStart(2, '0')}
                  </h2>
                  <p className="text-xs text-[#4B6358]">
                    {activeRun.totalEmployees} employees • Gross {formatHrCurrency(activeRun.totalGrossSalary, lang)} • Net{' '}
                    {formatHrCurrency(activeRun.totalNetSalary, lang)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <ClayBadge variant={badgeVariantForHrStatus(activeRun.status)}>
                    {translateAdminStatus(activeRun.status, lang)}
                  </ClayBadge>

                  {canInitiateAndPay &&
                    (activeRun.status === 'DRAFT' || activeRun.status === 'UNDER_REVIEW') && (
                      <ClayButton
                        size="sm"
                        leftIcon={<Calculator size={14} />}
                        isLoading={calculateMutation.isPending}
                        onClick={() => calculateMutation.mutate(activeRun.id)}
                      >
                        Calculate & Preview
                      </ClayButton>
                    )}

                  {canApproveAndFinalize && activeRun.status === 'UNDER_REVIEW' && (
                    <>
                      <ClayButton
                        size="sm"
                        variant="success"
                        leftIcon={<CheckCircle2 size={14} />}
                        isLoading={approveMutation.isPending}
                        onClick={() => approveMutation.mutate({ runId: activeRun.id, action: 'APPROVE' })}
                      >
                        Approve Run
                      </ClayButton>
                      <ClayButton
                        size="sm"
                        variant="danger"
                        leftIcon={<XCircle size={14} />}
                        isLoading={approveMutation.isPending}
                        onClick={() => approveMutation.mutate({ runId: activeRun.id, action: 'REJECT' })}
                      >
                        Return to Draft
                      </ClayButton>
                    </>
                  )}

                  {canApproveAndFinalize && activeRun.status === 'APPROVED' && (
                    <ClayButton
                      size="sm"
                      variant="primary"
                      leftIcon={<Lock size={14} />}
                      isLoading={finalizeMutation.isPending}
                      onClick={() => finalizeMutation.mutate(activeRun.id)}
                    >
                      Finalize & Lock
                    </ClayButton>
                  )}
                </div>
              </div>

              {(activeRun.status === 'FINALIZED' || activeRun.status === 'PAID') && (
                <ClayAlert
                  type="info"
                  message="This payroll run is locked for historical integrity. Attendance or salary changes no longer alter finalized payslips."
                />
              )}

              <ClayTable
                columns={payslipColumns}
                data={payslips}
                keyExtractor={(p) => p.id}
                isLoading={runDetailQuery.isLoading}
                emptyMessage="No calculated payslips yet"
                emptySubtext="Run Calculate & Preview to generate employee-wise payslips from attendance & active salary rules."
              />
            </ClayCard>
          )}
        </>
      )}

      {activeTab === 'payments' && (
        <ClayCard className="!p-0 overflow-hidden">
          <ClayTable
            columns={paymentColumns}
            data={paymentsQuery.data || []}
            keyExtractor={(p) => p.id}
            isLoading={paymentsQuery.isLoading}
            emptyMessage="No salary disbursements recorded"
          />
        </ClayCard>
      )}

      {/* Initiate Payroll Modal */}
      <ClayModal
        isOpen={isInitOpen}
        onClose={() => setIsInitOpen(false)}
        title="Initiate Payroll Period"
        subtitle="Creates a draft payroll run for an organization or single center."
        maxWidth="md"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <ClayInput
              label="Year *"
              type="number"
              value={initForm.year}
              onChange={(e) => setInitForm((p) => ({ ...p, year: e.target.value }))}
            />
            <ClaySelect
              label="Month *"
              value={initForm.month}
              onChange={(e) => setInitForm((p) => ({ ...p, month: e.target.value }))}
              options={MONTH_OPTIONS}
            />
          </div>
          <ClaySelect
            label="Center Scope"
            value={initForm.centerId}
            onChange={(e) => setInitForm((p) => ({ ...p, centerId: e.target.value }))}
            options={[
              { label: 'Organization-Wide Payroll', value: '' },
              ...(centersQuery.data || []).map((c) => ({ label: `${c.name} (${c.code})`, value: c.id })),
            ]}
          />
          <ClayInput
            label="Notes"
            value={initForm.notes}
            onChange={(e) => setInitForm((p) => ({ ...p, notes: e.target.value }))}
          />
          <div className="flex justify-end gap-2 pt-3 border-t border-[#DDE9DC]">
            <ClayButton variant="secondary" onClick={() => setIsInitOpen(false)}>
              Cancel
            </ClayButton>
            <ClayButton isLoading={initiateMutation.isPending} onClick={() => initiateMutation.mutate()}>
              Create Draft Run
            </ClayButton>
          </div>
        </div>
      </ClayModal>

      {/* Printable Payslip Modal */}
      <ClayModal
        isOpen={Boolean(viewingPayslip)}
        onClose={() => setViewingPayslip(null)}
        title={viewingPayslip ? `Payslip ${viewingPayslip.payslipNumber}` : 'Payslip'}
        subtitle={viewingPayslip ? `${viewingPayslip.employeeName || ''} • ${viewingPayslip.designation || ''}` : undefined}
        maxWidth="xl"
      >
        {viewingPayslip && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#F7F5EB] p-3 rounded-xl border border-[#DDE9DC] text-xs">
              <div>
                <span className="text-[#4B6358] block">Payable Days</span>
                <strong>
                  {viewingPayslip.presentDays + viewingPayslip.paidLeaveDays} / {viewingPayslip.totalWorkingDays}
                </strong>
              </div>
              <div>
                <span className="text-[#4B6358] block">Overtime</span>
                <strong>{viewingPayslip.overtimeHours} hrs</strong>
              </div>
              <div>
                <span className="text-[#4B6358] block">Payment Status</span>
                <strong>{viewingPayslip.paymentStatus}</strong>
              </div>
              <div>
                <span className="text-[#4B6358] block">Bank Account</span>
                <strong>{viewingPayslip.bankAccountNumberMask || 'Cash / On File'}</strong>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-3 rounded-xl border border-[#DDE9DC] space-y-1.5">
                <h4 className="font-bold text-[#173F33] uppercase">Earnings</h4>
                <div className="flex justify-between"><span>Earned Basic</span><span>{formatHrCurrency(viewingPayslip.earnedBasic, lang)}</span></div>
                <div className="flex justify-between"><span>HRA</span><span>{formatHrCurrency(viewingPayslip.hra, lang)}</span></div>
                <div className="flex justify-between"><span>Travel Allowance</span><span>{formatHrCurrency(viewingPayslip.travelAllowance, lang)}</span></div>
                <div className="flex justify-between"><span>Special Allowance</span><span>{formatHrCurrency(viewingPayslip.specialAllowance, lang)}</span></div>
                <div className="flex justify-between"><span>Medical Allowance</span><span>{formatHrCurrency(viewingPayslip.medicalAllowance, lang)}</span></div>
                <div className="flex justify-between"><span>Overtime</span><span>{formatHrCurrency(viewingPayslip.overtimeAmount, lang)}</span></div>
                <div className="flex justify-between pt-2 border-t border-[#DDE9DC] font-bold text-[#173F33]">
                  <span>Gross Earnings</span>
                  <span>{formatHrCurrency(viewingPayslip.grossEarnings, lang)}</span>
                </div>
              </div>

              <div className="p-3 rounded-xl border border-[#DDE9DC] space-y-1.5">
                <h4 className="font-bold text-[#8A6B2F] uppercase">Deductions</h4>
                <div className="flex justify-between"><span>Provident Fund</span><span>{formatHrCurrency(viewingPayslip.pfDeduction, lang)}</span></div>
                <div className="flex justify-between"><span>Taxes (PT/TDS)</span><span>{formatHrCurrency(viewingPayslip.taxDeduction, lang)}</span></div>
                <div className="flex justify-between"><span>Advance Recovery</span><span>{formatHrCurrency(viewingPayslip.advanceRecovery, lang)}</span></div>
                <div className="flex justify-between"><span>Other Deductions</span><span>{formatHrCurrency(viewingPayslip.otherDeductions, lang)}</span></div>
                <div className="flex justify-between pt-2 border-t border-[#DDE9DC] font-bold text-[#8A6B2F]">
                  <span>Total Deductions</span>
                  <span>{formatHrCurrency(viewingPayslip.totalDeductions, lang)}</span>
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#E6F2EC] border border-[#245844]/30 flex items-center justify-between">
              <span className="text-sm font-bold text-[#173F33]">Net Salary Payable</span>
              <span className="text-xl font-extrabold text-[#173F33]">{formatHrCurrency(viewingPayslip.netSalary, lang)}</span>
            </div>

            <div className="flex justify-end gap-2 print:hidden">
              <ClayButton variant="secondary" onClick={() => setViewingPayslip(null)}>
                Close
              </ClayButton>
              <ClayButton leftIcon={<Printer size={15} />} onClick={() => window.print()}>
                {t('common.printA4', 'Print A4')}
              </ClayButton>
            </div>
          </div>
        )}
      </ClayModal>

      {/* Disburse Salary Modal */}
      <ClayModal
        isOpen={Boolean(payingPayslip)}
        onClose={() => setPayingPayslip(null)}
        title="Disburse Employee Salary"
        subtitle={payingPayslip ? `${payingPayslip.employeeName || ''} • ${formatHrCurrency(payingPayslip.netSalary, lang)}` : undefined}
        maxWidth="md"
      >
        <div className="space-y-3">
          <ClaySelect
            label="Payment Method *"
            value={payForm.paymentMethod}
            onChange={(e) => setPayForm((p) => ({ ...p, paymentMethod: e.target.value as HrSalaryPaymentMethod }))}
            options={PAYMENT_METHODS}
          />
          <ClayInput
            label="Bank UTR / Transaction Reference"
            value={payForm.transactionId}
            placeholder="UTR20260331001"
            onChange={(e) => setPayForm((p) => ({ ...p, transactionId: e.target.value }))}
          />
          <ClayInput
            label="Disbursement Notes"
            value={payForm.notes}
            onChange={(e) => setPayForm((p) => ({ ...p, notes: e.target.value }))}
          />
          <div className="flex justify-end gap-2 pt-3 border-t border-[#DDE9DC]">
            <ClayButton variant="secondary" onClick={() => setPayingPayslip(null)}>
              Cancel
            </ClayButton>
            <ClayButton variant="success" isLoading={disburseMutation.isPending} onClick={() => disburseMutation.mutate()}>
              Confirm Disbursement
            </ClayButton>
          </div>
        </div>
      </ClayModal>

      {/* Payroll Audit Modal */}
      <ClayModal isOpen={Boolean(auditRunId)} onClose={() => setAuditRunId(null)} title="Payroll Audit Log" maxWidth="lg">
        {auditsQuery.isLoading ? (
          <p className="text-xs text-[#4B6358]">Loading audit trail...</p>
        ) : (auditsQuery.data || []).length === 0 ? (
          <p className="text-xs text-[#4B6358]">No audit transitions recorded yet.</p>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {(auditsQuery.data || []).map((a) => (
              <div key={a.id} className="p-3 rounded-xl border border-[#DDE9DC] text-xs bg-[#FFFEFA]">
                <div className="flex items-center justify-between font-bold text-[#173F33]">
                  <span>{a.action}</span>
                  <span>{formatAdminDateTime(a.timestamp, lang)}</span>
                </div>
                <div className="text-[#4B6358] mt-1">
                  {a.previousState || 'INIT'} → {a.newState || 'DONE'}
                </div>
              </div>
            ))}
          </div>
        )}
      </ClayModal>
    </div>
  )
}
