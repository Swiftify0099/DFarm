import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockCheckConnection = jest.fn();
const mockRefetchDevices = jest.fn();
const mockLogout = jest.fn(async () => {});
const mockSecureStore: Record<string, string> = {};

// Capture Pressable onPress callbacks keyed by accessibilityLabel/children text for action verification
const capturedButtons: Array<{ label: string; onPress?: () => any }> = [];

function extractText(node: any): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join(' ');
  if (node?.props) return extractText(node.props.children);
  return '';
}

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
      const renderedChildren =
        typeof children === 'function' ? children({ pressed: false }) : children;
      if (tag === 'rn-pressable') {
        const label =
          String(rest.accessibilityLabel || '').trim() ||
          extractText(renderedChildren).replace(/\s+/g, ' ').trim();
        if (label) {
          capturedButtons.push({ label, onPress: rest.onPress });
        }
      }
      return React.createElement(
        tag,
        {
          ...rest,
          'data-style': JSON.stringify(flatten(resolvedStyle)),
        },
        refreshControl || null,
        renderedChildren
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
    RefreshControl: () => React.createElement('rn-refresh-control', null),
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
    mockSecureStore[k] = v;
  }),
  getItemAsync: jest.fn(async (k: string) => mockSecureStore[k] ?? null),
  deleteItemAsync: jest.fn(async (k: string) => {
    delete mockSecureStore[k];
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
    push: mockPush,
    replace: mockReplace,
    back: mockBack,
  }),
  Redirect: (props: any) => require('react').createElement('rn-redirect', props),
  Tabs: Object.assign(
    (props: any) => require('react').createElement('rn-tabs', props, props?.children),
    {
      Screen: (props: any) => require('react').createElement('rn-tab-screen', props),
    }
  ),
}));

import * as AuthHookModule from '../features/auth/useAuth';
import * as UnifiedAuthModule from '../features/auth/unified/useUnifiedAuth';
import * as MobileDevicesModule from '../features/devices/useMobileDevices';
import * as ConnectivityModule from '../features/realtime/useStaffConnectivity';
import * as CustomerLanguageModule from '../features/i18n/useCustomerLanguage';
import { BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE } from '../features/auth/unified/permissions';
import { clearSensitiveBusinessQueries } from '../features/business/queryLifecycle';
import StaffHomeScreen from '../app/(staff)/index';
import StaffAnalyticsScreen from '../app/(staff)/analytics';
import StaffNotificationsScreen from '../app/(staff)/notifications';
import StaffScanActionScreen from '../app/(staff)/scan';
import StaffSupportInboxScreen from '../app/(staff)/support';
import StaffSecurityScreen from '../app/(staff)/security';
import StaffMoreScreen from '../app/(staff)/more';
import { StaffModuleShellView } from '../components/StaffModuleShells';

const DAIRY_ID = '11111111-1111-4111-8111-111111111111';
const CENTER_ID = '22222222-2222-4222-8222-222222222222';

function makeJwt(claims: Record<string, unknown>): string {
  const enc = (obj: object) =>
    Buffer.from(JSON.stringify(obj))
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  return `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc({
    sub: 'staff-1',
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...claims,
  })}.sig`;
}

function makeOwnerSession(overrides?: Record<string, unknown>) {
  return {
    token: makeJwt({ actorType: 'STAFF', role: 'DAIRY_OWNER', organizationId: DAIRY_ID }),
    status: 'APPROVED',
    customerId: 'raw-private-user-id-999',
    personId: 'raw-private-person-id-888',
    mobileDeviceId: 'raw-private-device-uuid-777',
    mobileDeviceSlot: 'SECONDARY',
    dairyId: DAIRY_ID,
    dairyName: 'Sahyadri Cooperative Dairy',
    dairyCode: 'SAH-01',
    centerId: CENTER_ID,
    centerName: 'Pune West Center',
    fullName: 'Vikram Deshmukh',
    phoneNumber: '9876543210',
    actorType: 'STAFF' as const,
    role: 'DAIRY_OWNER',
    identityEstablished: true,
    permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.DAIRY_OWNER as string[],
    ...overrides,
  };
}

