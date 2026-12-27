import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '../../services/api-client';
import { useAuth } from '../auth/useAuth';
import { resolveStaffDataScope, type StaffDataScope } from '../auth/unified/dataScope';
import {
  canAccessDashboardMetrics,
  canAccessStaffModule,
  canReadActiveSession,
  canReadAdvancesReport,
  canReadBonusSummary,
  canReadBulkDispatchSummary,
  canReadCashBankBook,
  canReadCollectionTransactions,
  canReadCollectionsReport,
  canReadCustomerDirectory,
  canReadFeedFinancialSummary,
  canReadFeedProducts,
  canReadOrgShiftSessionsList,
  canReadPaymentBatches,
  canReadPendingCustomers,
  canReadProfitLossReport,
  canReadRateCharts,
  canReadRetailSalesSummary,
  canReadStaffBills,
  canRecordMilkIntake,
  ORG_WIDE_RESTRICTED_REPORTS,
  hasEffectivePermission,
  type StaffModuleId,
} from '../auth/unified/permissions';
import { canAccessRouteGroup } from '../auth/unified/routeGuard';
import { formatLocalizedMilkQuantity } from '../i18n/formatters';
import {
  type CustomerLocale,
  useCustomerLanguageStore,
} from '../i18n/useCustomerLanguage';
import {
  formatInrCurrency,
  parseDashboardMetricsPayload,
  resolveQuantityUnitConsistency,
  toFiniteNumber,
  type QuantityUnitConsistency,
  type StaffDashboardMetrics,
} from './useStaffDashboard';
import {
  parseActiveSessionPayload,
  parseAdvancesReportPayload,
  parseCashBankBookPayload,
  parseFeedFinancialSummaryPayload,
  parsePaymentBatchesPayload,
  parsePendingCustomersPayload,
  type ActiveSessionOverview,
  type AdvancesReportOverview,
  type CashBankBookOverview,
  type FeedFinancialOverview,
  type PaymentBatchesOverview,
  type PendingCustomersOverview,
} from './useRoleHomeData';

export interface CollectionTransactionReadItem {
  id: string;
  farmerCode: string;
  customerName: string;
  milkCategory: string;
  shiftType: string;
  fat: number | null;
  snf: number | null;
  clrDensity?: number | null;
  quantity: number | null;
  measurementUnit: 'KG' | 'LITERS' | null;
  axesMode?: string | null;
  rateChartVersion?: number | null;
  totalAmount: number;
  collectedAt: string | null;
}

export interface CustomerDirectoryReadItem {
  id: string;
  farmerCode: string;
  fullName: string;
  maskedPhone: string | null;
  status: string;
  centerId: string | null;
  centerName: string | null;
}

export interface StaffBillReadItem {
  id: string;
  billNumber: string;
  customerCode: string | null;
  customerName: string | null;
  cycleName: string;
  billStatus: string;
  paymentStatus: string;
  netPayableAmount: number;
  remainingPayable: number;
}

export interface PaymentBatchReadItem {
  id: string;
  batchNumber: string;
  status: string;
  totalAmount: number;
  payoutCount: number;
  createdAt: string | null;
}

export interface PaymentBatchesReadSummary {
  overview: PaymentBatchesOverview;
  items: PaymentBatchReadItem[];
}

export interface AdvanceRecordReadItem {
  id: string;
  customerName: string;
  farmerCode: string | null;
  status: string;
  amount: number;
  remainingAmount: number;
  requestedAt: string | null;
}

export interface BonusPeriodReadItem {
  id: string;
  name: string;
  financialYear: string;
  status: string;
  totalAllocatedAmount: number;
}

export interface BonusSummaryReadData {
  totalPeriodsCount: number;
  totalAllocatedAmount: number;
  postedAmount: number;
  approvedSchemesCount: number;
}

export interface FeedInventorySkuItem {
  id: string;
  name: string;
  code: string | null;
  categoryName: string | null;
  currentStock: number;
  minimumStockLevel: number;
  baseUnit: string;
  unitPrice: number;
  isLowStock: boolean;
}

export interface FeedInventoryReadData {
  totalProducts: number;
  lowStockCount: number;
  items: FeedInventorySkuItem[];
}

export interface RetailSalesSummaryReadData {
  totalSalesCount: number;
  totalRevenue: number;
  unitConsistency: QuantityUnitConsistency;
  quantityUnitSuffix: 'kg' | 'L' | null;
  isQuantityAggregateSafe: boolean;
  totalQuantity: number | null;
}

export interface BulkDispatchSummaryReadData {
  dispatchCount: number;
  totalInvoiceAmount: number;
  settledAmount: number;
  unitConsistency: QuantityUnitConsistency;
  quantityUnitSuffix: 'kg' | 'L' | null;
  isQuantityAggregateSafe: boolean;
  totalQuantity: number | null;
}

export interface RateChartReadItem {
  chartId: string;
  versionId?: string | null;
  name: string;
  milkCategory: string;
  pricingType: string;
  axesMode?: string;
  status?: string;
  lifecycleStatus?: string;
  isApproved?: boolean;
  centerId: string | null;
  centerName?: string | null;
  centerScope: 'ORGANIZATION_WIDE' | 'CENTER_SPECIFIC';
  versionNumber: number | null;
  versionStatus: string;
  baseRate: number | null;
  baseFat?: number | null;
  baseSnf?: number | null;
  baseDegree?: number | null;
  fatFactor?: number | null;
  snfFactor?: number | null;
  degreeFactor?: number | null;
  effectiveFrom: string | null;
  effectiveTo?: string | null;
  notes?: string | null;
  submittedBy?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  publishedAt?: string | null;
  isActive: boolean;
}

