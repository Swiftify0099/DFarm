import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '../../services/api-client';
import { useAuth } from '../auth/useAuth';
import { resolveStaffDataScope } from '../auth/unified/dataScope';
import {
  canAccessDashboardMetrics,
  canAccessStaffModule,
  canReadOrgShiftSessionsList,
  hasEffectivePermission,
} from '../auth/unified/permissions';
import { canAccessRouteGroup } from '../auth/unified/routeGuard';
import {
  formatLocalizedCurrency,
  formatLocalizedInteger,
  formatLocalizedNumber,
} from '../i18n/formatters';
import {
  type CustomerLocale,
  useCustomerLanguageStore,
} from '../i18n/useCustomerLanguage';

export type QuantityUnitConsistency = 'UNIFORM_KG' | 'UNIFORM_LITERS' | 'MIXED' | 'UNKNOWN';

export interface QuantityUnitGuardResult {
  consistency: QuantityUnitConsistency;
  displayUnitSuffix: 'kg' | 'L' | null;
  isSafeAggregate: boolean;
}

export interface StaffDashboardMetrics {
  dairyName: string | null;
  dairyCode: string | null;
  subscriptionName: string | null;
  subscriptionStatus: string | null;
  businessDate: string | null;
  timezone: string | null;
  serverTime: string | null;
  unitConsistency: QuantityUnitConsistency;
  quantityUnitSuffix: 'kg' | 'L' | null;
  isQuantityAggregateSafe: boolean;
  todayTotalQuantity: number | null;
  todayCowQuantity: number | null;
  todayBuffaloQuantity: number | null;
  todayTransactionCount: number;
  todayTotalAmount: number;
  activeFarmersCount: number;
  totalCustomersCount: number;
  pendingApprovals: number;
  totalApprovedCustomers: number;
  deliveredCount: number;
  totalCustomerPayables: number;
  feedStockAlerts: number;
  connectedDevicesCount: number;
  offlineDevicesCount: number;
}

export interface StaffShiftSessionSummary {
  id: string;
  sessionCode: string;
  organizationId?: string | null;
  centerId?: string | null;
  date: string;
  shift: string;
  status: string;
  unitConsistency: QuantityUnitConsistency;
  quantityUnitSuffix: 'kg' | 'L' | null;
  isQuantityAggregateSafe: boolean;
  totalQuantity: number | null;
  transactionCount: number;
  openedAt?: string;
  closedAt?: string;
}

export interface UpcomingActivityItem {
  id: string;
  kind: 'clock' | 'task';
  titleKey:
    | 'dashboardActivityOpenShift'
    | 'dashboardActivityLatestShift'
    | 'dashboardActivityPendingFarmers'
    | 'dashboardActivityPayables'
    | 'dashboardActivityLowStock'
    | 'dashboardActivityDevicesNotOnline';
  detail: string;
  appendEntriesLabel?: boolean;
  badgeType: 'today' | 'review' | 'open';
  route?: string;
}

export function toFiniteNumber(val: unknown, fallback = 0): number {
  const num = Number(val);
  return Number.isFinite(num) ? num : fallback;
}

export function formatIndianInteger(value: number, locale?: CustomerLocale): string {
  const activeLocale = locale ?? useCustomerLanguageStore.getState().locale;
  return formatLocalizedInteger(toFiniteNumber(value, 0), activeLocale);
}

/**
 * Formats an aggregated milk quantity as a neutral locale-grouped numeric string
 * without appending a unit (`L` or `kg`), because `milk_collections.net_weight` sums
 * rows with mixed `KG` and `LITERS` write paths and `/dashboard/metrics` does not
 * return an authoritative uniform unit or density conversion.
 */
export function formatMilkQuantity(value: number, locale?: CustomerLocale): string {
  const clean = toFiniteNumber(value, 0);
  const rounded = Math.round(clean * 10) / 10;
  const hasFraction = Math.abs(rounded - Math.round(rounded)) >= 0.05;
  const activeLocale = locale ?? useCustomerLanguageStore.getState().locale;
  return formatLocalizedNumber(rounded, activeLocale, {
    minimumFractionDigits: hasFraction ? 1 : 0,
    maximumFractionDigits: hasFraction ? 1 : 0,
  });
}