function wrap(el: React.ReactElement, qc?: QueryClient): string {
  const client = qc ?? new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, el));
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function findHeaderUsagesInSrc(): Array<{ file: string; line: number; text: string }> {
  const srcRoot = path.resolve(__dirname, '..');
  const hits: Array<{ file: string; line: number; text: string }> = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir)) {
      const full = path.join(dir, entry);
      const stat = fs.statSync(full);
      if (stat.isDirectory()) {
        if (entry === 'test' || entry === 'node_modules') continue;
        walk(full);
      } else if (/\.(ts|tsx)$/.test(entry)) {
        const rel = path.relative(srcRoot, full).replace(/\\/g, '/');
        if (rel === 'components/UnifiedStaffShellHeader.tsx' || rel === 'components/index.ts') {
          continue;
        }
        const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
        lines.forEach((line, idx) => {
          if (line.includes('ConnectedStaffShellHeader')) {
            hits.push({ file: rel, line: idx + 1, text: line.trim() });
          }
        });
      }
    }
  };
  walk(srcRoot);
  return hits;
}

describe('Staff Unified Header Cleanup & Profile Consolidation', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    mockPush.mockClear();
    mockReplace.mockClear();
    mockBack.mockClear();
    mockCheckConnection.mockClear();
    mockRefetchDevices.mockClear();
    mockLogout.mockClear();
    capturedButtons.length = 0;
    CustomerLanguageModule.useCustomerLanguageStore.setState({ locale: 'en' });

    jest.spyOn(CustomerLanguageModule, 'useCustomerTranslation').mockImplementation(() => {
      const state = CustomerLanguageModule.useCustomerLanguageStore.getState();
      return {
        locale: state.locale,
        setLocale: state.setLocale,
        toggleLocale: state.toggleLocale,
        t: (key, params) => CustomerLanguageModule.translateMessage(key, state.locale, params),
      };
    });

    jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: makeOwnerSession(),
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
      logout: mockLogout as any,
    } as any);

    jest.spyOn(UnifiedAuthModule, 'useUnifiedAuth').mockReturnValue({
      availableContexts: {
        personId: 'raw-private-person-id-888',
        selectableContexts: [
          {
            contextId: 'ctx-staff-1',
            contextType: 'STAFF',
            actorType: 'STAFF',
            role: 'DAIRY_OWNER',
            displayName: 'Vikram Deshmukh',
            organizationId: DAIRY_ID,
            dairyName: 'Sahyadri Cooperative Dairy',
            dairyCode: 'SAH-01',
            centerId: CENTER_ID,
            centerName: 'Pune West Center',
            isSelectable: true,
          },
          {
            contextId: 'ctx-farmer-1',
            contextType: 'FARMER',
            actorType: 'CUSTOMER',
            role: 'FARMER_CUSTOMER',
            displayName: 'Vikram Deshmukh',
            organizationId: DAIRY_ID,
            dairyName: 'Sahyadri Cooperative Dairy',
            dairyCode: 'SAH-01',
            centerId: CENTER_ID,
            centerName: 'Pune West Center',
            isSelectable: true,
          },
        ],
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
      requestStaffInviteOtp: jest.fn() as any,
      activateStaffInvite: jest.fn() as any,
      logout: mockLogout as any,
    } as any);

    jest.spyOn(MobileDevicesModule, 'useMobileDevices').mockReturnValue({
      devicesData: {
        success: true,
        personId: 'raw-private-person-id-888',
        maxDevices: 2,
        activeDevices: [
          {
            id: 'dev-other',
            slot: 'PRIMARY',
            status: 'ACTIVE',
            platform: 'IOS',
            deviceName: 'Other Phone iPhone 15',
            deviceModel: 'iPhone15,2',
            osVersion: '18.0',
            maskedInstallationId: '••••1111',
            registeredAt: '2026-01-01T08:00:00.000Z',
            lastSeenAt: '2026-02-01T09:00:00.000Z',
            isCurrentDevice: false,
          },
          {
            id: 'dev-current',
            slot: 'SECONDARY',
            status: 'ACTIVE',
            platform: 'ANDROID',
            deviceName: 'Pixel 8 Pro',
            deviceModel: 'Pixel 8 Pro',
            osVersion: '14',
            maskedInstallationId: 'raw-unmasked-inst-id-98ab',
            registeredAt: '2026-03-01T10:00:00.000Z',
            lastSeenAt: '2026-12-18T11:30:00.000Z',
            isCurrentDevice: true,
          },
        ],
        revokedDevices: [],
        alerts: [],
        unreadAlertsCount: 4,
      },
      activeDevices: [
        {
          id: 'dev-other',
          slot: 'PRIMARY',
          status: 'ACTIVE',
          platform: 'IOS',
          deviceName: 'Other Phone iPhone 15',
          deviceModel: 'iPhone15,2',
          osVersion: '18.0',
          maskedInstallationId: '••••1111',
          registeredAt: '2026-01-01T08:00:00.000Z',
          lastSeenAt: '2026-02-01T09:00:00.000Z',
          isCurrentDevice: false,
        },
        {
          id: 'dev-current',
          slot: 'SECONDARY',
          status: 'ACTIVE',
          platform: 'ANDROID',
          deviceName: 'Pixel 8 Pro',
          deviceModel: 'Pixel 8 Pro',
          osVersion: '14',
          maskedInstallationId: 'raw-unmasked-inst-id-98ab',
          registeredAt: '2026-03-01T10:00:00.000Z',
          lastSeenAt: '2026-12-18T11:30:00.000Z',
          isCurrentDevice: true,
        },
      ],
      revokedDevices: [],
      alerts: [],
      unreadAlertsCount: 4,
      maxDevices: 2,
      isLoadingDevices: false,
      devicesError: null,
      refetchDevices: mockRefetchDevices as any,
      revokeSecondary: jest.fn() as any,
      isRevokingSecondary: false,
      markAlertRead: jest.fn() as any,
      requestRecoveryOtp: jest.fn() as any,
      isRequestingRecoveryOtp: false,
      completePrimaryRecovery: jest.fn() as any,
      isCompletingRecovery: false,
    } as any);

    jest.spyOn(ConnectivityModule, 'useStaffConnectivity').mockReturnValue({
      status: 'ONLINE',
      latencyMs: 38,
      lastCheckedAt: '2026-12-19T03:30:00.000Z',
      isSyncingQueries: false,
      checkConnection: mockCheckConnection,
    });
  });

  it('regression guard: only Staff Dashboard (/(staff)/index.tsx) references ConnectedStaffShellHeader', () => {
    const usages = findHeaderUsagesInSrc();
    const uniqueFiles = Array.from(new Set(usages.map((u) => u.file)));
    expect(uniqueFiles).toEqual(['app/(staff)/index.tsx']);

    const dashboardSrc = fs.readFileSync(
      path.resolve(__dirname, '../app/(staff)/index.tsx'),
      'utf8'
    );
    expect(dashboardSrc).toContain('<ConnectedStaffShellHeader showContextStrip={false} />');

    // Non-dashboard routes & StaffModuleShells must never import or render ConnectedStaffShellHeader
    for (const rel of [
      '../app/(staff)/analytics.tsx',
      '../app/(staff)/more.tsx',
      '../app/(staff)/notifications.tsx',
      '../app/(staff)/scan.tsx',
      '../app/(staff)/support.tsx',
      '../app/(staff)/security.tsx',
      '../components/StaffModuleShells.tsx',
      '../app/(main)/profile/index.tsx',
    ]) {
      const src = fs.readFileSync(path.resolve(__dirname, rel), 'utf8');
      expect(src).not.toContain('ConnectedStaffShellHeader');
      expect(src).not.toContain('UnifiedStaffShellHeader');
    }

    // Staff bottom tab keeps route name="more" but displays Profile label & NavProfileIcon
    const layoutSrc = fs.readFileSync(
      path.resolve(__dirname, '../app/(staff)/_layout.tsx'),
      'utf8'
    );
    expect(layoutSrc).toContain('name="more"');
    expect(layoutSrc).toContain("t('tabProfile')");
    expect(layoutSrc).toContain('NavProfileIcon');
    expect(layoutSrc).not.toContain('MoreDotsIcon');
  });

  it('Dashboard renders Brand Bar without context strip and keeps Notifications + Profile shortcuts working', () => {
    const html = wrap(<StaffHomeScreen />);
    const text = stripTags(html);

    // Brand bar visible with unread badge count
    expect(text).toContain('DDFarm');
    expect(text).toContain('4');

    // Context strip elements are NOT rendered in the header
    expect(text).not.toContain('SAH-01');
    expect(text).not.toContain('Switch Account / Role');
    expect(text).not.toContain('SECONDARY');

    // Profile shortcut navigates to /(staff)/more
    const profileBtn = capturedButtons.find((b) => b.label === 'Profile');
    expect(profileBtn).toBeDefined();
    profileBtn!.onPress?.();
    expect(mockPush).toHaveBeenCalledWith('/(staff)/more');

    // Notifications shortcut navigates to /(staff)/notifications
    const notifBtn = capturedButtons.find((b) => b.label === 'Alerts');
    expect(notifBtn).toBeDefined();
    notifBtn!.onPress?.();
    expect(mockPush).toHaveBeenCalledWith('/(staff)/notifications');
  });

  it('non-dashboard staff screens render without the global DDFarm Brand Bar while keeping their own headers', () => {
    const analyticsHtml = stripTags(wrap(<StaffAnalyticsScreen />));
    expect(analyticsHtml).toContain('Analytics');
    expect(analyticsHtml).not.toContain('Dairy Operations');

    const notifHtml = stripTags(wrap(<StaffNotificationsScreen />));
    expect(notifHtml).toContain('Notifications');
    expect(notifHtml).not.toContain('Dairy Operations');

    const scanHtml = stripTags(wrap(<StaffScanActionScreen />));
    expect(scanHtml).toContain('Scan');
    expect(scanHtml).not.toContain('Dairy Operations');

    const supportHtml = stripTags(wrap(<StaffSupportInboxScreen />));
    expect(supportHtml).toContain('Support');
    expect(supportHtml).toContain('Pune West Center');
    expect(supportHtml).not.toContain('Dairy Operations');

    const moduleHtml = stripTags(wrap(<StaffModuleShellView moduleId="milk-collection" />));
    expect(moduleHtml).toContain('Milk Collection');
    expect(moduleHtml).not.toContain('Dairy Operations');

    const securityHtml = stripTags(wrap(<StaffSecurityScreen />));
    expect(securityHtml).toContain('Account &amp; Device Security');
    expect(securityHtml).not.toContain('Dairy Operations');
  });

  it('Staff Profile consolidates identity, dairy context, switch account, current device (masked), connectivity, language, and logout', async () => {
    const html = wrap(<StaffMoreScreen />);
    const text = stripTags(html);

    // 1. Identity (no raw private IDs or unmasked phone)
    expect(text).toContain('Profile &amp; Account');
    expect(text).toContain('Vikram Deshmukh');
    expect(text).toContain('Dairy Owner');
    expect(text).toContain('••••••3210');
    expect(text).not.toContain('9876543210');
    expect(text).not.toContain('raw-private-user-id-999');
    expect(text).not.toContain('raw-private-person-id-888');
    expect(text).not.toContain('raw-private-device-uuid-777');

    // 2. Current dairy and center
    expect(text).toContain('Sahyadri Cooperative Dairy (SAH-01)');
    expect(text).toContain('Pune West Center');

    // 3. Switch Account shown because selectableContexts.length > 1
    expect(text).toContain('Switch Account / Role');
    expect(text).toContain('2 authorized accounts');

    // 4. Current device selected via isCurrentDevice (ignores non-current iPhone 15) and ID is masked
    expect(text).toContain('Pixel 8 Pro');
    expect(text).not.toContain('Other Phone iPhone 15');
    expect(text).toContain('ANDROID');
    expect(text).toContain('14');
    expect(text).toContain('SECONDARY');
    expect(text).toContain('••••98ab');
    expect(text).not.toContain('raw-unmasked-inst-id-98ab');

    // 5. Security shortcut opens /(staff)/security
    const secBtn = capturedButtons.find((b) => b.label === 'Device & Security Settings');
    expect(secBtn).toBeDefined();
    secBtn!.onPress?.();
    expect(mockPush).toHaveBeenCalledWith('/(staff)/security');

    // 6. Connectivity ONLINE with latency & manual check
    expect(text).toContain('Server Online');
    expect(text).toContain('38 ms');
    const checkBtn = capturedButtons.find((b) => b.label === 'Check Status');
    expect(checkBtn).toBeDefined();
    checkBtn!.onPress?.();
    expect(mockCheckConnection).toHaveBeenCalledTimes(1);

    // 7. Language selector & Logout
    expect(text).toContain('English');
    expect(text).toContain('मराठी');
    expect(text).toContain('ಕನ್ನಡ');
    const logoutBtn = capturedButtons.find((b) => b.label === 'Secure Logout');
    expect(logoutBtn).toBeDefined();
    await logoutBtn!.onPress?.();
    expect(mockLogout).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/unified-login');
  });

  it('hides Switch Account when only one authorized context exists', () => {
    jest.spyOn(UnifiedAuthModule, 'useUnifiedAuth').mockReturnValue({
      availableContexts: {
        personId: 'p1',
        selectableContexts: [
          {
            contextId: 'ctx-only',
            contextType: 'STAFF',
            actorType: 'STAFF',
            role: 'DAIRY_OWNER',
            displayName: 'Vikram Deshmukh',
            organizationId: DAIRY_ID,
            dairyName: 'Sahyadri Cooperative Dairy',
            dairyCode: 'SAH-01',
            centerId: CENTER_ID,
            centerName: 'Pune West Center',
            isSelectable: true,
          },
        ],
      },
      logout: mockLogout as any,
    } as any);

    const text = stripTags(wrap(<StaffMoreScreen />));
    expect(text).not.toContain('Switch Account / Role');
  });

  it('renders device loading, error, empty, missing current device, revoked, and offline connectivity truthfully', () => {
    // Loading state
    jest.spyOn(MobileDevicesModule, 'useMobileDevices').mockReturnValue({
      devicesData: undefined,
      activeDevices: [],
      revokedDevices: [],
      alerts: [],
      unreadAlertsCount: 0,
      maxDevices: 2,
      isLoadingDevices: true,
      devicesError: null,
      refetchDevices: mockRefetchDevices as any,
    } as any);
    expect(stripTags(wrap(<StaffMoreScreen />))).toContain('Loading device details');

    // Error state
    jest.spyOn(MobileDevicesModule, 'useMobileDevices').mockReturnValue({
      devicesData: undefined,
      activeDevices: [],
      revokedDevices: [],
      alerts: [],
      unreadAlertsCount: 0,
      maxDevices: 2,
      isLoadingDevices: false,
      devicesError: new Error('Network failed'),
      refetchDevices: mockRefetchDevices as any,
    } as any);
    expect(stripTags(wrap(<StaffMoreScreen />))).toContain('Unable to load device details right now.');

    // Empty state
    jest.spyOn(MobileDevicesModule, 'useMobileDevices').mockReturnValue({
      devicesData: { success: true, activeDevices: [], revokedDevices: [] },
      activeDevices: [],
      revokedDevices: [],
      alerts: [],
      unreadAlertsCount: 0,
      maxDevices: 2,
      isLoadingDevices: false,
      devicesError: null,
      refetchDevices: mockRefetchDevices as any,
    } as any);
    expect(stripTags(wrap(<StaffMoreScreen />))).toContain(
      'No bound mobile devices were returned for this account.'
    );

    // Missing current device record
    jest.spyOn(MobileDevicesModule, 'useMobileDevices').mockReturnValue({
      devicesData: { success: true },
      activeDevices: [
        {
          id: 'other-only',
          slot: 'PRIMARY',
          status: 'ACTIVE',
          platform: 'ANDROID',
          deviceName: 'Other Phone',
          deviceModel: 'Model X',
          maskedInstallationId: '••••1234',
          registeredAt: '2026-01-01T00:00:00.000Z',
          lastSeenAt: '2026-01-02T00:00:00.000Z',
          isCurrentDevice: false,
        },
      ],
      revokedDevices: [],
      alerts: [],
      unreadAlertsCount: 0,
      maxDevices: 2,
      isLoadingDevices: false,
      devicesError: null,
      refetchDevices: mockRefetchDevices as any,
    } as any);
    expect(stripTags(wrap(<StaffMoreScreen />))).toContain(
      'This device could not be matched to an active device record.'
    );

    // Revoked current device
    jest.spyOn(MobileDevicesModule, 'useMobileDevices').mockReturnValue({
      devicesData: { success: true },
      activeDevices: [],
      revokedDevices: [
        {
          id: 'rev-cur',
          slot: 'SECONDARY',
          status: 'REVOKED',
          platform: 'ANDROID',
          deviceName: 'Old Phone',
          deviceModel: 'Pixel 6',
          maskedInstallationId: '••••5678',
          registeredAt: '2025-01-01T00:00:00.000Z',
          lastSeenAt: '2025-06-01T00:00:00.000Z',
          isCurrentDevice: true,
        },
      ],
      alerts: [],
      unreadAlertsCount: 0,
      maxDevices: 2,
      isLoadingDevices: false,
      devicesError: null,
      refetchDevices: mockRefetchDevices as any,
    } as any);
    expect(stripTags(wrap(<StaffMoreScreen />))).toContain('This device access has been revoked.');

    // Offline connectivity never shows Server Online or false latency
    jest.spyOn(ConnectivityModule, 'useStaffConnectivity').mockReturnValue({
      status: 'OFFLINE',
      latencyMs: null,
      lastCheckedAt: '2026-12-19T03:35:00.000Z',
      isSyncingQueries: false,
      checkConnection: mockCheckConnection,
    });
    const offlineText = stripTags(wrap(<StaffMoreScreen />));
    expect(offlineText).toContain('Server Unreachable');
    expect(offlineText).not.toContain('Server Online');
    expect(offlineText).not.toContain('38 ms');

    // Checking connectivity state
    jest.spyOn(ConnectivityModule, 'useStaffConnectivity').mockReturnValue({
      status: 'CHECKING',
      latencyMs: null,
      lastCheckedAt: null,
      isSyncingQueries: false,
      checkConnection: mockCheckConnection,
    });
    const checkingText = stripTags(wrap(<StaffMoreScreen />));
    expect(checkingText).toContain('Checking Server');
    expect(checkingText).not.toContain('Server Online');
  });

  it('clears old dairy-scoped business queries on context switch while preserving auth session key', () => {
    const qc = new QueryClient();
    qc.setQueryData(['auth', 'session'], { dairyId: DAIRY_ID, role: 'DAIRY_OWNER' });
    qc.setQueryData(['staff-dashboard', DAIRY_ID], { milkTotal: 500 });
    qc.setQueryData(['staff-support-inbox', DAIRY_ID], [{ id: 't1' }]);

    clearSensitiveBusinessQueries(qc);

    expect(qc.getQueryData(['auth', 'session'])).toEqual({
      dairyId: DAIRY_ID,
      role: 'DAIRY_OWNER',
    });
    expect(qc.getQueryData(['staff-dashboard', DAIRY_ID])).toBeUndefined();
    expect(qc.getQueryData(['staff-support-inbox', DAIRY_ID])).toBeUndefined();
  });
});
