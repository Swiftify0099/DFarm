import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient } from '@tanstack/react-query';

const store: Record<string, string> = {};

jest.mock('react-native', () => {
  const React = require('react');
  const makeHost = (tag: string) => {
    const Comp = React.forwardRef((props: any, _ref: any) => {
      const { children, style, ...rest } = props || {};
      return React.createElement(
        tag,
        {
          ...rest,
          'data-style': JSON.stringify(Array.isArray(style) ? Object.assign({}, ...style) : style || {}),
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
    Pressable: makeHost('rn-pressable'),
    ScrollView: makeHost('rn-scroll-view'),
    ActivityIndicator: makeHost('rn-activity-indicator'),
    AppState: {
      currentState: 'active',
      addEventListener: jest.fn(() => ({ remove: jest.fn() })),
    },
    Platform: { OS: 'android', Version: '14' },
    StyleSheet: {
      create: <T extends Record<string, any>>(styles: T): T => styles,
      flatten: (s: any) => s || {},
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
    store[k] = v;
  }),
  getItemAsync: jest.fn(async (k: string) => store[k] ?? null),
  deleteItemAsync: jest.fn(async (k: string) => {
    delete store[k];
  }),
}));

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(async () => {}),
  hideAsync: jest.fn(async () => {}),
}));

jest.mock('expo-status-bar', () => ({
  StatusBar: () => null,
}));

jest.mock('expo-router', () => {
  const React = require('react');
  const Tabs: any = ({ children }: any) => React.createElement('expo-tabs', null, children);
  Tabs.Screen = ({ name }: any) => React.createElement('expo-tab-screen', { 'data-name': name });
  const Stack: any = ({ children }: any) => React.createElement('expo-stack', null, children);
  Stack.Screen = ({ name }: any) => React.createElement('expo-stack-screen', { 'data-name': name });
  return {
    Tabs,
    Stack,
    Redirect: ({ href }: any) => React.createElement('expo-redirect', { 'data-href': String(href) }),
    useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
    useSegments: jest.fn(() => ['(main)']),
    usePathname: jest.fn(() => '/(main)'),
    useGlobalSearchParams: jest.fn(() => ({})),
  };
});

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  return {
    SafeAreaView: (props: any) => React.createElement('rn-safe-area-view', props, props?.children),
    SafeAreaProvider: (props: any) => React.createElement('rn-safe-area-provider', props, props?.children),
  };
});

jest.mock('../features/realtime/useCustomerRealtimeSync', () => ({
  useCustomerRealtimeSync: jest.fn(),
  useRealtimeStatusStore: () => 'DISCONNECTED',
}));

jest.mock('../features/devices/useMobileDevices', () => ({
  useMobileDevices: () => ({
    unreadAlertsCount: 0,
    activeDevices: [],
    revokedDevices: [],
    alerts: [],
  }),
}));

import {
  canAccessRouteGroup,
  evaluateRouteAccess,
  resolveHydratedSessionIdentity,
  resolveInitialAuthDestination,
} from '../features/auth/unified/routeGuard';
import { persistUnifiedSession } from '../features/auth/unified/useUnifiedAuth';
import * as AuthHookModule from '../features/auth/useAuth';
import { secureStorage } from '../services/secure-storage';
import MainTabsLayout from '../app/(main)/_layout';
import StaffTabsLayout from '../app/(staff)/_layout';
import RootLayout from '../app/_layout';

