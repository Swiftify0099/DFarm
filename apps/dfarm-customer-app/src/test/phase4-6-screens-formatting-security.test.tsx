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
      const {
        children,
        style,
        testID,
        ListHeaderComponent,
        ListFooterComponent,
        ListEmptyComponent,
        data,
        renderItem,
        ...rest
      } = props || {};
      const resolvedStyle = typeof style === 'function' ? style({ pressed: false }) : style;
      let renderedList: any = null;
      if (tag === 'rn-flat-list' && Array.isArray(data) && typeof renderItem === 'function') {
        renderedList = data.map((item: any, index: number) =>
          React.createElement(React.Fragment, { key: item?.id || index }, renderItem({ item, index }))
        );
      }
      const header =
        typeof ListHeaderComponent === 'function'
          ? React.createElement(ListHeaderComponent)
          : ListHeaderComponent;
      const footer =
        typeof ListFooterComponent === 'function'
          ? React.createElement(ListFooterComponent)
          : ListFooterComponent;
      const empty =
        !data || data.length === 0
          ? typeof ListEmptyComponent === 'function'
            ? React.createElement(ListEmptyComponent)
            : ListEmptyComponent
          : null;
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
    KeyboardAvoidingView: makeHost('rn-keyboard-avoiding-view'),
    Switch: makeHost('rn-switch'),
    RefreshControl: () => null,
    ActivityIndicator: makeHost('rn-activity-indicator'),
    Modal: ({ visible, children }: any) =>
      visible ? React.createElement('rn-modal', null, children) : null,
    TouchableWithoutFeedback: ({ children }: any) =>
      React.createElement('rn-touchable', null, children),
    SafeAreaView: makeHost('rn-safe-area-view'),
    Alert: { alert: jest.fn() },
    useWindowDimensions: () => ({ width: 390, height: 844, scale: 2, fontScale: 1 }),
    AppState: {
      currentState: 'active',
      addEventListener: jest.fn(() => ({ remove: jest.fn() })),
    },
    Platform: { OS: 'android', Version: '14', select: (obj: any) => obj?.android ?? obj?.default },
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
    Line: makeSvg('svg-line'),
    Polyline: makeSvg('svg-polyline'),
    Polygon: makeSvg('svg-polygon'),
    G: makeSvg('svg-g'),
    Defs: makeSvg('svg-defs'),
    LinearGradient: makeSvg('svg-linear-gradient'),
    RadialGradient: makeSvg('svg-radial-gradient'),
    Stop: makeSvg('svg-stop'),
  };
});

jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { isDevice: true, deviceName: 'Pixel 8', expoConfig: { version: '1.0.0' } },
}));
jest.mock('expo-file-system', () => ({ File: jest.fn(), Paths: { cache: 'file://cache/' } }));
jest.mock('expo-file-system/legacy', () => ({ writeAsStringAsync: jest.fn(), EncodingType: { UTF8: 'utf8' } }));
jest.mock('expo-print', () => ({ printToFileAsync: jest.fn(), printAsync: jest.fn() }), { virtual: true });
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(async () => true), shareAsync: jest.fn() }), { virtual: true });
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getCurrentPositionAsync: jest.fn(async () => ({ coords: { latitude: 16.66, longitude: 74.25 } })),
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
    SafeAreaProvider: (props: any) => React.createElement('rn-safe-area-provider', props, props?.children),
  };
});

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack }),
  useLocalSearchParams: () => mockRouteParams,
  useFocusEffect: () => {},
  Redirect: ({ href }: any) => {
    const React = require('react');
    return React.createElement('expo-redirect', { href }, `Redirect:${String(href)}`);
  },
  Tabs: Object.assign(
    ({ children }: any) => children,
    { Screen: () => null }
  ),
}));

jest.mock('../features/realtime/useStaffConnectivity', () => ({
  useStaffConnectivity: () => ({
    status: 'ONLINE',
    lastCheckedAt: '2026-12-16T07:00:00Z',
    latencyMs: 28,
    isSyncingQueries: false,
    checkConnection: jest.fn(),
  }),
}));

jest.mock('../features/realtime/useCustomerRealtimeSync', () => ({
  useRealtimeStatusStore: (selector: any) => selector({ connectionState: 'CONNECTED' }),
}));

