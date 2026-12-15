import React, { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import {
  ClayAlert,
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayInput,
  ClaySelect,
  ClayTable,
} from '@/components/ui'
import { BarChart3, CheckCircle2, Download, PlusCircle, Printer } from 'lucide-react'

const EXPENSE_CATEGORIES = [
  { label: 'Electricity / Power', value: 'ELECTRICITY' },
  { label: 'Rent / Facility', value: 'RENT' },
  { label: 'Salary & Wages', value: 'SALARY_WAGES' },
  { label: 'Chiller / Machine Maintenance', value: 'MAINTENANCE' },
  { label: 'Milk Transport', value: 'TRANSPORT' },
  { label: 'Packaging & Cans', value: 'PACKAGING' },
  { label: 'Testing Chemicals / Lab', value: 'CHEMICALS_LAB' },
  { label: 'Other Operating Expense', value: 'OTHER' },
]

const EXPENSE_MODES = [
  { label: 'Cash', value: 'CASH' },
  { label: 'Bank Transfer', value: 'BANK_TRANSFER' },
  { label: 'UPI', value: 'UPI' },
  { label: 'Cheque', value: 'CHEQUE' },
  { label: 'Online', value: 'ONLINE' },
]

export const ReportsHub: React.FC = () => {
  const queryClient = useQueryClient()
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), [])
  const monthStartIso = useMemo(() => `${new Date().toISOString().slice(0, 7)}-01`, [])

  const [selectedReportId, setSelectedReportId] = useState('18')
  const [dateFilter, setDateFilter] = useState(todayIso)
  const [fromDate, setFromDate] = useState(monthStartIso)
  const [toDate, setToDate] = useState(todayIso)
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)
  const [isExporting, setIsExporting] = useState(false)

  // Operating expense entry form
  const [expDate, setExpDate] = useState(todayIso)
  const [expCategory, setExpCategory] = useState('ELECTRICITY')
  const [expMode, setExpMode] = useState('CASH')
  const [expAmount, setExpAmount] = useState('')
  const [expDescription, setExpDescription] = useState('')
  const [expReference, setExpReference] = useState('')

  const { data: transactions = [] } = useQuery({
    queryKey: ['collectionTransactions'],
    queryFn: () => api.collections.getTransactions(),
  })

  const { data: customers = [] } = useQuery({
    queryKey: ['customers'],
    queryFn: () => api.customers.getAll(),
  })

  const { data: bills = [] } = useQuery({
    queryKey: ['dairyBills'],
    queryFn: () => api.billing.getBills(),
  })

  const { data: feedProducts = [] } = useQuery({
    queryKey: ['feedProducts'],
    queryFn: () => api.feed.getProducts(),
  })

  const { data: feedSales = [] } = useQuery({
    queryKey: ['customerFeedSales'],
    queryFn: () => api.feed.getSales(),
  })

  const { data: payments = [] } = useQuery({
    queryKey: ['paymentRecords'],
    queryFn: () => api.payments.getAll(),
  })

  const { data: devices = [] } = useQuery({
    queryKey: ['collectionDevices'],
    queryFn: () => api.devices.getAll(),
  })

  const { data: sessions = [] } = useQuery({
    queryKey: ['collectionSessions'],
    queryFn: () => api.collections.getSessions(),
  })

  const { data: ledgers = [] } = useQuery({
    queryKey: ['ledgerEntries'],
    queryFn: () => api.ledger.getEntries(),
  })

  const { data: pnlRes, isLoading: isPnlLoading } = useQuery({
    queryKey: ['dairyProfitLoss', fromDate, toDate],
    queryFn: () => api.reports.getProfitLoss({ fromDate, toDate }),
  })
  const pnl = pnlRes?.data

  const { data: opExpRes, isLoading: isOpExpLoading } = useQuery({
    queryKey: ['dairyOperatingExpenses', fromDate, toDate],
    queryFn: () => api.reports.getOperatingExpenses({ fromDate, toDate }),
  })
  const operatingExpenses = opExpRes?.data || []

  const { data: advReport } = useQuery({
    queryKey: ['reportAdvances'],
    queryFn: () => api.reports.getAdvances(),
    enabled: selectedReportId === '20',
  })
  const { data: bonusReport } = useQuery({
    queryKey: ['reportBonus'],
    queryFn: () => api.reports.getBonus(),
    enabled: selectedReportId === '21',
  })
  const { data: salesReport } = useQuery({
    queryKey: ['reportMilkSales', fromDate, toDate],
    queryFn: () => api.reports.getMilkSales({ fromDate, toDate }),
    enabled: selectedReportId === '22',
  })
  const { data: cashBookReport } = useQuery({
    queryKey: ['reportCashBook', fromDate, toDate],
    queryFn: () => api.reports.getCashBankBook({ fromDate, toDate }),
    enabled: selectedReportId === '23',
  })
  const { data: outstandingReport } = useQuery({
    queryKey: ['reportFarmerOutstanding'],
    queryFn: () => api.reports.getFarmerOutstanding(),
    enabled: selectedReportId === '24',
  })
  const { data: staffActivityReport } = useQuery({
    queryKey: ['reportStaffActivity'],
    queryFn: () => api.reports.getStaffActivity(),
    enabled: selectedReportId === '25',
  })
  const { data: deviceHealthReport } = useQuery({
    queryKey: ['reportDeviceHealth'],
    queryFn: () => api.reports.getDeviceHealth(),
    enabled: selectedReportId === '26',
  })
  const { data: supportSlaReport } = useQuery({
    queryKey: ['reportSupportSla', fromDate, toDate],
    queryFn: () => api.support.getAnalytics({ fromDate, toDate }),
    enabled: selectedReportId === '27',
  })

  const recordExpenseMutation = useMutation({
    mutationFn: () =>
      api.reports.recordOperatingExpense({
        expenseDate: expDate,
        category: expCategory,
        paymentMode: expMode,
        amount: Number(expAmount),
        description: expDescription.trim(),
        paymentReference: expReference.trim() || undefined,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['dairyProfitLoss'] })
      queryClient.invalidateQueries({ queryKey: ['dairyOperatingExpenses'] })
      setExpAmount('')
      setExpDescription('')
      setExpReference('')
      setNotice({
        type: 'success',
        message: `Operating expense posted (${res.data.category}: ₹${res.data.amount.toFixed(2)}). P&L refreshed.`,
      })
    },
    onError: (err: any) => {
      setNotice({ type: 'danger', message: err?.message || 'Failed to record operating expense.' })
    },
  })

  const handleDownloadCsv = async () => {
    setIsExporting(true)
    setNotice(null)
    try {
      if (selectedReportId === '20') {
        await api.reports.downloadReportFile('/reports/advances?format=csv', 'dfarm-advances.csv')
      } else if (selectedReportId === '21') {
        await api.reports.downloadReportFile('/reports/bonus?format=csv', 'dfarm-bonus.csv')
      } else if (selectedReportId === '22') {
        await api.reports.downloadReportFile(`/reports/milk-sales?fromDate=${fromDate}&toDate=${toDate}&format=csv`, 'dfarm-milk-sales.csv')
      } else if (selectedReportId === '23') {
        await api.reports.downloadReportFile(`/reports/cash-bank-book?fromDate=${fromDate}&toDate=${toDate}&format=csv`, 'dfarm-cash-bank-book.csv')
      } else {
        const exportType = selectedReportId === '18' || selectedReportId === '19' ? 'profit-loss' : 'collections'
        await api.reports.downloadCsvExport(exportType, { fromDate, toDate })
      }
      setNotice({ type: 'success', message: `Downloaded CSV export for Report #${selectedReportId}.` })
    } catch (err: any) {
      setNotice({ type: 'danger', message: err?.message || 'Failed to download CSV export.' })
    } finally {
      setIsExporting(false)
    }
  }

  const reportCatalog = [
    { id: '18', name: '18. Dairy Profit & Loss Statement (P&L)', category: 'Finance' },
    { id: '19', name: '19. Operating Expenses Register & Entry', category: 'Finance' },
    { id: '20', name: '20. Farmer Advances & Recovery Report', category: 'Advances & Loans' },
    { id: '21', name: '21. Annual Bonus & Incentive Expense Report', category: 'Annual Bonus' },
    { id: '22', name: '22. Retail Milk Sales & Bulk Plant Dispatch Report', category: 'Milk Sales' },
    { id: '23', name: '23. Unified Cash & Bank Book Report', category: 'Treasury' },
    { id: '24', name: '24. Farmer Outstanding & Advances Exposure', category: 'Finance' },
    { id: '25', name: '25. Staff Activity & Operator Collection Summary', category: 'Governance' },
    { id: '26', name: '26. Live Device Registry & Offline Sync Health', category: 'Hardware' },
    { id: '27', name: '27. Dairy Helpdesk Service & SLA Performance', category: 'Support SLA' },
    { id: '1', name: '1. Daily Milk Collection Report', category: 'Milk Intake' },
    { id: '2', name: '2. Date Range Milk Collection Report', category: 'Milk Intake' },
    { id: '3', name: '3. Customer-Wise Collection Report', category: 'Milk Intake' },
    { id: '4', name: '4. Cow Milk Collection Report', category: 'Milk Intake' },
    { id: '5', name: '5. Buffalo Milk Collection Report', category: 'Milk Intake' },
    { id: '6', name: '6. Fat Quality Analysis Report', category: 'Quality' },
    { id: '7', name: '7. SNF & Degree Quality Analysis Report', category: 'Quality' },
    { id: '8', name: '8. Collection Value & Rate Audit Report', category: 'Finance' },
    { id: '9', name: '9. Customer Ledger Transactions Report', category: 'Finance' },
    { id: '10', name: '10. Monthly Bill Settlement Report', category: 'Finance' },
    { id: '11', name: '11. Pending Balance Report', category: 'Finance' },
    { id: '12', name: '12. Payment Disbursement Report', category: 'Finance' },
    { id: '13', name: '13. Cattle Feed Sales, COGS & Gross Profit', category: 'Inventory' },
    { id: '14', name: '14. Feed Stock Balance & Valuation Report', category: 'Inventory' },
    { id: '15', name: '15. Shift Collection Session Report', category: 'Operations' },
    { id: '16', name: '16. Device Telemetry & Health Report', category: 'Hardware' },
    { id: '17', name: '17. Offline Synchronization Report', category: 'Hardware' },
  ]

  const renderReportContent = () => {
    switch (selectedReportId) {
      case '18': {
        if (isPnlLoading || !pnl) {
          return <div className="p-8 text-center text-xs text-[#817A75]">Computing Dairy Profit &amp; Loss from authoritative ledgers...</div>
        }
        return (
          <div className="space-y-4">
            {!pnl.isComplete && (
              <ClayAlert
                type="warning"
                message={`Partial P&L Notice (${pnl.completenessStatus}): ${pnl.incompleteReasons.join(' ')}`}
              />
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC]">
                <span className="text-[#817A75] block">Total Operating Revenue</span>
                <span className="font-black text-lg text-[#211B18]">
                  ₹{pnl.revenue.totalOperatingRevenue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
                <span className="text-[10px] text-[#817A75] block mt-1">
                  Milk Sales ₹{pnl.revenue.milkSalesRevenue.toFixed(2)} + Feed Net ₹{pnl.revenue.feedNetSalesRevenue.toFixed(2)}
                </span>
              </div>

              <div className="p-3.5 bg-[#FCF8F5] rounded-xl border border-[#F1E7E0]">
                <span className="text-[#817A75] block">Direct Costs (Procurement + COGS)</span>
                <span className="font-black text-lg text-[#211B18]">
                  ₹{pnl.directCosts.totalDirectCosts.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
                <span className="text-[10px] text-[#817A75] block mt-1">
                  Milk ₹{pnl.directCosts.milkProcurementCost.toFixed(2)} + Feed WAC ₹{pnl.directCosts.feedCogs.toFixed(2)}
                </span>
              </div>

              <div className="p-3.5 bg-amber-50 rounded-xl border border-amber-200">
                <span className="text-amber-800 block">Operating Expenses</span>
                <span className="font-black text-lg text-amber-950">
                  ₹{pnl.operatingExpenses.totalOperatingExpenses.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
                <span className="text-[10px] text-amber-800 block mt-1">
                  {pnl.operatingExpenses.expenseCount} posted entries
                </span>
              </div>

              <div className={`p-3.5 rounded-xl border ${pnl.netProfitLoss >= 0 ? 'bg-emerald-50 border-emerald-200' : 'bg-red-50 border-red-200'}`}>
                <span className="text-[#817A75] block">Net Operating Result ({pnl.completenessStatus})</span>
                <span className={`font-black text-lg ${pnl.netProfitLoss >= 0 ? 'text-emerald-800' : 'text-red-700'}`}>
                  ₹{pnl.netProfitLoss.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
                <span className="text-[10px] text-[#817A75] block mt-1">
                  Gross Profit: ₹{pnl.grossProfit.toFixed(2)}
                </span>
              </div>
            </div>

            <div className="p-4 bg-[#FCF8F5] rounded-xl border border-[#F1E7E0] text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[#817A75]">Farmer Payables Settled (Balance Sheet Cashflow — Excluded from P&amp;L Expenses):</span>
                <span className="font-bold text-[#211B18]">₹{pnl.settlements.farmerPayoutsSettled.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#817A75]">Farmer Payouts In-Flight (Pending / Submitted / Approved):</span>
                <span className="font-bold text-[#211B18]">₹{pnl.settlements.farmerPayoutsInFlight.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#817A75]">Current Farmer Ledger Payables Outstanding:</span>
                <span className="font-bold text-[#FF6A00]">₹{pnl.settlements.farmerPayablesOutstanding.toFixed(2)}</span>
              </div>
            </div>
          </div>
        )
      }

      case '19': {
        return (
          <div className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                recordExpenseMutation.mutate()
              }}
              className="p-4 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC] space-y-3"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#211B18]">Record Dairy Operating Expense</h4>
                <span className="text-[11px] font-bold text-[#FF6A00]">
                  Period Total: ₹{(opExpRes?.summary?.totalOperatingExpenses ?? 0).toFixed(2)}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <ClayInput label="Expense Date" type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} required />
                <ClaySelect
                  label="Category"
                  options={EXPENSE_CATEGORIES}
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value as string)}
                />
                <ClaySelect
                  label="Payment Mode"
                  options={EXPENSE_MODES}
                  value={expMode}
                  onChange={(e) => setExpMode(e.target.value as string)}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <ClayInput
                  label="Amount (₹)"
                  type="number"
                  step="0.01"
                  min="1"
                  placeholder="0.00"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  required
                />
                <ClayInput
                  label="Description"
                  type="text"
                  placeholder="Chiller electricity bill / diesel / wages"
                  value={expDescription}
                  onChange={(e) => setExpDescription(e.target.value)}
                  required
                />
                <ClayInput
                  label="Reference / Voucher #"
                  type="text"
                  placeholder="Optional receipt number"
                  value={expReference}
                  onChange={(e) => setExpReference(e.target.value)}
                />
              </div>
              <div className="flex justify-end">
                <ClayButton
                  type="submit"
                  variant="primary"
                  size="sm"
                  isLoading={recordExpenseMutation.isPending}
                  leftIcon={<PlusCircle size={14} />}
                >
                  Post Operating Expense
                </ClayButton>
              </div>
            </form>

            <ClayTable
              columns={[
                { key: 'expenseDate', header: 'Date', render: (r: any) => <span className="font-mono text-xs">{r.expenseDate}</span> },
                { key: 'category', header: 'Category', render: (r: any) => <ClayBadge variant="neutral">{r.category}</ClayBadge> },
                { key: 'description', header: 'Description', render: (r: any) => <span className="text-xs font-medium text-[#211B18]">{r.description}</span> },
                { key: 'paymentMode', header: 'Mode', render: (r: any) => <span className="text-xs text-[#817A75]">{r.paymentMode}</span> },
                { key: 'amount', header: 'Amount', render: (r: any) => <span className="font-bold text-xs text-red-700">₹{Number(r.amount).toFixed(2)}</span> },
              ]}
              data={operatingExpenses}
              keyExtractor={(r: any) => r.id}
              isLoading={isOpExpLoading}
              emptyMessage="No operating expenses posted in this date range"
            />
          </div>
        )
      }

      case '1':
      case '2': {
        const filteredTxns =
          selectedReportId === '1'
            ? transactions.filter((t) => t.date === dateFilter)
            : transactions.filter((t) => (!fromDate || t.date >= fromDate) && (!toDate || t.date <= toDate))
        const totalLiters = filteredTxns.reduce((sum, t) => sum + t.weightLiters, 0)
        const totalAmount = filteredTxns.reduce((sum, t) => sum + t.totalAmount, 0)
        return (
          <div className="space-y-4">
            <div className="p-4 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC] flex items-center justify-between text-xs">
              <div>
                <span className="text-[#817A75]">
                  {selectedReportId === '1' ? `Total Volume on ${dateFilter}:` : `Total Volume (${fromDate} to ${toDate}):`}
                </span>
                <p className="font-extrabold text-lg text-[#211B18] mt-0.5">{totalLiters.toFixed(1)} L</p>
              </div>
              <div className="text-right">
                <span className="text-[#817A75]">Total Milk Procurement Value:</span>
                <p className="font-extrabold text-lg text-[#FF6A00] mt-0.5">₹{totalAmount.toFixed(2)}</p>
              </div>
            </div>
            <ClayTable
              columns={[
                { key: 'transactionId', header: 'Txn ID', render: (r: any) => <span className="font-mono text-xs">{r.transactionId}</span> },
                { key: 'customerName', header: 'Farmer', render: (r: any) => <span className="font-bold text-xs">{r.customerName} ({r.customerCode})</span> },
                { key: 'date', header: 'Date / Shift', render: (r: any) => <span className="text-xs">{r.date} ({r.shift})</span> },
                { key: 'milkCategory', header: 'Type', render: (r: any) => <span>{r.milkCategory}</span> },
                { key: 'weightLiters', header: 'Quantity', render: (r: any) => <span className="font-bold">{r.weightLiters.toFixed(1)} L</span> },
                { key: 'fatPercentage', header: 'Fat %', render: (r: any) => <span>{r.fatPercentage}%</span> },
                { key: 'snfPercentage', header: 'SNF %', render: (r: any) => <span>{r.snfPercentage != null ? `${r.snfPercentage}%` : '—'}</span> },
                { key: 'totalAmount', header: 'Amount', render: (r: any) => <span className="font-bold text-[#FF6A00]">₹{r.totalAmount.toFixed(2)}</span> },
              ]}
              data={filteredTxns}
              keyExtractor={(r: any) => r.id}
              emptyMessage="No collections recorded in selected window"
            />
          </div>
        )
      }

      case '3': {
        const grouped = Object.values(
          transactions.reduce<Record<string, any>>((acc, t) => {
            const key = t.customerId || t.customerCode
            if (!acc[key]) {
              acc[key] = {
                id: key,
                customerCode: t.customerCode,
                customerName: t.customerName,
                count: 0,
                liters: 0,
                amount: 0,
              }
            }
            acc[key].count += 1
            acc[key].liters += Number(t.weightLiters || 0)
            acc[key].amount += Number(t.totalAmount || 0)
            return acc
          }, {}),
        )
        return (
          <ClayTable
            columns={[
              { key: 'customerCode', header: 'Code', render: (r: any) => <span className="font-mono font-bold text-xs">{r.customerCode}</span> },
              { key: 'customerName', header: 'Farmer Name', render: (r: any) => <span className="font-bold text-xs">{r.customerName}</span> },
              { key: 'count', header: 'Deliveries', render: (r: any) => <span className="text-xs">{r.count}</span> },
              { key: 'liters', header: 'Total Volume', render: (r: any) => <span className="font-bold text-xs">{r.liters.toFixed(1)} L</span> },
              { key: 'amount', header: 'Total Value', render: (r: any) => <span className="font-bold text-xs text-[#FF6A00]">₹{r.amount.toFixed(2)}</span> },
            ]}
            data={grouped}
            keyExtractor={(r: any) => r.id}
            emptyMessage="No customer deliveries found"
          />
        )
      }

      case '4':
      case '5': {
        const category = selectedReportId === '4' ? 'COW' : 'BUFFALO'
        const catTxns = transactions.filter((t) => t.milkCategory === category)
        const liters = catTxns.reduce((sum, t) => sum + t.weightLiters, 0)
        return (
          <div className="space-y-4">
            <div className="p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC] text-xs">
              <span className="font-bold text-[#FF6A00]">Total {category} Milk Intake: </span>
              <span className="font-extrabold text-[#211B18]">{liters.toFixed(1)} Liters across {catTxns.length} deliveries</span>
            </div>
            <ClayTable
              columns={[
                { key: 'date', header: 'Date & Shift', render: (r: any) => <span>{r.date} ({r.shift})</span> },
                { key: 'customerName', header: 'Farmer', render: (r: any) => <span className="font-bold">{r.customerName}</span> },
                { key: 'weightLiters', header: 'Liters', render: (r: any) => <span className="font-bold">{r.weightLiters.toFixed(1)} L</span> },
                { key: 'fatPercentage', header: 'Fat', render: (r: any) => <span>{r.fatPercentage}%</span> },
                { key: 'totalAmount', header: 'Amount', render: (r: any) => <span className="font-bold text-[#FF6A00]">₹{r.totalAmount.toFixed(2)}</span> },
              ]}
              data={catTxns}
              keyExtractor={(r: any) => r.id}
            />
          </div>
        )
      }

      case '6':
      case '7':
      case '8': {
        return (
          <ClayTable
            columns={[
              { key: 'date', header: 'Date', render: (r: any) => <span className="font-mono text-xs">{r.date} ({r.shift})</span> },
              { key: 'customerName', header: 'Farmer', render: (r: any) => <span className="font-bold text-xs">{r.customerName}</span> },
              { key: 'milkCategory', header: 'Category', render: (r: any) => <span>{r.milkCategory}</span> },
              { key: 'fatPercentage', header: 'Fat %', render: (r: any) => <span className="font-bold">{r.fatPercentage}%</span> },
              { key: 'snfPercentage', header: 'SNF %', render: (r: any) => <span>{r.snfPercentage != null ? `${r.snfPercentage}%` : '—'}</span> },
              { key: 'appliedRatePerLiter', header: 'Rate', render: (r: any) => <span className="font-mono text-xs">₹{Number(r.appliedRatePerLiter || 0).toFixed(2)}</span> },
              { key: 'totalAmount', header: 'Amount', render: (r: any) => <span className="font-bold text-[#FF6A00]">₹{Number(r.totalAmount || 0).toFixed(2)}</span> },
            ]}
            data={transactions}
            keyExtractor={(r: any) => r.id}
            emptyMessage="No collection quality records available"
          />
        )
      }

      case '9': {
        return (
          <ClayTable
            columns={[
              { key: 'entryDate', header: 'Date', render: (r: any) => <span className="font-mono text-xs">{r.date || r.createdAt}</span> },
              { key: 'customerName', header: 'Farmer', render: (r: any) => <span className="font-bold text-xs">{r.customerName || r.customerId}</span> },
              { key: 'transactionType', header: 'Type', render: (r: any) => <ClayBadge variant="neutral">{r.type || r.transactionType}</ClayBadge> },
              { key: 'amount', header: 'Amount', render: (r: any) => <span className="font-bold text-xs">₹{Number(r.amount || 0).toFixed(2)}</span> },
              { key: 'runningBalance', header: 'Balance', render: (r: any) => <span className="font-mono text-xs">₹{Number(r.runningBalance || 0).toFixed(2)}</span> },
            ]}
            data={ledgers}
            keyExtractor={(r: any) => r.id}
            emptyMessage="No ledger entries recorded"
          />
        )
      }

      case '10': {
        return (
          <ClayTable
            columns={[
              { key: 'billNumber', header: 'Bill #', render: (r: any) => <span className="font-mono font-bold text-xs">{r.billNumber}</span> },
              { key: 'customerName', header: 'Farmer', render: (r: any) => <span className="font-bold text-xs">{r.customerName}</span> },
              { key: 'netPayableAmount', header: 'Net Payable', render: (r: any) => <span className="font-bold text-xs">₹{Number(r.netPayableAmount || 0).toFixed(2)}</span> },
              { key: 'amountPaid', header: 'Paid', render: (r: any) => <span className="font-bold text-xs text-emerald-700">₹{Number(r.amountPaid || 0).toFixed(2)}</span> },
              { key: 'remainingPayable', header: 'Remaining', render: (r: any) => <span className="font-bold text-xs text-[#FF6A00]">₹{Number(r.remainingPayable || 0).toFixed(2)}</span> },
              { key: 'paymentStatus', header: 'Payment Status', render: (r: any) => <ClayBadge variant={r.paymentStatus === 'PAID' ? 'approved' : 'pending'}>{r.paymentStatus}</ClayBadge> },
            ]}
            data={bills}
            keyExtractor={(r: any) => r.id}
            emptyMessage="No monthly bills generated"
          />
        )
      }

      case '11': {
        const totalPending = customers.reduce((sum, c) => sum + c.summary.pendingBalance, 0)
        return (
          <div className="space-y-4">
            <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-xl flex items-center justify-between text-xs">
              <span className="font-bold text-blue-900">Total Outstanding Farmer Balances:</span>
              <span className="font-black text-lg text-blue-950">₹{totalPending.toLocaleString('en-IN')}</span>
            </div>
            <ClayTable
              columns={[
                { key: 'customerCode', header: 'Code', render: (r: any) => <span className="font-mono font-bold text-xs">{r.customerCode}</span> },
                { key: 'fullName', header: 'Farmer Name', render: (r: any) => <span className="font-bold text-xs">{r.fullName}</span> },
                { key: 'mobileNumber', header: 'Phone', render: (r: any) => <span>+91 {r.mobileNumber}</span> },
                { key: 'village', header: 'Village', render: (r: any) => <span>{r.village}</span> },
                { key: 'pendingBalance', header: 'Balance Due', render: (r: any) => <span className="font-black text-xs text-[#FF6A00]">₹{r.summary.pendingBalance.toLocaleString('en-IN')}</span> },
              ]}
              data={customers}
              keyExtractor={(r: any) => r.id}
            />
          </div>
        )
      }

      case '12': {
        return (
          <ClayTable
            columns={[
              { key: 'payoutNumber', header: 'Payout #', render: (r: any) => <span className="font-mono font-bold text-xs">{r.payoutNumber || r.referenceNumber || r.id}</span> },
              { key: 'customerName', header: 'Farmer', render: (r: any) => <span className="font-bold text-xs">{r.customerName} ({r.customerCode})</span> },
              { key: 'paymentMode', header: 'Mode', render: (r: any) => <ClayBadge variant="neutral">{r.paymentMode}</ClayBadge> },
              { key: 'amount', header: 'Amount', render: (r: any) => <span className="font-bold text-xs text-[#FF6A00]">₹{Number(r.amount || 0).toFixed(2)}</span> },
              { key: 'status', header: 'Lifecycle', render: (r: any) => <ClayBadge variant={r.status === 'SETTLED' || r.status === 'PAID' ? 'approved' : 'pending'}>{r.status}</ClayBadge> },
            ]}
            data={payments}
            keyExtractor={(r: any) => r.id}
            emptyMessage="No customer payout disbursements recorded"
          />
        )
      }

      case '13': {
        const totalRevenue = feedSales.reduce((sum, s) => sum + Number(s.totalAmount || 0), 0)
        const totalCogs = feedSales.reduce((sum, s) => sum + Number(s.totalCogs || 0), 0)
        const grossProfit = totalRevenue - totalCogs
        const cashTotal = feedSales.filter((s) => s.paymentMode === 'CASH').reduce((sum, s) => sum + s.totalAmount, 0)
        const onlineTotal = feedSales.filter((s) => s.paymentMode === 'ONLINE').reduce((sum, s) => sum + s.totalAmount, 0)
        const ledgerTotal = feedSales
          .filter((s) => s.paymentMode === 'LEDGER_DEBIT' || s.paymentMode === 'CREDIT')
          .reduce((sum, s) => sum + s.totalAmount, 0)
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div className="p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC]">
                <span className="text-[#817A75] block">Total Feed Sales</span>
                <span className="font-black text-base text-[#211B18]">₹{totalRevenue.toFixed(2)}</span>
              </div>
              <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200">
                <span className="text-emerald-700 block">Cash / Online</span>
                <span className="font-bold text-sm text-emerald-900">
                  ₹{cashTotal.toFixed(0)} / ₹{onlineTotal.toFixed(0)}
                </span>
              </div>
              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200">
                <span className="text-amber-800 block">Ledger Debit Sales</span>
                <span className="font-bold text-sm text-amber-900">₹{ledgerTotal.toFixed(2)}</span>
              </div>
              <div className="p-3 bg-[#FCF8F5] rounded-xl border border-[#F1E7E0]">
                <span className="text-[#817A75] block">Realized COGS (WAC)</span>
                <span className="font-bold text-sm text-[#211B18]">₹{totalCogs.toFixed(2)}</span>
              </div>
              <div className="p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC]">
                <span className="text-[#817A75] block">Gross Profit</span>
                <span className={`font-black text-sm ${grossProfit >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                  ₹{grossProfit.toFixed(2)}
                </span>
              </div>
            </div>
            <ClayTable
              columns={[
                { key: 'saleId', header: 'Invoice', render: (r: any) => <span className="font-mono font-bold text-xs">{r.saleId}</span> },
                { key: 'purchaseDate', header: 'Date', render: (r: any) => <span className="text-xs">{r.purchaseDate}</span> },
                { key: 'customerName', header: 'Farmer', render: (r: any) => <span className="font-bold text-xs">{r.customerName} ({r.customerCode})</span> },
                { key: 'productName', header: 'Product', render: (r: any) => <span className="text-xs">{r.productName} ({r.quantity} {r.unit})</span> },
                { key: 'paymentMode', header: 'Mode', render: (r: any) => <ClayBadge variant="neutral">{r.paymentMode}</ClayBadge> },
                { key: 'totalAmount', header: 'Revenue', render: (r: any) => <span className="font-bold text-xs text-[#211B18]">₹{Number(r.totalAmount).toFixed(2)}</span> },
                { key: 'totalCogs', header: 'COGS', render: (r: any) => <span className="text-xs text-[#817A75]">₹{Number(r.totalCogs || 0).toFixed(2)}</span> },
                { key: 'grossProfit', header: 'Profit', render: (r: any) => <span className="font-bold text-xs text-emerald-700">₹{Number(r.grossProfit || 0).toFixed(2)}</span> },
              ]}
              data={feedSales}
              keyExtractor={(r: any) => r.id}
              emptyMessage="No feed sales recorded yet."
            />
          </div>
        )
      }

      case '14': {
        const totalCostVal = feedProducts.reduce((sum, p) => sum + Number(p.stockValueAtCost ?? 0), 0)
        const totalRetailVal = feedProducts.reduce((sum, p) => sum + Number(p.stockRetailValue ?? (p.availableStock * p.sellingRate)), 0)
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC]">
                <span className="text-[#817A75] block">Stock Valuation (WAC Cost)</span>
                <span className="font-black text-base text-[#211B18]">₹{totalCostVal.toFixed(2)}</span>
              </div>
              <div className="p-3 bg-[#FCF8F5] rounded-xl border border-[#F1E7E0]">
                <span className="text-[#817A75] block">Potential Retail Valuation</span>
                <span className="font-black text-base text-[#FF6A00]">₹{totalRetailVal.toFixed(2)}</span>
              </div>
              <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200">
                <span className="text-emerald-700 block">Projected Stock Margin</span>
                <span className="font-black text-base text-emerald-800">₹{(totalRetailVal - totalCostVal).toFixed(2)}</span>
              </div>
            </div>
            <ClayTable
              columns={[
                { key: 'sku', header: 'SKU', render: (r: any) => <span className="font-mono text-xs">{r.sku}</span> },
                { key: 'name', header: 'Feed Product', render: (r: any) => <span className="font-bold text-xs">{r.name}</span> },
                { key: 'availableStock', header: 'Current Stock', render: (r: any) => <span className="font-black text-xs">{r.availableStock} {r.unit}</span> },
                {
                  key: 'weightedAvgCost',
                  header: 'WAC Cost',
                  render: (r: any) =>
                    r.costBasisKnown === false ? (
                      <ClayBadge variant="warning">Cost Unknown</ClayBadge>
                    ) : (
                      <span className="text-xs font-mono">₹{Number(r.weightedAvgCost ?? r.purchaseRate ?? 0).toFixed(2)}</span>
                    ),
                },
                { key: 'sellingRate', header: 'Selling Rate', render: (r: any) => <span className="font-bold text-xs text-[#FF6A00]">₹{r.sellingRate.toFixed(2)}</span> },
                {
                  key: 'stockValueAtCost',
                  header: 'Cost Value',
                  render: (r: any) => (
                    <span className="text-xs font-bold">
                      {r.stockValueAtCost === null || r.stockValueAtCost === undefined ? 'N/A' : `₹${Number(r.stockValueAtCost).toFixed(2)}`}
                    </span>
                  ),
                },
                {
                  key: 'status',
                  header: 'Alert Level',
                  render: (r: any) => (
                    <ClayBadge variant={r.availableStock <= r.minStockAlertLevel ? 'rejected' : 'approved'}>
                      {r.availableStock <= r.minStockAlertLevel ? 'LOW STOCK' : 'ADEQUATE'}
                    </ClayBadge>
                  ),
                },
              ]}
              data={feedProducts}
              keyExtractor={(r: any) => r.id}
            />
          </div>
        )
      }

      case '15': {
        return (
          <ClayTable
            columns={[
              { key: 'sessionDate', header: 'Date / Shift', render: (r: any) => <span className="font-mono text-xs">{r.businessDate || r.sessionDate} ({r.shift || r.shiftType})</span> },
              { key: 'operatorName', header: 'Operator', render: (r: any) => <span className="font-bold text-xs">{r.operatorName || 'Operator'}</span> },
              { key: 'status', header: 'Status', render: (r: any) => <ClayBadge variant={r.status === 'OPEN' ? 'active' : 'neutral'}>{r.status}</ClayBadge> },
              { key: 'totalTransactions', header: 'Collections', render: (r: any) => <span className="text-xs">{r.totalTransactions ?? 0}</span> },
              { key: 'totalLiters', header: 'Total Volume', render: (r: any) => <span className="font-bold text-xs">{Number(r.totalLiters ?? r.totalMilkLiters ?? 0).toFixed(1)} L</span> },
            ]}
            data={sessions}
            keyExtractor={(r: any) => r.id || r.sessionId}
            emptyMessage="No shift sessions recorded"
          />
        )
      }

      case '16':
      case '17': {
        return (
          <ClayTable
            columns={[
              { key: 'deviceId', header: 'Device ID', render: (r: any) => <span className="font-mono font-bold text-xs">{r.deviceId}</span> },
              { key: 'deviceName', header: 'Station Name', render: (r: any) => <span className="font-bold text-xs">{r.deviceName}</span> },
              { key: 'firmwareVersion', header: 'Firmware', render: (r: any) => <span className="font-mono text-xs">{r.firmwareVersion}</span> },
              { key: 'hardwareHealth', header: 'Hardware Health', render: (r: any) => <ClayBadge variant={r.hardwareHealth === 'HEALTHY' ? 'approved' : 'warning'}>{r.hardwareHealth}</ClayBadge> },
              { key: 'status', header: 'Connectivity', render: (r: any) => <ClayBadge variant={r.status === 'ONLINE' ? 'online' : 'offline'}>{r.status}</ClayBadge> },
            ]}
              data={devices}
              keyExtractor={(r: any) => r.id}
              emptyMessage="No collection station telemetry found"
            />
        )
      }

      case '20': {
        const list = advReport?.activeAdvances || []
        return (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap gap-4 p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC]">
              <span>Active Count: <strong>{advReport?.summary?.activeCount ?? 0}</strong></span>
              <span>Principal: <strong>₹{Number(advReport?.summary?.totalDisbursedPrincipal || 0).toFixed(2)}</strong></span>
              <span>Recovered: <strong className="text-emerald-700">₹{Number(advReport?.summary?.totalRecovered || 0).toFixed(2)}</strong></span>
              <span>Active Outstanding: <strong className="text-[#FF6A00]">₹{Number(advReport?.summary?.totalActiveOutstanding || 0).toFixed(2)}</strong></span>
            </div>
            <ClayTable
              columns={[
                { key: 'advanceNumber', header: 'Advance #' },
                { key: 'customerName', header: 'Farmer', render: (r: any) => <span>{r.customerName} ({r.farmerCode})</span> },
                { key: 'principalAmount', header: 'Principal', align: 'right', render: (r: any) => `₹${Number(r.principalAmount).toFixed(2)}` },
                { key: 'outstandingAmount', header: 'Outstanding', align: 'right', render: (r: any) => `₹${Number(r.outstandingAmount).toFixed(2)}` },
                { key: 'status', header: 'Status' },
              ]}
              data={list}
              keyExtractor={(r: any) => String(r.id || r.advanceNumber)}
              emptyMessage="No advances found."
            />
          </div>
        )
      }

      case '21': {
        const summary = bonusReport?.summary || {}
        const byPeriod = bonusReport?.byPeriod || []
        const byCenter = bonusReport?.byCenter || []
        const schemes = bonusReport?.schemes || []
        const failures = bonusReport?.postingFailures || []
        return (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC]">
                <span className="text-[#817A75]">Total Schemes</span>
                <p className="font-black text-base">{summary.schemeCount ?? schemes.length}</p>
              </div>
              <div className="p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC]">
                <span className="text-[#817A75]">Estimated Liability</span>
                <p className="font-black text-base">₹{Number(summary.totalEstimated || 0).toFixed(2)}</p>
              </div>
              <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200">
                <span className="text-emerald-800">Posted Expense</span>
                <p className="font-black text-base text-emerald-700">₹{Number(summary.totalPosted || 0).toFixed(2)}</p>
              </div>
              <div className="p-3 bg-red-50 rounded-xl border border-red-200">
                <span className="text-red-800">Reversed Totals</span>
                <p className="font-black text-base text-red-700">₹{Number(summary.totalReversed || 0).toFixed(2)}</p>
              </div>
              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200">
                <span className="text-amber-800">Pending / Failures</span>
                <p className="font-black text-base text-amber-800">
                  {summary.pendingApprovalCount ?? 0} / {summary.unresolvedFailuresCount ?? 0}
                </p>
              </div>
            </div>

            {byPeriod.length > 0 && (
              <div className="space-y-1.5">
                <h4 className="font-bold text-[#211B18]">Period-Wise Bonus Expense</h4>
                <ClayTable
                  columns={[
                    { key: 'financialYear', header: 'FY' },
                    { key: 'periodType', header: 'Type' },
                    { key: 'window', header: 'Window', render: (r: any) => `${r.startDate} to ${r.endDate}` },
                    { key: 'schemeCount', header: 'Schemes', align: 'right' },
                    { key: 'totalEstimated', header: 'Estimated ₹', align: 'right', render: (r: any) => `₹${Number(r.totalEstimated || 0).toFixed(2)}` },
                    { key: 'totalPosted', header: 'Posted ₹', align: 'right', render: (r: any) => `₹${Number(r.totalPosted || 0).toFixed(2)}` },
                    { key: 'totalReversed', header: 'Reversed ₹', align: 'right', render: (r: any) => `₹${Number(r.totalReversed || 0).toFixed(2)}` },
                  ]}
                  data={byPeriod}
                  keyExtractor={(r: any) => `${r.financialYear}-${r.periodType}-${r.startDate}`}
                />
              </div>
            )}

            {byCenter.length > 0 && (
              <div className="space-y-1.5">
                <h4 className="font-bold text-[#211B18]">Center-Wise Bonus Breakdown</h4>
                <ClayTable
                  columns={[
                    { key: 'centerName', header: 'Center' },
                    { key: 'financialYear', header: 'FY' },
                    { key: 'eligibleAllocationsCount', header: 'Eligible', align: 'right' },
                    { key: 'postedAllocationsCount', header: 'Posted', align: 'right' },
                    { key: 'failedAllocationsCount', header: 'Failed', align: 'right' },
                    { key: 'totalPostedAmount', header: 'Posted ₹', align: 'right', render: (r: any) => `₹${Number(r.totalPostedAmount || 0).toFixed(2)}` },
                    { key: 'totalReversedAmount', header: 'Reversed ₹', align: 'right', render: (r: any) => `₹${Number(r.totalReversedAmount || 0).toFixed(2)}` },
                  ]}
                  data={byCenter}
                  keyExtractor={(r: any) => `${r.centerId || 'ALL'}-${r.financialYear}`}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <h4 className="font-bold text-[#211B18]">Scheme-Wise Allocations</h4>
              <ClayTable
                columns={[
                  { key: 'schemeCode', header: 'Code' },
                  { key: 'name', header: 'Scheme Name' },
                  { key: 'financialYear', header: 'FY' },
                  { key: 'calculationModel', header: 'Model' },
                  { key: 'eligibleFarmersCount', header: 'Farmers', align: 'right' },
                  { key: 'totalPostedAmount', header: 'Posted ₹', align: 'right', render: (r: any) => `₹${Number(r.totalPostedAmount || r.totalEstimatedPayout || 0).toFixed(2)}` },
                  { key: 'status', header: 'Status' },
                ]}
                data={schemes}
                keyExtractor={(r: any) => String(r.id || r.schemeCode)}
                emptyMessage="No annual bonus schemes found."
              />
            </div>

            {failures.length > 0 && (
              <div className="space-y-1.5">
                <h4 className="font-bold text-red-700">Posting Failure Audit Log</h4>
                <ClayTable
                  columns={[
                    { key: 'customerName', header: 'Farmer', render: (f: any) => `${f.customerName || ''} (${f.farmerCode || ''})` },
                    { key: 'errorCode', header: 'Code' },
                    { key: 'errorMessage', header: 'Message' },
                    { key: 'resolvedAt', header: 'Resolved', render: (f: any) => (f.resolvedAt ? 'YES' : 'OPEN FAILURE') },
                  ]}
                  data={failures}
                  keyExtractor={(f: any) => String(f.id)}
                />
              </div>
            )}
          </div>
        )
      }

      case '22': {
        const s = salesReport?.summary || {}
        return (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC]">
                <span className="text-[#817A75]">Retail POS Sales</span>
                <p className="font-black text-base">₹{Number(s.retailNetRevenue || 0).toFixed(2)} ({Number(s.retailLiters || 0).toFixed(1)} L)</p>
              </div>
              <div className="p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC]">
                <span className="text-[#817A75]">Bulk Dispatch Accepted</span>
                <p className="font-black text-base">₹{Number(s.bulkNetReceivable || 0).toFixed(2)} ({Number(s.bulkAcceptedLiters || 0).toFixed(1)} L)</p>
              </div>
              <div className="p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC]">
                <span className="text-[#817A75]">RFID Dairy Debit</span>
                <p className="font-black text-base">₹{Number(s.rfidDebitRevenue || 0).toFixed(2)} ({Number(s.rfidDebitLiters || 0).toFixed(1)} L)</p>
              </div>
            </div>
            <ClayTable
              columns={[
                { key: 'challanNumber', header: 'Challan #' },
                { key: 'buyerName', header: 'Plant / Buyer' },
                { key: 'dispatchedQuantityLiters', header: 'Dispatched L', align: 'right' },
                { key: 'netReceivableAmount', header: 'Net Value ₹', align: 'right', render: (r: any) => `₹${Number(r.netReceivableAmount).toFixed(2)}` },
                { key: 'paymentStatus', header: 'Payment' },
              ]}
              data={salesReport?.bulkDispatches || []}
              keyExtractor={(r: any) => String(r.id || r.challanNumber)}
              emptyMessage="No bulk dispatches in selected period."
            />
          </div>
        )
      }

      case '23': {
        const cb = cashBookReport?.summary || {}
        return (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap gap-4 p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC]">
              <span>Cash Net: <strong>₹{Number(cb.netCashBalance || 0).toFixed(2)}</strong></span>
              <span>Bank Net: <strong>₹{Number(cb.netBankBalance || 0).toFixed(2)}</strong></span>
              <span>Combined Cash+Bank: <strong className="text-emerald-700">₹{Number(cb.netCombinedCashAndBank || 0).toFixed(2)}</strong></span>
            </div>
            <ClayTable
              columns={[
                { key: 'entryDate', header: 'Date' },
                { key: 'source', header: 'Module' },
                { key: 'paymentChannel', header: 'Channel' },
                { key: 'direction', header: 'Dir' },
                { key: 'amount', header: 'Amount', align: 'right', render: (r: any) => `₹${Number(r.amount).toFixed(2)}` },
                { key: 'description', header: 'Description' },
              ]}
              data={cashBookReport?.entries || []}
              keyExtractor={(r: any) => String(r.id || `${r.entryDate}-${r.amount}`)}
              emptyMessage="No cash/bank entries."
            />
          </div>
        )
      }

      case '24': {
        const os = outstandingReport?.summary || {}
        return (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap gap-4 p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC]">
              <span>Dairy Payables to Farmers: <strong className="text-emerald-700">₹{Number(os.totalDairyPayablesToFarmers || 0).toFixed(2)}</strong></span>
              <span>Debtor Receivables: <strong className="text-red-700">₹{Number(os.totalFarmerReceivablesFromDebtors || 0).toFixed(2)}</strong></span>
              <span>Active Advances: <strong>₹{Number(os.totalActiveAdvances || 0).toFixed(2)}</strong></span>
              <span>Unpaid Bills: <strong>₹{Number(os.totalUnpaidBills || 0).toFixed(2)}</strong></span>
            </div>
            <ClayTable
              columns={[
                { key: 'farmerCode', header: 'Code' },
                { key: 'fullName', header: 'Farmer' },
                { key: 'ledgerBalance', header: 'Khata Balance', align: 'right', render: (r: any) => `₹${Number(r.ledgerBalance).toFixed(2)}` },
                { key: 'activeAdvanceOutstanding', header: 'Active Advances', align: 'right', render: (r: any) => `₹${Number(r.activeAdvanceOutstanding).toFixed(2)}` },
                { key: 'unpaidBillsAmount', header: 'Unpaid Bills', align: 'right', render: (r: any) => `₹${Number(r.unpaidBillsAmount).toFixed(2)}` },
              ]}
              data={outstandingReport?.farmers || []}
              keyExtractor={(r: any) => r.customerId}
              emptyMessage="No farmer balances found."
            />
          </div>
        )
      }

      case '25': {
        return (
          <div className="space-y-4 text-xs">
            <ClayTable
              columns={[
                { key: 'staff_name', header: 'Staff / Device' },
                { key: 'collection_count', header: 'Collections', align: 'right' },
                { key: 'total_liters', header: 'Total Liters', align: 'right', render: (r: any) => `${Number(r.total_liters || 0).toFixed(1)} L` },
              ]}
              data={staffActivityReport?.operatorCollections || []}
              keyExtractor={(r: any) => String(r.staff_name || Math.random())}
              emptyMessage="No operator collection stats."
            />
          </div>
        )
      }

      case '26': {
        return (
          <ClayTable
            columns={[
              { key: 'device_identifier', header: 'Device ID' },
              { key: 'device_type', header: 'Type' },
              { key: 'center_name', header: 'Center' },
              { key: 'status', header: 'Status' },
              { key: 'last_upstream_sync_at', header: 'Last Sync' },
            ]}
            data={deviceHealthReport?.devices || []}
            keyExtractor={(r: any) => String(r.id || r.device_identifier)}
            emptyMessage="No registered devices."
          />
        )
      }

      case '27': {
        const s = supportSlaReport || {}
        return (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC]">
                <span className="text-[#817A75]">Open / Active Tickets</span>
                <p className="font-black text-base">{s.openCount ?? 0} (Waiting: {s.waitingForCustomerCount ?? 0})</p>
              </div>
              <div className="p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC]">
                <span className="text-[#817A75]">Resolved / Closed</span>
                <p className="font-black text-base text-emerald-700">{s.resolvedCount ?? 0}</p>
              </div>
              <div className="p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC]">
                <span className="text-[#817A75]">Avg Response / Resolution</span>
                <p className="font-black text-base">{s.avgFirstResponseMinutes ?? 0}m / {s.avgResolutionMinutes ?? 0}m</p>
              </div>
              <div className="p-3 bg-[#FFF5EE] rounded-xl border border-[#FFE9DC]">
                <span className="text-[#817A75]">SLA Breaches</span>
                <p className="font-black text-base text-red-700">{s.slaBreachedCount ?? 0}</p>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <ClayTable
                columns={[
                  { key: 'centerName', header: 'Collection Center' },
                  { key: 'count', header: 'Tickets', align: 'right' },
                  { key: 'breachedCount', header: 'Breached', align: 'right' },
                ]}
                data={s.byCenter || []}
                keyExtractor={(r: any) => String(r.centerId || r.centerName)}
                emptyMessage="No center ticket breakdown available."
              />
              <ClayTable
                columns={[
                  { key: 'category', header: 'Category' },
                  { key: 'count', header: 'Volume', align: 'right' },
                ]}
                data={s.byCategory || []}
                keyExtractor={(r: any) => String(r.category)}
                emptyMessage="No category volume data available."
              />
            </div>
          </div>
        )
      }

      default:
        return null
    }
  }

  const selectedReportMeta = reportCatalog.find((r) => r.id === selectedReportId)

  return (
    <div className="space-y-6 text-left">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 size={28} className="text-[#FF6A00]" />
            <h1 className="text-2xl font-black text-[#211B18] tracking-tight">Dairy Business Reports &amp; P&amp;L Hub</h1>
          </div>
          <p className="text-xs text-[#817A75] mt-1 font-medium">
            Authoritative operational, billing, feed COGS, operating expense, and Dairy Profit &amp; Loss reporting.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <ClayButton
            variant="secondary"
            size="sm"
            isLoading={isExporting}
            onClick={handleDownloadCsv}
            leftIcon={<Download size={14} />}
          >
            Export CSV
          </ClayButton>
          <ClayButton
            variant="primary"
            size="sm"
            onClick={() => window.print()}
            leftIcon={<Printer size={14} />}
          >
            Print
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

      <ClayCard className="!p-4">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <ClaySelect
            label="Select Official Report"
            options={reportCatalog.map((r) => ({ label: r.name, value: r.id }))}
            value={selectedReportId}
            onChange={(e) => setSelectedReportId(e.target.value as string)}
          />
          <ClayInput
            label="Reference Date (Daily)"
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
          />
          <ClayInput
            label="From Date (Range / P&L)"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
          <ClayInput
            label="To Date (Range / P&L)"
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
        </div>
      </ClayCard>

      <ClayCard>
        <div className="flex items-center justify-between pb-3 border-b border-[#F1E7E0] mb-4">
          <div>
            <h3 className="text-base font-bold text-[#211B18]">{selectedReportMeta?.name}</h3>
            <p className="text-xs text-[#817A75] mt-0.5">
              Category: <span className="font-semibold text-[#FF6A00]">{selectedReportMeta?.category}</span> • Window: {fromDate} to {toDate}
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-emerald-800 font-bold bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
            <CheckCircle2 size={13} className="text-emerald-600" />
            <span>Reconciled to Backend Records</span>
          </div>
        </div>

        {renderReportContent()}
      </ClayCard>
    </div>
  )
}
