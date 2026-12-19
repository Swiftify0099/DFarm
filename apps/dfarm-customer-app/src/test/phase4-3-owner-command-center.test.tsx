import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockStore: Record<string, string> = {};
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockCheckConnection = jest.fn(async () => {});
let mockWindowWidth = 390;
let mockConnectivityStatus: 'ONLINE' | 'CHECKING' | 'OFFLINE' = 'ONLINE';
const capturedHandlers = new Map<string, () => unknown>();

jest.mock('react-native', () => {
  const React = require('react');
  const flatten = (style: any): Record<string, any> => {
    if (!style) return {};
    if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
    return typeof style === 'object' ? style : {};
  };
  const makeHost = (tag: string) => {
    const Comp = React.forwardRef((props: any, _ref: any) => {
      const { children, style, onPress, testID, accessibilityLabel, ...rest } = props || {};
      if (typeof onPress === 'function') {
        if (testID) capturedHandlers.set(testID, onPress);
        if (accessibilityLabel) capturedHandlers.set(`a11y:${accessibilityLabel}`, onPress);
      }
      const resolvedStyle = typeof style === 'function' ? style({ pressed: false }) : style;
      return React.createElement(
        tag,
        {
          ...rest,
          'data-testid': testID,
          'data-style': JSON.stringify(flatten(resolvedStyle)),
        },
        typeof children === 'function' ? children({ pressed: false }) : children
      );
    });
    Comp.displayName = tag;
    return Comp;
  };
  return {
    View: makeHost('rn-view'),
    Image: makeHost('rn-image'),
    Text: makeHost('rn-text'),
    TextInput: makeHost('rn-text-input'),
    Pressable: makeHost('rn-pressable'),
    ScrollView: makeHost('rn-scroll-view'),
    RefreshControl: () => null,
    ActivityIndicator: makeHost('rn-activity-indicator'),
    Modal: ({ visible, children }: any) =>
      visible ? React.createElement('rn-modal', null, children) : null,
    TouchableWithoutFeedback: ({ children }: any) =>
      React.createElement('rn-touchable', null, children),
    SafeAreaView: makeHost('rn-safe-area-view'),
    useWindowDimensions: () => ({ width: mockWindowWidth, height: 844, scale: 2, fontScale: 1 }),
    AppState: {
      currentState: 'active',
      addEventListener: jest.fn(() => ({ remove: jest.fn() })),
    },
    Platform: { OS: 'android', Version: '14' },
    StyleSheet: {
      create: <T extends Record<string, any>>(styles: T): T => styles,
      flatten,
      absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    },
  };
});

jest.mock('react-native-svg', () => {
  const React = require('react');
  const makeSvg = (tag: string) => (props: any) => React.createElement(tag, props, props?.children);
  return {
    __esModule: true,
    default: makeSvg('svg-root'),
    Svg: makeSvg('svg-root'),
    Path: makeSvg('svg-path'),
    Circle: makeSvg('svg-circle'),
    Rect: makeSvg('svg-rect'),
    Ellipse: makeSvg('svg-ellipse'),
    G: makeSvg('svg-g'),
    Defs: makeSvg('svg-defs'),
    LinearGradient: makeSvg('svg-linear-gradient'),
    RadialGradient: makeSvg('svg-radial-gradient'),
    Stop: makeSvg('svg-stop'),
  };
});

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { isDevice: true, deviceName: 'Pixel 8', expoConfig: { version: '1.0.0' } },
}));

jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(async (k: string, v: string) => {
    mockStore[k] = v;
  }),
  getItemAsync: jest.fn(async (k: string) => mockStore[k] ?? null),
  deleteItemAsync: jest.fn(async (k: string) => {
    delete mockStore[k];
  }),
}));

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  return {
    SafeAreaView: (props: any) => React.createElement('rn-safe-area-view', props, props?.children),
  };
});

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    back: jest.fn(),
  }),
}));

jest.mock('../features/realtime/useStaffConnectivity', () => ({
  useStaffConnectivity: () => ({
    status: mockConnectivityStatus,
    lastCheckedAt: '2026-12-16T04:00:00.000Z',
    latencyMs: mockConnectivityStatus === 'ONLINE' ? 28 : null,
    isSyncingQueries: false,
    checkConnection: mockCheckConnection,
  }),
}));

jest.mock('../features/devices/useMobileDevices', () => ({
  useMobileDevices: () => ({
    activeDevices: [],
    revokedDevices: [],
    alerts: [],
    unreadAlertsCount: 2,
    maxDevices: 2,
    isLoadingDevices: false,
    refetchDevices: jest.fn(),
  }),
}));

