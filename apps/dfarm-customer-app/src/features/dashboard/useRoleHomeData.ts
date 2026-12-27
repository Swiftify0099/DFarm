import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '../../services/api-client';
import { useAuth } from '../auth/useAuth';
import {
  resolveStaffDataScope,
  type StaffDataScope,
  type StaffScopeSessionInput,
} from '../auth/unified/dataScope';
import { canAccessRouteGroup } from '../auth/unified/routeGuard';
import {
  canAccessDashboardMetrics,
  canReadActiveSession,
  canReadAdvancesReport,
  canReadCashBankBook,
  canReadCustomerDirectory,
  canReadFeedFinancialSummary,
  canReadFeedProducts,
  canReadOrgShiftSessionsList,
  canReadPaymentBatches,
  canReadPendingCustomers,
  type StaffHomeVariant,
} from '../auth/unified/permissions';
import {
  resolveQuantityUnitConsistency,
  toFiniteNumber,
  useStaffDashboard,
  type StaffShiftSessionSummary,
} from './useStaffDashboard';

export interface ActiveSessionOverview {
  isCollectionOpen: boolean;
  centerId?: string | null;
  activeSession: StaffShiftSessionSummary | null;
  activeSessionAmount: number;
  nextWindowLabel: string | null;
  serverTime?: string | null;
  timezone?: string | null;
  businessDate?: string | null;
  scheduledShift?: 'MORNING' | 'EVENING' | null;
  morningShiftStartHour?: number | null;
  morningShiftEndHour?: number | null;
  eveningShiftStartHour?: number | null;
  eveningShiftEndHour?: number | null;
  nextShift?: 'MORNING' | 'EVENING' | null;
  nextWindowStartIso?: string | null;
  autoClosedSessionCode?: string | null;
  lastCheckedAtIso?: string | null;
}

export interface CashBankBookOverview {
  totalCashIn: number;
  totalCashOut: number;
  netCashBalance: number;
  totalBankIn: number;
  totalBankOut: number;
  netBankBalance: number;
  netCombinedCashAndBank: number;
}

export interface PaymentBatchesOverview {
  totalBatches: number;
  pendingCount: number;
  pendingTotalAmount: number;
  completedCount: number;
  latestBatchNumber: string | null;
  latestBatchStatus: string | null;
}

export interface AdvancesReportOverview {
  activeCount: number;
  pendingApprovalCount: number;
  totalDisbursedPrincipal: number;
  totalRecovered: number;
  totalActiveOutstanding: number;
}

export interface FeedLowStockItem {
  id: string;
  name: string;
  code: string | null;
  currentStock: number;
  minimumStockLevel: number;
  baseUnit: string;
}

export interface FeedProductsOverview {
  totalProducts: number;
  lowStockCount: number;
  lowStockItems: FeedLowStockItem[];
}

export interface FeedFinancialOverview {
  totalProducts: number;
  lowStockProductsCount: number;
  totalInventoryValueAtCost: number;
  supplierPayableOutstanding: number;
  customerFeedOutstandingNet: number;
}

export interface PendingCustomerItem {
  id: string;
  fullName: string;
  farmerCode: string | null;
  phoneMasked: string | null;
  centerName: string | null;
  status: string;
}

export interface PendingCustomersOverview {
  count: number;
  items: PendingCustomerItem[];
}

export interface CustomerDirectoryCountOverview {
  totalRegisteredFarmers: number;
}

function maskPhone(raw: unknown): string | null {
  const digits = typeof raw === 'string' ? raw.replace(/\D/g, '') : '';
  if (digits.length < 4) return null;
  return `***${digits.slice(-4)}`;
}

