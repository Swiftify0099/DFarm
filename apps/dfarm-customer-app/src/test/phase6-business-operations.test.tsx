import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockStore: Record<string, string> = {};
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
let mockRouteParams: Record<string, string> = { moduleId: 'milk-collection' };
let mockConnectivityStatus: 'ONLINE' | 'OFFLINE' = 'ONLINE';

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
    useWindowDimensions: () => ({ width: 840, height: 1024, scale: 2, fontScale: 1 }),
    AppState: {
      currentState: 'active',
      addEventListener: jest.fn(() => ({ remove: jest.fn() })),
    },
    Platform: { OS: 'web', Version: '14' },
    StyleSheet: {
      create: <T extends Record<string, any>>(styles: T): T => styles,
      flatten,
      absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    },
  };
});

jest.mock('react-native-svg', () => {
  const React = require('react');
  const makeSvg = (tag: string) => (props: any) =>
    React.createElement(tag, props, props?.children);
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
  useStaffConnectivityStore: {
    getState: () => ({ status: mockConnectivityStatus }),
  },
  useStaffConnectivity: () => ({
    status: mockConnectivityStatus,
    lastCheckedAt: '2026-12-17T10:00:00.000Z',
    latencyMs: 14,
    isSyncingQueries: false,
    checkConnection: jest.fn(async () => {}),
  }),
}));

jest.mock('../features/realtime/useCustomerRealtimeSync', () => ({
  useRealtimeStatusStore: (selector: any) =>
    selector
      ? selector({ connectionState: mockConnectivityStatus === 'ONLINE' ? 'CONNECTED' : 'OFFLINE' })
      : 'CONNECTED',
  useCustomerRealtimeSync: () => ({
    connectionState: mockConnectivityStatus === 'ONLINE' ? 'CONNECTED' : 'OFFLINE',
  }),
}));

jest.mock('../features/devices/useMobileDevices', () => ({
  useMobileDevices: () => ({
    activeDevices: [],
    revokedDevices: [],
    alerts: [],
    unreadAlertsCount: 0,
    maxDevices: 2,
    isLoadingDevices: false,
    refetchDevices: jest.fn(),
  }),
}));

import { apiClient } from '../services/api-client';
import { dairyBusinessService } from '../services/dairy-business.service';
import * as AuthHookModule from '../features/auth/useAuth';
import { BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE } from '../features/auth/unified/permissions';
import {
  OfflineSensitiveBusinessError,
  assertOnlineForSensitiveBusinessAction,
  buildSessionIdentitySignature,
  clearSensitiveBusinessQueries,
  createOperationIdempotencyKey,
  shouldRetrySafeOnlineQuery,
} from '../features/business/queryLifecycle';
import {
  PHASE6_DISABLED_BUSINESS_ENTITIES,
  assertOfflineEntityAllowed,
  sanitizeAndValidateOfflinePayload,
} from '../offline/security';
import { OfflineSensitiveNoticeBanner } from '../components/BusinessOperationFeedback';
import StaffGuardedModuleShellScreen from '../app/(staff)/module/[moduleId]';
import * as CustomerLanguageModule from '../features/i18n/useCustomerLanguage';
import {
  clearObservedMissingTranslationKeys,
  getObservedMissingTranslationKeys,
  translateMessage,
  useCustomerLanguageStore,
  type CustomerLocale,
} from '../features/i18n/useCustomerLanguage';