export function formatInrCurrency(value: number, locale?: CustomerLocale): string {
  const rounded = Math.round(toFiniteNumber(value, 0));
  const activeLocale = locale ?? useCustomerLanguageStore.getState().locale;
  return formatLocalizedCurrency(rounded, activeLocale, {
    decimals: 0,
    spaceAfterSymbol: true,
  });
}

function normalizeSingleUnitToken(raw: unknown): 'KG' | 'LITERS' | 'MIXED' | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  if (upper === 'KG' || upper === 'KGS' || upper === 'KILOGRAM' || upper === 'KILOGRAMS') {
    return 'KG';
  }
  if (upper === 'LITER' || upper === 'LITERS' || upper === 'LITRE' || upper === 'LITRES' || upper === 'L') {
    return 'LITERS';
  }
  if (upper === 'MIXED' || upper === 'MULTIPLE') {
    return 'MIXED';
  }
  return null;
}

/**
 * Fail-closed guard for aggregated milk quantity payloads (`milk_collections.net_weight`).
 *
 * Current backend `/dashboard/metrics` and `/collections/sessions` sum `net_weight` across
 * mixed `KG` and `LITERS` ingestion paths without returning row-level unit consistency or
 * density conversions. Aggregate numeric totals are exposed ONLY when an API contract
 * explicitly proves uniform row-level units (`measurementUnits: [single]` or
 * `unitConsistent === true` with an unambiguous `measurementUnit`). Otherwise returns
 * `isSafeAggregate: false` so mixed-unit totals remain hidden.
 */
export function resolveQuantityUnitConsistency(
  primary: any,
  secondary?: any
): QuantityUnitGuardResult {
  const candidates = [primary, secondary].filter((x) => x && typeof x === 'object');

  for (const obj of candidates) {
    if (
      obj.isUnitUniform === false ||
      obj.unitConsistent === false ||
      obj.mixedUnits === true ||
      normalizeSingleUnitToken(obj.measurementUnit) === 'MIXED'
    ) {
      return {
        consistency: 'MIXED',
        displayUnitSuffix: null,
        isSafeAggregate: false,
      };
    }

    if (Array.isArray(obj.measurementUnits) && obj.measurementUnits.length > 0) {
      const normalizedSet = new Set<'KG' | 'LITERS' | 'MIXED'>();
      let hasUnknown = false;
      for (const entry of obj.measurementUnits) {
        const u = normalizeSingleUnitToken(entry);
        if (!u) {
          hasUnknown = true;
        } else {
          normalizedSet.add(u);
        }
      }
      if (normalizedSet.has('MIXED') || normalizedSet.size > 1) {
        return { consistency: 'MIXED', displayUnitSuffix: null, isSafeAggregate: false };
      }
      if (hasUnknown || normalizedSet.size === 0) {
        return { consistency: 'UNKNOWN', displayUnitSuffix: null, isSafeAggregate: false };
      }
      const single = Array.from(normalizedSet)[0];
      return single === 'KG'
        ? { consistency: 'UNIFORM_KG', displayUnitSuffix: 'kg', isSafeAggregate: true }
        : { consistency: 'UNIFORM_LITERS', displayUnitSuffix: 'L', isSafeAggregate: true };
    }

    const explicitUniformFlag = obj.unitConsistent === true || obj.isUnitUniform === true;
    const unitToken = normalizeSingleUnitToken(obj.measurementUnit);
    if (explicitUniformFlag && unitToken === 'KG') {
      return { consistency: 'UNIFORM_KG', displayUnitSuffix: 'kg', isSafeAggregate: true };
    }
    if (explicitUniformFlag && unitToken === 'LITERS') {
      return { consistency: 'UNIFORM_LITERS', displayUnitSuffix: 'L', isSafeAggregate: true };
    }
  }

  return {
    consistency: 'UNKNOWN',
    displayUnitSuffix: null,
    isSafeAggregate: false,
  };
}

