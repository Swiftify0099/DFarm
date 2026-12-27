import React from 'react';
import fs from 'fs';
import path from 'path';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockStore: Record<string, string> = {};
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
let mockRouteParams: Record<string, string> = { moduleId: 'milk-collection' };

jest.mock('react-native', () => {
  const React = require('react');
  const flatten = (style: any): Record<string, any> => {
    if (!style) return {};
    if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
    return typeof style === 'object' ? style : {};
  };
  const makeHost = (tag: string) => {
    const Comp = React.forwardRef((props: any, _ref: any) => {
      const { children, style, testID, ListHeaderComponent, ListFooterComponent, ListEmptyComponent, data, renderItem, ...rest } = props || {};
      const resolvedStyle = typeof style === 'function' ? style({ pressed: false }) : style;
      let renderedList: any = null;
      if (tag === 'rn-flat-list' && Array.isArray(data) && typeof renderItem === 'function') {
        renderedList = data.map((item: any, index: number) =>
          React.createElement(React.Fragment, { key: item?.id || index }, renderItem({ item, index }))
        );
      }
      const header = typeof ListHeaderComponent === 'function' ? React.createElement(ListHeaderComponent) : ListHeaderComponent;
      const footer = typeof ListFooterComponent === 'function' ? React.createElement(ListFooterComponent) : ListFooterComponent;
      const empty = (!data || data.length === 0) ? (typeof ListEmptyComponent === 'function' ? React.createElement(ListEmptyComponent) : ListEmptyComponent) : null;
      return React.createElement(
        tag,
        {
          ...rest,
          'data-testid': testID,
          'data-style': JSON.stringify(flatten(resolvedStyle)),
        },
        header,
        renderedList,
        empty,
        footer,
        typeof children === 'function' ? children({ pressed: false }) : children
      );
    });
    Comp.displayName = tag;
    return Comp;
  };
  return {
    View: makeHost('rn-view'),
    Text: makeHost('rn-text'),
    Image: makeHost('rn-image'),
    TextInput: makeHost('rn-text-input'),
    Pressable: makeHost('rn-pressable'),
    ScrollView: makeHost('rn-scroll-view'),
    FlatList: makeHost('rn-flat-list'),
    RefreshControl: () => null,
    ActivityIndicator: makeHost('rn-activity-indicator'),
    Modal: ({ visible, children }: any) =>
      visible ? React.createElement('rn-modal', null, children) : null,
    TouchableWithoutFeedback: ({ children }: any) =>
      React.createElement('rn-touchable', null, children),
    SafeAreaView: makeHost('rn-safe-area-view'),
    useWindowDimensions: () => ({ width: 390, height: 844, scale: 2, fontScale: 1 }),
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
    Stop: makeSvg('svg-stop'),
  };
});

jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { isDevice: true, deviceName: 'Pixel 8', expoConfig: { version: '1.0.0' } },
}));

jest.mock('expo-file-system', () => ({
  File: jest.fn(),
  Paths: { cache: 'file://cache/', document: 'file://doc/' },
}));

jest.mock(
  'expo-sharing',
  () => ({
    isAvailableAsync: jest.fn(async () => false),
    shareAsync: jest.fn(async () => {}),
  }),
  { virtual: true }
);

jest.mock(
  'expo-print',
  () => ({
    printAsync: jest.fn(async () => {}),
    printToFileAsync: jest.fn(async () => ({ uri: 'file://mock.pdf' })),
  }),
  { virtual: true }
);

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

jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({
      push: mockPush,
      replace: mockReplace,
      back: mockBack,
    }),
    useLocalSearchParams: () => mockRouteParams,
    useFocusEffect: jest.fn(),
    Redirect: ({ href }: any) => React.createElement('rn-redirect', { 'data-href': String(href) }),
  };
});

jest.mock('../features/realtime/useStaffConnectivity', () => ({
  useStaffConnectivity: () => ({
    status: 'ONLINE',
    lastCheckedAt: '2026-12-16T10:00:00.000Z',
    latencyMs: 18,
    isSyncingQueries: false,
    checkConnection: jest.fn(async () => {}),
  }),
}));

jest.mock('../features/realtime/useCustomerRealtimeSync', () => ({
  useRealtimeStatusStore: (selector: any) =>
    selector ? selector({ connectionState: 'CONNECTED' }) : 'CONNECTED',
  useCustomerRealtimeSync: () => ({ connectionState: 'CONNECTED' }),
}));