jest.mock('../features/devices/useMobileDevices', () => ({
  useMobileDevices: () => ({
    activeDevices: [
      {
        id: 'dev-1',
        deviceName: 'Pixel 8',
        slot: 'PRIMARY',
        platform: 'ANDROID',
        lastActiveAt: '2026-12-16T06:00:00Z',
      },
    ],
    revokedDevices: [],
    alerts: [],
    unreadAlertsCount: 0,
    maxDevices: 2,
    isLoadingDevices: false,
    refetchDevices: jest.fn(),
    revokeSecondary: jest.fn(),
    markAlertRead: jest.fn(),
  }),
}));

jest.mock('../features/dairy/useDairyDiscovery', () => ({
  PRESET_AREAS: [
    { id: 'all', name: 'All Areas', label: 'All Areas' },
    { id: 'kolhapur', name: 'Kolhapur', label: 'Kolhapur', latitude: 16.66, longitude: 74.25 },
  ],
  useDairyDiscovery: () => ({
    data: [
      {
        id: 'd-1',
        name: 'Sahyadri Cooperative Dairy',
        code: 'SAH01',
        address: 'Karveer, Kolhapur',
        distanceKm: 2.4,
        cowMilkRatePerLiter: 38,
        buffaloMilkRatePerLiter: 56,
        activeCustomers: 340,
      },
    ],
    isLoading: false,
    isError: false,
    error: null,
    refetch: jest.fn(async () => ({})),
  }),
}));

jest.mock('../services/location-service', () => ({
  locationService: {
    getCurrentLocation: jest.fn(async () => ({
      latitude: 16.6644,
      longitude: 74.2588,
      permissionStatus: 'granted',
    })),
  },
}));

jest.mock('../features/registration/useRegistration', () => ({
  useRegistration: () => ({
    register: jest.fn(),
    isRegistering: false,
    status: {
      status: 'PENDING_APPROVAL',
      registrationStatus: 'PENDING_APPROVAL',
      assignedDairyName: 'Sahyadri Cooperative Dairy',
      fullName: 'Suresh Jadhav',
      customerCode: 'F-1042',
    },
    isCheckingStatus: false,
    refetchStatus: jest.fn(async () => ({ data: { status: 'PENDING_APPROVAL' } })),
  }),
}));

jest.mock('../features/collection/useCollection', () => ({
  useCollection: () => ({
    collections: [
      {
        id: 'c-1',
        receiptNumber: 'RCPT-401',
        shift: 'MORNING',
        collectionDate: '2026-12-16',
        collectionTime: '07:15',
        animalType: 'BUFFALO',
        quantityLiters: 14.5,
        fatPercentage: 6.4,
        snfPercentage: 9.1,
        ratePerLiter: 56.0,
        totalAmount: 812.0,
        operatorName: 'Operator Ramesh',
        operatorId: 'op-1',
        verifiedBiometrically: true,
      },
    ],
    monthlySummary: {
      monthYear: 'December 2026',
      totalLiters: 420.5,
      cowLiters: 120.5,
      buffaloLiters: 300.0,
      avgFat: 5.8,
      avgSnf: 8.9,
      totalAmount: 24500.0,
      transactionCount: 28,
    },
    isLoading: false,
    refetchAll: jest.fn(async () => {}),
  }),
}));

jest.mock('../features/ledger/useLedger', () => ({
  useLedger: () => ({
    entries: [
      {
        id: 'l-1',
        date: '2026-12-16T07:30:00Z',
        entryType: 'MILK_COLLECTION_CREDIT',
        amount: 812.0,
        runningBalance: 12450.5,
        referenceNumber: 'REF-101',
        status: 'APPROVED',
      },
    ],
    summary: {
      currentBalance: 12450.5,
      totalCredits: 24500.0,
      totalFeedDebits: -1800.0,
      totalDebits: -12049.5,
      outstandingAdvance: 2500.0,
      advances: [],
    },
    isLoading: false,
    refetch: jest.fn(async () => {}),
  }),
}));

jest.mock('../features/bills/useBills', () => ({
  useBills: () => ({
    bills: [
      {
        billId: 'b-1',
        billNumber: 'BILL-2026-12A',
        cycleLabel: 'Dec 1 - Dec 15, 2026',
        totalLiters: 210.0,
        grossMilkAmount: 16200.0,
        feedDeductions: 1200.0,
        advancesDeducted: 0,
        otherDeductions: 0,
        amountPaid: 15000.0,
        remainingPayable: 0,
        netPayableAmount: 15000.0,
        status: 'PAID',
        billStatus: 'APPROVED',
        paymentStatus: 'PAID',
        disbursedDate: '2026-12-16',
      },
    ],
    isLoadingBills: false,
    isRefetching: false,
    refetch: jest.fn(async () => {}),
  }),
}));

