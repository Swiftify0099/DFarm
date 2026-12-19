import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  ClayInput,
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
} from '../../design-system';
import { useBusinessOnlineStatus } from '../BusinessOperationFeedback';
import { hasEffectivePermission } from '../../features/auth/unified/permissions';
import type { StaffModuleQueryGates, StaffModuleSession } from '../../features/dashboard/useStaffModuleData';
import { formatInrCurrency } from '../../features/dashboard/useStaffDashboard';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';
import { apiClient } from '../../services/api-client';
import {
  downloadAuthenticatedReportFile,
  exportFarmerStatementFile,
  type ExportFileFormat,
} from '../../services/report-export.service';
import { extractApiErrorMessage } from '../../utils/apiError';

type ReportGroup = 'OWNER' | 'OPERATIONS' | 'FARMER_DOCS';

type FarmerDocType =
  | 'ACCOUNT_STATEMENT'
  | 'MILK_COLLECTION'
  | 'MONTHLY_BILL'
  | 'PAYMENT_RECEIPT'
  | 'ADVANCE_STATEMENT'
  | 'ADVANCE_RECOVERY'
  | 'ANNUAL_BONUS'
  | 'OUTSTANDING_BALANCE';

interface HubReportDef {
  id: string;
  group: 'OWNER' | 'OPERATIONS';
  label: string;
  endpointPath: string;
  filenameBase: string;
  supportsDates?: boolean;
  supportsShift?: boolean;
  supportsGranularity?: boolean;
  requireOrgWide?: boolean;
  permissions: readonly string[];
}

const HUB_REPORTS: ReadonlyArray<HubReportDef> = [
  {
    id: 'daily-collection',
    group: 'OWNER',
    label: 'Daily Collection',
    endpointPath: '/reports/collections',
    filenameBase: 'dfarm-daily-collection',
    supportsDates: true,
    supportsShift: true,
    permissions: ['reports:dairy_read', 'reports:read', 'collections:view_all', 'collections:view_session', 'billing:read'],
  },
  {
    id: 'shift-summary',
    group: 'OWNER',
    label: 'Shift Summary',
    endpointPath: '/reports/shift-summary',
    filenameBase: 'dfarm-shift-summary',
    supportsDates: true,
    supportsShift: true,
    permissions: ['reports:dairy_read', 'collections:view_all', 'collections:view_session', 'billing:read'],
  },
  {
    id: 'period-collection',
    group: 'OWNER',
    label: 'Period Collection',
    endpointPath: '/reports/period-collection',
    filenameBase: 'dfarm-period-collection',
    supportsDates: true,
    supportsGranularity: true,
    permissions: ['reports:dairy_read', 'collections:view_all', 'billing:read'],
  },
  {
    id: 'center-performance',
    group: 'OWNER',
    label: 'Center Performance',
    endpointPath: '/reports/center-performance',
    filenameBase: 'dfarm-center-performance',
    supportsDates: true,
    permissions: ['reports:dairy_read', 'collections:view_all', 'dairy:read_staff'],
  },
  {
    id: 'farmer-collection',
    group: 'OWNER',
    label: 'Farmer Collection',
    endpointPath: '/reports/farmer-collection',
    filenameBase: 'dfarm-farmer-collection',
    supportsDates: true,
    permissions: ['reports:dairy_read', 'collections:view_all', 'billing:read'],
  },
  {
    id: 'profit-loss',
    group: 'OWNER',
    label: 'Profit & Loss',
    endpointPath: '/reports/profit-loss',
    filenameBase: 'dfarm-profit-loss',
    supportsDates: true,
    permissions: ['reports:dairy_read', 'reports:read', 'billing:read', 'billing:manage'],
  },
  {
    id: 'billing-obligations',
    group: 'OWNER',
    label: 'Billing Obligations',
    endpointPath: '/reports/billing-obligations',
    filenameBase: 'dfarm-billing-obligations',
    supportsDates: true,
    permissions: ['reports:dairy_read', 'billing:read', 'payments:read'],
  },
  {
    id: 'cash-bank-book',
    group: 'OWNER',
    label: 'Cash & Bank Book',
    endpointPath: '/reports/cash-bank-book',
    filenameBase: 'dfarm-cash-bank-book',
    supportsDates: true,
    requireOrgWide: true,
    permissions: ['reports:dairy_read', 'accounts:cashbook_read', 'billing:read'],
  },
  {
    id: 'farmer-outstanding',
    group: 'OWNER',
    label: 'Outstanding Balance',
    endpointPath: '/reports/farmer-outstanding',
    filenameBase: 'dfarm-farmer-outstanding',
    permissions: ['reports:dairy_read', 'billing:read', 'ledger:read'],
  },
  {
    id: 'advances',
    group: 'OWNER',
    label: 'Advances Register',
    endpointPath: '/reports/advances',
    filenameBase: 'dfarm-advances',
    permissions: ['reports:dairy_read', 'advances:read', 'billing:read'],
  },
  {
    id: 'annual-bonus',
    group: 'OWNER',
    label: 'Annual Bonus',
    endpointPath: '/reports/bonus',
    filenameBase: 'dfarm-annual-bonus',
    permissions: ['reports:dairy_read', 'bonus:read', 'billing:read'],
  },
  {
    id: 'milk-sales-dispatch',
    group: 'OWNER',
    label: 'Milk Sales & Dispatch',
    endpointPath: '/reports/milk-sales',
    filenameBase: 'dfarm-milk-sales',
    supportsDates: true,
    permissions: ['reports:dairy_read', 'sales:read', 'dispatch:read'],
  },
  {
    id: 'feed-inventory',
    group: 'OWNER',
    label: 'Feed Inventory',
    endpointPath: '/reports/feed',
    filenameBase: 'dfarm-feed-inventory',
    supportsDates: true,
    permissions: ['reports:dairy_read', 'reports:read', 'feed:read', 'feed:manage'],
  },
  {
    id: 'staff-activity',
    group: 'OPERATIONS',
    label: 'Staff Activity',
    endpointPath: '/reports/staff-activity',
    filenameBase: 'dfarm-staff-activity',
    permissions: ['reports:dairy_read', 'audit:read', 'dairy:read_staff'],
  },
  {
    id: 'device-health',
    group: 'OPERATIONS',
    label: 'Device Health',
    endpointPath: '/reports/device-health',
    filenameBase: 'dfarm-device-health',
    permissions: ['reports:dairy_read', 'devices:read'],
  },
  {
    id: 'pending-approvals',
    group: 'OPERATIONS',
    label: 'Pending Approvals',
    endpointPath: '/reports/pending-approvals',
    filenameBase: 'dfarm-pending-approvals',
    permissions: ['reports:dairy_read', 'customers:approve', 'advances:approve', 'rate_charts:approve', 'rate_charts:manage'],
  },
  {
    id: 'rate-charts',
    group: 'OPERATIONS',
    label: 'Rate Charts',
    endpointPath: '/reports/rate-charts',
    filenameBase: 'dfarm-rate-charts',
    permissions: ['reports:dairy_read', 'rate_charts:read', 'VIEW_RATE_CHARTS', 'rates:view', 'collections:view_all'],
  },
  {
    id: 'registration-directory',
    group: 'OPERATIONS',
    label: 'Registration Directory',
    endpointPath: '/reports/registration-directory',
    filenameBase: 'dfarm-farmer-directory',
    permissions: ['reports:dairy_read', 'customers:read', 'customers:register', 'customers:approve'],
  },
  {
    id: 'audit-history',
    group: 'OPERATIONS',
    label: 'Audit History',
    endpointPath: '/reports/audit-history',
    filenameBase: 'dfarm-audit-history',
    supportsDates: true,
    permissions: ['reports:dairy_read', 'audit:read', 'dairy:read_staff'],
  },
];