import { apiClient } from '../services/api-client';
import * as AuthHookModule from '../features/auth/useAuth';
import * as UnifiedAuthHookModule from '../features/auth/unified/useUnifiedAuth';
import * as LanguageModule from '../features/i18n/useCustomerLanguage';
const { getTranslationDictionaries, useCustomerLanguageStore } = LanguageModule;
import {
  BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE,
  DASHBOARD_METRICS_PERMISSIONS,
  OWNER_COMMAND_TILES,
  canAccessDashboardMetrics,
  canReadShiftSessions,
  getVisibleOwnerCommandTiles,
} from '../features/auth/unified/permissions';
import {
  buildUpcomingActivities,
  formatMilkQuantity,
  parseDashboardMetricsPayload,
  parseShiftSessionsPayload,
  resolveQuantityUnitConsistency,
  useStaffDashboard,
} from '../features/dashboard/useStaffDashboard';
import StaffHomeScreen from '../app/(staff)/index';

function mockStaffAuthSession(role: string, permissions: readonly string[], fullName = 'Ramesh Patil') {
  const session = {
    token: 'staff-jwt-tok',
    actorType: 'STAFF',
    role,
    status: 'APPROVED',
    fullName,
    dairyId: '11111111-1111-4111-8111-111111111111',
    dairyName: 'Green Valley Dairy',
    dairyCode: 'GVD-01',
    centerId: null,
    centerName: null,
    permissions: [...permissions],
    identityEstablished: true,
  };
  jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
    session,
    isLoadingSession: false,
    memberships: [],
    isLoadingMemberships: false,
    isMembershipsError: false,
    membershipsError: null,
    refetchMemberships: jest.fn() as any,
    requestOtp: jest.fn() as any,
    isRequestingOtp: false,
    verifyOtp: jest.fn() as any,
    isVerifyingOtp: false,
    switchDairy: jest.fn() as any,
    isSwitchingDairy: false,
    logout: jest.fn() as any,
  } as any);
  jest.spyOn(UnifiedAuthHookModule, 'useUnifiedAuth').mockReturnValue({
    availableContexts: {
      success: true,
      personId: 'person-1',
      routingDecision: 'DIRECT_STAFF_DASHBOARD',
      contexts: [],
      selectableContexts: [],
      activeDevicesCount: 1,
      maxDevices: 2,
      unreadAlertsCount: 2,
    },
    isLoadingContexts: false,
    refetchContexts: jest.fn() as any,
    requestUnifiedOtp: jest.fn() as any,
    isRequestingOtp: false,
    verifyUnifiedOtp: jest.fn() as any,
    isVerifyingOtp: false,
    selectContext: jest.fn() as any,
    isSelectingContext: false,
    validateStaffInvite: jest.fn() as any,
    isValidatingInvite: false,
    activateStaffInvite: jest.fn() as any,
    isActivatingInvite: false,
  } as any);
  return session;
}

