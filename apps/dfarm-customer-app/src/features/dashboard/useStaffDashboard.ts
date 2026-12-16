import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '../../services/api-client';
import { useAuth } from '../auth/useAuth';
import {
  canAccessDashboardMetrics,
  canAccessStaffModule,
  canReadShiftSessions,
  hasEffectivePermission,
} from '../auth/unified/permissions';
import { canAccessRouteGroup } from '../auth/unified/routeGuard';

export interface StaffDashboardMetrics {
  dairyName: string | null;
  dairyCode: string | null;
  subscriptionName: string | null;
  subscriptionStatus: string | null;
  businessDate: string | null;
  timezone: string | null;
  serverTime: string | null;
  todayTotalLiters: number;
  todayCowLiters: number;
  todayBuffaloLiters: number;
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
  date: string;
  shift: string;
  status: string;
  totalLiters: number;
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
    | 'dashboardActivityOfflineStations';
  detail: string;
  badgeType: 'today' | 'review' | 'open';
  route?: string;
}

export function toFiniteNumber(val: unknown, fallback = 0): number {
  const num = Number(val);
  return Number.isFinite(num) ? num : fallback;
}

export function formatIndianInteger(value: number): string {
  const rounded = Math.round(toFiniteNumber(value, 0));
  try {
    return new Intl.NumberFormat('en-IN').format(rounded);
  } catch {
    return String(rounded);
  }
}

export function formatMilkLiters(value: number): string {
  const clean = toFiniteNumber(value, 0);
  const rounded = Math.round(clean * 10) / 10;
  const hasFraction = Math.abs(rounded - Math.round(rounded)) >= 0.05;
  try {
    const formatted = new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: hasFraction ? 1 : 0,
      maximumFractionDigits: hasFraction ? 1 : 0,
    }).format(rounded);
    return `${formatted} L`;
  } catch {
    return `${rounded} L`;
  }
}

export function formatInrCurrency(value: number): string {
  const rounded = Math.round(toFiniteNumber(value, 0));
  try {
    const formatted = new Intl.NumberFormat('en-IN').format(rounded);
    return `₹ ${formatted}`;
  } catch {
    return `₹ ${rounded}`;
  }
}

/**
 * Normalizes real `GET /api/v1/dashboard/metrics` response payload safely without
 * inventing or extrapolating unreturned metrics.
 */
export function parseDashboardMetricsPayload(raw: any): StaffDashboardMetrics {
  const d = raw?.data ?? raw ?? {};
  const todayColl = d.todayCollection ?? {};
  const cust = d.customers ?? {};
  const profile = d.dairyProfile ?? {};
  const finance = d.finance ?? {};
  const inv = d.inventory ?? {};
  const sys = d.systemStatus ?? d.deviceStatus ?? {};

  return {
    dairyName: typeof profile.name === 'string' ? profile.name : null,
    dairyCode: typeof profile.code === 'string' ? profile.code : null,
    subscriptionName: typeof profile.subscription === 'string' ? profile.subscription : null,
    subscriptionStatus:
      typeof profile.subscriptionStatus === 'string' ? profile.subscriptionStatus : null,
    businessDate: typeof profile.businessDate === 'string' ? profile.businessDate : null,
    timezone: typeof profile.timezone === 'string' ? profile.timezone : null,
    serverTime: typeof profile.serverTime === 'string' ? profile.serverTime : null,
    todayTotalLiters: toFiniteNumber(
      todayColl.totalLiters ?? d.todayTotalMilkQtyKg,
      0
    ),
    todayCowLiters: toFiniteNumber(
      todayColl.cowLiters ?? d.todayCowMilkQtyKg,
      0
    ),
    todayBuffaloLiters: toFiniteNumber(
      todayColl.buffaloLiters ?? d.todayBuffaloMilkQtyKg,
      0
    ),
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
    .map((item: any) => ({
      id: String(item.id || item.sessionId),
      sessionCode: String(item.sessionId || item.sessionCode || 'SHIFT'),
      date: String(item.date || item.businessDate || '').slice(0, 10),
      shift: String(item.shift || '').toUpperCase(),
      status: String(item.status || '').toUpperCase(),
      totalLiters: toFiniteNumber(item.totals?.totalLiters ?? item.totalLiters, 0),
      transactionCount: toFiniteNumber(
        item.totals?.transactionCount ?? item.transactionCount,
        0
      ),
      openedAt: typeof item.openedAt === 'string' ? item.openedAt : undefined,
      closedAt: typeof item.closedAt === 'string' ? item.closedAt : undefined,
    }));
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
    const metricText = `${formatMilkLiters(todaySession.totalLiters)} · ${formatIndianInteger(
      todaySession.transactionCount
    )}`;
    items.push({
      id: `shift-${todaySession.id}`,
      kind: 'clock',
      titleKey:
        todaySession.status === 'OPEN'
          ? 'dashboardActivityOpenShift'
          : 'dashboardActivityLatestShift',
      detail: `${shiftLabel} (${todaySession.sessionCode}) · ${metricText}`,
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
      id: 'offline-stations',
      kind: 'clock',
      titleKey: 'dashboardActivityOfflineStations',
      detail: `${formatIndianInteger(metrics.offlineDevicesCount)}`,
      badgeType: 'review',
      route: canAccessStaffModule(permissions, 'settings')
        ? '/(staff)/module/settings'
        : undefined,
    });
  }

  return items;
}