export function parseActiveSessionPayload(raw: any): ActiveSessionOverview {
  const root = raw ?? {};
  const sessionRow =
    root?.session ||
    (root?.data && (root.data.sessionId || root.data.id || root.data.shift) ? root.data : null);

  let parsedSession: StaffShiftSessionSummary | null = null;
  let activeSessionAmount = 0;
  if (sessionRow && typeof sessionRow === 'object') {
    const totals = sessionRow.totals || {};
    const unitCheck = resolveQuantityUnitConsistency({
      measurementUnit:
        sessionRow.measurementUnit ??
        sessionRow.unit ??
        totals.measurementUnit ??
        totals.unit,
      cowUnit: totals.cowUnit,
      buffaloUnit: totals.buffaloUnit,
    });
    const rawQty = toFiniteNumber(totals.totalLiters ?? totals.totalQuantity, 0);
    activeSessionAmount = toFiniteNumber(totals.totalAmount ?? sessionRow.totalAmount, 0);
    const rawOrgId = sessionRow.organizationId ?? sessionRow.dairyId ?? sessionRow.organization_id;
    const rawCenterId = sessionRow.centerId ?? sessionRow.center_id;
    parsedSession = {
      id: String(sessionRow.id || sessionRow.sessionId || 'active-shift'),
      sessionCode: String(sessionRow.sessionId || sessionRow.sessionCode || sessionRow.id || ''),
      organizationId:
        typeof rawOrgId === 'string' && rawOrgId.trim() ? rawOrgId.trim() : null,
      centerId:
        typeof rawCenterId === 'string' && rawCenterId.trim() ? rawCenterId.trim() : null,
      date: String(sessionRow.date || sessionRow.businessDate || ''),
      shift: String(sessionRow.shift || sessionRow.shiftType || 'SHIFT').toUpperCase(),
      status: String(sessionRow.status || 'OPEN').toUpperCase(),
      transactionCount: toFiniteNumber(
        totals.transactionCount ?? sessionRow.transactionCount,
        0
      ),
      unitConsistency: unitCheck.consistency,
      totalQuantity: unitCheck.isSafeAggregate ? rawQty : null,
      quantityUnitSuffix: unitCheck.displayUnitSuffix,
      isQuantityAggregateSafe: unitCheck.isSafeAggregate,
    };
  }

  const schedule = root?.schedule || {};
  const nextWindow =
    typeof schedule.nextWindowLabel === 'string' && schedule.nextWindowLabel.trim()
      ? schedule.nextWindowLabel.trim()
      : null;
  const scheduledShift =
    schedule.shift === 'MORNING' || schedule.shift === 'EVENING' ? schedule.shift : null;
  const nextShift =
    schedule.nextShift === 'MORNING' || schedule.nextShift === 'EVENING' ? schedule.nextShift : null;

  const resolvedTopCenterId =
    parsedSession?.centerId ??
    (typeof root?.centerId === 'string' && root.centerId.trim()
      ? root.centerId.trim()
      : typeof schedule?.centerId === 'string' && schedule.centerId.trim()
      ? schedule.centerId.trim()
      : null);

  return {
    isCollectionOpen: Boolean(
      root?.isCollectionOpen ?? (parsedSession?.status === 'OPEN')
    ),
    centerId: resolvedTopCenterId,
    activeSession: parsedSession,
    activeSessionAmount,
    nextWindowLabel: nextWindow,
    serverTime: typeof schedule.serverTime === 'string' ? schedule.serverTime : null,
    timezone:
      typeof schedule.timezone === 'string'
        ? schedule.timezone
        : typeof sessionRow?.timezone === 'string'
        ? sessionRow.timezone
        : null,
    businessDate:
      typeof schedule.businessDate === 'string'
        ? schedule.businessDate
        : parsedSession?.date || null,
    scheduledShift,
    morningShiftStartHour:
      typeof schedule.morningShiftStartHour === 'number' ? schedule.morningShiftStartHour : null,
    morningShiftEndHour:
      typeof schedule.morningShiftEndHour === 'number' ? schedule.morningShiftEndHour : null,
    eveningShiftStartHour:
      typeof schedule.eveningShiftStartHour === 'number' ? schedule.eveningShiftStartHour : null,
    eveningShiftEndHour:
      typeof schedule.eveningShiftEndHour === 'number' ? schedule.eveningShiftEndHour : null,
    nextShift,
    nextWindowStartIso:
      typeof schedule.nextWindowStartIso === 'string' ? schedule.nextWindowStartIso : null,
    autoClosedSessionCode:
      typeof root?.autoClosedSessionCode === 'string' && root.autoClosedSessionCode.trim()
        ? root.autoClosedSessionCode.trim()
        : null,
    lastCheckedAtIso: new Date().toISOString(),
  };
}