/**
 * Normalizes real `GET /api/v1/dashboard/metrics` response payload safely without
 * inventing or exposing mathematically invalid mixed-unit totals.
 */
export function parseDashboardMetricsPayload(raw: any): StaffDashboardMetrics {
  const d = raw?.data ?? raw ?? {};
  const todayColl = d.todayCollection ?? {};
  const cust = d.customers ?? {};
  const profile = d.dairyProfile ?? {};
  const finance = d.finance ?? {};
  const inv = d.inventory ?? {};
  const sys = d.systemStatus ?? d.deviceStatus ?? {};
  const unitGuard = resolveQuantityUnitConsistency(todayColl, d);

  const rawTotal = toFiniteNumber(todayColl.totalLiters ?? d.todayTotalMilkQtyKg, 0);
  const rawCow = toFiniteNumber(todayColl.cowLiters ?? d.todayCowMilkQtyKg, 0);
  const rawBuffalo = toFiniteNumber(todayColl.buffaloLiters ?? d.todayBuffaloMilkQtyKg, 0);

  return {
    dairyName: typeof profile.name === 'string' ? profile.name : null,
    dairyCode: typeof profile.code === 'string' ? profile.code : null,
    subscriptionName: typeof profile.subscription === 'string' ? profile.subscription : null,
    subscriptionStatus:
      typeof profile.subscriptionStatus === 'string' ? profile.subscriptionStatus : null,
    businessDate: typeof profile.businessDate === 'string' ? profile.businessDate : null,
    timezone: typeof profile.timezone === 'string' ? profile.timezone : null,
    serverTime: typeof profile.serverTime === 'string' ? profile.serverTime : null,
    unitConsistency: unitGuard.consistency,
    quantityUnitSuffix: unitGuard.displayUnitSuffix,
    isQuantityAggregateSafe: unitGuard.isSafeAggregate,
    todayTotalQuantity: unitGuard.isSafeAggregate ? rawTotal : null,
    todayCowQuantity: unitGuard.isSafeAggregate ? rawCow : null,
    todayBuffaloQuantity: unitGuard.isSafeAggregate ? rawBuffalo : null,
    todayTransactionCount: toFiniteNumber(
      todayColl.transactionCount ?? d.todayTotalCollections,
      0
    ),
    todayTotalAmount: toFiniteNumber(
      todayColl.totalAmount ?? d.todayTotalMilkValue,
      0
    ),
    activeFarmersCount: toFiniteNumber(
      cust.activeCustomers ?? d.activeFarmersCount ?? d.activeCustomersCount,
      0
    ),
    totalCustomersCount: toFiniteNumber(cust.totalCustomers, 0),
    pendingApprovals: toFiniteNumber(
      cust.pendingApprovals ?? d.pendingCustomerRegistrations,
      0
    ),
    totalApprovedCustomers: toFiniteNumber(
      cust.totalApprovedCustomers ?? cust.activeCustomers ?? d.activeFarmersCount,
      0
    ),
    deliveredCount: toFiniteNumber(cust.deliveredCount, 0),
    totalCustomerPayables: toFiniteNumber(
      finance.pendingCustomerBalances ?? d.totalCustomerPayables,
      0
    ),
    feedStockAlerts: toFiniteNumber(
      inv.lowStockItemCount ?? d.feedStockAlerts,
      0
    ),
    connectedDevicesCount: toFiniteNumber(
      sys.connectedDevicesCount ?? sys.online,
      0
    ),
    offlineDevicesCount: toFiniteNumber(
      sys.offlineDevicesCount ?? sys.inactive,
      0
    ),
  };
}

