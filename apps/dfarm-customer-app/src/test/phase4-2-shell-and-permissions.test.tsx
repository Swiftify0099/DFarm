import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as AuthHookModule from '../features/auth/useAuth';
import StaffAnalyticsScreen from '../app/(staff)/analytics';
import StaffScanActionScreen from '../app/(staff)/scan';
import StaffGuardedModuleShellScreen from '../app/(staff)/module/[moduleId]';
import StaffSupportInboxScreen from '../app/(staff)/support';

const mockStore: Record<string, string> = {};

jest.mock('react-native', () => {
  const React = require('react');
  const flatten = (style: any): Record<string, any> => {
    if (!style) return {};
    if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
    return typeof style === 'object' ? style : {};
  };
  const makeHost = (tag: string) => {
    const Comp = React.forwardRef((props: any, _ref: any) => {
      const { children, style, ...rest } = props || {};
      const resolvedStyle = typeof style === 'function' ? style({ pressed: false }) : style;
      return React.createElement(
        tag,
        {
          ...rest,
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
    Text: makeHost('rn-text'),
    Image: makeHost('rn-image'),
    TextInput: makeHost('rn-text-input'),
    Pressable: makeHost('rn-pressable'),
    ScrollView: makeHost('rn-scroll-view'),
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
    Polyline: makeSvg('svg-polyline'),
    G: makeSvg('svg-g'),
    Defs: makeSvg('svg-defs'),
    LinearGradient: makeSvg('svg-linear-gradient'),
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

const mockUseLocalSearchParams = jest.fn(() => ({} as Record<string, string>));

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  return {
    SafeAreaView: (props: any) => React.createElement('rn-safe-area-view', props, props?.children),
    SafeAreaProvider: (props: any) => React.createElement('rn-safe-area-provider', props, props?.children),
  };
});

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  }),
  useLocalSearchParams: () => mockUseLocalSearchParams(),
}));

jest.mock('../features/realtime/useStaffConnectivity', () => ({
  useStaffConnectivity: () => ({
    status: 'ONLINE',
    lastCheckedAt: null,
    latencyMs: 32,
    isSyncingQueries: false,
    checkConnection: jest.fn(),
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
    revokeSecondary: jest.fn(),
    markAlertRead: jest.fn(),
  }),
}));

import {
  hasEffectivePermission as backendHasEffectivePermission,
  normalizeRoleKey as backendNormalizeRoleKey,
} from '../../../../packages/shared-types/src/permissions';
import {
  BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE,
  PERMISSION_ALIASES,
  canAccessStaffModule,
  canAccessStaffTab,
  getVisibleStaffModules,
  getVisibleStaffTabs,
  hasEffectivePermission,
  normalizeRoleKey,
} from '../features/auth/unified/permissions';
import {
  canAccessRouteGroup,
  evaluateRouteAccess,
  parseDdfarmRouteTarget,
  resolveInitialAuthDestination,
} from '../features/auth/unified/routeGuard';
import { persistUnifiedSession } from '../features/auth/unified/useUnifiedAuth';
import * as CustomerLanguageModule from '../features/i18n/useCustomerLanguage';
const { getTranslationDictionaries, useCustomerLanguageStore } = CustomerLanguageModule;
type CustomerLocale = CustomerLanguageModule.CustomerLocale;
import { secureStorage } from '../services/secure-storage';
import { UnifiedStaffShellHeader } from '../components/UnifiedStaffShellHeader';
import { StaffAccessDeniedView } from '../components/StaffShellViews';
import { LanguageSelectorBar } from '../components/LanguageSelectorBar';