describe('Phase 4.3 — Owner Command Center Dashboard', () => {
  beforeEach(() => {
    for (const k of Object.keys(mockStore)) delete mockStore[k];
    capturedHandlers.clear();
    mockPush.mockReset();
    mockReplace.mockReset();
    mockCheckConnection.mockReset();
    mockWindowWidth = 390;
    mockConnectivityStatus = 'ONLINE';
    useCustomerLanguageStore.getState().setLocale('en');
    jest.restoreAllMocks();
  });

  it('renders all 7 prototype sections in strict order for DAIRY_OWNER and navigates authorized tiles cleanly', async () => {
    mockStaffAuthSession(
      'DAIRY_OWNER',
      BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.DAIRY_OWNER!,
      'Ramesh Patil'
    );

    const metricsPayload = {
      success: true,
      data: {
        dairyProfile: {
          name: 'Green Valley Dairy',
          code: 'GVD-01',
          businessDate: '2026-12-16',
          timezone: 'Asia/Kolkata',
        },
        todayCollection: {
          totalLiters: 1248,
          cowLiters: 740,
          buffaloLiters: 508,
          transactionCount: 94,
          totalAmount: 124850,
        },
        customers: {
          activeCustomers: 86,
          totalCustomers: 92,
          pendingApprovals: 3,
          totalApprovedCustomers: 86,
          deliveredCount: 74,
          notDeliveredCount: 12,
        },
        finance: { pendingCustomerBalances: 18450 },
        inventory: { totalProducts: 8, lowStockItemCount: 1 },
        systemStatus: { connectedDevicesCount: 2, offlineDevicesCount: 2 },
      },
    };
    const sessionsPayload = {
      success: true,
      count: 1,
      data: [
        {
          id: 'sess-1',
          sessionId: 'EV-20261216',
          date: '2026-12-16',
          shift: 'EVENING',
          status: 'OPEN',
          totals: { totalLiters: 412, transactionCount: 31, totalAmount: 24500 },
        },
      ],
    };

    const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/dashboard/metrics') return { data: metricsPayload } as any;
      if (url === '/collections/sessions') return { data: sessionsPayload } as any;
      throw new Error(`Unexpected GET ${url}`);
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <StaffHomeScreen />
      </QueryClientProvider>
    );

    // Fetch registered real React Query queries to populate live metrics & sessions
    const metricsQ = qc.getQueryCache().find({ queryKey: ['staff-dashboard', 'metrics', '11111111-1111-4111-8111-111111111111', null] });
    const sessionsQ = qc.getQueryCache().find({ queryKey: ['staff-dashboard', 'sessions', '11111111-1111-4111-8111-111111111111', null] });
    expect(metricsQ).toBeDefined();
    expect(sessionsQ).toBeDefined();
    await metricsQ!.fetch();
    await sessionsQ!.fetch();
    expect(getSpy).toHaveBeenCalledWith('/dashboard/metrics', { params: undefined });
    expect(getSpy).toHaveBeenCalledWith('/collections/sessions');

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <StaffHomeScreen />
      </QueryClientProvider>
    );

    // Verify exact 7 sections order: Brand Header -> Hero Banner -> KPI Row -> 12 Tiles -> Security Strip -> Upcoming Activities
    const headerIdx = html.indexOf('Smart Dairy. Prosperous Farmers.');
    const heroIdx = html.indexOf('data-testid="owner-hero-banner"');
    const kpiIdx = html.indexOf('data-testid="owner-kpi-row"');
    const gridIdx = html.indexOf('data-testid="owner-module-grid"');
    const secIdx = html.indexOf('data-testid="security-connectivity-strip"');
    const actIdx = html.indexOf('data-testid="upcoming-activities-card"');

    expect(headerIdx).toBeGreaterThan(-1);
    expect(heroIdx).toBeGreaterThan(headerIdx);
    expect(kpiIdx).toBeGreaterThan(heroIdx);
    expect(gridIdx).toBeGreaterThan(kpiIdx);
    expect(secIdx).toBeGreaterThan(gridIdx);
    expect(actIdx).toBeGreaterThan(secIdx);

    // Verify mixed/unknown aggregate quantities are hidden while independent valid metrics stay visible
    expect(html).toContain('Welcome Back!');
    expect(html).toContain('Ramesh Patil');
    expect(html).toContain('Today&#x27;s Milk Qty');
    expect(html).toContain('Mixed units');
    expect(html).toContain('Total unavailable');
    expect(html).toContain('data-testid="mixed-units-notice-banner"');
    expect(html).toContain('Mixed units — total unavailable.');
    expect(html).not.toContain('>1,248<');
    expect(html).not.toContain('1,248 L');
    expect(html).not.toContain('1,248 kg');
    expect(html).not.toContain('740');
    expect(html).not.toContain('508');
    expect(html).toContain('₹ 1,24,850');
    expect(html).toContain('86');
    expect(html).toContain('94 entries');
    expect(html).toContain('74/86 delivered');

    // Verify all 12 prototype command tiles rendered cleanly
    expect(OWNER_COMMAND_TILES).toHaveLength(12);
    for (const tile of OWNER_COMMAND_TILES) {
      expect(html).toContain(`data-testid="command-tile-${tile.key}"`);
    }
    expect(html).toContain('Milk Collection');
    expect(html).toContain('Billing &amp; Payments');
    expect(html).toContain('Retail &amp; Bulk Dispatch');
    expect(html).toContain('Ledger');
    expect(html).toContain('Help Center');

    // Verify Security & Connectivity strip reflects truthful online state + Refresh Status (never claims offline sync)
    expect(html).toContain('Your Data is Safe &amp; Secure');
    expect(html).toContain('Server Online · 28ms');
    expect(html).toContain('Refresh Status');
    expect(html).not.toContain('Sync Now');
    expect(html).not.toContain('Offline Kiosk Stations');

    // Verify genuine Upcoming Activities rows populated from APIs (shift hides unverified quantity total)
    expect(html).toContain('Open Shift: EVENING (EV-20261216) · 31 entries');
    expect(html).not.toContain('412');
    expect(html).toContain('Pending Farmer Approvals: 3');
    expect(html).toContain('Farmer Settlement Payable: ₹ 18,450');
    expect(html).toContain('Low Feed Stock Alerts: 1');
    expect(html).toContain('Devices Not Online: 2');

    // Verify module tile navigation goes through routeGuard to existing routes
    capturedHandlers.get('command-tile-milk-collection')?.();
    expect(mockPush).toHaveBeenCalledWith('/(staff)/module/milk-collection');
    capturedHandlers.get('command-tile-reports')?.();
    expect(mockPush).toHaveBeenCalledWith('/(staff)/analytics');
    capturedHandlers.get('command-tile-support')?.();
    expect(mockPush).toHaveBeenCalledWith('/(staff)/support');
    capturedHandlers.get('command-tile-help-center')?.();
    expect(mockPush).toHaveBeenCalledWith('/(staff)/support');

    // Refresh Status triggers genuine connectivity check + permitted dashboard refetches
    await capturedHandlers.get('refresh-status-button')?.();
    expect(mockCheckConnection).toHaveBeenCalledTimes(1);

    // Wide viewport switches cleanly to 4 columns & row KPI layout without error
    mockWindowWidth = 840;
    const wideHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <StaffHomeScreen />
      </QueryClientProvider>
    );
    expect(wideHtml).toContain('data-testid="owner-hero-banner"');
    expect(wideHtml).toContain('Mixed units');
    expect(wideHtml).not.toContain('>1,248<');

    qc.clear();
  });

  it('prevents COLLECTION_OPERATOR, REGISTRATION_OFFICER & empty custom roles from calling /dashboard/metrics and hides unauthorized tiles', async () => {
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValue({ data: { data: [] } } as any);

    // 1. COLLECTION_OPERATOR: lacks DASHBOARD_METRICS_PERMISSIONS, allowed sessions/read
    expect(
      canAccessDashboardMetrics(BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.COLLECTION_OPERATOR)
    ).toBe(false);
    expect(
      canReadShiftSessions(BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.COLLECTION_OPERATOR)
    ).toBe(true);

    mockStaffAuthSession(
      'COLLECTION_OPERATOR',
      BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.COLLECTION_OPERATOR!,
      'Vijay Mane'
    );
    const opQc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const opHtml = renderToStaticMarkup(
      <QueryClientProvider client={opQc}>
        <StaffHomeScreen />
      </QueryClientProvider>
    );

    const opMetricsQ = opQc.getQueryCache().find({ queryKey: ['staff-dashboard', 'metrics', '11111111-1111-4111-8111-111111111111', null] });
    expect(opMetricsQ?.isDisabled()).toBe(true);
    expect(getSpy).not.toHaveBeenCalledWith('/dashboard/metrics', expect.anything());

    expect(opHtml).toContain('Restricted');
    expect(opHtml).toContain('data-testid="command-tile-milk-collection"');
    expect(opHtml).toContain('data-testid="command-tile-farmers"');
    expect(opHtml).toContain('data-testid="command-tile-advances"');
    expect(opHtml).toContain('data-testid="command-tile-retail-dispatch"');
    expect(opHtml).not.toContain('data-testid="command-tile-billing-payments"');
    expect(opHtml).not.toContain('data-testid="command-tile-reports"');
    expect(opHtml).not.toContain('data-testid="command-tile-stock-inventory"');
    expect(opHtml).not.toContain('data-testid="command-tile-bonus-incentives"');
    expect(opHtml).not.toContain('data-testid="command-tile-settings"');
    expect(opHtml).not.toContain('data-testid="command-tile-ledger"');
    opQc.clear();

    // 2. REGISTRATION_OFFICER: neither metrics nor sessions permitted
    expect(
      canAccessDashboardMetrics(BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.REGISTRATION_OFFICER)
    ).toBe(false);
    expect(
      canReadShiftSessions(BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.REGISTRATION_OFFICER)
    ).toBe(false);

    mockStaffAuthSession(
      'REGISTRATION_OFFICER',
      BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.REGISTRATION_OFFICER!,
      'Asha Jadhav'
    );
    const regQc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const regHtml = renderToStaticMarkup(
      <QueryClientProvider client={regQc}>
        <StaffHomeScreen />
      </QueryClientProvider>
    );
    expect(regHtml).toContain('Restricted');
    expect(regHtml).toContain('Live metrics &amp; schedules require reports or session permissions');
    expect(regHtml).toContain('data-testid="command-tile-farmers"');
    expect(regHtml).toContain('data-testid="command-tile-support"');
    expect(regHtml).not.toContain('data-testid="command-tile-milk-collection"');
    expect(regHtml).not.toContain('data-testid="command-tile-billing-payments"');
    expect(regQc.getQueryCache().find({ queryKey: ['staff-dashboard', 'metrics', '11111111-1111-4111-8111-111111111111', null] })?.isDisabled()).toBe(true);
    expect(regQc.getQueryCache().find({ queryKey: ['staff-dashboard', 'sessions', '11111111-1111-4111-8111-111111111111', null] })?.isDisabled()).toBe(true);
    regQc.clear();

    // 3. Spoofed role label (DAIRY_OWNER) with EMPTY permissions: NO metrics fetch, 0 modules rendered
    mockStaffAuthSession('DAIRY_OWNER', [], 'Spoofed Owner');
    const emptyQc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const emptyHtml = renderToStaticMarkup(
      <QueryClientProvider client={emptyQc}>
        <StaffHomeScreen />
      </QueryClientProvider>
    );
    expect(emptyHtml).toContain('No Operational Modules Granted');
    expect(emptyHtml).toContain('Restricted');
    expect(getVisibleOwnerCommandTiles([])).toEqual([]);
    expect(emptyQc.getQueryCache().find({ queryKey: ['staff-dashboard', 'metrics', '11111111-1111-4111-8111-111111111111', null] })?.isDisabled()).toBe(true);
    emptyQc.clear();

    // 4. Custom role explicitly granted one DASHBOARD_METRICS_PERMISSIONS token IS authorized
    for (const perm of DASHBOARD_METRICS_PERMISSIONS) {
      expect(canAccessDashboardMetrics([perm])).toBe(true);
    }
    expect(getVisibleOwnerCommandTiles(['reports:dairy_read']).map((t) => t.key)).toEqual(['reports']);

    // Verify ACCOUNTANT sees finance modules + metrics but NO stock/settings
    const accTiles = getVisibleOwnerCommandTiles(
      BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.ACCOUNTANT
    ).map((t) => t.key);
    expect(accTiles).toContain('billing-payments');
    expect(accTiles).toContain('ledger');
    expect(accTiles).toContain('bonus-incentives');
    expect(accTiles).toContain('advances');
    expect(accTiles).not.toContain('stock-inventory');
    expect(accTiles).not.toContain('settings');

    // Verify SUPERVISOR & INVENTORY_MANAGER visibility differentiation
    const supTiles = getVisibleOwnerCommandTiles(
      BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.SUPERVISOR
    ).map((t) => t.key);
    expect(supTiles).toContain('milk-collection');
    expect(supTiles).not.toContain('billing-payments');
    expect(supTiles).not.toContain('stock-inventory');

    const invTiles = getVisibleOwnerCommandTiles(
      BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.INVENTORY_MANAGER
    ).map((t) => t.key);
    expect(invTiles).toContain('stock-inventory');
    expect(invTiles).not.toContain('milk-collection');
    expect(invTiles).not.toContain('billing-payments');
  });

  it('renders honest loading, genuine empty zero-metrics, and API error retry states cleanly', async () => {
    mockStaffAuthSession(
      'DAIRY_OWNER',
      BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.DAIRY_OWNER!,
      'Ramesh Patil'
    );

    // 1. Loading state (metrics query pending -> KpiCard shows dash placeholders)
    mockConnectivityStatus = 'CHECKING';
    let capturedDash!: ReturnType<typeof useStaffDashboard>;
    function HookReader() {
      capturedDash = useStaffDashboard(true);
      return null;
    }
    const loadingQc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const loadingHtml = renderToStaticMarkup(
      <QueryClientProvider client={loadingQc}>
        <StaffHomeScreen />
      </QueryClientProvider>
    );
    expect(loadingHtml).toContain('Today&#x27;s Milk Qty');
    expect(loadingHtml).toContain('—');
    expect(loadingHtml).toContain('Checking Server…');
    expect(loadingHtml).toContain('Checking…');
    mockConnectivityStatus = 'ONLINE';
    loadingQc.clear();

    // 2. Genuine empty / zero-data backend response (0 L, Rs 0, 0 farmers, 0 activities)
    jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/dashboard/metrics') {
        return {
          data: {
            success: true,
            data: {
              dairyProfile: { name: 'New Dairy', businessDate: '2026-12-16' },
              todayCollection: { totalLiters: 0, cowLiters: 0, buffaloLiters: 0, transactionCount: 0, totalAmount: 0 },
              customers: { activeCustomers: 0, pendingApprovals: 0, totalApprovedCustomers: 0, deliveredCount: 0 },
              finance: { pendingCustomerBalances: 0 },
              inventory: { lowStockItemCount: 0 },
              systemStatus: { connectedDevicesCount: 0, offlineDevicesCount: 0 },
            },
          },
        } as any;
      }
      return { data: { success: true, data: [] } } as any;
    });

    const emptyDataQc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderToStaticMarkup(
      <QueryClientProvider client={emptyDataQc}>
        <HookReader />
      </QueryClientProvider>
    );
    await emptyDataQc.getQueryCache().find({ queryKey: ['staff-dashboard', 'metrics', '11111111-1111-4111-8111-111111111111', null] })?.fetch();
    await emptyDataQc.getQueryCache().find({ queryKey: ['staff-dashboard', 'sessions', '11111111-1111-4111-8111-111111111111', null] })?.fetch();

    const emptyDataHtml = renderToStaticMarkup(
      <QueryClientProvider client={emptyDataQc}>
        <StaffHomeScreen />
      </QueryClientProvider>
    );
    expect(emptyDataHtml).toContain('Mixed units');
    expect(emptyDataHtml).toContain('Total unavailable');
    expect(emptyDataHtml).not.toContain('>0 L<');
    expect(emptyDataHtml).not.toContain('>0 kg<');
    expect(emptyDataHtml).toContain('₹ 0');
    expect(emptyDataHtml).toContain('0 entries');
    expect(emptyDataHtml).toContain('0/0 delivered');
    expect(emptyDataHtml).toContain('No open shifts or pending operational tasks right now');
    expect(capturedDash.metricsAllowed).toBe(true);
    emptyDataQc.clear();

    // 3. API Error state renders honest Unavailable + Retry banner without fabricated numbers
    jest.spyOn(apiClient, 'get').mockRejectedValue(new Error('503 Service Unavailable'));
    const errQc = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
    renderToStaticMarkup(
      <QueryClientProvider client={errQc}>
        <StaffHomeScreen />
      </QueryClientProvider>
    );
    await errQc
      .getQueryCache()
      .find({ queryKey: ['staff-dashboard', 'metrics', '11111111-1111-4111-8111-111111111111', null] })
      ?.fetch()
      .catch(() => {});
    await errQc
      .getQueryCache()
      .find({ queryKey: ['staff-dashboard', 'sessions', '11111111-1111-4111-8111-111111111111', null] })
      ?.fetch()
      .catch(() => {});

    const errHtml = renderToStaticMarkup(
      <QueryClientProvider client={errQc}>
        <StaffHomeScreen />
      </QueryClientProvider>
    );
    expect(errHtml).toContain('Unavailable');
    expect(errHtml).toContain('data-testid="dashboard-metrics-error-banner"');
    expect(errHtml).toContain('Unable to load live activity summary right now');
    errQc.clear();

    // 4. Activity builder respects finance permission separation (SUPERVISOR does not see settlement payable activity)
    const parsedMetrics = parseDashboardMetricsPayload({
      todayCollection: { totalLiters: 100, transactionCount: 4, totalAmount: 5000 },
      customers: { activeCustomers: 10, pendingApprovals: 2 },
      finance: { pendingCustomerBalances: 9000 },
      inventory: { lowStockItemCount: 3 },
      systemStatus: { offlineDevicesCount: 1 },
    });
    const parsedSessions = parseShiftSessionsPayload({
      data: [{ id: 's1', sessionId: 'M-1', date: '2026-12-16', shift: 'MORNING', status: 'OPEN', totalLiters: 100, transactionCount: 4 }],
    });
    const supActivities = buildUpcomingActivities({
      metrics: parsedMetrics,
      sessions: parsedSessions,
      permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.SUPERVISOR,
    });
    expect(supActivities.map((a) => a.id)).toEqual(['shift-s1', 'pending-farmers', 'devices-not-online']);
    expect(supActivities.find((a) => a.id === 'devices-not-online')?.titleKey).toBe(
      'dashboardActivityDevicesNotOnline'
    );
    expect(supActivities.find((a) => a.id === 'shift-s1')?.detail).toBe('MORNING (M-1) · 4');
    expect(supActivities.find((a) => a.id === 'shift-s1')?.appendEntriesLabel).toBe(true);
  });

  it('Gate 4.3.1.2: hides mixed/unverified aggregate milk quantities, preserves independent metrics, and uses Devices Not Online + Refresh Status across EN/MR/KN', async () => {
    // 1. Fail-closed unit-consistency resolver matrix
    expect(resolveQuantityUnitConsistency({ totalLiters: 120 })).toEqual({
      consistency: 'UNKNOWN',
      displayUnitSuffix: null,
      isSafeAggregate: false,
    });
    expect(resolveQuantityUnitConsistency({ totalLiters: 120, measurementUnit: 'KG' })).toEqual({
      consistency: 'UNKNOWN',
      displayUnitSuffix: null,
      isSafeAggregate: false,
    });
    expect(
      resolveQuantityUnitConsistency({
        totalLiters: 120,
        measurementUnits: ['KG', 'LITERS'],
      })
    ).toEqual({
      consistency: 'MIXED',
      displayUnitSuffix: null,
      isSafeAggregate: false,
    });
    expect(
      resolveQuantityUnitConsistency({
        totalLiters: 120,
        measurementUnit: 'KG',
        unitConsistent: false,
      })
    ).toEqual({
      consistency: 'MIXED',
      displayUnitSuffix: null,
      isSafeAggregate: false,
    });
    expect(
      resolveQuantityUnitConsistency({
        totalLiters: 120,
        measurementUnit: 'KG',
        unitConsistent: true,
      })
    ).toEqual({
      consistency: 'UNIFORM_KG',
      displayUnitSuffix: 'kg',
      isSafeAggregate: true,
    });
    expect(
      resolveQuantityUnitConsistency({
        totalLiters: 120,
        measurementUnits: ['LITERS'],
      })
    ).toEqual({
      consistency: 'UNIFORM_LITERS',
      displayUnitSuffix: 'L',
      isSafeAggregate: true,
    });

    // Parsed metrics fail closed when mixed or unknown
    const mixedMetrics = parseDashboardMetricsPayload({
      todayCollection: {
        totalLiters: 999,
        cowLiters: 555,
        buffaloLiters: 444,
        transactionCount: 18,
        totalAmount: 42000,
        measurementUnits: ['KG', 'LITERS'],
      },
    });
    expect(mixedMetrics.isQuantityAggregateSafe).toBe(false);
    expect(mixedMetrics.unitConsistency).toBe('MIXED');
    expect(mixedMetrics.todayTotalQuantity).toBeNull();
    expect(mixedMetrics.todayCowQuantity).toBeNull();
    expect(mixedMetrics.todayBuffaloQuantity).toBeNull();
    expect(mixedMetrics.todayTransactionCount).toBe(18);
    expect(mixedMetrics.todayTotalAmount).toBe(42000);

    // Explicitly uniform metrics expose verified aggregate with explicit unit
    const uniformMetrics = parseDashboardMetricsPayload({
      todayCollection: {
        totalLiters: 310,
        cowLiters: 190,
        buffaloLiters: 120,
        transactionCount: 14,
        totalAmount: 19500,
        measurementUnit: 'KG',
        unitConsistent: true,
      },
    });
    expect(uniformMetrics.isQuantityAggregateSafe).toBe(true);
    expect(uniformMetrics.unitConsistency).toBe('UNIFORM_KG');
    expect(uniformMetrics.quantityUnitSuffix).toBe('kg');
    expect(uniformMetrics.todayTotalQuantity).toBe(310);
    expect(uniformMetrics.todayCowQuantity).toBe(190);
    expect(uniformMetrics.todayBuffaloQuantity).toBe(120);

    // 2. Translations across EN, MR, KN exist cleanly without misleading sync/kiosk claims
    const dicts = getTranslationDictionaries();
    for (const locale of ['en', 'mr', 'kn'] as const) {
      expect(dicts.dashboardKpiMilkLabel[locale]).toBeTruthy();
      expect(dicts.dashboardKpiMixedUnitsValue[locale]).toBeTruthy();
      expect(dicts.dashboardKpiMixedUnitsSub[locale]).toBeTruthy();
      expect(dicts.dashboardMixedUnitsNotice[locale]).toBeTruthy();
      expect(dicts.dashboardRefreshStatusBtn[locale]).toBeTruthy();
      expect(dicts.dashboardCheckingStatusBtn[locale]).toBeTruthy();
      expect(dicts.dashboardActivityDevicesNotOnline[locale]).toBeTruthy();
      expect(dicts.dashboardKpiRetryHint[locale]).toBeTruthy();
      expect(dicts.dashboardMetricsErrorBanner[locale]).toBeTruthy();
      expect(dicts.dashboardRefreshStatusBtn[locale].toLowerCase()).not.toContain('sync');
      expect(dicts.dashboardRefreshStatusBtn[locale]).not.toContain('सिंक');
      expect(dicts.dashboardRefreshStatusBtn[locale]).not.toContain('ಸಿಂಕ್');
      expect(dicts.dashboardActivityDevicesNotOnline[locale].toLowerCase()).not.toContain('kiosk');
      expect(dicts.dashboardActivityDevicesNotOnline[locale]).not.toContain('किऑस्क');
      expect(dicts.dashboardActivityDevicesNotOnline[locale]).not.toContain('ಕಿಯೋಸ್ಕ್');
    }

    // 3. Render StaffHomeScreen with mixed units in Marathi & Kannada and confirm Refresh Status triggers /health/live + refetches without offline-sync claims
    mockStaffAuthSession(
      'DAIRY_OWNER',
      BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.DAIRY_OWNER!,
      'Ramesh Patil'
    );
    const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/dashboard/metrics') {
        return {
          data: {
            success: true,
            data: {
              dairyProfile: { name: 'Green Valley Dairy', businessDate: '2026-12-16' },
              todayCollection: {
                totalLiters: 512.5,
                cowLiters: 312.5,
                buffaloLiters: 200,
                transactionCount: 24,
                totalAmount: 28000,
                measurementUnits: ['KG', 'LITERS'],
              },
              customers: { activeCustomers: 40, pendingApprovals: 0, totalApprovedCustomers: 45, deliveredCount: 24 },
              systemStatus: { connectedDevicesCount: 1, offlineDevicesCount: 3 },
            },
          },
        } as any;
      }
      return {
        data: {
          success: true,
          data: [
            {
              id: 'sess-mix',
              sessionId: 'S-MIX',
              date: '2026-12-16',
              shift: 'MORNING',
              status: 'OPEN',
              totals: { totalLiters: 215, transactionCount: 11 },
            },
          ],
        },
      } as any;
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <StaffHomeScreen />
      </QueryClientProvider>
    );
    await qc.getQueryCache().find({ queryKey: ['staff-dashboard', 'metrics', '11111111-1111-4111-8111-111111111111', null] })?.fetch();
    await qc.getQueryCache().find({ queryKey: ['staff-dashboard', 'sessions', '11111111-1111-4111-8111-111111111111', null] })?.fetch();

    const mrSpy = jest.spyOn(LanguageModule, 'useCustomerTranslation').mockImplementation(() => ({
      locale: 'mr',
      setLocale: jest.fn(),
      toggleLocale: jest.fn(),
      t: (key) => dicts[key]?.mr || dicts[key]?.en || String(key),
    }));
    const mrHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <StaffHomeScreen />
      </QueryClientProvider>
    );
    expect(mrHtml).toContain('आजचे दूध प्रमाण');
    expect(mrHtml).toContain('मिश्र एकके');
    expect(mrHtml).toContain('एकूण उपलब्ध नाही');
    expect(mrHtml).toContain('24 नोंदी');
    expect(mrHtml).toContain('₹ 28,000');
    expect(mrHtml).toContain('स्थिती रिफ्रेश करा');
    expect(mrHtml).toContain('ऑनलाइन नसलेली उपकरणे: 3');
    expect(mrHtml).toContain('S-MIX) · 11 नोंदी');
    expect(mrHtml).not.toContain('512.5');
    expect(mrHtml).not.toContain('312.5');
    expect(mrHtml).not.toContain('215');
    expect(mrHtml).not.toContain('सिंक करा');
    expect(mrHtml).not.toContain('किऑस्क');
    mrSpy.mockRestore();

    const knSpy = jest.spyOn(LanguageModule, 'useCustomerTranslation').mockImplementation(() => ({
      locale: 'kn',
      setLocale: jest.fn(),
      toggleLocale: jest.fn(),
      t: (key) => dicts[key]?.kn || dicts[key]?.en || String(key),
    }));
    const knHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <StaffHomeScreen />
      </QueryClientProvider>
    );
    expect(knHtml).toContain('ಇಂದಿನ ಹಾಲಿನ ಪ್ರಮಾಣ');
    expect(knHtml).toContain('ಮಿಶ್ರ ಘಟಕಗಳು');
    expect(knHtml).toContain('ಒಟ್ಟು ಲಭ್ಯವಿಲ್ಲ');
    expect(knHtml).toContain('24 ದಾಖಲೆಗಳು');
    expect(knHtml).toContain('₹ 28,000');
    expect(knHtml).toContain('ಸ್ಥಿತಿ ರಿಫ್ರೆಶ್ ಮಾಡಿ');
    expect(knHtml).toContain('ಆನ್‌ಲೈನ್ ಇಲ್ಲದ ಸಾಧನಗಳು: 3');
    expect(knHtml).toContain('S-MIX) · 11 ದಾಖಲೆಗಳು');
    expect(knHtml).not.toContain('512.5');
    expect(knHtml).not.toContain('312.5');
    expect(knHtml).not.toContain('215');
    expect(knHtml).not.toContain('ಸಿಂಕ್ ಮಾಡಿ');
    expect(knHtml).not.toContain('ಕಿಯೋಸ್ಕ್');
    knSpy.mockRestore();

    // Triggering Refresh Status checks connection + refetches metrics/sessions without calling any sync mutation endpoint
    await capturedHandlers.get('refresh-status-button')?.();
    expect(mockCheckConnection).toHaveBeenCalledTimes(1);
    expect(getSpy).toHaveBeenCalledWith('/dashboard/metrics', { params: undefined });
    qc.clear();
  });
});