function createJwt(payload: Record<string, unknown>): string {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${h}.${p}.sig`;
}

describe('Gate 4.2.1 — Farmer / Staff Actor Isolation Hardening', () => {
  beforeEach(() => {
    for (const key of Object.keys(store)) delete store[key];
    jest.restoreAllMocks();
  });

  it('allows CUSTOMER + FARMER_CUSTOMER into (main) when approved and denies (staff)', () => {
    const approvedFarmer = {
      token: 'farmer-tok',
      actorType: 'CUSTOMER',
      role: 'FARMER_CUSTOMER',
      status: 'APPROVED',
      permissions: ['collections:read', 'ledger:read'],
    };

    expect(canAccessRouteGroup(approvedFarmer, '(main)')).toBe(true);
    expect(canAccessRouteGroup(approvedFarmer, '(staff)')).toBe(false);
    expect(resolveInitialAuthDestination(approvedFarmer)).toBe('/(main)');
    expect(evaluateRouteAccess(approvedFarmer, '/(main)/ledger').allowed).toBe(true);
    expect(evaluateRouteAccess(approvedFarmer, '/(main)/bills').allowed).toBe(true);

    const staffCheck = evaluateRouteAccess(approvedFarmer, 'dfarm://(staff)');
    expect(staffCheck.allowed).toBe(false);
    expect(staffCheck.status).toBe('WRONG_ACTOR_GROUP');
    expect(staffCheck.redirectTo).toBe('/(main)');

    // Pending approval farmer cannot enter (main) yet — routes to onboarding
    const pendingFarmer = { ...approvedFarmer, status: 'PENDING_APPROVAL' };
    expect(canAccessRouteGroup(pendingFarmer, '(main)')).toBe(false);
    expect(resolveInitialAuthDestination(pendingFarmer)).toBe('/(onboarding)/pending-approval');
    expect(evaluateRouteAccess(pendingFarmer, '/(main)').redirectTo).toBe('/(onboarding)/pending-approval');
  });

  it('restricts CUSTOMER + GUEST_FARMER to onboarding only according to account status', () => {
    const unregisteredGuest = {
      token: 'guest-tok',
      actorType: 'CUSTOMER',
      role: 'GUEST_FARMER',
      status: 'UNREGISTERED',
    };
    expect(canAccessRouteGroup(unregisteredGuest, '(main)')).toBe(false);
    expect(canAccessRouteGroup(unregisteredGuest, '(staff)')).toBe(false);
    expect(resolveInitialAuthDestination(unregisteredGuest)).toBe('/(onboarding)/dairy-discovery');
    expect(evaluateRouteAccess(unregisteredGuest, '/(onboarding)/dairy-discovery').allowed).toBe(true);
    expect(evaluateRouteAccess(unregisteredGuest, '/(onboarding)/register').allowed).toBe(true);
    expect(evaluateRouteAccess(unregisteredGuest, '/(main)').allowed).toBe(false);
    expect(evaluateRouteAccess(unregisteredGuest, '/(main)').redirectTo).toBe('/(onboarding)/dairy-discovery');

    const pendingGuest = {
      token: 'guest-tok-2',
      actorType: 'CUSTOMER',
      role: 'GUEST_FARMER',
      status: 'PENDING_APPROVAL',
    };
    expect(canAccessRouteGroup(pendingGuest, '(main)')).toBe(false);
    expect(resolveInitialAuthDestination(pendingGuest)).toBe('/(onboarding)/pending-approval');
    expect(evaluateRouteAccess(pendingGuest, '/(onboarding)/pending-approval').allowed).toBe(true);
    expect(evaluateRouteAccess(pendingGuest, '/(main)').redirectTo).toBe('/(onboarding)/pending-approval');

    // Inconsistent APPROVED / REJECTED / SUSPENDED statuses on GUEST_FARMER never enter (main) or onboarding
    for (const badStatus of ['APPROVED', 'REJECTED', 'SUSPENDED'] as const) {
      const badGuest = { token: 'guest-bad', actorType: 'CUSTOMER', role: 'GUEST_FARMER', status: badStatus };
      expect(canAccessRouteGroup(badGuest, '(main)')).toBe(false);
      expect(resolveInitialAuthDestination(badGuest)).toBe('/(auth)/unified-login');
      expect(evaluateRouteAccess(badGuest, '/(onboarding)/dairy-discovery').allowed).toBe(false);
    }
  });

  it('denies STAFF + ACCOUNTANT and STAFF + COLLECTION_OPERATOR from Farmer (main) and onboarding routes', () => {
    const accountant = {
      token: 'acc-tok',
      actorType: 'STAFF',
      role: 'ACCOUNTANT',
      status: 'APPROVED',
      permissions: ['billing:read', 'reports:dairy_read'],
    };
    const operator = {
      token: 'op-tok',
      actorType: 'STAFF',
      role: 'COLLECTION_OPERATOR',
      status: 'APPROVED',
      permissions: ['collections:intake'],
    };

    for (const staffSession of [accountant, operator]) {
      expect(canAccessRouteGroup(staffSession, '(main)')).toBe(false);
      expect(canAccessRouteGroup(staffSession, '(staff)')).toBe(true);
      expect(resolveInitialAuthDestination(staffSession)).toBe('/(staff)');

      for (const blockedPath of ['/(main)', '/(main)/ledger', 'dfarm://main/bills', '/(onboarding)/dairy-discovery']) {
        const decision = evaluateRouteAccess(staffSession, blockedPath);
        expect(decision.allowed).toBe(false);
        expect(decision.status).toBe('WRONG_ACTOR_GROUP');
        expect(decision.redirectTo).toBe('/(staff)');
      }
    }
  });

  it('denies missing actorType, null actorType, unknown actorType, and inconsistent actor/role pairs cleanly', () => {
    // Missing actorType + ACCOUNTANT
    const missingActorAccountant = {
      token: 'tok-1',
      actorType: undefined,
      role: 'ACCOUNTANT',
      status: 'APPROVED',
    };
    expect(canAccessRouteGroup(missingActorAccountant, '(main)')).toBe(false);
    expect(canAccessRouteGroup(missingActorAccountant, '(staff)')).toBe(false);
    expect(resolveInitialAuthDestination(missingActorAccountant)).toBe('/(auth)/unified-login');
    expect(evaluateRouteAccess(missingActorAccountant, '/(main)').redirectTo).toBe('/(auth)/unified-login');
    expect(evaluateRouteAccess(missingActorAccountant, '/(staff)').redirectTo).toBe('/(auth)/unified-login');
    expect(evaluateRouteAccess(missingActorAccountant, '/(onboarding)/dairy-discovery').redirectTo).toBe(
      '/(auth)/unified-login'
    );

    // Null actorType + ACCOUNTANT
    const nullActorAccountant = {
      token: 'tok-2',
      actorType: null,
      role: 'ACCOUNTANT',
      status: 'APPROVED',
    };
    expect(canAccessRouteGroup(nullActorAccountant, '(main)')).toBe(false);
    expect(canAccessRouteGroup(nullActorAccountant, '(staff)')).toBe(false);
    expect(resolveInitialAuthDestination(nullActorAccountant)).toBe('/(auth)/unified-login');

    // Unknown actorType + FARMER_CUSTOMER -> denied until safely resolved
    for (const unknownActor of ['UNKNOWN', 'PARTNER', ''] as const) {
      const unknownWithFarmer = {
        token: 'tok-3',
        actorType: unknownActor,
        role: 'FARMER_CUSTOMER',
        status: 'APPROVED',
      };
      expect(canAccessRouteGroup(unknownWithFarmer, '(main)')).toBe(false);
      expect(canAccessRouteGroup(unknownWithFarmer, '(staff)')).toBe(false);
      expect(resolveInitialAuthDestination(unknownWithFarmer)).toBe('/(auth)/unified-login');
      expect(evaluateRouteAccess(unknownWithFarmer, '/(main)/collection').allowed).toBe(false);
      expect(evaluateRouteAccess(unknownWithFarmer, '/(onboarding)/register').allowed).toBe(false);
    }

    // Inconsistent CUSTOMER + ACCOUNTANT -> denied everywhere
    const customerAccountant = {
      token: 'tok-4',
      actorType: 'CUSTOMER',
      role: 'ACCOUNTANT',
      status: 'APPROVED',
    };
    expect(canAccessRouteGroup(customerAccountant, '(main)')).toBe(false);
    expect(canAccessRouteGroup(customerAccountant, '(staff)')).toBe(false);
    expect(resolveInitialAuthDestination(customerAccountant)).toBe('/(auth)/unified-login');
    expect(evaluateRouteAccess(customerAccountant, '/(main)').redirectTo).toBe('/(auth)/unified-login');
    expect(evaluateRouteAccess(customerAccountant, '/(onboarding)/dairy-discovery').redirectTo).toBe(
      '/(auth)/unified-login'
    );

    // Inconsistent STAFF + FARMER_CUSTOMER and STAFF + missing role -> denied
    const staffFarmer = { token: 'tok-5', actorType: 'STAFF', role: 'FARMER_CUSTOMER', status: 'APPROVED' };
    const staffNoRole = { token: 'tok-6', actorType: 'STAFF', role: null, status: 'APPROVED' };
    const customerNoRole = { token: 'tok-7', actorType: 'CUSTOMER', role: null, status: 'APPROVED' };
    for (const s of [staffFarmer, staffNoRole, customerNoRole]) {
      expect(canAccessRouteGroup(s, '(main)')).toBe(false);
      expect(canAccessRouteGroup(s, '(staff)')).toBe(false);
      expect(resolveInitialAuthDestination(s)).toBe('/(auth)/unified-login');
    }
  });

  it('recovers legitimate legacy Farmer JWTs safely without coercing unknown/missing actor types blindly', async () => {
    const legacyFarmerJwt = createJwt({
      userId: 'cust-legacy-1',
      organizationId: 'dairy-1',
      actorType: 'CUSTOMER',
      role: 'FARMER_CUSTOMER',
    });

    // 1. Both storedActorType & storedRole missing + valid legacy Farmer JWT -> safely established as CUSTOMER + FARMER_CUSTOMER
    expect(
      resolveHydratedSessionIdentity({
        token: legacyFarmerJwt,
        storedActorType: null,
        storedRole: null,
      })
    ).toEqual({
      actorType: 'CUSTOMER',
      role: 'FARMER_CUSTOMER',
      identityEstablished: true,
    });

    // 2. Unknown storedActorType EVEN WITH legacy Farmer JWT -> NEVER coerced into CUSTOMER
    expect(
      resolveHydratedSessionIdentity({
        token: legacyFarmerJwt,
        storedActorType: 'UNKNOWN',
        storedRole: 'FARMER_CUSTOMER',
      })
    ).toEqual({
      actorType: 'INVALID',
      role: 'FARMER_CUSTOMER',
      identityEstablished: false,
    });

    // 3. Missing storedActorType + storedRole 'ACCOUNTANT' -> NEVER inferred as CUSTOMER or STAFF
    const staffJwt = createJwt({
      userId: 'staff-1',
      actorType: 'STAFF',
      role: 'ACCOUNTANT',
    });
    expect(
      resolveHydratedSessionIdentity({
        token: staffJwt,
        storedActorType: null,
        storedRole: 'ACCOUNTANT',
      })
    ).toEqual({
      actorType: null,
      role: 'ACCOUNTANT',
      identityEstablished: false,
    });

    // 4. Opaque token with missing actorType -> NEVER coerced to CUSTOMER
    expect(
      resolveHydratedSessionIdentity({
        token: 'opaque-unverified-token',
        storedActorType: null,
        storedRole: null,
      })
    ).toEqual({
      actorType: null,
      role: null,
      identityEstablished: false,
    });

    // 5. Conflicting storage actorType ('CUSTOMER') vs JWT ('STAFF') -> rejected
    expect(
      resolveHydratedSessionIdentity({
        token: staffJwt,
        storedActorType: 'CUSTOMER',
        storedRole: 'FARMER_CUSTOMER',
      })
    ).toEqual({
      actorType: null,
      role: null,
      identityEstablished: false,
    });

    // 6. Legacy secureStorage check with raw invalid actorType preserved as unverified in storage
    store.dfarm_access_token = legacyFarmerJwt;
    store.dfarm_actor_type = 'UNKNOWN';
    store.dfarm_user_role = 'FARMER_CUSTOMER';
    const rawActor = await secureStorage.getRawActorType();
    const hydrated = resolveHydratedSessionIdentity({
      token: await secureStorage.getAccessToken(),
      storedActorType: rawActor,
      storedRole: await secureStorage.getUserRole(),
    });
    expect(rawActor).toBe('UNKNOWN');
    expect(hydrated.identityEstablished).toBe(false);
    expect(
      canAccessRouteGroup(
        { token: legacyFarmerJwt, actorType: hydrated.actorType, role: hydrated.role, status: 'APPROVED' },
        '(main)'
      )
    ).toBe(false);

    // 7. persistUnifiedSession must reject unknown actorType instead of coercing to CUSTOMER
    const qc = new QueryClient();
    await expect(
      persistUnifiedSession(qc, {
        accessToken: 't',
        refreshToken: 'r',
        expiresIn: 3600,
        actorType: 'UNKNOWN' as any,
        role: 'FARMER_CUSTOMER',
        isRegistered: true,
        personId: 'p1',
        mobileDeviceId: 'd1',
        mobileDeviceSlot: 'PRIMARY',
        selectedContext: {} as any,
        user: { id: 'u1', status: 'APPROVED' },
      })
    ).rejects.toThrow(/missing, unknown, or inconsistent actor\/role/i);
    expect(await secureStorage.getAccessToken()).toBeNull();
    qc.clear();
  });

  it('supports dual Farmer <-> Staff context switching cleanly and blocks SUPER_ADMIN/PLATFORM_OPERATOR', async () => {
    const qc = new QueryClient();

    await persistUnifiedSession(qc, {
      accessToken: 'farmer-acc-tok',
      refreshToken: 'farmer-ref-tok',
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
        displayName: 'Ganesh Shinde',
        organizationId: 'org-1',
        dairyName: 'Sahyadri Dairy',
        dairyCode: 'SAH-01',
        centerId: 'ctr-1',
        centerName: 'Manchar Center',
        isSelectable: true,
      },
      user: { id: 'cust-1', status: 'APPROVED', role: 'FARMER_CUSTOMER', actorType: 'CUSTOMER' },
    });

    let cached = qc.getQueryData<any>(['auth', 'session']);
    expect(canAccessRouteGroup(cached, '(main)')).toBe(true);
    expect(canAccessRouteGroup(cached, '(staff)')).toBe(false);

    await persistUnifiedSession(qc, {
      accessToken: 'staff-acc-tok',
      refreshToken: 'staff-ref-tok',
      expiresIn: 86400,
      actorType: 'STAFF',
      role: 'ACCOUNTANT',
      isRegistered: true,
      personId: 'person-dual',
      mobileDeviceId: 'dev-1',
      mobileDeviceSlot: 'PRIMARY',
      selectedContext: {
        contextId: 'staff:org-1:staff-1',
        contextType: 'STAFF',
        actorType: 'STAFF',
        role: 'ACCOUNTANT',
        displayName: 'Ganesh Shinde',
        organizationId: 'org-1',
        dairyName: 'Sahyadri Dairy',
        dairyCode: 'SAH-01',
        centerId: 'ctr-2',
        centerName: 'HQ',
        isSelectable: true,
        permissions: ['billing:read', 'reports:dairy_read'],
      },
      user: {
        id: 'staff-1',
        status: 'APPROVED',
        role: 'ACCOUNTANT',
        actorType: 'STAFF',
        permissions: ['billing:read', 'reports:dairy_read'],
      },
    });

    cached = qc.getQueryData<any>(['auth', 'session']);
    expect(canAccessRouteGroup(cached, '(staff)')).toBe(true);
    expect(canAccessRouteGroup(cached, '(main)')).toBe(false);

    // Super Admin & Platform Operator blocked everywhere
    for (const forbiddenRole of ['SUPER_ADMIN', 'PLATFORM_OPERATOR'] as const) {
      await expect(
        persistUnifiedSession(qc, {
          accessToken: 'bad-acc',
          refreshToken: 'bad-ref',
          expiresIn: 3600,
          actorType: 'STAFF',
          role: forbiddenRole,
          isRegistered: true,
          personId: 'p-adm',
          mobileDeviceId: 'd-adm',
          mobileDeviceSlot: 'PRIMARY',
          selectedContext: {} as any,
          user: { id: 'adm-1', status: 'APPROVED', role: forbiddenRole, actorType: 'STAFF' },
        })
      ).rejects.toThrow();

      expect(
        canAccessRouteGroup({ token: 't', actorType: 'STAFF', role: forbiddenRole, status: 'APPROVED' }, '(staff)')
      ).toBe(false);
      expect(
        canAccessRouteGroup({ token: 't', actorType: 'CUSTOMER', role: forbiddenRole, status: 'APPROVED' }, '(main)')
      ).toBe(false);
    }

    qc.clear();
  });

  it('conceals protected screens during authentication hydration across RouteAuthGate, (main), and (staff)', () => {
    const authSpy = jest.spyOn(AuthHookModule, 'useAuth').mockReturnValue({
      session: undefined,
      isLoadingSession: true,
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

    // Pure guard holds rendering without redirect flash while loading
    expect(evaluateRouteAccess(undefined, ['(main)', 'bills'], { isLoadingSession: true })).toMatchObject({
      allowed: false,
      status: 'LOADING',
      redirectTo: null,
    });
    expect(evaluateRouteAccess(undefined, ['(staff)', 'index'], { isLoadingSession: true })).toMatchObject({
      allowed: false,
      status: 'LOADING',
      redirectTo: null,
    });

    // MainTabsLayout must render ONLY loading indicator while hydrating (no <expo-tabs>)
    const mainLoadingHtml = renderToStaticMarkup(<MainTabsLayout />);
    expect(mainLoadingHtml).toContain('rn-activity-indicator');
    expect(mainLoadingHtml).not.toContain('expo-tabs');
    expect(mainLoadingHtml).not.toContain('expo-redirect');

    // StaffTabsLayout must render ONLY loading indicator while hydrating (no <expo-tabs>)
    const staffLoadingHtml = renderToStaticMarkup(<StaffTabsLayout />);
    expect(staffLoadingHtml).toContain('rn-activity-indicator');
    expect(staffLoadingHtml).not.toContain('expo-tabs');

    // RootLayout renders blocking guard overlay while hydrating protected route
    const rootLoadingHtml = renderToStaticMarkup(<RootLayout />);
    expect(rootLoadingHtml).toContain('rn-activity-indicator');

    // When hydration finishes with inconsistent missing actorType + ACCOUNTANT, (main) redirects cleanly to unified-login
    authSpy.mockReturnValue({
      session: {
        token: 'bad-tok',
        actorType: null,
        role: 'ACCOUNTANT',
        status: 'APPROVED',
        identityEstablished: false,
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

    const deniedMainHtml = renderToStaticMarkup(<MainTabsLayout />);
    expect(deniedMainHtml).toContain('data-href="/(auth)/unified-login"');
    expect(deniedMainHtml).not.toContain('expo-tabs');

    authSpy.mockRestore();
  });
});
