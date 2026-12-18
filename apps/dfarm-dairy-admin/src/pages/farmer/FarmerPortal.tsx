import React, { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import { useTranslation } from '@/i18n/I18nContext'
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
import { BookOpen, Clock, Download, Droplet, FileSpreadsheet, FileText, Gift, HandCoins, LifeBuoy, PlusCircle, Printer, ShieldAlert, WifiOff } from 'lucide-react'
import { createStableIdempotencyKey } from '@/utils/permissions'

export type FarmerPortalSection = 'HOME' | 'COLLECTIONS' | 'LEDGER' | 'BILLS' | 'BONUS'

export const FarmerPortal: React.FC<{ initialSection?: FarmerPortalSection }> = ({
  initialSection = 'HOME',
}) => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user, isPendingFarmer, isOnline, hasPermission, refreshSession } = useAuth()
  const { lang, t } = useTranslation()

  const [section, setSection] = useState<FarmerPortalSection>(initialSection)
  const [showReqModal, setShowReqModal] = useState(false)
  const [reqAmount, setReqAmount] = useState('')
  const [reqReason, setReqReason] = useState('')
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)
  const [selectedDocType, setSelectedDocType] = useState<string>('ACCOUNT_STATEMENT')
  const [docPrintView, setDocPrintView] = useState<CanonicalReportDocumentView | null>(null)
  const [isDocBusy, setIsDocBusy] = useState(false)

  const customerId = user?.id || ''
  const memStatus = String(user?.membershipStatus || user?.status || '').toUpperCase()
  const farmerPendingRestricted =
    Boolean(isPendingFarmer) ||
    ['PENDING_APPROVAL', 'REJECTED', 'SUSPENDED', 'UNREGISTERED'].includes(memStatus)
  const canQueryOperational = Boolean(customerId) && !farmerPendingRestricted && isOnline
  const canRequestAdvance = !farmerPendingRestricted && isOnline && hasPermission('advances:request' as any)

  const { data: collections = [], isLoading: isCollectionsLoading } = useQuery({
    queryKey: ['farmerCollections', user?.dairyId, customerId],
    queryFn: () => api.collections.getFarmerHistory(100),
    enabled: canQueryOperational,
  })

  const { data: ledgerSummary, isError: isLedgerSummaryError } = useQuery({
    queryKey: ['farmerLedgerSummary', user?.dairyId, customerId],
    queryFn: () => api.ledger.getCustomerSummary(customerId),
    enabled: canQueryOperational,
  })

  const { data: ledgerEntries = [] } = useQuery({
    queryKey: ['farmerLedgerEntries', user?.dairyId, customerId],
    queryFn: () => api.ledger.getEntries(customerId),
    enabled: canQueryOperational,
  })

  const { data: advances = [] } = useQuery({
    queryKey: ['farmerAdvances', user?.dairyId, customerId],
    queryFn: () => api.advances.list({ customerId }),
    enabled: canQueryOperational,
  })

  const { data: bills = [] } = useQuery({
    queryKey: ['farmerBills', user?.dairyId, customerId],
    queryFn: () => api.billing.getBills(false),
    enabled: canQueryOperational,
  })

  const { data: bonusRows = [] } = useQuery({
    queryKey: ['farmerBonus', user?.dairyId, customerId],
    queryFn: () => api.bonus.listMyStatements(),
    enabled: canQueryOperational,
  })

  // Keep synced when navigating via sidebar routes
  React.useEffect(() => {
    setSection(initialSection)
  }, [initialSection])

  const requestAdvanceMutation = useMutation({
    mutationFn: () =>
      api.advances.request({
        customerId,
        requestedAmount: Number(reqAmount),
        reason: reqReason.trim(),
        recoveryType: 'MONTHLY_BILL_DEDUCTION',
        idempotencyKey: createStableIdempotencyKey('FARMER-ADV', [user?.dairyId, customerId, reqAmount, reqReason]),
      }),
    onSuccess: (adv) => {
      queryClient.invalidateQueries({ queryKey: ['farmerAdvances'] })
      setShowReqModal(false)
      setReqAmount('')
      setReqReason('')
      setNotice({ type: 'success', message: `Advance request ${adv?.advanceNumber || ''} submitted for supervisor approval.` })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Unable to submit advance request.' }),
  })

  const activeAdvanceTotal = useMemo(
    () => advances.filter((a) => a.status === 'ACTIVE').reduce((s, a) => s + Number(a.outstandingAmount || 0), 0),
    [advances]
  )
  const totalMilkLiters = useMemo(
    () => collections.reduce((s: number, c: any) => s + Number(c.weightLiters ?? c.quantityLiters ?? c.netWeight ?? 0), 0),
    [collections]
  )
  const totalBonusEarned = useMemo(
    () => bonusRows.filter((b: any) => b.payoutStatus === 'POSTED').reduce((s: number, b: any) => s + Number(b.finalBonusAmount || 0), 0),
    [bonusRows]
  )

  const collectionCols: Column<any>[] = [
    { key: 'date', header: 'Date / Shift', render: (r) => <span className="font-mono text-xs">{r.date || r.businessDate} ({r.shift || r.shiftType})</span> },
    { key: 'category', header: 'Milk', render: (r) => <ClayBadge variant="neutral">{r.milkCategory || r.category}</ClayBadge> },
    { key: 'weight', header: 'Qty (L)', align: 'right', render: (r) => <span className="font-bold text-xs">{Number(r.weightLiters ?? r.netWeight ?? 0).toFixed(2)}</span> },
    { key: 'quality', header: 'FAT / SNF', render: (r) => <span className="text-xs font-mono">{r.fatPercentage ?? '—'} / {r.snfPercentage ?? '—'}</span> },
    { key: 'amount', header: 'Amount', align: 'right', render: (r) => <span className="font-black text-xs text-emerald-700">₹{Number(r.totalAmount || 0).toFixed(2)}</span> },
  ]

  if (farmerPendingRestricted) {
    return (
      <div className="space-y-6 text-left max-w-2xl mx-auto">
        <div>
          <h1 className="text-2xl font-black text-[#173F33] tracking-tight">
            {user?.fullName || 'Farmer Producer'} {user?.customerCode ? `(${user.customerCode})` : ''}
          </h1>
          <p className="text-xs text-[#4B6358] mt-1">
            {user?.dairyName} • {t('app.subtitle')}
          </p>
        </div>

        <ClayCard className="p-6 space-y-4 border-amber-200 bg-amber-50/40">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-amber-100 text-amber-800 shrink-0">
              <Clock size={20} />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-extrabold text-[#1C2C25]">
                  Dairy Membership Status: {memStatus || 'PENDING_APPROVAL'}
                </h2>
                <ClayBadge variant="pending">{memStatus || 'PENDING_APPROVAL'}</ClayBadge>
              </div>
              <p className="text-xs text-[#4B6358] leading-relaxed">
                Your registration with <strong>{user?.dairyName || 'this Dairy Cooperative'}</strong> is awaiting verification by a Dairy Administrator. Milk diary records, ledger khata, bills, bonus statements, and advance requests remain locked until membership is approved.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 pt-2">
            <ClayButton size="sm" variant="primary" onClick={() => refreshSession()} leftIcon={<ShieldAlert size={14} />}>
              Check Approval Status
            </ClayButton>
            <ClayButton size="sm" variant="secondary" onClick={() => navigate('/support')} leftIcon={<LifeBuoy size={14} />}>
              Contact Dairy Support
            </ClayButton>
          </div>
        </ClayCard>
      </div>
    )
  }

  return (
    <div className="space-y-6 text-left">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-[#211B18] tracking-tight">
            {user?.fullName || 'Farmer Producer'} {user?.customerCode ? `(${user.customerCode})` : ''}
          </h1>
          <p className="text-xs text-[#817A75] mt-1">
            {user?.dairyName} • {t('app.subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ClayButton size="sm" variant="secondary" onClick={() => navigate('/support')} leftIcon={<LifeBuoy size={14} />}>
            Help &amp; Support
          </ClayButton>
          <ClayButton size="sm" variant="secondary" onClick={() => window.print()} leftIcon={<Printer size={14} />} disabled={!isOnline}>
            Print Passbook View
          </ClayButton>
          <ClayButton size="sm" variant="primary" onClick={() => setShowReqModal(true)} leftIcon={<PlusCircle size={14} />} disabled={!canRequestAdvance}>
            Request Advance
          </ClayButton>
        </div>
      </div>

      {!isOnline && (
        <ClayAlert
          type="danger"
          title="Offline Mode (Fail-Closed)"
          message="Internet connection lost. Verified server balances, passbook receipts, bills, and advance submissions are suspended (fail-closed) until connectivity restores."
        />
      )}

      {notice && <ClayAlert type={notice.type} message={notice.message} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <ClayStatCard
          title="Khata Payable Balance"
          value={
            !isOnline || isLedgerSummaryError || ledgerSummary?.currentBalance === undefined
              ? '—'
              : `₹${Number(ledgerSummary.currentBalance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`
          }
          subtitle={isOnline ? 'Server-verified milk balance' : 'Offline — unverified'}
        />
        <ClayStatCard
          title="Milk Supplied (Recent)"
          value={isOnline ? `${totalMilkLiters.toFixed(1)} L` : '—'}
          subtitle={`${collections.length} pour receipts`}
        />
        <ClayStatCard
          title="Active Advance Due"
          value={isOnline ? `₹${activeAdvanceTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '—'}
          subtitle={`${advances.filter((a) => a.status === 'ACTIVE').length} active advances`}
        />
        <ClayStatCard
          title="Annual Bonus Credited"
          value={isOnline ? `₹${totalBonusEarned.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '—'}
          subtitle={`${bonusRows.length} scheme allocations`}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <ClayButton size="sm" variant={section === 'HOME' ? 'primary' : 'ghost'} onClick={() => setSection('HOME')}>Overview</ClayButton>
        <ClayButton size="sm" variant={section === 'COLLECTIONS' ? 'primary' : 'ghost'} onClick={() => setSection('COLLECTIONS')} leftIcon={<Droplet size={14} />}>My Milk Diary</ClayButton>
        <ClayButton size="sm" variant={section === 'LEDGER' ? 'primary' : 'ghost'} onClick={() => setSection('LEDGER')} leftIcon={<HandCoins size={14} />}>Khata &amp; Advances</ClayButton>
        <ClayButton size="sm" variant={section === 'BILLS' ? 'primary' : 'ghost'} onClick={() => setSection('BILLS')} leftIcon={<FileText size={14} />}>My Bills ({bills.length})</ClayButton>
        <ClayButton size="sm" variant={section === 'BONUS' ? 'primary' : 'ghost'} onClick={() => setSection('BONUS')} leftIcon={<Gift size={14} />}>Bonus ({bonusRows.length})</ClayButton>
      </div>

      {(section === 'HOME' || section === 'COLLECTIONS') && (
        <ClayCard className="p-4 space-y-3">
          <h3 className="font-bold text-sm text-[#211B18] flex items-center gap-2">
            <Droplet size={16} className="text-[#FF6A00]" /> Milk Collection Diary
          </h3>
          <ClayTable columns={collectionCols} data={collections.slice(0, section === 'HOME' ? 10 : 100)} keyExtractor={(r) => String(r.id || r.transactionCode || `${r.date}-${r.totalAmount}`)} emptyMessage="No milk collections recorded yet." />
        </ClayCard>
      )}

      {(section === 'HOME' || section === 'LEDGER') && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ClayCard className="p-4 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-2"><HandCoins size={16} className="text-[#FF6A00]" /> My Advances &amp; Recoveries</h3>
            {advances.length === 0 ? <p className="text-xs text-[#817A75]">No advances on record.</p> : (
              <div className="space-y-2">
                {advances.map((a: any) => (
                  <div key={a.id} className="p-3 rounded-xl border border-[#F1E7E0] bg-[#FCF8F5] text-xs flex justify-between items-center">
                    <div>
                      <span className="font-mono font-bold">{a.advanceNumber}</span>
                      <p className="text-[11px] text-[#817A75]">{a.advanceDate} • {a.reason}</p>
                      <p className="text-[10px] text-[#817A75]">Principal ₹{Number(a.principalAmount).toFixed(2)} • Recovered ₹{Number(a.totalRecoveredAmount).toFixed(2)}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-black text-[#FF6A00]">₹{Number(a.outstandingAmount).toFixed(2)}</p>
                      <ClayBadge variant={a.status === 'FULLY_RECOVERED' ? 'approved' : a.status === 'REJECTED' ? 'rejected' : 'warning'}>{a.status}</ClayBadge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ClayCard>

          <ClayCard className="p-4 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-2"><BookOpen size={16} className="text-[#FF6A00]" /> Recent Khata Transactions</h3>
            {ledgerEntries.length === 0 ? <p className="text-xs text-[#817A75]">No ledger entries yet.</p> : (
              <div className="max-h-72 overflow-y-auto divide-y divide-[#F1E7E0] text-xs">
                {ledgerEntries.slice(0, 25).map((e: any) => (
                  <div key={e.id} className="py-2 flex justify-between">
                    <div>
                      <p className="font-semibold text-[#211B18]">{e.description || e.transactionType}</p>
                      <p className="text-[10px] text-[#817A75]">{String(e.timestamp || '').slice(0, 10)}</p>
                    </div>
                    <span className={`font-bold ${e.direction === 'CREDIT' ? 'text-emerald-700' : 'text-red-700'}`}>
                      {e.direction === 'CREDIT' ? '+' : '-'}₹{Number(e.amount).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </ClayCard>
        </div>
      )}

      {(section === 'HOME' || section === 'BILLS') && (
        <ClayCard className="p-4 space-y-3">
          <h3 className="font-bold text-sm flex items-center gap-2"><FileText size={16} className="text-[#FF6A00]" /> Milk Bills &amp; Settlement PDFs</h3>
          {bills.length === 0 ? <p className="text-xs text-[#817A75]">No bills generated yet.</p> : (
            <div className="space-y-2">
              {bills.map((b: any) => (
                <div key={b.id} className="p-3 rounded-xl border border-[#F1E7E0] flex flex-wrap justify-between items-center gap-2 text-xs">
                  <div>
                    <span className="font-mono font-bold text-[#211B18]">{b.billNumber}</span>
                    <span className="ml-2 text-[#817A75]">{b.periodStart} to {b.periodEnd}</span>
                    <p className="text-[11px] text-[#817A75]">Milk ₹{Number(b.totalMilkAmount || 0).toFixed(2)} • Net ₹{Number(b.netPayableAmount || 0).toFixed(2)} • Paid ₹{Number(b.amountPaid || 0).toFixed(2)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <ClayBadge variant={b.paymentStatus === 'PAID' ? 'approved' : 'warning'}>{b.paymentStatus}</ClayBadge>
                    <ClayButton size="sm" variant="secondary" onClick={() => api.billing.downloadPdf(b.id, b.billNumber)} leftIcon={<Printer size={13} />}>
                      PDF / Print
                    </ClayButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </ClayCard>
      )}

      {(section === 'HOME' || section === 'BONUS') && (
        <ClayCard className="p-4 space-y-3">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <Gift size={16} className="text-[#FF6A00]" /> Annual Bonus Summary &amp; Statements
            </h3>
            <span className="text-xs font-bold text-emerald-700">
              Total Earned: ₹
              {bonusRows
                .filter((b: any) => b.payoutStatus === 'POSTED' || b.payoutStatus === 'APPROVED')
                .reduce((acc: number, b: any) => acc + Number(b.finalBonusAmount || 0), 0)
                .toFixed(2)}
            </span>
          </div>
          {bonusRows.length === 0 ? (
            <p className="text-xs text-[#817A75]">No bonus schemes allocated to your account yet.</p>
          ) : (
            <div className="space-y-3">
              {bonusRows.map((b: any, idx: number) => (
                <div
                  key={b.id}
                  className="p-3.5 rounded-xl border border-[#F1E7E0] bg-[#FCF8F5] space-y-2 text-xs"
                >
                  <div className="flex flex-wrap justify-between items-start gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-[#211B18]">{b.schemeName}</span>
                        <ClayBadge variant={idx === 0 ? 'cow' : 'neutral'}>{b.financialYear}</ClayBadge>
                        <ClayBadge variant={b.payoutStatus === 'POSTED' ? 'approved' : b.payoutStatus === 'REVERSED' ? 'rejected' : 'warning'}>
                          {b.payoutStatus}
                        </ClayBadge>
                      </div>
                      <p className="text-[11px] text-[#817A75] mt-0.5">
                        {b.schemeCode} • {b.startDate} to {b.endDate} • Model: {b.calculationModel}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="font-black text-emerald-700 text-base">
                        ₹{Number(b.finalBonusAmount || 0).toFixed(2)}
                      </span>
                      {b.ledgerTransactionId && (
                        <p className="text-[10px] font-mono text-[#817A75]">
                          Credit Ref: {String(b.ledgerTransactionId).slice(0, 12)}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] bg-white p-2.5 rounded-lg border border-[#F1E7E0]">
                    <div>
                      <span className="text-[#817A75]">Quantity &amp; Quality Basis:</span>
                      <p className="font-semibold text-[#211B18]">
                        {Number(b.totalLiters || 0).toFixed(2)} L (Cow {Number(b.cowLiters || 0).toFixed(1)}L / Buff{' '}
                        {Number(b.buffaloLiters || 0).toFixed(1)}L) • {b.activeDays ?? 0} days • {b.qualityBasis || `FAT ${b.avgFat ?? '—'}% / SNF ${b.avgSnf ?? '—'}%`}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#817A75]">Calculation Explanation:</span>
                      <p className="font-medium text-[#211B18]">
                        {b.explanationText || b.formulaSummary || 'Calculated on verified dairy milk receipts.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <ClayButton
                      size="sm"
                      variant="secondary"
                      leftIcon={<Printer size={13} />}
                      onClick={async () => {
                        try {
                          await api.bonus.downloadStatementPdf(b.id, b.schemeCode)
                        } catch (err: any) {
                          setNotice({ type: 'danger', message: err?.message || 'Unable to download bonus statement PDF.' })
                        }
                      }}
                    >
                      Download / Print PDF Statement
                    </ClayButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </ClayCard>
      )}

          <ClayModal isOpen={showReqModal} onClose={() => setShowReqModal(false)} title="Request Advance Payment">
        <form onSubmit={(e) => { e.preventDefault(); requestAdvanceMutation.mutate() }} className="space-y-3 text-left">
          <ClayInput label="Amount Needed (₹)" type="number" min="100" step="1" value={reqAmount} onChange={(e) => setReqAmount(e.target.value)} required />
          <ClayInput label="Reason" placeholder="e.g. Cattle fodder / domestic expense" value={reqReason} onChange={(e) => setReqReason(e.target.value)} required />
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton variant="ghost" type="button" onClick={() => setShowReqModal(false)}>Cancel</ClayButton>
            <ClayButton variant="primary" type="submit" isLoading={requestAdvanceMutation.isPending}>Submit Request</ClayButton>
          </div>
        </form>
      </ClayModal>

      {!farmerPendingRestricted && (
        <ClayCard className="p-4 space-y-3 border-[#DDE9DC] dfarm-no-print">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-sm text-[#173F33] flex items-center gap-2">
                <FileText size={16} /> {t('reports.farmerDocsGroup')}
              </h3>
              <p className="text-xs text-[#4B6358]">{t('reports.privacyNotice')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ClaySelect
                label=""
                value={selectedDocType}
                onChange={(e) => setSelectedDocType(e.target.value)}
                options={[
                  { label: t('doc.ACCOUNT_STATEMENT'), value: 'ACCOUNT_STATEMENT' },
                  { label: t('doc.MILK_COLLECTION'), value: 'MILK_COLLECTION' },
                  { label: t('doc.MONTHLY_BILL'), value: 'MONTHLY_BILL' },
                  { label: t('doc.PAYMENT_RECEIPT'), value: 'PAYMENT_RECEIPT' },
                  { label: t('doc.ADVANCE_STATEMENT'), value: 'ADVANCE_STATEMENT' },
                  { label: t('doc.ADVANCE_RECOVERY'), value: 'ADVANCE_RECOVERY' },
                  { label: t('doc.ANNUAL_BONUS'), value: 'ANNUAL_BONUS' },
                  { label: t('doc.OUTSTANDING_BALANCE'), value: 'OUTSTANDING_BALANCE' },
                ]}
              />
              <ClayButton
                size="sm"
                variant="secondary"
                disabled={isDocBusy || !isOnline}
                leftIcon={<FileText size={13} />}
                onClick={async () => {
                  setIsDocBusy(true)
                  try {
                    await api.reports.downloadFarmerDocument(selectedDocType, 'pdf', { customerId, locale: lang })
                  } catch (err: any) {
                    setNotice({ type: 'danger', message: err?.message || 'PDF download failed.' })
                  } finally {
                    setIsDocBusy(false)
                  }
                }}
              >
                PDF
              </ClayButton>
              <ClayButton
                size="sm"
                variant="secondary"
                disabled={isDocBusy || !isOnline}
                leftIcon={<FileSpreadsheet size={13} />}
                onClick={async () => {
                  setIsDocBusy(true)
                  try {
                    await api.reports.downloadFarmerDocument(selectedDocType, 'xlsx', { customerId, locale: lang })
                  } catch (err: any) {
                    setNotice({ type: 'danger', message: err?.message || 'Excel export failed.' })
                  } finally {
                    setIsDocBusy(false)
                  }
                }}
              >
                {t('common.exportExcel')}
              </ClayButton>
              <ClayButton
                size="sm"
                variant="secondary"
                disabled={isDocBusy || !isOnline}
                leftIcon={<Download size={13} />}
                onClick={async () => {
                  setIsDocBusy(true)
                  try {
                    await api.reports.downloadFarmerDocument(selectedDocType, 'csv', { customerId, locale: lang })
                  } catch (err: any) {
                    setNotice({ type: 'danger', message: err?.message || 'CSV export failed.' })
                  } finally {
                    setIsDocBusy(false)
                  }
                }}
              >
                CSV
              </ClayButton>
              <ClayButton
                size="sm"
                variant="primary"
                disabled={isDocBusy || !isOnline}
                leftIcon={<Printer size={13} />}
                onClick={async () => {
                  setIsDocBusy(true)
                  try {
                    const res = await api.reports.getFarmerDocument(selectedDocType, { customerId, locale: lang })
                    if (res?.document) setDocPrintView(res.document)
                  } catch (err: any) {
                    setNotice({ type: 'danger', message: err?.message || 'Unable to load statement preview.' })
                  } finally {
                    setIsDocBusy(false)
                  }
                }}
              >
                {t('common.printA4')}
              </ClayButton>
            </div>
          </div>
        </ClayCard>
      )}

      <DocumentPrintModal
        document={docPrintView}
        onClose={() => setDocPrintView(null)}
        onDownloadPdf={() => void api.reports.downloadFarmerDocument(selectedDocType, 'pdf', { customerId, locale: lang })}
        onDownloadExcel={() => void api.reports.downloadFarmerDocument(selectedDocType, 'xlsx', { customerId, locale: lang })}
        onDownloadCsv={() => void api.reports.downloadFarmerDocument(selectedDocType, 'csv', { customerId, locale: lang })}
        isExporting={isDocBusy}
      />
    </div>
  )
}