export interface FaceReadinessReadData {
  ready: boolean;
  provider: string;
  modelName: string | null;
}

export interface ProfitLossReadSummary {
  totalIncome: number;
  totalExpenses: number;
  netSurplus: number;
}

export interface CollectionsReportReadSummary {
  entryCount: number;
  totalAmount: number;
  unitConsistency: QuantityUnitConsistency;
  quantityUnitSuffix: 'kg' | 'L' | null;
  isQuantityAggregateSafe: boolean;
  totalQuantity: number | null;
  totalKg?: number;
  totalLiters?: number;
  unknownUnitCount?: number;
}

export interface RestrictedReportCardState {
  id: 'milk-sales' | 'farmer-outstanding' | 'staff-activity' | 'device-health';
  endpoint: string;
  permitted: boolean;
  scopeAllowed: boolean;
  blockedByCenterScope: boolean;
}

export interface StaffModuleQueryGates {
  isAuthorizedStaff: boolean;
  moduleAllowed: boolean;
  dataScope: StaffDataScope;
  canQueryActiveSession: boolean;
  canQueryRecentTransactions: boolean;
  canQueryCustomerDirectory: boolean;
  canQueryPendingCustomers: boolean;
  canQueryBills: boolean;
  canQueryPaymentBatches: boolean;
  canQueryAdvancesReport: boolean;
  canQueryAdvancesList: boolean;
  canQueryCashBankBook: boolean;
  canQueryBonusPeriods: boolean;
  canQueryBonusSummary: boolean;
  canQueryFeedProducts: boolean;
  canQueryFeedFinancialSummary: boolean;
  canQueryRetailSummary: boolean;
  canQueryBulkDispatchSummary: boolean;
  canQueryRateCharts: boolean;
  canQueryFaceReadiness: boolean;
  canQueryDashboardMetrics: boolean;
  canQueryCollectionsReport: boolean;
  canQueryProfitLossReport: boolean;
  canQueryOrgShiftSessions: boolean;
  restrictedReports: RestrictedReportCardState[];
}

export type StaffModuleSession = ReturnType<typeof useAuth>['session'];

export function resolveStaffModuleQueryGates(params: {
  moduleId: StaffModuleId;
  session: StaffModuleSession;
  enabled?: boolean;
}): StaffModuleQueryGates {
  const { moduleId, session, enabled = true } = params;
  const dataScope = resolveStaffDataScope(session);
  const perms = session?.permissions;
  const isStaff = canAccessRouteGroup(session, '(staff)');
  const moduleAllowed =
    enabled &&
    Boolean(session?.token) &&
    isStaff &&
    canAccessStaffModule(perms, moduleId) &&
    dataScope.isValid;
  const orgAllowed = moduleAllowed && dataScope.isOrganizationWide;
  const centerOrOrgAllowed =
    moduleAllowed && (dataScope.isOrganizationWide || Boolean(dataScope.verifiedCenterId));

  const restrictedReports: RestrictedReportCardState[] = ORG_WIDE_RESTRICTED_REPORTS.map((r) => {
    const permitted = hasEffectivePermission(perms, r.requiredPermissions);
    const scopeAllowed = dataScope.isValid && dataScope.isOrganizationWide;
    return {
      id: r.id,
      endpoint: r.endpoint,
      permitted,
      scopeAllowed,
      blockedByCenterScope: !dataScope.isOrganizationWide,
    };
  });

  return {
    isAuthorizedStaff: isStaff,
    moduleAllowed,
    dataScope,
    canQueryActiveSession:
      (moduleId === 'milk-collection' || moduleId === 'settings') &&
      centerOrOrgAllowed &&
      canReadActiveSession(perms),
    canQueryRecentTransactions:
      moduleId === 'milk-collection' &&
      centerOrOrgAllowed &&
      canReadCollectionTransactions(perms),
    canQueryCustomerDirectory:
      moduleId === 'farmers' && centerOrOrgAllowed && canReadCustomerDirectory(perms),
    canQueryPendingCustomers:
      moduleId === 'farmers' && orgAllowed && canReadPendingCustomers(perms),
    canQueryBills: moduleId === 'billing-payments' && orgAllowed && canReadStaffBills(perms),
    canQueryPaymentBatches:
      moduleId === 'billing-payments' && orgAllowed && canReadPaymentBatches(perms),
    canQueryAdvancesReport:
      moduleId === 'advances' && orgAllowed && canReadAdvancesReport(perms),
    canQueryAdvancesList:
      moduleId === 'advances' && orgAllowed && canReadAdvancesReport(perms),
    canQueryCashBankBook: moduleId === 'ledger' && orgAllowed && canReadCashBankBook(perms),
    canQueryBonusPeriods:
      moduleId === 'bonus-incentives' && orgAllowed && canReadBonusSummary(perms),
    canQueryBonusSummary:
      moduleId === 'bonus-incentives' && orgAllowed && canReadBonusSummary(perms),
    canQueryFeedProducts:
      moduleId === 'stock-inventory' && centerOrOrgAllowed && canReadFeedProducts(perms),
    canQueryFeedFinancialSummary:
      moduleId === 'stock-inventory' && orgAllowed && canReadFeedFinancialSummary(perms),
    canQueryRetailSummary:
      moduleId === 'retail-dispatch' && orgAllowed && canReadRetailSalesSummary(perms),
    canQueryBulkDispatchSummary:
      moduleId === 'retail-dispatch' && orgAllowed && canReadBulkDispatchSummary(perms),
    canQueryRateCharts:
      (moduleId === 'rate-charts' && centerOrOrgAllowed && canReadRateCharts(perms)) ||
      (moduleId === 'milk-collection' &&
        centerOrOrgAllowed &&
        (canReadRateCharts(perms) || canRecordMilkIntake(perms))),
    canQueryFaceReadiness: moduleId === 'biometrics-rfid' && centerOrOrgAllowed,
    canQueryDashboardMetrics:
      moduleId === 'reports' && orgAllowed && canAccessDashboardMetrics(perms),
    canQueryCollectionsReport:
      moduleId === 'reports' && orgAllowed && canReadCollectionsReport(perms),
    canQueryProfitLossReport:
      moduleId === 'reports' && orgAllowed && canReadProfitLossReport(perms),
    canQueryOrgShiftSessions:
      moduleId === 'milk-collection' && orgAllowed && canReadOrgShiftSessionsList(perms),
    restrictedReports,
  };
}