jest.mock('../features/devices/useMobileDevices', () => ({
  useMobileDevices: () => ({
    activeDevices: [],
    revokedDevices: [],
    alerts: [],
    unreadAlertsCount: 1,
    maxDevices: 2,
    isLoadingDevices: false,
    refetchDevices: jest.fn(),
  }),
}));

jest.mock('../features/collection/useCollection', () => ({
  useCollection: () => ({
    collections: [
      {
        id: 'col-1',
        collectedAt: '2026-12-16T06:30:00.000Z',
        collectionDate: '2026-12-16',
        shiftType: 'MORNING',
        milkCategory: 'COW',
        quantity: 18.5,
        measurementUnit: 'LITERS',
        fatPercentage: 4.2,
        snfPercentage: 8.6,
        ratePerLiter: 38.5,
        totalAmount: 712.25,
        receiptNumber: 'RCPT-001',
      },
    ],
    monthlySummary: { totalLiters: 420.5, totalAmount: 16200, avgFat: 4.3, avgSnf: 8.5, shiftCount: 28 },
    isLoading: false,
    isRefetching: false,
    refetchAll: jest.fn(async () => {}),
  }),
}));

jest.mock('../features/ledger/useLedger', () => ({
  useLedger: () => ({
    entries: [
      {
        id: 'led-1',
        type: 'MILK_CREDIT',
        description: 'Morning Milk Intake',
        creditAmount: 712.25,
        debitAmount: 0,
        balanceAfter: 4580,
        createdAt: '2026-12-16T06:30:00.000Z',
        referenceCode: 'TXN-001',
      },
    ],
    summary: {
      currentBalance: 4580,
      totalMilkEarnings: 16200,
      totalDeductions: 11620,
      totalFeedDebits: 4000,
      totalOtherDeductions: 7620,
      totalAdvances: 2000,
      totalPayouts: 5620,
      totalDairyMilkDebits: 0,
      lastUpdated: '2026-12-16T06:30:00.000Z',
    },
    isLoading: false,
    refetch: jest.fn(async () => {}),
  }),
}));

jest.mock('../features/bills/useBills', () => ({
  useBills: () => ({
    bills: [
      {
        id: 'bill-1',
        billNumber: 'BILL-2026-12A',
        cycleLabel: '01 Dec - 15 Dec 2026',
        totalMilkWeight: 420.5,
        grossMilkAmount: 16200,
        totalDebits: 1200,
        netPayableAmount: 15000,
        status: 'PAID',
        paymentStatus: 'PAID',
        generatedAt: '2026-12-16T00:00:00.000Z',
      },
    ],
    isLoading: false,
    refetch: jest.fn(async () => {}),
  }),
}));

jest.mock('../features/profile/useProfile', () => ({
  useProfile: () => ({
    profile: {
      fullName: 'Suresh Jadhav',
      farmerCode: 'F-1042',
      dairyName: 'Green Valley Dairy',
      centerName: 'Center A',
      biometricStatus: { isEnrolled: true, version: 'YuNet+SFace', confidenceScore: 0.94 },
    },
    isLoading: false,
    refetch: jest.fn(async () => {}),
  }),
}));

import { apiClient } from '../services/api-client';
import * as AuthHookModule from '../features/auth/useAuth';
import * as UnifiedAuthHookModule from '../features/auth/unified/useUnifiedAuth';
import * as CustomerLanguageModule from '../features/i18n/useCustomerLanguage';
import {
  getTranslationDictionaries,
  useCustomerLanguageStore,
} from '../features/i18n/useCustomerLanguage';
import { BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE } from '../features/auth/unified/permissions';
import { resolveStaffDataScope } from '../features/auth/unified/dataScope';
import { evaluateRouteAccess } from '../features/auth/unified/routeGuard';
import {
  formatTransactionRowQuantity,
  maskPhoneNumberSafe,
  parseCollectionTransactionsPayload,
  parseCollectionsReportPayload,
  parseFeedInventoryListPayload,
  parseRateChartsPayload,
  parseRetailSalesSummaryPayload,
  resolveStaffModuleQueryGates,
} from '../features/dashboard/useStaffModuleData';
import StaffGuardedModuleShellScreen from '../app/(staff)/module/[moduleId]';
import StaffAnalyticsScreen from '../app/(staff)/analytics';
import StaffSupportInboxScreen from '../app/(staff)/support';
import FarmerHomeScreen from '../app/(main)/index';
import FarmerBillsScreen from '../app/(main)/bills';
import FarmerLedgerScreen from '../app/(main)/ledger';