export function useStaffDashboard(enabled = true) {
  const { session } = useAuth();
  const permissions = session?.permissions;
  const isStaffSession = Boolean(
    enabled && session?.token && canAccessRouteGroup(session, '(staff)')
  );

  const metricsAllowed = isStaffSession && canAccessDashboardMetrics(permissions);
  const sessionsAllowed = isStaffSession && canReadShiftSessions(permissions);

  const metricsQuery = useQuery<StaffDashboardMetrics>({
    queryKey: ['staff-dashboard', 'metrics', session?.dairyId, session?.centerId],
    queryFn: async () => {
      const res = await apiClient.get('/dashboard/metrics', {
        params: session?.centerId ? { centerId: session.centerId } : undefined,
      });
      return parseDashboardMetricsPayload(res.data);
    },
    enabled: metricsAllowed,
    staleTime: 15_000,
  });

  const sessionsQuery = useQuery<StaffShiftSessionSummary[]>({
    queryKey: ['staff-dashboard', 'sessions', session?.dairyId, session?.centerId],
    queryFn: async () => {
      const res = await apiClient.get('/collections/sessions');
      return parseShiftSessionsPayload(res.data);
    },
    enabled: sessionsAllowed,
    staleTime: 15_000,
  });

  const refetchAll = useCallback(async () => {
    const tasks: Promise<unknown>[] = [];
    if (metricsAllowed) {
      tasks.push(metricsQuery.refetch());
    }
    if (sessionsAllowed) {
      tasks.push(sessionsQuery.refetch());
    }
    await Promise.all(tasks);
  }, [metricsAllowed, sessionsAllowed, metricsQuery, sessionsQuery]);

  const upcomingActivities = buildUpcomingActivities({
    metrics: metricsQuery.data,
    sessions: sessionsQuery.data,
    permissions,
  });

  return {
    metrics: metricsQuery.data ?? null,
    sessions: sessionsQuery.data ?? [],
    upcomingActivities,
    metricsAllowed,
    sessionsAllowed,
    isLoadingMetrics: metricsAllowed && metricsQuery.isLoading,
    isFetchingMetrics: metricsAllowed && metricsQuery.isFetching,
    isMetricsError: metricsAllowed && metricsQuery.isError,
    metricsError: metricsQuery.error,
    isLoadingSessions: sessionsAllowed && sessionsQuery.isLoading,
    isSessionsError: sessionsAllowed && sessionsQuery.isError,
    refetchAll,
  };
}