function normalizeRowUnit(raw: unknown): 'KG' | 'LITERS' | null {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'KG' || s === 'KILOGRAM' || s === 'KILOGRAMS') return 'KG';
  if (s === 'L' || s === 'LITER' || s === 'LITERS' || s === 'LITRE' || s === 'LITRES') {
    return 'LITERS';
  }
  return null;
}

export function parseCollectionTransactionsPayload(raw: any): CollectionTransactionReadItem[] {
  const rows = Array.isArray(raw?.data) ? raw.data : Array.isArray(raw) ? raw : [];
  return rows.map((row: any, idx: number) => ({
    id: String(row?.id || `txn-${idx}`),
    farmerCode: String(row?.farmerCode || row?.farmer_code || '—'),
    customerName: String(row?.customerName || row?.customer_name || row?.full_name || 'Farmer'),
    milkCategory: String(row?.milkCategory || row?.milk_category || 'COW').toUpperCase(),
    shiftType: String(row?.shiftType || row?.shift_type || 'MORNING').toUpperCase(),
    fat:
      row?.fatPercentage != null || row?.fat_percentage != null
        ? toFiniteNumber(row?.fatPercentage ?? row?.fat_percentage)
        : null,
    snf:
      row?.snfPercentage != null || row?.snf_percentage != null
        ? toFiniteNumber(row?.snfPercentage ?? row?.snf_percentage)
        : null,
    clrDensity:
      row?.clrDensity != null || row?.clr_density != null || row?.degreeValue != null
        ? toFiniteNumber(row?.clrDensity ?? row?.clr_density ?? row?.degreeValue)
        : null,
    quantity:
      row?.netWeight != null || row?.net_weight != null || row?.quantity != null
        ? toFiniteNumber(row?.netWeight ?? row?.net_weight ?? row?.quantity)
        : null,
    measurementUnit: normalizeRowUnit(row?.measurementUnit || row?.measurement_unit),
    axesMode: row?.axesMode || row?.axes_mode ? String(row?.axesMode || row?.axes_mode).toUpperCase() : null,
    rateChartVersion:
      row?.rateChartVersion != null || row?.rate_chart_version != null
        ? toFiniteNumber(row?.rateChartVersion ?? row?.rate_chart_version)
        : null,
    totalAmount: toFiniteNumber(row?.totalAmount ?? row?.total_amount, 0),
    collectedAt: row?.collectedAt
      ? String(row.collectedAt)
      : row?.createdAt
      ? String(row.createdAt)
      : null,
  }));
}

export function maskPhoneNumberSafe(raw: unknown): string | null {
  const digits = String(raw || '').replace(/[^\d+*]/g, '');
  if (!digits) return null;
  if (digits.includes('*')) return digits;
  if (digits.length <= 4) return '****';
  return `******${digits.slice(-4)}`;
}

export function parseCustomerDirectoryPayload(raw: any): CustomerDirectoryReadItem[] {
  const rows = Array.isArray(raw?.data)
    ? raw.data
    : Array.isArray(raw?.customers)
    ? raw.customers
    : [];
  return rows.map((row: any, idx: number) => ({
    id: String(row?.id || `cust-${idx}`),
    farmerCode: String(row?.farmerCode || row?.farmer_code || '—'),
    fullName: String(row?.fullName || row?.full_name || 'Farmer'),
    maskedPhone: maskPhoneNumberSafe(
      row?.maskedPhone ??
        row?.phoneNumber ??
        row?.mobile_number ??
        row?.normalized_mobile_number
    ),
    status: String(row?.status || row?.accountStatus || 'APPROVED').toUpperCase(),
    centerId:
      row?.centerId
        ? String(row.centerId)
        : row?.primaryCenterId
        ? String(row.primaryCenterId)
        : null,
    centerName:
      row?.centerName
        ? String(row.centerName)
        : row?.primaryCenterName
        ? String(row.primaryCenterName)
        : null,
  }));
}