describe('Phase 4.2 — Unified App Shell, Authoritative Permissions & Guarded Navigation', () => {
  beforeEach(() => {
    for (const key of Object.keys(mockStore)) delete mockStore[key];
    useCustomerLanguageStore.getState().setLocale('en');
  });

  it('maintains 100% parity with backend PERMISSION_ALIASES and rejects ALL / empty / missing grants', () => {
    expect(normalizeRoleKey('SHIFT_SUPERVISOR')).toBe(backendNormalizeRoleKey('SHIFT_SUPERVISOR'));

    // Verify every single alias pair matches @dfarm/shared-types hasEffectivePermission dynamically
    for (const [target, expectedAliases] of Object.entries(PERMISSION_ALIASES)) {
      expect(backendHasEffectivePermission([target], target)).toBe(true);
      expect(hasEffectivePermission([target], target)).toBe(true);

      for (const alias of expectedAliases) {
        expect(hasEffectivePermission([alias], target)).toBe(true);
        expect(backendHasEffectivePermission([alias], target)).toBe(true);
      }
    }

    // Specific cross-permission checks against @dfarm/shared-types
    expect(hasEffectivePermission(['rate_charts:read'], 'VIEW_RATE_CHARTS')).toBe(
      backendHasEffectivePermission(['rate_charts:read'], 'VIEW_RATE_CHARTS')
    );
    expect(hasEffectivePermission(['CREATE_RATE_CHART'], 'rate_charts:read')).toBe(
      backendHasEffectivePermission(['CREATE_RATE_CHART'], 'rate_charts:read')
    );
    expect(hasEffectivePermission(['dairy:manage_staff'], 'MANAGE_STAFF')).toBe(
      backendHasEffectivePermission(['dairy:manage_staff'], 'MANAGE_STAFF')
    );
    expect(hasEffectivePermission(['collections:create_milk_intake'], 'collections:intake')).toBe(
      backendHasEffectivePermission(['collections:create_milk_intake'], 'collections:intake')
    );
    expect(hasEffectivePermission(['collections:record_dairy_sale'], 'sales:milk_debit')).toBe(
      backendHasEffectivePermission(['collections:record_dairy_sale'], 'sales:milk_debit')
    );
    expect(hasEffectivePermission(['customers:register_provisional'], 'customers:create')).toBe(
      backendHasEffectivePermission(['customers:register_provisional'], 'customers:create')
    );

    // Backend PermissionService category wildcard parity (never 'ALL' or '*')
    expect(hasEffectivePermission(['collections:*'], 'collections:intake')).toBe(true);
    expect(hasEffectivePermission(['collections:*'], 'billing:manage')).toBe(false);
    expect(hasEffectivePermission(['ALL'], 'collections:intake')).toBe(
      backendHasEffectivePermission(['ALL'], 'collections:intake')
    );
    expect(hasEffectivePermission(['*'], 'billing:manage')).toBe(false);
    expect(hasEffectivePermission([], 'collections:intake')).toBe(false);
    expect(hasEffectivePermission(undefined, 'collections:intake')).toBe(false);
    expect(hasEffectivePermission(['collections:intake'], '')).toBe(false);
    expect(hasEffectivePermission(['collections:intake'], 'unknown:perm')).toBe(false);
  });

  it('enforces distinct role-aware modules and tabs across every backend role without role-label grants', () => {
    expect(normalizeRoleKey('SHIFT_SUPERVISOR')).toBe('SUPERVISOR');

    // Spoofed DAIRY_OWNER role with NO server-issued permissions must see ZERO operational modules & NO restricted tabs
    expect(getVisibleStaffModules([])).toEqual([]);
    expect(getVisibleStaffTabs([]).map((t) => t.id)).toEqual(['home', 'notifications', 'more']);

    const rolePerms = BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE;

    // 1. OWNER & PRIMARY_DAIRY_ADMIN: full suite + analytics + scan
    for (const ownerRole of ['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER'] as const) {
      const perms = rolePerms[ownerRole]!;
      const tabs = getVisibleStaffTabs(perms).map((t) => t.id);
      const mods = getVisibleStaffModules(perms).map((m) => m.id);
      expect(tabs).toEqual(['home', 'analytics', 'scan', 'notifications', 'more']);
      expect(mods).toEqual(
        expect.arrayContaining([
          'milk-collection',
          'farmers',
          'biometrics-rfid',
          'billing-payments',
          'advances',
          'ledger',
          'bonus-incentives',
          'stock-inventory',
          'retail-dispatch',
          'rate-charts',
          'reports',
          'support',
          'settings',
        ])
      );
    }

    // 2. DAIRY_ADMIN: full operations except MANAGE_RATE_CHART_PERMISSIONS
    expect(hasEffectivePermission(rolePerms.DAIRY_ADMIN, 'MANAGE_RATE_CHART_PERMISSIONS')).toBe(false);
    expect(getVisibleStaffTabs(rolePerms.DAIRY_ADMIN).map((t) => t.id)).toEqual([
      'home',
      'analytics',
      'scan',
      'notifications',
      'more',
    ]);

    // 3. CENTER_MANAGER: collection, farmers, stock, dispatch, advances, reports, support + settings (read_staff)
    const mgrMods = getVisibleStaffModules(rolePerms.CENTER_MANAGER).map((m) => m.id);
    expect(mgrMods).toEqual(
      expect.arrayContaining(['milk-collection', 'farmers', 'stock-inventory', 'retail-dispatch', 'advances', 'reports', 'support', 'settings'])
    );
    expect(getVisibleStaffTabs(rolePerms.CENTER_MANAGER).map((t) => t.id)).toContain('scan');

    // 4. SUPERVISOR / SHIFT_SUPERVISOR: collection, farmers, dispatch, advances, reports, support + scan; NO billing/stock/settings
    const supMods = getVisibleStaffModules(rolePerms.SUPERVISOR).map((m) => m.id);
    expect(supMods).toEqual(
      expect.arrayContaining(['milk-collection', 'farmers', 'advances', 'retail-dispatch', 'reports', 'support'])
    );
    expect(supMods).not.toContain('billing-payments');
    expect(supMods).not.toContain('stock-inventory');
    expect(supMods).not.toContain('settings');

    // 5. ACCOUNTANT: billing, ledger, advances, bonus, reports, support; NO stock-inventory, NO settings, NO center scan button
    const accMods = getVisibleStaffModules(rolePerms.ACCOUNTANT).map((m) => m.id);
    const accTabs = getVisibleStaffTabs(rolePerms.ACCOUNTANT).map((t) => t.id);
    expect(accMods).toEqual(
      expect.arrayContaining(['billing-payments', 'ledger', 'advances', 'bonus-incentives', 'reports', 'support'])
    );
    expect(accMods).not.toContain('stock-inventory');
    expect(accMods).not.toContain('settings');
    expect(accMods).not.toContain('biometrics-rfid');
    expect(accTabs).toEqual(['home', 'analytics', 'notifications', 'more']);

    // 6. COLLECTION_OPERATOR: collection, farmers, biometrics/rfid, sales/dispatch, support + scan; NO analytics tab, billing, bonus, stock, ledger admin, settings
    const opMods = getVisibleStaffModules(rolePerms.COLLECTION_OPERATOR).map((m) => m.id);
    const opTabs = getVisibleStaffTabs(rolePerms.COLLECTION_OPERATOR).map((t) => t.id);
    expect(opMods).toEqual(
      expect.arrayContaining(['milk-collection', 'farmers', 'biometrics-rfid', 'retail-dispatch', 'support'])
    );
    expect(opTabs).toEqual(['home', 'scan', 'notifications', 'more']);
    expect(opMods).not.toContain('reports');
    expect(opMods).not.toContain('billing-payments');
    expect(opMods).not.toContain('bonus-incentives');
    expect(opMods).not.toContain('stock-inventory');
    expect(opMods).not.toContain('ledger');
    expect(opMods).not.toContain('settings');

    // 7. INVENTORY_MANAGER: stock-inventory, cashbook ledger, farmers, sales/feed-sale, reports, support; NO scan CTA, NO collection, NO billing
    const invMods = getVisibleStaffModules(rolePerms.INVENTORY_MANAGER).map((m) => m.id);
    const invTabs = getVisibleStaffTabs(rolePerms.INVENTORY_MANAGER).map((t) => t.id);
    expect(invMods).toEqual(
      expect.arrayContaining(['stock-inventory', 'farmers', 'ledger', 'reports', 'support'])
    );
    expect(invTabs).toEqual(['home', 'analytics', 'notifications', 'more']);
    expect(invMods).not.toContain('milk-collection');
    expect(invMods).not.toContain('billing-payments');
    expect(invMods).not.toContain('advances');
    expect(invMods).not.toContain('bonus-incentives');
    expect(invMods).not.toContain('settings');

    // 8. REGISTRATION_OFFICER: farmers, biometrics-rfid, rate-charts, support + scan (identification only); NO analytics, NO collection, NO finance, NO stock
    const regMods = getVisibleStaffModules(rolePerms.REGISTRATION_OFFICER).map((m) => m.id);
    const regTabs = getVisibleStaffTabs(rolePerms.REGISTRATION_OFFICER).map((t) => t.id);
    expect(regMods).toEqual(expect.arrayContaining(['farmers', 'biometrics-rfid', 'rate-charts', 'support']));
    expect(regTabs).toEqual(['home', 'scan', 'notifications', 'more']);
    expect(regMods).not.toContain('milk-collection');
    expect(regMods).not.toContain('billing-payments');
    expect(regMods).not.toContain('ledger');
    expect(regMods).not.toContain('advances');
    expect(regMods).not.toContain('stock-inventory');
    expect(regMods).not.toContain('reports');
    expect(regMods).not.toContain('settings');

    // 9. BRANCH_MANAGER & custom roles strictly obey explicit DB grants only
    expect(getVisibleStaffModules(rolePerms.BRANCH_MANAGER)).toEqual([]);
    const branchGrants = ['collections:read', 'reports:dairy_read'];
    expect(getVisibleStaffModules(branchGrants).map((m) => m.id)).toEqual(['milk-collection', 'reports']);
    expect(getVisibleStaffTabs(branchGrants).map((t) => t.id)).toEqual([
      'home',
      'analytics',
      'notifications',
      'more',
    ]);

    const customRoleGrants = ['customers:read', 'helpdesk:read'];
    expect(getVisibleStaffModules(customRoleGrants).map((m) => m.id)).toEqual(['farmers', 'support']);
  });

  it('denies unknown roles, missing permissions, direct restricted URLs, and deep links consistently', () => {
    // 1. Auth hydration lock never exposes protected UI while loading
    const loadingDecision = evaluateRouteAccess(null, ['(staff)', 'analytics'], {
      isLoadingSession: true,
    });
    expect(loadingDecision.allowed).toBe(false);
    expect(loadingDecision.status).toBe('LOADING');
    expect(loadingDecision.redirectTo).toBeNull();

    const mainLoading = evaluateRouteAccess(null, '/(main)/bills', { isLoadingSession: true });
    expect(mainLoading.allowed).toBe(false);
    expect(mainLoading.status).toBe('LOADING');

    // 2. Unauthenticated user deep-linking to staff or farmer screen redirects to unified-login
    expect(evaluateRouteAccess(null, 'dfarm://(staff)/analytics').redirectTo).toBe('/(auth)/unified-login');
    expect(evaluateRouteAccess(null, 'dfarm://main/ledger').redirectTo).toBe('/(auth)/unified-login');

    // 3. Farmer cannot access staff routes or deep links
    const farmerSession = {
      token: 'farmer-tok',
      actorType: 'CUSTOMER',
      role: 'FARMER_CUSTOMER',
      status: 'APPROVED',
      permissions: ['collections:read'],
    };
    const farmerToStaff = evaluateRouteAccess(farmerSession, 'dfarm://(staff)/module/milk-collection');
    expect(farmerToStaff.allowed).toBe(false);
    expect(farmerToStaff.status).toBe('WRONG_ACTOR_GROUP');
    expect(farmerToStaff.redirectTo).toBe('/(main)');

    // 4. Staff cannot enter Farmer Portal routes or onboarding routes
    const operatorSession = {
      token: 'op-tok',
      actorType: 'STAFF',
      role: 'COLLECTION_OPERATOR',
      status: 'APPROVED',
      permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.COLLECTION_OPERATOR,
    };
    expect(evaluateRouteAccess(operatorSession, '/(main)/collection').redirectTo).toBe('/(staff)');
    expect(evaluateRouteAccess(operatorSession, '/(onboarding)/dairy-discovery').redirectTo).toBe('/(staff)');

    // 5. Unauthorized staff direct route & deep-link denial
    expect(evaluateRouteAccess(operatorSession, 'dfarm://analytics').status).toBe('PERMISSION_DENIED');
    expect(evaluateRouteAccess(operatorSession, 'https://app.dfarm.in/(staff)/module/billing-payments').status).toBe(
      'PERMISSION_DENIED'
    );
    expect(evaluateRouteAccess(operatorSession, '/(staff)/module?moduleId=stock-inventory').status).toBe(
      'PERMISSION_DENIED'
    );
    expect(evaluateRouteAccess(operatorSession, '/(staff)/module/nonexistent-module').status).toBe(
      'UNKNOWN_ROUTE'
    );
    expect(evaluateRouteAccess(operatorSession, 'dfarm://unknown/weird').status).toBe('UNKNOWN_ROUTE');

    // 6. Accountant blocked from /scan deep link even via custom URL variant
    const accountantSession = {
      token: 'acc-tok',
      actorType: 'STAFF',
      role: 'ACCOUNTANT',
      status: 'APPROVED',
      permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.ACCOUNTANT,
    };
    expect(evaluateRouteAccess(accountantSession, 'dfarm://staff/scan').status).toBe('PERMISSION_DENIED');
    expect(evaluateRouteAccess(accountantSession, 'dfarm://staff/module/billing-payments').allowed).toBe(true);

    // 7. Unknown custom role without permissions denied everywhere except shell home/more/notifications/security
    const customEmptySession = {
      token: 'cust-tok',
      actorType: 'STAFF',
      role: 'CUSTOM_OBSERVER',
      status: 'APPROVED',
      permissions: [] as string[],
    };
    expect(evaluateRouteAccess(customEmptySession, '/(staff)/support').status).toBe('PERMISSION_DENIED');
    expect(evaluateRouteAccess(customEmptySession, '/(staff)/analytics').status).toBe('PERMISSION_DENIED');
    expect(evaluateRouteAccess(customEmptySession, '/(staff)/security').allowed).toBe(true);
    expect(canAccessStaffModule([], 'support')).toBe(false);

    // Verify parseDdfarmRouteTarget query extraction
    expect(parseDdfarmRouteTarget('dfarm://(staff)/module?moduleId=rate-charts')).toEqual({
      raw: 'dfarm://(staff)/module?moduleId=rate-charts',
      group: '(staff)',
      subpath: 'module/rate-charts',
      moduleId: 'rate-charts',
    });
  });

  it('blocks SUPER_ADMIN and PLATFORM_OPERATOR completely from both Farmer and Staff routes', () => {
    for (const platformRole of ['SUPER_ADMIN', 'PLATFORM_OPERATOR'] as const) {
      const spoofedSession = {
        token: 'platform-tok',
        actorType: 'STAFF',
        role: platformRole,
        status: 'APPROVED',
        permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.DAIRY_OWNER,
      };
      expect(resolveInitialAuthDestination(spoofedSession)).toBe('/(auth)/unified-login');
      expect(canAccessRouteGroup(spoofedSession, '(staff)')).toBe(false);
      expect(canAccessRouteGroup(spoofedSession, '(main)')).toBe(false);
      expect(evaluateRouteAccess(spoofedSession, '/(staff)').status).toBe('FORBIDDEN_ROLE');
      expect(evaluateRouteAccess(spoofedSession, '/(main)').status).toBe('FORBIDDEN_ROLE');
      expect(evaluateRouteAccess(spoofedSession, '/(onboarding)/dairy-discovery').status).toBe('FORBIDDEN_ROLE');
    }
  });

  it('preserves dual-context switching cleanly across Farmer <-> Staff sessions', async () => {
    const queryClient = new QueryClient();

    await persistUnifiedSession(queryClient, {
      accessToken: 'farmer-acc',
      refreshToken: 'farmer-ref',
      expiresIn: 86400,
      actorType: 'CUSTOMER',
      role: 'FARMER_CUSTOMER',
      isRegistered: true,
      personId: 'person-dual',
      mobileDeviceId: 'dev-1',
      mobileDeviceSlot: 'PRIMARY',
      selectedContext: {
        contextId: 'farmer:org-1:cust-1',
        contextType: 'FARMER',
        actorType: 'CUSTOMER',
        role: 'FARMER_CUSTOMER',
        displayName: 'Ramesh Patil',
        organizationId: 'org-1',
        dairyName: 'Sahyadri Dairy',
        dairyCode: 'SAH-01',
        centerId: 'ctr-1',
        centerName: 'Manchar Center',
        isSelectable: true,
        permissions: [],
      },
      user: {
        id: 'cust-1',
        status: 'APPROVED',
        role: 'FARMER_CUSTOMER',
        fullName: 'Ramesh Patil',
      },
    });

    const farmerCached = queryClient.getQueryData<any>(['auth', 'session']);
    expect(canAccessRouteGroup(farmerCached, '(main)')).toBe(true);
    expect(canAccessRouteGroup(farmerCached, '(staff)')).toBe(false);

    // Switch same verified person to STAFF Accountant context
    await persistUnifiedSession(queryClient, {
      accessToken: 'staff-acc',
      refreshToken: 'staff-ref',
      expiresIn: 86400,
      actorType: 'STAFF',
      role: 'ACCOUNTANT',
      isRegistered: true,
      personId: 'person-dual',
      mobileDeviceId: 'dev-1',
      mobileDeviceSlot: 'PRIMARY',
      selectedContext: {
        contextId: 'staff:org-1:usr-1',
        contextType: 'STAFF',
        actorType: 'STAFF',
        role: 'ACCOUNTANT',
        displayName: 'Ramesh Patil',
        organizationId: 'org-1',
        dairyName: 'Sahyadri Dairy',
        dairyCode: 'SAH-01',
        centerId: 'ctr-2',
        centerName: 'Baramati Accounts',
        isSelectable: true,
        permissions: ['billing:read', 'ledger:adjustment', 'reports:dairy_read'],
      },
      user: {
        id: 'usr-1',
        status: 'APPROVED',
        role: 'ACCOUNTANT',
        fullName: 'Ramesh Patil',
        permissions: ['billing:read', 'ledger:adjustment', 'reports:dairy_read'],
      },
    });

    const staffCached = queryClient.getQueryData<any>(['auth', 'session']);
    expect(canAccessRouteGroup(staffCached, '(staff)')).toBe(true);
    expect(canAccessRouteGroup(staffCached, '(main)')).toBe(false);
    expect(await secureStorage.getActorType()).toBe('STAFF');
    expect(await secureStorage.getPermissions()).toEqual([
      'billing:read',
      'ledger:adjustment',
      'reports:dairy_read',
    ]);
    expect(canAccessStaffTab(staffCached.permissions, 'analytics')).toBe(true);
    expect(canAccessStaffTab(staffCached.permissions, 'scan')).toBe(false);

    queryClient.clear();
  });

  it('renders UnifiedStaffShellHeader, AccessDeniedView, and EN/MR/KN LanguageSelectorBar cleanly', () => {
    // Validate complete EN/MR/KN translation coverage across all Phase 4.2 keys
    const locales: CustomerLocale[] = ['en', 'mr', 'kn'];
    const dicts = getTranslationDictionaries();
    for (const [k, row] of Object.entries(dicts)) {
      for (const loc of locales) {
        expect(typeof row[loc]).toBe('string');
        expect(row[loc].trim().length).toBeGreaterThan(0);
      }
      expect(k.length).toBeGreaterThan(0);
    }

    // English shell render with multi-context switch + online server + device slot
    const enHeaderHtml = renderToStaticMarkup(
      <UnifiedStaffShellHeader
        fullName="Suresh Kulkarni"
        role="CENTER_MANAGER"
        dairyName="Green Valley Dairy"
        dairyCode="GVD-01"
        centerName="Pune East Center"
        deviceSlot="SECONDARY"
        unreadNotifications={3}
        selectableContextsCount={2}
        connectivityStatus="ONLINE"
        latencyMs={42}
        onPressSecurity={jest.fn()}
        onPressSwitchContext={jest.fn()}
      />
    );
    expect(enHeaderHtml).toContain('Suresh Kulkarni');
    expect(enHeaderHtml).toContain('Center Manager');
    expect(enHeaderHtml).toContain('Green Valley Dairy (GVD-01)');
    expect(enHeaderHtml).toContain('Pune East Center');
    expect(enHeaderHtml).toContain('Server Online · 42ms');
    expect(enHeaderHtml).toContain('SECONDARY');
    expect(enHeaderHtml).toContain('Switch Account / Role');
    expect(enHeaderHtml).toContain('3');
    // Ensure RoleHouseIcon inside Forest ClayBadge uses light BrassPale contrast (not dark Forest on Forest)
    expect(enHeaderHtml).toContain('#F2E8D3');

    // Verify real store state switching across EN -> MR -> KN + trilingual dict values
    useCustomerLanguageStore.getState().setLocale('mr');
    expect(useCustomerLanguageStore.getState().locale).toBe('mr');
    expect(dicts.roleCollectionOperatorLabel.mr).toBe('संकलन ऑपरेटर');
    expect(dicts.syncStatusOffline.mr).toBe('सर्व्हर संपर्क तुटला');

    useCustomerLanguageStore.getState().setLocale('kn');
    expect(useCustomerLanguageStore.getState().locale).toBe('kn');
    expect(dicts.shellAccessDeniedTitle.kn).toBe('ಪ್ರವೇಶ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ');

    // Verify LanguageSelectorBar renders all 3 script options cleanly
    const langHtml = renderToStaticMarkup(<LanguageSelectorBar compact />);
    expect(langHtml).toContain('English');
    expect(langHtml).toContain('मराठी');
    expect(langHtml).toContain('ಕನ್ನಡ');

    // Verify AccessDeniedView renders cleanly under localized hook mock for SSR snapshot
    const realDicts = getTranslationDictionaries();
    const tSpy = jest.spyOn(CustomerLanguageModule, 'useCustomerTranslation').mockReturnValue({
      locale: 'kn',
      setLocale: jest.fn(),
      toggleLocale: jest.fn(),
      t: (k) => realDicts[k]?.kn || realDicts[k]?.en || String(k),
    });
    const knDeniedHtml = renderToStaticMarkup(
      <StaffAccessDeniedView missingContext="billing:read" onBackHome={jest.fn()} />
    );
    expect(knDeniedHtml).toContain('ಪ್ರವೇಶ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ');
    expect(knDeniedHtml).toContain('billing:read');

    const mrHeaderHtml = renderToStaticMarkup(
      <UnifiedStaffShellHeader
        fullName="सुरेश कुलकर्णी"
        role="COLLECTION_OPERATOR"
        dairyName="Green Valley Dairy"
        deviceSlot="PRIMARY"
        connectivityStatus="OFFLINE"
        selectableContextsCount={1}
      />
    );
    expect(mrHeaderHtml).toContain('सुरेश कुलकर्णी');
    expect(mrHeaderHtml).not.toContain('Switch Account / Role');
    tSpy.mockRestore();
  });

  it('guards actual (staff) route screens directly against unauthorized role access and tailors Scan actions', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrap = (node: React.ReactNode) =>
      renderToStaticMarkup(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);

    // 1. COLLECTION_OPERATOR directly rendering Analytics / Support / Billing Module -> Access Restricted
    const authSpy = jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: {
        token: 'op-tok',
        actorType: 'STAFF',
        role: 'COLLECTION_OPERATOR',
        status: 'APPROVED',
        fullName: 'Vijay Mane',
        dairyName: 'Sahyadri Dairy',
        permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.COLLECTION_OPERATOR as string[],
      } as any,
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

    const deniedAnalytics = wrap(<StaffAnalyticsScreen />);
    expect(deniedAnalytics).toContain('Access Restricted');

    mockUseLocalSearchParams.mockReturnValue({ moduleId: 'billing-payments' });
    const deniedModule = wrap(<StaffGuardedModuleShellScreen />);
    expect(deniedModule).toContain('Access Restricted');

    mockUseLocalSearchParams.mockReturnValue({ moduleId: 'nonexistent-xyz' });
    const deniedUnknownModule = wrap(<StaffGuardedModuleShellScreen />);
    expect(deniedUnknownModule).toContain('Access Restricted');

    mockUseLocalSearchParams.mockReturnValue({ moduleId: 'milk-collection' });
    const allowedModule = wrap(<StaffGuardedModuleShellScreen />);
    expect(allowedModule).toContain('Milk Collection');
    expect(allowedModule).toContain('Read-Only Shell');

    // 2. REGISTRATION_OFFICER rendering Scan screen sees Face & RFID Identification ONLY (no intake/session actions)
    authSpy.mockReturnValue({
      session: {
        token: 'reg-tok',
        actorType: 'STAFF',
        role: 'REGISTRATION_OFFICER',
        status: 'APPROVED',
        fullName: 'Asha Jadhav',
        dairyName: 'Sahyadri Dairy',
        permissions: BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE.REGISTRATION_OFFICER as string[],
      } as any,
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

    const regScanHtml = wrap(<StaffScanActionScreen />);
    expect(regScanHtml).toContain('Farmer Face &amp; RFID Identification');
    expect(regScanHtml).not.toContain('Milk Intake Counter Entry');
    expect(regScanHtml).not.toContain('Shift Session Controls');

    // 3. BRANCH_MANAGER with zero permissions opening Support Inbox directly -> Access Restricted
    authSpy.mockReturnValue({
      session: {
        token: 'bm-tok',
        actorType: 'STAFF',
        role: 'BRANCH_MANAGER',
        status: 'APPROVED',
        fullName: 'Kiran Deshmukh',
        dairyName: 'Sahyadri Dairy',
        permissions: [],
      } as any,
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
    const deniedSupportHtml = wrap(<StaffSupportInboxScreen />);
    expect(deniedSupportHtml).toContain('Access Restricted');

    authSpy.mockRestore();
    qc.clear();
  });
});