const FARMER_DOC_DEFS: ReadonlyArray<{ type: FarmerDocType; label: string }> = [
  { type: 'ACCOUNT_STATEMENT', label: 'Account Statement' },
  { type: 'MILK_COLLECTION', label: 'Milk Collections' },
  { type: 'MONTHLY_BILL', label: 'Monthly Bill' },
  { type: 'PAYMENT_RECEIPT', label: 'Payment Receipts' },
  { type: 'ADVANCE_STATEMENT', label: 'Advance Statement' },
  { type: 'ADVANCE_RECOVERY', label: 'Advance Recovery' },
  { type: 'ANNUAL_BONUS', label: 'Annual Bonus' },
  { type: 'OUTSTANDING_BALANCE', label: 'Outstanding Balance' },
];

const FARMER_DOCS_PERMS: readonly string[] = [
  'reports:dairy_read',
  'customers:read',
  'billing:read',
  'ledger:read',
  'payments:read',
  'advances:read',
  'bonus:read',
];

function formatLocalDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export interface NormalizedReportPreview {
  kpis: Array<{ label: string; value: string }>;
  rowCount: number;
  rows: Array<{ title: string; subtitle: string; amount?: string }>;
  notes: string[];
}

export function normalizeReportPreviewPayload(raw: any): NormalizedReportPreview {
  if (!raw || typeof raw !== 'object') {
    return { kpis: [], rowCount: 0, rows: [], notes: [] };
  }

  const safeCurrency = (v: unknown): string => {
    const n = Number(v);
    return Number.isFinite(n) ? formatInrCurrency(n) : '₹0';
  };

  // 1. Canonical report document format (`res.document.sheets`)
  const doc = raw.document;
  if (doc && Array.isArray(doc.sheets)) {
    const firstSheet = doc.sheets[0];
    const sheetRows: any[] = Array.isArray(firstSheet?.rows) ? firstSheet.rows : [];
    const cols: Array<{ key: string; header: string; type?: string }> = Array.isArray(firstSheet?.columns)
      ? firstSheet.columns
      : [];
    const kpis: Array<{ label: string; value: string }> = Array.isArray(doc.kpis)
      ? doc.kpis.slice(0, 6).map((k: any) => ({
          label: String(k.label || ''),
          value:
            k.type === 'currency' && Number.isFinite(Number(k.value))
              ? safeCurrency(k.value)
              : String(k.value ?? '—'),
        }))
      : [];
    const previewRows = sheetRows.slice(0, 25).map((r) => {
      const vals = cols
        .slice(0, 4)
        .map((c) => {
          const v = r?.[c.key];
          if (v === null || v === undefined || v === '') return null;
          return `${c.header}: ${
            c.type === 'currency' && Number.isFinite(Number(v)) ? safeCurrency(v) : String(v)
          }`;
        })
        .filter(Boolean) as string[];
      const amountCol = cols.find((c) => c.type === 'currency' && r?.[c.key] != null);
      return {
        title: vals[0] || String(r?.fullName || r?.name || r?.title || r?.date || 'Row'),
        subtitle: vals.slice(1).join(' · '),
        amount:
          amountCol && Number.isFinite(Number(r[amountCol.key]))
            ? safeCurrency(r[amountCol.key])
            : undefined,
      };
    });
    return {
      kpis,
      rowCount: sheetRows.length,
      rows: previewRows,
      notes: Array.isArray(doc.notes) ? doc.notes.map(String) : [],
    };
  }

  // 2. Profit & Loss
  const p = raw?.data?.revenue ? raw.data : raw?.revenue ? raw : null;
  if (p?.revenue) {
    return {
      kpis: [
        { label: 'Revenue', value: safeCurrency(p.revenue.totalOperatingRevenue ?? 0) },
        { label: 'Direct Cost', value: safeCurrency(p.directCosts?.totalDirectCosts ?? 0) },
        { label: 'OpEx', value: safeCurrency(p.operatingExpenses?.totalOperatingExpenses ?? 0) },
        { label: 'Net P&L', value: safeCurrency(p.netProfitLoss ?? 0) },
      ],
      rowCount: 6,
      rows: [
        { title: 'Milk Sales Revenue', subtitle: 'Dairy & Retail', amount: safeCurrency(p.revenue.milkSalesRevenue ?? 0) },
        { title: 'Bulk Dispatch Revenue', subtitle: 'Plant Dispatch', amount: safeCurrency(p.revenue.bulkDispatchRevenue ?? 0) },
        { title: 'Feed Sales Revenue', subtitle: 'Net Sales', amount: safeCurrency(p.revenue.feedNetSalesRevenue ?? 0) },
        { title: 'Milk Procurement Cost', subtitle: 'Direct Cost', amount: safeCurrency(p.directCosts?.milkProcurementCost ?? 0) },
        { title: 'Feed COGS', subtitle: 'Direct Cost', amount: safeCurrency(p.directCosts?.feedCogs ?? 0) },
        { title: 'Operating Expenses', subtitle: 'Payroll & Overheads', amount: safeCurrency(p.operatingExpenses?.totalOperatingExpenses ?? 0) },
      ],
      notes: Array.isArray(p.incompleteReasons) ? p.incompleteReasons.map(String) : [],
    };
  }

  // 3. Daily collections
  if (Array.isArray(raw.data) && raw.summary) {
    const kpis: Array<{ label: string; value: string }> = [
      { label: 'Liters', value: `${Number(raw.summary.totalLiters || 0).toFixed(2)} L` },
      { label: 'KG', value: `${Number(raw.summary.totalKg || 0).toFixed(2)} kg` },
      { label: 'Amount', value: safeCurrency(raw.summary.totalAmount || 0) },
      { label: 'Entries', value: String(raw.summary.totalRecords ?? raw.data.length) },
    ];
    if (Number(raw.summary.averageFat || 0) > 0) {
      kpis.push({ label: 'Avg FAT', value: `${Number(raw.summary.averageFat).toFixed(2)}%` });
    }
    if (Number(raw.summary.averageSnf || 0) > 0) {
      kpis.push({ label: 'Avg SNF', value: `${Number(raw.summary.averageSnf).toFixed(2)}%` });
    }
    return {
      kpis,
      rowCount: raw.data.length,
      rows: raw.data.slice(0, 25).map((r: any) => {
        const unitLabel = r.measurementUnit === 'KG' ? 'kg' : r.measurementUnit === 'LITERS' ? 'L' : '';
        const qtyPart = r.quantity != null ? `${Number(r.quantity).toFixed(2)}${unitLabel ? ` ${unitLabel}` : ''}` : null;
        return {
          title: `${r.customerName || r.farmerName || 'Farmer'} (${r.farmerCode || '—'})`,
          subtitle: [
            r.date || '',
            r.shift || '',
            qtyPart,
            r.fatPercentage != null ? `FAT ${Number(r.fatPercentage).toFixed(1)}%` : null,
            r.snfPercentage != null ? `SNF ${Number(r.snfPercentage).toFixed(1)}%` : null,
          ]
            .filter(Boolean)
            .join(' · '),
          amount: r.totalAmount != null ? safeCurrency(r.totalAmount) : undefined,
        };
      }),
      notes: [],
    };
  }

  // 4. Generic nested arrays used by DFarm report endpoints
  const inner = raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : raw;
  const list: any[] =
    (Array.isArray(inner.farmers) && inner.farmers) ||
    (Array.isArray(inner.customers) && inner.customers) ||
    (Array.isArray(inner.activeAdvances) && inner.activeAdvances) ||
    (Array.isArray(inner.advances) && inner.advances) ||
    (Array.isArray(inner.entries) && inner.entries) ||
    (Array.isArray(inner.sales) && inner.sales) ||
    (Array.isArray(inner.records) && inner.records) ||
    (Array.isArray(inner.devices) && inner.devices) ||
    (Array.isArray(inner.staff) && inner.staff) ||
    (Array.isArray(inner.activities) && inner.activities) ||
    (Array.isArray(inner.auditLogs) && inner.auditLogs) ||
    (Array.isArray(inner.logs) && inner.logs) ||
    (Array.isArray(inner.history) && inner.history) ||
    (Array.isArray(inner.shifts) && inner.shifts) ||
    (Array.isArray(inner.byShift) && inner.byShift) ||
    (Array.isArray(inner.centers) && inner.centers) ||
    (Array.isArray(inner.byCenter) && inner.byCenter) ||
    (Array.isArray(inner.periods) && inner.periods) ||
    (Array.isArray(inner.byPeriod) && inner.byPeriod) ||
    (Array.isArray(inner.bills) && inner.bills) ||
    (Array.isArray(inner.obligations) && inner.obligations) ||
    (Array.isArray(inner.rateCharts) && inner.rateCharts) ||
    (Array.isArray(inner.charts) && inner.charts) ||
    (Array.isArray(inner.approvals) && inner.approvals) ||
    (Array.isArray(inner.pending) && inner.pending) ||
    (Array.isArray(inner.schemes) && inner.schemes) ||
    (Array.isArray(inner.rows) && inner.rows) ||
    (Array.isArray(inner.items) && inner.items) ||
    (Array.isArray(raw.data) && raw.data) ||
    (Array.isArray(raw) && raw) ||
    [];

  const kpis: Array<{ label: string; value: string }> = [
    { label: 'Rows', value: String(list.length) },
  ];
  const s = inner.summary || raw.summary || {};
  if (s.totalLiters != null && Number(s.totalLiters) > 0) {
    kpis.push({ label: 'Liters', value: `${Number(s.totalLiters).toFixed(2)} L` });
  }
  if (s.totalKg != null && Number(s.totalKg) > 0) {
    kpis.push({ label: 'KG', value: `${Number(s.totalKg).toFixed(2)} kg` });
  }
  if (s.totalAmount != null) kpis.push({ label: 'Amount', value: safeCurrency(s.totalAmount) });
  if (s.totalInflow != null) kpis.push({ label: 'Inflow', value: safeCurrency(s.totalInflow) });
  if (s.totalOutflow != null) kpis.push({ label: 'Outflow', value: safeCurrency(s.totalOutflow) });
  if (inner.totalRevenue != null || s.totalRevenue != null) {
    kpis.push({ label: 'Revenue', value: safeCurrency(inner.totalRevenue ?? s.totalRevenue) });
  }
  if (inner.totalOutstanding != null || s.totalOutstanding != null) {
    kpis.push({ label: 'Outstanding', value: safeCurrency(inner.totalOutstanding ?? s.totalOutstanding) });
  }
  if (s.totalPosted != null) kpis.push({ label: 'Posted', value: safeCurrency(s.totalPosted) });
  if (s.totalNetPayable != null) kpis.push({ label: 'Payable', value: safeCurrency(s.totalNetPayable) });

  const previewRows = list.slice(0, 25).map((r: any) => {
    const title = String(
      r?.fullName ||
        r?.customerName ||
        r?.deviceName ||
        r?.advanceNumber ||
        r?.billNumber ||
        r?.counterparty ||
        r?.centerName ||
        r?.period ||
        r?.chartName ||
        r?.financialYear ||
        r?.action ||
        r?.name ||
        r?.id ||
        'Entry'
    );
    const subParts = [
      r?.farmerCode,
      r?.status || r?.versionStatus,
      r?.shift || r?.shiftType,
      r?.milkCategory,
      r?.entryDate || r?.advanceDate || r?.saleDate || r?.businessDate || r?.date,
      r?.paymentChannel || r?.paymentMode,
      r?.description,
    ].filter(Boolean);
    const amt =
      r?.totalAmount ??
      r?.outstandingAmount ??
      r?.netPayableAmount ??
      r?.ledgerBalance ??
      r?.amount ??
      r?.totalPosted ??
      r?.principalAmount;
    const amtNum = typeof amt === 'number' ? amt : typeof amt === 'string' && amt.trim() !== '' ? Number(amt) : NaN;
    return {
      title,
      subtitle: subParts.join(' · '),
      amount: Number.isFinite(amtNum) ? safeCurrency(amtNum) : undefined,
    };
  });

  return {
    kpis,
    rowCount: list.length,
    rows: previewRows,
    notes: [],
  };
}