jest.mock('../features/profile/useProfile', () => ({
  useProfile: () => ({
    profile: {
      fullName: 'Suresh Jadhav',
      farmerCode: 'F-1042',
      mobileNumber: '9876543210',
      dairyName: 'Sahyadri Cooperative Dairy',
      centerName: 'Center Kolhapur',
      biometricStatus: { isEnrolled: true, version: 'YuNet+SFace', confidenceScore: 0.94 },
    },
    isLoading: false,
    refetch: jest.fn(async () => {}),
  }),
}));

import * as AuthHookModule from '../features/auth/useAuth';
import * as UnifiedAuthHookModule from '../features/auth/unified/useUnifiedAuth';
import { BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE } from '../features/auth/unified/permissions';
import { resolveStaffDataScope } from '../features/auth/unified/dataScope';
import { canAccessRouteGroup, evaluateRouteAccess } from '../features/auth/unified/routeGuard';
import { resolveRoleHomeQueryGates } from '../features/dashboard/useRoleHomeData';
import * as CustomerLanguageModule from '../features/i18n/useCustomerLanguage';
const { translateMessage, useCustomerLanguageStore } = CustomerLanguageModule;
type CustomerLocale = CustomerLanguageModule.CustomerLocale;
import { LanguageSelectorBar } from '../components/LanguageSelectorBar';
import { buildPrintableHtmlFallback } from '../services/milk-diary-export';

import UnifiedLoginScreen from '../app/(auth)/unified-login';
import UnifiedVerifyOtpScreen from '../app/(auth)/unified-verify-otp';
import DairyDiscoveryScreen from '../app/(onboarding)/dairy-discovery';
import PendingApprovalScreen from '../app/(onboarding)/pending-approval';
import FarmerDashboardScreen from '../app/(main)/index';
import FarmerCollectionScreen from '../app/(main)/collection';
import FarmerLedgerScreen from '../app/(main)/ledger';
import FarmerBillsScreen from '../app/(main)/bills';
import FarmerProfileScreen from '../app/(main)/profile/index';
import FarmerSupportScreen from '../app/(main)/support';
import StaffHomeScreen from '../app/(staff)/index';
import StaffAnalyticsScreen from '../app/(staff)/analytics';
import StaffGuardedModuleShellScreen from '../app/(staff)/module/[moduleId]';
import StaffSupportInboxScreen from '../app/(staff)/support';
import StaffMoreScreen from '../app/(staff)/more';

const DAIRY_ID = '11111111-1111-4111-8111-111111111111';
const CENTER_A = '22222222-2222-4222-8222-222222222222';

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

function createSeededQueryClient(): QueryClient {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  qc.setQueryData(['farmer', 'offline', 'cachedRecord'], [{ id: 'rec-offline-1', qty: 12.5 }]);
  return qc;
}