export function parseShiftSessionsPayload(raw: any): StaffShiftSessionSummary[] {
  const list = Array.isArray(raw?.data) ? raw.data : Array.isArray(raw) ? raw : [];
  return list
    .filter((item: any) => item && (item.id || item.sessionId))
    .map((item: any) => {
      const unitGuard = resolveQuantityUnitConsistency(item.totals, item);
      const rawSessionTotal = toFiniteNumber(item.totals?.totalLiters ?? item.totalLiters, 0);
      return {
        id: String(item.id || item.sessionId),
        sessionCode: String(item.sessionId || item.sessionCode || 'SHIFT'),
        date: String(item.date || item.businessDate || '').slice(0, 10),
        shift: String(item.shift || '').toUpperCase(),
        status: String(item.status || '').toUpperCase(),
        unitConsistency: unitGuard.consistency,
        quantityUnitSuffix: unitGuard.displayUnitSuffix,
        isQuantityAggregateSafe: unitGuard.isSafeAggregate,
        totalQuantity: unitGuard.isSafeAggregate ? rawSessionTotal : null,
        transactionCount: toFiniteNumber(
          item.totals?.transactionCount ?? item.transactionCount,
          0
        ),
        openedAt: typeof item.openedAt === 'string' ? item.openedAt : undefined,
        closedAt: typeof item.closedAt === 'string' ? item.closedAt : undefined,
      };
    });
}

/**
 * Builds Upcoming Activities strictly from real, permission-authorized backend responses.
 * Returns zero items when no genuine active sessions or pending actions exist.
 */
export function buildUpcomingActivities(params: {
  metrics?: StaffDashboardMetrics | null;
  sessions?: StaffShiftSessionSummary[] | null;
  permissions?: readonly string[] | null;
}): UpcomingActivityItem[] {
  const { metrics, sessions, permissions } = params;
  const items: UpcomingActivityItem[] = [];

  const openSession = (sessions || []).find((s) => s.status === 'OPEN');
  const todaySession =
    openSession ||
    (metrics?.businessDate
      ? (sessions || []).find((s) => s.date === metrics.businessDate)
      : (sessions || [])[0]);

  if (todaySession && canAccessStaffModule(permissions, 'milk-collection')) {
    const shiftLabel = todaySession.shift || 'SHIFT';
    const txnCountText = formatIndianInteger(todaySession.transactionCount);
    const metricText =
      todaySession.isQuantityAggregateSafe &&
      todaySession.totalQuantity !== null &&
      todaySession.quantityUnitSuffix
        ? `${formatMilkQuantity(todaySession.totalQuantity)} ${todaySession.quantityUnitSuffix} · ${txnCountText}`
        : txnCountText;
    items.push({
      id: `shift-${todaySession.id}`,
      kind: 'clock',
      titleKey:
        todaySession.status === 'OPEN'
          ? 'dashboardActivityOpenShift'
          : 'dashboardActivityLatestShift',
      detail: `${shiftLabel} (${todaySession.sessionCode}) · ${metricText}`,
      appendEntriesLabel: true,
      badgeType: todaySession.status === 'OPEN' ? 'open' : 'today',
      route: '/(staff)/module/milk-collection',
    });
  }

  if (
    metrics &&
    metrics.pendingApprovals > 0 &&
    canAccessStaffModule(permissions, 'farmers')
  ) {
    items.push({
      id: 'pending-farmers',
      kind: 'task',
      titleKey: 'dashboardActivityPendingFarmers',
      detail: `${formatIndianInteger(metrics.pendingApprovals)}`,
      badgeType: 'review',
      route: '/(staff)/module/farmers',
    });
  }

  const canViewFinance =
    canAccessStaffModule(permissions, 'billing-payments') ||
    canAccessStaffModule(permissions, 'ledger');
  if (metrics && metrics.totalCustomerPayables > 0 && canViewFinance) {
    items.push({
      id: 'farmer-payables',
      kind: 'task',
      titleKey: 'dashboardActivityPayables',
      detail: formatInrCurrency(metrics.totalCustomerPayables),
      badgeType: 'today',
      route: canAccessStaffModule(permissions, 'billing-payments')
        ? '/(staff)/module/billing-payments'
        : '/(staff)/module/ledger',
    });
  }

  if (
    metrics &&
    metrics.feedStockAlerts > 0 &&
    canAccessStaffModule(permissions, 'stock-inventory')
  ) {
    items.push({
      id: 'low-feed-stock',
      kind: 'task',
      titleKey: 'dashboardActivityLowStock',
      detail: `${formatIndianInteger(metrics.feedStockAlerts)}`,
      badgeType: 'review',
      route: '/(staff)/module/stock-inventory',
    });
  }

  if (
    metrics &&
    metrics.offlineDevicesCount > 0 &&
    hasEffectivePermission(permissions, [
      'devices:read',
      'devices:manage',
      'hardware:kiosk_read',
    ])
  ) {
    items.push({
      id: 'devices-not-online',
      kind: 'clock',
      titleKey: 'dashboardActivityDevicesNotOnline',
      detail: `${formatIndianInteger(metrics.offlineDevicesCount)}`,
      badgeType: 'review',
      route: canAccessStaffModule(permissions, 'settings')
        ? '/(staff)/module/settings'
        : undefined,
    });
  }

  return items;
}

