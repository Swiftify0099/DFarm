import React, { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import {
  useTranslation,
  formatAdminCurrency,
  formatAdminDate,
  formatAdminNumber,
  translateAdminStatus,
} from '@/i18n/I18nContext'
import { resolveWebStaffDataScope } from '@/utils/permissions'
import {
  DocumentPrintModal,
  type CanonicalReportDocumentView,
} from '@/components/common/DocumentPrintModal'
import {
  ClayAlert,
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayInput,
  ClayModal,
  ClaySelect,
  ClayStatCard,
} from '@/components/ui'
import {
  Activity,
  BarChart3,
  BookOpen,
  Building2,
  CalendarDays,
  CheckCircle2,
  Cpu,
  Download,
  Droplet,
  FileSpreadsheet,
  FileText,
  Gift,
  HandCoins,
  IndianRupee,
  Package,
  Plus,
  Printer,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Truck,
  UserCheck,
  Users,
} from 'lucide-react'

type ReportCategoryGroup = 'OWNER' | 'OPERATIONS' | 'FARMER_DOCS'

interface CatalogReportItem {
  id: string
  group: ReportCategoryGroup
  titleKey: string
  icon: React.ReactNode
  endpointPath: string
  exportType?: string
  supportsDates?: boolean
  supportsGranularity?: boolean
  requireOrgWide?: boolean
  requiredAnyPermissions: string[]
}

const FARMER_DOC_ITEMS = [
  { type: 'ACCOUNT_STATEMENT', labelKey: 'doc.ACCOUNT_STATEMENT' },
  { type: 'MILK_COLLECTION', labelKey: 'doc.MILK_COLLECTION' },
  { type: 'MONTHLY_BILL', labelKey: 'doc.MONTHLY_BILL' },
  { type: 'PAYMENT_RECEIPT', labelKey: 'doc.PAYMENT_RECEIPT' },
  { type: 'ADVANCE_STATEMENT', labelKey: 'doc.ADVANCE_STATEMENT' },
  { type: 'ADVANCE_RECOVERY', labelKey: 'doc.ADVANCE_RECOVERY' },
  { type: 'ANNUAL_BONUS', labelKey: 'doc.ANNUAL_BONUS' },
  { type: 'OUTSTANDING_BALANCE', labelKey: 'doc.OUTSTANDING_BALANCE' },
] as const

export const ReportsHub: React.FC = () => {
  const { user, hasPermission, isOnline } = useAuth()
  const effectiveOnline = isOnline !== false
  const { lang, t } = useTranslation()
  const queryClient = useQueryClient()

  const staffScope = useMemo(() => resolveWebStaffDataScope(user), [user])
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), [])
  const monthStartIso = useMemo(() => `${todayIso.slice(0, 7)}-01`, [todayIso])

  const [selectedReportId, setSelectedReportId] = useState<string>('daily-collection')
  const [selectedCenterId, setSelectedCenterId] = useState<string>('ALL')
  const [fromDate, setFromDate] = useState<string>(monthStartIso)
  const [toDate, setToDate] = useState<string>(todayIso)
  const [granularity, setGranularity] = useState<'daily' | 'monthly' | 'yearly'>('daily')
  const [shiftFilter, setShiftFilter] = useState<string>('ALL')
  const [selectedFarmerId, setSelectedFarmerId] = useState<string>('')
  const [selectedFarmerDocType, setSelectedFarmerDocType] = useState<string>('ACCOUNT_STATEMENT')

  const [printDocument, setPrintDocument] = useState<CanonicalReportDocumentView | null>(null)
  const [isExporting, setIsExporting] = useState(false)
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)

  const [showExpenseModal, setShowExpenseModal] = useState(false)
  const [expCategory, setExpCategory] = useState('ELECTRICITY')
  const [expAmount, setExpAmount] = useState('')
  const [expDesc, setExpDesc] = useState('')
  const [expMode, setExpMode] = useState('CASH')

  const { data: centers = [] } = useQuery({
    queryKey: ['reportCenters', user?.dairyId],
    queryFn: () => api.centers.getAll(),
    enabled: Boolean(user?.dairyId) && effectiveOnline,
  })

  const { data: customers = [] } = useQuery({
    queryKey: ['reportCustomers', user?.dairyId, staffScope.effectiveCenterId],
    queryFn: () => api.customers.getAll(),
    enabled:
      Boolean(user?.dairyId) &&
      effectiveOnline &&
      (hasPermission('customers:read') || hasPermission('reports:dairy_read') || hasPermission('billing:read')),
  })

  const catalog: CatalogReportItem[] = useMemo(
    () => [
      {
        id: 'daily-collection',
        group: 'OWNER',
        titleKey: 'reports.r.dailyCollection',
        icon: <Droplet className="w-4 h-4" />,
        endpointPath: '/reports/collections',
        exportType: 'collections',
        supportsDates: true,
        requiredAnyPermissions: ['reports:dairy_read', 'reports:read', 'collections:view_all', 'collections:view_session', 'billing:read'],
      },
      {
        id: 'shift-summary',
        group: 'OWNER',
        titleKey: 'reports.r.shiftSummary',
        icon: <Activity className="w-4 h-4" />,
        endpointPath: '/reports/shift-summary',
        exportType: 'shift-summary',
        supportsDates: true,
        requiredAnyPermissions: ['reports:dairy_read', 'collections:view_all', 'collections:view_session', 'billing:read'],
      },
      {
        id: 'period-collection',
        group: 'OWNER',
        titleKey: 'reports.r.periodCollection',
        icon: <CalendarDays className="w-4 h-4" />,
        endpointPath: '/reports/period-collection',
        exportType: 'period-collection',
        supportsDates: true,
        supportsGranularity: true,
        requiredAnyPermissions: ['reports:dairy_read', 'collections:view_all', 'billing:read'],
      },
      {
        id: 'center-performance',
        group: 'OWNER',
        titleKey: 'reports.r.centerPerformance',
        icon: <Building2 className="w-4 h-4" />,
        endpointPath: '/reports/center-performance',
        exportType: 'center-performance',
        supportsDates: true,
        requiredAnyPermissions: ['reports:dairy_read', 'collections:view_all', 'dairy:read_staff'],
      },
      {
        id: 'farmer-collection',
        group: 'OWNER',
        titleKey: 'reports.r.farmerCollection',
        icon: <Users className="w-4 h-4" />,
        endpointPath: '/reports/farmer-collection',
        exportType: 'farmer-collection',
        supportsDates: true,
        requiredAnyPermissions: ['reports:dairy_read', 'collections:view_all', 'billing:read'],
      },
      {
        id: 'profit-loss',
        group: 'OWNER',
        titleKey: 'reports.r.profitLoss',
        icon: <TrendingUp className="w-4 h-4" />,
        endpointPath: '/reports/profit-loss',
        exportType: 'profit-loss',
        supportsDates: true,
        requiredAnyPermissions: ['reports:dairy_read', 'reports:read', 'billing:read', 'billing:manage'],
      },
      {
        id: 'billing-obligations',
        group: 'OWNER',
        titleKey: 'reports.r.billingObligations',
        icon: <FileText className="w-4 h-4" />,
        endpointPath: '/reports/billing-obligations',
        exportType: 'billing-obligations',
        supportsDates: true,
        requiredAnyPermissions: ['reports:dairy_read', 'billing:read', 'payments:read'],
      },
      {
        id: 'cash-bank-book',
        group: 'OWNER',
        titleKey: 'reports.r.cashBankBook',
        icon: <BookOpen className="w-4 h-4" />,
        endpointPath: '/reports/cash-bank-book',
        supportsDates: true,
        requireOrgWide: true,
        requiredAnyPermissions: ['reports:dairy_read', 'accounts:cashbook_read', 'billing:read'],
      },
      {
        id: 'farmer-outstanding',
        group: 'OWNER',
        titleKey: 'reports.r.outstandingBalance',
        icon: <IndianRupee className="w-4 h-4" />,
        endpointPath: '/reports/farmer-outstanding',
        requiredAnyPermissions: ['reports:dairy_read', 'billing:read', 'ledger:read'],
      },
      {
        id: 'advances',
        group: 'OWNER',
        titleKey: 'reports.r.advances',
        icon: <HandCoins className="w-4 h-4" />,
        endpointPath: '/reports/advances',
        requiredAnyPermissions: ['reports:dairy_read', 'advances:read', 'billing:read'],
      },
      {
        id: 'annual-bonus',
        group: 'OWNER',
        titleKey: 'reports.r.annualBonus',
        icon: <Gift className="w-4 h-4" />,
        endpointPath: '/reports/bonus',
        requiredAnyPermissions: ['reports:dairy_read', 'bonus:read', 'billing:read'],
      },
      {
        id: 'milk-sales-dispatch',
        group: 'OWNER',
        titleKey: 'reports.r.milkSalesDispatch',
        icon: <Truck className="w-4 h-4" />,
        endpointPath: '/reports/milk-sales',
        supportsDates: true,
        requiredAnyPermissions: ['reports:dairy_read', 'sales:read', 'dispatch:read'],
      },
      {
        id: 'feed-inventory',
        group: 'OWNER',
        titleKey: 'reports.r.feedInventory',
        icon: <Package className="w-4 h-4" />,
        endpointPath: '/reports/feed',
        supportsDates: true,
        requiredAnyPermissions: ['reports:dairy_read', 'reports:read', 'feed:read', 'feed:manage'],
      },
      {
        id: 'staff-activity',
        group: 'OPERATIONS',
        titleKey: 'reports.r.staffActivity',
        icon: <BarChart3 className="w-4 h-4" />,
        endpointPath: '/reports/staff-activity',
        requiredAnyPermissions: ['reports:dairy_read', 'audit:read', 'dairy:read_staff'],
      },
      {
        id: 'device-health',
        group: 'OPERATIONS',
        titleKey: 'reports.r.deviceHealth',
        icon: <Cpu className="w-4 h-4" />,
        endpointPath: '/reports/device-health',
        requiredAnyPermissions: ['reports:dairy_read', 'devices:read'],
      },
      {
        id: 'pending-approvals',
        group: 'OPERATIONS',
        titleKey: 'reports.r.pendingApprovals',
        icon: <CheckCircle2 className="w-4 h-4" />,
        endpointPath: '/reports/pending-approvals',
        exportType: 'pending-approvals',
        requiredAnyPermissions: ['reports:dairy_read', 'customers:approve', 'advances:approve', 'rate_charts:approve', 'rate_charts:manage'],
      },
      {
        id: 'rate-charts',
        group: 'OPERATIONS',
        titleKey: 'reports.r.rateCharts',
        icon: <BarChart3 className="w-4 h-4" />,
        endpointPath: '/reports/rate-charts',
        exportType: 'rate-charts',
        requiredAnyPermissions: ['reports:dairy_read', 'rate_charts:read', 'VIEW_RATE_CHARTS', 'rates:view', 'collections:view_all'],
      },
      {
        id: 'registration-directory',
        group: 'OPERATIONS',
        titleKey: 'reports.r.registrationDirectory',
        icon: <UserCheck className="w-4 h-4" />,
        endpointPath: '/reports/registration-directory',
        exportType: 'registration-directory',
        requiredAnyPermissions: ['reports:dairy_read', 'customers:read', 'customers:register', 'customers:approve'],
      },
      {
        id: 'audit-history',
        group: 'OPERATIONS',
        titleKey: 'reports.r.auditHistory',
        icon: <ShieldCheck className="w-4 h-4" />,
        endpointPath: '/reports/audit-history',
        exportType: 'audit-history',
        supportsDates: true,
        requiredAnyPermissions: ['reports:dairy_read', 'audit:read', 'dairy:read_staff'],
      },
      {
        id: 'farmer-documents',
        group: 'FARMER_DOCS',
        titleKey: 'reports.farmerDocsGroup',
        icon: <FileText className="w-4 h-4" />,
        endpointPath: '/reports/farmer-documents',
        supportsDates: true,
        requiredAnyPermissions: ['reports:dairy_read', 'customers:read', 'billing:read', 'ledger:read', 'payments:read', 'advances:read', 'bonus:read'],
      },
    ],
    []
  )

  const visibleCatalog = useMemo(
    () =>
      catalog.filter((item) => {
        if (item.requireOrgWide && !staffScope.isOrganizationWide) return false
        return item.requiredAnyPermissions.some((p) => hasPermission(p as any))
      }),
    [catalog, hasPermission, staffScope.isOrganizationWide]
  )

  const activeItem =
    visibleCatalog.find((c) => c.id === selectedReportId) || visibleCatalog[0] || null

  const effectiveCenterParam = staffScope.isOrganizationWide
    ? selectedCenterId === 'ALL'
      ? undefined
      : selectedCenterId
    : staffScope.effectiveCenterId || undefined

  const activeFarmerId = selectedFarmerId || (customers[0]?.id ?? '')

  // Fetch active report payload dynamically from authoritative backend
  const reportQuery = useQuery({
    queryKey: [
      'phase8ActiveReport',
      user?.dairyId,
      activeItem?.id,
      effectiveCenterParam,
      fromDate,
      toDate,
      granularity,
      shiftFilter,
      lang,
      activeFarmerId,
      selectedFarmerDocType,
    ],
    enabled:
      Boolean(user?.dairyId) &&
      Boolean(activeItem) &&
      effectiveOnline &&
      (activeItem?.id !== 'farmer-documents' || Boolean(activeFarmerId)),
    queryFn: async () => {
      if (!activeItem) return null
      const common = {
        fromDate,
        toDate,
        centerId: effectiveCenterParam,
        locale: lang,
      }
      switch (activeItem.id) {
        case 'daily-collection':
          return api.reports.getCollections({
            fromDate,
            toDate,
            ...(effectiveCenterParam ? { centerId: effectiveCenterParam } : {}),
            ...(shiftFilter !== 'ALL' ? { shift: shiftFilter } : {}),
            locale: lang,
          })
        case 'shift-summary':
          return api.reports.getShiftSummary({ ...common, shift: shiftFilter })
        case 'period-collection':
          return api.reports.getPeriodCollection({ ...common, granularity })
        case 'center-performance':
          return api.reports.getCenterPerformance(common)
        case 'farmer-collection':
          return api.reports.getFarmerCollection(common)
        case 'profit-loss':
          return api.reports.getProfitLoss(common)
        case 'billing-obligations':
          return api.reports.getBillingObligations(common)
        case 'cash-bank-book':
          return api.reports.getCashBankBook({ fromDate, toDate })
        case 'farmer-outstanding':
          return api.reports.getFarmerOutstanding(effectiveCenterParam)
        case 'advances':
          return api.reports.getAdvances(effectiveCenterParam)
        case 'annual-bonus':
          return api.reports.getBonus({ centerId: effectiveCenterParam })
        case 'milk-sales-dispatch':
          return api.reports.getMilkSales(common)
        case 'feed-inventory':
          return api.reports.getFeed({
            fromDate,
            toDate,
            ...(effectiveCenterParam ? { centerId: effectiveCenterParam } : {}),
          })
        case 'staff-activity':
          return api.reports.getStaffActivity(effectiveCenterParam)
        case 'device-health':
          return api.reports.getDeviceHealth(effectiveCenterParam)
        case 'pending-approvals':
          return api.reports.getPendingApprovals(common)
        case 'rate-charts':
          return api.reports.getRateChartsReport(common)
        case 'registration-directory':
          return api.reports.getRegistrationDirectory(common)
        case 'audit-history':
          return api.reports.getAuditHistory(common)
        case 'farmer-documents':
          return api.reports.getFarmerDocument(selectedFarmerDocType, {
            customerId: activeFarmerId,
            fromDate,
            toDate,
            locale: lang,
          })
        default:
          return null
      }
    },
  })

  const canViewPnlOverview =
    hasPermission('reports:dairy_read') ||
    hasPermission('reports:read') ||
    hasPermission('billing:read') ||
    hasPermission('billing:manage')

  const pnlOverviewQuery = useQuery({
    queryKey: ['phase8PnlOverview', user?.dairyId, effectiveCenterParam, fromDate, toDate, lang],
    enabled: Boolean(user?.dairyId) && effectiveOnline && canViewPnlOverview,
    queryFn: () =>
      api.reports.getProfitLoss({
        fromDate,
        toDate,
        centerId: effectiveCenterParam,
      }),
  })
  const expenseMutation = useMutation({
    mutationFn: () =>
      api.reports.recordOperatingExpense({
        expenseDate: toDate || todayIso,
        category: expCategory,
        description: expDesc,
        amount: Number(expAmount),
        paymentMode: expMode,
        centerId: effectiveCenterParam || null,
      }),
    onSuccess: () => {
      setNotice({ type: 'success', message: 'Operating expense recorded.' })
      setShowExpenseModal(false)
      setExpAmount('')
      setExpDesc('')
      queryClient.invalidateQueries({ queryKey: ['phase8ActiveReport'] })
    },
    onError: (err: any) =>
      setNotice({ type: 'danger', message: err?.message || 'Unable to record operating expense.' }),
  })

  const handleServerExport = async (format: 'pdf' | 'xlsx' | 'csv') => {
    if (!activeItem) return
    setIsExporting(true)
    setNotice(null)
    try {
      if (activeItem.id === 'farmer-documents') {
        if (!activeFarmerId) throw new Error(t('reports.selectFarmer'))
        await api.reports.downloadFarmerDocument(selectedFarmerDocType, format, {
          customerId: activeFarmerId,
          fromDate,
          toDate,
          locale: lang,
        })
      } else {
        await api.reports.downloadFormattedReport(
          activeItem.endpointPath,
          format,
          {
            fromDate,
            toDate,
            centerId: effectiveCenterParam,
            granularity,
            shift: shiftFilter,
            locale: lang,
          },
          `dfarm-${activeItem.id}-${lang}-${todayIso}`
        )
      }
      setNotice({ type: 'success', message: t('reports.exportedOk') })
    } catch (err: any) {
      setNotice({ type: 'danger', message: err?.message || 'Export failed.' })
    } finally {
      setIsExporting(false)
    }
  }

  // Extract normalized document view from either native CanonicalReportDocument (`res.document`) or structured fallback
  const canonicalDocView: CanonicalReportDocumentView | null = useMemo(() => {
    const raw = reportQuery.data as any
    if (!raw || !activeItem) return null
    if (raw.document && Array.isArray(raw.document.sheets)) {
      return raw.document as CanonicalReportDocumentView
    }
    const baseMeta = {
      documentType: activeItem.id.toUpperCase(),
      title: t(activeItem.titleKey),
      referenceNumber: `DF-${activeItem.id.slice(0, 6).toUpperCase()}-${todayIso.replace(/-/g, '')}`,
      dairyName: user?.dairyName || 'DDFarm Cooperative Dairy',
      centerLabel:
        effectiveCenterParam
          ? centers.find((c) => c.id === effectiveCenterParam)?.name || effectiveCenterParam
          : t('reports.allAuthorized'),
      periodLabel: `${fromDate} – ${toDate}`,
      generatedAtIso: new Date().toISOString(),
      orientation: 'landscape' as const,
    }

    if (activeItem.id === 'daily-collection' && Array.isArray(raw.data)) {
      return {
        ...baseMeta,
        kpis: [
          { label: t('unit.LITERS'), value: `${formatAdminNumber(Number(raw.summary?.totalLiters || 0), lang, 3)} L` },
          { label: t('unit.KG'), value: `${formatAdminNumber(Number(raw.summary?.totalKg || 0), lang, 3)} KG` },
          { label: 'Amount', value: formatAdminCurrency(Number(raw.summary?.totalAmount || 0), lang) },
        ],
        sheets: [
          {
            name: 'Collections',
            columns: [
              { key: 'date', header: 'Date', type: 'date' },
              { key: 'shift', header: 'Shift', type: 'string' },
              { key: 'farmerCode', header: 'Code', type: 'string' },
              { key: 'customerName', header: 'Farmer', type: 'string' },
              { key: 'milkCategory', header: 'Category', type: 'string' },
              { key: 'quantityLiters', header: t('unit.LITERS'), type: 'quantity', decimals: 3 },
              { key: 'quantityKg', header: t('unit.KG'), type: 'quantity', decimals: 3 },
              { key: 'fatPercentage', header: 'FAT %', type: 'percent', decimals: 1 },
              { key: 'snfPercentage', header: 'SNF %', type: 'percent', decimals: 1 },
              { key: 'ratePerUnit', header: 'Rate', type: 'currency' },
              { key: 'totalAmount', header: 'Amount', type: 'currency' },
            ],
            rows: raw.data,
            totalsRow: {
              date: '',
              shift: 'Total',
              farmerCode: String(raw.summary?.totalRecords || 0),
              quantityLiters: Number(raw.summary?.totalLiters || 0),
              quantityKg: Number(raw.summary?.totalKg || 0),
              totalAmount: Number(raw.summary?.totalAmount || 0),
            },
          },
        ],
        notes: [t('reports.mixedUnitNotice')],
      }
    }

    if (activeItem.id === 'profit-loss' && (raw?.data?.revenue || raw?.revenue)) {
      const p = raw?.data?.revenue ? raw.data : raw
      return {
        ...baseMeta,
        orientation: 'portrait',
        kpis: [
          { label: 'Revenue', value: formatAdminCurrency(p.revenue?.totalOperatingRevenue || 0, lang) },
          { label: 'Direct Cost', value: formatAdminCurrency(p.directCosts?.totalDirectCosts || 0, lang) },
          { label: 'OpEx', value: formatAdminCurrency(p.operatingExpenses?.totalOperatingExpenses || 0, lang) },
          { label: 'Net Result', value: formatAdminCurrency(p.netProfitLoss || 0, lang) },
        ],
        sheets: [
          {
            name: 'Profit & Loss',
            columns: [
              { key: 'section', header: 'Section', type: 'string' },
              { key: 'metric', header: 'Line Item', type: 'string' },
              { key: 'amount', header: 'Amount (₹)', type: 'currency' },
            ],
            rows: [
              { section: 'Revenue', metric: 'Dairy & Retail Milk Sales', amount: p.revenue?.milkSalesRevenue ?? 0 },
              { section: 'Revenue', metric: 'Bulk Plant Dispatch Revenue', amount: p.revenue?.bulkDispatchRevenue ?? 0 },
              { section: 'Revenue', metric: 'Feed Net Sales Revenue', amount: p.revenue?.feedNetSalesRevenue ?? 0 },
              { section: 'Direct Cost', metric: `Milk Procurement (${Number(p.directCosts?.milkProcurementLitersOnly ?? p.directCosts?.milkProcurementLiters ?? 0).toFixed(2)} L / ${Number(p.directCosts?.milkProcurementKgOnly ?? 0).toFixed(2)} KG)`, amount: p.directCosts?.milkProcurementCost ?? 0 },
              { section: 'Direct Cost', metric: `Milk Tank/Batch Wastage (${Number(p.directCosts?.milkWastageLiters ?? 0).toFixed(2)} L / ${Number(p.directCosts?.milkWastageKg ?? 0).toFixed(2)} KG)`, amount: p.directCosts?.milkWastageCost ?? 0 },
              { section: 'Direct Cost', metric: 'Feed COGS (WAC)', amount: p.directCosts?.feedCogs ?? 0 },
              { section: 'Direct Cost', metric: 'Feed Wastage / Damaged Write-off', amount: p.directCosts?.feedWastageCost ?? 0 },
              { section: 'Direct Cost', metric: 'Annual Bonus Allocation', amount: p.directCosts?.annualBonusExpense ?? 0 },
              { section: 'Expenses', metric: 'Finalized Employee Payroll Runs', amount: p.operatingExpenses?.payrollExpense ?? 0 },
              { section: 'Expenses', metric: 'Operating Overheads (Posted Bills & Utilities)', amount: Number(((p.operatingExpenses?.totalOperatingExpenses ?? 0) - (p.operatingExpenses?.payrollExpense ?? 0)).toFixed(2)) },
              { section: 'Summary', metric: `Net Profit / Loss (${p.completenessStatus || 'COMPLETE'})`, amount: p.netProfitLoss ?? 0 },
              { section: 'Balance Sheet', metric: 'Farmer Payables Settled (Balance Sheet Cashflow)', amount: p.settlements?.farmerPayoutsSettled || 0 },
            ],
          },
        ],
        notes: p.incompleteReasons || [],
      }
    }

    const cbData = raw?.data?.entries ? raw.data : raw?.entries ? raw : null
    if (activeItem.id === 'cash-bank-book' && cbData) {
      return {
        ...baseMeta,
        kpis: [
          { label: 'Inflow', value: formatAdminCurrency(cbData.summary?.totalInflow || 0, lang) },
          { label: 'Outflow', value: formatAdminCurrency(cbData.summary?.totalOutflow || 0, lang) },
          { label: 'Net Balance', value: formatAdminCurrency(cbData.summary?.netCombinedCashAndBank || 0, lang) },
        ],
        sheets: [
          {
            name: 'Cash & Bank',
            columns: [
              { key: 'entryDate', header: 'Date', type: 'date' },
              { key: 'source', header: 'Source', type: 'string' },
              { key: 'paymentChannel', header: 'Channel', type: 'string' },
              { key: 'direction', header: 'Direction', type: 'string' },
              { key: 'amount', header: 'Amount', type: 'currency' },
              { key: 'counterparty', header: 'Counterparty', type: 'string' },
              { key: 'description', header: 'Description', type: 'string' },
            ],
            rows: cbData.entries,
          },
        ],
      }
    }

    const outData = raw?.data?.farmers ? raw.data : raw?.farmers ? raw : null
    if (activeItem.id === 'farmer-outstanding' && outData) {
      return {
        ...baseMeta,
        sheets: [
          {
            name: 'Outstanding Balances',
            columns: [
              { key: 'farmerCode', header: 'Code', type: 'string' },
              { key: 'fullName', header: 'Farmer Name', type: 'string' },
              { key: 'phoneNumber', header: 'Phone', type: 'string' },
              { key: 'centerName', header: 'Center', type: 'string' },
              { key: 'ledgerBalance', header: 'Ledger Balance', type: 'currency' },
              { key: 'activeAdvanceOutstanding', header: 'Advance Due', type: 'currency' },
              { key: 'unpaidBillsAmount', header: 'Unpaid Bills', type: 'currency' },
            ],
            rows: outData.farmers,
          },
        ],
        notes: [t('reports.privacyNotice')],
      }
    }

    const advData = raw?.data?.activeAdvances ? raw.data : raw?.activeAdvances ? raw : null
    if (activeItem.id === 'advances' && advData) {
      return {
        ...baseMeta,
        sheets: [
          {
            name: 'Advances Register',
            columns: [
              { key: 'advanceNumber', header: 'Ref #', type: 'string' },
              { key: 'advanceDate', header: 'Date', type: 'date' },
              { key: 'farmerCode', header: 'Code', type: 'string' },
              { key: 'customerName', header: 'Farmer', type: 'string' },
              { key: 'principalAmount', header: 'Principal', type: 'currency' },
              { key: 'totalRecoveredAmount', header: 'Recovered', type: 'currency' },
              { key: 'outstandingAmount', header: 'Outstanding', type: 'currency' },
              { key: 'status', header: 'Status', type: 'string' },
            ],
            rows: advData.activeAdvances,
          },
        ],
      }
    }

    const bonData = raw?.data?.schemes || raw?.data?.byPeriod ? raw.data : raw?.schemes || raw?.byPeriod ? raw : null
    if (activeItem.id === 'annual-bonus' && bonData) {
      return {
        ...baseMeta,
        kpis: [
          { label: 'Schemes', value: String(bonData.summary?.schemeCount ?? bonData.schemes?.length ?? 0) },
          { label: 'Posted Bonus', value: formatAdminCurrency(bonData.summary?.totalPosted || 0, lang) },
          { label: 'Reversed Totals', value: formatAdminCurrency(bonData.summary?.totalReversed || 0, lang) },
          { label: 'Posting Failures', value: String(bonData.summary?.unresolvedFailuresCount ?? bonData.postingFailures?.length ?? 0) },
        ],
        sheets: [
          {
            name: 'Period-Wise Bonus Expense',
            title: 'Period-Wise Bonus Expense',
            columns: [
              { key: 'financialYear', header: 'FY', type: 'string' },
              { key: 'periodType', header: 'Cycle', type: 'string' },
              { key: 'schemeCount', header: 'Schemes', type: 'number' },
              { key: 'totalEstimated', header: 'Estimated', type: 'currency' },
              { key: 'totalPosted', header: 'Posted', type: 'currency' },
              { key: 'totalReversed', header: 'Reversed Amount', type: 'currency' },
            ],
            rows: bonData.byPeriod || [],
          },
          {
            name: 'Center-Wise Bonus Breakdown',
            title: 'Center-Wise Bonus Breakdown',
            columns: [
              { key: 'centerName', header: 'Center', type: 'string' },
              { key: 'financialYear', header: 'FY', type: 'string' },
              { key: 'eligibleAllocationsCount', header: 'Eligible', type: 'number' },
              { key: 'postedAllocationsCount', header: 'Posted Count', type: 'number' },
              { key: 'failedAllocationsCount', header: 'Failed', type: 'number' },
              { key: 'totalPostedAmount', header: 'Posted Amount', type: 'currency' },
              { key: 'totalReversedAmount', header: 'Reversed Amount', type: 'currency' },
            ],
            rows: bonData.byCenter || [],
          },
          {
            name: 'Annual Bonus Schemes',
            title: 'Annual Bonus Schemes',
            columns: [
              { key: 'schemeCode', header: 'Code', type: 'string' },
              { key: 'name', header: 'Scheme', type: 'string' },
              { key: 'financialYear', header: 'FY', type: 'string' },
              { key: 'eligibleFarmersCount', header: 'Farmers', type: 'number' },
              { key: 'totalEstimatedPayout', header: 'Estimated', type: 'currency' },
              { key: 'totalPostedAmount', header: 'Posted', type: 'currency' },
              { key: 'status', header: 'Status', type: 'string' },
            ],
            rows: bonData.schemes || [],
          },
          ...((bonData.postingFailures || []).length > 0
            ? [
                {
                  name: 'Posting Failures',
                  title: 'Posting Failures',
                  columns: [
                    { key: 'farmerCode', header: 'Farmer Code', type: 'string' as const },
                    { key: 'customerName', header: 'Farmer', type: 'string' as const },
                    { key: 'errorCode', header: 'Error Code', type: 'string' as const },
                    { key: 'errorMessage', header: 'Reason', type: 'string' as const },
                  ],
                  rows: bonData.postingFailures,
                },
              ]
            : []),
        ],
      }
    }

    const salesData = raw?.data?.retailSales || raw?.data?.bulkDispatches ? raw.data : raw?.retailSales || raw?.bulkDispatches ? raw : null
    if (activeItem.id === 'milk-sales-dispatch' && salesData) {
      return {
        ...baseMeta,
        sheets: [
          {
            name: 'Retail Milk Sales',
            columns: [
              { key: 'saleCode', header: 'Code', type: 'string' },
              { key: 'businessDate', header: 'Date', type: 'date' },
              { key: 'buyerName', header: 'Buyer', type: 'string' },
              { key: 'milkCategory', header: 'Category', type: 'string' },
              { key: 'quantityLiters', header: 'Qty (L)', type: 'quantity', decimals: 2 },
              { key: 'netAmount', header: 'Amount', type: 'currency' },
              { key: 'status', header: 'Status', type: 'string' },
            ],
            rows: salesData.retailSales || [],
          },
          {
            name: 'Bulk Dispatches',
            columns: [
              { key: 'challanNumber', header: 'Challan', type: 'string' },
              { key: 'dispatchDate', header: 'Date', type: 'date' },
              { key: 'buyerName', header: 'Plant', type: 'string' },
              { key: 'dispatchedQuantityLiters', header: 'Dispatched (L)', type: 'quantity', decimals: 2 },
              { key: 'netReceivableAmount', header: 'Receivable', type: 'currency' },
              { key: 'settledAmount', header: 'Settled', type: 'currency' },
              { key: 'status', header: 'Status', type: 'string' },
            ],
            rows: salesData.bulkDispatches || [],
          },
        ],
      }
    }

    if (activeItem.id === 'feed-inventory' && (raw?.inventory || raw?.data?.inventory)) {
      const feedData = raw?.inventory ? raw : raw.data
      return {
        ...baseMeta,
        sheets: [
          {
            name: 'Feed Inventory',
            columns: [
              { key: 'code', header: 'Code', type: 'string' },
              { key: 'name', header: 'Product', type: 'string' },
              { key: 'currentStock', header: 'Stock', type: 'quantity', decimals: 2 },
              { key: 'weightedAvgCost', header: 'WAC Cost', type: 'currency' },
              { key: 'sellingPrice', header: 'Sell Rate', type: 'currency' },
              { key: 'valuationAtCost', header: 'Cost Valuation', type: 'currency' },
            ],
            rows: feedData.inventory,
          },
          {
            name: 'Recent Feed Sales',
            columns: [
              { key: 'saleNumber', header: 'Invoice', type: 'string' },
              { key: 'farmerName', header: 'Farmer', type: 'string' },
              { key: 'productName', header: 'Product', type: 'string' },
              { key: 'quantity', header: 'Qty', type: 'quantity', decimals: 2 },
              { key: 'paymentMode', header: 'Mode', type: 'string' },
              { key: 'amount', header: 'Amount', type: 'currency' },
            ],
            rows: feedData.recentSales?.records || [],
          },
        ],
      }
    }

    const staffActData = raw?.data?.operatorCollections ? raw.data : raw?.operatorCollections ? raw : null
    if (activeItem.id === 'staff-activity' && staffActData) {
      return {
        ...baseMeta,
        sheets: [
          {
            name: 'Operator Collections',
            columns: [
              { key: 'staff_name', header: 'Staff / Device', type: 'string' },
              { key: 'collection_count', header: 'Tx', type: 'number' },
              { key: 'total_liters_only', header: t('unit.LITERS'), type: 'quantity', decimals: 3 },
              { key: 'total_kg_only', header: t('unit.KG'), type: 'quantity', decimals: 3 },
            ],
            rows: staffActData.operatorCollections || [],
          },
        ],
      }
    }

    const devHealthData = raw?.data?.devices ? raw.data : raw?.devices ? raw : null
    if (activeItem.id === 'device-health' && devHealthData) {
      return {
        ...baseMeta,
        sheets: [
          {
            name: 'Device Health',
            columns: [
              { key: 'device_identifier', header: 'Device ID', type: 'string' },
              { key: 'device_type', header: 'Type', type: 'string' },
              { key: 'center_name', header: 'Center', type: 'string' },
              { key: 'status', header: 'Status', type: 'string' },
              { key: 'last_upstream_sync_at', header: 'Last Sync', type: 'date' },
              { key: 'client_app_version', header: 'Version', type: 'string' },
            ],
            rows: devHealthData.devices,
          },
        ],
      }
    }

    return null
  }, [reportQuery.data, activeItem, t, todayIso, user?.dairyName, effectiveCenterParam, centers, fromDate, toDate, lang])

  if (!activeItem) {
    return (
      <div className="p-6">
        <ClayAlert type="warning" title={t('status.restricted')} message={t('reports.noRecords')} />
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <ClayCard className="p-4 sm:p-5 bg-[#173F33] text-[#F7F5EB] border-[#245844] dfarm-no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#245844] border border-[#C6A66A]/40 text-[#C6A66A]">
                <BarChart3 className="w-4 h-4" />
              </span>
              <div>
                <h1 className="text-lg font-extrabold tracking-tight">{t('reports.title')}</h1>
                <p className="text-xs text-[#DDE9DC]">{t('reports.subtitle')}</p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeItem.id === 'profit-loss' && hasPermission('billing:manage') && (
              <ClayButton
                size="sm"
                variant="secondary"
                leftIcon={<Plus size={14} />}
                onClick={() => setShowExpenseModal(true)}
              >
                Record Expense
              </ClayButton>
            )}
            <ClayButton
              size="sm"
              variant="secondary"
              disabled={isExporting || !effectiveOnline}
              onClick={() => handleServerExport('pdf')}
              leftIcon={<FileText size={14} />}
            >
              PDF
            </ClayButton>
            <ClayButton
              size="sm"
              variant="secondary"
              disabled={isExporting || !effectiveOnline}
              onClick={() => handleServerExport('xlsx')}
              leftIcon={<FileSpreadsheet size={14} />}
            >
              {t('common.exportExcel')}
            </ClayButton>
            <ClayButton
              size="sm"
              variant="secondary"
              disabled={isExporting || !effectiveOnline}
              onClick={() => handleServerExport('csv')}
              leftIcon={<Download size={14} />}
            >
              CSV
            </ClayButton>
            <ClayButton
              size="sm"
              variant="primary"
              disabled={!canonicalDocView}
              onClick={() => canonicalDocView && setPrintDocument(canonicalDocView)}
              leftIcon={<Printer size={14} />}
            >
              {t('reports.previewPrint')}
            </ClayButton>
          </div>
        </div>
      </ClayCard>

      {notice && (
        <ClayAlert type={notice.type} message={notice.message} />
      )}

      {/* Filter Strip (single report <select> combobox + pill filters) */}
      <ClayCard className="p-4 dfarm-no-print space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <ClaySelect
            label="Report Selector"
            value={selectedReportId === 'annual-bonus' ? 'annual-bonus' : activeItem.id}
            onChange={(e) => {
              const v = e.target.value
              setSelectedReportId(v === '21' ? 'annual-bonus' : v)
            }}
            options={[
              ...visibleCatalog.map((c) => ({ label: t(c.titleKey), value: c.id })),
              ...(visibleCatalog.some((c) => c.id === 'annual-bonus')
                ? [{ label: '21. Annual Bonus & Incentives', value: '21' }]
                : []),
            ]}
          />
          <ClayInput
            label={t('reports.dateFrom')}
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
          <ClayInput
            label={t('reports.dateTo')}
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
          <div>
            <p className="text-[11px] font-bold text-[#4B6358] mb-1.5">{t('reports.centerScope')}</p>
            <div className="flex flex-wrap gap-1.5">
              {staffScope.isOrganizationWide ? (
                <>
                  <button
                    type="button"
                    onClick={() => setSelectedCenterId('ALL')}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                      selectedCenterId === 'ALL'
                        ? 'bg-[#173F33] text-[#F7F5EB] border-[#173F33]'
                        : 'bg-[#F7F5EB] text-[#1C2C25] border-[#DDE9DC]'
                    }`}
                  >
                    {t('reports.allAuthorized')}
                  </button>
                  {centers.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedCenterId(c.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                        selectedCenterId === c.id
                          ? 'bg-[#173F33] text-[#F7F5EB] border-[#173F33]'
                          : 'bg-[#F7F5EB] text-[#1C2C25] border-[#DDE9DC]'
                      }`}
                    >
                      {c.name} ({c.code})
                    </button>
                  ))}
                </>
              ) : (
                <span className="inline-block px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-[#F7F5EB] text-[#173F33] border border-[#DDE9DC]">
                  {centers.find((c) => c.id === staffScope.effectiveCenterId)?.name || t('reports.centerScope')}
                </span>
              )}
            </div>
          </div>

          {activeItem.id === 'period-collection' ? (
            <div>
              <p className="text-[11px] font-bold text-[#4B6358] mb-1.5">Period</p>
              <div className="flex flex-wrap gap-1">
                {(['daily', 'monthly', 'yearly'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGranularity(g)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                      granularity === g
                        ? 'bg-[#173F33] text-[#F7F5EB] border-[#173F33]'
                        : 'bg-[#F7F5EB] text-[#1C2C25] border-[#DDE9DC]'
                    }`}
                  >
                    {t(g === 'daily' ? 'reports.granularityDaily' : g === 'monthly' ? 'reports.granularityMonthly' : 'reports.granularityYearly')}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div>
              <p className="text-[11px] font-bold text-[#4B6358] mb-1.5">Shift</p>
              <div className="flex flex-wrap gap-1">
                {(['ALL', 'MORNING', 'EVENING'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setShiftFilter(s)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                      shiftFilter === s
                        ? 'bg-[#173F33] text-[#F7F5EB] border-[#173F33]'
                        : 'bg-[#F7F5EB] text-[#1C2C25] border-[#DDE9DC]'
                    }`}
                  >
                    {s === 'ALL' ? 'ALL' : translateAdminStatus(s, lang)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        {activeItem.id === 'farmer-documents' ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#DDE9DC]">
            <span className="text-[11px] font-bold text-[#4B6358]">{t('reports.selectFarmer')}:</span>
            {customers.length > 0 ? (
              customers.slice(0, 20).map((c: any) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedFarmerId(c.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    activeFarmerId === c.id
                      ? 'bg-[#173F33] text-[#F7F5EB] border-[#173F33]'
                      : 'bg-[#F7F5EB] text-[#1C2C25] border-[#DDE9DC]'
                  }`}
                >
                  {c.farmerCode || '—'} • {c.fullName}
                </button>
              ))
            ) : (
              <span className="text-xs text-[#4B6358]">{t('reports.noRecords')}</span>
            )}
          </div>
        ) : (
          <div className="text-[11px] text-[#4B6358] bg-[#F7F5EB] rounded-xl border border-[#DDE9DC] px-3 py-1.5">
            {t('reports.mixedUnitNotice')}
          </div>
        )}
      </ClayCard>

      {(() => {
        const pnlPayload = (pnlOverviewQuery.data as any)?.data ?? (pnlOverviewQuery.data as any)
        if (!pnlPayload || pnlPayload.completenessStatus !== 'PARTIAL') return null
        return (
          <ClayCard className="p-4 border-amber-300 bg-amber-50/70 space-y-2 dfarm-no-print">
            <div className="flex items-center gap-2 text-amber-900 font-bold text-xs">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Partial P&amp;L Notice (PARTIAL)</span>
            </div>
            {Array.isArray(pnlPayload.incompleteReasons) && pnlPayload.incompleteReasons.length > 0 && (
              <ul className="text-xs text-amber-900 list-disc pl-5 space-y-0.5">
                {pnlPayload.incompleteReasons.map((reason: string, idx: number) => (
                  <li key={idx}>{reason}</li>
                ))}
              </ul>
            )}
            {pnlPayload.settlements && (
              <p className="text-xs text-[#173F33] font-semibold">
                Farmer Payables Settled (Balance Sheet Cashflow, {pnlPayload.settlements.note || 'excluded from P&amp;L expenses'}):{' '}
                {formatAdminCurrency(Number(pnlPayload.settlements.farmerPayoutsSettled || 0), lang)}
              </p>
            )}
          </ClayCard>
        )
      })()}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Catalog Sidebar */}
        <div className="lg:col-span-4 space-y-3 dfarm-no-print">
          {(['OWNER', 'OPERATIONS', 'FARMER_DOCS'] as ReportCategoryGroup[]).map((group) => {
            const items = visibleCatalog.filter((c) => c.group === group)
            if (items.length === 0) return null
            const groupLabel =
              group === 'OWNER'
                ? t('reports.ownerGroup')
                : group === 'OPERATIONS'
                ? t('reports.staffGroup')
                : t('reports.farmerDocsGroup')
            return (
              <ClayCard key={group} className="p-3 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#4B6358] px-2 pb-1 border-b border-[#DDE9DC]">
                  {groupLabel}
                </p>
                <div className="space-y-1">
                  {items.map((item) => {
                    const active = item.id === activeItem.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedReportId(item.id)}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#173F33] text-[#F7F5EB] shadow-sm'
                            : 'text-[#1C2C25] hover:bg-[#F7F5EB]'
                        }`}
                      >
                        <span className={active ? 'text-[#C6A66A]' : 'text-[#245844]'}>{item.icon}</span>
                        <span className="flex-1 truncate">{t(item.titleKey)}</span>
                      </button>
                    )
                  })}
                </div>
              </ClayCard>
            )
          })}
        </div>

        {/* Live Authoritative Report Preview Pane */}
        <div className="lg:col-span-8 space-y-4">
          {activeItem.id === 'farmer-documents' && (
            <ClayCard className="p-3 dfarm-no-print">
              <div className="flex flex-wrap gap-1.5">
                {FARMER_DOC_ITEMS.map((docItem) => (
                  <button
                    key={docItem.type}
                    type="button"
                    onClick={() => setSelectedFarmerDocType(docItem.type)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      selectedFarmerDocType === docItem.type
                        ? 'bg-[#173F33] text-[#F7F5EB]'
                        : 'bg-[#F7F5EB] text-[#1C2C25] border border-[#DDE9DC] hover:bg-[#DDE9DC]/40'
                    }`}
                  >
                    {t(docItem.labelKey)}
                  </button>
                ))}
              </div>
            </ClayCard>
          )}

          {reportQuery.isLoading ? (
            <ClayCard className="p-8 text-center text-sm text-[#4B6358]">
              {t('reports.generating')}
            </ClayCard>
          ) : reportQuery.isError ? (
            <ClayAlert
              type="danger"
              title="Report Authorization / Load Error"
              message={(reportQuery.error as Error)?.message || 'Failed to load authoritative server report.'}
            />
          ) : canonicalDocView ? (
            <ClayCard className="p-4 sm:p-6 space-y-5 dfarm-print-sheet">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DDE9DC] pb-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base font-extrabold text-[#173F33]">{canonicalDocView.title}</h2>
                    <ClayBadge variant="approved">{canonicalDocView.referenceNumber}</ClayBadge>
                  </div>
                  <p className="text-xs text-[#4B6358] mt-1">
                    {canonicalDocView.dairyName} • {canonicalDocView.centerLabel} • {canonicalDocView.periodLabel}
                  </p>
                </div>
                <div className="text-xs text-[#4B6358]">
                  Generated: {formatAdminDate(canonicalDocView.generatedAtIso, lang)}
                </div>
              </div>

              {canonicalDocView.partyInfo && canonicalDocView.partyInfo.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 bg-[#F7F5EB] rounded-xl p-3 border border-[#DDE9DC]">
                  {canonicalDocView.partyInfo.map((pi, i) => (
                    <div key={i}>
                      <p className="text-[11px] text-[#4B6358] font-medium">{pi.label}</p>
                      <p className="text-xs font-bold text-[#1C2C25]">{pi.value}</p>
                    </div>
                  ))}
                </div>
              )}

              {canonicalDocView.kpis && canonicalDocView.kpis.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {canonicalDocView.kpis.map((k, idx) => (
                    <ClayStatCard
                      key={idx}
                      title={k.label}
                      value={k.value}
                      icon={<CheckCircle2 className="w-4 h-4 text-[#173F33]" />}
                    />
                  ))}
                </div>
              )}

              {canonicalDocView.sheets.map((sheet, sIdx) => (
                <div key={sIdx} className="space-y-2">
                  {(sheet.title || canonicalDocView.sheets.length > 1) && (
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#173F33]">
                      {sheet.title || sheet.name}
                    </h3>
                  )}
                  <div className="overflow-x-auto rounded-xl border border-[#DDE9DC]">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-[#173F33] text-[#F7F5EB]">
                          {sheet.columns.map((col) => {
                            const right =
                              col.align === 'right' ||
                              ['currency', 'quantity', 'number', 'percent'].includes(col.type)
                            return (
                              <th
                                key={col.key}
                                className={`px-3 py-2.5 font-bold whitespace-nowrap ${
                                  right ? 'text-right' : 'text-left'
                                }`}
                              >
                                {col.header}
                              </th>
                            )
                          })}
                        </tr>
                      </thead>
                      <tbody>
                        {sheet.rows.length === 0 ? (
                          <tr>
                            <td
                              colSpan={sheet.columns.length}
                              className="px-4 py-8 text-center text-[#4B6358]"
                            >
                              {t('reports.noRecords')}
                            </td>
                          </tr>
                        ) : (
                          sheet.rows.slice(0, 200).map((row, rIdx) => (
                            <tr
                              key={rIdx}
                              className={`border-t border-[#DDE9DC] ${
                                rIdx % 2 === 1 ? 'bg-[#F7F5EB]/60' : 'bg-white'
                              }`}
                            >
                              {sheet.columns.map((col) => {
                                const rawVal = row[col.key]
                                const right =
                                  col.align === 'right' ||
                                  ['currency', 'quantity', 'number', 'percent'].includes(col.type)
                                let formatted = '—'
                                if (rawVal !== null && rawVal !== undefined && rawVal !== '') {
                                  if (col.type === 'currency') formatted = formatAdminCurrency(Number(rawVal), lang)
                                  else if (col.type === 'quantity') formatted = formatAdminNumber(Number(rawVal), lang, col.decimals ?? 3)
                                  else if (col.type === 'number') formatted = formatAdminNumber(Number(rawVal), lang, col.decimals ?? 0)
                                  else if (col.type === 'percent') formatted = formatAdminNumber(Number(rawVal), lang, col.decimals ?? 2)
                                  else if (col.type === 'date') formatted = formatAdminDate(String(rawVal), lang)
                                  else formatted = String(rawVal)
                                }
                                return (
                                  <td
                                    key={col.key}
                                    className={`px-3 py-2 ${
                                      right ? 'text-right font-semibold tabular-nums' : 'text-left'
                                    }`}
                                  >
                                    {formatted}
                                  </td>
                                )
                              })}
                            </tr>
                          ))
                        )}
                      </tbody>
                      {sheet.totalsRow && (
                        <tfoot>
                          <tr className="bg-[#DDE9DC] text-[#173F33] font-extrabold border-t-2 border-[#173F33]">
                            {sheet.columns.map((col) => {
                              const rawVal = sheet.totalsRow?.[col.key]
                              const right =
                                col.align === 'right' ||
                                ['currency', 'quantity', 'number', 'percent'].includes(col.type)
                              let formatted = ''
                              if (rawVal !== null && rawVal !== undefined && rawVal !== '') {
                                if (col.type === 'currency') formatted = formatAdminCurrency(Number(rawVal), lang)
                                else if (col.type === 'quantity') formatted = formatAdminNumber(Number(rawVal), lang, col.decimals ?? 3)
                                else if (col.type === 'number') formatted = formatAdminNumber(Number(rawVal), lang, col.decimals ?? 0)
                                else formatted = String(rawVal)
                              }
                              return (
                                <td
                                  key={col.key}
                                  className={`px-3 py-2 ${right ? 'text-right tabular-nums' : 'text-left'}`}
                                >
                                  {formatted}
                                </td>
                              )
                            })}
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </div>
              ))}

              {canonicalDocView.notes && canonicalDocView.notes.length > 0 && (
                <div className="rounded-xl bg-[#F7F5EB] border border-[#DDE9DC] p-3 text-xs text-[#4B6358] space-y-0.5">
                  {canonicalDocView.notes.map((n, idx) => (
                    <p key={idx}>• {n}</p>
                  ))}
                </div>
              )}
            </ClayCard>
          ) : (
            <ClayCard className="p-8 text-center text-sm text-[#4B6358]">
              {t('reports.noRecords')}
            </ClayCard>
          )}
        </div>
      </div>

      {/* Record Operating Expense Modal */}
      <ClayModal
        isOpen={showExpenseModal}
        onClose={() => setShowExpenseModal(false)}
        title="Record Operating Expense"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            expenseMutation.mutate()
          }}
          className="space-y-3 text-left"
        >
          <ClaySelect
            label="Category"
            value={expCategory}
            onChange={(e) => setExpCategory(e.target.value)}
            options={[
              { label: 'Electricity / BMC', value: 'ELECTRICITY' },
              { label: 'Salary & Wages', value: 'SALARY_WAGES' },
              { label: 'Transport / Tanker', value: 'TRANSPORT' },
              { label: 'Rent', value: 'RENT' },
              { label: 'Maintenance', value: 'MAINTENANCE' },
              { label: 'Chemicals / Lab', value: 'CHEMICALS_LAB' },
              { label: 'Other', value: 'OTHER' },
            ]}
          />
          <ClayInput
            label="Amount (₹)"
            type="number"
            step="0.01"
            min="1"
            value={expAmount}
            onChange={(e) => setExpAmount(e.target.value)}
            required
          />
          <ClayInput
            label="Description"
            value={expDesc}
            onChange={(e) => setExpDesc(e.target.value)}
            required
          />
          <ClaySelect
            label="Payment Mode"
            value={expMode}
            onChange={(e) => setExpMode(e.target.value)}
            options={[
              { label: 'Cash', value: 'CASH' },
              { label: 'Bank Transfer', value: 'BANK_TRANSFER' },
              { label: 'UPI', value: 'UPI' },
            ]}
          />
          <div className="flex justify-end gap-2 pt-2">
            <ClayButton variant="ghost" type="button" onClick={() => setShowExpenseModal(false)}>
              Cancel
            </ClayButton>
            <ClayButton variant="primary" type="submit" isLoading={expenseMutation.isPending}>
              Save Expense
            </ClayButton>
          </div>
        </form>
      </ClayModal>

      {/* A4 Print Preview Modal */}
      <DocumentPrintModal
        document={printDocument}
        onClose={() => setPrintDocument(null)}
        onDownloadPdf={() => void handleServerExport('pdf')}
        onDownloadExcel={() => void handleServerExport('xlsx')}
        onDownloadCsv={() => void handleServerExport('csv')}
        isExporting={isExporting}
      />
    </div>
  )
}