function renderWithQuery(node: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderToStaticMarkup(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}

function makeOwnerSession() {
  return {
    token: 'owner-tok-1',
    userId: 'usr-owner-1',
    actorType: 'STAFF' as const,
    role: 'DAIRY_OWNER',
    status: 'APPROVED',
    fullName: 'Vikram Pawar',
    dairyId: 'dairy-sah-1',
    dairyName: 'Sahyadri Cooperative',
    permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.DAIRY_OWNER as string[],
    hasGlobalScope: true,
    centerIds: ['center-a', 'center-b'],
  };
}

function setRenderLocale(loc: CustomerLocale) {
  useCustomerLanguageStore.setState({ locale: loc });
  jest.spyOn(CustomerLanguageModule, 'useCustomerTranslation').mockReturnValue({
    locale: loc,
    setLocale: jest.fn(),
    toggleLocale: jest.fn(),
    t: (k, p) => translateMessage(k, loc, p),
  });
}

describe('Phase 6 — Unified Dairy Business Operations, Offline Security & Localization', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    mockConnectivityStatus = 'ONLINE';
    mockRouteParams = { moduleId: 'milk-collection' };
    clearObservedMissingTranslationKeys();
    useCustomerLanguageStore.setState({ locale: 'en' });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'navigator', {
      value: undefined,
      configurable: true,
      writable: true,
    });
  });

  it('1. Enforces memory-only query cleanup and safe retry policy across identity transitions', () => {
    const qc = new QueryClient();
    qc.setQueryData(['dairy-profile'], { id: 'p1' });
    qc.setQueryData(['staff-mod-bills'], [{ id: 'b1' }]);
    qc.setQueryData(['phase6-customer-detail'], { id: 'c1' });
    qc.setQueryData(['auth'], { token: 'keep-unless-requested' });

    clearSensitiveBusinessQueries(qc);
    expect(qc.getQueryData(['dairy-profile'])).toBeUndefined();
    expect(qc.getQueryData(['staff-mod-bills'])).toBeUndefined();
    expect(qc.getQueryData(['phase6-customer-detail'])).toBeUndefined();
    expect(qc.getQueryData(['auth'])).toEqual({ token: 'keep-unless-requested' });

    clearSensitiveBusinessQueries(qc, { includeAuth: true });
    expect(qc.getQueryData(['auth'])).toBeUndefined();

    const sig1 = buildSessionIdentitySignature(makeOwnerSession() as any);
    const sig2 = buildSessionIdentitySignature({ ...makeOwnerSession(), dairyId: 'dairy-other' } as any);
    expect(sig1).not.toBe(sig2);
    expect(buildSessionIdentitySignature(null)).toBe('ANON');

    expect(shouldRetrySafeOnlineQuery(0, { response: { status: 403 } })).toBe(false);
    expect(shouldRetrySafeOnlineQuery(0, { response: { status: 401 } })).toBe(false);
    expect(shouldRetrySafeOnlineQuery(0, { response: { status: 422 } })).toBe(false);
    expect(shouldRetrySafeOnlineQuery(0, new OfflineSensitiveBusinessError())).toBe(false);
    expect(shouldRetrySafeOnlineQuery(0, { response: { status: 503 } })).toBe(true);
    expect(shouldRetrySafeOnlineQuery(2, { response: { status: 503 } })).toBe(false);
  });

  it('2. Fails closed offline and preserves Phase 5.7 blocked business entities (14 entities)', async () => {
    mockConnectivityStatus = 'OFFLINE';
    expect(() => assertOnlineForSensitiveBusinessAction()).toThrow(
      OfflineSensitiveBusinessError
    );
    mockConnectivityStatus = 'ONLINE';

    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: false },
      configurable: true,
      writable: true,
    });
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValue({ data: {} } as any);
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValue({ data: {} } as any);

    await expect(
      dairyBusinessService.createMilkIntake({
        customerId: 'cust-1',
        milkCategory: 'COW',
        weightLiters: 10,
        fatPercentage: 4.5,
      })
    ).rejects.toThrow(OfflineSensitiveBusinessError);

    await expect(dairyBusinessService.listBulkDispatches()).rejects.toThrow(
      OfflineSensitiveBusinessError
    );
    expect(postSpy).not.toHaveBeenCalled();
    expect(getSpy).not.toHaveBeenCalled();

    // Every sensitive dairy entity must remain hard-blocked in Phase 5 offline storage
    expect(PHASE6_DISABLED_BUSINESS_ENTITIES.size).toBe(14);
    for (const blockedEntity of PHASE6_DISABLED_BUSINESS_ENTITIES) {
      expect(() => assertOfflineEntityAllowed(blockedEntity)).toThrow();
    }
    expect(() =>
      sanitizeAndValidateOfflinePayload(
        { farmerName: 'Ramesh', weightLiters: 12 },
        { entityType: 'CLIENT_NOTE' }
      )
    ).toThrow();
  });

  it('3. Forwards single-attempt idempotency keys and parses backend contracts accurately', async () => {
    const key1 = createOperationIdempotencyKey('COLL');
    const key2 = createOperationIdempotencyKey('COLL');
    expect(key1).not.toBe(key2);
    expect(key1.startsWith('COLL-')).toBe(true);

    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValue({
      data: {
        success: true,
        receiptNumber: 'RCP-1001',
        customerId: 'cust-1',
        farmerCode: 'F001',
        farmerName: 'Ganesh Patil',
        data: { totalAmount: 420.5, appliedRatePerLiter: 42.05 },
      },
    } as any);

    const intakeRes = await dairyBusinessService.createMilkIntake({
      customerId: 'cust-1',
      milkCategory: 'COW',
      weightLiters: 10,
      fatPercentage: 4.4,
      snfPercentage: 8.6,
      idempotencyKey: key1,
    });
    expect(intakeRes.receiptNumber).toBe('RCP-1001');
    expect(intakeRes.totalAmount).toBe(420.5);
    expect(postSpy).toHaveBeenCalledWith(
      '/collections/intake',
      expect.objectContaining({ idempotencyKey: key1, weightLiters: 10 }),
      expect.objectContaining({ headers: { 'Idempotency-Key': key1, 'X-Idempotency-Key': key1 } })
    );

    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValue({
      data: {
        success: true,
        data: {
          versionId: 'ver-1',
          axesMode: 'FAT_SNF',
          milkCategory: 'COW',
          cells: [{ fat: 4.5, snf: 8.5, degree: null, ratePerLiter: 43.25 }],
        },
      },
    } as any);
    const cells = await dairyBusinessService.getRateChartVersionCells('ver-1');
    expect(getSpy).toHaveBeenCalledWith('/rate-charts/versions/ver-1/cells');
    expect(cells).toEqual([
      { fatPercentage: 4.5, snfPercentage: 8.5, degreeValue: null, ratePerLiter: 43.25 },
    ]);
  });

  it('4. Renders all 11 interactive Staff modules cleanly in EN, MR, and KN with zero missing keys', () => {
    jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: makeOwnerSession() as any,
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
    });
    jest.spyOn(apiClient, 'get').mockResolvedValue({ data: { data: [] } } as any);

    const modules = [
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

    const locales: CustomerLocale[] = ['en', 'mr', 'kn'];
    for (const loc of locales) {
      setRenderLocale(loc);
      for (const modId of modules) {
        mockRouteParams = { moduleId: modId };
        const html = renderWithQuery(<StaffGuardedModuleShellScreen />);
        expect(html).not.toContain('StaffAccessDeniedView');
        expect(html).not.toMatch(/\{[a-zA-Z0-9_]+\}/);
        if (modId === 'milk-collection') {
          if (loc === 'en') expect(html).toContain('Online Operations');
          if (loc === 'mr') expect(html).toContain('ऑनलाइन कामकाज');
          if (loc === 'kn') expect(html).toContain('ಆನ್‌ಲೈನ್ ಕಾರ್ಯಾಚರಣೆ');
        }
      }
    }
    expect(getObservedMissingTranslationKeys()).toEqual([]);
  });

  it('5. Displays honest trilingual offline banner across EN/MR/KN when device is offline', () => {
    mockConnectivityStatus = 'OFFLINE';

    setRenderLocale('en');
    expect(renderWithQuery(<OfflineSensitiveNoticeBanner />)).toContain(
      'Offline — Live Server Required'
    );

    setRenderLocale('mr');
    expect(renderWithQuery(<OfflineSensitiveNoticeBanner />)).toContain('ऑफलाइन');

    setRenderLocale('kn');
    expect(renderWithQuery(<OfflineSensitiveNoticeBanner />)).toContain('ಆಫ್‌ಲೈನ್');

    jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: makeOwnerSession() as any,
      isLoadingSession: false,
      memberships: [],
    } as any);
    setRenderLocale('en');
    mockRouteParams = { moduleId: 'milk-collection' };
    const offlineModHtml = renderWithQuery(<StaffGuardedModuleShellScreen />);
    expect(offlineModHtml).toContain('Read-Only Shell');
    expect(offlineModHtml).toContain('Offline — Live Server Required');
  });

  it('6. Keeps org-wide Phase 6 financial workflows strictly gated for center-bound staff', () => {
    const managerSession = {
      token: 'mgr-tok',
      userId: 'usr-mgr-1',
      actorType: 'STAFF' as const,
      role: 'CENTER_MANAGER',
      status: 'APPROVED',
      fullName: 'Suresh Kulkarni',
      dairyId: 'dairy-sah-1',
      dairyName: 'Sahyadri Cooperative',
      centerId: 'center-a',
      centerName: 'Center A',
      permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.CENTER_MANAGER as string[],
      hasGlobalScope: false,
      centerIds: ['center-a'],
    };
    jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: managerSession as any,
      isLoadingSession: false,
      memberships: [],
    } as any);
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValue({ data: { data: [] } } as any);

    for (const orgModule of [
      'billing-payments',
      'advances',
      'ledger',
      'bonus-incentives',
      'retail-dispatch',
    ]) {
      mockRouteParams = { moduleId: orgModule };
      const html = renderWithQuery(<StaffGuardedModuleShellScreen />);
      expect(html).toContain('Organization-Wide Access Required');
      expect(html).toContain('Read-Only Shell');
    }

    // Center-bound GET calls (if any on rate-charts) must never touch org-wide retail/bills/bonus
    const calledUrls = getSpy.mock.calls.map((c) => String(c[0]));
    expect(calledUrls.some((u) => u.includes('/bills') || u.includes('/bonus'))).toBe(false);
  });
});