export function parseStaffBillsPayload(raw: any): StaffBillReadItem[] {
  const rows = Array.isArray(raw?.data) ? raw.data : [];
  return rows.map((b: any, idx: number) => ({
    id: String(b?.id || `bill-${idx}`),
    billNumber: String(b?.billNumber || b?.bill_number || `BILL-${idx + 1}`),
    customerCode: b?.customerCode ? String(b.customerCode) : null,
    customerName: b?.customerName ? String(b.customerName) : null,
    cycleName: String(b?.cycleName || b?.periodName || 'Settlement Cycle'),
    billStatus: String(b?.billStatus || b?.status || 'GENERATED').toUpperCase(),
    paymentStatus: String(b?.paymentStatus || 'UNPAID').toUpperCase(),
    netPayableAmount: toFiniteNumber(b?.netPayableAmount ?? b?.net_payable_amount, 0),
    remainingPayable: toFiniteNumber(b?.remainingPayable ?? b?.remaining_payable, 0),
  }));
}

export function parsePaymentBatchesModulePayload(raw: any): PaymentBatchesReadSummary {
  const overview = parsePaymentBatchesPayload(raw);
  const rows = Array.isArray(raw?.data)
    ? raw.data
    : Array.isArray(raw?.batches)
    ? raw.batches
    : [];
  const items: PaymentBatchReadItem[] = rows.map((b: any, idx: number) => ({
    id: String(b?.id || `batch-${idx}`),
    batchNumber: String(b?.batchNumber || b?.batch_number || `BATCH-${idx + 1}`),
    status: String(b?.status || 'PENDING_APPROVAL').toUpperCase(),
    totalAmount: toFiniteNumber(b?.totalAmount ?? b?.total_amount, 0),
    payoutCount: toFiniteNumber(b?.payoutCount ?? b?.payout_count ?? b?.itemCount, 0),
    createdAt: b?.createdAt ? String(b.createdAt) : b?.created_at ? String(b.created_at) : null,
  }));
  return { overview, items };
}

export function parseAdvancesListPayload(raw: any): AdvanceRecordReadItem[] {
  const rows = Array.isArray(raw?.data) ? raw.data : [];
  return rows.map((a: any, idx: number) => ({
    id: String(a?.id || `adv-${idx}`),
    customerName: String(a?.customerName || a?.customer_name || a?.fullName || 'Farmer'),
    farmerCode:
      a?.farmerCode || a?.farmer_code ? String(a?.farmerCode || a?.farmer_code) : null,
    status: String(a?.status || 'PENDING').toUpperCase(),
    amount: toFiniteNumber(a?.amount ?? a?.principalAmount, 0),
    remainingAmount: toFiniteNumber(
      a?.remainingAmount ?? a?.outstandingBalance ?? a?.amount,
      0
    ),
    requestedAt: a?.requestedAt
      ? String(a.requestedAt)
      : a?.createdAt
      ? String(a.createdAt)
      : null,
  }));
}

export function parseBonusPeriodsPayload(raw: any): BonusPeriodReadItem[] {
  const rows = Array.isArray(raw?.data) ? raw.data : [];
  return rows.map((p: any, idx: number) => ({
    id: String(p?.id || `bp-${idx}`),
    name: String(p?.name || p?.periodName || 'Bonus Period'),
    financialYear: String(p?.financialYear || p?.financial_year || '—'),
    status: String(p?.status || 'OPEN').toUpperCase(),
    totalAllocatedAmount: toFiniteNumber(
      p?.totalAllocatedAmount ?? p?.total_allocated_amount,
      0
    ),
  }));
}

export function parseBonusSummaryPayload(raw: any): BonusSummaryReadData {
  const d = raw?.data ?? raw ?? {};
  return {
    totalPeriodsCount: toFiniteNumber(d?.totalPeriodsCount ?? d?.periodsCount, 0),
    totalAllocatedAmount: toFiniteNumber(d?.totalAllocatedAmount ?? d?.totalBonusAmount, 0),
    postedAmount: toFiniteNumber(d?.postedAmount ?? d?.creditedAmount, 0),
    approvedSchemesCount: toFiniteNumber(d?.approvedSchemesCount ?? d?.schemesCount, 0),
  };
}

/**
 * Parses `/api/v1/feed/products` while strictly preserving each SKU's own `baseUnit`
 * (`KG`, `BAG`, `LITER`, `PCS`, etc.). Never adds quantities across heterogeneous SKUs.
 */