export interface UseStaffDashboardOptions {
  fetchMetrics?: boolean;
  fetchSessions?: boolean;
}

export function useStaffDashboard(enabled = true, options?: UseStaffDashboardOptions) {
  const { session } = useAuth();
  const permissions = session?.permissions;
  const isStaffSession = Boolean(
    enabled && session?.token && canAccessRouteGroup(session, '(staff)')
  );

  const dataScope = resolveStaffDataScope(session);
  const allowMetricsFetch = options?.fetchMetrics ?? true;
  const allowSessionsFetch = options?.fetchSessions ?? true;
  // Both org-wide endpoints require explicit verified organization-wide scope plus permissions;
  // center-scoped staff never query unscoped organization metrics or full org session lists.
  const metricsAllowed =
    isStaffSession && dataScope.isOrganizationWide && canAccessDashboardMetrics(permissions);
  const sessionsAllowed =
    isStaffSession && dataScope.isOrganizationWide && canReadOrgShiftSessionsList(permissions);
  const shouldFetchMetrics = metricsAllowed && allowMetricsFetch;
  const shouldFetchSessions = sessionsAllowed && allowSessionsFetch;

  const metricsQuery = useQuery<StaffDashboardMetrics>({
    queryKey: ['staff-dashboard', 'metrics', session?.dairyId, dataScope.verifiedCenterId],
    queryFn: async () => {
      const res = await apiClient.get('/dashboard/metrics', {
        params: dataScope.verifiedCenterId ? { centerId: dataScope.verifiedCenterId } : undefined,
      });
      return parseDashboardMetricsPayload(res.data);
    },
    enabled: shouldFetchMetrics,
    staleTime: 15_000,
  });

  const sessionsQuery = useQuery<StaffShiftSessionSummary[]>({
    queryKey: ['staff-dashboard', 'sessions', session?.dairyId, dataScope.verifiedCenterId],
    queryFn: async () => {
      const res = await apiClient.get('/collections/sessions');
      return parseShiftSessionsPayload(res.data);
    },
    enabled: shouldFetchSessions,
    staleTime: 15_000,
  });

  const refetchAll = useCallback(async () => {
    const tasks: Promise<unknown>[] = [];
    if (shouldFetchMetrics) {
      tasks.push(metricsQuery.refetch());
    }
    if (shouldFetchSessions) {
      tasks.push(sessionsQuery.refetch());
    }
    await Promise.all(tasks);
  }, [shouldFetchMetrics, shouldFetchSessions, metricsQuery, sessionsQuery]);

  const upcomingActivities = buildUpcomingActivities({
    metrics: metricsQuery.data,
    sessions: sessionsQuery.data,
    permissions,
  });

  return {
    dataScope,
    metrics: metricsQuery.data ?? null,
    sessions: sessionsQuery.data ?? [],
    upcomingActivities,
    metricsAllowed,
    sessionsAllowed,
    isLoadingMetrics: shouldFetchMetrics && metricsQuery.isLoading,
    isFetchingMetrics: shouldFetchMetrics && metricsQuery.isFetching,
    isMetricsError: shouldFetchMetrics && metricsQuery.isError,
    metricsError: metricsQuery.error,
    isLoadingSessions: shouldFetchSessions && sessionsQuery.isLoading,
    isSessionsError: shouldFetchSessions && sessionsQuery.isError,
    refetchAll,
  };
}