export function parseCashBankBookPayload(raw: any): CashBankBookOverview {
  const payload = raw?.data ?? raw ?? {};
  const summary = payload?.summary ?? payload ?? {};
  const netCash = toFiniteNumber(summary.netCashBalance ?? summary.net_cash_balance, 0);
  const netBank = toFiniteNumber(summary.netBankBalance ?? summary.net_bank_balance, 0);
  return {
    totalCashIn: toFiniteNumber(summary.totalCashIn ?? summary.total_cash_in, 0),
    totalCashOut: toFiniteNumber(summary.totalCashOut ?? summary.total_cash_out, 0),
    netCashBalance: netCash,
    totalBankIn: toFiniteNumber(summary.totalBankIn ?? summary.total_bank_in, 0),
    totalBankOut: toFiniteNumber(summary.totalBankOut ?? summary.total_bank_out, 0),
    netBankBalance: netBank,
    netCombinedCashAndBank: toFiniteNumber(
      summary.netCombinedCashAndBank ?? netCash + netBank,
      netCash + netBank
    ),
  };
}

export function parsePaymentBatchesPayload(raw: any): PaymentBatchesOverview {
  const rows: any[] = Array.isArray(raw?.data)
    ? raw.data
    : Array.isArray(raw)
    ? raw
    : [];

  let pendingCount = 0;
  let pendingTotalAmount = 0;
  let completedCount = 0;

  for (const row of rows) {
    const status = String(row?.status || '').trim().toUpperCase();
    const amount = toFiniteNumber(row?.totalAmount ?? row?.total_amount, 0);
    if (status === 'COMPLETED' || status === 'PAID' || status === 'SETTLED') {
      completedCount += 1;
    } else if (status !== 'CANCELLED' && status !== 'REJECTED') {
      pendingCount += 1;
      pendingTotalAmount += amount;
    }
  }

  const latest = rows[0];
  return {
    totalBatches: rows.length,
    pendingCount,
    pendingTotalAmount,
    completedCount,
    latestBatchNumber: latest ? String(latest.batchNumber || latest.batch_number || latest.id || '') || null : null,
    latestBatchStatus: latest ? String(latest.status || '').toUpperCase() || null : null,
  };
}

export function parseAdvancesReportPayload(raw: any): AdvancesReportOverview {
  const payload = raw?.data ?? raw ?? {};
  const summary = payload?.summary ?? payload ?? {};
  return {
    activeCount: toFiniteNumber(summary.activeCount, 0),
    pendingApprovalCount: toFiniteNumber(summary.pendingApprovalCount, 0),
    totalDisbursedPrincipal: toFiniteNumber(summary.totalDisbursedPrincipal, 0),
    totalRecovered: toFiniteNumber(summary.totalRecovered, 0),
    totalActiveOutstanding: toFiniteNumber(summary.totalActiveOutstanding, 0),
  };
}