export function parseFeedInventoryListPayload(raw: any): FeedInventoryReadData {
  const rows = Array.isArray(raw?.data)
    ? raw.data
    : Array.isArray(raw?.products)
    ? raw.products
    : [];
  let lowStockCount = 0;
  const items: FeedInventorySkuItem[] = rows.map((p: any, idx: number) => {
    const currentStock = toFiniteNumber(
      p?.currentStock ?? p?.current_stock ?? p?.stockQuantity,
      0
    );
    const minimumStockLevel = toFiniteNumber(
      p?.minimumStockLevel ?? p?.minimum_stock_level ?? p?.reorderLevel,
      0
    );
    const isLowStock =
      Boolean(p?.isLowStock ?? p?.is_low_stock) ||
      (minimumStockLevel > 0 && currentStock <= minimumStockLevel);
    if (isLowStock) lowStockCount += 1;
    const rawUnit = String(p?.baseUnit ?? p?.base_unit ?? p?.unit ?? 'UNIT').trim();
    return {
      id: String(p?.id || `sku-${idx}`),
      name: String(p?.name || p?.productName || 'Feed Item'),
      code: p?.code || p?.sku ? String(p?.code || p?.sku) : null,
      categoryName:
        p?.categoryName || p?.category_name ? String(p?.categoryName || p?.category_name) : null,
      currentStock,
      minimumStockLevel,
      baseUnit: rawUnit || 'UNIT',
      unitPrice: toFiniteNumber(p?.sellingPrice ?? p?.unitPrice ?? p?.mrp, 0),
      isLowStock,
    };
  });
  return {
    totalProducts: items.length,
    lowStockCount,
    items,
  };
}

export function parseRetailSalesSummaryPayload(raw: any): RetailSalesSummaryReadData {
  const d = raw?.data ?? raw ?? {};
  const unitGuard = resolveQuantityUnitConsistency(d);
  return {
    totalSalesCount: toFiniteNumber(d?.totalSalesCount ?? d?.salesCount ?? d?.count, 0),
    totalRevenue: toFiniteNumber(d?.totalRevenue ?? d?.totalAmount ?? d?.grossAmount, 0),
    unitConsistency: unitGuard.consistency,
    quantityUnitSuffix: unitGuard.displayUnitSuffix,
    isQuantityAggregateSafe: unitGuard.isSafeAggregate,
    totalQuantity: unitGuard.isSafeAggregate
      ? toFiniteNumber(d?.totalQuantity ?? d?.totalLiters ?? 0)
      : null,
  };
}

export function parseBulkDispatchSummaryPayload(raw: any): BulkDispatchSummaryReadData {
  const d = raw?.data ?? raw ?? {};
  const unitGuard = resolveQuantityUnitConsistency(d);
  return {
    dispatchCount: toFiniteNumber(d?.dispatchCount ?? d?.totalDispatches ?? d?.count, 0),
    totalInvoiceAmount: toFiniteNumber(d?.totalInvoiceAmount ?? d?.totalValue ?? 0, 0),
    settledAmount: toFiniteNumber(d?.settledAmount ?? d?.totalPaid ?? 0, 0),
    unitConsistency: unitGuard.consistency,
    quantityUnitSuffix: unitGuard.displayUnitSuffix,
    isQuantityAggregateSafe: unitGuard.isSafeAggregate,
    totalQuantity: unitGuard.isSafeAggregate
      ? toFiniteNumber(d?.totalQuantity ?? d?.totalLiters ?? 0)
      : null,
  };
}

export function parseRateChartsPayload(
  raw: any,
  dataScope: StaffDataScope
): RateChartReadItem[] {
  const rows = Array.isArray(raw?.data) ? raw.data : [];
  const mapped: RateChartReadItem[] = rows.map((r: any, idx: number) => ({
    chartId: String(r?.chartId || r?.chart_id || r?.id || `rc-${idx}`),
    versionId: r?.versionId || r?.version_id ? String(r?.versionId || r?.version_id) : null,
    name: String(r?.name || r?.chartName || 'Rate Chart'),
    milkCategory: String(r?.milkCategory || r?.milk_category || 'COW').toUpperCase(),
    pricingType: String(r?.pricingType || r?.pricing_type || 'FAT_SNF_TABLE'),
    ...(r?.axesMode || r?.axes_mode ? { axesMode: String(r?.axesMode || r?.axes_mode).toUpperCase() } : {}),
    centerId: r?.centerId || r?.center_id ? String(r?.centerId || r?.center_id) : null,
    centerName: r?.centerName || r?.center_name ? String(r?.centerName || r?.center_name) : null,
    centerScope:
      r?.centerId || r?.center_id ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE',
    versionNumber:
      r?.versionNumber != null || r?.version_number != null
        ? toFiniteNumber(r?.versionNumber ?? r?.version_number)
        : null,
    status: r?.status ? String(r.status).toUpperCase() : undefined,
    lifecycleStatus: r?.lifecycleStatus ? String(r.lifecycleStatus).toUpperCase() : undefined,
    isApproved:
      r?.isApproved !== undefined
        ? Boolean(r.isApproved)
        : r?.is_approved !== undefined
        ? Boolean(r.is_approved)
        : undefined,
    versionStatus: String(
      r?.lifecycleStatus ||
        r?.versionStatus ||
        r?.version_status ||
        r?.status ||
        (r?.isApproved || r?.is_approved ? 'APPROVED' : 'DRAFT')
    ).toUpperCase(),
    baseRate:
      r?.baseRate != null || r?.base_rate != null
        ? toFiniteNumber(r?.baseRate ?? r?.base_rate)
        : null,
    baseFat:
      r?.baseFat != null || r?.base_fat != null
        ? toFiniteNumber(r?.baseFat ?? r?.base_fat)
        : null,
    baseSnf:
      r?.baseSnf != null || r?.base_snf != null
        ? toFiniteNumber(r?.baseSnf ?? r?.base_snf)
        : null,
    baseDegree:
      r?.baseDegree != null || r?.base_degree != null
        ? toFiniteNumber(r?.baseDegree ?? r?.base_degree)
        : null,
    fatFactor:
      r?.fatFactor != null || r?.fat_factor != null
        ? toFiniteNumber(r?.fatFactor ?? r?.fat_factor)
        : null,
    snfFactor:
      r?.snfFactor != null || r?.snf_factor != null
        ? toFiniteNumber(r?.snfFactor ?? r?.snf_factor)
        : null,
    degreeFactor:
      r?.degreeFactor != null || r?.degree_factor != null
        ? toFiniteNumber(r?.degreeFactor ?? r?.degree_factor)
        : null,
    effectiveFrom:
      r?.effectiveFrom || r?.effective_from
        ? String(r?.effectiveFrom || r?.effective_from)
        : null,
    effectiveTo:
      r?.effectiveTo || r?.effective_to
        ? String(r?.effectiveTo || r?.effective_to)
        : null,
    notes: r?.changeNotes || r?.notes ? String(r?.changeNotes || r?.notes) : null,
    submittedBy: r?.submittedBy || r?.submitted_by ? String(r?.submittedBy || r?.submitted_by) : null,
    approvedBy: r?.approvedBy || r?.approved_by ? String(r?.approvedBy || r?.approved_by) : null,
    approvedAt: r?.approvedAt || r?.approved_at ? String(r?.approvedAt || r?.approved_at) : null,
    publishedAt: r?.publishedAt || r?.published_at ? String(r?.publishedAt || r?.published_at) : null,
    isActive:
      r?.isActive !== undefined || r?.is_active !== undefined
        ? Boolean(r?.isActive ?? r?.is_active)
        : ['ACTIVE', 'PUBLISHED'].includes(
            String(
              r?.lifecycleStatus || r?.versionStatus || r?.version_status || r?.status || ''
            ).toUpperCase()
          ),
  }));

  if (dataScope.isOrganizationWide) {
    return mapped;
  }
  const allowedSet = new Set(dataScope.verifiedCenterIds.map((c) => c.toLowerCase()));
  return mapped.filter(
    (item) => item.centerId === null || allowedSet.has(item.centerId.toLowerCase())
  );
}

