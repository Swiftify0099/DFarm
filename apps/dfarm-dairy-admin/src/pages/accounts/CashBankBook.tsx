import React, { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import { useTranslation } from '@/i18n/I18nContext'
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
import { Download, FileSpreadsheet, FileText, PlusCircle, Printer, Wallet } from 'lucide-react'

export const CashBankBook: React.FC = () => {
  const queryClient = useQueryClient()
  const { hasPermission } = useAuth()
  const { lang, t } = useTranslation()
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), [])
  const monthStartIso = useMemo(() => `${new Date().toISOString().slice(0, 7)}-01`, [])

  const [fromDate, setFromDate] = useState(monthStartIso)
  const [toDate, setToDate] = useState(todayIso)
  const [showAddModal, setShowAddModal] = useState(false)
  const [direction, setDirection] = useState<'INFLOW' | 'OUTFLOW'>('INFLOW')
  const [channel, setChannel] = useState<'CASH' | 'ONLINE' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE'>('CASH')
  const [amount, setAmount] = useState('')
  const [counterparty, setCounterparty] = useState('')
  const [ref, setRef] = useState('')
  const [desc, setDesc] = useState('')
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)

  const canManage = hasPermission('accounts:cashbook_manage' as any) || hasPermission('billing:manage' as any)

  const { data: cashBook, isLoading } = useQuery({
    queryKey: ['cashBankBook', fromDate, toDate],
    queryFn: () => api.reports.getCashBankBook({ fromDate, toDate }),
  })

  const addMutation = useMutation({
    mutationFn: () =>
      api.reports.addCashBankEntry({
        entryDate: todayIso,
        entryType: direction === 'INFLOW' ? 'OPENING_FLOAT_OR_DEPOSIT' : 'MANUAL_TREASURY_OUTFLOW',
        paymentChannel: channel,
        direction,
        amount: Number(amount),
        counterpartyName: counterparty.trim() || undefined,
        paymentReference: ref.trim() || undefined,
        description: desc.trim(),
        idempotencyKey: `CB-${Date.now()}`,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cashBankBook'] })
      setShowAddModal(false)
      setAmount('')
      setDesc('')
      setNotice({ type: 'success', message: 'Cash / Bank Book entry recorded.' })
    },
    onError: (err: any) => setNotice({ type: 'danger', message: err?.message || 'Failed to record entry.' }),
  })

  const summary = cashBook?.summary || {}
  const entries = cashBook?.entries || []

  const columns: Column<any>[] = [
    { key: 'entryDate', header: 'Date / Source', render: (r) => <div><span className="font-mono text-xs font-bold">{r.entryDate}</span><p className="text-[10px] text-[#817A75]">{r.source}</p></div> },
    { key: 'description', header: 'Description / Counterparty', render: (r) => <div><p className="text-xs font-semibold text-[#211B18]">{r.description}</p>{r.counterparty && <p className="text-[10px] text-[#817A75]">{r.counterparty} {r.paymentReference ? `• ${r.paymentReference}` : ''}</p>}</div> },
    { key: 'paymentChannel', header: 'Channel', render: (r) => <ClayBadge variant="neutral">{r.paymentChannel}</ClayBadge> },
    {
      key: 'amount',
      header: 'Inflow / Outflow',
      align: 'right',
      render: (r) => (
        <span className={`font-black text-xs ${r.direction === 'INFLOW' ? 'text-emerald-700' : 'text-red-700'}`}>
          {r.direction === 'INFLOW' ? '+' : '-'}₹{Number(r.amount).toFixed(2)}
        </span>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left">
        <div>
          <h1 className="text-2xl font-black text-[#211B18] tracking-tight flex items-center gap-2">
            <Wallet className="text-[#FF6A00]" /> Cash &amp; Bank Book
          </h1>
          <p className="text-xs text-[#817A75] mt-1">
            Consolidated cash &amp; bank register across retail milk sales, bulk settlements, feed store, advances, expenses &amp; farmer payouts
          </p>
        </div>
        <div className="flex flex-wrap gap-2 dfarm-no-print">
          <ClayButton
            size="sm"
            variant="secondary"
            onClick={() => api.reports.downloadFormattedReport('/reports/cash-bank-book', 'pdf', { fromDate, toDate, locale: lang }, `dfarm-cash-bank-book-${fromDate}`)}
            leftIcon={<FileText size={14} />}
          >
            PDF
          </ClayButton>
          <ClayButton
            size="sm"
            variant="secondary"
            onClick={() => api.reports.downloadFormattedReport('/reports/cash-bank-book', 'xlsx', { fromDate, toDate, locale: lang }, `dfarm-cash-bank-book-${fromDate}`)}
            leftIcon={<FileSpreadsheet size={14} />}
          >
            {t('common.exportExcel')}
          </ClayButton>
          <ClayButton
            size="sm"
            variant="secondary"
            onClick={() => api.reports.downloadReportFile(`/reports/cash-bank-book?fromDate=${fromDate}&toDate=${toDate}&format=csv&locale=${lang}`, 'dfarm-cash-bank-book.csv')}
            leftIcon={<Download size={14} />}
          >
            CSV
          </ClayButton>
          <ClayButton
            size="sm"
            variant="secondary"
            onClick={() => window.print()}
            leftIcon={<Printer size={14} />}
          >
            {t('common.printA4')}
          </ClayButton>
          {canManage && (
            <ClayButton size="sm" variant="primary" onClick={() => setShowAddModal(true)} leftIcon={<PlusCircle size={14} />}>
              Manual Cash/Bank Entry
            </ClayButton>
          )}
        </div>
      </div>

      {notice && <ClayAlert type={notice.type} message={notice.message} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <ClayStatCard title="Cash Inflow / Outflow" value={`₹${Number(summary.totalCashIn || 0).toFixed(2)}`} subtitle={`Outflow ₹${Number(summary.totalCashOut || 0).toFixed(2)}`} />
        <ClayStatCard title="Net Counter Cash" value={`₹${Number(summary.netCashBalance || 0).toFixed(2)}`} subtitle="Physical drawer net" />
        <ClayStatCard title="Bank / UPI Net" value={`₹${Number(summary.netBankBalance || 0).toFixed(2)}`} subtitle={`In ₹${Number(summary.totalBankIn || 0).toFixed(2)} / Out ₹${Number(summary.totalBankOut || 0).toFixed(2)}`} />
        <ClayStatCard title="Combined Treasury Net" value={`₹${Number(summary.netCombinedCashAndBank || 0).toFixed(2)}`} subtitle={`${entries.length} ledger movements`} />
      </div>

      <ClayCard className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4 max-w-md">
          <ClayInput label="From Date" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          <ClayInput label="To Date" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
        </div>
        <ClayTable columns={columns} data={entries} keyExtractor={(r) => String(r.id || `${r.entryDate}-${r.description}`)} isLoading={isLoading} emptyMessage="No cash or bank transactions in selected range." />
      </ClayCard>

      <ClayModal isOpen={showAddModal} onClose={() => setShowAddModal(false)} title="Record Treasury Cash / Bank Entry">
        <form onSubmit={(e) => { e.preventDefault(); addMutation.mutate() }} className="space-y-3 text-left">
          <div className="grid grid-cols-2 gap-2">
            <ClaySelect label="Direction" value={direction} onChange={(e) => setDirection(e.target.value as any)} options={[{ label: 'Cash / Bank Inflow (+)', value: 'INFLOW' }, { label: 'Cash / Bank Outflow (-)', value: 'OUTFLOW' }]} />
            <ClaySelect label="Channel" value={channel} onChange={(e) => setChannel(e.target.value as any)} options={[{ label: 'Cash', value: 'CASH' }, { label: 'Bank Transfer', value: 'BANK_TRANSFER' }, { label: 'UPI', value: 'UPI' }, { label: 'Cheque', value: 'CHEQUE' }]} />
          </div>
          <ClayInput label="Amount (₹)" type="number" step="0.01" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} required />
          <ClayInput label="Counterparty (Optional)" value={counterparty} onChange={(e) => setCounterparty(e.target.value)} />
          <ClayInput label="Reference # (Optional)" value={ref} onChange={(e) => setRef(e.target.value)} />
          <ClayInput label="Description" placeholder="e.g. Opening cash float added" value={desc} onChange={(e) => setDesc(e.target.value)} required />
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton variant="ghost" type="button" onClick={() => setShowAddModal(false)}>Cancel</ClayButton>
            <ClayButton variant="primary" type="submit" isLoading={addMutation.isPending}>Save Entry</ClayButton>
          </div>
        </form>
      </ClayModal>
    </div>
  )
}