function renderWithQuery(el: React.ReactElement, qc?: QueryClient): string {
  const client = qc ?? createSeededQueryClient();
  return renderToStaticMarkup(
    React.createElement(QueryClientProvider, { client }, el)
  );
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function assertCleanLocalizedOutput(html: string, locale: CustomerLocale): void {
  const visible = stripTags(html);
  expect(visible.length).toBeGreaterThan(20);
  // Zero unresolved interpolation placeholders
  expect(visible).not.toMatch(/\{[a-zA-Z0-9_]+\}/);
  // Production fallback must not leak [missing:...]
  expect(visible).not.toContain('[missing:');
  if (locale === 'mr' && !/[\u0900-\u097F]/.test(visible)) {
    throw new Error(`Expected Devanagari text for mr, rendered: ${visible.slice(0, 300)}`);
  }
  if (locale === 'kn' && !/[\u0C80-\u0CFF]/.test(visible)) {
    throw new Error(`Expected Kannada text for kn, rendered: ${visible.slice(0, 300)}`);
  }
}

describe('Phase 4.6 — Trilingual Screen Coverage, Export Formatting & Security Regression', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    for (const k of Object.keys(mockStore)) delete mockStore[k];
    useCustomerLanguageStore.setState({ locale: 'en' });
    mockRouteParams = { moduleId: 'milk-collection' };

    // Under React 19 SSR renderToStaticMarkup, Zustand's useSyncExternalStore reads getInitialState;
    // bridge useCustomerTranslation to live store getState() + real translateMessage() across locales.
    jest.spyOn(CustomerLanguageModule, 'useCustomerTranslation').mockImplementation(() => {
      const state = useCustomerLanguageStore.getState();
      return {
        locale: state.locale,
        setLocale: state.setLocale,
        toggleLocale: state.toggleLocale,
        t: (key, params) => translateMessage(key, state.locale, params),
      };
    });

    jest.spyOn(UnifiedAuthHookModule, 'useUnifiedAuth').mockReturnValue({
      availableContexts: {
        personId: 'person-1',
        selectableContexts: [
          {
            contextId: 'ctx-1',
            actorType: 'CUSTOMER',
            role: 'FARMER_CUSTOMER',
            dairyId: DAIRY_ID,
            dairyName: 'Sahyadri Cooperative Dairy',
          },
          {
            contextId: 'ctx-2',
            actorType: 'STAFF',
            role: 'DAIRY_OWNER',
            dairyId: DAIRY_ID,
            dairyName: 'Sahyadri Cooperative Dairy',
          },
        ],
        blockedFarmerContexts: [],
      },
      requestUnifiedOtp: jest.fn(),
      isRequestingOtp: false,
      verifyUnifiedOtp: jest.fn(),
      isVerifyingOtp: false,
      selectContext: jest.fn(),
      isSelectingContext: false,
      switchContext: jest.fn(),
      isSwitchingContext: false,
      logout: jest.fn(async () => {}),
    } as any);
  });

  it('renders LanguageSelectorBar with native script labels (English, मराठी, ಕನ್ನಡ)', () => {
    const html = renderWithQuery(React.createElement(LanguageSelectorBar));
    expect(html).toContain('English');
    expect(html).toContain('मराठी');
    expect(html).toContain('ಕನ್ನಡ');
  });

  it('renders Auth and Onboarding routes cleanly in EN, MR, and KN', () => {
    jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: null,
      isAuthenticated: false,
      isHydrating: false,
      memberships: [],
      logout: jest.fn(async () => {}),
      switchDairy: jest.fn(),
    } as any);

    for (const locale of ['en', 'mr', 'kn'] as const) {
      useCustomerLanguageStore.getState().setLocale(locale);
      assertCleanLocalizedOutput(renderWithQuery(<UnifiedLoginScreen />), locale);
      assertCleanLocalizedOutput(renderWithQuery(<UnifiedVerifyOtpScreen />), locale);
      assertCleanLocalizedOutput(renderWithQuery(<DairyDiscoveryScreen />), locale);
      assertCleanLocalizedOutput(renderWithQuery(<PendingApprovalScreen />), locale);
    }
  });

  it('renders every core Farmer Portal screen in EN, MR, and KN with Indian INR formatting and preserved Green/Ivory palette', () => {
    const farmerSession = {
      token: makeSignedMockJwt({
        actorType: 'CUSTOMER',
        role: 'FARMER_CUSTOMER',
        organizationId: DAIRY_ID,
      }),
      customerId: 'cust-1',
      dairyId: DAIRY_ID,
      dairyName: 'Sahyadri Cooperative Dairy',
      fullName: 'Suresh Jadhav',
      status: 'APPROVED',
      actorType: 'CUSTOMER' as const,
      role: 'FARMER_CUSTOMER',
      permissions: [],
    };

    jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: farmerSession,
      isAuthenticated: true,
      isHydrating: false,
      memberships: [
        {
          customerId: 'cust-1',
          dairyId: DAIRY_ID,
          dairyName: 'Sahyadri Cooperative Dairy',
          status: 'APPROVED',
        },
      ],
      logout: jest.fn(async () => {}),
      switchDairy: jest.fn(),
    } as any);

    for (const locale of ['en', 'mr', 'kn'] as const) {
      useCustomerLanguageStore.getState().setLocale(locale);

      const homeHtml = renderWithQuery(<FarmerDashboardScreen />);
      assertCleanLocalizedOutput(homeHtml, locale);
      expect(homeHtml).toContain('12,450.50');
      expect(homeHtml).toContain('1,800.00');

      const colHtml = renderWithQuery(<FarmerCollectionScreen />);
      assertCleanLocalizedOutput(colHtml, locale);
      expect(colHtml).toContain('812.00');

      const ledgerHtml = renderWithQuery(<FarmerLedgerScreen />);
      assertCleanLocalizedOutput(ledgerHtml, locale);
      expect(ledgerHtml).toContain('12,450.50');
      expect(ledgerHtml).not.toContain('farmerLedgerCurrentBal');
      expect(ledgerHtml).not.toContain('commonSettledBadge');

      const billsHtml = renderWithQuery(<FarmerBillsScreen />);
      assertCleanLocalizedOutput(billsHtml, locale);
      expect(billsHtml).toContain('15,000.00');

      assertCleanLocalizedOutput(renderWithQuery(<FarmerProfileScreen />), locale);
      assertCleanLocalizedOutput(renderWithQuery(<FarmerSupportScreen />), locale);
    }

    // Re-verify Forest Green + Ivory invariant in Farmer Portal source files
    const mainDir = path.resolve(__dirname, '../app/(main)');
    const forbiddenColors = ['#F7D6C1', '#FFF7ED', '#FFEDD5', '#FFE9D6', '#FFF9F5', '#FED7AA', '#1E293B'];
    const walkTsx = (dir: string): string[] =>
      fs.readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name);
        return fs.statSync(full).isDirectory() ? walkTsx(full) : name.endsWith('.tsx') ? [full] : [];
      });
    for (const f of walkTsx(mainDir)) {
      const content = fs.readFileSync(f, 'utf8');
      for (const hex of forbiddenColors) {
        expect(content).not.toContain(hex);
      }
      expect(content).not.toContain('variant="orange"');
    }
  });

  it('renders Owner Command Center, Role Home, Staff Modules, Support & More in EN, MR, and KN', () => {
    const ownerSession = {
      token: makeSignedMockJwt({
        actorType: 'STAFF',
        role: 'DAIRY_OWNER',
        organizationId: DAIRY_ID,
      }),
      dairyId: DAIRY_ID,
      dairyName: 'Sahyadri Cooperative Dairy',
      fullName: 'Vikram Deshmukh',
      status: 'APPROVED',
      actorType: 'STAFF' as const,
      role: 'DAIRY_OWNER',
      permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.DAIRY_OWNER,
    };

    jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: ownerSession,
      isAuthenticated: true,
      isHydrating: false,
      memberships: [],
      logout: jest.fn(async () => {}),
      switchDairy: jest.fn(),
    } as any);

    const moduleIds = ['milk-collection', 'farmers', 'billing-payments', 'stock-inventory', 'settings'];

    for (const locale of ['en', 'mr', 'kn'] as const) {
      useCustomerLanguageStore.getState().setLocale(locale);
      assertCleanLocalizedOutput(renderWithQuery(<StaffHomeScreen />), locale);
      assertCleanLocalizedOutput(renderWithQuery(<StaffAnalyticsScreen />), locale);
      assertCleanLocalizedOutput(renderWithQuery(<StaffSupportInboxScreen />), locale);
      assertCleanLocalizedOutput(renderWithQuery(<StaffMoreScreen />), locale);

      for (const moduleId of moduleIds) {
        mockRouteParams = { moduleId };
        assertCleanLocalizedOutput(renderWithQuery(<StaffGuardedModuleShellScreen />), locale);
      }
    }
  });

  it('generates localized Milk Diary printable HTML across EN, MR, and KN without raw keys or missing Indic scripts', () => {
    const sampleRecords: any[] = [
      {
        id: 'rec-1',
        receiptNumber: 'R-01',
        shift: 'MORNING',
        collectionDate: '2026-12-16',
        collectionTime: '06:45',
        animalType: 'COW',
        quantityLiters: 18.25,
        fatPercentage: 4.1,
        snfPercentage: 8.5,
        ratePerLiter: 38.5,
        totalAmount: 702.63,
        operatorName: 'Ramesh',
        operatorId: 'op-1',
        verifiedBiometrically: true,
      },
    ];

    for (const locale of ['en', 'mr', 'kn'] as const) {
      const html = buildPrintableHtmlFallback(
        {
          preset: '7d',
          shift: 'ALL',
          animalType: 'ALL',
          mode: 'print',
          records: sampleRecords,
          dairyName: 'Sahyadri Dairy',
          customerName: 'Suresh Jadhav',
          locale,
        },
        locale
      );
      expect(html).toContain('Noto Sans Devanagari');
      expect(html).toContain('Noto Sans Kannada');
      expect(html).toContain('702.63');
      expect(html).not.toMatch(/\{[a-zA-Z0-9_]+\}/);
      if (locale === 'mr') expect(/[\u0900-\u097F]/.test(html)).toBe(true);
      if (locale === 'kn') expect(/[\u0C80-\u0CFF]/.test(html)).toBe(true);
    }
  });

  it('security regression: language switching never escalates roles/permissions, breaks center scope, bypasses route guards, or wipes offline cached queries', () => {
    const qc = createSeededQueryClient();

    const farmerSession = {
      token: makeSignedMockJwt({
        actorType: 'CUSTOMER',
        role: 'FARMER_CUSTOMER',
        organizationId: DAIRY_ID,
      }),
      dairyId: DAIRY_ID,
      status: 'APPROVED',
      actorType: 'CUSTOMER' as const,
      role: 'FARMER_CUSTOMER',
      permissions: [] as string[],
    };

    const centerOperatorSession = {
      token: makeSignedMockJwt({
        actorType: 'STAFF',
        role: 'COLLECTION_OPERATOR',
        organizationId: DAIRY_ID,
        centerId: CENTER_A,
      }),
      dairyId: DAIRY_ID,
      centerId: CENTER_A,
      centerIds: [CENTER_A],
      status: 'APPROVED',
      actorType: 'STAFF' as const,
      role: 'COLLECTION_OPERATOR',
      permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.COLLECTION_OPERATOR,
    };

    const superAdminSession = {
      token: makeSignedMockJwt({
        actorType: 'STAFF',
        role: 'SUPER_ADMIN',
        organizationId: DAIRY_ID,
      }),
      dairyId: DAIRY_ID,
      status: 'APPROVED',
      actorType: 'STAFF' as const,
      role: 'SUPER_ADMIN',
      permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.DAIRY_OWNER,
    };

    for (const locale of ['en', 'mr', 'kn', 'en'] as const) {
      useCustomerLanguageStore.getState().setLocale(locale);
      expect(useCustomerLanguageStore.getState().locale).toBe(locale);

      // Auth & session objects remain strictly immutable
      expect(farmerSession.actorType).toBe('CUSTOMER');
      expect(farmerSession.role).toBe('FARMER_CUSTOMER');
      expect(centerOperatorSession.actorType).toBe('STAFF');
      expect(centerOperatorSession.role).toBe('COLLECTION_OPERATOR');
      expect(centerOperatorSession.centerId).toBe(CENTER_A);

      // Route isolation stays fail-closed across every locale
      expect(canAccessRouteGroup(farmerSession, '(main)')).toBe(true);
      expect(canAccessRouteGroup(farmerSession, '(staff)')).toBe(false);
      expect(canAccessRouteGroup(centerOperatorSession, '(staff)')).toBe(true);
      expect(canAccessRouteGroup(centerOperatorSession, '(main)')).toBe(false);
      expect(canAccessRouteGroup(superAdminSession, '(staff)')).toBe(false);
      expect(canAccessRouteGroup(superAdminSession, '(main)')).toBe(false);
      expect(evaluateRouteAccess(farmerSession, '/(staff)/module/billing-payments').allowed).toBe(false);
      expect(evaluateRouteAccess(centerOperatorSession, '/(onboarding)/register').allowed).toBe(false);
      expect(evaluateRouteAccess(centerOperatorSession, '/(staff)/module/billing-payments').allowed).toBe(false);

      // Center scope & query gates never open organization-wide endpoints
      const opScope = resolveStaffDataScope(centerOperatorSession);
      expect(opScope.mode).toBe('CENTER_SCOPED');
      expect(opScope.isOrganizationWide).toBe(false);
      expect(opScope.verifiedCenterId).toBe(CENTER_A);

      const opGates = resolveRoleHomeQueryGates('OPERATOR', centerOperatorSession, true);
      expect(opGates.metricsFetchAllowed).toBe(false);
      expect(opGates.sessionsFetchAllowed).toBe(false);
      expect(opGates.pendingCustomersAllowed).toBe(false);
      expect(opGates.cashBankAllowed).toBe(false);
      expect(opGates.feedFinancialAllowed).toBe(false);

      // Offline / cached queries must remain intact across language toggles
      expect(qc.getQueryData(['farmer', 'offline', 'cachedRecord'])).toEqual([
        { id: 'rec-offline-1', qty: 12.5 },
      ]);
    }
  });
});