export function parseFaceReadinessPayload(raw: any): FaceReadinessReadData {
  const d = raw?.data ?? raw ?? {};
  return {
    ready: Boolean(raw?.ready ?? d?.ready ?? raw?.success ?? false),
    provider: String(d?.provider || 'ON_DEVICE_EMBEDDING'),
    modelName: d?.modelName ? String(d.modelName) : null,
  };
}

export function parseProfitLossPayload(raw: any): ProfitLossReadSummary {
  const d = raw?.data ?? raw ?? {};
  const revObj = d?.revenue && typeof d.revenue === 'object' ? d.revenue : null;
  const directObj = d?.directCosts && typeof d.directCosts === 'object' ? d.directCosts : null;
  const opExObj = d?.operatingExpenses && typeof d.operatingExpenses === 'object' ? d.operatingExpenses : null;

  const income = revObj
    ? toFiniteNumber(revObj.totalOperatingRevenue, 0)
    : toFiniteNumber(d?.totalIncome ?? d?.grossRevenue ?? d?.revenue ?? 0, 0);
  const expenses = directObj || opExObj
    ? toFiniteNumber(directObj?.totalDirectCosts ?? 0, 0) +
      toFiniteNumber(opExObj?.totalOperatingExpenses ?? 0, 0)
    : toFiniteNumber(d?.totalExpenses ?? d?.totalCost ?? 0, 0);
  const surplus =
    d?.netProfitLoss != null
      ? toFiniteNumber(d.netProfitLoss, income - expenses)
      : d?.netSurplus != null || d?.netProfit != null
      ? toFiniteNumber(d?.netSurplus ?? d?.netProfit, income - expenses)
      : income - expenses;
  return { totalIncome: income, totalExpenses: expenses, netSurplus: surplus };
}

export function parseCollectionsReportPayload(raw: any): CollectionsReportReadSummary {
  const summaryObj = raw?.summary && typeof raw.summary === 'object' ? raw.summary : null;
  const d = summaryObj ?? raw?.data ?? raw ?? {};
  const unitGuard = resolveQuantityUnitConsistency(d);
  const kgOnly = toFiniteNumber(d?.totalKg ?? 0, 0);
  const litersOnly = toFiniteNumber(d?.totalLiters ?? 0, 0);
  const mixedUnits = Boolean(d?.mixedUnitsDetected) || (kgOnly > 0 && litersOnly > 0) || !unitGuard.isSafeAggregate;
  const safeTotal = mixedUnits
    ? null
    : d?.totalQuantity != null
    ? toFiniteNumber(d.totalQuantity)
    : litersOnly > 0
    ? litersOnly
    : kgOnly > 0
    ? kgOnly
    : unitGuard.isSafeAggregate
    ? 0
    : null;
  const resolvedConsistency: QuantityUnitConsistency = mixedUnits
    ? (kgOnly > 0 && litersOnly > 0) || Boolean(d?.mixedUnitsDetected) || unitGuard.consistency === 'MIXED'
      ? 'MIXED'
      : 'UNKNOWN'
    : unitGuard.consistency;
  return {
    entryCount: toFiniteNumber(d?.totalRecords ?? d?.entryCount ?? d?.transactionCount ?? d?.count, 0),
    totalAmount: toFiniteNumber(d?.totalAmount ?? d?.totalValue, 0),
    unitConsistency: resolvedConsistency,
    quantityUnitSuffix: mixedUnits
      ? null
      : litersOnly > 0
      ? 'L'
      : kgOnly > 0
      ? 'kg'
      : unitGuard.displayUnitSuffix,
    isQuantityAggregateSafe: !mixedUnits,
    totalQuantity: safeTotal,
    totalKg: kgOnly,
    totalLiters: litersOnly,
    unknownUnitCount: toFiniteNumber(d?.unknownUnitCount, 0),
  };
}