const DAIRY_ID = '11111111-1111-4111-8111-111111111111';
const CENTER_A = '22222222-2222-4222-8222-222222222222';
const CENTER_B = '33333333-3333-4333-8333-333333333333';

function makeSignedMockJwt(claims: Record<string, unknown>): string {
  const encode = (obj: object) =>
    Buffer.from(JSON.stringify(obj))
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
    sub: 'user-1',
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...claims,
  })}.sig`;
}

function buildStaffSession(params: {
  role: string;
  permissions: readonly string[];
  centerId?: string | null;
  centerName?: string | null;
  centerIds?: readonly string[];
}) {
  const jwt = makeSignedMockJwt({
    actorType: 'STAFF',
    role: params.role,
    organizationId: DAIRY_ID,
    ...(params.centerId ? { centerId: params.centerId } : {}),
  });
  return {
    token: jwt,
    refreshToken: 'rt-1',
    customerId: 'staff-1',
    personId: 'person-1',
    globalCustomerId: null,
    phoneNumber: '+919822001122',
    actorType: 'STAFF' as const,
    role: params.role,
    dairyId: DAIRY_ID,
    dairyName: 'Green Valley Dairy',
    dairyCode: 'GVD01',
    centerId: params.centerId ?? null,
    centerName: params.centerName ?? null,
    centerIds: [...(params.centerIds || [])],
    fullName: 'Test Staff User',
    farmerCode: null,
    accountStatus: 'APPROVED',
    isGuest: false,
    hasEnrolledBiometrics: true,
    hasActiveMembership: true,
    biometricModelVersion: null,
    permissions: [...params.permissions],
  };
}

function buildFarmerSession() {
  const jwt = makeSignedMockJwt({
    actorType: 'CUSTOMER',
    role: 'FARMER_CUSTOMER',
    organizationId: DAIRY_ID,
    centerId: CENTER_A,
  });
  return {
    token: jwt,
    refreshToken: 'rt-f',
    customerId: 'cust-1',
    personId: 'person-f',
    globalCustomerId: 'cust-1',
    phoneNumber: '+919822009988',
    actorType: 'CUSTOMER' as const,
    role: 'FARMER_CUSTOMER',
    dairyId: DAIRY_ID,
    dairyName: 'Green Valley Dairy',
    dairyCode: 'GVD01',
    centerId: CENTER_A,
    centerName: 'Center A',
    centerIds: [CENTER_A],
    fullName: 'Suresh Jadhav',
    farmerCode: 'F-1042',
    accountStatus: 'APPROVED',
    isGuest: false,
    hasEnrolledBiometrics: true,
    hasActiveMembership: true,
    biometricModelVersion: 'YuNet+SFace',
    permissions: [],
  };
}

function renderWithQuery(node: React.ReactElement): string {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>{node}</QueryClientProvider>
  );
}

describe('Phase 4.5 Module Screen Shells & Farmer Visual Pass', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useCustomerLanguageStore.getState().setLocale('en');
    jest.spyOn(UnifiedAuthHookModule, 'useUnifiedAuth').mockReturnValue({
      availableContexts: { selectableContexts: [{ contextId: 'ctx-1' }] } as any,
      switchContext: jest.fn(),
    } as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders all 11 dynamic module shells + reports + support cleanly in read-only mode for authorized Owner', () => {
    const ownerSession = buildStaffSession({
      role: 'DAIRY_OWNER',
      permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.DAIRY_OWNER,
    });
    jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: ownerSession as any,
      isLoadingSession: false,
      memberships: [],
    } as any);

    const dynamicModuleIds = [
      'milk-collection',
      'farmers',
      'billing-payments',
      'advances',
      'ledger',
      'bonus-incentives',
      'stock-inventory',
      'retail-dispatch',
      'rate-charts',
      'biometrics-rfid',
      'settings',
    ] as const;

    for (const modId of dynamicModuleIds) {
      mockRouteParams = { moduleId: modId };
      const html = renderWithQuery(<StaffGuardedModuleShellScreen />);
      expect(html).toContain(modId === 'settings' ? 'Read-Only Shell' : 'Online Operations');
      expect(html).not.toContain('StaffAccessDeniedView');
      // Assert no unauthorized fallback placeholders leak
      expect(html).not.toContain('Generate Bill Now');
      expect(html).not.toContain('Approve Payout Now');
      expect(html).not.toContain('Publish Rate Chart');
    }

    const reportsHtml = renderWithQuery(<StaffAnalyticsScreen />);
    expect(reportsHtml).toContain('Analysis');
    expect(reportsHtml).toContain('Reports');
    expect(reportsHtml).toContain('Date-Wise Milk Collection Trends');
    expect(reportsHtml).toContain('Milk Quality Analytics');
    expect(reportsHtml).toContain('Customer Delivery Participation');

    const supportHtml = renderWithQuery(<StaffSupportInboxScreen />);
    expect(supportHtml).toContain('Support Helpdesk');
    expect(supportHtml).not.toContain('shellAccessDeniedTitle');
  });

  it('blocks unauthorized roles and Farmer actors across modules and deep links', () => {
    const operatorSession = buildStaffSession({
      role: 'COLLECTION_OPERATOR',
      permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.COLLECTION_OPERATOR,
      centerId: CENTER_A,
      centerName: 'Center A',
      centerIds: [CENTER_A],
    });
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValue({ data: { data: [] } } as any);

    jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: operatorSession as any,
      isLoadingSession: false,
      memberships: [],
    } as any);

    for (const forbiddenMod of ['billing-payments', 'ledger', 'bonus-incentives', 'settings']) {
      mockRouteParams = { moduleId: forbiddenMod };
      const html = renderWithQuery(<StaffGuardedModuleShellScreen />);
      expect(html).toContain('Access Restricted');
      expect(evaluateRouteAccess(operatorSession as any, `/(staff)/module/${forbiddenMod}`).allowed).toBe(false);
    }

    // Empty-permission operator also gets denied even on advances
    const emptyOperator = buildStaffSession({
      role: 'COLLECTION_OPERATOR',
      permissions: [],
      centerId: CENTER_A,
      centerIds: [CENTER_A],
    });
    jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: emptyOperator as any,
      isLoadingSession: false,
      memberships: [],
    } as any);
    mockRouteParams = { moduleId: 'advances' };
    expect(renderWithQuery(<StaffGuardedModuleShellScreen />)).toContain('Access Restricted');

    jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: operatorSession as any,
      isLoadingSession: false,
      memberships: [],
    } as any);

    const deniedReportsHtml = renderWithQuery(<StaffAnalyticsScreen />);
    expect(deniedReportsHtml).toContain('Access Restricted');
    expect(getSpy).not.toHaveBeenCalled();

    // Farmer deep links to any staff module must remain strictly isolated
    const farmerSession = buildFarmerSession();
    expect(evaluateRouteAccess(farmerSession as any, '/(staff)/module/milk-collection').allowed).toBe(false);
    expect(evaluateRouteAccess(farmerSession as any, 'dfarm://staff/module/farmers').allowed).toBe(false);
    expect(evaluateRouteAccess(farmerSession as any, '/(staff)/analytics').allowed).toBe(false);
    expect(evaluateRouteAccess(farmerSession as any, '/(staff)/support').allowed).toBe(false);
  });

  it('keeps documented restricted report endpoints & org-wide endpoints at ZERO invocations for center-scoped staff', () => {
    const restrictedEndpoints = [
      '/reports/milk-sales',
      '/reports/farmer-outstanding',
      '/reports/staff-activity',
      '/reports/device-health',
      '/reports/collections',
      '/reports/profit-loss',
      '/dashboard/metrics',
      '/bills',
      '/payments/batches',
      '/ledger/advances/report',
      '/reports/cash-bank-book',
      '/bonus/periods',
      '/customers/pending',
      '/sales/retail/summary',
      '/sales/bulk-dispatch/summary',
      '/feed/financial-summary',
      '/support/analytics',
    ];

    const centerManagerSession = buildStaffSession({
      role: 'CENTER_MANAGER',
      permissions: [
        ...BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.CENTER_MANAGER,
        'reports:dairy_read',
        'reports:read',
        'billing:read',
        'ledger:read',
        'advances:read',
        'bonus:read',
        'sales:read',
        'dispatch:read',
        'devices:read',
        'audit:read',
        'dairy:read_staff',
        'helpdesk:manage',
      ],
      centerId: CENTER_A,
      centerName: 'Center A',
      centerIds: [CENTER_A],
    });

    const dataScope = resolveStaffDataScope(centerManagerSession as any);
    expect(dataScope.isOrganizationWide).toBe(false);
    expect(dataScope.isCenterScoped).toBe(true);

    const gatesReports = resolveStaffModuleQueryGates({
      moduleId: 'reports',
      session: centerManagerSession as any,
    });
    expect(gatesReports.canQueryDashboardMetrics).toBe(false);
    expect(gatesReports.canQueryCollectionsReport).toBe(false);
    expect(gatesReports.canQueryProfitLossReport).toBe(false);
    for (const r of gatesReports.restrictedReports) {
      expect(r.scopeAllowed).toBe(false);
      expect(r.blockedByCenterScope).toBe(true);
    }

    const gatesBilling = resolveStaffModuleQueryGates({
      moduleId: 'billing-payments',
      session: centerManagerSession as any,
    });
    expect(gatesBilling.canQueryBills).toBe(false);
    expect(gatesBilling.canQueryPaymentBatches).toBe(false);

    const gatesFarmers = resolveStaffModuleQueryGates({
      moduleId: 'farmers',
      session: centerManagerSession as any,
    });
    expect(gatesFarmers.canQueryCustomerDirectory).toBe(true);
    expect(gatesFarmers.canQueryPendingCustomers).toBe(false);

    const calledUrls: string[] = [];
    jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      calledUrls.push(url);
      return { data: { data: [] } } as any;
    });

    jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: centerManagerSession as any,
      isLoadingSession: false,
      memberships: [],
    } as any);

    const analyticsHtml = renderWithQuery(<StaffAnalyticsScreen />);
    expect(analyticsHtml).toContain('Organization-Wide Access Required');
    renderWithQuery(<StaffSupportInboxScreen />);

    for (const modId of ['billing-payments', 'advances', 'ledger', 'bonus-incentives', 'retail-dispatch', 'farmers'] as const) {
      mockRouteParams = { moduleId: modId };
      renderWithQuery(<StaffGuardedModuleShellScreen />);
    }

    for (const forbiddenUrl of restrictedEndpoints) {
      expect(calledUrls.some((u) => u.includes(forbiddenUrl))).toBe(false);
    }
  });

  it('preserves heterogeneous SKU baseUnits, mixed-unit milk protections, phone masking & center-scoped rate chart filtering', () => {
    const skuResult = parseFeedInventoryListPayload({
      data: [
        { id: '1', name: 'Dairy Feed 50kg', currentStock: 42, minimumStockLevel: 10, baseUnit: 'BAG' },
        { id: '2', name: 'Mineral Mixture', currentStock: 18, minimumStockLevel: 25, baseUnit: 'KG' },
        { id: '3', name: 'Liquid Tonic', currentStock: 9, minimumStockLevel: 5, baseUnit: 'L' },
      ],
    });
    expect(skuResult.totalProducts).toBe(3);
    expect(skuResult.lowStockCount).toBe(1);
    expect(skuResult.items.map((x) => `${x.currentStock} ${x.baseUnit}`)).toEqual([
      '42 BAG',
      '18 KG',
      '9 L',
    ]);

    const txns = parseCollectionTransactionsPayload({
      data: [
        { id: 't1', farmerCode: 'F-1', customerName: 'Raju', milkCategory: 'COW', netWeight: 12.5, measurementUnit: 'KG', totalAmount: 450 },
        { id: 't2', farmerCode: 'F-2', customerName: 'Meena', milkCategory: 'BUFFALO', netWeight: 8.0, measurementUnit: 'LITERS', totalAmount: 520 },
      ],
    });
    expect(formatTransactionRowQuantity(txns[0]!)).toContain('12.5 kg');
    expect(formatTransactionRowQuantity(txns[1]!)).toContain('8.0 L');

    const mixedRetail = parseRetailSalesSummaryPayload({
      data: { totalSalesCount: 15, totalRevenue: 9800, totalLiters: 180 },
    });
    expect(mixedRetail.isQuantityAggregateSafe).toBe(false);
    expect(mixedRetail.totalQuantity).toBeNull();
    expect(mixedRetail.totalRevenue).toBe(9800);

    const mixedReport = parseCollectionsReportPayload({
      data: {
        entryCount: 40,
        totalAmount: 54000,
        measurementUnits: ['KG', 'LITERS'],
        totalQuantity: 1000,
      },
    });
    expect(mixedReport.isQuantityAggregateSafe).toBe(false);
    expect(mixedReport.totalQuantity).toBeNull();

    expect(maskPhoneNumberSafe('+919822001122')).toBe('******1122');

    const centerAScope = resolveStaffDataScope(
      buildStaffSession({
        role: 'COLLECTION_OPERATOR',
        permissions: ['VIEW_RATE_CHARTS'],
        centerId: CENTER_A,
        centerIds: [CENTER_A],
      }) as any
    );
    const filteredCharts = parseRateChartsPayload(
      {
        data: [
          { chartId: 'rc-org', name: 'Org Cow Default', milkCategory: 'COW', centerId: null },
          { chartId: 'rc-a', name: 'Center A Buffalo', milkCategory: 'BUFFALO', centerId: CENTER_A },
          { chartId: 'rc-b', name: 'Center B Secret', milkCategory: 'COW', centerId: CENTER_B },
        ],
      },
      centerAScope
    );
    expect(filteredCharts.map((c) => c.chartId)).toEqual(['rc-org', 'rc-a']);
  });

  it('preserves Farmer Portal functionality and confirms Forest Green + Ivory visual pass without legacy warm-orange leaks', () => {
    const farmerSession = buildFarmerSession();
    jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: farmerSession as any,
      isLoadingSession: false,
      memberships: [],
    } as any);

    const homeHtml = renderWithQuery(<FarmerHomeScreen />);
    expect(homeHtml).toContain('Green Valley Dairy');
    expect(homeHtml).toContain('18.5');
    expect(homeHtml).toContain('4,580.00');

    const billsHtml = renderWithQuery(<FarmerBillsScreen />);
    expect(billsHtml).toContain('BILL-2026-12A');
    expect(billsHtml).toContain('15,000.00');

    const ledgerHtml = renderWithQuery(<FarmerLedgerScreen />);
    expect(ledgerHtml).toContain('Milk Intake Credit');

    const farmerDir = path.resolve(__dirname, '../app/(main)');
    const collectFiles = (dir: string): string[] => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      const res: string[] = [];
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) res.push(...collectFiles(full));
        else if (e.name.endsWith('.tsx')) res.push(full);
      }
      return res;
    };
    const forbiddenLiterals = [
      '#F7D6C1',
      '#FFF7ED',
      '#FFEDD5',
      '#FFE9D6',
      '#FFF9F5',
      '#FED7AA',
      '#1E293B',
      'variant="orange"',
    ];
    for (const file of collectFiles(farmerDir)) {
      const content = fs.readFileSync(file, 'utf8');
      for (const literal of forbiddenLiterals) {
        expect(content).not.toContain(literal);
      }
    }
  });

  it('maintains 100% EN / MR / KN translation parity across all Gate 4.5 and Farmer strings', () => {
    const dict = getTranslationDictionaries();
    for (const [_key, entry] of Object.entries(dict)) {
      expect(typeof entry.en).toBe('string');
      expect(entry.en.trim().length).toBeGreaterThan(0);
      expect(typeof entry.mr).toBe('string');
      expect(entry.mr.trim().length).toBeGreaterThan(0);
      expect(typeof entry.kn).toBe('string');
      expect(entry.kn.trim().length).toBeGreaterThan(0);
    }

    const ownerSession = buildStaffSession({
      role: 'DAIRY_OWNER',
      permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.DAIRY_OWNER,
    });
    jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: ownerSession as any,
      isLoadingSession: false,
      memberships: [],
    } as any);

    const tSpy = jest.spyOn(CustomerLanguageModule, 'useCustomerTranslation').mockReturnValue({
      locale: 'mr',
      setLocale: jest.fn(),
      toggleLocale: jest.fn(),
      t: (k) => dict[k]?.mr || dict[k]?.en || String(k),
    });
    mockRouteParams = { moduleId: 'stock-inventory' };
    const mrHtml = renderWithQuery(<StaffGuardedModuleShellScreen />);
    expect(mrHtml).toContain('पशुखाद्य व साठा यादी');
    expect(mrHtml).toContain('ऑनलाइन कामकाज');

    tSpy.mockReturnValue({
      locale: 'kn',
      setLocale: jest.fn(),
      toggleLocale: jest.fn(),
      t: (k) => dict[k]?.kn || dict[k]?.en || String(k),
    });
    const knHtml = renderWithQuery(<StaffGuardedModuleShellScreen />);
    expect(knHtml).toContain('ಮೇವು ಮತ್ತು ದಾಸ್ತಾನು ಪಟ್ಟಿ');
    expect(knHtml).toContain('ಆನ್‌ಲೈನ್ ಕಾರ್ಯಾಚರಣೆ');
    tSpy.mockRestore();
  });
});