export function parseFeedProductsPayload(raw: any): FeedProductsOverview {
  const rows: any[] = Array.isArray(raw?.data)
    ? raw.data
    : Array.isArray(raw)
    ? raw
    : [];

  const activeRows = rows.filter((row) => {
    const status = String(row?.status || 'ACTIVE').trim().toUpperCase();
    return status !== 'INACTIVE' && status !== 'ARCHIVED' && status !== 'DELETED';
  });

  const lowStockItems: FeedLowStockItem[] = [];
  for (const row of activeRows) {
    const currentStock = toFiniteNumber(row?.currentStock ?? row?.current_stock, 0);
    const minimumStockLevel = toFiniteNumber(
      row?.minimumStockLevel ?? row?.minimum_stock_level ?? row?.reorderLevel ?? row?.reorder_level,
      0
    );
    const isLow =
      Boolean(row?.isLowStock) ||
      (minimumStockLevel > 0 ? currentStock <= minimumStockLevel : currentStock <= 0);
    if (isLow) {
      lowStockItems.push({
        id: String(row?.id || row?.code || row?.name || `item-${lowStockItems.length}`),
        name: String(row?.name || row?.productName || 'Feed Product'),
        code: row?.code ? String(row.code) : null,
        currentStock,
        minimumStockLevel,
        baseUnit: String(row?.baseUnit ?? row?.base_unit ?? row?.packUnit ?? 'units'),
      });
    }
  }

  return {
    totalProducts: toFiniteNumber(raw?.count, activeRows.length),
    lowStockCount: lowStockItems.length,
    lowStockItems,
  };
}

export function parseFeedFinancialSummaryPayload(raw: any): FeedFinancialOverview {
  const payload = raw?.data ?? raw ?? {};
  return {
    totalProducts: toFiniteNumber(payload.totalProducts, 0),
    lowStockProductsCount: toFiniteNumber(payload.lowStockProductsCount, 0),
    totalInventoryValueAtCost: toFiniteNumber(payload.totalInventoryValueAtCost, 0),
    supplierPayableOutstanding: toFiniteNumber(payload.supplierPayableOutstanding, 0),
    customerFeedOutstandingNet: toFiniteNumber(payload.customerFeedOutstandingNet, 0),
  };
}

export function parsePendingCustomersPayload(raw: any): PendingCustomersOverview {
  const rows: any[] = Array.isArray(raw?.data)
    ? raw.data
    : Array.isArray(raw)
    ? raw
    : [];
  const items: PendingCustomerItem[] = rows.map((row, idx) => ({
    id: String(row?.id || row?.customerId || `pending-${idx}`),
    fullName: String(row?.fullName ?? row?.full_name ?? row?.name ?? 'Pending Farmer'),
    farmerCode:
      typeof (row?.farmerCode ?? row?.farmer_code ?? row?.customerCode) === 'string'
        ? String(row?.farmerCode ?? row?.farmer_code ?? row?.customerCode)
        : null,
    phoneMasked: maskPhone(row?.phone ?? row?.mobile ?? row?.phoneNumber),
    centerName:
      typeof (row?.centerName ?? row?.center_name) === 'string'
        ? String(row?.centerName ?? row?.center_name)
        : null,
    status: String(row?.status || 'PENDING_APPROVAL').toUpperCase(),
  }));

  return {
    count: toFiniteNumber(raw?.count, items.length),
    items,
  };
}

export function parseCustomerDirectoryCountPayload(raw: any): CustomerDirectoryCountOverview {
  const rows: any[] = Array.isArray(raw?.data) ? raw.data : [];
  return {
    totalRegisteredFarmers: toFiniteNumber(raw?.total ?? raw?.count, rows.length),
  };
}

export interface RoleHomeQueryGates {
  dataScope: StaffDataScope;
  needsMetrics: boolean;
  needsSessions: boolean;
  metricsFetchAllowed: boolean;
  sessionsFetchAllowed: boolean;
  activeSessionAllowed: boolean;
  cashBankAllowed: boolean;
  paymentBatchesAllowed: boolean;
  advancesReportAllowed: boolean;
  feedProductsAllowed: boolean;
  feedFinancialAllowed: boolean;
  pendingCustomersAllowed: boolean;
  directoryCountAllowed: boolean;
}