export interface ReportsHubViewProps {
  session: StaffModuleSession;
  gates: StaffModuleQueryGates;
}

export const ReportsHubView: React.FC<ReportsHubViewProps> = ({ session, gates }) => {
  const { locale, t } = useCustomerTranslation();
  const { isOffline } = useBusinessOnlineStatus();
  const perms = session?.permissions;

  const today = useMemo(() => new Date(), []);
  const todayIso = useMemo(() => formatLocalDate(today), [today]);
  const monthStartIso = useMemo(() => `${todayIso.slice(0, 7)}-01`, [todayIso]);

  const [group, setGroup] = useState<ReportGroup>('OWNER');
  const [selectedReportId, setSelectedReportId] = useState<string>('daily-collection');
  const [selectedDocType, setSelectedDocType] = useState<FarmerDocType>('ACCOUNT_STATEMENT');
  const [fromDate, setFromDate] = useState(monthStartIso);
  const [toDate, setToDate] = useState(todayIso);
  const [shiftFilter, setShiftFilter] = useState<'ALL' | 'MORNING' | 'EVENING'>('ALL');
  const [granularity, setGranularity] = useState<'daily' | 'monthly' | 'yearly'>('daily');
  const [farmerSearch, setFarmerSearch] = useState('');
  const [selectedFarmerId, setSelectedFarmerId] = useState('');

  const [exportBusyKey, setExportBusyKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const scopedCenterId = gates.dataScope.isOrganizationWide
    ? undefined
    : gates.dataScope.verifiedCenterId || undefined;

  const visibleReports = useMemo(
    () =>
      HUB_REPORTS.filter((rep) => {
        if (rep.requireOrgWide && !gates.dataScope.isOrganizationWide) return false;
        return hasEffectivePermission(perms, rep.permissions);
      }),
    [perms, gates.dataScope.isOrganizationWide]
  );

  const groupReports = useMemo(
    () => visibleReports.filter((r) => r.group === group),
    [visibleReports, group]
  );

  const canAccessFarmerDocs = useMemo(
    () => hasEffectivePermission(perms, FARMER_DOCS_PERMS),
    [perms]
  );

  const activeReport =
    group === 'FARMER_DOCS'
      ? null
      : groupReports.find((r) => r.id === selectedReportId) || groupReports[0] || null;

  const customersQuery = useQuery({
    queryKey: ['reports-hub-customers', session?.dairyId, scopedCenterId || 'ORG'],
    enabled: Boolean(
      session?.token &&
        !isOffline &&
        group === 'FARMER_DOCS' &&
        canAccessFarmerDocs &&
        gates.dataScope.isValid
    ),
    staleTime: 60_000,
    queryFn: async () => {
      const res = await apiClient.get<any>('/customers', {
        params: scopedCenterId ? { centerId: scopedCenterId } : undefined,
      });
      const rows = Array.isArray(res.data?.data) ? res.data.data : Array.isArray(res.data) ? res.data : [];
      return rows.map((c: any) => ({
        id: String(c.id),
        fullName: String(c.fullName || c.full_name || 'Farmer'),
        farmerCode: String(c.farmerCode || c.farmer_code || ''),
      }));
    },
  });

  const filteredFarmers = useMemo(() => {
    const all = customersQuery.data || [];
    const q = farmerSearch.trim().toLowerCase();
    if (!q) return all.slice(0, 20);
    return all
      .filter(
        (c: { id: string; fullName: string; farmerCode: string }) =>
          c.fullName.toLowerCase().includes(q) || c.farmerCode.toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [customersQuery.data, farmerSearch]);

  const effectiveFarmerId = selectedFarmerId || filteredFarmers[0]?.id || '';

  const reportPreviewQuery = useQuery({
    queryKey: [
      'reports-hub-preview',
      session?.dairyId,
      group,
      activeReport?.id || selectedDocType,
      scopedCenterId || 'ORG',
      fromDate,
      toDate,
      shiftFilter,
      granularity,
      effectiveFarmerId,
      locale,
    ],
    enabled: Boolean(
      session?.token &&
        !isOffline &&
        gates.dataScope.isValid &&
        (group === 'FARMER_DOCS'
          ? canAccessFarmerDocs && Boolean(effectiveFarmerId)
          : Boolean(activeReport))
    ),
    staleTime: 30_000,
    queryFn: async () => {
      if (group === 'FARMER_DOCS') {
        const res = await apiClient.get<any>(
          `/reports/farmer-documents/${encodeURIComponent(selectedDocType)}`,
          {
            params: {
              customerId: effectiveFarmerId,
              fromDate,
              toDate,
              locale,
            },
          }
        );
        return res.data;
      }
      if (!activeReport) return null;
      const params: Record<string, string> = { locale };
      if (activeReport.supportsDates) {
        if (fromDate) params.fromDate = fromDate;
        if (toDate) params.toDate = toDate;
      }
      if (scopedCenterId && !activeReport.requireOrgWide) {
        params.centerId = scopedCenterId;
      }
      if (activeReport.supportsShift && shiftFilter !== 'ALL') {
        params.shift = shiftFilter;
      }
      if (activeReport.supportsGranularity) {
        params.granularity = granularity;
      }
      const res = await apiClient.get<any>(activeReport.endpointPath, { params });
      return res.data;
    },
  });

  const preview = useMemo(
    () => normalizeReportPreviewPayload(reportPreviewQuery.data),
    [reportPreviewQuery.data]
  );

  const applyDatePreset = (preset: 'TODAY' | '7D' | 'MONTH') => {
    const end = new Date();
    const endStr = formatLocalDate(end);
    if (preset === 'TODAY') {
      setFromDate(endStr);
      setToDate(endStr);
    } else if (preset === '7D') {
      const start = new Date(end);
      start.setDate(start.getDate() - 6);
      setFromDate(formatLocalDate(start));
      setToDate(endStr);
    } else {
      setFromDate(`${endStr.slice(0, 7)}-01`);
      setToDate(endStr);
    }
  };

  const handleExport = async (format: ExportFileFormat, mode: 'download' | 'print' = 'download') => {
    setErrorMsg(null);
    setStatusMsg(null);
    const key = `${group === 'FARMER_DOCS' ? selectedDocType : activeReport?.id}-${format}-${mode}`;
    setExportBusyKey(key);
    try {
      if (group === 'FARMER_DOCS') {
        if (!effectiveFarmerId) throw new Error('Select a farmer first.');
        const res = await exportFarmerStatementFile(selectedDocType, format, {
          customerId: effectiveFarmerId,
          fromDate,
          toDate,
          mode,
          locale,
        });
        setStatusMsg(res.message);
      } else if (activeReport) {
        const res = await downloadAuthenticatedReportFile(activeReport.endpointPath, {
          format,
          mode,
          locale,
          filenameBase: `${activeReport.filenameBase}-${locale}-${toDate}`,
          params: {
            ...(activeReport.supportsDates ? { fromDate, toDate } : {}),
            ...(activeReport.supportsShift && shiftFilter !== 'ALL' ? { shift: shiftFilter } : {}),
            ...(activeReport.supportsGranularity ? { granularity } : {}),
            ...(scopedCenterId && !activeReport.requireOrgWide ? { centerId: scopedCenterId } : {}),
          },
        });
        setStatusMsg(res.message);
      }
    } catch (err: any) {
      setErrorMsg(extractApiErrorMessage(err, t('modShellErrorTitle')));
    } finally {
      setExportBusyKey(null);
    }
  };

  return (
    <ClayCard variant="raised" style={styles.card}>
      <View style={styles.rowBetween}>
        <Text style={styles.sectionTitle}>Reports Hub</Text>
        <ClayBadge
          label={
            gates.dataScope.isOrganizationWide
              ? t('modShellScopeOrgWide')
              : t('modShellScopeCenterBound')
          }
          variant={gates.dataScope.isOrganizationWide ? 'forest' : 'sage'}
        />
      </View>
      <Text style={styles.mutedBody}>
        Full Dairy Admin Reports Hub: browse, preview, export (PDF/Excel/CSV), and print authorized reports &amp; farmer statements.
      </Text>

      {/* Group Tabs */}
      <View style={styles.chipRow}>
        {(
          [
            { id: 'OWNER', label: `Owner (${visibleReports.filter((r) => r.group === 'OWNER').length})` },
            { id: 'OPERATIONS', label: `Operations (${visibleReports.filter((r) => r.group === 'OPERATIONS').length})` },
            ...(canAccessFarmerDocs ? [{ id: 'FARMER_DOCS' as const, label: 'Farmer Docs (8)' }] : []),
          ] as Array<{ id: ReportGroup; label: string }>
        ).map((tab) => (
          <Pressable
            key={tab.id}
            onPress={() => {
              setGroup(tab.id);
              if (tab.id !== 'FARMER_DOCS') {
                const first = visibleReports.find((r) => r.group === tab.id);
                if (first) setSelectedReportId(first.id);
              }
            }}
            style={[styles.pill, group === tab.id && styles.pillActive]}
          >
            <Text style={[styles.pillText, group === tab.id && styles.pillTextActive]}>
              {tab.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* Report Selector Pills */}
      {group === 'FARMER_DOCS' ? (
        <View style={{ gap: 8 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
            {FARMER_DOC_DEFS.map((doc) => (
              <Pressable
                key={doc.type}
                onPress={() => setSelectedDocType(doc.type)}
                style={[styles.pill, selectedDocType === doc.type && styles.pillActive]}
              >
                <Text style={[styles.pillText, selectedDocType === doc.type && styles.pillTextActive]}>
                  {doc.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          <ClayInput
            label="Search Farmer (Name or Code)"
            value={farmerSearch}
            onChangeText={setFarmerSearch}
            placeholder="Type name or farmer code..."
          />
          {customersQuery.isLoading ? (
            <Text style={styles.mutedBody}>Loading farmers...</Text>
          ) : filteredFarmers.length === 0 ? (
            <Text style={styles.mutedBody}>No farmers found for this scope.</Text>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
              {filteredFarmers.map((f: { id: string; fullName: string; farmerCode: string }) => {
                const active = effectiveFarmerId === f.id;
                return (
                  <Pressable
                    key={f.id}
                    onPress={() => setSelectedFarmerId(f.id)}
                    style={[styles.pill, active && styles.pillActive]}
                  >
                    <Text style={[styles.pillText, active && styles.pillTextActive]}>
                      {f.farmerCode ? `${f.farmerCode} · ` : ''}{f.fullName}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
        </View>
      ) : groupReports.length === 0 ? (
        <Text style={styles.mutedBody}>{t('modShellPermissionRestrictedDesc')}</Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
          {groupReports.map((rep) => (
            <Pressable
              key={rep.id}
              onPress={() => setSelectedReportId(rep.id)}
              style={[styles.pill, activeReport?.id === rep.id && styles.pillActive]}
            >
              <Text style={[styles.pillText, activeReport?.id === rep.id && styles.pillTextActive]}>
                {rep.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}

      {/* Filters */}
      {(group === 'FARMER_DOCS' || activeReport?.supportsDates) ? (
        <View style={{ gap: 8 }}>
          <View style={styles.chipRow}>
            {(['TODAY', '7D', 'MONTH'] as const).map((preset) => (
              <Pressable key={preset} onPress={() => applyDatePreset(preset)} style={styles.presetPill}>
                <Text style={styles.presetText}>
                  {preset === 'TODAY' ? 'Today' : preset === '7D' ? 'Last 7 Days' : 'This Month'}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.fieldRow}>
            <View style={styles.fieldHalf}>
              <ClayInput label="From (YYYY-MM-DD)" value={fromDate} onChangeText={setFromDate} />
            </View>
            <View style={styles.fieldHalf}>
              <ClayInput label="To (YYYY-MM-DD)" value={toDate} onChangeText={setToDate} />
            </View>
          </View>
        </View>
      ) : null}

      {activeReport?.supportsShift ? (
        <View style={styles.chipRow}>
          {(['ALL', 'MORNING', 'EVENING'] as const).map((sh) => (
            <Pressable
              key={sh}
              onPress={() => setShiftFilter(sh)}
              style={[styles.pill, shiftFilter === sh && styles.pillActive]}
            >
              <Text style={[styles.pillText, shiftFilter === sh && styles.pillTextActive]}>{sh}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {activeReport?.supportsGranularity ? (
        <View style={styles.chipRow}>
          {(['daily', 'monthly', 'yearly'] as const).map((g) => (
            <Pressable
              key={g}
              onPress={() => setGranularity(g)}
              style={[styles.pill, granularity === g && styles.pillActive]}
            >
              <Text style={[styles.pillText, granularity === g && styles.pillTextActive]}>
                {g.toUpperCase()}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {/* Export Actions */}
      <View style={styles.chipRow}>
        <ClayButton
          title={t('repExportPdfBtn')}
          size="sm"
          variant="primary"
          disabled={isOffline || exportBusyKey !== null || (group === 'FARMER_DOCS' && !effectiveFarmerId)}
          onPress={() => handleExport('pdf', 'download')}
        />
        <ClayButton
          title={t('repExportExcelBtn')}
          size="sm"
          variant="outline"
          disabled={isOffline || exportBusyKey !== null || (group === 'FARMER_DOCS' && !effectiveFarmerId)}
          onPress={() => handleExport('xlsx', 'download')}
        />
        <ClayButton
          title={t('repExportCsvBtn')}
          size="sm"
          variant="outline"
          disabled={isOffline || exportBusyKey !== null || (group === 'FARMER_DOCS' && !effectiveFarmerId)}
          onPress={() => handleExport('csv', 'download')}
        />
        <ClayButton
          title={t('repPrintBtn')}
          size="sm"
          variant="secondary"
          disabled={isOffline || exportBusyKey !== null || (group === 'FARMER_DOCS' && !effectiveFarmerId)}
          onPress={() => handleExport('pdf', 'print')}
        />
        <ClayButton
          title="Refresh"
          size="sm"
          variant="outline"
          disabled={isOffline || reportPreviewQuery.isFetching}
          onPress={() => reportPreviewQuery.refetch()}
        />
      </View>

      {statusMsg ? <Text style={styles.statusOk}>{statusMsg}</Text> : null}
      {errorMsg ? <Text style={styles.statusErr}>{errorMsg}</Text> : null}

      {/* Live Preview */}
      <View style={styles.previewBox}>
        {isOffline ? (
          <Text style={styles.mutedBody}>Connect to the internet to load live report previews and exports.</Text>
        ) : reportPreviewQuery.isLoading ? (
          <Text style={styles.mutedBody}>{t('modShellLoadingData')}</Text>
        ) : reportPreviewQuery.isError ? (
          <Text style={styles.statusErr}>
            {extractApiErrorMessage(reportPreviewQuery.error, t('modShellErrorTitle'))}
          </Text>
        ) : (
          <View style={{ gap: 8 }}>
            {preview.kpis.length > 0 ? (
              <View style={styles.kpiGrid}>
                {preview.kpis.map((k, idx) => (
                  <View key={idx} style={styles.kpiChip}>
                    <Text style={styles.kpiLabel}>{k.label}</Text>
                    <Text style={styles.kpiValue}>{k.value}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            {preview.notes.map((n, i) => (
              <Text key={i} style={styles.mutedBody}>• {n}</Text>
            ))}
            {preview.rows.length === 0 ? (
              <Text style={styles.mutedBody}>No records found for selected filters.</Text>
            ) : (
              <View style={{ gap: 6 }}>
                <Text style={styles.kpiLabel}>
                  Showing {preview.rows.length} of {preview.rowCount} row(s)
                </Text>
                {preview.rows.map((r, i) => (
                  <View key={i} style={styles.previewRow}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.rowTitle}>{r.title}</Text>
                      {r.subtitle ? <Text style={styles.mutedBody}>{r.subtitle}</Text> : null}
                    </View>
                    {r.amount ? <Text style={styles.rowAmt}>{r.amount}</Text> : null}
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </View>
    </ClayCard>
  );
};

const styles = StyleSheet.create({
  card: { padding: 14, gap: 10, backgroundColor: DFARM_COLORS.paper },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  sectionTitle: { ...DFARM_TYPOGRAPHY.h3, fontSize: 15, fontWeight: '800', color: DFARM_COLORS.ink },
  mutedBody: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.muted, lineHeight: 17 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  hScroll: { flexDirection: 'row', gap: 6, paddingVertical: 2 },
  pill: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.ivory,
  },
  pillActive: {
    backgroundColor: DFARM_COLORS.forest,
    borderColor: DFARM_COLORS.forest,
  },
  pillText: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '700', color: DFARM_COLORS.ink },
  pillTextActive: { color: '#FFFFFF' },
  presetPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: DFARM_RADIUS.sm,
    backgroundColor: DFARM_COLORS.sageSoft,
  },
  presetText: { ...DFARM_TYPOGRAPHY.bodySm, fontSize: 11, fontWeight: '700', color: DFARM_COLORS.forest },
  fieldRow: { flexDirection: 'row', gap: 8 },
  fieldHalf: { flex: 1 },
  statusOk: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.forest, fontWeight: '700' },
  statusErr: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.error, fontWeight: '700' },
  previewBox: {
    backgroundColor: DFARM_COLORS.paperMuted,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    borderRadius: DFARM_RADIUS.md,
    padding: 10,
    gap: 8,
  },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiChip: {
    minWidth: 110,
    flex: 1,
    backgroundColor: DFARM_COLORS.paper,
    borderRadius: DFARM_RADIUS.sm,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    padding: 8,
  },
  kpiLabel: { ...DFARM_TYPOGRAPHY.bodySm, fontSize: 11, color: DFARM_COLORS.muted, fontWeight: '600' },
  kpiValue: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '800', color: DFARM_COLORS.ink },
  previewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: DFARM_COLORS.rowDivider,
  },
  rowTitle: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '700', color: DFARM_COLORS.ink },
  rowAmt: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '800', color: DFARM_COLORS.forest },
});
