import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockStore: Record<string, string> = {};
let capturedOnRefresh: (() => Promise<void> | void) | null = null;
const mockRefetchDevices = jest.fn(async () => undefined);

jest.mock('react-native', () => {
  const React = require('react');
  const flatten = (style: any): Record<string, any> => {
    if (!style) return {};
    if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
    return typeof style === 'object' ? style : {};
  };
  const makeHost = (tag: string) => {
    const Comp = React.forwardRef((props: any, _ref: any) => {
      const { children, style, refreshControl, ...rest } = props || {};
      const resolvedStyle = typeof style === 'function' ? style({ pressed: false }) : style;
      return React.createElement(
        tag,
        {
          ...rest,
          'data-style': JSON.stringify(flatten(resolvedStyle)),
        },
        refreshControl || null,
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
    RefreshControl: (props: any) => {
      capturedOnRefresh = props?.onRefresh ?? null;
      return React.createElement('rn-refresh-control', null);
    },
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
    Line: makeSvg('svg-line'),
    Polygon: makeSvg('svg-polygon'),
    Polyline: makeSvg('svg-polyline'),
    G: makeSvg('svg-g'),
    Defs: makeSvg('svg-defs'),
    LinearGradient: makeSvg('svg-linear-gradient'),
    RadialGradient: makeSvg('svg-radial-gradient'),
    Stop: makeSvg('svg-stop'),
  };
});

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    isDevice: true,
    deviceName: 'Pixel 8',
    expoConfig: { version: '1.0.0' },
  },
}));

jest.mock('expo-file-system', () => ({
  File: jest.fn(),
  Paths: { cache: 'file://cache/' },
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
    SafeAreaProvider: (props: any) =>
      React.createElement('rn-safe-area-provider', props, props?.children),
  };
});

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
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
    refetchDevices: mockRefetchDevices,
    revokeSecondary: jest.fn(),
    markAlertRead: jest.fn(),
  }),
}));

jest.mock('../features/realtime/useStaffConnectivity', () => ({
  useStaffConnectivity: () => ({
    status: 'ONLINE',
    lastCheckedAt: null,
    latencyMs: 25,
    isSyncingQueries: false,
    checkConnection: jest.fn(),
  }),
}));

import * as AuthHookModule from '../features/auth/useAuth';
import { apiClient } from '../services/api-client';
import { customerOperationsService } from '../services/operations.service';
import StaffNotificationsScreen from '../app/(staff)/notifications';
import { canReadSupportAnalytics } from '../features/auth/unified/permissions';

describe('Phase 4.7 P3 Fix — Staff Notifications Support SLA Analytics Permission Gate', () => {
  beforeEach(() => {
    capturedOnRefresh = null;
    mockRefetchDevices.mockClear();
    jest.restoreAllMocks();
  });

  it('does NOT enable or fetch getSupportAnalytics when staff has support ticket access without analytics permissions', async () => {
    const spy = jest.spyOn(customerOperationsService, 'getSupportAnalytics').mockResolvedValue({
      openCount: 99,
    });
    const apiGetSpy = jest.spyOn(apiClient, 'get');
    jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: {
        token: 'tok-staff-ticket-only',
        status: 'APPROVED',
        identityEstablished: true,
        actorType: 'STAFF',
        role: 'COLLECTION_OPERATOR',
        dairyId: '11111111-1111-4111-8111-111111111111',
        centerId: '22222222-2222-4222-8222-222222222222',
        centerIds: ['22222222-2222-4222-8222-222222222222'],
        permissions: ['helpdesk:read', 'helpdesk:create'],
      } as any,
      isLoadingSession: false,
      memberships: [],
    } as any);

    expect(canReadSupportAnalytics(['helpdesk:read', 'helpdesk:create'])).toBe(false);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <StaffNotificationsScreen />
      </QueryClientProvider>
    );

    const cached = qc.getQueryCache().find({
      queryKey: [
        'staff-notifications-support-sla',
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
      ],
    });
    expect((cached?.options as any)?.enabled).toBe(false);

    expect(typeof capturedOnRefresh).toBe('function');
    await capturedOnRefresh?.();
    expect(mockRefetchDevices).toHaveBeenCalledTimes(1);
    expect(spy).not.toHaveBeenCalled();
    expect(apiGetSpy).not.toHaveBeenCalled();

    expect(html).toContain('Support Helpdesk Inbox');
    expect(html).toContain('Authorized helpdesk ticket inbox');
    const supportCardSection = html.split('Recent Device Security Alerts')[0] || '';
    expect(supportCardSection).not.toContain('>0<');
    qc.clear();
  });

  it('enables and fetches Support SLA analytics cleanly when staff has helpdesk:manage or reports:dairy_read', async () => {
    const spy = jest.spyOn(customerOperationsService, 'getSupportAnalytics').mockResolvedValue({
      openCount: 7,
    });
    jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: {
        token: 'tok-staff-analytics',
        status: 'APPROVED',
        identityEstablished: true,
        actorType: 'STAFF',
        role: 'CENTER_MANAGER',
        dairyId: '11111111-1111-4111-8111-111111111111',
        centerId: '22222222-2222-4222-8222-222222222222',
        centerIds: ['22222222-2222-4222-8222-222222222222'],
        permissions: ['helpdesk:read', 'reports:dairy_read'],
      } as any,
      isLoadingSession: false,
      memberships: [],
    } as any);

    expect(canReadSupportAnalytics(['helpdesk:read', 'reports:dairy_read'])).toBe(true);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <StaffNotificationsScreen />
      </QueryClientProvider>
    );

    const cached = qc.getQueryCache().find({
      queryKey: [
        'staff-notifications-support-sla',
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
      ],
    });
    expect((cached?.options as any)?.enabled).toBe(true);
    await cached?.fetch();
    expect(spy).toHaveBeenCalledTimes(1);

    const htmlAfter = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <StaffNotificationsScreen />
      </QueryClientProvider>
    );
    expect(htmlAfter).toContain('Support Helpdesk Inbox');
    expect(htmlAfter).toContain('7');

    await capturedOnRefresh?.();
    expect(spy).toHaveBeenCalledTimes(2);
    qc.clear();
  });

  it('does NOT allow DAIRY_OWNER role label alone with empty permissions to bypass analytics gate', async () => {
    const spy = jest.spyOn(customerOperationsService, 'getSupportAnalytics').mockResolvedValue({
      openCount: 12,
    });
    jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: {
        token: 'tok-owner-revoked-perms',
        status: 'APPROVED',
        identityEstablished: true,
        actorType: 'STAFF',
        role: 'DAIRY_OWNER',
        dairyId: '11111111-1111-4111-8111-111111111111',
        permissions: [],
      } as any,
      isLoadingSession: false,
      memberships: [],
    } as any);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <StaffNotificationsScreen />
      </QueryClientProvider>
    );

    const cached = qc.getQueryCache().find({
      queryKey: [
        'staff-notifications-support-sla',
        '11111111-1111-4111-8111-111111111111',
        null,
      ],
    });
    expect((cached?.options as any)?.enabled).toBe(false);

    await capturedOnRefresh?.();
    expect(spy).not.toHaveBeenCalled();
    expect(html).not.toContain('Support Helpdesk Inbox');
    qc.clear();
  });
});