export function resolveRoleHomeQueryGates(
  variant: StaffHomeVariant,
  session: StaffScopeSessionInput | null | undefined,
  isStaffSession: boolean
): RoleHomeQueryGates {
  const permissions = session?.permissions;
  const dataScope = resolveStaffDataScope(session);
  const hasVerifiedCenter = Boolean(dataScope.verifiedCenterId);
  const isOrgWide = isStaffSession && dataScope.isOrganizationWide;
  const isValidCenterOrOrg =
    isStaffSession && (isOrgWide || (dataScope.isCenterScoped && hasVerifiedCenter));

  const needsMetrics =
    variant === 'OWNER' ||
    variant === 'MANAGER' ||
    variant === 'SUPERVISOR' ||
    variant === 'ACCOUNTANT' ||
    variant === 'CUSTOM';
  const needsSessions =
    variant === 'OWNER' ||
    variant === 'MANAGER' ||
    variant === 'SUPERVISOR' ||
    variant === 'OPERATOR' ||
    variant === 'CUSTOM';

  return {
    dataScope,
    needsMetrics,
    needsSessions,
    // Organization-wide endpoints require verified global scope + server permission:
    metricsFetchAllowed:
      isOrgWide && needsMetrics && canAccessDashboardMetrics(permissions),
    sessionsFetchAllowed:
      isOrgWide && needsSessions && canReadOrgShiftSessionsList(permissions),
    cashBankAllowed:
      isOrgWide &&
      canReadCashBankBook(permissions) &&
      (variant === 'ACCOUNTANT' || variant === 'CUSTOM'),
    paymentBatchesAllowed:
      isOrgWide &&
      canReadPaymentBatches(permissions) &&
      (variant === 'ACCOUNTANT' || variant === 'CUSTOM'),
    feedFinancialAllowed:
      isOrgWide &&
      canReadFeedFinancialSummary(permissions) &&
      (variant === 'INVENTORY' || variant === 'CUSTOM'),
    pendingCustomersAllowed:
      isOrgWide &&
      canReadPendingCustomers(permissions) &&
      (variant === 'REGISTRATION' ||
        variant === 'MANAGER' ||
        variant === 'SUPERVISOR' ||
        variant === 'CUSTOM'),

    // Center-scoped endpoints require a verified centerId when not org-wide
    // (never allow unscoped fallback requests when centerId is missing/inconsistent):
    activeSessionAllowed:
      isStaffSession &&
      hasVerifiedCenter &&
      dataScope.isValid &&
      canReadActiveSession(permissions) &&
      (variant === 'MANAGER' ||
        variant === 'SUPERVISOR' ||
        variant === 'OPERATOR' ||
        variant === 'CUSTOM'),
    advancesReportAllowed:
      isValidCenterOrOrg &&
      canReadAdvancesReport(permissions) &&
      variant === 'ACCOUNTANT',
    feedProductsAllowed:
      isValidCenterOrOrg &&
      canReadFeedProducts(permissions) &&
      (variant === 'INVENTORY' || variant === 'CUSTOM'),
    directoryCountAllowed:
      isValidCenterOrOrg &&
      canReadCustomerDirectory(permissions) &&
      (variant === 'REGISTRATION' || variant === 'CUSTOM'),
  };
}