export function formatTransactionRowQuantity(
  item: CollectionTransactionReadItem,
  locale?: CustomerLocale
): string {
  const activeLocale = locale ?? useCustomerLanguageStore.getState().locale;
  if (item.quantity === null || !item.measurementUnit) {
    return formatInrCurrency(item.totalAmount, activeLocale);
  }
  const qtyText = formatLocalizedMilkQuantity(item.quantity, item.measurementUnit, activeLocale, {
    decimals: 1,
    style: 'short',
  });
  return `${qtyText} · ${formatInrCurrency(item.totalAmount, activeLocale)}`;
}

export function useStaffModuleData(
  moduleId: StaffModuleId,
  options?: { farmerSearch?: string; enabled?: boolean }
) {
  const { session } = useAuth();
  const farmerSearch = (options?.farmerSearch || '').trim();
  const gates = useMemo(
    () =>
      resolveStaffModuleQueryGates({
        moduleId,
        session,
        enabled: options?.enabled ?? true,
      }),
    [moduleId, session, options?.enabled]
  );

  const centerQuerySuffix = gates.dataScope.verifiedCenterId
    ? `centerId=${encodeURIComponent(gates.dataScope.verifiedCenterId)}`
    : '';

  const activeSessionQuery = useQuery<ActiveSessionOverview>({
    queryKey: ['staff-mod-active-session', session?.dairyId, gates.dataScope.verifiedCenterId],
    enabled: gates.canQueryActiveSession,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    queryFn: async () => {
      const url = centerQuerySuffix
        ? `/collections/sessions/active?${centerQuerySuffix}`
        : '/collections/sessions/active';
      const res = await apiClient.get(url);
      return parseActiveSessionPayload(res.data);
    },
  });

  const transactionsQuery = useQuery<CollectionTransactionReadItem[]>({
    queryKey: ['staff-mod-txns', session?.dairyId, gates.dataScope.verifiedCenterId],
    enabled: gates.canQueryRecentTransactions,
    staleTime: 20_000,
    queryFn: async () => {
      const url = centerQuerySuffix
        ? `/collections/transactions?limit=8&${centerQuerySuffix}`
        : '/collections/transactions?limit=8';
      const res = await apiClient.get(url);
      return parseCollectionTransactionsPayload(res.data);
    },
  });

  const customerDirectoryQuery = useQuery<CustomerDirectoryReadItem[]>({
    queryKey: [
      'staff-mod-customers',
      session?.dairyId,
      gates.dataScope.verifiedCenterId,
      farmerSearch,
    ],
    enabled: gates.canQueryCustomerDirectory,
    staleTime: 20_000,
    queryFn: async () => {
      const params: string[] = ['limit=20'];
      if (centerQuerySuffix) params.push(centerQuerySuffix);
      if (farmerSearch) params.push(`search=${encodeURIComponent(farmerSearch)}`);
      const res = await apiClient.get(`/customers?${params.join('&')}`);
      return parseCustomerDirectoryPayload(res.data);
    },
  });

  const pendingCustomersQuery = useQuery<PendingCustomersOverview>({
    queryKey: ['staff-mod-pending-customers', session?.dairyId],
    enabled: gates.canQueryPendingCustomers,
    staleTime: 20_000,
    queryFn: async () => {
      const res = await apiClient.get('/customers/pending?limit=15');
      return parsePendingCustomersPayload(res.data);
    },
  });

  const billsQuery = useQuery<StaffBillReadItem[]>({
    queryKey: ['staff-mod-bills', session?.dairyId],
    enabled: gates.canQueryBills,
    staleTime: 30_000,
    queryFn: async () => {
      const res = await apiClient.get('/bills?limit=15');
      return parseStaffBillsPayload(res.data);
    },
  });

  const paymentBatchesQuery = useQuery<PaymentBatchesReadSummary>({
    queryKey: ['staff-mod-payment-batches', session?.dairyId],
    enabled: gates.canQueryPaymentBatches,
    staleTime: 30_000,
    queryFn: async () => {
      const res = await apiClient.get('/payments/batches?limit=10');
      return parsePaymentBatchesModulePayload(res.data);
    },
  });

  const advancesReportQuery = useQuery<AdvancesReportOverview>({
    queryKey: ['staff-mod-advances-report', session?.dairyId],
    enabled: gates.canQueryAdvancesReport,
    staleTime: 30_000,
    queryFn: async () => {
      const res = await apiClient.get('/ledger/advances/report');
      return parseAdvancesReportPayload(res.data);
    },
  });

  const advancesListQuery = useQuery<AdvanceRecordReadItem[]>({
    queryKey: ['staff-mod-advances-list', session?.dairyId],
    enabled: gates.canQueryAdvancesList,
    staleTime: 30_000,
    queryFn: async () => {
      const res = await apiClient.get('/ledger/advances?limit=15');
      return parseAdvancesListPayload(res.data);
    },
  });

  const cashBankBookQuery = useQuery<CashBankBookOverview>({
    queryKey: ['staff-mod-cash-bank-book', session?.dairyId],
    enabled: gates.canQueryCashBankBook,
    staleTime: 30_000,
    queryFn: async () => {
      const res = await apiClient.get('/reports/cash-bank-book');
      return parseCashBankBookPayload(res.data);
    },
  });

  const bonusPeriodsQuery = useQuery<BonusPeriodReadItem[]>({
    queryKey: ['staff-mod-bonus-periods', session?.dairyId],
    enabled: gates.canQueryBonusPeriods,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await apiClient.get('/bonus/periods');
      return parseBonusPeriodsPayload(res.data);
    },
  });

  const bonusSummaryQuery = useQuery<BonusSummaryReadData>({
    queryKey: ['staff-mod-bonus-summary', session?.dairyId],
    enabled: gates.canQueryBonusSummary,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await apiClient.get('/bonus/summary');
      return parseBonusSummaryPayload(res.data);
    },
  });

  const feedProductsQuery = useQuery<FeedInventoryReadData>({
    queryKey: ['staff-mod-feed-products', session?.dairyId, gates.dataScope.verifiedCenterId],
    enabled: gates.canQueryFeedProducts,
    staleTime: 30_000,
    queryFn: async () => {
      const url = centerQuerySuffix
        ? `/feed/products?${centerQuerySuffix}`
        : '/feed/products';
      const res = await apiClient.get(url);
      return parseFeedInventoryListPayload(res.data);
    },
  });

  const feedFinancialQuery = useQuery<FeedFinancialOverview>({
    queryKey: ['staff-mod-feed-financial', session?.dairyId],
    enabled: gates.canQueryFeedFinancialSummary,
    staleTime: 30_000,
    queryFn: async () => {
      const res = await apiClient.get('/feed/financial-summary');
      return parseFeedFinancialSummaryPayload(res.data);
    },
  });

  const retailSummaryQuery = useQuery<RetailSalesSummaryReadData>({
    queryKey: ['staff-mod-retail-summary', session?.dairyId],
    enabled: gates.canQueryRetailSummary,
    staleTime: 30_000,
    queryFn: async () => {
      const res = await apiClient.get('/sales/retail/summary');
      return parseRetailSalesSummaryPayload(res.data);
    },
  });

  const bulkDispatchSummaryQuery = useQuery<BulkDispatchSummaryReadData>({
    queryKey: ['staff-mod-bulk-dispatch-summary', session?.dairyId],
    enabled: gates.canQueryBulkDispatchSummary,
    staleTime: 30_000,
    queryFn: async () => {
      const res = await apiClient.get('/sales/bulk-dispatch/summary');
      return parseBulkDispatchSummaryPayload(res.data);
    },
  });

  const rateChartsQuery = useQuery<RateChartReadItem[]>({
    queryKey: ['staff-mod-rate-charts', session?.dairyId, gates.dataScope.verifiedCenterId],
    enabled: gates.canQueryRateCharts,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await apiClient.get('/rate-charts');
      return parseRateChartsPayload(res.data, gates.dataScope);
    },
  });

  const faceReadinessQuery = useQuery<FaceReadinessReadData>({
    queryKey: ['staff-mod-face-readiness', session?.dairyId],
    enabled: gates.canQueryFaceReadiness,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await apiClient.get('/identity/face/readiness');
      return parseFaceReadinessPayload(res.data);
    },
  });

  const dashboardMetricsQuery = useQuery<StaffDashboardMetrics>({
    queryKey: ['staff-mod-reports-metrics', session?.dairyId],
    enabled: gates.canQueryDashboardMetrics,
    staleTime: 30_000,
    queryFn: async () => {
      const res = await apiClient.get('/dashboard/metrics');
      return parseDashboardMetricsPayload(res.data);
    },
  });

  const collectionsReportQuery = useQuery<CollectionsReportReadSummary>({
    queryKey: ['staff-mod-reports-collections', session?.dairyId],
    enabled: gates.canQueryCollectionsReport,
    staleTime: 30_000,
    queryFn: async () => {
      const res = await apiClient.get('/reports/collections');
      return parseCollectionsReportPayload(res.data);
    },
  });

  const profitLossQuery = useQuery<ProfitLossReadSummary>({
    queryKey: ['staff-mod-reports-pnl', session?.dairyId],
    enabled: gates.canQueryProfitLossReport,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await apiClient.get('/reports/profit-loss');
      return parseProfitLossPayload(res.data);
    },
  });

  return {
    session,
    gates,
    activeSessionQuery,
    transactionsQuery,
    customerDirectoryQuery,
    pendingCustomersQuery,
    billsQuery,
    paymentBatchesQuery,
    advancesReportQuery,
    advancesListQuery,
    cashBankBookQuery,
    bonusPeriodsQuery,
    bonusSummaryQuery,
    feedProductsQuery,
    feedFinancialQuery,
    retailSummaryQuery,
    bulkDispatchSummaryQuery,
    rateChartsQuery,
    faceReadinessQuery,
    dashboardMetricsQuery,
    collectionsReportQuery,
    profitLossQuery,
  };
}