export function useRoleHomeData(variant: StaffHomeVariant, enabled = true) {
  const { session } = useAuth();
  const isStaffSession = Boolean(
    enabled && session?.token && canAccessRouteGroup(session, '(staff)')
  );

  const gates = resolveRoleHomeQueryGates(variant, session, isStaffSession);
  const { dataScope } = gates;

  const baseDashboard = useStaffDashboard(enabled, {
    fetchMetrics: gates.needsMetrics,
    fetchSessions: gates.needsSessions,
  });

  const {
    activeSessionAllowed,
    cashBankAllowed,
    paymentBatchesAllowed,
    advancesReportAllowed,
    feedProductsAllowed,
    feedFinancialAllowed,
    pendingCustomersAllowed,
    directoryCountAllowed,
  } = gates;

  const scopeKey = [
    session?.dairyId || 'no-dairy',
    dataScope.mode,
    dataScope.verifiedCenterId || 'unscoped',
  ];

  const activeSessionQuery = useQuery<ActiveSessionOverview>({
    queryKey: ['role-home', 'active-session', ...scopeKey],
    queryFn: async () => {
      const res = await apiClient.get('/collections/sessions/active', {
        params: { centerId: dataScope.verifiedCenterId },
      });
      return parseActiveSessionPayload(res.data);
    },
    enabled: activeSessionAllowed,
    staleTime: 15_000,
  });

  const cashBankQuery = useQuery<CashBankBookOverview>({
    queryKey: ['role-home', 'cash-bank-book', ...scopeKey],
    queryFn: async () => {
      const res = await apiClient.get('/reports/cash-bank-book', {
        params: dataScope.verifiedCenterId ? { centerId: dataScope.verifiedCenterId } : undefined,
      });
      return parseCashBankBookPayload(res.data);
    },
    enabled: cashBankAllowed,
    staleTime: 20_000,
  });

  const paymentBatchesQuery = useQuery<PaymentBatchesOverview>({
    queryKey: ['role-home', 'payment-batches', ...scopeKey],
    queryFn: async () => {
      const res = await apiClient.get('/payments/batches', {
        params: dataScope.verifiedCenterId ? { centerId: dataScope.verifiedCenterId } : undefined,
      });
      return parsePaymentBatchesPayload(res.data);
    },
    enabled: paymentBatchesAllowed,
    staleTime: 20_000,
  });

  const advancesReportQuery = useQuery<AdvancesReportOverview>({
    queryKey: ['role-home', 'advances-report', ...scopeKey],
    queryFn: async () => {
      const res = await apiClient.get('/ledger/advances/report', {
        params: dataScope.verifiedCenterId ? { centerId: dataScope.verifiedCenterId } : undefined,
      });
      return parseAdvancesReportPayload(res.data);
    },
    enabled: advancesReportAllowed,
    staleTime: 20_000,
  });

  const feedProductsQuery = useQuery<FeedProductsOverview>({
    queryKey: ['role-home', 'feed-products', ...scopeKey],
    queryFn: async () => {
      const res = await apiClient.get('/feed/products', {
        params: dataScope.verifiedCenterId ? { centerId: dataScope.verifiedCenterId } : undefined,
      });
      return parseFeedProductsPayload(res.data);
    },
    enabled: feedProductsAllowed,
    staleTime: 20_000,
  });

  const feedFinancialQuery = useQuery<FeedFinancialOverview>({
    queryKey: ['role-home', 'feed-financial-summary', ...scopeKey],
    queryFn: async () => {
      const res = await apiClient.get('/feed/financial-summary');
      return parseFeedFinancialSummaryPayload(res.data);
    },
    enabled: feedFinancialAllowed,
    staleTime: 20_000,
  });

  const pendingCustomersQuery = useQuery<PendingCustomersOverview>({
    queryKey: ['role-home', 'customers-pending', ...scopeKey],
    queryFn: async () => {
      const res = await apiClient.get('/customers/pending');
      return parsePendingCustomersPayload(res.data);
    },
    enabled: pendingCustomersAllowed,
    staleTime: 20_000,
  });

  const directoryCountQuery = useQuery<CustomerDirectoryCountOverview>({
    queryKey: ['role-home', 'customers-directory-count', ...scopeKey],
    queryFn: async () => {
      const res = await apiClient.get('/customers', {
        params: {
          limit: 1,
          offset: 0,
          ...(dataScope.verifiedCenterId ? { centerId: dataScope.verifiedCenterId } : {}),
        },
      });
      return parseCustomerDirectoryCountPayload(res.data);
    },
    enabled: directoryCountAllowed,
    staleTime: 20_000,
  });

  const refetchRoleHome = useCallback(async () => {
    const tasks: Promise<unknown>[] = [baseDashboard.refetchAll()];
    if (activeSessionAllowed) tasks.push(activeSessionQuery.refetch());
    if (cashBankAllowed) tasks.push(cashBankQuery.refetch());
    if (paymentBatchesAllowed) tasks.push(paymentBatchesQuery.refetch());
    if (advancesReportAllowed) tasks.push(advancesReportQuery.refetch());
    if (feedProductsAllowed) tasks.push(feedProductsQuery.refetch());
    if (feedFinancialAllowed) tasks.push(feedFinancialQuery.refetch());
    if (pendingCustomersAllowed) tasks.push(pendingCustomersQuery.refetch());
    if (directoryCountAllowed) tasks.push(directoryCountQuery.refetch());
    await Promise.all(tasks);
  }, [
    baseDashboard,
    activeSessionAllowed,
    activeSessionQuery,
    cashBankAllowed,
    cashBankQuery,
    paymentBatchesAllowed,
    paymentBatchesQuery,
    advancesReportAllowed,
    advancesReportQuery,
    feedProductsAllowed,
    feedProductsQuery,
    feedFinancialAllowed,
    feedFinancialQuery,
    pendingCustomersAllowed,
    pendingCustomersQuery,
    directoryCountAllowed,
    directoryCountQuery,
  ]);

  const isAnyFetching =
    baseDashboard.isFetchingMetrics ||
    (activeSessionAllowed && activeSessionQuery.isFetching) ||
    (cashBankAllowed && cashBankQuery.isFetching) ||
    (paymentBatchesAllowed && paymentBatchesQuery.isFetching) ||
    (advancesReportAllowed && advancesReportQuery.isFetching) ||
    (feedProductsAllowed && feedProductsQuery.isFetching) ||
    (feedFinancialAllowed && feedFinancialQuery.isFetching) ||
    (pendingCustomersAllowed && pendingCustomersQuery.isFetching) ||
    (directoryCountAllowed && directoryCountQuery.isFetching);

  return {
    ...baseDashboard,
    dataScope,
    activeSessionAllowed,
    activeSession: activeSessionQuery.data ?? null,
    isLoadingActiveSession: activeSessionAllowed && activeSessionQuery.isLoading,
    isActiveSessionError: activeSessionAllowed && activeSessionQuery.isError,

    cashBankAllowed,
    cashBank: cashBankQuery.data ?? null,
    isLoadingCashBank: cashBankAllowed && cashBankQuery.isLoading,
    isCashBankError: cashBankAllowed && cashBankQuery.isError,

    paymentBatchesAllowed,
    paymentBatches: paymentBatchesQuery.data ?? null,
    isLoadingPaymentBatches: paymentBatchesAllowed && paymentBatchesQuery.isLoading,
    isPaymentBatchesError: paymentBatchesAllowed && paymentBatchesQuery.isError,

    advancesReportAllowed,
    advancesReport: advancesReportQuery.data ?? null,
    isLoadingAdvancesReport: advancesReportAllowed && advancesReportQuery.isLoading,
    isAdvancesReportError: advancesReportAllowed && advancesReportQuery.isError,

    feedProductsAllowed,
    feedProducts: feedProductsQuery.data ?? null,
    isLoadingFeedProducts: feedProductsAllowed && feedProductsQuery.isLoading,
    isFeedProductsError: feedProductsAllowed && feedProductsQuery.isError,

    feedFinancialAllowed,
    feedFinancial: feedFinancialQuery.data ?? null,
    isLoadingFeedFinancial: feedFinancialAllowed && feedFinancialQuery.isLoading,
    isFeedFinancialError: feedFinancialAllowed && feedFinancialQuery.isError,

    pendingCustomersAllowed,
    pendingCustomers: pendingCustomersQuery.data ?? null,
    isLoadingPendingCustomers: pendingCustomersAllowed && pendingCustomersQuery.isLoading,
    isPendingCustomersError: pendingCustomersAllowed && pendingCustomersQuery.isError,

    directoryCountAllowed,
    directoryCount: directoryCountQuery.data ?? null,
    isLoadingDirectoryCount: directoryCountAllowed && directoryCountQuery.isLoading,
    isDirectoryCountError: directoryCountAllowed && directoryCountQuery.isError,

    isAnyFetching,
    refetchRoleHome,
  };
}
